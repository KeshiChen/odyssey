import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SKILLS } from '../src/content/catalog'
import { advanceTime, dispatch, newGame } from '../src/core/game'
import { learningCosts, learnSkill, skillLearningError, skillLearningQuote } from '../src/core/skill-learning'
import { trapTrainingQuote } from '../src/core/shared'
import type { Command, GameState } from '../src/core/types'
import { adulthoodHour, advanceDescendants } from '../src/systems/dynasty'
import { adjustFactionReputation, factionLearningQuote } from '../src/systems/politics'
import { stealthTrainingQuote } from '../src/systems/stealth'
import { Facilities } from '../src/ui/Facilities'
import { withLegacyChild } from './legacy-child'

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw Error(result.error)
  return result.state
}

function school(origin = 'warrior', dynamicWorld = false) {
  const state = newGame({ name: '云岚', origin, seed: 1284, dynamicWorld })
  state.location = { kind: 'town', nodeId: 'oak' }
  state.player.stats = { STR: 16, AGI: 16, SPI: 16, INT: 16 }
  state.gold = state.player.potential = 100
  return state
}

function withDeadline(days: number) {
  const initial = school('warrior', true)
  initial.location.nodeId = 'home'
  const { id } = Object.values(initial.quests).find(q => q.title === '送往白橡的信')!
  const state = play(initial, { type: 'ACCEPT_QUEST', questId: id })
  state.quests[id].deadlineHour = state.worldHour + days * 24
  state.location.nodeId = 'oak'
  return { state, id }
}

function addMage(state: GameState) {
  const npc = state.npcs.home_aran
  state.partyIds.push(npc.id)
  npc.status = 'party'
  npc.origin = 'mage'
  npc.skills = []
  npc.spells = []
  npc.traits = []
  npc.stats.INT = 16
  npc.gold = npc.potential = 28
  return npc
}

