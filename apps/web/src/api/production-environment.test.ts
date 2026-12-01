import { expect, it } from 'vitest'
import { frontendEnvironment } from '../core/environment'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
const hosting = JSON.parse(
  readFileSync(resolve(process.cwd(), '../../vercel.json'), 'utf8'),
) as {
  git: { deploymentEnabled: boolean }
  headers: { headers: { key: string; value: string }[] }[]
}

const publicKey = 'sb_publishable_synthetic_test_only'
it('separates local development and exact HTTPS production projects; rejects server keys and URL injection', () => {
  expect(frontendEnvironment('development', 'http://127.0.0.1:54321', publicKey)).toBe(
    'http://127.0.0.1:54321',
  )
  expect(frontendEnvironment('production', 'https://synthetic.supabase.co', publicKey)).toBe(
    'https://synthetic.supabase.co',
  )
  for (
    const url of [
      'http://127.0.0.1:54321',
      'http://synthetic.supabase.co',
      'https://synthetic.supabase.co.evil.example',
      'https://synthetic.supabase.co/path',
      'https://user:pass@synthetic.supabase.co',
      'https://synthetic.supabase.co?x=1',
    ]
  ) expect(() => frontendEnvironment('production', url, publicKey)).toThrow()
  expect(() => frontendEnvironment('development', 'https://synthetic.supabase.co', publicKey))
    .toThrow()
  expect(() => frontendEnvironment('unknown', 'https://synthetic.supabase.co', publicKey)).toThrow()
  expect(() =>
    frontendEnvironment(
      'production',
      'https://synthetic.supabase.co',
      ['sb', 'secret', 'synthetic'].join('_'),
    )
  ).toThrow()
  const payload = btoa(JSON.stringify({ role: 'service_role' }))
  expect(() =>
    frontendEnvironment(
      'production',
      'https://synthetic.supabase.co',
      'eyJ.' + payload + '.synthetic',
    )
  ).toThrow()
})
it('hosting blocks framing, MIME sniffing, referrer leaks and automatic Git deployments', () => {
  expect(hosting.git.deploymentEnabled).toBe(false)
  const headers = Object.fromEntries(
    hosting.headers[0].headers.map(({ key, value }) => [key, value]),
  )
  expect(headers['Content-Security-Policy']).toContain("frame-ancestors 'none'")
  expect(headers['X-Content-Type-Options']).toBe('nosniff')
  expect(headers['Referrer-Policy']).toBe('no-referrer')
})
