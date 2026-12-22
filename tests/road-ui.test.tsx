import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { classicStarterId } from '../src/content/bounties.json'
import { BALANCE, ENEMIES } from '../src/content/catalog'
import { dispatch, newGame } from '../src/core/game'
import type { Command, GameState, IntelPin } from '../src/core/types'
import { snapshot } from '../src/systems/npc-intelligence'
import { recruitmentCost } from '../src/systems/recruitment'
import { openNextMeeting, resolveMeeting } from '../src/systems/road-encounters'
import { INCIDENT_HOURS } from '../src/systems/road-incidents'
import { travelQuote } from '../src/systems/travel'
import { Atlas, travelFeeText } from '../src/ui/Atlas'
import { BattleScreen } from '../src/ui/BattleScreen'
import { worldEdge, worldNode } from '../src/world/access'

const noAction = (): never => { throw Error('展示行程不应调用指令') }
const atlas = (state: GameState, intel?: IntelPin) => renderToStaticMarkup(
  <Atlas state={state} selected="home" intel={intel} begin={noAction} select={noAction} send={noAction} visit={noAction} confirmTravel={noAction} />,
)

function crossing(npcId = 'home_aran', incident = false) {
  const state = newGame({ name: '树影', origin: 'warrior', worldMode: 'classic', seed: 42 })
  const from = 'oak'
  const to = 'home'
  const { hours } = worldEdge(state, from, to)!
  const hour = hours / 2
  const delay = incident ? INCIDENT_HOURS : 0
  const npc = state.npcs[npcId]
  state.quests = {}
  state.worldHour = hour
  state.location = { kind: 'travel', nodeId: from }
  npc.status = 'travel'
  npc.activity = {
    kind: 'travel', path: [to, from], edgeIndex: 0, purpose: 'explore', arrivalHour: hours + delay,
    road: { checkedAt: hour, delay, incident: incident ? { kind: 'bandit', enemies: ['bandit'], until: hour + delay } : undefined },
  }
  state.travel = {
    path: [from, to], segments: [{ from, to, hours, elapsed: hour, encounter: ['wolf'], resolved: false }],
    paused: 'road', edgeIndex: 0, metIds: [npcId],
    waiting: [{ id: 'crossing', hour, from, to, npcId, jurisdictionId: to, playerElapsed: hour, npcElapsed: hour,
      kind: incident ? 'incident' : 'meeting' }],
  }
  expect(openNextMeeting(state)).toBe(true)
  return state
}

function fight(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw Error(result.error)
  return renderToStaticMarkup(<BattleScreen state={result.state} send={noAction} />)
}

