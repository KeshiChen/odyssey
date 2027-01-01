import { describe, expect, it } from 'vitest';
import { withLegacyChild } from './legacy-child';
import { BALANCE, ITEMS, NODES, ORIGINS, SKILLS, SPELLS } from '../src/content/catalog';
import { dispatch, newGame } from '../src/core/game';
import { questGuests } from '../src/core/quest-guests';
import { maxStamina } from '../src/core/shared';
import type { Command, GameState, Quest } from '../src/core/types';
import { CONTENT_VERSION, SCHEMA_VERSION, decodeSave, exportSave, importSave, loadGame, saveGame } from '../src/persistence/save';
import type { LegacyActor, LegacyGameState, LegacyNPC, P1GameState } from '../src/persistence/validate';
import { adulthoodHour } from '../src/systems/dynasty';
import { dungeonFloor } from '../src/systems/dungeon';

class MemoryStorage {
  values = new Map<string, string>();

  getItem(key: string) {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
}

const savedAt = '2026-12-09T06:04:00.000Z';
const slotOne = 'endless-odyssey.save.1';
const slotTwo = 'endless-odyssey.save.2';

function legacySave() {
  const player: LegacyActor = {
    id: 'player', name: '旧册旅人', birthHour: -155520, origin: 'warrior', gender: '未说明',
    appearance: '旅人', stats: { STR: 17, AGI: 11, INT: 7, SPI: 8 },
    hp: 103, mp: 47, fatigue: 40, lifetimeXP: 39, potential: 19, alive: true,
    equipment: { weapon: 'sword', armor: 'leather', accessory: 'charm' }, spells: [],
  };
  const lorren: LegacyNPC = {
    ...player, id: 'oak_loran', name: '洛岚', birthHour: -216000, gender: '男',
    stats: { STR: 16, AGI: 11, INT: 7, SPI: 8 },
    equipment: { weapon: 'sword', armor: 'cloth' }, homeNodeId: 'oak', nodeId: 'oak',
    personality: ['逐利', '勇敢'], alignment: -10, affinity: 11, gold: 33, role: '佣兵',
    status: 'party', recruitable: true, preferredItem: 'potion', dialogue: '我会守到天明。',
    memory: ['event-1'], relationships: { player: 11 }, lastTalkDay: 12,
  };
  const issuer: LegacyNPC = {
    ...lorren, id: 'home_yin', name: '伊芮', homeNodeId: 'home', nodeId: 'home',
    status: 'alive', role: '村中抄写员', recruitable: false, memory: [], relationships: {},
    alignment: 28, affinity: 8, personality: ['重情', '正直'], preferredItem: 'grain',
  };
  const accepted: Quest = {
    id: 'quest-3', templateId: 'retrieve', title: '旅店旧货', description: '探寻苔石洞。',
    issuerId: issuer.id, originNodeId: 'home', targetNodeId: 'cave', targetFloor: 2,
    itemId: 'relic', quantity: 1, status: 'accepted', risk: 2, illegal: false, progress: 0,
    offerExpiryHour: 360, acceptedHour: 264, deadlineHour: 480, rewardGold: 80, rewardXP: 45,
    reimbursement: 0, discovered: false, settled: false,
  };
  const state: LegacyGameState = {
    schemaVersion: 1, seed: 1, rngState: 17288999, worldHour: 292, player,
    npcs: { [lorren.id]: lorren, [issuer.id]: issuer }, partyIds: [lorren.id],
    gold: 45, inventory: { potion: 2 }, questItems: {},
    alignment: 3, regionalReputation: { river: 8, north: -2 }, wanted: { river: 5, north: 0 },
    debts: {}, underworldReputation: 0, quests: { [accepted.id]: accepted }, nextQuestId: 4,
    dungeonState: { cave: { explored: { '1': ['5,10'] }, opened: { '1:5,2': true }, defeated: {}, immuneSteps: 0 } },
    marketState: { home: { potion: 1, leather: 0 } },
    location: { kind: 'dungeon', nodeId: 'cave', floor: 1, x: 5, y: 10 },
    eventFlags: { departure: true }, discovered: ['home', 'oak', 'cave'], travelRemainder: 0,
    recentTown: 'oak', lastCrime: {}, lastWanted: { river: 200 },
    history: [{
      id: 'event-1', hour: 289, type: 'Talked', subjectIds: [lorren.id],
      locationId: 'oak', text: '洛岚说：「我会守到天明。」', reputation: [8, -2],
    }],
  };
  return { schemaVersion: 1, contentVersion: '1.0.0', savedAt, state };
}

function previousLifeSave() {
  const old = legacySave().state;
  const state: P1GameState = {
    ...old,
    schemaVersion: 2,
    regionalReputation: { ...old.regionalReputation, west: 22, coast: -3 },
    wanted: { ...old.wanted, west: 10, coast: 19 },
    houses: { home: { purchasedHour: 180, storage: { potion: 2, leather: 1 } } },
    partner: { npcId: 'oak_loran', sinceHour: 216, nodeId: 'home', lastContactDay: 9 },
    settings: { permadeath: true, autoBattleIds: ['oak_loran'] },
    location: { kind: 'town', nodeId: 'cedar' },
    recentTown: 'cedar',
    discovered: [...old.discovered, 'cedar'],
    history: [...old.history, {
      id: 'event-2', hour: 292, type: 'Arrived', subjectIds: ['cedar'], locationId: 'cedar',
      text: '抵达赤杉镇。', reputation: [8, -2, 22, -3],
    }],
  };
  return { schemaVersion: 2, contentVersion: '1.1.0', savedAt, state };
}

function loaded(text: string) {
  const result = decodeSave(text);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

describe('P0 与 P1 存档迁移', () => {
  it('保留安全进度与随机数，仅初始化新地区和人生字段', () => {
    const original = legacySave();
    const json = JSON.stringify(original);
    const first = loaded(json);
    expect(first).toEqual(loaded(json));
    expect(first).toMatchObject({ schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION, savedAt });
    const state = first.state;
    expect(state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(state.worldHour).toBe(292);
    expect(state.rngState).toBe(original.state.rngState);
    const { equipment: oldEquipment, lifetimeXP: playerXP, ...oldPlayer } = original.state.player;
    expect(playerXP).toBe(39);
    expect(state.player).toMatchObject(oldPlayer);
    expect(state.player.equipment).toEqual({ mainHand: oldEquipment.weapon, body: oldEquipment.armor, accessory: oldEquipment.accessory });
    expect(state.player.sp).toBe(maxStamina(state.player));
    expect(state.player.potential).toBe(19);
    expect(state.player).not.toHaveProperty('lifetimeXP');
    expect(state.npcs.oak_loran.potential).toBe(19);
    expect(state.npcs.oak_loran).not.toHaveProperty('lifetimeXP');
    expect(state.player.skills).toEqual([]);
    expect(state.player.lifespanHour).toBeGreaterThan(state.worldHour);
    const { equipment: oldCompanionEquipment, lifetimeXP: companionXP, ...oldCompanion } = original.state.npcs.oak_loran;
    expect(companionXP).toBe(39);
    expect(state.npcs.oak_loran).toMatchObject(oldCompanion);
    expect(state.npcs.oak_loran.equipment).toEqual({ mainHand: oldCompanionEquipment.weapon, body: oldCompanionEquipment.armor });
    expect(state.npcs.oak_loran.sp).toBe(maxStamina(state.npcs.oak_loran));
    expect(state.npcs.oak_loran.skills).toEqual([]);
    expect(state.npcs.oak_loran.interactionDays).toEqual([12]);
    expect(Object.keys(state.npcs).length).toBeGreaterThan(15);
    expect(state.partyIds).toEqual(['oak_loran']);
    expect(state.quests['quest-3']).toEqual(original.state.quests['quest-3']);
    expect(state.history).toEqual(original.state.history);
    expect(state.location).toEqual(original.state.location);
    expect(state.inventory).toEqual(original.state.inventory);
    expect(state.dungeonState).toMatchObject(original.state.dungeonState);
    expect(state.dungeonState.cave.chestHours).toEqual({ '1:5,2': state.worldHour });
    expect(state.marketState.home).toMatchObject({ potion: 1, leather: 0 });
    expect(state.regionalReputation).toEqual({ river: 8, north: -2, west: 0, coast: 0, south: 0 });
    expect(state.wanted).toEqual({ river: 5, north: 0, west: 0, coast: 0, south: 0 });
    expect(state.houses).toEqual({});
    expect(state.settings).toEqual({ permadeath: false, autoBattleIds: [], expandedArsenal: false });
    expect(state.dynasty).toMatchObject({ generation: 1, startedHour: 0, historyStart: 0, children: [], archives: [] });
  });

  it('读槽不回写旧文件，迁移后的导出与导入生成独立的新版记录', () => {
    const storage = new MemoryStorage();
    const old = JSON.stringify(legacySave());
    storage.setItem(slotOne, old);
    const read = loadGame('1', storage);
    expect(read.ok).toBe(true);
    expect(storage.getItem(slotOne)).toBe(old);
    const exported = exportSave('1', storage);
    if (!exported.ok) throw new Error(exported.error);
    expect(loaded(exported.value)).toEqual(loaded(old));
    expect(importSave('2', old, false, storage).ok).toBe(true);
    expect(storage.getItem(slotOne)).toBe(old);
    expect(loaded(storage.getItem(slotTwo)!)).toEqual(loaded(old));
    expect(JSON.parse(storage.getItem(slotTwo)!).schemaVersion).toBe(SCHEMA_VERSION);
  });

  it('格式无效以及版本不匹配时保留目标和其他现有存档', () => {
    const storage = new MemoryStorage();
    const valid = legacySave();
    const original = JSON.stringify(valid);
    storage.setItem(slotOne, original);
    storage.setItem(slotTwo, original);
    const malformed = { ...valid, state: { ...valid.state, worldHour: -1 } };
    expect(importSave('1', JSON.stringify(malformed), true, storage).ok).toBe(false);
    expect(importSave('1', JSON.stringify({ ...valid, contentVersion: '1.1.0' }), true, storage).ok).toBe(false);
    expect(storage.getItem(slotOne)).toBe(original);
    expect(storage.getItem(slotTwo)).toBe(original);
  });

  it('保留 P0 已结束的冒险与原结局时刻', () => {
    const original = legacySave();
    original.state.location = { kind: 'town', nodeId: 'oak' };
    original.state.ending = { type: 'retirement', title: '归乡旅人', reason: '选择退休。', hour: 292 };
    const migrated = loaded(JSON.stringify(original)).state;
    expect(migrated.ending).toEqual(original.state.ending);
  });

  it('保留 P1 住宅储藏、伴侣、四区进度和不同历史时期的记录', () => {
    const source = previousLifeSave();
    const storage = new MemoryStorage();
    const raw = JSON.stringify(source);
    storage.setItem(slotOne, raw);
    const opened = loadGame('1', storage);
    if (!opened.ok) throw new Error(opened.error);
    const migrated = opened.value.state;
    expect(migrated).toMatchObject({
      worldHour: source.state.worldHour, rngState: source.state.rngState, location: source.state.location,
      houses: source.state.houses, partner: source.state.partner,
      settings: { ...source.state.settings, expandedArsenal: false },
      regionalReputation: { ...source.state.regionalReputation, south: 0 },
      wanted: { ...source.state.wanted, south: 0 },
      dynasty: { generation: 1, historyStart: 0, children: [], archives: [] },
    });
    expect(migrated.history).toEqual(source.state.history);
    expect(migrated.player.equipment).toEqual({ mainHand: 'sword', body: 'leather', accessory: 'charm' });
    expect(migrated.npcs.oak_loran.equipment).toEqual({ mainHand: 'sword', body: 'cloth' });
    expect(migrated.inventory).toEqual(source.state.inventory);
    expect(migrated.houses).toEqual(source.state.houses);
    expect(storage.getItem(slotOne)).toBe(raw);
    expect(importSave('2', raw, false, storage).ok).toBe(true);
    expect(loaded(storage.getItem(slotTwo)!).state).toEqual(migrated);
  });

  it('旧版随身资金与散装物品归原玩家，同行者仍保有自己的资产', () => {
    const source = legacySave();
    const original = source.state.npcs.oak_loran;
    original.nodeId = 'cave';
    original.status = 'dead';
    original.alive = false;
    original.hp = 0;
    source.state.partyIds = [];
    source.state.history.push({
      id: 'event-2', hour: source.state.worldHour, type: 'NpcDied', subjectIds: [original.id],
      locationId: 'cave', text: '洛岚已经身故。', reputation: [8, -2],
    });
    const migrated = loaded(JSON.stringify(source)).state;
    expect(migrated.gold).toBe(source.state.gold);
    expect(migrated.inventory).toEqual(source.state.inventory);
    expect(migrated.npcs[original.id]).toMatchObject({
      gold: original.gold, status: 'dead', equipment: { mainHand: 'sword', body: 'cloth' },
    });
    expect(Object.keys(migrated.npcs[original.id].inventory ?? {})).toHaveLength(0);
    expect(migrated.fallenCompanions).toBeUndefined();
  });

  it('旧版只接受当时存在的地点与地区，版本不匹配时拒绝迁移', () => {
    const rawP0 = legacySave();
    rawP0.state.discovered.push('cedar');
    expect(decodeSave(JSON.stringify(rawP0)).ok).toBe(false);

    const rawP1 = previousLifeSave();
    const southTown = Object.values(NODES).find(place => place.region === 'south' && place.kind === 'town');
    expect(southTown).toBeDefined();
    rawP1.state.discovered.push(southTown!.id);
    expect(decodeSave(JSON.stringify(rawP1)).ok).toBe(false);

    const changedVersion = previousLifeSave();
    expect(decodeSave(JSON.stringify({ ...changedVersion, schemaVersion: 1, contentVersion: '1.0.0' })).ok).toBe(false);
  });
});

function currentState() {
  return newGame({ name: '新册旅人', origin: 'warrior', seed: 21 });
}

function currentSave(state: GameState) {
  return JSON.stringify({ schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION, savedAt, state });
}

function play(state: GameState, command: Command) {
  const result = dispatch(state, command);
  if (!result.ok) throw new Error(result.error);
  return result.state;
}

function acceptedEscort(state: GameState, targetNpcId: string): Quest {
  return {
    id: `quest-${state.nextQuestId++}`, templateId: 'escort', title: '徒步同行', description: '请护送旅客至白橡镇。',
    issuerId: 'home_yin', originNodeId: 'home', targetNodeId: 'oak', targetNpcId,
    quantity: 1, status: 'accepted', risk: 1, illegal: false, progress: 0, offerExpiryHour: 72,
    acceptedHour: 0, deadlineHour: 240, rewardGold: 28, rewardXP: 15,
    reimbursement: 0, discovered: false, settled: false,
  };
}

describe('人生存档', () => {
  it('保存住房、婚姻、五区声望与通缉、NPC 日程以及战斗设置', () => {
    const state = currentState();
    state.houses.home = { purchasedHour: 0, storage: { potion: 2, leather: 1 } };
    state.partner = { npcId: 'home_aran', sinceHour: 0, nodeId: 'home', lastContactDay: 0 };
    state.npcs.home_aran.courtship = { interested: true };
    state.npcs.home_aran.interactionDays = [0];
    state.npcs.oak_loran.status = 'travel';
    state.npcs.oak_loran.activity = { kind: 'travel', path: ['oak', 'home'], edgeIndex: 0, arrivalHour: 48 };
    state.npcs.home_tovin.status = 'travel';
    state.npcs.home_tovin.activity = { kind: 'quest', path: ['home', 'oak'], edgeIndex: 0, arrivalHour: 48 };
    state.regionalReputation.coast = 22;
    state.wanted.west = 35;
    state.regionalReputation.south = 28;
    state.wanted.south = 10;
    state.settings = { permadeath: true, autoBattleIds: ['home_aran'] };
    const storage = new MemoryStorage();
    const saved = saveGame('1', state, false, storage);
    if (!saved.ok) throw new Error(saved.error);
    expect(loaded(storage.getItem(slotOne)!).state).toEqual(state);
  });

  it('主角自动行动、同行者物品、训练偏好与请领日期可以另存和读取', () => {
    const state = currentState();
    const npc = state.npcs.home_aran;
    npc.status = 'party';
    state.partyIds = [npc.id];
    npc.inventory = { potion: 2, leather: 1 };
    npc.trainingPreference = 'AGI';
    npc.lastPropertyRequestDay = 0;
    state.settings.autoBattleIds = [state.player.id, npc.id];
    const storage = new MemoryStorage();
    expect(saveGame('1', state, false, storage).ok).toBe(true);
    expect(loaded(storage.getItem(slotOne)!).state).toEqual(state);

    const damaged = JSON.parse(currentSave(state));
    damaged.state.npcs[npc.id].inventory = { relic: 1 };
    expect(decodeSave(JSON.stringify(damaged)).ok).toBe(false);
    damaged.state.npcs[npc.id].inventory = npc.inventory;
    damaged.state.npcs[npc.id].trainingPreference = 'XP';
    expect(decodeSave(JSON.stringify(damaged)).ok).toBe(false);
    damaged.state.npcs[npc.id].trainingPreference = npc.trainingPreference;
    damaged.state.npcs[npc.id].lastPropertyRequestDay = -1;
    expect(decodeSave(JSON.stringify(damaged)).ok).toBe(false);
  });

  it('倒下同伴与随身资产读档后仍只存在一份', () => {
    const state = currentState();
    const npc = state.npcs.home_aran;
    npc.status = 'dead';
    npc.alive = false;
    npc.hp = 0;
    npc.nodeId = 'cave';
    const relic = Object.values(ITEMS).find(item => item.unique && item.slot === 'accessory')!;
    npc.inventory = { [relic.id]: 1 };
    state.relics = { [relic.id]: { itemId: relic.id, instanceId: 'retained-relic', sourceNodeId: 'cave' } };
    state.fallenCompanions = {
      [npc.id]: { place: { kind: 'dungeon', nodeId: 'cave', floor: 1, x: 5, y: 10 }, carried: true },
    };
    const restored = loaded(currentSave(state)).state;
    expect(restored.fallenCompanions).toEqual(state.fallenCompanions);
    expect(restored.npcs[npc.id].inventory).toEqual(npc.inventory);
    expect(restored.npcs[npc.id].equipment).toEqual(npc.equipment);
    expect(restored.npcs[npc.id].gold).toBe(npc.gold);

    const buried = structuredClone(restored);
    buried.fallenCompanions![npc.id] = { place: { kind: 'town', nodeId: 'oak' }, buriedAt: 'oak' };
    expect(loaded(currentSave(buried)).state.fallenCompanions).toEqual(buried.fallenCompanions);
    buried.fallenCompanions![npc.id].carried = true;
    expect(decodeSave(currentSave(buried)).ok).toBe(false);

    const duplicate = { ...restored, inventory: { ...restored.inventory, [relic.id]: 1 } };
    expect(decodeSave(currentSave(duplicate)).ok).toBe(false);
    const damaged = JSON.parse(currentSave(restored));
    damaged.state.fallenCompanions[npc.id].place.x = -1;
    expect(decodeSave(JSON.stringify(damaged)).ok).toBe(false);
    damaged.state.fallenCompanions[npc.id].place.x = 5;
    damaged.state.npcs[npc.id].alive = true;
    expect(decodeSave(JSON.stringify(damaged)).ok).toBe(false);
  });

  it('接受八项进行中委托并验证超过上限和新字段的非法引用', () => {
    const state = currentState();
    const quests = Object.values(state.quests).slice(0, 9);
    expect(quests).toHaveLength(9);
    for (const quest of quests.slice(0, 8)) {
      quest.status = 'accepted';
      quest.acceptedHour = 0;
      quest.deadlineHour = 480;
    }
    expect(decodeSave(currentSave(state)).ok).toBe(true);
    const invalid = [
      { ...state, partner: { npcId: 'missing', sinceHour: 0, nodeId: 'home', lastContactDay: 0 } },
      { ...state, wanted: { ...state.wanted, west: 101 } },
      { ...state, houses: { home: { purchasedHour: 0, storage: { relic: 1 } } } },
      { ...state, settings: { permadeath: false, autoBattleIds: ['missing'] } },
      { ...state, player: { ...state.player, lifespanHour: -1 } },
    ];
    for (const bad of invalid) expect(decodeSave(currentSave(bad)).ok).toBe(false);
    quests[8].status = 'accepted';
    quests[8].acceptedHour = 0;
    quests[8].deadlineHour = 480;
    expect(decodeSave(currentSave(state)).ok).toBe(false);
  });

  it('保留专业训练的属性与 P1 全部新增结局', () => {
    const state = currentState();
    state.player.stats.STR = 80;
    for (const type of ['old_age', 'ennobled', 'underworld', 'guardian', 'spirit_destroyed'] as const) {
      state.ending = { type, hour: state.worldHour, title: '旅程终章', reason: '传记现已落笔。' };
      const result = loaded(currentSave(state));
      expect(result.state.ending).toEqual(state.ending);
      expect(result.state.player.stats.STR).toBe(80);
    }
  });

  it('校验种子决定的地下城位置、陷阱、门与补给箱刷新记录', () => {
    const state = currentState();
    const nodeId = 'grove';
    const floor = 1;
    const { rows } = dungeonFloor(nodeId, floor, state.seed)!;
    const tile = (marker: string) => {
      const y = rows.findIndex(row => row.includes(marker));
      return { x: rows[y].indexOf(marker), y };
    };
    const marker = (symbol: string) => {
      const { x, y } = tile(symbol);
      return `${floor}:${x},${y}`;
    };
    state.location = { kind: 'dungeon', nodeId, floor, ...tile('<') };
    const progress = {
      explored: {}, opened: { [marker('C')]: true }, defeated: {}, immuneSteps: 0,
      chestHours: { [marker('C')]: 0 }, keys: ['1'], traps: { [marker('^')]: true },
      doors: { [marker('D')]: true },
    };
    state.dungeonState[nodeId] = progress;
    expect(loaded(currentSave(state)).state.dungeonState[nodeId]).toEqual(progress);
    state.dungeonState[nodeId].traps = { [marker('<')]: true };
    expect(decodeSave(currentSave(state)).ok).toBe(false);
  });

  it('保留真实队员的机关拆解课程，校验课程状态', () => {
    const state = currentState();
    state.location = { kind: 'town', nodeId: 'oak' };
    state.player.potential = BALANCE.dungeon.trapTraining.potential;
    const trained = play(state, { type: 'LEARN_TRAP_DISARM' });
    expect(loaded(currentSave(trained)).state).toEqual(trained);
    expect(trained.player.trapTraining).toBe(true);
    const damaged = JSON.parse(currentSave(trained));
    damaged.state.player.trapTraining = 'learned';
    expect(decodeSave(JSON.stringify(damaged)).ok).toBe(false);
  });

  it('旧 P2 护送单转为随行人员，续读保持人物并保留原始档位', () => {
    const state = currentState();
    state.location = { kind: 'town', nodeId: 'willow' };
    state.recentTown = 'willow';
    const legacy = acceptedEscort(state, 'oak_fenn');
    state.quests = { [legacy.id]: legacy };
    const raw = currentSave(state);
    const storage = new MemoryStorage();
    storage.setItem(slotOne, raw);
    const migrated = loaded(raw).state;
    const [guest] = questGuests(migrated);
    expect(guest).toMatchObject({ homeNodeId: 'home', nodeId: 'willow', status: 'alive' });
    expect(migrated.quests[legacy.id]).toMatchObject({ escorting: true, targetNpcId: guest.id, deadlineHour: legacy.deadlineHour });
    expect(migrated.npcs.oak_fenn.nodeId).toBe('oak');
    expect(migrated.partyIds).toEqual(state.partyIds);
    expect(migrated.rngState).toBe(state.rngState);
    expect(loadGame('1', storage)).toEqual({ ok: true, value: loaded(raw) });
    expect(storage.getItem(slotOne)).toBe(raw);
    expect(loaded(currentSave(migrated)).state).toEqual(migrated);
  });

  it.each(['escort', 'rescue'] as const)('恢复旧 %s 存档里错误独行的活人，保留姓名、生命和任务期限', templateId => {
    const state = currentState();
    const npc = state.npcs.home_aran;
    const quest: Quest = { ...acceptedEscort(state, npc.id), templateId, escorting: true,
      ...(templateId === 'rescue' ? { targetNodeId: 'cave', targetFloor: 1 } : {}) };
    state.quests = { [quest.id]: quest };
    npc.status = 'travel';
    npc.hp = 9;
    npc.activity = { kind: 'travel', path: ['home', 'oak'], edgeIndex: 0, arrivalHour: 24 };
    state.location = { kind: 'town', nodeId: 'willow' };
    state.recentTown = 'willow';
    const restored = loaded(currentSave(state)).state;
    expect(questGuests(restored)).toHaveLength(1);
    expect(questGuests(restored)[0]).toMatchObject({ id: npc.id, name: npc.name, hp: 9, status: 'alive', nodeId: 'willow', activity: { kind: 'rest' } });
    expect(restored.quests[quest.id].deadlineHour).toBe(quest.deadlineHour);
    expect(Boolean(restored.quests[quest.id].handoffReady)).toBe(templateId === 'rescue');
    expect(loaded(currentSave(restored)).state).toEqual(restored);
    expect(npc.status).toBe('travel');
  });

  it('旧版已自动交接的护送任务保持可报告，不重复入队或领赏', () => {
    const state = currentState();
    const quest: Quest = { ...acceptedEscort(state, 'home_aran'), status: 'objectiveComplete', progress: 1 };
    state.quests = { [quest.id]: quest };
    state.npcs.home_aran.nodeId = 'oak';
    const restored = loaded(currentSave(state)).state;
    expect(questGuests(restored)).toEqual([]);
    const paid = play(restored, { type: 'REPORT_QUEST', questId: quest.id });
    expect(paid.gold).toBe(restored.gold + quest.rewardGold);
    expect(dispatch(paid, { type: 'REPORT_QUEST', questId: quest.id }).ok).toBe(false);
    quest.handoffReady = true;
    expect(decodeSave(currentSave(state)).ok).toBe(false);
  });

  it('报告拘捕后可读档领取代管装备，拒绝药品、空清单和重复遗物', () => {
    const state = currentState();
    state.location = { kind: 'town', nodeId: 'oak' };
    const relic = Object.values(ITEMS).find(item => item.unique && item.slot === 'accessory')!;
    const capture = {
      ...acceptedEscort(state, 'oak_loran'), templateId: 'capture', status: 'reported', settled: true,
      captureLoot: { sword: 1, [relic.id]: 1 },
    } satisfies Quest;
    state.quests = { [capture.id]: capture };
    state.npcs.oak_loran.gold = 0;
    state.npcs.oak_loran.equipment = {};
    state.eventFlags['custody:oak_loran'] = true;
    const provenance = { itemId: relic.id, instanceId: 'captured-relic', sourceNodeId: 'cave' };
    state.relics = { [relic.id]: provenance };
    const restored = loaded(currentSave(state)).state;
    expect(restored.quests[capture.id].captureLoot).toEqual(capture.captureLoot);
    const claimed = play(restored, { type: 'CLAIM_CAPTURE_LOOT', questId: capture.id });
    expect(claimed.quests[capture.id].captureLoot).toBeUndefined();
    expect(claimed.inventory).toMatchObject({ sword: 1, [relic.id]: 1 });
    expect(loaded(currentSave(claimed)).state.relics?.[relic.id]).toEqual(provenance);
    expect(dispatch(claimed, { type: 'CLAIM_CAPTURE_LOOT', questId: capture.id }).ok).toBe(false);

    const invalidLoot: Record<string, number>[] = [{ potion: 1 }, {}, { [relic.id]: 2 }, { sword: 0 }];
    for (const captureLoot of invalidLoot) {
      const damaged = { ...state, quests: { [capture.id]: { ...capture, captureLoot } } };
      expect(decodeSave(currentSave(damaged)).ok).toBe(false);
    }
    expect(decodeSave(currentSave({ ...state, inventory: { ...state.inventory, [relic.id]: 1 } })).ok).toBe(false);
  });

  it('允许保存当前迷宫的新增深层，旧版仍按原楼层边界验证', () => {
    function caveEntry(seed: number, floor: number) {
      const { rows } = dungeonFloor('cave', floor, seed)!;
      const y = rows.findIndex(row => row.includes('<'));
      return { kind: 'dungeon' as const, nodeId: 'cave', floor, x: rows[y].indexOf('<'), y };
    }
    const current = currentState();
    current.location = caveEntry(current.seed, 4);
    current.dungeonState.cave = { explored: { '4': ['1,1'] }, opened: {}, defeated: {}, immuneSteps: 0 };
    expect(loaded(currentSave(current)).state.location).toEqual(current.location);

    const old = legacySave();
    old.state.location = caveEntry(old.state.seed, 2);
    expect(loaded(JSON.stringify(old)).state.location).toEqual(old.state.location);
    old.state.location = caveEntry(old.state.seed, 4);
    expect(decodeSave(JSON.stringify(old)).ok).toBe(false);
  });

  it('子女、资产和祖辈纪事存读一致，继承后的另存保留前代原槽', () => {
    let state = currentState();
    const familyRelic = Object.values(ITEMS).find(item => item.unique && item.slot === 'accessory')!;
    state.gold = 500;
    state.player.equipment.accessory = familyRelic.id;
    state.relics = {
      [familyRelic.id]: { instanceId: 'founder-relic', itemId: familyRelic.id, sourceNodeId: 'cave' },
    };
    state.houses.home = { purchasedHour: 0, storage: { potion: 1 } };
    state.partner = { npcId: 'home_aran', sinceHour: 0, nodeId: 'home', lastContactDay: 0 };
    state.npcs.home_aran.affinity = 95;
    state.alignment = state.npcs.home_aran.alignment;
    state = withLegacyChild(state, '槐灯', 'ranger');
    const child = state.dynasty.children[0];
    expect(child.upbringing).toBeUndefined();
    state = loaded(currentSave(state)).state;
    const profile = state.dynasty.children[0].upbringing!;
    expect(['男', '女']).toContain(profile.gender);
    expect(profile).toMatchObject({ months: 0, stats: ORIGINS.ranger.stats, spells: ORIGINS.ranger.spells, skills: [] });
    expect(state.dynasty.children).toEqual([{ ...child, upbringing: profile }]);
    expect(loaded(currentSave(state)).state.dynasty.children).toEqual(state.dynasty.children);

    state.worldHour = adulthoodHour(child) - 24;
    state = play(state, { type: 'WAIT', days: 1 });
    expect(state.npcs[child.id]?.name).toBe(child.name);
    const retired = play(state, { type: 'RETIRE' });
    const storage = new MemoryStorage();
    expect(saveGame('1', retired, false, storage).ok).toBe(true);
    const previous = storage.getItem(slotOne);
    const heir = play(retired, { type: 'SUCCEED', childId: child.id });
    expect(heir.dynasty.generation).toBe(2);
    expect(saveGame('2', heir, false, storage).ok).toBe(true);
    expect(storage.getItem(slotOne)).toBe(previous);

    const resumed = loaded(storage.getItem(slotTwo)!).state;
    expect(resumed.player.name).toBe(child.name);
    expect(resumed.player.origin).toBe('ranger');
    expect(resumed.houses.home.storage).toEqual(retired.houses.home.storage);
    expect(resumed.dynasty.lineageId).toBe(child.id);
    expect(resumed.dynasty.children).toEqual(retired.dynasty.children);
    const grown = resumed.dynasty.children[0].upbringing!;
    expect(grown.months).toBe(18 * 12);
    expect(resumed.player).toMatchObject({ stats: grown.stats, gender: profile.gender, skills: grown.skills, spells: grown.spells });
    const archived = resumed.dynasty.archives[0];
    expect(archived).toMatchObject({
      generation: 1, actor: retired.player, ending: retired.ending, inheritedGold: resumed.gold,
      historyStart: 0, historyEnd: retired.history.length,
    });
    expect(resumed.npcs[archived.lineageId].equipment.accessory).toBe(familyRelic.id);
    expect(resumed.relics).toEqual(retired.relics);
    expect(resumed.history.slice(archived.historyStart, archived.historyEnd)).toEqual(retired.history);

    const damaged = structuredClone(resumed);
    damaged.dynasty.archives[0].historyEnd = damaged.history.length + 1;
    expect(decodeSave(currentSave(damaged)).ok).toBe(false);
    damaged.dynasty.archives[0].historyEnd = archived.historyEnd;
    damaged.dynasty.children[0].parentId = 'missing-founder';
    expect(decodeSave(currentSave(damaged)).ok).toBe(false);

    const archivedOldGear = JSON.parse(currentSave(resumed));
    archivedOldGear.state.dynasty.archives[0].actor.equipment = {
      weapon: 'sword', armor: 'cloth', accessory: familyRelic.id,
    };
    delete archivedOldGear.state.dynasty.archives[0].actor.sp;
    delete archivedOldGear.state.dynasty.archives[0].actor.skills;
    const repaired = loaded(JSON.stringify(archivedOldGear)).state.dynasty.archives[0].actor;
    expect(repaired.equipment).toEqual({ mainHand: 'sword', body: 'cloth', accessory: familyRelic.id });
    expect(repaired.sp).toBe(maxStamina(repaired));
    expect(repaired.skills).toEqual([]);
    archivedOldGear.state.dynasty.archives[0].actor.equipment.mainHand = 'staff';
    const unchanged = storage.getItem(slotTwo);
    expect(importSave('2', JSON.stringify(archivedOldGear), true, storage).ok).toBe(false);
    expect(storage.getItem(slotTwo)).toBe(unchanged);
  });

  it('保留已学物理技能、已消耗体力和遗物来源，拒绝冲突装备与损坏引用', () => {
    const state = currentState();
    const skill = Object.values(SKILLS).find(entry => entry.kind === 'physical')!;
    const spell = Object.values(SKILLS).find(entry => entry.kind === 'spell' && !Object.hasOwn(SPELLS, entry.id))!;
    const relic = Object.values(ITEMS).find(item => item.unique)!;
    const twoHanded = Object.values(ITEMS).find(item => item.twoHanded)!;
    const shield = Object.values(ITEMS).find(item => item.slot === 'offHand')!;
    state.player.skills = [skill.id];
    state.player.spells = [spell.id];
    state.player.sp = 3;
    state.inventory[relic.id] = 1;
    state.relics = { [relic.id]: { instanceId: 'relic-found-1', itemId: relic.id, sourceNodeId: 'cave' } };

    const restored = loaded(currentSave(state)).state;
    expect(restored.player.sp).toBe(3);
    expect(restored.player.skills).toEqual([skill.id]);
    expect(restored.player.spells).toEqual([spell.id]);
    expect(restored.relics).toEqual(state.relics);
    expect(restored.inventory).toEqual(state.inventory);
    const invalid = [
      { ...state, player: { ...state.player, skills: ['unknown-skill'] } },
      { ...state, player: { ...state.player, spells: [skill.id] } },
      { ...state, player: { ...state.player, sp: maxStamina(state.player) + 1 } },
      { ...state, player: { ...state.player, equipment: { mainHand: twoHanded.id, offHand: shield.id } } },
      { ...state, houses: { home: { purchasedHour: 0, storage: { [relic.id]: 1 } } } },
      { ...state, inventory: { ...state.inventory, [relic.id]: 2 } },
      { ...state, relics: { [relic.id]: { ...state.relics[relic.id], sourceNodeId: 'unknown-dungeon' } } },
    ];
    for (const invalidState of invalid) expect(decodeSave(currentSave(invalidState)).ok).toBe(false);
  });
});
