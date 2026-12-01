export function frontendEnvironment(environment: string, url: string, key: string) {
  const target = new URL(url)
  if (
    target.username || target.password || target.search || target.hash || target.pathname !== '/'
  ) {
    throw new Error('Укажите только адрес проекта Supabase без пути и параметров.')
  }
  if (environment === 'development') {
    if (
      target.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(target.hostname) ||
      target.port !== '54321'
    ) {
      throw new Error('Development разрешает только локальный Supabase на порту 54321.')
    }
  } else if (environment === 'production') {
    if (
      target.protocol !== 'https:' || target.port ||
      !/^[a-z0-9-]+\.supabase\.co$/.test(target.hostname)
    ) {
      throw new Error('Production требует HTTPS-адрес отдельного проекта Supabase.')
    }
  } else throw new Error('Неизвестное окружение CRM.')
  if (key.startsWith('sb_secret_')) throw new Error('Серверный ключ запрещён в браузере.')
  if (!key.startsWith('sb_publishable_')) {
    try {
      if (
        !key.startsWith('eyJ') ||
        JSON.parse(atob(key.split('.')[1].replaceAll('-', '+').replaceAll('_', '/'))).role !==
          'anon'
      ) throw new Error()
    } catch {
      throw new Error('Используйте только публичный anon/publishable ключ.')
    }
  }
  return target.origin
}
