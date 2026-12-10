import type { GameState, Region } from '../core/types';
import { clamp, log, random } from '../core/shared';
import { BALANCE, NODES, REGIONS } from '../content/catalog';

const DAY = BALANCE.time.hoursPerDay;
const DEBT_GRACE_HOURS = 15 * DAY;
const WANTED_DECAY_HOURS = 30 * DAY;
const CRIME_COOLDOWN_HOURS = 3 * DAY;

export function canUseBlackMarket(state: GameState): boolean {
  return state.alignment <= -25 || state.underworldReputation >= 20;
}

export function adjustAlignment(state: GameState, amount: number) {
  state.alignment = clamp(state.alignment + amount, -100, 100);
}

export function adjustReputation(state: GameState, region: Region, amount: number) {
  state.regionalReputation[region] = clamp(state.regionalReputation[region] + amount, -100, 100);
}

export function changeWanted(state: GameState, region: Region, amount: number) {
  state.wanted[region] = clamp(state.wanted[region] + amount, 0, 100);
  if (amount > 0) state.lastWanted[region] = state.worldHour;
}

export function recordViolation(state: GameState, region: Region, wanted: number, cause: string) {
  state.lastWanted[region] = state.worldHour;
  if (wanted <= 0) return;
  changeWanted(state, region, wanted);
  log(state, 'CrimeDiscovered', `${cause}，当地通缉升至 ${state.wanted[region]}。`);
}

function regionalDebts(state: GameState, region: Region) {
  return Object.values(state.debts).filter(debt => debt.regionId === region);
}

export function fineCost(state: GameState, region: Region): number {
  const debtTotal = regionalDebts(state, region).reduce((total, debt) => total + debt.amount, 0);
  return state.wanted[region] * 3 + debtTotal;
}

export function payFine(state: GameState): string | undefined {
  const node = NODES[state.location.nodeId];
  if (state.location.kind !== 'town' || !node) return '须在城镇缴罚款。';
  const cost = fineCost(state, node.region);
  if (!cost) return '当地没有未清罚款或违约债。';
  if (state.gold < cost) return `需要 ${cost}G 才能缴清当地罚款。`;
  state.gold -= cost;
  state.wanted[node.region] = 0;
  delete state.lastWanted[node.region];
  for (const [id, debt] of Object.entries(state.debts)) {
    if (debt.regionId === node.region) delete state.debts[id];
  }
  log(state, 'FinePaid', `在${node.name}缴清了 ${cost}G 罚款及违约债。`);
}

export function nextLawBoundary(state: GameState): number | undefined {
  let boundary = Number.POSITIVE_INFINITY;
  for (const debt of Object.values(state.debts)) {
    if (!debt.escalated) boundary = Math.min(boundary, debt.createdHour + DEBT_GRACE_HOURS);
  }
  for (const region of Object.keys(REGIONS) as Region[]) {
    if (state.wanted[region] && !regionalDebts(state, region).length) {
      boundary = Math.min(boundary, (state.lastWanted[region] ?? 0) + WANTED_DECAY_HOURS);
    }
  }
  return boundary === Infinity ? undefined : boundary;
}

export function updateLaw(state: GameState) {
  for (const region of Object.keys(REGIONS) as Region[]) {
    const debts = regionalDebts(state, region);
    const uncounted = debts.filter(debt => !debt.escalated)
      .sort((a, b) => a.createdHour - b.createdHour);
    while (uncounted.length >= 3) {
      for (const debt of uncounted.splice(0, 3)) debt.escalated = true;
      changeWanted(state, region, 20);
      log(state, 'DebtEscalated', '当地三笔违约债触发通缉。');
    }
    for (const debt of uncounted) {
      if (state.worldHour >= debt.createdHour + DEBT_GRACE_HOURS) {
        debt.escalated = true;
        changeWanted(state, region, 20);
        log(state, 'DebtEscalated', '当地违约债已拖欠十五日，触发通缉。');
      }
    }
    if (!debts.length && state.wanted[region] > 0 &&
        state.worldHour >= (state.lastWanted[region] ?? 0) + WANTED_DECAY_HOURS) {
      state.wanted[region] = Math.max(0, state.wanted[region] - 5);
      state.lastWanted[region] = state.worldHour;
      log(state, 'WantedDecayed', `三十日无新增违法，${REGIONS[region].name}的通缉降至 ${state.wanted[region]}。`);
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
  const node = NODES[state.location.nodeId];
  if (state.location.kind !== 'town' || !node) return '只有在城镇才会遇到此类机会。';
  const remaining = crimeCooldown(state, node.id);
  if (remaining) return `这里还需等待 ${remaining} 小时才会再次出现机会。`;

  const success = random(state) < 0.60;
  const discovered = random(state) < 0.50;
  state.lastCrime[node.id] = state.worldHour;
  adjustAlignment(state, -6);
  if (success) state.gold += 10;
  log(state, 'AbstractCrime', success ? '城中的不法尝试得手，获得 10G。' : '城中的不法尝试落空。');
  if (discovered) adjustReputation(state, node.region, -8);
  recordViolation(state, node.region, discovered ? 25 : 0, '卫兵获悉了这次不法行为');
}
