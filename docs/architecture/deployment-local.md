# Локальное развёртывание AquaPrema CRM

Проверенное окружение Windows и Docker Desktop с Linux Engine, context desktop-linux. CLI 3.4.0 управляет сервисами по существующему supabase/config.jsonc. Node.js запускает Vite и тонкую команду scripts/infra.mjs. Внешние интеграции и бизнес-сценарии остаются запланированными.

## C4 Deployment

```mermaid
C4Deployment
    title AquaPrema CRM - Local Deployment
    Deployment_Node(windows, "Windows Development Machine", "Windows") {
        Container(browser, "Browser", "Chrome", "Local CRM UI")
        Deployment_Node(node, "Node.js 22.20.0", "Windows process") {
            Container(vite, "Vite", "React SPA", "127.0.0.1:5173")
            Container(cli, "Supabase CLI 3.4.0", "npx via infra.mjs", "Local lifecycle")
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
                Container(edge, "Edge Runtime container", "Deno-based image", "Internal HTTP 8081 verified, function execution planned for Sprint 03")
                ContainerDb(db, "PostgreSQL 17.12", "PostgreSQL", "127.0.0.1:54322 to 5432")
            }
            Deployment_Node(volumes, "Persistent Docker volumes", "Docker storage") {
                ContainerDb(dbvolume, "supabase_db_ap-crm", "Volume", "Mounted at /var/lib/postgresql/data")
                ContainerDb(edgevolume, "supabase_edge_runtime_ap-crm", "Volume", "Retained by CLI")
            }
        }
    }
    Rel(browser, vite, "Loads UI", "HTTP loopback 5173")
    Rel(cli, engine, "Manages local containers", "Docker API")
    Rel(kong, rest, "Routes Data API", "Docker network")
    Rel(kong, auth, "Routes Auth", "Docker network")
    Rel(kong, realtime, "Routes Realtime", "Docker network")
    Rel(studio, meta, "Reads metadata", "Docker network")
    Rel(rest, db, "Uses database", "SQL")
    Rel(db, dbvolume, "Persists data", "Volume mount")
```

Все узлы сервисов отражают фактически обнаруженные контейнеры. PostgreSQL, Studio, Auth, Data API и Mailpit проверены локальными запросами. Для Realtime проверено открытие WebSocket через gateway, полноценная подписка на бизнес-данные запланирована позднее. Для Edge Runtime подтверждены процесс, TCP-listener 8081 и HTTP-ответ 404. Проверка исполнения первой согласованной функции отложена до Sprint 03. Ребро монтирования edge-volume не нарисовано, поскольку том существует, но фактический mount текущего контейнера не обнаружен.

Реализованный frontend пока получает данные только из собственного кода. Вызовы Supabase из CRM, бизнес-функции, Telegram, AI, RAG и сайт остаются планом из [Context и Container](c4.md).

Публикации 54321–54324 ограничены IPv4 loopback. Порт 5173 также слушает loopback. Внутренняя Docker-сеть доступна её контейнерам. Эта привязка ограничивает вход с LAN, но не заменяет Auth, RLS и контроль доступа к компьютеру.
