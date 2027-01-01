import { describe, expect, it } from 'vitest'
import { BALANCE } from '../src/content/catalog'
import { dispatch, newGame } from '../src/core/game'
import type { Command, GameState, Quest } from '../src/core/types'
import { loadGame, saveGame } from '../src/persistence/save'
import { dungeonFloor, dungeonView } from '../src/systems/dungeon'

const directions = [{ dx: 1, dy: 0 }, { dx: -1, dy: 0 }, { dx: 0, dy: 1 }, { dx: 0, dy: -1 }]

function apply(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(`${command.type}：${result.error}`)
  return result
}

function nextToTrap(state = newGame({ name: '探灯人', origin: 'warrior', seed: 43 })) {
  state.location = { kind: 'dungeon', nodeId: 'grove' }
  state = apply(state, { type: 'ENTER_DUNGEON' }).state
  const { rows } = dungeonFloor('grove', 1, state.seed)!
  const y = rows.findIndex(row => row.includes('^'))
  const x = rows[y].indexOf('^')
  const step = directions.find(({ dx, dy }) => rows[y - dy]?.[x - dx] === '.')!
  state.location = { kind: 'dungeon', nodeId: 'grove', floor: 1, x: x - step.dx, y: y - step.dy }
  return { state, step, marker: `1:${x},${y}` }
}

describe('地牢观察与机关拆解', () => {
  it('观察记录当前环境，只描述视野内的事物，且不消耗时间或随机数', () => {
    const { state } = nextToTrap()
    const view = dungeonView(state)!
    const observed = apply(state, { type: 'OBSERVE_DUNGEON' })
    expect(observed.events).toEqual([expect.objectContaining({ type: 'DungeonObserved', text: view.observation })])
    expect(view.observation).toContain('枯藤绷得异常笔直')
    expect(observed.state.worldHour).toBe(state.worldHour)
    expect(observed.state.rngState).toBe(state.rngState)
    expect(observed.state.dungeonState).toEqual(state.dungeonState)

    const rows = view.rows
    const entrance = rows.findIndex(row => row.includes('<'))
    state.location = { kind: 'dungeon', nodeId: 'grove', floor: 1, x: rows[entrance].indexOf('<'), y: entrance }
    const entryView = dungeonView(state)!
    expect([...entryView.markers].some(([key, marker]) => marker === 'trap' && !entryView.visible.has(key))).toBe(true)
    expect(entryView.observation).not.toContain('枯藤绷得异常笔直')
  })

  it('未受训的成员也能尝试，完成机关课程后拆解机会更高', () => {
    let state = newGame({ name: '学徒', origin: 'warrior', seed: 43 })
    const novice = dungeonView(nextToTrap(structuredClone(state)).state)!.disarm
    expect(novice?.chance).toBeGreaterThan(0)
    state.location = { kind: 'town', nodeId: 'oak' }
    state.player.potential = 20
    const { gold, potential, hours } = BALANCE.dungeon.trapTraining
    state = apply(state, { type: 'LEARN_TRAP_DISARM' }).state
    expect(state.player.trapTraining).toBe(true)
    expect(state.gold).toBe(BALANCE.start.gold - gold)
    expect(state.player.potential).toBe(20 - potential)
    expect(state.worldHour).toBe(hours)
    expect(dungeonView(nextToTrap(state).state)!.disarm!.chance).toBeGreaterThan(novice!.chance)
  })

  it('选出队伍中成功率最高的临时同行者，拆除后由执行者获得潜能且读档保留', () => {
    const { state, step, marker } = nextToTrap()
    const guest = Object.values(state.npcs).find(npc => npc.nodeId === 'home' && npc.recruitable)!
    guest.nodeId = 'grove'
    guest.stats.AGI = guest.stats.INT = 25
    guest.trapTraining = true
    guest.traits = [{ id: 'gifted', source: 'innate', hour: 0 }]
    const questId = `quest-${state.nextQuestId++}`
    const accepted: Quest = {
      id: questId, templateId: 'rescue', title: '同行测试', description: '帮助获救旅人离开地牢。',
      issuerId: 'home_aran', originNodeId: 'home', targetNodeId: 'grove', targetNpcId: guest.id,
      targetFloor: 1, quantity: 1, status: 'accepted', risk: 2, illegal: false, progress: 0,
      offerExpiryHour: 24, acceptedHour: 0, deadlineHour: 72, rewardGold: 20, rewardXP: 10,
      reimbursement: 0, discovered: true, settled: false, escorting: true,
    }
    state.quests[questId] = accepted
    state.rngState = 1
    const quote = dungeonView(state)!.disarm!
    expect(quote.actorName).toBe(guest.name)
    expect(quote.potential).toBe(Math.round(quote.basePotential * 120 / 100))
    const result = apply(state, { type: 'DISARM_TRAP' })
    expect(result.state.worldHour).toBe(state.worldHour + quote.hours)
    expect(result.state.npcs[guest.id]).not.toHaveProperty('lifetimeXP')
    expect(result.state.npcs[guest.id].potential).toBe(guest.potential + quote.potential)
    expect(result.state.player.potential).toBe(state.player.potential)
    expect(result.state.history.at(-1)?.text).toContain(guest.name)
    expect(result.state.history.at(-1)?.text).toContain('潜能')
    expect(result.state.history.at(-1)?.text).not.toMatch(/XP|经验/)
    expect(result.state.dungeonState.grove.traps?.[marker]).toBe(true)
    expect(result.autosave).toBe(true)

    const store = new Map<string, string>()
    const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value) } }
    expect(saveGame('1', result.state, false, storage).ok).toBe(true)
    const loaded = loadGame('1', storage)
    if (!loaded.ok) throw new Error(loaded.error)
    const saved = loaded.value.state
    expect(saved.npcs[guest.id].potential).toBe(guest.potential + quote.potential)
    expect(dispatch(saved, { type: 'DISARM_TRAP' }).ok).toBe(false)
    expect(apply(saved, { type: 'MOVE_DUNGEON', ...step }).state.player.hp).toBe(state.player.hp)
  })

  it('拆解失败触发与踩中相同的伤害，之后无法再次触发或重复获益', () => {
    const { state, step, marker } = nextToTrap()
    state.rngState = 3758096384
    const failed = apply(state, { type: 'DISARM_TRAP' }).state
    const walked = apply(state, { type: 'MOVE_DUNGEON', ...step }).state
    expect(failed.history.at(-1)?.text).toContain('拆解失败')
    expect(failed.player.hp).toBe(walked.player.hp)
    expect(failed.player.hp).toBe(state.player.hp - BALANCE.dungeon.trapDamage.grove)
    expect(failed.player.potential).toBe(state.player.potential)
    expect(failed.dungeonState.grove.traps?.[marker]).toBe(true)
    expect(dispatch(failed, { type: 'DISARM_TRAP' }).ok).toBe(false)
    expect(apply(failed, { type: 'MOVE_DUNGEON', ...step }).state.player.hp).toBe(failed.player.hp)
  })
})
