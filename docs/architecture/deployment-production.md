# Подготовленная production-топология

Sprint 11: план ручного размещения, **не фактическое развёртывание**. Локальная топология остаётся в [deployment-local.md](deployment-local.md). Сайт АкваПрема отдельно, не изменяется.

```mermaid
flowchart LR
    owner[Владелец: отдельное разрешение на выпуск]
    git[main / GitHub Actions: typecheck и build]
    web[Vercel: статический Frontend, CSP и HTTP headers]
    auth[Supabase Auth: signup выключен, profiles RBAC]
    edge[Supabase Edge: JWT, CORS, общие квоты, safe logs]
    db[(PostgreSQL: CRM, knowledge, rate counters / RLS)]
    mock[MockAIProvider: без внешних запросов]
    backup[Зашифрованные backup вне Git, восстановление отдельно]
    git -. без автоматического deploy .-> owner
    owner -. ручной выпуск после проверок .-> web
    owner -. миграции и функции вручную .-> edge
    web -->|HTTPS| auth
    web -->|JWT / HTTPS| edge
    web -->|JWT / RLS / HTTPS и WSS| db
    edge -->|service-only RPC| db
    edge --> mock
    owner -. контролирует backup и restore .-> backup
```

Data API/Realtime находятся в Supabase; стрелка web → db обозначает доступ через эти сервисы, не прямое PostgreSQL-соединение браузера. Реальный AI и Telegram включаются только отдельным заданием. Порядок выпуска, rollback и launch gates — [Deployment Guide](../development/deployment.md).
