import { useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from 'react'
import {
  DECK_SIZE,
  MAX_CARD_QUANTITY,
  MAX_COPIES,
  MAX_DECK_NAME_LENGTH,
  isBasicEnergy,
  type DeckCard,
  type DeckSummary
} from '../../../shared/decks'
import CardImage from './CardImage'
import Icon from './Icon'

const GROUPS = [
  { type: '1', label: '宝可梦' },
  { type: '2', label: '训练家' },
  { type: '3', label: '能量' }
]

interface DeckPanelProps {
  decks: DeckSummary[] | null
  loadError: boolean
  openDeck: DeckSummary | null
  cards: DeckCard[] | null
  cardsError: boolean
  busy: boolean
  notice: string | null
  onOpen: (id: number) => void
  onClose: () => void
  onCreate: (name: string) => Promise<boolean>
  onRename: (name: string) => Promise<void>
  onDelete: () => void
  onSetDefault: () => void
  onToggleValidation: () => void
  onQuantity: (card: DeckCard, quantity: number) => void
  onRetry: () => void
}

export default function DeckPanel(props: DeckPanelProps): React.JSX.Element {
  const { decks, loadError, openDeck, cards, cardsError, busy, notice } = props
  const [newName, setNewName] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    if (!confirming) return
    const timer = window.setTimeout(() => setConfirming(false), 3000)
    return () => window.clearTimeout(timer)
  }, [confirming])

  const total = useMemo(() => (cards ?? []).reduce((sum, card) => sum + card.quantity, 0), [cards])
  const copies = useMemo(() => {
    const map = new Map<string, number>()
    for (const card of cards ?? []) map.set(card.name, (map.get(card.name) ?? 0) + card.quantity)
    return map
  }, [cards])
  const groups = useMemo(
    () =>
      GROUPS.map((group) => ({
        ...group,
        items: (cards ?? [])
          .filter((card) => card.cardType === group.type)
          .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
      })).filter((group) => group.items.length > 0),
    [cards]
  )

  const validate = openDeck?.validate ?? true
  const overTotal = validate && total > DECK_SIZE
  const isOverCopies = (card: DeckCard): boolean =>
    validate && !isBasicEnergy(card) && (copies.get(card.name) ?? 0) > MAX_COPIES
  const canIncrease = (card: DeckCard): boolean =>
    card.quantity < MAX_CARD_QUANTITY &&
    (!validate ||
      (total < DECK_SIZE && (isBasicEnergy(card) || (copies.get(card.name) ?? 0) < MAX_COPIES)))

  const submitCreate = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    const name = newName?.trim()
    if (!name || busy) return
    if (await props.onCreate(name)) setNewName(null)
  }

  const submitRename = async (): Promise<void> => {
    const name = renaming?.trim()
    setRenaming(null)
    if (name && name !== openDeck?.name) await props.onRename(name)
  }

  const onRenameKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') void submitRename()
    if (event.key === 'Escape') setRenaming(null)
  }

  const onCreateKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Escape') setNewName(null)
  }

  return (
    <aside className="deck-panel" aria-label="牌组">
      {openDeck ? (
        <>
          <header className="deck-panel__head">
            <button
              className="icon-button"
              type="button"
              title="返回牌组列表"
              aria-label="返回牌组列表"
              onClick={() => {
                setRenaming(null)
                setConfirming(false)
                props.onClose()
              }}
            >
              <Icon name="arrow-left" size={16} />
            </button>
            {renaming === null ? (
              <button
                className="deck-panel__title"
                type="button"
                title="重命名"
                onClick={() => setRenaming(openDeck.name)}
              >
                <span className="decks__name">{openDeck.name}</span>
                <Icon name="edit" size={13} />
              </button>
            ) : (
              <input
                className="deck-panel__rename"
                aria-label="牌组名称"
                maxLength={MAX_DECK_NAME_LENGTH}
                value={renaming}
                autoFocus
                onChange={(event) => setRenaming(event.target.value)}
                onKeyDown={onRenameKey}
                onBlur={() => setRenaming(null)}
              />
            )}
            <span
              className={`deck-panel__count${overTotal ? ' deck-panel__count--over' : validate && total >= DECK_SIZE ? ' deck-panel__count--full' : ''}`}
            >
              {total}/{DECK_SIZE}
            </span>
            {!openDeck.isDefault && (
              <button
                className="icon-button"
                type="button"
                title="设为默认"
                aria-label="设为默认"
                disabled={busy}
                onClick={props.onSetDefault}
              >
                <Icon name="star" size={16} />
              </button>
            )}
            {confirming ? (
              <button
                className="deck-panel__confirm"
                type="button"
                disabled={busy}
                onClick={() => {
                  setConfirming(false)
                  props.onDelete()
                }}
              >
                确认删除
              </button>
            ) : (
              <button
                className="icon-button"
                type="button"
                title="删除牌组"
                aria-label="删除牌组"
                disabled={busy}
                onClick={() => setConfirming(true)}
              >
                <Icon name="trash" size={16} />
              </button>
            )}
          </header>
          <div className="deck-panel__bar" aria-hidden="true">
            <span style={{ width: `${Math.min(100, (total / DECK_SIZE) * 100)}%` }} />
          </div>
          <div className="deck-panel__body">
            {cardsError ? (
              <div className="browse__error" role="alert">
                <Icon name="alert" size={22} />
                <button className="button button--ghost" type="button" onClick={props.onRetry}>
                  重试
                </button>
              </div>
            ) : !cards ? (
              <div className="browse__empty">
                <span className="spinner" role="status" aria-label="正在加载牌组" />
              </div>
            ) : groups.length === 0 ? (
              <div className="browse__empty">
                <Icon name="deck" size={28} />
              </div>
            ) : (
              groups.map((group) => (
                <section key={group.type} className="deck-group">
                  <h2>
                    {group.label}
                    <span>{group.items.reduce((sum, card) => sum + card.quantity, 0)}</span>
                  </h2>
                  <ul>
                    {group.items.map((card) => (
                      <li
                        key={`${card.collectionId}-${card.id}`}
                        className={`deck-row${card.unavailable ? ' deck-row--missing' : ''}`}
                      >
                        <div className="deck-row__thumb">
                          <CardImage
                            src={card.imageUrl}
                            alt={card.name}
                            className="deck-row__image"
                            fallback={<Icon name="image" size={14} />}
                          />
                        </div>
                        <div className="deck-row__text">
                          <span
                            className={`deck-row__name${isOverCopies(card) ? ' deck-panel__over' : ''}`}
                            title={card.name}
                          >
                            {card.name}
                          </span>
                          <span className="deck-row__meta">
                            {card.collectionName} · {card.collectionNumber}
                          </span>
                        </div>
                        <div className="deck-row__qty">
                          <button
                            className="icon-button icon-button--sm"
                            type="button"
                            title="减少"
                            aria-label={`减少${card.name}`}
                            disabled={busy}
                            onClick={() => props.onQuantity(card, card.quantity - 1)}
                          >
                            <Icon name="minus" size={13} />
                          </button>
                          <span className={isOverCopies(card) ? 'deck-panel__over' : undefined}>
                            {card.quantity}
                          </span>
                          <button
                            className="icon-button icon-button--sm"
                            type="button"
                            title={canIncrease(card) ? '增加' : '已达上限'}
                            aria-label={`增加${card.name}`}
                            disabled={busy || !canIncrease(card)}
                            onClick={() => props.onQuantity(card, card.quantity + 1)}
                          >
                            <Icon name="plus" size={13} />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              ))
            )}
          </div>
        </>
      ) : (
        <div className="deck-panel__body">
          {loadError ? (
            <div className="browse__error" role="alert">
              <Icon name="alert" size={22} />
              <button className="button button--ghost" type="button" onClick={props.onRetry}>
                重试
              </button>
            </div>
          ) : !decks ? (
            <div className="browse__empty">
              <span className="spinner" role="status" aria-label="正在加载牌组" />
            </div>
          ) : decks.length === 0 ? (
            <div className="browse__empty">
              <Icon name="deck" size={28} />
            </div>
          ) : (
            <ul className="decks__list">
              {decks.map((deck) => (
                <li key={deck.id}>
                  <button
                    className="decks__option"
                    type="button"
                    disabled={busy}
                    onClick={() => props.onOpen(deck.id)}
                  >
                    <Icon name="deck" />
                    <span className="decks__name" title={deck.name}>
                      {deck.name}
                    </span>
                    {deck.isDefault && <span className="chip chip--accent">默认</span>}
                    <span
                      className={`deck-panel__count${deck.validate && deck.cardCount > DECK_SIZE ? ' deck-panel__count--over' : ''}`}
                    >
                      {deck.cardCount}/{DECK_SIZE}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <footer className="deck-panel__footer">
        {notice && (
          <p className="deck-panel__notice" role="status">
            <Icon name="alert" size={14} />
            {notice}
          </p>
        )}
        {newName === null ? (
          <div className="deck-panel__actions">
            <button
              className="button button--primary"
              type="button"
              disabled={!decks || busy}
              onClick={() => setNewName('')}
            >
              <Icon name="plus" />
              新建牌组
            </button>
            {openDeck && (
              <button
                className={`icon-button${openDeck.validate ? ' icon-button--active' : ''}`}
                type="button"
                title={openDeck.validate ? '数量校验：开' : '数量校验：关'}
                aria-label="数量校验"
                aria-pressed={openDeck.validate}
                disabled={busy}
                onClick={props.onToggleValidation}
              >
                <Icon name={openDeck.validate ? 'shield' : 'shield-off'} size={17} />
              </button>
            )}
          </div>
        ) : (
          <form className="deck-panel__form" onSubmit={(event) => void submitCreate(event)}>
            <input
              type="text"
              aria-label="牌组名称"
              placeholder="牌组名称"
              maxLength={MAX_DECK_NAME_LENGTH}
              value={newName}
              autoFocus
              disabled={busy}
              onChange={(event) => setNewName(event.target.value)}
              onKeyDown={onCreateKey}
            />
            <button className="button button--primary" disabled={busy || !newName.trim()}>
              创建
            </button>
          </form>
        )}
      </footer>
    </aside>
  )
}
