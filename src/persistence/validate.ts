import { validateTraits } from './trait-validation';
import type { Actor, Descendant, DynastyArchive, GameState, LifeEnding, Location, NPC, Region } from '../core/types';
import questTemplates from '../content/quest-templates.json';
import travelRules from '../content/npc-travel.json';
import { equilibriumStock, isCommodity, supplyStatus } from '../core/economy';
import { MARKET_SCALE } from '../systems/commodity-market';
import { itemReportLimit, marketReportLimit } from '../content/npc-intelligence.json';
import { itemIntelAvailable } from '../systems/item-intelligence';
import { BALANCE, ITEMS, ORIGINS, REGIONS, SKILLS, SPELLS } from '../content/catalog';
import { isRoadEncounter } from '../content/ecology';
import { itemSlot } from '../core/equipment';
import { activeQuest, maxStamina, npcQuestLocks } from '../core/shared';
import { dungeonLayouts, dungeonFloor, isDungeonBoss, validateDungeonPosition } from '../systems/dungeon';
import { validatePolitics } from '../systems/politics';
import { validateWarfare } from '../systems/warfare-validation';
import { INCIDENT_HOURS, MAX_ROAD_DELAY, validIncidentEnemies } from '../systems/road-incidents';
import { FAMILY, MONTH } from '../systems/childhood';
import { validateBounties } from '../systems/bounties';
import { validateWorldSimulation } from '../systems/world-events';
import { worldEdge, worldEdges, worldNodes } from '../world/access';
import { validateWorldSnapshot } from '../world/generation';
import type { WorldSnapshot } from '../world/world-types';

type Fields = Record<string, unknown>;
type LegacyRegion = Extract<Region, 'river' | 'north'>;
type LegacyEquipment = Partial<Record<'weapon' | 'armor' | 'accessory', string>>;
export type LegacyActor = Omit<Actor, 'equipment' | 'skills' | 'sp'> & { equipment: LegacyEquipment; lifetimeXP?: number };
export type LegacyNPC = Omit<NPC, 'equipment' | 'skills' | 'sp'> & { equipment: LegacyEquipment; lifetimeXP?: number };
type LegacyActors = { player: LegacyActor; npcs: Record<string, LegacyNPC> };
export type LegacyGameState = Omit<
  GameState, 'schemaVersion' | 'regionalReputation' | 'wanted' | 'houses' | 'partner' | 'settings' | 'dynasty' | 'player' | 'npcs'
> & LegacyActors & {
  schemaVersion: 1;
  regionalReputation: Record<LegacyRegion, number>;
  wanted: Record<LegacyRegion, number>;
};

type P1Region = Extract<Region, 'river' | 'north' | 'west' | 'coast'>;
export type P1GameState = Omit<GameState, 'schemaVersion' | 'regionalReputation' | 'wanted' | 'dynasty' | 'player' | 'npcs'> & LegacyActors & {
  schemaVersion: 2;
  regionalReputation: Record<P1Region, number>;
  wanted: Record<P1Region, number>;
};

interface SaveRules {
  version: number;
  regions: ReadonlySet<string>;
  questTypes: ReadonlySet<string>;
  maxActive: number;
  statCap: number;
  nodeIds?: ReadonlySet<string>;
  floorLimits?: Readonly<Record<string, number>>;
  reputationSizes: readonly number[];
  world?: WorldSnapshot;
}

const forbiddenKeys = new Set(['__proto__', 'prototype', 'constructor']);
const statKeys = ['STR', 'AGI', 'INT', 'SPI'];
const questStatuses = new Set(['offered', 'accepted', 'objectiveComplete', 'reported', 'expired', 'abandoned']);
const personalities = new Set(['正直', '逐利', '勇敢', '谨慎', '重情']);
const travelPurposes = new Set(['visit', 'explore', 'trade', 'seek_work', 'return_home', 'avoid_danger', 'quest']);
const journeyKinds = new Set(['departure', 'arrival', 'return_home', 'interrupted', 'rerouted', 'cancelled', 'incident', 'rescued']);
const incidentOutcomes = new Set(['avoided', 'escaped', 'victory', 'injured', 'robbed', 'delayed', 'killed']);
const intelStatuses = new Set(['resident', 'work', 'rest', 'travel', 'party', 'detained', 'unavailable', 'dead', 'interrupted']);
const legacyEndingTypes = new Set(['retirement', 'death']);
const currentEndingTypes = new Set([...legacyEndingTypes, 'old_age', 'ennobled', 'underworld', 'guardian', 'spirit_destroyed']);
const p0NodeIds = new Set(['home', 'oak', 'port', 'iron', 'frost', 'cave', 'ruin']);
const p0Floors = { cave: 2, ruin: 3 };
const p0QuestTypes = new Set(['delivery', 'purchase', 'hunt', 'retrieve', 'escort', 'contraband']);
const legacyRules: SaveRules = {
  version: 1,
  regions: new Set(['river', 'north']),
  questTypes: p0QuestTypes,
  maxActive: 3,
  statCap: 40,
  nodeIds: p0NodeIds,
  floorLimits: p0Floors,
  reputationSizes: [2],
};
const p1Rules: SaveRules = {
  version: 2,
  regions: new Set(['river', 'north', 'west', 'coast']),
  questTypes: new Set([...p0QuestTypes, 'find_person', 'collect_debt', 'capture', 'rescue', 'theft', 'kidnapping', 'assassination']),
  maxActive: 8,
  statCap: 80,
  nodeIds: new Set([...p0NodeIds, 'willow', 'cedar', 'thorn', 'brine', 'harbor', 'grove', 'tide']),
  floorLimits: { ...p0Floors, grove: 3, tide: 3 },
  reputationSizes: [2, 4],
};
const currentRules: SaveRules = {
  version: BALANCE.schemaVersion,
  regions: new Set(Object.keys(REGIONS)),
  questTypes: new Set(Object.keys(questTemplates)),
  maxActive: BALANCE.quests.p1MaxActive,
  statCap: BALANCE.training.specialistCap,
  reputationSizes: [2, 4, 5],
};

function fields(value: unknown): value is Fields {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown): value is string {
  return typeof value === 'string';
}

function id(value: unknown): value is string {
  return text(value) && value.length > 0 && !forbiddenKeys.has(value);
}

