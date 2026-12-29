import { Check } from 'lucide-react';
import { BALANCE, ITEMS } from '../content/catalog';
import { EQUIPMENT_SLOTS as SLOT_NAMES, equipmentPreview, fieldItemGains, itemSlot } from '../core/equipment';
import { tradingModifiers } from '../core/economy';
import { personalBagLoad, personalGold } from '../core/party-property';
import { STAT_NAME as STAT_NAMES, STATS } from '../core/shared';
import type { Actor, Element, GameState, ID, Item, Rarity, Slot, Stats } from '../core/types';
import { CurrentName } from './NpcName';

const RARITY: Record<Rarity, string> = { common: '普通', fine: '精良', rare: '稀有', epic: '史诗', relic: '遗物' };
const ELEMENTS: Record<Element, string> = {
  physical: '物理', fire: '火', ice: '冰', lightning: '雷', nature: '自然', holy: '神圣', shadow: '暗影',
};
const ITEM_TYPES: Partial<Record<Item['type'], string>> = { consumable: '消耗品', trade: '贸易品', material: '材料', key: '钥匙' };

export function requirementsText(requirements?: Partial<Stats>) {
  return STATS.flatMap(stat => requirements?.[stat] !== undefined ? [`${STAT_NAMES[stat]} ≥ ${requirements[stat]}`] : []).join(' · ');
}

export function resistanceText(resistances?: Partial<Record<Element, number>>) {
  return (Object.entries(resistances ?? {}) as [Element, number][])
    .filter(([, value]) => value !== 0)
    .map(([element, value]) => `${ELEMENTS[element]}抗性 ${value > 0 ? '+' : ''}${Math.round(value * 100)}%`)
    .join(' · ');
}

export function itemCategory(item: Item) {
  const slot = itemSlot(item);
  return [
    item.rarity ? RARITY[item.rarity] : undefined,
    item.twoHanded ? '双手武器' : slot ? SLOT_NAMES[slot] : ITEM_TYPES[item.type],
    item.unique ? '唯一遗物' : undefined,
  ].filter(Boolean).join(' · ');
}

export function itemEffects(item: Item, includeDescription = true) {
  const gains = fieldItemGains(item);
  const summary = [
    item.power ? `攻击 +${item.power}` : '',
    item.defense ? `防御 +${item.defense}` : '',
    item.magicPower ? `法强 +${item.magicPower}` : '',
    item.magicDefense ? `法防 +${item.magicDefense}` : '',
    item.block ? `格挡 +${Math.round(item.block * 100)}%` : '',
    gains.hp ? `HP +${gains.hp}` : '',
    gains.mp ? `MP +${gains.mp}` : '',
    gains.sp ? `SP +${gains.sp}` : '',
    resistanceText(item.resistances),
  ].filter(Boolean).join(' · ');
  if (!includeDescription) return summary;
  if (!summary) return item.description;
  const hasOtherEffects = item.effects?.some(effect => !['heal', 'restoreMP', 'restoreSP'].includes(effect.kind));
  return hasOtherEffects ? `${summary} · ${item.description}` : summary;
}

export function equipmentOffer(actor: Actor, slot: Slot, item: Item) {
  const { before, after, removed } = equipmentPreview(actor, slot, item);
  const changes: string[] = [];
  const compare = (label: string, from: number, to: number, percent = false) => {
    const format = (n: number) => percent ? `${Math.round(n * 100)}%` : String(n);
    if (format(from) !== format(to)) changes.push(`${label} ${format(from)} → ${format(to)}`);
  };
  compare('攻击', before.attack, after.attack);
  compare('防御', before.defense, after.defense);
  compare('法强', before.magicAttack, after.magicAttack);
  compare('法防', before.magicDefense, after.magicDefense);
  compare('格挡', before.block, after.block, true);
  for (const element of Object.keys(ELEMENTS) as Element[]) {
    compare(`${ELEMENTS[element]}抗性`, before.resistances[element] ?? 0, after.resistances[element] ?? 0, true);
  }
  const current = (key: Slot) => ITEMS[actor.equipment[key] ?? '']?.name ?? '空';
  return [
    `${SLOT_NAMES[slot]} · ${current(slot)} → ${item.name}`,
    ...(item.twoHanded ? [`副手 · ${current('offHand')} → 双手武器占用`] : []),
    removed.length ? `放回个人背包 · ${removed.map(entry => ITEMS[entry.id].name).join('、')}` : '无需腾出背包空间',
    ...(changes.length ? changes : ['战斗属性不变']),
  ];
}

function tradeTerms(actor: Actor, resident: boolean) {
  const { buy, sell } = tradingModifiers(actor, resident);
  const percent = (value: number) => (value > 0 ? '+' : '') + value + '%';
  const terms = [buy && '买价 ' + percent(buy), sell && '卖价 ' + percent(sell)].filter(Boolean).join(' · ');
  return terms && <span className="facility-meta">特质 · {terms}</span>;
}

export function PartyTraderPicker({ state, traders, trader, select, resident = false }: {
  resident?: boolean;
  state: GameState;
  traders: Actor[];
  trader: Actor;
  select: (id: ID) => void;
}) {
  return (
    <div className="market-traders" role="group" aria-label="交易队员">
      {traders.map(actor => (
        <button key={actor.id} type="button" aria-label={actor.name} aria-pressed={actor.id === trader.id}
          aria-describedby={`market-balance-${actor.id}`}
          onClick={() => select(actor.id)}>
          <span className="market-trader-name">
            <strong><CurrentName state={state} actor={actor} /></strong>
            {actor.id === state.player.id && <span className="facility-badge">主角</span>}
            {actor.id === trader.id && <Check size={16} aria-hidden="true" />}
          </span>
          <span className="facility-meta" id={`market-balance-${actor.id}`}>
            <span className="facility-gold">{personalGold(state, actor.id)} G</span>
            <span>背包 {personalBagLoad(state, actor.id)}/{BALANCE.economy.capacity}</span>
          </span>
          {tradeTerms(actor, resident)}
        </button>
      ))}
    </div>
  );
}
