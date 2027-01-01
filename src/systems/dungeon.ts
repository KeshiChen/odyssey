import { recordTraitEvent } from './trait-events'
import { BALANCE, DUNGEON_LAYOUTS, ENEMIES, ITEMS } from '../content/catalog'
import type { DungeonFloorDefinition as Floor } from '../content/content-packs'
import { rollDungeonEncounter } from '../content/ecology'
import { questGuests } from '../core/quest-guests'
import { countItem, grantPotential, log, party, random, removeItem } from '../core/shared'
import type { BattleOutcome, BattleSource, DungeonProgress, GameState, Location, Quest } from '../core/types'
import { worldNode } from '../world/access'
import { startCombat } from './combat'
import { changedDungeonTerrain, describeDungeon, recentDungeonNarration } from './dungeon-narrative'
import { spendTrap, trapDisarmQuote, trapSign, triggerTrap } from './dungeon-traps'
import { awardLoot, goldShareText, lootAwardText, shareGold } from './party-rewards'
import { activeHuntQuest, activeRelicQuest, collectQuestRelic } from './quests'

interface Point { x: number; y: number }
type AdvanceTime = (state: GameState, hours: number) => void
type DungeonBattle = Extract<BattleSource, { type: 'dungeon' }>
export type DungeonMarker = 'key' | 'door' | 'unlocked' | 'trap' | 'spent'

export const DUNGEONS: Record<string, Floor[]> = DUNGEON_LAYOUTS

export function dungeonLayouts(world?: GameState['world']) {
  return world ? world.dungeons : DUNGEONS
}

const ENEMY_TILES: Record<string, string> = {
  r: 'rat', w: 'wolf', b: 'bandit', s: 'skeleton', S: 'sentinel', g: 'forest_spirit', t: 'tide_spirit',
}
const BOSS_TILES = ['S', 'g', 't', 'B']
const DUNGEON_SALTS: Record<string, number> = { grove: 0x47524f56, tide: 0x54494445 }
const GATE_PRISM = 'gate_prism'
const OPEN_DIRECTIONS = [
  { x: 1, y: 0, direction: '东' }, { x: -1, y: 0, direction: '西' },
  { x: 0, y: 1, direction: '南' }, { x: 0, y: -1, direction: '北' },
]
const RESPAWN_HOURS = BALANCE.dungeon.enemyRespawnDays * BALANCE.time.hoursPerDay

function coordKey({ x, y }: Point) {
  return `${x},${y}`
}

function entityKey(floor: number, point: Point) {
  return `${floor}:${coordKey(point)}`
}

function findTile(floor: Floor, tile: string): Point | undefined {
  const y = floor.rows.findIndex(row => row.includes(tile))
  if (y >= 0) return { x: floor.rows[y].indexOf(tile), y }
}

function tileAt(floor: Floor, { x, y }: Point) {
  return floor.rows[y]?.[x] ?? '#'
}

function layoutHash(seed: number) {
  const first = Math.imul(seed ^ (seed >>> 16), 0x7feb352d)
  const second = Math.imul(first ^ (first >>> 15), 0x846ca68b)
  return (second ^ (second >>> 16)) >>> 0
}

function idHash(id: string) {
  return [...id].reduce((hash, letter) => Math.imul(hash, 31) + letter.charCodeAt(0), 0)
}

export function dungeonFloor(nodeId: string, floor: number, seed = 0, world?: GameState['world']): Floor | undefined {
  const layouts = dungeonLayouts(world)
  if (!Object.hasOwn(layouts, nodeId) || !Number.isInteger(floor) || floor < 1) return
  const map = layouts[nodeId][floor - 1]
  if (world || !map?.rows.some(row => row.includes('?'))) return map
  const salt = DUNGEON_SALTS[nodeId] ?? idHash(nodeId)
  const variation = layoutHash(seed ^ Math.imul(floor, 0x9e3779b9) ^ salt)
  const rows = map.rows.map((row, y) => {
    const tiles = [...row].map((tile, x) => tile === '?' ? (layoutHash(variation + y * 67 + x) % 3 ? '.' : '#') : tile)
    return (variation & 1 ? tiles.reverse() : tiles).join('')
  })
  return { ...map, rows }
}

