# ADR-008. Telegram, атомарный приём и однократная попытка отправки

- Дата: 30.11.2026.
- Статус: принято для реализации Sprint 04 по заданию владельца; независимое ревью ожидается.

## Контекст

Telegram повторяет webhook при неуспешном HTTP-ответе, запросы могут приходить параллельно. Отдельные REST-вставки клиента и сообщения оставляли бы частичные данные. Для отправки Bot API не предоставляет ключ идемпотентности: потеря ответа не доказывает, что сообщение не доставлено.

## Решение

MessagingProvider определён в Application. TelegramAdapter реализует его через fetch без SDK. Он отправляет только chat_id и text, без parse_mode, платных broadcast и автоматических повторов. Domain/Application не импортируют Telegram API и Supabase SDK.

telegram-webhook — единственная функция с verify_jwt=false. Она проверяет X-Telegram-Bot-Api-Secret-Token до JSON parsing, POST, application/json и лимит 64 KiB. Секрет сравнивается по SHA-256 без раннего выхода по байтам. Принимаются только обычные текстовые message из private chat с небoтовым отправителем и совпадающими положительными chat/user ID. Неподдерживаемые события получают 200 ignored без записи; неверный поддерживаемый payload получает 400.

Новая аддитивная миграция создаёт receive_telegram_text: event, customer, channel, conversation, reopen и message сохраняются одной транзакцией. Advisory transaction lock сериализует одну integration_key/user identity; UNIQUE защищает внешние ID. SHA-256 нормализованных значимых полей в webhook_events.payload_fingerprint отличает повтор от конфликта payload. Хеш не является анонимизацией: он остаётся серверной метаинформацией и не отдаётся браузеру. Любое исключение откатывает всю обработку, включая регистрацию события. Поэтому FAILED-события после rollback отдельно не сохраняются: ответ 5xx позволяет повторить доставку.

Повтор того же event возвращает duplicate. Тот же message под другим event не вставляется повторно и не открывает заново закрытый диалог; новое сообщение открывает диалог и очищает closed_at. Конфликт содержимого даёт 409. Заявки не создаются.

send-message сохраняет verify_jwt=true и проверяет auth.getUser, затем profiles. ADMIN/MANAGER передают requestId UUID, conversationId и content. requestId используется как messages.id: его нужно сохранить и повторять при сетевых сбоях. reserve_telegram_reply атомарно создаёт PENDING и только одному вызову возвращает created=true. Проверяются сотрудник, Telegram-канал, integration_key, private chat ID, незакрытый диалог и неизменность команды при повторе. Другой сотрудник не может присвоить себе тот же requestId.

После commit резервирования производится ровно одна попытка sendMessage. Подтверждённый успех сохраняет SENT и внешний ID. Явный Telegram 4xx с ok=false даёт FAILED. Network timeout, 5xx, некорректный ответ и сбой сохранения успеха оставляют PENDING. Повтор requestId возвращает состояние и не вызывает Telegram, включая FAILED. PENDING может означать как прерывание до вызова, так и доставленное сообщение с потерянным ответом; exactly-once delivery не обещается. Для повторной ручной попытки с новым ID сотрудник должен сначала проверить переписку. Автоматический worker и reconciliation UI не входят в Sprint 04.

Обе RPC — SECURITY INVOKER с пустым search_path, execute только service_role. Browser grants/RLS не расширяются. service_role остаётся доверенным контекстом; reserve дополнительно проверяет профиль сотрудника. SQL закрепляет инварианты для транзакции, Application координирует workflow и транспорт.

## Последствия и проверка

БД и HTTP-транспорт разделены; входящий workflow проверяется настоящим PostgreSQL, исходящий — PostgreSQL плюс подменённый fetch. Локальные Edge Functions проверяются синтетическими HTTP-запросами. Реальный бот и HTTPS-туннель не подключались. Это отдельная приёмочная проверка после согласования маршрута, который открывает только webhook, сохраняя Supabase закрытым.

Источники: [Telegram Bot API](https://core.telegram.org/bots/api), [setWebhook](https://core.telegram.org/bots/api#setwebhook), [sendMessage](https://core.telegram.org/bots/api#sendmessage).
