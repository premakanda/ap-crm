import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from './App'
import { data, fixture } from './core/fixture'
import { pendingKey } from './core/pending'
afterEach(() => {
  cleanup()
  localStorage.clear()
  window.location.hash = ''
  vi.restoreAllMocks()
})
async function ready() {
  const result = fixture()
  render(<App api={result.api} />)
  await screen.findByRole('heading', { name: 'Диалоги', level: 1 })
  return result
}
async function route(hash: string) {
  await act(async () => {
    window.location.hash = hash
    window.dispatchEvent(new HashChangeEvent('hashchange'))
  })
}
it('shows configuration state without a configured connection', () => {
  render(<App api={null} />)
  expect(screen.getByRole('heading', { name: 'Подключение к локальной CRM' })).toBeTruthy()
})
it('protects all routes and signs in with staff credentials', async () => {
  const f = fixture()
  vi.mocked(f.api.session).mockResolvedValue(null)
  window.location.hash = '#/leads'
  render(<App api={f.api} />)
  await screen.findByRole('heading', { name: 'Вход в CRM' })
  expect(f.api.snapshot).not.toHaveBeenCalled()
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'staff@example.invalid' } })
  fireEvent.change(screen.getByLabelText('Пароль'), { target: { value: 'synthetic' } })
  fireEvent.click(screen.getByRole('button', { name: /Войти в рабочую/ }))
  await screen.findByRole('heading', { name: 'Заявки', level: 1 })
  expect(f.api.signIn).toHaveBeenCalledWith('staff@example.invalid', 'synthetic')
})
it('denies users without staff profile before reading business tables', async () => {
  const f = fixture()
  vi.mocked(f.api.profile).mockResolvedValue(null)
  render(<App api={f.api} />)
  await screen.findByRole('heading', { name: 'Доступ не предоставлен' })
  expect(f.api.snapshot).not.toHaveBeenCalled()
})
it('opens Dialogs first, navigates customers and dashboard, clears data on logout', async () => {
  await ready()
  await screen.findByText('Тестовый клиент')
  await route('#/customers/customer-1')
  await screen.findByRole('heading', { name: 'Клиенты', level: 1 })
  expect(screen.getByText('Телефон')).toBeTruthy()
  await route('#/dashboard')
  await screen.findByText('Открытые диалоги')
  fireEvent.click(screen.getByRole('button', { name: 'Выйти' }))
  await screen.findByRole('heading', { name: 'Вход в CRM' })
  expect(screen.queryByText('Тестовый клиент')).toBeNull()
})
it('reads a dialog and sends one explicit reply with a persisted operation ID', async () => {
  const f = await ready()
  await route('#/dialogs/dialog-1')
  const input = await screen.findByLabelText('Ответ клиенту')
  fireEvent.change(input, { target: { value: 'Тестовый ответ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Отправить' }))
  await screen.findByText('Сообщение отправлено')
  expect(f.api.send).toHaveBeenCalledTimes(1)
  expect(f.api.send).toHaveBeenCalledWith(
    expect.objectContaining({ conversationId: 'dialog-1', content: 'Тестовый ответ' }),
  )
  expect(localStorage.getItem(pendingKey('staff-1', 'dialog-1'))).not.toContain('Тестовый ответ')
})
it('blocks automatic or blind retries after an uncertain result, including remount', async () => {
  const f = await ready()
  vi.mocked(f.api.send).mockRejectedValue(new Error('Неопределённый результат'))
  await route('#/dialogs/dialog-1')
  fireEvent.change(await screen.findByLabelText('Ответ клиенту'), { target: { value: 'Тест' } })
  fireEvent.click(screen.getByRole('button', { name: 'Отправить' }))
  await screen.findByText(/Результат отправки не подтверждён/)
  expect(screen.queryByRole('button', { name: 'Отправить' })).toBeNull()
  await route('#/customers')
  await route('#/dialogs/dialog-1')
  await screen.findByText(/Результат отправки не подтверждён/)
  fireEvent.click(screen.getByRole('button', { name: 'Проверить статус' }))
  expect(f.api.send).toHaveBeenCalledTimes(1)
})
it('recovers a failed load and shows realtime messages without duplicates after reconnect', async () => {
  const f = fixture()
  vi.mocked(f.api.snapshot).mockRejectedValueOnce(new Error('offline'))
  render(<App api={f.api} />)
  await screen.findByRole('alert')
  fireEvent.click(screen.getByRole('button', { name: 'Обновить' }))
  await screen.findByText('Тестовый клиент')
  await route('#/dialogs/dialog-1')
  vi.mocked(f.api.snapshot).mockResolvedValue({
    ...data,
    messages: [...data.messages, ...data.messages, {
      ...data.messages[0],
      id: 'message-2',
      content: 'Новое сообщение',
    }],
  })
  await act(async () => f.connection('online'))
  await within(screen.getByRole('log')).findByText('Новое сообщение')
  expect(within(screen.getByRole('log')).getAllByText('Синтетическое обращение').length).toBe(1)
  await act(async () => f.change())
  await waitFor(() =>
    expect(within(screen.getByRole('log')).getAllByText('Новое сообщение').length).toBe(1)
  )
})
it('creates a lead through backend API rather than browser table writes', async () => {
  const f = await ready()
  await screen.findByText('Тестовый клиент')
  fireEvent.click(screen.getByRole('button', { name: 'Создать заявку' }))
  fireEvent.change(screen.getByLabelText('Описание работ'), {
    target: { value: 'Синтетические работы' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить заявку' }))
  await waitFor(() =>
    expect(f.api.createLead).toHaveBeenCalledWith({
      customerId: 'customer-1',
      description: 'Синтетические работы',
      priority: 'NORMAL',
    })
  )
})
it('shows FAILED delivery and never sends a second request automatically', async () => {
  const f = await ready()
  vi.mocked(f.api.send).mockImplementation(async (input) => ({
    messageId: input.requestId,
    deliveryStatus: 'FAILED',
    externalMessageId: null,
  }))
  await route('#/dialogs/dialog-1')
  fireEvent.change(await screen.findByLabelText('Ответ клиенту'), {
    target: { value: 'Тестовый ответ' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Отправить' }))
  await screen.findByRole('alert')
  expect(f.api.send).toHaveBeenCalledTimes(1)
})
it('requires work date for SCHEDULED and delegates status changes to the backend', async () => {
  const f = fixture()
  vi.mocked(f.api.snapshot).mockResolvedValue({
    ...data,
    leads: [{
      id: 'lead-1',
      customer_id: 'customer-1',
      description: 'Тестовая заявка',
      status: 'NEGOTIATION',
      priority: 'HIGH',
      estimated_price: null,
      agreed_price: null,
      scheduled_at: null,
      completed_at: null,
      created_at: '2026-01-01T12:00:00Z',
    }],
  })
  window.location.hash = '#/leads/lead-1'
  render(<App api={f.api} />)
  fireEvent.change(await screen.findByLabelText('Новый статус'), { target: { value: 'SCHEDULED' } })
  const date = screen.getByLabelText('Дата и время работ') as HTMLInputElement
  expect(date.required).toBe(true)
  fireEvent.change(date, { target: { value: '2026-12-01T12:00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Изменить статус' }))
  await waitFor(() =>
    expect(f.api.changeLead).toHaveBeenCalledWith(
      expect.objectContaining({
        leadId: 'lead-1',
        status: 'SCHEDULED',
        scheduledAt: expect.any(String),
      }),
    )
  )
})
