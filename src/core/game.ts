import { recordTraitEvent } from '../systems/trait-events'
import { recordJourney } from '../systems/npc-routes'
import { replaceVacancies } from '../systems/population'
import { isRoadContact, resolveMeeting } from '../systems/road-encounters'
import { finishIntervention, intervene } from '../systems/road-intervention'
import { purchaseMarketIntel } from '../systems/market-intelligence'
import { isSearchableItem, purchaseItemIntel } from '../systems/item-intelligence'
import { actOnNpc, syncAssaultTarget } from '../systems/npc-interactions'
import { observeNpc, purchaseNpcIntel } from '../systems/npc-intelligence'
import { conversationLine } from '../systems/npc-dialogue'
import { BALANCE, ENEMIES, ITEMS, ORIGINS, REGIONS, SKILLS, SPELLS } from '../content/catalog'
import { actCombat, fightGuards, recordBattleExperience, setCombatAutoBattle, tickCombat } from '../systems/combat'
import { disarmTrap, enterDungeon, interactDungeon, isDungeonBoss, moveDungeon, observeDungeon, resolveDungeonCombat } from '../systems/dungeon'
import { dungeonEnemyProfile } from '../systems/dungeon-depth'
import { guideChild, spouseConversation } from '../systems/childhood'
import { inherit, newDynasty } from '../systems/dynasty'
import { abstractCrime, adjustAlignment, adjustReputation, canUseBlackMarket, changeWanted, clearWanted, payFine, wantedAt } from '../systems/law'
import { houseCommand, initializeLifespans, loseCompanion, registerInteraction } from '../systems/life'
import { buryFallenCompanion, carryFallenCompanion, recoverFallenEstate } from '../systems/party-estates'
import { awardLoot, bonusLootChance, goldShareText, lootAwardText, shareGold } from '../systems/party-rewards'
import { recruitmentCost } from '../systems/recruitment'
import { countryAt, ensurePoliticalIdentities, initializePolitics, runFactionAction } from '../systems/politics'
import { claimCaptureLoot, takeCaptureAssets } from '../systems/quest-capture'
import { claimBounty, initializeBounties } from '../systems/bounties'
import {
  abandonQuest, acceptQuest, actQuestObjective, markRescuesAtExit, declineChain, declineNightWatcher, deliverQuest,
  markHuntWins, onNpcDeath, onNpcInteraction, questReservesNpc, queryIntel, refreshOffers, reportQuest, resolveQuestBattle,
} from '../systems/quests'
import { chooseStory, getLifeRumor, resolveStoryBattle } from '../systems/stories'
import { afterEscortBattle, afterFine, afterTravelBattle, continueTravel, peaceTravel, retreatTravel, settleTownFine, startTravel } from '../systems/travel'
import { facilityUnavailable, initializeWorldSimulation, recordTownTrade, relieveTown } from '../systems/world-events'
import {
  actorById, addItem, clamp, countItem, changeAffinity, derived, durationText, grantXP, initializeActorArsenal, isSafeLocation, itemStock,
  log, npcIsLocal, party, random, removeItem, restCost, STATS, STAT_NAME, town, trapTrainingQuote,
} from './shared'
import { actOnMerchant, finishMerchantRaid } from '../systems/merchant-crime'
import { executePrivateTrade } from '../systems/private-trade'
import marketRules from '../content/commodity-market.json'
import { dynamicMarkets, isCommodity, itemPrice, marketTraders, marketTransactionTax } from './economy'
import { endLife } from './ending'
import { changeEquipment, fieldItemError, fieldItemGains, itemSlot } from './equipment'
import { addPersonalItem, personalGold, personalItemError, removePersonalItem, setPersonalGold, transferPartyProperty } from './party-property'
import { questGuests } from './quest-guests'
import { skillLearningError, skillPotential } from './skill-learning'
import { advanceTime, refillMarkets } from './time'
import { trainingPlan } from './training'
import { stealthTrainingQuote } from '../systems/stealth'
import { generateResident } from '../systems/resident-generation'
import { worldNode, worldResidents } from '../world/access'
import { generateWorld } from '../world/generation'
import { streamSeed } from '../world/generation-rng'
import { DEFAULT_INITIAL_CHAOS, validInitialChaos } from '../world/initial-chaos'
import type { WorldSize } from '../world/world-types'
import type { Actor, Command, Facility, GameState, HistoryEvent, ID, Region } from './types'

export { advanceTime }

export interface CreateOptions {
  name: string; origin: ID; gender?: string; appearance?: string; seed?: number; permadeath?: boolean
  worldMode?: 'classic' | 'random'; worldSize?: WorldSize; worldSeed?: number; dynamicWorld?: boolean; initialChaos?: number
}

function makeActor(id: ID, name: string, originId: ID, gender: string, appearance: string, age: number): Actor {
  const origin = ORIGINS[originId]
  const actor: Actor = {
    id, name, origin: origin.id, traits: [], gender, appearance, birthHour: -age * 8640, stats: { ...origin.stats },
    hp: 0, mp: 0, fatigue: 0, lifetimeXP: 0, potential: 0, alive: true,
    equipment: { mainHand: origin.weapon, body: BALANCE.start.armor }, spells: [...origin.spells],
  }
  initializeActorArsenal(actor)
  const max = derived(actor)
  actor.hp = max.maxHP
  actor.mp = max.maxMP
  return actor
}

