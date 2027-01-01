import { attendCourse, courseQuote } from '../core/course'
import { currentWar, samePair, WARFARE, warFronts } from './warfare-rules'
import { BALANCE, ITEMS, SKILLS } from '../content/catalog'
import { clamp, countItem, log, removeItem } from '../core/shared'
import type { GameState, ID, Region, WorldNode } from '../core/types'
import { worldNode, worldNodes } from '../world/access'
import { integerRoll, pick, randomStream, streamSeed } from '../world/generation-rng'
import { initialConditions, initialRelations } from '../world/initial-chaos'
import { CULTURES, FACTION_CHARTERS, NATIONS, RELATIONS, residentCultureRegion, townCultureMix } from '../world/politics-content'
import type { Country, DiplomaticStatus, PoliticalIdentity, PoliticalState, TownState } from '../world/politics-types'

export type { Country, DiplomaticRelation, DiplomaticStatus, Faction, PoliticalCase, PoliticalIdentity, PoliticalState, TownState } from '../world/politics-types'

const REGIONS = Object.keys(NATIONS) as Region[]
const PRESTIGE_VALUES: Record<DiplomaticStatus, number> = { friendly: 55, neutral: 0, hostile: -40, war: -75, truce: -10 }
const DAY = BALANCE.time.hoursPerDay
const RESIDENCY_TERM = 90 * DAY

type FactionAction = 'join' | 'leave' | 'work' | 'learn'
type AdvanceTime = (state: GameState, hours: number) => void

function politicalSeed(state: GameState) {
  return state.world?.streamSeeds.politics ?? streamSeed(state.seed, 'politics')
}

function townCountry(node: WorldNode): ID {
  if (node.id === 'port') return NATIONS.coast.id
  if (node.id === 'fern') return NATIONS.river.id
  return NATIONS[node.region].id
}

function initialTown(node: WorldNode, countryId: ID, seed: number): TownState {
  const roll = randomStream(streamSeed(seed, `town:${node.id}`))
  const tier = node.housingTier === 'city' ? 2 : node.housingTier === 'town' ? 1 : 0
  return {
    ownerCountryId: countryId,
    cultureMix: townCultureMix(seed, node.id, node.region),
    security: 65 + tier * 6 + integerRoll(roll, -8, 6),
    unrest: 20 + integerRoll(roll, -7, 7),
    population: 30 + tier * 55 + integerRoll(roll, 2, 20),
    prosperity: 46 + tier * 7 + integerRoll(roll, -8, 8),
    garrisonStrength: 42 + tier * 13 + integerRoll(roll, -10, 10),
    marketModifiers: {},
  }
}

function highestRankedTown(nodes: WorldNode[], preferred: ID, seed: number) {
  return nodes.find(node => node.id === preferred) ??
    [...nodes].sort((a, b) => {
      const tier = (node: WorldNode) => node.housingTier === 'city' ? 2 : node.housingTier === 'town' ? 1 : 0
      return tier(b) - tier(a) || streamSeed(seed, a.id) - streamSeed(seed, b.id)
    })[0]
}

