import { expect, it, vi } from 'vitest'
import { supabaseApi } from './supabase'

const stub = vi.hoisted(() => ({
  callbacks: new Map<string, (payload: unknown) => void>(),
  remove: vi.fn(),
}))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => {
    const channel = {
      on: (type: string, filter: { table?: string }, callback: (payload: unknown) => void) => {
        stub.callbacks.set(type === 'system' ? type : filter.table!, callback)
        return channel
      },
      subscribe: (callback: (status: string) => void) => {
        stub.callbacks.set('status', (value) => callback(value as string))
        return channel
      },
    }
    return { channel: () => channel, removeChannel: stub.remove }
  },
}))
it('waits for Postgres readiness, refreshes on leads and resets readiness on reconnect', () => {
  const changed = vi.fn(), connection = vi.fn()
  const stop = supabaseApi('http://127.0.0.1:54321', 'synthetic').watch(changed, connection)
  stub.callbacks.get('status')!('SUBSCRIBED')
  expect(connection).toHaveBeenLastCalledWith('connecting')
  stub.callbacks.get('system')!({ extension: 'postgres_changes', status: 'ok' })
  expect(connection).toHaveBeenLastCalledWith('online')
  stub.callbacks.get('leads')!({ eventType: 'INSERT' })
  expect(changed).toHaveBeenCalledOnce()
  stub.callbacks.get('status')!('CHANNEL_ERROR')
  expect(connection).toHaveBeenLastCalledWith('offline')
  stub.callbacks.get('status')!('SUBSCRIBED')
  expect(connection).toHaveBeenLastCalledWith('connecting')
  stop()
  connection.mockClear()
  stub.callbacks.get('system')!({ extension: 'postgres_changes', status: 'ok' })
  expect(connection).not.toHaveBeenCalled()
  expect(stub.remove).toHaveBeenCalledOnce()
})
