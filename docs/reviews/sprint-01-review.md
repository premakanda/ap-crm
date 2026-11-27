# Sprint 01 — Local Infrastructure Self Review после исправлений

## 1. Executive Summary

Актуализация 2026-11-27, Africa/Cairo. Продукт AquaPrema CRM, репозиторий ap-crm, ветка main. Базовый коммит Sprint 00 — 8dcc115. Выполнены исправления независимого ревью IR-101 — IR-104. Этот отчёт заменяет первоначальный self review Sprint 01.

Причина недоступности Edge Runtime установлена. Ранняя проверка обращалась к неверному порту 9000, тогда как контейнер стартует с --port=8081. TCP-listener и HTTP-ответ на 8081 подтверждены. Исполнение первой согласованной функции переносится на Sprint 03, новые функции не создавались.

В infra.mjs добавлены проверки локального Docker context и существующих портов до запуска CLI, сохранён post-check и добавлена остановка только новых контейнеров при неуспешной проверке. npm run check и npm run build прошли. Проверены 1 smoke test и 7 новых инфраструктурных тестов. Реальный start/status/stop/start прошёл, после рестарта HTTP-сервисы и Realtime доступны.

Статус — исправления подготовлены к повторной независимой приёмке. Sprint 01 не объявляется принятым. Commit, push и переход к Sprint 02 не выполнялись.

## 2. Review Fixes and Requirements Checklist

| Замечание | Статус | Изменённые файлы | Выполненные исправления и доказательства |
| --- | --- | --- | --- |
| IR-101 | PASS | docs/development/local-infrastructure.md, docs/architecture/deployment-local.md, этот отчёт | Фактическая команда Edge Runtime и /proc/net/tcp указывают на 8081. HTTP на / и /health вернул 404, curl exit 0. 9000 вернул HTTP 000, curl exit 7. Функции не создавались. Проверка исполнения отнесена к Sprint 03 с первой согласованной функцией |
| IR-102 | PASS | scripts/infra.mjs, scripts/infra.test.mjs, package.json, README.md, local-infrastructure.md | До вызова CLI проверяются context, effective endpoint с учётом DOCKER_HOST/DOCKER_CONTEXT, Linux Engine и порты всех существующих контейнеров проекта, включая остановленные. Небезопасная конфигурация прерывает запуск до мутаций. После CLI проверка выполняется также при его ошибке. При нарушении останавливаются только созданные в этой попытке контейнеры. Volumes не удаляются. Семь регрессионных тестов прошли, реальный lifecycle прошёл |
| IR-103 | PASS | README.md, AGENTS.md | Добавлена ссылка на project-context, обязательное чтение до спринта и актуализация после приёмки, стандарт Self Review с матрицей, командами, security-проверкой и полным ZIP, исключениями и проверкой целостности |
| IR-104 | PASS | AGENTS.md, local-infrastructure.md, этот отчёт | Установка Deno CLI отложена до Sprint 03. Отсутствие отдельного CLI не блокирует Sprint 01. Установка не выполнялась |