describe('旅途偶遇界面', () => {
  it('仅展示眼前旅人的身份、行程、好感、招募条件和可用互动，渲染不影响行程或随机数', () => {
    const state = crossing(classicStarterId)
    const npc = state.npcs[classicStarterId]
    const before = structuredClone(state)
    const html = atlas(state)
    for (const label of ['旅途偶遇', npc.name, npc.gender, npc.role, `好感 ${npc.affinity}`, '旅行中', '旅行目的 · 游历',
      `目的地 · ${worldNode(state, 'oak').name}`, 'npc-wanted-tag', '查看详情', `招募 · ${recruitmentCost(npc)} G`,
      '交谈', '赠送物品', '>袭击<', '>暗杀<', '>偷窃<', '继续旅行']) expect(html).toContain(label)
    expect(html).not.toContain('对阿兰采取行动')
    expect(html).not.toContain('迎战')
    expect(state).toEqual(before)
  })

  it('不可招募的旅人仍可查看详情，背包已满时提示无法赠礼', () => {
    const state = crossing('home_olia')
    state.npcs.home_olia.inventory = { grain: BALANCE.economy.capacity }
    state.inventory = { herb: 1 }
    const html = atlas(state)
    expect(html).toContain('查看详情')
    expect(html).toContain('接收者的背包空间不足')
    expect(html).not.toContain('招募费用')
    expect(html).not.toContain('邀请同行')
  })

  it('遇袭时提供三种选择，结束后仅显示结果与继续旅行', () => {
    const state = crossing('home_aran', true)
    const html = atlas(state)
    for (const label of [ENEMIES.bandit.name, '出手相助', '袖手旁观', '离开此地']) expect(html).toContain(label)
    expect(html).not.toContain('对阿兰采取行动')
    expect(html).not.toContain('交谈')
    const battle = fight(state, { type: 'ROAD_INTERVENTION', action: 'assist', npcId: 'home_aran' })
    expect(battle).toContain('路边救援')
    expect(battle).toContain('临时同行')
    resolveMeeting(state, '旅人安然脱险。')
    const resolved = atlas(state)
    expect(resolved).toContain('旅人安然脱险。')
    expect(resolved).toContain('继续旅行')
    expect(resolved).not.toContain('出手相助')
    expect(resolved).not.toContain('偷窃')
  })

  it('路上袭击显示正确的交战来源，不展示城镇卫兵', () => {
    const html = fight(crossing(), { type: 'NPC_ACTION', action: 'assault', npcId: 'home_aran' })
    expect(html).toContain('路上袭击')
    expect(html).not.toContain(ENEMIES.guard.name)
    expect(html).not.toContain('城镇袭击')
  })

  it('情报所路段可选择两个端点，旅人改道、死亡不更改历史标记', () => {
    const state = crossing()
    const npc = state.npcs.home_aran
    const pin = snapshot(state, npc, 'agency')
    delete state.travel
    state.location = { kind: 'town', nodeId: 'home' }
    const html = atlas(state, pin)
    expect(html).toContain('选择路段端点')
    expect(html).toContain(`${worldNode(state, 'home').name} → ${worldNode(state, 'oak').name} 途中`)
    npc.nodeId = 'home'
    npc.activity = undefined
    npc.alive = false
    npc.status = 'dead'
    expect(atlas(state, pin)).toEqual(html)
  })

  it('同一小时的第二位旅人不会提前显示，切换后也无法再对第一人操作', () => {
    const state = crossing()
    const next = state.npcs[classicStarterId]
    next.status = 'travel'
    next.activity = structuredClone(state.npcs.home_aran.activity)
    state.travel!.metIds!.push(next.id)
    state.travel!.waiting = [{ ...state.travel!.meeting!, id: 'second', npcId: next.id }]
    expect(atlas(state)).not.toContain(next.name)
    const result = dispatch(state, { type: 'CONTINUE_TRAVEL' })
    if (!result.ok) throw Error(result.error)
    const html = atlas(result.state)
    expect(result.state.worldHour).toBe(state.worldHour)
    expect(html).toContain(`对${next.name}采取行动`)
    expect(html).not.toContain('对阿兰采取行动')
    expect(dispatch(result.state, { type: 'TALK', npcId: 'home_aran' }).ok).toBe(false)
  })

  it('遇到被委托保留的角色时不会从偶遇卡片获悉其身份或行程', () => {
    const state = crossing()
    state.quests.hidden = {
      ...Object.values(newGame({ name: '树影', origin: 'warrior', seed: 42 }).quests)[0],
      id: 'hidden', templateId: 'retrieve', targetNpcId: 'home_aran', status: 'accepted', intel: false,
    }
    const html = atlas(state)
    expect(html).not.toContain('阿兰')
    expect(html).not.toContain('旅行目的')
    expect(html).toContain('继续旅行')
  })

  it('不同步的个人旅费按实际区间显示', () => {
    const state = crossing()
    delete state.travel
    state.location = { kind: 'town', nodeId: 'home' }
    const quote = travelQuote(state, 'oak')!
    expect(travelFeeText(quote)).toBe(`${quote.perPersonGold} G`)
    expect(travelFeeText({ ...quote, minPerPersonGold: 0, maxPerPersonGold: 5 })).toBe('0～5 G')
  })
})
