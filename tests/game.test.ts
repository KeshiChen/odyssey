import { describe, expect, it } from 'vitest';
import { advanceTime, dispatch, newGame } from '../src/core/game';
import { itemPrice } from '../src/core/economy';
import type { Command, GameState, Quest, QuestType } from '../src/core/types';

function start(seed = 37): GameState {
  return newGame({ name: '行者', origin: 'warrior', seed });
}

function apply(state: GameState, command: Command): GameState {
  const result = dispatch(state, command);
  if (!result.ok) throw new Error(`${command.type} 失败：${result.error}`);
  return result.state;
}

function invalid(state: GameState, command: Command) {
  const before = structuredClone(state);
  expect(dispatch(state, command).ok).toBe(false);
  expect(state).toEqual(before);
}

function homeDelivery(state: GameState): Quest {
  const delivery = Object.values(state.quests).find(quest =>
    quest.templateId === 'delivery' && quest.originNodeId === 'home' && quest.status === 'offered');
  if (!delivery) throw new Error('溪桥村缺少初始配送委托。');
  return delivery;
}

function offeredAtHome(type: QuestType) {
  for (let seed = 1; seed <= 80; seed++) {
    const state = start(seed);
    const quest = Object.values(state.quests).find(candidate =>
      candidate.templateId === type && candidate.originNodeId === 'home' && candidate.status === 'offered');
    if (quest) return { state, quest };
  }
  throw new Error(`溪桥村没有生成 ${type} 委托。`);
}

function uninterruptedTrip(state: GameState, nodeId: string): GameState | undefined {
  let next = apply(state, { type: 'TRAVEL_TO', nodeId });
  for (let step = 0; step < 10 && next.travel; step++) {
    if (next.combat || next.travel.paused === 'encounter' || next.travel.paused === 'guard') return;
    next = apply(next, { type: 'CONTINUE_TRAVEL' });
  }
  if (!next.travel && !next.combat && next.location.nodeId === nodeId) return next;
}

function moveTownForRules(state: GameState, nodeId: string) {
  state.location = { kind: 'town', nodeId };
  state.recentTown = nodeId;
}

