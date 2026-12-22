import type { Actor, GameState } from '../core/types'
import { activeBounty } from '../systems/bounties'
import './NpcInteractions.css'

export function npcNameText(name: string, wanted?: boolean) {
  return wanted ? `${name}（通缉）` : name
}

// Historical reports always provide their own wanted flag.
export function NpcName({ name, wanted }: { name: string; wanted?: boolean }) {
  return wanted
    ? <span className="npc-wanted">{name}<span className="npc-wanted-tag">通缉</span></span>
    : <>{name}</>
}

export function CurrentName({ state, actor }: { state: GameState; actor: Pick<Actor, 'name' | 'id'> }) {
  return <NpcName name={actor.name} wanted={Boolean(activeBounty(state, actor.id))} />
}
