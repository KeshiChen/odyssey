import { BALANCE, DUNGEON_LAYOUTS, ENEMIES, ITEMS, NODES, NPC_TEMPLATES, shortestPath } from '../content/catalog';
import templates from '../content/quest-templates.json';
import { itemPrice } from '../core/economy';
import { activeQuest, changeAffinity, clamp, grantXP, isNpcDetained, log, npcIsLocal, random, removeItem } from '../core/shared';
import type { BattleOutcome, GameState, ID, NPC, Quest, QuestType } from '../core/types';
import { startCombat, startNpcCombat } from './combat';
import { loseCompanion, startNpcRoute } from './life';
import { adjustAlignment, adjustReputation, canUseBlackMarket, recordViolation, updateLaw } from './law';
import { awardLoot, goldShareText, lootAwardText, shareGold } from './party-rewards';

const { offerHours, p1MaxActive: maxActive, publicCount, blackMarketCount, intelGold } = BALANCE.quests;
const { hoursPerDay } = BALANCE.time;
const PUBLIC_TYPES: QuestType[] = [
  'delivery', 'purchase', 'hunt', 'retrieve', 'escort', 'find_person', 'collect_debt', 'capture', 'rescue',
];
const BLACK_MARKET_TYPES: QuestType[] = ['contraband', 'theft', 'kidnapping', 'assassination'];
const CLOCKMAKER_ID = 'iron_soren';
const CHAIN_THRESHOLD = 25;
const CHAIN_CHANCE = 0.15;
const OBJECTIVE_HOURS = 1;
const DETECTION_RISK = { theft: .35, kidnapping: .5, assassination: .7 };
const TOWNS = Object.values(NODES).filter(node => node.kind === 'town');
const DUNGEON_CANDIDATES = Object.values(NODES).filter(node => node.kind === 'dungeon').map(node => {
  const floors = DUNGEON_LAYOUTS[node.id];
  const huntFloors = floors.flatMap((floor, index) => floor.rows.some(row => row.includes('H')) ? [index + 1] : []);
  const relicFloors = floors.flatMap((floor, index) => floor.rows.some(row => row.includes('Q')) ? [index + 1] : []);
  const preferredHuntFloor = node.id === 'cave' ? 1 : 2;
  return {
    node,
    huntFloor: huntFloors.includes(preferredHuntFloor) ? preferredHuntFloor : huntFloors[0],
    relicFloor: relicFloors.at(-1),
  };
});
const ANCHORED_IDS = new Map<ID, ID[]>();
for (const template of Object.values(NPC_TEMPLATES)) {
  if (template.recruitable) continue;
  const residentIds = ANCHORED_IDS.get(template.homeNodeId) ?? [];
  residentIds.push(template.id);
  ANCHORED_IDS.set(template.homeNodeId, residentIds);
}
const TOWN_DISTANCE = new Map(TOWNS.map(town => [
  town.id,
  TOWNS.filter(other => other.id !== town.id)
    .map(other => ({ node: other, route: shortestPath(town.id, other.id)! }))
    .sort((a, b) => a.route.hours - b.route.hours),
]));
const DUNGEON_DISTANCE = new Map(TOWNS.map(town => [
  town.id,
  DUNGEON_CANDIDATES.map(candidate => ({
    ...candidate, regional: candidate.node.region === town.region, hours: shortestPath(town.id, candidate.node.id)!.hours,
  })).sort((a, b) => Number(b.regional) - Number(a.regional) || a.hours - b.hours),
]));

function isIllegal(type: QuestType) {
  return BLACK_MARKET_TYPES.includes(type);
}
const NIGHT_WATCHER_FLAG = 'nightWatcherOffered';

export function questTypeLabel(type: QuestType): string {
  return templates[type].label;
}

export function offeredQuests(state: GameState, nodeId = state.location.nodeId, illegal = false): Quest[] {
  return Object.values(state.quests).filter(quest =>
    quest.status === 'offered' && quest.originNodeId === nodeId && quest.illegal === illegal &&
    quest.offerExpiryHour >= state.worldHour);
}

function pick<T>(state: GameState, choices: readonly T[]): T {
  return choices[Math.floor(random(state) * choices.length)];
}

function anchoredResident(state: GameState, nodeId: ID) {
  return Object.values(state.npcs).find(npc => npc.nodeId === nodeId && npc.alive && !npc.recruitable && npc.status === 'alive' &&
    !isNpcDetained(state, npc.id));
}

export function questReservesNpc(state: GameState, npcId: ID, exceptQuestId?: ID): boolean {
  return state.eventFlags[`custody:${npcId}`] === true ||
    Object.values(state.quests).some(quest => quest.id !== exceptQuestId && quest.status === 'accepted' && quest.targetNpcId === npcId);
}

function acceptsLivingTarget(state: GameState, quest: Quest): boolean {
  if (!quest.targetNpcId) return !['escort', 'rescue', 'capture'].includes(quest.templateId);
  const npc = state.npcs[quest.targetNpcId];
  if (!npc?.alive || npc.hp <= 0 || npc.status !== 'alive' || isNpcDetained(state, npc.id)) return false;
  if (quest.templateId === 'escort') return npc.id !== quest.issuerId && npc.nodeId === quest.originNodeId &&
    state.partner?.npcId !== npc.id && !questReservesNpc(state, npc.id, quest.id);
  if (quest.templateId === 'rescue') return !questReservesNpc(state, npc.id);
  if (quest.templateId === 'purchase') return npc.nodeId === quest.originNodeId;
  if (quest.templateId === 'capture' || quest.templateId === 'kidnapping' || quest.templateId === 'assassination') {
    return !questReservesNpc(state, npc.id) && npc.nodeId === quest.targetNodeId && state.partner?.npcId !== npc.id;
  }
  return npc.nodeId === quest.targetNodeId;
}

interface OfferContext {
  targets: Map<ID, NPC[]>
  occupiedRelics: Set<ID>
}

