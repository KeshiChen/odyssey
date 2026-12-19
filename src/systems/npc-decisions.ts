import { BALANCE, type Route } from '../content/catalog'
import NPC_TRAVEL from '../content/npc-travel.json'
import { derived } from '../core/shared'
import type { GameState, ID, NPC, TravelPurpose } from '../core/types'
import { worldNode } from '../world/access'
import { randomStream, streamSeed, type Roll } from '../world/generation-rng'
import { actorIdentity, diplomacyBetween } from './politics'
import { involves } from './warfare-rules'
import { facilityUnavailable, townMarketFactors, worldRoadRisk } from './world-events'

export { NPC_TRAVEL }
type Profession = typeof NPC_TRAVEL.professions[number]
type Routes = ReadonlyMap<ID, Route>
type Action = { kind: 'work' | 'rest' } | { kind: 'travel'; purpose: TravelPurpose; destinationId: ID }
const DAY = BALANCE.time.hoursPerDay

function weighted<T>(choices: [T, number][], roll: Roll): T | undefined {
  let draw = roll() * choices.reduce((total, [, weight]) => total + weight, 0)
  for (const [value, weight] of choices) {
    draw -= weight
    if (draw < 0) return value
  }
}

function danger(state: GameState, id: ID) {
  const town = state.politics?.towns[id]
  if (!town) return 0
  const wars = state.warfare?.wars
  if (wars?.some(war => war.siege?.townId === id)) return 1
  const atWar = wars?.some(war => war.phase !== 'ended' && involves(war, town.ownerCountryId))
  return Math.min(1, (100 - town.security + town.unrest) / 200 + (atWar ? .12 : 0))
}

function visitTowns(state: GameState, npc: NPC) {
  const places = new Set<ID>()
  for (const child of state.dynasty.children) {
    if (child.coParentId === npc.id || child.parentId === npc.id) places.add(child.homeNodeId)
  }
  for (const [id, bond] of Object.entries(npc.relationships)) {
    if (bond > 0 && state.npcs[id]?.alive) places.add(state.npcs[id].homeNodeId)
  }
  return places
}

// Keep nearby and social options, then sample the rest without replacement.
// Only this shortlist incurs live per-edge risk and destination evaluation.
function shortlist(state: GameState, npc: NPC, routes: Routes, visits: Set<ID>, roll: Roll) {
  const places = [...routes.keys()].filter(id => id !== npc.nodeId && worldNode(state, id)?.kind === 'town')
  places.sort((a, b) => Number(visits.has(b)) - Number(visits.has(a)) ||
    routes.get(a)!.hours - routes.get(b)!.hours || (a < b ? -1 : a > b ? 1 : 0))
  const limit = Math.min(places.length, NPC_TRAVEL.candidateLimit)
  if (places.length > limit) {
    for (let i = NPC_TRAVEL.localCandidates; i < limit; i++) {
      const other = i + Math.floor(roll() * (places.length - i))
      const previous = places[i]
      places[i] = places[other]
      places[other] = previous
    }
  }
  return places.slice(0, limit)
}

