# Telegram — Contact Flow Fix

01.12.2026. main, без commit/push/cloud deployment и полного набора тестов. Бот оставлен подключённым по явному ответу владельца. Сайт/AI провайдеры/медиа-инструменты не изменялись.

| Область | Статус | Фактический результат |
| --- | --- | --- |
| Исходный webhook | PASS проверки | getMe подтвердил @aquaprema_bot; webhook отсутствовал, pending=1. Неподтверждённое обновление прочитано без offset/ack, принадлежало ранее подтверждённому собственному тестовому чату |
| Описание | PASS | set/getMyDescription default/ru подтверждены, short description обновлён; только текст, назначение без обещаний цен/сроков |
| /start и media routing | PASS targeted tests | START/UNSUPPORTED отдельны от IncomingText. Голосовое/фото/видео/документ/стикер/location получают служебный ответ; CRM receive не вызывается, media не скачиваются |
| Secret / лимиты | PASS | Неверный secret 401 до global guard; после секрета прежний global и sender guard. Публичный proxy также отвергает неверный secret, не даёт Auth/Data API/Studio |
| Идемпотентность служебного ответа | PASS | Реальный SQL atomic claim: 3 параллельных START → одна попытка; media replay → одна попытка; UNKNOWN → PENDING и без повторного send. Новые SQL RPC права только service_role, anon denied |
| Живое неподдерживаемое сообщение | PASS API | Ожидавшее событие из собственного чата доставлено после регистрации и получило service_reply_status=SENT; исходный медиатип не сохранялся. Подтверждение получения на телефоне ожидается |
| Обычный текст / Realtime / Mock | PASS | Синтетический текст через настоящий защищённый proxy → Edge → PostgreSQL → существующий frontend CrmController, без refresh; повтор без дубля. suggestReply вернул HEATING и 3 фактических synthetic источника через Mock; ответ этим тестом не отправлялся |
| /start и новое голосовое с телефона | PARTIAL | Unit/SQL проверки пройдены. Владельцу предложены /start, тестовое голосовое и «Тестовое отопление TG-CONTACT-1201». Маркер пока не получен — не объявляется пройденным live тестом |
| Ручная отправка из UI | NOT RUN | Владельцу выдан прямой локальный диалог и шаги AI → вставить → добавить TG-CONTACT-OK → отправить; маркер OUTBOUND/SENT пока отсутствует |
| Текущее подключение | PASS | getWebhookInfo: configured=true, matchesRequestedUrl=true, pending=0, deliveryError=false; CRM HTTP 200, proxy и tunnel оставлены работать |

## Выполненные команды

- deno test tests/telegram-contact.test.ts — exit 0, 2/2 новых сценария.
- deno check telegram-webhook/index.ts send-message/index.ts — exit 0.
- npx.cmd --yes supabase@3.4.0 migration up --local — exit 0, только 011, без reset/seed/удаления volumes.
- Новая tests/telegram-contact-integration.test.ts через локальный launcher с TEST_* только в памяти — exit 0, 1/1; настоящий локальный RPC и Mock транспорт, только свой synthetic namespace, cleanup проверяет ошибки.
- HTTPS probe к webhook-only tunnel — exit 0: GET webhook 405, остальные root/rest/auth paths 404, неверный secret 401, правильный ignored update 200.
- npm run telegram:webhook:configure — exit 0, ранее отсутствовавший webhook зарегистрирован с drop_pending_updates=false.
- Временный live-check harness с настоящими frontend API/controller — PASS входящего Realtime, grounded Mock AI и текстового replay. Ответ из CRM им не отправлялся. Secrets/URLs с токеном/медиа в output не печатались.

Миграция 011 расширяет существующий ledger, не создаёт таблиц. Старые миграции не переписывались. Изменены Messaging/ports, SupabaseMessagingStore, parser/handler и существующий webhook composition; добавлены только два targeted test файла, краткие инструкции и этот отчёт. Новый unit включён в будущий стандартный backend task, полный task не запускался.

**NOT RUN:** полный npm check/ci/build/pgTAP, старые наборы, браузерный E2E. Фактические тесты не подменяются предыдущими результатами. Media decoding/download/новый AI отсутствуют. При PENDING возможен пропуск ответа после аварии, но повтор webhook не создаёт слепую повторную отправку. Это осознанная граница Telegram sendMessage без серверного idempotency key.
