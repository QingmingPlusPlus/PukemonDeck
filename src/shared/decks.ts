import type { CardSummary } from './card-query'

export const MAX_DECK_NAME_LENGTH = 80
/** 牌组总张数上限 */
export const DECK_SIZE = 60
/** 同名卡牌（基础能量除外）在一个牌组内的合计上限 */
export const MAX_COPIES = 4

export interface DeckSummary {
  id: number
  name: string
  isDefault: boolean
  cardCount: number
}

export interface DeckCard extends CardSummary {
  quantity: number
  unavailable: boolean
}

/** 基础能量不受同名 4 张的限制。 */
export function isBasicEnergy(card: Pick<CardSummary, 'cardType' | 'energyTypeText'>): boolean {
  return card.cardType === '3' && card.energyTypeText === '基本能量'
}

export type DeckMutationFailure = 'deck-full' | 'copy-limit' | 'not-found'

export type DeckMutation =
  { ok: true; cards: DeckCard[] } | { ok: false; reason: DeckMutationFailure }

export interface DeckApi {
  list: () => Promise<DeckSummary[]>
  create: (name: string) => Promise<DeckSummary>
  setDefault: (deckId: number) => Promise<void>
  getCards: (deckId: number) => Promise<DeckCard[]>
  addCard: (collectionId: number, cardId: number) => Promise<string | null>
  rename: (deckId: number, name: string) => Promise<DeckSummary>
  remove: (deckId: number) => Promise<void>
  addToDeck: (deckId: number, collectionId: number, cardId: number) => Promise<DeckMutation>
  /** quantity 为 0 表示移除该卡牌。 */
  setQuantity: (
    deckId: number,
    collectionId: number,
    cardId: number,
    quantity: number
  ) => Promise<DeckMutation>
}
