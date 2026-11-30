# Sprint 04.1 — практическая Telegram-интеграция

Цель: одно тестовое сообщение со своего телефона → webhook → PostgreSQL → ручной send-message с user JWT → ответ на телефон. Это отдельная локальная проверка, deployment не выполняется. Supabase не публикуется целиком. Только свой тестовый чат, без клиентских данных.

IR-401/IR-402 исправлены перед началом. Владелец подтвердил перевыпуск Telegram-токена в текущей сессии. Старый recovered env не использовать. project-context обновляется только после приёмки этапа.

## Установка и аккаунт ngrok

ngrok установлен с разрешения владельца в .tools/ngrok, без системного PATH. Проверенная версия 3.39.13, Authenticode Valid, издатель ngrok, Inc. SHA-256 ngrok.exe: 5089402D3A5CB601D75E98231C799C1B770B894A381190A5A1C2F4A57482C8A3. Источник — ссылка Windows AMD64 с официальной [страницы загрузки](https://ngrok.com/download/windows).

Для бесплатного аккаунта нужен authtoken и выданный аккаунту dev-domain из Dashboard → Domains. Не выбирать платные/custom domains. Создание аккаунта и настройку выполняет владелец, секреты в чат не отправляются.

В аккаунте оставить Full capture OFF и не настраивать log exports. Локальная конфигурация отключает inspection database, Web UI/API 4040, логирование, console UI и remote management; CLI дополнительно передаёт --inspect=false --log=false. Облачные Full capture/log exports этими флагами не управляются. При обычном HTTPS endpoint ngrok завершает TLS и может прочитать проходящий трафик; облачные метаданные запросов сохраняются по правилам сервиса. Нельзя заявлять о полном отсутствии облачных метаданных. [Что видит ngrok](https://ngrok.com/docs/gateway/security-dev-productivity/what-data-ngrok-can-see), [Agent config v3](https://ngrok.com/docs/gateway/agent/config/v3).

## Локальные файлы окружения

Создать в редакторе два игнорируемых файла. Ниже перечислены только имена полей, реальные значения в документацию не переносить.

.env.ngrok.local:

```dotenv
NGROK_AUTHTOKEN=
NGROK_URL=
NGROK_PRIVACY_CONFIRMED=1
```

NGROK_URL — только HTTPS origin бесплатного выданного dev-domain, без пути/query/credentials. NGROK_PRIVACY_CONFIRMED=1 устанавливать после проверки Full capture OFF и отсутствия log exports. Authtoken передаётся агенту через env, не через параметры процесса; другие настройки ngrok на компьютере не переписываются.

.env.telegram.live.local:

```dotenv
TELEGRAM_BOT_TOKEN=
TELEGRAM_WEBHOOK_SECRET=
TELEGRAM_INTEGRATION_KEY=aquaprema-telegram-live-test
TELEGRAM_WEBHOOK_URL=
```

Token должен быть новым после перевыпуска. Secret — новая случайная строка 32–256 символов из A–Z/a–z/0–9/_/-. URL равен NGROK_URL + /telegram-webhook. Для локальной проверки использовать только отдельный integration_key выше, не рабочую интеграцию. Не вводить секреты в командную строку и не печатать содержимое файлов. .env.example остаётся пустым шаблоном.

## Запуск

Сначала существующая инфраструктура и три принятые миграции; reset и удаление volumes не нужны:

```sh
npm run infra:start
npx --yes supabase@3.4.0 functions serve --env-file .env.telegram.live.local --network-id ap-crm-local
```

В другом терминале:

```sh
npm run telegram:proxy
```

Proxy привязан к 127.0.0.1:8787. Он разрешает только raw POST /telegram-webhook без query и алиасов, единственный корректный secret header, application/json и тело не более 64 KiB. Upstream жёстко задан: http://127.0.0.1:54321/functions/v1/telegram-webhook. Authorization/apikey/cookies и другие входящие заголовки не пересылаются. Ответы upstream не отражаются наружу, логи запросов/тела/секретов отсутствуют. Неподдерживаемые маршруты — 404, методы — 405, secret — 401, большой body — 413.

После локальных проверок запустить:

```sh
npm run telegram:tunnel
```

Команда проверяет, что на 8787 отвечает ожидаемый proxy, затем запускает только .tools/ngrok/ngrok.exe с config/ngrok-telegram.yml. Upstream всегда 127.0.0.1:8787; нельзя передать CLI-аргумент с 54321/54323 или другой upstream. Raw stderr агента не печатается и не пишется в файл. Сообщение о запуске процесса ещё не доказывает готовность внешнего HTTPS: это проверяется отдельными запросами.

Не запускать synthetic integration suite против live окружения: IR-402 намеренно отклонит такой запуск. Для повторения synthetic suite остановить live serve и запустить его с синтетическим env из [Telegram](telegram.md).

## Перед регистрацией настоящего webhook

```sh
npm run telegram:webhook:status
```

Команда вызывает getMe и проверяет aquaprema_bot, затем getWebhookInfo. Выводит только подтверждение бота, наличие webhook, fingerprint URL, совпадение с ожидаемым URL, число pending updates и индикатор ошибки. URL неизвестного webhook и API description не печатаются.

Не перезаписывать и не отключать неизвестный существующий webhook. Если он отличается, configure/disable завершаются без изменений. Обсудить fingerprint с владельцем. Только после явного разрешения можно установить TELEGRAM_REPLACE_WEBHOOK_SHA256, равный подтверждённому fingerprint. Это не требуется для изначально пустого webhook.

Перед setWebhook проверить через публичный HTTPS origin: /, /rest/v1, /auth/v1/token, /studio, /functions/v1/send-message, /functions/v1/create-lead и /functions/v1/telegram-webhook должны блокироваться. Разрешён только /telegram-webhook, неверный secret должен давать 401, GET — 405. Проверить отсутствие инспектора на 4040. Не сохранять raw responses или запросы с secret в отчёт.

После отдельного разрешения владельца:

```sh
npm run telegram:webhook:configure
npm run telegram:webhook:status
```

setWebhook использует allowed_updates=[message], drop_pending_updates=false и secret_token. Состояние проверяется повторным getWebhookInfo. Настройка не создаёт платных ресурсов.

## Практический E2E

1. Согласовать один уникальный синтетический текст и отправить его @aquaprema_bot со своего телефона в личном чате. Другие чаты и реальные клиенты не использовать.
2. Проверить в локальной CRM-БД ровно одну входящую запись с этим текстом, нужным integration_key и PROCESSED event. Не переносить chat/user IDs или текст персонального сообщения в отчёт.
3. Повторить синтетическую доставку того же update через proxy с секретом в памяти: число сообщений не меняется. Не вызывать getUpdates параллельно зарегистрированному webhook.
4. Получить настоящий user JWT синтетического локального сотрудника ADMIN/MANAGER через локальный Auth. Не использовать service key вместо JWT. Credentials и JWT держать только в памяти.
5. Локально вызвать send-message с requestId UUID, найденным conversationId и согласованным синтетическим ответом. Подтвердить SENT + external_message_id в БД и получение ответа на телефоне. При PENDING не отправлять заново с новым UUID; сначала проверить чат.
6. Повторить тот же requestId — второго ответа не должно быть. Без JWT локальный endpoint должен отказать; через туннель send-message вообще недоступен.

Фактический результат фиксируется в Self Review; подготовленные команды и mock-тесты не считаются live PASS. Получение сообщения на телефоне подтверждает владелец.

Для согласованной сессии добавлен scripts/telegram-live-e2e.mjs. Он читает только уникальный маркер из игнорируемого .browser-preview/sprint04-1/live-state.json, сверяет локальный Docker/Edge environment и сохраняет один requestId между вызовами:

```sh
node --env-file=.env.telegram.live.local scripts/telegram-live-e2e.mjs observe
node --env-file=.env.telegram.live.local scripts/telegram-live-e2e.mjs repeat
node --env-file=.env.telegram.live.local scripts/telegram-live-e2e.mjs reply
```

Файл состояния создаётся перед одной согласованной сессией; нельзя заменять requestId после неопределённого результата отправки. Отсутствие точного маркера означает ожидание (exit 2), не успешный E2E. Личные идентификаторы, JWT и API responses не печатаются; в state нет credentials. Повтор сравнивает fingerprint точного синтетического сообщения с PROCESSED event. Ответ всегда вызывается локально, через туннель staff endpoint недоступен.

В проверенном окружении seed-профиль для RLS существует в БД, но admin Auth API для seed user вернул 404. Seed/миграции не изменялись. Поэтому через поддержанный Auth API создан отдельный синтетический MANAGER с адресом .invalid и без пароля; временный JWT получен через локальные generate_link/verify без отправки письма. После проверки сессия отозвана, учётная запись заблокирована. Профиль и заблокированная Auth-запись сохранены для корректного авторства исходящего сообщения (FK RESTRICT). Они не являются рабочей учётной записью сотрудника. Этот операторский скрипт не запускается автоматическими тестами.

После IR-411 весь reply lifecycle, включая создание сотрудника, profile, magiclink и verify, защищён withLiveStaffCleanup из scripts/telegram-live-session.mjs. Намерение создания собственного Auth ID фиксируется до POST: если ответ потерян, cleanup проверит этот точный ID и .invalid email перед блокировкой. Полученный access token захватывается до проверки session identity, только в памяти. Logout и блокировка выполняются независимо; сбой logout, записи state или подготовки сессии не отменяет попытку блокировки. При отсутствии полученного JWT logout помечается как skipped, поскольку неизвестный токен отозвать невозможно. Исходная ошибка и безопасные ошибки cleanup сохраняются в AggregateError, процесс завершается неуспешно. При недоступном Auth гарантировать успешную очистку нельзя; исключения не скрываются.

IR-412: старый recovered env удалён после отдельного разрешения владельца. Файлы с новым токеном и ngrok credentials проверены на неизменность и сохранены. В ходе review fixes настоящий бот и туннель повторно не запускались.

## Остановка

```sh
npm run telegram:webhook:disable
npm run telegram:webhook:status
```

Нужно подтвердить webhookConfigured=false. drop_pending_updates остаётся false. Если status показывает чужой webhook, остановиться и не отключать его автоматически. Затем Ctrl+C для tunnel, proxy и functions serve, после чего npm run infra:stop. Проверить отсутствие listener 8787 и процесса ngrok этого запуска; чужие процессы не завершать. Данные и volumes сохранить.

## Проверки и пакет ревью

```sh
npm run test:telegram-live
npm run check
npm run build
node scripts/audit-telegram-secrets.mjs
```

Локальные mock-тесты проверяют маршруты, методы, секреты, header filtering, размер body, ошибки upstream, запрет неизвестного webhook, сохранение pending queue, ограничения tunnel arguments и аварийные сценарии независимого cleanup. test:telegram-live включён в npm run check; он не читает реальные env и не вызывает Telegram/ngrok. Отчёт: docs/reviews/sprint-04-1-review.md. ZIP: aquaprema-crm-sprint-04-1-review.zip в корне, без секретных env, ngrok binary, dependencies, кешей и других ZIP. Commit/push и Sprint 05 не входят в этот этап.
