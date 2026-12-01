# Sprint 10 — AI Agents Minimal MVP: Self Review

01.12.2026. Готово к независимому ревью; приёмка владельцем ожидается. Работа в main. Sprint 09 APPROVED, исходное дерево чистое, main/origin main на 95bba0e, локальная divergence 0/0. Удалённый fetch в этом спринте не выполнялся. Commit/push и Sprint 11 не выполнялись.

## Требования и архитектура

| Требование | Статус | Подтверждение |
| --- | --- | --- |
| Один агент на прежнем AIProvider | PASS | application/ai-agent.ts, SuggestReply и MockAIProvider; прежний ai-assistant endpoint |
| searchKnowledge и suggestLead | PASS | Типизированный union ToolCall, существующий read-only SearchKnowledge; черновик description/priority только в памяти |
| Валидация и allowlist | PASS | Точные ключи JSON, типы, длины, непустые строки, enum; неизвестные инструменты и дополнительные поля запрещены |
| Максимум два вызова, без циклов планирования | PASS | Весь план проверяется до выполнения; ограниченный for по максимум двум элементам; повтор инструмента запрещён |
| Mock Tool Calling | PASS | План searchKnowledge; при наличии «заявк» дополнительно suggestLead с учебным описанием/NORMAL. Внешних API нет |
| Существующая форма, ручное сохранение | PASS | CRM.tsx и AISuggestion.leadDraft: кнопка открывает прежнюю LeadForm, клиент из диалога. Только отдельный submit вызывает create-lead |
| Отсутствие автоматической записи/отправки | PASS | Агент имеет только generate/search зависимости. UI-тест проверяет отсутствие createLead/send до ручного сохранения и отсутствие send после него |
| ADR | PASS | [ADR-013](../adr/013-bounded-mock-agent.md), README и Backend C3 актуальны |

Clean Architecture сохранена: Application использует интерфейсы AIProvider/SearchKnowledge без SDK. Server-only RPC, JWT/роль сотрудника и прежние источники RAG не менялись. Агент возвращает найденные фрагменты в прежний Prompt, итоговый ответ проходит прежнюю строгую четырёхполевую валидацию, sources назначаются по фактическому поиску. leadDraft добавляется отдельно сервером после валидации tool arguments. При отсутствии знаний — безопасное уточнение; планирование разрешено, генерация ответа отсутствует.

Новых таблиц, миграций, страниц, Edge Functions, зависимостей и внешних сервисов нет. Сохранены прежние UI/CSS Modules. Два вызова инструментов не равны двум обращениям к модели: отдельно максимум один план и одна генерация ответа через Mock.

## Фактические проверки текущего спринта

Версии: Node v22.20.0, npm 10.9.3, Deno 2.9.8 (встроенный TypeScript 6.0.3); Vitest сообщил 4.1.12.

| Команда / проверка | Exit code | Результат |
| --- | --- | --- |
| deno test tests/ai-agent.test.ts | 0 | 3/3 новых серверных сценария |
| npm.cmd exec --workspace @aquaprema/web -- vitest run src/ui/ai-agent.test.tsx | 0 | 1/1 новый component-сценарий |
| npm.cmd run typecheck | 0 | Frontend tsc --noEmit |
| deno check ai-assistant/index.ts tests/ai-agent.test.ts tests/rag-integration.test.ts | 0 | Изменённый серверный граф и типы адаптированной RAG-фикстуры; старые тесты не запускались |
| impeccable detect --json apps/web/src/ui/CRM.tsx | 0 | []: статический UI detector, не визуальная проверка |

Серверные команды выполнялись из supabase/functions через ../../.tools/deno/deno.exe, DENO_DIR=C:/JS_2025/ap-crm/.deno-cache. Изменённые TS/TSX отформатированы точечно. Серверные тесты повторены один раз после усиления нового fallback-сценария; frontend не повторялся без причины.

Первый серверный тест проходит цепочку Mock-план → оба разрешённых инструмента → контекст → Mock-ответ/фактический источник и черновик, с подставленным read-only поиском. Второй перебирает 18 запрещённых планов/аргументов и подтверждает ноль выполнений поиска, в том числе когда первый элемент плана корректен. Третий проверяет fallback без знаний: один план, нет генерации ответа, источников и черновика. UI-сценарий проверяет открытие, привязку клиента, заполнение полей, блокировку перезаписи открытой формы, редактирование и только ручное сохранение.

