import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from '../App'
import { data, fixture } from '../core/fixture'
afterEach(() => {
  cleanup()
  window.location.hash = ''
})
it('shows a WEBSITE/NEW lead in the existing Leads section without a separate page', async () => {
  const f = fixture()
  const lead = {
    id: 'website-lead',
    customer_id: data.customers[0].id,
    description: 'Синтетическая заявка с сайта',
    source: 'WEBSITE',
    status: 'NEW' as const,
    priority: 'NORMAL' as const,
    estimated_price: null,
    agreed_price: null,
    scheduled_at: null,
    completed_at: null,
    created_at: '2026-12-01T00:00:00Z',
  }
  vi.mocked(f.api.snapshot).mockResolvedValue({ ...data, leads: [lead] })
  window.location.hash = '#/leads'
  render(<App api={f.api} />)
  expect(await screen.findByText(lead.description)).toBeTruthy()
  expect(
    within(screen.getByText(lead.description).closest('li')!).getByText('Новая'),
  ).toBeTruthy()
  expect(f.api.createLead).not.toHaveBeenCalled()
  expect(f.api.send).not.toHaveBeenCalled()
})
