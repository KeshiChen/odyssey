import { describe, expect, it } from 'vitest'
import { BALANCE } from '../src/content/catalog'
import { rollDungeonEncounter, rollEncounter } from '../src/content/ecology'
import { dispatch, newGame } from '../src/core/game'
import type { Command, GameState } from '../src/core/types'
import { loadGame, saveGame } from '../src/persistence/save'
import { dungeonFloor, dungeonView, isDungeonBoss, validateDungeonPosition } from '../src/systems/dungeon'

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(`${command.type}: ${result.error}`)
  return result.state
}

function marker(rows: string[], tile: string) {
  const y = rows.findIndex(row => row.includes(tile))
  if (y < 0) throw new Error(`Dungeon floor lacks ${tile}`)
  return { x: rows[y].indexOf(tile), y }
}

function randomWorld() {
  const state = newGame({ name: '雾道寻源', origin: 'warrior', worldMode: 'random', worldSize: 'small', worldSeed: 17 })
  if (!state.world) throw new Error('The seeded world could not be generated.')
  return { state, world: state.world }
}

function enter(state: GameState, nodeId: string) {
  state.location = { kind: 'dungeon', nodeId }
  if (!state.discovered.includes(nodeId)) state.discovered.push(nodeId)
  return play(state, { type: 'ENTER_DUNGEON' })
}

function roundTrip(state: GameState) {
  const records = new Map<string, string>()
  const storage = {
    getItem: (key: string) => records.get(key) ?? null,
    setItem: (key: string, value: string) => { records.set(key, value) },
  }
  const saved = saveGame('1', state, false, storage)
  if (!saved.ok) throw new Error(saved.error)
  const restored = loadGame('1', storage)
  if (!restored.ok) throw new Error(restored.error)
  return restored.value.state
}

function nextTo(rows: string[], point: { x: number; y: number }) {
  const step = [{ dx: 1, dy: 0 }, { dx: -1, dy: 0 }, { dx: 0, dy: 1 }, { dx: 0, dy: -1 }]
    .find(({ dx, dy }) => rows[point.y - dy]?.[point.x - dx] === '.')
  if (!step) throw new Error('The fixture needs an empty tile beside the target.')
  return { x: point.x - step.dx, y: point.y - step.dy, ...step }
}

