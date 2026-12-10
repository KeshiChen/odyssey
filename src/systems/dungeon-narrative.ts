import type { HistoryEvent, Region } from '../core/types'

export interface DungeonPosition { x: number; y: number }
type Landmark = 'enemy' | 'trap' | 'spent' | 'key' | 'door' | 'unlocked' | 'chest' | 'loot' | 'up' | 'down' | 'exit'

interface LandmarkAt {
  point: DungeonPosition
  kind: Landmark
}

interface Scene extends DungeonPosition {
  region: Region
  rows: string[]
  visible: Set<string>
  enemies: Map<string, string>
  chests: Set<string>
  bossLoot: Set<string>
  markers: Map<string, 'key' | 'door' | 'unlocked' | 'trap' | 'spent'>
  floor: number
  sign: string
}

const directions = [
  { dx: 0, dy: -1, label: '北' }, { dx: 1, dy: 0, label: '东' },
  { dx: 0, dy: 1, label: '南' }, { dx: -1, dy: 0, label: '西' },
]
const passages: Record<Region, string> = {
  river: '湿漉漉的石面映着灯火',
  north: '冷气从岩缝里漫出来',
  west: '沾水的根须贴着石缝垂下',
  coast: '墙缝里的盐霜在灯下发白',
  south: '细砂贴着地面，一阵一阵地掠过石板',
}
const landmarkNames: Record<Landmark, string> = {
  enemy: '有敌影活动', trap: '有尚未触发的机关', spent: '有一处已经失效的机关',
  key: '有一把石门钥匙', door: '是一道锁住的石门', unlocked: '有已打开的石门',
  chest: '有可以开启的宝箱', loot: '有首领留下的战利品', up: '有上行的台阶',
  down: '有下行的台阶', exit: '能看见通往地面的出口',
}
const NARRATED = new Set([
  'DungeonEntered', 'DungeonMoved', 'DungeonStairs', 'DungeonEncounter',
  'DungeonKey', 'DungeonDoor', 'DungeonTrap', 'DungeonTrapDisarmed', 'DungeonTrapInterrupted', 'DungeonRelic', 'ItemAcquired',
  'BossLootRecovered', 'QuestProgressed', 'BattleWon', 'BattleEscaped', 'BattleNegotiated', 'BattleSurrendered',
])

function tileAt(rows: string[], x: number, y: number) {
  return rows[y]?.[x] ?? '#'
}

function openWays(rows: string[], { x, y }: DungeonPosition, visible?: Set<string>, locked?: Scene['markers']) {
  return directions.filter(({ dx, dy }) => {
    const key = `${x + dx},${y + dy}`
    return (!visible || visible.has(key)) && tileAt(rows, x + dx, y + dy) !== '#' && locked?.get(key) !== 'door'
  })
}

function terrain(rows: string[], position: DungeonPosition, visible?: Set<string>) {
  const ways = openWays(rows, position, visible)
  if (ways.length < 2) return 'alcove'
  if (ways.length > 2) return 'chamber'
  return ways[0].dx + ways[1].dx === 0 && ways[0].dy + ways[1].dy === 0 ? 'corridor' : 'corner'
}

const terrainText = {
  alcove: '石壁在这里收拢成一处窄角',
  chamber: '通道在这里展开，几条路汇在一处',
  corridor: '两侧石壁之间留着一条直廊',
  corner: '通道沿石壁折了个弯',
}

function bearing(from: DungeonPosition, { x, y }: DungeonPosition) {
  const ns = y < from.y ? '北' : y > from.y ? '南' : ''
  const ew = x < from.x ? '西' : x > from.x ? '东' : ''
  return ns || ew ? `${ns}${ew}侧` : '脚边'
}

function distance(a: DungeonPosition, b: DungeonPosition) {
  return Math.abs(b.x - a.x) + Math.abs(b.y - a.y)
}

function landmarks(scene: Scene) {
  const found: LandmarkAt[] = []
  for (const key of scene.visible) {
    const [x, y] = key.split(',').map(Number)
    const point = { x, y }
    const tile = tileAt(scene.rows, x, y)
    const kind = scene.enemies.has(key) ? 'enemy' :
      scene.bossLoot.has(key) ? 'loot' : scene.chests.has(key) ? 'chest' :
        scene.markers.get(key) ?? (tile === '<' ? (scene.floor === 1 ? 'exit' : 'up') : tile === '>' ? 'down' : undefined)
    if (kind) found.push({ point, kind })
  }
  return found.sort((a, b) => distance(scene, a.point) - distance(scene, b.point))
}

export function describeDungeon(scene: Scene) {
  const ways = openWays(scene.rows, scene, scene.visible, scene.markers)
  const route = ways.length ? `可向${ways.map(way => way.label).join('、')}移动。` : ''
  const found = landmarks(scene)
  const samples = [...new Map(found.map(feature => [`${feature.kind}:${bearing(scene, feature.point)}`, feature])).values()].slice(0, 4)
  const details = samples.map(({ point, kind }) => kind === 'trap'
    ? `${bearing(scene, point)}${scene.sign}，留神机关。`
    : `${bearing(scene, point)}${landmarkNames[kind]}。`)
  return [`举灯望去，${terrainText[terrain(scene.rows, scene, scene.visible)]}。${passages[scene.region]}。`, route, ...details].join('')
}

export function changedDungeonTerrain(rows: string[], from: DungeonPosition, to: DungeonPosition) {
  const previous = terrain(rows, from)
  const current = terrain(rows, to)
  return previous === current ? undefined : `${terrainText[current]}。`
}

export function recentDungeonNarration(history: HistoryEvent[], nodeId: string) {
  const recent: string[] = []
  for (let index = history.length - 1; index >= 0 && recent.length < 5; index--) {
    const event = history[index]
    if (event.locationId !== nodeId || !NARRATED.has(event.type)) continue
    recent.push(event.text)
    if (event.type === 'DungeonEntered') break
  }
  return recent.reverse()
}
