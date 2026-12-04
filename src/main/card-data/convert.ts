import type Database from 'better-sqlite3'

type Obj = Record<string, unknown>
type Field = [column: string, key: string]

/**
 * JSON → 数据库的字段对应关系：[列名, JSON 字段名]，与 pukemon_db/script/sqlite.py 保持一致。
 * 缺失字段写入 NULL，必填项由表上的 NOT NULL 约束拦截。
 */
const DICT_FIELDS: Field[] = [
  ['id', 'id'],
  ['type_code', 'typeCode'],
  ['dict_code', 'dictCode'],
  ['dict_value', 'dictValue'],
  ['dict_sort', 'dictSort'],
  ['status', 'status']
]

const COLLECTION_FIELDS: Field[] = [
  ['id', 'id'],
  ['commodity_code', 'commodityCode'],
  ['name', 'name'],
  ['sales_date', 'salesDate'],
  ['series', 'series'],
  ['series_text', 'seriesText'],
  ['goods_type', 'goodsType'],
  ['link_type', 'linkType'],
  ['image', 'image']
]

/** 取自 collections[].cards[]（id 与 collection_id 单独处理）。 */
const CARD_FIELDS: Field[] = [
  ['name', 'name'],
  ['yoren_code', 'yorenCode'],
  ['card_type', 'cardType'],
  ['name_same_pokemon_id', 'nameSamePokemonId'],
  ['commodity_code', 'commodityCode'],
  ['image', 'image'],
  ['hash', 'hash']
]

/** 取自 collections[].cards[].details。 */
const DETAIL_FIELDS: Field[] = [
  ['card_type_text', 'cardTypeText'],
  ['collection_number', 'collectionNumber'],
  ['rarity', 'rarity'],
  ['rarity_text', 'rarityText'],
  ['regulation_mark', 'regulationMark'],
  ['regulation_mark_text', 'regulationMarkText'],
  ['collection_flag', 'collectionFlag'],
  ['special_shiny_type', 'special_shiny_type'],
  ['pokemon_type', 'pokemonType'],
  ['special_card', 'specialCard'],
  ['feature_flag', 'featureFlag'],
  ['rule_text', 'ruleText'],
  ['evolve_text', 'evolveText'],
  ['hp', 'hp'],
  ['attribute', 'attribute'],
  ['pokemon_category', 'pokemonCategory'],
  ['pokedex_code', 'pokedexCode'],
  ['pokedex_text', 'pokedexText'],
  ['height', 'height'],
  ['weight', 'weight'],
  ['weakness_type', 'weaknessType'],
  ['weakness_formula', 'weaknessFormula'],
  ['resistance_type', 'resistanceType'],
  ['resistance_formula', 'resistanceFormula'],
  ['retreat_cost', 'retreatCost'],
  ['trainer_type', 'trainerType'],
  ['trainer_type_text', 'trainerTypeText'],
  ['energy_type', 'energyType'],
  ['energy_type_text', 'energyTypeText'],
  ['anniversary_code', 'anniversaryCode']
]

interface ChildSpec {
  /** details 中的数组字段 */
  list: string
  table: string
  /** 除 collection_id、card_id 外的列 */
  columns: string[]
  values: (item: Obj) => unknown[]
}

const CHILDREN: ChildSpec[] = [
  {
    list: 'abilityItemList',
    table: 'ptcg_card_ability',
    columns: ['ability_name', 'ability_text', 'ability_cost', 'ability_damage'],
    values: (i) => [i.abilityName, i.abilityText, i.abilityCost, i.abilityDamage]
  },
  {
    list: 'cardFeatureItemList',
    table: 'ptcg_card_feature',
    columns: ['feature_name', 'feature_desc'],
    values: (i) => [i.featureName, i.featureDesc]
  },
  {
    list: 'skills',
    table: 'ptcg_card_skill',
    columns: ['name', 'description', 'cost', 'damage', 'related', 'type'],
    values: (i) => [i.name, i.desc, i.cost, i.damage, i.related, i.type]
  },
  {
    // 数组元素本身就是画师姓名字符串。
    list: 'illustratorName',
    table: 'ptcg_card_illustrator',
    columns: ['illustrator_name'],
    values: (i) => [i]
  },
  {
    list: 'commodityList',
    table: 'ptcg_card_commodity',
    columns: ['commodity_name', 'commodity_code'],
    values: (i) => [i.commodityName, i.commodityCode]
  }
]

export interface ImportCounts {
  collections: number
  cards: number
}

function asObject(value: unknown, path: string): Obj {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${path} 应为对象`)
  }
  return value as Obj
}

/** 缺失或为 null 视为空数组，与 Python 脚本的 `or []` 一致。 */
function asList(value: unknown, path: string): Obj[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new Error(`${path} 应为数组`)
  return value as Obj[]
}

function pick(row: Obj, fields: Field[]): unknown[] {
  return fields.map(([, key]) => row[key])
}

function inserter(
  db: Database.Database,
  table: string,
  columns: string[]
): (values: unknown[]) => void {
  const stmt = db.prepare(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`
  )
  return (values) => {
    stmt.run(values.map((value) => value ?? null))
  }
}

/**
 * 把解析后的 JSON 写入已建表的数据库。调用方负责事务与错误处理。
 */
export function insertCardJson(db: Database.Database, root: unknown): ImportCounts {
  const data = asObject(root, '根节点')
  const dict = asObject(data.dict, 'dict')
  if (!Array.isArray(data.collections)) throw new Error('缺少 collections 数组')

  const insertDict = inserter(
    db,
    'ptcg_dict',
    DICT_FIELDS.map(([column]) => column)
  )
  const insertCollection = inserter(
    db,
    'ptcg_collection',
    COLLECTION_FIELDS.map(([column]) => column)
  )
  const insertCard = inserter(db, 'ptcg_card', [
    'collection_id',
    'id',
    ...CARD_FIELDS.map(([column]) => column),
    ...DETAIL_FIELDS.map(([column]) => column)
  ])
  const children = CHILDREN.map((spec) => ({
    spec,
    insert: inserter(db, spec.table, ['collection_id', 'card_id', ...spec.columns])
  }))

  for (const [type, items] of Object.entries(dict)) {
    for (const item of asList(items, `dict.${type}`)) {
      insertDict(pick(item, DICT_FIELDS))
    }
  }

  let cards = 0
  for (const raw of data.collections) {
    const collection = asObject(raw, 'collections[]')
    insertCollection(pick(collection, COLLECTION_FIELDS))

    for (const card of asList(collection.cards, 'collections[].cards')) {
      const details = asObject(card.details, 'cards[].details')
      insertCard([
        collection.id,
        card.id,
        ...pick(card, CARD_FIELDS),
        ...pick(details, DETAIL_FIELDS)
      ])
      for (const { spec, insert } of children) {
        for (const item of asList(details[spec.list], `details.${spec.list}`)) {
          insert([collection.id, card.id, ...spec.values(item)])
        }
      }
      cards++
    }
  }

  if (cards === 0) throw new Error('没有卡牌数据')
  return { collections: data.collections.length, cards }
}
