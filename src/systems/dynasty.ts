import { BALANCE, ITEMS, ORIGINS } from '../content/catalog'
import { worldNode } from '../world/access'
import { ensurePoliticalIdentities, inheritPoliticalIdentity } from './politics'
import { activeQuest, derived, isNpcDetained, log } from '../core/shared'
import type { Actor, Descendant, Dynasty, DynastyArchive, GameState, ID, NPC, Region } from '../core/types'
import { knownNpcIds } from './npc-intelligence'
import { adulthoodHour, childGender, currentChildren, FAMILY, growChild, prepareLegacyChild, welcomeChildren } from './childhood'
import { initializeLifespans, startNpcRoute } from './life'
import { settleCarriedRemains } from './party-estates'
import { refreshOffers } from './quests'

export { adulthoodHour, currentChildren } from './childhood'

const DAY = BALANCE.time.hoursPerDay
const YEAR = DAY * BALANCE.time.daysPerYear

export const DYNASTY_RULES = {
  childrenPerHousehold: FAMILY.childrenPerHousehold,
  goldShare: 0.5,
} as const

export function newDynasty(): Dynasty {
  return { generation: 1, lineageId: 'family-founder', startedHour: 0, historyStart: 0, children: [], archives: [] }
}

function ascendants(state: GameState, id: ID) {
  const visited = new Set<ID>()
  const unvisited = [id]
  while (unvisited.length) {
    const current = unvisited.pop()!
    if (visited.has(current)) continue
    visited.add(current)
    const child = state.dynasty.children.find(member => member.id === current)
    if (child) unvisited.push(child.parentId, child.coParentId)
  }
  return visited
}

export function isCloseRelative(state: GameState, npcId: ID): boolean {
  const family = ascendants(state, state.dynasty.lineageId)
  return [...ascendants(state, npcId)].some(id => family.has(id))
}

function newActor(state: GameState, child: Descendant): Actor {
  const profile = child.upbringing
  const origin = ORIGINS[child.origin]
  const actor: Actor = {
    id: child.id, name: child.name, birthHour: child.birthHour, origin: origin.id, gender: profile?.gender ?? childGender(state, child.id), appearance: '旅人',
    traits: structuredClone(profile?.traits ?? []), stats: { ...(profile?.stats ?? origin.stats) }, hp: 0, mp: 0, fatigue: 0, lifetimeXP: 0, potential: 0, stealthLevel: profile?.stealthLevel ?? 0, trapTraining: profile?.trapTraining,
    equipment: { mainHand: origin.weapon, body: BALANCE.start.armor }, spells: [...(profile?.spells ?? origin.spells)], skills: [...(profile?.skills ?? [])], alive: true,
  }
  const max = derived(actor)
  actor.hp = max.maxHP
  actor.mp = max.maxMP
  actor.sp = max.maxSP
  return actor
}

function memberNPC(actor: Actor, home: ID, role: string, recruitable: boolean): NPC {
  return {
    ...structuredClone(actor), homeNodeId: home, nodeId: home, role, recruitable, status: actor.alive ? 'alive' : 'dead',
    personality: ['重情', '谨慎'], alignment: 0, affinity: 0, gold: 0, preferredItem: 'grain',
    dialogue: role !== '家族长辈' ? '我在家中听了许多旧日旅途的故事，想去看看故事发生的地方。' : '如今我把路上的事都留给了家里的纪事簿。',
    memory: [], relationships: {},
  }
}

function adultResident(state: GameState, child: Descendant): NPC {
  return {
    ...memberNPC(newActor(state, child), child.homeNodeId, '家族成员', true),
    inventory: { potion: BALANCE.start.potion },
  }
}

export function advanceDescendants(state: GameState) {
  welcomeChildren(state)
  let appeared = false
  for (const child of state.dynasty.children) {
    if (state.dynasty.lineageId === child.id || state.npcs[child.id]) continue
    growChild(state, child)
    if (adulthoodHour(child) > state.worldHour) continue
    state.npcs[child.id] = adultResident(state, child)
    log(state, 'ChildAdult', `${child.name}已经成年，从${worldNode(state, child.homeNodeId).name}开始自己的生活。`, [child.id]).locationId = child.homeNodeId
    appeared = true
  }
  if (appeared) {
    initializeLifespans(state)
    ensurePoliticalIdentities(state)
  }
}

export interface HeirOption {
  child: Descendant
  age: number
  startHour: number
  waitingHours: number
  gold: number
  reason?: string
}

