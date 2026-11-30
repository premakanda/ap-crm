# C4 Component — Backend Sprint 03

Диаграмма раскрывает контейнер Edge Functions. Реализован create-lead, остальные сценарии доступны как внутренний Application API. Telegram и AI не подключены.

```mermaid
C4Component
    title AquaPrema CRM - Backend Components
    Container_Ext(caller, "Caller", "HTTP client", "Verified employee request")
    Container_Ext(auth, "Supabase Auth", "GoTrue", "Validates user JWT")
    ContainerDb_Ext(db, "PostgreSQL", "Supabase Data API", "Sprint 02 schema and RLS")
    Container_Boundary(edge, "Edge Functions / Deno") {
        Component(root, "create-lead/index.ts", "Composition root", "Builds clients, repositories and handler")
        Component(http, "HTTP adapter", "adapters/create-lead-http.ts", "Input mapping and safe responses")
        Component(app, "Crm Use Cases", "application/crm.ts", "Customer, conversation, message and lead scenarios")
        Component(domain, "Domain", "domain", "Models, errors and business rules")
        Component(ports, "Repository contracts", "application/ports.ts", "Interfaces, Clock and IdGenerator")
        Component(repo, "SupabaseRepositories", "infrastructure", "Persistence, uniqueness and CAS")
        Component(memory, "InMemoryRepositories", "infrastructure", "Unit test implementation")
    }
    Rel(caller, http, "POST create-lead", "JWT and JSON")
    Rel(root, http, "Injects authentication and use case")
    Rel(root, auth, "getUser validates JWT", "Local Auth API")
    Rel(root, repo, "Reads profile for verified user")
    Rel(http, app, "Passes validated command and actor")
    Rel(app, domain, "Applies business rules")
    Rel(app, ports, "Depends on interfaces")
    Rel(repo, ports, "Implements")
    Rel(memory, ports, "Implements for unit tests")
    Rel(repo, db, "Server client reads and writes", "PostgREST")
```

Application → contracts отражает зависимости исходного кода, repo → Data API — поток исполнения. Domain и Application не импортируют инфраструктуру. В момент выполнения внедрённый repository обращается к PostgreSQL.

Composition root использует отдельный Auth client для getUser, затем читает profiles серверным repository. После проверки actor HTTP вызывает createLead. ADMIN/MANAGER определяются по БД. Привилегированный ключ не возвращается вызывающему.

Контракты обеспечивают optimistic concurrency для обновлений и идемпотентность сообщения с внешним ID. Команды и ограничения приведены в [инструкции Backend](../development/backend.md).
