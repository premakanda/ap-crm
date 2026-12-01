# Sprint 12.1 — локальный сквозной тест сайта и CRM

CRM: **http://127.0.0.1:5173/#/leads**. Использовать именно 127.0.0.1; localhost:5173 занят другим проектом, его не изменяли. Сайт: **http://localhost:5174**.

Тестовый сотрудник: owner@aquaprema.invalid, ADMIN. Пароль находится только в игнорируемом `.env.crm.local` (CRM_LOCAL_PASSWORD), в документацию и архивы не включается. Вход проверен через настоящий Auth. Сотрудник сохранён для ручной работы, временная проверочная сессия завершена.

## Запрос формы

```text
POST http://127.0.0.1:54321/functions/v1/api/v1/leads
Content-Type: application/json
Idempotency-Key: <UUID одной отправки>
Origin: http://localhost:5174
```

Origin устанавливает браузер, добавлять его через JavaScript не нужно. Authorization, apikey и серверные ключи форме не требуются. name, phone и comment **обязательны** по уточнению Sprint 12.1. service не передаётся; классификация — только локальный Mock, при нераспознанном тексте/ошибке UNKNOWN.

```json
{
  "name": "Синтетический Клиент",
  "phone": "+999000000005",
  "comment": "Тестовая заявка на отопление с локального сайта"
}
```

Кнопка формы вызывает fetch с method POST, указанными Content-Type/Idempotency-Key, credentials:'omit' и JSON.stringify тела. Для новой заявки — новый crypto.randomUUID(); для ручного повтора того же тела после timeout — **сохранить прежний UUID**, иначе получится новая заявка. Ожидается 202 и data.accepted=true. Пустой/отсутствующий comment — 400; другой Origin — 403; лимит — 429 с Retry-After=60. Квота 30 валидных попыток/min, исход WEBSITE, статус NEW. Реальные клиентские данные не использовать.

## Что оставлено работающим

Docker и Supabase уже работали, контейнеры/volumes не пересоздавались. Миграции до 010 включительно применены без reset/seed; 010 добавляет leads в публикацию supabase_realtime, RLS не меняет. Edge Functions запущены с `.env.crm-live.local`, сеть ap-crm-local, HTTP gateway только 127.0.0.1:54321. API включён только локальным WEBSITE_API_ENABLED=true, разрешён Origin http://localhost:5174, integration synthetic-website-live. Telegram env синтетические, ngrok/настоящий бот не запускались. Корневой .env.example сохраняет безопасное WEBSITE_API_ENABLED=false.

CRM Vite слушает 127.0.0.1:5173. Сайт на localhost:5174 принадлежит отдельному проекту и не менялся. Остановка сервисов после теста — отдельное действие владельца. Для последующего запуска: стандартные `npm run infra:start` и `npm run dev`; Edge — существующий Supabase CLI 3.4.0 `functions serve --env-file .env.crm-live.local --network-id ap-crm-local` из корня CRM. Показ статуса CLI с ключами в публичные логи не копировать.

Frontend подписан на conversations/messages/**leads**. Состояние online устанавливается после system-сообщения postgres_changes=ok, а не только WebSocket SUBSCRIBED. Это закрывает окно пропуска первой записи; после reconnect snapshot перечитывается существующим контроллером. Основание — [Supabase Postgres Changes troubleshooting](https://supabase.com/kb/troubleshooting/realtime-postgres-changes-troubleshooting). Поля source/category пока не имеют отдельных новых UI-компонентов: заявка видна в прежнем списке по описанию/клиенту.

Локальный Kong сам отвечает на OPTIONS: 200 и ACAO=*, разрешает content-type/idempotency-key. POST дополнительно проверяет точный Origin в Edge и отвергает чужой (проверено 403). Это локальная конфигурация gateway, не утверждение о готовности публичного CORS. В интернет сервисы не выставлялись; production gates Sprint 11 сохраняются.

Фактически проверен настоящий POST через Edge → PostgreSQL → authenticated Realtime → **существующие frontend supabaseApi и CrmController** без ручного refresh; WEBSITE/NEW/HEATING, повтор 202, missing/blank comment 400, чужой Origin 403. В БД оставлены только синтетические записи live smoke для просмотра владельцем. Полный набор тестов, production build, cloud deployment, commit/push не выполнялись. Подробности — [Self Review Sprint 12.1](../reviews/sprint-12-1-review.md).