function flag(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

function integer(value: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

function town(value: unknown, rules: SaveRules): boolean {
  return node(value, rules) && worldNodes(rules)[value].kind === 'town';
}

function node(value: unknown, rules: SaveRules): value is string {
  return id(value) && Object.hasOwn(worldNodes(rules), value) && (rules.nodeIds?.has(value) ?? true);
}

function itemType(value: string) {
  return Object.hasOwn(ITEMS, value) ? ITEMS[value].type : undefined;
}

function floorLimit(nodeId: string, rules: SaveRules): number {
  return rules.floorLimits?.[nodeId] ?? dungeonLayouts(rules.world)[nodeId]?.length ?? 0;
}

function idList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(id);
}

function dictionary(value: unknown, entry: (value: unknown, key: string) => boolean): value is Fields {
  return fields(value) && Object.entries(value).every(([key, item]) => id(key) && entry(item, key));
}

function location(value: unknown, seed: number, rules: SaveRules): boolean {
  if (!fields(value) || !node(value.nodeId, rules)) return false;
  if (value.kind === 'town') {
    return town(value.nodeId, rules) && value.floor === undefined && value.x === undefined && value.y === undefined;
  }
  if (value.kind !== 'dungeon' || !Object.hasOwn(dungeonLayouts(rules.world), value.nodeId)) return false;
  if (value.floor !== undefined && !integer(value.floor, 1, floorLimit(value.nodeId, rules))) return false;
  return validateDungeonPosition(value as Location, seed, rules.world);
}

// Only a completed stop with another connected leg can be resumed. Never accept
// a saved interruption, a bypass flag, or progress on a future leg.
function townStopover(state: Fields, rules: SaveRules): boolean {
  const route = state.travel;
  if (route === undefined) return true;
  if (rules.version !== currentRules.version || state.ending !== undefined ||
      !fields(state.location) || state.location.kind !== 'town' || state.location.nodeId !== state.recentTown ||
      !fields(route) || route.paused !== 'town' || route.bypassGuard !== undefined ||
      route.merchant !== undefined || route.merchantChecked !== undefined ||
      route.meeting !== undefined || route.waiting !== undefined || route.metIds !== undefined || route.turnBack !== undefined ||
      route.returning !== undefined || route.escortIds !== undefined) return false;
  const { path, segments, edgeIndex } = route;
  const nodes = worldNodes(rules);
  if (!idList(path) || path.length > Object.keys(nodes).length || new Set(path).size !== path.length ||
      !path.every(place => node(place, rules)) || !Array.isArray(segments) || segments.length !== path.length - 1 ||
      !integer(edgeIndex, 0, segments.length - 2) || path[edgeIndex + 1] !== state.location.nodeId) return false;
  const classic = fields(state.settings) && state.settings.expandedArsenal === false;
  return segments.every((segment, i) => {
    const edge = worldEdge(rules, path[i], path[i + 1]);
    if (!edge || !fields(segment) || segment.from !== path[i] || segment.to !== path[i + 1] ||
        segment.hours !== edge.hours || segment.elapsed !== (i <= edgeIndex ? edge.hours : 0) ||
        !idList(segment.encounter) || segment.resolved !== (i <= edgeIndex && segment.encounter.length > 0)) return false;
    if (!segment.encounter.length) return true;
    if (classic) return segment.encounter.length <= 2 &&
      segment.encounter.every(enemy => ['bandit', 'skeleton', 'rat', 'wolf'].includes(enemy));
    return isRoadEncounter(nodes[path[i + 1]].region, segment.encounter);
  });
}

function equipment(value: unknown, version: number): boolean {
  if (version < 3) {
    return dictionary(value, (item, slot) =>
      (slot === 'weapon' || slot === 'armor' || slot === 'accessory') && id(item) && itemType(item) === slot);
  }
  if (!dictionary(value, (itemId, slot) => {
    if (!id(itemId) || !Object.hasOwn(ITEMS, itemId)) return false;
    return itemSlot(ITEMS[itemId]) === slot;
  })) return false;
  return !id(value.mainHand) || !ITEMS[value.mainHand].twoHanded || value.offHand === undefined;
}

function actor(value: unknown, rules: SaveRules): value is Fields {
  if (!fields(value) || !fields(value.stats)) return false;
  const stats = value.stats;
  return id(value.id) && text(value.name) && value.name.trim().length > 0 &&
    integer(value.birthHour, Number.MIN_SAFE_INTEGER) && id(value.origin) && Object.hasOwn(ORIGINS, value.origin) &&
    text(value.gender) && text(value.appearance) &&
    statKeys.every(stat => integer(stats[stat], 1, rules.statCap)) &&
    integer(value.hp) && integer(value.mp) && integer(value.fatigue, 0, 100) &&
    (value.travelCostFraction === undefined || integer(value.travelCostFraction, 0, 99)) &&
    (value.travelFatigueFraction === undefined || integer(value.travelFatigueFraction, 0, 99)) &&
    (!Object.hasOwn(value, 'lifetimeXP') || (rules.version <= 2 && integer(value.lifetimeXP))) &&
    integer(value.potential) &&
    equipment(value.equipment, rules.version) &&
    idList(value.spells) && new Set(value.spells).size === value.spells.length &&
    value.spells.every(spell => rules.version < 3 ? Object.hasOwn(SPELLS, spell) : SKILLS[spell]?.kind === 'spell') &&
    flag(value.alive) &&
    (value.lifespanHour === undefined || integer(value.lifespanHour)) &&
    (value.traits === undefined || (Array.isArray(value.traits) && value.traits.every(t => fields(t) && id(t.id)))) &&
    (value.sp === undefined || integer(value.sp, 0, maxStamina(value as unknown as Actor))) &&
    (value.trapTraining === undefined || flag(value.trapTraining)) &&
    (value.stealthLevel === undefined || integer(value.stealthLevel, 0, BALANCE.stealth.training.maxLevel)) &&
    (value.skills === undefined || (idList(value.skills) && new Set(value.skills).size === value.skills.length &&
      value.skills.every(skill => SKILLS[skill]?.kind === 'physical')));
}

function travelPurpose(value: unknown): boolean {
  return id(value) && travelPurposes.has(value);
}

function npcActivity(value: unknown, rules: SaveRules, worldHour: number, travelingFrom?: string): boolean {
  if (!fields(value) || !id(value.kind) || !['work', 'travel', 'rest', 'quest'].includes(value.kind)) return false;
  const { path, edgeIndex, arrivalHour, purpose, originId, destinationId, departureHour, estimatedArrivalHour,
    lastEvaluationHour, replans } = value;
  const legacy = [purpose, originId, destinationId, departureHour, estimatedArrivalHour, lastEvaluationHour, replans, value.road, value.delayHours]
    .every(field => field === undefined);
  if (travelingFrom === undefined) {
    return value.kind !== 'travel' && legacy && path === undefined && edgeIndex === undefined && arrivalHour === undefined;
  }
  if ((value.kind !== 'travel' && value.kind !== 'quest') || !idList(path) || !integer(edgeIndex, 0, path.length - 2) ||
      path[edgeIndex] !== travelingFrom || !integer(arrivalHour, worldHour + 1) || new Set(path).size !== path.length ||
      !path.every(point => node(point, rules)) || !town(path.at(-1), rules)) return false;

  let elapsed = 0, segment = 0, remaining = 0;
  for (let index = 0; index < path.length - 1; index++) {
    const road = worldEdge(rules, path[index], path[index + 1]);
    if (!road) return false;
    if (index < edgeIndex) elapsed += road.hours;
    else if (index === edgeIndex) segment = road.hours;
    else remaining += road.hours;
  }
  // v0.5.2 stored only the next arrival time. Preserve in-flight progress until the next road.
  if (legacy) return arrivalHour <= worldHour + segment;
  const priorDelay = value.delayHours === undefined ? 0 : value.delayHours;
  if (!integer(priorDelay, 0, worldHour) || !integer(departureHour, 0, worldHour) ||
      !integer(lastEvaluationHour, departureHour + elapsed + priorDelay, worldHour)) return false;
  let delay = 0;
  if (value.road !== undefined) {
    const road = value.road;
    if (!fields(road) || !integer(road.checkedAt, 0, worldHour) || road.checkedAt !== lastEvaluationHour + segment / 2 ||
        !integer(road.delay, 0, MAX_ROAD_DELAY)) return false;
    delay = road.delay;
    const incident = road.incident;
    if (incident !== undefined && (!fields(incident) || delay !== INCIDENT_HOURS ||
        !integer(incident.until, worldHour + 1) || incident.until !== road.checkedAt + delay)) return false;
  }
  return travelPurpose(purpose) && (value.kind === 'quest') === (purpose === 'quest') &&
    node(originId, rules) && destinationId === path.at(-1) && originId !== destinationId &&
    lastEvaluationHour + segment + delay === arrivalHour && integer(estimatedArrivalHour) && estimatedArrivalHour === arrivalHour + remaining &&
    integer(replans, 0, travelRules.maxReplans) &&
    (replans > 0 ? lastEvaluationHour >= departureHour + elapsed + priorDelay + replans :
      originId === path[0] && lastEvaluationHour === departureHour + elapsed + priorDelay);
}

function journeyHistory(value: unknown, rules: SaveRules, worldHour: number): boolean {
  if (!Array.isArray(value) || value.length > travelRules.historyLimit) return false;
  let previousHour = 0;
  for (const event of value) {
    if (!fields(event) || !id(event.kind) || !journeyKinds.has(event.kind) || !travelPurpose(event.purpose) ||
        !integer(event.hour, previousHour, worldHour) || !integer(event.departureHour, 0, event.hour) ||
        !node(event.nodeId, rules) || !town(event.destinationId, rules)) return false;
    if (event.kind === 'incident' ? !id(event.outcome) || !incidentOutcomes.has(event.outcome) : event.outcome !== undefined) return false;
    if ((event.kind === 'incident' || event.kind === 'rescued') && event.hour <= event.departureHour) return false;
    if (event.kind === 'departure' && (event.hour !== event.departureHour || event.nodeId === event.destinationId)) return false;
    if (event.kind === 'arrival' || event.kind === 'return_home') {
      if (event.nodeId !== event.destinationId || event.hour <= event.departureHour ||
          (event.kind === 'return_home') !== (event.purpose === 'return_home')) return false;
    }
    previousHour = event.hour;
  }
  return true;
}

function courtship(value: unknown): boolean {
  return fields(value) && flag(value.interested) &&
    (value.nextProposalHour === undefined || integer(value.nextProposalHour));
}

function npc(value: unknown, key: string, rules: SaveRules, worldHour: number): boolean {
  return key !== 'player' && actor(value, rules) && value.id === key && town(value.homeNodeId, rules) && node(value.nodeId, rules) &&
    idList(value.personality) && value.personality.every(label => personalities.has(label)) &&
    integer(value.alignment, -100, 100) && integer(value.affinity, -100, 100) && integer(value.gold) &&
    text(value.role) && (value.status === 'alive' || value.status === 'party' || value.status === 'dead' ||
      (rules.version >= 2 && value.status === 'travel')) &&
    flag(value.recruitable) && id(value.preferredItem) && Boolean(itemType(value.preferredItem)) && text(value.dialogue) &&
    idList(value.memory) && dictionary(value.relationships, amount => integer(amount, -100, 100)) &&
    (value.lastDialogue === undefined || text(value.lastDialogue)) &&
    (value.lastTalkDay === undefined || integer(value.lastTalkDay, -1)) &&
    (value.lastGiftDay === undefined || integer(value.lastGiftDay, -1)) &&
    value.alive === (value.status !== 'dead') &&
    (value.activity === undefined ? value.status !== 'travel' :
      npcActivity(value.activity, rules, worldHour, value.status === 'travel' ? value.nodeId : undefined)) &&
    (value.roadHours === undefined || integer(value.roadHours, 0, BALANCE.time.hoursPerDay - 1)) &&
    (value.travelHistory === undefined || journeyHistory(value.travelHistory, rules, worldHour)) &&
    (value.travelCooldownUntil === undefined ||
      integer(value.travelCooldownUntil, 0, worldHour + travelRules.cooldownDays * BALANCE.time.hoursPerDay)) &&
    (value.interactionDays === undefined || (Array.isArray(value.interactionDays) &&
      value.interactionDays.every(day => integer(day)) && new Set(value.interactionDays).size === value.interactionDays.length)) &&
    (value.courtship === undefined || courtship(value.courtship)) &&
    (value.inventory === undefined || inventory(value.inventory, true)) &&
    (value.trainingPreference === undefined || (id(value.trainingPreference) && statKeys.includes(value.trainingPreference))) &&
    (value.lastPropertyRequestDay === undefined || integer(value.lastPropertyRequestDay));
}

function quest(value: unknown, key: string, rules: SaveRules): boolean {
  if (!fields(value) || value.id !== key || !id(value.templateId) || !rules.questTypes.has(value.templateId) ||
      !id(value.status) || !questStatuses.has(value.status)) return false;
  const active = value.status === 'accepted' || value.status === 'objectiveComplete';
  return text(value.title) && text(value.description) && id(value.issuerId) &&
    town(value.originNodeId, rules) && node(value.targetNodeId, rules) &&
    (value.targetNpcId === undefined || id(value.targetNpcId)) &&
    (value.targetEntityId === undefined || id(value.targetEntityId)) &&
    (value.itemId === undefined || (id(value.itemId) && Boolean(itemType(value.itemId)))) &&
    (value.targetFloor === undefined ||
      (id(value.targetNodeId) && Object.hasOwn(dungeonLayouts(rules.world), value.targetNodeId) &&
        integer(value.targetFloor, 1, floorLimit(value.targetNodeId, rules)))) &&
    integer(value.quantity, 1) && integer(value.risk, 1) && integer(value.progress) &&
    integer(value.offerExpiryHour) && integer(value.rewardGold) && integer(value.rewardXP) &&
    integer(value.reimbursement) && flag(value.illegal) && flag(value.discovered) && flag(value.settled) &&
    (value.special === undefined || flag(value.special)) && (value.intel === undefined || flag(value.intel)) &&
    (value.chainId === undefined || id(value.chainId)) &&
    (value.chainStep === undefined || integer(value.chainStep)) &&
    (value.parentQuestId === undefined || id(value.parentQuestId)) &&
    (value.escorting === undefined || flag(value.escorting)) &&
    (value.handoffReady === undefined || (value.handoffReady === true && value.escorting === true &&
      value.status === 'accepted' && !value.settled && id(value.targetNpcId) &&
      ((value.templateId === 'escort' && town(value.targetNodeId, rules)) ||
       (value.templateId === 'rescue' && id(value.targetNodeId) && Object.hasOwn(dungeonLayouts(rules.world), value.targetNodeId))))) &&
    (value.captureLoot === undefined || (value.templateId === 'capture' && value.status !== 'offered' &&
      integer(value.acceptedHour) && id(value.targetNpcId) && town(value.targetNodeId, rules) &&
      dictionary(value.captureLoot, (quantity, itemId) =>
        Object.hasOwn(ITEMS, itemId) && Boolean(itemSlot(ITEMS[itemId])) && integer(quantity, 1)) &&
      Object.keys(value.captureLoot).length > 0)) &&
    (active
      ? integer(value.acceptedHour) && integer(value.deadlineHour, value.acceptedHour)
      : (value.acceptedHour === undefined || integer(value.acceptedHour)) &&
        (value.deadlineHour === undefined || integer(value.deadlineHour)));
}

function debt(value: unknown, regions: ReadonlySet<string>): boolean {
  return fields(value) && id(value.regionId) && regions.has(value.regionId) && integer(value.amount, 1) &&
    integer(value.createdHour) && flag(value.escalated) && (value.countryId === undefined || id(value.countryId));
}

function dungeonCell(nodeId: string, key: string, seed: number, tile: string, world?: WorldSnapshot): boolean {
  const match = /^(\d+):(\d+),(\d+)$/.exec(key);
  if (!match) return false;
  const [, floor, x, y] = match;
  return dungeonFloor(nodeId, Number(floor), seed, world)?.rows[Number(y)]?.[Number(x)] === tile;
}

function dungeon(value: unknown, key: string, seed: number, rules: SaveRules): boolean {
  if (!Object.hasOwn(dungeonLayouts(rules.world), key) || !fields(value)) return false;
  const maximum = floorLimit(key, rules);
  const validFloor = (floor: string) => String(Number(floor)) === floor && integer(Number(floor), 1, maximum);
  const validKey = (floor: string) => validFloor(floor) &&
    Boolean(dungeonFloor(key, Number(floor), seed, rules.world)?.rows.some(row => row.includes('K')));
  const markerOnFloor = (marker: string) => validFloor(marker.split(':', 1)[0]);
  return dictionary(value.explored, (tiles, floor) => validFloor(floor) && idList(tiles)) &&
    dictionary(value.opened, flag) && dictionary(value.defeated, hour => integer(hour, -1)) &&
    (value.leftHour === undefined || integer(value.leftHour)) && integer(value.immuneSteps) &&
    (value.chestHours === undefined || dictionary(value.chestHours, (hour, marker) =>
      integer(hour) && markerOnFloor(marker) && dungeonCell(key, marker, seed, 'C', rules.world))) &&
    (value.keys === undefined || (idList(value.keys) && value.keys.every(validKey))) &&
    (value.traps === undefined || dictionary(value.traps, (used, marker) =>
      flag(used) && markerOnFloor(marker) && dungeonCell(key, marker, seed, '^', rules.world))) &&
    (value.doors === undefined || dictionary(value.doors, (opened, marker) =>
      flag(opened) && markerOnFloor(marker) && dungeonCell(key, marker, seed, 'D', rules.world))) &&
    (value.bossLoot === undefined || dictionary(value.bossLoot, (loot, marker) =>
      /^\d+:\d+,\d+$/.test(marker) && markerOnFloor(marker) && isDungeonBoss(key, marker, seed, rules.world) &&
      Object.hasOwn(value.defeated as Fields, marker) && fields(loot) && Object.keys(loot).length > 0 &&
      dictionary(loot, (quantity, itemId) => Boolean(itemType(itemId)) && itemType(itemId) !== 'quest' &&
        integer(quantity, 1, ITEMS[itemId].stackLimit ?? BALANCE.economy.capacity))));
}

function history(value: unknown, rules: SaveRules, state: Fields, worldHour: number): boolean {
  if (!fields(value)) return false;
  if (value.onRoad !== undefined && (value.type !== 'NpcDied' || value.onRoad !== true)) return false;
  const source = value.battleSource;
  if (value.type === 'NpcAssault') {
    if (!fields(source) || source.type !== 'assault' || !flag(source.wanted) ||
        !id(source.npcId) || !integer(value.hour, 0, worldHour) ||
        !Array.isArray(value.subjectIds) || value.subjectIds[0] !== source.npcId ||
        (source.trigger !== 'assault' && source.trigger !== 'assassinate' && source.trigger !== 'theft')) return false;
    const road = source.road;
    if (road === undefined) {
      if (!town(value.locationId, rules)) return false;
    } else if (!fields(road) || !node(road.from, rules) || !node(road.to, rules) || !worldEdge(rules, road.from, road.to) ||
        (value.locationId !== road.from && value.locationId !== road.to) ||
        (road.jurisdictionId !== road.from && road.jurisdictionId !== road.to)) return false;
    // A former NPC may since have become the protagonist of this dynasty.
    if (!Object.hasOwn(state.npcs as Fields, source.npcId) &&
        (!fields(state.dynasty) || state.dynasty.lineageId !== source.npcId)) return false;
  } else if (source !== undefined) return false;
  return fields(value) && id(value.id) && integer(value.hour) && id(value.type) &&
    idList(value.subjectIds) && node(value.locationId, rules) && text(value.text) &&
    (value.reputation === undefined || (Array.isArray(value.reputation) &&
      rules.reputationSizes.includes(value.reputation.length) &&
      value.reputation.every(rep => integer(rep, -100, 100))));
}

function ending(value: unknown, allowedTypes: ReadonlySet<string>): value is LifeEnding {
  return fields(value) && id(value.type) && allowedTypes.has(value.type) &&
    integer(value.hour) && text(value.reason) && text(value.title);
}

function inventory(value: unknown, personalBag = false): boolean {
  let load = 0;
  return dictionary(value, (amount, key) => {
    const type = itemType(key);
    if (type === undefined || type === 'quest' || !integer(amount)) return false;
    if (!personalBag) return true;
    load += amount;
    return load <= BALANCE.economy.capacity && amount <= (ITEMS[key].stackLimit ?? BALANCE.economy.capacity);
  });
}

function regionValues(value: unknown, regions: ReadonlySet<string>, minimum: number): boolean {
  return dictionary(value, (amount, key) => regions.has(key) && integer(amount, minimum, 100)) &&
    Object.keys(value).length === regions.size;
}

function validateBaseState(value: unknown, rules: SaveRules): value is Fields {
  if (!fields(value) || !integer(value.worldHour)) return false;
  const worldHour = value.worldHour;
  if (value.schemaVersion !== rules.version ||
      !integer(value.seed, -0x80000000, 0xffffffff) || !integer(value.rngState, -0x80000000, 0xffffffff) ||
      !actor(value.player, rules) || value.player.id !== 'player' ||
      !dictionary(value.npcs, (entry, key) => npc(entry, key, rules, worldHour)) ||
      !idList(value.partyIds) || value.partyIds.length > 3 ||
      new Set(value.partyIds).size !== value.partyIds.length ||
      !value.partyIds.every(member => Object.hasOwn(value.npcs as Fields, member)) ||
      !location(value.location, value.seed, rules) || !townStopover(value, rules) || value.combat !== undefined ||
      value.guard !== undefined || value.merchant !== undefined || value.merchantChecked !== undefined ||
      (value.lastMerchantHour !== undefined && !integer(value.lastMerchantHour, 0, worldHour))) return false;

  const seed = value.seed;
  return integer(value.gold) && inventory(value.inventory) &&
    dictionary(value.quests, (candidate, key) =>
      quest(candidate, key, rules) && fields(candidate) && id(candidate.issuerId) &&
      Object.hasOwn(value.npcs as Fields, candidate.issuerId) &&
      (candidate.targetNpcId === undefined ||
        (id(candidate.targetNpcId) && Object.hasOwn(value.npcs as Fields, candidate.targetNpcId)))) &&
    Object.values(value.quests).filter(candidate =>
      fields(candidate) && (candidate.status === 'accepted' || candidate.status === 'objectiveComplete')).length <= rules.maxActive &&
    integer(value.nextQuestId, 1) &&
    dictionary(value.questItems, (parcel, key) =>
      fields(parcel) && id(parcel.questId) && id(parcel.itemId) && itemType(parcel.itemId) === 'quest' &&
      parcel.questId === key && Object.hasOwn(value.quests as Fields, parcel.questId) && integer(parcel.count, 1)) &&
    integer(value.alignment, -100, 100) && integer(value.underworldReputation, 0, 100) &&
    regionValues(value.regionalReputation, rules.regions, -100) && regionValues(value.wanted, rules.regions, 0) &&
    dictionary(value.debts, entry => debt(entry, rules.regions)) &&
    dictionary(value.dungeonState, (entry, key) => node(key, rules) && dungeon(entry, key, seed, rules)) &&
    (!fields(value.location) || value.location.floor === undefined ||
      (id(value.location.nodeId) && Object.hasOwn(value.dungeonState, value.location.nodeId))) &&
    dictionary(value.marketState, (stock, key) =>
      (town(key, rules) || key === 'blackmarket') &&
      dictionary(stock, (count, itemId) => Boolean(itemType(itemId)) && integer(count))) &&
    dictionary(value.eventFlags, flag) && Array.isArray(value.history) &&
    value.history.every(event => history(event, rules, value, worldHour)) &&
    idList(value.discovered) && value.discovered.every(place => node(place, rules)) &&
    integer(value.travelRemainder, 0, 23) && town(value.recentTown, rules) &&
    dictionary(value.lastCrime, (hour, key) => town(key, rules) && integer(hour, -1)) &&
    dictionary(value.lastWanted, (hour, key) => rules.regions.has(key) && integer(hour, -1)) &&
    (value.ending === undefined || ending(value.ending, rules.version === 1 ? legacyEndingTypes : currentEndingTypes));
}

export function validateLegacyGameState(value: unknown): value is LegacyGameState {
  return validateBaseState(value, legacyRules);
}

function house(value: unknown, key: string, rules: SaveRules): boolean {
  return town(key, rules) && fields(value) && integer(value.purchasedHour) && inventory(value.storage);
}

function partner(value: unknown, houses: Fields, npcs: Fields): boolean {
  return fields(value) && id(value.npcId) && Object.hasOwn(npcs, value.npcId) &&
    id(value.nodeId) && Object.hasOwn(houses, value.nodeId) && integer(value.sinceHour) &&
    (value.familyTalks === undefined || integer(value.familyTalks, 0, FAMILY.talks - 1)) &&
    integer(value.lastContactDay) && (value.neglectedAtDay === undefined || integer(value.neglectedAtDay));
}

function validateLifeState(value: unknown, rules: SaveRules): value is Fields {
  if (!validateBaseState(value, rules) || !fields(value.npcs) || !fields(value.quests) ||
      !dictionary(value.houses, (entry, key) => house(entry, key, rules)) || !fields(value.settings)) return false;
  const quests = value.quests;
  const npcs = value.npcs;
  return Object.values(quests).every(candidate =>
    fields(candidate) && (candidate.parentQuestId === undefined ||
      (id(candidate.parentQuestId) && Object.hasOwn(quests, candidate.parentQuestId)))) &&
    (value.partner === undefined || partner(value.partner, value.houses, npcs)) &&
    flag(value.settings.permadeath) && idList(value.settings.autoBattleIds) &&
    new Set(value.settings.autoBattleIds).size === value.settings.autoBattleIds.length &&
    value.settings.autoBattleIds.every(id => (rules.version >= 3 && id === 'player') || Object.hasOwn(npcs, id)) &&
    (value.settings.expandedArsenal === undefined || flag(value.settings.expandedArsenal)) &&
    (value.settings.worldFallback === undefined || flag(value.settings.worldFallback)) &&
    (value.settings.dynamicWorld === undefined || flag(value.settings.dynamicWorld));
}

export function validateP1GameState(value: unknown): value is P1GameState {
  return validateLifeState(value, p1Rules);
}

function archive(value: unknown, startedHour: number, historyLength: number, rules: SaveRules): value is DynastyArchive {
  return fields(value) && integer(value.generation, 1) && id(value.lineageId) &&
    actor(value.actor, rules) && ending(value.ending, currentEndingTypes) &&
    value.ending.hour <= startedHour && integer(value.historyStart, 0, historyLength) &&
    integer(value.historyEnd, value.historyStart, historyLength) && idList(value.discovered) &&
    value.discovered.every(place => node(place, rules)) && integer(value.reported) &&
    integer(value.failed) && integer(value.gold) && integer(value.inheritedGold, 0, value.gold);
}

function upbringing(value: unknown, birthHour: number, worldHour: number): boolean {
  if (value === undefined) return true; // Children born in earlier versions
  if (!fields(value) || !fields(value.stats)) return false;
  const stats = value.stats;
  const limit = FAMILY.adultAge * BALANCE.time.daysPerYear / BALANCE.time.daysPerMonth;
  const expected = Math.min(limit, Math.floor((worldHour - birthHour) / MONTH));
  return !Object.hasOwn(value, 'lifetimeXP') && (value.gender === '男' || value.gender === '女') &&
    value.months === expected && (value.needsName === undefined || flag(value.needsName)) &&
    (value.focus === undefined || (id(value.focus) && statKeys.includes(value.focus))) &&
    (value.lastGuidedAge === undefined || integer(value.lastGuidedAge, 0,
      Math.min(FAMILY.adultAge - 1, Math.floor((worldHour - birthHour) / (BALANCE.time.daysPerYear * BALANCE.time.hoursPerDay))))) &&
    statKeys.every(key => integer(stats[key], 1, BALANCE.training.cap)) &&
    flag(value.trapTraining) && integer(value.stealthLevel, 0, BALANCE.stealth.training.maxLevel) &&
    idList(value.skills) && new Set(value.skills).size === value.skills.length &&
    value.skills.every(key => SKILLS[key]?.kind === 'physical') &&
    idList(value.spells) && new Set(value.spells).size === value.spells.length &&
    value.spells.every(key => SKILLS[key]?.kind === 'spell');
}

function descendant(value: unknown, worldHour: number, lineages: ReadonlySet<string>, npcs: Fields, rules: SaveRules): value is Descendant {
  return fields(value) && !Object.hasOwn(value, 'lifetimeXP') && !Object.hasOwn(value, 'startingBuild') && id(value.id) && text(value.name) && value.name === value.name.trim() &&
    value.name.length > 0 && [...value.name].length <= 20 && id(value.origin) &&
    Object.hasOwn(ORIGINS, value.origin) && integer(value.birthHour, 0, worldHour) &&
    id(value.parentId) && value.parentId !== value.id && lineages.has(value.parentId) &&
    id(value.coParentId) && value.coParentId !== value.id && Object.hasOwn(npcs, value.coParentId) &&
    town(value.homeNodeId, rules) && upbringing(value.upbringing, value.birthHour, worldHour);
}

function dynasty(value: unknown, worldHour: number, historyLength: number, npcs: Fields, rules: SaveRules): boolean {
  if (!fields(value) || !integer(value.generation, 1) || !id(value.lineageId) ||
      !integer(value.startedHour, 0, worldHour) || !integer(value.historyStart, 0, historyLength) ||
      !Array.isArray(value.children) || !Array.isArray(value.archives) ||
      value.archives.length !== value.generation - 1) return false;

  const lineages = new Set([value.lineageId]);
  let lastArchiveEnd = 0;
  for (const [index, entry] of value.archives.entries()) {
    if (!archive(entry, value.startedHour, historyLength, rules) || entry.generation !== index + 1 ||
        lineages.has(entry.lineageId) || entry.historyStart < lastArchiveEnd ||
        entry.historyEnd > value.historyStart) return false;
    lineages.add(entry.lineageId);
    lastArchiveEnd = entry.historyEnd;
  }

  const pending = value.pregnancy;
  if (pending !== undefined && (!fields(pending) || !id(pending.parentId) || !lineages.has(pending.parentId) ||
      !id(pending.coParentId) || !Object.hasOwn(npcs, pending.coParentId) || pending.parentId === pending.coParentId ||
      !town(pending.homeNodeId, rules) || !integer(pending.conceivedHour, 0, worldHour) ||
      !integer(pending.dueHour, worldHour + 1) || pending.dueHour !== pending.conceivedHour + FAMILY.gestation)) return false;
  const childIds = new Set<string>();
  for (const child of value.children) {
    if (!descendant(child, worldHour, lineages, npcs, rules) || childIds.has(child.id)) return false;
    childIds.add(child.id);
  }
  if (value.generation > 1 && !childIds.has(value.lineageId)) return false;
  return value.archives.slice(1).every(entry => childIds.has(entry.lineageId));
}

function relics(value: unknown, rules: SaveRules): boolean {
  if (value === undefined) return true;
  const instanceIds = new Set<string>();
  return dictionary(value, (relic, itemId) => {
    if (!fields(relic) || relic.itemId !== itemId || !Object.hasOwn(ITEMS, itemId) || !ITEMS[itemId].unique ||
        !id(relic.instanceId) || instanceIds.has(relic.instanceId) || !node(relic.sourceNodeId, rules)) return false;
    instanceIds.add(relic.instanceId);
    return true;
  });
}

function fallenCompanions(value: unknown, state: GameState, rules: SaveRules): boolean {
  if (value === undefined) return true;
  return dictionary(value, (record, npcId) => {
    const npc = state.npcs[npcId];
    if (!npc || npc.alive || npc.status !== 'dead' || npc.hp !== 0 || state.partyIds.includes(npcId)) return false;
    return fields(record) && fields(record.place) && location(record.place, state.seed, rules) &&
      (record.carried === undefined || flag(record.carried)) &&
      (record.buriedAt === undefined || (record.carried !== true && record.buriedAt === record.place.nodeId));
  });
}

function uniqueRelicOwnership(state: GameState): boolean {
  const quantities = new Map<string, number>();
  const count = (itemId: string, quantity: number) => {
    if (ITEMS[itemId]?.unique) quantities.set(itemId, (quantities.get(itemId) ?? 0) + quantity);
  };
  const heldGear = Object.values(state.quests).flatMap(quest => quest.captureLoot ? [quest.captureLoot] : []);
  for (const stock of [state.inventory, ...Object.values(state.houses).map(house => house.storage), ...heldGear]) {
    for (const [itemId, quantity] of Object.entries(stock)) count(itemId, quantity);
  }
  for (const itemId of Object.values(state.player.equipment)) if (itemId) count(itemId, 1);
  for (const npc of Object.values(state.npcs)) {
    for (const itemId of Object.values(npc.equipment)) if (itemId) count(itemId, 1);
    for (const [itemId, quantity] of Object.entries(npc.inventory ?? {})) count(itemId, quantity);
  }
  return [...quantities.values()].every(quantity => quantity <= 1);
}

function npcLocations(state: GameState): boolean {
  const { reserved, detained } = npcQuestLocks(state);
  const guests = new Set<string>();
  for (const quest of Object.values(state.quests)) {
    if (activeQuest(quest)) reserved.add(quest.issuerId);
    if (quest.status !== 'accepted' || !quest.escorting || !quest.targetNpcId ||
        (quest.templateId !== 'escort' && quest.templateId !== 'rescue')) continue;
    if (guests.has(quest.targetNpcId)) return false;
    guests.add(quest.targetNpcId);
  }
  return Object.values(state.npcs).every(npc => {
    if (state.partyIds.includes(npc.id) !== (npc.status === 'party')) return false;
    const guest = guests.has(npc.id);
    const custody = state.eventFlags[`custody:${npc.id}`] || detained.has(npc.id);
    if (((guest || custody) && npc.status === 'party') || (guest && custody)) return false;
    if (npc.status !== 'travel') return true;
    if (npc.hp <= 0 || custody) return false;
    const activity = npc.activity!;
    // Earlier versions could assign solo routes to escort/rescue guests. Only that
    // conflict is repaired by normalizeQuestGuests. Other reservations remain binding.
    if (guest && !activity.purpose) return true;
    if (reserved.has(npc.id)) return false;
    if (activity.road || activity.delayHours !== undefined) {
      if (!state.worldSimulation || !state.politics || state.settings.dynamicWorld === false) return false;
      const incident = activity.road?.incident;
      if (incident && !validIncidentEnemies(incident.kind, incident.enemies, state.settings.expandedArsenal !== false,
          worldNodes(state)[npc.nodeId].region)) return false;
    }
    if (activity.purpose) return Boolean(state.worldSimulation);
    // Legacy journeys must have had time to reach this edge since the world's
    // first hour. Otherwise upgrading at the next crossing creates an invalid ETA.
    const path = activity.path!;
    let departure = activity.arrivalHour!;
    for (let i = 0; i <= activity.edgeIndex!; i++) departure -= worldEdge(state, path[i], path[i + 1])!.hours;
    return departure >= 0;
  });
}

function intelLabel(value: unknown): boolean {
  return text(value) && value.length < 500 && value.trim().length > 0 && !/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value);
}

