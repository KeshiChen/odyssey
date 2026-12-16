import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/content/catalog';
import { dispatch, newGame } from '../src/core/game';
import { moveQuestGuests, questGuests } from '../src/core/quest-guests';
import { derived } from '../src/core/shared';
import type { Command, GameState, Quest, QuestType } from '../src/core/types';
import { dungeonFloor } from '../src/systems/dungeon';
import { loseCompanion } from '../src/systems/life';
import {
  collectQuestRelic, offeredQuests, onNpcDeath, questReservesNpc, resolveQuestBattle,
} from '../src/systems/quests';

function start(seed = 11) {
  return newGame({ name: '候鸟', origin: 'warrior', seed });
}

function apply(state: GameState, command: Command): GameState {
  const result = dispatch(state, command);
  if (!result.ok) throw new Error(`${command.type}: ${result.error}`);
  return result.state;
}

function atTown(state: GameState, nodeId: string) {
  state.location = { kind: 'town', nodeId };
  state.recentTown = nodeId;
}

function findOffer(type: QuestType) {
  for (let seed = 1; seed <= 40; seed++) {
    const state = start(seed);
    const quest = Object.values(state.quests).find(candidate => candidate.templateId === type);
    if (quest) return { state, quest };
  }
  throw new Error(`缺少测试用公告 ${type}`);
}

function winBattle(state: GameState) {
  for (let step = 0; state.combat && step < 300; step++) {
    const actorId = state.combat.readyQueue[0];
    const targetId = state.combat.enemies.find(enemy => enemy.hp > 0 && !enemy.fled)?.id;
    state = apply(state, actorId ? { type: 'COMBAT_ACTION', action: 'attack', actorId, targetId } : { type: 'COMBAT_TICK' });
  }
  expect(state.combat).toBeUndefined();
  expect(state.ending).toBeUndefined();
  return state;
}

function completeTownDelivery(state: GameState, quest: Quest) {
  atTown(state, quest.originNodeId);
  state = apply(state, { type: 'ACCEPT_QUEST', questId: quest.id });
  atTown(state, quest.targetNodeId);
  state = apply(state, { type: 'DELIVER_QUEST_ITEM', questId: quest.id });
  atTown(state, quest.originNodeId);
  return state;
}

function firstClockmakerOffer() {
  let state = start();
  const tutorial = offeredQuests(state, 'home').find(quest => quest.templateId === 'delivery')!;
  state = completeTownDelivery(state, tutorial);
  state.regionalReputation.river = 24;
  state.rngState = 1;
  state = apply(state, { type: 'REPORT_QUEST', questId: tutorial.id });
  const first = Object.values(state.quests).find(quest => quest.chainId?.startsWith('clockmaker:'))!;
  expect(first.chainStep).toBe(1);
  return { state, first };
}

