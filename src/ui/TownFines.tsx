import { useState } from 'react'
import { ShieldAlert } from 'lucide-react'
import { detentionHours } from '../core/game'
import { dateText, durationText, REGION_NAME } from '../core/shared'
import type { Dispatch, GameState, TownFine } from '../core/types'
import { worldNode } from '../world/access'
import './TownFines.css'

interface Props { state: GameState; send: Dispatch }

function FineAccount({ state, send, fine }: Props & { fine: TownFine }) {
  const [amount, setAmount] = useState('')
  const partial = Number(amount)
  const { outstanding, townId, incidents } = fine
  const town = worldNode(state, townId)
  const authority = (id: string) => state.politics?.countries[id]?.name ?? REGION_NAME[town.region]
  const pay = (gold: number) => {
    if (send({ type: 'PAY_TOWN_FINE', townId, amount: gold }).ok) setAmount('')
  }
  const latest = incidents[incidents.length - 1]
  const canPayPart = /^\d+$/.test(amount) && Number.isSafeInteger(partial) && partial > 0 && partial < outstanding && partial <= state.gold

  return <article className="fine-account">
    <div className="card-actions">
      <h3>{town.name} · <span className="warm">{outstanding} G</span></h3>
      <span className={fine.enforced ? 'danger' : 'safe'}>{fine.enforced ? '卫兵持续拦截' : '未启动拦截'}</span>
    </div>
    <details>
      <summary>袭击{state.npcs[latest.targetId].name} · {authority(latest.jurisdictionId)} · 共 {incidents.length} 笔</summary>
      <ul>{incidents.map(incident => <li key={incident.historyIndex}>
        {dateText(incident.hour, true)} · {authority(incident.jurisdictionId)} · 袭击{state.npcs[incident.targetId].name}
        <br />罚款 {incident.amount} G，已缴 {incident.paid} G
      </li>)}</ul>
    </details>
    <div className="card-actions">
      <button type="button" className="primary" disabled={state.gold < outstanding}
        onClick={() => pay(outstanding)}>缴清重罪罚款 · {outstanding} G</button>
      {outstanding > 1 && <div className="card-actions">
        <label className="field">
          <input aria-label={town.name + '部分缴纳金额'} type="text" inputMode="numeric" placeholder="金额（G）"
            value={amount} onChange={event => setAmount(event.target.value)} />
        </label>
        <button type="button" className="secondary" disabled={!canPayPart} onClick={() => pay(partial)}>部分缴纳</button>
      </div>}
    </div>
    {state.gold < outstanding && <small>还差 {outstanding - state.gold} G 才能缴清。</small>}
  </article>
}

export function TownFines({ state, send }: Props) {
  const guard = state.guard?.awaitingDecision ? state.guard : undefined
  const dues = Object.values(state.townFines ?? {}).filter(fine => fine.outstanding && (!guard || guard.to === fine.townId))
  if (!dues.length) return null
  return <section className="town-fines world-panel" aria-label="重罪罚款">
    <header className="panel-heading">
      <h2><ShieldAlert size={18} />重罪罚款</h2><span>主角金币 · {state.gold} G</span>
    </header>
    <p>{guard ? `${guard.count} 名卫兵已在城门列阵。缴清本城罚款可避免交战。` : '可在任意城镇代缴。'}
      已启动的拦截会持续到欠款结清，部分缴纳、拘押和战斗均不能解除。
      {guard && !guard.townOnly && '你还须另行处理辖区通缉。'}</p>
    {dues.map(fine => <FineAccount key={fine.townId} state={state} send={send} fine={fine} />)}
    {guard && <footer className="card-actions">
      <button className="secondary" onClick={() => send({ type: 'RETREAT_TRAVEL' })}>
        原路折返{guard.from && worldNode(state, guard.from).name} · {durationText(guard.hours)}
      </button>
      <button className="secondary" onClick={() => send({ type: 'GUARD_DETENTION' })}>
        接受拘押 · {durationText(detentionHours(state))}
      </button>
      <button className="secondary" onClick={() => send({ type: 'GUARD_BATTLE' })}>迎战卫兵</button>
    </footer>}
  </section>
}