function intelligence(value: unknown, key: string, state: GameState, rules: SaveRules, maxTravelHours: number): boolean {
  if (!fields(value) || value.npcId !== key || !Object.hasOwn(state.npcs, key) ||
      (value.wanted !== undefined && !flag(value.wanted)) ||
      !integer(value.hour, 0, state.worldHour) || (value.source !== 'agency' && value.source !== 'encounter') ||
      !id(value.status) || !intelStatuses.has(value.status) || !intelLabel(value.name) || !intelLabel(value.role) ||
      !town(value.homeNodeId, rules) || (value.citizenshipId !== undefined &&
        (!id(value.citizenshipId) || !Object.hasOwn(state.politics?.countries ?? {}, value.citizenshipId)))) return false;

  // A report records the world at purchase/observation. Its ETA may now be past, and the
  // referenced character may have moved, died or ceased to be a quest contact.
  const { nodeId, nextNodeId, originId, destinationId, purpose, estimatedArrivalHour, deathHour, status } = value;
  if ([nodeId, nextNodeId, originId, destinationId].some(ref => ref !== undefined && !town(ref, rules))) return false;
  if (deathHour !== undefined && (status !== 'dead' || !integer(deathHour, 0, value.hour))) return false;
  if (status === 'travel') {
    return id(nodeId) && id(originId) && id(destinationId) && originId !== destinationId && travelPurpose(purpose) &&
      integer(estimatedArrivalHour, value.hour + 1, value.hour + maxTravelHours) &&
      (nextNodeId === undefined || (id(nextNodeId) && !!worldEdge(rules, nodeId, nextNodeId)));
  }
  if (nextNodeId !== undefined || estimatedArrivalHour !== undefined) return false;
  if (status === 'interrupted') return id(nodeId) && (purpose === undefined || travelPurpose(purpose));
  if (purpose !== undefined || originId !== undefined || destinationId !== undefined) return false;
  if (status === 'unavailable') return nodeId === undefined;
  return nodeId !== undefined || status === 'party' || status === 'dead' || status === 'detained';
}

