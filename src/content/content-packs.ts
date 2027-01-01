import { itemSlot } from '../core/item-slot'
import { authoredTraits } from '../systems/trait-generation'
import { isFactionSkill } from '../world/politics-content'
import balance from './balance.json'
import type { Edge, EffectDef, Enemy, ID, Item, NpcTemplate, SkillDef, Stat, WorldNode } from '../core/types'

export interface RegionDefinition {
  id: ID
  name: string
  description: string
}

export interface DungeonFloorDefinition {
  name: string
  rows: string[]
  boss?: ID
}

const categories = ['regions', 'nodes', 'edges', 'items', 'enemies', 'npcs', 'dungeons', 'skills'] as const
type Category = (typeof categories)[number]
type Fields = Record<string, unknown>
type Records<T> = Record<ID, T>

export type ContentSections = Partial<Record<Category, unknown>>

export interface ContentPackSource {
  path: string
  data: unknown
}

export interface ContentPackInfo {
  id: ID
  path: string
  counts: Record<Category, number>
}

export interface ContentCatalog {
  regions: Records<RegionDefinition>
  nodes: Records<WorldNode>
  edges: Edge[]
  items: Records<Item>
  enemies: Records<Enemy>
  skills: Records<SkillDef>
  npcs: Records<NpcTemplate>
  dungeons: Records<DungeonFloorDefinition[]>
  packs: ContentPackInfo[]
  provenance: Record<Category, Records<ID>>
}

export interface ContentReferences {
  startNodeId: ID
  originIds: readonly ID[]
  spellIds: readonly ID[]
}

