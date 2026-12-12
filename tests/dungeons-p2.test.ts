import { describe, expect, it } from 'vitest'
import { BALANCE, ENEMIES, NODES } from '../src/content/catalog'
import { dispatch, newGame } from '../src/core/game'
import type { Command, GameState, Quest } from '../src/core/types'
import { loadGame, saveGame } from '../src/persistence/save'
import { startCombat } from '../src/systems/combat'
import { DUNGEONS, dungeonFloor, dungeonView, isDungeonBoss } from '../src/systems/dungeon'

type Point = { x: number; y: number }
const DIRECTIONS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const
const LEGACY_IDS = ['cave', 'ruin', 'grove', 'tide']
const SEEDS = [0, 1, 7, 68, 910, 0x91e10da5, 0xffffffff]

function pointAt(rows: string[], tile: string): Point {
  const y = rows.findIndex(row => row.includes(tile))
  if (y < 0) throw new Error(`Missing tile ${tile}`)
  return { x: rows[y].indexOf(tile), y }
}

function reachable(rows: string[], origin: Point) {
  const start = { ...origin, key: false, steps: [] as Point[] }
  const pending = [start]
  const seen = new Set([`${origin.x},${origin.y}:false`])
  for (const point of pending) {
    for (const [dx, dy] of DIRECTIONS) {
      const x = point.x + dx
      const y = point.y + dy
      const tile = rows[y]?.[x] ?? '#'
      if (tile === '#' || (tile === 'D' && !point.key)) continue
      const key = point.key || tile === 'K'
      const visit = `${x},${y}:${key}`
      if (seen.has(visit)) continue
      seen.add(visit)
      pending.push({ x, y, key, steps: [...point.steps, { x: dx, y: dy }] })
    }
  }
  return pending
}

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(`${command.type}: ${result.error}`)
  return result.state
}

function travel(state: GameState, nodeId: string) {
  let journey = play(state, { type: 'TRAVEL_TO', nodeId })
  for (let stop = 0; journey.travel && stop < 12; stop++) {
    journey = play(journey, { type: journey.travel.paused === 'encounter' ? 'PEACE_TRAVEL' : 'CONTINUE_TRAVEL' })
  }
  expect(journey.location).toMatchObject({ nodeId })
  expect(journey.travel).toBeUndefined()
  return journey
}

function win(state: GameState) {
  let battle = state
  for (let tick = 0; battle.combat && tick < 750; tick++) {
    const actorId = battle.combat.readyQueue[0]
    const targetId = battle.combat.enemies.find(enemy => enemy.hp > 0)?.id
    battle = play(battle, actorId ? { type: 'COMBAT_ACTION', action: 'attack', actorId, targetId } : { type: 'COMBAT_TICK' })
  }
  expect(battle.combat).toBeUndefined()
  expect(battle.ending).toBeUndefined()
  return battle
}

function walk(state: GameState, tile: string) {
  const { nodeId, floor, x, y } = state.location
  const rows = dungeonFloor(nodeId, floor!, state.seed)!.rows
  const destination = pointAt(rows, tile)
  const path = reachable(rows, { x: x!, y: y! }).find(point => point.x === destination.x && point.y === destination.y)
  if (!path) throw new Error(`${nodeId}:${floor} ${tile} is unreachable`)
  let walked = state
  for (const step of path.steps) {
    const next = { x: walked.location.x! + step.x, y: walked.location.y! + step.y }
    if (rows[next.y][next.x] === 'D' && !walked.dungeonState[nodeId].doors?.[`${floor}:${next.x},${next.y}`]) {
      walked = play(walked, { type: 'INTERACT' })
    }
    walked = play(walked, { type: 'MOVE_DUNGEON', dx: step.x, dy: step.y })
    if (walked.combat) walked = win(walked)
  }
  return walked
}