export function validateDungeonPosition(location: Location, seed = 0, world?: GameState['world']) {
  if (location.kind !== 'dungeon' || !Object.hasOwn(dungeonLayouts(world), location.nodeId)) return false
  if (location.floor === undefined) return location.x === undefined && location.y === undefined
  const floor = dungeonFloor(location.nodeId, location.floor, seed, world)
  if (!floor || !Number.isInteger(location.floor) || location.x === undefined || location.y === undefined || !Number.isInteger(location.x) || !Number.isInteger(location.y)) return false
  return tileAt(floor, { x: location.x, y: location.y }) !== '#'
}

function interior(state: GameState) {
  const { kind, nodeId, floor, x, y } = state.location
  if (kind !== 'dungeon' || floor === undefined || x === undefined || y === undefined) return
  const node = worldNode(state, nodeId)
  const map = dungeonFloor(nodeId, floor, state.seed, state.world)
  const progress = state.dungeonState[nodeId]
  if (node?.kind === 'dungeon' && map && progress) return { nodeId, node, floor, x, y, map, progress }
}

type Interior = NonNullable<ReturnType<typeof interior>>

function hasLineOfSight(from: Point, to: Point, isBlocked: (point: Point) => boolean) {
  let { x, y } = from
  const dx = Math.abs(to.x - x)
  const dy = Math.abs(to.y - y)
  const stepX = Math.sign(to.x - x)
  const stepY = Math.sign(to.y - y)
  let error = dx - dy
  while (x !== to.x || y !== to.y) {
    const doubled = 2 * error
    if (doubled > -dy) { error -= dy; x += stepX }
    if (doubled < dx) { error += dx; y += stepY }
    if ((x !== to.x || y !== to.y) && isBlocked({ x, y })) return false
  }
  return true
}

function visibleAt(position: NonNullable<ReturnType<typeof interior>>) {
  const { map, floor, progress } = position
  const visible = new Set<string>()
  const radius = 4
  const isBlocked = (point: Point) => {
    const tile = tileAt(map, point)
    return tile === '#' || (tile === 'D' && !progress.doors?.[entityKey(floor, point)])
  }
  for (let y = Math.max(0, position.y - radius); y <= Math.min(map.rows.length - 1, position.y + radius); y++) {
    for (let x = Math.max(0, position.x - radius); x <= Math.min(map.rows[y].length - 1, position.x + radius); x++) {
      const distance = Math.abs(x - position.x) + Math.abs(y - position.y)
      if (distance <= radius && hasLineOfSight(position, { x, y }, isBlocked)) visible.add(coordKey({ x, y }))
    }
  }
  return visible
}

function reveal(state: GameState) {
  const view = interior(state)
  if (!view) return
  view.progress.explored[view.floor] = [...new Set([
    ...(view.progress.explored[view.floor] ?? []),
    ...visibleAt(view),
  ])]
}

function adjacentTrap(view: Interior, visible = visibleAt(view)) {
  for (const { x: dx, y: dy, direction } of OPEN_DIRECTIONS) {
    const point = { x: view.x + dx, y: view.y + dy }
    const entityId = entityKey(view.floor, point)
    if (visible.has(coordKey(point)) && tileAt(view.map, point) === '^' && !view.progress.traps?.[entityId]) {
      return { nodeId: view.nodeId, entityId, progress: view.progress, direction }
    }
  }
}

export function disarmTrap(state: GameState, advanceTime: AdvanceTime): string | undefined {
  const view = interior(state)
  if (!view || state.combat || state.ending || state.travel) return '请在探索地下城时靠近机关。'
  const site = adjacentTrap(view)
  if (!site) return '相邻地格没有可以拆解的机关。'
  const quote = trapDisarmQuote(state, view.nodeId)
  if (!quote) return '队伍中没有能执行拆解的成员。'

  advanceTime(state, quote.hours)
  if (state.ending) return
  const operator = [...party(state), ...questGuests(state)].find(actor => actor?.id === quote.actorId && actor.alive && actor.hp > 0)
  if (!operator) {
    log(state, 'DungeonTrapInterrupted', `${quote.actorName}已无法继续，拆解就此中断。`, [view.nodeId, quote.actorId])
    return
  }
  if (random(state) < quote.chance) {
    spendTrap(site)
    recordTraitEvent(state, operator, 'danger')
    const awardedPotential = grantPotential(state, quote.basePotential, operator)
    log(state, 'DungeonTrapDisarmed', `${quote.actorName}卡住了机关的机簧。石槽里响了一下，队伍可以继续前进。${quote.actorName}获得 ${awardedPotential} 点潜能。`, [view.nodeId, operator.id])
  } else {
    triggerTrap(state, site, quote.actorName)
  }
}

