import type {
  Actor,
  ChannelIdentity,
  Conversation,
  Customer,
  Lead,
  Message,
} from "../domain/models.ts";

export interface CustomerRepository {
  update(customer: Customer, expectedUpdatedAt: string): Promise<Customer>;
  findById(id: string): Promise<Customer | null>;
  findByChannel(identity: ChannelIdentity): Promise<Customer | null>;
  create(customer: Customer): Promise<Customer>;
}
export interface ConversationRepository {
  findById(id: string): Promise<Conversation | null>;
  findByChannel(identity: ChannelIdentity): Promise<Conversation | null>;
  create(conversation: Conversation): Promise<Conversation>;
  update(conversation: Conversation, expectedUpdatedAt: string): Promise<Conversation>;
}
export interface MessageRepository {
  saveOnce(message: Message): Promise<Message>;
}
export interface LeadRepository {
  findById(id: string): Promise<Lead | null>;
  create(lead: Lead): Promise<Lead>;
  update(lead: Lead, expectedUpdatedAt: string): Promise<Lead>;
}
export interface StaffRepository {
  findById(id: string): Promise<Actor | null>;
}
export interface Clock {
  now(): string;
}
export interface IdGenerator {
  next(): string;
}
export interface Repositories {
  customers: CustomerRepository;
  conversations: ConversationRepository;
  messages: MessageRepository;
  leads: LeadRepository;
}
export interface WebsiteLeadStore {
  submitOnce(requestId: string, customer: Customer, lead: Lead): Promise<string | void>;
}
export interface LeadNotifier {
  created(leadId: string): Promise<void>;
}
