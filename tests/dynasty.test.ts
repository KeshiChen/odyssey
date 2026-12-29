import { describe, expect, it } from 'vitest'
import { withLegacyChild } from './legacy-child'
import { BALANCE } from '../src/content/catalog'
import { advanceTime, dispatch, newGame } from '../src/core/game'
import type { Command, GameState } from '../src/core/types'
import { adulthoodHour, advanceDescendants, currentChildren, heirOptions, isCloseRelative } from '../src/systems/dynasty'

const DAY = BALANCE.time.hoursPerDay

function apply(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(`${command.type}失败：${result.error}`)
  return result.state
}

function readyHousehold(state = newGame({ name: '阿槿', origin: 'warrior', seed: 42 })) {
  const nodeId = state.location.nodeId
  const mate = Object.values(state.npcs).find(npc =>
    npc.nodeId === nodeId && npc.status === 'alive' && npc.alive && !isCloseRelative(state, npc.id))!
  expect(mate).toBeDefined()
  mate.affinity = 80
  state.alignment = mate.alignment
  state.houses[nodeId] ??= { purchasedHour: state.worldHour, storage: {} }
  state.partner = { npcId: mate.id, nodeId, sinceHour: state.worldHour, lastContactDay: Math.floor(state.worldHour / DAY) }
  return state
}