function offerContext(state: GameState): OfferContext {
  const active = Object.values(state.quests).filter(activeQuest);
  const occupiedNPCs = new Set(active.filter(quest => quest.status === 'accepted').map(quest => quest.targetNpcId));
  const occupiedRelics = new Set(active.filter(quest => quest.templateId === 'retrieve' && !quest.special).map(quest => quest.targetNodeId));
  const targets = new Map<ID, NPC[]>();
  for (const npc of Object.values(state.npcs)) {
    if (!npc.alive || npc.hp <= 0 || npc.status !== 'alive' || occupiedNPCs.has(npc.id) || state.eventFlags[`custody:${npc.id}`]) continue;
    const list = targets.get(npc.nodeId) ?? [];
    list.push(npc);
    targets.set(npc.nodeId, list);
  }
  return { targets, occupiedRelics };
}

function availableTargets(state: GameState, context: OfferContext, nodeId: ID, type: QuestType): NPC[] {
  return (context.targets.get(nodeId) ?? []).filter(npc =>
    (type !== 'capture' || npc.alignment <= 0) &&
    (type === 'find_person' || type === 'collect_debt' || type === 'theft' ||
      (npc.recruitable && state.partner?.npcId !== npc.id)));
}

function localEscortCandidates(state: GameState, context: OfferContext, origin: ID, issuerId: ID) {
  return availableTargets(state, context, origin, 'escort').filter(npc => npc.id !== issuerId);
}

function setEscortTraveler(quest: Quest, npc: NPC) {
  quest.targetNpcId = npc.id;
  quest.description = `在${NODES[quest.originNodeId].name}接上${npc.name}，护送至${NODES[quest.targetNodeId].name}。平安交接后返回发布地报告。`;
}

function joinQuestGuest(state: GameState, quest: Quest, npc: NPC) {
  quest.escorting = true;
  npc.nodeId = state.location.nodeId;
  npc.activity = { kind: 'rest' };
  log(state, 'QuestGuestJoined', `${npc.name}暂时加入了你的队伍。`, [npc.id, quest.id]);
}

function nearestStockist(state: GameState, origin: ID, itemId: ID): ID | undefined {
  return TOWN_DISTANCE.get(origin)?.find(({ node }) => node.facilities.includes('shop') &&
    ITEMS[itemId].towns?.includes(node.id) &&
    (state.marketState[node.id]?.[itemId] ?? ITEMS[itemId].stock ?? 0) >= 2)?.node.id;
}

function chooseDungeon(state: GameState, origin: ID, type: 'hunt' | 'retrieve' | 'rescue', context: OfferContext) {
  const candidates = (DUNGEON_DISTANCE.get(origin) ?? []).filter(candidate => {
    if (type === 'hunt') return candidate.huntFloor !== undefined;
    if (type === 'retrieve') return candidate.relicFloor !== undefined && !context.occupiedRelics.has(candidate.node.id);
    return true;
  });
  const introductoryCave = origin === 'home' && state.worldHour === 0 && candidates.find(entry => entry.node.id === 'cave');
  if (introductoryCave) return introductoryCave;
  const local = candidates.filter(candidate => candidate.regional);
  const nearby = (local.length ? local : candidates).slice(0, 3);
  if (nearby.length === 1) return nearby[0];
  return nearby.length ? pick(state, nearby) : undefined;
}

function roundTripDays(from: ID, to: ID): number {
  return Math.ceil(2 * (shortestPath(from, to)?.hours ?? 0) / hoursPerDay);
}

export function questDurationHours(quest: Quest): number {
  return hoursPerDay * (roundTripDays(quest.originNodeId, quest.targetNodeId) + templates[quest.templateId].workDays + 5 + quest.risk);
}

