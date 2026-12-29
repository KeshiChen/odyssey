import { dateText } from '../core/shared'
import type { TraitBearer, TraitSource } from '../core/types'
import { TRAITS, traitText } from '../systems/traits'
import './Traits.css'

const sources: Record<TraitSource, string> = {
  innate: '天生', experience: '历练', event: '个人事件', special: '特殊际遇',
  character_creation: '角色创建', inheritance: '家族传承',
}
const kinds = { positive: '正面', negative: '负面', mixed: '混合' }

export function Traits({ actor }: { actor: TraitBearer }) {
  if (!actor.traits?.length) return <p className="facility-meta">特质 · 暂无</p>
  const list = actor.traits.map(t => ({ ...t, def: TRAITS[t.id] }))
  return <details className="character-traits">
    <summary>特质 {list.map(({ id, def }) =>
      <span key={id} data-kind={def.creationCost === null ? 'special' : def.kind}>
        {def.kind === 'positive' ? '＋' : def.kind === 'negative' ? '−' : '±'}{def.name}
      </span>)}</summary>
    <dl>{list.map(({ id, def, source, hour }) =>
      <div key={id}>
        <dt>{def.name} <small>{kinds[def.kind]} · {sources[source]}{source !== 'innate' && ' · ' + dateText(hour)}</small></dt>
        <dd>{def.description}<br /><strong>{traitText(def)}</strong></dd>
      </div>)}</dl>
  </details>
}