describe('新档、道路和委托', () => {
  it('以固定种子创建一致的初始角色、人物与委托', () => {
    const state = start();
    expect(state.gold).toBe(120);
    expect(state.location).toEqual({ kind: 'town', nodeId: 'home' });
    expect(state.player.stats).toEqual({ STR: 16, AGI: 11, INT: 7, SPI: 8 });
    expect(state.inventory.potion).toBe(2);
    expect(state.player.equipment).toEqual({ mainHand: 'sword', body: 'cloth' });
    expect(Object.keys(state.npcs).length).toBeGreaterThanOrEqual(132);
    expect(state).toEqual(start());
  });

  it('走完溪桥村到白橡镇的无遭遇路段只计时和收费一次', () => {
    let arrived: GameState | undefined;
    for (let seed = 1; seed <= 50 && !arrived; seed++) {
      arrived = uninterruptedTrip(start(seed), 'oak');
    }
    expect(arrived).toBeDefined();
    expect(arrived?.worldHour).toBe(48);
    expect(arrived?.gold).toBe(116);
    expect(arrived?.location.nodeId).toBe('oak');
    invalid(arrived!, { type: 'CONTINUE_TRAVEL' });
  });

  it('接单、往返与交付首个配送可盈利，重复报告失败', () => {
    let delivered: GameState | undefined;
    let questId = '';
    for (let seed = 1; seed <= 80 && !delivered; seed++) {
      const state = start(seed);
      const quest = homeDelivery(state);
      questId = quest.id;
      const accepted = apply(state, { type: 'ACCEPT_QUEST', questId });
      expect(Object.values(accepted.questItems)).toContainEqual({
        questId, itemId: 'parcel', count: 1,
      });
      invalid(accepted, { type: 'REPORT_QUEST', questId });
      const arrived = uninterruptedTrip(accepted, quest.targetNodeId);
      if (!arrived) continue;
      const objective = apply(arrived, { type: 'DELIVER_QUEST_ITEM', questId });
      expect(objective.quests[questId].status).toBe('objectiveComplete');
      expect(Object.values(objective.questItems)).not.toEqual(expect.arrayContaining([
        expect.objectContaining({ questId }),
      ]));
      expect(objective.gold).toBe(arrived.gold);
      delivered = uninterruptedTrip(objective, quest.originNodeId);
    }
    expect(delivered).toBeDefined();
    const before = delivered!;
    const reported = apply(before, { type: 'REPORT_QUEST', questId });
    expect(reported.gold).toBe(before.gold + before.quests[questId].rewardGold);
    expect(reported.gold).toBeGreaterThan(120);
    expect(reported.player.lifetimeXP).toBe(before.quests[questId].rewardXP);
    expect(reported.player.potential).toBe(before.quests[questId].rewardXP);
    expect(reported.player.stats).toEqual(before.player.stats);
    invalid(reported, { type: 'REPORT_QUEST', questId });
  });

  it('截止时刻可领取报酬，下一小时到期并且只记一次债', () => {
    let state = start();
    const questId = homeDelivery(state).id;
    state = apply(state, { type: 'ACCEPT_QUEST', questId });
    const quest = state.quests[questId];
    moveTownForRules(state, quest.targetNodeId);
    state = apply(state, { type: 'DELIVER_QUEST_ITEM', questId });
    moveTownForRules(state, quest.originNodeId);
    advanceTime(state, quest.deadlineHour! - state.worldHour);
    expect(state.quests[questId].status).toBe('objectiveComplete');
    expect(apply(state, { type: 'REPORT_QUEST', questId }).quests[questId].status).toBe('reported');
    advanceTime(state, 1);
    expect(state.quests[questId].status).toBe('expired');
    expect(Object.values(state.debts)).toHaveLength(1);
    expect(Object.values(state.debts)[0].createdHour).toBe(quest.deadlineHour! + 1);
    advanceTime(state, 120);
    expect(Object.values(state.debts)).toHaveLength(1);
    invalid(state, { type: 'REPORT_QUEST', questId });
    advanceTime(state, 239);
    expect(state.wanted.river).toBe(0);
    advanceTime(state, 1);
    expect(state.wanted.river).toBe(20);
    expect(state.wanted.north).toBe(0);
  });

  it('采购在发布地交货，补偿固定且任务商品仅扣一次', () => {
    const { state, quest } = offeredAtHome('purchase');
    const questId = quest.id;
    const itemId = quest.itemId!;
    let buyer = apply(state, { type: 'ACCEPT_QUEST', questId });
    invalid(buyer, { type: 'DELIVER_QUEST_ITEM', questId });
    moveTownForRules(buyer, quest.targetNodeId);
    let spent = 0;
    for (let count = 0; count < quest.quantity; count++) {
      spent += itemPrice(buyer, itemId, 'buy');
      buyer = apply(buyer, { type: 'BUY_ITEM', itemId });
    }
    expect(buyer.gold).toBe(state.gold - spent);
    invalid(buyer, { type: 'DELIVER_QUEST_ITEM', questId });
    moveTownForRules(buyer, quest.originNodeId);
    buyer = apply(buyer, { type: 'DELIVER_QUEST_ITEM', questId });
    expect(buyer.inventory[itemId] ?? 0).toBe(0);
    invalid(buyer, { type: 'DELIVER_QUEST_ITEM', questId });
    buyer = apply(buyer, { type: 'REPORT_QUEST', questId });
    expect(buyer.gold).toBe(state.gold - spent + quest.rewardGold + quest.reimbursement);
  });

  it('寻宝只在指定楼层创建任务绑定遗物，报告时清除', () => {
    const { state, quest } = offeredAtHome('retrieve');
    const questId = quest.id;
    expect(quest.targetNodeId).toBe('cave');
    let explorer = apply(state, { type: 'ACCEPT_QUEST', questId });
    explorer.location = { kind: 'dungeon', nodeId: 'cave' };
    explorer = apply(explorer, { type: 'ENTER_DUNGEON' });
    explorer.location = { kind: 'dungeon', nodeId: 'cave', floor: 2, x: 14, y: 10 };
    explorer = apply(explorer, { type: 'INTERACT' });
    expect(explorer.quests[questId].status).toBe('objectiveComplete');
    expect(explorer.questItems[questId]).toEqual({ questId, itemId: 'relic', count: 1 });
    expect(explorer.worldHour).toBe(1);
    invalid(explorer, { type: 'INTERACT' });
    moveTownForRules(explorer, quest.originNodeId);
    explorer = apply(explorer, { type: 'REPORT_QUEST', questId });
    expect(explorer.questItems[questId]).toBeUndefined();
    expect(explorer.gold).toBe(state.gold + quest.rewardGold);
  });
});

