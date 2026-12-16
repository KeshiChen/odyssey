import { describe, expect, it } from 'vitest';
import { dispatch, newGame } from '../src/core/game';
import { questGuests } from '../src/core/quest-guests';
import type { Command, GameState } from '../src/core/types';
import { decodeSave, saveGame } from '../src/persistence/save';
import { startCombat } from '../src/systems/combat';

function start(seed = 91) {
  return newGame({ name: '寻路人', origin: 'warrior', seed });
}

function apply(state: GameState, command: Command): GameState {
  const result = dispatch(state, command);
  if (!result.ok) throw new Error(`${command.type} 失败：${result.error}`);
  return result.state;
}

function move(state: GameState, dx: number, dy: number) {
  return apply(state, { type: 'MOVE_DUNGEON', dx, dy });
}

function nextReady(state: GameState) {
  for (let count = 0; count < 200 && state.combat && !state.combat.readyQueue.length; count++) {
    state = apply(state, { type: 'COMBAT_TICK' });
  }
  return state;
}

function fight(state: GameState) {
  for (let turn = 0; turn < 30 && state.combat; turn++) {
    state = nextReady(state);
    if (!state.combat) break;
    const actorId = state.combat.readyQueue[0];
    const targetId = state.combat.enemies.find(enemy => enemy.hp > 0)?.id;
    state = apply(state, { type: 'COMBAT_ACTION', action: 'attack', actorId, targetId });
  }
  expect(state.combat).toBeUndefined();
  return state;
}

function caveRat(initial: GameState) {
  initial.location = { kind: 'dungeon', nodeId: 'cave' };
  let state = apply(initial, { type: 'ENTER_DUNGEON' });
  for (let x = 0; x < 3; x++) state = move(state, 1, 0);
  return move(state, 0, -1);
}

function arriveWithEscort() {
  let initial = start();
  let escort = Object.values(initial.quests).find(quest => quest.templateId === 'escort' && quest.originNodeId === 'home');
  for (let seed = 1; seed <= 80 && !escort; seed++) {
    initial = start(seed);
    escort = Object.values(initial.quests).find(quest => quest.templateId === 'escort' && quest.originNodeId === 'home');
  }
  if (!escort?.targetNpcId) throw new Error('缺少溪桥村的护送委托');
  const traveler = initial.npcs[escort.targetNpcId];
  const hire = Object.values(initial.npcs).find(npc => npc.nodeId === 'home' && npc.recruitable && npc.id !== traveler.id)!;
  let state = apply(initial, { type: 'RECRUIT', npcId: hire.id });
  state = apply(state, { type: 'ACCEPT_QUEST', questId: escort.id });
  expect(state.partyIds).toEqual([hire.id]);
  expect(questGuests(state).map(guest => guest.id)).toEqual([traveler.id]);
  expect(dispatch(state, { type: 'RECRUIT', npcId: traveler.id }).ok).toBe(false);
  state = apply(state, { type: 'TRAVEL_TO', nodeId: escort.targetNodeId });
  for (let segment = 0; segment < 10 && state.travel && !state.combat; segment++) {
    state = apply(state, { type: state.travel.paused === 'encounter' ? 'PEACE_TRAVEL' : 'CONTINUE_TRAVEL' });
  }
  expect(state.combat?.source).toEqual({ type: 'escort', questId: escort.id });
  expect(state.combat?.allies).toHaveLength(3);
  expect(state.combat?.allies.find(unit => unit.id === traveler.id)).toMatchObject({
    name: traveler.name, npcId: traveler.id, questGuest: true,
  });
  expect(state.npcs[traveler.id].nodeId).toBe(escort.targetNodeId);
  return { state, escort, traveler };
}