describe('按学员职业、特质与个人财产核价', () => {
  it.each([
    ['warrior', 'brace', '', 21, 21, 5],
    ['mage', 'brace', '', 21, 42, 10],
    ['mage', 'brace', 'martial_genius', 21, 34, 10],
    ['mage', 'firebolt', '', 28, 28, 5],
    ['warrior', 'firebolt', '', 28, 56, 10],
    ['warrior', 'firebolt', 'magic_talent', 28, 45, 10],
  ] as const)('%s 学习 %s，特质「%s」，报价和扣款一致', (origin, skillId, trait, gold, potential, days) => {
    const state = school(origin)
    if (trait) state.player.traits = [{ id: trait, source: 'character_creation', hour: 0 }]
    const skill = SKILLS[skillId]
    const before = structuredClone(state)
    expect(skillLearningQuote(state, state.player, skill)).toMatchObject({
      learnerId: state.player.id, skillId, eligible: true, isCrossClass: days === 10,
      goldCost: gold, potentialCost: potential, hours: days * 24,
    })
    expect(state).toEqual(before)
    const command = { type: 'LEARN_SKILL', skillId } as const
    const next = play(state, command)
    expect(next.worldHour - state.worldHour).toBe(days * 24)
    expect(next.gold).toBe(100 - gold)
    expect(next.player.potential).toBe(100 - potential)
    expect((skill.kind === 'physical' ? next.player.skills : next.player.spells)?.filter(id => id === skillId)).toHaveLength(1)
    expect(next.player.traitProgress?.counters.training).toBe(1)
    expect(dispatch(next, command)).toMatchObject({ ok: false, error: '已经习得。' })
  })

  it('初始法师力量为 7，达到 10 才可学习固守', () => {
    const state = newGame({ name: '云岚', origin: 'mage' })
    state.location = { kind: 'town', nodeId: 'oak' }
    state.gold = state.player.potential = 100
    expect(state.player.stats.STR).toBe(7)
    expect(skillLearningError(state, state.player, SKILLS.brace)).toContain('需要力量达到 10')
    expect(dispatch(state, { type: 'LEARN_SKILL', skillId: 'brace' }).ok).toBe(false)
    state.player.stats.STR = 10
    expect(skillLearningError(state, state.player, SKILLS.brace)).toBeUndefined()
  })

  it.each([[20, 100, '金币不足。'], [100, 20, '潜能不足。'], [0, 0, '金币与潜能不足。']] as const)(
    '金币 %i、潜能 %i 时即使使用旧支付参数也应拒绝、不计时、不动随机流', (gold, potential, error) => {
      const state = school()
      state.gold = gold
      state.player.potential = potential
      const before = structuredClone(state)
      for (const payment of ['gold', 'potential']) {
        const command = { type: 'LEARN_SKILL', skillId: 'brace', payment } as const
        expect(dispatch(state, command)).toEqual({ ok: false, error })
      }
      expect(learnSkill(state, state.player, SKILLS.brace, advanceTime)).toBe(error)
      expect(state).toEqual(before)
    },
  )

  it('旧法术命令仍需要个人潜能与完整课时；关闭扩展时不提供扩展课程', () => {
    const state = school()
    state.settings.expandedArsenal = false
    const cmd = { type: 'LEARN_SPELL', spellId: 'spark' } as const
    expect(dispatch(state, { type: 'LEARN_SKILL', skillId: 'firebolt' }).ok).toBe(false)
    state.player.potential = 39
    expect(dispatch(state, cmd)).toEqual({ ok: false, error: '潜能不足。' })
    state.player.potential = 40
    expect(play(state, cmd)).toMatchObject({ gold: 80, worldHour: 240, player: { potential: 0, spells: ['spark'] } })
  })

  it('旧法术命令指定学员时只扣该学员双资源，选错人不会转扣主角', () => {
    const state = school()
    const npc = addMage(state)
    const cmd = { type: 'LEARN_SPELL', spellId: 'spark', actorId: npc.id } as const
    expect(play(state, cmd)).toMatchObject({
      gold: 100, worldHour: 120, player: { potential: 100, spells: [] },
      npcs: { [npc.id]: { gold: 8, potential: 8, spells: ['spark'] } },
    })
    expect(dispatch(state, { ...cmd, actorId: 'unknown' }).ok).toBe(false)
    npc.potential = 0
    expect(dispatch(state, cmd)).toMatchObject({ ok: false, error: '潜能不足。' })
  })

  it('拒绝被强制转换为字符串的技能或组织标识，不扣费、不计时', () => {
    const state = play(school('warrior', true), { type: 'FACTION_ACTION', factionId: 'lantern_guard', action: 'join' })
    adjustFactionReputation(state, 'lantern_guard', 20)
    expect(factionLearningQuote(state, 'lantern_guard')?.eligible).toBe(true)
    expect(skillLearningQuote(state, state.player, SKILLS.brace).eligible).toBe(true)
    expect(skillLearningQuote(state, state.player, SKILLS.spark).eligible).toBe(true)
    const before = structuredClone(state)
    for (const command of [
      { type: 'LEARN_SKILL', skillId: ['brace'] },
      { type: 'LEARN_SPELL', spellId: ['spark'] },
      { type: 'FACTION_ACTION', factionId: ['lantern_guard'], action: 'learn' },
    ]) {
      expect(dispatch(state, command as unknown as Command).ok).toBe(false)
    }
    expect(state).toEqual(before)
  })

  it('学员使用自己的职业、钱包、潜能，不共享技能', () => {
    const state = school()
    const npc = addMage(state)
    const command = { type: 'LEARN_SKILL', actorId: npc.id, skillId: 'firebolt' } as const
    const next = play(state, command)
    expect(next).toMatchObject({ worldHour: 120, gold: 100, player: { potential: 100, spells: [] } })
    expect(next.npcs[npc.id]).toMatchObject({ gold: 0, potential: 0, spells: ['firebolt'] })
    npc.gold--
    expect(dispatch(state, command)).toMatchObject({ ok: false, error: '金币不足。' })
    expect(dispatch(state, { ...command, actorId: 'home_yin' }).ok).toBe(false)
    expect(dispatch(state, { ...command, actorId: 'unknown' }).ok).toBe(false)
  })

  it('多职业与通用课程、独立价格和缺少潜能学费的组织课程', () => {
    for (const origin of ['ranger', 'warrior']) {
      expect(learningCosts({ origin }, SKILLS.quick_combo).isCrossClass).toBe(false)
    }
    const actor = { origin: 'scholar' }
    expect(learningCosts(actor, SKILLS.battle_focus)).toMatchObject({ universal: true, hours: 120 })
    expect(learningCosts(actor, { ...SKILLS.brace, goldCost: 15, potentialCost: 22 })).toMatchObject({
      goldCost: 15, potentialCost: 44, hours: 240,
    })
    expect(learningCosts(actor, { ...SKILLS.guild_watch_guard, learnCost: 0 }, 31)).toMatchObject({
      goldCost: 31, potentialCost: 50, hours: 240,
    })
  })

  it.each(['LEARN_STEALTH', 'LEARN_TRAP_DISARM'] as const)('%s 保持原冒险课程价格与用时', type => {
    const state = school()
    const quote = (type === 'LEARN_STEALTH' ? stealthTrainingQuote : trapTrainingQuote)(state, state.player)
    expect(play(state, { type })).toMatchObject({ gold: 100 - quote.gold, worldHour: quote.hours, player: { potential: 100 - quote.potential } })
  })
})

