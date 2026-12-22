import { ENEMIES, ITEMS } from '../content/catalog'
import rules from '../content/road-incidents.json'
import { removePersonalItem } from '../core/party-property'
import { clamp, derived } from '../core/shared'
import type { GameState, NPC, NpcActivity, Region, RoadIncident } from '../core/types'
import { worldNode } from '../world/access'
import { integerRoll, pick, randomStream, streamSeed, type Roll } from '../world/generation-rng'
import { itemIntelAvailable } from './item-intelligence'
import { loseCompanion, scheduleLocks } from './life'
import { dynamicSchedules, recordJourney } from './npc-routes'
import { ensurePoliticalIdentities } from './politics'
import { replaceVacancies } from './population'
import { onNpcDeath } from './quests'
import { warRoadRisk } from './warfare-effects'
import { worldRoadRisk } from './world-events'

export const INCIDENT_HOURS = rules.attackHours
export const MAX_ROAD_DELAY = Math.max(INCIDENT_HOURS, rules.delayHours.max)

export function validIncidentEnemies(kind: unknown, enemies: unknown, expanded: boolean, region?: Region) {
  if ((kind !== 'bandit' && kind !== 'monster' && kind !== 'war') || !Array.isArray(enemies)) return false
  // An old-world attack might still be pending when expanded combat is enabled.
  const groups = [rules.enemies[kind]]
  if (expanded && kind === 'monster') {
    groups.push(...(region ? [rules.enemies.regional[region]] : Object.values(rules.enemies.regional)))
  }
  return groups.some(group => group.length === enemies.length && group.every((id, i) => id === enemies[i] && !!ENEMIES[id]))
}

// The scheduler asks for this deadline alongside the existing arrival. No
// pathfinding, RNG, or world lookups here. Old saves past halfway simply pass.
export function nextRoadBoundary(route: NpcActivity) {
  // A delay ending changes relative speed even if no fight remains.
  if (route.road) return route.road.checkedAt + route.road.delay
  if (!route.purpose || route.lastEvaluationHour === undefined || route.arrivalHour === undefined) return
  return route.lastEvaluationHour + (route.arrivalHour - route.lastEvaluationHour) / 2
}

function eligible(state: GameState, npc: NPC) {
  return dynamicSchedules(state) && npc.alive && npc.status === 'travel' && npc.hp > 0 &&
    !state.partyIds.includes(npc.id) && !state.eventFlags[`custody:${npc.id}`] &&
    !scheduleLocks(state).reserved.has(npc.id)
}

// Identity and the original departure survive interruptions. Neither a pause
// nor observing a fight changes the off-screen roll for that same traversal.
function roadStream(state: GameState, npc: NPC, stage: string) {
  const route = npc.activity!
  const to = route.path![route.edgeIndex! + 1]
  const key = ['road', npc.id, route.departureHour, route.replans ?? 0, route.edgeIndex, npc.nodeId, to, stage]
  return randomStream(streamSeed(state.world?.streamSeeds.residents ?? state.seed, key.join('/')))
}

function chooseHazard(roll: Roll, wartime: boolean): keyof typeof rules.weights {
  const { bandit, monster, war, accident, delay } = rules.weights
  const draw = roll() * (bandit + monster + accident + delay + (wartime ? war : 0))
  if (draw < bandit) return 'bandit'
  if (draw < bandit + monster) return 'monster'
  if (draw < bandit + monster + accident) return 'accident'
  if (draw < bandit + monster + accident + delay) return 'delay'
  return 'war'
}

function evasion(npc: NPC, chance: typeof rules.avoid) {
  const { maxHP, atbPerSecond } = derived(npc)
  const speed = atbPerSecond * npc.hp / maxHP
  return Math.min(chance.cap, chance.base + speed * chance.speed + (npc.stealthLevel ?? 0) * chance.stealth)
}

function injure(state: GameState, npc: NPC, roll: Roll) {
  const percent = integerRoll(roll, rules.injuryPercent.min, rules.injuryPercent.max)
  // Injuries alone never kill. Lethality is a separate, capped test.
  npc.hp = Math.max(1, npc.hp - Math.ceil(derived(npc).maxHP * percent / 100))
  recordJourney(state, npc, 'incident', 'injured')
}

function addDelay(route: NpcActivity, hours: number) {
  route.road!.delay += hours
  route.arrivalHour! += hours
  route.estimatedArrivalHour! += hours
}

