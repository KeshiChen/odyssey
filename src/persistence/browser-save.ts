import type { GameState } from '../core/types';
import {
  decodeSave, importSave, listSaves, loadGame, saveGame, SAVE_SLOTS,
  type SaveFile, type SaveResult, type SaveSlot, type SaveSlotInfo,
} from './save';

const DATABASE_NAME = 'endless-odyssey';
const SAVE_STORE = 'saves';
const READ_ERROR = '无法访问浏览器存储。请检查浏览器设置或使用存档导出。';
const WRITE_ERROR = '存档写入失败。请检查浏览器存储权限或可用空间。';
const OVERWRITE_ERROR = '这个存档位已有记录，请确认覆盖。';

let database: Promise<IDBDatabase | undefined> | undefined;
let pendingWrite = Promise.resolve();

function databaseUnavailable(error: unknown): boolean {
  return error instanceof DOMException && ['SecurityError', 'InvalidStateError', 'NotSupportedError'].includes(error.name);
}

function openDatabase(): Promise<IDBDatabase | undefined> {
  if (database) return database;

  const opened = new Promise<IDBDatabase | undefined>((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      const factory = globalThis.indexedDB;
      if (!factory) { resolve(undefined); return; }
      request = factory.open(DATABASE_NAME, 1);
    } catch (error) {
      if (databaseUnavailable(error)) resolve(undefined);
      else reject(error);
      return;
    }

    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error(READ_ERROR));
    };
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(SAVE_STORE)) request.result.createObjectStore(SAVE_STORE);
    };
    request.onerror = () => {
      if (databaseUnavailable(request.error)) resolve(undefined);
      else reject(request.error);
    };
    request.onsuccess = () => {
      const result = request.result;
      if (blocked) { result.close(); return; }
      result.onversionchange = () => {
        result.close();
        if (database === opened) database = undefined;
      };
      result.onclose = () => {
        if (database === opened) database = undefined;
      };
      resolve(result);
    };
  });

  database = opened;
  const clear = () => { if (database === opened) database = undefined; };
  void opened.then(result => { if (!result) clear(); }, clear);
  return opened;
}

function readRecords(db: IDBDatabase, slots: readonly SaveSlot[]): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(SAVE_STORE, 'readonly');
    const store = transaction.objectStore(SAVE_STORE);
    const requests = slots.map(slot => store.get(slot));
    transaction.oncomplete = () => resolve(requests.map(request => request.result));
    transaction.onabort = () => reject(transaction.error);
  });
}

function decodeRecord(record: unknown): SaveResult<SaveFile> {
  if (typeof record === 'string') return decodeSave(record);
  return { ok: false, error: '存档缺少有效的数据。' };
}

export async function browserListSaves(): Promise<SaveSlotInfo[]> {
  try {
    await pendingWrite;
    const db = await openDatabase();
    if (!db) return listSaves();
    const records = await readRecords(db, SAVE_SLOTS);
    const legacy = records.includes(undefined) ? listSaves() : [];
    return SAVE_SLOTS.map((slot, index) => {
      const record = records[index];
      if (record === undefined) return legacy[index];
      const result = decodeRecord(record);
      return result.ok ? { slot, file: result.value } : { slot, error: result.error };
    });
  } catch {
    return SAVE_SLOTS.map(slot => ({ slot, error: READ_ERROR }));
  }
}

export async function browserLoadGame(slot: SaveSlot): Promise<SaveResult<SaveFile>> {
  if (!SAVE_SLOTS.includes(slot)) return { ok: false, error: '没有这个存档位。' };
  try {
    await pendingWrite;
    const db = await openDatabase();
    if (!db) return loadGame(slot);
    const [record] = await readRecords(db, [slot]);
    return record === undefined ? loadGame(slot) : decodeRecord(record);
  } catch {
    return { ok: false, error: READ_ERROR };
  }
}

type CapturedSave = { key: string; text: string };
type CaptureStorage = Pick<Storage, 'getItem' | 'setItem'>;

function hasLegacyRecord(key: string): boolean {
  try {
    return globalThis.localStorage?.getItem(key) != null;
  } catch {
    // The previous storage can be inaccessible while IndexedDB remains writable.
    return false;
  }
}

function writeRecord(db: IDBDatabase, slot: SaveSlot, record: CapturedSave, allowOverwrite: boolean): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(SAVE_STORE, 'readwrite');
    const store = transaction.objectStore(SAVE_STORE);
    let canWrite = true;
    transaction.oncomplete = () => resolve(canWrite);
    transaction.onabort = () => reject(transaction.error);
    if (allowOverwrite) {
      store.put(record.text, slot);
      return;
    }
    const request = store.get(slot);
    request.onsuccess = () => {
      canWrite = request.result === undefined && !hasLegacyRecord(record.key);
      if (canWrite) store.put(record.text, slot);
    };
  });
}

async function queueWrite(
  slot: SaveSlot,
  allowOverwrite: boolean,
  prepare: (storage: CaptureStorage) => SaveResult<SaveFile>,
): Promise<SaveResult<SaveFile>> {
  let record: CapturedSave | undefined;
  const result = prepare({
    getItem: () => null,
    setItem: (key, text) => { record = { key, text }; },
  });
  if (!result.ok) return result;
  if (!record) return { ok: false, error: WRITE_ERROR };
  const captured = record;

  const write = pendingWrite.then(async (): Promise<SaveResult<SaveFile>> => {
    try {
      const db = await openDatabase();
      if (db) {
        if (!await writeRecord(db, slot, captured, allowOverwrite)) return { ok: false, error: OVERWRITE_ERROR };
      } else {
        const storage = globalThis.localStorage;
        if (!allowOverwrite && storage.getItem(captured.key) !== null) return { ok: false, error: OVERWRITE_ERROR };
        storage.setItem(captured.key, captured.text);
      }
      return result;
    } catch {
      return { ok: false, error: WRITE_ERROR };
    }
  });
  pendingWrite = write.then(() => undefined);
  return write;
}

export function browserSaveGame(slot: SaveSlot, state: GameState, allowOverwrite = false): Promise<SaveResult<SaveFile>> {
  return queueWrite(slot, slot === 'auto' || allowOverwrite, storage => saveGame(slot, state, allowOverwrite, storage));
}

export function browserImportSave(slot: SaveSlot, text: string, allowOverwrite = false): Promise<SaveResult<SaveFile>> {
  return queueWrite(slot, allowOverwrite, storage => importSave(slot, text, allowOverwrite, storage));
}

export async function browserExportSave(slot: SaveSlot): Promise<SaveResult<string>> {
  const result = await browserLoadGame(slot);
  return result.ok ? { ok: true, value: JSON.stringify(result.value, null, 2) } : result;
}
