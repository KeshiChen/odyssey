import { BALANCE } from '../content/catalog'
import { foods, minerals } from '../content/commodity-market.json'
import { patrol } from '../content/initial-chaos.json'
import templateData from '../content/world-events.json'
import { clamp, countItem, dateText, log, removeItem } from '../core/shared'
import type { Edge, Facility, GameState, ID, WorldNode } from '../core/types'
import { worldEdge, worldEdges, worldNode, worldNodes } from '../world/access'
import { initialConditions } from '../world/initial-chaos'
import type { TownState } from '../world/politics-types'
import { initializeWarfare, advanceWarfare } from './warfare'
import { warNews } from './warfare-news'
import { adjustOrderChaos, diplomacyBetween, setDiplomacy } from './politics'
import { recoverTown, townWarEffects, warPressure, warRoadRisk } from './warfare-effects'

export type WorldReliefMode = 'gold' | 'grain' | 'patrol' | 'agitation'
export type WorldRecoverySource = 'convoy' | 'hunt' | 'aid' | 'grain'
type Remedy = Exclude<WorldReliefMode, 'agitation'> | 'convoy' | 'hunt'
type TownChange = Partial<Pick<TownState, 'security' | 'unrest' | 'prosperity' | 'garrisonStrength' | 'population'>>
type DailyPressure = { crime: number; raid: number; foodShortage: number; oppression: number; war: number; aid: number; patrol: number }
type PendingPressure = Pick<DailyPressure, 'crime' | 'oppression' | 'aid' | 'patrol'> & { trade: number }
type MarketEffect = { stock?: number; price?: number; grainStock?: number; grainPrice?: number; mineralStock?: number; mineralPrice?: number }
type Conditions = {
  months?: number[]
  securityMin?: number
  securityMax?: number
  unrestMin?: number
  unrestMax?: number
  prosperityMin?: number
  prosperityMax?: number
  populationMin?: number
  road?: boolean
  dungeon?: boolean
  temple?: boolean
  troubledNeighbor?: boolean
  recentTrouble?: boolean
  border?: 'stable' | 'hostile'
}

interface EventTemplate {
  id: ID
  title: string
  text: string
  weight: number
  durationDays: number
  cooldownDays: number
  when: Conditions
  start: TownChange
  daily: Partial<DailyPressure>
  market?: MarketEffect
  closure?: Facility[]
  risk?: number
  diplomacyDelta?: number
  truce?: boolean
  goal: number
  remedies: Remedy[]
  resolved: string
  expired: string
  recovery: TownChange
  followUp?: ID
}

export interface WorldEvent {
  id: ID
  templateId: ID
  nodeId: ID
  relatedNodeId?: ID
  startedHour: number
  expiresHour: number
  status: 'active' | 'resolved' | 'expired'
  progress: number
  resolvedHour?: number
  resolution?: string
}

interface FollowUp {
  sourceEventId: ID
  templateId: ID
  nodeId: ID
  earliestDay: number
  latestDay: number
}

export interface WorldSimulationState {
  rngState: number
  lastDay: number
  nextEventId: number
  events: WorldEvent[]
  cooldowns: Record<ID, Record<ID, number>>
  pending: Record<ID, PendingPressure>
  seenCrimes: ID[]
  lastReliefDay: Record<ID, Partial<Record<WorldReliefMode, number>>>
  followUps: FollowUp[]
}

interface Candidate {
  template: EventTemplate
  nodeId: ID
  relatedNodeId?: ID
  weight: number
}

const templates = templateData as EventTemplate[]
const eventTemplates = new Map(templates.map(template => [template.id, template]))
const reliefModes: WorldReliefMode[] = ['gold', 'grain', 'patrol', 'agitation']
const reliefLabels: Record<WorldReliefMode | WorldRecoverySource, string> = {
  gold: '金币捐助', grain: '运粮赈济', patrol: '协助巡守', agitation: '鼓动抗议',
  aid: '地方救济', convoy: '商路护送', hunt: '清剿威胁',
}
const zeroPending = (): PendingPressure => ({ crime: 0, oppression: 0, aid: 0, patrol: 0, trade: 0 })
const MAX_EVENTS_PER_DAY = 2
const MAX_ACTIVE_EVENTS = 14
const MAX_PER_TOWN = 2
const RECENT_EVENTS = 180
const RECENT_CRIMES = 512
const HOURS_PER_DAY = BALANCE.time.hoursPerDay
const CRIME_CAP = 8

