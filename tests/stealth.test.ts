import { describe, expect, it } from 'vitest'
import { BALANCE, ITEMS } from '../src/content/catalog'
import { dispatch, newGame } from '../src/core/game'
import type { Command, GameState } from '../src/core/types'
import { CONTENT_VERSION, decodeSave, SCHEMA_VERSION } from '../src/persistence/save'
import { replenishPopulation } from '../src/systems/population'
import { stealthPreview, stealthTrainingQuote, theftError, theftItems, transferTheft } from '../src/systems/stealth'

const game = () => newGame({ name: '飞泉', origin: 'warrior', seed: 62 })
const target = 'home_yin'

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(result.error)
  return result.state
}

function decode(state: GameState) {
  return decodeSave(JSON.stringify({
    schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION,
    savedAt: '2026-12-21T00:00:00.000Z', state,
  }))
}

function roundtrip(state: GameState) {
  const result = decode(state)
  if (!result.ok) throw new Error(result.error)
  return result.value.state
}

describe('潜行人选与检定', () => {
  it('用双方有效敏捷和潜行等级计算，反复预览不修改随机数或物品', () => {
    const state = game()
    state.npcs[target].stats.AGI = 9
    state.npcs[target].inventory = { potion: 1 }
    const before = structuredClone(state)
    for (let i = 0; i < 5; i++) {
      expect(stealthPreview(state, target, 'theft')).toEqual({ actorId: 'player', chance: 54 })
      expect(stealthPreview(state, target, 'assassinate')).toEqual({ actorId: 'player', chance: 39 })
      expect(theftItems(state, target).length).toBeGreaterThan(0)
    }
    expect(state).toEqual(before)
    state.player.stealthLevel = 2
    state.player.stats.AGI = 15
    expect(stealthPreview(state, target, 'theft')?.chance).toBe(72)
    state.player.fatigue = 80
    expect(stealthPreview(state, target, 'theft')?.chance).toBe(66)
    state.npcs[target].fatigue = 80
    expect(stealthPreview(state, target, 'theft')?.chance).toBe(70)
    state.npcs[target].stats.AGI = 80
    expect(stealthPreview(state, target, 'theft')?.chance).toBe(5)
    state.npcs[target].stats.AGI = 1
    state.player.stats.AGI = 80
    expect(stealthPreview(state, target, 'assassinate')?.chance).toBe(95)
  })

  it('按实际成功率选择正式队员，同率优先主角，其余按固定编号决定', () => {
    let state = play(game(), { type: 'RECRUIT', npcId: 'home_tovin' })
    state = play(state, { type: 'RECRUIT', npcId: 'home_aran' })
    const tovin = state.npcs.home_tovin
    const aran = state.npcs.home_aran
    // With a 5-point agility gap, two stealth levels give an exact tie.
    tovin.stats.AGI = 11
    aran.stats.AGI = 16
    tovin.stealthLevel = 0
    aran.stealthLevel = 0
    const best = () => stealthPreview(state, target, 'theft')?.actorId
    expect(best()).toBe(aran.id)
    tovin.stealthLevel = 3
    expect(best()).toBe(tovin.id)
    tovin.stealthLevel = 2
    expect(best()).toBe(aran.id)
    state.partyIds.reverse()
    expect(best()).toBe(aran.id)
    state.player.stealthLevel = 2
    expect(best()).toBe(state.player.id)
    aran.stats.AGI = 80
    state.player.stats.AGI = 50
    expect(best()).toBe(state.player.id)
    state.player.hp = 0
    expect(best()).toBe(aran.id)
    aran.alive = false
    expect(best()).toBe(tovin.id)
    state.eventFlags['custody:home_tovin'] = true
    expect(best()).toBeUndefined()
  })

  it.each(['escort', 'rescue'] as const)('临时同行者不能参与潜行或受训，委托类型 %s', templateId => {
    const state = game()
    const guest = state.npcs.home_aran
    guest.stats.AGI = 80
    const quest = Object.values(state.quests)[0]
    Object.assign(quest, { templateId, targetNpcId: guest.id, status: 'accepted', escorting: true })
    expect(stealthPreview(state, target, 'assassinate')?.actorId).toBe('player')
    expect(theftItems(state, guest.id)).toEqual([])
    expect(stealthTrainingQuote(state, guest).reason).toBeDefined()
  })
})