function commercialState(state: GameState, rules: SaveRules): boolean {
  const nodes = worldNodes(rules);
  const shop = (nodeId: string) => town(nodeId, rules) && nodes[nodeId].facilities.includes('shop');
  const market = state.commodityMarket;
  if (market !== undefined) {
    if (!state.worldSimulation || !fields(market) || !integer(market.lastDay, 1, state.worldSimulation.lastDay) ||
        !dictionary(market.fractions, (values, nodeId) => shop(nodeId) &&
          dictionary(values, (carry, item) => isCommodity(state, item) && state.marketState[nodeId]?.[item] !== undefined &&
            integer(carry, 1 - MARKET_SCALE, MARKET_SCALE - 1)))) return false;
  }
  const reports = state.marketIntel;
  if (reports === undefined) return true;
  if (!Array.isArray(reports) || reports.length > marketReportLimit) return false;
  const shopCount = Object.values(nodes).filter(node => node.facilities.includes('shop')).length;
  let latest = state.worldHour;
  const seen = new Set<string>();
  for (const report of reports) {
    if (!fields(report) || !id(report.itemId) || !isCommodity(state, report.itemId) || seen.has(report.itemId) ||
        !integer(report.hour, 0, latest) || !Array.isArray(report.towns) || report.towns.length !== shopCount) return false;
    seen.add(report.itemId);
    latest = report.hour;
    const towns = new Set<string>();
    for (const row of report.towns) {
      if (!fields(row) || !id(row.nodeId) || !shop(row.nodeId) || towns.has(row.nodeId) ||
          !integer(row.stock) || row.baseline !== equilibriumStock(state, nodes[row.nodeId], report.itemId) ||
          row.status !== supplyStatus(row.stock, row.baseline) ||
          !integer(row.buy, 2, ITEMS[report.itemId].price * 10) || !integer(row.sell, 1, row.buy - 1)) return false;
      towns.add(row.nodeId);
    }
  }
  return true;
}

