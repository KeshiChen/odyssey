import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BALANCE, NODES, SKILLS } from '../src/content/catalog'
import { dispatch, newGame } from '../src/core/game'
import { changeAffinity, derived, grantPotential, trainQuote, trapTrainingQuote } from '../src/core/shared'
import { skillPotential, teachableSkills } from '../src/core/skill-learning'
import type { Actor, Command, GameState } from '../src/core/types'
import { stealthPreview, stealthTrainingQuote } from '../src/systems/stealth'
import { canGainTrait, TRAITS, traitText, validateTraitDefinitions } from '../src/systems/traits'
import { Facilities, RecruitPreview, type FacilityName } from '../src/ui/Facilities'
import { Traits } from '../src/ui/Traits'

const start = () => newGame({ name: '行舟', origin: 'warrior', seed: 7, dynamicWorld: false })
const noAction = (): never => { throw Error('仅查看时不应派发命令') }
const render = (state: GameState, screen: FacilityName) => renderToStaticMarkup(
  <Facilities state={state} screen={screen} send={noAction} onLocate={noAction} onLeave={noAction} />,
)
function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw Error(result.error)
  return result.state
}
function innate(actor: Actor, ...ids: string[]) {
  actor.traits = ids.map(id => ({ id, source: 'innate', hour: 0 }))
  actor.sp = derived(actor).maxSP
}
describe('特质定义和角色界面', () => {
  it('36 项定义、正负成本、互斥和仅后天获得的限制', () => {
    expect(Object.keys(TRAITS)).toHaveLength(36)
    for (const def of Object.values(TRAITS)) {
      expect(traitText(def)).not.toMatch(/undefined|NaN/)
      const actor = { traits: [{ id: def.id, hour: 0, source: 'innate' as const }] }
      for (const source of def.sources) expect(canGainTrait(actor, def.id, source)).toBe(false)
      for (const other of def.conflicts) {
        expect(TRAITS[other].conflicts).toContain(def.id)
        expect(canGainTrait(actor, other, 'character_creation')).toBe(false)
      }
      if (def.creationCost !== null) expect(Math.sign(def.creationCost)).toBe(def.kind === 'negative' ? -1 : 1)
    }
    for (const id of ['veteran', 'survivor', 'trauma', 'seasoned_trader']) {
      expect(canGainTrait({}, id, 'character_creation')).toBe(false)
      expect(canGainTrait({}, id, 'innate')).toBe(false)
      expect(TRAITS[id].creationCost).toBeNull()
    }
    expect(canGainTrait({}, 'made_up', 'experience')).toBe(false)
  })
  it('无效引用、重复编号、单向冲突、错误修正和错误点数均不能启用', () => {
    const table = Object.values(TRAITS)
    const bad = (value: object) => expect(() => validateTraitDefinitions([{ ...table[0], ...value }, ...table.slice(1)])).toThrow()
    bad({ id: table[1].id })
    bad({ conflicts: ['missing'] })
    bad({ conflicts: ['robust'] })
    bad({ effects: { undefinedEffect: 1 } })
    bad({ effects: { attack: NaN } })
    bad({ creationCost: -1 })
    bad({ creationCost: null })
  })
  it('种子 7 能在酒馆预览托温，招募及详情保留实际战力，查看不消耗随机数', () => {
    const state = start()
    const npc = state.npcs.home_tovin
    const before = structuredClone(state)
    const html = renderToStaticMarkup(<RecruitPreview npc={npc} />)
    expect(html).toContain('天生神力')
    expect(html).toContain('平易近人')
    expect(html).toContain('物理攻击 +15%')
    expect(html).toContain('正面 · 天生')
    expect(state).toEqual(before)
    expect(state.player.traits ?? []).toEqual([])
    state.gold = 500
    const next = play(state, { type: 'RECRUIT', npcId: npc.id })
    expect(next.npcs[npc.id].traits).toEqual(npc.traits)
    expect(derived(npc).attack).toBe(Math.round(derived({ ...npc, traits: [] }).attack * 115 / 100))
    innate(next.player, 'glass_cannon', 'frail')
    expect(render(next, 'party')).toContain('混合 · 天生')
    expect(render(next, 'party')).toContain('负面 · 天生')
    expect(renderToStaticMarkup(<Traits actor={{}} />)).toContain('特质 · 暂无')
  })
})
describe('个人潜能与课程报价', () => {
  it('潜能奖励只修正一次，队伍成员使用个人系数', () => {
    const state = start()
    innate(state.player, 'gifted')
    const npc = state.npcs.home_aran
    innate(npc, 'slow_learner')
    const before = npc.potential
    expect(grantPotential(state, 20)).toBe(24)
    expect(grantPotential(state, 20, npc)).toBe(17)
    expect(grantPotential(state, 0)).toBe(0)
    expect(state.player.potential).toBe(24)
    expect(state.player).not.toHaveProperty('lifetimeXP')
    expect(npc.potential).toBe(before + 17)
  })
  it('属性与冒险技能训练都按个人减免，实际扣款与报价一致', () => {
    const state = start()
    state.gold = state.player.potential = 500
    state.location = { kind: 'town', nodeId: 'oak' }
    const raw = trainQuote(state.player, 'AGI')
    const field = trapTrainingQuote(state, state.player)
    const stealth = stealthTrainingQuote(state, state.player)
    innate(state.player, 'poor_student')
    expect(trainQuote(state.player, 'AGI').potential).toBe(Math.round(raw.potential * 115 / 100))
    innate(state.player, 'diligent')
    const quote = trainQuote(state.player, 'AGI')
    expect(quote.potential).toBe(Math.round(raw.potential * 85 / 100))
    expect(trapTrainingQuote(state, state.player).potential).toBe(Math.round(field.potential * 85 / 100))
    expect(stealthTrainingQuote(state, state.player).potential).toBe(Math.round(stealth.potential * 85 / 100))
    expect(render(state, 'training')).toContain(quote.gold + ' G · ' + quote.potential + ' 潜能')
    const next = play(state, { type: 'TRAIN_STAT', stat: 'AGI' })
    expect(next.player.potential).toBe(500 - quote.potential)
    expect(next.player.traitProgress?.counters).toEqual({ training: 1 })
    expect(next.gold).toBe(500 - quote.gold)
  })
  it.each([['quick_combo', 'martial_genius'], ['spark', 'magic_talent']])('%s 学习者同时支付折后潜能与原金币学费', (skillId, trait) => {
    const state = start()
    const npc = state.npcs.home_aran
    state.partyIds = [npc.id]
    npc.status = 'party'
    npc.skills = []
    npc.spells = []
    npc.stats = { STR: 24, AGI: 24, INT: 24, SPI: 24 }
    npc.potential = npc.gold = 500
    const skill = SKILLS[skillId]
    const site = Object.values(NODES).find(node => teachableSkills({ ...state, location: { kind: 'town', nodeId: node.id } }).includes(skill))!
    state.location = { kind: 'town', nodeId: site.id }
    const multiplier = skillId === 'spark' ? 2 : 1
    const cost = Math.round(skill.learnCost * multiplier * .8)
    innate(npc, trait)
    expect(skillPotential(npc, skill)).toBe(cost)
    expect(skillPotential(npc, { ...skill, learnCost: 1 })).toBe(multiplier)
    expect(skillPotential(state.player, skill)).toBe(skill.learnCost * multiplier)
    const cmd = { type: 'LEARN_SKILL', skillId, actorId: npc.id } as const
    const current = play(state, cmd)
    expect(current.npcs[npc.id]).toMatchObject({ potential: 500 - cost, gold: 500 - skill.learnCost })
    expect(current.player.potential).toBe(state.player.potential)
    expect(current.gold).toBe(state.gold)
    npc.potential = cost - 1
    expect(dispatch(state, cmd).ok).toBe(false)
  })
})
describe('潜行与交际', () => {
  it('在比较所有人的概率前应用警觉与执行者特质，只奖励真正的执行者', () => {
    const state = start()
    const npc = state.npcs.home_aran
    const target = state.npcs.home_yin
    npc.status = 'party'
    state.partyIds = [npc.id]
    npc.stealthLevel = 0
    npc.stats.AGI = state.player.stats.AGI - 1
    target.stats.AGI = state.player.stats.AGI
    target.inventory = { potion: 1 }
    innate(target, 'alert')
    innate(npc, 'pickpocket', 'silent_killer')
    state.rngState = 1
    const before = structuredClone(state)
    for (const action of ['theft', 'assassinate'] as const) {
      expect(stealthPreview(state, target.id, action)).toEqual({
        actorId: npc.id, chance: BALANCE.stealth.base[action] - BALANCE.stealth.agilityFactor,
      })
    }
    expect(state).toEqual(before)
    const next = play(state, { type: 'NPC_ACTION', npcId: target.id, action: 'theft', itemId: 'potion' })
    expect(next.npcs[npc.id].traitProgress?.counters.theft).toBe(1)
    expect(next.player.traitProgress).toBeUndefined()
    innate(npc)
    expect(stealthPreview(state, target.id, 'theft')?.actorId).toBe('player')
  })
  it('赠礼与通用好感加成相加，负面变化不修正，同日不刷经历', () => {
    const state = start()
    const npc = state.npcs.home_aran
    npc.affinity = 0
    innate(state.player, 'friendly', 'generous')
    changeAffinity(state, npc.id, 10, '交谈')
    expect(npc.affinity).toBe(12)
    changeAffinity(state, npc.id, 10, '礼物', true)
    expect(npc.affinity).toBe(27)
    changeAffinity(state, npc.id, -10, '失约')
    expect(npc.affinity).toBe(17)
    innate(state.player, 'awkward')
    changeAffinity(state, npc.id, 10, '交谈')
    expect(npc.affinity).toBe(25)
    const after = play(state, { type: 'TALK', npcId: npc.id })
    expect(play(after, { type: 'GIFT', npcId: npc.id, itemId: 'potion' }).player.traitProgress?.counters.social).toBe(1)
  })
})
