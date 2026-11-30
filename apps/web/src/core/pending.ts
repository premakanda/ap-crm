export interface Pending {
  requestId: string
  createdAt: string
}
export function pendingKey(userId: string, conversationId: string) {
  return 'ap-crm-pending:' + userId + ':' + conversationId
}
export function readPending(storage: Storage, key: string): Pending | null {
  try {
    const raw = storage.getItem(key)
    if (!raw) return null
    const value = JSON.parse(raw)
    if (typeof value.requestId !== 'string' || typeof value.createdAt !== 'string') {
      throw new Error()
    }
    return value
  } catch {
    throw new Error(
      'Не удалось проверить предыдущую отправку. Не отправляйте сообщение повторно, пока не проверите чат.',
    )
  }
}
export function reservePending(storage: Storage, key: string): Pending {
  if (readPending(storage, key)) throw new Error('Предыдущая отправка ещё не подтверждена.')
  const value = { requestId: crypto.randomUUID(), createdAt: new Date().toISOString() }
  try {
    storage.setItem(key, JSON.stringify(value))
  } catch {
    throw new Error('Не удалось сохранить защиту от повторной отправки. Сообщение не отправлено.')
  }
  return value
}
