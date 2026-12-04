import type { CardSummary } from '../shared/card-query'
import {
  DECK_SIZE,
  MAX_CARD_QUANTITY,
  MAX_COPIES,
  MAX_DECK_NAME_LENGTH,
  isBasicEnergy,
  type DeckCard,
  type DeckMutation,
  type DeckMutationFailure,
  type DeckSummary
} from '../shared/decks'
import { getCardSummaries } from './card-query'
import { getUserDatabase } from './db'

interface DeckRow {
  id: number
  name: string
  isDefault: number
  validate: number
  cardCount: number
}

interface DeckCardRow {
  collectionId: number
  id: number
  snapshot: string
  quantity: number
}

export function listDecks(): DeckSummary[] {
  const rows = getUserDatabase()
    .prepare(
      `SELECT d.id, d.name, d.is_default AS isDefault, d.validate_limits AS validate, COALESCE(SUM(c.quantity), 0) AS cardCount
       FROM user_deck d
       LEFT JOIN user_deck_card c ON c.deck_id = d.id
       GROUP BY d.id
       ORDER BY d.id`
    )
    .all() as DeckRow[]
  return rows.map((deck) => ({
    ...deck,
    isDefault: Boolean(deck.isDefault),
    validate: Boolean(deck.validate)
  }))
}

function getDeckSummary(deckId: number): DeckSummary {
  const deck = getUserDatabase()
    .prepare(
      `SELECT d.id, d.name, d.is_default AS isDefault, d.validate_limits AS validate, COALESCE(SUM(c.quantity), 0) AS cardCount
       FROM user_deck d
       LEFT JOIN user_deck_card c ON c.deck_id = d.id
       WHERE d.id = ?
       GROUP BY d.id`
    )
    .get(deckId) as DeckRow | undefined
  if (!deck) throw new Error('未找到该牌组')
  return { ...deck, isDefault: Boolean(deck.isDefault), validate: Boolean(deck.validate) }
}

function normalizeDeckName(rawName: unknown): string {
  const name = typeof rawName === 'string' ? rawName.trim() : ''
  if (!name || name.length > MAX_DECK_NAME_LENGTH) throw new Error('无效的牌组名称')
  return name
}

export function createDeck(rawName: unknown): DeckSummary {
  const name = normalizeDeckName(rawName)

  const deck = getUserDatabase()
    .prepare(
      `INSERT INTO user_deck (name, is_default)
       VALUES (?, NOT EXISTS (SELECT 1 FROM user_deck WHERE is_default = 1))
       RETURNING id, name, is_default AS isDefault, validate_limits AS validate`
    )
    .get(name) as Omit<DeckRow, 'cardCount'>
  return {
    ...deck,
    isDefault: Boolean(deck.isDefault),
    validate: Boolean(deck.validate),
    cardCount: 0
  }
}

export function renameDeck(rawId: unknown, rawName: unknown): DeckSummary {
  const deckId = validateDeckId(rawId)
  const name = normalizeDeckName(rawName)
  const result = getUserDatabase()
    .prepare('UPDATE user_deck SET name = ? WHERE id = ?')
    .run(name, deckId)
  if (result.changes === 0) throw new Error('未找到该牌组')
  return getDeckSummary(deckId)
}

export function setDeckValidation(rawId: unknown, rawValidate: unknown): DeckSummary {
  const deckId = validateDeckId(rawId)
  if (typeof rawValidate !== 'boolean') throw new Error('无效的校验开关')
  const result = getUserDatabase()
    .prepare('UPDATE user_deck SET validate_limits = ? WHERE id = ?')
    .run(rawValidate ? 1 : 0, deckId)
  if (result.changes === 0) throw new Error('未找到该牌组')
  return getDeckSummary(deckId)
}