export function observeDungeon(state: GameState): string | undefined {
  if (state.combat || state.ending || state.travel) return '请在探索地下城时观察周围。'
  const view = dungeonView(state)
  if (!view) return '请先进入地下城。'
  log(state, 'DungeonObserved', view.observation, [view.nodeId])
}

function setFloor(state: GameState, nodeId: string, floor: number, arrival: '<' | '>') {
  const map = dungeonFloor(nodeId, floor, state.seed, state.world)
  const point = map && findTile(map, arrival)
  if (!point) return
  state.location = { kind: 'dungeon', nodeId, floor, ...point }
  reveal(state)
  return map
}

export function enterDungeon(state: GameState): string | undefined {
  const { nodeId, kind, floor } = state.location
  if (kind !== 'dungeon' || floor !== undefined || worldNode(state, nodeId)?.kind !== 'dungeon' ||
      !Object.hasOwn(dungeonLayouts(state.world), nodeId) || state.travel || state.combat || state.ending) return '当前无法进入地下城。'
  const progress = state.dungeonState[nodeId] ??= { explored: {}, opened: {}, defeated: {}, immuneSteps: 0 }
  const leftHour = progress.leftHour
  if (leftHour !== undefined && state.worldHour - leftHour >= RESPAWN_HOURS) {
    for (const [id, hour] of Object.entries(progress.defeated)) {
      if (!id.startsWith('quest:') && hour <= leftHour && !isDungeonBoss(nodeId, id, state.seed, state.world)) delete progress.defeated[id]
    }
  }
  progress.immuneSteps = 0
  const firstFloor = setFloor(state, nodeId, 1, '<')
  if (!firstFloor) return '找不到通往地下城的入口。'
  log(state, 'DungeonEntered', `走进${firstFloor.name}，入口处的天光逐渐隐去。`, [nodeId])
}

export function isDungeonBoss(nodeId: string, entityId: string, seed: number, world?: GameState['world']) {
  const [floorText, coords] = entityId.split(':')
  if (!coords) return false
  const [x, y] = coords.split(',').map(Number)
  const tile = dungeonFloor(nodeId, Number(floorText), seed, world)?.rows[y]?.[x]
  return !!tile && BOSS_TILES.includes(tile)
}

function mapEnemy(map: Floor, tile: string) {
  return tile === 'B' ? map.boss : ENEMY_TILES[tile]
}

function ecologyEnabled(state: GameState) {
  return state.settings.expandedArsenal !== false
}

function huntEntity(quest: Quest) {
  return `quest:${quest.id}`
}

function currentHunt(state: GameState, floor: number, progress: DungeonProgress) {
  const hunt = activeHuntQuest(state, floor)
  if (hunt?.targetEntityId && progress.defeated[huntEntity(hunt)] === undefined) return hunt
}

function hasKey(progress: DungeonProgress, floor: number) {
  return progress.keys?.includes(String(floor)) ?? false
}

function supplyReady(state: GameState, progress: DungeonProgress, entityId: string) {
  if (!progress.opened[entityId]) return true
  const opened = progress.chestHours?.[entityId]
  const refreshHours = BALANCE.dungeon.supplyRefreshDays * BALANCE.time.hoursPerDay
  return opened !== undefined && state.worldHour - opened >= refreshHours
}

function meetDungeonEnemies(state: GameState, enemyIds: string[], source: DungeonBattle) {
  const error = startCombat(state, enemyIds, source)
  if (error) return error
  const names = [...new Set(enemyIds.map(id => ENEMIES[id].name))].join('、')
  log(state, 'DungeonEncounter', `${names}察觉了队伍，拦在通道上。`, enemyIds)
}

