# Локальное развёртывание AquaPrema CRM

Проверенное окружение Windows и Docker Desktop с Linux Engine, context desktop-linux. CLI 3.4.0 управляет сервисами по существующему supabase/config.jsonc. Node.js запускает Vite, infra.mjs и отдельный webhook-only proxy. Backend и Telegram-adapter реализованы; реальный обмен с ботом проверяется отдельно в Sprint 04.1.

## C4 Deployment

```mermaid
C4Deployment
    title AquaPrema CRM - Local Deployment
    Deployment_Node(internet, "Optional live-test ingress", "External services") {
        Container(telegram, "Telegram Bot API", "Telegram", "Only owner test chat")
        Container(publicWebhook, "ngrok free dev-domain", "HTTPS", "Only webhook route is forwarded by local proxy")
    }
    Deployment_Node(windows, "Windows Development Machine", "Windows") {
        Container(browser, "Browser", "Chrome", "Local CRM UI")
        Deployment_Node(node, "Node.js 22.20.0", "Windows process") {
            Container(vite, "Vite", "React SPA", "127.0.0.1:5173")
            Container(cli, "Supabase CLI 3.4.0", "npx via infra.mjs", "Local lifecycle")
            Container(proxy, "Telegram webhook-only proxy", "Node.js", "127.0.0.1:8787, POST /telegram-webhook and secret only")
            Container(tunnel, "ngrok agent 3.39.13", "Optional live test", "Only to proxy, inspection and logs disabled")
        }
        Deployment_Node(engine, "Docker Engine 28.0.1", "Docker Desktop Linux environment") {
            Deployment_Node(network, "ap-crm-local", "Bridge network", "host_binding_ipv4=127.0.0.1") {
                Container(kong, "API Gateway", "Kong", "127.0.0.1:54321 to 8000")
                Container(rest, "Data API", "PostgREST", "Internal 3000")
                Container(auth, "Auth", "GoTrue", "Internal 9999")
                Container(realtime, "Realtime", "Elixir", "Internal 4000")
                Container(studio, "Studio", "Web app", "127.0.0.1:54323 to 3000")
                Container(meta, "Postgres Meta", "Metadata API", "Internal 8080")
                Container(mail, "Mailpit", "Local mail", "127.0.0.1:54324 to 8025")
                Container(edge, "Edge Runtime container", "Deno-based image", "Internal HTTP 8081, create-lead, telegram-webhook and send-message")
                ContainerDb(db, "PostgreSQL 17.12", "PostgreSQL", "127.0.0.1:54322 to 5432")
            }
            Deployment_Node(volumes, "Persistent Docker volumes", "Docker storage") {
                ContainerDb(dbvolume, "supabase_db_ap-crm", "Volume", "Mounted at /var/lib/postgresql/data")
                ContainerDb(edgevolume, "supabase_edge_runtime_ap-crm", "Volume", "Retained by CLI")
            }
        }
    }
    Rel(browser, vite, "Loads UI", "HTTP loopback 5173")
    Rel(telegram, publicWebhook, "Delivers approved test update", "HTTPS and webhook secret")
    Rel(publicWebhook, tunnel, "Encrypted agent connection", "ngrok tunnel")
    Rel(edge, telegram, "Manual reply after staff JWT check", "HTTPS sendMessage")
    Rel(cli, engine, "Manages local containers", "Docker API")
    Rel(tunnel, proxy, "Forwards approved HTTPS endpoint", "HTTP loopback 8787")
    Rel(proxy, kong, "Only exact webhook upstream", "HTTP loopback 54321")
    Rel(kong, edge, "Routes local Edge Functions", "Docker network")
    Rel(kong, rest, "Routes Data API", "Docker network")
    Rel(kong, auth, "Routes Auth", "Docker network")
    Rel(kong, realtime, "Routes Realtime", "Docker network")
    Rel(studio, meta, "Reads metadata", "Docker network")
    Rel(rest, db, "Uses database", "SQL")
    Rel(db, dbvolume, "Persists data", "Volume mount")
```

Все узлы сервисов отражают локальную инфраструктуру. В Sprint 03 дополнительно подтверждено исполнение create-lead через gateway с проверкой JWT и роли. Старт functions serve монтирует рабочий код функций, детали первоначального Sprint 01 не описывают новый lifecycle serving. Полноценные бизнес-подписки Realtime остаются будущей проверкой.

Реализованный frontend пока получает данные только из собственного кода. Backend, RLS и Telegram workflow проверены локально синтетически. UI интеграция, AI, RAG и сайт остаются планом из [Context и Container](c4.md); live Telegram имеет отдельный статус проверки в отчёте Sprint 04.1.

Публикации 54321–54324 ограничены IPv4 loopback. Порт 5173 также слушает loopback. Внутренняя Docker-сеть доступна её контейнерам. Эта привязка ограничивает вход с LAN, но не заменяет Auth, RLS и контроль доступа к компьютеру.

Sprint 04.1 добавляет отдельный proxy на loopback 8787 и ngrok только к нему. Внешний маршрут /telegram-webhook не предоставляет доступ к Studio, Auth, REST, PostgreSQL и другим функциям. Проверенный код локального proxy и наличие агента не означают завершённый live E2E: фактический статус находится в отчёте Sprint 04.1. Инспектор и inspection DB агента отключены; Full capture/log exports аккаунта дополнительно контролирует владелец. [Порядок проверки](../development/telegram-live.md).
