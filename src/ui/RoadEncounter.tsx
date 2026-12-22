import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Footprints, Swords } from 'lucide-react'
import { ENEMIES } from '../content/catalog'
import { durationText } from '../core/shared'
import type { Dispatch, GameState } from '../core/types'
import { snapshot, TRAVEL_PURPOSE_LABELS } from '../systems/npc-intelligence'
import { isRoadContact } from '../systems/road-encounters'
import { worldNode } from '../world/access'
import { ConfirmDialog, Persona, type Confirmation } from './Facilities'
import { CurrentName } from './NpcName'

export function RoadEncounter({ state, send }: { state: GameState; send: Dispatch }) {
  const [prompt, confirm] = useState<Confirmation | null>(null)
  const panel = useRef<HTMLElement>(null)
  const trip = state.travel!
  const meeting = trip.meeting!
  const { npcId, kind } = meeting
  const npc = state.npcs[npcId]
  const remaining = trip.segments[trip.edgeIndex].hours - meeting.playerElapsed
  const present = kind !== 'resolved' && isRoadContact(state, npcId, kind)
  const intel = present && snapshot(state, npc, 'encounter')
  const incident = present && kind === 'incident' && npc.activity?.road?.incident
  const act = (action: 'assist' | 'observe' | 'leave') => send({ type: 'ROAD_INTERVENTION', npcId, action })

  useEffect(() => {
    // A previous action may have left a narrow screen scrolled below the card.
    const element = panel.current
    if (!element) return
    element.focus({ preventScroll: true })
    const bounds = element.getBoundingClientRect()
    if (bounds.top < 0 || bounds.top > window.innerHeight / 2) element.scrollIntoView({ block: 'start' })
  }, [meeting.id, kind])

  return <section className="journey-card facility-panel road-meeting" ref={panel} tabIndex={-1} aria-label="旅途偶遇">
    <div className="card-kicker"><Footprints size={16} /> {worldNode(state, meeting.from).name} → {worldNode(state, meeting.to).name} · 还需 {durationText(remaining)}</div>
    <h2>旅途偶遇</h2>
    {incident && <p className="danger">前方有人呼救！<CurrentName state={state} actor={npc} />正遭到{incident.enemies.map(id => ENEMIES[id].name).join('、')}的袭击。</p>}
    {intel ? <Persona npc={npc} state={state} send={send} confirm={confirm}
      allowRecruit={!incident} allowGift={!incident} readOnly={!!incident}
      journey={<div className="road-destination">
        <span>{incident ? '遇袭中' : '旅行中'} · {intel.wanted ? '通缉中' : '未被通缉'}</span>
        {intel.purpose && <span>旅行目的 · {TRAVEL_PURPOSE_LABELS[intel.purpose]}</span>}
        {intel.destinationId && <span>目的地 · {worldNode(state, intel.destinationId).name}</span>}
      </div>} />
      : <p role="status">{meeting.summary ?? '旅人已离开。'}</p>}
    {incident ? <>
      <p>出手相助时，旅人会临时参战。袖手旁观可查看结果，离开此地则继续赶路。</p>
      <button type="button" className="primary wide" onClick={() => act('assist')}><Swords size={16} /> 出手相助</button>
      <div className="road-choices">
        <button type="button" className="secondary" onClick={() => act('observe')}>袖手旁观</button>
        <button type="button" className="secondary" onClick={() => act('leave')}>离开此地</button>
      </div>
    </> : <button type="button" className="primary wide" onClick={() => send({ type: 'CONTINUE_TRAVEL' })}>
      继续旅行 <ArrowRight size={16} />
    </button>}
    {prompt && <ConfirmDialog prompt={prompt} close={() => confirm(null)} />}
  </section>
}
