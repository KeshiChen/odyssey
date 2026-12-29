import { recordTraitEvent } from './trait-events'
import { BALANCE, ITEMS } from '../content/catalog'
import { worldEdge, worldNode, worldNodes, worldShortestPath } from '../world/access'
import { activeQuest, addItem, derived, log, npcIsLocal, npcQuestLocks, party, removeItem, STATS } from '../core/shared'
import { clampEquipmentResources } from '../core/party-property'
import { questGuests } from '../core/quest-guests'
import type { Actor, Command, GameState, ID, NPC, TravelPurpose } from '../core/types'
import { streamSeed } from '../world/generation-rng'
import { decideNpcAction, NPC_TRAVEL } from './npc-decisions'
import { advanceJourney, dynamicSchedules, embark, nearestShelter, npcRoutes, recordJourney } from './npc-routes'
import { advanceRoadIncident, nextRoadBoundary } from './road-incidents'
import { resolveBountyDeath } from './bounties'
import { knownNpcIds, observeNpc } from './npc-intelligence'
import { FAMILY } from './childhood'
import { isCloseRelative } from './dynasty'
import { recordFallenCompanion } from './party-estates'

const DAY = BALANCE.time.hoursPerDay
const YEAR = DAY * BALANCE.time.daysPerYear

export const LIFE_RULES = {
  lifespan: { minYears: 55, maxYears: 75 },
  aging: { firstDecline: 45, fasterDecline: 60, minimumStat: 1 },
  scheduleDays: 7,
  housingPrices: { village: 250, town: 500, city: 900 },
  divinationGold: 8,
  courtship: { adultAge: FAMILY.adultAge, interestAffinity: 35, marriageAffinity: 70, interactionDays: 10, refusalDays: 14 },
  family: { neglectDays: 60, declineEveryDays: 7, valuesConflict: 45, tenseAffinity: 50 },
} as const

export function actorAge(state: GameState, actor: Actor) {
  return Math.floor((state.worldHour - actor.birthHour) / YEAR)
}

function stableSample(seed: number, key: string) {
  let hash = (2166136261 ^ seed) >>> 0
  for (const character of key) {
    hash = Math.imul(hash ^ character.codePointAt(0)!, 16777619)
  }
  hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b)
  return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296
}

export function initializeLifespans(state: GameState) {
  const { minYears, maxYears } = LIFE_RULES.lifespan
  for (const actor of [state.player, ...Object.values(state.npcs)]) {
    if (actor.lifespanHour !== undefined) continue
    const seed = actor.id === state.player.id ? state.seed : state.world?.streamSeeds.residents ?? state.seed
    const lifeDays = Math.floor(stableSample(seed, `寿命/${actor.id}`) * (maxYears + 1 - minYears) * BALANCE.time.daysPerYear)
    actor.lifespanHour = Math.ceil((actor.birthHour + minYears * YEAR) / DAY) * DAY + lifeDays * DAY
  }
}

// Midnight is already a clock boundary. Other birthdays need an exact stop
// so later events in one long wait see the same stats as in shorter waits.
export function nextDeclineHour(state: GameState, actor: Actor) {
  if (!actor.alive || actor.birthHour % DAY === 0) return Infinity
  return actor.birthHour + Math.max(LIFE_RULES.aging.firstDecline, actorAge(state, actor) + 1) * YEAR
}

export function nextNpcBoundary(state: GameState): number | undefined {
  let next = Infinity
  for (const npc of Object.values(state.npcs)) {
    next = Math.min(next, nextDeclineHour(state, npc))
    const route = npc.activity
    if (npc.status !== 'travel' || !route) continue
    if (route.arrivalHour !== undefined && route.arrivalHour > state.worldHour) next = Math.min(next, route.arrivalHour)
    const boundary = nextRoadBoundary(route)
    if (boundary !== undefined && boundary > state.worldHour) next = Math.min(next, boundary)
  }
  return Number.isFinite(next) ? next : undefined
}

