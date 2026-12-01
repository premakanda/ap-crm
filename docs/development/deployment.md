# Deployment Guide — Minimal MVP

Дополнение Sprint 12: новый api entrypoint — публичный write-only Website маршрут с verify_jwt=false, WEBSITE_API_ENABLED=false по умолчанию. Его не включать и не разворачивать до отдельного согласования ПД/безопасности. У staff функций JWT остаётся обязательным. Миграция 008 и отдельная public quota не меняют staff/Telegram квоты. [Website API Guide](website-api.md).

01.12.2026. Подготовка Sprint 11. Публикация, создание облачных ресурсов и перенос клиентских данных **не выполнялись**. Команды ниже — инструкция владельцу после отдельного разрешения. Использовать только репозиторий ap-crm, ветку main; публичный сайт не затрагивать.

## Окружения и секреты

| Настройка | Development | Production |
| --- | --- | --- |
| VITE_APP_ENV | development (по умолчанию для dev) | production, явно для каждой сборки |
| VITE_SUPABASE_URL | http://127.0.0.1:54321 | https://PROJECT_REF.supabase.co, отдельный проект |
| VITE_SUPABASE_PUBLISHABLE_KEY | локальный anon/publishable | только публичный ключ production-проекта |
| APP_ENV (Edge) | development | production |
| CORS_ALLOWED_ORIGINS (Edge) | фиксированные localhost/127.0.0.1:5173/4173 | точный HTTPS origin CRM, без пути; несколько — через запятую, без wildcard |
| SUPABASE_URL/ANON_KEY/SERVICE_ROLE_KEY | CLI/runtime локального стека | штатные серверные переменные Supabase, не VITE_* |
| TELEGRAM_* | только синтетические настройки | отдельные серверные секреты, бот/webhook подключать по отдельному разрешению |
| AI_PROVIDER | mock | mock |

Frontend получает только три разрешённые VITE_* переменные; они публичны и попадают в bundle. Любая другая VITE_* переменная останавливает сборку. Серверный ключ запрещён как по sb_secret_ префиксу, так и по role legacy JWT. Без VITE_APP_ENV=production build останавливается. Development не может обращаться к облачному Supabase, Production — к HTTP/loopback. Пока поддерживается стандартный домен *.supabase.co с точным project host, не custom domains.

Локальные значения хранить в игнорируемых env-файлах; переносить в браузер только VITE_* из .env.example. Production-секреты — в Supabase Secrets, публичные build values — в настройках отдельного Vercel-проекта. Пароли БД, access tokens и ключи не передавать в Git, workflow, shell history, аргументах команд или отчётах. Для CLI использовать интерактивную авторизацию и защищённое локальное хранилище. Env-файл для загрузки секретов — вне пакета, с доступом только владельцу; не включать SUPABASE_* runtime-переменные в пользовательский secrets-файл.

## Ручная подготовка Supabase

1. После разрешения выбрать отдельный production-проект, проверить его ID/регион и доступ владельца. Не использовать текущую локальную БД или проект сайта. Зафиксировать подтверждённую версию исходников.
2. Проверить существующий backup и возможность восстановления. Остановить входящие записи на время существенных изменений.
3. CLI 3.4.0: выполнить login, затем явно адресовать проект. PROJECT_REF — публичный ID, не пароль. Команды ниже не выполнялись в этом спринте:

   ```powershell
   npx --yes supabase@3.4.0 login
   npx --yes supabase@3.4.0 migration list --remote=PROJECT_REF
   npx --yes supabase@3.4.0 db push --dry-run --remote=PROJECT_REF
   npx --yes supabase@3.4.0 db push --remote=PROJECT_REF
   ```

   Сверить target и список **до подтверждения**. Применяются migrations 001–007; новые таблицы имеют RLS, request_rate_limits и knowledge — server-only. Не применять seed, --include-seed, db reset, migration repair или переписывание принятой истории.
4. В Auth Dashboard выключить публичный signup/anonymous sign-in, указать точный Site URL CRM и минимальный список redirect URLs. Локальный config.jsonc не объявляется автоматически применённой production Auth-конфигурацией. Настроить Auth rate limits, сильные уникальные пароли и доступ к административной панели. Создать сотрудника в Auth вручную; добавить соответствующий profiles с ADMIN/MANAGER через доверенную административную операцию. Роль из metadata не используется. Локальный учебный ADMIN/пароль не переносить.
5. Сохранить APP_ENV=production, CORS_ALLOWED_ORIGINS и AI_PROVIDER=mock в Supabase Secrets. Telegram env добавлять только после разрешения канала. Загрузка через Dashboard предпочтительна; CLI принимает `supabase secrets set --remote=PROJECT_REF --env-file <ignored-server-env-file>` — предварительно проверить целевой проект и содержимое без вывода значений.
6. Развернуть существующие staff функции по отдельности:

   ```powershell
   npx --yes supabase@3.4.0 functions deploy create-lead --remote=PROJECT_REF
   npx --yes supabase@3.4.0 functions deploy change-lead-status --remote=PROJECT_REF
   npx --yes supabase@3.4.0 functions deploy ai-assistant --remote=PROJECT_REF
   ```

   send-message и telegram-webhook разворачивать после отдельной настройки и разрешения Telegram. Они требуют TELEGRAM_BOT_TOKEN/WEBHOOK_SECRET/INTEGRATION_KEY даже при старте. Для них команды аналогичны с соответствующим именем. Только telegram-webhook имеет verify_jwt=false по config.jsonc и проверяет собственный secret; у всех staff функций оставить verify_jwt=true. Ошибки JWT совместимости проверять на целевом проекте, не обходить отключением проверки.
