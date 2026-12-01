# ADR-014 — Подготовка production без публикации

01.12.2026. Sprint 11 Minimal MVP, ожидает независимой приёмки.

## Решение

Сохраняем React/Vite, Supabase Edge/PostgreSQL и существующие границы. Различаем окружения явно: Development принимает только loopback Supabase, Production — точный HTTPS host проекта. Build требует VITE_APP_ENV=production и допускает только три публичных VITE_* переменные. Server keys в браузере запрещены. Сервер использует APP_ENV и точный CORS_ALLOWED_ORIGINS без wildcard; production без корректного origin не стартует. Секреты остаются в env/платформенном хранилище, не в Git.

Один GitHub workflow выполняет чистую установку по lockfile и tsc/build без deploy/секретов. Root npm run build уже содержит typecheck, повторный отдельный tsc не нужен. Vercel config находится в корне monorepo, автоматические Git deployments выключены. В текущем спринте сделана одна сборка с фиктивными публичными production settings; внешний проект не создавался.

CSP для конкретного Supabase проекта генерируется в HTML во время build: только self scripts/styles и точные HTTPS/WSS connect destinations. Статические HTTP headers Vercel дополняют её frame-ancestors none, nosniff, DENY, no-referrer, HSTS и Permissions-Policy. Это позволяет обойтись без сервера Frontend и конфигурации с широким *.supabase.co. Dev/HMR не использует production CSP. На другом хостинге HTTP headers нужно настроить отдельно.

Для общей квоты всех Edge workers вводится одна техническая server-only таблица request_rate_limits и RPC consume_request_limit (миграция 007). Это не бизнес-сущность и не очередь. Fixed minute window и атомарный UPSERT проще отдельного Redis; лимиты устанавливает доверенный сервер. Ключ — SHA-256 scope/subject, исходные IDs/переписка/токены в таблице отсутствуют. RLS включён и принудителен, anon/authenticated лишены grants; RPC SECURITY INVOKER исполняет только service_role. Окно не может двигаться назад при конкурентных запросах. Счётчик насыщается на 1001; устаревшие строки удаляет владелец согласно инструкции.

После IR-1101 HTTP wrapper отвечает только за безопасные ответы/заголовки и не списывает квоту. Для staff порядок: проверка JWT через Auth → профиль и роль ADMIN/MANAGER → global квота → индивидуальная квота → валидация команды/действие. Отсутствующий/неверный JWT, отсутствующий профиль и запрещённая роль не обращаются к счётчику. Webhook: проверка метода и секрета → global квота через afterAuthentication hook → прежняя валидация JSON/события → sender квота → действие. Secret проверяется до JSON и до любой рабочей квоты. Превышение — 429/Retry-After, сбой БД guard — 503 без выполнения действия. CORS отсекает чужие origins и preflight до guard. Лимиты и атомарный RPC не менялись; авторизованный некорректный ввод может расходовать квоту, неавторизованный — нет. Минутное окно допускает граничный burst; защита от unauthenticated ingress остаётся задачей платформы, без расходования рабочей квоты CRM. Квоты и operational инструкции приведены в [Deployment Guide](../development/deployment.md).

Ошибки логируются через allowlist requestId/code/status; SDK ошибки и payload не выводятся. Это контроль прикладных логов; Auth/gateway logs, retention и redaction проверяются отдельно перед запуском на выбранной платформе.

Фабрика AIProvider оставляет Mock по умолчанию и запрещает external режим. Серверные поля AI_API_BASE_URL/AI_MODEL/AI_API_KEY зарезервированы; реальный adapter и privacy validation потребуют отдельного согласования. Наличие ключа не приводит к платным запросам.

## Последствия и границы

Сложных сервисов и новых зависимостей нет. Цена guard — до двух коротких DB RPC на staff запрос; timeout 3 секунды, отказ закрытый. Общая квота защищает действия приложения, но не отменяет стоимость поступающих запросов или требования к ingress-платформе. Новая инфраструктурная зависимость требует применять 007 до выпуска Edge.

Backup/restore/rollback описаны, не выполнялись на production; практическая репетиция восстановления, реальный CORS/CSP через gateway, регион/правовые условия/стоимость/доступность внешнего AI — gates владельца до публикации. Существующие миграции не менялись, локальные данные не сбрасывались. Результаты и NOT RUN — [Self Review Sprint 11](../reviews/sprint-11-review.md). Следующий спринт не разрешён этим решением.