export function moveDungeon(state: GameState, dx: number, dy: number, advanceTime: AdvanceTime): string | undefined {
  const view = interior(state)
  if (!view || state.combat || state.ending || state.travel) return '当前无法在地下城移动。'
  if (!Number.isInteger(dx) || !Number.isInteger(dy) || Math.abs(dx) + Math.abs(dy) !== 1) return '只能向相邻的一格移动。'
  const from = { x: view.x, y: view.y }
  const to = { x: view.x + dx, y: view.y + dy }
  const tile = tileAt(view.map, to)
  const entityId = entityKey(view.floor, to)
  if (tile === '#') return '前方是岩壁。'
  if (tile === 'D' && !view.progress.doors?.[entityId]) return '门锁着。获得钥匙后，可从门旁互动解锁。'

  const immune = view.progress.immuneSteps > 0
  if (immune) view.progress.immuneSteps--
  state.location = { kind: 'dungeon', nodeId: view.nodeId, floor: view.floor, ...to }
  advanceTime(state, BALANCE.time.dungeonMove)
  reveal(state)
  if (state.ending) return
  const terrainChange = tile === '.' ? changedDungeonTerrain(view.map.rows, from, to) : undefined
  if (terrainChange) log(state, 'DungeonMoved', terrainChange, [view.nodeId])
  if (tile === 'K' && !hasKey(view.progress, view.floor)) {
    (view.progress.keys ??= []).push(String(view.floor))
    log(state, 'DungeonKey', '拾起地上的钥匙。钥匙上的刻纹与本层石门相同。', [view.nodeId])
  }
  if (tile === '^') triggerTrap(state, { nodeId: view.nodeId, entityId, progress: view.progress })
  if (immune || state.ending) return

  if (tile === 'E' && ecologyEnabled(state) && view.progress.defeated[entityId] === undefined) {
    // A room keeps its formation on revisits and saves without consuming the world RNG.
    const roomSeed = layoutHash((state.world?.streamSeeds.dungeons ?? state.seed) ^ idHash(`${view.nodeId}:${entityId}`))
    const enemies = rollDungeonEncounter({ ...state, rngState: roomSeed }, view.nodeId, view.floor)
    if (enemies.length) return meetDungeonEnemies(state, enemies, { type: 'dungeon', nodeId: view.nodeId, entityId, from })
  }

  const monster = mapEnemy(view.map, tile)
  if (monster && view.progress.defeated[entityId] === undefined) {
    return meetDungeonEnemies(state, [monster], { type: 'dungeon', nodeId: view.nodeId, entityId, from })
  }
  if (tile === 'H') {
    const hunt = currentHunt(state, view.floor, view.progress)
    if (hunt?.targetEntityId) {
      const enemies = Array.from({ length: Math.min(2, hunt.quantity - hunt.progress) }, () => hunt.targetEntityId!)
      if (enemies.length) {
        return meetDungeonEnemies(state, enemies, { type: 'dungeon', nodeId: view.nodeId, entityId: huntEntity(hunt), from, questId: hunt.id })
      }
    }
  }
}

type Interaction = { type: 'up' | 'down' | 'exit'; label: string } |
  { type: 'supply'; label: string; entityId: string } |
  { type: 'bossLoot'; label: string; entityId: string } |
  { type: 'door'; label: string; entityId: string; blocked: boolean; prism: boolean } |
  { type: 'relic'; label: string; questId: string }