function own<T>(values: Record<ID, T>, key: ID): T | undefined {
  return Object.hasOwn(values, key) ? values[key] : undefined
}

const currentDay = (state: GameState) => Math.floor(state.worldHour / HOURS_PER_DAY)

function townState(state: GameState, nodeId: ID) {
  const towns = state.politics?.towns
  return towns && own(towns, nodeId)
}

export function initializeWorldSimulation(state: GameState) {
  const opening = state.worldHour === 0 && state.world?.initialChaos !== undefined
    ? initialConditions(state.world.initialChaos).stock : 1
  state.worldSimulation ??= {
    rngState: (state.world?.streamSeeds.events ?? ((state.seed ^ 0x6d2b79f5) >>> 0)) || 0x92d17,
    lastDay: currentDay(state), nextEventId: 1, events: [],
    cooldowns: {}, pending: {}, seenCrimes: [], lastReliefDay: {}, followUps: [],
  }
  initializeWarfare(state)
  setMarketModifiers(state, opening)
}

function worldDraw(simulation: WorldSimulationState) {
  let value = simulation.rngState >>> 0 || 0x92d17
  value ^= value << 13
  value ^= value >>> 17
  value ^= value << 5
  simulation.rngState = value >>> 0
  return simulation.rngState / 4294967296
}

function boundedChange(town: TownState, changes: TownChange) {
  for (const key of ['security', 'unrest', 'prosperity', 'garrisonStrength'] as const) {
    town[key] = clamp(town[key] + (changes[key] ?? 0), 0, 100)
  }
  if (changes.population !== undefined) town.population = Math.max(1, Math.floor(town.population + changes.population))
}

function townLog(state: GameState, nodeId: ID, type: string, text: string, subjects: ID[] = [nodeId]) {
  log(state, type, text, subjects).locationId = nodeId
}

export function activeWorldEvents(state: GameState, nodeId?: ID) {
  return (state.worldSimulation?.events ?? []).filter(event =>
    event.status === 'active' && (nodeId === undefined || event.nodeId === nodeId))
}

function pendingAt(simulation: WorldSimulationState, nodeId: ID) {
  const entry = own(simulation.pending, nodeId)
  if (entry) return entry
  const pending = zeroPending()
  simulation.pending[nodeId] = pending
  return pending
}

export function recordTownCrime(state: GameState, nodeId: ID, severity: number, incidentId?: ID) {
  const simulation = state.worldSimulation
  if (!simulation || !townState(state, nodeId) || !Number.isFinite(severity) || severity <= 0) return
  if (incidentId) {
    const previous = state.politics && own(state.politics.cases, incidentId)
    if (previous && previous.hour < simulation.lastDay * HOURS_PER_DAY) return
    if (simulation.seenCrimes.includes(incidentId)) return
    simulation.seenCrimes.push(incidentId)
    if (simulation.seenCrimes.length > RECENT_CRIMES) simulation.seenCrimes.shift()
  }
  const pending = pendingAt(simulation, nodeId)
  pending.crime = Math.min(CRIME_CAP, pending.crime + severity)
}

function dailyTownUpdate(state: GameState, events: WorldEvent[], simulation: WorldSimulationState) {
  const eventsAt = new Map<ID, EventTemplate[]>()
  for (const event of events) {
    const list = eventsAt.get(event.nodeId) ?? []
    list.push(eventTemplates.get(event.templateId)!)
    eventsAt.set(event.nodeId, list)
  }
  for (const [id, town] of Object.entries(state.politics?.towns ?? {})) {
    const { crime, oppression, aid, patrol } = own(simulation.pending, id) ?? zeroPending()
    if (!eventsAt.has(id)) recoverTown(state, id, town)
    const pressure: DailyPressure = { crime, oppression, aid, patrol, foodShortage: 0, ...warPressure(state, id, town) }
    for (const template of eventsAt.get(id) ?? []) {
      for (const key of Object.keys(pressure) as (keyof DailyPressure)[]) pressure[key] += template.daily[key] ?? 0
    }
    town.security = clamp(town.security + 0.04 * (town.garrisonStrength - town.security) +
      pressure.patrol - Math.min(CRIME_CAP, pressure.crime) - pressure.raid, 0, 100)
    town.unrest = clamp(town.unrest + 0.02 * (50 - town.prosperity) + pressure.foodShortage + pressure.oppression +
      pressure.war - 0.03 * town.security - pressure.aid, 0, 100)
  }
  simulation.pending = {}
}

