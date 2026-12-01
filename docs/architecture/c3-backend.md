# C4 Component — Backend

Основная диаграмма ниже исторически описывает Sprint 12. В Sprint 12.2 существующий api расширен публичными изолированными консультациями; актуальное дополнение приведено в конце. Внешний AI и production не подключены. Единственный Telegram-бот теперь только уведомляет о заявках; прежние contact workflows в composition roots отключены.

```mermaid
C4Component
    title AquaPrema CRM - Backend Components
    Container_Ext(caller, "Caller", "HTTP client", "Verified employee request")
    Container_Ext(site, "Website form", "HTTP client", "Public write request, disabled by default")
    Container_Ext(auth, "Supabase Auth", "GoTrue", "Validates user JWT")
    Container_Ext(telegram, "Telegram", "Bot API", "Sprint 04.1 live test complete, webhook disabled")
    ContainerDb_Ext(db, "PostgreSQL", "Supabase Data API", "Sprint 02 schema and RLS")
    Container_Boundary(edge, "Edge Functions / Deno") {
        Component(websiteHttp, "api / POST v1 leads", "Website HTTP adapter", "Disabled by default, exact CORS, 8 KiB, idempotency key")
        Component(websiteStore, "SupabaseWebsiteStore", "Infrastructure", "Atomic website RPC, service_role only")
        Component(root, "create-lead/index.ts", "Composition root", "Builds clients, repositories and handler")
        Component(http, "HTTP adapter", "adapters/create-lead-http.ts", "Input mapping and safe responses")
        Component(statusRoot, "change-lead-status/index.ts", "Composition root", "Verified Auth user, database role and DI")
        Component(statusHttp, "Lead status HTTP", "adapters/change-lead-status-http.ts", "Strict status/date input and safe responses")
        Component(cors, "Browser CORS", "adapters/browser-cors.ts", "Exact environment origins and OPTIONS")
        Component(security, "Security runtime", "Infrastructure and HTTP adapters", "Global and staff/sender quotas, safe error logging")
        Component(app, "Crm Use Cases", "application/crm.ts", "Customer, conversation, message and lead scenarios")
        Component(domain, "Domain", "domain", "Models, errors and business rules")
        Component(ports, "Repository contracts", "application/ports.ts", "Interfaces, Clock and IdGenerator")
        Component(repo, "SupabaseRepositories", "infrastructure", "Persistence, uniqueness and CAS")
        Component(memory, "InMemoryRepositories", "infrastructure", "Unit test implementation")
        Component(msgHttp, "Messaging HTTP", "adapters/messaging-http.ts", "Secret webhook and JWT send-message")
        Component(msgRoot, "Messaging composition", "Entrypoints and messaging-runtime.ts", "Builds auth, store, provider and handlers")
        Component(msgApp, "Messaging", "application/messaging.ts", "Receive and reserve-dispatch-finish workflows")
        Component(msgPorts, "Messaging contracts", "Application", "MessagingStore and MessagingProvider")
        Component(msgStore, "SupabaseMessagingStore", "Infrastructure", "Atomic receive RPC and outgoing reservation")
        Component(tg, "TelegramAdapter", "Infrastructure / fetch", "Single sendMessage attempt with timeout")
        Component(aiHttp, "ai-assistant", "HTTP adapter / composition", "JWT, staff profile, CORS and conversationId")
        Component(aiCase, "SuggestReply", "Application", "One template, AIProvider/read ports and strict JSON validation")
        Component(agent, "AIAgent", "Application", "Allowlist, validated plan, max two tools, draft only")
        Component(aiRead, "SupabaseAIReader", "Infrastructure", "Last ten messages, read only")
        Component(aiMock, "MockAIProvider", "Infrastructure", "Deterministic local JSON, no external network")
        Component(aiSearch, "SearchKnowledge", "Application", "Pinned Mock embeddings, cosine Top-3")
        Component(aiEmbedding, "MockEmbeddingProvider", "Infrastructure", "mock-fnv1a-32-v1, 32 dimensions")
        Component(aiRpc, "SupabaseKnowledgeSearch", "Infrastructure", "Server-only public.search_knowledge RPC")
    }
    Rel(caller, http, "POST create-lead", "JWT and JSON")
    Rel(site, websiteHttp, "Public website request after separate enablement", "Origin, JSON and Idempotency-Key")
    Rel(websiteHttp, app, "Validated write-only submitWebsiteLead")
    Rel(app, aiMock, "Website comment classification only, bounded UNKNOWN fallback")
    Rel(websiteStore, app, "Implements WebsiteLeadStore port")
    Rel(websiteStore, db, "Customer, lead and event in one transaction", "submit_website_lead RPC")
    Rel(root, http, "Injects authentication and use case")
    Rel(root, auth, "getUser validates JWT", "Local Auth API")
    Rel(root, repo, "Reads profile for verified user")
    Rel(caller, cors, "Browser staff command", "Origin and JWT")
    Rel(cors, security, "HTTP safety wrapper, quotas only after verified authentication")
    Rel(security, db, "Atomic server-only consume_request_limit", "RPC, SHA-256 subject")
    Rel(cors, statusHttp, "Passes allowed request")
    Rel(statusRoot, statusHttp, "Injects authentication and use case")
    Rel(statusRoot, auth, "getUser validates JWT")
    Rel(statusRoot, repo, "Reads verified staff profile")
    Rel(statusHttp, app, "Calls changeLeadStatus with verified actor")
    Rel(http, app, "Passes validated command and actor")
    Rel(app, domain, "Applies business rules")
    Rel(app, ports, "Depends on interfaces")
    Rel(repo, ports, "Implements")
    Rel(memory, ports, "Implements for unit tests")
    Rel(repo, db, "Server client reads and writes", "PostgREST")
    Rel(telegram, msgHttp, "POST private text update", "Secret header")
    Rel(msgRoot, msgHttp, "Injects dependencies and verified actor")
    Rel(msgRoot, auth, "getUser validates staff JWT")
    Rel(msgRoot, repo, "Reads verified employee profile")
    Rel(caller, msgHttp, "POST send-message", "Verified staff JWT")
    Rel(msgHttp, msgApp, "Passes validated input")
    Rel(msgApp, msgPorts, "Depends on contracts")
    Rel(msgStore, msgPorts, "Implements storage")
    Rel(tg, msgPorts, "Implements provider")
    Rel(msgStore, db, "RPC transaction, reservation and status", "PostgREST")
    Rel(tg, telegram, "Sends plain text once", "HTTPS")
    Rel(caller, aiHttp, "POST ai-assistant", "Staff JWT and JSON")
    Rel(aiHttp, auth, "getUser validates JWT")
    Rel(aiHttp, repo, "Reads verified staff profile")
    Rel(aiHttp, aiCase, "Invokes with verified actor")
    Rel(aiRead, aiCase, "Implements conversation reader port")
    Rel(aiMock, aiCase, "Implements AIProvider port")
    Rel(aiRead, db, "Reads bounded context", "PostgREST")
    Rel(aiCase, agent, "Plans once, retrieves context and optional lead draft")
    Rel(agent, aiMock, "AIProvider planning, no external API")
    Rel(agent, aiSearch, "Read-only searchKnowledge, Top-3 and distance filter")
    Rel(aiEmbedding, aiSearch, "Implements embedding port")
    Rel(aiRpc, aiSearch, "Implements read-only search port")
    Rel(aiRpc, db, "Cosine Top-3 under service_role", "Supabase RPC")
```

