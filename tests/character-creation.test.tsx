import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BALANCE, ORIGINS } from '../src/content/catalog'
import { newGame } from '../src/core/game'
import { derived, STATS } from '../src/core/shared'
import type { CharacterCreationBuild, Stats } from '../src/core/types'
import {
  attributeAdjustment, attributeCost, creationEligible, emptyBuild, evaluateBuild, randomBuild, startingActor, toggleTrait,
} from '../src/systems/character-creation'
import { TRAITS } from '../src/systems/traits'
import { Attributes, BudgetSummary, CharacterBuilder, CharacterPreview, TraitChoices } from '../src/ui/CharacterBuilder'

const options = { name: '远帆', origin: 'mage', seed: 7, gender: '非二元', appearance: '斗篷' }
const build = (stats: Partial<Stats>, ...traitIds: string[]) => ({
  attributeBonuses: { ...emptyBuild().attributeBonuses, ...stats }, traitIds,
})
function quote(proposal: CharacterCreationBuild) {
  const result = evaluateBuild('mage', proposal)
  if (!result.valid) throw Error(result.reason)
  return result.quote
}

describe('创建潜力点', () => {
  it('按完整加点重算各档费用，撤销时按最后一级的费用返还', () => {
    const prices = [0, 1, 2, 3, 4, 5, 7, 9, 11, 14, 17]
    expect(prices.map((_, i) => attributeCost(i))).toEqual(prices)
    let current: CharacterCreationBuild = build({}, 'frail')
    for (let i = 1; i <= 10; i++) {
      const increment = attributeAdjustment('mage', current, 'STR', 1)
      expect(increment).toMatchObject({ price: prices[i] - prices[i - 1], reason: undefined })
      expect(quote(increment.build).remainingPoints).toBe(18 - prices[i])
      expect(attributeAdjustment('mage', increment.build, 'STR', -1)).toEqual({ build: current, price: increment.price, reason: undefined })
      current = increment.build
    }
    expect(attributeAdjustment('mage', current, 'STR', 1).build).toBe(current)
    expect(attributeAdjustment('mage', current, 'AGI', -1).build).toBe(current)
    expect(toggleTrait('mage', current, 'frail')).toEqual({ build: current, reason: '请先撤销部分属性或正面特质分配。' })
  })
  it.each([-1, 0.5, 11, NaN, Infinity])('拒绝非法加点 %s', n => {
    expect(() => attributeCost(n)).toThrow()
    for (const stat of STATS) expect(evaluateBuild('mage', build({ [stat]: n })).valid).toBe(false)
  })
  it('按配置发现可选特质并同时结算正面、负面和混合特质', () => {
    const list = Object.values(TRAITS).filter(creationEligible)
    expect(['positive', 'negative', 'mixed'].map(k => list.filter(t => t.kind === k).length)).toEqual([21, 10, 1])
    const selected = build({ STR: 3 }, 'strong_arm', 'frail', 'glass_cannon')
    expect(quote(selected)).toMatchObject({ negativeRefund: 3, traitCost: 6, remainingPoints: 9, negative: 1, positiveAndMixed: 2 })
    const remove = toggleTrait('mage', selected, 'frail')
    expect(quote(remove.build).remainingPoints).toBe(6)
    expect(quote(toggleTrait('mage', remove.build, 'frail').build)).toEqual(expect.objectContaining({ remainingPoints: 9 }))
    expect(quote(build({ STR: 10, AGI: 6, INT: 1 }, 'slow_learner', 'frail', 'clumsy')))
      .toMatchObject({ attributeCost: 25, remainingPoints: 0, negativeRefund: 10 })
  })
  it.each([
    [build({ STR: 10 }), '创建潜力点不足'],
    [build({}, 'frail', 'frail'), '重复'],
    [build({}, 'robust', 'frail'), '互斥'],
    [build({}, 'frail', 'robust'), '互斥'],
    [build({}, 'slow_learner', 'frail', 'unlucky'), '返还上限'],
    [build({}, 'lost', 'clumsy', 'frail', 'awkward'), '负面特质数量'],
    [build({}, 'generous', 'alert', 'navigator', 'energetic', 'friendly', 'glass_cannon'), '混合特质数量'],
    [build({}, 'unknown'), '不存在'],
    ...['veteran', 'survivor', 'trauma', 'seasoned_trader'].map(id => [build({}, id), '只能在冒险中获得'] as const),
  ] as const)('非法提案不给予任何点数 %#', (proposal, message) => {
    expect(evaluateBuild('mage', proposal)).toMatchObject({ valid: false, reason: expect.stringContaining(message) })
    expect(() => newGame({ ...options, build: proposal })).toThrow(message)
  })
  it('拒绝伪造余额、缺项与未知出身', () => {
    for (const value of [null, {}, { ...emptyBuild(), remainingPoints: 99 }, { ...emptyBuild(), attributeBonuses: {} },
      { ...emptyBuild(), traitIds: [null] }, { ...emptyBuild(), attributeBonuses: { ...emptyBuild().attributeBonuses, AGI: '2' } }]) {
      expect(evaluateBuild('mage', value).valid).toBe(false)
      expect(() => newGame({ ...options, build: value as CharacterCreationBuild })).toThrow()
    }
    expect(evaluateBuild('unknown', emptyBuild()).valid).toBe(false)
  })
})

