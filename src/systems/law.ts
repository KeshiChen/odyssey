import type { Debt, GameState, ID, Region } from '../core/types';
import { clamp, log, random } from '../core/shared';
import { BALANCE, ITEMS, REGIONS } from '../content/catalog';
import { worldNode } from '../world/access';
import { randomStream, streamSeed } from '../world/generation-rng';
import { canPayShared, payShared, rewardParticipants } from './party-rewards';
import { actorIdentity, adjustCountryReputation, adjustOrderChaos, countryAt, defaultCountry, diplomacyBetween, type Country } from './politics';
import { recordTownCrime } from './world-events';
import { currentWar } from './warfare-rules';

const DAY = BALANCE.time.hoursPerDay;
const DEBT_GRACE_HOURS = 15 * DAY;
const WANTED_DECAY_HOURS = 30 * DAY;
const CRIME_COOLDOWN_HOURS = 3 * DAY;
const WANTED_FINE_PER_POINT = 3;

// A local shift has a guaranteed patrol and up to three independent reinforcements.
// Keep the dispatch separate from the RNG used for stealth, escape and combat.
export function guardResponseSize(state: GameState, townId: ID): number {
  const { min, max, chanceMin, chanceMax } = BALANCE.townJustice.guardResponse;
  const security = clamp(state.politics?.towns[townId]?.security ?? 50, 0, 100);
  const chance = chanceMin + (chanceMax - chanceMin) * security / 100;
  const roll = randomStream(streamSeed(state.seed, `guards/${townId}/${state.worldHour}`));
  let count = min;
  for (let slot = min; slot < max; slot++) {
    if (roll() < chance) count++;
  }
  return count;
}

export function canUseBlackMarket(state: GameState): boolean {
  return state.alignment <= -25 || state.underworldReputation >= 20;
}

export function adjustAlignment(state: GameState, amount: number) {
  state.alignment = clamp(state.alignment + amount, -100, 100);
}

export function adjustReputation(state: GameState, region: Region, amount: number) {
  state.regionalReputation[region] = clamp(state.regionalReputation[region] + amount, -100, 100);
}

interface Jurisdiction {
  id: ID;
  name: string;
  country?: Country;
}

function jurisdictionAt(state: GameState, region: Region, nodeId: ID, countryId?: ID): Jurisdiction {
  const country = (countryId ? state.politics?.countries[countryId] : undefined) ??
    (worldNode(state, nodeId)?.region === region ? countryAt(state, nodeId) : undefined) ?? defaultCountry(state, region);
  return country ? { id: country.id, name: country.name, country } : { id: region, name: REGIONS[region].name };
}

function ledger(state: GameState, scope: Jurisdiction) {
  if (scope.country && state.politics) return { wanted: state.politics.wanted, lastWanted: state.politics.lastWanted };
  return { wanted: state.wanted as Record<ID, number>, lastWanted: state.lastWanted as Partial<Record<ID, number>> };
}

function debtCountry(state: GameState, debt: Debt) {
  return debt.countryId ?? defaultCountry(state, debt.regionId)?.id;
}

function jurisdictionDebts(state: GameState, scope: Jurisdiction) {
  return Object.values(state.debts).filter(debt => scope.country ? debtCountry(state, debt) === scope.id : debt.regionId === scope.id);
}

function jurisdictions(state: GameState): Jurisdiction[] {
  if (state.politics) return Object.values(state.politics.countries).map(country => ({ id: country.id, name: country.name, country }));
  return Object.values(REGIONS).map(region => ({ id: region.id, name: region.name }));
}

export function wantedAt(state: GameState, nodeId: ID, countryId?: ID): number {
  const node = worldNode(state, nodeId);
  if (!node) return 0;
  const scope = jurisdictionAt(state, node.region, nodeId, countryId);
  return ledger(state, scope).wanted[scope.id] ?? 0;
}

