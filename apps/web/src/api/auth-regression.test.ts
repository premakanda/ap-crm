import { afterEach, expect, it, vi } from 'vitest'
import { AccessError } from '../core/model'
const sdk = vi.hoisted(() => ({ getUser: vi.fn(), onAuthStateChange: vi.fn() }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: sdk }) }))
import { apiFailure, supabaseApi } from './supabase'
afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})
it('IR-502 adapter distinguishes authorization failures from unavailable network', async () => {
  for (
    const error of [{ status: 401 }, { code: 'PGRST301' }, { code: 'session_not_found' }, {
      name: 'AuthSessionMissingError',
    }]
  ) expect(apiFailure(error, 'network')).toMatchObject({ kind: 'unauthorized' })
  for (const error of [{ status: 403 }, { code: '42501' }]) {
    expect(apiFailure(error, 'network')).toMatchObject({ kind: 'forbidden' })
  }
  sdk.getUser.mockResolvedValueOnce({
    data: { user: null },
    error: { status: 0, name: 'AuthRetryableFetchError' },
  })
  const api = supabaseApi('http://127.0.0.1:54321', 'synthetic')
  await expect(api.profile('staff-1')).rejects.not.toBeInstanceOf(AccessError)
  sdk.getUser.mockResolvedValueOnce({ data: { user: null }, error: { status: 401 } })
  await expect(api.profile('staff-1')).rejects.toBeInstanceOf(AccessError)
})
it('IR-501 adapter drops superseded delayed auth events and callbacks after unsubscribe', () => {
  vi.useFakeTimers()
  let emit!: (event: string, session: { user: { id: string } } | null) => void
  const unsubscribe = vi.fn()
  sdk.onAuthStateChange.mockImplementation((callback) => {
    emit = callback
    return { data: { subscription: { unsubscribe } } }
  })
  const listener = vi.fn()
  const stop = supabaseApi('http://127.0.0.1:54321', 'synthetic').onAuth(listener)
  emit('SIGNED_IN', { user: { id: 'staff-1' } })
  emit('SIGNED_OUT', null)
  vi.runAllTimers()
  expect(listener).toHaveBeenCalledExactlyOnceWith(null)
  emit('SIGNED_IN', { user: { id: 'staff-1' } })
  stop()
  vi.runAllTimers()
  expect(listener).toHaveBeenCalledTimes(1)
  expect(unsubscribe).toHaveBeenCalledOnce()
})