function getInteraction(state: GameState, view: Interior): Interaction | undefined {
  const stepped = tileAt(view.map, view)
  if (stepped === '<') return view.floor === 1 ? { type: 'exit', label: '离开地下城' } : { type: 'up', label: '上楼' }
  if (stepped === '>') return { type: 'down', label: '下楼' }

  const adjacent = [view, ...OPEN_DIRECTIONS.map(direction => ({ x: view.x + direction.x, y: view.y + direction.y }))]
  for (const point of adjacent) {
    const tile = tileAt(view.map, point)
    const entityId = entityKey(view.floor, point)
    if (view.progress.bossLoot?.[entityId]) return { type: 'bossLoot', label: '拾取首领战利品', entityId }
    if (tile === 'C' && supplyReady(state, view.progress, entityId)) return { type: 'supply', label: '打开补给箱', entityId }
    if (tile === 'D' && !view.progress.doors?.[entityId]) {
      const key = hasKey(view.progress, view.floor)
      const starGate = state.world ? view.node.region === 'south' && view.node.danger >= 4 : view.nodeId === 'crater'
      const prism = !key && starGate && ecologyEnabled(state) && countItem(state, GATE_PRISM) > 0
      return {
        type: 'door', entityId, blocked: !key && !prism, prism,
        label: prism ? `消耗${ITEMS[GATE_PRISM].name}开门` : key ? '解锁石门' : '需要本层钥匙',
      }
    }
    if (tile === 'Q' || tile === 'T') {
      const quest = activeRelicQuest(state, view.floor, tile === 'T')
      if (quest) return { type: 'relic', label: '打开委托宝箱', questId: quest.id }
    }
  }
}

export function interactDungeon(state: GameState, advanceTime: AdvanceTime): string | undefined {
  const view = interior(state)
  if (!view || state.combat || state.ending || state.travel) return '当前无法互动。'
  const interaction = getInteraction(state, view)
  if (!interaction) return '这里没有可以互动的目标。'

  switch (interaction.type) {
    case 'exit':
      view.progress.leftHour = state.worldHour
      view.progress.immuneSteps = 0
      state.location = { kind: 'dungeon', nodeId: view.nodeId }
      log(state, 'DungeonExited', '沿原路登上最后一级台阶，入口处重新有了天光。', [view.nodeId])
      break
    case 'up':
    case 'down': {
      const ascending = interaction.type === 'up'
      const map = setFloor(state, view.nodeId, view.floor + (ascending ? -1 : 1), ascending ? '>' : '<')
      if (!map) return '这道台阶无法通行。'
      const journey = ascending ? '沿台阶上行，回到' : '循着下行台阶，来到'
      log(state, 'DungeonStairs', `${journey}${map.name}。`, [view.nodeId])
      break
    }
    case 'supply': {
      const reward = !state.world && view.nodeId === 'cave' ? 4 * view.floor : 8 * view.floor
      const itemId = view.floor === 1 ? 'potion' : 'ether'
      const result = awardLoot(state, itemId)
      if (result.unclaimed) return '队员的背包放不下补给，物品仍留在箱中。'
      view.progress.opened[interaction.entityId] = true
      const chestHours = view.progress.chestHours ??= {}
      chestHours[interaction.entityId] = state.worldHour
      const shares = shareGold(state, reward)
      log(state, 'ItemAcquired', `掀开补给箱的盖子，找到 ${reward} G（${goldShareText(shares)}）。${lootAwardText(itemId, result.awards)}。`, [view.nodeId])
      advanceTime(state, BALANCE.time.dungeonChest)
      break
    }
    case 'bossLoot': {
      const bossLoot = view.progress.bossLoot!
      const remaining = bossLoot[interaction.entityId]
      const collected: string[] = []
      const awardedIds: string[] = []
      let cleared = false
      for (const [id, quantity] of Object.entries(remaining)) {
        const result = awardLoot(state, id, quantity)
        if (result.unclaimed === quantity) continue
        if (result.unclaimed) remaining[id] = result.unclaimed
        else delete remaining[id]
        cleared = true
        if (result.awards.length) {
          collected.push(lootAwardText(id, result.awards))
          awardedIds.push(id)
        }
      }
      if (!cleared) return '背包空间或携带上限不足，战利品仍留在这里。'
      if (!Object.keys(remaining).length) delete bossLoot[interaction.entityId]
      if (!Object.keys(bossLoot).length) delete view.progress.bossLoot
      log(state, 'BossLootRecovered', collected.length ? `${collected.join('、')}。` : '队伍已经持有这里留下的遗物。', awardedIds)
      break
    }
    case 'door': {
      if (interaction.blocked) return '这里需要本层钥匙。'
      if (interaction.prism && !removeItem(state, GATE_PRISM)) return '背包中没有星门棱钥。'
      const doors = view.progress.doors ??= {}
      doors[interaction.entityId] = true
      reveal(state)
      log(state, 'DungeonDoor', interaction.prism ? '星门棱钥启动了石门，钥匙随即碎裂。' : '用本层钥匙打开了石门。', [view.nodeId])
      break
    }
    case 'relic': {
      const error = collectQuestRelic(state, interaction.questId)
      if (error) return error
      const item = ITEMS[state.quests[interaction.questId].itemId ?? '']
      log(state, 'DungeonRelic', `你拨开箱内的碎布，将${item?.name ?? '委托遗物'}收进随身行囊。`, [view.nodeId, interaction.questId])
      advanceTime(state, BALANCE.time.dungeonChest)
      break
    }
  }
}