function adjustWanted(state: GameState, scope: Jurisdiction, amount: number) {
  const { wanted, lastWanted } = ledger(state, scope);
  wanted[scope.id] = clamp((wanted[scope.id] ?? 0) + amount, 0, 100);
  if (amount > 0) lastWanted[scope.id] = state.worldHour;
}

export function changeWanted(state: GameState, region: Region, amount: number, nodeId = state.location.nodeId, countryId?: ID) {
  adjustWanted(state, jurisdictionAt(state, region, nodeId, countryId), amount);
}

export function clearWanted(state: GameState, region: Region, nodeId = state.location.nodeId, countryId?: ID) {
  const scope = jurisdictionAt(state, region, nodeId, countryId);
  const { wanted, lastWanted } = ledger(state, scope);
  wanted[scope.id] = 0;
  delete lastWanted[scope.id];
}

export function recordViolation(
  state: GameState, region: Region, wanted: number, cause: string,
  nodeId = state.location.nodeId, caseId?: ID, incidentSeverity = wanted, discovered = wanted > 0,
  location: 'town' | 'road' = 'town',
) {
  const scope = jurisdictionAt(state, region, nodeId);
  const { wanted: scores, lastWanted } = ledger(state, scope);
  if (scope.country && state.politics) {
    if (incidentSeverity <= 0 && wanted <= 0) return;
    const cases = state.politics.cases;
    const id = `${scope.id}:${state.dynasty.lineageId}:${caseId ?? `crime-${state.worldHour}-${Object.keys(cases).length}`}`;
    const prior = Object.hasOwn(cases, id) ? cases[id] : undefined;
    if (prior && (prior.discovered || wanted <= 0)) return;
    cases[id] = {
      id, actorId: state.player.id, nodeId, countryId: scope.id, hour: state.worldHour,
      severity: clamp(Math.max(incidentSeverity, wanted), 0, 100), reason: cause, discovered,
    };
    if (!prior && location === 'town') recordTownCrime(state, nodeId, cases[id].severity / 10, id);
    if (wanted <= 0) return;
  } else {
    if (discovered && wanted <= 0) return; // Locally billed crimes do not reset the regional clock.
    // Preserve the classic regional decay schedule for pre-P3 saves.
    lastWanted[scope.id] = state.worldHour;
    if (wanted <= 0) return;
  }
  adjustWanted(state, scope, wanted);
  const label = scope.country ? scope.name : '当地';
  log(state, 'CrimeDiscovered', `${cause}，${label}通缉升至 ${scores[scope.id]}。`, [nodeId]).locationId = nodeId;
}

// The nearest endpoint determines the current legal authority only. An assault
// on the open road neither bills that town nor reduces its local security.
export function recordRoadAssault(state: GameState, nodeId: ID, targetId: ID, eventId: ID) {
  const { region } = worldNode(state, nodeId);
  const { assaultReputationLoss, assaultSeverity } = BALANCE.townJustice;
  adjustReputation(state, region, -assaultReputationLoss);
  adjustCountryReputation(state, nodeId, -assaultReputationLoss);
  recordViolation(state, region, assaultSeverity, `在路上袭击${state.npcs[targetId].name}`,
    nodeId, eventId, assaultSeverity, true, 'road');
}

function scopeFine(state: GameState, scope: Jurisdiction) {
  const debtTotal = jurisdictionDebts(state, scope).reduce((total, debt) => total + debt.amount, 0);
  return (ledger(state, scope).wanted[scope.id] ?? 0) * WANTED_FINE_PER_POINT + debtTotal;
}

export function fineCost(state: GameState, region: Region, nodeId = state.location.nodeId, countryId?: ID): number {
  return scopeFine(state, jurisdictionAt(state, region, nodeId, countryId));
}