export function initializePolitics(state: GameState): void {
  if (state.politics) return
  const seed = politicalSeed(state)
  const towns = Object.values(worldNodes(state)).filter(node => node.kind === 'town')
  const countries: PoliticalState['countries'] = {}
  const townStates: PoliticalState['towns'] = {}
  const cultures = Object.fromEntries(Object.values(CULTURES).map(culture => [culture.id, structuredClone(culture)]))

  for (const region of REGIONS) {
    const { preferredCapital, ...charter } = NATIONS[region]
    const local = towns.filter(node => townCountry(node) === charter.id)
    const capital = highestRankedTown(local, preferredCapital, seed)
    if (!capital) continue
    countries[charter.id] = {
      ...structuredClone(charter), capitalNodeId: capital.id, memberTownIds: local.map(node => node.id),
      treasury: local.length * 55 + integerRoll(randomStream(streamSeed(seed, `treasury:${charter.id}`)), 20, 85), diplomacy: {},
    }
    for (const node of local) townStates[node.id] = initialTown(node, charter.id, seed)
  }

  const factions: PoliticalState['factions'] = {}
  for (const { regions, preferredTowns, work: _work, supplies: _supplies, ...charter } of Object.values(FACTION_CHARTERS)) {
    const hostTowns = regions.flatMap(region => {
      const places = towns.filter(node => node.region === region && node.facilities.includes('tavern'))
      const canonical = preferredTowns.filter(id => places.some(node => node.id === id))
      const fallback = highestRankedTown(places, NATIONS[region].preferredCapital, seed)
      return canonical.length ? canonical : fallback ? [fallback.id] : []
    })
    factions[charter.id] = { ...structuredClone(charter), territoryIds: hostTowns, memberIds: [] }
  }

  state.politics = {
    version: 1, cultures, countries, factions, towns: townStates, identities: {},
    countryReputation: zeroScores(countries), factionReputation: zeroScores(factions), factionLastWork: {}, orderChaos: 0,
    wanted: zeroScores(countries), lastWanted: {}, cases: {},
  }
  const world = state.world
  if (world?.initialChaos !== undefined) {
    const conditions = initialConditions(world.initialChaos)
    for (const [id, town] of Object.entries(townStates)) {
      conditions.apply(town, id === world.startNodeId || id === world.starterDelivery.targetNodeId)
    }
    const relations = initialRelations(world.initialChaos, seed, Object.keys(countries), warFronts(state), WARFARE.declaration.maxWars)
    for (const { left, right, status, attitude } of relations) setDiplomacy(state, left, right, status, attitude)
  } else {
    for (const [left, right, status, attitude] of RELATIONS) setDiplomacy(state, NATIONS[left].id, NATIONS[right].id, status, attitude)
  }

  // Legacy regional records belong to the nation of their original jurisdiction's capital.
  // The old regional scores remain stored for archives; P3 fines use only the new ledger.
  for (const region of REGIONS) {
    const id = NATIONS[region].id
    if (!countries[id] || !state.wanted[region]) continue
    state.politics.wanted[id] = Math.max(state.politics.wanted[id], state.wanted[region])
    const hour = state.lastWanted[region]
    if (hour !== undefined) state.politics.lastWanted[id] = Math.max(state.politics.lastWanted[id] ?? 0, hour)
  }
  ensurePoliticalIdentities(state)
}

function zeroScores(entities: Record<ID, unknown>) {
  return Object.fromEntries(Object.keys(entities).map(id => [id, 0]))
}

export function countryAt(state: GameState, nodeId: ID): Country | undefined {
  const politics = state.politics
  if (!politics) return
  const node = worldNode(state, nodeId)
  const owner = politics.towns[nodeId]?.ownerCountryId ?? (node && NATIONS[node.region].id)
  return owner === undefined ? undefined : politics.countries[owner]
}

export function defaultCountry(state: GameState, region: Region): Country | undefined {
  return state.politics?.countries[NATIONS[region].id]
}

export function actorIdentity(state: GameState, actorId = state.player.id): PoliticalIdentity | undefined {
  return state.politics?.identities[actorId]
}

function newIdentity(state: GameState, actorId: ID): PoliticalIdentity | undefined {
  const politics = state.politics!
  const npc = actorId === state.player.id ? undefined : state.npcs[actorId]
  const homeId = npc?.homeNodeId ?? state.world?.startNodeId ?? state.location.nodeId
  const home = worldNode(state, homeId)
  const country = countryAt(state, homeId) ?? Object.values(politics.countries)[0]
  if (!home || !country) return
  const mix = politics.towns[home.id]?.cultureMix
  const roll = randomStream(streamSeed(politicalSeed(state), `identity:${actorId}`))
  const cultureRegion = residentCultureRegion(politicalSeed(state), home.id, home.region, actorId, mix)
  const culture = CULTURES[cultureRegion].id
  const inheritedCountry = defaultCountry(state, cultureRegion)
  const citizenshipId = npc && inheritedCountry && cultureRegion !== home.region && roll() < .7 ? inheritedCountry.id : country.id
  const memberships: PoliticalIdentity['memberships'] = {}
  if (npc?.alive && roll() < .16) {
    const localFactions = Object.values(politics.factions).filter(faction => faction.territoryIds.includes(home.id))
    const faction = localFactions.length ? pick(localFactions, roll) : undefined
    if (faction) {
      memberships[faction.id] = { rank: 'member', works: 0 }
      faction.memberIds.push(actorId)
    }
  }
  return { cultureId: culture, citizenshipId, memberships }
}

export function ensurePoliticalIdentities(state: GameState) {
  const identities = state.politics?.identities
  if (!identities) return
  for (const id of [state.player.id, ...Object.keys(state.npcs)]) {
    if (Object.hasOwn(identities, id)) continue
    const identity = newIdentity(state, id)
    if (identity) identities[id] = identity
  }
}

