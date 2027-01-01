import { describe, expect, it } from 'vitest'
import { BALANCE, ITEMS, NPC_TEMPLATES, ORIGINS, SKILLS } from '../src/content/catalog'
import rules from '../src/content/resident-generation.json'
import { itemSlot, statRequirementError } from '../src/core/equipment'
import { itemPrice } from '../src/core/economy'
import { dispatch, initializeLegacyWorld, newGame } from '../src/core/game'
import { clamp, derived, STATS } from '../src/core/shared'
import type { Command, GameState, NPC } from '../src/core/types'
import { CONTENT_VERSION, decodeSave, SCHEMA_VERSION } from '../src/persistence/save'
import { advanceAging } from '../src/systems/life'
import { replenishPopulation } from '../src/systems/population'
import { recruitmentCost } from '../src/systems/recruitment'
import { generateResident, residentFactors, residentProfession } from '../src/systems/resident-generation'
import { stealthPreview, theftItems } from '../src/systems/stealth'
import { traitScale } from '../src/systems/traits'
import { worldResidents } from '../src/world/access'
import { streamSeed } from '../src/world/generation-rng'

const options = { name: '旧档', origin: 'ranger', seed: 12, worldSize: 'large' } as const
function reload(state: GameState) {
  const file = decodeSave(JSON.stringify({ state, schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION,
    savedAt: '2026-12-01T12:00:00Z' }))
  if (!file.ok) throw Error(file.error)
  return file.value.state
}

function profile(npc: NPC) {
  const { id, name, birthHour, stats, hp, mp, sp, equipment, inventory, skills, spells, trapTraining, stealthLevel, gold } = npc
  return { id, name, birthHour, stats, hp, mp, sp, equipment, inventory, skills, spells, trapTraining, stealthLevel, gold }
}

