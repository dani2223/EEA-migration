-- База хранит нормы поведения и источники. Правил права, сумм и сроков здесь нет: их ищет ИИ пользователя.
--
-- applies_to задаёт, кому подходит строка: {"citizenship": ["RU"], "path": ["startup", "blue_card"]}.
-- Разные вопросы соединяются через И, значения одного вопроса через ИЛИ, {} подходит всем.
CREATE TYPE source_level AS ENUM ('law', 'authority', 'consulate', 'secondary');
CREATE TYPE rule_kind AS ENUM ('work', 'answer', 'risk');

CREATE TABLE questions (
    id          text PRIMARY KEY,
    position    int NOT NULL UNIQUE,
    text        text NOT NULL,
    options     jsonb,                      -- [["значение", "подпись"], ...] в порядке показа; NULL означает число
    applies_to  jsonb NOT NULL DEFAULT '{}', -- когда задавать вопрос
    multiple    boolean NOT NULL DEFAULT false -- можно выбрать несколько вариантов, ответ списком
);

-- Темы, которые ИИ должен разобрать. Общие для всех стран.
CREATE TABLE topics (
    id          text PRIMARY KEY,
    position    int NOT NULL UNIQUE,
    title       text NOT NULL,
    required    boolean NOT NULL DEFAULT false, -- без источника по этой теме скилл не собирается
    applies_to  jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE sources (
    id          text PRIMARY KEY,
    title       text NOT NULL,
    url         text NOT NULL UNIQUE,
    level       source_level NOT NULL,
    language    text NOT NULL,
    readable    boolean NOT NULL,           -- открывается ли автоматически
    caveat      text,                       -- насколько источнику можно верить, без пересказа
    checked_at  date NOT NULL,
    applies_to  jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE source_topics (
    source_id   text REFERENCES sources,
    topic_id    text REFERENCES topics,
    ask         text NOT NULL,              -- с каким вопросом идти в источник
    PRIMARY KEY (source_id, topic_id)
);

CREATE TABLE rules (
    id          text PRIMARY KEY,
    position    int NOT NULL UNIQUE,
    kind        rule_kind NOT NULL,
    text        text NOT NULL,
    applies_to  jsonb NOT NULL DEFAULT '{}'
);

-- Разделы ответа. Других разделов в ответе быть не должно.
CREATE TABLE sections (
    id          text PRIMARY KEY,
    position    int NOT NULL UNIQUE,
    title       text NOT NULL UNIQUE,
    max_words   int NOT NULL,
    text        text NOT NULL
);

-- Вопрос без ответа строку не исключает: лишний источник лучше пропущенного. NULL исключает: вопрос к кейсу не относится.
CREATE FUNCTION fits(applies_to jsonb, answers jsonb) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
    SELECT NOT EXISTS (
        SELECT 1 FROM jsonb_each(applies_to) c
        WHERE answers ? c.key AND NOT CASE jsonb_typeof(answers -> c.key)
            WHEN 'null' THEN false
            WHEN 'array' THEN c.value ?| ARRAY(SELECT jsonb_array_elements_text(answers -> c.key))
            ELSE c.value ? (answers ->> c.key) END
    )
$$;

-- Ставит NULL вопросам, которые к кейсу не относятся. Вопрос зависит только от вопросов с меньшим position.
CREATE FUNCTION relevant(answers jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE q questions;
BEGIN
    FOR q IN SELECT * FROM questions ORDER BY position LOOP
        IF NOT fits(q.applies_to, answers) THEN
            answers := answers || jsonb_build_object(q.id, NULL);
        END IF;
    END LOOP;
    RETURN answers;
END
$$;

-- Всё, что нужно сборщику, одним документом.
CREATE FUNCTION skill_parts(raw_answers jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $$
    WITH a AS (SELECT relevant(raw_answers) AS answers)
    SELECT jsonb_build_object(
        'questions', (SELECT jsonb_agg(to_jsonb(q) ORDER BY position) FROM questions q),
        'asked', (SELECT jsonb_agg(id ORDER BY position) FROM questions WHERE fits(applies_to, answers)),
        'rules', (SELECT jsonb_agg(to_jsonb(r) ORDER BY position) FROM rules r WHERE fits(applies_to, answers)),
        'sections', (SELECT jsonb_agg(to_jsonb(s) ORDER BY position) FROM sections s),
        'topics', (SELECT jsonb_agg(to_jsonb(t) || jsonb_build_object('sources', coalesce((
                SELECT jsonb_agg(to_jsonb(s) || jsonb_build_object('ask', st.ask) ORDER BY s.level, s.id)
                FROM source_topics st JOIN sources s ON s.id = st.source_id
                WHERE st.topic_id = t.id AND fits(s.applies_to, answers)), '[]')) ORDER BY position)
            FROM topics t WHERE fits(t.applies_to, answers)))
    FROM a
$$;
