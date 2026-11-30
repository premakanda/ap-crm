import { BackendError, dateTime } from "./errors.ts";
import type { Lead, LeadStatus, Message } from "./models.ts";

const transitions: Record<LeadStatus, readonly LeadStatus[]> = {
  NEW: ["QUALIFICATION", "CANCELLED"],
  QUALIFICATION: ["NEGOTIATION", "CANCELLED"],
  NEGOTIATION: ["QUALIFICATION", "SCHEDULED", "CANCELLED"],
  SCHEDULED: ["NEGOTIATION", "IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED", "CANCELLED"],
  COMPLETED: [],
  CANCELLED: [],
};

export function transitionLead(
  lead: Lead,
  target: LeadStatus,
  dates: { scheduledAt?: string; completedAt?: string },
): Lead {
  if (!transitions[lead.status]?.includes(target)) {
    throw new BackendError("CONFLICT", "Lead transition is not allowed");
  }
  const scheduledAt = dates.scheduledAt ?? lead.scheduledAt;
  const completedAt = dates.completedAt ?? lead.completedAt;
  if (target === "SCHEDULED") dateTime(scheduledAt, "scheduledAt");
  if (target === "COMPLETED") dateTime(completedAt, "completedAt");
  return { ...lead, status: target, scheduledAt, completedAt };
}

export function validateMessage(message: Message): void {
  if (message.direction === "INBOUND") {
    if (
      message.authorType !== "CUSTOMER" || message.deliveryStatus !== null ||
      message.authorProfileId !== null ||
      (message.channel === "TELEGRAM" && !message.externalMessageId)
    ) {
      throw new BackendError("VALIDATION", "Invalid incoming message");
    }
  } else if (message.direction === "OUTBOUND") {
    if (
      !["STAFF", "SYSTEM"].includes(message.authorType) ||
      !["PENDING", "SENT", "FAILED"].includes(message.deliveryStatus ?? "") ||
      (message.authorType === "STAFF") !== (message.authorProfileId !== null)
    ) {
      throw new BackendError("VALIDATION", "Invalid outgoing message");
    }
  } else {
    throw new BackendError("VALIDATION", "Invalid message direction");
  }
}

export function sameMessage(left: Message, right: Message): boolean {
  return left.conversationId === right.conversationId &&
    left.channel === right.channel && left.direction === right.direction &&
    left.authorType === right.authorType && left.authorProfileId === right.authorProfileId &&
    left.content === right.content && left.externalMessageId === right.externalMessageId &&
    left.deliveryStatus === right.deliveryStatus;
}