export function newGame(options: CreateOptions): GameState {
  const name = options.name.trim()
  if (!name || [...name].length > 20 || !ORIGINS[options.origin]) throw new Error('请输入 1–20 字的姓名并选择有效出身。')
  if (options.worldSeed !== undefined && (!Number.isInteger(options.worldSeed) || options.worldSeed < 0 || options.worldSeed > 0xffffffff)) {
    throw new Error('世界种子须为 0 到 4294967295 之间的整数。')
  }
  const useChaos = options.worldMode === 'random' && options.dynamicWorld !== false
  const { initialChaos = DEFAULT_INITIAL_CHAOS } = options
  if (useChaos && !validInitialChaos(initialChaos)) throw new Error('世界初始混乱度须为 0 到 100 之间的整数。')
  const seed = (options.seed ?? options.worldSeed ?? crypto.getRandomValues(new Uint32Array(1))[0]) >>> 0 || 0x91e10da5
  const world = options.worldMode === 'random' ? generateWorld(options.worldSeed ?? seed, options.worldSize ?? 'standard', useChaos) : undefined
  const { gold, age, potion } = BALANCE.start
  const nodeId = world?.startNodeId ?? BALANCE.start.nodeId
  const regional = () => Object.fromEntries(Object.keys(REGIONS).map(region => [region, 0])) as Record<Region, number>
  const state: GameState = {
    schemaVersion: BALANCE.schemaVersion as GameState['schemaVersion'], seed, rngState: seed, worldHour: 0, gold,
    player: makeActor('player', name, options.origin, options.gender ?? '未说明', options.appearance ?? '旅人', age),
    npcs: {}, partyIds: [], inventory: { potion }, questItems: {}, alignment: 0,
    regionalReputation: regional(), wanted: regional(), debts: {},
    underworldReputation: 0, quests: {}, nextQuestId: 1, dungeonState: {}, marketState: {},
    location: { kind: 'town', nodeId }, eventFlags: { departure: true }, history: [],
    discovered: [nodeId], travelRemainder: 0, recentTown: nodeId, lastCrime: {}, lastWanted: {},
    houses: {}, settings: { permadeath: options.permadeath ?? false, autoBattleIds: [], expandedArsenal: true },
    dynasty: newDynasty(),
  }
  if (world) state.world = useChaos ? { ...world, initialChaos } : world
  else if (options.worldMode === 'random') state.settings.worldFallback = true
  seedResidents(state)
  initializeLifespans(state)
  if (options.dynamicWorld !== undefined || options.worldMode !== undefined) {
    state.settings.dynamicWorld = options.dynamicWorld ?? true
  }
  if (state.settings.dynamicWorld) {
    initializePolitics(state)
    initializeWorldSimulation(state)
  }
  refillMarkets(state)
  initializeBounties(state)
  refreshOffers(state)
  // Borders and stock change how many offers can be drawn. Start the adventure
  // on its own stream so these extra draws cannot reroll the player's first action.
  if (state.world?.initialChaos !== undefined) state.rngState = streamSeed(seed, 'adventure') || 0x91e10da5
  log(state, 'LifeBegan', `${name}十八岁，在${worldNode(state, nodeId).name}开始了旅途。`, ['player'])
  if (state.settings.worldFallback) log(state, 'WorldGenerationFallback', '此种子的随机地图未通过通行和起点验证，旅途将在经典地图开始。')
  log(state, 'Rumor', world ? `启程 · 酒馆掌柜准备了一封送往${worldNode(state, world.starterDelivery.targetNodeId).name}的信。沿途的商路适合第一次出门。` :
    '启程 · 失踪多年的导师留下一枚磨钝的铜纽扣；村里有人说，最后一次见到他是在北方。')
  return state
}

function seedResidents(state: GameState) {
  for (const template of Object.values(worldResidents(state))) {
    // Preserve the classic adventure/quest RNG position formerly used by age and gold.
    if (!state.world) {
      random(state)
      random(state)
    }
    if (!state.npcs[template.id]) state.npcs[template.id] = generateResident(state, template)
  }
}

export function initializeLegacyWorld(state: GameState) {
  const rng = state.rngState
  state.rngState = state.seed
  seedResidents(state)
  initializeLifespans(state)
  state.rngState = rng
  refillMarkets(state, false)
}

function requireFacility(state: GameState, facility: Facility) {
  if (state.location.kind !== 'town') return '需要先抵达城镇。'
  if (!town(state).facilities.includes(facility)) return '这座城镇没有这个设施。'
  if (facility === 'blackmarket' && !canUseBlackMarket(state)) return '黑市入口还没有向你开放。'
  return facilityUnavailable(state, state.location.nodeId, facility)
}

function marketTrade(state: GameState, command: Extract<Command, { type: 'BUY_ITEM' | 'BUY_AND_EQUIP' | 'SELL_ITEM' }>) {
  const { itemId, market, type, actorId = state.player.id } = command
  const error = requireFacility(state, market ?? 'shop')
  if (error) return error
  const trader = marketTraders(state).find(actor => actor.id === actorId)
  if (!trader) return '请选择仍能行动的正式队员。'
  const gold = personalGold(state, actorId)
  const item = ITEMS[itemId]
  if (!item || item.type === 'quest' || item.sellable === false) return '这件物品不能交易。'
  const direction = type === 'SELL_ITEM' ? 'sell' : 'buy'
  if (direction === 'buy' && state.settings.expandedArsenal === false && item.rarity) return '请先在设置中启用扩展战斗。'
  const stockId = market ?? state.location.nodeId
  const stock = state.marketState[stockId]
  const price = itemPrice(state, itemId, direction, state.location.nodeId, market, trader)
  const tax = marketTransactionTax(state, itemId, direction, state.location.nodeId, market, trader)
  const country = countryAt(state, state.location.nodeId)
  const commercial = !market && dynamicMarkets(state) && isCommodity(state, itemId)
  if (!stock || !Number.isSafeInteger(price) || price <= 0 || !Number.isSafeInteger(gold) ||
      (tax && country && !Number.isSafeInteger(country.treasury + tax))) return '无法结算交易金额。'
  if (direction === 'buy') {
    if (!stock || itemStock(state, itemId, stockId) <= 0) return '这件物品已经缺货。'
    if (gold < price) return '金币不足。'
    if (type === 'BUY_AND_EQUIP') {
      const slot = itemSlot(item)
      if (!slot) return '这件物品无法装备。'
      const reason = changeEquipment(state, trader, slot, item, 'shop')
      if (reason) return reason
    } else if (!addPersonalItem(state, actorId, itemId)) return '背包已满或达到该物品的携带上限。'
    if (!setPersonalGold(state, actorId, gold - price)) return '无法结算交易金额。'
    stock[itemId]--
    log(state, 'ItemBought', `${trader.name}购入${item.name}，花费 ${price} G。`, [itemId, actorId])
  } else {
    if (!Number.isSafeInteger(gold + price) || !Number.isSafeInteger((stock[itemId] ?? 0) + 1) ||
        (commercial && stock[itemId] >= marketRules.maxStock)) return '商铺无法接收更多货物。'
    if (!removePersonalItem(state, actorId, itemId)) return '背包中没有这件物品，已装备物品请先卸下。'
    if (!setPersonalGold(state, actorId, gold + price)) return '无法结算交易金额。'
    if (commercial || itemId in stock) stock[itemId] = (stock[itemId] ?? 0) + 1
    log(state, 'ItemSold', `${trader.name}卖出${item.name}，获得 ${price} G。`, [itemId, actorId])
  }
  if (tax && country) country.treasury += tax
  if (!market) recordTownTrade(state, state.location.nodeId, price)
  if (price >= BALANCE.economy.tradeExperienceMinimumGold) recordTraitEvent(state, trader, 'trade')
}

