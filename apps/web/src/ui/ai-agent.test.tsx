import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from '../App'
import { data, fixture } from '../core/fixture'
afterEach(() => {
  cleanup()
  localStorage.clear()
  window.location.hash = ''
})
it('AI draft opens the existing form; only an explicit save creates a lead and never sends', async () => {
  const f = fixture()
  const base = await f.api.suggestReply({ conversationId: 'dialog-1' })
  vi.mocked(f.api.suggestReply).mockResolvedValue({
    ...base,
    leadDraft: { description: 'Синтетическая заявка', priority: 'HIGH' },
  })
  window.location.hash = '#/dialogs/dialog-1'
  render(<App api={f.api} />)
  fireEvent.click(await screen.findByRole('button', { name: 'AI-помощник' }))
  const open = await screen.findByRole('button', { name: 'Открыть черновик заявки' })
  expect(f.api.createLead).not.toHaveBeenCalled()
  expect(f.api.send).not.toHaveBeenCalled()
  fireEvent.click(open)
  const description = await screen.findByLabelText('Описание работ') as HTMLTextAreaElement
  expect(description.value).toBe('Синтетическая заявка')
  expect((screen.getByLabelText('Приоритет') as HTMLSelectElement).value).toBe('HIGH')
  expect((screen.getByLabelText('Клиент') as HTMLSelectElement).value).toBe(
    data.conversations[0].customer_id,
  )
  expect(f.api.createLead).not.toHaveBeenCalled()
  expect((open as HTMLButtonElement).disabled).toBe(true)
  fireEvent.change(description, { target: { value: 'Проверено сотрудником' } })
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить заявку' }))
  await waitFor(() =>
    expect(f.api.createLead).toHaveBeenCalledExactlyOnceWith({
      customerId: data.conversations[0].customer_id,
      description: 'Проверено сотрудником',
      priority: 'HIGH',
    })
  )
  expect(f.api.send).not.toHaveBeenCalled()
})
