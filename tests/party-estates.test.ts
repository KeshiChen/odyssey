import { describe, expect, it } from 'vitest'
import { BALANCE } from '../src/content/catalog'
import { dispatch, newGame } from '../src/core/game'
import type { Command, GameState } from '../src/core/types'
import { loadGame, saveGame } from '../src/persistence/save'
import { startCombat } from '../src/systems/combat'
import { loseCompanion } from '../src/systems/life'
import { fallenCompanionEstates, settleCarriedRemains } from '../src/systems/party-estates'

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(`${command.type}: ${result.error}`)
  return result.state
}

function recruited() {
  let state = newGame({ name: '探灯人', origin: 'warrior', seed: 43, permadeath: true })
  const [lost, witness] = Object.values(state.npcs).filter(npc => npc.nodeId === 'home' && npc.recruitable)
  state = play(state, { type: 'RECRUIT', npcId: lost.id })
  state = play(state, { type: 'RECRUIT', npcId: witness.id })
  state.npcs[witness.id].personality = ['正直']
  state.npcs[witness.id].affinity = 40
  return { state, lost: lost.id, witness: witness.id }
}

function dungeonDeath() {
  const { state, lost, witness } = recruited()
  state.location = { kind: 'dungeon', nodeId: 'grove' }
  state.discovered.push('grove')
  const inside = play(state, { type: 'ENTER_DUNGEON' })
  expect(startCombat(inside, ['rat'], { type: 'story', storyId: 'incident-test' })).toBeUndefined()
  const combat = inside.combat!
  combat.allies.find(unit => unit.id === lost)!.hp = 0
  combat.enemies[0].hp = 1
  combat.readyQueue.push(inside.player.id)
  return { state: play(inside, { type: 'COMBAT_ACTION', action: 'attack', actorId: inside.player.id, targetId: 'enemy:0' }), lost, witness }
}

describe('已故正式旅伴的遗物与安葬', () => {
  it('战斗死亡记录地下城的确切地点，普通居民死亡不生成队伍遗物', () => {
    const { state, lost } = dungeonDeath()
    expect(state.fallenCompanions?.[lost]?.place).toEqual(state.location)
    expect(state.npcs[lost].status).toBe('dead')
    expect(state.partyIds).not.toContain(lost)
    const resident = Object.values(state.npcs).find(npc => npc.status === 'alive')!
    loseCompanion(state, resident.id, '离世')
    expect(Object.keys(state.fallenCompanions!)).toEqual([lost])
    const away = { ...state, location: { ...state.location, x: state.location.x! + 1 } }
    const result = dispatch(away, { type: 'RECOVER_FALLEN_ESTATE', npcId: lost })
    expect(result.ok).toBe(false)
    expect(fallenCompanionEstates(away)[0].recoveryReason).toContain('地下 1 层')
  })

  it('满包先收金币，余下装备和随身物品可分批收取，惩罚只执行一次且读档后无重复', () => {
    let { state, lost, witness } = dungeonDeath()
    const actor = state.npcs[lost]
    actor.inventory = { potion: 2 }
    actor.equipment = { accessory: 'prism_signet' }
    state.relics = { prism_signet: { instanceId: 'estate-unique', itemId: 'prism_signet', sourceNodeId: 'grove' } }
    state.inventory = { grain: BALANCE.economy.capacity }
    const gold = state.gold
    const affinity = state.npcs[witness].affinity
    const alignment = state.alignment
    state = play(state, { type: 'RECOVER_FALLEN_ESTATE', npcId: lost })
    expect(state.gold).toBe(gold + actor.gold)
    expect(state.npcs[lost].gold).toBe(0)
    expect(state.npcs[lost].inventory?.potion).toBe(2)
    expect(state.npcs[lost].equipment.accessory).toBe('prism_signet')
    expect(state.alignment).toBe(alignment - 5)
    expect(state.npcs[witness].affinity).toBe(affinity - 4)
    expect(dispatch(state, { type: 'RECOVER_FALLEN_ESTATE', npcId: lost }).ok).toBe(false)

    const records = new Map<string, string>()
    const storage = { getItem: (key: string) => records.get(key) ?? null, setItem: (key: string, text: string) => { records.set(key, text) } }
    expect(saveGame('1', state, false, storage).ok).toBe(true)
    const loaded = loadGame('1', storage)
    if (!loaded.ok) throw new Error(loaded.error)
    state = loaded.value.state
    expect(fallenCompanionEstates(state)[0].recoveryMoralCost).toBe(0)
    state.inventory.grain -= 2
    state = play(state, { type: 'RECOVER_FALLEN_ESTATE', npcId: lost })
    expect(state.inventory.prism_signet).toBe(1)
    expect(state.relics?.prism_signet.instanceId).toBe('estate-unique')
    expect(state.npcs[lost].equipment.accessory).toBeUndefined()
    expect(state.inventory.potion).toBe(1)
    expect(state.npcs[lost].inventory?.potion).toBe(1)
    expect(state.alignment).toBe(alignment - 5)
    expect(state.npcs[witness].affinity).toBe(affinity - 4)
  })

  it('就地安葬产生成本，携回城镇安葬没有成本，两种做法都保留余下遗物', () => {
    const { state, lost, witness } = dungeonDeath()
    const initial = state.fallenCompanions?.[lost]?.place
    const alignment = state.alignment
    const affinity = state.npcs[witness].affinity
    const field = play(state, { type: 'BURY_FALLEN', npcId: lost })
    expect(field.fallenCompanions?.[lost]).toEqual({ place: initial, buriedAt: 'grove' })
    expect(field.alignment).toBe(alignment - 3)
    expect(field.npcs[witness].affinity).toBe(affinity - 2)
    expect(field.npcs[lost].equipment).toEqual(state.npcs[lost].equipment)
    expect(dispatch(field, { type: 'BURY_FALLEN', npcId: lost }).ok).toBe(false)

    const carried = play(state, { type: 'CARRY_FALLEN', npcId: lost })
    expect(fallenCompanionEstates(carried)[0]).toMatchObject({ carried: true, site: '随队安置中' })
    const previousJourney = structuredClone(carried)
    settleCarriedRemains(previousJourney)
    expect(previousJourney.fallenCompanions?.[lost]).toEqual({ place: { kind: 'town', nodeId: 'home' } })
    expect(previousJourney.npcs[lost].equipment).toEqual(state.npcs[lost].equipment)

    carried.location = { kind: 'town', nodeId: 'home' }
    const town = play(carried, { type: 'BURY_FALLEN', npcId: lost })
    expect(town.fallenCompanions?.[lost]).toEqual({ place: town.location, buriedAt: 'home' })
    expect(town.alignment).toBe(alignment)
    expect(town.npcs[witness].affinity).toBe(affinity)
    expect(town.npcs[lost].equipment).toEqual(state.npcs[lost].equipment)
    expect(fallenCompanionEstates(town)[0].recoveryReason).toBeUndefined()
  })
})
