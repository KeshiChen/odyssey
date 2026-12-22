import { describe, expect, it } from 'vitest'
import { BALANCE, ITEMS } from '../src/content/catalog'
import rules from '../src/content/resident-loadout.json'
import { itemSlot, statRequirementError } from '../src/core/equipment'
import { newGame } from '../src/core/game'
import type { NPC } from '../src/core/types'
import { itemIntelAvailable } from '../src/systems/item-intelligence'
import { generateLoadout } from '../src/systems/resident-loadout'
import { randomStream, streamSeed } from '../src/world/generation-rng'

const state = newGame({ seed: 621, name: '小岚', origin: 'warrior' })
const template: NPC = {
  ...Object.values(state.npcs)[0], homeNodeId: 'home', origin: 'warrior', preferredItem: 'herb',
  stats: { STR: 27, AGI: 27, INT: 27, SPI: 27 }, equipment: {}, inventory: undefined,
}
const profiles = Object.keys(rules.professions)
const roll = (seed: number, key: string) => randomStream(streamSeed(seed, key))

function sample(seed: number, profession: string, wealth: number, overrides: Partial<NPC> = {}) {
  const npc = { ...template, ...overrides }
  generateLoadout(state, npc, profession, wealth, roll(seed, 'gear'), roll(seed, 'bag'))
  return npc
}

const rare = (id: string) => ITEMS[id].rarity === 'rare' || ITEMS[id].rarity === 'epic'

describe('居民个人装备与背包', () => {
  it('两个独立序列可复现，不消耗世界随机数，物资抽取不影响装备', () => {
    const initial = state.rngState
    const npc = sample(777, 'merchant', 1)
    expect(sample(777, 'merchant', 1)).toEqual(npc)
    expect(sample(777, 'unknown', 1)).toEqual(sample(777, 'scholar', 1))
    const empty = { ...template }
    generateLoadout(state, empty, 'merchant', 1, roll(777, 'gear'), () => 0)
    expect(empty.inventory).toEqual({})
    expect(empty.equipment).toEqual(npc.equipment)
    expect(state.rngState).toBe(initial)
  })

  it('尊重指定的装备和背包，预设副手不会与随机双手武器冲突', () => {
    const written = { equipment: { offHand: 'willow_buckler' }, inventory: { sword: 1 } }
    for (let i = 0; i < 50; i++) {
      const { equipment, inventory } = sample(i, 'ranger', 4, written)
      expect(equipment.offHand).toBe('willow_buckler')
      expect(ITEMS[equipment.mainHand!].twoHanded).not.toBe(true)
      expect(equipment.mainHand).not.toBe('sword')
      expect(inventory).toEqual({ sword: 1 })
    }
    const preset = sample(17, 'ranger', 2, { equipment: { mainHand: 'reed_bow' } })
    expect(preset.equipment.mainHand).toBe('reed_bow')
    expect(preset.equipment.offHand).toBeUndefined()
  })

  it('装备符合属性、部位和双手要求，背包容量和堆叠合法，不发放受保护物品', () => {
    const low = { STR: 6, AGI: 6, INT: 6, SPI: 6 }
    for (let i = 0; i < 180; i++) {
      const npc = sample(i, profiles[i % profiles.length], 25, { stats: i % 5 ? template.stats : low })
      const gear = Object.values(npc.equipment)
      const bag = npc.inventory!
      expect(npc.equipment.mainHand && npc.equipment.body).toBeTruthy()
      if (ITEMS[npc.equipment.mainHand!].twoHanded) expect(npc.equipment.offHand).toBeUndefined()
      for (const [slot, id] of Object.entries(npc.equipment)) {
        expect(itemSlot(ITEMS[id])).toBe(slot)
        expect(statRequirementError(npc, ITEMS[id].requirements)).toBeUndefined()
      }
      for (const id of [...gear, ...Object.keys(bag)]) {
        expect(itemIntelAvailable(state, id)).toBe(true)
        expect(ITEMS[id].unique).not.toBe(true)
        expect(ITEMS[id].rarity).not.toBe('relic')
        expect(ITEMS[id].stock).toBeGreaterThan(0)
      }
      expect(Object.values(bag).reduce((sum, n) => sum + n, 0)).toBeLessThanOrEqual(BALANCE.economy.capacity)
      for (const [id, n] of Object.entries(bag)) {
        expect(gear).not.toContain(id)
        expect(n).toBeGreaterThan(0)
        expect(n).toBeLessThanOrEqual(ITEMS[id].stackLimit ?? Infinity)
      }
    }
  })

  it('职业、财富和家乡货单影响结果，同职业也有稀有装备、传家物和空包', () => {
    function stats(profession: string, wealth: number, homeNodeId = 'home') {
      const totals = { value: 0, bows: 0, goods: 0, local: 0, rareWorn: 0, rareCarried: 0, empty: 0 }
      for (let i = 0; i < 400; i++) {
        const npc = sample(i, profession, wealth, { homeNodeId })
        const gear = Object.values(npc.equipment)
        const bag = Object.keys(npc.inventory!)
        for (const id of gear) totals.value += ITEMS[id].price
        if (ITEMS[npc.equipment.mainHand!].tags?.includes('bow')) totals.bows++
        if (bag.some(id => ITEMS[id].type === 'trade')) totals.goods++
        if (npc.equipment.mainHand === 'road_sabre') totals.local++
        if (gear.some(rare)) totals.rareWorn++
        if (bag.some(id => itemSlot(ITEMS[id]) && rare(id))) totals.rareCarried++
        if (!bag.length) totals.empty++
      }
      return totals
    }
    const ranger = stats('ranger', 1)
    const merchant = stats('merchant', 1)
    expect(ranger.bows).toBeGreaterThan(merchant.bows)
    expect(merchant.goods).toBeGreaterThan(ranger.goods)
    expect(ranger.local).toBeGreaterThan(stats('ranger', 1, 'frost').local)
    expect(stats('warrior', 15).value).toBeGreaterThan(stats('warrior', 0.25).value)
    expect(ranger.rareWorn).toBeGreaterThan(0)
    expect(ranger.rareCarried).toBeGreaterThan(0)
    expect(ranger.empty).toBeGreaterThan(0)
  })

  it('未启用扩展战斗的世界只生成基础物品', () => {
    const classic = { ...state, settings: { ...state.settings, expandedArsenal: false } }
    for (let i = 0; i < 100; i++) {
      const npc = { ...template }
      generateLoadout(classic, npc, 'warrior', 20, roll(i, 'gear'), roll(i, 'bag'))
      for (const id of [...Object.values(npc.equipment), ...Object.keys(npc.inventory!)]) {
        expect(ITEMS[id].rarity).toBeUndefined()
      }
    }
  })
})