function itemReports(state: GameState, rules: SaveRules): boolean {
  const reports = state.itemIntel;
  if (reports === undefined) return true; // Legacy saves have no item reports.
  if (!Array.isArray(reports) || reports.length > itemReportLimit) return false;
  const seen = new Set<string>();
  let latest = state.worldHour;
  for (const report of reports) {
    if (!fields(report) || !id(report.itemId) || !itemIntelAvailable(state, report.itemId) || seen.has(report.itemId) ||
        !integer(report.hour, 0, latest) || !Array.isArray(report.holders)) return false;
    seen.add(report.itemId);
    latest = report.hour;
    const item = ITEMS[report.itemId];
    const people = new Set<string>();
    // Reports can outlive equipment changes, journeys and deaths. Check the
    // snapshot's internal consistency, never compare it to the current owner.
    for (const holder of report.holders) {
      if (!fields(holder) || !id(holder.npcId) || !Object.hasOwn(state.npcs, holder.npcId) || people.has(holder.npcId) ||
          !intelLabel(holder.name) || !intelLabel(holder.role) || !flag(holder.wanted) || holder.hour !== report.hour ||
          !integer(holder.carried, 0, Math.min(item.stackLimit ?? Infinity, BALANCE.economy.capacity)) ||
          !integer(holder.equipped, 0, itemSlot(item) ? 1 : 0) || holder.carried + holder.equipped === 0 ||
          (item.unique && (report.holders.length > 1 || holder.carried + holder.equipped > 1)) ||
          !id(holder.status) || !['resident', 'work', 'rest', 'travel', 'detained', 'interrupted'].includes(holder.status) ||
          !id(holder.nodeId) || !town(holder.nodeId, rules)) return false;
      if (holder.nextNodeId !== undefined && (holder.status !== 'travel' || !id(holder.nextNodeId) ||
          !town(holder.nextNodeId, rules) || !worldEdge(rules, holder.nodeId, holder.nextNodeId))) return false;
      people.add(holder.npcId);
    }
  }
  return true;
}