export function resolveDungeonCombat(state: GameState, source: DungeonBattle, outcome: BattleOutcome) {
  const progress = state.dungeonState[source.nodeId]
  if (!progress) return
  if (outcome === 'victory') {
    progress.defeated[source.entityId] = state.worldHour
  } else if (outcome === 'escape' || outcome === 'negotiated' || outcome === 'surrender') {
    state.location.x = source.from.x
    state.location.y = source.from.y
    progress.immuneSteps = 1
    reveal(state)
  }
}

export function dungeonView(state: GameState) {
  const data = interior(state)
  if (!data) return
  const { nodeId, node, floor, x, y, map, progress } = data
  const visible = visibleAt(data)
  const explored = new Set(progress.explored[floor] ?? [])
  const enemies = new Map<string, string>()
  const chests = new Set<string>()
  const bossLoot = new Set<string>()
  const markers = new Map<string, DungeonMarker>()
  const hunt = currentHunt(state, floor, progress)
  const huntTile = hunt && (Object.keys(ENEMY_TILES).find(tile => ENEMY_TILES[tile] === hunt.targetEntityId) ?? 'b')
  const normalRelic = activeRelicQuest(state, floor)
  const specialRelic = activeRelicQuest(state, floor, true)
  let knownCount = 0
  let floorCount = 0
  for (const [tileY, row] of map.rows.entries()) {
    for (const [tileX, tile] of [...row].entries()) {
      if (tile === '#') continue
      floorCount++
      const point = { x: tileX, y: tileY }
      const key = coordKey(point)
      const entityId = entityKey(floor, point)
      if (explored.has(key)) knownCount++
      if ((mapEnemy(map, tile) || tile === 'E' && ecologyEnabled(state)) && progress.defeated[entityId] === undefined) {
        enemies.set(key, tile)
      }
      if (tile === 'H' && huntTile) enemies.set(key, huntTile)
      if (progress.bossLoot?.[entityId]) bossLoot.add(key)
      const hasChest = bossLoot.has(key) || tile === 'C' && supplyReady(state, progress, entityId) ||
        tile === 'Q' && Boolean(normalRelic) || tile === 'T' && Boolean(specialRelic)
      if (hasChest) chests.add(key)
      if (tile === 'K' && !hasKey(progress, floor)) markers.set(key, 'key')
      if (tile === 'D') markers.set(key, progress.doors?.[entityId] ? 'unlocked' : 'door')
      if (tile === '^') markers.set(key, progress.traps?.[entityId] ? 'spent' : 'trap')
    }
  }
  const interaction = getInteraction(state, data)
  const region = node.region
  const trap = adjacentTrap(data, visible)
  const quote = trap && trapDisarmQuote(state, nodeId)
  return {
    nodeId, region, floor, x, y, name: map.name, rows: map.rows,
    floorCount: dungeonLayouts(state.world)[nodeId].length,
    percent: Math.round(100 * knownCount / floorCount),
    visible, explored, enemies, chests, markers,
    prompt: interaction?.label,
    blocked: interaction?.type === 'door' && interaction.blocked,
    observation: describeDungeon({ region, floor, x, y, rows: map.rows, visible, chests, bossLoot, enemies, markers, sign: trapSign(region) }),
    narration: recentDungeonNarration(state.history, nodeId),
    trapNearby: Boolean(trap),
    disarm: trap && quote && { ...quote, direction: trap.direction },
    disarmReason: trap && !quote ? '队伍中没有能执行拆解的成员。' : undefined,
  }
}
