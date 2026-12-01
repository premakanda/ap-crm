import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { FormEvent } from 'react'
import { CrmController } from '../core/controller'
import devLogin from 'virtual:crm-local-login'
import type { CrmState } from '../core/controller'
import {
  conversationNames,
  deliveryNames,
  leadGroup,
  leadGroupNames,
  parseRoute,
  priorityNames,
  statusNames,
  transitions,
} from '../core/model'
import type {
  AISuggestion,
  Conversation,
  Lead,
  LeadStatus,
  Message,
  Route,
  Snapshot,
} from '../core/model'
import { pendingKey, readPending, reservePending } from '../core/pending'
import type { Pending } from '../core/pending'
import styles from '../App.module.css'

const localTestLogin = import.meta.env.DEV ? devLogin : null
const names = { dashboard: 'Обзор', dialogs: 'Диалоги', customers: 'Клиенты', leads: 'Заявки' }
const date = (value: string) =>
  new Intl.DateTimeFormat('ru', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
const customerName = (data: Snapshot, id: string) =>
  data.customers.find((customer) => customer.id === id)?.name || 'Клиент без имени'
const leadCategory = (lead: Lead) => ({
  HEATING: 'Отопление', WATER_SUPPLY: 'Водоснабжение', SEWERAGE: 'Канализация',
  PLUMBING_FIXTURES: 'Установка сантехники', OTHER: 'Другое', UNKNOWN: 'Не определена',
}[lead.service_category ?? 'UNKNOWN'] ?? 'Не определена')
const leadSource = (lead: Lead) => lead.source === 'WEBSITE'
  ? (lead.conversation_id ? 'AI-чат сайта' : 'Форма сайта')
  : lead.source === 'CRM' ? 'CRM' : lead.source === 'TELEGRAM' ? 'Telegram' : 'Не указан'
const phoneHref = (phone: string) => {
  const number = phone.replace(/[ ()-]/g, '')
  return /^\+?[0-9]{7,15}$/.test(number) ? 'tel:' + number : undefined
}
const latest = (data: Snapshot, id: string) =>
  data.messages.filter((message) => message.conversation_id === id).at(-1)
const errorText = (error: unknown) =>
  error instanceof Error
    ? error.message
    : 'Не удалось выполнить действие. Повторите после проверки данных.'
function Icon({ kind }: { kind: string }) {
  const paths: Record<string, string> = {
    dashboard: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    dialogs: 'M21 11a8 8 0 0 1-8 8H5l-3 3V5a3 3 0 0 1 3-3h8a8 8 0 0 1 8 9ZM6 8h10M6 12h7',
    customers: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a8 8 0 0 1 16 0v2',
    leads: 'M8 4H4v18h16V4h-4M8 2h8v5H8zM8 12h8M8 17h5',
    arrow: 'M5 12h14M13 6l6 6-6 6',
    refresh: 'M20 8a8 8 0 1 0 0 8M20 2v6h-6',
  }
  return (
    <svg
      aria-hidden='true'
      width='20'
      height='20'
      viewBox='0 0 24 24'
      fill='none'
      stroke='currentColor'
      strokeWidth='1.7'
      strokeLinecap='round'
      strokeLinejoin='round'
    >
      <path d={paths[kind] ?? paths.dialogs} />
    </svg>
  )
}
export function Notice(
  { children, alert = false }: { children: React.ReactNode; alert?: boolean },
) {
  return (
    <p className={alert ? styles.error : styles.notice} role={alert ? 'alert' : 'status'}>
      {children}
    </p>
  )
}
function Empty({ title, description }: { title: string; description: string }) {
  return (
    <div className={styles.empty}>
      <h2>{title}</h2>
      <p>{description}</p>
    </div>
  )
}
function subscribeRoute(listener: () => void) {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}

export function SessionRoot({ controller }: { controller: CrmController }) {
  const state = useSyncExternalStore(controller.subscribe, controller.getState)
  useEffect(() => controller.start(), [controller])
  useEffect(() => {
    const recover = () => {
      if (document.visibilityState === 'visible') void controller.refresh()
    }
    window.addEventListener('online', recover)
    window.addEventListener('focus', recover)
    document.addEventListener('visibilitychange', recover)
    return () => {
      window.removeEventListener('online', recover)
      window.removeEventListener('focus', recover)
      document.removeEventListener('visibilitychange', recover)
    }
  }, [controller])
  if (state.phase === 'booting' || state.phase === 'profile') {
    return (
      <main className={styles.center}>
        <Brand />
        <Notice>Проверяем сессию и доступ…</Notice>
      </main>
    )
  }
  if (state.phase === 'signedOut') return <Login controller={controller} error={state.error} />
  if (state.phase === 'denied' || state.phase === 'error') {
    return (
      <main className={styles.center}>
        <Brand />
        <h1>
          {state.phase === 'denied' ? 'Доступ не предоставлен' : 'Сервис временно недоступен'}
        </h1>
        <p>
          {state.phase === 'denied'
            ? 'Для входа нужен профиль сотрудника ADMIN или MANAGER. Обратитесь к администратору.'
            : state.error}
        </p>
        <div className={styles.actions}>
          <button onClick={controller.retry}>Проверить снова</button>
          <button
            className={styles.secondary}
            onClick={() => {
              void controller.signOut()
            }}
          >
            Выйти
          </button>
        </div>
      </main>
    )
  }
  return <Workspace controller={controller} state={state} />
}
export function Brand() {
  return (
    <a className={styles.brand} href='#/dialogs'>
      <span className={styles.brandMark} aria-hidden='true'>A</span>
      <span>
        AquaPrema <small>CRM</small>
      </span>
    </a>
  )
}
function Login({ controller, error }: { controller: CrmController; error: string }) {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [passwordVisible, setPasswordVisible] = useState(false)
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setFailure('')
    try {
      await controller.signIn(String(form.get('email')).trim(), String(form.get('password')))
    } catch (reason) {
      setFailure(errorText(reason))
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className={styles.loginPage}>
      <section className={styles.loginIdentity}>
        <Brand />
        <div>
          <h1>
            Каждое обращение<br />под контролем.
          </h1>
          <p>Клиенты, переписка и заявки в одном рабочем пространстве АкваПрема.</p>
        </div>
        <p>Рабочая система для сотрудников</p>
      </section>
      <section className={styles.loginForm}>
        <div>
          <h2>Вход в CRM</h2>
          <p className={styles.muted}>Войдите с учётной записью сотрудника.</p>
          {localTestLogin && (
            <aside className={styles.localLogin} aria-label='Тестовый вход'>
              <strong>Ваш тестовый вход</strong>
              <p>
                Email: <b>{localTestLogin.email}</b>
              </p>
              <p>
                Пароль: <b>{localTestLogin.password}</b>
              </p>
            </aside>
          )}
          <form
            onSubmit={(event) => {
              void submit(event)
            }}
          >
            <label>
              Email<input
                name='email'
                type='email'
                defaultValue={localTestLogin?.email}
                autoComplete='username'
                required
                autoFocus
              />
            </label>
            <label htmlFor='login-password'>Пароль</label>
            <div className={styles.passwordField}>
              <input
                id='login-password'
                name='password'
                defaultValue={localTestLogin?.password}
                type={passwordVisible ? 'text' : 'password'}
                autoComplete='current-password'
                required
              />
              <button
                className={styles.passwordToggle}
                type='button'
                aria-label={passwordVisible ? 'Скрыть пароль' : 'Показать пароль'}
                title={passwordVisible ? 'Скрыть пароль' : 'Показать пароль'}
                aria-controls='login-password'
                aria-pressed={passwordVisible}
                onClick={() => setPasswordVisible((value) => !value)}
              >
                <svg
                  aria-hidden='true'
                  width='20'
                  height='20'
                  viewBox='0 0 24 24'
                  fill='none'
                  stroke='currentColor'
                  strokeWidth='1.7'
                  strokeLinecap='round'
                  strokeLinejoin='round'
                >
                  <path d='M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z' />
                  <circle cx='12' cy='12' r='3' />
                  {passwordVisible && <path d='m3 3 18 18' />}
                </svg>
              </button>
            </div>
            {(failure || error) && <Notice alert>{failure || error}</Notice>}
            <button disabled={busy} type='submit'>
              {busy ? 'Входим…' : 'Войти в рабочую область'}
              <Icon kind='arrow' />
            </button>
          </form>
          <p className={styles.loginHelp}>Нет доступа? Учётную запись создаёт администратор.</p>
          {error && (
            <button
              className={styles.secondary}
              onClick={() => {
                void controller.signOut()
              }}
            >
              Повторить выход
            </button>
          )}
        </div>
      </section>
    </main>
  )
}
type OpenLeadDraft = (draft: NonNullable<AISuggestion['leadDraft']>, customerId: string) => void
function Workspace({ controller, state }: { controller: CrmController; state: CrmState }) {
  const hash = useSyncExternalStore(subscribeRoute, () => window.location.hash)
  const route = parseRoute(hash)
  const [creating, setCreating] = useState(false)
  const [leadDraft, setLeadDraft] = useState<
    { draft: NonNullable<AISuggestion['leadDraft']>; customerId: string } | null
  >(null)
  const openLeadDraft: OpenLeadDraft = (draft, customerId) => {
    if (creating) return
    setLeadDraft({ draft, customerId })
    setCreating(true)
  }
  const data = state.data
  const selectedCustomer = route.page === 'customers'
    ? route.id
    : route.page === 'dialogs'
    ? data.conversations.find((row) => row.id === route.id)?.customer_id
    : undefined
  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar}>
        <Brand />
        <nav aria-label='Разделы CRM'>
          {Object.entries(names).map(([key, name]) => (
            <a key={key} href={'#/' + key} aria-current={route.page === key ? 'page' : undefined}>
              <Icon kind={key} />
              <span>{name}</span>
              {key === 'dialogs' && state.loaded && <small>{data.conversations.length}</small>}
            </a>
          ))}
        </nav>
        <div className={styles.account}>
          <span className={styles.avatar}>
            {(state.profile?.display_name || state.user?.email || 'С')[0]}
          </span>
          <div>
            <strong>{state.profile?.display_name || 'Сотрудник'}</strong>
            <small>{state.profile?.role === 'ADMIN' ? 'Администратор' : 'Менеджер'}</small>
          </div>
          <button
            className={styles.logout}
            onClick={() => {
              void controller.signOut()
            }}
          >
            Выйти
          </button>
        </div>
      </aside>
      <div className={styles.workspace}>
        <header className={styles.topbar}>
          <span>Рабочее пространство</span>
          <span className={styles.connection} data-status={state.connection}>
            <i aria-hidden='true' />
            {state.connection === 'online'
              ? 'Обновления подключены'
              : state.connection === 'offline'
              ? 'Обновления приостановлены'
              : 'Подключаем обновления…'}
          </span>
        </header>
        <main className={styles.main}>
          <div className={styles.pageHeading}>
            <div>
              <h1>{names[route.page]}</h1>
              <p>
                {route.page === 'dialogs'
                  ? 'Переписка с клиентами и ближайшие действия'
                  : route.page === 'customers'
                  ? 'Клиенты и история их обращений'
                  : route.page === 'leads'
                  ? 'От первого обращения до завершённых работ'
                  : 'Текущее состояние доступных вам обращений'}
              </p>
            </div>
            <div className={styles.actions}>
              <button
                className={styles.secondary}
                disabled={state.syncing}
                onClick={() => {
                  void controller.refresh()
                }}
              >
                <Icon kind='refresh' />
                <span>{state.syncing ? 'Обновляем…' : 'Обновить'}</span>
              </button>
              <button
                disabled={!data.customers.length}
                onClick={() => {
                  setLeadDraft(null)
                  setCreating((value) => !value)
                }}
              >
                {creating ? 'Закрыть форму' : 'Создать заявку'}
              </button>
            </div>
          </div>
          {state.error && <Notice alert>{state.error}</Notice>}
          {creating && (
            <LeadForm
              key={selectedCustomer}
              controller={controller}
              data={data}
              customerId={leadDraft?.customerId || selectedCustomer}
              draft={leadDraft?.draft}
              onDone={() => setCreating(false)}
            />
          )}
          {!state.loaded
            ? (
              <div className={styles.panel}>
                <Notice>
                  {state.error
                    ? 'Данные не загружены. Нажмите «Обновить».'
                    : 'Загружаем рабочую область…'}
                </Notice>
              </div>
            )
            : route.page === 'dialogs'
            ? (
              <Dialogs
                controller={controller}
                state={state}
                route={route}
                onLeadDraft={creating ? undefined : openLeadDraft}
              />
            )
            : route.page === 'customers'
            ? <Customers data={data} route={route} />
            : route.page === 'leads'
            ? <Leads controller={controller} data={data} route={route} />
            : <Dashboard data={data} />}
        </main>
        <footer className={styles.footer}>
          AquaPrema CRM <span>Доступ: {state.profile?.role}</span>
        </footer>
      </div>
    </div>
  )
}
function Dashboard({ data }: { data: Snapshot }) {
  const active = data.leads.filter((lead) => !['COMPLETED', 'CANCELLED'].includes(lead.status))
  return (
    <>
      <dl className={styles.metrics}>
        <div>
          <dt>Открытые диалоги</dt>
          <dd>{data.conversations.filter((row) => row.status !== 'CLOSED').length}</dd>
        </div>
        <div>
          <dt>Клиенты</dt>
          <dd>{data.customers.length}</dd>
        </div>
        <div>
          <dt>Активные заявки</dt>
          <dd>{active.length}</dd>
        </div>
        <div>
          <dt>Требуют подтверждения</dt>
          <dd>{data.messages.filter((row) => row.delivery_status === 'PENDING').length}</dd>
        </div>
      </dl>
      <section className={styles.panel}>
        <div className={styles.panelHeading}>
          <h2>Работа с заявками</h2>
          <a href='#/leads'>Все заявки</a>
        </div>
        <div className={styles.stageList}>
          {Object.entries(leadGroupNames).map(([key, name]) => (
            <div key={key}>
              <span>{name}</span>
              <strong>{data.leads.filter((row) => leadGroup(row.status) === key).length}</strong>
            </div>
          ))}
        </div>
      </section>
      <section className={styles.panel}>
        <div className={styles.panelHeading}>
          <h2>Последние обращения</h2>
          <a href='#/dialogs'>К диалогам</a>
        </div>
        {data.conversations.length
          ? (
            <ul className={styles.records}>
              {[...data.conversations].sort((a, b) =>
                (latest(data, b.id)?.created_at || b.updated_at).localeCompare(
                  latest(data, a.id)?.created_at || a.updated_at,
                )
              ).slice(0, 5).map((row) => (
                <li key={row.id}>
                  <a href={'#/dialogs/' + row.id}>
                    <strong>{customerName(data, row.customer_id)}</strong>
                    <span>{latest(data, row.id)?.content || 'Сообщений пока нет'}</span>
                  </a>
                </li>
              ))}
            </ul>
          )
          : (
            <Empty
              title='Обращений пока нет'
              description='Здесь появятся доступные вам диалоги.'
            />
          )}
      </section>
    </>
  )
}
function Dialogs(
  { controller, state, route, onLeadDraft }: {
    controller: CrmController
    state: CrmState
    route: Route
    onLeadDraft?: OpenLeadDraft
  },
) {
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('all')
  const data = state.data
  const selected = data.conversations.find((row) => row.id === route.id)
  const rows = [...data.conversations].filter((row) =>
    (filter === 'all' ||
      (filter === 'closed' ? row.status === 'CLOSED' : row.status !== 'CLOSED')) &&
    (customerName(data, row.customer_id) + ' ' + (latest(data, row.id)?.content || ''))
      .toLowerCase().includes(search.toLowerCase())
  ).sort((a, b) =>
    (latest(data, b.id)?.created_at || b.updated_at).localeCompare(
      latest(data, a.id)?.created_at || a.updated_at,
    )
  )
  return (
    <div className={styles.dialogLayout} data-selected={Boolean(selected)}>
      <section className={styles.dialogList} aria-label='Список диалогов'>
        <div className={styles.listTools}>
          <label className={styles.search}>
            Найти диалог<input
              type='search'
              placeholder='Клиент или текст сообщения'
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <div className={styles.filters}>
            {[['all', 'Все'], ['open', 'Открытые'], ['closed', 'Закрытые']].map(([key, label]) => (
              <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        <ul className={styles.dialogRows}>
          {rows.map((row) => {
            const message = latest(data, row.id)
            return (
              <li key={row.id}>
                <a
                  href={'#/dialogs/' + row.id}
                  aria-current={selected?.id === row.id ? 'true' : undefined}
                >
                  <span className={styles.avatar}>{customerName(data, row.customer_id)[0]}</span>
                  <div>
                    <div className={styles.rowTitle}>
                      <strong>{customerName(data, row.customer_id)}</strong>
                      {message && (
                        <time dateTime={message.created_at}>{date(message.created_at)}</time>
                      )}
                    </div>
                    <p>{message?.content || 'Сообщений пока нет'}</p>
                    <span className={styles.rowMeta}>
                      {row.channel === 'TELEGRAM' ? 'Telegram' : row.channel} ·{' '}
                      {conversationNames[row.status]}
                    </span>
                  </div>
                </a>
              </li>
            )
          })}
        </ul>
        {!rows.length && (
          <Empty
            title={search ? 'Ничего не найдено' : 'Нет диалогов'}
            description={search
              ? 'Попробуйте другое имя или текст.'
              : 'Новые обращения появятся здесь автоматически.'}
          />
        )}
      </section>
      <section className={styles.chat} aria-label='Переписка'>
        {selected
          ? (
            <ConversationView
              key={selected.id}
              conversation={selected}
              onLeadDraft={onLeadDraft}
              controller={controller}
              state={state}
            />
          )
          : (
            <Empty
              title={route.id ? 'Диалог недоступен' : 'Выберите диалог'}
              description={route.id
                ? 'Возможно, запись удалена или доступ изменился.'
                : 'Откройте обращение из списка, чтобы прочитать историю и ответить.'}
            />
          )}
      </section>
    </div>
  )
}
function ConversationView(
  { conversation, controller, state, onLeadDraft }: {
    onLeadDraft?: OpenLeadDraft
    conversation: Conversation
    controller: CrmController
    state: CrmState
  },
) {
  const messages = state.data.messages.filter((row) => row.conversation_id === conversation.id)
  return (
    <>
      <div className={styles.chatHeading}>
        <a className={styles.back} href='#/dialogs'>← К списку</a>
        <div>
          <h2>{customerName(state.data, conversation.customer_id)}</h2>
          <p>
            {conversation.channel === 'TELEGRAM' ? 'Telegram' : conversation.channel} ·{' '}
            {conversationNames[conversation.status]}
          </p>
        </div>
        <a href={'#/customers/' + conversation.customer_id}>Карточка клиента</a>
      </div>
      <div className={styles.messages} role='log' aria-label='Сообщения' aria-live='polite'>
        {messages.length ? messages.map((row) => <MessageRow key={row.id} message={row} />) : (
          <Empty
            title='История пока пуста'
            description='Отправьте первое сообщение, если канал доступен.'
          />
        )}
      </div>
      <Composer
        key={state.user!.id + conversation.id}
        controller={controller}
        state={state}
        conversation={conversation}
        onLeadDraft={onLeadDraft}
      />
    </>
  )
}
function MessageRow({ message }: { message: Message }) {
  return (
    <article className={message.direction === 'OUTBOUND' ? styles.outgoing : styles.incoming}>
      <p>{message.content}</p>
      <div>
        <time dateTime={message.created_at}>{date(message.created_at)}</time>
        {message.delivery_status && (
          <span data-delivery={message.delivery_status}>
            {deliveryNames[message.delivery_status]}
          </span>
        )}
      </div>
    </article>
  )
}
function Composer(
  { controller, state, conversation, onLeadDraft }: {
    onLeadDraft?: OpenLeadDraft
    controller: CrmController
    state: CrmState
    conversation: Conversation
  },
) {
  const key = pendingKey(state.user!.id, conversation.id)
  const [initial] = useState(() => {
    try {
      return { pending: readPending(localStorage, key), error: '' }
    } catch (error) {
      return { pending: null, error: errorText(error) }
    }
  })
  const [pending, setPending] = useState<Pending | null>(initial.pending)
  const [content, setContent] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState(initial.error)
  const sending = useRef(false)
  const [resultStatus, setResultStatus] = useState<Message['delivery_status']>(null)
  const [suggestion, setSuggestion] = useState<AISuggestion | null>(null)
  const [aiBusy, setAiBusy] = useState(false)
  const [aiError, setAiError] = useState('')
  const aiLock = useRef(false)
  const known = pending
    ? state.data.messages.find((row) => row.id === pending.requestId)?.delivery_status
    : null
  const status = known ?? resultStatus
  const unresolved = Boolean(pending && status !== 'SENT' && status !== 'FAILED')
  const available = conversation.channel === 'TELEGRAM' &&
    /^[1-9][0-9]*$/.test(conversation.external_chat_id || '') && conversation.status !== 'CLOSED'
  const suggest = async () => {
    if (aiLock.current || sending.current || unresolved) return
    aiLock.current = true
    setAiBusy(true)
    setAiError('')
    setSuggestion(null)
    try {
      setSuggestion(await controller.suggestReply({ conversationId: conversation.id }))
    } catch (error) {
      setAiError(errorText(error))
    } finally {
      aiLock.current = false
      setAiBusy(false)
    }
  }
  const send = async (event: FormEvent) => {
    event.preventDefault()
    if (sending.current || busy || unresolved || !content.trim()) return
    sending.current = true
    setBusy(true)
    setFailure('')
    try {
      if (pending && !unresolved) localStorage.removeItem(key)
      const attempt = reservePending(localStorage, key)
      setPending(attempt)
      setResultStatus(null)
      const reply = await controller.send({
        requestId: attempt.requestId,
        conversationId: conversation.id,
        content,
      })
      setResultStatus(reply.deliveryStatus)
      if (reply.deliveryStatus === 'SENT') setContent('')
      if (reply.deliveryStatus === 'FAILED') {
        setFailure('Канал отклонил отправку. Проверьте чат перед новой попыткой.')
      }
      await controller.refresh()
    } catch (error) {
      setFailure(errorText(error))
    } finally {
      sending.current = false
      setBusy(false)
    }
  }
  return (
    <form
      className={styles.composer}
      onSubmit={(event) => {
        void send(event)
      }}
    >
      <div className={styles.actions}>
        <button
          type='button'
          className={styles.secondary}
          disabled={aiBusy || busy || unresolved}
          onClick={() => {
            void suggest()
          }}
        >
          {aiBusy ? 'Готовим предложение…' : 'AI-помощник'}
        </button>
        <span className={styles.muted}>Тестовый режим · без внешнего AI</span>
      </div>
      {aiError && <Notice alert>{aiError}</Notice>}
      {suggestion && (
        <section className={styles.aiSuggestion} aria-label='Предложение AI' aria-live='polite'>
          <p>
            <strong>Кратко:</strong> {suggestion.summary}
          </p>
          <p>
            Категория: {{
              HEATING: 'Отопление',
              WATER_SUPPLY: 'Водоснабжение',
              SEWERAGE: 'Канализация',
              PLUMBING_FIXTURES: 'Сантехника',
              OTHER: 'Другое',
              UNKNOWN: 'Нужно уточнить',
            }[suggestion.category]}
            {suggestion.priority !== 'NORMAL' && <> · Приоритет: {priorityNames[suggestion.priority]}</>}
          </p>
          <p>{suggestion.suggestedReply}</p>
          {suggestion.sources?.length
            ? (
              <>
                <p>
                  <strong>Источники ответа</strong>
                </p>
                <ul aria-label='Источники ответа'>
                  {suggestion.sources.map((source) => (
                    <li key={source.documentId + ':' + source.chunkIndex}>
                      {source.title} · {source.sourceKey} · фрагмент {source.chunkIndex + 1}
                    </li>
                  ))}
                </ul>
              </>
            )
            : (
              <p className={styles.muted}>
                Подходящих источников в базе знаний нет. Требуется уточнение.
              </p>
            )}
          <p className={styles.muted}>
            Проверьте предложение. Данные CRM не изменены, сообщение не отправлено.
          </p>
          {suggestion.leadDraft && (
            <>
              <p>
                <strong>Черновик заявки:</strong> {suggestion.leadDraft.description}
              </p>
              <button
                type='button'
                className={styles.secondary}
                disabled={!onLeadDraft || busy || unresolved}
                onClick={() => {
                  if (!sending.current && !unresolved && suggestion.leadDraft) {
                    onLeadDraft?.(suggestion.leadDraft, conversation.customer_id)
                  }
                }}
              >
                Открыть черновик заявки
              </button>
              {!onLeadDraft && (
                <p className={styles.muted}>
                  Сначала сохраните или закройте открытую форму заявки.
                </p>
              )}
            </>
          )}
          <button
            type='button'
            className={styles.secondary}
            disabled={!available || busy || unresolved || Boolean(initial.error)}
            onClick={() => {
              if (!sending.current && !unresolved && available) {
                setContent(suggestion.suggestedReply)
              }
            }}
          >
            {content.trim() ? 'Заменить текст ответа' : 'Вставить в ответ'}
          </button>
        </section>
      )}
      {!available
        ? <Notice>Ответ недоступен: диалог закрыт или подключение канала не готово.</Notice>
        : (
          <>
            <label>
              Ответ клиенту<textarea
                placeholder='Напишите сообщение…'
                maxLength={4096}
                rows={3}
                value={content}
                disabled={busy || unresolved || Boolean(initial.error)}
                onChange={(event) => setContent(event.target.value)}
              />
            </label>
            {failure && <Notice alert>{failure}</Notice>}
            {unresolved && (
              <Notice>
                Результат отправки не подтверждён. Автоматического повтора не будет. Обновите статус
                или проверьте чат в Telegram.
              </Notice>
            )}
            <div className={styles.composerActions}>
              <span>
                {status === 'SENT' ? 'Сообщение отправлено' : 'Личный диалог · только текст'}
              </span>
              {unresolved
                ? (
                  <>
                    <button
                      type='button'
                      className={styles.secondary}
                      onClick={() => {
                        void controller.refresh()
                      }}
                    >
                      Проверить статус
                    </button>
                    <button
                      type='button'
                      className={styles.secondary}
                      disabled={busy}
                      onClick={() => {
                        if (sending.current) return
                        try {
                          localStorage.removeItem(key)
                          setPending(null)
                          setResultStatus(null)
                          setFailure('')
                          setContent('')
                        } catch {
                          setFailure('Не удалось снять блокировку отправки.')
                        }
                      }}
                    >
                      Я проверил чат — продолжить
                    </button>
                  </>
                )
                : (
                  <button
                    type='submit'
                    disabled={busy || !content.trim() || Boolean(initial.error)}
                  >
                    {busy ? 'Отправляем…' : 'Отправить'}
                    <Icon kind='arrow' />
                  </button>
                )}
            </div>
          </>
        )}
    </form>
  )
}
function Customers({ data, route }: { data: Snapshot; route: Route }) {
  const [search, setSearch] = useState('')
  const selected = data.customers.find((row) => row.id === route.id)
  const customers = data.customers.filter((row) =>
    ((row.name || '') + ' ' + (row.phone || '')).toLowerCase().includes(search.toLowerCase())
  )
  return (
    <div className={styles.detailsLayout}>
      <section className={styles.panel}>
        <div className={styles.listTools}>
          <label className={styles.search}>
            Найти клиента<input
              type='search'
              placeholder='Имя или телефон'
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        </div>
        <ul className={styles.records}>
          {customers.map((row) => (
            <li key={row.id}>
              <a
                href={'#/customers/' + row.id}
                aria-current={selected?.id === row.id ? 'true' : undefined}
              >
                <strong>{row.name || 'Клиент без имени'}</strong>
                <span>{row.phone || 'Телефон не указан'}</span>
              </a>
            </li>
          ))}
        </ul>
        {!customers.length && (
          <Empty
            title='Клиентов не найдено'
            description='Измените поиск или дождитесь нового обращения.'
          />
        )}
      </section>
      <section className={styles.panel}>
        {selected
          ? (
            <>
              <div className={styles.panelHeading}>
                <h2>{selected.name || 'Клиент без имени'}</h2>
              </div>
              <div className={styles.detailBody}>
                <dl className={styles.facts}>
                  <div>
                    <dt>Телефон</dt>
                    <dd>{selected.phone || 'Не указан'}</dd>
                  </div>
                  <div>
                    <dt>В CRM с</dt>
                    <dd>{date(selected.created_at)}</dd>
                  </div>
                </dl>
                <h3>Диалоги</h3>
                {data.conversations.filter((row) => row.customer_id === selected.id).map((row) => (
                  <a className={styles.related} key={row.id} href={'#/dialogs/' + row.id}>
                    {row.channel} · {conversationNames[row.status]}
                    <Icon kind='arrow' />
                  </a>
                ))}
                <h3>Заявки</h3>
                {data.leads.filter((row) => row.customer_id === selected.id).map((row) => (
                  <a className={styles.related} key={row.id} href={'#/leads/' + row.id}>
                    {row.description}
                    <span className={styles.badge}>{leadGroupNames[leadGroup(row.status)]}</span>
                  </a>
                ))}
                {!data.leads.some((row) => row.customer_id === selected.id) && (
                  <p className={styles.muted}>Заявок пока нет.</p>
                )}
              </div>
            </>
          )
          : (
            <Empty
              title={route.id ? 'Клиент недоступен' : 'Выберите клиента'}
              description='Откройте карточку, чтобы увидеть контакты, диалоги и заявки.'
            />
          )}
      </section>
    </div>
  )
}
function LeadForm(
  { controller, data, customerId, onDone, draft }: {
    draft?: AISuggestion['leadDraft']
    controller: CrmController
    data: Snapshot
    customerId?: string
    onDone: () => void
  },
) {
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (lock.current) return
    lock.current = true
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setFailure('')
    try {
      await controller.createLead({
        customerId: String(form.get('customer')),
        description: String(form.get('description')),
        priority: String(form.get('priority')) as Lead['priority'],
      })
      await controller.refresh()
      onDone()
    } catch (error) {
      setFailure(errorText(error))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeading}>
        <h2>Новая заявка</h2>
      </div>
      {draft && (
        <p className={styles.muted}>
          Черновик AI. Проверьте клиента, описание и приоритет перед сохранением.
        </p>
      )}
      <form
        className={styles.detailBody}
        onSubmit={(event) => {
          void submit(event)
        }}
      >
        <div className={styles.formGrid}>
          <label>
            Клиент<select
              name='customer'
              defaultValue={customerId || data.customers[0]?.id}
              required
            >
              {data.customers.map((row) => (
                <option key={row.id} value={row.id}>{row.name || 'Клиент без имени'}</option>
              ))}
            </select>
          </label>
          <label>
            Приоритет<select name='priority' defaultValue={draft?.priority || 'NORMAL'}>
              {Object.entries(priorityNames).map(([key, name]) => (
                <option key={key} value={key}>{key === 'NORMAL' ? 'Без отметки' : name}</option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Описание работ<textarea
            name='description'
            defaultValue={draft?.description || ''}
            maxLength={4000}
            rows={3}
            required
            autoFocus
          />
        </label>
        {failure && <Notice alert>{failure}</Notice>}
        <div className={styles.actions}>
          <button type='submit' disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить заявку'}</button>
          <button type='button' className={styles.secondary} onClick={onDone} disabled={busy}>
            Отмена
          </button>
        </div>
      </form>
    </section>
  )
}
function Leads(
  { controller, data, route }: { controller: CrmController; data: Snapshot; route: Route },
) {
  const [filter, setFilter] = useState('all')
  const selected = data.leads.find((row) => row.id === route.id)
  const leads = data.leads.filter((row) => filter === 'all' || leadGroup(row.status) === filter).sort((a, b) =>
    b.created_at.localeCompare(a.created_at)
  )
  return (
    <>
      <section className={styles.panel}>
        <div className={styles.panelHeading}>
          <h2>
            Все заявки <span className={styles.muted}>· {data.leads.length}</span>
          </h2>
          <label className={styles.inlineLabel}>
            Статус<select
              aria-label='Фильтр статуса заявок'
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            >
              <option value='all'>Все статусы</option>
              {Object.entries(leadGroupNames).map(([key, name]) => (
                <option key={key} value={key}>{name}</option>
              ))}
            </select>
          </label>
        </div>
        <ul className={styles.records + ' ' + styles.leadRecords}>
          {leads.map((row) => {
            const customer = data.customers.find(customer => customer.id === row.customer_id)
            return (
            <li key={row.id}>
              <div
                className={styles.leadRow}
                aria-current={selected?.id === row.id ? 'true' : undefined}
              >
                <a href={'#/leads/' + row.id}>
                  <strong>{customerName(data, row.customer_id)}</strong>
                  {row.priority !== 'NORMAL' && <span data-priority={row.priority}>{priorityNames[row.priority]}</span>}
                  {row.agreed_price !== null && <span>{new Intl.NumberFormat('ru', { style: 'currency', currency: 'BYN' }).format(row.agreed_price)}</span>}
                </a>
                {customer?.phone
                  ? <a href={phoneHref(customer.phone)}>{customer.phone}</a>
                  : <span>—</span>}
                <span className={styles.leadComment} title={row.description}>{row.description}</span>
                <time dateTime={row.created_at}>{date(row.created_at)}</time>
                <span>{leadCategory(row)}</span>
                <span>{leadSource(row)}</span>
                <span className={styles.badge} data-status={leadGroup(row.status)}>
                  {leadGroupNames[leadGroup(row.status)]}
                </span>
              </div>
            </li>
            )
          })}
        </ul>
        {!leads.length && (
          <Empty
            title='Заявок пока нет'
            description='Создайте заявку по обращению клиента или измените фильтр.'
          />
        )}
      </section>
      {selected && <LeadDetails key={selected.id} controller={controller} lead={selected} data={data} />}
      {route.id && !selected && (
        <Notice alert>Заявка недоступна. Обновите список или выберите другую.</Notice>
      )}
    </>
  )
}
function LeadDetails(
  { controller, lead, data }: { controller: CrmController; lead: Lead; data: Snapshot },
) {
  const customer = data.customers.find(row => row.id === lead.customer_id)
  const consultation = data.conversations.find(row =>
    row.id === lead.conversation_id && row.customer_id === lead.customer_id
  )
  const [target, setTarget] = useState<LeadStatus | ''>('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [success, setSuccess] = useState('')
  const lock = useRef(false)
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (lock.current || !target) return
    lock.current = true
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setFailure('')
    setSuccess('')
    try {
      const value = String(form.get('date') || '')
      await controller.changeLead({
        leadId: lead.id,
        status: target,
        ...(target === 'SCHEDULED'
          ? { scheduledAt: new Date(value).toISOString() }
          : target === 'COMPLETED'
          ? { completedAt: new Date(value).toISOString() }
          : {}),
      })
      await controller.refresh()
      setTarget('')
      setSuccess('Статус заявки обновлён.')
    } catch (error) {
      setFailure(errorText(error))
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return (
    <section className={styles.panel}>
      <div className={styles.panelHeading}>
        <h2>Карточка заявки</h2>
        <span className={styles.badge}>{leadGroupNames[leadGroup(lead.status)]}</span>
      </div>
      <div className={styles.detailBody}>
        <p className={styles.description}>{lead.description}</p>
        <dl className={styles.facts}>
          <div><dt>Клиент</dt><dd>{customerName(data, lead.customer_id)}</dd></div>
          <div><dt>Дата заявки</dt><dd>{date(lead.created_at)}</dd></div>
          <div><dt>Источник</dt><dd>{leadSource(lead)}</dd></div>
          {customer?.phone && (
          <div>
            <dt>Телефон клиента</dt>
            <dd><a href={phoneHref(customer.phone)}>{customer.phone}</a></dd>
          </div>
          )}
          <div>
            <dt>Категория услуги</dt>
            <dd>{leadCategory(lead)}</dd>
          </div>
          {lead.priority !== 'NORMAL' && <div>
            <dt>Приоритет</dt>
            <dd>{priorityNames[lead.priority]}</dd>
          </div>}
          {lead.scheduled_at && <div>
            <dt>Дата работ</dt>
            <dd>{date(lead.scheduled_at)}</dd>
          </div>}
          {lead.completed_at && <div>
            <dt>Завершение</dt>
            <dd>{date(lead.completed_at)}</dd>
          </div>}
        </dl>
        {consultation && (
          <a className={styles.related} href={'#/dialogs/' + encodeURIComponent(consultation.id)}>
            Открыть связанную консультацию
          </a>
        )}
        {transitions[lead.status].length
          ? (
            <form
              onSubmit={(event) => {
                void submit(event)
              }}
            >
              <div className={styles.formGrid}>
                <label>
                  Новый статус<select
                    value={target}
                    onChange={(event) => setTarget(event.target.value as LeadStatus)}
                    required
                  >
                    <option value=''>Выберите переход</option>
                    {transitions[lead.status].map((key) => (
                      <option key={key} value={key}>
                        {leadGroupNames[leadGroup(key)]}{leadGroup(key) !== key ? ' · ' + statusNames[key] : ''}
                      </option>
                    ))}
                  </select>
                </label>
                {(target === 'SCHEDULED' || target === 'COMPLETED') && (
                  <label>
                    {target === 'SCHEDULED' ? 'Дата и время работ' : 'Дата и время завершения'}
                    <input name='date' type='datetime-local' required />
                  </label>
                )}
              </div>
              {failure && <Notice alert>{failure}</Notice>}
              {success && <Notice>{success}</Notice>}
              <button type='submit' disabled={busy || !target}>
                {busy ? 'Сохраняем…' : 'Изменить статус'}
              </button>
            </form>
          )
          : <Notice>Заявка завершена. Дальнейшие переходы недоступны.</Notice>}
      </div>
    </section>
  )
}