describe('经济、成长和伙伴', () => {
  it('训练先验证成本，并在五天训练期间处理逾期', () => {
    let state = start();
    const questId = homeDelivery(state).id;
    state = apply(state, { type: 'ACCEPT_QUEST', questId });
    moveTownForRules(state, 'oak');
    invalid(state, { type: 'TRAIN_STAT', stat: 'STR' });
    state.player.potential = 50;
    advanceTime(state, state.quests[questId].deadlineHour! - state.worldHour - 3);
    const trained = apply(state, { type: 'TRAIN_STAT', stat: 'STR' });
    expect(trained.player.stats.STR).toBe(17);
    expect(trained.player.potential).toBe(30);
    expect(trained.gold).toBe(state.gold - 48);
    expect(trained.worldHour).toBe(state.worldHour + 120);
    expect(trained.quests[questId].status).toBe('expired');
    expect(Object.values(trained.debts)).toHaveLength(1);
  });

  it('换装、卸下和出售守恒，装备变化不会治疗', () => {
    let state = start();
    state.player.hp = 37;
    invalid(state, { type: 'SELL_ITEM', itemId: 'sword' });
    invalid(state, { type: 'SELL_ITEM', itemId: 'parcel' });
    const paid = itemPrice(state, 'staff', 'buy');
    state = apply(state, { type: 'BUY_ITEM', itemId: 'staff' });
    expect(state.gold).toBe(120 - paid);
    expect(state.inventory.staff).toBe(1);
    state = apply(state, { type: 'EQUIP_ITEM', itemId: 'staff' });
    expect(state.inventory.staff ?? 0).toBe(0);
    expect(state.inventory.sword).toBe(1);
    expect(state.player.equipment.mainHand).toBe('staff');
    expect(state.player.hp).toBe(37);
    state = apply(state, { type: 'UNEQUIP_ITEM', slot: 'mainHand' });
    expect(state.inventory.staff).toBe(1);
    expect(state.player.equipment.mainHand).toBeUndefined();
    const received = itemPrice(state, 'staff', 'sell');
    state = apply(state, { type: 'SELL_ITEM', itemId: 'staff' });
    expect(state.inventory.staff ?? 0).toBe(0);
    expect(state.gold).toBe(120 - paid + received);
    expect(state.player.hp).toBe(37);
    state.gold = 0;
    invalid(state, { type: 'BUY_ITEM', itemId: 'staff' });
  });

  it('每档一次的救济使无钱且无药的玩家仍可出发', () => {
    let state = start();
    state.gold = 2;
    delete state.inventory.potion;
    state = apply(state, { type: 'AID' });
    expect(state.gold).toBe(12);
    expect(state.inventory.potion).toBe(1);
    state.gold = 0;
    delete state.inventory.potion;
    invalid(state, { type: 'AID' });
  });
});

describe('法律与结局', () => {
  it('缴款处理当地通缉和违约债，不改变其他地区', () => {
    const state = start();
    state.wanted.river = 20;
    state.wanted.north = 25;
    state.debts.river = { regionId: 'river', amount: 20, createdHour: 0, escalated: false };
    state.debts.north = { regionId: 'north', amount: 15, createdHour: 0, escalated: false };
    const paid = apply(state, { type: 'PAY_FINE' });
    expect(paid.gold).toBe(40);
    expect(paid.wanted).toEqual({ river: 0, north: 25, west: 0, coast: 0, south: 0 });
    expect(Object.keys(paid.debts)).toEqual(['north']);
    paid.gold = 0;
    moveTownForRules(paid, 'iron');
    invalid(paid, { type: 'PAY_FINE' });
  });

  it('边境黑市有善恶门槛，违法有冷却且不跨地区增加通缉', () => {
    let state = start(467);
    const friend = Object.values(state.npcs).find(npc =>
      npc.nodeId === 'home' && npc.recruitable && npc.personality.includes('正直'));
    expect(friend).toBeDefined();
    state = apply(state, { type: 'RECRUIT', npcId: friend!.id });
    const findContraband = (game: GameState) => Object.values(game.quests).find(quest =>
      quest.templateId === 'contraband' && quest.originNodeId === 'frost' && quest.status === 'offered');
    const initialOffer = findContraband(state);
    if (initialOffer) {
      const frost = structuredClone(state);
      moveTownForRules(frost, 'frost');
      invalid(frost, { type: 'ACCEPT_QUEST', questId: initialOffer.id });
    }
    for (let index = 0; index < 5; index++) {
      state = apply(state, { type: 'ABSTRACT_CRIME' });
      invalid(state, { type: 'ABSTRACT_CRIME' });
      state = apply(state, { type: 'WAIT', days: 3 });
    }
    expect(state.alignment).toBe(-30);
    expect(state.wanted.north).toBe(0);
    moveTownForRules(state, 'frost');
    const unlockedOffer = findContraband(state);
    expect(unlockedOffer).toBeDefined();
    const questId = unlockedOffer!.id;
    state = apply(state, { type: 'ACCEPT_QUEST', questId });
    expect(state.quests[questId].status).toBe('accepted');
    moveTownForRules(state, unlockedOffer!.targetNodeId);
    const beforeDiscovery = { ...state.wanted };
    state = apply(state, { type: 'DELIVER_QUEST_ITEM', questId });
    const region = ['home', 'oak', 'port'].includes(state.location.nodeId) ? 'river' : 'north';
    const otherRegion = region === 'river' ? 'north' : 'river';
    const expectedWanted = state.quests[questId].discovered
      ? Math.min(100, beforeDiscovery[region] + 15)
      : beforeDiscovery[region];
    expect(state.wanted[region]).toBe(expectedWanted);
    expect(state.wanted[otherRegion]).toBe(beforeDiscovery[otherRegion]);
    moveTownForRules(state, 'frost');
    const affinity = state.npcs[friend!.id].affinity;
    state = apply(state, { type: 'REPORT_QUEST', questId });
    expect(state.alignment).toBe(-35);
    expect(state.underworldReputation).toBe(5);
    expect(state.npcs[friend!.id].affinity).toBe(affinity - 12);
    invalid(state, { type: 'REPORT_QUEST', questId });
  });

  it('不接剧情即可退休，终局后不再执行命令', () => {
    const state = apply(start(), { type: 'RETIRE' });
    expect(state.ending?.type).toBe('retirement');
    invalid(state, { type: 'WAIT', days: 1 });
    invalid(state, { type: 'TRAVEL_TO', nodeId: 'oak' });
  });
});