function npcKnowledge(state: GameState, rules: SaveRules): boolean {
  if (!itemReports(state, rules)) return false;
  const { knownNpcIds, npcIntel } = state;
  if (knownNpcIds !== undefined && (!idList(knownNpcIds) || new Set(knownNpcIds).size !== knownNpcIds.length ||
      !knownNpcIds.every(key => Object.hasOwn(state.npcs, key)))) return false;
  if (npcIntel === undefined) return true;
  // Historical routes need not be legal today, but a simple path cannot take
  // longer than every road once plus any remaining delay on the current edge.
  const maxHours = MAX_ROAD_DELAY + worldEdges(rules).reduce((sum, edge) => sum + edge.hours, 0);
  return dictionary(npcIntel, (entry, key) => intelligence(entry, key, state, rules, maxHours));
}

// Replay each generation's receipts. A small partial payment must never clear an
// enforcement flag, even if the player saves before reaching the gate again.
function municipalAccounts(state: GameState, rules: SaveRules): boolean {
  const periods = [...state.dynasty.archives, {
    historyStart: state.dynasty.historyStart, historyEnd: state.history.length,
    lineageId: state.dynasty.lineageId, townFines: state.townFines,
  }];
  for (const { historyStart, historyEnd, townFines, lineageId } of periods) {
    if (townFines !== undefined && !dictionary(townFines, (account, key) =>
      fields(account) && account.townId === key && town(key, rules) && Array.isArray(account.incidents) &&
      account.incidents.length > 0 && integer(account.outstanding) && flag(account.enforced))) return false;
    const ledger = new Map<string, { balance: number; count: number; enforced: boolean }>();
    let lastHour = 0;
    for (let i = historyStart; i < historyEnd; i++) {
      const event = state.history[i];
      if (event.type !== 'TownFineIssued' && event.type !== 'TownFinePaid') {
        if (event.fineGold !== undefined) return false;
        continue;
      }
      const issued = event.type === 'TownFineIssued';
      const amount = event.fineGold;
      const townId = issued ? event.locationId : event.subjectIds[0];
      const account = townFines?.[townId];
      if (!account || !town(townId, rules) || !integer(event.hour, lastHour, state.worldHour) || !integer(amount, 1)) return false;
      lastHour = event.hour;
      const running = ledger.get(townId) ?? { balance: 0, count: 0, enforced: false };
      if (issued) {
        const [targetId, jurisdictionId] = event.subjectIds;
        const incident = account.incidents[running.count];
        if (!fields(incident) || incident.type !== 'assault' || incident.historyIndex !== i ||
            incident.targetId !== targetId || incident.hour !== event.hour || incident.amount !== amount ||
            incident.jurisdictionId !== jurisdictionId || incident.balanceBefore !== running.balance ||
            !integer(incident.paid, 0, amount) || (!running.count && account.jurisdictionId !== jurisdictionId) ||
            (!Object.hasOwn(state.npcs, targetId) && (targetId !== state.dynasty.lineageId || lineageId === targetId))) return false;
        if (state.politics) {
          const crime = state.politics.cases[`${jurisdictionId}:${lineageId}:${event.id}`];
          if (!crime?.discovered || crime.countryId !== jurisdictionId || crime.nodeId !== townId || crime.hour !== event.hour ||
              crime.actorId !== (lineageId === state.dynasty.lineageId ? state.player.id : lineageId)) return false;
        } else if (worldNodes(rules)[townId].region !== jurisdictionId) return false;
        running.balance += amount;
        running.count++;
        if (!integer(running.balance)) return false;
        if (running.balance >= BALANCE.townJustice.enforcementThreshold) running.enforced = true;
      } else {
        if (amount > running.balance) return false;
        running.balance -= amount;
        if (!running.balance) running.enforced = false;
      }
      ledger.set(townId, running);
    }
    for (const [townId, account] of Object.entries(townFines ?? {})) {
      const running = ledger.get(townId);
      if (!running || running.count !== account.incidents.length || running.balance !== account.outstanding ||
          running.enforced !== account.enforced) return false;
      // Oldest incidents are paid first, so the newest hold the remaining debt.
      let owed = running.balance;
      for (let i = account.incidents.length - 1; i >= 0; i--) {
        const { amount, paid } = account.incidents[i];
        const remaining = Math.min(owed, amount);
        if (amount - paid !== remaining) return false;
        owed -= remaining;
      }
    }
  }
  return true;
}

