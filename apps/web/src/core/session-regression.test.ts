import { expect, it, vi } from 'vitest'
import { CrmController } from './controller'
import { AccessError } from './model'
import type { User } from './model'
import { data, fixture, user } from './fixture'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
const flush = async () => {
  await new Promise((resolve) => setTimeout(resolve, 0))
}
async function ready() {
  const f = fixture()
  const unsubscribe = vi.fn()
  const watch = f.api.watch
  f.api.watch = (change, connection) => {
    watch(change, connection)
    return unsubscribe
  }
  const controller = new CrmController(f.api)
  const stop = controller.start()
  await flush()
  return { ...f, controller, stop, unsubscribe }
}
it.each(['resolve', 'reject'] as const)(
  'IR-501 late initial session %s cannot overwrite onAuth',
  async (outcome) => {
    const f = fixture()
    const pending = deferred<User | null>()
    vi.mocked(f.api.session).mockReturnValue(pending.promise)
    const c = new CrmController(f.api)
    const stop = c.start()
    f.auth(user)
    await flush()
    if (outcome === 'resolve') pending.resolve(null)
    else pending.reject(new Error('offline'))
    await flush()
    expect(c.getState().phase).toBe('ready')
    expect(c.getState().loaded).toBe(true)
    stop()
  },
)
it.each(['resolve', 'reject'] as const)(
  'IR-501 retry %s after logout cannot resurrect data or errors',
  async (outcome) => {
    const f = await ready()
    const pending = deferred<User | null>()
    vi.mocked(f.api.session).mockReturnValue(pending.promise)
    f.controller.retry()
    await f.controller.signOut()
    if (outcome === 'resolve') pending.resolve(user)
    else pending.reject(new Error('offline'))
    await flush()
    f.auth(user)
    await flush()
    expect(f.controller.getState()).toMatchObject({
      phase: 'signedOut',
      profile: null,
      user: null,
      error: '',
      loaded: false,
    })
    expect(f.controller.getState().data).toEqual({
      customers: [],
      conversations: [],
      messages: [],
      leads: [],
    })
    f.stop()
  },
)
it('IR-501 latest retry wins and onAuth supersedes a pending retry', async () => {
  const f = await ready()
  const old = deferred<User | null>()
  const latest = deferred<User | null>()
  vi.mocked(f.api.session).mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise)
  f.controller.retry()
  f.controller.retry()
  latest.resolve(null)
  await flush()
  old.resolve(user)
  await flush()
  expect(f.controller.getState().phase).toBe('signedOut')
  f.auth(user)
  await flush()
  expect(f.controller.getState().phase).toBe('ready')
  const retry = deferred<User | null>()
  vi.mocked(f.api.session).mockReturnValueOnce(retry.promise)
  f.controller.retry()
  f.auth(user)
  await flush()
  retry.reject(new Error('stale network error'))
  await flush()
  expect(f.controller.getState().phase).toBe('ready')
  f.stop()
})
it('IR-501 pending logout rejects login and ignores auth events, then permits explicit login', async () => {
  const f = await ready()
  const pending = deferred<void>()
  vi.mocked(f.api.signOut).mockReturnValue(pending.promise)
  const logout = f.controller.signOut()
  f.auth(user)
  await expect(f.controller.signIn('staff@example.invalid', 'synthetic')).rejects.toThrow(
    /завершения выхода/,
  )
  expect(f.api.signIn).not.toHaveBeenCalled()
  expect(f.controller.getState().phase).toBe('signedOut')
  pending.reject(new Error('offline'))
  await logout
  expect(f.controller.getState().error).toContain('Выход не подтверждён')
  await f.controller.signIn('staff@example.invalid', 'synthetic')
  await flush()
  expect(f.controller.getState().phase).toBe('ready')
  expect(f.controller.getState().error).toBe('')
  f.stop()
})
it.each(['unauthorized', 'forbidden'] as const)(
  'IR-502 %s clears profile/data/watch and ignores old realtime callbacks',
  async (kind) => {
    const f = await ready()
    vi.mocked(f.api.snapshot).mockRejectedValueOnce(new AccessError(kind))
    await f.controller.refresh()
    expect(f.controller.getState()).toMatchObject({
      phase: kind === 'unauthorized' ? 'signedOut' : 'denied',
      profile: null,
      user: null,
      loaded: false,
      connection: 'offline',
      syncing: false,
    })
    expect(f.controller.getState().data.customers).toHaveLength(0)
    expect(f.unsubscribe).toHaveBeenCalledTimes(1)
    const calls = vi.mocked(f.api.snapshot).mock.calls.length
    f.connection('online')
    f.change()
    f.auth(user)
    await flush()
    expect(f.api.snapshot).toHaveBeenCalledTimes(calls)
    expect(f.controller.getState().connection).toBe('offline')
    f.stop()
  },
)
it('IR-502 network failure retains data and subscription, missing profile revokes both', async () => {
  const f = await ready()
  vi.mocked(f.api.profile).mockRejectedValueOnce(new Error('network unavailable'))
  await f.controller.refresh()
  expect(f.controller.getState().phase).toBe('ready')
  expect(f.controller.getState().data).toEqual(data)
  expect(f.unsubscribe).not.toHaveBeenCalled()
  expect(f.controller.getState().error).toContain('соединение')
  vi.mocked(f.api.profile).mockResolvedValueOnce(null)
  await f.controller.refresh()
  expect(f.controller.getState().phase).toBe('denied')
  expect(f.controller.getState().profile).toBeNull()
  expect(f.unsubscribe).toHaveBeenCalledTimes(1)
  f.stop()
})
it('IR-502 endpoint authorization failure clears access, stale failure cannot clear a new login', async () => {
  const f = await ready()
  const pending = deferred<unknown>()
  vi.mocked(f.api.createLead).mockReturnValueOnce(pending.promise)
  const oldCommand = f.controller.createLead({
    customerId: 'customer-1',
    description: 'Synthetic',
    priority: 'NORMAL',
  })
  await f.controller.signOut()
  await f.controller.signIn('staff@example.invalid', 'synthetic')
  await flush()
  pending.reject(new AccessError('forbidden'))
  await expect(oldCommand).rejects.toBeInstanceOf(AccessError)
  expect(f.controller.getState().phase).toBe('ready')
  vi.mocked(f.api.createLead).mockRejectedValueOnce(new AccessError('unauthorized'))
  await expect(
    f.controller.createLead({
      customerId: 'customer-1',
      description: 'Synthetic',
      priority: 'NORMAL',
    }),
  ).rejects.toBeInstanceOf(AccessError)
  expect(f.controller.getState().phase).toBe('signedOut')
  expect(f.controller.getState().profile).toBeNull()
  expect(f.controller.getState().data.customers).toHaveLength(0)
  f.stop()
})
it('IR-501 unmounted startup cannot affect the next lifecycle', async () => {
  const f = fixture()
  const old = deferred<User | null>()
  vi.mocked(f.api.session).mockReturnValueOnce(old.promise)
  const c = new CrmController(f.api)
  c.start()()
  const stop = c.start()
  await flush()
  old.reject(new Error('stale startup failure'))
  await flush()
  expect(c.getState().phase).toBe('ready')
  stop()
})
