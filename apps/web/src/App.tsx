import styles from './App.module.css'

export function App() {
  return (
    <>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <span className={styles.wordmark}>AquaPrema CRM</span>
          <span className={styles.environment}>Локальная среда</span>
        </div>
      </header>

      <main className={styles.main}>
        <h1 className={styles.title}>Рабочая область</h1>
        <p className={styles.intro}>
          Здесь команда АкваПрема будет работать с обращениями клиентов.
        </p>

        <section className={styles.panel} aria-labelledby="requests-heading">
          <h2 className={styles.panelTitle} id="requests-heading">
            Обращения
          </h2>
          <div className={styles.empty}>
            <p className={styles.emptyTitle}>Пока нет обращений</p>
            <p className={styles.emptyDescription}>
              После подключения Telegram здесь появятся входящие сообщения.
            </p>
          </div>
        </section>
      </main>
    </>
  )
}