function equip(state: GameState, command: Extract<Command, { type: 'EQUIP_ITEM' | 'UNEQUIP_ITEM' }>) {
  const actor = actorById(state, command.actorId)
  if (!actor) return '只有队伍成员可以更换装备。'
  if (command.type === 'UNEQUIP_ITEM') return changeEquipment(state, actor, command.slot)
  const item = ITEMS[command.itemId]
  const slot = item && itemSlot(item)
  if (!slot) return '这件物品无法装备。'
  return changeEquipment(state, actor, slot, item)
}

function useItem(state: GameState, itemId: ID, actorId?: ID) {
  const item = ITEMS[itemId]
  const target = actorById(state, actorId) ?? questGuests(state).find(guest => guest.id === actorId)
  if (!item || !target) return '当前无法使用该物品。'
  if (state.settings.expandedArsenal === false && item.rarity) return '请先在设置中启用扩展战斗。'
  const error = fieldItemError(target, item)
  if (error) return error
  const { maxHP, maxMP, maxSP } = derived(target)
  const gain = fieldItemGains(item)
  if (!removePersonalItem(state, target.id, itemId)) return '此人的背包里没有这种药品。'
  target.hp = Math.min(maxHP, target.hp + gain.hp)
  target.mp = Math.min(maxMP, target.mp + gain.mp)
  target.sp = Math.min(maxSP, (target.sp ?? maxSP) + gain.sp)
  log(state, 'ItemUsed', `${target.name}使用了${item.name}。`, [target.id, itemId])
}

function train(state: GameState, { stat, actorId, specialist = false }: Extract<Command, { type: 'TRAIN_STAT' }>) {
  const error = requireFacility(state, 'training')
  if (error) return error
  if (!STATS.includes(stat)) return '请选择有效的训练属性。'
  if (specialist && !town(state).highTraining) return '需要前往专业训练所。'
  const trainee = actorById(state, actorId)
  if (!trainee) return '需要选择一名能够参加训练的队员。'
  const { primary, companions } = trainingPlan(state, trainee.id, stat, specialist)
  if (primary.reason) return primary.reason
  const courses = [primary, ...companions.filter(entry => !entry.reason)].sort((a, b) => a.hours - b.hours)
  for (const entry of courses) {
    setPersonalGold(state, entry.actor.id, personalGold(state, entry.actor.id) - entry.gold)
    entry.actor.potential -= entry.potential
  }
  for (const entry of companions) {
    if (entry.reason) log(state, 'CompanionTrainingSkipped', `${entry.actor.name}跳过${STAT_NAME[entry.stat]}训练。${entry.reason}`, [entry.actor.id])
  }
  let elapsed = 0
  for (const { actor, stat, hours, specialist } of courses) {
    if (hours > elapsed) advanceTime(state, hours - elapsed)
    elapsed = hours
    if (state.ending) break
    if (!actor.alive) continue
    actor.stats[stat]++
    recordTraitEvent(state, actor, 'training')
    if (stat === 'STR' || stat === 'AGI') recordTraitEvent(state, actor, 'physicalTraining')
    const course = specialist ? '专业训练' : '普通训练'
    log(state, 'StatTrained', `${actor.name}经过 ${durationText(hours)}${course}，${STAT_NAME[stat]}提升到 ${actor.stats[stat]}。`, [actor.id])
  }
}

function learnFieldSkill(state: GameState, type: 'LEARN_STEALTH' | 'LEARN_TRAP_DISARM', actorId?: ID) {
  const facilityError = requireFacility(state, 'training')
  if (facilityError) return facilityError
  const trainee = actorById(state, actorId)
  if (!trainee) return '需要选择一名能够参加训练的队员。'
  const course = type === 'LEARN_STEALTH' ? stealthTrainingQuote(state, trainee) : trapTrainingQuote(state, trainee)
  if (course.reason) return course.reason
  setPersonalGold(state, trainee.id, personalGold(state, trainee.id) - course.gold)
  trainee.potential -= course.potential
  advanceTime(state, course.hours)
  if (state.ending || !trainee.alive) return
  recordTraitEvent(state, trainee, 'training')
  if (type === 'LEARN_STEALTH') {
    trainee.stealthLevel = (trainee.stealthLevel ?? 0) + 1
    log(state, 'StealthTrained', `${trainee.name}的潜行提升至 ${trainee.stealthLevel} 级。`, [trainee.id])
    return
  }
  trainee.trapTraining = true
  log(state, 'TrapTrainingLearned', `${trainee.name}学会了机关拆解，能更稳妥地解除地牢陷阱。`, [trainee.id])
}

