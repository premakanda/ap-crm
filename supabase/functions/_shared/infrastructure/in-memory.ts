import { BackendError } from "../domain/errors.ts";
import type { ChannelIdentity, Conversation, Customer, Lead, Message } from "../domain/models.ts";
import { sameMessage } from "../domain/rules.ts";
import type { Repositories } from "../application/ports.ts";

function store<T extends { id: string; updatedAt: string }>() {
  const rows = new Map<string, T>();
  function copy(row: T): T {
    return structuredClone(row);
  }
  return {
    rows,
    find(id: string): Promise<T | null> {
      const row = rows.get(id);
      return Promise.resolve(row ? copy(row) : null);
    },
    create(row: T): Promise<T> {
      if (rows.has(row.id)) throw new BackendError("CONFLICT", "Record already exists");
      rows.set(row.id, copy(row));
      return Promise.resolve(copy(row));
    },
    update(row: T, expectedUpdatedAt: string): Promise<T> {
      const current = rows.get(row.id);
      if (!current || current.updatedAt !== expectedUpdatedAt) {
        throw new BackendError("CONFLICT", "Record changed concurrently");
      }
      const updatedAt = new Date(Math.max(Date.now(), Date.parse(current.updatedAt) + 1))
        .toISOString();
      const updated = { ...row, updatedAt };
      rows.set(row.id, copy(updated));
      return Promise.resolve(copy(updated));
    },
  };
}

export class InMemoryRepositories implements Repositories {
  readonly customerStore = store<Customer>();
  readonly conversationStore = store<Conversation>();
  readonly messageStore = store<Message>();
  readonly leadStore = store<Lead>();
  readonly channelCustomers = new Map<string, string>();

  readonly customers = {
    findById: (id: string) => this.customerStore.find(id),
    findByChannel: (identity: ChannelIdentity) => {
      const id = this.channelCustomers.get(JSON.stringify(identity));
      return id ? this.customerStore.find(id) : Promise.resolve(null);
    },
    create: (customer: Customer) => this.customerStore.create(customer),
    update: (customer: Customer, version: string) => this.customerStore.update(customer, version),
  };

  readonly conversations = {
    findById: (id: string) => this.conversationStore.find(id),
    findByChannel: (identity: ChannelIdentity) => {
      const row = [...this.conversationStore.rows.values()].find((item) =>
        item.channel === identity.channel && item.integrationKey === identity.integrationKey &&
        item.externalChatId === identity.externalId
      );
      return Promise.resolve(row ? structuredClone(row) : null);
    },
    create: (conversation: Conversation) => {
      const duplicate = [...this.conversationStore.rows.values()].some((row) =>
        conversation.externalChatId !== null && row.channel === conversation.channel &&
        row.integrationKey === conversation.integrationKey &&
        row.externalChatId === conversation.externalChatId
      );
      if (duplicate) throw new BackendError("CONFLICT", "Conversation already exists");
      return this.conversationStore.create(conversation);
    },
    update: (conversation: Conversation, version: string) =>
      this.conversationStore.update(conversation, version),
  };

  readonly messages = {
    saveOnce: (message: Message) => {
      const existing = [...this.messageStore.rows.values()].find((row) =>
        message.externalMessageId !== null && row.conversationId === message.conversationId &&
        row.externalMessageId === message.externalMessageId
      );
      if (existing) {
        if (!sameMessage(existing, message)) {
          throw new BackendError("CONFLICT", "Message identity has different content");
        }
        return Promise.resolve(structuredClone(existing));
      }
      return this.messageStore.create(message);
    },
  };

  readonly leads = {
    findById: (id: string) => this.leadStore.find(id),
    create: (lead: Lead) => this.leadStore.create(lead),
    update: (lead: Lead, version: string) => this.leadStore.update(lead, version),
  };
}