function arriveNpc(state: GameState, npc: NPC) {
  const route = npc.activity
  if (!route?.path || route.edgeIndex === undefined || route.arrivalHour === undefined || route.arrivalHour > state.worldHour) return
  if (dynamicSchedules(state)) return advanceJourney(state, npc)
  const nextIndex = route.edgeIndex + 1
  npc.nodeId = route.path[nextIndex]
  const nextEdge = worldEdge(state, npc.nodeId, route.path[nextIndex + 1])
  if (nextEdge) {
    route.edgeIndex = nextIndex
    route.arrivalHour += nextEdge.hours
    return
  }

  npc.status = 'alive'
  if (route.kind === 'quest') npc.gold += 5
  npc.activity = { kind: route.kind === 'quest' ? 'quest' : 'work' }
}

export function scheduleLocks(state: GameState) {
  const { reserved, detained } = npcQuestLocks(state)
  for (const quest of Object.values(state.quests)) {
    if (activeQuest(quest) || (quest.status === 'offered' && (quest.special || quest.chainId))) {
      reserved.add(quest.issuerId)
      if (quest.status === 'offered' && quest.targetNpcId) reserved.add(quest.targetNpcId)
    }
  }
  return { reserved, detained }
}

interface DailyPlan {
  routes: ReturnType<typeof npcRoutes>
  reserved: ReadonlySet<ID>
}

export function startNpcRoute(state: GameState, npc: NPC, destination: ID, kind: 'travel' | 'quest',
  purpose?: TravelPurpose, plan?: DailyPlan) {
  if (!npc.alive || npc.hp <= 0 || npc.status !== 'alive' || state.partyIds.includes(npc.id) ||
      state.eventFlags[`custody:${npc.id}`] || destination === npc.nodeId) return false
  if (dynamicSchedules(state)) {
    if ((plan?.reserved ?? scheduleLocks(state).reserved).has(npc.id)) return false
    const route = (plan?.routes ?? npcRoutes(state, npc)).get(destination)
    const intent = kind === 'quest' ? 'quest' : purpose ?? (destination === npc.homeNodeId ? 'return_home' : 'visit')
    return Boolean(route && embark(state, npc, route, intent))
  }
  const path = worldShortestPath(state, npc.nodeId, destination)?.path
  const first = path && worldEdge(state, path[0], path[1])
  if (!path || !first) return false
  npc.status = 'travel'
  npc.activity = { kind, path, edgeIndex: 0, arrivalHour: state.worldHour + first.hours }
  return true
}

function settleRest(actor: Actor) {
  const max = derived(actor)
  actor.hp = max.maxHP
  actor.mp = max.maxMP
  actor.sp = max.maxSP
  actor.fatigue = 0
  delete actor.travelFatigueFraction
  actor.alive = true
}

function decideDailySchedules(state: GameState, day: number, residents: NPC[]) {
  const { reserved, detained } = scheduleLocks(state)
  // Preserve a board issuer and a recruit wherever available. Resolve competition
  // for the last place by stable ID, independent of save object iteration order.
  const available = new Map<ID, { recruits: number; issuers: number }>()
  const due: NPC[] = []
  const seed = state.world?.streamSeeds.residents ?? state.seed
  for (const npc of residents) {
    if (npc.status !== 'alive' || !npc.alive || npc.hp <= 0 || state.partyIds.includes(npc.id) ||
        state.eventFlags[`custody:${npc.id}`] || detained.has(npc.id) || (npc.lifespanHour ?? Infinity) <= state.worldHour) continue
    if (npc.nodeId === npc.homeNodeId) {
      const count = available.get(npc.nodeId) ?? { recruits: 0, issuers: 0 }
      if (!npc.recruitable) count.issuers++
      else if (!reserved.has(npc.id)) count.recruits++
      available.set(npc.nodeId, count)
    }
    if ((npc.travelCooldownUntil ?? 0) <= state.worldHour &&
        streamSeed(seed, `schedule/${npc.id}`) % NPC_TRAVEL.intervalDays === day % NPC_TRAVEL.intervalDays) due.push(npc)
  }
  due.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  for (const npc of due) {
    const count = npc.nodeId === npc.homeNodeId ? available.get(npc.nodeId) : undefined
    const group = npc.recruitable ? 'recruits' : 'issuers'
    const returning = state.partner?.npcId === npc.id && state.partner.nodeId !== npc.nodeId
    if (reserved.has(npc.id)) continue
    const movable = !NPC_TRAVEL.stationaryIds.includes(npc.id) &&
      npc.role !== '家族长辈' && npc.role !== '镇务文书' && (!count || count[group] > 1 || returning)
    let paths: ReturnType<typeof npcRoutes> | undefined
    const routes = () => paths ??= (movable ? npcRoutes(state, npc) : new Map())
    // A rescued or legacy traveller cut off outside a town heads directly for
    // shelter on the next eligible day. No dungeon activities or instant moves.
    if (worldNode(state, npc.nodeId).kind === 'dungeon') {
      const exit = nearestShelter(state, npc, npcRoutes(state, npc))
      if (exit) embark(state, npc, exit, exit.path.at(-1) === npc.homeNodeId ? 'return_home' : 'avoid_danger')
      continue
    }
    const action = decideNpcAction(state, npc, routes)
    if (action.kind === 'travel' && movable) {
      const kind = action.purpose === 'quest' ? 'quest' : 'travel'
      if (startNpcRoute(state, npc, action.destinationId, kind, action.purpose, { routes: routes(), reserved })) {
        if (count) count[group]--
        continue
      }
    }
    npc.activity = { kind: action.kind === 'rest' ? 'rest' : 'work' }
    if (action.kind === 'rest') settleRest(npc)
  }
}

