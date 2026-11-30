import { empty, normalized } from './model'
import type { Connection, CrmApi, Profile, Snapshot, User } from './model'

export interface CrmState {
  phase: 'booting' | 'signedOut' | 'profile' | 'denied' | 'error' | 'ready'
  user: User | null
  profile: Profile | null
  data: Snapshot
  connection: Connection
  syncing: boolean
  loaded: boolean
  error: string
}
export class CrmController {
  private state: CrmState = {
    phase: 'booting',
    user: null,
    profile: null,
    data: empty,
    connection: 'connecting',
    syncing: false,
    loaded: false,
    error: '',
  }
  private listeners = new Set<() => void>()
  private epoch = 0
  private unwatch?: () => void
  private refreshTask?: Promise<void>
  private dirty = false
  constructor(readonly api: CrmApi) {}
  getState = () => this.state
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
  private set(patch: Partial<CrmState>) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((listener) => listener())
  }
  start() {
    let active = true
    let authEvents = 0
    const stop = this.api.onAuth((user) => {
      authEvents++
      if (active) void this.authenticate(user)
    })
    void this.api.session().then((user) => {
      if (active && !authEvents) void this.authenticate(user)
    }).catch(() => {
      if (active) {
        this.set({ phase: 'error', error: 'Не удалось восстановить сессию. Попробуйте ещё раз.' })
      }
    })
    return () => {
      active = false
      this.epoch++
      stop()
      this.unwatch?.()
      this.refreshTask = undefined
    }
  }
  private async authenticate(user: User | null) {
    const epoch = ++this.epoch
    this.unwatch?.()
    this.unwatch = undefined
    this.refreshTask = undefined
    this.dirty = false
    this.set({
      phase: user ? 'profile' : 'signedOut',
      user,
      profile: null,
      data: empty,
      error: '',
      connection: 'connecting',
      syncing: false,
      loaded: false,
    })
    if (!user) return
    try {
      const profile = await this.api.profile(user.id)
      if (epoch !== this.epoch) return
      if (!profile || profile.id !== user.id || !['ADMIN', 'MANAGER'].includes(profile.role)) {
        this.set({ phase: 'denied' })
        return
      }
      this.set({ phase: 'ready', profile })
      this.unwatch = this.api.watch(() => {
        void this.refresh()
      }, (connection) => {
        if (epoch !== this.epoch) return
        this.set({ connection })
        if (connection === 'online') void this.refresh()
      })
      await this.refresh()
    } catch {
      if (epoch === this.epoch) {
        this.set({
          phase: 'error',
          data: empty,
          error: 'Не удалось проверить доступ. Повторите вход.',
        })
      }
    }
  }
  refresh = (): Promise<void> => {
    if (this.state.phase !== 'ready' || !this.state.user) return Promise.resolve()
    if (this.refreshTask) {
      this.dirty = true
      return this.refreshTask
    }
    const epoch = this.epoch
    const user = this.state.user
    this.set({ syncing: true })
    this.refreshTask = (async () => {
      try {
        do {
          this.dirty = false
          const profile = await this.api.profile(user.id)
          if (epoch !== this.epoch) return
          if (!profile || profile.id !== user.id || !['ADMIN', 'MANAGER'].includes(profile.role)) {
            this.unwatch?.()
            this.set({ phase: 'denied', data: empty, profile: null, loaded: false })
            return
          }
          const data = await this.api.snapshot()
          if (epoch !== this.epoch) return
          this.set({ data: normalized(data), profile, error: '', loaded: true })
        } while (this.dirty)
      } catch {
        if (epoch === this.epoch) {
          this.set({ error: 'Не удалось обновить данные. Проверьте соединение и повторите.' })
        }
      } finally {
        if (epoch === this.epoch) {
          this.refreshTask = undefined
          this.set({ syncing: false })
        }
      }
    })()
    return this.refreshTask
  }
  async signOut() {
    ++this.epoch
    this.unwatch?.()
    this.unwatch = undefined
    this.refreshTask = undefined
    this.set({
      phase: 'signedOut',
      user: null,
      profile: null,
      data: empty,
      error: '',
      connection: 'offline',
      syncing: false,
      loaded: false,
    })
    try {
      await this.api.signOut()
    } catch {
      this.set({ error: 'Выход не подтверждён. Повторите выход перед закрытием приложения.' })
    }
  }
  retry = () => {
    void this.api.session().then((user) => this.authenticate(user)).catch(() =>
      this.set({ phase: 'error', error: 'Сервис входа недоступен.' })
    )
  }
}
