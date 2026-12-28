-- Блоки знаний, из которых собирается скилл под ответы пользователя.
CREATE TYPE source_level AS ENUM ('law', 'authority', 'consulate', 'secondary');
CREATE TYPE likelihood AS ENUM ('low', 'medium', 'high');

CREATE TABLE sources (
    id          text PRIMARY KEY,
    title       text NOT NULL,
    url         text NOT NULL UNIQUE,
    level       source_level NOT NULL,
    readable    boolean NOT NULL,           -- открывается ли автоматически
    checked_at  date NOT NULL
);

CREATE TABLE questions (
    id          text PRIMARY KEY,
    position    int NOT NULL UNIQUE,
    text        text NOT NULL,
    is_basic    boolean NOT NULL            -- базовый опрос или уточнение по выбранному пути
);

CREATE TABLE options (
    question_id text REFERENCES questions,
    value       text,
    label       text NOT NULL,
    PRIMARY KEY (question_id, value)
);

CREATE TABLE blocks (
    id          text PRIMARY KEY,
    position    int NOT NULL UNIQUE,
    title       text NOT NULL,
    finding     text NOT NULL,              -- проверенный вывод
    pitfall     text,                       -- где источники спорят или устарели
    checked_at  date NOT NULL
);

-- Разные вопросы соединяются через И, значения одного вопроса через ИЛИ. Нет условий: блок нужен всегда.
CREATE TABLE block_conditions (
    block_id    text REFERENCES blocks,
    question_id text,
    value       text,
    PRIMARY KEY (block_id, question_id, value),
    FOREIGN KEY (question_id, value) REFERENCES options
);

CREATE TABLE block_sources (
    block_id    text REFERENCES blocks,
    source_id   text REFERENCES sources,
    look_for    text NOT NULL,              -- за каким вопросом идти в источник
    PRIMARY KEY (block_id, source_id)
);

CREATE TABLE risks (
    id          text PRIMARY KEY,
    position    int NOT NULL UNIQUE,        -- порядок при равной вероятности
    block_id    text NOT NULL REFERENCES blocks,
    title       text NOT NULL,
    action      text NOT NULL
);

CREATE TABLE risk_levels (
    risk_id     text REFERENCES risks,
    level       likelihood,
    applies_if  text NOT NULL,
    PRIMARY KEY (risk_id, level)
);

-- Блоки под ответы вида {"citizenship": "RU", ...}. Вопрос без ответа считается «не знаю» и блок не исключает.
CREATE FUNCTION select_blocks(answers jsonb) RETURNS SETOF blocks LANGUAGE sql STABLE AS $$
    SELECT b.* FROM blocks b
    WHERE NOT EXISTS (
        SELECT 1 FROM block_conditions c
        WHERE c.block_id = b.id AND answers ? c.question_id
        GROUP BY c.question_id
        HAVING NOT bool_or(c.value = answers ->> c.question_id)
    )
    ORDER BY b.position
$$;
