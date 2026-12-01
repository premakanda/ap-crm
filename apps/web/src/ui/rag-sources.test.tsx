import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from '../App'
import { fixture } from '../core/fixture'
afterEach(() => {
  cleanup()
  localStorage.clear()
  window.location.hash = ''
})
it.each([true, false])(
  'RAG sources are visible when present=%s; insertion still requires manual send',
  async (found) => {
    const f = fixture()
    vi.mocked(f.api.suggestReply).mockResolvedValue({
      summary: 'Учебная справка',
      category: 'HEATING',
      priority: 'NORMAL',
      suggestedReply: 'Уточните задачу у сотрудника.',
      sources: found
        ? [{
          documentId: 'document-1',
          sourceKey: 'synthetic/heating',
          title: 'Учебное отопление',
          chunkIndex: 1,
        }]
        : [],
    })
    window.location.hash = '#/dialogs/dialog-1'
    render(<App api={f.api} />)
    fireEvent.click(await screen.findByRole('button', { name: 'AI-помощник' }))
    await screen.findByRole('region', { name: 'Предложение AI' })
    if (found) {
      expect(screen.getByRole('list', { name: 'Источники ответа' }).textContent).toContain(
        'Учебное отопление · synthetic/heating · фрагмент 2',
      )
    } else {expect(
        screen.getByText('Подходящих источников в базе знаний нет. Требуется уточнение.'),
      ).toBeTruthy()}
    fireEvent.click(screen.getByRole('button', { name: 'Вставить в ответ' }))
    expect((screen.getByLabelText('Ответ клиенту') as HTMLTextAreaElement).value).toBe(
      'Уточните задачу у сотрудника.',
    )
    expect(f.api.send).not.toHaveBeenCalled()
    expect(f.api.createLead).not.toHaveBeenCalled()
    expect(f.api.changeLead).not.toHaveBeenCalled()
  },
)
