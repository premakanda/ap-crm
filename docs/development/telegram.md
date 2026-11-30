# Telegram — локальная проверка и подключение

Sprint 04 поддерживает только текст из личных чатов. Frontend и автоматическое создание заявок не подключены. Реальный бот @aquaprema_bot и туннель в ходе разработки не использовались.

## Серверное окружение

TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET и TELEGRAM_INTEGRATION_KEY передаются только Edge Functions. Не использовать VITE_, параметры командной строки с секретом, скриншоты status или запись терминала. .env.example содержит пустые шаблоны. Реальный token получать и хранить у владельца; при раскрытии отозвать через BotFather. integration_key — постоянный идентификатор подключения, например aquaprema-telegram-primary, он не является токеном. Не менять его при перезапуске: смена создаст отдельное пространство идентичности.

Для локальных тестов создать игнорируемый .env.telegram.local со следующими **исключительно синтетическими** значениями:

```dotenv
TELEGRAM_BOT_TOKEN=synthetic-local-only
TELEGRAM_WEBHOOK_SECRET=synthetic-sprint04-webhook
TELEGRAM_INTEGRATION_KEY=synthetic-sprint04
```

После применения миграций и seed, при работающем локальном Supabase:

```sh
npm run infra:start
npx --yes supabase@3.4.0 functions serve --env-file .env.telegram.local --network-id ap-crm-local
```

Не использовать глобальный --no-verify-jwt: create-lead и send-message должны проверять JWT. Только telegram-webhook имеет verify_jwt=false в config.jsonc. В другом терминале:

```sh
npm run backend:check
npm run backend:lint
npm run backend:fmt
npm run backend:test
npm run backend:test:integration
npm run test:db -- --cleanup
npm run check
npm run build
```

Тесты требуют три миграции и synthetic seed. Существующие БД не сбрасывать. Инструкция применения SQL — [database.md](database.md). Новый файл — supabase/migrations/20261130000300_telegram_workflows.sql. При необходимости применять его отдельно, не повторять уже применённые миграции.

Integration-тест разрешён только с точными синтетическими значениями выше. npm-обёртка проверяет реальное окружение локального Edge Runtime через Docker inspect, не выводя значений. Несовпадающие TEST_TELEGRAM_INTEGRATION_KEY/TEST_TELEGRAM_WEBHOOK_SECRET отклоняются до запуска тестов; произвольное рабочее подключение передать нельзя. Прямой Deno-запуск без отметки проверки npm-обёрткой также отклоняется. Реальные bot credentials из окружения оболочки не передаются дочернему тестовому процессу.

Перед первой фикстурой тест проверяет отсутствие channels/conversations/webhook_events в synthetic-sprint04, затем получает уникальный synthetic-test-lease в webhook_events и повторяет проверку. Второй запуск при занятом подключении прекращается без изменения или удаления чужих данных. Существующие тестовые остатки автоматически не очищаются: сначала выяснить их происхождение. Планируемые UUID клиентов, профилей, Auth-users и исходящих сообщений проверяются на отсутствие конфликтов. Успешно созданные Auth-users/профили заносятся в журнал собственных ID. Cleanup удаляет точные PK из этого журнала; inbound IDs восстанавливаются только для заранее проверенных внешних идентичностей при принадлежащем тесту lease. Неожиданные сообщения или связи не удаляются, FK RESTRICT остановит удаление родителя. Ошибки очистки делают тест неуспешным.

IR-401: воспроизводимый read-only аудит доступен командой node scripts/audit-telegram-secrets.mjs. Он проверяет рабочие исходники и локальные env, все стадии индекса, все доступные локальные blob/commit/tag объекты Git и правила ignore. Значения и фрагменты секретов не печатает; для находок выводит только путь/объект и количество. Зависимости, инструменты, сборки и кеши исключены, review ZIP проверяется отдельно. Находка в игнорируемом env отделяется от публикуемого содержимого; наличие такого файла не подтверждает перевыпуск токена. Историю Git скрипт не изменяет.

Тесты вызывают настоящий локальный telegram-webhook через gateway, создают и очищают свои synthetic users и CRM-данные. Полный цикл исходящей отправки проверяется HTTP-handler + PostgreSQL + TelegramAdapter с подменённым fetch. Настоящий send-message проверяется с действительными staff JWT и уже зарезервированными PENDING-запросами: такой повтор не вызывает внешнюю сеть. Это проверка локальной интеграции, не доказательство доставки настоящим ботом.

## HTTP-контракты

POST /functions/v1/telegram-webhook: заголовки Content-Type: application/json и X-Telegram-Bot-Api-Secret-Token. Пример синтетического payload:

