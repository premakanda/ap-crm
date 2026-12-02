import { createClient } from '@supabase/supabase-js'
import { AccessError } from '../core/model'
import { frontendEnvironment } from '../core/environment'
import type { CrmApi, Profile, Snapshot, User } from '../core/model'

export function apiFailure(
  error: { status?: number; code?: string; name?: string },
  fallback: string,
) {
  if (
    error.status === 401 ||
    [
      'PGRST301',
      'PGRST302',
      'PGRST303',
      'bad_jwt',
      'session_not_found',
      'refresh_token_not_found',
      'refresh_token_already_used',
      'user_not_found',
    ].includes(error.code ?? '') || error.name === 'AuthSessionMissingError'
  ) return new AccessError('unauthorized')
  if (error.status === 403 || error.code === '42501') return new AccessError('forbidden')
  return new Error(fallback)
}

export function configuredApi(): CrmApi | null {
  const url = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key) return null
  const origin = frontendEnvironment(import.meta.env.VITE_APP_ENV || 'development', url, key)
  return supabaseApi(origin, key)
}
export function supabaseApi(url: string, key: string): CrmApi {
  const client = createClient(url, key, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storageKey: 'aquaprema-crm-auth',
    },
  })
  const user = (value: { id: string; email?: string } | null): User | null =>
    value ? { id: value.id, email: value.email ?? '' } : null
  const command = async (name: string, body: unknown) => {
    const session = await client.auth.getSession()
    if (session.error) throw apiFailure(session.error, 'Сервис входа недоступен.')
    if (!session.data.session) throw new AccessError('unauthorized')
    let response: Response
    try {
      response = await fetch(url + '/functions/v1/' + name, {
        method: 'POST',
        headers: {
          apikey: key,
          Authorization: 'Bearer ' + session.data.session.access_token,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      })
    } catch {
      throw new Error('Ответ сервера не получен. Проверьте состояние операции перед повтором.')
    }
    const result = await response.json().catch(() => null)
    if (!response.ok) {
      const code = result?.error?.code
      if (response.status === 401) throw new AccessError('unauthorized')
      if (response.status === 403) throw new AccessError('forbidden')
      if (response.status === 429) {
        throw new Error('Слишком много запросов. Подождите минуту перед новой попыткой.')
      }
      if (response.status === 503) {
        throw new Error('Сервис временно недоступен. Проверьте состояние операции перед повтором.')
      }
      if (code === 'CONFLICT') {
        throw new Error('Запись изменилась или переход недоступен. Обновите данные.')
      }
      if (code === 'VALIDATION') throw new Error('Проверьте поля и настройки канала.')
      throw new Error('Не удалось выполнить операцию. Обновите данные перед повтором.')
    }
    if (!result?.data) throw new Error('Сервер вернул неподтверждённый результат.')
    return result.data
  }
  const all = async (table: string) => {
    const data: unknown[] = []
    for (let page = 0; page < 100; page++) {
      let query = client.from(table).select('*')
      if (table === 'leads') query = query.is('deleted_at', null)
      const result = await query.order('id').range(
        page * 1000,
        page * 1000 + 999,
      )
      if (result.error) {
        throw apiFailure({ ...result.error, status: result.status }, 'Данные недоступны.')
      }
      data.push(...result.data)
      if (result.data.length < 1000) return data
    }
    throw new Error('Выборка слишком велика.')
  }
  return {
    session: async () => {
      const result = await client.auth.getSession()
      if (result.error) throw apiFailure(result.error, 'Сессия недоступна.')
      return user(result.data.session?.user ?? null)
    },
    onAuth: (listener) => {
      let active = true
      let revision = 0
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        const ticket = ++revision
        setTimeout(() => {
          if (active && ticket === revision) listener(user(session?.user ?? null))
        }, 0)
      })
      return () => {
        active = false
        data.subscription.unsubscribe()
      }
    },
    signIn: async (email, password) => {
      const { error } = await client.auth.signInWithPassword({ email, password })
      if (error) throw new Error('Не удалось войти. Проверьте email, пароль и доступность сервиса.')
    },
    signOut: async () => {
      const { error } = await client.auth.signOut({ scope: 'local' })
      if (error) throw new Error('Выход не подтверждён.')
    },
    profile: async (id) => {
      const verified = await client.auth.getUser()
      if (verified.error) throw apiFailure(verified.error, 'Сервис проверки сессии недоступен.')
      if (verified.data.user?.id !== id) throw new AccessError('unauthorized')
      const result = await client.from('profiles').select('id,role,display_name').eq('id', id)
        .maybeSingle()
      if (result.error) {
        throw apiFailure({ ...result.error, status: result.status }, 'Профиль недоступен.')
      }
      return result.data as Profile | null
    },
    snapshot: async () => {
      const [customers, conversations, messages, leads] = await Promise.all([
        all('customers'),
        all('conversations'),
        all('messages'),
        all('leads'),
      ])
      return { customers, conversations, messages, leads } as Snapshot
    },
    watch: (change, connection) => {
      let active = true
      let postgresReady = false
      const channel = client.channel('crm-' + crypto.randomUUID())
        .on('system', {}, (payload) => {
          if (!active || payload.extension !== 'postgres_changes') return
          postgresReady = payload.status === 'ok'
          connection(postgresReady ? 'online' : 'offline')
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'conversations' }, change)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'customers' }, change)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, change)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'leads' }, change)
        .subscribe((status) => {
          if (active) {
            if (status !== 'SUBSCRIBED') postgresReady = false
            connection(
              status === 'SUBSCRIBED'
                ? postgresReady ? 'online' : 'connecting'
                : status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED'
                ? 'offline'
                : 'connecting',
            )
          }
        })
      return () => {
        active = false
        void client.removeChannel(channel)
      }
    },
    send: async (input) => {
      const reply = await command('send-message', input)
      if (
        reply.messageId !== input.requestId ||
        !['PENDING', 'SENT', 'FAILED'].includes(reply.deliveryStatus)
      ) throw new Error('Результат отправки не подтверждён. Проверьте чат перед повтором.')
      return reply
    },
    createLead: (input) => command('create-lead', input),
    changeLead: (input) => command('change-lead-status', input),
    updateCustomer: (input) => command('update-customer', input),
    suggestReply: (input) => command('ai-assistant', input),
  }
}