export function advanceNpcSchedules(state: GameState) {
  const day = Math.floor(state.worldHour / DAY)
  const residents = Object.values(state.npcs)
  if (dynamicSchedules(state)) {
    // Resolve simultaneous risks in stable identity order before crossing
    // into the next segment or considering new departures at midnight.
    const due = residents.filter(npc => npc.status === 'travel' && npc.activity &&
      nextRoadBoundary(npc.activity) === state.worldHour)
    due.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
    for (const npc of due) advanceRoadIncident(state, npc)
    for (const npc of residents) if (npc.status === 'travel') arriveNpc(state, npc)
    if (day > 0 && state.worldHour % DAY === 0) decideDailySchedules(state, day, residents)
    return
  }
  const weekly = day > 0 && state.worldHour % DAY === 0 && day % LIFE_RULES.scheduleDays === 0
  const towns = weekly ? Object.values(worldNodes(state)).filter(node => node.kind === 'town') : []
  const locks = weekly ? npcQuestLocks(state) : undefined
  for (const npc of residents) {
    if (npc.status === 'travel') {
      arriveNpc(state, npc)
      continue
    }
    if (!locks || npc.status !== 'alive' || !npc.alive || state.eventFlags[`custody:${npc.id}`] || locks.detained.has(npc.id)) continue
    if (npc.lifespanHour !== undefined && npc.lifespanHour <= state.worldHour) continue

    const home = state.partner?.npcId === npc.id ? state.partner.nodeId : undefined
    const canMove = npc.recruitable && npc.role !== '家族长辈' && !locks.reserved.has(npc.id)
    if (canMove && home && npc.nodeId !== home && startNpcRoute(state, npc, home, 'travel')) continue

    const decision = stableSample(state.seed, `日程/${npc.id}/${day}`)
    if (decision < 0.24 || npc.hp < derived(npc).maxHP / 2) {
      npc.activity = { kind: 'rest' }
      settleRest(npc)
      continue
    }

    if (canMove && !home && decision >= 0.62) {
      const choices = towns.filter(node => node.id !== npc.nodeId)
      const destination = choices[Math.floor(stableSample(state.seed, `路线/${npc.id}/${day}`) * choices.length)]
      if (destination && startNpcRoute(state, npc, destination.id, decision < 0.82 ? 'travel' : 'quest')) continue
    }
    npc.activity = { kind: 'work' }
  }
}