/** 删除牌组（卡牌级联删除）；若删除的是默认牌组，则把编号最小的牌组提升为默认。 */
export function deleteDeck(rawId: unknown): void {
  const deckId = validateDeckId(rawId)
  const db = getUserDatabase()
  db.transaction(() => {
    const deck = db
      .prepare('SELECT is_default AS isDefault FROM user_deck WHERE id = ?')
      .get(deckId) as { isDefault: number } | undefined
    if (!deck) throw new Error('未找到该牌组')
    db.prepare('DELETE FROM user_deck WHERE id = ?').run(deckId)
    if (deck.isDefault) {
      db.prepare(
        'UPDATE user_deck SET is_default = 1 WHERE id = (SELECT MIN(id) FROM user_deck)'
      ).run()
    }
  }).immediate()
}

export function setDefaultDeck(id: unknown): void {
  const deckId = validateDeckId(id)
  const db = getUserDatabase()
  db.transaction(() => {
    db.prepare('UPDATE user_deck SET is_default = 0 WHERE is_default = 1').run()
    const result = db.prepare('UPDATE user_deck SET is_default = 1 WHERE id = ?').run(deckId)
    if (result.changes === 0) throw new Error('未找到该牌组')
  })()
}

function readDeckRows(deckId: number): DeckCardRow[] {
  return getUserDatabase()
    .prepare(
      `SELECT collection_id AS collectionId, card_id AS id, snapshot, quantity
       FROM user_deck_card
       WHERE deck_id = ?
       ORDER BY rowid`
    )
    .all(deckId) as DeckCardRow[]
}

export function getDeckCards(id: unknown): DeckCard[] {
  const rows = readDeckRows(validateDeckId(id))

  const currentCards = getCardSummaries(rows.map(({ collectionId, id }) => ({ collectionId, id })))
  const cardsById = new Map(currentCards.map((card) => [`${card.collectionId}:${card.id}`, card]))

  return rows.map(({ collectionId, id, snapshot, quantity }) => {
    const card = cardsById.get(`${collectionId}:${id}`)
    const summary = card ?? (JSON.parse(snapshot) as CardSummary)
    return { ...summary, quantity, unavailable: !card }
  })
}

function parseSnapshot(snapshot: string): CardSummary {
  return JSON.parse(snapshot) as CardSummary
}

function readValidation(deckId: number): boolean {
  const row = getUserDatabase()
    .prepare('SELECT validate_limits AS validate FROM user_deck WHERE id = ?')
    .get(deckId) as { validate: number } | undefined
  return row ? Boolean(row.validate) : true
}

/**
 * 在牌组现有行的基础上，校验给 card 增加 delta 张是否违反规则。
 * 单张卡上限始终生效；总数与同名卡上限仅在 validate 为 true 时生效。
 */
function checkIncrease(
  rows: DeckCardRow[],
  card: Pick<CardSummary, 'name' | 'cardType' | 'energyTypeText'>,
  delta: number,
  validate: boolean,
  currentQuantity: number
): DeckMutationFailure | null {
  if (currentQuantity + delta > MAX_CARD_QUANTITY) return 'quantity-cap'
  if (!validate) return null
  const total = rows.reduce((sum, row) => sum + row.quantity, 0)
  if (total + delta > DECK_SIZE) return 'deck-full'
  if (!isBasicEnergy(card)) {
    const copies = rows.reduce(
      (sum, row) => (parseSnapshot(row.snapshot).name === card.name ? sum + row.quantity : sum),
      0
    )
    if (copies + delta > MAX_COPIES) return 'copy-limit'
  }
  return null
}

/** 必须在用户库事务内调用。成功返回 null，否则返回失败原因。 */
function addCardInTransaction(
  deckId: number,
  collectionId: number,
  cardId: number
): DeckMutationFailure | null {
  const [card] = getCardSummaries([{ collectionId, id: cardId }])
  if (!card) return 'not-found'

  const rows = readDeckRows(deckId)
  const current = rows.find((row) => row.collectionId === collectionId && row.id === cardId)
  const blocked = checkIncrease(rows, card, 1, readValidation(deckId), current?.quantity ?? 0)
  if (blocked) return blocked

  getUserDatabase()
    .prepare(
      `INSERT INTO user_deck_card (deck_id, collection_id, card_id, snapshot, quantity)
       VALUES (?, ?, ?, ?, 1)
       ON CONFLICT (deck_id, collection_id, card_id) DO UPDATE SET
         quantity = quantity + 1, snapshot = excluded.snapshot`
    )
    .run(deckId, collectionId, cardId, JSON.stringify({ ...card, imageUrl: null }))
  return null
}