export function heirOptions(state: GameState): HeirOption[] {
  return currentChildren(state).map(child => {
    const startHour = Math.max(state.worldHour, adulthoodHour(child))
    const pending = state.npcs[child.id]
    const reason = pending?.status === 'dead' ? '已离世' :
      pending && pending.lifespanHour !== undefined && pending.lifespanHour <= startHour ? '继承时已达寿终' :
      isNpcDetained(state, child.id) ? '仍被扣留，无法回家' : undefined
    return {
      child,
      age: Math.floor((state.worldHour - child.birthHour) / YEAR),
      startHour, waitingHours: startHour - state.worldHour,
      gold: Math.floor(state.gold * DYNASTY_RULES.goldShare),
      reason,
    }
  })
}

function archiveLife(state: GameState, gold: number) {
  const quests = Object.values(state.quests)
  const archived: DynastyArchive = {
    generation: state.dynasty.generation, lineageId: state.dynasty.lineageId,
    townFines: state.townFines,
    actor: structuredClone(state.player), ending: { ...state.ending! },
    historyStart: state.dynasty.historyStart, historyEnd: state.history.length,
    discovered: [...state.discovered], gold: state.gold, inheritedGold: gold,
    reported: quests.filter(quest => quest.status === 'reported').length,
    failed: quests.filter(quest => (quest.status === 'expired' || quest.status === 'abandoned') && quest.acceptedHour !== undefined).length,
  }
  state.dynasty.archives.push(archived)
  return archived
}

function clearPriorJourney(state: GameState, archived: DynastyArchive) {
  const contacts = new Set([...familyContacts(state, archived), ...state.partyIds])
  if (state.partner) contacts.add(state.partner.npcId)
  state.knownNpcIds = [...contacts]
  state.npcIntel = {}
  delete state.marketIntel
  delete state.itemIntel
  settleCarriedRemains(state)
  for (const id of state.partyIds) {
    const npc = state.npcs[id]
    if (npc.status !== 'party') continue
    npc.status = 'alive'
    npc.alive = true
    npc.hp = Math.max(npc.hp, 1)
    npc.nodeId = state.recentTown
  }
  // A rescue outside the next protagonist's itinerary can be resolved by another resident.
  const contracts = Object.values(state.quests)
  state.quests = {}
  for (const quest of contracts) {
    if (!activeQuest(quest) || quest.templateId !== 'rescue' || !quest.targetNpcId) continue
    const npc = state.npcs[quest.targetNpcId]
    if (npc?.alive && npc.status === 'alive' && npc.nodeId === quest.targetNodeId) {
      if (state.worldSimulation) {
        startNpcRoute(state, npc, npc.homeNodeId, 'travel', 'return_home')
        continue
      }
      npc.nodeId = npc.homeNodeId
      npc.activity = { kind: 'rest' }
      log(state, 'QuestAlternate', `${npc.name}后来由别的旅人护送回了${worldNode(state, npc.homeNodeId).name}。`, [npc.id, quest.id])
    }
  }
  for (const npc of Object.values(state.npcs)) {
    npc.affinity = 0
    npc.courtship = undefined
    npc.interactionDays = undefined
    npc.lastTalkDay = undefined
    npc.lastDialogue = undefined
    npc.lastGiftDay = undefined
  }

  state.partyIds = []
  state.settings.autoBattleIds = []
  state.partner = undefined
  state.questItems = {}
  state.debts = {}
  delete state.townFines
  state.lastCrime = {}
  state.lastWanted = {}
  state.alignment = 0
  state.underworldReputation = 0
  for (const region of Object.keys(state.regionalReputation) as Region[]) {
    state.wanted[region] = 0
    state.regionalReputation[region] = 0
  }
  state.travel = undefined
  state.combat = undefined
  state.guard = undefined
  state.travelRemainder = 0
}

// Only these identities are passed down. Purchased reports belong to the person who ordered them.
function familyContacts(state: GameState, archive: DynastyArchive) {
  const ids = new Set([archive.lineageId])
  for (const child of state.dynasty.children) if (child.parentId === archive.lineageId) ids.add(child.coParentId)
  for (const event of state.history.slice(archive.historyStart, archive.historyEnd)) {
    if (['CompanionJoined', 'CompanionLeft', 'Marriage'].includes(event.type)) ids.add(event.subjectIds[0])
  }
  return [...ids].filter(id => Object.hasOwn(state.npcs, id))
}