describe('P2 子女与家族继承', () => {
  it('只计算当面完成的配偶交谈，等待十个月自动出生并允许逐人取名', () => {
    let state = readyHousehold()
    const npcId = state.partner!.npcId
    const talk = { type: 'TALK', npcId } as const
    state.npcs[npcId].nodeId = 'oak'
    expect(dispatch(state, talk).ok).toBe(false)
    expect(state.partner!.familyTalks).toBeUndefined()
    state.npcs[npcId].nodeId = 'home'
    const single = apply({ ...state, partner: undefined }, talk)
    expect(single.dynasty.pregnancy).toBeUndefined()
    for (let i = 0; i < 10 && !state.dynasty.pregnancy; i++) {
      if (i) state = apply(state, { type: 'WAIT', days: 1 })
      state = apply(state, talk)
      expect(dispatch(state, talk).ok).toBe(false)
    }
    expect(state.history.filter(event => event.type === 'Pregnancy')).toHaveLength(1)
    const { conceivedHour, dueHour } = state.dynasty.pregnancy!
    const talks = state.history.filter(event => event.type === 'Talked' && event.subjectIds.includes(npcId))
    expect(talks.length).toBeGreaterThanOrEqual(1)
    expect(talks.length).toBeLessThanOrEqual(10)
    expect(dueHour - conceivedHour).toBe(10 * BALANCE.time.daysPerMonth * DAY)
    advanceTime(state, dueHour - state.worldHour - 1)
    expect(currentChildren(state)).toHaveLength(0)
    advanceTime(state, 1)
    expect(state.dynasty.pregnancy).toBeUndefined()
    expect(state.history.filter(event => event.type === 'ChildWelcomed')).toHaveLength(1)
    const newborns = currentChildren(state)
    expect([1, 2]).toContain(newborns.length)
    for (const [index, child] of newborns.entries()) {
      expect(child).toMatchObject({ birthHour: dueHour, homeNodeId: 'home', coParentId: npcId })
      expect(child.name.trim()).toBeTruthy()
      const rename = { type: 'NAME_CHILD', childId: child.id, name: [' 星泉 ', ' 朝露 '][index] } as const
      expect(dispatch(state, { ...rename, name: '   ' }).ok).toBe(false)
      state = apply(state, rename)
      expect(currentChildren(state)[index].name).toBe(rename.name.trim())
      expect(dispatch(state, rename).ok).toBe(false)
    }
  })

  it('未成年子女在家庭中成长，成年后成为有住所的独立 NPC', () => {
    const state = withLegacyChild(readyHousehold(), '栎影', 'scholar')
    const child = currentChildren(state)[0]
    state.worldHour = adulthoodHour(child) - 1
    advanceDescendants(state)
    expect(state.npcs[child.id]).toBeUndefined()
    advanceTime(state, 1)
    expect(state.npcs[child.id]).toMatchObject({
      name: '栎影', origin: 'scholar', homeNodeId: 'home', status: 'alive', recruitable: true,
    })
    expect(state.npcs[child.id].lifespanHour).toBeGreaterThan(state.worldHour)
    expect(isCloseRelative(state, child.id)).toBe(true)
    advanceTime(state, DAY)
    expect(state.history.filter(event => event.type === 'ChildAdult' && event.subjectIds.includes(child.id))).toHaveLength(1)
  })

  it('由未成年继承人接任会推进日历，封存旧结局与已发生的经历', () => {
    const household = readyHousehold()
    household.gold = 307
    household.inventory.herb = 5
    household.houses.home.storage = { iron_sword: 1, salt: 4 }
    household.wanted.north = 40
    household.regionalReputation.river = 32
    household.discovered.push('oak')
    const initialQuest = Object.values(household.quests).find(quest => quest.title === '送往白橡的信')!
    let state = apply(household, { type: 'ACCEPT_QUEST', questId: initialQuest.id })
    state = withLegacyChild(state, '远铃', 'mage')
    const heir = currentChildren(state)[0]
    expect(dispatch(state, { type: 'SUCCEED', childId: heir.id }).ok).toBe(false)

    const elder = Object.values(state.npcs).find(npc => npc.nodeId === 'oak')!
    elder.lifespanHour = DAY
    const prior = apply(state, { type: 'RETIRE' })
    const sealed = structuredClone(prior)
    expect(heirOptions(prior)[0]).toMatchObject({ startHour: adulthoodHour(heir), gold: 153 })
    const result = dispatch(prior, { type: 'SUCCEED', childId: heir.id })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const next = result.state
    expect(result.autosave).toBe(true)
    expect(prior).toEqual(sealed)
    expect(next.worldHour).toBe(adulthoodHour(heir))
    expect(next.npcs[elder.id].status).toBe('dead')
    expect(next.ending).toBeUndefined()
    expect(next.dynasty.generation).toBe(2)
    expect(next.player).toMatchObject({ id: 'player', name: '远铃', origin: 'mage', birthHour: 0, lifetimeXP: 0, spells: ['spark'] })
    expect(next.gold).toBe(153)
    expect(next.inventory).toEqual({ potion: BALANCE.start.potion })
    expect(next.houses.home.storage).toEqual({ iron_sword: 1, salt: 4 })
    expect(next.quests[initialQuest.id]).toBeUndefined()
    expect(next.questItems).toEqual({})
    expect(next.wanted.north).toBe(0)
    expect(next.regionalReputation.river).toBe(0)
    expect(next.discovered).toContain('oak')
    expect(next.partner).toBeUndefined()
    expect(next.houses.home).toBeDefined()
    expect(isCloseRelative(next, heir.coParentId)).toBe(true)
    expect(next.dynasty.archives[0]).toMatchObject({ generation: 1, inheritedGold: 153, ending: sealed.ending })
    const archived = next.dynasty.archives[0]
    expect(next.history.slice(archived.historyStart, archived.historyEnd)).toEqual(sealed.history)
    expect(next.history.slice(next.dynasty.historyStart).map(event => event.type)).toEqual(['Inherited'])
    expect(dispatch(next, { type: 'SUCCEED', childId: heir.id }).ok).toBe(false)
  }, 20000)

  it('可以选择不同成年子女，家族继续第二次交替时仍保存前代传记', () => {
    let state = readyHousehold()
    state = withLegacyChild(state, '北弦', 'scholar')
    state = withLegacyChild(state, '归潮', 'ranger')
    const [sibling, heir] = currentChildren(state)
    state.worldHour = adulthoodHour(heir)
    advanceDescendants(state)
    state = apply(state, { type: 'RECRUIT', npcId: heir.id })
    state = apply(state, { type: 'RETIRE' })
    state = apply(state, { type: 'SUCCEED', childId: heir.id })
    expect(state.player.name).toBe('归潮')
    expect(state.npcs[sibling.id].name).toBe('北弦')
    expect(state.npcs[heir.id]).toBeUndefined()
    expect(isCloseRelative(state, sibling.id)).toBe(true)
    const firstArchive = structuredClone(state.dynasty.archives[0])

    readyHousehold(state)
    state = withLegacyChild(state, '古雁', 'warrior')
    const grandchild = currentChildren(state)[0]
    state.worldHour = adulthoodHour(grandchild)
    advanceDescendants(state)
    state = apply(state, { type: 'RETIRE' })
    state = apply(state, { type: 'SUCCEED', childId: grandchild.id })
    expect(state.player.name).toBe('古雁')
    expect(state.dynasty.generation).toBe(3)
    expect(state.dynasty.archives[0]).toEqual(firstArchive)
    expect(state.dynasty.archives[1].actor.name).toBe('归潮')
    expect(state.dynasty.archives[1].historyStart).toBeGreaterThanOrEqual(firstArchive.historyEnd)
    expect(isCloseRelative(state, sibling.id)).toBe(true)
  })

  it('已经离世的成年子女不可继承，旧人生仍可停留在结局', () => {
    let state = withLegacyChild(readyHousehold(), '星尘', 'priest')
    const child = currentChildren(state)[0]
    state.worldHour = adulthoodHour(child)
    advanceDescendants(state)
    const member = state.npcs[child.id]
    member.status = 'dead'
    member.alive = false
    member.hp = 0
    state = apply(state, { type: 'RETIRE' })
    expect(heirOptions(state)[0].reason).toBe('已离世')
    expect(dispatch(state, { type: 'SUCCEED', childId: child.id }).ok).toBe(false)
    expect(state.ending?.type).toBe('retirement')
  })
})
