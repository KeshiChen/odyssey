import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { dispatch, newGame } from '../src/core/game'
import { town } from '../src/core/shared'
import type { Command, GameState } from '../src/core/types'
import { NpcActions } from '../src/ui/NpcInteractions'

const wanted = 'w-town-12-person-2'
const civilian = 'w-town-12-person-1'
const destination = 'w-town-52'

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw Error(result.error)
  return result.state
}

// 浅芦村出发，渡杉道镇招满同伴，途经隐木镇停留，目的地仍是老枝镇。
function stopover() {
  let state = newGame({ worldMode: 'random', worldSize: 'large', seed: 12, name: '洛岚', origin: 'warrior' })
  for (const npcId of ['w-town-1-person-2', 'w-town-1-person-3']) state = play(state, { type: 'RECRUIT', npcId })
  state = play(state, { type: 'TRAVEL_TO', nodeId: destination })
  state = play(state, { type: 'RECRUIT', npcId: 'w-town-2-person-2' })
  for (let i = 0; i < 3; i++) state = play(state, { type: 'CONTINUE_TRAVEL' })
  expect(state.travel?.meeting).toMatchObject({ npcId: 'w-town-12-person-3', hour: 108 })
  state = play(state, { type: 'CONTINUE_TRAVEL' })
  expect(state.travel?.paused).toBe('town')
  expect(town(state).facilities).toContain('tavern')
  return play(state, { type: 'TALK', npcId: wanted })
}

function menu(state: GameState, npcId: string) {
  const unused = (): never => { throw Error('查看操作不应触发行动') }
  return renderToStaticMarkup(<NpcActions state={state} npc={state.npcs[npcId]} send={unused} confirm={unused} />)
}

describe('途经城镇的居民互动', () => {
  it('满员且已交谈时，酒馆通缉对象仍有全部行动，战后可继续原路线', () => {
    const state = stopover()
    expect(state.partyIds).toHaveLength(3)
    const html = menu(state, wanted)
    for (const label of ['悬赏', '袭击', '暗杀', '偷窃']) expect(html).toContain(label)
    const battle = play(state, { type: 'NPC_ACTION', action: 'assault', npcId: wanted })
    expect(battle.combat?.enemies.map(unit => unit.npcId)).toEqual([wanted])
    expect(menu(battle, civilian)).toBe('')
    const actorId = battle.player.id
    battle.combat!.readyQueue = [actorId]
    battle.combat!.allies[0].atb = 100
    battle.combat!.enemies[0].hp = 1
    const won = play(battle, { type: 'COMBAT_ACTION', action: 'attack', actorId, targetId: battle.combat!.enemies[0].id })
    expect(won.bounties?.[wanted].status).toBe('claimable')
    expect(won.travel).toEqual(state.travel)
    expect(won.location).toEqual(state.location)
    const road = play(won, { type: 'CONTINUE_TRAVEL' })
    expect(road.travel?.paused).toBe('encounter')
    expect(menu(road, civilian)).toBe('')
    expect(dispatch(road, { type: 'NPC_ACTION', action: 'assault', npcId: civilian }).ok).toBe(false)
    const arrived = play(road, { type: 'PEACE_TRAVEL' })
    expect(arrived.location.nodeId).toBe(destination)
    expect(arrived.travel).toBeUndefined()
  })

  it('居民完成委托旅程后可以互动，仍有在途路径时不能下手', () => {
    const state = stopover()
    const npc = state.npcs[wanted]
    const attack = { type: 'NPC_ACTION', action: 'assault', npcId: wanted } as const
    npc.activity = { kind: 'quest' }
    expect(npc.status).toBe('alive')
    expect(menu(state, wanted)).toContain('袭击')
    expect(dispatch(state, attack).ok).toBe(true)

    const previous = state.travel!.segments[state.travel!.edgeIndex]
    npc.activity = { kind: 'quest', path: [npc.nodeId, previous.from], edgeIndex: 0, arrivalHour: state.worldHour + previous.hours }
    expect(menu(state, wanted)).toBe('')
    npc.status = 'travel'
    expect(dispatch(state, attack).ok).toBe(false)
  })

  it('可对停留地居民偷窃、暗杀，不能对同行队员下手', () => {
    const state = stopover()
    const companion = state.partyIds[0]
    expect(menu(state, companion)).toBe('')
    expect(dispatch(state, { type: 'NPC_ACTION', action: 'assault', npcId: companion }).ok).toBe(false)
    state.npcs[civilian].inventory = { amber_resin: 1 }
    state.rngState = 1
    const theft = play(state, { type: 'NPC_ACTION', action: 'theft', npcId: civilian, itemId: 'amber_resin' })
    expect(theft.inventory.amber_resin).toBe(1)
    expect(theft.npcs[civilian].inventory?.amber_resin).toBeUndefined()
    expect(theft.travel).toEqual(state.travel)
    const killed = play(theft, { type: 'NPC_ACTION', action: 'assassinate', npcId: civilian })
    expect(killed.npcs[civilian].alive).toBe(false)
    expect(killed.travel).toEqual(state.travel)
  })
})