describe('潜行课程与兼容性', () => {
  it('可重复学习，学员本人支付学费和潜能，存读档保持等级', () => {
    let state = play(game(), { type: 'RECRUIT', npcId: 'home_aran' })
    const hero = state.player
    hero.potential = 100
    const actor = state.npcs.home_aran
    actor.stealthLevel = 0
    actor.potential = 100
    actor.gold = 100
    const course = { type: 'LEARN_STEALTH', actorId: actor.id } as const
    expect(dispatch(state, course).ok).toBe(false)
    state.location = { kind: 'town', nodeId: 'oak' }
    state.recentTown = 'oak'
    state.discovered.push('oak')
    const oldGold = state.gold
    const start = state.worldHour
    const result = dispatch(state, course)
    if (!result.ok) throw new Error(result.error)
    expect(result.autosave).toBe(true)
    state = play(result.state, course)
    expect(state.worldHour - start).toBe(48)
    expect(state.npcs[actor.id]).toMatchObject({ gold: 55, potential: 89, stealthLevel: 2 })
    expect(state.gold).toBe(oldGold)
    state = roundtrip(play(state, { type: 'LEARN_STEALTH' }))
    expect(state.player.stealthLevel).toBe(1)
    expect(state.npcs[actor.id].stealthLevel).toBe(2)
    expect(state.gold).toBe(oldGold - 20)
    state.npcs[actor.id].gold = 0
    expect(dispatch(state, course).ok).toBe(false)
    state.player.stealthLevel = BALANCE.stealth.training.maxLevel
    expect(dispatch(state, { type: 'LEARN_STEALTH' }).ok).toBe(false)
  })

  it('旧档缺失时按零级读取，绝不补发随身物品，非法等级不允许导入', () => {
    const state = game()
    delete state.player.stealthLevel
    delete state.npcs[target].stealthLevel
    delete state.npcs[target].inventory
    const loaded = roundtrip(state)
    expect(loaded.player.stealthLevel).toBe(0)
    expect(loaded.npcs[target].stealthLevel).toBe(0)
    expect(loaded.npcs[target].inventory).toBeUndefined()
    expect(theftItems(loaded, target)).toEqual([])
    for (const value of [-1, 1.5, 11, '2', null]) {
      Object.assign(loaded.npcs[target], { stealthLevel: value })
      expect(decode(loaded).ok).toBe(false)
    }
  })
})

describe('真实居民随身物品', () => {
  it.each(['classic', 'random'] as const)('%s 世界和补员可复现，初始物品仅在创建时发放', worldMode => {
    const options = { name: '飞泉', origin: 'ranger', seed: 11, worldMode, worldSize: 'small' } as const
    const state = newGame(options)
    const other = newGame(options)
    const npc = Object.values(state.npcs)[0]
    expect(state.npcs).toEqual(other.npcs)
    expect(Object.keys(npc.inventory ?? {}).length).toBeGreaterThan(0)
    npc.inventory = {}
    expect(roundtrip(state).npcs[npc.id].inventory).toEqual({})
    Object.assign(npc, { alive: false, hp: 0, status: 'dead' })
    state.worldHour = 24 * 360
    const before = state.rngState
    const same = structuredClone(state)
    same.rngState = before + 1
    replenishPopulation(state)
    replenishPopulation(same)
    const id = 'settler/2/' + npc.id
    expect(state.rngState).toBe(before)
    expect(Object.keys(state.npcs[id].inventory ?? {}).length).toBeGreaterThan(0)
    expect(state.npcs[id].inventory).toEqual(same.npcs[id].inventory)
  })

  it('排除已装备、绑定、任务、无效和零数量物品，同类备用物品只转移一件', () => {
    const state = game()
    const npc = state.npcs[target]
    npc.equipment = { mainHand: 'staff' }
    npc.inventory = { parcel: 1, relic: 1, prism_signet: 1, unknown: 1, potion: 0, staff: 2 }
    expect(theftItems(state, target)).toEqual([['staff', 2]])
    expect(theftError(state, target, 'cloth')).toBeDefined()
    expect(transferTheft(state, target, 'staff')).toBeUndefined()
    expect(state.inventory.staff).toBe(1)
    expect(npc.inventory.staff).toBe(1)
    expect(npc.equipment.mainHand).toBe('staff')
    npc.inventory = { staff: 1 }
    const saved = roundtrip(state)
    expect(transferTheft(saved, target, 'staff')).toBeUndefined()
    expect(saved.npcs[target].inventory).toEqual({})
    expect(transferTheft(saved, target, 'staff')).toBeDefined()
    expect(saved.inventory.staff).toBe(2)
    expect(saved.npcs[target].equipment.mainHand).toBe('staff')
  })

  it('背包空间和单种物品上限在判定前检查，不转移任何财物', () => {
    const state = game()
    state.npcs[target].inventory = { trail_bread: 2 }
    state.inventory = { grain: BALANCE.economy.capacity }
    expect(theftError(state, target, 'trail_bread')).toContain('背包')
    state.inventory = { trail_bread: ITEMS.trail_bread.stackLimit! }
    const before = structuredClone(state)
    expect(transferTheft(state, target, 'trail_bread')).toContain('上限')
    expect(state).toEqual(before)
  })

  it('居民背包不得冒用主角编号，也不能导入超出容量或堆叠限制的库存', () => {
    const state = game()
    state.npcs[target].inventory = { grain: BALANCE.economy.capacity - 1, staff: 2 }
    expect(decode(state).ok).toBe(false)
    state.npcs[target].inventory = { trail_bread: ITEMS.trail_bread.stackLimit! + 1 }
    expect(decode(state).ok).toBe(false)
    state.npcs[target].inventory = { staff: 1 }
    state.npcs.player = { ...state.npcs[target], id: 'player' }
    const before = structuredClone(state)
    expect(decode(state).ok).toBe(false)
    expect(transferTheft(state, 'player', 'staff')).toBeDefined()
    expect(state).toEqual(before)
  })
})
