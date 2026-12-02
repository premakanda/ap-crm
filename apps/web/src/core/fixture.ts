import { vi } from 'vitest'
import type { Connection, CrmApi, Snapshot, User } from './model'
export const user = { id: 'staff-1', email: 'staff@example.invalid' }
export const data: Snapshot = {
  customers: [{
    id: 'customer-1',
    name: 'Тестовый клиент',
    phone: null,
    created_at: '2026-01-01T12:00:00Z',
  }],
  conversations: [{
    id: 'dialog-1',
    customer_id: 'customer-1',
    channel: 'TELEGRAM',
    integration_key: 'synthetic-sprint04',
    external_chat_id: '123',
    status: 'OPEN',
    updated_at: '2026-01-01T12:00:00Z',
  }],
  messages: [{
    id: 'message-1',
    conversation_id: 'dialog-1',
    direction: 'INBOUND',
    content: 'Синтетическое обращение',
    delivery_status: null,
    created_at: '2026-01-01T12:00:00Z',
  }],
  leads: [],
}
export function fixture() {
  let auth: (value: User | null) => void = () => {}
  let change = () => {}
  let connection: (value: Connection) => void = () => {}
  const api: CrmApi = {
    suggestReply: vi.fn(async () => ({
      summary: 'Синтетическое обращение',
      category: 'UNKNOWN' as const,
      priority: 'NORMAL' as const,
      suggestedReply: 'Уточните, пожалуйста, какие работы требуются.',
      sources: [],
    })),
    session: vi.fn(async () => user),
    onAuth: (listener) => {
      auth = listener
      return vi.fn()
    },
    signIn: vi.fn(async () => {
      auth(user)
    }),
    signOut: vi.fn(async () => {
      auth(null)
    }),
    profile: vi.fn(async () => ({
      ...user,
      role: 'MANAGER' as const,
      display_name: 'Тестовый менеджер',
    })),
    snapshot: vi.fn(async () => structuredClone(data)),
    watch: (listener, status) => {
      change = listener
      connection = status
      return vi.fn()
    },
    send: vi.fn(async (input) => ({
      messageId: input.requestId,
      deliveryStatus: 'SENT' as const,
      externalMessageId: 'synthetic',
    })),
    createLead: vi.fn(async () => ({})),
    changeLead: vi.fn(async () => ({})),
    updateCustomer: vi.fn(async () => ({})),
  }
  return {
    api,
    auth: (value: User | null) => auth(value),
    change: () => change(),
    connection: (value: Connection) => connection(value),
  }
}
