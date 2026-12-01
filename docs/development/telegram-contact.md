# Telegram Contact Flow

01.12.2026. Бот @aquaprema_bot подключён к локальной CRM по явному выбору владельца «Оставить подключённым для дальнейшего использования». Cloud deployment не выполнялся. Telegram-описание и short description обновлены для default/ru: назначение — обращения в АкваПрема, поддержка только текста. Использованы [setMyDescription / setMyShortDescription](https://core.telegram.org/bots/api#setmydescription).

- /start (также с deep-link аргументом или @aquaprema_bot) получает приветствие, не создаёт клиента/диалог/заявку и не передаётся AI.
- Голосовое, фото, видео, документ, стикер и другие сообщения без text в личном чате получают вежливую просьбу написать текстом. Файлы/caption не загружаются/не сохраняются и не передаются AI.
- Обычный текст проходит прежний атомарный receive_telegram_text, появляется в «Диалогах» через Realtime; автоматическая заявка не создаётся. Mock AI используется только по кнопке сотрудника; отправка — отдельное ручное действие.
- Группы, сообщения ботов и посторонние типы update вне message по-прежнему не обрабатываются как частное клиентское обращение.

Секрет проверяется до тела/квот. Global 240/min и sender 30/min сохранены для start/media/text. Служебный ответ резервируется атомарно в прежнем webhook_events (миграция 011, service_reply_status/external ID и service-only RPC). Три параллельных/повторных webhook не вызывают три sendMessage. PENDING/FAILED не отправляются повторно автоматически. Неопределённый ответ сети или crash между резервом и send могут оставить PENDING без подтверждённой доставки: это at-most-once попытка, не обещание exactly-once Telegram-доставки. Новая команда /start — новое событие и отдельная попытка.

Проверка активности: `npm run telegram:webhook:status`. На момент проверки webhook соответствует настроенному URL, pendingUpdateCount=0, hasDeliveryError=false. Внешний доступ только через старый защищённый proxy на 127.0.0.1:8787/telegram-webhook, другие пути блокируются, ngrok capture/inspection/logging отключены прежними настройками. Studio/Auth/Data API не опубликованы через туннель. Имя dev-domain и секреты находятся только в игнорируемых env.

Runtime использует .env.crm-live.local, куда локально перенесены реальные TELEGRAM_* из .env.telegram.live.local; Website настройки сохранены. Для возобновления использовать существующий CLI functions serve с этим env и сетью ap-crm-local, затем npm run telegram:proxy / telegram:tunnel и telegram:webhook:configure. Не запускать стандартный полный backend integration против реального бота: существующий synthetic guard должен остановить такой прогон. Для unit/нового SQL теста транспорт Mock и отдельный synthetic namespace.

По выбору владельца proxy/tunnel/webhook оставлены работать. Они требуют работающего компьютера, Docker и процессов. Для явного отключения — `npm run telegram:webhook:disable` (не удаляет pending), затем остановить только свои proxy/tunnel; реальные ключи в Git/отчёты не переносить. Зафиксировать разрешение владельца перед неизвестной заменой существующего webhook.

Локальный тестовый диалог: http://127.0.0.1:5173/#/dialogs/2862a8d3-04e3-48e9-ba1a-7057af580e5a. Вход прежний, локальная форма показывает тестовые email/пароль. Результаты и ожидаемое подтверждение ручной проверки — [Contact Review](../reviews/telegram-contact-review.md).