function setMarketModifiers(state: GameState, supply = 1) {
  const byTown = new Map<ID, MarketEffect>()
  for (const event of activeWorldEvents(state)) {
    const market = eventTemplates.get(event.templateId)?.market
    if (!market) continue
    const factor = byTown.get(event.nodeId) ?? {}
    for (const key of Object.keys(market) as (keyof MarketEffect)[]) factor[key] = (factor[key] ?? 1) * market[key]!
    byTown.set(event.nodeId, factor)
  }
  for (const [nodeId, town] of Object.entries(state.politics?.towns ?? {})) {
    const factor = byTown.get(nodeId)
    const strain = Math.max(0, town.unrest - 35) / 65
    // Keep legacy town records unchanged when no mine is affected.
    const { mineralPrice, mineralStock, ...otherModifiers } = town.marketModifiers
    town.marketModifiers = {
      ...otherModifiers,
      ...(factor?.mineralPrice ? { mineralPrice: clamp(factor.mineralPrice, .75, 1.55) } : {}),
      ...(factor?.mineralStock ? { mineralStock: clamp(factor.mineralStock, .4, 1.5) } : {}),
      worldStock: clamp(supply * (factor?.stock ?? 1) * (1 - strain * 0.33), 0.35, 1.6),
      worldPrice: clamp((factor?.price ?? 1) * (1 + strain * 0.2), 0.75, 1.45),
      grainStock: clamp(factor?.grainStock ?? 1, 0.4, 1.5),
      grainPrice: clamp((factor?.grainPrice ?? 1) * (1 + strain * 0.2), 0.75, 1.55),
    }
  }
}

export function townMarketFactors(state: GameState, nodeId: ID, itemId: ID) {
  const town = state.worldSimulation && townState(state, nodeId)
  if (!town) return { stock: 1, price: 1 }
  const modifiers = town.marketModifiers
  const impact = townWarEffects(state, nodeId, town.ownerCountryId)
  const grain = itemId === 'grain' || foods.includes(itemId)
  const mineral = minerals.includes(itemId)
  return {
    stock: clamp(impact.stock * (modifiers.worldStock ?? 1) * ((grain ? modifiers.grainStock : mineral ? modifiers.mineralStock : 1) ?? 1), 0.3, 1.6),
    price: clamp(impact.price * (modifiers.worldPrice ?? 1) * ((grain ? modifiers.grainPrice : mineral ? modifiers.mineralPrice : 1) ?? 1), 0.7, 1.75),
  }
}

function completeEvent(state: GameState, simulation: WorldSimulationState, event: WorldEvent, expired: boolean, reason?: string) {
  if (event.status !== 'active') return
  const template = eventTemplates.get(event.templateId)!
  const town = townState(state, event.nodeId)
  if (!town) return
  boundedChange(town, template.recovery)
  event.status = expired ? 'expired' : 'resolved'
  event.resolvedHour = state.worldHour
  event.resolution = reason ? `${reason}。${template.resolved}` : template.expired
  townLog(state, event.nodeId, expired ? 'WorldEventExpired' : 'WorldEventResolved', `${template.title} · ${event.resolution}`,
    event.relatedNodeId ? [event.nodeId, event.relatedNodeId] : [event.nodeId])
  if (template.followUp) {
    const day = currentDay(state)
    simulation.followUps.push({
      sourceEventId: event.id, templateId: template.followUp, nodeId: event.nodeId, earliestDay: day + 2, latestDay: day + 13,
    })
  }
}

function beginEvent(state: GameState, simulation: WorldSimulationState, candidate: Candidate) {
  const { template, nodeId, relatedNodeId } = candidate
  const town = townState(state, nodeId)!
  const event: WorldEvent = {
    id: `world-${simulation.nextEventId++}`, templateId: template.id, nodeId, relatedNodeId,
    status: 'active', startedHour: state.worldHour, expiresHour: state.worldHour + template.durationDays * HOURS_PER_DAY, progress: 0,
  }
  simulation.events.push(event)
  const cooldowns = own(simulation.cooldowns, nodeId) ?? (simulation.cooldowns[nodeId] = {})
  cooldowns[template.id] = currentDay(state) + template.cooldownDays
  const priorPopulation = relatedNodeId && townState(state, relatedNodeId)
  if (template.when.troubledNeighbor && priorPopulation) {
    const count = Math.min(template.start.population ?? 0, Math.max(0, priorPopulation.population - 1))
    priorPopulation.population -= count
    boundedChange(town, { ...template.start, population: count })
  } else boundedChange(town, template.start)

  if (relatedNodeId && (template.diplomacyDelta !== undefined || template.truce)) {
    const other = townState(state, relatedNodeId)
    if (other && other.ownerCountryId !== town.ownerCountryId) {
      const relation = diplomacyBetween(state, town.ownerCountryId, other.ownerCountryId)
      if (template.truce) {
        setDiplomacy(state, town.ownerCountryId, other.ownerCountryId, 'truce', clamp((relation?.attitude ?? 0) + 28, -20, 100))
      } else {
        const attitude = clamp((relation?.attitude ?? 0) + template.diplomacyDelta!, -100, 100)
        setDiplomacy(state, town.ownerCountryId, other.ownerCountryId, attitude <= -10 ? 'hostile' : 'neutral', attitude)
      }
    }
  }

  const townName = worldNode(state, nodeId)?.name ?? nodeId
  const neighborName = relatedNodeId && worldNode(state, relatedNodeId)?.name
  const area = neighborName ? `${townName}与${neighborName}` : townName
  townLog(state, nodeId, 'WorldEventStarted', `${area} · ${template.title}。${template.text}`,
    relatedNodeId ? [nodeId, relatedNodeId] : [nodeId])
}

