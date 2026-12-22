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

  it('保留途中已解决的遭遇和剩余路线，手动存档、自动存档及导入后均可继续或结束', () => {
    const storage = memoryStorage();
    const road = dispatch(start(24000), { type: 'TRAVEL_TO', nodeId: 'port' });
    if (!road.ok) throw Error(road.error);
    expect(road.state.travel?.paused).toBe('encounter');
    expect(road.autosave).toBe(false);
    expect(saveGame('1', road.state, false, storage).ok).toBe(false);
    const stop = dispatch(road.state, { type: 'PEACE_TRAVEL' });
    if (!stop.ok) throw Error(stop.error);
    expect(stop.autosave).toBe(true);
    expect(stop.state.travel?.segments[0]).toMatchObject({ to: 'oak', elapsed: 48, resolved: true });
    expect(saveGame('auto', stop.state, false, storage).ok).toBe(true);
    expect(saveGame('1', stop.state, false, storage).ok).toBe(true);
    const json = exportSave('1', storage);
    if (!json.ok) throw Error(json.error);
    expect(importSave('2', json.value, false, storage).ok).toBe(true);
    const reference = apply(stop.state, { type: 'CONTINUE_TRAVEL' });
    expect(reference.location.nodeId).toBe('port');
    expect(reference.travel).toBeUndefined();
    for (const slot of ['auto', '1', '2'] as const) {
      const loaded = loadGame(slot, storage);
      if (!loaded.ok) throw Error(loaded.error);
      const state = loaded.value.state;
      expect(state).toEqual(stop.state);
      expect(apply(state, { type: 'CONTINUE_TRAVEL' })).toEqual(reference);
      const ended = dispatch(state, { type: 'RETREAT_TRAVEL' });
      if (!ended.ok) throw Error(ended.error);
      expect(ended.autosave).toBe(true);
      expect(ended.state.travel).toBeUndefined();
      expect(ended.state.location.nodeId).toBe('oak');
      expect(ended.state.worldHour).toBe(state.worldHour);
    }
  });

  it('大型随机世界穿过迷宫路口后读档保留目的地和预先生成的下段遭遇', () => {
    const storage = memoryStorage();
    const initial = newGame({ name: '洛岚', origin: 'warrior', worldMode: 'random', worldSize: 'large', seed: 12 });
    let state = apply(initial, { type: 'TRAVEL_TO', nodeId: 'w-town-52' });
    for (let i = 0; i < 3; i++) state = apply(state, { type: 'CONTINUE_TRAVEL' });
    expect(state.travel?.meeting).toMatchObject({ npcId: 'w-town-12-person-3', hour: 108 });
    state = apply(state, { type: 'CONTINUE_TRAVEL' });
    expect(state.travel?.edgeIndex).toBe(4);
    expect(state.travel?.segments.at(-1)?.encounter.length).toBeGreaterThan(0);
    expect(saveGame('1', state, false, storage).ok).toBe(true);
    const loaded = loadGame('1', storage);
    if (!loaded.ok) throw Error(loaded.error);
    expect(loaded.value.state.travel).toEqual(state.travel);
    const resumed = apply(loaded.value.state, { type: 'CONTINUE_TRAVEL' });
    expect(resumed).toEqual(apply(state, { type: 'CONTINUE_TRAVEL' }));
    expect(resumed.travel?.paused).toBe('encounter');
    expect(saveGame('1', resumed, true, storage).ok).toBe(false);
    expect(loadGame('1', storage)).toEqual(loaded);
  });

  it('拒绝伪造的停靠点、路段、遭遇及绕过拦截的标记，不覆盖存档', () => {
    const storage = memoryStorage();
    const stop = apply(start(42), { type: 'TRAVEL_TO', nodeId: 'port' });
    expect(saveGame('1', stop, false, storage).ok).toBe(true);
    const original = storage.values.values().next().value!;
    const mutations: ((state: GameState) => void)[] = [
      s => { s.location.nodeId = 'home'; },
      s => { s.travel!.paused = 'encounter'; },
      s => { s.travel!.edgeIndex++; },
      s => { s.travel!.segments.pop(); },
      s => { s.travel!.path[2] = 'home'; },
      s => { s.travel!.segments[0].elapsed = 1; },
      s => { s.travel!.segments[0].encounter = ['rat']; },
      s => { s.travel!.segments[1].from = 'port'; },
      s => { s.travel!.segments[1].hours = 0; },
      s => { s.travel!.segments[1].elapsed = 1; },
      s => { s.travel!.segments[1].resolved = true; },
      s => { s.travel!.segments[1].encounter = ['missing']; },
      s => { s.travel!.segments[1].encounter = Array(5).fill('rat'); },
      s => { s.travel!.bypassGuard = true; },
      s => { s.travel!.returning = true; },
    ];
    for (const mutate of mutations) {
      const data = JSON.parse(original);
      mutate(data.state);
      expect(importSave('1', JSON.stringify(data), true, storage).ok).toBe(false);
      expect(storage.values.values().next().value).toBe(original);
    }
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
