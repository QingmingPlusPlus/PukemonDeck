import { useCallback, useEffect, useMemo, useState } from 'react'
import type { CardSummary } from '../../../shared/card-query'
import {
  DECK_SIZE,
  MAX_CARD_QUANTITY,
  MAX_COPIES,
  isBasicEnergy,
  type DeckCard,
  type DeckMutation,
  type DeckMutationFailure,
  type DeckSummary
} from '../../../shared/decks'
import DeckCardLibrary from './DeckCardLibrary'
import DeckPanel from './DeckPanel'

const FAILURE_TEXT: Record<DeckMutationFailure, string> = {
  'deck-full': `牌组已满 ${DECK_SIZE} 张`,
  'copy-limit': `同名卡最多 ${MAX_COPIES} 张`,
  'quantity-cap': `单张卡最多 ${MAX_CARD_QUANTITY} 张`,
  'not-found': '未找到该卡牌'
}

function countCards(cards: DeckCard[]): number {
  return cards.reduce((sum, card) => sum + card.quantity, 0)
}

export default function DeckBuilder(): React.JSX.Element {
  const [decks, setDecks] = useState<DeckSummary[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [openId, setOpenId] = useState<number | null>(null)
  const [cards, setCards] = useState<DeckCard[] | null>(null)
  const [cardsError, setCardsError] = useState(false)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    window.api.decks.list().then(
      (items) => {
        if (active) setDecks(items)
      },
      () => {
        if (active) setLoadError(true)
      }
    )
    return () => {
      active = false
    }
  }, [attempt])

  useEffect(() => {
    if (openId === null) return
    let active = true
    window.api.decks.getCards(openId).then(
      (items) => {
        if (active) setCards(items)
      },
      () => {
        if (active) setCardsError(true)
      }
    )
    return () => {
      active = false
    }
  }, [openId, attempt])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 3500)
    return () => window.clearTimeout(timer)
  }, [notice])

  const openDeck = decks?.find((deck) => deck.id === openId) ?? null

  const { total, copies, quantities } = useMemo(() => {
    const copyMap = new Map<string, number>()
    const quantityMap = new Map<string, number>()
    let sum = 0
    for (const card of cards ?? []) {
      sum += card.quantity
      copyMap.set(card.name, (copyMap.get(card.name) ?? 0) + card.quantity)
      quantityMap.set(`${card.collectionId}:${card.id}`, card.quantity)
    }
    return { total: sum, copies: copyMap, quantities: quantityMap }
  }, [cards])

  const validate = openDeck?.validate ?? true

  const canAdd = useCallback(
    (card: CardSummary): boolean => {
      const quantity = quantities.get(`${card.collectionId}:${card.id}`) ?? 0
      if (quantity >= MAX_CARD_QUANTITY) return false
      if (!validate) return true
      return total < DECK_SIZE && (isBasicEnergy(card) || (copies.get(card.name) ?? 0) < MAX_COPIES)
    },
    [validate, total, copies, quantities]
  )

  const open = (id: number): void => {
    setCards(null)
    setCardsError(false)
    setOpenId(id)
  }

  const apply = (deckId: number, result: DeckMutation): void => {
    if (!result.ok) {
      setNotice(FAILURE_TEXT[result.reason])
      return
    }
    setCards(result.cards)
    const count = countCards(result.cards)
    setDecks(
      (current) =>
        current?.map((deck) => (deck.id === deckId ? { ...deck, cardCount: count } : deck)) ?? null
    )
  }

  const addCard = (card: CardSummary): void => {
    if (openId === null) return
    const deckId = openId
    window.api.decks.addToDeck(deckId, card.collectionId, card.id).then(
      (result) => apply(deckId, result),
      () => setNotice('添加卡牌失败')
    )
  }

  const setQuantity = (card: DeckCard, quantity: number): void => {
    if (openId === null || busy) return
    const deckId = openId
    setBusy(true)
    window.api.decks
      .setQuantity(deckId, card.collectionId, card.id, quantity)
      .then(
        (result) => apply(deckId, result),
        () => setNotice('修改数量失败')
      )
      .finally(() => setBusy(false))
  }

  const create = async (name: string): Promise<boolean> => {
    setBusy(true)
    try {
      const created = await window.api.decks.create(name)
      setDecks((current) => [...(current ?? []), created])
      open(created.id)
      return true
    } catch {
      setNotice('创建牌组失败')
      return false
    } finally {
      setBusy(false)
    }
  }

  const rename = async (name: string): Promise<void> => {
    if (openId === null) return
    setBusy(true)
    try {
      const updated = await window.api.decks.rename(openId, name)
      setDecks(
        (current) =>
          current?.map((deck) =>
            deck.id === updated.id ? { ...deck, name: updated.name } : deck
          ) ?? null
      )
    } catch {
      setNotice('重命名失败')
    } finally {
      setBusy(false)
    }
  }

  const remove = async (): Promise<void> => {
    if (openId === null) return
    setBusy(true)
    try {
      await window.api.decks.remove(openId)
      setDecks(await window.api.decks.list())
      setOpenId(null)
      setCards(null)
    } catch {
      setNotice('删除牌组失败')
    } finally {
      setBusy(false)
    }
  }

  const setDefault = async (): Promise<void> => {
    if (openId === null) return
    setBusy(true)
    try {
      await window.api.decks.setDefault(openId)
      setDecks(
        (current) => current?.map((deck) => ({ ...deck, isDefault: deck.id === openId })) ?? null
      )
    } catch {
      setNotice('设置默认牌组失败')
    } finally {
      setBusy(false)
    }
  }

  const setValidation = async (next: boolean): Promise<void> => {
    if (openId === null) return
    setBusy(true)
    try {
      const updated = await window.api.decks.setValidation(openId, next)
      setDecks(
        (current) =>
          current?.map((deck) =>
            deck.id === updated.id ? { ...deck, validate: updated.validate } : deck
          ) ?? null
      )
    } catch {
      setNotice('切换数量校验失败')
    } finally {
      setBusy(false)
    }
  }

  const canEdit = openDeck !== null && cards !== null

  return (
    <div className="deck-builder">
      <DeckCardLibrary
        quantities={quantities}
        onAddCard={canEdit ? addCard : undefined}
        canAdd={canEdit ? canAdd : undefined}
      />
      <DeckPanel
        decks={decks}
        loadError={loadError}
        openDeck={openDeck}
        cards={cards}
        cardsError={cardsError}
        busy={busy}
        notice={notice}
        onOpen={open}
        onClose={() => {
          setOpenId(null)
          setCards(null)
        }}
        onCreate={create}
        onRename={rename}
        onDelete={() => void remove()}
        onSetDefault={() => void setDefault()}
        onToggleValidation={() => void setValidation(!validate)}
        onQuantity={setQuantity}
        onRetry={() => {
          setLoadError(false)
          setCardsError(false)
          setAttempt((current) => current + 1)
        }}
      />
    </div>
  )
}