function neighborhood(edges: readonly Edge[]) {
  const byNode = new Map<ID, ID[]>()
  for (const edge of edges) {
    const from = byNode.get(edge.a) ?? []
    const to = byNode.get(edge.b) ?? []
    from.push(edge.b)
    to.push(edge.a)
    byNode.set(edge.a, from)
    byNode.set(edge.b, to)
  }
  return byNode
}

function countryPair(a: ID, b: ID) {
  return a < b ? `${a}:${b}` : `${b}:${a}`
}

function templateCandidate(
  state: GameState, template: EventTemplate, node: WorldNode, town: TownState, neighbors: ID[],
  recent: Set<ID>, activeBorderPairs: Set<ID>,
): Candidate | undefined {
  const { when } = template
  if (town.security < (when.securityMin ?? 0) || town.security > (when.securityMax ?? 100) ||
      town.unrest < (when.unrestMin ?? 0) || town.unrest > (when.unrestMax ?? 100) ||
      town.prosperity < (when.prosperityMin ?? 0) || town.prosperity > (when.prosperityMax ?? 100) ||
      town.population < (when.populationMin ?? 0)) return
  const month = Math.floor(currentDay(state) / BALANCE.time.daysPerMonth) % 12 + 1
  if (when.months && !when.months.includes(month)) return
  if (when.road && !neighbors.length) return
  if (when.dungeon && !neighbors.some(id => worldNode(state, id)?.kind === 'dungeon')) return
  if (when.temple && !node.facilities.includes('temple')) return
  if (when.recentTrouble && !recent.has(node.id)) return

  let relatedNodeId: ID | undefined
  if (when.troubledNeighbor) {
    relatedNodeId = neighbors.find(id => {
      const other = townState(state, id)
      return other && other.population > 24 && other.unrest >= 40
    })
    if (!relatedNodeId) return
  }
  if (when.border) {
    relatedNodeId = neighbors.find(id => {
      const other = townState(state, id)
      if (!other || other.ownerCountryId === town.ownerCountryId) return false
      if (activeBorderPairs.has(countryPair(town.ownerCountryId, other.ownerCountryId))) return false
      const status = diplomacyBetween(state, town.ownerCountryId, other.ownerCountryId)?.status ?? 'neutral'
      return when.border === 'hostile' ? status === 'hostile' : status === 'neutral' || status === 'friendly'
    })
    if (!relatedNodeId) return
  }
  const pressure = when.securityMax !== undefined ? (100 - town.security) / 100 :
    when.unrestMin !== undefined ? town.unrest / 100 : 0
  return { template, nodeId: node.id, relatedNodeId, weight: template.weight * (1 + pressure) }
}

