import { initializeLegacyWorld } from '../core/game';
import type { Actor, GameState } from '../core/types';
import { BALANCE } from '../content/catalog';
import { initializeWarfare } from '../systems/warfare';
import {
  validateLegacyGameState, validateP1GameState, validateP3GameState, type LegacyActor, type LegacyGameState, type P1GameState,
} from './validate';

export const LEGACY_CONTENT_VERSIONS = { 1: '1.0.0', 2: '1.1.0', 3: '1.2.0', 4: '1.3.0' } as const;
export type LegacyVersion = keyof typeof LEGACY_CONTENT_VERSIONS;

const renamedSlots = { weapon: 'mainHand', armor: 'body' } as const;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function remapEquippedSlots(equipment: Record<string, unknown>): boolean {
  for (const [previous, current] of Object.entries(renamedSlots)) {
    if (!Object.hasOwn(equipment, previous)) continue;
    if (Object.hasOwn(equipment, current)) return false;
    equipment[current] = equipment[previous];
    delete equipment[previous];
  }
  return true;
}

function upgradeActor<T extends LegacyActor>(source: T): Omit<T, 'equipment'> & Pick<Actor, 'equipment'> {
  const { equipment, ...actor } = source;
  const fields: Record<string, unknown> = { ...equipment };
  remapEquippedSlots(fields);
  return { ...actor, equipment: fields as Actor['equipment'] };
}

export function normalizeParsedActors(value: unknown): boolean {
  if (!record(value)) return true;
  const residents = record(value.npcs) ? Object.values(value.npcs) : [];
  const archives = record(value.dynasty) && Array.isArray(value.dynasty.archives) ? value.dynasty.archives : [];
  const children = record(value.dynasty) && Array.isArray(value.dynasty.children) ? value.dynasty.children : [];
  const actors = [value.player, ...residents, ...archives.map(entry => record(entry) ? entry.actor : undefined),
    ...children, ...children.map(child => record(child) ? child.upbringing : undefined)];
  // Only normalize parsed save objects. Every old reward already credited personal potential.
  for (const actor of actors) {
    if (!record(actor)) continue;
    if (Object.hasOwn(actor, 'lifetimeXP')) {
      const total = actor.lifetimeXP;
      if (typeof total !== 'number' || !Number.isSafeInteger(total) || total < 0) return false;
      delete actor.lifetimeXP;
    }
    if (record(actor.equipment) && !remapEquippedSlots(actor.equipment)) return false;
  }
  return true;
}

function restoreInteractionDays(legacy: LegacyGameState) {
  const hoursPerDay = BALANCE.time.hoursPerDay;
  const latestDay = Math.floor(legacy.worldHour / hoursPerDay);
  const interactions = new Map<string, Set<number>>();
  for (const event of legacy.history) {
    if (event.type !== 'Talked' && event.type !== 'Gifted') continue;
    const npcId = event.subjectIds[0];
    const day = Math.floor(Math.max(0, event.hour - 1) / hoursPerDay);
    if (!Object.hasOwn(legacy.npcs, npcId) || day > latestDay) continue;
    const recorded = interactions.get(npcId) ?? new Set<number>();
    recorded.add(day);
    interactions.set(npcId, recorded);
  }
  for (const npc of Object.values(legacy.npcs)) {
    const days = interactions.get(npc.id) ?? new Set<number>();
    for (const day of [npc.lastTalkDay, npc.lastGiftDay]) {
      if (day !== undefined && day >= 0 && day <= latestDay) days.add(day);
    }
    if (days.size) npc.interactionDays = [...days].sort((a, b) => a - b);
  }
}

function upgradeP0(value: unknown): P1GameState | undefined {
  if (!validateLegacyGameState(value)) return;
  const legacy = structuredClone(value);
  restoreInteractionDays(legacy);
  for (const progress of Object.values(legacy.dungeonState)) {
    for (const [chest, opened] of Object.entries(progress.opened)) {
      if (opened) (progress.chestHours ??= {})[chest] ??= legacy.worldHour;
    }
  }
  return {
    ...legacy,
    schemaVersion: 2,
    regionalReputation: { ...legacy.regionalReputation, west: 0, coast: 0 },
    wanted: { ...legacy.wanted, west: 0, coast: 0 },
    houses: {},
    settings: { permadeath: false, autoBattleIds: [] },
  };
}

export function migrateLegacyState(value: unknown, version: LegacyVersion): unknown {
  if (!record(value) || value.warfare !== undefined) return;
  if (version === 4) {
    // Seed existing diplomatic wars on the saved day. Never replay the prior calendar.
    if (!normalizeParsedActors(value) || !validateP3GameState(value)) return;
    const state: GameState = { ...value, schemaVersion: BALANCE.schemaVersion as GameState['schemaVersion'] };
    if (state.worldSimulation) initializeWarfare(state);
    return state;
  }
  if (version === 3) {
    if (value.schemaVersion !== 3 || value.world !== undefined ||
        value.politics !== undefined || value.worldSimulation !== undefined) return;
    return { ...value, schemaVersion: BALANCE.schemaVersion };
  }
  const legacy = version === 1 ? upgradeP0(value) :
    validateP1GameState(value) ? structuredClone(value) : undefined;
  if (!legacy) return;
  const state: GameState = {
    ...legacy,
    schemaVersion: BALANCE.schemaVersion as GameState['schemaVersion'],
    player: upgradeActor(legacy.player),
    npcs: Object.fromEntries(Object.entries(legacy.npcs).map(([id, npc]) => [id, upgradeActor(npc)])),
    regionalReputation: { ...legacy.regionalReputation, south: 0 },
    wanted: { ...legacy.wanted, south: 0 },
    settings: { ...legacy.settings, expandedArsenal: false },
    dynasty: { generation: 1, lineageId: 'founder', startedHour: 0, historyStart: 0, children: [], archives: [] },
  };
  initializeLegacyWorld(state);
  return state;
}
