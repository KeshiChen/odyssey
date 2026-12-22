import { random } from '../core/shared'
import type { Enemy, GameState, ID, Region } from '../core/types'
import { DUNGEON_LAYOUTS, ENEMIES, REGIONS, SKILLS } from './catalog'
import { worldNode } from '../world/access'
import encounterData from './encounters.json'

export type CreatureFamily = keyof typeof encounterData.families | 'unknown'

export interface CreatureProfile extends Enemy {
  family: CreatureFamily
  lootTableId?: ID
}

type WeightedEntry = [groupId: ID, weight: number, minimumDanger?: number]
type FloorTable = { budget: number; entries: WeightedEntry[] }
type RoadTable = { budgets: number[]; entries: WeightedEntry[] }
type EcologyData = {
  families: Record<Exclude<CreatureFamily, 'unknown'>, ID[]>
  legacy: Record<ID, Partial<Enemy>>
  groups: Record<ID, ID[]>
  roads: Record<Region, RoadTable>
  dungeons: Record<ID, FloorTable[]>
}
type Encounter = { members: ID[]; threat: number }
type WeightedGroup = Encounter & { weight: number; minimumDanger: number }

const ecology = encounterData as unknown as EcologyData
const maxEnemies = 4
const maxDanger = 5

function verify(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`遭遇数据无效：${message}`)
}

const families = new Map<ID, CreatureFamily>()
for (const [name, ids] of Object.entries(ecology.families)) {
  for (const id of ids) {
    verify(ENEMIES[id] && !families.has(id), `生物类别 ${id}`)
    families.set(id, name as CreatureFamily)
  }
}

for (const [id, profile] of Object.entries(ecology.legacy)) {
  verify(ENEMIES[id] && families.has(id), `旧生物档案 ${id}`)
  for (const skillId of [...(profile.skills ?? []), ...(profile.phase?.skillIds ?? [])]) {
    verify(SKILLS[skillId], `${id} 引用了未知技能 ${skillId}`)
  }
}

const profiles = new Map<ID, CreatureProfile>(Object.values(ENEMIES).map(enemy => {
  const family = families.get(enemy.id) ?? 'unknown'
  const lootTableId = enemy.loot?.length || enemy.drop ? enemy.id : undefined
  return [enemy.id, { ...ecology.legacy[enemy.id], ...enemy, family, lootTableId }]
}))

export function creatureProfile(id: ID): CreatureProfile | undefined {
  return profiles.get(id)
}

const groups = new Map<ID, Encounter>()
for (const [id, members] of Object.entries(ecology.groups)) {
  verify(members.length >= 1 && members.length <= maxEnemies, `组合 ${id} 的敌人数量`)
  let threat = 0
  for (const member of members) {
    const profile = creatureProfile(member)
    const cost = profile?.threatCost
    verify(profile && !profile.summon && cost !== undefined && Number.isSafeInteger(cost) && cost > 0, `${id} 中的生物 ${member}`)
    threat += cost
  }
  groups.set(id, { members, threat })
}

function compileEntries(entries: WeightedEntry[], source: string): WeightedGroup[] {
  const seen = new Set<ID>()
  return entries.map(([id, weight, minimumDanger = 1]) => {
    const group = groups.get(id)
    verify(group && !seen.has(id), `${source} 的组合 ${id}`)
    verify(Number.isSafeInteger(weight) && weight > 0, `${source} 中 ${id} 的权重`)
    verify(Number.isSafeInteger(minimumDanger) && minimumDanger >= 1 && minimumDanger <= maxDanger, `${source} 中 ${id} 的最低危险`)
    seen.add(id)
    return { ...group, weight, minimumDanger }
  })
}

const roads = new Map<Region, WeightedGroup[][]>()
for (const region of Object.keys(REGIONS) as Region[]) {
  const table = ecology.roads[region]
  verify(table && table.budgets.length === maxDanger, `地区 ${region} 的道路预算`)
  const entries = compileEntries(table.entries, region)
  const tiers = table.budgets.map((budget, index) => {
    const previous = table.budgets[index - 1] ?? 0
    verify(Number.isSafeInteger(budget) && budget > previous, `${region} 在危险 ${index + 1} 的预算`)
    const minimumThreat = index < 2 ? 1 : Math.ceil(previous / 2)
    const eligible = entries.filter(entry =>
      entry.minimumDanger <= index + 1 && entry.threat >= minimumThreat && entry.threat <= budget)
    verify(eligible.length, `${region} 在危险 ${index + 1} 没有可用组合`)
    return eligible
  })
  roads.set(region, tiers)
}

const dungeons = new Map<ID, WeightedGroup[][]>()
for (const [id, tables] of Object.entries(ecology.dungeons)) {
  verify(DUNGEON_LAYOUTS[id]?.length === tables.length, `迷宫 ${id} 的楼层遭遇表`)
  dungeons.set(id, tables.map(({ budget, entries }, index) => {
    const source = `${id} 第 ${index + 1} 层`
    const compiled = compileEntries(entries, source)
    verify(Number.isSafeInteger(budget) && budget > 0 && compiled.length && compiled.every(entry => entry.threat <= budget),
      `${source} 的预算或组合`)
    return compiled
  }))
}

function rollWeighted(state: GameState, candidates: WeightedGroup[]): ID[] {
  if (!candidates.length) return []
  const totalWeight = candidates.reduce((sum, entry) => sum + entry.weight, 0)
  let draw = random(state) * totalWeight
  for (const entry of candidates) {
    draw -= entry.weight
    if (draw < 0) return [...entry.members]
  }
  return [...candidates[candidates.length - 1].members]
}

// The departure-time danger may have changed since the itinerary was rolled.
export function isRoadEncounter(region: Region, members: ID[]) {
  return members.length <= maxEnemies && Boolean(roads.get(region)?.some(tier => tier.some(group =>
    group.members.length === members.length && group.members.every((id, i) => id === members[i]))))
}

export function rollEncounter(state: GameState, region: Region, danger: number): ID[] {
  const tier = Number.isFinite(danger) ? Math.min(maxDanger, Math.max(1, Math.trunc(danger))) : 1
  return rollWeighted(state, roads.get(region)?.[tier - 1] ?? [])
}

export function rollDungeonEncounter(state: GameState, nodeId: ID, floor: number): ID[] {
  const node = worldNode(state, nodeId)
  if (node?.kind !== 'dungeon' || !Number.isInteger(floor) || floor < 1 || floor > (node.floors ?? 0)) return []
  if (state.world) return rollEncounter(state, node.region, node.danger + Math.floor((floor - 1) / 2))
  const entries = dungeons.get(nodeId)?.[floor - 1]
  return entries ? rollWeighted(state, entries) : rollEncounter(state, node.region, node.danger)
}
