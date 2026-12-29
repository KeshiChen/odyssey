import { describe, expect, it } from 'vitest'
import { NPC_TEMPLATES } from '../src/content/catalog'
import { dispatch, newGame } from '../src/core/game'
import { derived } from '../src/core/shared'
import { replenishPopulation } from '../src/systems/population'
import { recruitmentCost } from '../src/systems/recruitment'
import { generateResident, residentProfession } from '../src/systems/resident-generation'
import { generateTraits } from '../src/systems/trait-generation'
import { TRAITS } from '../src/systems/traits'
import { validateWorldSnapshot } from '../src/world/world-validation'
import { streamSeed } from '../src/world/generation-rng'

const options = { name: '旅人', origin: 'warrior', seed: 42, worldSeed: 42, worldSize: 'standard' } as const

describe('居民先天特质', () => {
  it.each(['classic', 'random'] as const)('%s 不改变旧版身份、属性、财富、装备与技能随机流', worldMode => {
    const state = newGame({ ...options, worldMode })
    const npcs = Object.values(state.npcs)
    const residents = npcs.map(n => [n.id, n.name, n.birthHour, n.gender, n.role, n.origin, n.stats,
      n.personality, n.equipment, n.inventory, n.gold, n.skills, n.spells, n.stealthLevel, n.trapTraining])
    // Recorded in v0.10.0 at cf0d9e8. Derived resources can legitimately differ.
    expect(streamSeed(1, JSON.stringify(residents))).toBe(worldMode === 'classic' ? 1981916640 : 960338288)
    expect(state.player.traits ?? []).toEqual([])
    const rngState = state.rngState
    for (const n of npcs.reverse()) {
      const traits = generateTraits(state, n.id, residentProfession(n), undefined, n)
      expect(n.traits).toEqual(traits)
      expect(traits.length).toBeLessThanOrEqual(4)
      expect(new Set(traits.map(t => t.id)).size).toBe(traits.length)
      for (const t of traits) {
        expect(t).toMatchObject({ source: 'innate', hour: 0 })
        expect(TRAITS[t.id].sources).toContain('innate')
        expect(TRAITS[t.id].conflicts.some(other => traits.some(entry => entry.id === other))).toBe(false)
      }
    }
    expect(state.rngState).toBe(rngState)
  })

  it('不受随机世界初始混乱度和冒险种子影响', () => {
    const traits = (seed: number, initialChaos: number) => Object.values(newGame({
      ...options, seed, initialChaos, worldMode: 'random',
    }).npcs).map(n => [n.id, n.traits])
    expect(traits(1, 0)).toEqual(traits(999, 100))
  })

  it('职业与性格影响偏好，跨职业特质仍可出现', () => {
    const context = { seed: 9, worldHour: 0 }
    const ids = Array.from({ length: 1200 }, (_, i) => 'test-' + i)
    const count = (job: string, key: string, profit = false) => ids.filter(id =>
      generateTraits(context, id, job, undefined, { origin: 'scholar', personality: profit ? ['逐利'] : [] })
        .some(t => t.id === key)).length
    expect(count('warrior', 'business')).toBeGreaterThan(0)
    expect(count('merchant', 'business')).toBeGreaterThan(count('warrior', 'business') * 2)
    expect(count('merchant', 'business', true)).toBeGreaterThan(count('merchant', 'business'))
    expect(count('warrior', 'robust')).toBeGreaterThan(count('merchant', 'robust') * 1.5)
  })

  it('允许剧情指定或明确留空，拒绝重复、冲突与仅可后天获得的特质', () => {
    const state = newGame(options)
    const resident = (...innateTraits: string[]) => generateResident(state, { ...NPC_TEMPLATES.home_aran, innateTraits })
    const neutral = resident()
    const robust = resident('robust')
    expect(neutral.traits).toEqual([])
    expect(robust.traits).toEqual([{ id: 'robust', source: 'innate', hour: 0 }])
    expect(robust).not.toHaveProperty('innateTraits')
    expect(robust.hp).toBe(Math.round(neutral.hp * 1.2))
    expect(recruitmentCost(robust)).toBe(recruitmentCost(neutral) + 2)
    expect({ ...robust, traits: [], hp: neutral.hp }).toEqual(neutral)
    for (const ids of [['robust', 'robust'], ['robust', 'frail'], ['survivor'], ['unknown']]) {
      expect(() => resident(...ids)).toThrow(/特质/)
    }
  })

  it('随机世界模板也检查特质合法性', () => {
    const world = newGame({ ...options, worldMode: 'random' }).world!
    const template = Object.values(world.npcTemplates)[0]
    template.innateTraits = ['nimble']
    expect(validateWorldSnapshot(world)).toBe(true)
    template.innateTraits.push('clumsy')
    expect(validateWorldSnapshot(world)).toBe(false)
  })

  it('年度补员按新身份和当前时刻生成，不复制故人的特质', () => {
    const state = newGame(options)
    const dead = state.npcs.home_aran
    Object.assign(dead, { status: 'dead', hp: 0, alive: false })
    state.worldHour = 8640
    expect(replenishPopulation(state)).toBe(1)
    const npc = state.npcs['settler/2/home_aran']
    expect(npc.traits).toEqual(generateTraits(state, npc.id, residentProfession(npc), undefined, npc))
    expect(npc.traits).toHaveLength(4)
    expect(npc.traits).not.toEqual(dead.traits)
    expect(npc.traits?.every(t => t.hour === state.worldHour)).toBe(true)
    expect(npc.hp).toBe(derived(npc).maxHP)
  })

  it('经典世界种子 7 的托温实付与预览一致，招募后攻击和先天特质不变', () => {
    const state = newGame({ name: '旅人', origin: 'warrior', seed: 7 })
    const npc = state.npcs.home_tovin
    expect(npc.traits?.map(t => t.id)).toEqual(['strong_arm', 'friendly'])
    expect(derived({ ...npc, traits: [] }).attack).toBe(50)
    const result = dispatch(state, { type: 'RECRUIT', npcId: npc.id })
    if (!result.ok) throw Error(result.error)
    expect(result.state.gold).toBe(state.gold - recruitmentCost(npc))
    expect(derived(result.state.npcs[npc.id]).attack).toBe(58)
    expect(result.state.npcs[npc.id].traits).toEqual(npc.traits)
  })
})
