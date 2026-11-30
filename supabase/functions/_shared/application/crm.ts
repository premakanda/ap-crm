import { BackendError, dateTime, requireText, requireUuid } from "../domain/errors.ts";
import type {
  Actor,
  ChannelIdentity,
  Conversation,
  Lead,
  LeadStatus,
  Message,
  Priority,
} from "../domain/models.ts";
import { transitionLead, validateMessage } from "../domain/rules.ts";
import type { Clock, IdGenerator, Repositories } from "./ports.ts";

export class Crm {
  constructor(
    private readonly repositories: Repositories,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}

  createCustomer(input: { name?: string; phone?: string }) {
    const now = this.clock.now();
    return this.repositories.customers.create({
      id: this.ids.next(),
      name: input.name === undefined ? null : requireText(input.name, "name", 200),
      phone: input.phone === undefined ? null : requireText(input.phone, "phone", 100),
      createdAt: now,
      updatedAt: now,
    });
  }

  findCustomer(id: string) {
    return this.repositories.customers.findById(requireUuid(id, "customerId"));
  }

  findCustomerByChannel(identity: ChannelIdentity) {
    return this.repositories.customers.findByChannel(this.identity(identity));
  }

  findConversation(id: string) {
    return this.repositories.conversations.findById(requireUuid(id, "conversationId"));
  }

  findConversationByChannel(identity: ChannelIdentity) {
    return this.repositories.conversations.findByChannel(this.identity(identity));
  }

  async createConversation(input: {
    customerId: string;
    channel: string;
    integrationKey: string;
    externalChatId?: string;
  }): Promise<Conversation> {
    const customerId = requireUuid(input.customerId, "customerId");
    if (!await this.repositories.customers.findById(customerId)) {
      throw new BackendError("NOT_FOUND", "Customer was not found");
    }
    const channel = this.channel(input.channel);
    if (channel === "TELEGRAM") requireText(input.externalChatId, "externalChatId", 200);
    const now = this.clock.now();
    return this.repositories.conversations.create({
      id: this.ids.next(),
      customerId,
      channel,
      integrationKey: requireText(input.integrationKey, "integrationKey", 200),
      externalChatId: input.externalChatId === undefined
        ? null
        : requireText(input.externalChatId, "externalChatId", 200),
      status: "OPEN",
      closedAt: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  async saveMessage(
    input: Omit<Message, "id" | "createdAt" | "updatedAt" | "channel">,
  ): Promise<Message> {
    const conversation = await this.findConversation(input.conversationId);
    if (!conversation) throw new BackendError("NOT_FOUND", "Conversation was not found");
    requireText(input.content, "content", 16000);
    const now = this.clock.now();
    const message: Message = {
      ...input,
      id: this.ids.next(),
      conversationId: conversation.id,
      channel: conversation.channel,
      content: input.content,
      externalMessageId: input.externalMessageId === null
        ? null
        : requireText(input.externalMessageId, "externalMessageId", 200),
      authorProfileId: input.authorProfileId === null
        ? null
        : requireUuid(input.authorProfileId, "authorProfileId"),
      createdAt: now,
      updatedAt: now,
    };
    validateMessage(message);
    return this.repositories.messages.saveOnce(message);
  }

  async createLead(actor: Actor, input: {
    customerId: string;
    description: string;
    priority?: Priority;
  }): Promise<Lead> {
    this.requireStaff(actor);
    const customerId = requireUuid(input.customerId, "customerId");
    if (!await this.repositories.customers.findById(customerId)) {
      throw new BackendError("NOT_FOUND", "Customer was not found");
    }
    const priority = input.priority ?? "NORMAL";
    if (!["NORMAL", "HIGH", "URGENT"].includes(priority)) {
      throw new BackendError("VALIDATION", "Invalid priority");
    }
    const now = this.clock.now();
    return this.repositories.leads.create({
      id: this.ids.next(),
      customerId,
      source: "CRM",
      description: requireText(input.description, "description", 4000),
      priority,
      status: "NEW",
      scheduledAt: null,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  async changeLeadStatus(
    actor: Actor,
    id: string,
    target: LeadStatus,
    dates: { scheduledAt?: string; completedAt?: string } = {},
  ): Promise<Lead> {
    this.requireStaff(actor);
    const lead = await this.repositories.leads.findById(requireUuid(id, "leadId"));
    if (!lead) throw new BackendError("NOT_FOUND", "Lead was not found");
    if (dates.scheduledAt !== undefined) dateTime(dates.scheduledAt, "scheduledAt");
    if (dates.completedAt !== undefined) dateTime(dates.completedAt, "completedAt");
    return this.repositories.leads.update(transitionLead(lead, target, dates), lead.updatedAt);
  }

  async closeConversation(actor: Actor, id: string): Promise<Conversation> {
    this.requireStaff(actor);
    const conversation = await this.findConversation(id);
    if (!conversation) throw new BackendError("NOT_FOUND", "Conversation was not found");
    if (conversation.status === "CLOSED") return conversation;
    return this.repositories.conversations.update({
      ...conversation,
      status: "CLOSED",
      closedAt: this.clock.now(),
    }, conversation.updatedAt);
  }

  async reopenConversation(actor: Actor, id: string): Promise<Conversation> {
    this.requireStaff(actor);
    const conversation = await this.findConversation(id);
    if (!conversation) throw new BackendError("NOT_FOUND", "Conversation was not found");
    if (conversation.status !== "CLOSED") return conversation;
    return this.repositories.conversations.update({
      ...conversation,
      status: "OPEN",
      closedAt: null,
    }, conversation.updatedAt);
  }

  private requireStaff(actor: Actor) {
    if (!actor?.id || !["ADMIN", "MANAGER"].includes(actor.role)) {
      throw new BackendError("FORBIDDEN", "Staff access is required");
    }
  }

  private channel(value: string): string {
    const channel = requireText(value, "channel", 100);
    if (!/^[A-Z][A-Z0-9_]*$/.test(channel)) throw new BackendError("VALIDATION", "Invalid channel");
    return channel;
  }

  private identity(identity: ChannelIdentity): ChannelIdentity {
    return {
      channel: this.channel(identity.channel),
      integrationKey: requireText(identity.integrationKey, "integrationKey", 200),
      externalId: requireText(identity.externalId, "externalId", 200),
    };
  }
}
