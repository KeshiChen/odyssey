import type { DungeonFloorDefinition } from '../content/content-packs'
import type { Region, WorldNode } from '../core/types'
import { integerRoll, pick, type Roll } from './generation-rng'

interface Cell { x: number; y: number }

const BOSSES: Record<Region, readonly [string, string]> = {
  river: ['silt_keeper', 'stone_keeper'],
  north: ['iron_keeper', 'frost_keeper'],
  west: ['forest_spirit', 'branch_keeper'],
  coast: ['tide_spirit', 'brine_keeper'],
  south: ['sand_keeper', 'obsidian_keeper'],
}

const CHAMBER_NAMES: Record<Region, readonly string[]> = {
  river: ['水蚀廊', '滴泉岔口', '沉泥仓', '断渠井', '暗涌石室'],
  north: ['寒石前廊', '铁缆岔口', '矿砂井', '霜缝阶', '冰壁石室'],
  west: ['根缝石径', '积叶井', '断枝侧室', '腐叶回廊', '老根内窟'],
  coast: ['咸雾拱道', '潮击回廊', '礁骨侧室', '回浪井', '断潮内窟'],
  south: ['滚沙前廊', '风蚀岔口', '沉炭井', '焦岩阶', '热砂石室'],
}

function createFloor(node: WorldNode, floor: number, floors: number, roll: Roll): DungeonFloorDefinition {
  const width = 15 + 2 * (Number(node.danger >= 3) + Number(floor >= 4))
  const height = 13 + 2 * (Number(floor >= 2) + Number(floor >= 4))
  const divider = Math.floor(width / 2) + integerRoll(roll, -1, 1)
  const middle = Math.floor(height / 2) + integerRoll(roll, -1, 1)
  const grid = Array.from({ length: height }, () => Array<string>(width).fill('#'))
  const carve = (left: number, right: number, top: number, bottom: number) => {
    for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) grid[y][x] = '.'
  }
  const wings = [[2, divider - 2], [divider + 2, width - 3]]
  const corridors: number[] = []
  for (const [left, right] of wings) {
    const corridorX = integerRoll(roll, left + 1, right - 1)
    corridors.push(corridorX)
    carve(left, right, integerRoll(roll, 1, 2), middle - integerRoll(roll, 1, 2))
    carve(left, right, middle + integerRoll(roll, 1, 2), height - integerRoll(roll, 2, 3))
    carve(corridorX, corridorX, middle - 2, middle + 2)
  }
  carve(corridors[0], corridors[1], middle, middle)
  const locked = node.danger >= 3 && floor >= 2 && roll() < .65
  if (locked) grid[middle][divider] = 'D'
  else if (roll() < .6) carve(corridors[0], corridors[1], middle + 2, middle + 2)

  function mark(tile: string, allowed: (point: Cell) => boolean) {
    const available: Cell[] = []
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
      if (grid[y][x] === '.' && allowed({ x, y })) available.push({ x, y })
    }
    const cell = pick(available, roll)
    grid[cell.y][cell.x] = tile
    return cell
  }
  const west = ({ x }: Cell) => x < divider - 1
  const east = ({ x }: Cell) => x > divider + 1
  const entrance = mark('<', point => west(point) && point.y <= middle - 2)
  const clearOfEntrance = (p: Cell) => Math.abs(p.x - entrance.x) + Math.abs(p.y - entrance.y) > 2
  if (locked) mark('K', p => west(p) && p.y > middle)
  if (floor < floors) mark('>', p => east(p) && p.y > middle)
  const boss = floor === floors && node.danger >= 3
    ? node.region === 'south' && node.danger >= 5 ? 'astral_keeper' : BOSSES[node.region][Number(node.danger >= 4)]
    : undefined
  if (boss) mark('B', p => east(p) && p.y > middle)
  mark('Q', p => east(p) && p.y > middle)
  mark('H', p => east(p) && p.y < middle)
  mark('C', p => west(p) && p.y > middle)
  mark('E', p => west(p) && clearOfEntrance(p))
  if (node.danger >= 2 || floor >= 2) mark('E', east)
  const fixedEnemy = node.danger <= 1 && floor === 1 ? 'r' : node.danger <= 2 ? 'w' : floor === 1 ? 'b' : 's'
  mark(fixedEnemy, p => east(p) && p.y < middle)
  if (floor > 1 || node.danger >= 2) mark('^', p => clearOfEntrance(p) && (p.x === corridors[0] || p.x === corridors[1]))
  if (node.danger >= 4 && floor >= 3) mark('^', p => east(p) && p.y >= middle)

  if (roll() < .5) for (const row of grid) row.reverse()
  if (roll() < .5) grid.reverse()
  const name = CHAMBER_NAMES[node.region][floor - 1]
  return { name, rows: grid.map(row => row.join('')), ...(boss && { boss }) }
}

export function generateDungeon(node: WorldNode, roll: Roll): DungeonFloorDefinition[] {
  const floors = node.floors ?? 1
  return Array.from({ length: floors }, (_, index) => createFloor(node, index + 1, floors, roll))
}