describe('P1 委托与人物依赖', () => {
  it('接受八份委托并拒绝第九份', () => {
    let state = start();
    const board = Object.values(state.quests).filter(quest => !quest.illegal &&
      !['retrieve', 'capture', 'rescue'].includes(quest.templateId)).slice(0, 9);
    expect(board).toHaveLength(9);
    for (const quest of board.slice(0, 8)) {
      atTown(state, quest.originNodeId);
      state = apply(state, { type: 'ACCEPT_QUEST', questId: quest.id });
    }
    atTown(state, board[8].originNodeId);
    expect(dispatch(state, { type: 'ACCEPT_QUEST', questId: board[8].id }).ok).toBe(false);
  });

  it('寻人与追讨分别通过交谈和凭据结案', () => {
    for (const type of ['find_person', 'collect_debt'] as const) {
      const generated = findOffer(type);
      const quest = generated.quest;
      let state = generated.state;
      atTown(state, quest.originNodeId);
      state = apply(state, { type: 'ACCEPT_QUEST', questId: quest.id });
      expect(questReservesNpc(state, quest.targetNpcId!)).toBe(true);
      atTown(state, quest.targetNodeId);
      state = type === 'find_person'
        ? apply(state, { type: 'TALK', npcId: quest.targetNpcId! })
        : apply(state, { type: 'QUEST_OBJECTIVE', questId: quest.id });
      expect(state.quests[quest.id].status).toBe('objectiveComplete');
      if (type === 'collect_debt') expect(state.questItems[quest.id].itemId).toBe('parcel');
      atTown(state, quest.originNodeId);
      state = apply(state, { type: 'REPORT_QUEST', questId: quest.id });
      expect(state.quests[quest.id].settled).toBe(true);
    }
  });

  it('目标离世解除责任，发布人离世则由当地存活人物接手', () => {
    const setup = findOffer('find_person');
    let state = setup.state;
    atTown(state, setup.quest.originNodeId);
    state = apply(state, { type: 'ACCEPT_QUEST', questId: setup.quest.id });
    const victim = setup.quest.targetNpcId!;
    loseCompanion(state, victim, '测试用离世');
    onNpcDeath(state, victim);
    expect(state.quests[setup.quest.id].status).toBe('abandoned');
    expect(state.debts[setup.quest.id]).toBeUndefined();

    const delivery = offeredQuests(state, 'home').find(quest => quest.templateId === 'delivery')!;
    state = completeTownDelivery(state, delivery);
    loseCompanion(state, delivery.issuerId, '测试用离世');
    onNpcDeath(state, delivery.issuerId);
    expect(state.quests[delivery.id].issuerId).not.toBe(delivery.issuerId);
    state = apply(state, { type: 'REPORT_QUEST', questId: delivery.id });
    expect(state.quests[delivery.id].status).toBe('reported');
  });

  it('缉捕真实人物并缴获其装备与金币，背包装不下可事后一次领回', () => {
    const generated = findOffer('capture');
    const quest = generated.quest;
    let state = generated.state;
    atTown(state, quest.originNodeId);
    state = apply(state, { type: 'ACCEPT_QUEST', questId: quest.id });
    atTown(state, quest.targetNodeId);
    const targetId = quest.targetNpcId!;
    const target = state.npcs[targetId];
    target.hp = 1;
    target.gold = 41;
    target.equipment = { mainHand: 'iron_sword', body: 'leather' };
    target.inventory = { sword: 1, grain: 2 };
    state.inventory = { grain: BALANCE.economy.capacity - 1 };
    const goldBefore = state.gold;
    state = apply(state, { type: 'QUEST_OBJECTIVE', questId: quest.id });
    expect(state.combat?.source).toEqual({ type: 'quest', questId: quest.id });
    expect(state.combat?.enemies).toHaveLength(1);
    const enemy = state.combat!.enemies[0];
    expect(enemy).toMatchObject({ npcId: targetId, name: target.name, hp: 1, attack: derived(target).attack, defense: derived(target).defense });
    expect(enemy.enemyId).toBeUndefined();

    state = winBattle(state);
    expect(state.eventFlags[`custody:${targetId}`]).toBe(true);
    expect(state.npcs[targetId]).toMatchObject({ hp: 1, alive: true, gold: 0, equipment: {} });
    expect(state.npcs[targetId].inventory).toEqual({ grain: 2 });
    expect(state.gold).toBe(goldBefore + 41);
    expect(state.quests[quest.id]).toMatchObject({ status: 'objectiveComplete', captureLoot: { leather: 1, sword: 1 } });
    expect(state.inventory.iron_sword).toBe(1);
    expect(dispatch(state, { type: 'CLAIM_CAPTURE_LOOT', questId: quest.id }).ok).toBe(false);
    for (const type of ['TALK', 'RECRUIT', 'COURT'] as const) {
      expect(dispatch(state, { type, npcId: targetId }).ok).toBe(false);
    }
    resolveQuestBattle(state, quest.id, 'escape');
    expect(state.quests[quest.id].status).toBe('objectiveComplete');
    expect(dispatch(state, { type: 'QUEST_OBJECTIVE', questId: quest.id }).ok).toBe(false);

    atTown(state, quest.originNodeId);
    state = apply(state, { type: 'REPORT_QUEST', questId: quest.id });
    atTown(state, quest.targetNodeId);
    state = apply(state, { type: 'SELL_ITEM', itemId: 'grain' });
    state = apply(state, { type: 'CLAIM_CAPTURE_LOOT', questId: quest.id });
    expect(state.inventory.leather).toBe(1);
    expect(state.quests[quest.id].captureLoot).toEqual({ sword: 1 });
    state = apply(state, { type: 'SELL_ITEM', itemId: 'grain' });
    state = apply(state, { type: 'CLAIM_CAPTURE_LOOT', questId: quest.id });
    expect(state.inventory.sword).toBe(1);
    expect(state.quests[quest.id].captureLoot).toBeUndefined();
    expect(dispatch(state, { type: 'CLAIM_CAPTURE_LOOT', questId: quest.id }).ok).toBe(false);
    expect(state.history.filter(event => event.type === 'CaptureLootTaken')).toHaveLength(1);
  });

  it('绑架交接及暗杀虚构事件有分离的目标与报告结算', () => {
    for (const type of ['kidnapping', 'assassination'] as const) {
      const generated = findOffer(type);
      const quest = generated.quest;
      let state = generated.state;
      state.alignment = -25;
      atTown(state, quest.originNodeId);
      state = apply(state, { type: 'ACCEPT_QUEST', questId: quest.id });
      atTown(state, quest.targetNodeId);
      state = apply(state, { type: 'QUEST_OBJECTIVE', questId: quest.id });
      expect(state.underworldReputation).toBe(0);
      if (type === 'kidnapping') {
        expect(state.quests[quest.id].escorting).toBe(true);
        expect(state.quests[quest.id].status).toBe('accepted');
        expect(dispatch(state, { type: 'TALK', npcId: quest.targetNpcId! }).ok).toBe(false);
        atTown(state, quest.originNodeId);
        state = apply(state, { type: 'QUEST_OBJECTIVE', questId: quest.id });
        expect(state.eventFlags[`custody:${quest.targetNpcId}`]).toBe(true);
      } else {
        expect(state.npcs[quest.targetNpcId!].status).toBe('dead');
      }
      atTown(state, quest.originNodeId);
      state = apply(state, { type: 'REPORT_QUEST', questId: quest.id });
      expect(state.underworldReputation).toBe(5);
      expect(state.alignment).toBe(-30);
    }
  });
});

