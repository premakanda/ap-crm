import type { SupabaseClient } from "npm:@supabase/supabase-js@2.49.8";
import { BackendError } from "../domain/errors.ts";
import type {
  Actor,
  ChannelIdentity,
  Conversation,
  Customer,
  Lead,
  Message,
} from "../domain/models.ts";
import { sameMessage } from "../domain/rules.ts";
import type { Repositories, StaffRepository } from "../application/ports.ts";

function toRow(value: object): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key.replace(/[A-Z]/g, (letter) => "_" + letter.toLowerCase()),
      item,
    ]),
  );
}
function fromRow<T>(value: unknown): T {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new BackendError("INTERNAL", "Repository response is invalid");
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase()),
      item,
    ]),
  ) as T;
}
function repositoryError(error: { code?: string }): never {
  if (error.code === "23505") throw new BackendError("CONFLICT", "Record already exists");
  if (error.code === "23503") throw new BackendError("NOT_FOUND", "Related record was not found");
  if (["23514", "23502", "22P02"].includes(error.code ?? "")) {
    throw new BackendError("VALIDATION", "Record violates data constraints");
  }
  throw new BackendError("INTERNAL", "Repository operation failed");
}

export class SupabaseRepositories implements Repositories, StaffRepository {
  constructor(private readonly client: SupabaseClient) {}

  private async find<T>(table: string, id: string): Promise<T | null> {
    const { data, error } = await this.client.from(table).select("*").eq("id", id).maybeSingle();
    if (error) repositoryError(error);
    return data ? fromRow<T>(data) : null;
  }

  private async create<T extends object>(table: string, row: T): Promise<T> {
    const { data, error } = await this.client.from(table).insert(toRow(row)).select("*").single();
    if (error) repositoryError(error);
    return fromRow<T>(data);
  }

  private async update<T extends { id: string }>(
    table: string,
    row: T,
    version: string,
  ): Promise<T> {
    const { data, error } = await this.client.from(table).update(toRow(row))
      .eq("id", row.id).eq("updated_at", version).select("*").maybeSingle();
    if (error) repositoryError(error);
    if (!data) throw new BackendError("CONFLICT", "Record changed concurrently");
    return fromRow<T>(data);
  }

  async findById(id: string): Promise<Actor | null> {
    const profile = await this.find<{ id: string; role: string }>("profiles", id);
    if (!profile || !["ADMIN", "MANAGER"].includes(profile.role)) return null;
    return { id: profile.id, role: profile.role as Actor["role"] };
  }

  readonly customers = {
    findById: (id: string) => this.find<Customer>("customers", id),
    findByChannel: async (identity: ChannelIdentity): Promise<Customer | null> => {
      const { data, error } = await this.client.from("customer_channels").select("customer_id")
        .eq("channel", identity.channel).eq("integration_key", identity.integrationKey)
        .eq("external_user_id", identity.externalId).maybeSingle();
      if (error) repositoryError(error);
      return data ? this.find<Customer>("customers", data.customer_id) : null;
    },
    create: (customer: Customer) => this.create("customers", customer),
    update: (customer: Customer, version: string) => this.update("customers", customer, version),
  };

  readonly conversations = {
    findById: (id: string) => this.find<Conversation>("conversations", id),
    findByChannel: async (identity: ChannelIdentity): Promise<Conversation | null> => {
      const { data, error } = await this.client.from("conversations").select("*")
        .eq("channel", identity.channel).eq("integration_key", identity.integrationKey)
        .eq("external_chat_id", identity.externalId).maybeSingle();
      if (error) repositoryError(error);
      return data ? fromRow<Conversation>(data) : null;
    },
    create: (conversation: Conversation) => this.create("conversations", conversation),
    update: (conversation: Conversation, version: string) =>
      this.update("conversations", conversation, version),
  };

  readonly messages = {
    saveOnce: async (message: Message): Promise<Message> => {
      const { data, error } = await this.client.from("messages")
        .insert(toRow(message)).select("*").single();
      if (!error) return fromRow<Message>(data);
      if (error.code !== "23505" || message.externalMessageId === null) repositoryError(error);
      const existing = await this.client.from("messages").select("*")
        .eq("conversation_id", message.conversationId)
        .eq("external_message_id", message.externalMessageId).maybeSingle();
      if (existing.error) repositoryError(existing.error);
      if (!existing.data) repositoryError(error);
      const stored = fromRow<Message>(existing.data);
      if (!sameMessage(stored, message)) {
        throw new BackendError("CONFLICT", "Message identity has different content");
      }
      return stored;
    },
  };

  readonly leads = {
    findById: (id: string) => this.find<Lead>("leads", id),
    create: (lead: Lead) => this.create("leads", lead),
    update: (lead: Lead, version: string) => this.update("leads", lead, version),
  };
}