export function updatePoliticalResidence(state: GameState) {
  const politics = state.politics
  if (!politics) return
  ensurePoliticalIdentities(state)
  for (const npc of Object.values(state.npcs)) {
    const territory = npc.alive && npc.status === 'alive' ? politics.towns[npc.nodeId]?.ownerCountryId : undefined
    const identity = politics.identities[npc.id]
    if (!territory || !identity || territory === identity.citizenshipId) {
      if (identity) {
        delete identity.residentCountryId
        delete identity.residenceSince
      }
      continue
    }
    if (identity.residentCountryId !== territory) {
      identity.residentCountryId = territory
      identity.residenceSince = state.worldHour
      continue
    }
    if (identity.residenceSince !== undefined && state.worldHour - identity.residenceSince >= RESIDENCY_TERM) {
      identity.citizenshipId = territory
      delete identity.residentCountryId
      delete identity.residenceSince
    }
  }
}

export function inheritPoliticalIdentity(state: GameState, formerId: ID, heirId: ID) {
  const politics = state.politics
  if (!politics) return
  const player = state.player.id
  const former = politics.identities[player]
  const heir = politics.identities[heirId]
  if (former) politics.identities[formerId] = former
  delete politics.identities[player]
  delete politics.identities[heirId]
  if (heir) politics.identities[player] = heir
  else {
    const country = countryAt(state, state.location.nodeId)
    const node = worldNode(state, state.location.nodeId)
    if (country && node) politics.identities[player] = { cultureId: CULTURES[node.region].id, citizenshipId: country.id, memberships: {} }
  }
  for (const faction of Object.values(politics.factions)) {
    faction.memberIds = [...new Set(faction.memberIds.map(id => id === player ? formerId : id === heirId ? player : id))]
  }
  for (const incident of Object.values(politics.cases)) {
    if (incident.actorId === player) incident.actorId = formerId
    else if (incident.actorId === heirId) incident.actorId = player
  }
  politics.orderChaos = 0
  politics.wanted = zeroScores(politics.countries)
  politics.lastWanted = {}
  politics.countryReputation = zeroScores(politics.countries)
  politics.factionReputation = zeroScores(politics.factions)
  politics.factionLastWork = {}
  ensurePoliticalIdentities(state)
}

export function diplomacyBetween(state: GameState, left: ID, right: ID) {
  return state.politics?.countries[left]?.diplomacy[right]
}

export function setDiplomacy(state: GameState, left: ID, right: ID, status: DiplomaticStatus, attitude = PRESTIGE_VALUES[status]) {
  const from = state.politics?.countries[left]
  const to = state.politics?.countries[right]
  if (!from || !to || from.id !== left || to.id !== right || left === right || !Object.hasOwn(PRESTIGE_VALUES, status) || !Number.isFinite(attitude)) return false
  // P3 establishes the initial relations before the military ledger exists.
  // Thereafter only a recorded declaration or a signed peace may change a war.
  const ledger = state.warfare
  if (ledger) {
    if (Boolean(currentWar(state, left, right)) !== (status === 'war')) return false
    const truce = ledger.truces.find(entry => samePair(entry.leftId, entry.rightId, left, right))
    if (truce && truce.untilDay > ledger.lastDay) return false
    if (truce) ledger.truces.splice(ledger.truces.indexOf(truce), 1)
    if (status === 'truce') ledger.truces.push({ leftId: left, rightId: right, untilDay: ledger.lastDay + WARFARE.truceDays })
  }
  from.diplomacy[right] = { status, attitude: clamp(attitude, -100, 100) }
  to.diplomacy[left] = { ...from.diplomacy[right] }
  return true
}

export function changeTownOwner(state: GameState, nodeId: ID, countryId: ID) {
  const politics = state.politics
  const town = politics?.towns[nodeId]
  const next = politics?.countries[countryId]
  const previous = town && politics?.countries[town.ownerCountryId]
  if (!town || !next || !previous || next.id === previous.id || previous.capitalNodeId === nodeId) return false
  previous.memberTownIds = previous.memberTownIds.filter(id => id !== nodeId)
  next.memberTownIds.push(nodeId)
  town.ownerCountryId = countryId
  return true
}

export function adjustOrderChaos(state: GameState, amount: number) {
  if (!state.politics || !Number.isFinite(amount)) return
  state.politics.orderChaos = clamp(state.politics.orderChaos + amount, -100, 100)
}