const builtinId = 'builtin'
const unsafeKeys = new Set(['__proto__', 'prototype', 'constructor'])
const idPattern = /^[a-z][a-z0-9_-]{0,63}$/
const regionSlots = ['river', 'north', 'west', 'coast', 'south']
const facilities = ['tavern', 'inn', 'shop', 'training', 'info', 'square', 'blackmarket', 'housing', 'temple']
const itemTypes = ['weapon', 'armor', 'accessory', 'consumable', 'trade', 'quest', 'material', 'key']
const slots = ['mainHand', 'offHand', 'head', 'body', 'hands', 'feet', 'accessory']
const rarities = ['common', 'fine', 'rare', 'epic', 'relic']
const stats = ['STR', 'AGI', 'INT', 'SPI']
const elements = ['physical', 'fire', 'ice', 'lightning', 'nature', 'holy', 'shadow']
const statuses = ['poison', 'burn', 'freeze', 'silence', 'bleed', 'sunder', 'shield', 'regeneration', 'taunt', 'disarm', 'counter']
const effectKinds = ['damage', 'heal', 'restoreMP', 'restoreSP', 'status', 'cleanse', 'summon', 'ward']
const effectTargets = ['selected', 'self', 'allEnemies', 'allAllies']
const skillTargets = ['enemy', 'ally', 'self', 'allEnemies', 'allAllies']
const personalities = ['正直', '逐利', '勇敢', '谨慎', '重情']
const housingTiers = ['village', 'town', 'city']
const tiles = /^[#.<>CQTHrwbsSgtBDEK^?]+$/

function fail(path: string, reason: string): never {
  throw new Error(`游戏内容 ${path}：${reason}`)
}

function requireContent(condition: unknown, path: string, reason: string): asserts condition {
  if (!condition) fail(path, reason)
}

function records<T>(): Records<T> {
  return Object.create(null)
}

function object(value: unknown, path: string): Fields {
  requireContent(value !== null && typeof value === 'object' && !Array.isArray(value), path, '应为对象')
  requireContent(
    Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null,
    path, '应为普通 JSON 对象',
  )
  for (const key of Object.keys(value)) {
    requireContent(!unsafeKeys.has(key), path, `不支持键名 ${key}`)
  }
  return value as Fields
}

function whitelist(value: Fields, path: string, keys: readonly string[]) {
  for (const key of Object.keys(value)) requireContent(keys.includes(key), path, `未知字段 ${key}`)
}

function array(value: unknown, path: string): unknown[] {
  requireContent(Array.isArray(value), path, '应为数组')
  return value
}

function id(value: unknown, path: string): ID {
  requireContent(typeof value === 'string' && idPattern.test(value) && !unsafeKeys.has(value), path, 'ID 格式无效')
  return value
}

function text(value: unknown, path: string): string {
  requireContent(typeof value === 'string' && value.trim().length > 0, path, '应为非空文本')
  return value
}

function flag(value: unknown, path: string): boolean {
  requireContent(typeof value === 'boolean', path, '应为布尔值')
  return value
}

function integer(value: unknown, path: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  requireContent(typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max,
    path, `应为 ${min}–${max} 之间的整数`)
  return value
}

function numberIn(value: unknown, path: string, min = 0, max = Number.MAX_SAFE_INTEGER): number {
  requireContent(typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max,
    path, `应为 ${min}–${max} 之间的数值`)
  return value
}

function probability(value: unknown, path: string): number {
  return numberIn(value, path, 0, 1)
}

function numericFields(
  value: unknown, path: string, keys: readonly string[],
  parse: (value: unknown, path: string) => number,
) {
  const fields = object(value, path)
  whitelist(fields, path, keys)
  for (const [key, entry] of Object.entries(fields)) parse(entry, `${path}.${key}`)
}

function option(value: unknown, choices: readonly string[], path: string): string {
  requireContent(typeof value === 'string' && choices.includes(value), path, `应为 ${choices.join('、')} 之一`)
  return value
}

function uniqueStrings(value: unknown, path: string, parse: (entry: unknown, path: string) => string): string[] {
  const values = array(value, path).map((entry, index) => parse(entry, `${path}[${index}]`))
  requireContent(new Set(values).size === values.length, path, '列表有重复项')
  return values
}

function readRegion(value: unknown, key: ID, path: string): RegionDefinition {
  const data = object(value, path)
  whitelist(data, path, ['id', 'name', 'description'])
  option(key, regionSlots, path)
  requireContent(id(data.id, `${path}.id`) === key, path, '地区 ID 与键名不同')
  return { id: key, name: text(data.name, `${path}.name`), description: text(data.description, `${path}.description`) }
}

function readNode(value: unknown, path: string): WorldNode {
  const data = object(value, path)
  whitelist(data, path, ['id', 'name', 'kind', 'region', 'x', 'y', 'danger', 'facilities', 'description', 'subtitle', 'floors', 'housingTier', 'highTraining'])
  id(data.id, `${path}.id`)
  text(data.name, `${path}.name`)
  text(data.description, `${path}.description`)
  option(data.region, regionSlots, `${path}.region`)
  const kind = option(data.kind, ['town', 'dungeon'], `${path}.kind`)
  integer(data.x, `${path}.x`, 0, 1000)
  integer(data.y, `${path}.y`, 0, 1000)
  integer(data.danger, `${path}.danger`)
  const services = uniqueStrings(data.facilities, `${path}.facilities`, (entry, at) => option(entry, facilities, at))
  if ('subtitle' in data) text(data.subtitle, `${path}.subtitle`)
  if ('housingTier' in data) option(data.housingTier, housingTiers, `${path}.housingTier`)
  if ('highTraining' in data) flag(data.highTraining, `${path}.highTraining`)
  if (kind === 'dungeon') {
    integer(data.floors, `${path}.floors`, 1)
    requireContent(!services.length, path, '地下城不能提供城镇设施')
  } else {
    requireContent(!('floors' in data), path, '城镇不能声明地下城层数')
    requireContent(!services.includes('housing') || data.housingTier, path, '住宅设施须注明住宅类别')
    requireContent(!data.highTraining || services.includes('training'), path, '高阶教官须配备训练所')
  }
  return data as unknown as WorldNode
}

function readEdge(value: unknown, path: string): Edge {
  const data = object(value, path)
  whitelist(data, path, ['a', 'b', 'hours', 'risk'])
  const a = id(data.a, `${path}.a`)
  const b = id(data.b, `${path}.b`)
  requireContent(a !== b, path, '道路两端必须不同')
  const hours = integer(data.hours, `${path}.hours`, 2)
  requireContent(hours % 2 === 0, path, '道路耗时必须能在整数小时处分段')
  return { a, b, hours, risk: probability(data.risk, `${path}.risk`) }
}

function readEffects(value: unknown, path: string) {
  const effects = array(value, path)
  requireContent(effects.length > 0, path, '至少需要一项实际效果')
  for (const [index, value] of effects.entries()) {
    const at = `${path}[${index}]`
    const effect = object(value, at)
    whitelist(effect, at, [
      'kind', 'target', 'power', 'flat', 'element', 'hits', 'status', 'duration', 'chance', 'stackRule', 'maxStacks', 'summonId',
    ])
    const kind = option(effect.kind, effectKinds, `${at}.kind`)
    numberIn(effect.power, `${at}.power`)
    if ('target' in effect) option(effect.target, effectTargets, `${at}.target`)
    if ('flat' in effect) numberIn(effect.flat, `${at}.flat`)
    if ('element' in effect) option(effect.element, elements, `${at}.element`)
    if ('hits' in effect) integer(effect.hits, `${at}.hits`, 1)
    if ('chance' in effect) probability(effect.chance, `${at}.chance`)
    if (kind === 'status' || 'status' in effect) option(effect.status, statuses, `${at}.status`)
    if (kind === 'status' || 'duration' in effect) integer(effect.duration, `${at}.duration`, 1)
    if ('stackRule' in effect) option(effect.stackRule, ['refresh', 'stack', 'replace'], `${at}.stackRule`)
    if (effect.stackRule === 'stack' || 'maxStacks' in effect) integer(effect.maxStacks, `${at}.maxStacks`, 1)
    if (kind === 'summon' || 'summonId' in effect) id(effect.summonId, `${at}.summonId`)
  }
}

function readItem(value: unknown, path: string): Item {
  const data = object(value, path)
  whitelist(data, path, [
    'id', 'name', 'type', 'price', 'power', 'defense', 'magicPower', 'magicDefense', 'hp', 'mp', 'stock',
    'towns', 'sellable', 'description', 'slot', 'twoHanded', 'block', 'weight', 'rarity', 'stackLimit',
    'stackable', 'tags', 'requirements', 'effects', 'unique', 'resistances',
  ])
  id(data.id, `${path}.id`)
  text(data.name, `${path}.name`)
  text(data.description, `${path}.description`)
  const kind = option(data.type, itemTypes, `${path}.type`)
  integer(data.price, `${path}.price`)
  for (const key of ['power', 'defense', 'magicPower', 'magicDefense', 'hp', 'mp']) {
    if (key in data) integer(data[key], `${path}.${key}`)
  }
  for (const key of ['sellable', 'stackable', 'twoHanded', 'unique']) {
    if (key in data) flag(data[key], `${path}.${key}`)
  }
  if ('slot' in data) {
    const slot = option(data.slot, slots, `${path}.slot`)
    const matching = kind === 'weapon' ? ['mainHand', 'offHand'] : kind === 'armor' ? ['offHand', 'head', 'body', 'hands', 'feet']
      : kind === 'accessory' ? ['accessory'] : []
    requireContent(matching.includes(slot), path, '物品类型与装备槽位不匹配')
  }
  if (data.twoHanded) requireContent(kind === 'weapon' && (!data.slot || data.slot === 'mainHand'), path, '双手装备须占用主手')
  if ('rarity' in data) option(data.rarity, rarities, `${path}.rarity`)
  if ('block' in data) probability(data.block, `${path}.block`)
  if ('weight' in data) numberIn(data.weight, `${path}.weight`)
  if ('stackLimit' in data) integer(data.stackLimit, `${path}.stackLimit`, 1)
  if ('tags' in data) uniqueStrings(data.tags, `${path}.tags`, id)
  if ('requirements' in data) numericFields(data.requirements, `${path}.requirements`, stats, integer)
  if ('resistances' in data) numericFields(data.resistances, `${path}.resistances`, elements,
    (amount, at) => numberIn(amount, at, -.5, .75))
  if ('effects' in data) readEffects(data.effects, `${path}.effects`)
  const shops = 'towns' in data ? uniqueStrings(data.towns, `${path}.towns`, id) : []
  if ('stock' in data) {
    integer(data.stock, `${path}.stock`, 1)
    requireContent(shops.length && kind !== 'quest', path, '商品库存须指向商店，委托物不能进入库存')
  }
  return data as unknown as Item
}

function readLoot(value: unknown, path: string) {
  const drop = object(value, path)
  whitelist(drop, path, ['itemId', 'chance', 'quantity'])
  id(drop.itemId, `${path}.itemId`)
  probability(drop.chance, `${path}.chance`)
  if ('quantity' in drop) integer(drop.quantity, `${path}.quantity`, 1)
}

function readEnemy(value: unknown, path: string): Enemy {
  const data = object(value, path)
  whitelist(data, path, [
    'id', 'name', 'hp', 'attack', 'defense', 'magicDefense', 'agi', 'xp', 'gold', 'drop', 'appearance',
    'loot', 'habitatTags', 'factionId', 'behaviorProfile', 'resistances', 'immunities', 'skills', 'magicAttack', 'mp', 'sp',
    'threatCost', 'morale', 'movementProfile', 'phase', 'summon',
  ])
  id(data.id, `${path}.id`)
  text(data.name, `${path}.name`)
  integer(data.hp, `${path}.hp`, 1)
  integer(data.agi, `${path}.agi`, 1)
  for (const key of ['attack', 'defense', 'magicDefense', 'xp', 'gold']) integer(data[key], `${path}.${key}`)
  for (const key of ['magicAttack', 'mp', 'sp']) if (key in data) integer(data[key], `${path}.${key}`)
  if ('appearance' in data) text(data.appearance, `${path}.appearance`)
  if ('drop' in data) readLoot(data.drop, `${path}.drop`)
  if ('loot' in data) array(data.loot, `${path}.loot`).forEach((drop, index) => readLoot(drop, `${path}.loot[${index}]`))
  if ('habitatTags' in data) uniqueStrings(data.habitatTags, `${path}.habitatTags`, id)
  if ('factionId' in data) id(data.factionId, `${path}.factionId`)
  if ('behaviorProfile' in data) numericFields(data.behaviorProfile, `${path}.behaviorProfile`, ['attack', 'guard', 'skill', 'heal'], numberIn)
  if ('resistances' in data) numericFields(data.resistances, `${path}.resistances`, elements,
    (amount, at) => numberIn(amount, at, -.5, .75))
  if ('immunities' in data) uniqueStrings(data.immunities, `${path}.immunities`, (entry, at) => option(entry, [...statuses, ...elements], at))
  if ('skills' in data) uniqueStrings(data.skills, `${path}.skills`, id)
  if ('threatCost' in data) integer(data.threatCost, `${path}.threatCost`, 1)
  if ('morale' in data) numberIn(data.morale, `${path}.morale`, 0, 100)
  if ('movementProfile' in data) option(data.movementProfile, ['steady', 'pack', 'skittish', 'sentinel'], `${path}.movementProfile`)
  if ('summon' in data) flag(data.summon, `${path}.summon`)
  if ('phase' in data) {
    const phasePath = `${path}.phase`
    const phase = object(data.phase, phasePath)
    whitelist(phase, phasePath, ['threshold', 'attackMultiplier', 'skillIds'])
    const threshold = probability(phase.threshold, `${phasePath}.threshold`)
    requireContent(threshold > 0 && threshold < 1, phasePath, '首领阶段须在生命比例 0 和 1 之间触发')
    if ('attackMultiplier' in phase) numberIn(phase.attackMultiplier, `${phasePath}.attackMultiplier`)
    if ('skillIds' in phase) uniqueStrings(phase.skillIds, `${phasePath}.skillIds`, id)
  }
  return data as unknown as Enemy
}

function readSkill(value: unknown, path: string, source: ID): SkillDef {
  const data = object(value, path)
  whitelist(data, path, [
    'id', 'name', 'description', 'kind', 'requiredStats', 'requiredTags', 'learnCost', 'resourceType', 'resourceCost',
    'cooldown', 'aiWeight', 'targetMode', 'effects', 'availableAt',
    'nativeOrigins', 'universalLearning', 'goldCost', 'potentialCost',
  ])
  const skillId = id(data.id, `${path}.id`)
  text(data.name, `${path}.name`)
  text(data.description, `${path}.description`)
  option(data.kind, ['spell', 'physical'], `${path}.kind`)
  option(data.resourceType, ['mp', 'sp'], `${path}.resourceType`)
  option(data.targetMode, skillTargets, `${path}.targetMode`)
  for (const key of ['learnCost', 'resourceCost', 'cooldown']) integer(data[key], `${path}.${key}`)
  for (const key of ['goldCost', 'potentialCost']) {
    if (data[key] !== undefined) integer(data[key], `${path}.${key}`, 1)
  }
  if (data.learnCost === 0 && !isFactionSkill(skillId)) {
    requireContent((data.goldCost === undefined) === (data.potentialCost === undefined), path,
      '基础学费为零时，付费课程须同时配置金币和潜能消耗')
  }
  if (data.universalLearning !== undefined) flag(data.universalLearning, `${path}.universalLearning`)
  const unclassified = data.nativeOrigins === undefined && data.universalLearning === undefined
  if (unclassified) {
    requireContent(source !== builtinId && !isFactionSkill(skillId), path, '内置课程须指定擅长职业或标记为通用课程')
  } else if (data.universalLearning) {
    requireContent(data.nativeOrigins === undefined, path, '通用课程不能同时指定擅长职业')
  } else {
    const origins = uniqueStrings(data.nativeOrigins, `${path}.nativeOrigins`, id)
    requireContent(origins.length > 0, path, '擅长职业不能为空')
  }
  if ('requiredStats' in data) numericFields(data.requiredStats, `${path}.requiredStats`, stats, integer)
  if ('requiredTags' in data) uniqueStrings(data.requiredTags, `${path}.requiredTags`, id)
  if ('availableAt' in data) uniqueStrings(data.availableAt, `${path}.availableAt`, id)
  if ('aiWeight' in data) numberIn(data.aiWeight, `${path}.aiWeight`)
  readEffects(data.effects, `${path}.effects`)
  // A format-1 external pack written before v0.12 keeps its ordinary tuition for all professions.
  return (unclassified ? { ...data, universalLearning: true } : data) as unknown as SkillDef
}

function readNpc(value: unknown, path: string): NpcTemplate {
  const data = object(value, path)
  whitelist(data, path, [
    'id', 'name', 'gender', 'homeNodeId', 'origin', 'role', 'recruitable', 'personality', 'alignment',
    'preferredItem', 'dialogue', 'spells', 'stats', 'equipment', 'innateTraits',
  ])
  for (const key of ['id', 'homeNodeId', 'origin', 'preferredItem']) id(data[key], `${path}.${key}`)
  for (const key of ['name', 'gender', 'role', 'dialogue']) text(data[key], `${path}.${key}`)
  flag(data.recruitable, `${path}.recruitable`)
  integer(data.alignment, `${path}.alignment`, -100, 100)
  const traits = uniqueStrings(data.personality, `${path}.personality`, (entry, at) => option(entry, personalities, at))
  requireContent(traits.length === 2, path, '角色须有两种性格')
  if ('innateTraits' in data) requireContent(authoredTraits(data.innateTraits, data.origin as ID), path, '角色初始特质无效')
  if ('spells' in data) uniqueStrings(data.spells, `${path}.spells`, id)
  if ('stats' in data) numericFields(data.stats, `${path}.stats`, stats,
    (value, at) => integer(value, at, 1, balance.training.specialistCap))
  if ('equipment' in data) {
    const equipment = object(data.equipment, `${path}.equipment`)
    whitelist(equipment, `${path}.equipment`, slots)
    for (const [slot, item] of Object.entries(equipment)) id(item, `${path}.equipment.${slot}`)
  }
  return data as unknown as NpcTemplate
}

function geometryIsReachable(rows: string[]) {
  const queue: Array<{ x: number; y: number; hasKey: boolean }> = []
  const y = rows.findIndex(row => row.includes('<'))
  queue.push({ x: rows[y].indexOf('<'), y, hasKey: false })
  const reached = new Set<string>()
  const visited = new Set<string>()
  for (const tile of queue) {
    const coords = `${tile.x},${tile.y}`
    const visit = `${coords}:${Number(tile.hasKey)}`
    if (visited.has(visit)) continue
    visited.add(visit)
    reached.add(coords)
    for (const [dx, dy] of directions) {
      const x = tile.x + dx
      const y = tile.y + dy
      const cell = rows[y]?.[x] ?? '#'
      if (cell === '#' || (cell === 'D' && !tile.hasKey)) continue
      queue.push({ x, y, hasKey: tile.hasKey || cell === 'K' })
    }
  }
  return reached.size === rows.join('').replaceAll('#', '').length
}

const directions = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const

function readDungeon(value: unknown, path: string): DungeonFloorDefinition[] {
  const floors = array(value, path)
  requireContent(floors.length > 0, path, '至少需要一层')
  return floors.map((value, index) => {
    const at = `${path}[${index}]`
    const data = object(value, at)
    whitelist(data, at, ['name', 'rows', 'boss'])
    const name = text(data.name, `${at}.name`)
    const rows = array(data.rows, `${at}.rows`).map((row, rowIndex) => text(row, `${at}.rows[${rowIndex}]`))
    requireContent(rows.length >= 12 && rows[0].length >= 12 && rows.every(row => row.length === rows[0].length && tiles.test(row)),
      at, '地图须为至少 12×12 的等宽 ASCII 网格，且使用已知地块')
    const map = rows.join('')
    const count = (char: string) => map.split(char).length - 1
    requireContent(count('<') === 1 && count('>') === Number(index < floors.length - 1), at, '入口或楼梯数量不正确')
    requireContent(count('D') <= 1 && count('D') === count('K'), at, '钥匙与锁门须成对且每层最多一组')
    const boss = 'boss' in data ? id(data.boss, `${at}.boss`) : undefined
    requireContent(count('B') === Number(boss !== undefined), at, '指定首领时需要唯一对应的 B 地块')
    for (const [y, row] of rows.entries()) {
      for (const [x, tile] of [...row].entries()) {
        if (tile !== '?') continue
        requireContent(directions.some(([dx, dy]) => {
          const neighbor = rows[y + dy]?.[x + dx] ?? '#'
          return neighbor !== '#' && neighbor !== '?'
        }), at, '随机地块须邻接固定可行走地块')
      }
    }
    const closed = rows.map(row => row.replaceAll('?', '#'))
    const opened = rows.map(row => row.replaceAll('?', '.'))
    requireContent(geometryIsReachable(closed) && geometryIsReachable(opened), at, '入口无法抵达所有可走地块')
    return boss ? { name, rows, boss } : { name, rows }
  })
}

function roadId(a: ID, b: ID) {
  return [a, b].sort().join('/')
}

function readSections(sections: ContentSections, source: ID, path: string, catalog: ContentCatalog) {
  const counts = Object.fromEntries(categories.map(key => [key, 0])) as Record<Category, number>

  function register(category: Category, key: ID, at: string) {
    const prior = catalog.provenance[category][key]
    requireContent(!prior, at, `ID ${key} 已在 ${prior} 定义`)
    catalog.provenance[category][key] = source
    counts[category]++
  }

  function readList<T extends { id: ID }>(category: 'nodes' | 'items' | 'enemies' | 'npcs' | 'skills', target: Records<T>, parse: (value: unknown, path: string) => T) {
    if (!(category in sections)) return
    for (const [index, value] of array(sections[category], `${path}.${category}`).entries()) {
      const at = `${path}.${category}[${index}]`
      const entry = parse(value, at)
      register(category, entry.id, at)
      target[entry.id] = entry
    }
  }

  for (const category of ['regions', 'dungeons'] as const) {
    if (!(category in sections)) continue
    for (const [key, value] of Object.entries(object(sections[category], `${path}.${category}`))) {
      const at = `${path}.${category}.${key}`
      register(category, id(key, at), at)
      if (category === 'regions') catalog.regions[key] = readRegion(value, key, at)
      else catalog.dungeons[key] = readDungeon(value, at)
    }
  }
  readList('nodes', catalog.nodes, readNode)
  readList('items', catalog.items, readItem)
  readList('enemies', catalog.enemies, readEnemy)
  readList('npcs', catalog.npcs, readNpc)
  readList('skills', catalog.skills, (value, at) => readSkill(value, at, source))
  if ('edges' in sections) {
    for (const [index, value] of array(sections.edges, `${path}.edges`).entries()) {
      const at = `${path}.edges[${index}]`
      const entry = readEdge(value, at)
      register('edges', roadId(entry.a, entry.b), at)
      catalog.edges.push(entry)
    }
  }
  return counts
}

function validateReferences(catalog: ContentCatalog, references: ContentReferences) {
  const { nodes, edges, regions, npcs, items, enemies, skills, dungeons, provenance } = catalog
  const source = (category: Category, key: ID) => `${provenance[category][key]}.${category}.${key}`
  requireContent(nodes[references.startNodeId]?.kind === 'town', 'builtin.start', '起点须为有效城镇')

  const roads: Record<ID, ID[]> = records()
  for (const edge of edges) {
    const at = source('edges', roadId(edge.a, edge.b))
    requireContent(nodes[edge.a] && nodes[edge.b], at, '道路引用了未知节点')
    const from = roads[edge.a] ??= []
    const to = roads[edge.b] ??= []
    from.push(edge.b)
    to.push(edge.a)
  }
  const reachable = new Set([references.startNodeId])
  for (const node of reachable) for (const next of roads[node] ?? []) reachable.add(next)
  for (const node of Object.values(nodes)) {
    const at = source('nodes', node.id)
    requireContent(regions[node.region], at, `未知地区 ${node.region}`)
    requireContent(reachable.has(node.id), at, '无法从起始城镇抵达')
    if (node.kind === 'dungeon') requireContent(dungeons[node.id]?.length === node.floors, at, '地下城楼层数与布局不一致')
    else {
      const residents = Object.values(npcs).filter(npc => npc.homeNodeId === node.id)
      requireContent(residents.filter(npc => npc.recruitable).length >= 2 && residents.some(npc => !npc.recruitable), at,
        '城镇须有至少两名可招募人物和一名常驻人物')
    }
  }
  function verifyEffects(effects: EffectDef[] | undefined, at: string) {
    for (const effect of effects ?? []) {
      if (effect.summonId) requireContent(enemies[effect.summonId], at, `未知召唤目标 ${effect.summonId}`)
    }
  }
  for (const item of Object.values(items)) {
    const at = source('items', item.id)
    verifyEffects(item.effects, at)
    for (const shop of item.towns ?? []) {
      requireContent(nodes[shop]?.kind === 'town' && nodes[shop].facilities.includes('shop'), at, `未知商店 ${shop}`)
    }
  }
  const spells = new Set(references.spellIds)
  const origins = new Set(references.originIds)
  const equipmentTags = new Set(Object.values(items)
    .filter(item => item.type === 'weapon' || item.type === 'armor' || item.type === 'accessory')
    .flatMap(item => item.tags ?? []))
  for (const skill of Object.values(skills)) {
    const at = source('skills', skill.id)
    for (const origin of skill.nativeOrigins ?? []) requireContent(origins.has(origin), at, `未知擅长职业 ${origin}`)
    for (const tag of skill.requiredTags ?? []) requireContent(equipmentTags.has(tag), at, `找不到带 ${tag} 标签的装备`)
    for (const townId of skill.availableAt ?? []) {
      const town = nodes[townId]
      requireContent(town?.kind === 'town' && (town.facilities.includes('training') || town.facilities.includes('temple')),
        at, `未知或无教学设施的城镇 ${townId}`)
    }
    verifyEffects(skill.effects, at)
  }
  for (const enemy of Object.values(enemies)) {
    const at = source('enemies', enemy.id)
    const drops = [...(enemy.drop ? [enemy.drop] : []), ...(enemy.loot ?? [])]
    for (const drop of drops) requireContent(items[drop.itemId] && items[drop.itemId].type !== 'quest',
      at, `未知或不可掉落的物品 ${drop.itemId}`)
    for (const skillId of [...(enemy.skills ?? []), ...(enemy.phase?.skillIds ?? [])]) {
      requireContent(skills[skillId] || spells.has(skillId), at, `未知技能 ${skillId}`)
    }
  }
  for (const npc of Object.values(npcs)) {
    const at = source('npcs', npc.id)
    requireContent(nodes[npc.homeNodeId]?.kind === 'town', at, `未知家乡 ${npc.homeNodeId}`)
    requireContent(origins.has(npc.origin), at, `未知出身 ${npc.origin}`)
    requireContent(items[npc.preferredItem] && items[npc.preferredItem].type !== 'quest', at, `未知或不可赠送的礼物 ${npc.preferredItem}`)
    for (const spell of npc.spells ?? []) requireContent(spells.has(spell) || skills[spell]?.kind === 'spell', at, `未知法术 ${spell}`)
    if (npc.equipment || npc.stats) {
      const origin = balance.origins.find(entry => entry.id === npc.origin)
      const requirements = [...(origin?.spells ?? []), ...(npc.spells ?? [])].map(id => skills[id]?.requiredStats)
      for (const [slot, key] of Object.entries(npc.equipment ?? {})) {
        const item = items[key]
        requireContent(item && !item.unique && item.rarity !== 'relic' && itemSlot(item) === slot, at, `无效的居民装备 ${key}`)
        requireContent(!item.twoHanded || !npc.equipment?.offHand, at, '双手武器不能同时指定副手')
        requirements.push(item.requirements)
      }
      for (const minimum of requirements) {
        for (const [stat, value] of Object.entries(minimum ?? {})) {
          requireContent((npc.stats?.[stat as Stat] ?? balance.training.specialistCap) >= value, at,
            `指定属性 ${stat} 无法满足装备或法术要求`)
        }
      }
    }
  }
  for (const [nodeId, floors] of Object.entries(dungeons)) {
    const at = source('dungeons', nodeId)
    requireContent(nodes[nodeId]?.kind === 'dungeon', at, '地下城布局须对应地下城节点')
    for (const floor of floors) if (floor.boss) requireContent(enemies[floor.boss], at, `未知首领 ${floor.boss}`)
  }
}

export function buildContentCatalog(base: ContentSections, sources: readonly ContentPackSource[], references: ContentReferences): ContentCatalog {
  const catalog: ContentCatalog = {
    regions: records(), nodes: records(), edges: [], items: records(), enemies: records(),
    npcs: records(), dungeons: records(), skills: records(), packs: [],
    provenance: Object.fromEntries(categories.map(key => [key, records<ID>()])) as ContentCatalog['provenance'],
  }
  readSections(base, builtinId, builtinId, catalog)
  const packIds = new Set([builtinId])
  const sorted = [...sources].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  for (const { path, data } of sorted) {
    const pack = object(data, path)
    whitelist(pack, path, ['id', 'formatVersion', ...categories])
    const packId = id(pack.id, `${path}.id`)
    requireContent(pack.formatVersion === 1, path, '不支持的内容包版本')
    requireContent(!packIds.has(packId), path, `内容包 ID ${packId} 已存在`)
    packIds.add(packId)
    catalog.packs.push({ id: packId, path, counts: readSections(pack, packId, path, catalog) })
  }
  validateReferences(catalog, references)
  return catalog
}
