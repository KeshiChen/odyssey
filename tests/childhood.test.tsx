import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BALANCE, ORIGINS, SKILLS } from '../src/content/catalog'
import { advanceTime, dispatch, newGame } from '../src/core/game'
import { dateText, STATS } from '../src/core/shared'
import type { Command, GameState } from '../src/core/types'
import { CONTENT_VERSION, decodeSave, SCHEMA_VERSION } from '../src/persistence/save'
import { adulthoodHour, childName, currentChildren, FAMILY, growChild, MONTH, welcomeChildren } from '../src/systems/childhood'
import { advanceDescendants } from '../src/systems/dynasty'
import { intelOptions } from '../src/systems/npc-intelligence'
import { FamilyLine } from '../src/ui/Dynasty'

const YEAR = BALANCE.time.daysPerYear * BALANCE.time.hoursPerDay
function apply(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw Error(result.error)
  return result.state
}

function parse(state: GameState) {
  return decodeSave(JSON.stringify({ schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION,
    state, savedAt: '2026-01-01T00:00:00Z' }))
}
function reload(state: GameState) {
  const save = parse(state)
  if (!save.ok) throw Error(save.error)
  return save.value.state
}
function family(state: GameState) {
  return renderToStaticMarkup(<FamilyLine state={state} send={() => { throw Error('渲染改变了状态') }} />)
}
function couple(seed = 42) {
  const state = newGame({ seed, name: '牧青', gender: '女', origin: 'ranger' })
  state.partner = { npcId: 'home_aran', sinceHour: 0, lastContactDay: 0, nodeId: 'home' }
  state.houses.home = { purchasedHour: 0, storage: {} }
  state.npcs.home_aran.affinity = 90
  return state
}
function delivered(seed = 42) {
  const state = couple(seed)
  state.worldHour = 7 + FAMILY.gestation
  state.dynasty.pregnancy = { parentId: 'family-founder', coParentId: 'home_aran',
    homeNodeId: 'home', conceivedHour: 7, dueHour: state.worldHour }
  welcomeChildren(state)
  return state
}
function twins() {
  for (let seed = 1; seed <= 30; seed++) {
    const state = delivered(seed)
    if (currentChildren(state).length === 2) return state
  }
  throw Error('未找到双胞胎')
}

