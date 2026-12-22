import type { GameState } from '../core/types';
import { initializeActorArsenal } from '../core/shared';
import { BALANCE } from '../content/catalog';
import { LEGACY_CONTENT_VERSIONS, migrateLegacyState, normalizeParsedEquipment } from './migrations';
import { validateGameState } from './validate';
import { normalizeQuestGuests } from '../systems/quests';
import { initializeBounties } from '../systems/bounties';

export const SCHEMA_VERSION = BALANCE.schemaVersion;
export const CONTENT_VERSION = BALANCE.contentVersion;
export const SAVE_SLOTS = ['auto', '1', '2', '3'] as const;
export type SaveSlot = (typeof SAVE_SLOTS)[number];

export type SaveResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export interface SaveFile {
  schemaVersion: number;
  contentVersion: string;
  savedAt: string;
  state: GameState;
}

export interface SaveSlotInfo {
  slot: SaveSlot;
  file?: SaveFile;
  error?: string;
}

type SaveStorage = Pick<Storage, 'getItem' | 'setItem'>;

const STORAGE_PREFIX = 'endless-odyssey.save.';
const STORAGE_ERROR = '无法访问浏览器存储。请检查浏览器设置或使用存档导出。';
const EMPTY_SLOT = '这个存档位是空的。';

function fail(error: string): SaveResult<never> {
  return { ok: false, error };
}

function keyFor(slot: SaveSlot) {
  return STORAGE_PREFIX + slot;
}

function getStorage(storage?: SaveStorage): SaveStorage {
  const result = storage ?? globalThis.localStorage;
  if (!result) throw new Error(STORAGE_ERROR);
  return result;
}

export function isSafeToSave(state: GameState): boolean {
  return !state.combat && !state.travel && !state.guard &&
    (state.location.kind === 'town' || state.location.kind === 'dungeon');
}

export function decodeSave(text: string): SaveResult<SaveFile> {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return fail('存档 JSON 无法读取。');
  }
  try {
    return decodeFile(data);
  } catch {
    // Malformed cross-references must not escape into the import UI or overwrite a slot.
    return fail('存档中的角色、地点或世界状态无效。');
  }
}

function decodeFile(data: unknown): SaveResult<SaveFile> {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return fail('存档缺少有效的数据。');
  }
  const file = data as Record<string, unknown>;
  const current = file.schemaVersion === SCHEMA_VERSION && file.contentVersion === CONTENT_VERSION;
  const legacy = (file.schemaVersion === 1 || file.schemaVersion === 2 || file.schemaVersion === 3 || file.schemaVersion === 4) &&
    LEGACY_CONTENT_VERSIONS[file.schemaVersion] === file.contentVersion ? file.schemaVersion : undefined;
  if (!current && !legacy) {
    return fail('这个存档版本无法载入。');
  }
  if (typeof file.savedAt !== 'string' || !Number.isFinite(Date.parse(file.savedAt))) {
    return fail('存档时间无效。');
  }
  let state: unknown = file.state;
  if (!current && legacy !== undefined) {
    try {
      state = migrateLegacyState(state, legacy);
    } catch {
      return fail('旧存档中的世界状态无法迁移。');
    }
  }
  if (!normalizeParsedEquipment(state) || !validateGameState(state) || !isSafeToSave(state)) {
    return fail('存档中的角色、地点或世界状态无效。');
  }
  initializeActorArsenal(state.player);
  for (const npc of Object.values(state.npcs)) initializeActorArsenal(npc);
  for (const archive of state.dynasty.archives) initializeActorArsenal(archive.actor);
  if (!state.ending) normalizeQuestGuests(state);
  initializeBounties(state);
  return {
    ok: true,
    value: {
      schemaVersion: SCHEMA_VERSION,
      contentVersion: CONTENT_VERSION,
      savedAt: file.savedAt,
      state,
    },
  };
}

export function loadGame(slot: SaveSlot, storage?: SaveStorage): SaveResult<SaveFile> {
  if (!SAVE_SLOTS.includes(slot)) return fail('没有这个存档位。');
  try {
    const text = getStorage(storage).getItem(keyFor(slot));
    return text === null ? fail(EMPTY_SLOT) : decodeSave(text);
  } catch {
    return fail(STORAGE_ERROR);
  }
}

export function listSaves(storage?: SaveStorage): SaveSlotInfo[] {
  return SAVE_SLOTS.map(slot => {
    const result = loadGame(slot, storage);
    if (result.ok) return { slot, file: result.value };
    return result.error === EMPTY_SLOT ? { slot } : { slot, error: result.error };
  });
}

function storeFile(
  slot: SaveSlot,
  file: SaveFile,
  allowOverwrite: boolean,
  storage?: SaveStorage,
): SaveResult<SaveFile> {
  if (!SAVE_SLOTS.includes(slot)) return fail('没有这个存档位。');
  try {
    const store = getStorage(storage);
    const key = keyFor(slot);
    if (!allowOverwrite && store.getItem(key) !== null) {
      return fail('这个存档位已有记录，请确认覆盖。');
    }
    store.setItem(key, JSON.stringify(file));
    return { ok: true, value: file };
  } catch {
    return fail('存档写入失败。请检查浏览器存储权限或可用空间。');
  }
}

export function saveGame(
  slot: SaveSlot,
  state: GameState,
  allowOverwrite = false,
  storage?: SaveStorage,
): SaveResult<SaveFile> {
  if (!isSafeToSave(state)) return fail('抵达目的地或结束战斗后才能保存。');
  if (!validateGameState(state)) return fail('当前世界状态无法保存。');
  const file = {
    schemaVersion: SCHEMA_VERSION,
    contentVersion: CONTENT_VERSION,
    savedAt: new Date().toISOString(),
    state,
  };
  return storeFile(slot, file, slot === 'auto' || allowOverwrite, storage);
}

export function exportSave(slot: SaveSlot, storage?: SaveStorage): SaveResult<string> {
  const result = loadGame(slot, storage);
  return result.ok ? { ok: true, value: JSON.stringify(result.value, null, 2) } : result;
}

export function importSave(
  slot: SaveSlot,
  text: string,
  allowOverwrite = false,
  storage?: SaveStorage,
): SaveResult<SaveFile> {
  const result = decodeSave(text);
  if (!result.ok) return result;
  return storeFile(slot, result.value, allowOverwrite, storage);
}
