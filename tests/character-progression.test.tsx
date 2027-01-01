import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { ENEMIES } from '../src/content/catalog'
import { dispatch, newGame } from '../src/core/game'
import { log, potentialReward } from '../src/core/shared'
import type { Command, GameState } from '../src/core/types'
import { CONTENT_VERSION, decodeSave, exportSave, importSave, SCHEMA_VERSION } from '../src/persistence/save'
import { validateGameState } from '../src/persistence/validate'
import { startCombat } from '../src/systems/combat'
import { adulthoodHour, advanceDescendants } from '../src/systems/dynasty'
import { recordTraitEvent } from '../src/systems/trait-events'
import { Facilities } from '../src/ui/Facilities'
import { withLegacyChild } from './legacy-child'

const start = () => newGame({ name: '瑶', origin: 'warrior', seed: 7, dynamicWorld: false })
const encode = (state: GameState) => JSON.stringify({ state, schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION, savedAt: '2026-01-02' })
const noAction = (): never => { throw Error('仅查看时不应派发命令') }
const panel = (state: GameState, screen: 'journal' | 'party') => renderToStaticMarkup(
  <Facilities state={state} screen={screen} send={noAction} onLocate={noAction} onLeave={noAction} />,
)
function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw Error(result.error)
  return result.state
}

describe('个人潜能奖励', () => {
  it('胜利先汇总敌人奖励，再按各人特质取整一次，倒地队员不领取', () => {
    const state = start()
    const friend = state.npcs.home_aran, downed = state.npcs.home_tovin
    state.partyIds = [friend.id, downed.id]
    friend.status = downed.status = 'party'
    state.player.traits = [{ id: 'gifted', source: 'innate', hour: 0 }]
    friend.traits = [{ id: 'slow_learner', source: 'innate', hour: 0 }]
    expect(potentialReward(friend, 10)).toBe(9)
    expect(potentialReward(state.player, 3)).toBe(4)
    startCombat(state, ['rat', 'wolf'], { type: 'story', storyId: 'trial' })
    const battle = state.combat!
    battle.allies[0].acted = true
    for (const unit of battle.enemies) unit.hp = 0
    battle.allies.find(unit => unit.id === downed.id)!.hp = 0
    battle.outcome = 'victory'
    const won = play(state, { type: 'COMBAT_TICK' })
    const base = ENEMIES.rat.xp + ENEMIES.wolf.xp
    expect(won.player.potential).toBe(Math.round(base * 120 / 100))
    expect(won.npcs[friend.id].potential).toBe(friend.potential + Math.round(base * 85 / 100))
    expect(won.npcs[downed.id].potential).toBe(downed.potential)
    expect(won.player.traitProgress?.counters.victory).toBe(1)
    const text = won.history.find(event => event.type === 'BattleWon')!.text
    expect(text).toContain(`${won.player.potential} 潜能`)
    expect(text).not.toMatch(/XP|经验/)
    expect(dispatch(won, { type: 'COMBAT_TICK' }).ok).toBe(false)
  })

  it('委托预览与结案时的个人潜能相符，金币分账不重复分配潜能', () => {
    const state = start()
    state.player.traits = [{ id: 'gifted', source: 'innate', hour: 0 }]
    const friend = state.npcs.home_aran
    state.partyIds = [friend.id]
    friend.status = 'party'
    const delivery = Object.values(state.quests).find(q => q.templateId === 'delivery' && q.originNodeId === 'home')!
    const accepted = play(state, { type: 'ACCEPT_QUEST', questId: delivery.id })
    accepted.quests[delivery.id].status = 'objectiveComplete'
    const amount = Math.round(delivery.rewardXP * 120 / 100)
    expect(panel(accepted, 'journal')).toContain(`${amount} 潜能`)
    const action = { type: 'REPORT_QUEST', questId: delivery.id } as const
    const paid = play(accepted, action)
    expect(paid.player.potential).toBe(amount)
    expect(paid.npcs[friend.id].potential).toBe(friend.potential)
    expect(paid.npcs[friend.id].gold).toBeGreaterThan(friend.gold)
    const text = paid.history.find(event => event.type === 'QuestReported')!.text
    expect(text).toContain(`${amount} 点潜能`)
    expect(panel(paid, 'party')).toContain(`当前潜能 ${amount}`)
    expect([text, panel(paid, 'party'), panel(paid, 'journal')].join('')).not.toMatch(/XP|经验/)
    expect(dispatch(paid, action).ok).toBe(false)
  })
})

describe('同格式 v0.11 存档迁移', () => {
  it('移除旧累计值，保留两代人物的剩余潜能、装备、法术、特质、个人事件与原有日志', () => {
    let state = start()
    state.houses.home = { purchasedHour: 0, storage: {} }
    state.partner = { npcId: 'home_aran', nodeId: 'home', sinceHour: 0, lastContactDay: 0 }
    state = withLegacyChild(state, '小舟', 'mage')
    const heir = state.dynasty.children[0]
    state.worldHour = adulthoodHour(heir)
    advanceDescendants(state)
    const child = state.npcs[heir.id]
    recordTraitEvent(state, child, 'danger', 10)
    child.potential = 13
    state.player.potential = 41
    state.player.skills = ['brace']
    log(state, 'BattleWon', '旧记事，获得 65 点经验和潜能。')
    const next = play(play(state, { type: 'RETIRE' }), { type: 'SUCCEED', childId: heir.id })
    const legacy = structuredClone(next)
    const actors = [legacy.player, ...Object.values(legacy.npcs), legacy.dynasty.archives[0].actor, legacy.dynasty.children[0]]
    actors.forEach((actor, i) => Object.assign(actor, { lifetimeXP: 80 + i }))
    expect(validateGameState(legacy)).toBe(false)
    const result = decodeSave(encode(legacy))
    if (!result.ok) throw Error(result.error)
    const restored = result.value.state
    expect(restored.player.potential).toBe(13)
    expect(restored.npcs['family-founder'].potential).toBe(41)
    expect(restored.dynasty.archives[0].actor.potential).toBe(41)
    expect(restored.history.some(e => e.text.includes('65 点经验和潜能'))).toBe(true)
    expect(restored).toEqual(next)
    let file = ''
    const storage = { getItem: () => file || null, setItem: (_: string, text: string) => { file = text } }
    expect(importSave('1', encode(legacy), true, storage).ok).toBe(true)
    const exported = exportSave('1', storage)
    if (!exported.ok) throw Error(exported.error)
    expect(exported.value).not.toContain('lifetimeXP')
    expect(JSON.parse(exported.value).state.player.potential).toBe(13)
  })

  it('无效的旧累计值和潜能均不能覆盖原槽', () => {
    const original = encode(start())
    const storage = { getItem: () => original, setItem: vi.fn() }
    for (const field of ['potential', 'lifetimeXP']) {
      for (const value of [-1, 1.5, '42', null, Number.MAX_SAFE_INTEGER + 1]) {
        const state = start()
        Object.assign(state.npcs.home_aran, { [field]: value })
        expect(importSave('1', encode(state), true, storage).ok).toBe(false)
      }
    }
    expect(storage.setItem).not.toHaveBeenCalled()
  })
})