function newOffer(
  state: GameState, origin: ID, type: QuestType, introductory = false, context = offerContext(state),
): Quest | undefined {
  const issuer = anchoredResident(state, origin);
  if (!issuer) return undefined;
  const template = templates[type];
  const title = introductory ? '送往白橡的信' : pick(state, template.titles);
  const stops = TOWN_DISTANCE.get(origin) ?? [];
  const towns = stops.filter(({ node }) => anchoredResident(state, node.id));
  const neighbors = towns.filter(({ route }) => route.path.length === 2);
  const destinations = type === 'delivery' && neighbors.length ? neighbors : towns;
  let targetNodeId: ID;
  let targetNpcId: ID | undefined;
  let targetEntityId: ID | undefined;
  let targetFloor: number | undefined;
  let itemId: ID | undefined;
  let quantity = 1;
  let risk = template.risk;
  let description: string;

  switch (type) {
    case 'delivery':
    case 'contraband': {
      if (!destinations.length) return undefined;
      targetNodeId = introductory ? 'oak' : pick(state, destinations).node.id;
      const contact = anchoredResident(state, targetNodeId);
      if (!contact) return undefined;
      targetNpcId = contact.id;
      const name = NODES[targetNodeId].name;
      const contraband = type === 'contraband';
      itemId = contraband ? 'contraband' : 'parcel';
      description = `把${ITEMS[itemId].name}交给${name}的${contact.name}，再回到${NODES[origin].name}报告。`;
      if (contraband) description += '交货时被发现的概率为 30%。';
      break;
    }
    case 'escort': {
      const travelers = localEscortCandidates(state, context, origin, issuer.id);
      if (!travelers.length || !destinations.length) return undefined;
      targetNodeId = pick(state, destinations).node.id;
      const traveler = travelers[state.rngState % travelers.length];
      targetNpcId = traveler.id;
      description = `在${NODES[origin].name}接上${traveler.name}，护送至${NODES[targetNodeId].name}。平安交接后返回发布地报告。`;
      break;
    }
    case 'purchase':
      itemId = origin === 'port' ? 'grain' : 'salt';
      const source = origin === 'home' && itemId === 'salt' ? 'port' : nearestStockist(state, origin, itemId);
      if (!source) return undefined;
      targetNodeId = source;
      targetNpcId = issuer.id;
      quantity = 2;
      description = `采购 ${quantity} 份${ITEMS[itemId].name}交给${issuer.name}。${NODES[targetNodeId].name}有货，报酬另含固定进货补偿。`;
      break;
    case 'hunt': {
      const dungeon = chooseDungeon(state, origin, type, context);
      if (!dungeon) return undefined;
      targetNodeId = dungeon.node.id;
      targetFloor = dungeon.huntFloor;
      const lowRisk = dungeon.node.danger <= 1;
      targetEntityId = lowRisk ? pick(state, ['rat', 'wolf']) : pick(state, ['bandit', 'skeleton']);
      quantity = lowRisk ? 2 : 1;
      risk = clamp(dungeon.node.danger + 1, 2, 4);
      description = `在${dungeon.node.name}击败 ${quantity} 只${ENEMIES[targetEntityId].name}，然后回到${NODES[origin].name}报告。`;
      break;
    }
    case 'find_person':
    case 'collect_debt':
    case 'capture':
    case 'theft':
    case 'kidnapping':
    case 'assassination': {
      const choices = destinations.flatMap(({ node }) => availableTargets(state, context, node.id, type));
      if (!choices.length) return undefined;
      const target = pick(state, choices);
      targetNodeId = target.nodeId;
      targetNpcId = target.id;
      const place = NODES[targetNodeId].name;
      const targetText = `${place}的${target.name}`;
      if (type === 'collect_debt' || type === 'theft') itemId = 'parcel';
      const objectiveText = {
        find_person: `在${place}与${target.name}交谈，确认对方是否安好。`,
        collect_debt: `与${targetText}交涉，取回欠款或清偿凭据。`,
        capture: `在${place}找到通缉对象${target.name}，亲自击败此人后交当地卫兵拘捕。`,
        theft: `在${place}完成与${target.name}有关的虚构窃取事件，取得委托凭据。`,
        kidnapping: `在${place}完成针对${target.name}的虚构事件，并返回发布地交接。`,
        assassination: `在${place}处理与${target.name}有关的虚构暗杀委托。结果会改变人物命运。`,
      };
      description = objectiveText[type];
      if (type === 'theft' || type === 'kidnapping' || type === 'assassination') {
        description += `当地查获概率为 ${Math.round(DETECTION_RISK[type] * 100)}%。`;
      }
      break;
    }
    case 'rescue': {
      const dungeon = chooseDungeon(state, origin, type, context);
      if (!dungeon) return undefined;
      const choices = towns.flatMap(({ node }) => availableTargets(state, context, node.id, type));
      if (!choices.length) return undefined;
      const target = pick(state, choices);
      targetNpcId = target.id;
      targetNodeId = dungeon.node.id;
      targetFloor = Math.min(2, dungeon.node.floors ?? 1);
      description = `在${NODES[targetNodeId].name}找到${target.name}，并安全护送出地下城。`;
      break;
    }
    case 'retrieve': {
      const dungeon = chooseDungeon(state, origin, type, context);
      if (!dungeon) return undefined;
      targetNodeId = dungeon.node.id;
      targetFloor = dungeon.relicFloor;
      itemId = 'relic';
      risk = clamp(dungeon.node.danger * 2, 2, 4);
      description = `找到${dungeon.node.name}深处的委托宝箱，把${ITEMS[itemId].name}带回${NODES[origin].name}。`;
      break;
    }
  }

  const days = roundTripDays(origin, targetNodeId);
  const illegal = isIllegal(type);
  return {
    id: `quest-${state.nextQuestId++}`,
    templateId: type, title, description, issuerId: issuer.id, originNodeId: origin, targetNodeId,
    targetNpcId, targetEntityId, targetFloor, itemId, quantity, status: 'offered', risk, illegal,
    progress: 0, offerExpiryHour: state.worldHour + offerHours, discovered: false, settled: false,
    rewardGold: 12 + 8 * days + 15 * risk + (illegal ? 20 : 0),
    rewardXP: 15 + 12 * risk + 3 * days,
    reimbursement: type === 'purchase' && itemId ? itemPrice(state, itemId, 'buy', targetNodeId) * quantity : 0,
  };
}

function putOffer(state: GameState, offer: Quest) {
  state.quests[offer.id] = offer;
}

export function refreshOffers(state: GameState) {
  for (const [id, quest] of Object.entries(state.quests)) {
    if (quest.status === 'offered' && !quest.special && !quest.chainId && !acceptsLivingTarget(state, quest)) {
      quest.status = 'expired';
      quest.settled = true;
    }
    if (quest.status === 'expired' && quest.acceptedHour === undefined && !quest.chainId) delete state.quests[id];
  }
  const context = offerContext(state);
  for (const node of TOWNS) {
    const offers = offeredQuests(state, node.id).filter(quest => !quest.special && !quest.chainId);
    if (offers.length === publicCount) continue;
    const tried = new Set(offers.map(quest => quest.templateId));
    if (!offers.some(quest => quest.risk === 1)) {
      const intro = node.id === 'home' && state.worldHour === 0;
      const type = intro ? 'delivery' : pick(state, ['delivery', 'purchase', 'find_person'] as const);
      const offer = newOffer(state, node.id, type, intro, context);
      if (offer) {
        putOffer(state, offer);
        offers.push(offer);
        tried.add(type);
      }
    }
    while (offers.length < publicCount) {
      const remaining = PUBLIC_TYPES.filter(type => !tried.has(type));
      if (!remaining.length) break;
      const type = pick(state, remaining);
      tried.add(type);
      const offer = newOffer(state, node.id, type, false, context);
      if (offer) {
        putOffer(state, offer);
        offers.push(offer);
      }
    }
  }
  const blackOffers = offeredQuests(state, 'frost', true).filter(quest => !quest.chainId);
  const blackTypes = new Set(blackOffers.map(quest => quest.templateId));
  for (let count = blackOffers.length; count < blackMarketCount; count++) {
    const choices = BLACK_MARKET_TYPES.filter(type => !blackTypes.has(type));
    if (!choices.length) break;
    const type = blackTypes.has('contraband') ? pick(state, choices) : 'contraband';
    const offer = newOffer(state, 'frost', type, false, context);
    if (offer) {
      putOffer(state, offer);
      blackTypes.add(type);
    }
  }
}

function activeCount(state: GameState): number {
  return Object.values(state.quests).filter(activeQuest).length;
}

function availableBoard(state: GameState, quest: Quest): boolean {
  if (state.location.kind !== 'town' || state.location.nodeId !== quest.originNodeId) return false;
  return quest.illegal
    ? quest.originNodeId === 'frost' && canUseBlackMarket(state)
    : NODES[quest.originNodeId].facilities.includes('tavern');
}