Старая RAG fallback-фикстура минимально адаптирована: теперь разрешает этап планирования, но по-прежнему запрещает генерацию ответа без знаний. Проверены только её типы; выполнение не заявляется.

## Пропущенные проверки

NOT RUN по явному ограничению владельца: полный npm run check, npm ci, build, pgTAP, старые backend/frontend/integration тесты и browser E2E. Новые тесты не обращались к PostgreSQL/HTTP Edge; прежний RPC и Auth не изменялись. Полный JWT/RLS review Sprint 06 и интеграция RAG Sprint 09 — исторические результаты, не новый прогон. Адаптивность в браузере заново не проверялась. ngrok, реальный бот и внешние AI не запускались.

## Security и ограничения

Allowlist не позволяет выбрать метод записи, отправки, цену, роль или клиента. Ошибка плана/поиска/генерации превращается в прежний безопасный INTERNAL, без raw prompt или секретов. UI выводит строки React как текст; новая HTML-интерпретация отсутствует. Открытый черновик не отправляется автоматически. Проверка серверных полномочий остаётся на прежнем endpoint.

Ограничения MVP: Mock выбирает черновик по слову, не понимает отрицания, возвращает общий учебный текст; сотрудник проверяет его. Mock embeddings и порог не доказывают смысловое качество. Ограничение возможностей защищает от автоматической записи; prompt сам по себе не считается защитой реального LLM. P0/P1 в изменённом коде при Self Review не выявлены; это не независимая приёмка.

## Файлы, Git и пакет

Изменены: README.md; apps/web/src/core/model.ts; apps/web/src/ui/CRM.tsx; docs/architecture/c3-backend.md; supabase/functions/_shared/application/ai-assistant.ts; supabase/functions/_shared/infrastructure/mock-ai-provider.ts; supabase/functions/tests/rag-integration.test.ts; supabase/functions/deno.json (новый unit-файл включён в будущий стандартный backend:test, сам полный набор не запускался).

Добавлены: application/ai-agent.ts; tests/ai-agent.test.ts (оба под supabase/functions); apps/web/src/ui/ai-agent.test.tsx; docs/adr/013-bounded-mock-agent.md; этот отчёт. Всего 13 файлов, индекс пуст. .gitignore уже исключает review ZIP. Контекст Sprint 10 будет актуализирован после приёмки согласно AGENTS.md.

В пакет aquaprema-crm-sprint-10-review.zip входит актуальное исходное дерево с untracked файлами, документацией, тестами, конфигурацией и lock-файлами. Исключены .git, зависимости, кеши, build/dist/coverage, секретные env, дампы, резервные копии и все ZIP.

| Финальная проверка | Exit code | Результат |
| --- | --- | --- |
| node .browser-preview/sprint06/source-review.mjs | 0 | 152 исходных файла, 90 локальных Markdown-ссылок, 0 совпадений шаблонов секретов; значения локальных env не читались |
| node .browser-preview/sprint10/diagrams.mjs | 0 | 1 изменённая Mermaid-диаграмма разобрана |
| git diff --check | 0 | Только стандартные LF/CRLF warnings, без ошибок |
| git check-ignore aquaprema-crm-sprint-10-review.zip | 0 | ZIP игнорируется |
| powershell.exe -NoProfile -ExecutionPolicy Bypass -File .browser-preview/sprint10/package.ps1 | 0 | Полный inventory, распаковка всех entries и побайтовое сравнение с исходниками, повторный поиск шаблонов секретов — PASS |

Полный путь пакета: C:\JS_2025\ap-crm\aquaprema-crm-sprint-10-review.zip. Размер и SHA256 выводятся упаковщиком после проверки, размер сообщается владельцу отдельно. Сканирование шаблонами дополнено просмотром изменений: новых ключей/клиентских данных не добавлено; это не математическое доказательство отсутствия любого возможного секрета.

Итог: 4/4 новых теста и оба typecheck пройдены, пакет подготовлен к независимому ревью. Полный прогон намеренно не выполнялся. Приёмка, commit/push и переход к Sprint 11 ожидают отдельного решения владельца.
