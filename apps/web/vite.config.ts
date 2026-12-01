import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'
import { loadEnv } from 'vite'
import { frontendEnvironment } from './src/core/environment'

export default defineConfig(({ mode }) => ({
  plugins: [react(), {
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