export function advanceRoadIncident(state: GameState, npc: NPC) {
  const route = npc.activity
  if (!route?.purpose || nextRoadBoundary(route) !== state.worldHour) return
  if (route.road?.incident) return resolveIncident(state, npc)
  if (route.road || !eligible(state, npc)) return
  const to = route.path![route.edgeIndex! + 1]
  route.road = { checkedAt: state.worldHour, delay: 0 }
  const roll = roadStream(state, npc, 'hazard')
  // worldRoadRisk already includes both politics and local events. War only
  // changes the mix of hazards below, never the total a second time.
  const exposure = worldRoadRisk(state, npc.nodeId, to) * rules.exposure * rules.purpose[route.purpose]
  if (roll() >= Math.min(rules.riskCap, exposure)) return
  const kind = chooseHazard(roll, warRoadRisk(state, npc.nodeId, to) > 0)
  if (kind === 'accident' || kind === 'delay') {
    addDelay(route, integerRoll(roll, rules.delayHours.min, rules.delayHours.max))
    if (kind === 'accident') injure(state, npc, roll)
    else recordJourney(state, npc, 'incident', 'delayed')
    return
  }
  if (roll() < evasion(npc, rules.avoid)) {
    recordJourney(state, npc, 'incident', 'avoided')
    return
  }
  const enemies = kind === 'monster' && state.settings.expandedArsenal !== false
    ? rules.enemies.regional[worldNode(state, npc.nodeId).region] : rules.enemies[kind]
  addDelay(route, INCIDENT_HOURS)
  route.road.incident = { kind, enemies: [...enemies], until: state.worldHour + INCIDENT_HOURS }
}

// An early intervention releases only the unspent portion of the stop.
export function clearIncident(state: GameState, npc: NPC) {
  const route = npc.activity
  const road = route?.road
  if (!route || !road?.incident) return
  addDelay(route, -clamp(road.incident.until - state.worldHour, 0, road.delay))
  delete road.incident
}

function victoryChance(npc: NPC, incident: RoadIncident) {
  const stats = derived(npc)
  const vitality = npc.hp / stats.maxHP
  const power = Math.max(stats.attack, npc.spells.length ? stats.magicAttack : 0)
  const protection = (stats.defense + stats.magicDefense) / 2 + stats.block * stats.maxHP
  const { base, skill, min, max } = rules.victory
  const training = (npc.spells.length + (npc.skills?.length ?? 0)) * skill
  const readiness = (power + protection + training) * vitality * (1 - npc.fatigue / 200)
  const opposition = incident.enemies.reduce((total, id) => total + ENEMIES[id].attack + ENEMIES[id].defense, 0)
  return clamp(base + (readiness - opposition) * rules.victory.power, min, max)
}

function robbery(state: GameState, npc: NPC, roll: Roll) {
  const { goldFraction, maxGold, itemChance, maxItems } = rules.robbery
  const gold = Math.min(maxGold, Math.ceil(npc.gold * goldFraction))
  npc.gold -= gold
  const bag = Object.keys(npc.inventory ?? {}).sort().filter(id => itemIntelAvailable(state, id) && !ITEMS[id].unique)
  let lost = 0
  if (bag.length && roll() < itemChance) {
    const item = pick(bag, roll)
    lost = Math.min(npc.inventory![item], integerRoll(roll, 1, maxItems))
    if (!removePersonalItem(state, npc.id, item, lost)) lost = 0
  }
  return gold + lost > 0
}

export function resolveIncident(state: GameState, npc: NPC): string {
  const incident = npc.activity?.road?.incident
  if (!incident) return ''
  clearIncident(state, npc)
  if (!eligible(state, npc)) return ''
  const roll = roadStream(state, npc, 'resolution')
  if (roll() < evasion(npc, rules.escape)) {
    recordJourney(state, npc, 'incident', 'escaped')
    return `${npc.name}趁乱脱身，继续赶路。`
  }
  if (roll() < victoryChance(npc, incident)) {
    recordJourney(state, npc, 'incident', 'victory')
    return `${npc.name}击退了袭击者。`
  }
  const risk = rules.death.base + rules.death.injury * (1 - npc.hp / derived(npc).maxHP)
  if (roll() < Math.min(rules.death.cap, risk)) {
    recordJourney(state, npc, 'incident', 'killed')
    loseCompanion(state, npc.id, '在旅途中遇难')
    onNpcDeath(state, npc.id)
    if (replaceVacancies(state, [npc.id])) ensurePoliticalIdentities(state)
    return `${npc.name}没能逃过这一劫。`
  }
  if (incident.kind !== 'monster' && roll() < rules.robbery.chance && robbery(state, npc, roll)) {
    recordJourney(state, npc, 'incident', 'robbed')
    return `${npc.name}失去了一些财物，幸而保住了性命。`
  }
  injure(state, npc, roll)
  return `${npc.name}负伤逃离了险境。`
}
