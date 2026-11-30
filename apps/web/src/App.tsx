import { useState } from 'react'
import { configuredApi } from './api/supabase'
import { CrmController } from './core/controller'
import type { CrmApi } from './core/model'
import { Brand, SessionRoot } from './ui/CRM'
import styles from './App.module.css'
export function App({ api }: { api?: CrmApi | null }) {
  const [setup] = useState(() => {
    try {
      const client = api === undefined ? configuredApi() : api
      return { controller: client ? new CrmController(client) : null, error: '' }
    } catch (error) {
      return {
        controller: null,
        error: error instanceof Error ? error.message : 'Проверьте локальные настройки.',
      }
    }
  })
  return setup.controller
    ? <SessionRoot controller={setup.controller} />
    : (
      <main className={styles.center}>
        <Brand />
        <h1>Подключение к локальной CRM</h1>
        <p>
          {setup.error ||
            'Укажите VITE_SUPABASE_URL и публичный VITE_SUPABASE_PUBLISHABLE_KEY в apps/web/.env.local и перезапустите Vite.'}
        </p>
        <p>Инструкция запуска находится в README.md.</p>
      </main>
    )
}