describe('居民初始能力与资产', () => {
  it.each(['classic', 'random'] as const)('%s 同种子、逆序创建和读档一致，保留原版冒险、地理和政治随机结果', worldMode => {
    const state = newGame({ ...options, worldMode })
    const { player, rngState, world, politics, warfare, worldSimulation, marketState, quests, bounties } = state
    // Project the original v0.9.0 player shape for its exact reference fingerprint.
    // Check the new trait list, removed counter and reimbursements separately.
    expect(player).not.toHaveProperty('lifetimeXP')
    const { traits, id, name, origin, gender, appearance, birthHour, stats, hp, mp, fatigue, ...rest } = player
    const legacyPlayer = { id, name, origin, gender, appearance, birthHour, stats, hp, mp, fatigue, lifetimeXP: 0, ...rest }
    expect(traits).toEqual([])
    const generated = [world, legacyPlayer, rngState, politics, warfare, worldSimulation, marketState, quests, bounties]
    expect(streamSeed(1, JSON.stringify(generated, (key, value) => key === 'reimbursement' ? undefined : value)))
      .toBe(worldMode === 'classic' ? 4261434844 : 3487818805)
    for (const q of Object.values(quests)) {
      expect(q.reimbursement).toBe(q.templateId === 'purchase' ? itemPrice(state, q.itemId!, 'buy', q.targetNodeId) * q.quantity : 0)
    }
    expect(newGame({ ...options, worldMode }).npcs).toEqual(state.npcs)
    expect(reload(state).npcs).toEqual(state.npcs)
    expect(player.stats).toEqual(ORIGINS.ranger.stats)
    expect(player.equipment).toEqual({ mainHand: ORIGINS.ranger.weapon, body: BALANCE.start.armor })
    for (const template of Object.values(worldResidents(state)).reverse()) {
      const npc = generateResident(state, template)
      expect(profile(npc)).toEqual(profile(state.npcs[npc.id]))
      expect(npc).not.toHaveProperty('aptitude')
      expect(npc).not.toHaveProperty('wealth')
    }
    expect(state.rngState).toBe(rngState)
  })

  it('混乱度和冒险种子不重掷同一随机世界的居民', () => {
    const create = (initialChaos: number, seed: number) => newGame({ ...options, worldMode: 'random', worldSeed: 909, seed, initialChaos })
    const calm = create(0, 1), turbulent = create(100, 2)
    expect(calm.politics).not.toEqual(turbulent.politics)
    expect(Object.values(calm.npcs).map(profile)).toEqual(Object.values(turbulent.npcs).map(profile))
    const id = Object.keys(calm.npcs)[0]
    for (const state of [calm, turbulent]) {
      Object.assign(state.npcs[id], { alive: false, status: 'dead', hp: 0 })
      state.worldHour = 8640
      expect(replenishPopulation(state)).toBe(1)
    }
    expect(calm.npcs[`settler/2/${id}`]).toEqual(turbulent.npcs[`settler/2/${id}`])
  })

  it('相同职业和出身也有不同长短板、技能、财产及报价', () => {
    const state = newGame(options)
    const npcs = Array.from({ length: 60 }, (_, index) => generateResident(state, { ...NPC_TEMPLATES.home_aran, id: 'test-' + index }))
    for (const field of ['stats', 'skills', 'equipment', 'gold', 'inventory'] as const) {
      expect(new Set(npcs.map(npc => JSON.stringify(npc[field]))).size).toBeGreaterThan(4)
    }
    expect(new Set(npcs.map(recruitmentCost)).size).toBeGreaterThan(8)
    expect(new Set(npcs.map(npc => npc.stats.AGI / npc.stats.INT)).size).toBeGreaterThan(10)
    expect(residentProfession({ origin: 'scholar', role: '雪线行商' })).toBe('merchant')
    expect(residentProfession({ origin: 'unknown', role: '访客' })).toBe('scholar')
  })

  it('独立抽取资质与财富，资质表调整不会改写财富，反之亦然', () => {
    const state = newGame(options)
    const before = generateResident(state, NPC_TEMPLATES.home_aran)
    const original = structuredClone(rules)
    try {
      rules.aptitude = [{ tier: 'fixed', weight: 1, min: 250, max: 250 }]
      const gifted = generateResident(state, NPC_TEMPLATES.home_aran)
      expect(gifted.stats).not.toEqual(before.stats)
      expect(gifted.gold).toBe(before.gold)
      rules.aptitude = original.aptitude
      rules.wealth = [{ tier: 'fixed', weight: 1, min: 25, max: 25 }]
      const poor = generateResident(state, NPC_TEMPLATES.home_aran)
      expect(poor.gold).not.toBe(before.gold)
      expect(poor.stats).toEqual(before.stats)
    } finally {
      Object.assign(rules, original)
    }
    const samples = Array.from({ length: 10000 }, (_, i) => residentFactors(state, 'test-' + i))
    for (const [key, tiers] of [['aptitude', rules.aptitude], ['wealth', rules.wealth]] as const) {
      const total = tiers.reduce((sum, band) => sum + band.weight, 0)
      for (const band of tiers) {
        const selected = samples.map(sample => sample[key]).filter(draw => draw.tier === band.tier)
        expect(selected.length).toBeGreaterThan(0)
        expect(Math.abs(selected.length / samples.length - band.weight / total)).toBeLessThan(.02)
        expect(selected.every(f => f.multiplier >= band.min / 100 && f.multiplier <= band.max / 100)).toBe(true)
      }
    }
    expect(samples.some(s => s.aptitude.tier === 'genius' && s.wealth.tier === 'poor')).toBe(true)
    expect(samples.some(s => s.aptitude.tier === 'below' && s.wealth.tier === 'extreme')).toBe(true)
  })

  it('四项属性均合法，最终资源只由正式公式计算，所有穿戴与能力满足条件', () => {
    for (const npc of Object.values(newGame(options).npcs)) {
      const derivedStats = derived(npc)
      expect(npc.hp).toBe(traitScale(npc, 'maxHP', 35 + 4 * npc.stats.STR + 2 * npc.stats.AGI, 1))
      expect(npc.mp).toBe(traitScale(npc, 'maxMP', 10 + 3 * npc.stats.INT + 2 * npc.stats.SPI, 1))
      expect(npc.sp).toBe(derivedStats.maxSP)
      expect(npc.gold).toBeLessThanOrEqual(rules.goldCap)
      expect(STATS.every(stat => Number.isInteger(npc.stats[stat]) && npc.stats[stat] >= 1 &&
        npc.stats[stat] <= BALANCE.training.specialistCap)).toBe(true)
      for (const [slot, key] of Object.entries(npc.equipment)) {
        expect(itemSlot(ITEMS[key])).toBe(slot)
        expect(statRequirementError(npc, ITEMS[key].requirements)).toBeUndefined()
        expect(npc.inventory?.[key]).toBeUndefined()
      }
      const learned = [...npc.spells, ...npc.skills!]
      expect(new Set(learned).size).toBe(learned.length)
      for (const id of learned) {
        const skill = SKILLS[id]
        expect(statRequirementError(npc, skill.requiredStats)).toBeUndefined()
        expect(derivedStats.equipmentTags).toEqual(expect.arrayContaining(skill.requiredTags ?? []))
        expect(skill.resourceCost).toBeLessThanOrEqual(skill.resourceType === 'mp' ? npc.mp : npc.sp!)
      }
    }
  })

  it('保留剧情指定属性、装备和法术，未达衰老年龄的居民属性不因生日而变化', () => {
    const state = newGame(options)
    const npc = generateResident(state, { ...NPC_TEMPLATES.home_yin, stats: { STR: 4, INT: 24 },
      equipment: { mainHand: 'staff', body: 'cloth' }, spells: ['ward'] })
    expect(npc.stats).toMatchObject({ STR: 4, INT: 24 })
    expect(npc.equipment).toMatchObject({ mainHand: 'staff', body: 'cloth' })
    expect(npc.spells).toContain('ward')
    expect(npc.stats.SPI).toBeGreaterThanOrEqual(15)
    npc.birthHour = -40 * 8640
    state.npcs[npc.id] = npc
    advanceAging(state, () => {}, () => {})
    expect(npc.stats.STR).toBe(4)
  })

  it('新居民使用新身份独立抽取，存读档前后补员结果相同且不改死者', () => {
    const state = newGame(options)
    const dead = state.npcs.home_aran
    Object.assign(dead, { alive: false, status: 'dead', hp: 0, inventory: {}, equipment: {}, gold: 0 })
    state.worldHour = 8640
    const original = structuredClone(dead)
    const second = reload(state)
    for (const copy of [state, second]) {
      const prior = copy.rngState
      expect(replenishPopulation(copy)).toBe(1)
      expect(replenishPopulation(copy)).toBe(0)
      expect(copy.rngState).toBe(prior)
      expect(copy.npcs.home_aran).toEqual(original)
      const resident = copy.npcs['settler/2/home_aran']
      expect(resident.name).not.toBe(dead.name)
      expect(resident.equipment.mainHand).toBeDefined()
      expect(resident.inventory).toBeDefined()
      expect(resident.gold).toBeGreaterThan(0)
      expect(resident.stats).not.toEqual(dead.stats)
    }
    expect(reload(state).npcs).toEqual(second.npcs)
  })

  it('用掉和卖出的开局物品在解散、重招、日程推进和读档后仍已移除', () => {
    let state = newGame({ ...options, worldMode: 'classic', seed: 7 })
    const npcId = 'home_tovin', itemId = 'ember_date'
    const send = (cmd: Command) => {
      const result = dispatch(state, cmd)
      if (!result.ok) throw Error(result.error)
      state = result.state
    }
    expect(state.npcs[npcId].inventory?.[itemId]).toBe(2)
    send({ type: 'RECRUIT', npcId })
    const gold = state.npcs[npcId].gold
    state.npcs[npcId].sp = 1
    send({ type: 'USE_ITEM', actorId: npcId, itemId })
    expect(state.npcs[npcId].sp).toBeGreaterThan(1)
    expect(state.npcs[npcId].inventory?.[itemId]).toBe(1)
    send({ type: 'SELL_ITEM', actorId: npcId, itemId })
    const paid = state.npcs[npcId].gold
    expect(paid).toBeGreaterThan(gold)
    for (const type of ['DISMISS', 'RECRUIT', 'DISMISS'] as const) {
      send({ type, npcId })
      expect(state.npcs[npcId].inventory?.[itemId]).toBeUndefined()
      expect(state.npcs[npcId].gold).toBe(paid)
    }
    send({ type: 'WAIT', days: 7 })
    expect(reload(state).npcs[npcId].inventory?.[itemId]).toBeUndefined()
  })

  it('旧档保留手动变更和空包，缺失的可选字段不触发重掷', () => {
    const state = newGame(options)
    const npc = state.npcs.home_aran
    Object.assign(npc, { equipment: { mainHand: 'staff' }, inventory: {}, stats: { STR: 18, AGI: 12, INT: 24, SPI: 13 },
      skills: ['brace'], spells: ['spark'], hp: 7, mp: 5, sp: 4, gold: 567, stealthLevel: 6 })
    const before = structuredClone(npc)
    const empty = state.npcs.home_yin
    delete empty.inventory
    delete empty.stealthLevel
    delete empty.skills
    initializeLegacyWorld(state)
    const loaded = reload(state)
    expect(loaded.npcs[npc.id]).toEqual(before)
    expect(loaded.npcs[empty.id].inventory).toBeUndefined()
    expect(loaded.npcs[empty.id].skills).toEqual([])
    expect(loaded.npcs[empty.id].stealthLevel).toBe(0)
  })

  it('潜行与实战使用正在交互的居民，预览与菜单不重掷', () => {
    const state = newGame(options)
    const target = state.npcs.home_aran
    const before = structuredClone(state)
    const { base, agilityFactor, minChance, maxChance } = BALANCE.stealth
    expect(stealthPreview(state, target.id, 'theft')?.chance).toBe(
      clamp(base.theft + (state.player.stats.AGI - target.stats.AGI) * agilityFactor, minChance, maxChance))
    expect(theftItems(state, target.id)).toEqual(Object.entries(target.inventory!))
    expect(state).toEqual(before)
    const result = dispatch(state, { type: 'NPC_ACTION', action: 'assault', npcId: target.id })
    if (!result.ok) throw Error(result.error)
    expect(result.state.combat?.enemies.find(unit => unit.npcId === target.id)).toMatchObject({
      ...derived(target), hp: target.hp, mp: target.mp, sp: target.sp, agi: target.stats.AGI, skills: target.skills, spells: target.spells,
    })
  })
})
