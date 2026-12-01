import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from '../App'
import { data, fixture } from '../core/fixture'
import type { Reply } from '../core/model'
import { pendingKey } from '../core/pending'

afterEach(() => {
  cleanup()
  localStorage.clear()
  window.location.hash = ''
})
async function sending() {
  const f = fixture()
  let finish!: (reply: Reply) => void
  vi.mocked(f.api.send).mockImplementation(() =>
    new Promise((resolve) => {
      finish = resolve
    })
  )
  window.location.hash = '#/dialogs/dialog-1'
  render(<App api={f.api} />)
  fireEvent.change(await screen.findByLabelText('Ответ клиенту'), {
    target: { value: 'Синтетический ответ' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Отправить' }))
  await waitFor(() => expect(f.api.send).toHaveBeenCalledOnce())
  const id = vi.mocked(f.api.send).mock.calls[0][0].requestId
  return { ...f, id, finish }
}
it('IR-503 active send cannot be unlocked or submitted again', async () => {
  const f = await sending()
  const unlock = screen.getByRole('button', {
    name: 'Я проверил чат — продолжить',
  }) as HTMLButtonElement
  expect(unlock.disabled).toBe(true)
  fireEvent.click(unlock)
  expect(JSON.parse(localStorage.getItem(pendingKey('staff-1', 'dialog-1'))!).requestId).toBe(f.id)
  fireEvent.submit(screen.getByLabelText('Ответ клиенту').closest('form')!)
  expect(f.api.send).toHaveBeenCalledOnce()
  await act(async () =>
    f.finish({ messageId: f.id, deliveryStatus: 'PENDING', externalMessageId: null })
  )
  await waitFor(() => expect(unlock.disabled).toBe(false))
})
it.each(['SENT', 'FAILED'] as const)(
  'IR-503 latest DB %s wins over delayed HTTP PENDING',
  async (status) => {
    const f = await sending()
    vi.mocked(f.api.snapshot).mockResolvedValue({
      ...data,
      messages: [...data.messages, {
        id: f.id,
        conversation_id: 'dialog-1',
        direction: 'OUTBOUND',
        content: 'Синтетический ответ',
        delivery_status: status,
        created_at: '2026-01-02T12:00:00Z',
      }],
    })
    await act(async () => f.change())
    await within(screen.getByRole('log')).findByText(
      status === 'SENT' ? 'Отправлено' : 'Не отправлено',
    )
    expect((screen.getByRole('button', { name: 'Отправляем…' }) as HTMLButtonElement).disabled)
      .toBe(true)
    await act(async () =>
      f.finish({ messageId: f.id, deliveryStatus: 'PENDING', externalMessageId: null })
    )
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Я проверил чат — продолжить' })).toBeNull()
    )
    if (status === 'SENT') expect(screen.getByText('Сообщение отправлено')).toBeTruthy()
    expect(f.api.send).toHaveBeenCalledOnce()
  },
)
