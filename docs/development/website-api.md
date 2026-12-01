# Website API v1 — подключение формы

**Актуальное уточнение Sprint 12.1:** comment снова обязательный непустой string, как name/phone; service не передаётся. Локальный API включён для http://localhost:5174; адрес, проверенный вход и оставленные сервисы — [Live Guide](website-live.md). История необязательного комментария ниже заменена этим контрактом.

Подготовлено в Sprint 12, **не опубликовано**. Репозиторий существующего сайта не менялся. Локально применены миграции 008 и 009, данные CRM не сбрасывались. 009 исключает вычисленную категорию из идемпотентности, 008 не переписывается. Предварительно Sprint 11/IR-1101 сохранены в main/origin main: bfd938f.

## Маршрут и включение

Контракт: POST /api/v1/leads. Supabase transport URL: `https://PROJECT_REF.supabase.co/functions/v1/api/v1/leads`, локально `http://127.0.0.1:54321/functions/v1/api/v1/leads`. Для чистого `/api/v1/leads` на домене владельца позднее настроить rewrite ровно этого маршрута к указанному transport URL; остальные CRM endpoints не проксировать. В этом задании rewrite и сайт не меняются. [Supabase function routing](https://supabase.com/docs/guides/functions/routing), [Vercel external rewrites](https://vercel.com/docs/routing/rewrites).

Новая функция api имеет verify_jwt=false, но флаг WEBSITE_API_ENABLED=false по умолчанию возвращает 404. Не выключать JWT у staff функций. До отдельного согласования безопасности/ПД не включать облачный endpoint и не деплоить функцию.

При разрешённом **локальном** тесте в отдельном игнорируемом серверном env указать:

```dotenv
APP_ENV=development
WEBSITE_API_ENABLED=true
WEBSITE_INTEGRATION_KEY=synthetic-website-local
WEBSITE_ALLOWED_ORIGINS=http://127.0.0.1:5173
```

Применить `npx supabase@3.4.0 migration up --local` без reset, затем локально serve api с этим env и существующей безопасной loopback Docker-сетью. Не менять уже работающий stack/службы других проектов. Для production после отдельного разрешения нужны APP_ENV=production и точный HTTPS website Origin (без пути/wildcard/loopback), стабильный WEBSITE_INTEGRATION_KEY и Secrets из Deployment Guide. Публичный ключ/сервисный ключ/JWT в форму **не нужны**. В production не использовать synthetic integration, не переносить локальные секреты.

## Ввод и ответы

| Поле | Правило |
| --- | --- |
| name | string, trim, 1–120; буквы, цифры после первой буквы, пробел/точка/апостроф/дефис |
| phone | string до 40; международный +8..15 цифр, допускаются форматирующие пробелы/скобки/дефисы; сервер сохраняет нормализованный вариант |
| comment | обязательная непустая string до 2000 UTF-16 code units; отсутствие/пустая строка/null/другие типы отклоняются; многострочный plain text без управляющих символов |

service не передаётся: категория определяется только сервером по комментарию через существующий MockAIProvider. Контактные поля не входят в prompt; внешние AI не вызываются, даже если настроен общий AI_PROVIDER. Без информации, при ошибке или ожидании дольше 250 ms — UNKNOWN, заявка всё равно регистрируется. При пустом комментарии description получает «Обращение с сайта без комментария.». Категория — вычисленные metadata, не часть идентичности запроса; повтор после восстановления классификации не меняет ранее сохранённую заявку.

Заголовки: `Content-Type: application/json`, `Origin` разрешённого сайта и `Idempotency-Key` — UUID, создаваемый один раз на логическую отправку. Всё тело <=8192 bytes. Роль, source, status, цена и любые другие поля запрещены. Query string не принимается. OPTIONS поддерживает только POST и content-type/idempotency-key; browser сам выставляет Origin. CORS не является защитой от подделки Origin вне браузера.

202: `{ "data": { "accepted": true }, "requestId": "..." }`. Нет внутреннего ID, имени/телефона и способа читать CRM. Повтор с тем же ключом и нормализованным содержимым даёт то же подтверждение без дублей. Новый ключ — новая заявка и новый клиент; имя/телефон не используются для склейки. Изменённое тело с прежним ключом — 409.

400 — поля/ключ/JSON/размер; 403 — Origin/preflight; 404 — выключено или маршрут отсутствует; 405 — метод; 409 — конфликт ключа; 429 — public quota; 503 — guard/хранилище недоступны. Формат ошибки: error.code/message/requestId, без внутренних данных. 429/503 содержат Retry-After=60. При timeout/503 не считать отказ доказательством отсутствия записи: повторить вручную с **тем же ключом и телом**, не генерировать новый автоматически. Не запускать бесконечные retry.

## Пример кода формы (не установлен на сайте)

Только синтетический пример. В существующем проекте сайта владелец отдельно подключит обработчик и утверждённый текст обработки ПД.

```js
const apiUrl = 'https://PROJECT_REF.supabase.co/functions/v1/api/v1/leads';
// Создать один раз после проверки формы. Этот объект сохранять до подтверждённого ответа.
const pending = {
  key: crypto.randomUUID(),
  body: JSON.stringify({
    name: 'Синтетический Клиент',
    phone: '+999000000001',
    comment: 'Синтетическая заявка на отопление',
  }),
};
async function submitPending() {
  // Вызывается только нажатием пользователя; кнопку блокировать до завершения запроса.
  const response = await fetch(apiUrl, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': pending.key },
    body: pending.body,
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json();
  if (response.status !== 202 || result.data?.accepted !== true) {
    throw new Error('Заявка не подтверждена. Проверьте форму и повторите вручную с прежним ключом.');
  }
  return result.requestId;
}
```

Не логировать pending/body/телефон или сохранять ПД в browser storage ради retry. При перезагрузке страницы и потере ключа идемпотентность нового запроса гарантировать нельзя; UX повторной отправки согласовать отдельно. Для намеренно новой заявки создать новый pending/UUID. Технический requestId можно сообщить сотруднику без прикладывания тела запроса.

## Минимальные локальные проверки

Для последнего уточнения выполнялись только: `deno test --filter 'website optional comment:' tests/website.test.ts` и integration с `--filter 'website optional comment integration:'`, плюс `deno check api/index.ts tests/website-integration.test.ts`. Полный список ниже предназначен для отдельного согласованного прогона, не запускался повторно при уточнении контракта.

Из supabase/functions с DENO_DIR на корневую .deno-cache:

```sh
../../.tools/deno/deno.exe test tests/website.test.ts
../../.tools/deno/deno.exe check api/index.ts create-lead/index.ts change-lead-status/index.ts tests/website-integration.test.ts
../../.tools/deno/deno.exe test --allow-env --allow-net=127.0.0.1:54321 tests/website-integration.test.ts
```

Integration требует TEST_SUPABASE_URL строго loopback, TEST_SUPABASE_SERVICE_KEY, TEST_SUPABASE_ANON_KEY и TEST_STAFF_EMAIL/PASSWORD отдельного локального синтетического сотрудника с profiles. Seed Sprint 02 без пароля для входа не подходит. Передавать credentials только через локальное окружение, не вставлять в команды/отчёт. Тест вызывает настоящий HTTP adapter через Request/Response и реальный PostgreSQL RPC; не запускает gateway, облако, браузер или Telegram. Идентификаторы/namespace фикстур текущего запуска проверяются на конфликты; cleanup удаляет только их, logout и удаления проверяют ошибки.

Новый UI-сценарий существующего Leads: `npm exec --workspace @aquaprema/web -- vitest run src/ui/website-leads.test.tsx`; frontend typecheck — `npm run typecheck`. Полные наборы/ci/build/pgTAP/E2E по этому заданию не требуются. Фактические результаты — [Self Review](../reviews/sprint-12-review.md).

Перед реальным подключением отдельно утвердить домен, текст/основание обработки ПД и учёт согласия, retention/удаление/backup/логи, цели и получателей данных; проверить HTTPS/gateway/CORS, разрешение fetch к API в CSP сайта, фактическую квоту и реакции на сбой. Поля формы не являются доказательством согласия. Заявки отображаются через существующий authenticated/RLS Leads после обновления snapshot; отдельной realtime подписки на leads не добавлено. [ADR-015](../adr/015-website-integration.md).