function candidatesFor(state: GameState, simulation: WorldSimulationState) {
  const day = currentDay(state)
  const activeCounts = new Map<ID, number>()
  const activeTemplates = new Set<string>()
  const activeBorderPairs = new Set<ID>()
  const busy = new Set<ID>()
  const recent = new Set<ID>()
  for (const event of simulation.events) {
    const template = eventTemplates.get(event.templateId)
    if (event.status === 'active') {
      activeCounts.set(event.nodeId, (activeCounts.get(event.nodeId) ?? 0) + 1)
      activeTemplates.add(`${event.nodeId}:${event.templateId}`)
      if (template?.when.border && event.relatedNodeId) {
        const owner = townState(state, event.nodeId)?.ownerCountryId
        const other = townState(state, event.relatedNodeId)?.ownerCountryId
        if (owner && other) activeBorderPairs.add(countryPair(owner, other))
      }
    }
    if (event.startedHour === state.worldHour) busy.add(event.nodeId)
    if ((template?.start.prosperity ?? 0) < 0 && event.resolvedHour !== undefined &&
        state.worldHour - event.resolvedHour <= 16 * HOURS_PER_DAY) recent.add(event.nodeId)
  }
  const adjacency = neighborhood(worldEdges(state))
  const results: Candidate[] = []
  for (const node of Object.values(worldNodes(state))) {
    if (node.kind !== 'town' || busy.has(node.id) || (activeCounts.get(node.id) ?? 0) >= MAX_PER_TOWN) continue
    const town = townState(state, node.id)
    if (!town) continue
    for (const template of templates) {
      if (activeTemplates.has(`${node.id}:${template.id}`) ||
          (own(simulation.cooldowns, node.id)?.[template.id] ?? 0) > day) continue
      const candidate = templateCandidate(state, template, node, town, adjacency.get(node.id) ?? [], recent, activeBorderPairs)
      if (candidate) results.push(candidate)
    }
  }
  return results
}

function takeCandidate(simulation: WorldSimulationState, candidates: Candidate[]) {
  let draw = worldDraw(simulation) * candidates.reduce((total, candidate) => total + candidate.weight, 0)
  for (const candidate of candidates) {
    draw -= candidate.weight
    if (draw < 0) return candidate
  }
  return candidates.at(-1)
}

export function advanceWorldSimulation(state: GameState) {
  const simulation = state.worldSimulation
  const day = currentDay(state)
  if (!simulation || !state.politics || state.ending || day <= simulation.lastDay) return
  simulation.lastDay = day
  advanceWarfare(state)
  const active = activeWorldEvents(state)
  dailyTownUpdate(state, active, simulation)
  for (const event of active) {
    const template = eventTemplates.get(event.templateId)!
    const town = townState(state, event.nodeId)!
    if (state.worldHour >= event.expiresHour) completeEvent(state, simulation, event, true)
    else if (day % 3 === 0 && town.prosperity >= 49 && town.security >= 54) {
      event.progress++
      if (event.progress >= template.goal) completeEvent(state, simulation, event, false, '当地的商人和住民完成互助')
    }
  }
  simulation.followUps = simulation.followUps.filter(next => day <= next.latestDay)

  for (let count = 0; count < MAX_EVENTS_PER_DAY && activeWorldEvents(state).length < MAX_ACTIVE_EVENTS; count++) {
    const candidates = candidatesFor(state, simulation)
    if (!candidates.length) break
    const followUp = simulation.followUps.find(next => day >= next.earliestDay &&
      candidates.some(candidate => candidate.nodeId === next.nodeId && candidate.template.id === next.templateId))
    if (followUp) {
      const selected = candidates.find(candidate => candidate.nodeId === followUp.nodeId && candidate.template.id === followUp.templateId)!
      beginEvent(state, simulation, selected)
      simulation.followUps = simulation.followUps.filter(next => next !== followUp)
    } else {
      if (worldDraw(simulation) >= (count === 0 ? 0.6 : 0.2)) break
      const selected = takeCandidate(simulation, candidates)
      if (!selected) break
      beginEvent(state, simulation, selected)
    }
  }
  if (simulation.events.length > RECENT_EVENTS) {
    const retain = new Set(simulation.followUps.map(next => next.sourceEventId))
    simulation.events = simulation.events.filter((event, index, all) =>
      index >= all.length - RECENT_EVENTS || event.status === 'active' || retain.has(event.id))
  }
  setMarketModifiers(state)
}

export function townConditions(state: GameState, nodeId: ID) {
  const town = state.worldSimulation && townState(state, nodeId)
  if (!town) return
  const securityTier = ['崩溃', '危险', '稳定', '严密'][Math.min(3, Math.floor(town.security / 25))]
  const unrestTier = ['平静', '不满', '动荡', '危机'][Math.min(3, Math.floor(town.unrest / 25))]
  return {
    security: town.security, unrest: town.unrest, prosperity: town.prosperity, garrisonStrength: town.garrisonStrength,
    population: town.population, securityTier, unrestTier,
    siege: state.warfare?.wars.find(war => war.siege?.townId === nodeId)?.siege,
  }
}