export function payFine(state: GameState): string | undefined {
  const node = worldNode(state, state.location.nodeId);
  if (state.location.kind !== 'town' || !node) return '须在城镇缴罚款。';
  const countryId = state.guard?.countryId;
  const scope = jurisdictionAt(state, node.region, node.id, countryId);
  const cost = scopeFine(state, scope);
  if (!cost) return '当地没有未清罚款或违约债。';
  if (state.gold < cost) return `需要 ${cost}G 才能缴清当地罚款。`;
  const debts = new Set(jurisdictionDebts(state, scope));
  state.gold -= cost;
  if (scope.country) scope.country.treasury += cost;
  clearWanted(state, node.region, node.id, countryId);
  for (const [id, debt] of Object.entries(state.debts)) {
    if (debts.has(debt)) delete state.debts[id];
  }
  log(state, 'FinePaid', `在${node.name}缴清了 ${cost}G 罚款及违约债。`);
}

export function nextLawBoundary(state: GameState): number | undefined {
  let boundary = Number.POSITIVE_INFINITY;
  for (const debt of Object.values(state.debts)) {
    if (!debt.escalated) boundary = Math.min(boundary, debt.createdHour + DEBT_GRACE_HOURS);
  }
  for (const scope of jurisdictions(state)) {
    const { wanted, lastWanted } = ledger(state, scope);
    if (wanted[scope.id] && !jurisdictionDebts(state, scope).length) {
      boundary = Math.min(boundary, (lastWanted[scope.id] ?? 0) + WANTED_DECAY_HOURS);
    }
  }
  return boundary === Infinity ? undefined : boundary;
}

export function updateLaw(state: GameState) {
  for (const scope of jurisdictions(state)) {
    const debts = jurisdictionDebts(state, scope);
    const uncounted = debts.filter(debt => !debt.escalated)
      .sort((a, b) => a.createdHour - b.createdHour);
    const label = scope.country ? scope.name : '当地';
    while (uncounted.length >= 3) {
      for (const debt of uncounted.splice(0, 3)) debt.escalated = true;
      adjustWanted(state, scope, 20);
      log(state, 'DebtEscalated', `${label}三笔违约债触发通缉。`);
    }
    for (const debt of uncounted) {
      if (state.worldHour >= debt.createdHour + DEBT_GRACE_HOURS) {
        debt.escalated = true;
        adjustWanted(state, scope, 20);
        log(state, 'DebtEscalated', `${label}违约债已拖欠十五日，触发通缉。`);
      }
    }
    const { wanted, lastWanted } = ledger(state, scope);
    if (!debts.length && wanted[scope.id] > 0 &&
        state.worldHour >= (lastWanted[scope.id] ?? 0) + WANTED_DECAY_HOURS) {
      wanted[scope.id] = Math.max(0, wanted[scope.id] - 5);
      lastWanted[scope.id] = state.worldHour;
      log(state, 'WantedDecayed', `三十日无新增违法，${scope.name}的通缉降至 ${wanted[scope.id]}。`);
    }
  }
}

export function crimeCooldown(state: GameState, nodeId = state.location.nodeId): number {
  const previousHour = state.lastCrime[nodeId];
  return previousHour === undefined
    ? 0
    : Math.max(0, previousHour + CRIME_COOLDOWN_HOURS - state.worldHour);
}

export function abstractCrime(state: GameState): string | undefined {
  const node = worldNode(state, state.location.nodeId);
  if (state.location.kind !== 'town' || !node) return '只有在城镇才会遇到此类机会。';
  const remaining = crimeCooldown(state, node.id);
  if (remaining) return `这里还需等待 ${remaining} 小时才会再次出现机会。`;

  const security = state.politics?.towns[node.id]?.security;
  const success = random(state) < (security === undefined ? 0.60 : clamp(.82 - security * .004, .25, .85));
  const discovered = random(state) < (security === undefined ? 0.50 : clamp(.10 + security * .006, .05, .85));
  state.lastCrime[node.id] = state.worldHour;
  adjustAlignment(state, -6);
  adjustOrderChaos(state, -3);
  if (success) state.gold += 10;
  log(state, 'AbstractCrime', success ? '城中的不法尝试得手，获得 10G。' : '城中的不法尝试落空。');
  if (discovered) {
    adjustReputation(state, node.region, -8);
    adjustCountryReputation(state, node.id, -8);
  }
  recordViolation(state, node.region, discovered ? 25 : 0, '卫兵获悉了这次不法行为', node.id, undefined, 25);
}

