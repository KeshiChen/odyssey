import { describe, expect, it } from 'vitest'
import { dispatch, newGame } from '../src/core/game'
import type { CombatAction, GameState } from '../src/core/types'
import { actCombat, startCombat, tickCombat } from '../src/systems/combat'

function scenario() {
  const state = newGame({ name: '守灯人', origin: 'warrior', seed: 431 })
  state.player.spells.push('heal', 'spark')
  expect(startCombat(state, ['wolf'], { type: 'travel' })).toBeUndefined()
  state.combat!.readyQueue.push(state.player.id)
  state.combat!.allies[0].atb = 100
  return state
}

function act(state: GameState, action: Omit<CombatAction, 'actorId'>) {
  return actCombat(state, { ...action, actorId: state.player.id })
}

describe('战斗指令与结算', () => {
  it('防御将伤害减半，并在该角色下次行动时消失', () => {
    const guarded = scenario()
    expect(act(guarded, { action: 'guard' })).toBeUndefined()
    guarded.combat!.enemies[0].atb = 100
    const exposed = structuredClone(guarded)
    exposed.combat!.allies[0].guarding = false

    tickCombat(guarded)
    tickCombat(exposed)
    const fullDamage = exposed.player.hp - exposed.combat!.allies[0].hp
    expect(guarded.player.hp - guarded.combat!.allies[0].hp).toBe(Math.max(1, Math.floor(fullDamage / 2)))
    expect(guarded.combat!.allies[0].guarding).toBe(true)

    guarded.combat!.readyQueue.push(guarded.player.id)
    act(guarded, { action: 'attack', targetId: 'enemy:0' })
    expect(guarded.combat!.allies[0].guarding).toBe(false)
  })

  it('治疗不会超过最大生命值，灵力不足或目标失效不产生耗费', () => {
    const state = scenario()
    const actor = state.combat!.allies[0]
    actor.hp = actor.maxHP - 1
    expect(act(state, { action: 'spell', spellId: 'heal', targetId: actor.id })).toBeUndefined()
    expect(actor.hp).toBe(actor.maxHP)
    expect(actor.mp).toBe(actor.maxMP - 6)

    state.combat!.readyQueue.push(actor.id)
    actor.mp = 1
    const before = structuredClone(state)
    expect(act(state, { action: 'spell', spellId: 'spark', targetId: 'enemy:0' })).toBe('灵力不足。')
    expect(act(state, { action: 'item', itemId: 'potion', targetId: 'absent' })).toBe('请选择一名存活队员。')
    expect(state).toEqual(before)
  })

  it('成功撤退回到接战前一格，不发奖并获得一步免战', () => {
    const initial = newGame({ name: '寻路人', origin: 'warrior', seed: 1 })
    initial.location = { kind: 'dungeon', nodeId: 'cave' }
    const entered = dispatch(initial, { type: 'ENTER_DUNGEON' })
    if (!entered.ok) throw new Error(entered.error)
    let state = entered.state
    for (const [dx, dy] of [[1, 0], [1, 0], [1, 0], [0, -1]]) {
      const result = dispatch(state, { type: 'MOVE_DUNGEON', dx, dy })
      if (!result.ok) throw new Error(result.error)
      state = result.state
    }
    state.rngState = 1
    state.combat!.readyQueue.push(state.player.id)
    const escaped = dispatch(state, { type: 'COMBAT_ACTION', action: 'escape', actorId: state.player.id })
    if (!escaped.ok) throw new Error(escaped.error)

    expect(escaped.state.location).toMatchObject({ x: 5, y: 10, floor: 1 })
    expect(escaped.state.dungeonState.cave.immuneSteps).toBe(1)
    expect(escaped.state.worldHour).toBe(state.worldHour + 1)
    expect(escaped.state.gold).toBe(state.gold)
    expect(escaped.state.player.potential).toBe(state.player.potential)
    expect(escaped.state.inventory).toEqual(state.inventory)

    const step = dispatch(escaped.state, { type: 'MOVE_DUNGEON', dx: 0, dy: -1 })
    if (!step.ok) throw new Error(step.error)
    expect(step.state.combat).toBeUndefined()
    expect(step.state.dungeonState.cave.immuneSteps).toBe(0)
    expect(step.state.dungeonState.cave.defeated).toEqual({})
  })
})
