# Backend Sprint 03

Backend находится в supabase/functions/_shared. Domain содержит модели, ошибки и правила переходов Lead. Application содержит Crm с конкретными сценариями и интерфейсы репозиториев. Infrastructure реализует интерфейсы через Supabase SDK и в памяти. HTTP-адаптер преобразует Request/Response, а create-lead/index.ts собирает зависимости.

## Инструменты и команды

Проверен Deno 2.9.8 portable в .tools/deno, системный PATH не менялся. SHA-256 официального Windows ZIP — cba84b26e0df5ae7f74fc66b86a95b866872a86292ebd84fa1e959927edd93bf. Node-обёртка scripts/backend.mjs выбирает DENO_BIN, локальный portable binary или deno из PATH. Бинарник и .deno-cache игнорируются Git и исключаются из review ZIP.

Для новой машины владелец устанавливает согласованный Deno 2.9.8 из [официального release](https://github.com/denoland/deno/releases/tag/v2.9.8) в .tools/deno либо указывает путь DENO_BIN. Установка в этом спринте явно разрешена владельцем.

```sh
npm run backend:check
npm run backend:lint
npm run backend:fmt
npm run backend:test
```

backend:fmt проверяет форматирование без изменения файлов. Явное форматирование в PowerShell выполняется командой ./.tools/deno/deno.exe fmt supabase/functions.

SDK закреплён как npm:@supabase/supabase-js@2.49.8, зависимости CLI-проверок записаны в supabase/functions/deno.lock. SDK импортируется только infrastructure, composition root и интеграционными тестами. Frontend зависимости сохранены.

## Локальный endpoint

В первом терминале из корня:

```sh
npm run infra:start
npx --yes supabase@3.4.0 functions serve create-lead --network-id ap-crm-local
```

verify_jwt=true сохранён в config.jsonc. Во втором терминале:

```sh
npm run backend:test:integration
```

Обёртка проверяет локальный Docker context, считывает status только в память и передаёт ключи дочернему Deno через окружение. Значения не выводятся и не пишутся в файлы. Тесты требуют 127.0.0.1:54321, обе миграции Sprint 02 и synthetic seed. Они создают временных синтетических Auth-пользователей и удаляют только свои фикстуры. Используйте локальный стек.

ID клиентов, диалогов и Auth-пользователей выделяются до записи. Очистка регистрируется до setup и выполняется через withFixtureCleanup также при ошибках setup и assertions. Каждый шаг проверяет результат удаления; ошибка одного шага не отменяет остальные. Ошибка теста и безопасные названия неудачных шагов сохраняются в AggregateError. Отсутствующий заранее выделенный Auth-user (404) считается уже очищенным. Параллельные записи сообщений завершаются через allSettled до очистки. При недоступной БД удаление может быть невозможно: тест завершается ошибкой очистки, успешный результат не выдаётся.

POST http://127.0.0.1:54321/functions/v1/create-lead принимает JSON:

```json
{
  "customerId": "20000000-0000-0000-0000-000000000001",
  "description": "Synthetic service request",
  "priority": "NORMAL"
}
```

Authorization содержит Bearer user JWT, apikey — публичный ключ локального проекта. Сервер вызывает auth.getUser(jwt), затем читает profiles по проверенному user.id. Поддержаны ADMIN и MANAGER. Поля role, status, source и другие неизвестные поля отклоняются. source=CRM и status=NEW назначает сервер.

priority можно опустить (NORMAL по умолчанию) или передать строкой NORMAL, HIGH, URGENT. Массивы, null, объекты, числа, boolean и другие строки возвращают 400 до вызова Use Case, преобразование типов не выполняется.

getUser проверяет токен запросом к Auth. Используется отдельный Auth client без административного ключа. Client с service_role создаётся только в composition root, запись выполняется после проверки пользователя и профиля. [Supabase getUser](https://supabase.com/docs/reference/javascript/auth-getuser)

Успех возвращает 201 и data с заявкой. Ошибки обработчика содержат error.code, безопасное message и requestId. Используются 400/401/403/404/409/500, неподдерживаемый метод даёт 405. Сырые ошибки SDK, токены и stack trace не включаются. Логируется только requestId/code/status. Ограничение тела — 16 KiB, description — 4000 символов.

Платформенный verify_jwt может вернуть собственную форму 401 до исполнения обработчика. Внутренний формат применяется к запросам, дошедшим до адаптера. [Supabase authorization headers](https://supabase.com/docs/guides/functions/auth-headers)

## Сценарии и конкуренция

Sprint 05 добавляет защищённый POST `change-lead-status` и локальный CORS для трёх staff endpoints. Порядок запуска с обязательной сетью ap-crm-local и контракт команды описаны в [инструкции Frontend](frontend.md). Матрица переходов и проверка дат остаются в существующем Crm Use Case.

Crm предоставляет createCustomer, findCustomer/findCustomerByChannel, createConversation, findConversation/findConversationByChannel, saveMessage, createLead, changeLeadStatus, closeConversation и reopenConversation. Первые операции предназначены для доверенных внутренних адаптеров. Sprint 04 добавил telegram-webhook и send-message через отдельные Messaging use cases и контракты. Контракты, проверка доступа, синтетическое окружение для запуска всех функций и правила PENDING описаны в [Telegram](telegram.md). create-lead сохраняет прежнюю авторизацию.

Переходы Lead соответствуют принятой матрице. SCHEDULED требует scheduledAt, COMPLETED — completedAt. Закрытие выставляет closedAt, повторное открытие очищает его. Повтор close/open безопасен для уже целевого состояния.

Lead и Conversation обновляются с фильтром по прежнему updated_at. Пустой результат PATCH считается CONFLICT. Это защищает от потери параллельных изменений. Триггеры БД назначают новый updated_at.

Сообщение сначала вставляется. При PostgreSQL 23505 с внешним ID репозиторий читает существующую строку по conversation_id/external_message_id и сравнивает поля. Одинаковый повтор возвращает старый ID, несовпадающее содержимое даёт CONFLICT. Сохраняется принятый частичный UNIQUE. При NULL external ID идемпотентность не объявляется.

Customer и Conversation создаются отдельными сценариями, каждый делает одну атомарную запись. Будущий составной Telegram workflow потребует отдельной транзакционной границы в Sprint 04.

## Проверки

Unit-тесты используют InMemoryRepositories без сети, Docker и env permissions. Проверены все 49 пар статусов Lead, даты, конкурентные обновления, close/reopen, дубли сообщений, роли и HTTP-ошибки.

Integration-тесты проверяют PostgreSQL и настоящий endpoint. Покрыты ADMIN/MANAGER, отсутствие профиля, ложная роль в metadata/body, плохой токен, отсутствие токена, серверный ключ вместо user JWT, валидация и отсутствие лишних вставок.

Регрессионные unit-тесты проверяют отсутствие вызова Use Case для неверного priority и продолжение очистки после ошибок удаления. PostgreSQL-тест с намеренными ошибками setup и assertions подтверждает отсутствие собственных клиентов и диалогов после очистки.

```sh
npm run check
npm run build
npm run test:db -- --cleanup
```

После работы остановите functions serve сочетанием Ctrl+C, затем выполните npm run infra:stop. Данные и volumes сохраняются, очищаются только БД текущего test:db -- --cleanup.