function rest(state: GameState) {
  const error = requireFacility(state, 'inn')
  if (error) return error
  const members = party(state)
  const cost = restCost(state) / members.length
  const unpaid = members.find(actor => personalGold(state, actor.id) < cost)
  if (unpaid) return `${unpaid.name}付不起每人 ${cost} G 的住宿费。`
  for (const actor of members) setPersonalGold(state, actor.id, personalGold(state, actor.id) - cost)
  advanceTime(state, BALANCE.time.rest)
  if (state.ending) return
  for (const actor of [...party(state), ...questGuests(state)]) {
    const { maxHP, maxMP, maxSP } = derived(actor)
    actor.hp = maxHP
    actor.alive = true
    actor.mp = maxMP
    actor.sp = maxSP
    actor.fatigue = 0
    delete actor.travelFatigueFraction
  }
  for (const member of party(state)) recordTraitEvent(state, member, 'recovery')
  log(state, 'Rested', `在${town(state).name}休息了一天，队伍恢复如初。`)
}

function localNpc(state: GameState, npcId: ID) {
  const npc = state.npcs[npcId]
  return npc && npcIsLocal(state, npc) ? npc : undefined
}

function social(state: GameState, command: Extract<Command, { type: 'TALK' | 'RECRUIT' | 'DISMISS' | 'GIFT' }>) {
  const { npcId, type } = command
  const roadside = isRoadContact(state, npcId)
  const npc = roadside ? state.npcs[npcId] : localNpc(state, npcId)
  if (!npc) return '这位旅人现在不在此处。'
  const day = Math.floor(state.worldHour / 24)
  if (type === 'TALK' || type === 'GIFT') observeNpc(state, npcId)
  if (type === 'TALK') {
    if (npc.lastTalkDay === day) return '今天已经与这位旅人交谈过了。'
    const expecting = Boolean(state.dynasty.pregnancy)
    npc.lastDialogue = conversationLine(state, npc, day)
    npc.lastTalkDay = day
    advanceTime(state, BALANCE.time.talk)
    if (state.ending || !npc.alive) return
    log(state, 'Talked', `${npc.name}说：「${npc.lastDialogue}」`, [npcId])
    const before = npc.affinity
    changeAffinity(state, npcId, 2, '交谈')
    if (npc.affinity > before) recordTraitEvent(state, state.player, 'social')
    registerInteraction(state, npcId, day)
    if (!roadside) onNpcInteraction(state, npcId)
    if (!expecting && !state.ending) spouseConversation(state, npcId)
  } else if (type === 'GIFT') {
    if (npc.lastGiftDay === day) return '今天已经赠过礼了。'
    if (state.partyIds.includes(npc.id)) {
      const error = transferPartyProperty(state, npc.id, { kind: 'item', itemId: command.itemId, quantity: 1 }, 'gift')
      if (error) return error
      advanceTime(state, BALANCE.time.talk)
      if (!state.ending && npc.alive) registerInteraction(state, npcId, day)
      return
    }
    const item = ITEMS[command.itemId]
    if (roadside) {
      if (!isSearchableItem(command.itemId)) return '这件物品无法赠送。'
      const error = personalItemError(state, npcId, command.itemId, 1, true)
      if (error) return error
    }
    if (!item || item.type === 'quest' || item.unique || !removeItem(state, item.id)) return '背包中没有可赠送的这件物品。'
    if (roadside && !addPersonalItem(state, npcId, item.id, 1, true)) return '旅人无法收下这件物品。'
    npc.lastGiftDay = day
    advanceTime(state, BALANCE.time.talk)
    if (state.ending || !npc.alive) return
    log(state, 'Gifted', `向${npc.name}赠送${item.name}。`, [npcId, item.id])
    const before = npc.affinity
    changeAffinity(state, npcId, npc.preferredItem === item.id ? 8 : 3, '收下礼物', true)
    if (npc.affinity > before) recordTraitEvent(state, state.player, 'social')
    registerInteraction(state, npcId, day)
  } else {
    const error = roadside ? undefined : requireFacility(state, 'tavern')
    if (error) return error
    if (type === 'RECRUIT') {
      if (!npc.recruitable || npc.status !== (roadside ? 'travel' : 'alive')) return '这位旅人无法加入队伍。'
      if (state.partyIds.length >= BALANCE.party.maxActors - 1) return '队伍已经满员。'
      if (questReservesNpc(state, npcId)) return `${npc.name}正在等候委托交接。`
      if (npc.personality.includes('正直') && state.alignment < -25) return `${npc.name}拒绝了你的邀请。`
      const fee = recruitmentCost(npc)
      if (state.gold < fee) return `招募费用为 ${fee} G。`
      state.gold -= fee
      if (roadside) {
        if (npc.activity?.purpose) recordJourney(state, npc, 'cancelled')
        npc.roadHours ??= 0
        npc.nodeId = state.location.nodeId
      }
      npc.status = 'party'
      npc.activity = undefined
      state.partyIds.push(npcId)
      if (roadside) resolveMeeting(state, `${npc.name}加入了队伍，将与你一同赶路。`)
      log(state, 'CompanionJoined', `${npc.name}加入队伍。`, [npcId])
    } else {
      if (npc.status !== 'party') return '这位旅人不在队伍中。'
      npc.status = 'alive'
      npc.nodeId = state.location.nodeId
      state.partyIds = state.partyIds.filter(id => id !== npcId)
      state.settings.autoBattleIds = state.settings.autoBattleIds.filter(id => id !== npcId)
      log(state, 'CompanionLeft', `${npc.name}留在${town(state).name}。`, [npcId])
    }
    observeNpc(state, npcId)
  }
}

function learn(state: GameState, skillId: ID, actorId?: ID, payment: 'gold' | 'potential' = 'gold') {
  const actor = actorById(state, actorId)
  const skill = SKILLS[skillId]
  if (!actor || !skill) return '需要选择队员与有效的技能。'
  const error = skillLearningError(state, actor, skill, payment)
  if (error) return error
  if (payment === 'potential') actor.potential -= skillPotential(actor, skill)
  else setPersonalGold(state, actor.id, personalGold(state, actor.id) - skill.learnCost)
  const learned = skill.kind === 'spell' ? actor.spells : (actor.skills ??= [])
  learned.push(skill.id)
  recordTraitEvent(state, actor, 'training')
  log(state, skill.kind === 'spell' ? 'SpellLearned' : 'SkillLearned', `${actor.name}学会了「${skill.name}」。`, [skill.id, actor.id])
}

