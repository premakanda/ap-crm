export type LeadStatus =
  | "NEW"
  | "QUALIFICATION"
  | "NEGOTIATION"
  | "SCHEDULED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED";
export type ConversationStatus = "OPEN" | "WAITING_CUSTOMER" | "CLOSED";
export type StaffRole = "ADMIN" | "MANAGER";
export type Priority = "NORMAL" | "HIGH" | "URGENT";

export interface Customer {
  deletedAt?: string | null;
  id: string;
  name: string | null;
  phone: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface ChannelIdentity {
  channel: string;
  integrationKey: string;
  externalId: string;
}
export interface Conversation {
  id: string;
  customerId: string;
  channel: string;
  integrationKey: string;
  externalChatId: string | null;
  status: ConversationStatus;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface Message {
  id: string;
  conversationId: string;
  channel: string;
  direction: "INBOUND" | "OUTBOUND";
  authorType: "CUSTOMER" | "STAFF" | "SYSTEM";
  authorProfileId: string | null;
  content: string;
  externalMessageId: string | null;
  deliveryStatus: "PENDING" | "SENT" | "FAILED" | null;
  createdAt: string;
  updatedAt: string;
}
export interface Lead {
  deletedAt?: string | null;
  serviceCategory?: string | null;
  id: string;
  customerId: string;
  source: string;
  description: string;
  status: LeadStatus;
  priority: Priority;
  scheduledAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface Actor {
  id: string;
  role: StaffRole;
}