function validateWorldState(value: unknown, version: number): boolean {
  if (!fields(value)) return false;
  const world = value.world;
  if (world !== undefined && !validateWorldSnapshot(world)) return false;
  const rules = { ...currentRules, version, world };
  if (!validateLifeState(value, rules) || !integer(value.worldHour) ||
      !Array.isArray(value.history) || !fields(value.npcs) ||
      !dynasty(value.dynasty, value.worldHour, value.history.length, value.npcs, rules) || !relics(value.relics, rules)) return false;
  const state = value as unknown as GameState;
  const simulationEnabled = state.settings.dynamicWorld ?? Boolean(world || state.settings.worldFallback || state.politics);
  if (simulationEnabled !== Boolean(state.politics) || simulationEnabled !== Boolean(state.worldSimulation) ||
      (world && state.settings.worldFallback) || (!simulationEnabled && world?.initialChaos !== undefined)) return false;
  return validateTraits(state) && validatePolitics(state) && municipalAccounts(state, rules) && validateWorldSimulation(state) && Object.values(state.debts).every(debt =>
    debt.countryId === undefined || Object.hasOwn(state.politics?.countries ?? {}, debt.countryId)) &&
    commercialState(state, rules) && npcLocations(state) && npcKnowledge(state, rules) && validateBounties(state) &&
    fallenCompanions(value.fallenCompanions, state, rules) && uniqueRelicOwnership(state);
}

type P3GameState = Omit<GameState, 'schemaVersion' | 'warfare'> & { schemaVersion: 4 };

export function validateP3GameState(value: unknown): value is P3GameState {
  return fields(value) && value.warfare === undefined && validateWorldState(value, 4);
}

export function validateGameState(value: unknown): value is GameState {
  return validateWorldState(value, currentRules.version) && validateWarfare(value as GameState);
}