export function detentionHours(state: GameState) {
  const guard = state.guard
  return guard ? 24 * Math.max(1, Math.ceil(wantedAt(state, guard.to, guard.countryId) / 20)) : 0
}

function serveDetention(state: GameState) {
  const hours = detentionHours(state)
  const guard = state.guard
  if (!guard || !hours) return '当地没有正在处理的卫兵拦截。'
  advanceTime(state, hours)
  if (state.ending) return
  if (!guard.townOnly) clearWanted(state, guard.region, guard.to, guard.countryId)
  log(state, 'DetentionServed', `在${town(state).name}接受 ${durationText(hours)}拘押后获释。拘押不抵扣违约债或重罪罚款。`)
  afterFine(state)
}

function purchaseRumor(state: GameState) {
  const error = requireFacility(state, 'info')
  if (error) return error
  const lead = getLifeRumor(state)
  if (!lead) return '目前没有新的真实传闻。'
  if (state.gold < 8) return '打听生平传闻需要 8 G。'
  state.gold -= 8
  log(state, 'LifeRumor', lead)
}

export function canHelpStranger(state: GameState) {
  return state.location.kind === 'town' && !state.eventFlags[`helpedStranger:${town(state).region}`]
}

function helpStranger(state: GameState) {
  if (!canHelpStranger(state)) return '广场上暂时没有需要帮助的旅人。'
  if (state.gold < 10) return '安置受伤的旅人需要 10 G。'
  const place = town(state)
  state.gold -= 10
  state.eventFlags[`helpedStranger:${place.region}`] = true
  adjustAlignment(state, 5)
  adjustReputation(state, place.region, 3)
  log(state, 'StrangerHelped', `在${place.name}为一位受伤的行旅人安置住处，并送去补给。`)
  advanceTime(state, 4)
}

function syncRescueDeath(state: GameState) {
  const battle = state.combat
  if (battle?.source.type !== 'roadRescue') return
  const npc = state.npcs[battle.source.npcId]
  if (!npc.alive || !battle.allies.some(unit => unit.id === npc.id && unit.hp === 0)) return
  loseCompanion(state, npc.id, '在路边遇袭身亡')
  onNpcDeath(state, npc.id)
  observeNpc(state, npc.id)
  if (replaceVacancies(state, [npc.id])) ensurePoliticalIdentities(state)
}

