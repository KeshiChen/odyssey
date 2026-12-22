import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BALANCE, ITEMS } from '../src/content/catalog'
import { dispatch, newGame } from '../src/core/game'
import type { Command, GameState, NPC } from '../src/core/types'
import { recruitmentCost } from '../src/systems/recruitment'
import { RecruitPreview } from '../src/ui/Facilities'

const npcId = 'home_aran'
const hire = { type: 'RECRUIT', npcId } as const
const dismiss = { type: 'DISMISS', npcId } as const
const start = () => newGame({ name: '青空', origin: 'warrior', worldMode: 'classic', seed: 42 })

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw Error(result.error)
  return result.state
}

describe('按实际能力与身家招募', () => {
  it('主属性、派生战力、已学技能和个人财产分别影响报价', () => {
    const base: NPC = {
      ...start().npcs[npcId], stats: { STR: 11, AGI: 16, INT: 8, SPI: 7 }, affinity: 0,
      equipment: {}, inventory: {}, gold: 0, skills: [], spells: [], stealthLevel: 0, trapTraining: false,
    }
    const fee = (changes: Partial<NPC>) => recruitmentCost({ ...base, ...changes })
    const initial = fee({})
    expect(fee({ stats: { ...base.stats, AGI: 26 } })).toBeGreaterThan(initial)
    // Same primary total, different physical attack and defense.
    expect(fee({ stats: { ...base.stats, STR: 21, AGI: 6 } })).toBeGreaterThan(initial)
    for (const change of [
      { skills: ['quick_combo'] }, { spells: ['spark'] }, { stealthLevel: 1 }, { trapTraining: true },
      { equipment: { mainHand: 'sword' } }, { inventory: { potion: 4 } }, { gold: 100 },
    ]) expect(fee(change)).toBeGreaterThan(initial)
    expect(fee({ equipment: { mainHand: 'iron_sword' } })).toBeGreaterThan(fee({ equipment: { mainHand: 'sword' } }))
    expect(fee({ inventory: { parcel: 1, clock_charm: 1 } })).toBe(initial)
    expect(fee({ inventory: undefined, skills: undefined, stealthLevel: undefined })).toBe(initial)
  })

  it('预览展示当前装备与真实报价，实付相同，金币不足不改变任何财物', () => {
    const state = start()
    const npc = state.npcs[npcId]
    npc.affinity = 0
    npc.gold = 200
    npc.equipment = { mainHand: 'iron_sword' }
    const fee = recruitmentCost(npc)
    state.gold = fee - 1
    const before = structuredClone(state)
    const html = renderToStaticMarkup(createElement(RecruitPreview, { npc }))
    expect(html).toContain(`招募费用 ${fee} G`)
    expect(html).toContain(ITEMS.iron_sword.name)
    expect(html).not.toContain('资质')
    expect(dispatch(state, hire)).toEqual({ ok: false, error: expect.stringContaining(`${fee} G`) })
    expect(state).toEqual(before)

    state.gold = fee
    const next = play(state, hire)
    expect(next.gold).toBe(0)
    expect(next.npcs[npcId].gold).toBe(npc.gold)
    expect(next.npcs[npcId].inventory).toEqual(npc.inventory)
    expect(next.npcs[npcId].equipment).toEqual(npc.equipment)
  })

  it('好感足够免费邀请，不能绕过其他招募条件', () => {
    const state = start()
    const npc = state.npcs[npcId]
    npc.affinity = BALANCE.party.recruitAffinity
    state.gold = 0
    expect(recruitmentCost(npc)).toBe(0)
    expect(play(state, hire).partyIds).toContain(npcId)
    npc.recruitable = false
    expect(dispatch(state, hire).ok).toBe(false)
  })

  it('解散重招不退费、不补充财产，也不重置每日请求次数', () => {
    let state = start()
    const npc = state.npcs[npcId]
    Object.assign(npc, { affinity: 0, inventory: { potion: 4 }, gold: 40 })
    const original = state.inventory.potion
    state.gold = 500
    const first = recruitmentCost(npc)
    state = play(state, hire)
    state.rngState = 1
    const request = {
      type: 'REQUEST_PARTY_PROPERTY', npcId, asset: { kind: 'item', itemId: 'potion', quantity: 3 },
    } as const
    state = play(state, request)
    state = play(state, dismiss)
    expect(state.gold).toBe(500 - first)
    const second = recruitmentCost(state.npcs[npcId])
    expect(second).toBeLessThan(first)
    state = play(state, hire)
    expect(state.gold).toBe(500 - first - second)
    expect(state.inventory.potion).toBe(original + 3)
    expect(state.npcs[npcId].inventory).toEqual({ potion: 1 })
    expect(state.npcs[npcId].equipment).toEqual(npc.equipment)
    expect(state.npcs[npcId].gold).toBe(40)
    expect(dispatch(state, { ...request, asset: { ...request.asset, quantity: 1 } }))
      .toEqual({ ok: false, error: expect.stringContaining('今天') })
  })
})
