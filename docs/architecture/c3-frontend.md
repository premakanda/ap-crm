# C4 Component — Frontend

Реализация Sprint 05 с Mock AI Sprint 07 и минимальным RAG Sprint 09. [ADR-009](../adr/009-frontend-auth-and-realtime.md) описывает CRM, [ADR-010](../adr/010-ai-assistant-mock.md) — Mock-предложения без автоматических действий.

```mermaid
C4Component
    title AquaPrema CRM — Frontend components
    Person(staff, "Сотрудник", "ADMIN или MANAGER")
    Container_Boundary(web, "apps/web — React SPA") {
        Component(root, "App / SessionRoot", "React", "Сборка зависимостей, вход, защищённая рабочая область")
        Component(ui, "Workspace / Screens", "React, CSS Modules", "Dialogs, Dashboard, Customers, Leads; hash routes")
        Component(core, "CrmController / CrmApi", "TypeScript", "Сессия, profile gate, snapshots, epoch, дедупликация")
        Component(pending, "Pending operation", "TypeScript, localStorage", "Только requestId и время, запрет слепого повтора")
        Component(api, "Supabase adapter", "supabase-js, fetch", "Auth, чтение с RLS, Realtime, команды Backend")
    }
    Container(auth, "Supabase Auth", "Auth", "Проверка пользователя и сессии")
    Container(rest, "Data API", "PostgREST", "Чтение в рамках RLS")
    Container(rt, "Realtime", "WebSocket", "Изменения conversations/messages")
    Container(edge, "Edge Functions", "Deno", "create-lead, change-lead-status, send-message, ai-assistant Mock")
    Rel(staff, root, "Входит")
    Rel(root, ui, "Открывает после проверки доступа")
    Rel(root, core, "Создаёт и подписывается на состояние")
    Rel(ui, core, "Читает состояние и запускает действия")
    Rel(ui, pending, "Резервирует операцию до отправки")
    Rel(core, api, "Использует порт CrmApi")
    Rel(api, auth, "Вход, getUser, выход", "HTTP локально")
    Rel(api, rest, "Читает с user JWT", "HTTP локально")
    Rel(api, rt, "Подписывается, затем перечитывает", "WebSocket")
    Rel(api, edge, "Вызывает команды с user JWT", "HTTP локально")
```

Core не импортирует React или SDK. UI не создаёт SDK client и не пишет напрямую в таблицы. Защита маршрута обеспечивает UX; доступ к данным проверяют RLS и сервер. Полная диаграмма контейнеров: [C4](c4.md).

Sprint 09: тот же ai-assistant возвращает sources, UI показывает их текстовым списком; подтверждение переноса/отправки сохранено. Новых UI/API компонентов нет. [ADR-012](../adr/012-minimal-mock-rag.md).