describe('P3 随机世界中的地下城', () => {
  it('入口、双向楼梯和首领位置读取已生成快照，沿用地图本身的层数与坐标', () => {
    const { state, world } = randomWorld()
    const dungeon = Object.entries(world.dungeons).find(([, floors]) => floors.length > 1)
    if (!dungeon) throw new Error('The generated world lacks a multi-level dungeon.')
    const [nodeId, floors] = dungeon
    let arrival = play(state, { type: 'TRAVEL_TO', nodeId })
    for (let step = 0; arrival.travel && step < world.edges.length; step++) {
      const type = arrival.travel.paused === 'encounter' ? 'PEACE_TRAVEL' : 'CONTINUE_TRAVEL'
      arrival = play(arrival, { type })
    }
    expect(arrival.location).toEqual({ kind: 'dungeon', nodeId })
    let inside = play(arrival, { type: 'ENTER_DUNGEON' })
    expect(inside.location).toMatchObject({ kind: 'dungeon', nodeId, floor: 1, ...marker(floors[0].rows, '<') })
    expect(dungeonView(inside)).toMatchObject({ floorCount: floors.length, rows: floors[0].rows, region: world.nodes[nodeId].region })
    expect(dungeonFloor(nodeId, 1, 1, world)).toEqual(floors[0])
    expect(dungeonFloor(nodeId, 1, 83, world)).toEqual(floors[0])
    expect(dungeonFloor(nodeId, floors.length + 1, 83, world)).toBeUndefined()
    expect(dungeonFloor(nodeId, 1, 83)).toBeUndefined()
    expect(validateDungeonPosition(inside.location, state.seed, world)).toBe(true)
    expect(validateDungeonPosition({ ...inside.location, floor: floors.length + 1 }, state.seed, world)).toBe(false)

    inside.location = { ...inside.location, ...marker(floors[0].rows, '>') }
    inside = play(inside, { type: 'INTERACT' })
    expect(inside.location).toMatchObject({ floor: 2, ...marker(floors[1].rows, '<') })
    const savedFloor = inside.world!.dungeons[nodeId][1]
    savedFloor.name = `${savedFloor.name}旧图`
    inside = roundTrip(inside)
    expect(dungeonView(inside)).toMatchObject({ name: savedFloor.name, rows: savedFloor.rows, floor: 2 })
    inside = play(inside, { type: 'INTERACT' })
    expect(inside.location).toMatchObject({ floor: 1, ...marker(floors[0].rows, '>') })
    inside.location = { ...inside.location, ...marker(floors[0].rows, '<') }
    inside = play(inside, { type: 'INTERACT' })
    expect(inside.location).toEqual({ kind: 'dungeon', nodeId })

    const bossDungeon = Object.entries(world.dungeons).find(([, layers]) => layers.some(layer => layer.boss))
    if (!bossDungeon) throw new Error('The generated world lacks a boss floor.')
    const [bossNodeId, bossLayers] = bossDungeon
    const bossIndex = bossLayers.findIndex(layer => layer.boss)
    const { x, y } = marker(bossLayers[bossIndex].rows, 'B')
    expect(isDungeonBoss(bossNodeId, `${bossIndex + 1}:${x},${y}`, state.seed, world)).toBe(true)
  })

  it('房间遭遇使用本世界的地区与楼层危险，独立于游玩过程中消耗的随机数', () => {
    const { state, world } = randomWorld()
    const [nodeId, floors] = Object.entries(world.dungeons)[0]
    const node = world.nodes[nodeId]
    for (let floor = 1; floor <= floors.length; floor++) {
      const danger = node.danger + Math.floor((floor - 1) / 2)
      expect(rollDungeonEncounter({ ...state }, nodeId, floor)).toEqual(rollEncounter({ ...state }, node.region, danger))
    }
    expect(rollDungeonEncounter({ ...state }, nodeId, floors.length + 1)).toEqual([])

    const floor = 1
    const rows = floors[0].rows
    const point = marker(rows, 'E')
    const { x, y, dx, dy } = nextTo(rows, point)
    const inside = enter(state, nodeId)
    inside.location = { ...inside.location, x, y }
    const moved = play(inside, { type: 'MOVE_DUNGEON', dx, dy })
    expect(moved.combat?.source).toMatchObject({ type: 'dungeon', nodeId, entityId: `${floor}:${point.x},${point.y}` })
    const enemies = moved.combat?.enemies.map(enemy => enemy.enemyId)
    expect(enemies?.length).toBeGreaterThan(0)
    const anotherRoll = play({ ...inside, seed: 716, rngState: 19 }, { type: 'MOVE_DUNGEON', dx, dy })
    expect(anotherRoll.combat?.enemies.map(enemy => enemy.enemyId)).toEqual(enemies)
  })

  it('生成地图的机关可观察和解除，补给箱按楼层发放奖励', () => {
    const { state, world } = randomWorld()
    const hasTrap = Object.entries(world.dungeons).find(([, floors]) => floors.some(floor => floor.rows.some(row => row.includes('^'))))
    if (!hasTrap) throw new Error('The generated world lacks a trap.')
    const [nodeId, floors] = hasTrap
    const index = floors.findIndex(floor => floor.rows.some(row => row.includes('^')))
    const floor = index + 1
    const rows = floors[index].rows
    const trap = marker(rows, '^')
    const { x, y } = nextTo(rows, trap)
    let inside = enter(state, nodeId)
    inside.location = { ...inside.location, floor, x, y }
    const before = dungeonView(inside)!
    expect(before.disarm?.damage).toBe(BALANCE.dungeon.trapBaseDamage + world.nodes[nodeId].danger * BALANCE.dungeon.trapDamagePerDanger)
    expect(play(inside, { type: 'OBSERVE_DUNGEON' }).history.at(-1)?.text).toBe(before.observation)

    inside.rngState = 1
    const cleared = play(inside, { type: 'DISARM_TRAP' })
    expect(cleared.dungeonState[nodeId].traps?.[`${floor}:${trap.x},${trap.y}`]).toBe(true)
    expect(cleared.player.lifetimeXP).toBe(inside.player.lifetimeXP + before.disarm!.experience)

    const chest = marker(rows, 'C')
    cleared.location = { ...cleared.location, ...chest }
    const rewarded = play(cleared, { type: 'INTERACT' })
    const item = floor === 1 ? 'potion' : 'ether'
    expect(rewarded.inventory[item]).toBe((cleared.inventory[item] ?? 0) + 1)
    expect(rewarded.gold).toBe(cleared.gold + 8 * floor)
    expect(rewarded.dungeonState[nodeId].opened[`${floor}:${chest.x},${chest.y}`]).toBe(true)
    const restored = roundTrip(rewarded)
    expect(restored.dungeonState[nodeId]).toEqual(rewarded.dungeonState[nodeId])
    expect(dungeonView(restored)?.markers.get(`${trap.x},${trap.y}`)).toBe('spent')
    expect(dungeonView(restored)?.chests.has(`${chest.x},${chest.y}`)).toBe(false)
  })

  it('生成石门只在取得本层钥匙后开启，开门状态在读档后保留', () => {
    const { state, world } = randomWorld()
    const locked = Object.entries(world.dungeons).find(([, floors]) => floors.some(floor => floor.rows.some(row => row.includes('D'))))
    if (!locked) throw new Error('The generated world lacks a locked door.')
    const [nodeId, floors] = locked
    const index = floors.findIndex(floor => floor.rows.some(row => row.includes('D')))
    const floor = index + 1
    const rows = floors[index].rows
    const door = marker(rows, 'D')
    const doorApproach = nextTo(rows, door)
    let inside = enter(state, nodeId)
    inside.location = { ...inside.location, floor, x: doorApproach.x, y: doorApproach.y }
    expect(dungeonView(inside)).toMatchObject({ blocked: true })
    expect(dispatch(inside, { type: 'MOVE_DUNGEON', dx: doorApproach.dx, dy: doorApproach.dy }).ok).toBe(false)

    const key = marker(rows, 'K')
    const keyApproach = nextTo(rows, key)
    inside.location = { ...inside.location, x: keyApproach.x, y: keyApproach.y }
    inside = play(inside, { type: 'MOVE_DUNGEON', dx: keyApproach.dx, dy: keyApproach.dy })
    expect(inside.dungeonState[nodeId].keys).toContain(String(floor))
    inside.location = { ...inside.location, x: doorApproach.x, y: doorApproach.y }
    inside = roundTrip(play(inside, { type: 'INTERACT' }))
    expect(dungeonView(inside)?.markers.get(`${door.x},${door.y}`)).toBe('unlocked')
    expect(play(inside, { type: 'MOVE_DUNGEON', dx: doorApproach.dx, dy: doorApproach.dy }).location).toMatchObject(door)
  })
})