export function worldNews(state: GameState, nodeId?: ID) {
  const local = (state.worldSimulation?.events ?? [])
    .filter(event => !nodeId || event.nodeId === nodeId || event.relatedNodeId === nodeId)
    .slice(-24).reverse().map(event => {
      const template = eventTemplates.get(event.templateId)!
      return {
        ...event, title: template.title, text: template.text, requiredProgress: template.goal,
        remedies: template.remedies.map(remedy => reliefLabels[remedy]),
      }
    })
  const reports: typeof local = warNews(state, nodeId).map(report => ({
    ...report, templateId: 'warfare', status: 'resolved', expiresHour: report.startedHour,
    resolvedHour: report.startedHour, progress: 0, requiredProgress: 0, remedies: [],
  }))
  return [...local, ...reports].sort((a, b) => b.startedHour - a.startedHour).slice(0, 24)
}

const essentialFacilities = new Set<Facility>(['inn', 'shop', 'tavern', 'square', 'info'])

export function facilityUnavailable(state: GameState, nodeId: ID, facility: Facility) {
  if (essentialFacilities.has(facility)) return
  const event = activeWorldEvents(state, nodeId).find(candidate => eventTemplates.get(candidate.templateId)?.closure?.includes(facility))
  if (event) return `${eventTemplates.get(event.templateId)!.title}期间暂停，预计于 ${dateText(event.expiresHour)} 恢复。`
}

export function worldRoadRisk(state: GameState, from: ID, to: ID, baseRisk = worldEdge(state, from, to)?.risk ?? 0) {
  if (!state.worldSimulation) return baseRisk
  const towns = [townState(state, from), townState(state, to)].filter((town): town is TownState => Boolean(town))
  // Preserve classic and legacy road rules. Patrols depend only on the current
  // conditions at the weaker end of the road, never on the slider value.
  if (state.world?.initialChaos !== undefined && towns.length) {
    const coverage = Math.min(...towns.map(town => Math.min(
      (town.security - patrol.securityThreshold) / (100 - patrol.securityThreshold),
      1 - town.unrest / patrol.unrestLimit,
    )))
    baseRisk *= 1 - Math.max(0, coverage) * patrol.maxReduction
  }
  const baseline = towns.reduce((risk, town) =>
    Math.max(risk, Math.max(0, 55 - town.security) * 0.0023 + Math.max(0, town.unrest - 40) * 0.0016), 0)
  const temporary = activeWorldEvents(state).reduce((risk, event) => {
    if (event.nodeId !== from && event.nodeId !== to) return risk
    const template = eventTemplates.get(event.templateId)
    const otherEnd = event.nodeId === from ? to : from
    if (template?.when.border && event.relatedNodeId !== otherEnd) return risk
    return risk + (template?.risk ?? 0)
  }, 0)
  return clamp(baseRisk + baseline + clamp(temporary, -0.12, 0.32) + warRoadRisk(state, from, to), 0, 0.88)
}

function remedyEvent(state: GameState, nodeId: ID, remedy: Remedy, eventId?: ID) {
  return activeWorldEvents(state, nodeId).find(event =>
    (eventId === undefined || event.id === eventId) && eventTemplates.get(event.templateId)?.remedies.includes(remedy))
}

function applyRelief(state: GameState, nodeId: ID, remedy: Remedy, strength: number, label: string, eventId?: ID) {
  const simulation = state.worldSimulation
  const town = townState(state, nodeId)
  if (!simulation || !town || !Number.isFinite(strength) || strength <= 0) return
  const event = remedyEvent(state, nodeId, remedy, eventId)
  if (eventId && !event) return
  const power = clamp(strength, 1, 5)
  const patrol = remedy === 'hunt' || remedy === 'patrol' || remedy === 'convoy'
  const grain = remedy === 'grain' || remedy === 'convoy'
  boundedChange(town, { security: patrol ? power * 1.5 : 0, unrest: -power * (patrol ? 0.6 : 1.7), prosperity: grain ? power * 0.8 : 0 })
  const pending = pendingAt(simulation, nodeId)
  if (patrol) pending.patrol = Math.min(6, pending.patrol + power)
  else pending.aid = Math.min(8, pending.aid + power)
  if (event) {
    const template = eventTemplates.get(event.templateId)!
    event.progress = Math.min(template.goal, event.progress + power)
    if (event.progress >= template.goal) completeEvent(state, simulation, event, false, label)
  }
  setMarketModifiers(state)
}

export function recordTownRecovery(state: GameState, nodeId: ID, source: WorldRecoverySource, strength = 1, eventId?: ID) {
  applyRelief(state, nodeId, source === 'aid' ? 'gold' : source, strength, reliefLabels[source], eventId)
}

