import type { CardFilterOptions, CardFilters, DictOption } from '../../../shared/card-query'
import { DictSelect } from './CardBrowse'

interface DeckFilterPanelProps {
  options: CardFilterOptions | null
  pokemonOptions: CardFilterOptions | null
  specialCards: DictOption[]
  filters: CardFilters
  onChange: <K extends keyof CardFilters>(key: K, value: CardFilters[K]) => void
}

const MERGE_OPTIONS: DictOption[] = [
  { code: 'lowest', label: '只显示最低稀有度' },
  { code: 'highest', label: '只显示最高稀有度' }
]

export default function DeckFilterPanel({
  options,
  pokemonOptions,
  specialCards,
  filters,
  onChange
}: DeckFilterPanelProps): React.JSX.Element {
  const category = filters.category
  const isTrainer = category === 'card:2' || category?.startsWith('trainer:') === true
  const isEnergy = category === 'card:3' || category?.startsWith('energy:') === true
  const subPrefix = isTrainer ? 'trainer:' : isEnergy ? 'energy:' : null
  const subOptions = subPrefix
    ? options?.categories.filter(({ code }) => code.startsWith(subPrefix))
    : undefined
  const subValue = subPrefix && category?.startsWith(subPrefix) ? category : undefined
  const baseCategory = isTrainer ? 'card:2' : 'card:3'

  const collections: DictOption[] = (options?.collections ?? [])
    .filter((item) => !filters.series || item.series === filters.series)
    .map((item) => ({ code: String(item.id), label: item.name }))

  const toNumber = (value: string | undefined): number | undefined =>
    value == null ? undefined : Number(value)

  return (
    <div id="deck-library-advanced" className="browse__advanced">
      <DictSelect
        label="系列"
        value={filters.series}
        options={options?.series}
        onChange={(value) => onChange('series', value)}
      />
      <DictSelect
        label="卡包"
        value={filters.collectionId?.toString()}
        options={collections}
        onChange={(value) => onChange('collectionId', toNumber(value))}
      />
      <DictSelect
        label="稀有度"
        value={filters.rarity}
        options={options?.rarities}
        onChange={(value) => onChange('rarity', value)}
      />
      <DictSelect
        label="规则标记"
        value={filters.regulationMark}
        options={options?.regulationMarks}
        onChange={(value) => onChange('regulationMark', value)}
      />
      <DictSelect
        label={isEnergy ? '能量类型' : '训练家类型'}
        value={subValue}
        options={subOptions}
        onChange={(value) => onChange('category', value ?? baseCategory)}
      />
      <DictSelect
        label="进化"
        value={filters.evolution}
        options={options?.evolutions}
        onChange={(value) => onChange('evolution', value)}
      />
      <DictSelect
        label="种类"
        value={filters.pokemonType}
        options={options?.pokemonTypes}
        onChange={(value) => onChange('pokemonType', value)}
      />
      <DictSelect
        label="弱点"
        value={filters.weaknessType}
        options={options?.weaknessTypes}
        onChange={(value) => onChange('weaknessType', value)}
      />
      <DictSelect
        label="抵抗力"
        value={filters.resistanceType}
        options={options?.resistanceTypes}
        onChange={(value) => onChange('resistanceType', value)}
      />
      <DictSelect
        label="HP"
        value={filters.hp?.toString()}
        options={pokemonOptions?.hpValues}
        onChange={(value) => onChange('hp', toNumber(value))}
      />
      <DictSelect
        label="撤退费用"
        value={filters.retreatCost?.toString()}
        options={pokemonOptions?.retreatCosts}
        onChange={(value) => onChange('retreatCost', toNumber(value))}
      />
      <DictSelect
        label="特殊分类"
        value={filters.specialCard}
        options={specialCards}
        onChange={(value) => onChange('specialCard', value)}
      />
      <DictSelect
        label="合并相同卡牌"
        value={filters.merge}
        options={MERGE_OPTIONS}
        onChange={(value) =>
          onChange('merge', value === 'lowest' || value === 'highest' ? value : undefined)
        }
      />
    </div>
  )
}
