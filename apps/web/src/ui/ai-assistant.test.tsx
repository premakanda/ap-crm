import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from '../App'
import { fixture } from '../core/fixture'
afterEach(() => {
  cleanup()
  localStorage.clear()
  window.location.hash = ''
})
it('AI only suggests; applying and editing a draft never sends until the explicit send action', async () => {
  const f = fixture()
  window.location.hash = '#/dialogs/dialog-1'
  render(<App api={f.api} />)
  const input = await screen.findByLabelText('Ответ клиенту') as HTMLTextAreaElement
  expect(f.api.suggestReply).not.toHaveBeenCalled()
  fireEvent.change(input, { target: { value: 'Мой черновик' } })
  fireEvent.click(screen.getByRole('button', { name: 'AI-помощник' }))
  await screen.findByRole('region', { name: 'Предложение AI' })
  expect(f.api.suggestReply).toHaveBeenCalledExactlyOnceWith({ conversationId: 'dialog-1' })
  expect(input.value).toBe('Мой черновик')
  fireEvent.click(screen.getByRole('button', { name: 'Заменить текст ответа' }))
  expect(input.value).toBe('Уточните, пожалуйста, какие работы требуются.')
  expect(f.api.send).not.toHaveBeenCalled()
  expect(f.api.createLead).not.toHaveBeenCalled()
  expect(f.api.changeLead).not.toHaveBeenCalled()
  fireEvent.change(input, { target: { value: 'Отредактированный ответ сотрудника' } })
  fireEvent.click(screen.getByRole('button', { name: 'Отправить' }))
  await waitFor(() =>
    expect(f.api.send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        conversationId: 'dialog-1',
        content: 'Отредактированный ответ сотрудника',
      }),
    )
  )
})
it('AI failure preserves the current draft, and a reply cannot be applied during an active send', async () => {
  const f = fixture()
  window.location.hash = '#/dialogs/dialog-1'
  render(<App api={f.api} />)
  const input = await screen.findByLabelText('Ответ клиенту') as HTMLTextAreaElement
  fireEvent.change(input, { target: { value: 'Мой черновик' } })
  vi.mocked(f.api.suggestReply).mockRejectedValueOnce(new Error('AI временно недоступен'))
  fireEvent.click(screen.getByRole('button', { name: 'AI-помощник' }))
  await screen.findByRole('alert')
  expect(input.value).toBe('Мой черновик')
  expect(f.api.send).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'AI-помощник' }))
  const apply = await screen.findByRole('button', {
    name: 'Заменить текст ответа',
  }) as HTMLButtonElement
  let finish!: () => void
  vi.mocked(f.api.send).mockImplementation((input) =>
    new Promise((resolve) => {
      finish = () =>
        resolve({ messageId: input.requestId, deliveryStatus: 'PENDING', externalMessageId: null })
    })
  )
  fireEvent.click(screen.getByRole('button', { name: 'Отправить' }))
  expect(apply.disabled).toBe(true)
  fireEvent.click(apply)
  expect(input.value).toBe('Мой черновик')
  await act(async () => finish())
})