function setQuestItem(state: GameState, quest: Quest, itemId: ID) {
  state.questItems[quest.id] = { questId: quest.id, itemId, count: quest.quantity };
}

export function acceptQuest(state: GameState, id: ID): string | undefined {
  const quest = state.quests[id];
  if (!quest || quest.status !== 'offered' || state.worldHour > quest.offerExpiryHour) return '这份委托已经不可接取。';
  if (!availableBoard(state, quest)) return '请到发布这份委托的酒馆或黑市接取。';
  if (activeCount(state) >= maxActive) return `同时最多承接 ${maxActive} 份委托。`;
  if (!acceptsLivingTarget(state, quest)) return '目标目前无法按公告约定交接，请查看新公告。';
  if (quest.templateId === 'retrieve' && !quest.special && Object.values(state.quests).some(candidate =>
    activeQuest(candidate) && candidate.templateId === 'retrieve' &&
    !candidate.special && candidate.targetNodeId === quest.targetNodeId)) {
    return '同一座迷宫的普通委托宝箱已被你正在进行的寻宝委托占用。';
  }

  quest.status = 'accepted';
  quest.acceptedHour = state.worldHour;
  quest.deadlineHour = state.worldHour + questDurationHours(quest);
  if (quest.templateId === 'escort' && quest.targetNpcId) joinQuestGuest(state, quest, state.npcs[quest.targetNpcId]);
  if (quest.templateId === 'rescue' && quest.targetNpcId) {
    const npc = state.npcs[quest.targetNpcId];
    npc.nodeId = quest.targetNodeId;
    npc.activity = { kind: 'rest' };
  }
  if ((quest.templateId === 'delivery' || quest.templateId === 'contraband') && quest.itemId) {
    setQuestItem(state, quest, quest.itemId);
  }
  log(state, 'QuestAccepted', `接取了委托「${quest.title}」。`, [quest.id]);
}

function isLiveAccepted(state: GameState, quest: Quest): boolean {
  return quest.status === 'accepted' && quest.deadlineHour !== undefined && state.worldHour <= quest.deadlineHour;
}

export function canDeliverQuest(state: GameState, quest: Quest): string | undefined {
  if (!isLiveAccepted(state, quest)) return '当前没有可以交付的任务物品。';
  const type = quest.templateId;
  if (type !== 'delivery' && type !== 'contraband' && type !== 'purchase') return '这份委托需要完成其他目标。';
  const target = type === 'purchase' ? quest.originNodeId : quest.targetNodeId;
  if (state.location.kind !== 'town' || state.location.nodeId !== target) return `请到${NODES[target].name}交付。`;
  const recipient = quest.targetNpcId && state.npcs[quest.targetNpcId];
  if (!recipient || !npcIsLocal(state, recipient) || recipient.nodeId !== target) return '收件人目前无法确认收货。';
  if (type === 'purchase') {
    if (!quest.itemId || (state.inventory[quest.itemId] ?? 0) < quest.quantity) return '背包中没有足够的指定商品。';
  } else if (!state.questItems[quest.id]) {
    return '任务物品不在队伍中。';
  }
}

function completeObjective(state: GameState, quest: Quest) {
  quest.status = 'objectiveComplete';
  quest.escorting = undefined;
  quest.progress = quest.quantity;
  log(state, 'QuestProgressed', `委托「${quest.title}」的目标已完成，回到发布地报告。`, [quest.id]);
}

export function deliverQuest(state: GameState, id: ID): string | undefined {
  const quest = state.quests[id];
  if (!quest) return '没有这份委托。';
  const blocker = canDeliverQuest(state, quest);
  if (blocker) return blocker;

  if (quest.templateId === 'purchase') removeItem(state, quest.itemId!, quest.quantity);
  else delete state.questItems[id];
  if (quest.templateId === 'contraband') {
    quest.discovered = random(state) < 0.30;
    recordViolation(state, NODES[quest.targetNodeId].region, quest.discovered ? 15 : 0,
      `「${quest.title}」交付时被当地卫兵发现`);
  }
  completeObjective(state, quest);
}

export function questDestination(state: GameState, quest: Quest): ID {
  if (quest.status === 'objectiveComplete' || (quest.templateId === 'kidnapping' && quest.escorting)) return quest.originNodeId;
  if (quest.templateId === 'purchase' && quest.itemId &&
    (state.inventory[quest.itemId] ?? 0) >= quest.quantity) return quest.originNodeId;
  return quest.targetNodeId;
}

function adjustIllegalCompanions(state: GameState) {
  for (const id of [...state.partyIds]) {
    const npc = state.npcs[id];
    const change = npc.personality.includes('正直') ? -12 : npc.personality.includes('逐利') ? 3 : -3;
    changeAffinity(state, id, change, '秘密运送');
  }
}

export function reportQuest(state: GameState, id: ID): string | undefined {
  const quest = state.quests[id];
  if (!quest || quest.status !== 'objectiveComplete' || quest.settled ||
      quest.deadlineHour === undefined || state.worldHour > quest.deadlineHour) return '这份委托还不能报告。';
  if (!availableBoard(state, quest)) return '请回到发布这份委托的酒馆或黑市报告。';
  const region = NODES[quest.originNodeId].region;
  if (!quest.illegal && state.wanted[region] >= 80) return '当地通缉达到 80，需先清缴罚款。';
  if (['retrieve', 'collect_debt', 'theft'].includes(quest.templateId) && !state.questItems[id]) return '未携带这份委托应交回的物品。';
  const clockmakerRescued = quest.chainId?.startsWith('clockmaker:') && quest.chainStep === 3;
  const gift = clockmakerRescued ? awardLoot(state, 'clock_charm') : undefined;
  if (gift?.unclaimed) return '队伍需要为定针护符腾出背包空间。';

  quest.status = 'reported';
  quest.settled = true;
  delete state.questItems[id];
  const shares = shareGold(state, quest.rewardGold);
  state.gold += quest.reimbursement;
  grantXP(state, quest.rewardXP);
  if (quest.illegal) {
    adjustAlignment(state, -5);
    state.underworldReputation = clamp(state.underworldReputation + 5, 0, 100);
    adjustIllegalCompanions(state);
  } else {
    adjustAlignment(state, 3);
    adjustReputation(state, region, 4);
    changeAffinity(state, quest.issuerId, 8, '委托完成');
  }
  if (quest.special) {
    state.eventFlags.nightWatcherCompleted = true;
    log(state, 'LifeEvent', '守夜人授予你「青石守望者」的称号。', [quest.id]);
  }
  const reimbursement = quest.reimbursement ? `你收到进货补偿 ${quest.reimbursement} G。` : '';
  const payment = shares.length ? `分配报酬 ${quest.rewardGold} G（${goldShareText(shares)}）。` : '';
  log(state, 'QuestReported', `「${quest.title}」顺利结案，获得 ${quest.rewardXP} 潜能。${payment}${reimbursement}`, [quest.id]);
  if (gift?.awards.length) {
    log(state, 'LifeEvent', `制钟师索伦拿出亲手制成的礼物。${lootAwardText('clock_charm', gift.awards)}。`, [CLOCKMAKER_ID, id]);
  }
  offerFollowUp(state, quest);
  offerNightWatcher(state);
}