function finishBattle(state: GameState) {
  const combat = state.combat!
  const { source, outcome, allies, enemies } = combat
  if (!outcome || combat.settled) return
  combat.settled = true
  for (const unit of allies) {
    const actor = unit.questGuest ? state.npcs[unit.id] : actorById(state, unit.id)
    if (!actor) continue
    if (actor.id !== state.player.id && unit.hp === 0 && (unit.questGuest || state.settings.permadeath)) {
      if (source.type === 'roadRescue' && source.npcId === actor.id) continue // Already handled at the lethal tick.
      loseCompanion(state, actor.id, unit.questGuest ? '在护送途中阵亡' : '战斗中阵亡')
      onNpcDeath(state, actor.id)
      continue
    }
    // Guests and permanent deaths were settled above. A knocked-out companion
    // who survives a retreat or surrender must also leave combat alive.
    actor.hp = unit.id === state.player.id ? unit.hp : Math.max(1, unit.hp)
    actor.mp = unit.mp
    if (unit.sp !== undefined) actor.sp = clamp(unit.sp, 0, derived(actor).maxSP)
    actor.alive = actor.hp > 0
    actor.fatigue = clamp(actor.fatigue + BALANCE.combat.fatigue, 0, 100)
  }
  const rewardIds = allies.filter(unit => !unit.questGuest && !unit.summoned && actorById(state, unit.id)?.alive).map(unit => unit.id)
  const capture = source.type === 'quest' ? state.quests[source.questId] : undefined
  const captured: string[] = []
  for (const unit of enemies) {
    const npc = unit.npcId ? state.npcs[unit.npcId] : undefined
    if (!npc?.alive || unit.summoned) continue
    // Defeating the objective of a capture leaves them in custody and alive.
    npc.hp = Math.max(1, unit.hp)
    npc.mp = unit.mp
    if (unit.sp !== undefined) npc.sp = clamp(unit.sp, 0, derived(npc).maxSP)
    npc.fatigue = clamp(npc.fatigue + BALANCE.combat.fatigue, 0, 100)
    if (outcome === 'victory' && unit.hp === 0 && !unit.fled &&
        capture?.templateId === 'capture' && capture.status === 'accepted' && capture.targetNpcId === npc.id) {
      takeCaptureAssets(state, capture, npc, rewardIds)
      captured.push(npc.name)
    }
  }
  state.combat = undefined
  recordBattleExperience(state, combat)
  advanceTime(state, BALANCE.time.battle)
  if (state.ending) return
  if (outcome === 'defeat') {
    endLife(state, 'death')
    return
  }
  if (outcome === 'victory') {
    let earnedGold = 0
    let earnedXP = 0
    const drops: string[] = []
    const depth = (source.type === 'dungeon' || source.type === 'quest') && state.location.kind === 'dungeon' ? state.location.floor : undefined
    // Merchant security uses enemy combat profiles only. No monster drops, XP or hunt credit.
    const defeated = source.type === 'merchantRaid' ? [] : enemies.filter(unit => unit.enemyId && unit.hp <= 0 && !unit.fled && !unit.summoned)
      .map(unit => dungeonEnemyProfile(ENEMIES[unit.enemyId!], depth))
    const bossProgress = source.type === 'dungeon' && isDungeonBoss(source.nodeId, source.entityId, state.seed, state.world)
      ? state.dungeonState[source.nodeId] : undefined
    for (const enemy of defeated) {
      earnedGold += enemy.gold
      earnedXP += enemy.xp
      const loot = state.settings.expandedArsenal === false ? [] : (enemy.loot ?? [])
      const legacyDrop = enemy.drop
      const possibleDrops = legacyDrop && !loot.some(drop => drop.itemId === legacyDrop.itemId) ? [...loot, legacyDrop] : loot
      for (const drop of possibleDrops) {
        const item = ITEMS[drop.itemId]
        if (item.unique && state.relics?.[item.id]) continue
        if (random(state) >= bonusLootChance(state, drop.chance, rewardIds)) continue
        const quantity = drop.quantity ?? 1
        const { awards, unclaimed } = awardLoot(state, item.id, quantity, rewardIds)
        if (awards.length) drops.push(lootAwardText(item.id, awards))
        if (!unclaimed) continue
        if (bossProgress && source.type === 'dungeon' && drop.chance === 1) {
          const roomLoot = ((bossProgress.bossLoot ??= {})[source.entityId] ??= {})
          roomLoot[item.id] = (roomLoot[item.id] ?? 0) + unclaimed
          log(state, 'BossLootWaiting', `背包空间不足，${item.name}留在首领所在位置，可腾出空间后拾取。`, [item.id])
        } else {
          log(state, 'LootLeft', `背包空间或携带上限不足，留下了${item.name}。`, [item.id])
        }
      }
    }
    const shares = shareGold(state, earnedGold, rewardIds)
    const rewardXP = grantXP(state, earnedXP)
    const names = defeated.map(enemy => enemy.name).join('、')
    const victoryText = captured.length ? `制服了${captured.join('、')}。`
      : source.type === 'merchantRaid' ? '商人一行放下了武器。'
      : source.type === 'assault' ? `击败了${state.npcs[source.npcId].name}。`
      : '敌人退去，队伍安全通过。'
    log(state, 'BattleWon', names ? `击败${names}。获得 ${earnedGold} G、${rewardXP} 潜能。${shares.length ? `分账 ${goldShareText(shares)}。` : ''}${drops.length ? `战利品 ${drops.join('、')}。` : ''}` : victoryText,
      [...defeated.map(enemy => enemy.id), ...enemies.flatMap(unit => unit.npcId && unit.hp === 0 && !unit.fled ? [unit.npcId] : [])])
    if (names && bossProgress && source.type === 'dungeon') {
      log(state, 'BossDefeated', `在${worldNode(state, source.nodeId).name}击败首领${defeated.map(enemy => enemy.name).join('、')}。`, defeated.map(enemy => enemy.id))
    }
    markHuntWins(state, defeated.map(enemy => enemy.id), source.type === 'dungeon' ? source.questId : undefined)
    for (const id of [...state.partyIds]) {
      const unit = allies.find(member => member.id === id)
      if (unit && unit.hp > 0) {
        grantXP(state, earnedXP, state.npcs[id])
      }
      changeAffinity(state, id, 3, '一同赢得战斗')
    }
    if (defeated.some(enemy => enemy.id === 'sentinel') && !state.eventFlags.bellEcho) {
      state.eventFlags.bellEcho = true
      log(state, 'Rumor', '古钟的回响 · 石厅深处的钟响了三次。据说古铜护符曾用来辨认守钟人的后裔。', ['sentinel'])
    }
  } else if (outcome === 'escape') {
    log(state, 'BattleEscaped', '队伍成功撤离，本次没有获得战利品。')
    for (const id of [...state.partyIds]) {
      const npc = state.npcs[id]
      if (npc.personality.includes('勇敢')) changeAffinity(state, id, -2, '战斗撤退')
      else if (npc.personality.includes('谨慎')) changeAffinity(state, id, 1, '安全撤退')
    }
  } else if (outcome === 'negotiated') {
    log(state, 'BattleNegotiated', '双方同意停止战斗。')
  } else {
    const fee = source.type === 'guard' || source.type === 'assault' || source.type === 'merchantRaid' ? 0 : Math.min(10, state.gold)
    state.gold -= fee
    log(state, 'BattleSurrendered', fee ? `队伍投降并交出 ${fee} G。` : '队伍投降，结束战斗。')
  }

  switch (source.type) {
    case 'merchantRaid':
      finishMerchantRaid(state, source, outcome, rewardIds)
      break
    case 'roadRescue':
      finishIntervention(state, source.npcId, outcome === 'victory')
      break
    case 'assault':
      if (source.road) {
        const npc = state.npcs[source.npcId]
        resolveMeeting(state, npc.alive ? `${npc.name}脱离了战斗，继续赶路。` : `${npc.name}已在战斗中身亡。`)
      }
      break
    case 'dungeon':
      resolveDungeonCombat(state, source, outcome === 'victory' ? 'victory' : 'escape')
      break
    case 'travel':
      if (outcome === 'surrender') retreatTravel(state)
      else afterTravelBattle(state)
      break
    case 'escort':
      afterEscortBattle(state, source.questId, outcome === 'victory')
      break
    case 'quest':
      resolveQuestBattle(state, source.questId, outcome)
      break
    case 'guard':
      if (outcome === 'surrender') serveDetention(state)
      else if (outcome === 'escape') retreatTravel(state)
      else if (state.guard) {
        const guard = state.guard
        if (!guard.townOnly) changeWanted(state, guard.region, outcome === 'victory' ? 25 : -20, guard.to, guard.countryId)
        afterFine(state)
      }
      break
    case 'story':
      resolveStoryBattle(state, source.storyId, outcome)
      break
  }
}