describe('授课、世界时间与传承', () => {
  it('先交费，后随时间模拟委托、市场、居民、战争与家庭，到期才授予技能', () => {
    const { state, id } = withDeadline(7)
    state.marketState.oak.potion = 0
    state.dynasty.pregnancy = {
      parentId: state.dynasty.lineageId, coParentId: 'home_aran', homeNodeId: 'home', conceivedHour: 0, dueHour: 48,
    }
    const expected = structuredClone(state)
    expected.gold -= 28
    expected.player.potential -= 56
    advanceTime(expected, 240)
    const result = learnSkill(state, state.player, SKILLS.firebolt, (current, hours) => {
      expect(hours).toBe(240)
      expect(current.gold).toBe(72)
      expect(current.player.potential).toBe(44)
      advanceTime(current, hours)
      expect(current.player.spells).not.toContain('firebolt')
      expect(current.player.traitProgress?.counters.training).toBeUndefined()
    })
    expect(result).toBeUndefined()
    expect(state.player.spells).toContain('firebolt')
    expect(state.quests[id].status).toBe('expired')
    expect(state.marketState.oak.potion).toBeGreaterThan(0)
    expect(state.warfare?.lastDay).toBe(10)
    expect(state.dynasty.children[0].birthHour).toBe(48)
    for (const key of ['npcs', 'marketState', 'worldSimulation', 'warfare', 'dynasty', 'rngState'] as const) expect(state[key]).toEqual(expected[key])
  })

  it('学员寿终不退费、不授予技能、不记成功训练', () => {
    const state = school()
    const npc = addMage(state)
    npc.lifespanHour = 24
    const next = play(state, { type: 'LEARN_SKILL', actorId: npc.id, skillId: 'firebolt' })
    const deceased = next.npcs[npc.id]
    expect(deceased).toMatchObject({ alive: false, gold: 0, potential: 0, spells: [] })
    expect(deceased.traitProgress?.counters.training).toBeUndefined()
    expect(next.history.some(e => e.type === 'SpellLearned')).toBe(false)
  })

  it('主角中途离世，子女接续人生不继承未完成的课程', () => {
    const household = school()
    household.partner = { npcId: 'home_aran', sinceHour: 0, lastContactDay: 0, nodeId: 'home' }
    household.houses.home = { purchasedHour: 0, storage: {} }
    const state = withLegacyChild(household, '阿远', 'mage')
    const child = state.dynasty.children[0]
    child.birthHour -= adulthoodHour(child)
    advanceDescendants(state)
    state.player.lifespanHour = 48
    const prior = play(state, { type: 'LEARN_SKILL', skillId: 'brace' })
    expect(prior).toMatchObject({ worldHour: 48, ending: { type: 'old_age' }, gold: 79, player: { potential: 79 } })
    expect(prior.player.traitProgress?.counters.training).toBeUndefined()
    const next = play(prior, { type: 'SUCCEED', childId: child.id })
    expect(next.player.skills ?? []).not.toContain('brace')
    expect(next.dynasty.archives[0].actor.skills ?? []).not.toContain('brace')
  })

  it.each([
    ['lantern_guard', 'mage', 'martial_genius', 42, 240],
    ['sealed_tribunal', 'priest', 'magic_talent', 23, 120],
  ] as const)('组织 %s 的学费、折扣与授课限制', (factionId, origin, trait, potentialCost, hours) => {
    let state = school(origin, true)
    const faction = state.politics!.factions[factionId]
    state.location.nodeId = faction.territoryIds[0]
    state.player.traits = [{ id: trait, hour: 0, source: 'character_creation' }]
    const skill = SKILLS[faction.skillId]
    const cmd = { type: 'FACTION_ACTION', factionId, action: 'learn' } as const
    expect(dispatch(state, cmd).ok).toBe(false)
    expect(dispatch(state, { type: 'LEARN_SKILL', skillId: skill.id }).ok).toBe(false)
    state = play(state, { ...cmd, action: 'join' })
    expect(dispatch(state, cmd).ok).toBe(false)
    adjustFactionReputation(state, factionId, 20)
    state.politics!.factions[factionId].reputationRules.learnFee = 39
    expect(factionLearningQuote(state, factionId)).toMatchObject({ eligible: true, potentialCost, hours, goldCost: 39 })
    const next = play(state, cmd)
    expect(next).toMatchObject({ worldHour: hours, gold: 61, player: { potential: 100 - potentialCost } })
    expect(next.player.traitProgress?.counters.training).toBe(1)
    expect(next.history.filter(e => e.type === 'FactionLesson')).toHaveLength(1)
    expect(dispatch(next, cmd)).toMatchObject({ ok: false, error: '已经习得。' })
    state.player.potential = potentialCost - 1
    expect(dispatch(state, cmd)).toMatchObject({ ok: false, error: '潜能不足。' })
    state.gold = 38
    expect(dispatch(state, cmd)).toMatchObject({ ok: false, error: '金币与潜能不足。' })
  })

  it('课程只提供一次学习操作，按五天和十天分别预警，查看不消耗随机数', () => {
    const { state } = withDeadline(7)
    state.player.traits = [{ id: 'magic_talent', hour: 0, source: 'character_creation' }]
    const before = structuredClone(state)
    const noop = (): never => { throw Error('查看不能派发指令') }
    const render = (screen: 'training' | 'temple', id: string) => renderToStaticMarkup(
      <Facilities state={state} screen={screen} send={noop} onLocate={noop} onLeave={noop} />,
    ).split(`data-skill="${id}"`)[1].split('</article>')[0]
    const native = render('training', 'brace')
    const cross = render('temple', 'firebolt')
    expect(native.match(/<button/g)).toHaveLength(1)
    expect(cross.match(/<button/g)).toHaveLength(1)
    for (const text of ['本职业学习', '学习武技', '学习费用 21 G', '潜能消耗 21', '学习时间 5 天']) expect(native).toContain(text)
    expect(native).not.toContain('送往白橡的信')
    for (const text of ['跨职业学习', '学习法术', '特质加成', '学习费用 28 G', '潜能消耗 45', '学习时间 10 天', '送往白橡的信']) expect(cross).toContain(text)
    expect(state).toEqual(before)
  })
})