function returnNpcHome(state: GameState, npc: NPC) {
  if (!startNpcRoute(state, npc, npc.homeNodeId, 'travel')) npc.activity = { kind: 'rest' };
}

function releaseQuestGuest(state: GameState, quest: Quest) {
  if (!quest.targetNpcId) return;
  const npc = state.npcs[quest.targetNpcId];
  if (!npc?.alive) return;
  if (quest.templateId === 'escort' && quest.escorting) {
    npc.nodeId = state.location.kind === 'town' ? state.location.nodeId : state.recentTown;
    npc.activity = { kind: 'rest' };
    log(state, 'QuestGuestLeft', `${npc.name}结束同行，在${NODES[npc.nodeId].name}歇脚。`, [npc.id, quest.id]);
  } else if (quest.templateId === 'rescue' && quest.status === 'accepted' && npc.nodeId === quest.targetNodeId) {
    returnNpcHome(state, npc);
    log(state, 'QuestAlternate', `${npc.name}另寻旅客护送，沿道路返回${NODES[npc.homeNodeId].name}。`, [npc.id, quest.id]);
  }
}

function failQuest(state: GameState, quest: Quest, status: 'expired' | 'abandoned', reason: string) {
  if (!activeQuest(quest) || quest.settled) return;
  const region = NODES[quest.originNodeId].region;
  const amount = Math.ceil(quest.rewardGold / 2);
  releaseQuestGuest(state, quest);
  quest.status = status;
  quest.escorting = undefined;
  quest.settled = true;
  delete state.questItems[quest.id];
  state.debts[quest.id] = { regionId: region, amount, createdHour: state.worldHour, escalated: false };
  adjustReputation(state, region, -5);
  changeAffinity(state, quest.issuerId, -10, '委托未履行');
  log(state, status === 'expired' ? 'QuestExpired' : 'QuestAbandoned',
    `「${quest.title}」${reason}，产生 ${amount}G 违约债。`, [quest.id]);
  updateLaw(state);
}

export function abandonQuest(state: GameState, id: ID): string | undefined {
  const quest = state.quests[id];
  if (!quest || !activeQuest(quest) || quest.settled) return '只有正在进行的委托可以放弃。';
  failQuest(state, quest, 'abandoned', '已放弃');
  offerNightWatcher(state);
}

export function expireQuests(state: GameState) {
  let expiredActive = false;
  let expiredOffer = false;
  for (const quest of Object.values(state.quests)) {
    if (quest.status === 'offered' && state.worldHour > quest.offerExpiryHour) {
      quest.status = 'expired';
      quest.settled = true;
      expiredOffer = true;
    } else if (activeQuest(quest) && quest.deadlineHour !== undefined && state.worldHour > quest.deadlineHour) {
      failQuest(state, quest, 'expired', '已超期');
      expiredActive = true;
    }
  }
  if (expiredOffer) refreshOffers(state);
  if (expiredActive) offerNightWatcher(state);
}

export function nextQuestBoundary(state: GameState): number | undefined {
  let result = Infinity;
  for (const quest of Object.values(state.quests)) {
    if (quest.status === 'offered' && !quest.special) result = Math.min(result, quest.offerExpiryHour + 1);
    if (activeQuest(quest) && quest.deadlineHour !== undefined) result = Math.min(result, quest.deadlineHour + 1);
  }
  return result === Infinity ? undefined : result;
}

function dungeonQuests(state: GameState, type: 'hunt' | 'retrieve') {
  return Object.values(state.quests).filter(quest =>
    isLiveAccepted(state, quest) && quest.templateId === type && quest.targetNodeId === state.location.nodeId);
}

export function activeHuntQuest(state: GameState, floor = state.location.floor): Quest | undefined {
  return dungeonQuests(state, 'hunt').find(quest => quest.targetFloor === floor);
}

export function activeRelicQuest(state: GameState, floor = state.location.floor, special = false): Quest | undefined {
  return dungeonQuests(state, 'retrieve').find(quest =>
    quest.targetFloor === floor && Boolean(quest.special) === special);
}

export function markHuntWins(state: GameState, enemyIds: ID[], questId?: ID) {
  if (state.location.kind !== 'dungeon') return;
  const targets = dungeonQuests(state, 'hunt').filter(quest => !questId || quest.id === questId);
  for (const enemyId of enemyIds) {
    const quest = targets.find(candidate => candidate.targetEntityId === enemyId && candidate.status === 'accepted');
    if (!quest) continue;
    quest.progress++;
    if (quest.progress >= quest.quantity) completeObjective(state, quest);
    else log(state, 'QuestProgressed', `「${quest.title}」讨伐进度 ${quest.progress}/${quest.quantity}。`, [quest.id]);
  }
}

export function collectQuestRelic(state: GameState, id: ID): string | undefined {
  const quest = state.quests[id];
  if (!quest || !isLiveAccepted(state, quest) || quest.templateId !== 'retrieve' ||
      state.location.kind !== 'dungeon' || quest.targetNodeId !== state.location.nodeId ||
      quest.targetFloor !== state.location.floor || !quest.itemId) return '当前没有对应的可收集任务遗物。';
  setQuestItem(state, quest, quest.itemId);
  completeObjective(state, quest);
}

