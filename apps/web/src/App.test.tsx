import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { App } from './App'

afterEach(cleanup)

it('показывает рабочую область CRM и пустой список обращений', () => {
  render(<App />)

  const header = screen.getByRole('banner')
  expect(within(header).getByText('AquaPrema CRM')).toBeTruthy()

  const main = screen.getByRole('main')
  expect(within(main).getByRole('heading', { level: 1, name: 'Рабочая область' })).toBeTruthy()

  const requests = within(main).getByRole('region', { name: 'Обращения' })
  expect(within(requests).getByText('Пока нет обращений')).toBeTruthy()
})
