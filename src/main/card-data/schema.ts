/**
 * 卡牌库表结构。带字段说明的完整版本见 docs/db/deck.sql，修改表结构时两处保持同步。
 * 索引单独导出，批量写入完成后再创建，导入更快。
 */

/** 表结构或转换规则变化时递增；写入 ptcg_meta，供以后对战前比对。 */
export const TRANSFORM_VERSION = 1

export const CARD_TABLES_SQL = `
CREATE TABLE ptcg_meta (
    key    TEXT PRIMARY KEY,
    value  TEXT NOT NULL
);

CREATE TABLE ptcg_dict (
    id          INTEGER PRIMARY KEY,
    type_code   TEXT NOT NULL,
    dict_code   TEXT NOT NULL,
    dict_value  TEXT NOT NULL,
    dict_sort   INTEGER NOT NULL,
    status      INTEGER NOT NULL,
    UNIQUE (type_code, dict_code)
);

CREATE TABLE ptcg_collection (
    id              INTEGER PRIMARY KEY,
    commodity_code  TEXT NOT NULL UNIQUE,
    name            TEXT NOT NULL,
    sales_date      TEXT NOT NULL,
    series          TEXT,
    series_text     TEXT,
    goods_type      TEXT,
    link_type       INTEGER,
    image           TEXT
);

CREATE TABLE ptcg_card (
    collection_id         INTEGER NOT NULL,
    id                    INTEGER NOT NULL,
    name                  TEXT NOT NULL,
    yoren_code            TEXT NOT NULL,
    card_type             TEXT NOT NULL,
    card_type_text        TEXT NOT NULL,
    name_same_pokemon_id  INTEGER,
    commodity_code        TEXT NOT NULL,
    image                 TEXT NOT NULL,
    hash                  TEXT NOT NULL,
    collection_number     TEXT NOT NULL,
    rarity                TEXT NOT NULL,
    rarity_text           TEXT NOT NULL,
    regulation_mark       TEXT,
    regulation_mark_text  TEXT,
    collection_flag       INTEGER NOT NULL,
    special_shiny_type    INTEGER NOT NULL,
    pokemon_type          TEXT,
    special_card          TEXT,
    feature_flag          TEXT,
    rule_text             TEXT,
    evolve_text           TEXT,
    hp                    INTEGER,
    attribute             TEXT,
    pokemon_category      TEXT,
    pokedex_code          TEXT,
    pokedex_text          TEXT,
    height                REAL,
    weight                REAL,
    weakness_type         TEXT,
    weakness_formula      TEXT,
    resistance_type       TEXT,
    resistance_formula    TEXT,
    retreat_cost          INTEGER,
    trainer_type          TEXT,
    trainer_type_text     TEXT,
    energy_type           TEXT,
    energy_type_text      TEXT,
    anniversary_code      TEXT,
    PRIMARY KEY (collection_id, id),
    FOREIGN KEY (collection_id) REFERENCES ptcg_collection (id) ON DELETE CASCADE
);

CREATE TABLE ptcg_card_ability (
    collection_id  INTEGER NOT NULL,
    card_id        INTEGER NOT NULL,
    ability_name   TEXT NOT NULL,
    ability_text   TEXT NOT NULL,
    ability_cost   TEXT,
    ability_damage TEXT NOT NULL,
    PRIMARY KEY (collection_id, card_id, ability_name),
    FOREIGN KEY (collection_id, card_id)
        REFERENCES ptcg_card (collection_id, id) ON DELETE CASCADE
);

CREATE TABLE ptcg_card_feature (
    collection_id  INTEGER NOT NULL,
    card_id        INTEGER NOT NULL,
    feature_name   TEXT NOT NULL,
    feature_desc   TEXT NOT NULL,
    PRIMARY KEY (collection_id, card_id, feature_name),
    FOREIGN KEY (collection_id, card_id)
        REFERENCES ptcg_card (collection_id, id) ON DELETE CASCADE
);

CREATE TABLE ptcg_card_skill (
    collection_id  INTEGER NOT NULL,
    card_id        INTEGER NOT NULL,
    name           TEXT NOT NULL,
    description    TEXT NOT NULL,
    cost           TEXT,
    damage         TEXT,
    related        TEXT NOT NULL,
    type           TEXT NOT NULL,
    PRIMARY KEY (collection_id, card_id, name),
    FOREIGN KEY (collection_id, card_id)
        REFERENCES ptcg_card (collection_id, id) ON DELETE CASCADE
);

CREATE TABLE ptcg_card_illustrator (
    collection_id     INTEGER NOT NULL,
    card_id           INTEGER NOT NULL,
    illustrator_name  TEXT NOT NULL,
    PRIMARY KEY (collection_id, card_id, illustrator_name),
    FOREIGN KEY (collection_id, card_id)
        REFERENCES ptcg_card (collection_id, id) ON DELETE CASCADE
);

CREATE TABLE ptcg_card_commodity (
    collection_id   INTEGER NOT NULL,
    card_id         INTEGER NOT NULL,
    commodity_name  TEXT NOT NULL,
    commodity_code  TEXT NOT NULL,
    FOREIGN KEY (collection_id, card_id)
        REFERENCES ptcg_card (collection_id, id) ON DELETE CASCADE
);
`

export const CARD_INDEXES_SQL = `
CREATE INDEX idx_ptcg_card_commodity_code ON ptcg_card (commodity_code);
CREATE INDEX idx_ptcg_card_card_type ON ptcg_card (card_type);
CREATE INDEX idx_ptcg_card_name_same_pokemon_id ON ptcg_card (name_same_pokemon_id);
CREATE INDEX idx_ptcg_card_commodity_card
    ON ptcg_card_commodity (collection_id, card_id);
CREATE INDEX idx_ptcg_card_commodity_commodity_code
    ON ptcg_card_commodity (commodity_code);
`
