# ADR-011 — Knowledge Base и Mock-векторы

01.12.2026. Sprint 08 Minimal MVP; реализация ожидает приёмки.

## Решение

Новая аддитивная миграция 005 включает pgvector в extensions и создаёт только knowledge_documents/knowledge_chunks. Документ идентифицируется уникальным source_key, хранит title, SHA-256 нормализованного содержимого, embedding_model и timestamps. Chunk хранит ordinal, текст и vector(32); FK ON DELETE CASCADE относится только к фрагментам знаний. Включены ENABLE/FORCE RLS, browser grants и policies отсутствуют; чтение/запись только service_role. Обе операции находятся в crm_private, не в публичном API, execute у anon/authenticated отозван.

Application содержит порты EmbeddingProvider/KnowledgeStore, ImportKnowledge/SearchKnowledge и простой chunker. Infrastructure реализует MockEmbeddingProvider и PostgresKnowledgeStore. CLI driver LocalPostgres передаёт SQL в psql через stdin, без shell interpolation; текстовые значения экранированы как literals, standard_conforming_strings фиксирован. Нет PostgreSQL/AI SDK или новых зависимостей. Вызовы store выполняются под SET LOCAL ROLE service_role; административное подключение psql требуется только локальному оператору Docker. Это локальный адаптер, не сетевой production backend.

**Единственный допустимый контракт векторов:** mock-fnv1a-32-v1, 32 координаты, нормализованный ненулевой hashed bag-of-words. Размерность/finite/nonzero проверяются в Application, размерность/ненулевой вектор и model ID — в SQL. Model ID хранится в document, chunks наследуют модель через FK; документы с другой моделью запрещены CHECK. Изменение модели/размерности потребует отдельной миграции и полного пересчёта; подмена смешанных моделей не допускается.

Chunking: BOM/CRLF нормализуются, непустые абзацы разделяются по пустым строкам; длинный абзац режется по Unicode code points до 1000 символов, без overlap. Нет токенизатора, рекурсивного splitter или смысловой сегментации. Hash считается по нормализованному содержимому документа. Текущий размер фрагмента фиксирован; при будущем изменении алгоритма понадобится явная переиндексация.

crm_private.replace_knowledge_document сериализует импорт одного source_key advisory lock, проверяет hash/title/model и возвращает unchanged без изменения IDs/timestamps. Обновление метаданных, удаление старых и вставка всех новых chunks выполняются одной транзакцией. При ошибке любого chunk всё откатывается. Условная цена простоты — embeddings вычисляются до проверки unchanged; для локального Mock это несущественно. Импорт корпуса атомарен **по документу**, не по всем четырём сразу; повторный запуск безопасно продолжает частично завершённый корпус.

Поиск crm_private.search_knowledge_chunks — точный Top-3 по cosine distance (`<=>`), с source_key/title/document_id/chunk_index/content/distance; ties упорядочены по source_key и ordinal. Нет HNSW/IVFFlat или отдельного endpoint/UI. [Документация pgvector](https://github.com/pgvector/pgvector) описывает оператор и vector functions. На маленьком корпусе обычный scan проще специализированного индекса.

## Источники и ограничения

knowledge/synthetic/sources.json перечисляет только четыре явно разрешённых владельцем синтетических Markdown-файла. scripts/knowledge.ts принимает этот manifest, сверяет фиксированный allowlist файлов и source keys, не загружает URL/произвольные пути. Ни CRM, ни сообщения клиентов не читаются. prices.example.yaml — отдельный структурированный пример с флагами synthetic/not_a_commercial_offer; он не индексируется и не используется как действующий прайс. Для точных цен в будущих сценариях нужен структурированный источник, а не похожий vector chunk.

Mock не измеряет семантическое качество. Проверка поиска использует ожидаемый синтетический фрагмент, не считается оценкой естественного языка. Нет внешних API, Embeddings providers, RAG, Agents, UI, очередей или истории запросов. Основная CRM/принятые миграции не изменены; новая миграция проверена только на одной собственной временной БД. Её применение к основной локальной БД — отдельная явно указанная команда, без reset.

Результаты новых unit/integration/security проверок — [Sprint 08 Self Review](../reviews/sprint-08-review.md).