describe('道路状态', () => {
  it('中点遇敌后经和平解决走完原路线，只支付剩余旅费', () => {
    let roadside: GameState | undefined;
    for (let seed = 1; seed <= 150 && !roadside; seed++) {
      const game = apply(start(seed), { type: 'TRAVEL_TO', nodeId: 'oak' });
      if (game.travel?.paused === 'encounter') roadside = game;
    }
    expect(roadside).toBeDefined();
    expect(roadside?.worldHour).toBe(24);
    expect(roadside?.gold).toBe(118);
    expect(roadside?.travel?.segments[0].elapsed).toBe(24);
    const arrived = apply(roadside!, { type: 'PEACE_TRAVEL' });
    expect(arrived.worldHour).toBe(48);
    expect(arrived.gold).toBe(113);
    expect(arrived.location.nodeId).toBe('oak');
    expect(arrived.travel).toBeUndefined();
  });

  it('高通缉入城被拦截，沿来路折返后不无限触发拦截', () => {
    let stopped: GameState | undefined;
    for (let seed = 1; seed <= 50 && !stopped; seed++) {
      const initial = start(seed);
      initial.wanted.river = 50;
      const arriving = apply(initial, { type: 'TRAVEL_TO', nodeId: 'oak' });
      if (arriving.guard) stopped = arriving;
    }
    expect(stopped?.guard?.region).toBe('river');
    expect(stopped?.worldHour).toBe(48);
    expect(dispatch(stopped!, { type: 'PAY_FINE' }).ok).toBe(false);
    const returned = apply(stopped!, { type: 'RETREAT_TRAVEL' });
    expect(returned.worldHour).toBe(96);
    expect(returned.location.nodeId).toBe('home');
    expect(returned.guard).toBeUndefined();
    expect(returned.travel).toBeUndefined();
    expect(returned.wanted.river).toBe(50);
  });

  it('沿途城镇停靠，经过迷宫路口时继续走完原路线', () => {
    let townStop: GameState | undefined;
    let arrived: GameState | undefined;
    for (let seed = 1; seed <= 80 && (!townStop || !arrived); seed++) {
      if (!townStop) {
        const startAtHome = apply(start(seed), { type: 'TRAVEL_TO', nodeId: 'port' });
        if (startAtHome.travel?.paused === 'town') townStop = startAtHome;
      }
      if (!arrived) {
        const startAtPort = start(seed);
        startAtPort.location = { kind: 'town', nodeId: 'port' };
        startAtPort.recentTown = 'port';
        const trip = apply(startAtPort, { type: 'TRAVEL_TO', nodeId: 'frost' });
        if (!trip.travel) arrived = trip;
      }
    }
    expect(townStop?.location.nodeId).toBe('oak');
    expect(townStop?.worldHour).toBe(48);
    expect(arrived?.location.nodeId).toBe('frost');
    expect(arrived?.worldHour).toBe(120);
    expect(arrived?.discovered).toContain('ruin');
  });

  it('护卫对象不占队伍名额，进城战斗结束后继续同行，手动交接后离队', () => {
    const { state, escort, traveler } = arriveWithEscort();
    const arrived = fight(state);
    expect(arrived.travel).toBeUndefined();
    expect(arrived.quests[escort.id]).toMatchObject({ status: 'accepted', escorting: true, handoffReady: true });
    expect(arrived.npcs[traveler.id].nodeId).toBe(escort.targetNodeId);
    expect(questGuests(arrived)).toEqual([arrived.npcs[traveler.id]]);
    const handoff = dispatch(arrived, { type: 'QUEST_OBJECTIVE', questId: escort.id });
    if (!handoff.ok) throw new Error(handoff.error);
    expect(handoff.autosave).toBe(true);
    expect(handoff.state.quests[escort.id].status).toBe('objectiveComplete');
    expect(questGuests(handoff.state)).toEqual([]);
    expect(dispatch(handoff.state, { type: 'QUEST_OBJECTIVE', questId: escort.id }).ok).toBe(false);
    expect(arrived.history.filter(event => event.type === 'BattleWon')).toHaveLength(1);
  });

  it('护送对象受到致命伤后，即使全队获胜也无法交差', () => {
    const { state, escort, traveler } = arriveWithEscort();
    const combat = state.combat!;
    state.rngState = 1;
    combat.allies.find(unit => unit.id === traveler.id)!.hp = 1;
    combat.enemies[0].atb = 100;
    const strike = apply(state, { type: 'COMBAT_TICK' });
    expect(strike.combat?.allies.find(unit => unit.id === traveler.id)?.hp).toBe(0);

    const resolved = fight(strike);
    expect(resolved.ending).toBeUndefined();
    expect(resolved.npcs[traveler.id]).toMatchObject({ status: 'dead', alive: false, hp: 0 });
    expect(resolved.quests[escort.id]).toMatchObject({ status: 'abandoned', settled: true, escorting: undefined });
    expect(questGuests(resolved)).toEqual([]);
    expect(resolved.history.some(event => event.type === 'QuestUnavailable' && event.text.includes(traveler.name))).toBe(true);
    expect(dispatch(resolved, { type: 'REPORT_QUEST', questId: escort.id }).ok).toBe(false);
  });
});

