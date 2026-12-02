export type Role = 'ADMIN' | 'MANAGER'
export class AccessError extends Error {
  constructor(readonly kind: 'unauthorized' | 'forbidden') {
    super(
      kind === 'unauthorized' ? 'Сессия завершена. Войдите снова.' : 'Доступ сотрудника отозван.',
    )
    this.name = 'AccessError'
  }
}
export type LeadStatus =
  | 'NEW'
  | 'QUALIFICATION'
  | 'NEGOTIATION'
  | 'SCHEDULED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED'
export interface User {
  id: string
  email: string
}
export interface Profile {
  id: string
  role: Role
  display_name: string | null
}
export interface Customer {
  deleted_at?: string | null
  id: string
  name: string | null
  phone: string | null
  created_at: string
}
export interface Conversation {
  id: string
  customer_id: string
  channel: string
  integration_key: string
  external_chat_id: string | null
  status: 'OPEN' | 'WAITING_CUSTOMER' | 'CLOSED'
  updated_at: string
}
export interface Message {
  id: string
  conversation_id: string
  direction: 'INBOUND' | 'OUTBOUND'
  content: string
  delivery_status: 'PENDING' | 'SENT' | 'FAILED' | null
  created_at: string
}
export interface Lead {
  source?: string
  service_category?: AISuggestion['category'] | null
  conversation_id?: string | null
  id: string
  customer_id: string
  description: string
  status: LeadStatus
  priority: 'NORMAL' | 'HIGH' | 'URGENT'
  estimated_price: number | null
  agreed_price: number | null
  scheduled_at: string | null
  completed_at: string | null
  created_at: string
}
export interface Snapshot {
  customers: Customer[]
  conversations: Conversation[]
  messages: Message[]
  leads: Lead[]
}
export interface Reply {
  messageId: string
  deliveryStatus: 'PENDING' | 'SENT' | 'FAILED'
  externalMessageId: string | null
}
export interface AISuggestion {
  leadDraft?: { description: string; priority: Lead['priority'] }
  summary: string
  category: 'HEATING' | 'WATER_SUPPLY' | 'SEWERAGE' | 'PLUMBING_FIXTURES' | 'OTHER' | 'UNKNOWN'
  priority: 'NORMAL' | 'HIGH' | 'URGENT'
  suggestedReply: string
  sources: { documentId: string; sourceKey: string; title: string; chunkIndex: number }[]
}
export type Connection = 'connecting' | 'online' | 'offline'
export interface CrmApi {
  suggestReply(input: { conversationId: string }): Promise<AISuggestion>
  session(): Promise<User | null>
  onAuth(listener: (user: User | null) => void): () => void
  signIn(email: string, password: string): Promise<void>
  signOut(): Promise<void>
  profile(id: string): Promise<Profile | null>
  snapshot(): Promise<Snapshot>
  watch(change: () => void, connection: (state: Connection) => void): () => void
  send(input: { requestId: string; conversationId: string; content: string }): Promise<Reply>
  createLead(
    input: { customerId: string; description: string; priority: Lead['priority'] },
  ): Promise<unknown>
  changeLead(
    input: { leadId: string } & (
      { status: LeadStatus; scheduledAt?: string; completedAt?: string } |
      { action: 'priority'; priority: Lead['priority'] } |
      { action: 'delete' }
    ),
  ): Promise<unknown>
  updateCustomer(input: { customerId: string } & (
    { name: string; phone: string } | { action: 'delete' }
  )): Promise<unknown>
}
export const empty: Snapshot = { customers: [], conversations: [], messages: [], leads: [] }
export const statusNames: Record<LeadStatus, string> = {
  NEW: 'Новая',
  QUALIFICATION: 'Уточнение',
  NEGOTIATION: 'Согласование',
  SCHEDULED: 'Запланирована',
  IN_PROGRESS: 'В работе',
  COMPLETED: 'Завершена',
  CANCELLED: 'Отменена',
}
export const transitions: Record<LeadStatus, LeadStatus[]> = {
  NEW: ['QUALIFICATION', 'CANCELLED'],
  QUALIFICATION: ['NEGOTIATION', 'CANCELLED'],
  NEGOTIATION: ['QUALIFICATION', 'SCHEDULED', 'CANCELLED'],
  SCHEDULED: ['NEGOTIATION', 'IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
}
export const leadGroupNames = {
  NEW: 'Новая', IN_PROGRESS: 'В работе', COMPLETED: 'Выполнена', CANCELLED: 'Отменена',
}
export function leadGroup(status: LeadStatus): keyof typeof leadGroupNames {
  return status === 'NEW' || status === 'COMPLETED' || status === 'CANCELLED' ? status : 'IN_PROGRESS'
}
export const priorityNames = { NORMAL: 'Обычный', HIGH: 'Высокий', URGENT: 'Срочный' }
export const conversationNames = {
  OPEN: 'Открыт',
  WAITING_CUSTOMER: 'Ждём клиента',
  CLOSED: 'Закрыт',
}
export const deliveryNames = {
  PENDING: 'Ожидает подтверждения',
  SENT: 'Отправлено',
  FAILED: 'Не отправлено',
}
export function unique<T extends { id: string }>(rows: T[]): T[] {
  return [...new Map(rows.map((row) => [row.id, row])).values()]
}
export function normalized(data: Snapshot): Snapshot {
  return {
    customers: unique(data.customers),
    conversations: unique(data.conversations),
    leads: unique(data.leads),
    messages: unique(data.messages).sort((a, b) =>
      a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)
    ),
  }
}
export type Page = 'dashboard' | 'dialogs' | 'customers' | 'leads'
export interface Route {
  page: Page
  id?: string
}
export function parseRoute(hash: string): Route {
  const [page, id] = hash.replace(/^#\/?/, '').split('/')
  if (!['dashboard', 'dialogs', 'customers', 'leads'].includes(page)) return { page: 'dialogs' }
  return { page: page as Page, ...(id && /^[a-zA-Z0-9-]+$/.test(id) ? { id } : {}) }
}