export function adjustCountryReputation(state: GameState, nodeId: ID, amount: number) {
  const country = countryAt(state, nodeId)
  if (!country || !Number.isFinite(amount)) return
  const scores = state.politics!.countryReputation
  scores[country.id] = clamp((scores[country.id] ?? 0) + amount, -100, 100)
}

export function adjustFactionReputation(state: GameState, factionId: ID, amount: number) {
  const politics = state.politics
  const faction = politics?.factions[factionId]
  if (!faction || !politics || !Number.isFinite(amount)) return
  const value = clamp((politics.factionReputation[factionId] ?? 0) + amount, -100, 100)
  politics.factionReputation[factionId] = value
  const member = actorIdentity(state)?.memberships[factionId]
  if (member) member.rank = value >= faction.reputationRules.rankAt ? 'trusted' : 'member'
}

export function tradeTaxAt(state: GameState, nodeId: ID) {
  return countryAt(state, nodeId)?.lawProfile.tradeTax ?? 0
}

export function factionService(state: GameState, factionId: ID) {
  if (!Object.hasOwn(state.politics?.factions ?? {}, factionId) || !Object.hasOwn(FACTION_CHARTERS, factionId)) return
  const charter = FACTION_CHARTERS[factionId]
  const { work, supplies } = charter
  return { ...work, supplyName: supplies ? ITEMS[supplies.itemId].name : undefined, supplyCount: supplies?.count }
}

function factionAccess(state: GameState, factionId: ID) {
  const factions = state.politics?.factions
  const faction = factions && Object.hasOwn(factions, factionId) ? factions[factionId] : undefined
  const charter = Object.hasOwn(FACTION_CHARTERS, factionId) ? FACTION_CHARTERS[factionId] : undefined
  const member = actorIdentity(state)?.memberships[factionId]
  const unavailable = !faction || !charter ? '世界中没有这处组织。' :
    state.combat || state.guard || state.ending || state.location.kind !== 'town' || !state.player.alive ? '请在安全的城镇交涉。' :
    !faction.territoryIds.includes(state.location.nodeId) ? '请前往这个组织的据点。' : undefined
  return { faction, charter, member, unavailable }
}

function factionTeaching(state: GameState, factionId: ID) {
  if (typeof factionId !== 'string') return
  const { faction, charter, member, unavailable } = factionAccess(state, factionId)
  if (!faction || !charter || charter.skillId !== faction.skillId || !SKILLS[faction.skillId]) return
  const trusted = member?.rank === 'trusted' && (state.politics?.factionReputation[factionId] ?? 0) >= faction.reputationRules.rankAt
  const reason = unavailable ?? (!member ? '加入后可研习传承。' :
    !trusted ? `组织声望需达到 ${faction.reputationRules.rankAt}。` :
    state.settings.expandedArsenal === false ? '需要先启用扩展战斗。' : undefined)
  return { faction, reason }
}

export function factionLearningQuote(state: GameState, factionId: ID) {
  const teaching = factionTeaching(state, factionId)
  if (teaching) return courseQuote(state, state.player, SKILLS[teaching.faction.skillId], teaching)
}

export function factionActions(state: GameState, factionId: ID): Record<FactionAction, string | undefined> {
  const { faction, charter, member, unavailable } = factionAccess(state, factionId)
  if (unavailable || !faction || !charter) return { join: unavailable, leave: unavailable, work: unavailable, learn: unavailable }
  const lastWork = state.politics?.factionLastWork[factionId]
  const nextWorkDay = lastWork === undefined ? 0 : lastWork + faction.reputationRules.workCooldownDays
  const remaining = nextWorkDay - Math.floor(state.worldHour / DAY)
  const material = charter.supplies
  const cantWork = remaining > 0 ? `还需等待 ${remaining} 天。` : material && countItem(state, material.itemId) < material.count
    ? `需要交付 ${material.count} 件${ITEMS[material.itemId].name}。` : undefined
  return {
    join: member ? '你已加入这个组织。' : undefined,
    leave: member ? undefined : '你尚未加入。',
    work: !member ? '加入后可受托办事。' : cantWork,
    learn: factionLearningQuote(state, factionId)?.reason,
  }
}