export function restoreFamily(state: GameState) {
  for (const child of state.dynasty.children) prepareLegacyChild(state, child)
  for (const archive of state.dynasty.archives) {
    const elder = state.npcs[archive.lineageId]
    if (elder?.alive && elder.role === '家族长辈' && !elder.recruitable) {
      elder.recruitable = true
      if (!elder.affinity) elder.affinity = BALANCE.party.recruitAffinity
    }
  }
  const previous = state.dynasty.archives.at(-1)
  if (previous) {
    const known = state.knownNpcIds ??= knownNpcIds(state)
    for (const id of familyContacts(state, previous)) if (!known.includes(id)) known.push(id)
  }
}

// Copy only actor data. A protagonist cannot carry a resident's status, route or second purse.
function succeedingActor(npc: NPC): Actor {
  const { name, birthHour, origin, gender, appearance, stats, hp, mp, sp, fatigue, lifetimeXP, potential,
    equipment, spells, skills, alive, lifespanHour, trapTraining, stealthLevel,
    traits, traitProgress, travelCostFraction, travelFatigueFraction } = npc
  return { id: 'player', name, birthHour, origin, gender, appearance, stats, hp: Math.max(1, hp), mp, sp, fatigue,
    lifetimeXP, potential, equipment, spells, skills, alive, lifespanHour, trapTraining, stealthLevel,
    traits, traitProgress, travelCostFraction, travelFatigueFraction }
}

function retainProperty(state: GameState, former: NPC, share: number) {
  former.gold = state.gold - share
  former.inventory = {}
  let space = BALANCE.economy.capacity
  for (const [id, count] of Object.entries(state.inventory)) {
    // Older protagonist bags could exceed current NPC capacity. Keep any excess in the family home.
    const carried = Math.min(count, space, ITEMS[id].stackLimit ?? space)
    if (carried) former.inventory[id] = carried
    space -= carried
    if (count > carried) {
      const storage = state.houses[former.homeNodeId]?.storage
      if (!storage) return '请先腾出背包空间再交接物品。'
      const total = (storage[id] ?? 0) + (count - carried)
      if (!Number.isSafeInteger(total)) return '家庭储藏已满，无法交接物品。'
      storage[id] = total
    }
  }
}

export function inherit(
  state: GameState,
  childId: ID,
  advanceTime: (state: GameState, hours: number, skipOfferRefresh?: boolean) => void,
): string | undefined {
  if (!state.ending) return '只有在本代旅途结束后才可选择继承人。'
  const option = heirOptions(state).find(choice => choice.child.id === childId)
  if (!option) return '请选择本代家庭的一位子女。'
  if (option.reason) return option.reason

  const { child, waitingHours, gold } = option
  const archived = archiveLife(state, gold)
  const oldHouse = state.partner?.nodeId ?? child.homeNodeId
  const former = memberNPC({ ...archived.actor, id: archived.lineageId }, oldHouse, '家族长辈', archived.actor.alive)
  former.alignment = state.alignment
  if (former.alive) {
    const error = retainProperty(state, former, gold)
    if (error) return error
  }
  state.npcs[former.id] = former

  growChild(state, child, option.startHour)
  const resident = state.npcs[child.id] ??= adultResident(state, child)
  if (!Number.isSafeInteger(resident.gold + gold)) return '继承后的金币超出上限。'
  initializeLifespans(state)
  clearPriorJourney(state, archived)
  if (former.alive) former.affinity = BALANCE.party.recruitAffinity
  state.inventory = resident.inventory ?? {}
  state.gold = gold + resident.gold
  state.player = succeedingActor(resident)
  delete state.npcs[child.id]
  state.knownNpcIds = state.knownNpcIds?.filter(id => id !== child.id)
  // The heir is no longer a resident. Other warrants and unpaid family rewards stay with the world.
  if (state.bounties) delete state.bounties[child.id]
  state.dynasty.generation += 1
  state.dynasty.lineageId = child.id
  state.ending = undefined
  state.location = { kind: 'town', nodeId: child.homeNodeId }
  state.recentTown = child.homeNodeId
  inheritPoliticalIdentity(state, former.id, child.id)
  if (!state.discovered.includes(child.homeNodeId)) state.discovered.push(child.homeNodeId)

  if (waitingHours > 0) advanceTime(state, waitingHours, true)
  refreshOffers(state)
  state.dynasty.startedHour = state.worldHour
  state.dynasty.historyStart = state.history.length
  log(state, 'Inherited', `${child.name}从${worldNode(state, child.homeNodeId).name}开始第 ${state.dynasty.generation} 代旅途，承接了家族住宅、储藏和 ${gold} G。`, [child.id, archived.lineageId])
}
