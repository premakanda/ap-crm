# ADR-007. Backend, Repository и Dependency Injection

- Статус принят для реализации Sprint 03 по заданию владельца.
- Дата 2026-11-30.

## Контекст

Схема и RLS приняты в Sprint 02. Требуется реализовать сценарии отдельно от SDK и проверить первый защищённый endpoint. Клиентский authenticated не имеет прав записи в таблицы.

## Решение

Domain содержит типы, BackendError и правила Lead/Message. Application содержит компактный Crm с именованными сценариями и минимальные интерфейсы репозиториев. Отдельные классы-обёртки для каждого метода на этом объёме не вводятся.

Clock, IdGenerator и репозитории передаются через constructor. Domain/Application не импортируют SDK, Deno.env или внешние API. Infrastructure реализует Repository через Supabase SDK 2.49.8 и InMemoryRepositories. HTTP adapter преобразует транспорт. Точка сборки — create-lead/index.ts.

Опубликован POST create-lead. Проверка JWT включена, обработчик дополнительно вызывает Auth getUser и читает profiles по проверенному user.id. Role из body/metadata не принимается. Административный client скрыт внутри серверной composition root. Browser grants и RLS не меняются.

Lead и Conversation используют optimistic concurrency по updated_at. Дедупликация Message использует существующий частичный UNIQUE и обработку 23505 с чтением и сравнением записи. Внешний ID с другим содержимым отклоняется.

## Последствия

Бизнес-сценарии проверяются в памяти и на PostgreSQL. Миграции Sprint 02 сохранены. Серверные сценарии реализуют переходы поверх принятых CHECK/FK.

JWT и профиль проверяются до записи через service_role. Application также проверяет actor для действий сотрудника. Неопубликованные сценарии остаются внутренним API доверенных адаптеров.

Ошибки не раскрывают сырые данные SDK. Логи содержат requestId/code/status. Платформенный 401 может предшествовать обработчику и иметь форму Supabase.

Для составного Telegram workflow понадобится отдельная транзакционная граница. Общий transaction framework без рабочего сценария не добавляется.
