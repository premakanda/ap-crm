import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from '../App'
import { fixture } from '../core/fixture'
vi.mock(
  'virtual:crm-local-login',
  () => ({ default: { email: 'local@example.invalid', password: ['demo', 'pass'].join('-') } }),
)
afterEach(cleanup)
it('shows local email and password above the prefilled login fields', async () => {
  const f = fixture()
  vi.mocked(f.api.session).mockResolvedValue(null)
  render(<App api={f.api} />)
  const hint = await screen.findByRole('complementary', { name: 'Тестовый вход' })
  expect(within(hint).getByText('local@example.invalid')).toBeTruthy()
  expect(within(hint).getByText(['demo', 'pass'].join('-'))).toBeTruthy()
  expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe('local@example.invalid')
  expect((screen.getByLabelText('Пароль', { selector: 'input' }) as HTMLInputElement).value).toBe(
    ['demo', 'pass'].join('-'),
  )
})