export function addCardToDeck(
  rawDeckId: unknown,
  rawCollectionId: unknown,
  rawCardId: unknown
): DeckMutation {
  const deckId = validateDeckId(rawDeckId)
  const [collectionId, cardId] = validateCardKey(rawCollectionId, rawCardId)
  const db = getUserDatabase()

  const failure = db
    .transaction((): DeckMutationFailure | null => {
      const exists = db.prepare('SELECT 1 FROM user_deck WHERE id = ?').get(deckId)
      if (!exists) return 'not-found'
      return addCardInTransaction(deckId, collectionId, cardId)
    })
    .immediate()

  return failure ? { ok: false, reason: failure } : { ok: true, cards: getDeckCards(deckId) }
}

export function setDeckCardQuantity(
  rawDeckId: unknown,
  rawCollectionId: unknown,
  rawCardId: unknown,
  rawQuantity: unknown
): DeckMutation {
  const deckId = validateDeckId(rawDeckId)
  const [collectionId, cardId] = validateCardKey(rawCollectionId, rawCardId)
  if (
    typeof rawQuantity !== 'number' ||
    !Number.isSafeInteger(rawQuantity) ||
    rawQuantity < 0 ||
    rawQuantity > MAX_CARD_QUANTITY
  ) {
    throw new Error('无效的卡牌数量')
  }
  const quantity = rawQuantity
  const db = getUserDatabase()

  const failure = db
    .transaction((): DeckMutationFailure | null => {
      const rows = readDeckRows(deckId)
      const current = rows.find((row) => row.collectionId === collectionId && row.id === cardId)
      if (!current) return 'not-found'

      if (quantity === 0) {
        db.prepare(
          'DELETE FROM user_deck_card WHERE deck_id = ? AND collection_id = ? AND card_id = ?'
        ).run(deckId, collectionId, cardId)
        return null
      }

      const delta = quantity - current.quantity
      if (delta > 0) {
        const blocked = checkIncrease(
          rows,
          parseSnapshot(current.snapshot),
          delta,
          readValidation(deckId),
          current.quantity
        )
        if (blocked) return blocked
      }
      if (delta !== 0) {
        db.prepare(
          'UPDATE user_deck_card SET quantity = ? WHERE deck_id = ? AND collection_id = ? AND card_id = ?'
        ).run(quantity, deckId, collectionId, cardId)
      }
      return null
    })
    .immediate()

  return failure ? { ok: false, reason: failure } : { ok: true, cards: getDeckCards(deckId) }
}

/**
 * 添加到默认牌组（测试 Temp 页使用）。没有默认牌组时返回 null；
 * 违反规则时抛出错误，message 为 deck-full / copy-limit。
 */
export function addCardToDefaultDeck(collectionId: unknown, cardId: unknown): string | null {
  const [safeCollectionId, safeCardId] = validateCardKey(collectionId, cardId)
  const db = getUserDatabase()

  const result = db
    .transaction((): { name: string; failure: DeckMutationFailure | null } | null => {
      const deck = db.prepare('SELECT id, name FROM user_deck WHERE is_default = 1').get() as
        { id: number; name: string } | undefined
      if (!deck) return null
      return {
        name: deck.name,
        failure: addCardInTransaction(deck.id, safeCollectionId, safeCardId)
      }
    })
    .immediate()

  if (!result) return null
  if (result.failure === 'not-found') throw new Error('未找到该卡牌')
  if (result.failure) throw new Error(result.failure)
  return result.name
}

function validateCardKey(collectionId: unknown, cardId: unknown): [number, number] {
  if (
    typeof collectionId !== 'number' ||
    typeof cardId !== 'number' ||
    !Number.isSafeInteger(collectionId) ||
    !Number.isSafeInteger(cardId)
  ) {
    throw new Error('无效的卡牌编号')
  }
  return [collectionId, cardId]
}

function validateDeckId(id: unknown): number {
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) {
    throw new Error('无效的牌组编号')
  }
  return id
}