export function loseCompanion(state: GameState, npcId: ID, reason: string, killedByParty = false) {
  const npc = state.npcs[npcId]
  if (!npc || npc.status === 'dead') return
  const place = npc.status === 'party' ? state.location.nodeId : npc.nodeId
  const onRoad = npc.status === 'travel'
  if (onRoad && npc.activity?.purpose) recordJourney(state, npc, 'cancelled')
  const witnessed = npc.status === 'party' || questGuests(state).includes(npc) ||
    (npcIsLocal(state, npc) && knownNpcIds(state).includes(npc.id))
  recordFallenCompanion(state, npc)
  npc.status = 'dead'
  npc.nodeId = place
  npc.alive = false
  npc.hp = 0
  npc.activity = undefined
  state.partyIds = state.partyIds.filter(id => id !== npcId)
  state.settings.autoBattleIds = state.settings.autoBattleIds.filter(id => id !== npcId)
  const event = log(state, 'NpcDied', `${npc.name}${reason}。`, [npc.id])
  event.locationId = place
  if (onRoad) Object.assign(event, { onRoad: true })
  resolveBountyDeath(state, npc.id, killedByParty)
  if (witnessed) observeNpc(state, npc.id)
  npc.memory.push(event.id)
  if (state.partner?.npcId === npcId) {
    state.partner = undefined
    log(state, 'Widowed', `你在旅途中失去了伴侣${npc.name}。`, [npc.id]).locationId = place
  }
}

function reduceWithAge(state: GameState, actor: Actor) {
  const lived = state.worldHour - actor.birthHour
  const { firstDecline, fasterDecline, minimumStat } = LIFE_RULES.aging
  if (lived < firstDecline * YEAR || lived % YEAR !== 0) return

  const age = actorAge(state, actor)
  const decrease = age >= fasterDecline ? 2 : 1
  for (const stat of STATS) actor.stats[stat] = Math.max(minimumStat, actor.stats[stat] - decrease)
  clampEquipmentResources(actor)
  if (actor.id === state.player.id || state.partyIds.includes(actor.id)) {
    log(state, 'Aged', `${actor.name}年满 ${age} 岁，四项基础属性各下降 ${decrease} 点，最低为 ${minimumStat}。`, [actor.id])
  }
}

export function registerInteraction(state: GameState, npcId: ID, day = Math.floor(state.worldHour / DAY)) {
  const npc = state.npcs[npcId]
  if (!npc || !npc.alive) return
  observeNpc(state, npcId)
  const dates = npc.interactionDays ??= []
  if (dates.length < LIFE_RULES.courtship.interactionDays && !dates.includes(day)) dates.push(day)
  if (state.partner?.npcId === npcId) {
    const { neglectDays, tenseAffinity, valuesConflict } = LIFE_RULES.family
    if (day - state.partner.lastContactDay >= neglectDays) {
      const tense = npc.affinity < tenseAffinity || Math.abs(npc.alignment - state.alignment) >= valuesConflict
      const event = tense
        ? log(state, 'FamilyDisagreement', `久别重逢，你与${npc.name}谈起分别期间的不满。`, [npcId])
        : log(state, 'FamilyReunited', `你与${npc.name}久别后重逢，聊起了各自的近况。`, [npcId])
      npc.memory.push(event.id)
    }
    state.partner.lastContactDay = day
    state.partner.neglectedAtDay = undefined
  }
}

export function advanceAging(state: GameState, onDeath: (id: ID) => void, onOldAge: () => void) {
  if (state.ending) return
  const midnight = state.worldHour % DAY === 0
  for (const npc of Object.values(state.npcs)) {
    if (!npc.alive || npc.status === 'dead') continue
    if (midnight && npc.lifespanHour !== undefined && state.worldHour >= npc.lifespanHour) {
      loseCompanion(state, npc.id, '走完了自然的一生')
      onDeath(npc.id)
    } else {
      reduceWithAge(state, npc)
    }
  }
  if (state.player.alive) reduceWithAge(state, state.player)
  if (!midnight) return

  const pending = state.partner
  const day = Math.floor(state.worldHour / DAY)
  if (pending && day - pending.lastContactDay >= LIFE_RULES.family.neglectDays &&
      (pending.neglectedAtDay === undefined || day - pending.neglectedAtDay >= LIFE_RULES.family.declineEveryDays)) {
    pending.neglectedAtDay = day
    const npc = state.npcs[pending.npcId]
    if (npc && npc.affinity > -100) {
      npc.affinity -= 1
      npc.memory.push(log(state, 'RelationshipChanged', `${npc.name}的好感 −1（许久未见）。`, [npc.id]).id)
    }
  }

  if (state.player.alive && state.player.lifespanHour !== undefined && state.worldHour >= state.player.lifespanHour) onOldAge()
}

