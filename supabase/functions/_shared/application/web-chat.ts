import { BackendError, requireText, requireUuid } from "../domain/errors.ts";
import { AIAgent } from "./ai-agent.ts";
import { type AIProvider, assistantPrompt, validateSuggestion } from "./ai-assistant.ts";
import type { SearchKnowledge } from "./knowledge.ts";
import type { Crm } from "./crm.ts";
import type { LeadNotifier } from "./ports.ts";
import { consultationDescription, leadDescription } from "./chat-description.ts";
import type { AIObserver } from "./ai-trace.ts";
import { callbackContact, callbackOffer, clientReply, nameQuestion, volunteeredName, withoutName, withoutPhones } from "./consultation-context.ts";
import { servicePricing, type ServicePrice } from "./service-pricing.ts";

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
  leadId?(session: VisitorSession): Promise<string | null>;
  customerName?(id: string): Promise<string | null>;
  saveCustomerName?(id: string, name: string): Promise<void>;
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
    private readonly log: AIObserver,
    private readonly prices: readonly ServicePrice[] = [],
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
      } else if (kind === "MESSAGE") {
        try {
          const leadId = await this.store.leadId?.(session);
          if (leadId) await this.notify(leadId);
        } catch { this.log(); }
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
        return await this.saveConfirmedLead(session, reservation, attempt, {
          name: input.name,
          phone: input.phone,
          comment: leadDescription(input.description ?? draft.description),
        }, draftId);
      }
      const traceId = crypto.randomUUID();
      const started = performance.now();
      const history = await this.store.history(session);
      const askedName = history.some(row => row.direction === "OUTBOUND" && row.content.includes(nameQuestion));
      let customerName = await this.store.customerName?.(reservation.customerId) ?? null;
      const lastReply = history.filter(row => row.direction === "OUTBOUND").at(-1)?.content ?? "";
      const providedName = kind === "MESSAGE"
        ? volunteeredName(content!, !customerName && lastReply.includes(nameQuestion)) : null;
      const learnedName = providedName && providedName !== customerName;
      if (providedName) {
        await this.store.saveCustomerName?.(reservation.customerId, providedName);
        customerName = providedName;
      }
      const privateHistory = withoutName(history, customerName).map(row => ({ ...row, content: withoutPhones(row.content) }));
      const existingLeadId = await this.store.leadId?.(session) ?? null;
      const offeredCallback = history.some(row => row.direction === "OUTBOUND" && callbackOffer.test(row.content));
      if (kind === "MESSAGE") {
        const contact = callbackContact(history);
        let localReply: string | undefined;
        if (contact.confirmed && contact.phone && !existingLeadId) {
          const task = privateHistory.filter(row => row.direction === "INBOUND")
            .map(row => ({ ...row, content: row.content
              .replace(/\[(?:контакт|имя) скрыт[оа]?\]/gu, "")
              .replace(/(?:меня зовут|мо[её] имя|обращайтесь ко мне)[^,.!?]*/giu, "")
              .replace(/(?:да[,\s]*)?(?:пожалуйста[,\s]*)?(?:пере)?звоните[^.!?]*/giu, "").trim() }))
            .filter(row => row.content && !/^(?:да|хорошо|согласен|согласна|мой номер|телефон)[,.!:\s]*$/iu.test(row.content));
          if (task.length) return await this.saveConfirmedLead(session, reservation, attempt, {
            name: customerName ?? "Клиент", phone: contact.phone,
            comment: consultationDescription(task),
          });
          localReply = "Что нужно сделать? Опишите задачу, чтобы я мог передать её вместе с просьбой об обратном звонке.";
        } else if (contact.confirmed && existingLeadId) {
          localReply = "Заявка на обратный звонок уже принята. Можем продолжить консультацию — что ещё хотите уточнить?";
        } else if (contact.supplied && !contact.phone) {
          localReply = "Проверьте номер и укажите один телефон с кодом страны, например +375 (29) 123-45-67.";
        } else if (contact.confirmed && !contact.phone) {
          localReply = "Укажите, пожалуйста, телефон для обратного звонка с кодом страны.";
        } else if (contact.supplied && !contact.confirmed && !existingLeadId &&
          !/(?:не\s+(?:надо|нужно|хочу|звон)|без\s+звон)/iu.test(content!)) {
          localReply = "Позвонить вам по указанному номеру? Подтвердите, пожалуйста, что хотите обратный звонок.";
        }
        if (localReply) {
          if (!customerName && !askedName) localReply += `\n\n${nameQuestion}`;
          return await this.store.finish(session, reservation, attempt, {
            reply: localReply, sources: [], messageId: reservation.operationId,
          }, localReply);
        }
      }
      this.log({
        traceId,
        stage: "history",
        durationMs: performance.now() - started,
        messageCount: history.length,
      });
      if (kind === "DRAFT") {
        const description = consultationDescription(history);
        // Reuse the same bounded agent; no second agent or database tool is introduced.
        const plan = await this.bounded(
          new AIAgent(this.provider, this.knowledge).execute(
            "Подготовить заявку: " + consultationDescription(privateHistory).slice(-1500),
          ),
        );
        if (!plan.leadDraft) throw new BackendError("UNAVAILABLE", "Draft preparation unavailable");
        return await this.store.finish(session, reservation, attempt, {
          draft: { id: reservation.operationId, description, priority: "NORMAL" },
          requiresConfirmation: true,
        });
      }
      let reply: string;
      let sources: unknown[] = [];
      try {
        let matches: Awaited<ReturnType<SearchKnowledge["execute"]>> = [];
        try {
          const result = await this.bounded(
            new AIAgent(this.provider, this.knowledge, this.log).execute(
              [
                privateHistory.find((row) => row.direction === "INBOUND")?.content.slice(0, 700),
                privateHistory.at(-1)?.content.slice(-800),
              ]
                .filter(Boolean).join("\n"),
              traceId,
              false,
            ),
          );
          matches = result.matches.filter((row) =>
            !/synthetic|синтетич|учебн|тестов/iu.test(
              row.source_key + " " + row.title + " " + row.content,
            )
          );
        } catch {
          this.log();
        }
        const suggestion = validateSuggestion(
          await this.bounded(this.provider.generate(assistantPrompt(privateHistory, matches, servicePricing(privateHistory, this.prices), {
            callbackOffered: offeredCallback, callbackRegistered: !!existingLeadId,
          }), traceId)),
        );
        reply = clientReply(suggestion.suggestedReply, offeredCallback || !!existingLeadId);
        // Personalisation stays inside CRM, outside the external provider boundary.
        if (learnedName) reply = `${providedName}, ${reply.charAt(0).toLowerCase()}${reply.slice(1)}`;
        if (!customerName && !askedName) reply += `\n\n${nameQuestion}`;
        sources = matches.map((row) => ({
          sourceKey: row.source_key,
          title: row.title,
          chunkIndex: row.chunk_index,
        }));
      } catch (error) {
        const code = error instanceof BackendError && error.code === "RATE_LIMITED"
          ? "RATE_LIMITED"
          : "UNAVAILABLE";
        this.log({
          traceId,
          stage: "reply_error",
          durationMs: performance.now() - started,
          error: error instanceof BackendError && error.code === "INTERNAL"
            ? "suggestion_schema"
            : code,
        });
        throw new BackendError(code, "Consultation temporarily unavailable");
      }
      const persistence = performance.now();
      const response = await this.store.finish(session, reservation, attempt, {
        reply,
        sources,
        messageId: reservation.operationId,
      }, reply);
      this.log({ traceId, stage: "persistence", durationMs: performance.now() - persistence });
      this.log({ traceId, stage: "completed", durationMs: performance.now() - started });
      return response;
    } finally {
      try {
        await this.store.release(session, attempt);
      } catch {
        this.log();
      }
    }
  }
  private async saveConfirmedLead(
    session: VisitorSession, reservation: ChatReservation, attempt: string,
    input: Record<string, unknown>, draftId?: string,
  ): Promise<ChatResult> {
    const { customer, lead } = await this.crm.prepareWebsiteLead(input, reservation.customerId);
    const reply = "Заявка отправлена.";
    const response = draftId
      ? { accepted: true, leadId: lead.id, description: lead.description, reply }
      : { reply, sources: [], messageId: reservation.operationId };
    const result = await this.store.finish(session, reservation, attempt, response, reply, {
      id: lead.id, name: customer.name, phone: customer.phone, description: lead.description,
      priority: lead.priority, category: lead.serviceCategory, confirmed: true,
    }, draftId);
    await this.notify(lead.id);
    return result;
  }

  private async bounded<T>(task: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        task,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new BackendError("UNAVAILABLE", "AI unavailable")),
            18000,
          );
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