| Требование Sprint 01 | Статус | Подтверждение |
| --- | --- | --- |
| Изучить контекст, базовый main и документы | PASS | Документы прочитаны при начале Sprint 01, Git проверен повторно. Project-context присутствовал как untracked на входе, сохранён без изменения |
| Проверить инструменты и Linux context | PASS | Версии приведены ниже. Контекст desktop-linux, endpoint named pipe. Deno отсутствует, отложен |
| Использовать config.jsonc и CLI 3.4.0 | PASS | Формат и содержимое конфигурации сохранены, init не запускался, CLI закреплён в infra.mjs |
| Проверить сервисы | PASS для инфраструктуры | 9 running-контейнеров, PostgreSQL, Data API, Auth, Realtime WebSocket, Studio, Mailpit, HTTP Edge 8081 проверены |
| Networks, volumes и порты | PASS | ap-crm-local bridge, оба ожидаемых тома сохранены, все Docker HostIp опубликованных портов равны 127.0.0.1 |
| infra:start, infra:status, infra:stop | PASS | Все команды exit 0 на локальном Engine. Негативные сценарии проверены на имитации Docker |
| Lifecycle с повторным стартом | PASS | Повторён после исправлений. Сервисы доступны после рестарта |
| Env, ignore и security | PASS в проверенном объёме | Только публичные VITE_ значения, секреты скрыты, config и lockfile сохранены, loopback bindings проверены |
| C4 Deployment и developer guide | PASS | Документы обновлены с верным портом Edge и правилами preflight. Mermaid C4Deployment разобран |
| npm ci и audit | PASS первичного прогона | В первоначальном Sprint 01 оба завершились exit 0, audit 0 vulnerabilities. В fixes повтор не требовался и не выполнялся, зависимости не менялись |
| npm run check и build | PASS текущего прогона | Exit 0. Smoke test 1/1 и инфраструктурные тесты 7/7 |
| Frontend | PASS первичного прогона | При работающем Supabase проверен Chrome 375/1440 px. В fixes UI не изменялся, визуальная проверка не повторялась |
| Отчёт и review ZIP | Подготовлены | Полный актуальный исходный набор и этот отчёт. Итог проверки архива сообщается после упаковки |
| Исполнение пользовательской функции | NOT RUN по согласованной границе | Перенесено в Sprint 03. Нужен согласованный обработчик, проверка валидации и ошибок; создавать тестовую функцию без согласования запрещено |

## 3. Technology Stack and Versions

| Инструмент | Проверенное состояние Sprint 01 |
| --- | --- |
| Git | 2.48.1.windows.1 |
| Node.js | 22.20.0 |
| npm | 10.9.3 |
| Docker Client / Engine | 28.0.1 / 28.0.1, Linux |
| Context | desktop-linux, npipe:////./pipe/dockerDesktopLinuxEngine |
| Supabase CLI | 3.4.0, npx |
| Deno CLI | Отсутствует. Установка и проверка отложены до Sprint 03 |

Lockfile и существующие зависимости не изменены. Новых npm-зависимостей нет. Инфраструктурные тесты используют встроенные node:test и node:vm.

## 4. Infrastructure Inventory and Edge Investigation

| Контейнер | Образ | State / health | Сеть |
| --- | --- | --- | --- |
| supabase_studio_ap-crm | public.ecr.aws/supabase/studio:2026.11.23-sha-4a73166 | running / healthy | ap-crm-local |
| supabase_pg_meta_ap-crm | public.ecr.aws/supabase/postgres-meta:v1.0.0 | running / healthy | ap-crm-local |
| supabase_edge_runtime_ap-crm | public.ecr.aws/supabase/edge-runtime:v1.79.5 | running / без healthcheck | ap-crm-local |
| supabase_rest_ap-crm | public.ecr.aws/supabase/postgrest:v16.6 | running / без healthcheck | ap-crm-local |
| supabase_realtime_ap-crm | public.ecr.aws/supabase/realtime:v2.177.1 | running / healthy | ap-crm-local |
| supabase_inbucket_ap-crm | public.ecr.aws/supabase/mailpit:v1.31.3 | running / healthy | ap-crm-local |
| supabase_auth_ap-crm | public.ecr.aws/supabase/gotrue:v2.198.0 | running / healthy | ap-crm-local |
| supabase_kong_ap-crm | public.ecr.aws/supabase/kong:2.8.1 | running / healthy | ap-crm-local |
| supabase_db_ap-crm | public.ecr.aws/supabase/postgres:17.12.0.002 | running / healthy | ap-crm-local |

| Windows binding | Контейнер / внутренний порт |
| --- | --- |
| 127.0.0.1:54323 | supabase_studio_ap-crm / 3000/tcp |
| 127.0.0.1:54324 | supabase_inbucket_ap-crm / 8025/tcp |
| 127.0.0.1:54321 | supabase_kong_ap-crm / 8000/tcp |
| 127.0.0.1:54322 | supabase_db_ap-crm / 5432/tcp |

