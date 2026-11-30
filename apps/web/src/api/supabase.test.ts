import { afterEach, expect, it, vi } from 'vitest'
import { configuredApi } from './supabase'
afterEach(() => vi.unstubAllEnvs())
it('requires explicit local configuration', () => {
  vi.stubEnv('VITE_SUPABASE_URL', '')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '')
  expect(configuredApi()).toBeNull()
})
it('rejects remote URLs before creating a client', () => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'synthetic')
  expect(() => configuredApi()).toThrow(/локальный/)
})
it('rejects server credentials even for a local URL', () => {
  vi.stubEnv('VITE_SUPABASE_URL', 'http://127.0.0.1:54321')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', ['sb', 'secret', 'synthetic'].join('_'))
  expect(() => configuredApi()).toThrow(/Серверный/)
  const payload = btoa(JSON.stringify({ role: 'service_role' }))
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'eyJ.' + payload + '.synthetic')
  expect(() => configuredApi()).toThrow(/публичный/)
})