export function runFactionAction(state: GameState, factionId: ID, action: FactionAction, advanceTime: AdvanceTime) {
  if (!['join', 'leave', 'work', 'learn'].includes(action)) return '请选择有效的组织行动。'
  if (action === 'learn') {
    const teaching = factionTeaching(state, factionId)
    if (!teaching) return '这处组织没有可教授的能力。'
    return attendCourse(state, state.player, SKILLS[teaching.faction.skillId], teaching, advanceTime)
  }
  ensurePoliticalIdentities(state)
  const blocker = factionActions(state, factionId)[action]
  if (blocker) return blocker
  const faction = state.politics!.factions[factionId]
  const identity = actorIdentity(state)
  if (!identity) return '旅人身份尚未建立。'
  if (action === 'join') {
    identity.memberships[factionId] = { rank: 'member', works: 0 }
    faction.memberIds.push(state.player.id)
    adjustFactionReputation(state, factionId, 0)
    log(state, 'FactionJoined', `你加入了${faction.name}。`, [factionId])
    return
  }
  if (action === 'leave') {
    delete identity.memberships[factionId]
    faction.memberIds = faction.memberIds.filter(id => id !== state.player.id)
    log(state, 'FactionLeft', `你离开了${faction.name}。`, [factionId])
    return
  }
  const charter = FACTION_CHARTERS[factionId]
  const { work, supplies } = charter
  const member = identity.memberships[factionId]
  if (supplies && !removeItem(state, supplies.itemId, supplies.count)) return '物资不足。'
  member.lastWorkDay = Math.floor(state.worldHour / DAY)
  state.politics!.factionLastWork[factionId] = member.lastWorkDay
  advanceTime(state, work.hours)
  if (state.ending || !state.player.alive) return
  member.works++
  state.gold += work.gold
  state.alignment = clamp(state.alignment + work.alignment, -100, 100)
  adjustOrderChaos(state, Math.sign(faction.orderChaos) * 4)
  adjustFactionReputation(state, factionId, 10)
  const town = state.politics!.towns[state.location.nodeId]
  town.security = clamp(town.security + work.security, 0, 100)
  town.unrest = clamp(town.unrest + work.unrest, 0, 100)
  log(state, 'FactionWork', `你替${faction.name}完成「${work.title}」，获得 ${work.gold} G。`, [factionId])
}

function dictionary(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => !['__proto__', 'constructor', 'prototype'].includes(key)))
}

const bounded = (value: number, low: number, high: number) => Number.isFinite(value) && value >= low && value <= high
const strings = (value: unknown): value is string[] => Array.isArray(value) && value.every(item => typeof item === 'string')
const unique = (value: string[]) => new Set(value).size === value.length
const count = (value: number) => Number.isSafeInteger(value) && value >= 0

function scores(values: Record<ID, number>, records: Record<ID, unknown>, low: number) {
  return dictionary(values) && Object.keys(values).length === Object.keys(records).length &&
    Object.keys(records).every(id => Object.hasOwn(values, id) && bounded(values[id], low, 100))
}