7. Если база знаний пуста, AI возвращает безопасное уточнение. Локальный scripts/knowledge.ts сознательно не умеет писать в cloud. Для демонстрации RAG отдельно разрешить перенос только четырёх knowledge/synthetic источников: экспортировать исключительно knowledge_documents/knowledge_chunks из проверенной synthetic БД, проверить source_key/model/dimension, импортировать в пустые эти таблицы административным SQL с транзакцией. Не переносить CRM/Auth/логи. Модель mock-fnv1a-32-v1, 32 координаты должна совпадать. Реальные материалы требуют отдельного утверждения и процедуры импорта.

Основные команды и хранение env сверены с [Supabase Deploy](https://supabase.com/docs/guides/functions/deploy), [Secrets](https://supabase.com/docs/guides/functions/secrets) и [CLI](https://supabase.com/docs/reference/cli/introduction). Перед реальным запуском повторно проверить версию CLI и dry-run.

## Frontend и ручной выпуск

В отдельном Vercel-проекте выбрать **корень ap-crm**, не apps/web: vercel.json содержит npm ci, npm run build и apps/web/dist. Установить три production VITE_* переменные; предыдущие сборки не переиспользуют изменённое окружение — нужен новый build. Выпуск выполняет владелец вручную после приёмки; Git deployments отключены через git.deploymentEnabled=false. Существующий сайт и его домен не подключать. Workflow ничего не публикует и не имеет production credentials.

```powershell
# Только после замены на публичные значения согласованного проекта:
$env:VITE_APP_ENV='production'
$env:VITE_SUPABASE_URL='https://PROJECT_REF.supabase.co'
$env:VITE_SUPABASE_PUBLISHABLE_KEY='<public key>'
npm run build
```

Root build уже выполняет frontend tsc --noEmit. Сборка добавляет CSP до ресурсов в HTML: scripts/styles только self; connect-src только self и точные HTTPS/WSS адреса проекта. Нет unsafe-inline, unsafe-eval или wildcard; sourcemaps выключены. vercel.json добавляет HTTP frame-ancestors none, DENY/nosniff/no-referrer/Permissions-Policy/HSTS и no-store. Ограничения CSP в meta и HTTP применяются совместно; frame-ancestors задан в HTTP, так как meta его не поддерживает. При другом хостинге перенести эти HTTP-заголовки в его конфигурацию — Vite preview/dev не является production-хостом.

CI .github/workflows/ci.yml: push main или ручной workflow_dispatch → npm ci → typecheck/build одним npm run build. contents:read, без deploy, выдачи секретов и публикации артефакта. Используются **фиктивные публичные** значения example.supabase.co: успешный CI не означает проверку облачного проекта. [GitHub Node CI](https://docs.github.com/en/actions/tutorials/build-and-test-code/nodejs), [Vercel headers](https://vercel.com/docs/project-configuration/vercel-json), [отключение Git deployment](https://vercel.com/docs/project-configuration/git-configuration).

## Защита и наблюдение

IR-1101: рабочие квоты расходуются **после авторизации**. Staff: Auth проверяет JWT, затем сервер читает профиль/роль, только после ADMIN/MANAGER списываются global и staff квоты. Webhook: сначала метод и корректный secret, затем global квота, прежняя валидация тела/события и sender квота. Нет/неверный JWT, нет профиля, запрещённая роль, нет/неверный secret не меняют рабочие счётчики. HTTP wrapper не списывает квоту до handler. Авторизованный запрос при отказе guard не выполняет действие; неверный авторизованный ввод по-прежнему отклоняется. Отдельная защита от неавторизованного ingress — задача платформы, не общая квота CRM.

Общие fixed-window квоты в PostgreSQL, не в памяти worker: global 120 POST/min на каждый staff endpoint, webhook 240/min; проверенный staff 30/min на endpoint, AI 10/min; валидный webhook sender 30/min на integration+user. Один UPSERT обеспечивает атомарность. Счётчик содержит только SHA-256 ключа, минутное окно и число запросов; JWT, IP, payload и исходные user/chat IDs не сохраняются в нём. Все браузерные роли лишены доступа. Сбой guard даёт 503, превышение — 429, Retry-After=60; автоматического повтора команды/send нет. Preflight и неизвестный Origin не расходуют квоту. На границе окна возможен двойной burst; это не защита от сетевого DDoS, volumetric ingress регулирует платформа до Edge.

Прикладные логи ограничены requestId/code/status. По ним владелец ежедневно и после выпуска проверяет всплески 401/403, 429, 5xx, ошибки Auth и недоступность RPC; response requestId позволяет сопоставить отказ с логом. Не писать payload/JWT/Telegram URL/ошибки SDK. Доступ к платформенным логам — только владельцу/назначенному администратору, payload capture и log exports выключить; согласовать минимальный retention (целевой максимум 7 дней, если платформа поддерживает). Auth/gateway могут отдельно писать email/URL: их настройки и retention проверить до реальных данных, код приложения не контролирует эти логи. Отдельных агентов мониторинга и платных log drains нет.

Операционные счётчики старше 24 часов удалять административно по расписанию владельца, без удаления CRM:

```sql
delete from public.request_rate_limits where window_start < now() - interval '24 hours';
```

Это инструкция, не выполненная очистка. Удаление активного окна вручную сбрасывает квоту — не делать при штатной работе.

## Реальный AI — подготовка, без включения

AI_PROVIDER=mock — единственный исполняемый режим. AI_API_BASE_URL, AI_MODEL и AI_API_KEY зарезервированы только на сервере. Любое другое AI_PROVIDER останавливает старт безопасной ошибкой: ключ сам по себе не включает запросы. Настоящий adapter, PrivacyFilter/обезличивание, согласование провайдера/условий обработки, бюджет и проверка доступности выполняются отдельно. Текущий Sprint 11 их реализацию и платные вызовы не разрешает. Embedding-модель отдельно остаётся Mock; менять её без переиндексации всех знаний нельзя.

## Backup, восстановление, откат

Владелец отвечает за ежедневную резервную копию и копию перед миграцией; предлагаемые RPO 24 часа/RTO 4 часа требуют его подтверждения и практической репетиции. Хранить зашифрованные копии вне репозитория и устройства приложения: 7 ежедневных и 4 еженедельных, доступ только владельцу. Не предполагать наличие бесплатного автоматического backup/PITR: проверить условия выбранного проекта, платные опции не включать без разрешения.

Для существующего проекта экспортировать роли, схему и данные **отдельно** через CLI по [официальной процедуре backup/restore](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore): db dump --remote=PROJECT_REF с --role-only, обычный schema dump, затем --data-only --use-copy; сохранить и migration history. Простой schema dump не является полной резервной копией. Проверить включение Auth users/identity данных и crm_private/pgvector, исключения служебных схем и объекты, которые инструмент не экспортирует. Файлы могут содержать реальные данные/хеши паролей, поэтому не прикладывать их к review ZIP. Отдельно сохранить версии исходников, конфигурацию Auth/Realtime/Secrets в защищённом хранилище; секреты не находятся в Git backup. Storage сейчас выключен; при включении его файлы требуют отдельного backup.

Восстанавливать сначала в **отдельный согласованный пустой проект/БД**, не поверх рабочей БД. Проверить checksum и совместимость PostgreSQL/pgvector, восстановить роли/схему/данные и историю миграций в порядке официальной процедуры с ON_ERROR_STOP; настроить Auth/Realtime/секреты заново. Проверить счётчики строк, FK/RLS, вход сотрудника, диалоги и AI; старые Auth сессии при необходимости отозвать. Зафиксировать фактическое время восстановления. Только после приёмки владельцем переключить трафик; исходную БД не удалять.

Для отката приложения: остановить новые записи/отключить webhook с сохранением очереди по отдельному разрешению; вручную выбрать предыдущий принятый Frontend artifact и развернуть Edge из того же согласованного commit. Новую аддитивную миграцию 007 можно оставить — предыдущая версия её не использует. Проверить совместимость с текущей схемой; destructive down/reset и изменение истории не применять. Несовместимые изменения исправлять новой миграцией либо восстанавливать согласованную backup в отдельной БД. Образ восстановления и перенос трафика — отдельное подтверждённое действие.

## Gate перед публичным запуском

Владелец отдельно принимает домен/регион/стоимость, реальные build/env значения, backup и успешно проведённую репетицию восстановления; настройки Auth/ролей/RLS; HTTP CSP/headers и CORS через реальный gateway на 200/401/429; ограничения ingress/Auth и retention логов. Проверить вход → диалоги → Mock AI на синтетическом сотруднике, deny без JWT и фактическое отсутствие утечек. Перед внешним AI проверить доступность, обезличивание и условия передачи данных. Только после этого разрешать реальные клиентские данные и публикацию. В Sprint 11 эти внешние проверки NOT RUN; локальные результаты — [Self Review](../reviews/sprint-11-review.md).