export function nextEscortQuest(state: GameState): Quest | undefined {
  if (state.location.kind !== 'town') return undefined;
  return Object.values(state.quests).find(quest =>
    isLiveAccepted(state, quest) && quest.templateId === 'escort' && quest.escorting &&
    quest.targetNodeId === state.location.nodeId && quest.targetNpcId && state.npcs[quest.targetNpcId]?.alive);
}

export function finishEscort(state: GameState, id: ID, won: boolean) {
  const quest = state.quests[id];
  if (!quest || !isLiveAccepted(state, quest) || quest.templateId !== 'escort' || !quest.escorting || !quest.targetNpcId) return;
  const npc = state.npcs[quest.targetNpcId];
  if (!won || !npc?.alive) {
    failQuest(state, quest, 'abandoned', '因护送中止而失败');
    return;
  }
  npc.nodeId = quest.targetNodeId;
  npc.activity = { kind: 'rest' };
  changeAffinity(state, npc.id, 5, '安全护送');
  log(state, 'QuestGuestLeft', `${npc.name}平安抵达${NODES[npc.nodeId].name}，向队伍告别。`, [npc.id, id]);
  completeObjective(state, quest);
}

export function queryIntel(state: GameState, id: ID): string | undefined {
  const quest = state.quests[id];
  const node = NODES[state.location.nodeId];
  if (state.location.kind !== 'town' || !node.facilities.includes('info')) return '请在情报所调查委托。';
  if (!quest || !activeQuest(quest)) return '只有已经接取的委托可查询线索。';
  if (quest.intel) return '这条线索已经记录在日志中。';
  if (state.gold < intelGold) return `查询线索需要 ${intelGold}G。`;

  state.gold -= intelGold;
  quest.intel = true;
  const floor = quest.targetFloor ? `第 ${quest.targetFloor} 层有目标迹象。` : '';
  const target = quest.targetNpcId && state.npcs[quest.targetNpcId];
  const recipient = target ? `可找${target.name}询问。` : '';
  log(state, 'IntelQueried', `「${quest.title}」的目标地在${NODES[quest.targetNodeId].name}。${floor}${recipient}`, [quest.id]);
}

export function nightWatcherQuest(state: GameState): Quest | undefined {
  return offeredQuests(state, 'oak').find(quest => quest.special);
}

export function offerNightWatcher(state: GameState) {
  if (state.location.kind !== 'town' || state.location.nodeId !== 'oak' ||
      state.eventFlags[NIGHT_WATCHER_FLAG] || state.regionalReputation.river < 20 ||
      activeCount(state) >= maxActive) return;
  if (Object.values(state.quests).filter(quest => quest.status === 'reported' && !quest.illegal).length < 3) return;
  const issuer = anchoredResident(state, 'oak');
  if (!issuer) return;

  const id = `quest-${state.nextQuestId++}`;
  state.quests[id] = {
    id, templateId: 'retrieve', title: '守夜人的委托', description: '守夜人请你到苔石洞深层，寻回他藏在独立宝箱里的旧印。',
    issuerId: issuer.id, originNodeId: 'oak', targetNodeId: 'cave', itemId: 'relic', targetFloor: 2,
    quantity: 1, status: 'offered', risk: 2, illegal: false, progress: 0, offerExpiryHour: Number.MAX_SAFE_INTEGER,
    rewardGold: 100, rewardXP: 45, reimbursement: 0, discovered: false, settled: false, special: true,
  };
  state.eventFlags[NIGHT_WATCHER_FLAG] = true;
  log(state, 'LifeEvent', '白橡镇的守夜人拿出了一封只给你的委托。', [id]);
}

export function declineNightWatcher(state: GameState): string | undefined {
  const quest = nightWatcherQuest(state);
  if (state.location.kind !== 'town' || state.location.nodeId !== 'oak' || !quest) return '这里没有待回应的特殊委托。';
  quest.status = 'abandoned';
  quest.settled = true;
  log(state, 'LifeEvent', '你婉拒了守夜人的委托。', [quest.id]);
}

const OBJECTIVE_ACTIONS: Partial<Record<QuestType, string>> = {
  find_person: '确认近况', collect_debt: '交涉欠款', capture: '尝试拘捕', rescue: '开始救援',
  theft: '处理窃取委托', kidnapping: '处理绑架委托', assassination: '处理暗杀委托',
};

export function questObjectiveAction(state: GameState, quest: Quest): { label: string; reason?: string } | undefined {
  const label = OBJECTIVE_ACTIONS[quest.templateId];
  if (!label || !isLiveAccepted(state, quest)) return;
  if (state.ending || state.combat || state.guard || (state.travel && state.travel.paused !== 'town')) {
    return { label, reason: '请先处理眼前的情况。' };
  }
  const target = quest.targetNpcId ? state.npcs[quest.targetNpcId] : undefined;
  if (!target?.alive || target.hp <= 0) return { label, reason: '目标已经无法回应。' };

  if (quest.templateId === 'rescue') {
    if (quest.escorting) return { label: '护送出地城', reason: '请原路返回入口并离开地下城。' };
    if (state.location.kind !== 'dungeon' || state.location.nodeId !== quest.targetNodeId ||
        state.location.floor !== quest.targetFloor) {
      return { label, reason: `前往${NODES[quest.targetNodeId].name}第 ${quest.targetFloor} 层。` };
    }
    return { label };
  }

  if (quest.templateId === 'kidnapping' && quest.escorting) {
    return {
      label: '完成黑市交接',
      reason: availableBoard(state, quest) ? undefined : `返回${NODES[quest.originNodeId].name}的黑市。`,
    };
  }

  if (state.location.kind !== 'town' || state.location.nodeId !== quest.targetNodeId ||
      target.nodeId !== quest.targetNodeId || target.status !== 'alive' || isNpcDetained(state, target.id)) {
    return { label, reason: `请到${NODES[quest.targetNodeId].name}找${target.name}。` };
  }
  return { label };
}