function execute(state: GameState, command: Command): string | undefined {
  const { type } = command
  if (type === 'PAY_TOWN_FINE') return settleTownFine(state, command.townId, command.amount)
  if (state.guard?.awaitingDecision) {
    if (type === 'GUARD_BATTLE') {
      delete state.guard.awaitingDecision
      return
    }
    if (type === 'GUARD_DETENTION') {
      state.combat = undefined
      return serveDetention(state)
    }
    if (type !== 'RETREAT_TRAVEL') return '请先选择缴纳重罪罚款、接受拘押、折返或迎战。'
    state.combat = undefined
    return retreatTravel(state)
  }
  if (type === 'SET_AUTO_BATTLE') return setCombatAutoBattle(state, command.npcId, command.enabled)
  if (state.combat) {
    if (type === 'COMBAT_TICK') tickCombat(state)
    else if (type === 'COMBAT_ACTION') {
      const error = actCombat(state, command)
      if (error) return error
    } else return '请先结束战斗。'
    // The target can fall before the guards. Resolve each ATB command before
    // settlement, including automatic attacks, counters and damage over time.
    if (state.combat?.source.type === 'assault') syncAssaultTarget(state, state.combat)
    if (state.combat?.source.type === 'roadRescue') syncRescueDeath(state)
    if (state.combat?.outcome) finishBattle(state)
    return
  }
  if (type === 'COMBAT_TICK' || type === 'COMBAT_ACTION') return '当前没有战斗。'
  if (state.guard && !['PAY_FINE', 'RETREAT_TRAVEL', 'GUARD_DETENTION', 'GUARD_BATTLE'].includes(type)) return '请先处理卫兵的拦截。'
  if (type === 'MERCHANT_ACTION') return actOnMerchant(state, command)
  if (type === 'PRIVATE_TRADE') return executePrivateTrade(state, command)
  if (type === 'ROAD_INTERVENTION') return intervene(state, command)
  const road = state.location.kind === 'travel'
  const contact = road && ['NPC_ACTION', 'TALK', 'GIFT', 'RECRUIT'].includes(type) &&
    'npcId' in command && !!command.npcId && isRoadContact(state, command.npcId)
  if (road && !contact && !['CONTINUE_TRAVEL', 'RETREAT_TRAVEL', 'PEACE_TRAVEL'].includes(type)) return '请先处理当前路段。'
  switch (type) {
    case 'FACTION_ACTION': return runFactionAction(state, command.factionId, command.action, advanceTime)
    case 'TOWN_RELIEF': return relieveTown(state, state.location.nodeId, command.mode, advanceTime)
    case 'NAME_CHILD':
    case 'GUIDE_CHILD': return guideChild(state, command)
    case 'SUCCEED': return inherit(state, command.childId, advanceTime)
    case 'TRAVEL_TO': return startTravel(state, command.nodeId)
    case 'CONTINUE_TRAVEL': return continueTravel(state)
    case 'RETREAT_TRAVEL': return retreatTravel(state)
    case 'PEACE_TRAVEL': return peaceTravel(state)
    case 'ENTER_DUNGEON': return enterDungeon(state)
    case 'MOVE_DUNGEON': return moveDungeon(state, command.dx, command.dy, advanceTime)
    case 'OBSERVE_DUNGEON': return observeDungeon(state)
    case 'DISARM_TRAP': return disarmTrap(state, advanceTime)
    case 'INTERACT': {
      const inside = state.location.kind === 'dungeon' && state.location.floor
      const error = interactDungeon(state, advanceTime)
      if (!error && !state.ending && inside && !state.location.floor) markRescuesAtExit(state)
      return error
    }
    case 'ACCEPT_QUEST': return acceptQuest(state, command.questId)
    case 'DELIVER_QUEST_ITEM': return deliverQuest(state, command.questId)
    case 'REPORT_QUEST': return reportQuest(state, command.questId)
    case 'ABANDON_QUEST': return abandonQuest(state, command.questId)
    case 'QUERY_MARKET_INTEL': return purchaseMarketIntel(state, command.itemId)
    case 'QUERY_ITEM_INTEL': return purchaseItemIntel(state, command.itemId)
    case 'NPC_ACTION': return actOnNpc(state, command)
    case 'QUERY_NPC_INTEL': return purchaseNpcIntel(state, command.category, command.npcId, command.name)
    case 'QUERY_INTEL': return queryIntel(state, command.questId)
    case 'QUEST_OBJECTIVE': return actQuestObjective(state, command.questId, advanceTime)
    case 'CLAIM_CAPTURE_LOOT': return claimCaptureLoot(state, state.quests[command.questId])
    case 'CLAIM_BOUNTY': return requireFacility(state, 'tavern') ?? claimBounty(state, command.bountyId)
    case 'DECLINE_CHAIN': return declineChain(state, command.questId)
    case 'DECLINE_EVENT': return declineNightWatcher(state)
    case 'BUY_ITEM':
    case 'BUY_AND_EQUIP':
    case 'SELL_ITEM': return marketTrade(state, command)
    case 'EQUIP_ITEM':
    case 'UNEQUIP_ITEM': return equip(state, command)
    case 'USE_ITEM': return useItem(state, command.itemId, command.actorId)
    case 'TRAIN_STAT': return train(state, command)
    case 'SET_TRAINING_PREFERENCE': {
      const npc = state.partyIds.includes(command.npcId) ? state.npcs[command.npcId] : undefined
      if (!npc?.alive) return '请选择仍在队伍中的旅伴。'
      if (command.stat === null) delete npc.trainingPreference
      else if (STATS.includes(command.stat)) npc.trainingPreference = command.stat
      else return '请选择有效的训练属性。'
      return
    }
    case 'LEARN_STEALTH':
    case 'LEARN_TRAP_DISARM': return learnFieldSkill(state, type, command.actorId)
    case 'REST': return rest(state)
    case 'TALK':
    case 'GIFT':
    case 'RECRUIT':
    case 'DISMISS': return social(state, command)
    case 'GIVE_PARTY_PROPERTY':
    case 'REQUEST_PARTY_PROPERTY':
      return transferPartyProperty(state, command.npcId, command.asset, type === 'GIVE_PARTY_PROPERTY' ? 'gift' : 'request')
    case 'RECOVER_FALLEN_ESTATE': return recoverFallenEstate(state, command.npcId)
    case 'CARRY_FALLEN': return carryFallenCompanion(state, command.npcId)
    case 'BURY_FALLEN': return buryFallenCompanion(state, command.npcId)
    case 'LEARN_SPELL': return SPELLS[command.spellId] ? learn(state, command.spellId) : '请选择有效的法术。'
    case 'LEARN_SKILL': return learn(state, command.skillId, command.actorId, command.payment)
    case 'BUY_HOUSE':
    case 'REST_HOUSE':
    case 'DEPOSIT':
    case 'WITHDRAW':
    case 'COURT':
    case 'PROPOSE':
    case 'SEPARATE':
      return houseCommand(state, command, advanceTime)
    case 'DIVINE': {
      const error = requireFacility(state, 'temple')
      return error ?? houseCommand(state, command, advanceTime)
    }
    case 'LIFE_RUMOR': return purchaseRumor(state)
    case 'HELP_STRANGER': return helpStranger(state)
    case 'STORY_CHOICE': return chooseStory(state, command.id, command.choice, (kind, reason, title) => endLife(state, kind, reason, title))
    case 'SET_PERMADEATH':
      state.settings.permadeath = command.enabled
      return
    case 'ENABLE_ARSENAL':
      if (state.settings.expandedArsenal !== false) return '扩展战斗已经启用。'
      if (state.travel) return '请先完成或结束当前路线。'
      state.settings.expandedArsenal = true
      refillMarkets(state)
      log(state, 'ArsenalEnabled', '启用了扩展装备、技能与敌人生态。')
      return
    case 'GUARD_DETENTION': return serveDetention(state)
    case 'GUARD_BATTLE': return fightGuards(state)
    case 'PAY_FINE': {
      const error = payFine(state)
      if (!error) afterFine(state)
      return error
    }
    case 'ABSTRACT_CRIME': {
      const error = abstractCrime(state)
      if (!error) advanceTime(state, 1)
      return error
    }
    case 'AID':
      if (state.location.kind !== 'town' || state.location.nodeId !== (state.world?.startNodeId ?? BALANCE.start.nodeId) || state.eventFlags.homeAid || state.gold >= 5 || countItem(state, 'potion')) return '当前不符合出生城镇的一次性补给条件。'
      if (!addItem(state, 'potion')) return '请为补给腾出一格背包。'
      state.eventFlags.homeAid = true
      state.gold += 10
      log(state, 'AidReceived', `${town(state).name}为你提供了 10 G 和一瓶治疗药。`)
      return
    case 'WAIT':
      if (state.location.kind !== 'town' || !Number.isInteger(command.days) || command.days < 1 || command.days > BALANCE.time.maxWaitDays) return '请在城镇等待 1–30 天。'
      advanceTime(state, command.days * 24)
      if (!state.ending) log(state, 'Waited', `在${town(state).name}等待了 ${command.days} 天。`)
      return
    case 'RETIRE':
      if (state.location.kind !== 'town' || state.travel) return '请在结束旅行后于城镇退休。'
      endLife(state, 'retirement')
      return
  }
}