Сеть ap-crm-local использует bridge и com.docker.network.bridge.host_binding_ipv4=127.0.0.1. Постоянные local volumes supabase_db_ap-crm и supabase_edge_runtime_ap-crm сохранены после stop/start. PostgreSQL монтирует свой том в /var/lib/postgresql/data. Том Edge существует, но mount текущего контейнера не обнаружен. Другие проекты и тома не изменялись.

PostgreSQL первичного прогона вернул 17.12, схема public содержит 0 таблиц, auth.users содержит 0 пользователей. В текущем прогоне pg_isready повторно подтвердил готовность. Бизнес-таблицы и пользователи не создавались. Storage и Analytics остаются отключёнными.

Фактическая команда запуска Edge Runtime получена из Config.Cmd, без чтения его env.

~~~text
exec edge-runtime start --main-service=/root --port=8081 --policy=per_worker
~~~

В /proc/net/tcp обнаружен LISTEN 00000000:1F91, то есть внутренний 0.0.0.0:8081 в контейнере. Этот порт не опубликован на Windows. HTTP-пробы выполнялись из Realtime-контейнера в той же Docker-сети с сохранением только status code. Внутренний bind 0.0.0.0 необходим для связи между контейнерами и отделён от публикаций портов хоста.

~~~text
docker exec supabase_realtime_ap-crm curl --max-time 5 -s -o /dev/null -w %{http_code} http://supabase_edge_runtime_ap-crm:8081/
Exit code 0, HTTP 404
~~~

~~~text
docker exec supabase_realtime_ap-crm curl --max-time 5 -s -o /dev/null -w %{http_code} http://supabase_edge_runtime_ap-crm:8081/health
Exit code 0, HTTP 404
~~~

~~~text
docker exec supabase_realtime_ap-crm curl --max-time 5 -s -o /dev/null -w %{http_code} http://supabase_edge_runtime_ap-crm:9000/
Exit code 7, HTTP 000
~~~