export function onNpcInteraction(state: GameState, npcId: ID) {
  for (const quest of Object.values(state.quests)) {
    if (quest.templateId === 'find_person' && quest.targetNpcId === npcId &&
        questObjectiveAction(state, quest)?.reason === undefined && isLiveAccepted(state, quest)) {
      completeObjective(state, quest);
    }
  }
}

function markFictionalCrime(state: GameState, quest: Quest, type: keyof typeof DETECTION_RISK) {
  quest.discovered = random(state) < DETECTION_RISK[type];
  const wanted = type === 'theft' ? 25 : type === 'kidnapping' ? 35 : 45;
  recordViolation(state, NODES[quest.targetNodeId].region, quest.discovered ? wanted : 0, `「${quest.title}」被当地卫兵查获`);
}

export function actQuestObjective(state: GameState, id: ID, advanceTime: (state: GameState, hours: number) => void): string | undefined {
  const quest = state.quests[id];
  const action = quest && questObjectiveAction(state, quest);
  if (!quest || !action) return '这份委托现在没有可执行的交互。';
  if (action.reason) return action.reason;
  const target = state.npcs[quest.targetNpcId!];

  switch (quest.templateId) {
    case 'find_person':
      log(state, 'QuestDialogue', `${target.name}亲口确认了近况。`, [id, target.id]);
      onNpcInteraction(state, target.id);
      break;
    case 'collect_debt': {
      const amount = Math.min(18, target.gold);
      target.gold -= amount;
      setQuestItem(state, quest, quest.itemId ?? 'parcel');
      const result = amount ? `交出 ${amount}G 欠款，款项装入委托封袋` : '交出一份可以核验的清偿凭据';
      log(state, 'QuestDialogue', `${target.name}${result}。`, [id, target.id]);
      completeObjective(state, quest);
      break;
    }
    case 'capture':
      log(state, 'QuestEncounter', `向通缉对象${target.name}宣读了悬赏公告，交战开始。`, [id, target.id]);
      return startNpcCombat(state, target.id, { type: 'quest', questId: id });
    case 'rescue':
      joinQuestGuest(state, quest, target);
      log(state, 'QuestEncounter', `你解开了${target.name}的束缚。守在附近的敌人围了上来，护住同行者！`, [id, target.id]);
      return startCombat(state, ['bandit', 'skeleton'], { type: 'quest', questId: id });
    case 'theft':
      markFictionalCrime(state, quest, 'theft');
      changeAffinity(state, target.id, -10, '委托事件');
      setQuestItem(state, quest, quest.itemId ?? 'parcel');
      completeObjective(state, quest);
      break;
    case 'kidnapping':
      if (quest.escorting) {
        target.nodeId = quest.originNodeId;
        target.activity = { kind: 'rest' };
        state.eventFlags[`custody:${target.id}`] = true;
        log(state, 'QuestProgressed', `黑市完成了对${target.name}的交接。`, [id, target.id]);
        completeObjective(state, quest);
      } else {
        markFictionalCrime(state, quest, 'kidnapping');
        changeAffinity(state, target.id, -20, '委托事件');
        quest.escorting = true;
        log(state, 'QuestProgressed', `${target.name}已列入跟随标记，需返回发布地交接。`, [id, target.id]);
      }
      break;
    case 'assassination':
      markFictionalCrime(state, quest, 'assassination');
      completeObjective(state, quest);
      loseCompanion(state, target.id, '在虚构黑市委托中丧生');
      onNpcDeath(state, target.id);
      break;
  }
  advanceTime(state, OBJECTIVE_HOURS);
}

export function resolveQuestBattle(state: GameState, id: ID, outcome: BattleOutcome) {
  const quest = state.quests[id];
  if (!quest || !isLiveAccepted(state, quest) || !quest.targetNpcId) return;
  const target = state.npcs[quest.targetNpcId];
  if (!target?.alive || (quest.templateId !== 'capture' && quest.templateId !== 'rescue')) return;
  if (outcome !== 'victory') {
    failQuest(state, quest, 'abandoned', '在交战中失败');
    return;
  }
  if (quest.templateId === 'capture') {
    state.eventFlags[`custody:${target.id}`] = true;
    target.hp = Math.max(1, target.hp);
    target.activity = { kind: 'rest' };
    log(state, 'QuestProgressed', `${target.name}已被当地卫兵拘捕。`, [id, target.id]);
    completeObjective(state, quest);
    return;
  }
  if (!quest.escorting) joinQuestGuest(state, quest, target);
  log(state, 'QuestProgressed', `已经救出${target.name}，请原路护送离开地下城。`, [id, target.id]);
}

export function completeRescuesAtExit(state: GameState) {
  for (const quest of Object.values(state.quests)) {
    if (quest.templateId !== 'rescue' || !quest.escorting || quest.targetNodeId !== state.location.nodeId ||
        state.location.kind !== 'dungeon' || state.location.floor || !isLiveAccepted(state, quest)) continue;
    const npc = quest.targetNpcId ? state.npcs[quest.targetNpcId] : undefined;
    if (!npc?.alive) continue;
    returnNpcHome(state, npc);
    changeAffinity(state, npc.id, 8, '安全救援');
    log(state, 'QuestGuestLeft', `已安全护送${npc.name}离开地下城，${npc.name}踏上回乡的路。`, [quest.id, npc.id]);
    completeObjective(state, quest);
  }
}

function closeUnavailableQuest(state: GameState, quest: Quest, reason: string) {
  releaseQuestGuest(state, quest);
  quest.status = quest.status === 'offered' ? 'expired' : 'abandoned';
  quest.settled = true;
  quest.escorting = undefined;
  delete state.questItems[quest.id];
  log(state, 'QuestUnavailable', `「${quest.title}」因${reason}终止，未产生违约债。`, [quest.id]);
}