describe('角色预览和新游戏', () => {
  it('快速开始与重置使用原始属性，旧调用方式及独立设置不变', () => {
    const start = { ...options, permadeath: true, dynamicWorld: false }
    const first = newGame(start)
    expect(newGame({ ...start, build: emptyBuild() })).toEqual(first)
    expect(first.settings).toMatchObject({ permadeath: true, dynamicWorld: false })
    expect(first.player).toMatchObject({ stats: ORIGINS.mage.stats, traits: [], potential: 0, gender: options.gender, appearance: options.appearance })
    expect(first.player.startingBuild).toBeUndefined()
    expect(quote(emptyBuild()).remainingPoints).toBe(15)
  })
  it.each(Object.keys(ORIGINS))('切换至 %s 时按原始出身重新装备及计算资源上限', origin => {
    const proposal = build({ STR: 3, SPI: 1 }, 'robust', 'mana_rich', 'energetic')
    const start = { ...options, origin, build: proposal }
    const preview = startingActor(start)
    const result = newGame(start)
    const actor = result.player
    expect(actor).toMatchObject(preview)
    expect(actor.equipment.mainHand).toBe(ORIGINS[origin].weapon)
    expect(actor.spells).toEqual(ORIGINS[origin].spells)
    expect(actor.stats.STR).toBe(ORIGINS[origin].stats.STR + 3)
    expect(actor.traits).toEqual(proposal.traitIds.map(id => ({ id, source: 'character_creation', hour: 0 })))
    const cap = derived(preview)
    expect(derived(actor)).toEqual(cap)
    expect(actor).toMatchObject({ hp: cap.maxHP, mp: cap.maxMP, sp: cap.maxSP, potential: 0 })
    expect(result.gold).toBe(BALANCE.start.gold)
    expect(result.worldHour).toBe(0)
    expect(result.history.some(e => e.type.startsWith('Trait'))).toBe(false)
    proposal.traitIds.length = 0
    proposal.attributeBonuses.SPI = 0
    expect(actor.startingBuild?.traitIds).toHaveLength(3)
    expect(actor.startingBuild?.attributeBonuses.SPI).toBe(1)
  })
  it('随机分配可重放，预览与构筑不干扰随机世界、居民、政治、市场及游戏随机流', () => {
    const start = { ...options, worldMode: 'random', worldSize: 'small', worldSeed: 7, initialChaos: 75 } as const
    const plain = newGame(start)
    const a = randomBuild('mage', 7)
    expect(a).toEqual(randomBuild('mage', 7))
    expect(a).not.toEqual(randomBuild('mage', 7, 1))
    expect(quote(a).remainingPoints).toBeLessThan(3)
    startingActor({ ...start, build: a })
    const custom = newGame({ ...start, build: a })
    expect(custom.world?.initialChaos).toBe(75)
    expect({ ...custom, player: plain.player }).toEqual(plain)
  })
  it('预览列出可用点数与各项费用，余点仅在未用完时提醒', () => {
    const current = quote(build({ STR: 3 }, 'robust', 'clumsy'))
    const budget = renderToStaticMarkup(<BudgetSummary quote={current}/>).replace(/<[^>]+>/g, '')
    for (const value of ['剩余 11 创建潜力点', '初始 15', '返还 3/10', '属性 −3', '特质 −4']) expect(budget).toContain(value)
    expect(renderToStaticMarkup(<BudgetSummary quote={current} confirm/>)).toContain('尚有 11 点创建潜力点未分配')
    expect(renderToStaticMarkup(<BudgetSummary quote={quote(build({ STR: 5, AGI: 5, INT: 5 }))} confirm/>)).toBe('')
  })
  it('生成世界前拒绝无效规模、开关或种子', () => {
    expect(() => newGame({ ...options, worldSize: 'unknown' as 'large' })).toThrow('世界设定')
    expect(() => newGame({ ...options, permadeath: 1 as unknown as boolean })).toThrow('世界设定')
    expect(() => newGame({ ...options, seed: -1 })).toThrow('世界种子')
  })
  it('四步创建页、属性控件、筛选、互斥原因和能力预览', () => {
    const wizard = renderToStaticMarkup(<CharacterBuilder replacingAuto={false} create={() => {}}/>)
    for (const text of ['世界设定', '基本信息', '角色构筑', '确认角色', '快速开始', '随机世界']) expect(wizard).toContain(text)
    const props = { origin: 'mage', build: build({ STR: 5 }, 'robust'), change: () => {} }
    const controls = renderToStaticMarkup(<Attributes {...props}/>)
    for (const text of ['撤销力量', '增加力量', '加点消耗 2', '撤销返还 1', '7 + 5']) expect(controls).toContain(text)
    const choices = renderToStaticMarkup(<TraitChoices {...props}/>)
    for (const text of ['正面', '负面', '混合', '已选择', '战斗', '成长', '旅行', '社交', '特殊', '与已选择特质互斥（强健）', '此特质只能在冒险中获得']) {
      expect(choices).toContain(text)
    }
    const preview = renderToStaticMarkup(<CharacterPreview actor={startingActor({ ...options, build: props.build })}/>)
    for (const text of ['最大生命', '暴击率', '行动值/秒', '格挡率', '初始装备', '→']) expect(preview).toContain(text)
  })
})