export function recordTownTrade(state: GameState, nodeId: ID, amount: number) {
  const simulation = state.worldSimulation
  const town = townState(state, nodeId)
  if (!simulation || !town || !Number.isFinite(amount) || amount <= 0) return
  const pending = pendingAt(simulation, nodeId)
  const gain = Math.min(Math.max(0, 2 - pending.trade), amount / 100)
  pending.trade = Math.min(2, pending.trade + gain)
  boundedChange(town, { prosperity: gain })
}

const reliefDetails: Record<WorldReliefMode, { gold: number; grain: number; hours: number; detail: string }> = {
  gold: { gold: 24, grain: 0, hours: 1, detail: '降低民间不满，可缓解接受金币的事件。' },
  grain: { gold: 0, grain: 3, hours: 2, detail: '补充本地粮源并降低不满，可缓解短缺。' },
  patrol: { gold: 0, grain: 0, hours: 6, detail: '提高治安，可缓解商路危险与魔物威胁。' },
  agitation: { gold: 0, grain: 0, hours: 4, detail: '提高混乱度，降低治安。' },
}

export function reliefQuote(state: GameState, nodeId: ID, mode: WorldReliefMode) {
  const simulation = state.worldSimulation
  const quote = own(reliefDetails, mode)
  if (!quote) return { gold: 0, grain: 0, hours: 0, detail: '', reason: '请选择有效的城镇行动。', eventId: undefined }
  let reason: string | undefined
  if (!simulation || !townState(state, nodeId) || state.location.kind !== 'town' || state.location.nodeId !== nodeId ||
      state.combat || state.ending || state.guard || (state.travel && state.travel.paused !== 'town')) reason = '请在安全抵达该城镇后进行。'
  else if (own(simulation.lastReliefDay, nodeId)?.[mode] === currentDay(state)) reason = '今天已在这里进行过此行动。'
  else if (state.gold < quote.gold) reason = '可用金币不足。'
  else if (countItem(state, 'grain') < quote.grain) reason = '背包中的谷物不足。'
  return { ...quote, reason, eventId: mode === 'agitation' ? undefined : remedyEvent(state, nodeId, mode)?.id }
}

export function relieveTown(state: GameState, nodeId: ID, mode: WorldReliefMode, advanceTime: (state: GameState, hours: number) => void) {
  const quote = reliefQuote(state, nodeId, mode)
  if (quote.reason) return quote.reason
  const simulation = state.worldSimulation!
  const town = townState(state, nodeId)!
  state.gold -= quote.gold
  if (quote.grain) removeItem(state, 'grain', quote.grain)
  const last = own(simulation.lastReliefDay, nodeId) ?? (simulation.lastReliefDay[nodeId] = {})
  last[mode] = currentDay(state)
  if (mode === 'agitation') {
    boundedChange(town, { unrest: 7, security: -3 })
    const pending = pendingAt(simulation, nodeId)
    pending.oppression = Math.min(8, pending.oppression + 2)
    setMarketModifiers(state)
  } else applyRelief(state, nodeId, mode, mode === 'grain' ? 3 : 2, reliefLabels[mode])
  if (mode === 'agitation' || mode === 'patrol') adjustOrderChaos(state, mode === 'agitation' ? -3 : 2)
  townLog(state, nodeId, 'TownRelief', `${state.player.name}在${worldNode(state, nodeId)?.name ?? nodeId}${reliefLabels[mode]}。`, [state.player.id, nodeId])
  advanceTime(state, quote.hours)
}

function dictionary(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return (proto === Object.prototype || proto === null) &&
    Object.keys(value).every(key => key !== '__proto__' && key !== 'constructor' && key !== 'prototype')
}

function bounded(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= minimum && value <= maximum
}

function integer(value: unknown, minimum: number, maximum: number): value is number {
  return bounded(value, minimum, maximum) && Number.isSafeInteger(value)
}