describe('失踪的制钟师', () => {
  it('逐步开启调查和救援，须将制钟师带回发布地交接才能拿到护符', () => {
    const { state: initial, first } = firstClockmakerOffer();
    let state = completeTownDelivery(initial, first);
    state = apply(state, { type: 'REPORT_QUEST', questId: first.id });
    const second = Object.values(state.quests).find(quest => quest.parentQuestId === first.id)!;
    expect(second.chainStep).toBe(2);
    state = apply(state, { type: 'ACCEPT_QUEST', questId: second.id });
    state.location = { kind: 'dungeon', nodeId: 'ruin', floor: 3, x: 15, y: 2 };
    expect(collectQuestRelic(state, second.id)).toBeUndefined();
    atTown(state, second.originNodeId);
    state = apply(state, { type: 'REPORT_QUEST', questId: second.id });
    const third = Object.values(state.quests).find(quest => quest.parentQuestId === second.id)!;
    expect(third.chainStep).toBe(3);
    state = apply(state, { type: 'ACCEPT_QUEST', questId: third.id });
    state.location = { kind: 'dungeon', nodeId: 'ruin', floor: 2, x: 2, y: 2 };
    state.player.stats.STR = 65;
    state = apply(state, { type: 'QUEST_OBJECTIVE', questId: third.id });
    const captiveId = third.targetNpcId!;
    expect(questGuests(state).map(guest => guest.id)).toEqual([captiveId]);
    expect(state.combat?.allies.find(unit => unit.id === captiveId)).toMatchObject({
      npcId: captiveId, questGuest: true, name: state.npcs[captiveId].name,
    });
    const danger = structuredClone(state);
    danger.rngState = 1;
    danger.combat!.allies.find(unit => unit.id === captiveId)!.hp = 1;
    danger.combat!.enemies[0].atb = 100;
    const casualty = winBattle(apply(danger, { type: 'COMBAT_TICK' }));
    expect(casualty.npcs[captiveId].status).toBe('dead');
    expect(casualty.quests[third.id].status).toBe('abandoned');
    atTown(casualty, third.originNodeId);
    expect(dispatch(casualty, { type: 'REPORT_QUEST', questId: third.id }).ok).toBe(false);

    state = winBattle(state);
    expect(state.quests[third.id].status).toBe('accepted');
    expect(state.quests[third.id].escorting).toBe(true);
    expect(state.inventory.clock_charm).toBeUndefined();
    const floor = dungeonFloor('ruin', 1, state.seed)!;
    const y = floor.rows.findIndex(row => row.includes('<'));
    state.location = { kind: 'dungeon', nodeId: 'ruin', floor: 1, x: floor.rows[y].indexOf('<'), y };
    state.dungeonState.ruin = { explored: {}, opened: {}, defeated: {}, immuneSteps: 0 };
    state = apply(state, { type: 'INTERACT' });
    expect(questGuests(state).map(guest => guest.id)).toEqual([captiveId]);
    expect(state.npcs[captiveId].status).toBe('alive');
    expect(state.quests[third.id].handoffReady).toBe(true);
    expect(dispatch(state, { type: 'QUEST_OBJECTIVE', questId: third.id }).ok).toBe(false);
    atTown(state, third.originNodeId);
    moveQuestGuests(state, third.originNodeId);
    expect(dispatch(state, { type: 'REPORT_QUEST', questId: third.id }).ok).toBe(false);
    state = apply(state, { type: 'QUEST_OBJECTIVE', questId: third.id });
    expect(questGuests(state)).toEqual([]);
    state = apply(state, { type: 'REPORT_QUEST', questId: third.id });
    expect(state.inventory.clock_charm).toBe(1);
    expect(dispatch(state, { type: 'REPORT_QUEST', questId: third.id }).ok).toBe(false);
  });

  it('婉拒没有失信惩罚，制钟师离世会关闭候选章节', () => {
    const { state, first } = firstClockmakerOffer();
    const refused = apply(state, { type: 'DECLINE_CHAIN', questId: first.id });
    expect(refused.quests[first.id].status).toBe('abandoned');
    expect(refused.debts).toEqual(state.debts);
    expect(refused.regionalReputation).toEqual(state.regionalReputation);

    loseCompanion(state, 'iron_soren', '测试用离世');
    onNpcDeath(state, 'iron_soren');
    expect(state.quests[first.id].status).toBe('expired');
    expect(state.debts[first.id]).toBeUndefined();
  });
});