export function normalizeLegacyEscortGuests(state: GameState) {
  for (const quest of Object.values(state.quests)) {
    if (quest.templateId !== 'escort' || (quest.status !== 'offered' && quest.status !== 'accepted') || quest.escorting) continue;
    const previous = quest.targetNpcId ? state.npcs[quest.targetNpcId] : undefined;
    const local = previous && previous.nodeId === quest.originNodeId;
    // Old offers named a non-recruitable contact at the destination.
    if (quest.status === 'offered' && previous?.recruitable) continue;
    const traveler = local && acceptsLivingTarget(state, quest) ? previous
      : localEscortCandidates(state, offerContext(state), quest.originNodeId, quest.issuerId)[0];
    if (!traveler) {
      closeUnavailableQuest(state, quest, '出发地没有仍在等候的旅客');
      continue;
    }
    setEscortTraveler(quest, traveler);
    if (quest.status === 'accepted') joinQuestGuest(state, quest, traveler);
  }
}

export function onNpcDeath(state: GameState, npcId: ID) {
  for (const quest of Object.values(state.quests)) {
    if (quest.status !== 'offered' && !activeQuest(quest)) continue;
    if ((quest.targetNpcId === npcId && quest.status !== 'objectiveComplete' && quest.templateId !== 'purchase') ||
        (npcId === CLOCKMAKER_ID && quest.chainId?.startsWith('clockmaker:') && quest.chainStep !== 3)) {
      const guest = quest.escorting && (quest.templateId === 'escort' || quest.templateId === 'rescue');
      closeUnavailableQuest(state, quest, guest ? `${state.npcs[npcId].name}在同行中遇难` : '关键人物离世');
      continue;
    }
    if (quest.issuerId !== npcId) continue;
    const replacement = anchoredResident(state, quest.originNodeId);
    if (!replacement) {
      closeUnavailableQuest(state, quest, '发布人离世且无人能够代收');
      continue;
    }
    quest.issuerId = replacement.id;
    if (quest.templateId === 'purchase') {
      quest.targetNpcId = replacement.id;
      quest.description = `购得 ${quest.quantity} 份${ITEMS[quest.itemId!].name}后交给接手委托的${replacement.name}。`;
    }
    log(state, 'QuestAlternate', `${replacement.name}接手了「${quest.title}」的交接。`, [quest.id, replacement.id]);
  }
}

function clockmakerFollowUp(state: GameState, parent: Quest): Quest | undefined {
  const target = state.npcs[CLOCKMAKER_ID];
  const issuer = anchoredResident(state, parent.originNodeId);
  const stage = (parent.chainStep ?? 0) + 1;
  if (!target?.alive || !issuer || stage > 3) return;
  if (stage === 1 && (NODES[target.nodeId]?.kind !== 'town' || questReservesNpc(state, target.id))) return;
  const type: QuestType = stage === 1 ? 'delivery' : stage === 2 ? 'retrieve' : 'rescue';
  const destination = stage === 1 ? target.nodeId : 'ruin';
  const days = roundTripDays(parent.originNodeId, destination);
  const risk = templates[type].risk;
  const title = ['齿轮的去处', '沉钟下的线索', '救出制钟师'][stage - 1];
  const description = [
    `把铜齿轮交给${NODES[destination].name}的制钟师索伦。`,
    '到古钟遗迹调查索伦留下的刻痕，从委托宝箱取回实物证据。',
    '经调查确认索伦被困在古钟遗迹第二层。战胜看守后，请把他安全带出。',
  ][stage - 1];
  return {
    id: `quest-${state.nextQuestId++}`, title, description,
    templateId: type, issuerId: issuer.id, originNodeId: parent.originNodeId, targetNodeId: destination,
    targetNpcId: stage === 2 ? undefined : target.id, targetFloor: stage === 1 ? undefined : stage === 2 ? 3 : 2,
    itemId: stage === 1 ? 'clock_gear' : stage === 2 ? 'relic' : undefined,
    quantity: 1, status: 'offered', risk, illegal: false, progress: 0, offerExpiryHour: state.worldHour + offerHours,
    discovered: false, settled: false, rewardGold: 12 + 8 * days + 15 * risk, rewardXP: 15 + 12 * risk + 3 * days,
    reimbursement: 0, chainId: parent.chainId ?? `clockmaker:${parent.id}`, chainStep: stage, parentQuestId: parent.id,
  };
}

function offerFollowUp(state: GameState, parent: Quest) {
  if (parent.special) return;

  let offer: Quest | undefined;
  if (parent.chainId?.startsWith('clockmaker:')) {
    offer = clockmakerFollowUp(state, parent);
  } else if (parent.chainId && parent.chainStep === 1) {
    const next = parent.illegal ? 'contraband' : 'escort';
    offer = newOffer(state, parent.originNodeId, next);
    if (offer) {
      offer.chainId = parent.chainId;
      offer.chainStep = 2;
      offer.parentQuestId = parent.id;
    }
  } else if (!parent.chainId) {
    const reputation = parent.illegal ? state.underworldReputation : state.regionalReputation[NODES[parent.originNodeId].region];
    if (reputation < CHAIN_THRESHOLD ||
        Object.values(state.quests).some(quest => quest.chainId && quest.illegal === parent.illegal &&
          (quest.status === 'offered' || activeQuest(quest))) ||
        random(state) >= CHAIN_CHANCE) return;
    if (!parent.illegal && !state.eventFlags.clockmakerChainOffered) {
      offer = clockmakerFollowUp(state, parent);
      if (offer) state.eventFlags.clockmakerChainOffered = true;
    }
    if (!offer) {
      const first = parent.illegal ? 'theft' : 'find_person';
      offer = newOffer(state, parent.originNodeId, first);
      if (offer) {
        offer.chainId = `${parent.illegal ? 'shadow' : 'honor'}:${parent.id}`;
        offer.chainStep = 1;
        offer.parentQuestId = parent.id;
      }
    }
  }
  if (!offer) return;
  putOffer(state, offer);
  log(state, 'QuestChainOffered', `收到可以婉拒的后续委托「${offer.title}」。`, [parent.id, offer.id]);
}

export function declineChain(state: GameState, id: ID): string | undefined {
  const quest = state.quests[id];
  if (!quest?.chainId || quest.status !== 'offered' || !availableBoard(state, quest)) return '没有可以婉拒的后续委托。';
  quest.status = 'abandoned';
  quest.settled = true;
  log(state, 'QuestChainDeclined', `你婉拒了后续委托「${quest.title}」。`, [quest.id]);
}