export function validatePolitics(state: GameState): boolean {
  const data = state.politics
  if (data === undefined) return true
  if (!dictionary(data) || data.version !== 1 ||
      ![data.cultures, data.countries, data.factions, data.towns, data.identities, data.cases,
        data.lastWanted, data.factionLastWork].every(dictionary) || !bounded(data.orderChaos, -100, 100)) return false

  const { cultures, countries, towns, identities, factions } = data
  const nodes = worldNodes(state)
  const townNodes = Object.values(nodes).filter(node => node.kind === 'town')
  if (Object.keys(towns).length !== townNodes.length || !townNodes.every(node => Object.hasOwn(towns, node.id))) return false
  if (!Object.keys(countries).length || !Object.keys(cultures).length || !Object.hasOwn(identities, state.player.id)) return false

  for (const [id, culture] of Object.entries(cultures)) {
    if (!culture || culture.id !== id || typeof culture.name !== 'string' || typeof culture.clothing !== 'string' ||
        ![culture.namingPool, culture.languages, culture.customs, culture.startingPerks].every(strings)) return false
  }
  for (const [id, country] of Object.entries(countries)) {
    if (!country || country.id !== id || typeof country.name !== 'string' || typeof country.government !== 'string' ||
        !strings(country.memberTownIds) || !unique(country.memberTownIds) || !country.memberTownIds.includes(country.capitalNodeId) ||
        !country.memberTownIds.every(townId => towns[townId]?.ownerCountryId === id) || !count(country.treasury) ||
        !dictionary(country.diplomacy) || !country.lawProfile ||
        !bounded(country.lawProfile.tradeTax, 0, 1) || !count(country.lawProfile.borderDuty) ||
        !strings(country.lawProfile.contrabandTags) || !['open','screened','closed'].includes(country.lawProfile.entryPolicy) ||
        typeof country.lawProfile.extradition !== 'boolean') return false
    for (const [otherId, relation] of Object.entries(country.diplomacy)) {
      if (otherId === id || !Object.hasOwn(countries, otherId) || !relation || !Object.hasOwn(PRESTIGE_VALUES, relation.status) ||
          !bounded(relation.attitude, -100, 100)) return false
      const reverse = countries[otherId]?.diplomacy?.[id]
      if (reverse?.status !== relation.status || reverse.attitude !== relation.attitude) return false
    }
  }
  for (const [id, townState] of Object.entries(towns)) {
    if (!townState || !Object.hasOwn(countries, townState.ownerCountryId) || !countries[townState.ownerCountryId].memberTownIds.includes(id) ||
        !dictionary(townState.marketModifiers) || !Object.values(townState.marketModifiers).every(Number.isFinite) ||
        !dictionary(townState.cultureMix) ||
        !Object.entries(townState.cultureMix).every(([culture, share]) => Object.hasOwn(cultures, culture) && bounded(share, 0, 100)) ||
        Math.abs(Object.values(townState.cultureMix).reduce((sum, share) => sum + share, 0) - 100) > .01 ||
        !count(townState.population) ||
        ![townState.security, townState.unrest, townState.prosperity, townState.garrisonStrength].every(value => bounded(value, 0, 100))) return false
  }
  for (const [id, faction] of Object.entries(factions)) {
    const rule = faction?.reputationRules
    if (!faction || faction.id !== id || !Object.hasOwn(FACTION_CHARTERS, id) || !SKILLS[faction.skillId] ||
        faction.skillId !== FACTION_CHARTERS[id].skillId || !rule ||
        !bounded(rule.rankAt, 0, 100) || !count(rule.learnFee) || rule.learnFee <= 0 || !count(rule.workCooldownDays) ||
        !bounded(faction.orderChaos, -100, 100) ||
        ![faction.name, faction.type, faction.description, faction.service].every(value => typeof value === 'string') ||
        !strings(faction.territoryIds) || !unique(faction.territoryIds) || !faction.territoryIds.every(townId => Object.hasOwn(towns, townId)) ||
        !strings(faction.memberIds) || !unique(faction.memberIds) || !faction.memberIds.every(memberId => Object.hasOwn(identities[memberId]?.memberships ?? {}, id))) return false
  }
  for (const [id, identity] of Object.entries(identities)) {
    if (!identity || (id !== state.player.id && !Object.hasOwn(state.npcs, id)) ||
        !Object.hasOwn(countries, identity.citizenshipId) || !Object.hasOwn(cultures, identity.cultureId) ||
        !dictionary(identity.memberships)) return false
    if (identity.residenceSince !== undefined && (!count(identity.residenceSince) || identity.residenceSince > state.worldHour ||
        !identity.residentCountryId || !Object.hasOwn(countries, identity.residentCountryId))) return false
    for (const [factionId, membership] of Object.entries(identity.memberships)) {
      if (!membership || !factions[factionId]?.memberIds.includes(id) || !['member','trusted'].includes(membership.rank) ||
          !count(membership.works) || (membership.lastWorkDay !== undefined &&
          (!count(membership.lastWorkDay) || membership.lastWorkDay > Math.floor(state.worldHour / DAY)))) return false
    }
  }
  if (!scores(data.countryReputation, countries, -100) || !scores(data.factionReputation, factions, -100) ||
      !scores(data.wanted, countries, 0)) return false
  if (!Object.entries(data.factionLastWork).every(([id, day]) => Object.hasOwn(factions, id) && typeof day === 'number' && count(day) &&
      day <= Math.floor(state.worldHour / DAY))) return false
  if (!Object.entries(data.lastWanted).every(([id, hour]) => Object.hasOwn(countries, id) && typeof hour === 'number' &&
      count(hour) && hour <= state.worldHour)) return false
  return Object.entries(data.cases).every(([id, crime]) => crime && crime.id === id &&
    (crime.actorId === state.player.id || Object.hasOwn(state.npcs, crime.actorId)) && Object.hasOwn(nodes, crime.nodeId) &&
    Object.hasOwn(countries, crime.countryId) && count(crime.hour) && crime.hour <= state.worldHour &&
    bounded(crime.severity, 0, 100) && typeof crime.discovered === 'boolean' && typeof crime.reason === 'string')
}
