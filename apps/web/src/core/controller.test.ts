import { expect, it, vi } from 'vitest'
import { CrmController } from './controller'
import { data, fixture } from './fixture'
import { parseRoute } from './model'
import { readPending, reservePending } from './pending'
const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
it('ignores a late snapshot after signout', async () => {
  const f = fixture()
  let finish!: (value: typeof data) => void
  vi.mocked(f.api.snapshot).mockImplementation(() =>
    new Promise((resolve) => {
      finish = resolve
    })
  )
  const c = new CrmController(f.api)
  const stop = c.start()
  await tick()
  await c.signOut()
  finish(data)
  await tick()
  expect(c.getState().phase).toBe('signedOut')
  expect(c.getState().data.customers).toHaveLength(0)
  stop()
})
it('refetches when an event arrives while a snapshot is in flight', async () => {
  const f = fixture()
  let finish!: (value: typeof data) => void
  vi.mocked(f.api.snapshot).mockImplementationOnce(() =>
    new Promise((resolve) => {
      finish = resolve
    })
  )
  const c = new CrmController(f.api)
  const stop = c.start()
  await tick()
  f.change()
  finish(data)
  await tick()
  expect(f.api.snapshot).toHaveBeenCalledTimes(2)
  stop()
})
it('revoked profile clears already visible data', async () => {
  const f = fixture()
  const c = new CrmController(f.api)
  const stop = c.start()
  await tick()
  expect(c.getState().loaded).toBe(true)
  vi.mocked(f.api.profile).mockResolvedValue(null)
  await c.refresh()
  expect(c.getState().phase).toBe('denied')
  expect(c.getState().data.customers).toHaveLength(0)
  stop()
})
it('invalid routes fall back to Dialogs and reject malformed IDs', () => {
  expect(parseRoute('#/unknown')).toEqual({ page: 'dialogs' })
  expect(parseRoute('#/dialogs/<script>')).toEqual({ page: 'dialogs' })
})
it('pending protection rejects malformed storage and prevents another reservation', () => {
  localStorage.clear()
  localStorage.setItem('bad', '{}')
  expect(() => readPending(localStorage, 'bad')).toThrow()
  const value = reservePending(localStorage, 'pending')
  expect(readPending(localStorage, 'pending')).toEqual(value)
  expect(() => reservePending(localStorage, 'pending')).toThrow()
  localStorage.clear()
})
