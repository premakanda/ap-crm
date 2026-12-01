import { BackendError, requireText, requireUuid } from "../domain/errors.ts";
import { AIAgent } from "./ai-agent.ts";
import {
  type AIProvider,
  assistantPrompt,
  noKnowledgeReply,
  validateSuggestion,
} from "./ai-assistant.ts";
import type { SearchKnowledge } from "./knowledge.ts";
import type { Crm } from "./crm.ts";
import type { LeadNotifier } from "./ports.ts";
import { consultationDescription, leadDescription } from "./chat-description.ts";

export type ChatResult = Record<string, unknown>;
export interface VisitorSession {
  id: string;
  conversationId: string;
  expiresAt: string;
}
export interface ChatTurn {
  id: string;
  direction: string;
  content: string;
  createdAt: string;
}
export interface ChatReservation {
  cached?: ChatResult;
  operationId: string;
  revision: number;
  conversationId: string;
  customerId: string;
}
export interface WebChatStore {
  open(id: string, hash: string): Promise<{ sessionId: string; expiresAt: string }>;
  authenticate(id: string, hash: string): Promise<VisitorSession>;
  history(session: VisitorSession): Promise<ChatTurn[]>;
  reserve(
    session: VisitorSession,
    hash: string,
    key: string,
    kind: string,
    fingerprint: string,
    content: string | null,
    attempt: string,
  ): Promise<ChatReservation>;
  draft(session: VisitorSession, id: string): Promise<{ description: string; priority: "NORMAL" }>;
  finish(
    session: VisitorSession,
    reservation: ChatReservation,
    attempt: string,
    response: ChatResult,
    reply?: string,
    lead?: Record<string, unknown>,
    draftId?: string,
  ): Promise<ChatResult>;
  release(session: VisitorSession, attempt: string): Promise<void>;
}
export async function sha256(value: string): Promise<string> {
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
export class WebChat {
  constructor(
    private readonly store: WebChatStore,
    private readonly provider: AIProvider,
    private readonly knowledge: Pick<SearchKnowledge, "execute">,
    private readonly crm: Crm,
    private readonly notifications: LeadNotifier,
    private readonly log: () => void,
  ) {}

  async open() {
    const id = crypto.randomUUID();
    const secret = Array.from(
      crypto.getRandomValues(new Uint8Array(32)),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    const session = await this.store.open(id, await sha256(secret));
    return { ...session, token: `${id}.${secret}` };
  }
  async authenticate(token: string | null) {
    if (!token || !/^[a-f0-9-]{36}\.[a-f0-9]{64}$/.test(token)) {
      throw new BackendError("UNAUTHORIZED", "Visitor session is required");
    }
    const [id, secret] = token.split(".");
    requireUuid(id, "session");
    const hash = await sha256(secret);
    return { session: await this.store.authenticate(id, hash), hash };
  }
  history(session: VisitorSession) {
    return this.store.history(session);
  }

  async execute(
    session: VisitorSession,
    hash: string,
    key: string,
    kind: "MESSAGE" | "DRAFT" | "CONFIRM",
    input: Record<string, unknown>,
  ): Promise<ChatResult> {
    requireUuid(key, "Idempotency-Key");
    if (kind === "CONFIRM" && Object.hasOwn(input, "description")) {
      input = { ...input, description: leadDescription(input.description) };
    }
    const attempt = crypto.randomUUID();
    const content = kind === "MESSAGE" ? requireText(input.content, "content", 1600) : null;
    const reservation = await this.store.reserve(
      session,
      hash,
      key,
      kind,
      await sha256(JSON.stringify(input)),
      content,
      attempt,
    );
    if (reservation.cached) {
      if (kind === "CONFIRM" && typeof reservation.cached.leadId === "string") {
        await this.notify(reservation.cached.leadId);
      }
      return reservation.cached;
    }
    try {
      if (kind === "CONFIRM") {
        if (input.confirmed !== true) {
          throw new BackendError("VALIDATION", "Explicit confirmation is required");
        }
        const draftId = requireUuid(input.draftId, "draftId");
        const draft = await this.store.draft(session, draftId);
        const { customer, lead } = await this.crm.prepareWebsiteLead({
          name: input.name,
          phone: input.phone,
          comment: leadDescription(input.description ?? draft.description),
        }, reservation.customerId);
        const reply = "Ваша заявка зарегистрирована. Сотрудник уточнит детали обращения.";
        const result = await this.store.finish(
          session,
          reservation,
          attempt,
          { accepted: true, leadId: lead.id, description: lead.description, reply },
          reply,
          {
            id: lead.id,
            name: customer.name,
            phone: customer.phone,
            description: lead.description,
            priority: lead.priority,
            category: lead.serviceCategory,
          },
          draftId,
        );
        await this.notify(lead.id);
        return result;
      }
      const history = await this.store.history(session);
      if (kind === "DRAFT") {
        const description = consultationDescription(history);
        // Reuse the same bounded agent; no second agent or database tool is introduced.
        const plan = await this.bounded(
          new AIAgent(this.provider, this.knowledge).execute(
            "Подготовить заявку: " + description.slice(-1500),
          ),
        );
        if (!plan.leadDraft) throw new BackendError("UNAVAILABLE", "Draft preparation unavailable");
        return await this.store.finish(session, reservation, attempt, {
          draft: { id: reservation.operationId, description, priority: "NORMAL" },
          requiresConfirmation: true,
        });
      }
      let reply =
        "Расскажите, пожалуйста, подробнее о вашей задаче. Можно оставить заявку для связи с сотрудником.";
      let sources: unknown[] = [];
      try {
        const result = await this.bounded(
          new AIAgent(this.provider, this.knowledge).execute(content!),
        );
        if (!result.matches.length) reply = noKnowledgeReply;
        else {
          const suggestion = validateSuggestion(
            await this.bounded(this.provider.generate(assistantPrompt(history, result.matches))),
          );
          reply = suggestion.suggestedReply;
          sources = result.matches.map((row) => ({
            sourceKey: row.source_key,
            title: row.title,
            chunkIndex: row.chunk_index,
          }));
        }
      } catch {
        this.log();
      }
      return await this.store.finish(session, reservation, attempt, {
        reply,
        sources,
        messageId: reservation.operationId,
      }, reply);
    } finally {
      try {
        await this.store.release(session, attempt);
      } catch {
        this.log();
      }
    }
  }
  private async bounded<T>(task: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        task,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new BackendError("UNAVAILABLE", "AI unavailable")), 8000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  private async notify(id: string) {
    try {
      await this.notifications.created(id);
    } catch {
      this.log();
    }
  }
}