describe('P2 迷宫和遗物', () => {
  it('18 座迷宫的单层入口可达全部地砖，14 座新增迷宫有不同种子布局和有战利品的首领', () => {
    const nodes = Object.values(NODES).filter(node => node.kind === 'dungeon')
    expect(nodes).toHaveLength(18)
    expect(Object.keys(DUNGEONS)).toHaveLength(nodes.length)
    for (const node of nodes) {
      const layouts = DUNGEONS[node.id]
      expect(layouts).toHaveLength(node.floors!)
      const added = !LEGACY_IDS.includes(node.id)
      const shapes = new Set<string>()
      for (const seed of SEEDS) {
        for (let index = 1; index <= layouts.length; index++) {
          const map = dungeonFloor(node.id, index, seed)!
          const flat = map.rows.join('')
          const reached = reachable(map.rows, pointAt(map.rows, '<'))
          expect(new Set(reached.map(point => `${point.x},${point.y}`)).size, `${node.id}:${index} ${seed}`)
            .toBe(flat.replaceAll('#', '').length)
          expect(dungeonFloor(node.id, index, seed)).toEqual(map)
          if (index === 1) shapes.add(flat)
          if (added) expect(flat).toContain('H')
          if (!added || index !== layouts.length) continue
          const boss = pointAt(map.rows, 'B')
          expect(isDungeonBoss(node.id, `${index}:${boss.x},${boss.y}`, seed)).toBe(true)
          const { drop, loot } = ENEMIES[map.boss!]
          expect(Boolean(drop?.chance || loot?.some(entry => entry.chance > 0))).toBe(true)
          expect(flat).toContain('Q')
        }
      }
      if (added) expect(shapes.size).toBeGreaterThan(1)
    }
    expect(pointAt(dungeonFloor('cave', 1, 0xffffffff)!.rows, '<')).toEqual({ x: 2, y: 10 })
  })

  it('苔石洞可沿旧楼层下探到第四层，再沿原路撤回地面', () => {
    let state = newGame({ name: '踏水寻阶', origin: 'warrior', seed: 68 })
    state.player.stats.STR = 65
    state = play(travel(state, 'cave'), { type: 'ENTER_DUNGEON' })
    expect(dungeonView(state)?.floorCount).toBe(4)
    for (const floor of [2, 3, 4]) {
      state = play(walk(state, '>'), { type: 'INTERACT' })
      expect(state.location.floor).toBe(floor)
    }
    expect(dungeonView(state)?.name).toBe('回潮石心')
    expect(dungeonFloor('cave', 4, state.seed)?.rows.join()).not.toContain('>')
    for (const floor of [3, 2, 1, undefined]) {
      state = play(walk(state, '<'), { type: 'INTERACT' })
      expect(state.location.floor).toBe(floor)
    }
  })

  it('相同敌人的实战数值随星陨深坑的楼层增加，队员成长不会改变敌人', () => {
    const baseline = newGame({ name: '星陨探路人', origin: 'warrior', seed: 9 })
    const template = ENEMIES.skeleton
    expect(NODES.mine.floors).toBe(5)
    expect(NODES.crater.floors).toBe(6)
    let known = { hp: template.hp, attack: template.attack, defense: template.defense }
    for (const floor of [1, 2, 3, 4, 5, 6]) {
      const [enemy, unchanged] = [baseline.player.stats.STR, 65].map(strength => {
        const state = structuredClone(baseline)
        state.player.stats.STR = strength
        const point = pointAt(dungeonFloor('crater', floor, state.seed)!.rows, '<')
        state.location = { kind: 'dungeon', nodeId: 'crater', floor, ...point }
        const error = startCombat(state, ['skeleton'], {
          type: 'dungeon', nodeId: 'crater', entityId: `${floor}:2,2`, from: point,
        })
        expect(error).toBeUndefined()
        return state.combat!.enemies[0]
      })
      expect(enemy).toEqual(unchanged)
      if (floor === 1) expect(enemy).toMatchObject(known)
      else {
        expect(enemy.hp).toBeGreaterThan(known.hp)
        expect(enemy.attack).toBeGreaterThan(known.attack)
        expect(enemy.defense).toBeGreaterThan(known.defense)
      }
      known = { hp: enemy.hp, attack: enemy.attack, defense: enemy.defense }
    }
    expect(dungeonFloor('crater', 7, baseline.seed)).toBeUndefined()
  })

  it('从溪桥出发，完成岸下旧磨坊的首领战、寻宝和回城报告', () => {
    let state = newGame({ name: '磨坊寻路人', origin: 'warrior', seed: 62 })
    const issuer = Object.values(state.quests).find(quest => quest.originNodeId === 'home')!.issuerId
    const id = `quest-${state.nextQuestId++}`
    const quest: Quest = {
      id, templateId: 'retrieve', title: '旧磨坊试炼', description: '从底库取回磨坊遗物。',
      issuerId: issuer, originNodeId: 'home', targetNodeId: 'mill', targetFloor: 2, itemId: 'relic',
      quantity: 1, status: 'offered', risk: 2, illegal: false, progress: 0, offerExpiryHour: 72,
      rewardGold: 90, rewardXP: 30, reimbursement: 0, settled: false, discovered: false,
    }
    state.quests[id] = quest
    state = play(state, { type: 'ACCEPT_QUEST', questId: id })
    const recruits = Object.values(state.npcs).filter(npc => npc.homeNodeId === 'home' && npc.recruitable).slice(0, 2)
    for (const npc of recruits) state = play(state, { type: 'RECRUIT', npcId: npc.id })

    state = travel(state, 'mill')
    state = play(state, { type: 'ENTER_DUNGEON' })
    state = play(walk(state, '>'), { type: 'INTERACT' })
    state = walk(state, 'Q')
    expect(state.history.some(event => event.type === 'BattleWon' && event.subjectIds.includes('silt_keeper'))).toBe(true)
    const defeated = Object.keys(state.dungeonState.mill.defeated).find(entity => isDungeonBoss('mill', entity, state.seed))!
    expect(defeated).toBeTruthy()
    state = play(state, { type: 'INTERACT' })
    expect(state.questItems[id]?.itemId).toBe('relic')
    expect(state.quests[id].status).toBe('objectiveComplete')
    state = play(walk(state, '<'), { type: 'INTERACT' })
    state = play(walk(state, '<'), { type: 'INTERACT' })
    const home = travel(state, 'home')
    const rewarded = play(home, { type: 'REPORT_QUEST', questId: id })
    expect(rewarded.quests[id].status).toBe('reported')
    expect(rewarded.gold).toBe(home.gold + quest.rewardGold / 3)
    for (const npc of recruits) expect(rewarded.npcs[npc.id].gold).toBe(home.npcs[npc.id].gold + quest.rewardGold / 3)
    expect(rewarded.questItems[id]).toBeUndefined()
  })

  it('首领必掉装备在满包时留在原地，读档后仍只能拾取一次', () => {
    let state = newGame({ name: '回钟旅人', origin: 'warrior', seed: 62 })
    state.player.stats.STR = 65
    state.inventory = { potion: 1, grain: BALANCE.economy.capacity - 1 }
    state.discovered.push('ruin')
    state.dungeonState.ruin = { explored: {}, opened: {}, defeated: {}, immuneSteps: 0 }
    const rows = dungeonFloor('ruin', 3, state.seed)!.rows
    const boss = pointAt(rows, 'S')
    const [dx, dy] = DIRECTIONS.find(([x, y]) => rows[boss.y - y]?.[boss.x - x] === '.')!
    state.location = { kind: 'dungeon', nodeId: 'ruin', floor: 3, x: boss.x - dx, y: boss.y - dy }
    const cell = `3:${boss.x},${boss.y}`
    state = win(play(state, { type: 'MOVE_DUNGEON', dx, dy }))
    expect(state.inventory.charm).toBeUndefined()
    expect(state.dungeonState.ruin.bossLoot?.[cell]).toEqual({ charm: 1 })
    expect(dispatch(state, { type: 'INTERACT' }).ok).toBe(false)

    const store = new Map<string, string>()
    const storage = { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value) } }
    expect(saveGame('1', state, false, storage).ok).toBe(true)
    const restored = loadGame('1', storage)
    if (!restored.ok) throw new Error(restored.error)
    expect(dungeonView(restored.value.state)?.prompt).toBe('拾取首领战利品')
    state = play(restored.value.state, { type: 'USE_ITEM', itemId: 'potion' })
    const recovered = dispatch(state, { type: 'INTERACT' })
    if (!recovered.ok) throw new Error(recovered.error)
    expect(recovered.autosave).toBe(true)
    expect(recovered.state.inventory.charm).toBe(1)
    expect(recovered.state.dungeonState.ruin.bossLoot).toBeUndefined()
    expect(dungeonView(recovered.state)?.prompt).not.toBe('拾取首领战利品')
  })
})