Основная причина прежнего результата — неверный порт проверки. Отдельный /health endpoint не предполагается, поэтому 404 показывает доступный HTTP transport, но не успешную функцию. Порт 9000 встречается в self-hosting примерах и не соответствует фактической команде этого локального CLI. [Supabase local troubleshooting](https://supabase.com/kb/troubleshooting/issues-serving-edge-functions-locally)

Исполнение и валидация первой Edge Function относятся к Sprint 03 Backend & Clean Architecture. Перенос обоснован тем, что для проверки результата обработчика нужен согласованный entrypoint и ожидаемый контракт ответа. Никакой функции для обхода границы Sprint 01 не создавалось. [Supabase development environment](https://supabase.com/docs/guides/functions/development-environment)

## 5. Technical Checks and Test Results

Все команды выполнены из C:/JS_2025/ap-crm. Windows использует npm.cmd. Для Docker и дочерних процессов требовался разрешённый запуск вне песочницы. Raw start/status не сохранялись из-за локальных credentials.

### npm.cmd run check

Exit code 0.

~~~text
> aqua-prema-crm@0.0.0 check
> npm run typecheck && npm run lint && npm test && npm run test:infra


> aqua-prema-crm@0.0.0 typecheck
> npm run typecheck --workspace @aquaprema/web


> @aquaprema/web@0.0.0 typecheck
> tsc --noEmit


> aqua-prema-crm@0.0.0 lint
> npm run lint --workspace @aquaprema/web


> @aquaprema/web@0.0.0 lint
> eslint . --max-warnings=0


> aqua-prema-crm@0.0.0 test
> npm run test --workspace @aquaprema/web


> @aquaprema/web@0.0.0 test
> vitest run


 RUN  v4.1.12 C:/JS_2025/ap-crm/apps/web


 Test Files  1 passed (1)
      Tests  1 passed (1)
   Start at  14:05:13
   Duration  3.28s (transform 214ms, setup 0ms, import 686ms, tests 252ms, environment 2.01s)


> aqua-prema-crm@0.0.0 test:infra
> node --test scripts/infra.test.mjs

TAP version 13
# Subtest: rejects remote Docker context before CLI and mutations
ok 1 - rejects remote Docker context before CLI and mutations
  ---
  duration_ms: 3.3803
  type: 'test'
  ...
# Subtest: rejects remote DOCKER_HOST override
ok 2 - rejects remote DOCKER_HOST override
  ---
  duration_ms: 2.0053
  type: 'test'
  ...
# Subtest: rejects existing unsafe containers before network changes or CLI
ok 3 - rejects existing unsafe containers before network changes or CLI
  ---
  duration_ms: 2.677
  type: 'test'
  ...
# Subtest: rejects unsafe existing network before CLI
ok 4 - rejects unsafe existing network before CLI
  ---
  duration_ms: 1.3956
  type: 'test'
  ...
# Subtest: stops only new containers when post-start bindings are unsafe
ok 5 - stops only new containers when post-start bindings are unsafe
  ---
  duration_ms: 3.7624
  type: 'test'
  ...
# Subtest: checks partial CLI failure and stops newly exposed containers
ok 6 - checks partial CLI failure and stops newly exposed containers
  ---
  duration_ms: 1.7001
  type: 'test'
  ...
# Subtest: starts safely with local context and loopback bindings
ok 7 - starts safely with local context and loopback bindings
  ---
  duration_ms: 2.1887
  type: 'test'
  ...
1..7
# tests 7
# suites 0
# pass 7
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 123.1383
~~~

### npm.cmd run build

Exit code 0.

~~~text
> aqua-prema-crm@0.0.0 build
> npm run build --workspace @aquaprema/web


> @aquaprema/web@0.0.0 build
> tsc --noEmit && vite build

vite v7.3.8 building client environment for production...
transforming...
✓ 30 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                   0.51 kB │ gzip:  0.36 kB
dist/assets/index-xsARfRgj.css    1.44 kB │ gzip:  0.68 kB
dist/assets/index-p1CPHGdB.js   224.12 kB │ gzip: 70.13 kB
✓ built in 1.37s
~~~

### node --check scripts/infra.mjs

Exit code 0.

~~~text

~~~

### Повторный инфраструктурный цикл

| Команда | Exit code | Результат |
| --- | --- | --- |
| npm.cmd run infra:start | 0 | CLI credentials withheld. |
| npm.cmd run infra:status | 0 | CLI credentials withheld. |
| npm.cmd run infra:stop | 0 | CLI credentials withheld. |
| npm.cmd run infra:start | 0 | CLI credentials withheld. |
| GET http://127.0.0.1:54323/ | 0 | HTTP 200 |
| GET http://127.0.0.1:54324/ | 0 | HTTP 200 |
| GET http://127.0.0.1:54321/auth/v1/health | 0 | HTTP 200 |
| GET http://127.0.0.1:54321/rest/v1/ | 0 | HTTP 200 |
| docker exec supabase_db_ap-crm pg_isready -U postgres | 0 | /run/postgresql:5432 - accepting connections |
| node .browser-preview/sprint01/realtime.mjs | 0 | Realtime WebSocket opened via loopback gateway, credentials withheld |
| HTTP GET Edge Runtime 8081 through Docker network | 0 | 404 |
| docker volume ls --filter name=ap-crm | 0 | supabase_db_ap-crm supabase_edge_runtime_ap-crm |

Отдельные негативные тесты проверяют удалённый context, remote DOCKER_HOST, существующие non-loopback ports, небезопасную сеть, cleanup после нового небезопасного контейнера и после частичного отказа CLI. Положительный тест проверяет безопасный старт. Они исполняют фактический entrypoint с имитацией границы Docker/CLI, не создавая опасные контейнеры в реальном Engine.

Первый вариант тестового загрузчика с экспериментальными VM-модулями завершился с exit 1 из-за сбоя Node на Windows. Его заменил стабильный node:vm Script. Следующий прогон выявил неучтённый UTF-8 BOM в загрузчике, это исправлено. Итоговый npm run check прошёл без экспериментальных флагов. Содержимое производственного скрипта для тестов не переписывается на диске.

Первый запуск вспомогательного PowerShell lifecycle-скрипта прервался из-за ErrorActionPreference=Stop на диагностике CLI в stderr. Настройка исправлена, повтор дал фактические exit codes 0. Эта ошибка относилась к сбору результатов, а не к infra-командам.

Mermaid C4Context, C4Container и C4Deployment повторно разобраны, exit 0. npm ci и audit не повторялись в fixes, так как задание требует повтор check/build и инфраструктуры, зависимости сохранены.

## 6. Security Review

До любой infra-команды проверяется локальный Docker context и effective endpoint. Named pipe и Unix socket принимаются, TCP и SSH отклоняются. До start проверяются existing project containers, включая stopped. Проверяются HostConfig.PortBindings, NetworkSettings.Ports и default binding сети при пустом HostIp.

Небезопасная существующая конфигурация прерывает запуск до вызова CLI и изменения сети. Автоматическая остановка уже существующих контейнеров не выполняется. После попытки start проверка обязательна даже при ненулевом exit CLI. При нарушении останавливаются только новые контейнеры текущего проекта, определённые сравнением ID с исходным набором. rm, prune и удаление volumes не используются.

Если Docker недоступен во время cleanup, скрипт завершится с ошибкой и явно сообщит, что cleanup не подтверждён. Программно гарантировать остановку при недоступном Engine невозможно. Пользователь должен проверить только контейнеры ap-crm после восстановления связи. Это ограничение отказа Engine, а не разрешение на удаление чужих ресурсов.

Фактические публикации после повторного старта ограничены 127.0.0.1. Проверка с другого устройства NOT RUN. Произвольные секретные payloads из Docker inspect и status в отчёт не включались. Anonymous local key использован только в памяти при WebSocket-проверке.

Перед упаковкой повторяются статический поиск распространённых токенов, приватных ключей и непустых секретов, проверка env.example и исключений архива. Отсутствие совпадений не гарантирует обнаружение всех возможных форматов чувствительных данных.

## 7. Architecture and Developer Process Review

Сохранены monorepo, config.jsonc, Clean Architecture direction и существующие ADR. Новых зависимостей, Dockerfile и Compose нет. Guard занимается только локальным lifecycle и безопасными публикациями, доменные сценарии не добавлялись.

C4 Deployment и developer guide обновлены с реальным Edge Runtime 8081. Проверка исполнения обработчика и отдельный Deno CLI отложены до Sprint 03. Дорожная карта и project-context не изменены.

README содержит ссылку на docs/project-context.md. AGENTS требует чтения контекста до спринта, сверки с кодом и Git и актуализации после приёмки. Стандарт Self Review включает матрицу, фактические команды и exit codes, проверку безопасности и полный ZIP с untracked-файлами, исключениями и проверкой распаковки. Приёмка владельца остаётся отдельным этапом.

## 8. Changed Files

- scripts/infra.mjs — preflight context/ports и cleanup новых контейнеров.
- scripts/infra.test.mjs — семь регрессионных тестов без изменения реального Docker.
- package.json — test:infra и включение тестов в check, ранее добавленные infra-команды сохранены.
- README.md — ссылка project-context и описание тестов.
- AGENTS.md — контекст, актуализация после приёмки, Self Review с ZIP, перенос Deno.
- docs/development/local-infrastructure.md — причины Edge HTTP, preflight и Deno Sprint 03.
- docs/architecture/deployment-local.md — фактический Edge HTTP 8081.
- docs/reviews/sprint-01-review.md — актуальный отчёт.

Из первоначального Sprint 01 сохраняются ранее добавленные docs/architecture/c4.md и developer/deployment docs. docs/project-context.md был передан владельцем как untracked, не изменён. package-lock.json и supabase/config.jsonc сохранены.

## 9. Known Limitations

- Исполнение пользовательской Edge Function NOT RUN, согласованная проверка в Sprint 03.
- Установка Deno CLI отложена до Sprint 03 по IR-104.
- LAN-проба с другого устройства и бизнес-подписки Realtime NOT RUN.
- Cleanup при потере доступа к Docker требует подтверждения после восстановления Engine.

Обязательные IR-101 — IR-104 по self review устранены. Новых выявленных P0/P1 нет. Окончательное закрытие замечаний определяет независимый ревьюер.

## 10. Git Status

Текущая ветка main. Commit и push не выполнялись. Ниже снимок после исправлений до последней записи отчёта.

### git status --short

Exit code 0.

~~~text
M AGENTS.md
 M README.md
 M docs/architecture/c4.md
 M package.json
?? docs/architecture/deployment-local.md
?? docs/development/
?? docs/project-context.md
?? docs/reviews/sprint-01-review.md
?? scripts/
~~~

### git branch --show-current

Exit code 0.

~~~text
main
~~~

### git remote -v

Exit code 0.

~~~text
origin	git@github.com:premakanda/ap-crm.git (fetch)
origin	git@github.com:premakanda/ap-crm.git (push)
~~~

### git diff --stat

Exit code 0.

~~~text
cmd.exe : warning: in the working copy of 'AGENTS.md', LF will be replaced by CRLF the next time Git touches it
строка:4 знак:10
+  $output=& cmd.exe /d /s /c $command 2>&1 | Out-String
+          ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
    + CategoryInfo          : NotSpecified: (warning: in the... Git touches it:String) [], RemoteException
    + FullyQualifiedErrorId : NativeCommandError

warning: in the working copy of 'README.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'docs/architecture/c4.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'package.json', LF will be replaced by CRLF the next time Git touches it
 AGENTS.md               | 12 ++++++++++++
 README.md               | 13 ++++++++++---
 docs/architecture/c4.md |  2 ++
 package.json            |  6 +++++-
 4 files changed, 29 insertions(+), 4 deletions(-)
~~~

### git diff --cached --stat

Exit code 0.

~~~text
(пустой вывод)
~~~

### git ls-files --others --exclude-standard

Exit code 0.

~~~text
docs/architecture/deployment-local.md
docs/development/local-infrastructure.md
docs/project-context.md
docs/reviews/sprint-01-review.md
scripts/infra.mjs
scripts/infra.test.mjs
~~~

### git diff --check

Exit code 0.

~~~text
cmd.exe : warning: in the working copy of 'AGENTS.md', LF will be replaced by CRLF the next time Git touches it
строка:4 знак:10
+  $output=& cmd.exe /d /s /c $command 2>&1 | Out-String
+          ~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~
    + CategoryInfo          : NotSpecified: (warning: in the... Git touches it:String) [], RemoteException
    + FullyQualifiedErrorId : NativeCommandError

warning: in the working copy of 'README.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'docs/architecture/c4.md', LF will be replaced by CRLF the next time Git touches it
warning: in the working copy of 'package.json', LF will be replaced by CRLF the next time Git touches it
~~~

## 11. Preliminary Verdict and Archive

Исправления готовы к повторной независимой приёмке. Sprint 01 не объявляется принятым. Переход к Sprint 02 не выполнялся.

Архив C:/JS_2025/ap-crm/aquaprema-crm-sprint-01-review.zip пересобирается из текущих исходников, документации, тестов, конфигураций, lockfile и этого отчёта. Включаются untracked-файлы. Исключаются .git, зависимости, сборки, кеши, секретные env-файлы, дампы, backups и все ZIP. Каждая запись распаковывается в память и побайтово сравнивается с исходником. Итоговая целостность и размер сообщаются после упаковки.
После повторного self review выполнена финальная npm.cmd run infra:stop, exit code 0. Контейнеры ap-crm остановлены, оба ожидаемых постоянных тома сохранены. Повторный поиск шаблонов секретов завершился exit code 0 без совпадений, проверены 14 локальных ссылок. Lockfile, config.jsonc и project-context сохранены.