describe('迷宫与 ATB', () => {
  it('伙伴加入实际战斗，待命暂停，胜利只结算一次', () => {
    let state = start();
    const hire = Object.values(state.npcs).find(npc => npc.nodeId === 'home' && npc.recruitable)!;
    state = apply(state, { type: 'RECRUIT', npcId: hire.id });
    state = caveRat(state);
    expect(state.worldHour).toBe(4);
    expect(state.combat?.allies.map(unit => unit.id)).toContain(hire.id);
    expect(state.combat?.enemies[0].enemyId).toBe('rat');
    expect(saveGame('1', state).ok).toBe(false);

    state = nextReady(state);
    expect(state.combat?.readyQueue.length).toBeGreaterThan(0);
    const waiting = apply(state, { type: 'COMBAT_TICK' });
    expect(waiting).toEqual(state);
    expect(dispatch(state, {
      type: 'COMBAT_ACTION', action: 'attack', actorId: state.combat!.readyQueue[0], targetId: 'missing',
    }).ok).toBe(false);
    const victory = fight(state);
    expect(victory.gold).toBe(state.gold + 2);
    expect(victory.npcs[hire.id].gold).toBe(state.npcs[hire.id].gold + 2);
    expect(victory.worldHour).toBe(state.worldHour + 1);
    expect(victory.player.potential).toBe(8);
    expect(victory.dungeonState.cave.defeated['1:5,9']).toBe(victory.worldHour);
    expect(dispatch(victory, {
      type: 'COMBAT_ACTION', action: 'attack', actorId: state.player.id, targetId: 'enemy:0',
    }).ok).toBe(false);
  });

  it('撞墙不耗时，实际开过的宝箱读档后不能再次开启', () => {
    let state = start();
    state.location = { kind: 'dungeon', nodeId: 'cave' };
    state = apply(state, { type: 'ENTER_DUNGEON' });
    expect(state.location).toMatchObject({ x: 2, y: 10, floor: 1 });
    state = move(state, -1, 0);
    const beforeWall = structuredClone(state);
    expect(dispatch(state, { type: 'MOVE_DUNGEON', dx: -1, dy: 0 }).ok).toBe(false);
    expect(state).toEqual(beforeWall);
    state = move(state, 1, 0);
    for (const [dx, dy] of [
      [1, 0], [1, 0], [1, 0], [0, -1], [1, 0], [1, 0],
      [0, -1], [0, -1], [0, -1], [0, -1], [0, -1], [0, -1], [-1, 0], [-1, 0],
    ]) {
      state = move(state, dx, dy);
      if (state.combat) state = fight(state);
    }
    expect(state.location).toMatchObject({ x: 5, y: 3 });
    const opened = apply(state, { type: 'INTERACT' });
    expect(opened.gold).toBe(state.gold + 4);
    expect(opened.inventory.potion).toBe(state.inventory.potion + 1);
    expect(opened.worldHour).toBe(state.worldHour + 1);
    const storage = {
      raw: '',
      getItem() { return this.raw || null; },
      setItem(_key: string, value: string) { this.raw = value; },
    };
    expect(saveGame('1', opened, false, storage).ok).toBe(true);
    const loaded = decodeSave(storage.raw);
    if (!loaded.ok) throw new Error(loaded.error);
    expect(loaded.value.state.dungeonState.cave.opened['1:5,2']).toBe(true);
    expect(dispatch(loaded.value.state, { type: 'INTERACT' }).ok).toBe(false);
  });

  it('成功撤退回到安全格，不获得战利品并保留一格免战', () => {
    let inBattle = nextReady(caveRat(start()));
    inBattle.rngState = 1;
    const escaped = apply(inBattle, {
      type: 'COMBAT_ACTION', action: 'escape', actorId: inBattle.combat!.readyQueue[0],
    });
    expect(escaped.combat).toBeUndefined();
    expect(escaped.gold).toBe(inBattle.gold);
    expect(escaped.inventory).toEqual(inBattle.inventory);
    expect(escaped.player.lifetimeXP).toBe(0);
    expect(escaped.worldHour).toBe(inBattle.worldHour + 1);
    expect(escaped.location).toMatchObject({ x: 5, y: 10 });
    expect(escaped.dungeonState.cave.immuneSteps).toBe(1);
    inBattle = move(escaped, 0, -1);
    expect(inBattle.combat).toBeUndefined();
    expect(inBattle.dungeonState.cave.immuneSteps).toBe(0);
    expect(inBattle.dungeonState.cave.defeated['1:5,9']).toBeUndefined();
  });

  it('强敌可让主角战死，战斗中使用正确的法力和目标校验', () => {
    const state = start();
    state.player.hp = 1;
    state.player.mp = 0;
    state.player.spells.push('spark');
    expect(startCombat(state, ['sentinel'], { type: 'travel' })).toBeUndefined();
    const ready = nextReady(state);
    const actorId = ready.combat!.readyQueue[0];
    const command = {
      type: 'COMBAT_ACTION', action: 'spell', spellId: 'spark', actorId, targetId: 'enemy:0',
    } as const;
    const before = structuredClone(ready);
    expect(dispatch(ready, command).ok).toBe(false);
    expect(ready).toEqual(before);
    const guarded = apply(ready, { type: 'COMBAT_ACTION', action: 'guard', actorId });
    expect(guarded.combat?.allies[0].guarding).toBe(true);
    const defeated = nextReady(guarded);
    expect(defeated.ending?.type).toBe('death');
    expect(defeated.player.hp).toBe(0);
    expect(defeated.worldHour).toBe(1);
    expect(defeated.combat).toBeUndefined();
    expect(dispatch(defeated, { type: 'REST' }).ok).toBe(false);
  });
});