```json
{"update_id":123,"message":{"message_id":1,"from":{"id":456,"is_bot":false},"chat":{"id":456,"type":"private"},"text":"Синтетическое обращение"}}
```

Успех 200: accepted и duplicate либо ignored. Группы, media-only, edited_message и callback_query игнорируются без записей. Некорректный текстовый payload даёт 400, неверный секрет 401, конфликт идентичности 409, сбой хранения 500. При ошибке транзакции частичных данных нет; Telegram может повторить запрос. Игнорируемые события не регистрируются в webhook_events. Полный raw payload и имена отправителей не сохраняются.

POST /functions/v1/send-message требует apikey публичного локального проекта и Authorization: Bearer user JWT сотрудника. Роль читается из profiles, поля role/status/externalMessageId не принимаются. Тело не более 32 KiB, текст не более 4096 UTF-16 code units (консервативный предел для Telegram), без преобразования пробелов:

```json
{"requestId":"81000000-0000-0000-0000-000000000001","conversationId":"40000000-0000-0000-0000-000000000001","content":"Синтетический ответ"}
```

Использовать ID реального локального Telegram-диалога текущего integration_key; seed-диалог другого подключения отклоняется. UUID в примере иллюстративные. Для нового намеренного ответа нужен новый requestId. При повторе HTTP-запроса сохранить прежний ID и content. Ответ 200 содержит messageId, deliveryStatus и externalMessageId. SENT — подтверждён, FAILED — явный отказ Telegram, PENDING — исход не подтверждён, включая прерывание до отправки. 200 означает выполненную обработку команды, а не гарантированную доставку.

Не повторять отправку вслепую с новым requestId при PENDING. Сначала проверить чат у бота и фактическое состояние; автоматического разрешения неопределённости нет. Повтор старого requestId никогда не отправляет сообщение заново. Закрытый диалог не принимает новую ручную отправку; новое входящее сообщение открывает его. Механизм редактирования/удаления сообщений не реализован.

## Подключение @aquaprema_bot — только отдельным согласованным шагом

Сначала согласовать HTTPS-туннель и правила обработки данных. Не публиковать Supabase gateway целиком и не открывать порты 54321–54324 в интернет. Будущий туннель должен вести к отдельному локальному forwarder, который разрешает только POST одного webhook-маршрута, сохраняет secret header и ограничения тела. Auth, REST, Studio, PostgreSQL, другие функции и остальные маршруты должны быть недоступны извне. Forwarder и туннель этим спринтом не создаются.

После согласования и проверки ограничения маршрутов владелец задаёт серверные переменные в отдельном игнорируемом .env.telegram.real.local, включая TELEGRAM_WEBHOOK_URL — HTTPS URL только webhook-маршрута с окончанием /telegram-webhook. Ни token, ни secret не включать в URL. Проверить, что тот же secret и integration_key переданы Edge Runtime.

Подготовлен операторский скрипт, который перед изменениями вызывает getMe и проверяет username aquaprema_bot. Он не использовался при разработке. Не выполнять команды configure/disable без решения владельца:

```sh
node --env-file=.env.telegram.real.local scripts/telegram-webhook.mjs status
node --env-file=.env.telegram.real.local scripts/telegram-webhook.mjs configure --approved-tunnel
node --env-file=.env.telegram.real.local scripts/telegram-webhook.mjs status
```

setWebhook задаёт allowed_updates=[message], secret_token и drop_pending_updates=false. Статус выводится без URL, last_error_message и credentials. Проверить pendingUpdateCount, hasDeliveryError и отправить одно согласованное синтетическое личное сообщение. Подтвердить одну запись сообщения, повторную доставку без дублей и ручной ответ сотрудника. Ошибка API/timeout не должна приводить к слепому повтору.

Отключение с сохранением ожидающих обновлений:

```sh
node --env-file=.env.telegram.real.local scripts/telegram-webhook.mjs disable
node --env-file=.env.telegram.real.local scripts/telegram-webhook.mjs status
```

Ожидается webhookConfigured=false. Затем закрыть согласованный туннель и forwarder. Не применять drop_pending_updates=true без отдельного решения об утрате очереди. После локальных тестов остановить functions serve (Ctrl+C) и npm run infra:stop с сохранением volumes.

Официальные контракты: [setWebhook](https://core.telegram.org/bots/api#setwebhook), [getWebhookInfo](https://core.telegram.org/bots/api#getwebhookinfo), [deleteWebhook](https://core.telegram.org/bots/api#deletewebhook), [sendMessage](https://core.telegram.org/bots/api#sendmessage).
