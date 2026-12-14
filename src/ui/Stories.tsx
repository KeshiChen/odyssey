import { useEffect, useId, useRef, useState } from 'react'
import { BookOpen, ChevronRight, Clock3, Compass, Crown, Flame, HeartHandshake, MapPin, Sparkles, X } from 'lucide-react'
import { worldNode } from '../world/access'
import { deadlineConflicts, durationText } from '../core/shared'
import type { Dispatch, GameState, ID } from '../core/types'
import { storyEvents, storyTrails, type StoryChoice, type StoryEvent } from '../systems/stories'
import './stories.css'

const ICONS = { mentor: BookOpen, spirit: Sparkles, royal: Crown, underground: Flame, friendship: HeartHandshake }

function StoryDialog({ event, state, send, close }: {
  event: StoryEvent; state: GameState; send: Dispatch; close: () => void
}) {
  const [pending, setPending] = useState<StoryChoice>()
  const [error, setError] = useState<string>()
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  const Icon = ICONS[event.story]
  const conflicts = pending?.hours ? deadlineConflicts(state, pending.hours) : []
  useEffect(() => { dialog.current?.showModal() }, [])

  function commit(choice: StoryChoice) {
    const result = send({ type: 'STORY_CHOICE', id: event.id, choice: choice.id })
    if (result.ok) close()
    else setError(result.error ?? '现在无法做出这个选择。')
  }

  function select(choice: StoryChoice) {
    if (choice.confirm || (choice.hours && deadlineConflicts(state, choice.hours).length)) setPending(choice)
    else commit(choice)
  }

  return <dialog ref={dialog} className="game-dialog story-dialog" aria-labelledby={titleId} aria-describedby={descriptionId}
    onCancel={event => { event.preventDefault(); close() }}
    onClick={event => { if (event.target === event.currentTarget) close() }}>
    <div className="dialog-card">
      <header className="dialog-heading">
        <h2 id={titleId}><Icon size={20} /> {event.title}</h2>
        <button className="icon-button" onClick={close} aria-label="关闭人生事件"><X size={19} /></button>
      </header>
      <div className="story-dialog-body">
        <p id={descriptionId}>{event.text}</p>
        {pending ? <div className="story-confirm">
          <strong>{pending.label}</strong>
          {pending.confirm && <p>{pending.confirm}</p>}
          {pending.hours && <p>耗时 {durationText(pending.hours)}。</p>}
          {conflicts.length > 0 && <p className="warm">此行动会使「{conflicts.map(quest => quest.title).join('」、「')}」超过期限。</p>}
          <div className="card-actions">
            <button className="primary" onClick={() => commit(pending)}>确认选择</button>
            <button className="secondary" onClick={() => { setPending(undefined); setError(undefined) }}>返回</button>
          </div>
        </div> : <div className="story-options">
          {event.choices.map(choice => <button className="secondary" key={choice.id} onClick={() => select(choice)}>
            {choice.label}
            {choice.hours && <span><Clock3 aria-hidden="true" size={14} /> {durationText(choice.hours)}</span>}
          </button>)}
          <button className="text-button" onClick={close}>稍后再来</button>
        </div>}
        {error && <p className="danger" role="alert">{error}</p>}
      </div>
    </div>
  </dialog>
}

export function Stories({ state, send, scope = 'all' }: { state: GameState; send: Dispatch; scope?: 'all' | 'town' | 'temple' }) {
  const [opened, setOpened] = useState<{ id: ID; nodeId: ID }>()
  const events = storyEvents(state).filter(event => scope === 'all' || (event.story === 'spirit') === (scope === 'temple'))
  const selected = opened?.nodeId === state.location.nodeId ? events.find(event => event.id === opened.id) : undefined
  if (!events.length) return null
  return <section className="story-panel journal-card" aria-label="此地的人生事件">
    <header className="panel-heading"><h2><Compass size={19} /> {scope === 'temple' ? '神殿巡礼' : '人生事件'}</h2></header>
    <ul className="story-list">
      {events.map(event => {
        const Icon = ICONS[event.story]
        return <li key={event.id}>
          <button className="story-event" onClick={() => setOpened({ id: event.id, nodeId: state.location.nodeId })}>
            <Icon size={19} aria-hidden="true" /><span>{event.title}</span><ChevronRight size={17} aria-hidden="true" />
          </button>
        </li>
      })}
    </ul>
    {selected && <StoryDialog key={selected.id} event={selected} state={state} send={send} close={() => setOpened(undefined)} />}
  </section>
}

export function StoryJournal({ state, onLocate }: { state: GameState; onLocate?: (nodeId: ID) => void }) {
  const trails = storyTrails(state)
  if (!trails.length) return null
  return <section className="story-panel journal-card" aria-label="人生线索">
    <header className="panel-heading"><h2><BookOpen size={19} /> 人生线索</h2></header>
    <ul className="story-list">
      {trails.map(trail => {
        const nodeId = trail.nodeId
        const place = nodeId && worldNode(state, nodeId)
        const Icon = ICONS[trail.story]
        return <li className="story-trail" key={trail.id}>
          <Icon size={20} aria-hidden="true" />
          <div>
            <h3>{trail.title}</h3>
            {trail.progress && <small>{trail.progress}</small>}
            <p>{trail.text}</p>
          </div>
          {place && nodeId && onLocate && <button className="text-button story-locate" onClick={() => onLocate(nodeId)} aria-label={`在地图上定位${place.name}`}><MapPin size={15} /> {place.name}</button>}
        </li>
      })}
    </ul>
  </section>
}
