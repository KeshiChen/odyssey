import { describe, expect, it } from 'vitest'
import { BALANCE, ITEMS, SKILLS } from '../src/content/catalog'
import { dispatch, newGame } from '../src/core/game'
import { addItem, derived } from '../src/core/shared'
import type { Command, GameState } from '../src/core/types'

function apply(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(result.error)
  return result.state
}

const start = () => newGame({ name: '白枝', origin: 'ranger', seed: 84 })

describe('P2 装备与学习', () => {
  it('检查装备门槛和背包容量，然后原子替换主手与副手', () => {
    let state = start()
    state.inventory = { willow_buckler: 1, reed_bow: 1, ridge_greatsword: 1 }
    expect(dispatch(state, { type: 'EQUIP_ITEM', itemId: 'ridge_greatsword' })).toMatchObject({ ok: false, error: expect.stringContaining('力量') })
    state = apply(state, { type: 'EQUIP_ITEM', itemId: 'willow_buckler' })
    expect(derived(state.player).block).toBeGreaterThan(0)
    state.player.hp = 10
    state.inventory.potion = BALANCE.economy.capacity - 2
    expect(dispatch(state, { type: 'EQUIP_ITEM', itemId: 'reed_bow' }).ok).toBe(false)
    expect(state.player.equipment).toMatchObject({ mainHand: 'sword', offHand: 'willow_buckler' })
    delete state.inventory.potion
    state = apply(state, { type: 'EQUIP_ITEM', itemId: 'reed_bow' })
    expect(state.player.equipment).toEqual({ mainHand: 'reed_bow', body: 'cloth' })
    expect(state.inventory).toMatchObject({ sword: 1, willow_buckler: 1 })
    expect(state.player.hp).toBe(10)
    expect(dispatch(state, { type: 'EQUIP_ITEM', itemId: 'willow_buckler' })).toMatchObject({ ok: false, error: expect.stringContaining('副手') })
  })

  it('在授课地点学习，旧档启用功能前沿用旧商店与技能', () => {
    let state = start()
    state.location = { kind: 'town', nodeId: 'oak' }
    state.settings.expandedArsenal = false
    state.player.potential = SKILLS.quick_combo.learnCost
    expect(dispatch(state, { type: 'LEARN_SKILL', skillId: 'quick_combo' }).ok).toBe(false)
    expect(dispatch(state, { type: 'BUY_ITEM', itemId: 'willow_buckler' }).ok).toBe(false)
    state = apply(state, { type: 'ENABLE_ARSENAL' })
    const before = state.gold
    state = apply(state, { type: 'LEARN_SKILL', skillId: 'quick_combo' })
    expect(state.player.skills).toContain('quick_combo')
    expect(state.gold).toBe(before - SKILLS.quick_combo.learnCost)
    expect(state.player.potential).toBe(0)
    expect(dispatch(state, { type: 'LEARN_SKILL', skillId: 'quick_combo' }).ok).toBe(false)
    expect(dispatch(state, { type: 'LEARN_SKILL', skillId: 'hammer_quake' }).ok).toBe(false)
  })

  it('在战斗外使用食物恢复体力，也可以在旅店补满', () => {
    let state = start()
    state.player.sp = 20
    state.inventory.trail_bread = 1
    state = apply(state, { type: 'USE_ITEM', itemId: 'trail_bread' })
    expect(state.player.sp).toBe(32)
    expect(state.inventory.trail_bread).toBeUndefined()
    state = apply(state, { type: 'REST' })
    expect(state.player.sp).toBe(derived(state.player).maxSP)
    const limit = ITEMS.trail_bread.stackLimit!
    expect(addItem(state, 'trail_bread', limit)).toBe(true)
    expect(addItem(state, 'trail_bread')).toBe(false)
    expect(dispatch(state, { type: 'USE_ITEM', itemId: 'trail_bread' }).ok).toBe(false)
  })

  it('住宅转移独特遗物时保留实例和获取地点', () => {
    let state = start()
    state.gold = 300
    state = apply(state, { type: 'BUY_HOUSE' })
    expect(addItem(state, 'prism_signet')).toBe(true)
    const original = state.relics?.prism_signet
    state = apply(state, { type: 'DEPOSIT', itemId: 'prism_signet', quantity: 1 })
    expect(state.inventory.prism_signet).toBeUndefined()
    expect(addItem(state, 'prism_signet')).toBe(false)
    state = apply(state, { type: 'WITHDRAW', itemId: 'prism_signet', quantity: 1 })
    expect(state.inventory.prism_signet).toBe(1)
    expect(state.houses.home.storage.prism_signet).toBeUndefined()
    expect(state.relics?.prism_signet).toEqual(original)
  })
})
