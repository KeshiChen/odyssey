import { BALANCE, ORIGINS } from '../content/catalog'
import { worldNode } from '../world/access'
import { inheritPoliticalIdentity } from './politics'
import { activeQuest, derived, isNpcDetained, log, npcIsLocal } from '../core/shared'
import type { Actor, Descendant, Dynasty, DynastyArchive, GameState, ID, NPC, Region } from '../core/types'
import { observeNpc } from './npc-intelligence'
import { actorAge, initializeLifespans, LIFE_RULES, startNpcRoute } from './life'
import { settleCarriedRemains } from './party-estates'
import { refreshOffers } from './quests'

const DAY = BALANCE.time.hoursPerDay
const YEAR = DAY * BALANCE.time.daysPerYear

export const DYNASTY_RULES = {
  childrenPerHousehold: 3,
  goldShare: 0.5,
} as const

export function newDynasty(): Dynasty {
  return { generation: 1, lineageId: 'family-founder', startedHour: 0, historyStart: 0, children: [], archives: [] }
}

export function adulthoodHour(child: Descendant) {
  return child.birthHour + LIFE_RULES.courtship.adultAge * YEAR
}

export function currentChildren(state: GameState) {
  return state.dynasty.children.filter(child => child.parentId === state.dynasty.lineageId)
}

export function birthBlocker(state: GameState): string | undefined {
  if (state.ending || state.combat || state.guard || state.location.kind !== 'town') return '请在城镇的家中商量。'
  const bond = state.partner
  if (!bond) return '需要已建立的伴侣关系。'
  if (state.location.nodeId !== bond.nodeId || !state.houses[bond.nodeId]) return '请回到家庭共同居住的住宅。'
  const partner = state.npcs[bond.npcId]
  if (!partner || !npcIsLocal(state, partner)) return '伴侣不在家中，请等对方回来。'
  const adultAge = LIFE_RULES.courtship.adultAge
  if (!state.player.alive || actorAge(state, state.player) < adultAge || actorAge(state, partner) < adultAge) return '需要两位成年家长。'
  if (partner.affinity < LIFE_RULES.courtship.marriageAffinity) return `伴侣好感需达到 ${LIFE_RULES.courtship.marriageAffinity}。`
  if (Math.abs(partner.alignment - state.alignment) > LIFE_RULES.family.valuesConflict) return '伴侣觉得彼此价值观有分歧，希望暂缓迎接子女。'
  if (currentChildren(state).length >= DYNASTY_RULES.childrenPerHousehold) return `本代家庭最多照顾 ${DYNASTY_RULES.childrenPerHousehold} 位子女。`
}

export function addChild(state: GameState, name: string, origin: ID): string | undefined {
  const blocker = birthBlocker(state)
  if (blocker) return blocker
  const trimmed = typeof name === 'string' ? name.trim() : ''
  if (!trimmed || [...trimmed].length > 20 || !ORIGINS[origin]) return '请输入 1–20 字的姓名，并选择有效的出身。'

  const bond = state.partner!
  const child: Descendant = {
    id: `family-child-${state.dynasty.children.length + 1}`,
    name: trimmed,
    origin,
    birthHour: state.worldHour,
    parentId: state.dynasty.lineageId,
    coParentId: bond.npcId,
    homeNodeId: bond.nodeId,
  }
  observeNpc(state, bond.npcId)
  state.dynasty.children.push(child)
  log(state, 'ChildWelcomed', `你与${state.npcs[bond.npcId].name}在${worldNode(state, bond.nodeId).name}迎接了孩子${trimmed}。`, [child.id, bond.npcId])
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

function newActor(child: Descendant): Actor {
  const origin = ORIGINS[child.origin]
  const actor: Actor = {
    id: child.id, name: child.name, birthHour: child.birthHour, origin: origin.id, gender: '未说明', appearance: '旅人',
    stats: { ...origin.stats }, hp: 0, mp: 0, fatigue: 0, lifetimeXP: 0, potential: 0, stealthLevel: 0,
    equipment: { mainHand: origin.weapon, body: BALANCE.start.armor }, spells: [...origin.spells], skills: [], alive: true,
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
    dialogue: recruitable ? '我在家中听了许多旧日旅途的故事，想去看看故事发生的地方。' : '如今我把路上的事都留给了家里的纪事簿。',
    memory: [], relationships: {},
  }
}

export function advanceDescendants(state: GameState) {
  let appeared = false
  for (const child of state.dynasty.children) {
    if (state.dynasty.lineageId === child.id || state.npcs[child.id] || adulthoodHour(child) > state.worldHour) continue
    state.npcs[child.id] = memberNPC(newActor(child), child.homeNodeId, '家族成员', true)
    log(state, 'ChildAdult', `${child.name}已经成年，从${worldNode(state, child.homeNodeId).name}开始自己的生活。`, [child.id]).locationId = child.homeNodeId
    appeared = true
  }
  if (appeared) initializeLifespans(state)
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
  state.knownNpcIds = []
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
  state.inventory = { potion: BALANCE.start.potion }
  state.gold = archived.inheritedGold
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
  const former = memberNPC({ ...archived.actor, id: archived.lineageId }, oldHouse, '家族长辈', false)
  former.alignment = state.alignment
  state.npcs[former.id] = former

  const existing = state.npcs[child.id]
  const heir = newActor(child)
  heir.lifespanHour = existing?.lifespanHour
  clearPriorJourney(state, archived)
  state.npcs[child.id] = memberNPC(heir, child.homeNodeId, '家族成员', true)
  initializeLifespans(state)
  heir.lifespanHour = state.npcs[child.id].lifespanHour
  delete state.npcs[child.id]
  // The heir is no longer a resident. Other warrants and unpaid family rewards stay with the world.
  if (state.bounties) delete state.bounties[child.id]
  state.player = { ...heir, id: 'player' }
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