export type CommandResult = { ok: true; state: GameState; events: HistoryEvent[]; autosave: boolean } | { ok: false; error: string }

export function dispatch(previous: GameState, command: Command): CommandResult {
  if (previous.ending && command.type !== 'SUCCEED') return { ok: false, error: '这段人生已经写下了结局。' }
  // The generated map is static. Keep its route cache between actions, including combat ticks.
  const { world, ...mutable } = previous
  const state: GameState = structuredClone(mutable)
  if (world) state.world = world
  const error = execute(state, command)
  if (error) return { ok: false, error }
  const meeting = state.travel?.meeting
  if (meeting && !state.combat && meeting.kind === 'meeting') {
    const npc = state.npcs[meeting.npcId]
    if (!npc.alive) resolveMeeting(state, `${npc.name}已身亡。`)
  }
  const events = state.history.slice(previous.history.length)
  const travelEnded = previous.travel && !state.travel
  const autosave = isSafeLocation(state) && (Boolean(travelEnded || previous.combat || previous.guard || state.ending) ||
    command.type === 'NPC_ACTION' || (command.type === 'TALK' && command.npcId === state.partner?.npcId) ||
    (command.type === 'WAIT' && state.settings.dynamicWorld !== undefined) ||
    ['PRIVATE_TRADE', 'QUERY_MARKET_INTEL', 'BUY_ITEM', 'BUY_AND_EQUIP', 'SELL_ITEM', 'QUERY_NPC_INTEL', 'QUERY_ITEM_INTEL', 'REPORT_QUEST', 'TRAIN_STAT', 'SET_TRAINING_PREFERENCE', 'LEARN_TRAP_DISARM', 'LEARN_STEALTH', 'LEARN_SKILL', 'LEARN_SPELL', 'DISARM_TRAP',
      'CLAIM_BOUNTY', 'CLAIM_CAPTURE_LOOT', 'GIVE_PARTY_PROPERTY', 'REQUEST_PARTY_PROPERTY', 'RECOVER_FALLEN_ESTATE', 'CARRY_FALLEN', 'BURY_FALLEN', 'FACTION_ACTION', 'TOWN_RELIEF',
      'REST', 'REST_HOUSE', 'BUY_HOUSE', 'PROPOSE', 'SEPARATE', 'NAME_CHILD', 'GUIDE_CHILD', 'SUCCEED', 'STORY_CHOICE', 'SET_PERMADEATH', 'SET_AUTO_BATTLE', 'ENABLE_ARSENAL'].includes(command.type) ||
    events.some(event => ['ChildWelcomed', 'Pregnancy', 'Arrived', 'BattleWon', 'BattleEscaped', 'BossLootRecovered', 'TownFinePaid',
      'QuestGuestJoined', 'QuestGuestLeft', 'QuestHandoffReady'].includes(event.type)))
  return { ok: true, state, events, autosave }
}