Application → contracts отражает зависимости исходного кода, repo → Data API — поток исполнения. Domain и Application не импортируют инфраструктуру. В момент выполнения внедрённый repository обращается к PostgreSQL.

Composition root использует отдельный Auth client для getUser, затем читает profiles серверным repository. После проверки actor HTTP вызывает createLead. ADMIN/MANAGER определяются по БД. Привилегированный ключ не возвращается вызывающему.

Контракты обеспечивают optimistic concurrency для обновлений и идемпотентность сообщения с внешним ID. Команды и ограничения приведены в [инструкции Backend](../development/backend.md).

## Дополнение Sprint 12.2

```mermaid
flowchart LR
    Site[Website client] --> HTTP[Existing api: webChatHandler / websiteLeadHandler]
    HTTP --> Chat[WebChat application]
    HTTP --> CRM[Existing Crm factories and use cases]
    Chat --> CRM
    Chat --> Agent[Existing AIAgent]
    Agent --> RAG[Existing SearchKnowledge / pgvector RPC]
    Agent --> Mock[Existing MockAIProvider]
    Chat --> Port[WebChatStore contract]
    SQL[SupabaseWebChatStore] -. implements .-> Port
    SQL --> DB[(PostgreSQL: sessions, requests, CRM)]
    CRM --> DB
    Chat --> Notify[LeadNotifier contract after commit]
    CRM --> Notify
    Delivery[LeadNotifications] -. implements .-> Notify
    Delivery --> Claim[Atomic claim in existing webhook_events]
    Delivery --> Telegram[Existing TelegramAdapter: approved recipient only]
```

Домен/Application не зависят от Supabase SDK. Сессия проверяется сервером до квоты и не принимает чужих внутренних идентификаторов. Уведомление не получает имя/телефон/переписку, не блокирует уже сохранённую заявку. [ADR-016](../adr/016-web-consultations-and-notifications.md), [API Contract](../development/web-chat-api.md).