export function validateWorldSimulation(state: GameState): boolean {
  const simulation: unknown = state.worldSimulation
  const day = currentDay(state)
  if (simulation === undefined) return true
  if (!state.politics || !dictionary(simulation) || !integer(simulation.rngState, 1, 0xffffffff) ||
      !integer(simulation.lastDay, 0, day) || !integer(simulation.nextEventId, 1, Number.MAX_SAFE_INTEGER) ||
      !Array.isArray(simulation.events) || !Array.isArray(simulation.followUps) || !Array.isArray(simulation.seenCrimes) ||
      !dictionary(simulation.pending) || !dictionary(simulation.cooldowns) || !dictionary(simulation.lastReliefDay)) return false
  const isTown = (id: unknown): id is ID => typeof id === 'string' && Boolean(townState(state, id))
  if (simulation.seenCrimes.length > RECENT_CRIMES || simulation.seenCrimes.some(id =>
    typeof id !== 'string' || !id.length || id.length > 200) ||
    new Set(simulation.seenCrimes).size !== simulation.seenCrimes.length) return false

  const events = new Map<ID, { template: EventTemplate; nodeId: ID; status: WorldEvent['status'] }>()
  const countsByDay = new Map<number, number>()
  const activeByTown = new Map<ID, number>()
  let lastId = 0
  let lastHour = 0
  let active = 0
  for (const event of simulation.events) {
    if (!dictionary(event) || typeof event.id !== 'string' || !/^world-[1-9]\d*$/.test(event.id) ||
        !isTown(event.nodeId) || (event.relatedNodeId !== undefined && (!isTown(event.relatedNodeId) || event.relatedNodeId === event.nodeId)) ||
        !integer(event.startedHour, lastHour, state.worldHour) || event.startedHour % HOURS_PER_DAY !== 0 ||
        typeof event.templateId !== 'string') return false
    const sequence = Number(event.id.slice('world-'.length))
    const template = eventTemplates.get(event.templateId)
    if (!integer(sequence, lastId + 1, simulation.nextEventId - 1) || !template ||
        event.expiresHour !== event.startedHour + template.durationDays * HOURS_PER_DAY ||
        !bounded(event.progress, 0, template.goal)) return false
    const related = event.relatedNodeId
    if (template.when.border || template.when.troubledNeighbor) {
      if (!isTown(related) || !worldEdge(state, event.nodeId, related)) return false
    } else if (related !== undefined) return false
    lastId = sequence
    lastHour = event.startedHour
    const startDay = event.startedHour / HOURS_PER_DAY
    const count = (countsByDay.get(startDay) ?? 0) + 1
    if (count > MAX_EVENTS_PER_DAY) return false
    countsByDay.set(startDay, count)

    if (event.status === 'active') {
      if (event.resolvedHour !== undefined || event.resolution !== undefined || event.progress >= template.goal ||
          event.expiresHour <= simulation.lastDay * HOURS_PER_DAY) return false
      const inTown = (activeByTown.get(event.nodeId) ?? 0) + 1
      activeByTown.set(event.nodeId, inTown)
      if (inTown > MAX_PER_TOWN || ++active > MAX_ACTIVE_EVENTS) return false
    } else {
      if ((event.status !== 'resolved' && event.status !== 'expired') ||
          !integer(event.resolvedHour, event.startedHour, state.worldHour) ||
          typeof event.resolution !== 'string' || !event.resolution || event.resolution.length > 600) return false
    }
    events.set(event.id, { template, nodeId: event.nodeId, status: event.status })
  }

  const followUpSources = new Set<ID>()
  for (const queued of simulation.followUps) {
    if (!dictionary(queued) || typeof queued.sourceEventId !== 'string' || followUpSources.has(queued.sourceEventId) ||
        !isTown(queued.nodeId) || typeof queued.templateId !== 'string' ||
        !integer(queued.earliestDay, 0, day + 2) || queued.latestDay !== queued.earliestDay + 11 ||
        queued.latestDay < simulation.lastDay) return false
    const source = events.get(queued.sourceEventId)
    if (!source || source.status === 'active' || source.nodeId !== queued.nodeId || source.template.followUp !== queued.templateId) return false
    followUpSources.add(queued.sourceEventId)
  }
  return Object.entries(simulation.cooldowns).every(([townId, cooldowns]) => isTown(townId) && dictionary(cooldowns) &&
    Object.entries(cooldowns).every(([id, until]) => eventTemplates.has(id) && integer(until, 0, day + eventTemplates.get(id)!.cooldownDays))) &&
    Object.entries(simulation.lastReliefDay).every(([townId, modes]) => isTown(townId) && dictionary(modes) &&
      Object.entries(modes).every(([mode, earlier]) => reliefModes.includes(mode as WorldReliefMode) && integer(earlier, 0, day))) &&
    Object.entries(simulation.pending).every(([townId, pressure]) => isTown(townId) && dictionary(pressure) &&
      bounded(pressure.crime, 0, CRIME_CAP) && bounded(pressure.oppression, 0, 8) && bounded(pressure.aid, 0, 8) &&
      bounded(pressure.patrol, 0, 6) && bounded(pressure.trade, 0, 2))
}
