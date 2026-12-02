import { BackendError, dateTime, requireText, requireUuid } from "../domain/errors.ts";
import type {
  Actor,
  ChannelIdentity,
  Conversation,
  Customer,
  Lead,
  LeadStatus,
  Message,
  Priority,
} from "../domain/models.ts";
import { transitionLead, validateMessage } from "../domain/rules.ts";
import type { Clock, IdGenerator, LeadNotifier, Repositories, WebsiteLeadStore } from "./ports.ts";
import { websiteInput } from "./website-input.ts";
import { type AIProvider, assistantPrompt, validateSuggestion } from "./ai-assistant.ts";

export class Crm {
  constructor(
    private readonly repositories: Repositories,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
    private readonly website?: WebsiteLeadStore,
    private readonly websiteAI?: AIProvider,
    private readonly notifications?: LeadNotifier,
  ) {}

  createCustomer(input: { name?: string; phone?: string }) {
    return this.repositories.customers.create(this.customerRecord(input));
  }

  private customerRecord(input: { name?: string; phone?: string }): Customer {
    const now = this.clock.now();
    return {
      id: this.ids.next(),
      name: input.name === undefined ? null : requireText(input.name, "name", 200),
      phone: input.phone === undefined ? null : requireText(input.phone, "phone", 100),
      createdAt: now,
      updatedAt: now,
    };
  }

  findCustomer(id: string) {
    return this.repositories.customers.findById(requireUuid(id, "customerId"));
  }

  async updateCustomer(actor: Actor, id: string, input: { name: unknown; phone: unknown }): Promise<Customer> {
    this.requireStaff(actor);
    const customer = await this.findCustomer(id);
    if (!customer || customer.deletedAt) throw new BackendError("NOT_FOUND", "Customer was not found");
    if (typeof input.name !== "string" || typeof input.phone !== "string") {
      throw new BackendError("VALIDATION", "Invalid customer contacts");
    }
    const name = input.name.trim() ? requireText(input.name, "name", 200) : null;
    let phone = input.phone.trim().replace(/[ ()-]/gu, "");
    if (!/^[+0-9 ()-]*$/u.test(input.phone) || input.phone.length > 40) {
      throw new BackendError("VALIDATION", "Invalid phone");
    }
    if (/^00375\d{9}$/u.test(phone)) phone = "+" + phone.slice(2);
    if (/^375\d{9}$/u.test(phone)) phone = "+" + phone;
    if (/^80\d{9}$/u.test(phone)) phone = "+375" + phone.slice(2);
    if (/^(?:25|29|33|44)\d{7}$/u.test(phone)) phone = "+375" + phone;
    if (phone && !/^\+[1-9]\d{7,14}$/u.test(phone)) throw new BackendError("VALIDATION", "Invalid phone");
    return this.repositories.customers.update({ ...customer, name, phone: phone || null }, customer.updatedAt);
  }

  async deleteCustomer(actor: Actor, id: string): Promise<Customer> {
    this.requireStaff(actor);
    const customer = await this.findCustomer(id);
    if (!customer) throw new BackendError("NOT_FOUND", "Customer was not found");
    if (customer.deletedAt) return customer;
    return this.repositories.customers.update({ ...customer, deletedAt: this.clock.now() }, customer.updatedAt);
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
    const lead = await this.repositories.leads.create(this.leadRecord(input, "CRM"));
    try {
      await this.notifications?.created(lead.id);
    } catch { /* Lead is already committed. */ }
    return lead;
  }

  private leadRecord(
    input: { customerId: string; description: string; priority?: Priority },
    source: "CRM" | "WEBSITE",
  ): Lead {
    const customerId = requireUuid(input.customerId, "customerId");
    const priority = input.priority ?? "NORMAL";
    if (!["NORMAL", "HIGH", "URGENT"].includes(priority)) {
      throw new BackendError("VALIDATION", "Invalid priority");
    }
    const now = this.clock.now();
    return {
      id: this.ids.next(),
      customerId,
      source,
      description: requireText(input.description, "description", 4000),
      priority,
      status: "NEW",
      scheduledAt: null,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
    };
  }

  async submitWebsiteLead(requestId: string, raw: Record<string, unknown>): Promise<void> {
    requireUuid(requestId, "Idempotency-Key");
    if (!this.website) throw new BackendError("INTERNAL", "Website storage is unavailable");
    const { customer, lead } = await this.prepareWebsiteLead(raw);
    const savedId = await this.website.submitOnce(requestId.toLowerCase(), customer, lead);
    if (savedId) {
      try {
        await this.notifications?.created(savedId);
      } catch { /* Never reject a saved lead. */ }
    }
  }

  async prepareWebsiteLead(raw: Record<string, unknown>, customerId?: string) {
    const input = websiteInput(raw);
    const customer = this.customerRecord(input);
    if (customerId) customer.id = requireUuid(customerId, "customerId");
    const lead: Lead = {
      ...this.leadRecord({
        customerId: customer.id,
        description: input.comment || "Обращение с сайта без комментария.",
      }, "WEBSITE"),
      serviceCategory: await this.websiteCategory(input.comment),
    };
    // Reuse CRM creation rules, but persist both records atomically through one port.
    // No staff identity is fabricated and no public caller may choose source/status.
    return { customer, lead };
  }

  private async websiteCategory(comment: string): Promise<string> {
    if (!comment || !this.websiteAI) return "UNKNOWN";
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // Only comment goes to the explicitly injected local Mock, never name/phone.
      const output = await Promise.race([
        this.websiteAI.generate(assistantPrompt([{ direction: "INBOUND", content: comment }])),
        new Promise<string>((resolve) => {
          timer = setTimeout(() => resolve(""), 250);
        }),
      ]);
      return validateSuggestion(output).category;
    } catch {
      return "UNKNOWN";
    } finally {
      clearTimeout(timer);
    }
  }

  async changeLeadStatus(
    actor: Actor,
    id: string,
    target: LeadStatus,
    dates: { scheduledAt?: string; completedAt?: string } = {},
  ): Promise<Lead> {
    this.requireStaff(actor);
    const lead = await this.repositories.leads.findById(requireUuid(id, "leadId"));
    if (!lead || lead.deletedAt) throw new BackendError("NOT_FOUND", "Lead was not found");
    if (dates.scheduledAt !== undefined) dateTime(dates.scheduledAt, "scheduledAt");
    if (dates.completedAt !== undefined) dateTime(dates.completedAt, "completedAt");
    return this.repositories.leads.update(transitionLead(lead, target, dates), lead.updatedAt);
  }

  async changeLeadPriority(actor: Actor, id: string, priority: Priority): Promise<Lead> {
    this.requireStaff(actor);
    if (!["NORMAL", "HIGH", "URGENT"].includes(priority)) {
      throw new BackendError("VALIDATION", "Invalid priority");
    }
    const lead = await this.repositories.leads.findById(requireUuid(id, "leadId"));
    if (!lead || lead.deletedAt) throw new BackendError("NOT_FOUND", "Lead was not found");
    return this.repositories.leads.update({ ...lead, priority }, lead.updatedAt);
  }

  async deleteLead(actor: Actor, id: string): Promise<Lead> {
    this.requireStaff(actor);
    const lead = await this.repositories.leads.findById(requireUuid(id, "leadId"));
    if (!lead) throw new BackendError("NOT_FOUND", "Lead was not found");
    if (lead.deletedAt) return lead;
    return this.repositories.leads.update({ ...lead, deletedAt: this.clock.now() }, lead.updatedAt);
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