export function housePrice(state: GameState) {
  const node = worldNode(state, state.location.nodeId)
  return state.location.kind === 'town' && node.housingTier && node.facilities.includes('housing')
    ? LIFE_RULES.housingPrices[node.housingTier]
    : undefined
}

function localAdult(state: GameState, npcId: ID) {
  const npc = state.npcs[npcId]
  return npc && npcIsLocal(state, npc) && actorAge(state, npc) >= LIFE_RULES.courtship.adultAge
}

export function courtshipBlocker(state: GameState, npcId: ID, proposing: boolean): string | undefined {
  const npc = state.npcs[npcId]
  const rules = LIFE_RULES.courtship
  if (isCloseRelative(state, npcId)) return '这位居民是你的家人。'
  if (!housePrice(state)) return '请到有住宅的城镇。'
  if (state.partner) return '你已经有一位伴侣。'
  if (actorAge(state, state.player) < rules.adultAge || !localAdult(state, npcId)) return '需要两位成年旅人当面交谈。'
  if ((npc.courtship?.nextProposalHour ?? 0) > state.worldHour) return '对方想再考虑一段时间。'
  if (!proposing) {
    if (npc.courtship?.interested) return '对方已经回应了你的心意。'
    if (npc.affinity < rules.interestAffinity) return `好感需达到 ${rules.interestAffinity}。`
    return
  }
  if (!npc.courtship?.interested) return '需要先确认双方心意。'
  if (npc.affinity < rules.marriageAffinity) return `好感需达到 ${rules.marriageAffinity}。`
  if ((npc.interactionDays?.length ?? 0) < rules.interactionDays) return `需要在 ${rules.interactionDays} 个不同日期互动。`
  if (!Object.keys(state.houses).length) return '先购置一处住宅。'
}

export function separationBlocker(state: GameState): string | undefined {
  if (!housePrice(state)) return '请到有住宅的城镇。'
  if (!state.partner) return '目前没有伴侣。'
  if (!localAdult(state, state.partner.npcId)) return '与伴侣见面后才能商量分离。'
}

function willingness(state: GameState, npc: NPC) {
  const valueDistance = Math.abs(npc.alignment - state.alignment)
  const preference = 12 * (stableSample(state.seed, `心意/${npc.id}`) - 0.5)
  const temperament = (npc.personality.includes('重情') ? 6 : 0) - (npc.personality.includes('谨慎') ? 4 : 0)
  return npc.affinity + temperament + preference - Math.max(0, valueDistance - 12) * 0.8
}

function respondToCourtship(state: GameState, npcId: ID, proposing: boolean) {
  const npc = state.npcs[npcId]
  registerInteraction(state, npcId)
  if (willingness(state, npc) < (proposing ? 64 : 29)) {
    npc.courtship = { interested: npc.courtship?.interested ?? false, nextProposalHour: state.worldHour + LIFE_RULES.courtship.refusalDays * DAY }
    const text = proposing ? '希望再相处一段时间，婉拒了结为伴侣的提议。' : '还没有同样的想法，婉拒了你的心意。'
    npc.memory.push(log(state, 'CourtshipRefused', `${npc.name}${text}`, [npcId]).id)
    return
  }

  npc.courtship = { interested: true }
  if (proposing) {
    const current = state.location.nodeId
    const home = state.houses[current] ? current : Object.keys(state.houses)[0]
    state.partner = { npcId, sinceHour: state.worldHour, nodeId: home, lastContactDay: Math.floor(state.worldHour / DAY) }
    const event = log(state, 'Marriage', `你与${npc.name}结为伴侣，约定在${worldNode(state, home).name}安家。`, [npcId, home])
    npc.memory.push(event.id)
  } else {
    npc.memory.push(log(state, 'CourtshipAccepted', `${npc.name}也愿意与你走得更近。`, [npcId]).id)
  }
}

