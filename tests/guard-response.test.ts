import { describe, expect, it } from 'vitest'
import { dispatch, newGame } from '../src/core/game'
import type { GameState } from '../src/core/types'
import { changeWanted, guardResponseSize } from '../src/systems/law'
import { startCombat } from '../src/systems/combat'

const game = (dynamicWorld = true) => newGame({ name: '巡夜', origin: 'warrior', seed: 42, dynamicWorld })

function sample(state: GameState, townId: string, hours: number) {
  return Array.from({ length: hours }, (_, hour) => {
    state.worldHour = hour
    return guardResponseSize(state, townId)
  })
}

describe('治安与卫兵出勤', () => {
  it('同一城镇随机出现 2～5 名卫兵，治安提高时同一批次只会增加或维持人数', () => {
    const state = game()
    const security = (value: number) => {
      state.politics!.towns.home.security = value
      return sample(state, 'home', 1024)
    }
    const low = security(0)
    const medium = security(50)
    const high = security(100)
    expect(new Set(medium)).toEqual(new Set([2, 3, 4, 5]))
    expect(low.every((n, i) => n >= 2 && n <= medium[i] && medium[i] <= high[i] && high[i] <= 5)).toBe(true)
    const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length
    expect(mean(low)).toBeLessThan(2.6)
    expect(mean(medium)).toBeGreaterThan(3.35)
    expect(mean(medium)).toBeLessThan(3.65)
    expect(mean(high)).toBeGreaterThan(4.4)
  })

  it('无治安数据按中等治安处理，同种子可复现且不消耗行动随机数', () => {
    const legacy = game(false)
    const baseline = game()
    baseline.politics!.towns.home.security = 50
    const before = legacy.rngState
    const sizes = sample(legacy, 'home', 64)
    expect(sizes).toEqual(sample(baseline, 'home', 64))
    expect(sizes).toEqual(sample(legacy, 'home', 64))
    expect(legacy.rngState).toBe(before)
  })

  it.each(['classic', 'random'] as const)('%s 只使用事发城镇的实时治安，最高可有五名独立卫兵保护同一个居民', worldMode => {
    const state = newGame({ name: '行客', origin: 'warrior', worldMode, seed: 42 })
    const id = state.location.nodeId
    const towns = state.politics!.towns
    for (const town of Object.values(towns)) town.security = 0
    const low = sample(state, id, 64)
    towns[id].security = 100
    const high = sample(state, id, 64)
    state.worldHour = high.findIndex((size, i) => size === 5 && low[i] === 2)
    expect(state.worldHour).toBeGreaterThanOrEqual(0)
    const target = Object.values(state.npcs).find(npc => npc.nodeId === id && npc.status === 'alive' && !state.bounties?.[npc.id])!
    const result = dispatch(state, { type: 'NPC_ACTION', action: 'assault', npcId: target.id })
    if (!result.ok) throw Error(result.error)
    const enemies = result.state.combat!.enemies
    expect(enemies[0].npcId).toBe(target.id)
    expect(enemies.slice(1).map(unit => unit.enemyId)).toEqual(Array(5).fill('guard'))
    expect(new Set(enemies.map(unit => unit.id)).size).toBe(6)
    expect(new Set(enemies.map(unit => unit.name)).size).toBe(6)
    expect(startCombat(state, Array(5).fill('bandit'), { type: 'travel' })).toBeTruthy()
  })

  it('辖区拦截按抵达时的目的地治安派兵，迎战保留原来人数', () => {
    const state = game()
    state.rngState = 123456789
    state.politics!.towns.home.security = 0
    state.politics!.towns.oak.security = 100
    changeWanted(state, 'river', 100, 'oak')
    const result = dispatch(state, { type: 'TRAVEL_TO', nodeId: 'oak' })
    if (!result.ok) throw Error(result.error)
    const stopped = result.state
    expect(stopped.guard?.count).toBe(guardResponseSize(stopped, 'oak'))
    const battle = dispatch(stopped, { type: 'GUARD_BATTLE' })
    if (!battle.ok) throw Error(battle.error)
    expect(battle.state.combat!.enemies).toHaveLength(stopped.guard!.count)
  })
})
