import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { loadEnv } from 'vite'
import { frontendEnvironment } from './src/core/environment'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export default defineConfig(({ mode, command }) => ({
  plugins: [react(), {
    name: 'local-test-login',
    resolveId(id) {
      if (id === 'virtual:crm-local-login') return '\0crm-local-login'
    },
    load(id) {
      if (id !== '\0crm-local-login') return
      let login: { email: string; password: string } | null = null
      // Never read or embed credentials in production builds or test reports.
      if (command === 'serve' && mode === 'development') {
        try {
          const values = Object.fromEntries(
            readFileSync(resolve(process.cwd(), '../../.env.crm.local'), 'utf8').replace(
              /^\uFEFF/,
              '',
            ).split(/\r?\n/).filter((line) => line && !line.startsWith('#')).map((line) => {
              const index = line.indexOf('=')
              return [line.slice(0, index), line.slice(index + 1)]
            }),
          )
          if (values.CRM_LOCAL_EMAIL?.endsWith('.invalid') && values.CRM_LOCAL_PASSWORD) {
            login = { email: values.CRM_LOCAL_EMAIL, password: values.CRM_LOCAL_PASSWORD }
          }
        } catch { /* Local test account has not been prepared. */ }
      }
      return `export default ${JSON.stringify(login)}`
    },
  }, {
    name: 'production-csp',
    apply: 'build',
    transformIndexHtml() {
      const env = {
        ...loadEnv(mode, process.cwd(), 'VITE_'),
        ...Object.fromEntries(
          Object.entries(process.env).filter(([key]) => key.startsWith('VITE_')),
        ),
      }
      if (env.VITE_APP_ENV !== 'production') {
        throw new Error('Build requires explicit VITE_APP_ENV=production')
      }
      if (
        Object.keys(env).some((key) =>
          !['VITE_APP_ENV', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY'].includes(key)
        )
      ) throw new Error('Unexpected VITE variable; do not expose server secrets')
      const origin = frontendEnvironment(
        env.VITE_APP_ENV,
        env.VITE_SUPABASE_URL || '',
        env.VITE_SUPABASE_PUBLISHABLE_KEY || '',
      )
      const policy =
        `default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' ${origin} ${
          origin.replace('https:', 'wss:')
        }; object-src 'none'; base-uri 'none'; form-action 'self'`
      return [{
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
        injectTo: 'head-prepend',
      }]
    },
  }],
  build: { sourcemap: false },
  test: {
    environment: 'jsdom',
  },
}))
