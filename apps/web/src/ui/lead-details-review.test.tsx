import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from '../App'
import { data, fixture } from '../core/fixture'
import type { Lead } from '../core/model'

vi.mock('virtual:crm-local-login', () => ({ default: null }))
afterEach(() => { cleanup(); window.location.hash = '' })
const lead: Lead = {
  id: 'review-lead', customer_id: data.customers[0].id, description: 'Синтетическая заявка',
  status: 'NEW', priority: 'NORMAL', service_category: 'PLUMBING_FIXTURES',
  conversation_id: data.conversations[0].id, estimated_price: null, agreed_price: null,
  scheduled_at: null, completed_at: null, created_at: '2026-12-01T00:00:00Z',
}
it('IR-1223: lead deep link displays phone, category and its consultation', async () => {
  const f = fixture()
  vi.mocked(f.api.snapshot).mockResolvedValue({ ...data, customers: [{ ...data.customers[0], phone: '+999000000123' }], leads: [lead] })
  window.location.hash = '#/leads/' + lead.id
  render(<App api={f.api} />)
  const card = (await screen.findByRole('heading', { name: 'Карточка заявки' })).closest('section')!
  expect(within(card).getByText('+999000000123')).toBeTruthy()
  expect(within(card).getByText('Установка сантехники')).toBeTruthy()
  expect(within(card).getByRole('link', { name: 'Открыть связанную консультацию' }).getAttribute('href')).toBe('#/dialogs/' + lead.conversation_id)
  expect(f.api.send).not.toHaveBeenCalled()
})
it('IR-1223: notification deep link still requires employee authentication', async () => {
  const f = fixture()
  vi.mocked(f.api.session).mockResolvedValue(null)
  window.location.hash = '#/leads/' + lead.id
  render(<App api={f.api} />)
  expect(await screen.findByRole('button', { name: /Войти в рабочую область/ })).toBeTruthy()
  expect(screen.queryByRole('heading', { name: 'Карточка заявки' })).toBeNull()
  expect(f.api.snapshot).not.toHaveBeenCalled()
})
it('IR-1223: older leads safely show missing phone/category and no invented consultation link', async () => {
  const f = fixture()
  vi.mocked(f.api.snapshot).mockResolvedValue({ ...data, leads: [{ ...lead, service_category: null, conversation_id: null }] })
  window.location.hash = '#/leads/' + lead.id
  render(<App api={f.api} />)
  const card = (await screen.findByRole('heading', { name: 'Карточка заявки' })).closest('section')!
  expect(within(card).queryByText('Телефон клиента')).toBeNull()
  expect(within(card).getByText('Не определена')).toBeTruthy()
  expect(within(card).queryByRole('link', { name: 'Открыть связанную консультацию' })).toBeNull()
})
