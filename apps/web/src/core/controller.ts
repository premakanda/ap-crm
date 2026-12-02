import { AccessError, empty, normalized } from './model'
import type { CrmApi, Profile, Snapshot, User } from './model'

export interface CrmState {
  phase: 'booting' | 'signedOut' | 'profile' | 'denied' | 'error' | 'ready'
  user: User | null
  profile: Profile | null
  data: Snapshot
  connection: 'connecting' | 'online' | 'offline'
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
  private lifecycle = 0
  private allowAuth = true
  private unwatch?: () => void
  private refreshTask?: Promise<void>
  private logoutTask?: Promise<void>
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
  private reset(phase: CrmState['phase'], user: User | null = null, error = '') {
    // Invalidate before unsubscribe: even synchronous CLOSED callbacks are stale.
    const epoch = ++this.epoch
    const stop = this.unwatch
    this.unwatch = undefined
    this.refreshTask = undefined
    this.dirty = false
    stop?.()
    this.set({
      phase,
      user,
      profile: null,
      data: empty,
      connection: 'offline',
      syncing: false,
      loaded: false,
      error,
    })
    return epoch
  }
  private accessLost(error: AccessError) {
    this.allowAuth = false
    this.reset(error.kind === 'unauthorized' ? 'signedOut' : 'denied', null, error.message)
  }
  start() {
    const lifecycle = ++this.lifecycle
    const epoch = this.reset(this.allowAuth ? 'booting' : 'signedOut')
    const stop = this.api.onAuth((user) => {
      if (lifecycle !== this.lifecycle || !this.allowAuth || this.logoutTask) return
      const ticket = this.reset(user ? 'profile' : 'signedOut', user)
      void this.authenticate(user, ticket)
    })
    if (this.allowAuth) void this.restore(epoch)
    return () => {
      stop()
      if (lifecycle !== this.lifecycle) return
      this.lifecycle++
      this.reset('booting')
    }
  }
  private async restore(epoch: number) {
    try {
      const user = await this.api.session()
      if (epoch !== this.epoch || !this.allowAuth) return
      this.set({ phase: user ? 'profile' : 'signedOut', user })
      await this.authenticate(user, epoch)
    } catch (error) {
      if (epoch !== this.epoch) return
      if (error instanceof AccessError) this.accessLost(error)
      else this.reset('error', null, 'Сервис входа недоступен. Проверьте соединение и повторите.')
    }
  }
  private validProfile(profile: Profile | null, user: User): profile is Profile {
    return Boolean(profile && profile.id === user.id && ['ADMIN', 'MANAGER'].includes(profile.role))
  }
  private async authenticate(user: User | null, epoch: number) {
    if (!user) return
    try {
      const profile = await this.api.profile(user.id)
      if (epoch !== this.epoch) return
      if (!this.validProfile(profile, user)) {
        this.accessLost(new AccessError('forbidden'))
        return
      }
      this.set({ phase: 'ready', profile, connection: 'connecting' })
      this.unwatch = this.api.watch(() => {
        if (epoch === this.epoch) void this.refresh()
      }, (connection) => {
        if (epoch !== this.epoch) return
        this.set({ connection })
        if (connection !== 'connecting') void this.refresh()
      })
      await this.refresh()
    } catch (error) {
      if (epoch !== this.epoch) return
      if (error instanceof AccessError) this.accessLost(error)
      else {
        this.reset('error', null, 'Не удалось проверить доступ. Проверьте соединение и повторите.')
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
    const task = Promise.resolve().then(async () => {
      try {
        do {
          this.dirty = false
          const profile = await this.api.profile(user.id)
          if (epoch !== this.epoch) return
          if (!this.validProfile(profile, user)) {
            this.accessLost(new AccessError('forbidden'))
            return
          }
          const data = await this.api.snapshot()
          if (epoch !== this.epoch) return
          this.set({ data: normalized(data), profile, error: '', loaded: true })
        } while (this.dirty)
      } catch (error) {
        if (epoch !== this.epoch) return
        if (error instanceof AccessError) this.accessLost(error)
        else this.set({ error: 'Не удалось обновить данные. Проверьте соединение и повторите.' })
      } finally {
        if (epoch === this.epoch) {
          this.refreshTask = undefined
          this.set({ syncing: false })
        }
      }
    })
    this.refreshTask = task
    return task
  }
  signOut(): Promise<void> {
    if (this.logoutTask) return this.logoutTask
    this.allowAuth = false
    const epoch = this.reset('signedOut')
    this.logoutTask = Promise.resolve().then(() => this.api.signOut()).catch(() => {
      if (epoch === this.epoch) {
        this.set({ error: 'Выход не подтверждён. Повторите выход перед закрытием приложения.' })
      }
    }).finally(() => {
      this.logoutTask = undefined
    })
    return this.logoutTask
  }
  async signIn(email: string, password: string) {
    if (this.logoutTask) throw new Error('Дождитесь завершения выхода и повторите вход.')
    this.allowAuth = true
    const epoch = this.reset('signedOut')
    try {
      await this.api.signIn(email, password)
      if (epoch === this.epoch) await this.restore(epoch)
    } catch (error) {
      if (epoch === this.epoch) {
        this.allowAuth = false
        throw error
      }
    }
  }
  retry = () => {
    if (this.logoutTask || this.state.phase === 'signedOut') return
    this.allowAuth = true
    const epoch = this.reset('booting')
    void this.restore(epoch)
  }
  private async command<T>(action: () => Promise<T>): Promise<T> {
    if (this.state.phase !== 'ready') throw new AccessError('unauthorized')
    const epoch = this.epoch
    try {
      const result = await action()
      if (epoch !== this.epoch) {
        throw new Error('Сессия изменилась. Проверьте результат операции перед повтором.')
      }
      return result
    } catch (error) {
      if (epoch === this.epoch && error instanceof AccessError) this.accessLost(error)
      throw error
    }
  }
  send = (input: Parameters<CrmApi['send']>[0]) => this.command(() => this.api.send(input))
  createLead = (input: Parameters<CrmApi['createLead']>[0]) =>
    this.command(() => this.api.createLead(input))
  changeLead = (input: Parameters<CrmApi['changeLead']>[0]) =>
    this.command(() => this.api.changeLead(input))
  updateCustomer = (input: Parameters<CrmApi['updateCustomer']>[0]) =>
    this.command(() => this.api.updateCustomer(input))
  suggestReply = (input: Parameters<CrmApi['suggestReply']>[0]) =>
    this.command(() => this.api.suggestReply(input))
}