function storeItem(state: GameState, itemId: ID, quantity: number, depositing: boolean) {
  const house = state.houses[state.location.nodeId]
  if (!house) return '请到自己在当地的住宅使用储藏。'
  const item = ITEMS[itemId]
  if (!item || item.type === 'quest' || !Number.isSafeInteger(quantity) || quantity <= 0) return '请选择可储藏物品与有效数量。'
  const stored = house.storage[itemId] ?? 0

  if (depositing) {
    if (!Number.isSafeInteger(stored + quantity)) return '储藏数量超出范围。'
    if (!removeItem(state, itemId, quantity)) return '背包内的物品不足。'
    house.storage[itemId] = stored + quantity
  } else {
    if (stored < quantity) return '储藏内的物品不足。'
    if (!addItem(state, itemId, quantity, true)) return '背包容量或该物品的携带上限不足。'
    if (stored === quantity) delete house.storage[itemId]
    else house.storage[itemId] = stored - quantity
  }
  log(state, depositing ? 'HouseDeposited' : 'HouseWithdrew', `在住宅${depositing ? '存入' : '取出'}了 ${quantity} 件${item.name}。`, [itemId])
}

function divine(state: GameState) {
  if (state.location.kind !== 'town' || !worldNode(state, state.location.nodeId).facilities.includes('temple')) return '请到灵体神殿占卜。'
  if (state.gold < LIFE_RULES.divinationGold) return `占卜需要 ${LIFE_RULES.divinationGold} G。`
  const years = Math.floor(((state.player.lifespanHour ?? state.worldHour) - state.worldHour) / YEAR)
  const message = years < 3 ? '河流已接近入海的位置。请珍惜眼前的岁月。'
    : years < 10 ? '旅途仍延续着，长路的尽头已依稀可见。'
    : '还有几轮长季可以走过。卜辞未能看见更远的终点。'
  state.gold -= LIFE_RULES.divinationGold
  log(state, 'Divination', `神殿的占卜师说：「${message}」`, [state.player.id])
}

export function houseCommand(state: GameState, command: Command, advanceTime: (state: GameState, hours: number) => void): string | undefined {
  if (state.ending || state.combat || state.guard || state.location.kind !== 'town') return '请在安全的城镇处理生活事务。'
  const place = state.location.nodeId
  switch (command.type) {
    case 'BUY_HOUSE': {
      const price = housePrice(state)
      if (!price) return '这座城镇没有可置办的住宅。'
      if (state.houses[place]) return '你在这里已有住宅。'
      if (state.gold < price) return `购买此处住宅需要 ${price} G。`
      state.gold -= price
      state.houses[place] = { purchasedHour: state.worldHour, storage: {} }
      log(state, 'HouseBought', `你在${worldNode(state, place).name}置办了一处住宅。`, [place])
      return
    }
    case 'REST_HOUSE':
      if (!state.houses[place]) return '请到自己在当地的住宅休息。'
      advanceTime(state, BALANCE.time.rest)
      if (state.ending) return
      for (const actor of [...party(state), ...questGuests(state)]) settleRest(actor)
      for (const member of party(state)) recordTraitEvent(state, member, 'recovery')
      if (state.partner?.nodeId === place && localAdult(state, state.partner.npcId)) registerInteraction(state, state.partner.npcId)
      log(state, 'HouseRested', `你和旅伴在${worldNode(state, place).name}的住宅里休息了一天。`)
      return
    case 'DEPOSIT':
    case 'WITHDRAW':
      return storeItem(state, command.itemId, command.quantity, command.type === 'DEPOSIT')
    case 'COURT':
    case 'PROPOSE': {
      const proposing = command.type === 'PROPOSE'
      const blocker = courtshipBlocker(state, command.npcId, proposing)
      if (blocker) return blocker
      respondToCourtship(state, command.npcId, proposing)
      advanceTime(state, BALANCE.time.talk)
      return
    }
    case 'SEPARATE': {
      const blocker = separationBlocker(state)
      if (blocker) return blocker
      const npc = state.npcs[state.partner!.npcId]
      observeNpc(state, npc.id)
      state.partner = undefined
      npc.courtship = { interested: false, nextProposalHour: state.worldHour + LIFE_RULES.courtship.refusalDays * DAY }
      npc.memory.push(log(state, 'Separated', `你与${npc.name}商定分开，各自继续生活。`, [npc.id]).id)
      advanceTime(state, BALANCE.time.talk)
      return
    }
    case 'DIVINE':
      return divine(state)
    default:
      return '当前没有这项生活行动。'
  }
}
