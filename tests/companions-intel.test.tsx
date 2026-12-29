import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { dispatch, newGame } from '../src/core/game'
import type { Command, GameState } from '../src/core/types'
import { CONTENT_VERSION, decodeSave, SCHEMA_VERSION } from '../src/persistence/save'
import { INTEL_FEE, intelOptions, knownNpcIds } from '../src/systems/npc-intelligence'
import { loseCompanion } from '../src/systems/life'
import { offeredQuests } from '../src/systems/quests'
import { Facilities, Persona, type FacilityName } from '../src/ui/Facilities'

const start = () => newGame({ name: '天明', origin: 'warrior', seed: 42, worldMode: 'classic', dynamicWorld: false })
const noAction = (): never => { throw Error('渲染时执行了操作') }
const render = (state: GameState, screen: FacilityName) => renderToStaticMarkup(
  <Facilities state={state} screen={screen} send={noAction} onLocate={noAction} onLeave={noAction} />,
)
const npcId = 'home_aran'

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw Error(result.error)
  return result.state
}

function reload(state: GameState) {
  const loaded = decodeSave(JSON.stringify({
    schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION, savedAt: '2026-12-01T01:00:00Z', state,
  }))
  if (!loaded.ok) throw Error(loaded.error)
  return loaded.value.state
}

describe('旅伴名册与闲谈', () => {
  it('默认收起故去的旅伴，显示总数和待安葬人数', () => {
    const state = start()
    expect(render(state, 'party')).not.toContain('故去的旅伴')
    for (const id of [npcId, 'home_tovin']) {
      state.npcs[id].status = 'party'
      state.partyIds.push(id)
      loseCompanion(state, id, '病逝')
    }
    const html = render(play(state, { type: 'BURY_FALLEN', npcId }), 'party')
    expect(html).toMatch(/aria-expanded="false"[^>]*><span>故去的旅伴 · 2 人（待安葬 1 人）/)
    expect(html).not.toContain('领取财物')
    expect(html).not.toContain('就地安葬')
  })

  it('每天实际交谈才换台词，界面、旅历和存档一致，同行后不连续重复或覆盖原文', () => {
    let state = start()
    const authored = state.npcs[npcId].dialogue
    state.gold = 10000
    state = play(state, { type: 'RECRUIT', npcId })
    const lines: string[] = []
    for (let i = 0; i < 12; i++) {
      const before = state
      state = play(before, { type: 'TALK', npcId })
      const npc = state.npcs[npcId]
      expect(npc.lastDialogue).toBeTruthy()
      expect(npc.lastDialogue).not.toBe(lines.at(-1))
      expect(npc.dialogue).toBe(authored)
      expect(play(before, { type: 'TALK', npcId }).npcs[npcId].lastDialogue).toBe(npc.lastDialogue)
      expect([...state.history].reverse().find(event => event.type === 'Talked')?.text).toContain(npc.lastDialogue!)
      expect(dispatch(state, { type: 'TALK', npcId }).ok).toBe(false)
      expect(state.rngState).toBe(before.rngState)
      const html = renderToStaticMarkup(<Persona npc={npc} state={state} send={noAction} confirm={noAction} />)
      expect(html).toContain(`「${npc.lastDialogue}」`)
      lines.push(npc.lastDialogue!)
      state = play(reload(state), { type: 'WAIT', days: 1 })
    }
    expect(new Set(lines).size).toBeGreaterThan(3)
  })
})

describe('情报所 · 手动输入姓名', () => {
  const lookup = (name?: string, id = npcId): Command => ({ type: 'QUERY_NPC_INTEL', category: 'name', name, npcId: id })

  it('保留原查询方式，完整姓名可查陌生人，只收一次钱且不自动结识，历史情报可重读', () => {
    const state = start()
    const html = render(state, 'info')
    for (const label of ['已认识的角色', '任务相关角色', '手动输入姓名', '物品持有人', '商品市场行情']) expect(html).toContain(label)
    expect(intelOptions(state, 'name', ' 阿兰 ')).toMatchObject([{ npcId }])
    const queried = play(state, lookup(' 阿兰 '))
    expect(queried.gold).toBe(state.gold - INTEL_FEE)
    expect(queried.quests).toEqual(state.quests)
    expect(queried.npcs).toEqual(state.npcs)
    expect(knownNpcIds(queried)).not.toContain(npcId)
    const saved = reload(queried)
    saved.npcs[npcId].nodeId = 'oak'
    expect(saved.npcIntel?.[npcId]).toMatchObject({ source: 'agency', hour: state.worldHour, nodeId: 'home' })
  })

  it('空白、部分姓名、错配 ID、隐匿目标和金币不足时拒绝交易', () => {
    const state = start()
    for (const name of [undefined, '', '   ', '阿', '托温']) expect(dispatch(state, lookup(name)).ok).toBe(false)
    expect(intelOptions(state, 'name', '阿')).toEqual([])
    expect(dispatch(state, lookup('阿兰', 'home_tovin')).ok).toBe(false)
    const quest = offeredQuests(state, 'home')[0]
    Object.assign(quest, { templateId: 'retrieve', issuerId: 'home_yin', targetNpcId: npcId,
      status: 'accepted', acceptedHour: 0, deadlineHour: 240, intel: false })
    expect(intelOptions(state, 'name', '阿兰')).toEqual([])
    expect(dispatch(state, lookup('阿兰')).ok).toBe(false)
    quest.intel = true
    expect(intelOptions(state, 'name', '阿兰')).toHaveLength(1)
    state.gold = INTEL_FEE - 1
    expect(dispatch(state, lookup('阿兰')).ok).toBe(false)
    expect(state.npcIntel?.[npcId]).toBeUndefined()
  })

  it('同名者按职业和故乡区分，购买只更新所选目标', () => {
    const state = start()
    const id = 'oak_loran'
    state.npcs[id].name = '阿兰'
    const choices = intelOptions(state, 'name', '阿兰')
    expect(choices).toHaveLength(2)
    expect(choices.find(entry => entry.npcId === id)?.label).toContain('佣兵·白橡镇')
    const result = play(state, lookup('阿兰', id))
    expect(result.npcIntel?.[id]?.nodeId).toBe('oak')
    expect(result.npcIntel?.[npcId]).toBeUndefined()
  })
})
