import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  CardFilterOptions,
  CardFilters,
  CardSummary,
  DictOption
} from '../../../shared/card-query'
import { CardResultPane } from './CardGrid'
import DeckFilterPanel from './DeckFilterPanel'
import Icon from './Icon'
import { attributeIcons } from '../assets/attributes'

const PAGE_SIZE = 48
const KEYWORD_DELAY_MS = 300
const EMPTY_FILTERS: CardFilters = {}
const PLAIN_KEYS = ['keyword', 'category', 'attribute']

const SEGMENTS: { code: string | undefined; label: string }[] = [
  { code: undefined, label: '全部' },
  { code: 'card:1', label: '宝可梦' },
  { code: 'card:2', label: '训练家' },
  { code: 'card:3', label: '能量' }
]

function segmentOf(category: string | undefined): string | undefined {
  if (!category) return undefined
  if (category === 'card:1') return 'card:1'
  if (category === 'card:2' || category.startsWith('trainer:')) return 'card:2'
  return 'card:3'
}

interface DeckCardLibraryProps {
  quantities: Map<string, number>
  onAddCard?: (card: CardSummary) => void
  canAdd?: (card: CardSummary) => boolean
}

export default function DeckCardLibrary({
  quantities,
  onAddCard,
  canAdd
}: DeckCardLibraryProps): React.JSX.Element {
  const [options, setOptions] = useState<CardFilterOptions | null>(null)
  const [pokemonOptions, setPokemonOptions] = useState<CardFilterOptions | null>(null)
  const [specialCards, setSpecialCards] = useState<DictOption[]>([])
  const [filters, setFilters] = useState<CardFilters>(EMPTY_FILTERS)
  const [keywordInput, setKeywordInput] = useState('')
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [items, setItems] = useState<CardSummary[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const requestIdRef = useRef(0)

  useEffect(() => {
    const api = window.api.cardDb
    Promise.all([
      api.getFilterOptions(),
      api.getFilterOptions('pokemon'),
      api.getFilterOptions('trainer')
    ])
      .then(([all, pokemon, trainer]) => {
        setOptions(all)
        setPokemonOptions(pokemon)
        const seen = new Set<string>()
        setSpecialCards(
          [...pokemon.specialCards, ...trainer.specialCards].filter(({ code }) =>
            seen.has(code) ? false : (seen.add(code), true)
          )
        )
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : '无法加载筛选条件'))
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFilters((current) => {
        const next = keywordInput.trim()
        if ((current.keyword ?? '') === next) return current
        const updated = { ...current }
        if (next) updated.keyword = next
        else delete updated.keyword
        return updated
      })
    }, KEYWORD_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [keywordInput])

  const loadPage = useCallback((nextFilters: CardFilters, offset: number): void => {
    const requestId = ++requestIdRef.current
    void (async () => {
      if (offset === 0) setLoading(true)
      else setLoadingMore(true)
      setError(null)
      try {
        const result = await window.api.cardDb.searchCards({
          filters: nextFilters,
          offset,
          limit: PAGE_SIZE
        })
        if (requestId !== requestIdRef.current) return
        setTotal(result.total)
        setItems((current) => (offset === 0 ? result.items : current.concat(result.items)))
      } catch (err) {
        if (requestId !== requestIdRef.current) return
        setError(err instanceof Error ? err.message : '查询卡牌失败')
        if (offset === 0) {
          setItems([])
          setTotal(0)
        }
      } finally {
        if (requestId === requestIdRef.current) {
          setLoading(false)
          setLoadingMore(false)
        }
      }
    })()
  }, [])

  useEffect(() => {
    loadPage(filters, 0)
  }, [filters, loadPage])

  const updateFilter = <K extends keyof CardFilters>(key: K, value: CardFilters[K]): void => {
    setFilters((current) => {
      const next = { ...current }
      if (value === undefined || value === '') delete next[key]
      else next[key] = value
      if (key === 'series' && next.collectionId != null && options && value) {
        const picked = options.collections.find((item) => item.id === next.collectionId)
        if (picked && picked.series !== value) delete next.collectionId
      }
      return next
    })
  }

  const handleReset = (): void => {
    setKeywordInput('')
    setFilters(EMPTY_FILTERS)
  }

  const gridItems = useMemo(
    () =>
      items.map((card) => {
        const quantity = quantities.get(`${card.collectionId}:${card.id}`)
        return quantity ? { ...card, quantity } : card
      }),
    [items, quantities]
  )

  const segment = segmentOf(filters.category)
  const advancedCount =
    Object.keys(filters).filter((key) => !PLAIN_KEYS.includes(key)).length +
    (filters.category && !filters.category.startsWith('card:') ? 1 : 0)
  const filterActive = Object.keys(filters).length > 0 || keywordInput.length > 0

  return (
    <div className="deck-library browse">
      <header className="browse__toolbar">
        <h1 className="sr-only">牌库</h1>
        <div className="browse__bar">
          <div className="browse__search">
            <Icon name="search" size={16} className="browse__search-icon" />
            <input
              type="search"
              aria-label="搜索卡牌"
              placeholder="名称 / 招式 / 特性 / 规则"
              value={keywordInput}
              onChange={(event) => setKeywordInput(event.target.value)}
            />
            {keywordInput && (
              <button
                className="browse__search-clear"
                type="button"
                title="清除搜索"
                aria-label="清除搜索"
                onClick={() => setKeywordInput('')}
              >
                <Icon name="close" size={13} />
              </button>
            )}
          </div>
          <div className="segmented" role="group" aria-label="类别">
            {SEGMENTS.map((item) => (
              <button
                key={item.label}
                type="button"
                aria-pressed={segment === item.code}
                onClick={() => updateFilter('category', item.code)}
              >
                {item.label}
              </button>
            ))}
          </div>
          <button
            className={`icon-button${showAdvanced ? ' icon-button--active' : ''}`}
            type="button"
            title="更多筛选"
            aria-label="更多筛选"
            aria-expanded={showAdvanced}
            aria-controls="deck-library-advanced"
            onClick={() => setShowAdvanced((current) => !current)}
          >
            <Icon name="filter" size={17} />
            {advancedCount > 0 && <span className="icon-button__badge">{advancedCount}</span>}
          </button>
          {filterActive && (
            <button
              className="icon-button"
              type="button"
              title="清除筛选"
              aria-label="清除筛选"
              onClick={handleReset}
            >
              <Icon name="reset" size={16} />
            </button>
          )}
          <span className="browse__count" title="匹配卡牌总数">
            {loading && items.length === 0 ? '—' : `${total.toLocaleString('zh-CN')} 张`}
          </span>
        </div>

        <div className="attr-row" role="group" aria-label="属性">
          {options?.attributes.map((item) => (
            <button
              key={item.code}
              type="button"
              className="attr-chip"
              title={item.label}
              aria-label={item.label}
              aria-pressed={filters.attribute === item.code}
              onClick={() =>
                updateFilter('attribute', filters.attribute === item.code ? undefined : item.code)
              }
            >
              {attributeIcons[item.code] ? (
                <img src={attributeIcons[item.code]} width={26} height={26} alt="" />
              ) : (
                item.label.slice(0, 1)
              )}
            </button>
          ))}
        </div>

        {showAdvanced && (
          <DeckFilterPanel
            options={options}
            pokemonOptions={pokemonOptions}
            specialCards={specialCards}
            filters={filters}
            onChange={updateFilter}
          />
        )}
      </header>

      <CardResultPane
        items={gridItems}
        onAddCard={onAddCard}
        canAdd={canAdd}
        loading={loading}
        loadingMore={loadingMore}
        error={error}
        hasMore={items.length < total}
        emptyIcon={filterActive ? 'search' : 'database'}
        emptyText={filterActive ? '没有符合条件的卡牌' : '暂无卡牌'}
        emptyAction={
          filterActive ? (
            <button className="button button--ghost" type="button" onClick={handleReset}>
              清除筛选
            </button>
          ) : undefined
        }
        onRetry={() => loadPage(filters, 0)}
        onLoadMore={() => loadPage(filters, items.length)}
      />
    </div>
  )
}