describe('子女培养与家族延续', () => {
  it('分步交谈、怀孕、出生前后读档都不会改变子女的初始资料，姓名独立随机', () => {
    let state = couple()
    for (let n = 0; n < 10 && !state.dynasty.pregnancy; n++) {
      state = reload(apply(state, { type: 'TALK', npcId: 'home_aran' }))
      if (!state.dynasty.pregnancy) advanceTime(state, 24)
    }
    expect(family(state)).toContain('预产期')
    const copy = structuredClone(state)
    advanceTime(state, 10 * MONTH)
    advanceTime(copy, 10 * MONTH - 1)
    const saved = reload(copy)
    advanceTime(saved, 1)
    expect(saved.dynasty).toEqual(state.dynasty)
    expect(reload(saved).dynasty).toEqual(saved.dynasty)
    const child = currentChildren(saved)[0]
    expect(childName(saved, child.id)).toBe(child.name)
    expect(['男', '女']).toContain(child.upbringing?.gender)
    expect(family(state)).toContain(ORIGINS[child.origin].name)
    expect(family(state)).toContain('随机姓名')
    expect(family(state)).toContain('确认姓名和成长方向')
    expect(family(state)).toContain('侧重智力')
  })

  it('双胞胎独立取名并在每次生日后各指导一次，读档或跨月不提前刷新', () => {
    let state = twins()
    const [a, b] = currentChildren(state)
    const choose = { type: 'GUIDE_CHILD', childId: a.id, focus: 'AGI' } as const
    state = apply(state, { type: 'NAME_CHILD', childId: a.id, name: '东隅', focus: 'STR' })
    state = apply(state, { type: 'NAME_CHILD', childId: b.id, name: '桑榆', focus: 'SPI' })
    expect(currentChildren(state).map(c => c.upbringing!.focus)).toEqual(['STR', 'SPI'])
    expect(family(state)).toContain(dateText(a.birthHour + YEAR, true))
    advanceTime(state, YEAR - 1)
    expect(dispatch(reload(state), choose).ok).toBe(false)
    expect(currentChildren(state)[0].upbringing!.months).toBe(11)
    advanceTime(state, 1)
    const before = structuredClone(currentChildren(state)[0].upbringing!)
    expect(before.months).toBe(12)
    expect(family(state)).toContain('确认本年指导')
    expect(dispatch({ ...state, houses: {} }, choose).ok).toBe(false)
    state = reload(apply(state, choose))
    expect(currentChildren(state)[0].upbringing).toEqual({ ...before, lastGuidedAge: 1, focus: 'AGI' })
    expect(dispatch(state, { ...choose, focus: 'INT' }).ok).toBe(false)
    state = apply(state, { ...choose, childId: b.id, focus: 'INT' })
    expect(currentChildren(state).map(c => c.upbringing!.focus)).toEqual(['AGI', 'INT'])
    advanceTime(state, YEAR)
    state = apply(state, { ...choose, focus: undefined })
    expect(currentChildren(state)[0].upbringing!.focus).toBeUndefined()
    state.worldHour = adulthoodHour(a)
    advanceDescendants(state)
    expect(dispatch(state, choose).ok).toBe(false)
    expect(family(state)).not.toContain('确认本年指导')
  })

  it('侧重方向提升对应属性的成长机会，分月推进和直接长大使用相同的随机序列', () => {
    const state = couple()
    let stealth = false, traps = false, spells = false, martial = false
    const totals = { STR: 0, AGI: 0, INT: 0, SPI: 0 }
    for (let seed = 1; seed <= 48; seed++) {
      state.seed = seed
      state.dynasty.children = []
      state.worldHour = FAMILY.gestation
      state.dynasty.pregnancy = { parentId: 'family-founder', coParentId: 'home_aran',
        homeNodeId: 'home', conceivedHour: 0, dueHour: state.worldHour }
      welcomeChildren(state)
      const child = currentChildren(state)[0]
      const normal = structuredClone(child)
      growChild(state, normal, adulthoodHour(child))
      for (const key of STATS) {
        const model = structuredClone(child)
        model.upbringing!.focus = key
        const monthly = structuredClone(model)
        growChild(state, model, adulthoodHour(child))
        for (let i = 1; i <= 216; i++) growChild(state, monthly, child.birthHour + i * MONTH)
        expect(model).toEqual(monthly)
        const profile = model.upbringing!
        totals[key] += profile.stats[key] - normal.upbringing!.stats[key]
        for (const stat of STATS) if (stat !== key) expect(profile.stats[stat]).toBe(normal.upbringing!.stats[stat])
        for (const id of profile.skills) expect(SKILLS[id].kind).toBe('physical')
        for (const id of profile.spells) expect(SKILLS[id].kind).toBe('spell')
        stealth ||= key === 'AGI' && profile.stealthLevel > 0
        traps ||= key === 'INT' && profile.trapTraining
        spells ||= key === 'SPI' && profile.spells.length > 1
        martial ||= key === 'STR' && profile.skills.length > 0
      }
    }
    expect(Object.values(totals).every(total => total > 48 * 4)).toBe(true)
    expect([stealth, traps, spells, martial]).toEqual([true, true, true, true])
  })

  it('接任不清空长辈背包与装备，成人继承人保留私人财物、实战技能和训练结果，可再邀请长辈', () => {
    let state = twins()
    const [heir, other] = currentChildren(state)
    state.worldHour = adulthoodHour(heir)
    advanceDescendants(state)
    const child = state.npcs[heir.id]
    child.stats.STR = 33
    child.skills = ['heavy_strike']
    child.stealthLevel = 8
    child.gold = 39
    child.inventory = { salt: 2 }
    child.equipment = { mainHand: 'sword' }
    const ally = state.npcs.home_yin
    state.partyIds = [ally.id]
    ally.status = 'party'
    state.history.push({ ...state.history[0], id: 'event-999', type: 'CompanionJoined', subjectIds: ['oak_loran'] })
    state.inventory = { potion: 3, grain: 7 }
    state.gold = 301
    const old = structuredClone(state.player)
    state = reload(apply(apply(state, { type: 'RETIRE' }), { type: 'SUCCEED', childId: heir.id }))
    expect(state.player).toMatchObject({ gender: child.gender, stats: child.stats, skills: child.skills,
      stealthLevel: 8, equipment: child.equipment })
    expect(state.inventory).toEqual({ salt: 2 })
    expect(state.gold).toBe(189)
    expect(state.npcs['family-founder']).toMatchObject({ recruitable: true, equipment: old.equipment, stats: old.stats,
      inventory: { potion: 3, grain: 7 }, gold: 151 })
    expect(state.npcs[ally.id].stats).toEqual(ally.stats)
    expect(intelOptions(state, 'known').map(option => option.npcId)).toEqual(
      expect.arrayContaining(['family-founder', 'home_aran', ally.id, 'oak_loran', other.id]))
    expect(state.npcIntel).toEqual({})
    expect(family(state)).toContain('兄弟姐妹')
    expect(family(state)).not.toContain('未说明')
    state.gold = 0
    state = reload(apply(state, { type: 'RECRUIT', npcId: 'family-founder' }))
    expect(state.partyIds).toContain('family-founder')
    expect(state.npcs['family-founder'].inventory).toEqual({ potion: 3, grain: 7 })
  })

  it('旧档补全兄弟姐妹性别、长辈招募和旧队友姓名，不凭空重建已经丢失的财物', () => {
    let state = twins()
    const [heir, sibling] = currentChildren(state)
    state.worldHour = adulthoodHour(heir)
    advanceDescendants(state)
    state.history.push({ ...state.history[0], id: 'event-999', type: 'CompanionJoined', subjectIds: ['oak_loran'] })
    state = apply(apply(state, { type: 'RETIRE' }), { type: 'SUCCEED', childId: heir.id })
    for (const child of state.dynasty.children) delete child.upbringing
    state.knownNpcIds = []
    const former = state.npcs['family-founder']
    former.recruitable = false
    delete former.inventory
    state.npcs[sibling.id].gender = '未说明'
    const next = reload(state)
    expect(next.npcs['family-founder'].recruitable).toBe(true)
    expect(next.npcs['family-founder'].inventory).toBeUndefined()
    expect(['男', '女']).toContain(next.npcs[sibling.id].gender)
    expect(next.knownNpcIds).toContain('oak_loran')
    expect(next.npcs[sibling.id].stats).toEqual(state.npcs[sibling.id].stats)
  })

  it('拒绝错误预产时间、无效亲属、异常属性、伪造技能和未来指导记录', () => {
    const state = couple()
    state.dynasty.pregnancy = { parentId: 'family-founder', coParentId: 'home_aran',
      homeNodeId: 'home', conceivedHour: 0, dueHour: FAMILY.gestation + 1 }
    expect(parse(state).ok).toBe(false)
    state.dynasty.pregnancy.dueHour--
    state.dynasty.pregnancy.coParentId = 'missing'
    expect(parse(state).ok).toBe(false)
    const born = twins()
    for (const patch of [{ gender: '未知' }, { stats: {} }, { focus: 'LUCK' }, { spells: ['missing'] },
      { skills: ['heavy_strike', 'heavy_strike'] }, { months: 1 }, { lastGuidedAge: 1 }]) {
      const invalid = structuredClone(born)
      Object.assign(currentChildren(invalid)[0].upbringing!, patch)
      expect(parse(invalid).ok).toBe(false)
    }
  })
})
