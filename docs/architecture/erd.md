# Модель данных Sprint 02

Семь бизнес-таблиц созданы миграцией 20261130000100_crm_schema.sql. Идентификаторы UUID, даты timestamptz, стоимость numeric(12,2). Все связи используют ON DELETE RESTRICT. Связанные записи удаляются только явно согласованным серверным сценарием с учётом сроков хранения.

```mermaid
erDiagram
    AUTH_USERS ||--o| PROFILES : identifies
    CUSTOMERS ||--o{ CUSTOMER_CHANNELS : has
    CUSTOMERS ||--o{ CONVERSATIONS : has
    CONVERSATIONS ||--o{ MESSAGES : contains
    CUSTOMERS ||--o{ LEADS : requests
    PROFILES o|--o{ MESSAGES : authors
    PROFILES o|--o{ LEADS : assigned

    AUTH_USERS {
        uuid id PK
    }
    PROFILES {
        uuid id PK,FK
        text role
        text display_name
        timestamptz created_at
        timestamptz updated_at
    }
    CUSTOMERS {
        uuid id PK
        text name
        text phone
        timestamptz created_at
        timestamptz updated_at
    }
    CUSTOMER_CHANNELS {
        uuid id PK
        uuid customer_id FK
        text channel
        text integration_key
        text external_user_id
        timestamptz created_at
        timestamptz updated_at
    }
    CONVERSATIONS {
        uuid id PK
        uuid customer_id FK
        text channel
        text integration_key
        text external_chat_id
        text status
        timestamptz closed_at
        timestamptz created_at
        timestamptz updated_at
    }
    MESSAGES {
        uuid id PK
        uuid conversation_id FK
        text channel FK
        text direction
        text author_type
        uuid author_profile_id FK
        text content
        text external_message_id
        text delivery_status
        timestamptz created_at
        timestamptz updated_at
    }
    LEADS {
        uuid id PK
        uuid customer_id FK
        text source
        text description
        text status
        text priority
        text service_category
        text object_type
        text locality
        text address
        numeric estimated_price
        numeric agreed_price
        timestamptz scheduled_at
        timestamptz completed_at
        uuid assigned_to FK
        timestamptz created_at
        timestamptz updated_at
    }
    WEBHOOK_EVENTS {
        uuid id PK
        text channel
        text integration_key
        text external_event_id
        text status
        text payload_fingerprint
        timestamptz created_at
        timestamptz updated_at
    }
```

## Идентичность и ограничения

| Таблица | Уникальный ключ |
| --- | --- |
| customer_channels | channel, integration_key, external_user_id |
| conversations | channel, integration_key, external_chat_id |
| messages | conversation_id, external_message_id при непустом внешнем ID |
| webhook_events | channel, integration_key, external_event_id |

integration_key — устойчивое имя конкретного подключения, например synthetic-bot в seed. Это идентификатор подключения, его значение не содержит токен. Внешние ID хранятся текстом и интерпретируются адаптером.

channel задаётся токеном в верхнем регистре. Для Telegram обязателен external_chat_id, для входящего Telegram-сообщения — external_message_id. Поле messages.channel связано составным FK с conversations(id, channel), поэтому CHECK входящего сообщения проверяется на согласованных данных. Исходящее сообщение требует delivery_status. STAFF требует author_profile_id, CUSTOMER используется для входящих, STAFF и SYSTEM — для исходящих.

Для цены запрещены отрицательные значения и NaN. Даты и updated_at есть во всех таблицах. BEFORE UPDATE trigger сохраняет исходный created_at и назначает updated_at через clock_timestamp(), даже если клиент передал другое значение.

Индексы покрывают все дочерние FK, историю сообщений, списки заявок и ожидающие webhook-события. UNIQUE и PK создают дополнительные индексы PostgreSQL.

WebhookEvent хранит идентичность и состояние RECEIVED / PROCESSED / FAILED. Raw payload и секреты не сохраняются. Sprint 04 добавляет nullable payload_fingerprint (SHA-256 значимых полей), атомарную RPC receive_telegram_text и reserve_telegram_reply. Успешный приём фиксирует PROCESSED; при сбое вся транзакция, включая событие, откатывается. Идемпотентность отправки использует messages.id=requestId, состояния PENDING/SENT/FAILED; см. [ADR-008](../adr/008-telegram-integration.md).

## Закрытие диалога

Аддитивная миграция 20261130000200_conversation_closed_at.sql добавляет closed_at timestamptz. CHECK требует дату при CLOSED и NULL при OPEN или WAITING_CUSTOMER. Закрытие должно одним UPDATE устанавливать status и closed_at, повторное открытие — устанавливать новый статус и closed_at = NULL. Автоматического изменения статуса или даты триггером нет. Серверный сценарий управления диалогом относится к следующему этапу.

Для ранее закрытых строк дата закрытия неизвестна. Миграция использует прежний updated_at как приближённую историческую дату, исходная строка не удаляется. Seed содержит только OPEN-диалоги, поэтому остаётся без изменения.

## Доступ

| Контекст | Клиенты, каналы, диалоги, сообщения, заявки | Профили | Webhook events |
| --- | --- | --- | --- |
| ADMIN через authenticated | Чтение | Чтение всех | Запрещено |
| MANAGER через authenticated | Чтение | Только свой | Запрещено |
| authenticated без профиля | Нет строк | Нет строк | Запрещено |
| anon | Запрещено | Запрещено | Запрещено |
| Доверенный service_role | Серверные операции | Серверные операции | Серверные операции |

RLS включён и принудительно применяется к обычным владельцам таблиц. PostgreSQL superuser и роли BYPASSRLS остаются доверенными. Сотрудникам выдан только SELECT, политик записи нет. Роль берётся из profiles по auth.uid(), JWT metadata роль не назначает. Приватный SECURITY DEFINER helper без аргументов устраняет рекурсию политики profiles, его search_path пуст.

## Переходы Lead для Sprint 03

```mermaid
stateDiagram-v2
    NEW --> QUALIFICATION
    QUALIFICATION --> NEGOTIATION
    NEGOTIATION --> SCHEDULED
    SCHEDULED --> IN_PROGRESS
    IN_PROGRESS --> COMPLETED
    NEW --> CANCELLED
    QUALIFICATION --> CANCELLED
    NEGOTIATION --> CANCELLED
    SCHEDULED --> CANCELLED
    IN_PROGRESS --> CANCELLED
    NEGOTIATION --> QUALIFICATION
    SCHEDULED --> NEGOTIATION
```

SCHEDULED требует scheduled_at, COMPLETED требует completed_at. Эти инварианты строки обеспечены CHECK уже в Sprint 02. Допустимые переходы проверяются в domain/rules.ts и application/crm.ts Backend Sprint 03. Все 49 пар статусов покрыты unit-тестом. Переходы из COMPLETED и CANCELLED запрещены. Статусы Conversation и доставки Message независимы от Lead.
