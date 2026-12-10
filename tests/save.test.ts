import { describe, expect, it } from 'vitest';
import { dispatch, newGame } from '../src/core/game';
import { decodeSave, exportSave, importSave, listSaves, loadGame, saveGame } from '../src/persistence/save';
import type { Command, GameState } from '../src/core/types';

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

function start(seed = 1024) {
  return newGame({ name: '乌霭', origin: 'mage', seed });
}

function apply(state: GameState, command: Command): GameState {
  const result = dispatch(state, command);
  if (!result.ok) throw new Error(`${command.type} 失败：${result.error}`);
  return result.state;
}

describe('安全存档', () => {
  it('保留角色、时钟、装备、NPC、委托、迷宫记录和随机数状态', () => {
    const storage = memoryStorage();
    let state = start();
    const delivery = Object.values(state.quests).find(quest =>
      quest.templateId === 'delivery' && quest.originNodeId === 'home')!;
    state = apply(state, { type: 'ACCEPT_QUEST', questId: delivery.id });
    state = apply(state, { type: 'BUY_ITEM', itemId: 'leather' });
    state = apply(state, { type: 'EQUIP_ITEM', itemId: 'leather' });
    state = apply(state, { type: 'WAIT', days: 2 });
    state.location = { kind: 'dungeon', nodeId: 'cave', floor: 1, x: 2, y: 10 };
    state.dungeonState.cave = {
      explored: { '1': ['2,10', '2,9'] }, opened: { '1:5,2': true },
      defeated: { '1:5,9': state.worldHour }, immuneSteps: 0,
    };

    const saved = saveGame('1', state, false, storage);
    expect(saved.ok).toBe(true);
    const exported = exportSave('1', storage);
    if (!exported.ok) throw new Error(exported.error);
    expect(importSave('2', exported.value, false, storage).ok).toBe(true);
    expect(loadGame('2', storage)).toEqual(loadGame('1', storage));
    const loaded = loadGame('2', storage);
    if (!loaded.ok) throw new Error(loaded.error);
    expect(loaded.value.state).toEqual(state);
    expect(loaded.value.state).not.toBe(state);
    expect(Object.keys(loaded.value.state.questItems)).toHaveLength(1);
    expect(loaded.value.state.player.equipment.body).toBe('leather');
    expect(loaded.value.state.inventory.leather ?? 0).toBe(0);
  });

  it('独立覆盖自动槽，手动槽需确认，途中不覆盖任一存档', () => {
    const storage = memoryStorage();
    const older = start(20);
    const newer = start(21);
    expect(saveGame('auto', older, false, storage).ok).toBe(true);
    expect(saveGame('1', older, false, storage).ok).toBe(true);
    expect(saveGame('auto', newer, false, storage).ok).toBe(true);
    expect(saveGame('1', newer, false, storage).ok).toBe(false);
    const rows = listSaves(storage);
    expect(rows.map(row => row.file?.state.seed)).toEqual([21, 20, undefined, undefined]);
    const inProgress: GameState = {
      ...newer,
      location: { kind: 'travel', nodeId: 'home' },
      travel: {
        path: ['home', 'oak'], edgeIndex: 0, paused: 'road',
        segments: [{ from: 'home', to: 'oak', elapsed: 0, hours: 48, encounter: [], resolved: false }],
      },
    };
    expect(saveGame('auto', inProgress, true, storage).ok).toBe(false);
    expect(saveGame('1', inProgress, true, storage).ok).toBe(false);
    expect(listSaves(storage)).toEqual(rows);
  });

  it('损坏或未知版本的 JSON 不替换有效存档，损坏槽不影响其他槽', () => {
    const storage = memoryStorage();
    expect(saveGame('1', start(), false, storage).ok).toBe(true);
    const entry = [...storage.values.entries()][0];
    const data = JSON.parse(entry[1]);
    expect(decodeSave(JSON.stringify({ ...data, schemaVersion: 9000 })).ok).toBe(false);
    expect(decodeSave(JSON.stringify({
      ...data, state: { ...data.state, location: { kind: 'town', nodeId: 'bad-town' } },
    })).ok).toBe(false);
    expect(decodeSave(JSON.stringify({
      ...data, state: { ...data.state, inventory: { potion: -2 } },
    })).ok).toBe(false);
    expect(importSave('1', 'invalid json', true, storage).ok).toBe(false);
    expect(storage.values.get(entry[0])).toBe(entry[1]);
    expect(saveGame('2', start(42), false, storage).ok).toBe(true);
    storage.values.set(entry[0], '{broken');
    expect(listSaves(storage)[1].error).toBeTruthy();
    expect(loadGame('2', storage).ok).toBe(true);
    expect(storage.values.get(entry[0])).toBe('{broken');
  });

  it('保留退休传记并拒绝修改已结束的人生', () => {
    const storage = memoryStorage();
    const retired = apply(start(), { type: 'RETIRE' });
    expect(saveGame('auto', retired, false, storage).ok).toBe(true);
    const loaded = loadGame('auto', storage);
    if (!loaded.ok) throw new Error(loaded.error);
    expect(loaded.value.state.ending).toEqual(retired.ending);
    expect(dispatch(loaded.value.state, { type: 'WAIT', days: 1 }).ok).toBe(false);
  });
});
