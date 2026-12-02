import type { SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import { BackendError } from "../domain/errors.ts";
import type {
  ChatReservation,
  ChatResult,
  ChatTurn,
  VisitorSession,
  WebChatStore,
} from "../application/web-chat.ts";

export class SupabaseWebChatStore implements WebChatStore {
  constructor(private readonly client: SupabaseClient, private readonly integration: string) {}
  async leadId(session: VisitorSession): Promise<string | null> {
    const { data, error } = await this.client.from("web_chat_sessions").select("lead_id")
      .eq("id", session.id).eq("conversation_id", session.conversationId).eq("integration_key", this.integration).single();
    if (error) throw new BackendError("UNAVAILABLE", "Consultation unavailable");
    return data.lead_id;
  }
  async customerName(id: string): Promise<string | null> {
    const { data, error } = await this.client.from("customers").select("name").eq("id", id).single();
    if (error) throw new BackendError("UNAVAILABLE", "Customer unavailable");
    return data.name && !/^(Посетитель|Гость|Клиент сайта|Website)/iu.test(data.name) ? data.name : null;
  }
  async saveCustomerName(id: string, name: string): Promise<void> {
    const { data, error } = await this.client.from("customers").update({ name }).eq("id", id).select("id").single();
    if (error || !data) throw new BackendError("UNAVAILABLE", "Customer update unavailable");
  }
  private async rpc(name: string, args: Record<string, unknown>) {
    const { data, error } = await this.client.rpc(name, args).abortSignal(
      AbortSignal.timeout(10000),
    );
    if (error?.code === "28000") {
      throw new BackendError("UNAUTHORIZED", "Visitor session is unavailable");
    }
    if (error?.code === "23505") {
      throw new BackendError("CONFLICT", "Request conflicts or consultation is busy");
    }
    if (error?.code === "22023") throw new BackendError("VALIDATION", "Invalid consultation data");
    if (error) throw new BackendError("UNAVAILABLE", "Consultation storage unavailable");
    return data;
  }
  open(id: string, hash: string) {
    return this.rpc("open_web_chat", { p_id: id, p_hash: hash, p_integration: this.integration });
  }
  async authenticate(id: string, hash: string): Promise<VisitorSession> {
    const { data, error } = await this.client.from("web_chat_sessions")
      .select("id,conversation_id,expires_at").eq("id", id).eq("token_hash", hash)
      .eq("integration_key", this.integration).gt("expires_at", new Date().toISOString())
      .maybeSingle();
    if (error) throw new BackendError("UNAVAILABLE", "Session check unavailable");
    if (!data) throw new BackendError("UNAUTHORIZED", "Visitor session is unavailable");
    return { id: data.id, conversationId: data.conversation_id, expiresAt: data.expires_at };
  }
  async history(session: VisitorSession): Promise<ChatTurn[]> {
    const { data, error } = await this.client.from("messages")
      .select("id,direction,content,created_at").eq("conversation_id", session.conversationId)
      .order("created_at").order("id").limit(202).abortSignal(AbortSignal.timeout(3000));
    if (error || !data) throw new BackendError("UNAVAILABLE", "History unavailable");
    return data.map((row) => ({
      id: row.id,
      direction: row.direction,
      content: row.content,
      createdAt: row.created_at,
    }));
  }
  reserve(
    session: VisitorSession,
    hash: string,
    key: string,
    kind: string,
    fingerprint: string,
    content: string | null,
    attempt: string,
  ): Promise<ChatReservation> {
    return this.rpc("reserve_web_chat", {
      p_session: session.id,
      p_hash: hash,
      p_integration: this.integration,
      p_key: key,
      p_kind: kind,
      p_fingerprint: fingerprint,
      p_content: content,
      p_attempt: attempt,
    });
  }
  async draft(
    session: VisitorSession,
    id: string,
  ): Promise<{ description: string; priority: "NORMAL" }> {
    const { data, error } = await this.client.from("web_chat_requests").select("response")
      .eq("id", id).eq("session_id", session.id).eq("kind", "DRAFT").maybeSingle();
    if (error) throw new BackendError("UNAVAILABLE", "Draft check unavailable");
    const draft = data?.response?.draft;
    if (!draft || typeof draft.description !== "string") {
      throw new BackendError("CONFLICT", "Draft unavailable");
    }
    return draft;
  }
  finish(
    session: VisitorSession,
    reservation: ChatReservation,
    attempt: string,
    response: ChatResult,
    reply?: string,
    lead?: Record<string, unknown>,
    draftId?: string,
  ): Promise<ChatResult> {
    return this.rpc("finish_web_chat", {
      p_session: session.id,
      p_operation: reservation.operationId,
      p_attempt: attempt,
      p_response: response,
      p_reply: reply ?? null,
      p_lead: lead ?? null,
      p_draft: draftId ?? null,
    });
  }
  async release(session: VisitorSession, attempt: string) {
    await this.rpc("release_web_chat", { p_session: session.id, p_attempt: attempt });
  }
}