function prohibited(country: Country, itemId: ID) {
  return Boolean(ITEMS[itemId]?.tags?.some(tag => country.lawProfile.contrabandTags.includes(tag)));
}

export function contrabandRisk(state: GameState, nodeId: ID, itemId: ID, classicRisk = .30) {
  const country = countryAt(state, nodeId);
  if (!country) return classicRisk;
  if (!prohibited(country, itemId)) return 0;
  const security = state.politics?.towns[nodeId]?.security ?? 60;
  return clamp(.10 + security * .004, .08, .65);
}

export interface BorderQuote {
  country?: Country;
  duty: number;
  perPersonDuty: number;
  affordable: boolean;
  blocked?: string;
  contraband: ID[];
}

function entryRestriction(state: GameState, previous: Country | undefined, country: Country | undefined, to: ID, actorId?: ID) {
  if (!previous || !country || previous.id === country.id || country.id === actorIdentity(state, actorId)?.citizenshipId) return;
  const status = diplomacyBetween(state, previous.id, country.id)?.status;
  const policy = country.lawProfile.entryPolicy;
  if (status === 'war' && currentWar(state, previous.id, country.id)?.siege?.townId === to) {
    return `${worldNode(state, to).name}正在被围，暂停由${previous.name}方向入境。`;
  }
  if ((status === 'war' && policy !== 'open') || (status === 'hostile' && policy === 'closed')) {
    return `${country.name}因边境关系暂停由${previous.name}方向入境。`;
  }
}

export function borderRestriction(state: GameState, from: ID, to: ID, actorId?: ID) {
  if (state.politics) return entryRestriction(state, countryAt(state, from), countryAt(state, to), to, actorId);
}

export function borderQuote(state: GameState, from: ID, to: ID): BorderQuote {
  const country = countryAt(state, to);
  const previous = countryAt(state, from);
  const identity = actorIdentity(state);
  if (!country || previous?.id === country.id) {
    return { duty: 0, perPersonDuty: 0, affordable: true, contraband: [] };
  }
  const returning = country.id === identity?.citizenshipId;
  const blocked = entryRestriction(state, previous, country, to);
  const perPersonDuty = returning ? 0 : country.lawProfile.borderDuty;
  const duty = perPersonDuty * rewardParticipants(state).length;
  const items = new Set([...Object.keys(state.inventory), ...Object.values(state.questItems).map(entry => entry.itemId)]);
  return { country, duty, perPersonDuty, affordable: canPayShared(state, duty), blocked, contraband: [...items].filter(id => prohibited(country, id)) };
}

export function settleBorder(state: GameState, from: ID, to: ID): string | undefined {
  const quote = borderQuote(state, from, to);
  if (quote.blocked) return quote.blocked;
  if (!quote.country) return;
  if (!payShared(state, quote.duty)) return `过关需各付 ${quote.perPersonDuty} G。请为队伍筹足关税。`;
  if (quote.duty) {
    quote.country.treasury += quote.duty;
    log(state, 'BorderDutyPaid', `队伍缴付 ${quote.country.name} 入境关税共 ${quote.duty} G。`, [quote.country.id]).locationId = to;
  }
  const itemId = quote.contraband[0];
  if (itemId && random(state) < contrabandRisk(state, to, itemId)) {
    const subject = Object.values(state.questItems).find(item => item.itemId === itemId);
    const caseId = subject?.questId ?? `border-${from}-${to}-${Math.floor(state.worldHour / DAY)}`;
    if (subject && state.quests[subject.questId]) state.quests[subject.questId].discovered = true;
    recordViolation(state, worldNode(state, to).region, 15, `入境时被查出携带${ITEMS[itemId].name}`, to, caseId);
  }
}
