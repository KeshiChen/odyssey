import { describe, expect, it } from 'vitest'
import { BALANCE, NPC_TEMPLATES, ORIGINS, SKILLS, SPELLS } from '../src/content/catalog'
import rules from '../src/content/resident-skills.json'
import { newGame } from '../src/core/game'
import { derived } from '../src/core/shared'
import type { NPC } from '../src/core/types'
import { generateResidentSkills } from '../src/systems/resident-skills'
import { randomStream, streamSeed } from '../src/world/generation-rng'
import { isFactionSkill } from '../src/world/politics-content'

const state = newGame({ name: '晨光', origin: 'ranger', seed: 142, worldMode: 'classic' })
const professions = Object.keys(rules.professions)

function sample(profession: string, seed: number, aptitude = 1, overrides: Partial<NPC> = {}, expandedArsenal = true) {
  const npc: NPC = {
    ...state.npcs.home_yin, stats: { STR: 24, AGI: 24, INT: 24, SPI: 24 },
    equipment: { mainHand: 'sword' }, spells: [], skills: [], stealthLevel: 0, trapTraining: false,
    ...overrides,
  }
  const game = { ...state, settings: { ...state.settings, expandedArsenal } }
  generateResidentSkills(game, npc, profession, aptitude, randomStream(streamSeed(seed, 'skills')))
  return npc
}

describe('居民初始技能', () => {
  it('同一随机流可复现，保留出身与指定技能，不重复授予', () => {
    const before = structuredClone(state)
    const fixed = { spells: ['spark', 'ward', 'spark'], skills: ['brace'], trapTraining: true, stealthLevel: 6 }
    const npc = sample('mage', 151, 2, fixed)
    expect(npc).toEqual(sample('mage', 151, 2, fixed))
    expect(npc.spells.slice(0, 2)).toEqual(['spark', 'ward'])
    expect(new Set(npc.spells).size).toBe(npc.spells.length)
    expect(npc.skills).toContain('brace')
    expect(npc.stealthLevel).toBe(6)
    expect(npc.trapTraining).toBe(true)
    expect(state).toEqual(before)
  })

  it('低资质居民保留全部指定法术，即使只达到施法属性下限也有足够魔力', () => {
    const spells = new Set([...Object.values(ORIGINS), ...Object.values(NPC_TEMPLATES)].flatMap(t => t.spells ?? []))
    for (const id of spells) {
      const spell = SKILLS[id]
      const stats = { STR: 1, AGI: 1, INT: 1, SPI: 1, ...spell.requiredStats }
      const npc = sample('scholar', 5, 0.7, { stats, spells: [id] })
      expect(npc.spells).toContain(id)
      expect(derived(npc).maxMP).toBeGreaterThanOrEqual(spell.resourceCost)
    }
  })

  it('各职业与跨职业池只引用有效的非专属技能，未开启扩展战斗时只生成基础法术', () => {
    for (const pool of [...Object.values(rules.professions).map(profile => profile.pool), rules.crossPool]) {
      for (const [id, weight] of Object.entries(pool)) {
        expect(SKILLS[id]?.id).toBe(id)
        expect(weight).toBeGreaterThan(0)
        expect(isFactionSkill(id)).toBe(false)
      }
    }
    for (const profession of professions) {
      for (let i = 0; i < 20; i++) {
        const npc = sample(profession, i, 2.5, {}, false)
        expect(npc.skills).toEqual([])
        expect(npc.spells.every(id => SPELLS[id])).toBe(true)
      }
    }
  })

  it('尊重属性、装备及资源要求，初始体力和魔力尚未填充时也能正确分配', () => {
    const novice = { stats: { STR: 5, AGI: 5, INT: 5, SPI: 5 } }
    const learned = new Set<string>()
    for (const profession of professions) {
      const unqualified = sample(profession, 123, 2.5, novice)
      expect([...(unqualified.skills ?? []), ...unqualified.spells]).toEqual([])
      for (let i = 0; i < 32; i++) {
        const npc = sample(profession, i, 2.5, { mp: 0, sp: 0 })
        const stats = derived(npc)
        const ids = [...npc.skills!, ...npc.spells]
        expect(new Set(ids).size).toBe(ids.length)
        expect(npc.stealthLevel).toBeLessThanOrEqual(BALANCE.stealth.training.maxLevel)
        for (const id of ids) {
          learned.add(id)
          const skill = SKILLS[id]
          expect(skill.kind).toBe(npc.skills!.includes(id) ? 'physical' : 'spell')
          expect(skill.requiredTags?.every(tag => stats.equipmentTags.includes(tag)) ?? true).toBe(true)
          expect(skill.resourceCost).toBeLessThanOrEqual(skill.resourceType === 'mp' ? stats.maxMP : stats.maxSP)
        }
      }
    }
    expect(learned.has('riposte')).toBe(true)
    expect(learned.has('quick_shot')).toBe(false)
  })

  it('同等属性下武者偏武技、法师偏法术、游侠偏潜行与解除陷阱，高资质者一般习得更多技能', () => {
    const group = (profession: string, aptitude = 1) =>
      Array.from({ length: 512 }, (_, seed) => sample(profession, seed, aptitude))
    const warriors = group('warrior')
    const mages = group('mage')
    const rangers = group('ranger')
    const count = (group: NPC[]) => group.reduce((sum, npc) => sum + npc.skills!.length + npc.spells.length, 0)
    expect(warriors.filter(npc => npc.skills!.length).length).toBeGreaterThan(320)
    expect(mages.filter(npc => npc.spells.length).length).toBeGreaterThan(320)
    expect(rangers.filter(npc => npc.stealthLevel).length).toBeGreaterThan(200)
    expect(rangers.filter(npc => npc.trapTraining).length).toBeGreaterThan(180)
    expect(mages.filter(npc => npc.trapTraining || npc.stealthLevel).length).toBeLessThan(160)
    const cross = warriors.filter(npc => npc.spells.length).length
    expect(cross).toBeGreaterThan(0)
    expect(cross).toBeLessThan(50)
    expect(count(group('warrior', 2))).toBeGreaterThan(count(group('warrior', 0.8)) * 2)
  })
})