function chooseDestination(state: GameState, npc: NPC, job: Profession, purpose: TravelPurpose,
  routes: Routes, localDanger: number, seed: number) {
  if (purpose === 'return_home') return routes.has(npc.homeNodeId) ? npc.homeNodeId : undefined
  const visits = purpose === 'visit' ? visitTowns(state, npc) : new Set<ID>()
  const towns = shortlist(state, npc, routes, visits, randomStream(streamSeed(seed, 'candidates')))
  const nationality = actorIdentity(state, npc.id)?.citizenshipId
  const caution = (npc.personality.includes('谨慎') ? 1.8 : 1) * (npc.personality.includes('勇敢') ? .6 : 1)
  const business = purpose === 'trade' || job.id === 'merchant'
  const recent = new Set(npc.travelHistory?.map(event => event.nodeId))
  const risks = new Map<ID, number>()
  const options: [ID, number][] = []
  for (const id of towns) {
    const dangerLevel = danger(state, id)
    if (purpose === 'avoid_danger' && dangerLevel >= localDanger) continue
    const route = routes.get(id)!
    // Routes share a shortest-path tree. Every node has one incoming segment.
    let safePassage = 1
    for (let i = 1; i < route.path.length; i++) {
      const next = route.path[i]
      const risk = risks.get(next) ?? worldRoadRisk(state, route.path[i - 1], next)
      risks.set(next, risk)
      safePassage *= 1 - risk
    }
    const node = worldNode(state, id)
    const town = state.politics?.towns[id]
    const country = town?.ownerCountryId
    const diplomacy = nationality && country && diplomacyBetween(state, nationality, country)
    const prosperity = (town?.prosperity ?? 50) / 100
    const days = route.hours / DAY
    const distance = route.path.length - 1
    const exposure = (1 - safePassage) * 2 + dangerLevel * (purpose === 'avoid_danger' ? 5 : 2)
    let score = Math.exp(-days / job.rangeDays - distance * .08 - exposure * caution)
    if (diplomacy) score *= NPC_TRAVEL.diplomacy[diplomacy.status]
    if (job.id === 'soldier' && nationality && country === nationality) score *= 5
    if (job.id === 'traveller') score *= (1 + days / 3) * (node.region !== worldNode(state, npc.nodeId).region ? 2 : 1)
    if (job.id === 'scholar') {
      score *= node.housingTier === 'city' ? 4 : node.housingTier === 'town' ? 2 : 1
      if (node.facilities.includes('info')) score *= 2
      if (node.facilities.includes('training') && !facilityUnavailable(state, id, 'training')) score *= 1.5
    }
    if (business) {
      score *= townMarketFactors(state, id, npc.preferredItem).stock * (node.facilities.includes('shop') ? 2 : 1)
    }
    score *= Math.exp((prosperity - .5) * (business || purpose === 'seek_work' ? 3 : npc.personality.includes('逐利') ? 2 : .5))
    if (purpose === 'quest' && node.facilities.includes('tavern')) score *= 1.5
    if (visits.has(id)) score *= npc.personality.includes('重情') ? 12 : 6
    if (recent.has(id) && purpose !== 'avoid_danger' && !visits.has(id)) {
      score *= NPC_TRAVEL.repeatPenalty
      if (purpose === 'explore' || job.id === 'adventurer') score *= NPC_TRAVEL.repeatPenalty
    }
    options.push([id, score])
  }
  return weighted(options, randomStream(streamSeed(seed, 'destination')))
}

export function decideNpcAction(state: GameState, npc: NPC, routes: () => Routes): Action {
  const health = npc.hp / derived(npc).maxHP
  if (health < .5 || npc.fatigue >= BALANCE.combat.fatigueThreshold) return { kind: 'rest' }
  const residence = state.partner?.npcId === npc.id ? state.partner.nodeId : undefined
  if (residence && residence !== npc.nodeId && routes().has(residence)) {
    return { kind: 'travel', purpose: 'return_home', destinationId: residence }
  }

  const day = Math.floor(state.worldHour / DAY)
  const seed = streamSeed(state.world?.streamSeeds.residents ?? state.seed, `npc/${npc.id}/${day}`)
  const job = NPC_TRAVEL.professions.find(profile => profile.keywords.some(word => npc.role.includes(word)))!
  const poor = npc.gold < NPC_TRAVEL.poorBelowGold
  const cautious = npc.personality.includes('谨慎')
  const loyal = npc.personality.includes('重情')
  const localDanger = danger(state, npc.nodeId)
  const poverty = (state.politics?.towns[npc.nodeId]?.prosperity ?? 50) < 35
  // Avoid shuttling straight back to a home that is still under threat.
  const homeDanger = npc.nodeId === npc.homeNodeId ? 0 : danger(state, npc.homeNodeId)
  const homeWeight = homeDanger > Math.max(localDanger, NPC_TRAVEL.dangerThreshold) ? 1 - homeDanger : 1
  const choices: [TravelPurpose | 'work' | 'rest', number][] = [
    ['work', job.work * (cautious ? 1.4 : 1)],
    ['rest', job.rest + npc.fatigue + Math.max(0, 1 - health) * 100],
  ]
  if (!residence) choices.push(
    ['explore', job.explore * (npc.personality.includes('勇敢') ? 2 : 1)],
    ['trade', job.trade * (npc.personality.includes('逐利') ? 2 : 1) * (poor ? .4 : 1)],
    ['seek_work', job.seek_work * (poor ? 4 : 1) * (poverty ? 2 : 1)],
    ['quest', job.quest * (npc.personality.includes('正直') ? 1.8 : 1)],
    ['visit', job.visit * (loyal ? 2 : 1)],
    ['return_home', npc.nodeId === npc.homeNodeId ? 0 : NPC_TRAVEL.returnWeight * homeWeight * (loyal ? 2 : 1)],
    ['avoid_danger', Math.max(0, localDanger - NPC_TRAVEL.dangerThreshold) * NPC_TRAVEL.fleeWeight *
      (job.id === 'soldier' ? .2 : cautious ? 2 : 1)],
  )
  const purpose = weighted(choices, randomStream(streamSeed(seed, 'activity')))
  if (!purpose || purpose === 'work' || purpose === 'rest') return { kind: purpose ?? 'work' }
  const destinationId = chooseDestination(state, npc, job, purpose, routes(), localDanger, seed)
  return destinationId ? { kind: 'travel', purpose, destinationId } : { kind: 'work' }
}
