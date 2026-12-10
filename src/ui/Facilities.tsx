import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUpRight, MapPin } from 'lucide-react';
import type { Actor, Dispatch, Element, Facility, GameState, ID, Item, NPC, Quest, Rarity, SkillDef, Slot, Stats } from '../core/types';
import { activeQuest, bagLoad, dateText, deadlineConflicts, derived, durationText as duration, hasBagSpace, itemStock, npcIsLocal, party, REGION_NAME, restCost, STAT_NAME as STAT_NAMES, STATS, trainQuote, trapTrainingQuote } from '../core/shared';
import { itemPrice } from '../core/economy';
import { EQUIPMENT_SLOTS as SLOT_NAMES, equipmentError, fieldItemError, fieldItemGains, itemSlot, unequipError } from '../core/equipment';
import { canHelpStranger } from '../core/game';
import { questGuests } from '../core/quest-guests';
import { skillLearningError, teachableSkills } from '../core/skill-learning';
import { BALANCE, ITEMS, NODES, ORIGINS, SKILLS } from '../content/catalog';
import { canUseBlackMarket, crimeCooldown, fineCost } from '../systems/law';
import { LIFE_RULES } from '../systems/life';
import { canDeliverQuest, offeredQuests, questDestination, questDurationHours, questObjectiveAction, questReservesNpc, questTypeLabel } from '../systems/quests';
import { getLifeRumor } from '../systems/stories';
import { Housing } from './Housing';
import { Stories, StoryJournal } from './Stories';
import './facilities.css';

export type FacilityName = Facility | 'journal' | 'party';

export const FACILITY_NAMES: Record<FacilityName, string> = {
  tavern: '酒馆',
  inn: '旅店',
  shop: '商铺',
  training: '训练所',
  info: '情报所',
  square: '广场',
  blackmarket: '黑市',
  housing: '住宅',
  temple: '灵体神殿',
  journal: '旅途日志',
  party: '队伍',
};

interface ActionProps {
  children: ReactNode;
  onClick: () => void;
  tone?: 'primary' | 'quiet' | 'danger';
  reason?: string;
}

function Action({ children, onClick, tone, reason }: ActionProps) {
  const reasonId = useId();
  return (
    <span className="facility-action">
      <button
        className="facility-button"
        type="button"
        data-tone={tone}
        aria-disabled={Boolean(reason)}
        aria-describedby={reason ? reasonId : undefined}
        onClick={() => {
          if (!reason) onClick();
        }}
      >
        {children}
      </button>
      {reason && <small id={reasonId}>{reason}</small>}
    </span>
  );
}

interface Confirmation {
  title: string;
  text: string;
  warning?: string;
  label: string;
  run: () => void;
}

function ConfirmDialog({ prompt, close }: { prompt: Confirmation; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  return (
    <dialog ref={dialog} className="facility-confirm" onCancel={close} aria-labelledby="facility-confirm-title">
      <h3 id="facility-confirm-title">{prompt.title}</h3>
      <p>{prompt.text}</p>
      {prompt.warning && <p className="facility-danger">{prompt.warning}</p>}
      <div className="facility-actions">
        <button className="facility-button" data-tone="quiet" type="button" onClick={close} autoFocus>取消</button>
        <button
          className="facility-button"
          data-tone="primary"
          type="button"
          onClick={() => {
            close();
            prompt.run();
          }}
        >
          {prompt.label}
        </button>
      </div>
    </dialog>
  );
}

interface TabOption<T extends string> {
  id: T;
  label: string;
  count?: number;
}

function Tabs<T extends string>({ label, options, selected, select }: {
  label: string;
  options: TabOption<T>[];
  selected: T;
  select: (id: T) => void;
}) {
  return (
    <div className="facility-tabs" role="group" aria-label={label}>
      {options.map(option => (
        <button
          className="facility-tab"
          key={option.id}
          type="button"
          aria-pressed={option.id === selected}
          onClick={() => select(option.id)}
        >
          {option.label}
          {option.count !== undefined && <span className="facility-count">{option.count}</span>}
        </button>
      ))}
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="facility-empty">{children}</p>;
}

function Notice({ children, danger = false }: { children: ReactNode; danger?: boolean }) {
  return <p className="facility-notice" data-danger={danger}>{children}</p>;
}

function ProgressBar({ label, value, max, mana = false, stamina = false }: {
  label: string; value: number; max: number; mana?: boolean; stamina?: boolean;
}) {
  return (
    <label className="facility-bar" data-mana={mana} data-stamina={stamina}>
      <span>{label}</span>
      <progress value={value} max={max}>{value} / {max}</progress>
      <span>{value} / {max}</span>
    </label>
  );
}

interface FacilitiesProps {
  state: GameState;
  screen: FacilityName;
  send: Dispatch;
  onLocate: (nodeId: ID) => void;
}

type PanelProps = Omit<FacilitiesProps, 'screen'> & { confirm: (prompt: Confirmation) => void };

const SLOTS = Object.keys(SLOT_NAMES) as Slot[];
const RARITY: Record<Rarity, string> = { common: '普通', fine: '精良', rare: '稀有', epic: '史诗', relic: '遗物' };
const ELEMENTS: Record<Element, string> = {
  physical: '物理', fire: '火', ice: '冰', lightning: '雷', nature: '自然', holy: '神圣', shadow: '暗影',
};
const GEAR_TAGS: Record<string, string> = {
  axe: '斧', bow: '弓', dagger: '匕首', hammer: '战锤', shield: '盾牌', spear: '长枪', staff: '法杖', sword: '剑',
};
const ITEM_TYPES: Partial<Record<Item['type'], string>> = { consumable: '消耗品', trade: '贸易品', material: '材料', key: '钥匙' };
const STATUS_LABELS: Record<Quest['status'], string> = {
  offered: '可接取',
  accepted: '进行中',
  objectiveComplete: '可报告',
  reported: '已报告',
  expired: '已过期',
  abandoned: '已放弃',
};

function DeadlineWarning({ quests }: { quests: Quest[] }) {
  if (quests.length === 0) return null;
  return <Notice danger>此行动会超过 {quests.map(quest => `「${quest.title}」`).join('、')} 的截止时间。</Notice>;
}

function deadlineDescription(quests: Quest[]) {
  return quests.length > 0
    ? `此行动会让 ${quests.map(quest => `「${quest.title}」`).join('、')} 过期并产生违约债。`
    : undefined;
}

function bagEntries(state: GameState) {
  return Object.entries(state.inventory).flatMap(([itemId, count]) =>
    count > 0 && ITEMS[itemId] ? [{ item: ITEMS[itemId], count }] : [],
  );
}

function requirementsText(requirements?: Partial<Stats>) {
  return STATS.flatMap(stat => requirements?.[stat] !== undefined ? [`${STAT_NAMES[stat]} ≥ ${requirements[stat]}`] : []).join(' · ');
}

function resistanceText(resistances?: Partial<Record<Element, number>>) {
  return (Object.entries(resistances ?? {}) as [Element, number][])
    .filter(([, value]) => value !== 0)
    .map(([element, value]) => `${ELEMENTS[element]}抗性 ${value > 0 ? '+' : ''}${Math.round(value * 100)}%`)
    .join(' · ');
}

function itemCategory(item: Item) {
  const slot = itemSlot(item);
  return [
    item.rarity ? RARITY[item.rarity] : undefined,
    item.twoHanded ? '双手武器' : slot ? SLOT_NAMES[slot] : ITEM_TYPES[item.type],
    item.unique ? '唯一遗物' : undefined,
  ].filter(Boolean).join(' · ');
}

function itemEffects(item: Item) {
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
  if (!summary) return item.description;
  const hasOtherEffects = item.effects?.some(effect => !['heal', 'restoreMP', 'restoreSP'].includes(effect.kind));
  return hasOtherEffects ? `${summary} · ${item.description}` : summary;
}

function localNPCs(state: GameState) {
  return Object.values(state.npcs).filter(npc => npc.status === 'alive' && npcIsLocal(state, npc));
}

function travelBusy(state: GameState) {
  return Boolean(state.travel && state.travel.paused !== 'town');
}

function QuestCard({ quest, state, send, confirm, onLocate, board, journal }: PanelProps & {
  quest: Quest;
  board?: boolean;
  journal?: boolean;
}) {
  const localNode = state.location.nodeId;
  const isActive = activeQuest(quest);
  const inTown = state.location.kind === 'town' && !state.combat && !state.guard && !travelBusy(state) && !state.ending;
  const here = quest.originNodeId === localNode;
  const destination = questDestination(state, quest);
  const reportNode = NODES[quest.originNodeId];
  const targetNode = NODES[quest.targetNodeId];
  const targetNpc = (quest.templateId === 'purchase' ? state.npcs[quest.issuerId] : quest.targetNpcId && state.npcs[quest.targetNpcId]) || undefined;
  const deliver = ['delivery', 'purchase', 'contraband'].includes(quest.templateId);
  const handoverHere = (quest.templateId === 'purchase' ? quest.originNodeId : quest.targetNodeId) === localNode;
  const remaining = (quest.deadlineHour ?? quest.offerExpiryHour) - state.worldHour;
  const commitments = Object.values(state.quests).filter(activeQuest);
  const relicReserved = quest.templateId === 'retrieve' && !quest.special && commitments.some(candidate =>
    candidate.templateId === 'retrieve' && !candidate.special && candidate.targetNodeId === quest.targetNodeId);
  const acceptReason = commitments.length >= BALANCE.quests.p1MaxActive
    ? `进行中的委托已达 ${BALANCE.quests.p1MaxActive} 项`
    : relicReserved ? '此地已接有寻宝委托' : undefined;
  const blockedReport = !quest.illegal && state.wanted[reportNode.region] >= 80 ? '须先结清通缉' : undefined;
  const completed = quest.status === 'objectiveComplete';
  const handoffItem = quest.itemId ? ITEMS[quest.itemId]?.name : undefined;
  const riskText = quest.risk <= 1 ? '低危' : quest.risk === 2 ? '中危' : '高危';
  const urgent = isActive && remaining <= 48;
  const objective = questObjectiveAction(state, quest);
  const captureLoot = Object.entries(quest.captureLoot ?? {});

  return (
    <article className="facility-card">
      <div className="facility-card-head">
        <h3>{quest.title}</h3>
        <span className="facility-badge" data-danger={quest.illegal || urgent}>
          {journal || quest.status !== 'offered' ? STATUS_LABELS[quest.status] : questTypeLabel(quest.templateId)}
        </span>
      </div>
      <p className="facility-copy">{quest.description}</p>
      <div className="facility-meta">
        <span><MapPin size={12} aria-hidden="true" /> {completed ? reportNode.name : targetNode.name}</span>
        <span>{riskText}</span>
        {quest.chainStep && <span>连续委托 · 第 {quest.chainStep} 段</span>}
        <span className="facility-gold">{quest.rewardGold} G</span>
        <span>{quest.rewardXP} XP</span>
        {quest.reimbursement > 0 && <span>补偿 {quest.reimbursement} G</span>}
      </div>
      {isActive && quest.deadlineHour !== undefined && (
        <div className="facility-meta">
          <span className={urgent ? 'facility-danger' : undefined}>
            {remaining > 0 ? `剩余 ${duration(remaining)}` : '本小时截止'}
          </span>
          <span>截止 {dateText(quest.deadlineHour, true)}</span>
          {quest.templateId === 'hunt' && <span>已击败 {quest.progress} / {quest.quantity}</span>}
          {quest.intel && quest.targetFloor !== undefined && <span>目标层数 B{quest.targetFloor}</span>}
          {quest.status === 'accepted' && targetNpc && <span>{quest.escorting && (quest.templateId === 'escort' || quest.templateId === 'rescue') ? '临时同行' : '委托对象'} {targetNpc.name}</span>}
          {quest.status === 'accepted' && handoffItem && <span>{handoffItem} ×{quest.quantity}</span>}
        </div>
      )}
      {quest.status === 'offered' && (
        <p className="facility-meta">
          <span>接取后限时 {duration(questDurationHours(quest))}</span>
          {!quest.special && <span>公告保留至 {dateText(quest.offerExpiryHour, true)}</span>}
        </p>
      )}
      {completed && <p className="facility-meta">返回{reportNode.name}{quest.illegal ? '黑市' : '酒馆'}报告领取报酬。</p>}
      {captureLoot.length > 0 && <p className="facility-meta">{targetNode.name}卫兵代管的装备 · {captureLoot.map(([id, quantity]) => `${ITEMS[id].name} ×${quantity}`).join('、')}</p>}
      <div className="facility-actions">
        {board && inTown && here && quest.status === 'offered' && (
          <Action tone="primary" reason={acceptReason} onClick={() => send({ type: 'ACCEPT_QUEST', questId: quest.id })}>接取委托</Action>
        )}
        {board && inTown && here && (quest.special || quest.chainId) && quest.status === 'offered' && (
          <Action tone="quiet" onClick={() => send(quest.chainId ? { type: 'DECLINE_CHAIN', questId: quest.id } : { type: 'DECLINE_EVENT' })}>婉拒</Action>
        )}
        {board && inTown && here && completed && (
          <Action tone="primary" reason={blockedReport} onClick={() => send({ type: 'REPORT_QUEST', questId: quest.id })}>报告委托</Action>
        )}
        {inTown && deliver && handoverHere && quest.status === 'accepted' && (
          <Action tone="primary" reason={canDeliverQuest(state, quest)} onClick={() => send({ type: 'DELIVER_QUEST_ITEM', questId: quest.id })}>
            {targetNpc ? `交给${targetNpc.name}` : '交付物品'}
          </Action>
        )}
        {objective && <Action tone={quest.illegal ? 'danger' : 'primary'} reason={objective.reason} onClick={() => {
          const run = () => send({ type: 'QUEST_OBJECTIVE', questId: quest.id });
          if (quest.illegal) confirm({
            title: objective.label, text: '完成秘密目标可能引起当地卫兵的注意。',
            warning: '非法委托影响善恶与伙伴的好感，可能触发通缉。', label: '确认行动', run,
          });
          else run();
        }}>{objective.label}</Action>}
        {captureLoot.length > 0 && (inTown && localNode === targetNode.id
          ? <Action tone="primary" reason={hasBagSpace(state) ? undefined : '请先腾出背包空间'} onClick={() => send({ type: 'CLAIM_CAPTURE_LOOT', questId: quest.id })}>领取缴获装备</Action>
          : <Action tone="quiet" onClick={() => onLocate(targetNode.id)}>定位代管装备 <ArrowUpRight size={12} aria-hidden="true" /></Action>)}
        {(isActive || quest.status === 'offered') && destination && (
          <Action tone="quiet" onClick={() => onLocate(destination)}>定位目标 <ArrowUpRight size={12} aria-hidden="true" /></Action>
        )}
        {journal && isActive && (
          <Action
            tone="danger"
            reason={state.combat || travelBusy(state) || state.guard || state.ending ? '当前无法放弃委托' : undefined}
            onClick={() => confirm({
              title: '放弃委托',
              text: `确定放弃「${quest.title}」？将归还任务物品，并产生 ${Math.ceil(quest.rewardGold / 2)} G 的违约债。`,
              warning: '当地声望与委托人好感会下降。',
              label: '确认放弃',
              run: () => send({ type: 'ABANDON_QUEST', questId: quest.id }),
            })}
          >
            放弃
          </Action>
        )}
      </div>
    </article>
  );
}

function GiftChooser({ npc, state, send }: Pick<PanelProps, 'state' | 'send'> & { npc: NPC }) {
  const gifts = bagEntries(state).filter(({ item }) => item.type !== 'quest' && !item.unique);
  const [choice, setChoice] = useState('');
  const current = gifts.find(({ item }) => item.id === choice) ?? gifts[0];
  const day = Math.floor(state.worldHour / 24);
  const reason = npc.lastGiftDay === day ? '今日已送过礼物' : !current ? '背包无物品' : undefined;
  return (
    <div className="facility-actions">
      {gifts.length > 0 && (
        <select className="facility-select" aria-label={`选给${npc.name}的礼物`} value={current?.item.id ?? ''} onChange={event => setChoice(event.target.value)}>
          {gifts.map(({ item, count }) => <option value={item.id} key={item.id}>{item.name} ×{count}</option>)}
        </select>
      )}
      <Action
        tone="quiet"
        reason={reason}
        onClick={() => {
          if (current) send({ type: 'GIFT', npcId: npc.id, itemId: current.item.id });
        }}
      >
        赠送礼物
      </Action>
    </div>
  );
}

function Persona({ npc, state, send, allowRecruit, allowGift }: Pick<PanelProps, 'state' | 'send'> & {
  npc: NPC;
  allowRecruit?: boolean;
  allowGift?: boolean;
}) {
  const day = Math.floor(state.worldHour / 24);
  const recruitPrice = npc.affinity >= BALANCE.party.recruitAffinity ? 0 : BALANCE.party.recruitGold;
  const opposed = npc.personality.includes('正直') && state.alignment < -25;
  const recruitReason = opposed ? '拒绝与你同行' : questReservesNpc(state, npc.id) ? '等候委托交接' :
    state.partyIds.length >= BALANCE.party.maxActors - 1 ? '队伍已满' : state.gold < recruitPrice ? '资金不足' : undefined;
  const inParty = npc.status === 'party';
  return (
    <article className="facility-card">
      <div className="facility-card-head">
        <h3>{npc.name}</h3>
        <span className="facility-badge">好感 {npc.affinity}</span>
      </div>
      <p className="facility-meta">{npc.role} · {npc.personality.join(' / ')}</p>
      {npc.lastTalkDay === day && npc.dialogue && <p className="facility-copy">「{npc.dialogue}」</p>}
      <div className="facility-actions">
        <Action
          tone="quiet"
          reason={npc.lastTalkDay === day ? '今日已交谈' : undefined}
          onClick={() => send({ type: 'TALK', npcId: npc.id })}
        >
          交谈 · {duration(BALANCE.time.talk)}
        </Action>
        {allowRecruit && npc.recruitable && !inParty && (
          <Action tone="primary" reason={recruitReason} onClick={() => send({ type: 'RECRUIT', npcId: npc.id })}>
            {recruitPrice ? `招募 · ${recruitPrice} G` : '邀请同行'}
          </Action>
        )}
        {allowRecruit && inParty && <Action tone="danger" onClick={() => send({ type: 'DISMISS', npcId: npc.id })}>解除同行</Action>}
      </div>
      {allowGift && <GiftChooser state={state} npc={npc} send={send} />}
    </article>
  );
}

function Tavern(props: PanelProps) {
  const { state, send } = props;
  const [section, setSection] = useState<'board' | 'company' | 'rumors'>('board');
  const offered = offeredQuests(state);
  const locals = localNPCs(state);
  const active = Object.values(state.quests).filter(quest => !quest.illegal && activeQuest(quest) && (
    quest.originNodeId === state.location.nodeId || quest.targetNodeId === state.location.nodeId
  ));
  const teammates = party(state).flatMap(actor => state.npcs[actor.id] || []);
  const rumors = state.history.filter(event => event.type === 'Rumor' || event.type === 'LifeRumor');
  return (
    <>
      <Tabs label="酒馆服务" options={[
        { id: 'board', label: '委托公告', count: offered.length },
        { id: 'company', label: '旅人和同伴' },
        { id: 'rumors', label: '地方传闻' },
      ]} selected={section} select={setSection} />
      {section === 'board' && (
        <div className="facility-stack">
          {active.length > 0 && <h3 className="facility-section-title">已接委托</h3>}
          {active.map(quest => <QuestCard key={quest.id} {...props} quest={quest} board />)}
          {active.length > 0 && offered.length > 0 && <h3 className="facility-section-title">新委托</h3>}
          {offered.map(quest => <QuestCard key={quest.id} {...props} quest={quest} board />)}
          {active.length + offered.length === 0 && <Empty>目前没有本地委托。</Empty>}
        </div>
      )}
      {section === 'company' && (
        <div className="facility-stack">
          {locals.length > 0 && <div className="facility-grid">{locals.map(npc => <Persona key={npc.id} npc={npc} state={state} send={send} allowRecruit />)}</div>}
          {teammates.length > 0 && (
            <>
              <h3 className="facility-section-title">在队同伴</h3>
              <div className="facility-grid">{teammates.map(npc => <Persona key={npc.id} npc={npc} state={state} send={send} allowRecruit />)}</div>
            </>
          )}
          {locals.length + teammates.length === 0 && <Empty>今晚没有旅人驻留。</Empty>}
        </div>
      )}
      {section === 'rumors' && (
        <div className="facility-stack">
          {rumors.length === 0 && <Empty>酒馆暂时没有新的传闻。</Empty>}
          {rumors.slice().reverse().map(event => (
            <article className="facility-card" key={event.id}>
              <p className="facility-copy">{event.text}</p>
              <p className="facility-meta">{NODES[event.locationId]?.name} · {dateText(event.hour, true)}</p>
            </article>
          ))}
        </div>
      )}
    </>
  );
}

function Inn({ state, send, confirm }: PanelProps) {
  const [waitInput, setWaitInput] = useState('1');
  const days = Number(waitInput);
  const restHours = BALANCE.time.rest;
  const validWait = Number.isInteger(days) && days >= 1 && days <= BALANCE.time.maxWaitDays;
  const waitHours = validWait ? days * BALANCE.time.hoursPerDay : 0;
  const restConflicts = deadlineConflicts(state, restHours);
  const waitConflicts = deadlineConflicts(state, waitHours);
  const cost = restCost(state);
  const here = NODES[state.location.nodeId];
  const aidAvailable = here.id === 'home' && !state.eventFlags.homeAid && state.gold < 5 && !(state.inventory.potion > 0);
  return (
    <div className="facility-stack">
      <article className="facility-card">
        <div className="facility-card-head">
          <h3>住宿</h3>
          <span className="facility-gold">{cost} G / 全队</span>
        </div>
        <p className="facility-copy">休息 {duration(restHours)}，恢复全队的生命、灵力{state.settings.expandedArsenal !== false ? '和体力' : ''}，消除疲劳。</p>
        <p className="facility-meta">预计结束 {dateText(state.worldHour + restHours, true)}</p>
        <DeadlineWarning quests={restConflicts} />
        <div className="facility-actions">
          <Action
            tone="primary"
            reason={state.gold < cost ? '旅费不足' : undefined}
            onClick={() => confirm({
              title: '留宿一晚',
              text: `为 ${party(state).length} 位旅人支付 ${cost} G，休息至${dateText(state.worldHour + restHours, true)}。`,
              warning: deadlineDescription(restConflicts),
              label: '确认留宿',
              run: () => send({ type: 'REST' }),
            })}
          >
            留宿 · {cost} G
          </Action>
        </div>
      </article>
      <article className="facility-card">
        <div className="facility-card-head"><h3>等待</h3><span className="facility-badge">不恢复体力</span></div>
        <div className="facility-actions">
          <label className="facility-meta">
            等待天数
            <input
              className="facility-select facility-number"
              type="number"
              min={1}
              max={BALANCE.time.maxWaitDays}
              step={1}
              value={waitInput}
              onChange={event => setWaitInput(event.target.value)}
            />
          </label>
          <Action
            tone="quiet"
            reason={!validWait ? `请输入 1–${BALANCE.time.maxWaitDays} 天` : undefined}
            onClick={() => confirm({
              title: '等待',
              text: `等待 ${days} 天，至${dateText(state.worldHour + waitHours, true)}。`,
              warning: deadlineDescription(waitConflicts),
              label: '确认等待',
              run: () => send({ type: 'WAIT', days }),
            })}
          >
            等待 {validWait ? `${days} 天` : ''}
          </Action>
        </div>
        {validWait && <p className="facility-meta">预计结束 {dateText(state.worldHour + waitHours, true)}</p>}
        <DeadlineWarning quests={waitConflicts} />
      </article>
      {aidAvailable && (
        <article className="facility-card">
          <div className="facility-card-head"><h3>溪桥赠援</h3><span className="facility-badge">限领一次</span></div>
          <p className="facility-copy">村里为缺少路费与药品的旅人留了 10 G 和一瓶治疗药。</p>
          <div className="facility-actions"><Action tone="primary" onClick={() => send({ type: 'AID' })}>领取援助</Action></div>
        </article>
      )}
    </div>
  );
}

function Market({ state, send, illicit = false }: Pick<PanelProps, 'state' | 'send'> & { illicit?: boolean }) {
  const [mode, setMode] = useState<'buy' | 'sell'>('buy');
  const [query, setQuery] = useState('');
  const nodeId = state.location.nodeId;
  const stall = illicit ? 'blackmarket' : nodeId;
  const stock = Object.keys(state.marketState[stall] ?? {}).flatMap(id => {
    const item = ITEMS[id];
    return item && item.type !== 'quest' && item.sellable !== false &&
      (!item.rarity || state.settings.expandedArsenal !== false) ? [item] : [];
  });
  const sellable = bagEntries(state).filter(({ item }) => item.type !== 'quest' && item.sellable !== false && item.price > 0);
  const equipped = [...new Set(party(state).flatMap(actor => Object.values(actor.equipment)
    .filter(id => id && !state.inventory[id])
    .map(id => ITEMS[id].name)))];
  const items = mode === 'buy'
    ? stock.map(item => ({ item, count: itemStock(state, item.id, stall) }))
    : sellable;
  const shown = items.filter(({ item }) => item.name.includes(query.trim()));
  return (
    <div className="facility-stack">
      <div className="facility-items-head">
        <Tabs label="货品交易" options={[{ id: 'buy', label: '买入' }, { id: 'sell', label: '卖出' }]} selected={mode} select={next => {
          if (next !== mode) setQuery('');
          setMode(next);
        }} />
        <span className="facility-meta">持有 <strong className="facility-gold">{state.gold} G</strong> · 背包 {bagLoad(state)} / {BALANCE.economy.capacity}</span>
      </div>
      {items.length > 0 && (
        <label className="facility-meta facility-market-search">
          {mode === 'buy' ? '搜索本地货品' : '搜索可卖物品'}
          <input className="facility-select" type="search" value={query} onChange={event => setQuery(event.target.value)} />
        </label>
      )}
      {shown.length > 0 && (
        <div className="facility-card facility-item-list">
          {shown.map(({ item, count }) => {
            const price = itemPrice(state, item.id, mode, nodeId, illicit ? 'blackmarket' : undefined);
            const held = state.inventory[item.id] ?? 0;
            const reachedLimit = item.stackLimit !== undefined && held >= item.stackLimit;
            const reason = mode !== 'buy' ? undefined : count < 1 ? '已售罄' : state.gold < price ? '资金不足' :
              item.unique && state.relics?.[item.id] ? '此遗物已有归属' :
              reachedLimit ? '已达携带上限' : !hasBagSpace(state) ? '背包已满' : undefined;
            const category = itemCategory(item);
            const required = requirementsText(item.requirements);
            const bestPort = !illicit && (item.type === 'trade' || item.type === 'material') && mode === 'buy'
              ? Object.values(NODES).filter(node => node.kind === 'town' && node.id !== nodeId && node.facilities.includes('shop'))
                .map(node => ({ name: node.name, price: itemPrice(state, item.id, 'sell', node.id) }))
                .sort((a, b) => b.price - a.price)[0] : undefined;
            return (
              <div key={item.id} className="facility-item-row">
                <div className="facility-info">
                  <strong>{item.name}</strong>
                  <span className="facility-meta">{mode === 'buy' ? `库存 ${count} · 已有 ${held}` : `持有 ${count}`}{category ? ` · ${category}` : ''}</span>
                  {bestPort && <span className="facility-meta">异地参考收购 · {bestPort.name} {bestPort.price} G</span>}
                </div>
                <div className="facility-info">
                  <span className="facility-copy facility-muted">{itemEffects(item)}</span>
                  {required && <span className="facility-meta">装备要求 {required}</span>}
                </div>
                <Action
                  tone={mode === 'buy' ? 'primary' : 'quiet'}
                  reason={reason}
                  onClick={() => send({ type: mode === 'buy' ? 'BUY_ITEM' : 'SELL_ITEM', itemId: item.id, market: illicit ? 'blackmarket' : undefined })}
                >
                  {mode === 'buy' ? '购买' : '卖出'} · {price} G
                </Action>
              </div>
            );
          })}
        </div>
      )}
      {items.length === 0 && <Empty>{mode === 'buy' ? '目前没有可买的货品。' : '背包中没有可出售的物品。'}</Empty>}
      {items.length > 0 && shown.length === 0 && <Empty>{mode === 'buy' ? '本店没有符合搜索的货品。' : '背包里没有符合搜索的可卖物品。'}</Empty>}
      {mode === 'sell' && equipped.length > 0 && (
        <p className="facility-meta">需在队伍界面卸下 {equipped.join('、')} 才能出售。</p>
      )}
    </div>
  );
}

function SkillLessons({ state, send, onLocate, actor, kind }: Pick<PanelProps, 'state' | 'send' | 'onLocate'> & {
  actor: Actor;
  kind: SkillDef['kind'];
}) {
  if (kind === 'physical' && state.settings.expandedArsenal === false) return null;
  const lessons = teachableSkills(state).filter(skill => skill.kind === kind);
  const localIds = new Set(lessons.map(skill => skill.id));
  const facility = kind === 'spell' ? 'temple' : 'training';
  const otherSchools = Object.values(NODES).flatMap(node => {
    if (node.id === state.location.nodeId || !node.facilities.includes(facility)) return [];
    const remote = { ...state, location: { kind: 'town' as const, nodeId: node.id } };
    const names = teachableSkills(remote).filter(skill => skill.kind === kind && !localIds.has(skill.id)).map(skill => skill.name);
    return names.length ? [{ node, names }] : [];
  });
  return <section className="facility-training-section" id={`${kind}-lessons`} tabIndex={-1}>
    <div className="facility-items-head">
      <h3 className="facility-section-title">{kind === 'spell' ? '神殿授法' : '武技传授'}</h3>
      {lessons.length > 0 && <span className="facility-meta">本地教授 {lessons.length} 项</span>}
    </div>
    {otherSchools.length > 0 && <details className="facility-card facility-card-compact facility-school-guide">
      <summary className="facility-meta">其他城镇的课程</summary>
      <ul>
        {otherSchools.map(({ node, names }) => <li key={node.id}>
          <button className="text-button" type="button" onClick={() => onLocate(node.id)}>定位{node.name} <ArrowUpRight size={12} aria-hidden="true" /></button>
          <p className="facility-meta">{names.join('、')}</p>
        </li>)}
      </ul>
    </details>}
    {lessons.length === 0 && <Empty>本地目前没有开课。</Empty>}
    <div className="facility-grid">
      {lessons.map(skill => {
        const known = (skill.kind === 'spell' ? actor.spells : actor.skills)?.includes(skill.id);
        const requirement = requirementsText(skill.requiredStats);
        const equipmentTags = skill.requiredTags?.map(tag => GEAR_TAGS[tag] ?? tag).join('、');
        const reason = skillLearningError(state, actor, skill);
        return <article className="facility-card facility-catalog-card" key={skill.id}>
          <div className="facility-card-head">
            <h4>{skill.name}</h4>
            <span className="facility-badge">{known ? '已习得' : `${skill.resourceCost} ${skill.resourceType.toUpperCase()}`}</span>
          </div>
          <p className="facility-copy">{skill.description}</p>
          {requirement && <p className="facility-meta">学习要求 {requirement}</p>}
          {equipmentTags && <p className="facility-meta">施展需要 {equipmentTags}</p>}
          {skill.cooldown > 0 && <p className="facility-meta">冷却 {skill.cooldown} 次行动</p>}
          {!known && <div className="facility-actions">
            <Action tone="primary" reason={reason} onClick={() => send({ type: 'LEARN_SKILL', skillId: skill.id, actorId: actor.id })}>
              学习 · {skill.learnCost} G
            </Action>
          </div>}
        </article>;
      })}
    </div>
  </section>;
}

function Training({ state, send, confirm, onLocate }: PanelProps) {
  const [member, setMember] = useState(state.player.id);
  const [mode, setMode] = useState<'ordinary' | 'specialist'>('ordinary');
  const residents = party(state);
  const hero = residents.find(actor => actor.id === member) ?? state.player;
  const hasSpecialist = NODES[state.location.nodeId].highTraining;
  const specialist = Boolean(hasSpecialist && mode === 'specialist');
  const { cap: ordinaryCap, specialistCap } = BALANCE.training;
  const specialistTowns = Object.values(NODES).filter(node => node.highTraining).map(node => node.name).join('、');
  const courses = STATS.map(stat => ({ stat, quote: trainQuote(hero, stat, specialist) }));
  const trapCourse = trapTrainingQuote(state, hero);
  const conflicts = deadlineConflicts(state, specialist ? BALANCE.time.specialistTrain : BALANCE.time.train);
  return (
    <>
      <div className="facility-items-head">
        <Tabs label="训练队员" options={residents.map(actor => ({ id: actor.id, label: actor.name }))} selected={hero.id} select={setMember} />
        {state.settings.expandedArsenal !== false && <a className="text-button facility-lesson-jump" href="#physical-lessons">查看武技传授 <ArrowDown size={14} aria-hidden="true" /></a>}
      </div>
      {hasSpecialist && <Tabs label="训练课程" options={[{ id: 'ordinary', label: '普通训练' }, { id: 'specialist', label: '专业训练' }]} selected={specialist ? 'specialist' : 'ordinary'} select={setMode} />}
      <Notice>{specialist
        ? `单项属性达到 ${ordinaryCap} 后可接受专业训练。每次提升 1 点，最高 ${specialistCap}。`
        : `普通训练每次提升 1 点，单项属性最高练到 ${ordinaryCap}。专业训练可从 ${ordinaryCap} 练到 ${specialistCap}。${hasSpecialist ? '达到上限后可切换课程。' : `${specialistTowns}提供专业训练。`}`}
      </Notice>
      <p className="facility-meta">
        <strong>{hero.name}</strong>
        <span>可用潜能 {hero.potential}</span>
        <span>余额 {state.gold} G</span>
      </p>
      {courses.some(({ quote }) => !quote.reason) && <DeadlineWarning quests={conflicts} />}
      <div className="facility-grid">
        {courses.map(({ stat, quote }) => {
          const value = hero.stats[stat];
          const reason = quote.reason ?? (hero.potential < quote.potential ? '潜能不足' : state.gold < quote.gold ? '资金不足' : undefined);
          return (
            <article className="facility-card" key={stat}>
              <div className="facility-card-head">
                <h3>{STAT_NAMES[stat]}</h3>
                <span className="facility-badge">当前 {value}</span>
              </div>
              {!quote.reason && <>
                <p className="facility-meta">{quote.gold} G · {quote.potential} 潜能 · {duration(quote.hours)}</p>
                <p className="facility-meta">预计完成 {dateText(state.worldHour + quote.hours, true)}</p>
              </>}
              <div className="facility-actions">
                <Action
                  tone="primary"
                  reason={reason}
                  onClick={() => confirm({
                    title: `${specialist ? '专业训练' : '普通训练'} · ${STAT_NAMES[stat]}`,
                    text: `使用 ${quote.gold} G 与 ${quote.potential} 潜能，花 ${duration(quote.hours)} 将${STAT_NAMES[stat]}从 ${value} 提升至 ${value + 1}。`,
                    warning: deadlineDescription(conflicts),
                    label: '确认训练',
                    run: () => send({ type: 'TRAIN_STAT', stat, actorId: hero.id, specialist }),
                  })}
                >
                  {specialist && !quote.reason ? `提升 ${STAT_NAMES[stat]} ${value} → ${value + 1}` : `提升 ${STAT_NAMES[stat]} +1`}
                </Action>
              </div>
            </article>
          );
        })}
      </div>
      <article className="facility-card">
        <div className="facility-card-head">
          <h3>机关拆解</h3>
          {hero.trapTraining && <span className="facility-badge">已习得</span>}
        </div>
        <p className="facility-copy">提高解除地牢陷阱的成功率。遇到陷阱时由队伍里最擅长的人尝试拆解。</p>
        {!hero.trapTraining && <div className="facility-actions">
          <Action tone="primary" reason={trapCourse.reason} onClick={() => confirm({
            title: '学习机关拆解',
            text: `使用 ${trapCourse.gold} G 和 ${trapCourse.potential} 潜能，学习 ${duration(trapCourse.hours)}。`,
            warning: deadlineDescription(deadlineConflicts(state, trapCourse.hours)),
            label: '确认学习',
            run: () => send({ type: 'LEARN_TRAP_DISARM', actorId: hero.id }),
          })}>学习 · {trapCourse.gold} G · {trapCourse.potential} 潜能</Action>
        </div>}
      </article>
      <SkillLessons state={state} send={send} onLocate={onLocate} actor={hero} kind="physical" />
    </>
  );
}

function Info({ state, send, onLocate }: PanelProps) {
  const rumor = [...state.history].reverse().find(event => event.type === 'LifeRumor');
  const active = Object.values(state.quests).filter(activeQuest);
  return (
    <div className="facility-stack">
      <h3 className="facility-section-title">委托线索</h3>
      {active.length === 0 && <Empty>接取委托后，可向这里的情报人打听目标。</Empty>}
      {active.map(quest => (
        <article className="facility-card" key={quest.id}>
          <div className="facility-card-head"><h4>{quest.title}</h4><span className="facility-badge">{quest.intel ? '已获取线索' : '可打听'}</span></div>
          {quest.intel && (
            <p className="facility-copy">
              {NODES[quest.targetNodeId].name}
              {quest.targetFloor !== undefined && `，地下 ${quest.targetFloor} 层`}
              {quest.targetNpcId && state.npcs[quest.targetNpcId] && `，寻找${state.npcs[quest.targetNpcId].name}`}
            </p>
          )}
          <div className="facility-actions">
            {quest.intel ? (
              <Action tone="quiet" onClick={() => onLocate(quest.targetNodeId)}>定位线索 <ArrowUpRight size={12} aria-hidden="true" /></Action>
            ) : (
              <Action
                tone="primary"
                reason={state.gold < BALANCE.quests.intelGold ? '资金不足' : undefined}
                onClick={() => send({ type: 'QUERY_INTEL', questId: quest.id })}
              >
                打听线索 · {BALANCE.quests.intelGold} G
              </Action>
            )}
          </div>
        </article>
      ))}
      <article className="facility-card">
        <div className="facility-card-head"><h3>人生传闻</h3><span className="facility-badge">8 G</span></div>
        <p className="facility-copy">情报人会根据你已走过的旅途，指出一条仍可追寻的线索。</p>
        <div className="facility-actions"><Action tone="primary" reason={!getLifeRumor(state) ? '暂无新传闻' : state.gold < 8 ? '资金不足' : undefined} onClick={() => send({ type: 'LIFE_RUMOR' })}>打听人生传闻</Action></div>
        {rumor && <p className="facility-meta">{rumor.text}</p>}
      </article>
    </div>
  );
}

function Temple({ state, send, onLocate }: PanelProps) {
  const [member, setMember] = useState(state.player.id);
  const members = party(state);
  const disciple = members.find(actor => actor.id === member) ?? state.player;
  const omen = [...state.history].reverse().find(event => event.type === 'Divination');
  return (
    <div className="facility-stack">
      {members.length > 1 && <Tabs label="习法队员" options={members.map(actor => ({ id: actor.id, label: actor.name }))} selected={disciple.id} select={setMember} />}
      <SkillLessons state={state} send={send} onLocate={onLocate} actor={disciple} kind="spell" />
      <Stories state={state} send={send} scope="temple" />
      <div className="facility-card">
        <div className="facility-card-head"><h3>寿数占卜</h3></div>
        <p className="facility-copy">向神殿打听旅途还剩多久。</p>
        <Action tone="quiet" reason={state.gold < LIFE_RULES.divinationGold ? '资金不足' : undefined} onClick={() => send({ type: 'DIVINE' })}>请灵占卜 · {LIFE_RULES.divinationGold} G</Action>
        {omen && <p className="facility-meta">{omen.text}</p>}
      </div>
    </div>
  );
}

function Square(props: PanelProps) {
  const { state, send, confirm } = props;
  const node = NODES[state.location.nodeId];
  const region = node.region;
  const wanted = state.wanted[region];
  const fines = fineCost(state, region);
  const cooldown = crimeCooldown(state);
  const local = [...localNPCs(state), ...state.partyIds.map(id => state.npcs[id]).filter(npc => npc.alive)];
  const receiving = Object.values(state.quests).filter(quest => quest.status === 'accepted' &&
    (quest.templateId === 'purchase' ? quest.originNodeId === node.id :
      quest.targetNodeId === node.id && (quest.templateId === 'delivery' || quest.templateId === 'contraband' || Boolean(questObjectiveAction(state, quest)))));
  return (
    <div className="facility-stack">
      <div className="facility-grid">
        <article className="facility-card">
          <div className="facility-card-head"><h3>{REGION_NAME[region]}治安</h3><span className="facility-badge" data-danger={wanted >= 20}>通缉 {wanted}</span></div>
          <p className="facility-meta">地区声望 {state.regionalReputation[region]} · 善恶 {state.alignment} · 黑市关系 {state.underworldReputation}</p>
          {fines > 0 ? (
            <div className="facility-actions">
              <Action tone="primary" reason={state.gold < fines ? '资金不足' : undefined} onClick={() => send({ type: 'PAY_FINE' })}>缴清罚款及债务 · {fines} G</Action>
            </div>
          ) : <p className="facility-meta">当地无未清罚款或违约债。</p>}
        </article>
        {canHelpStranger(state) && <article className="facility-card">
          <div className="facility-card-head"><h3>受伤的旅人</h3><span className="facility-badge">善恶 +5 · 声望 +3</span></div>
          <p className="facility-copy">一位远道而来的行旅人需要暂住处和药品。</p>
          <Action tone="primary" reason={state.gold < 10 ? '资金不足' : undefined} onClick={() => confirm({
            title: '救助旅人', text: '支付 10 G 并花 4 小时安置旅人。',
            warning: deadlineDescription(deadlineConflicts(state, 4)), label: '确认救助', run: () => send({ type: 'HELP_STRANGER' }),
          })}>提供救助 · 10 G</Action>
        </article>}
        <article className="facility-card">
          <div className="facility-card-head"><h3>不法提议</h3><span className="facility-badge" data-danger>有风险</span></div>
          <p className="facility-copy">有人在僻静处许诺一笔小钱。接受提议会降低善恶值，并可能被卫兵发现。</p>
          <div className="facility-actions">
            <Action
              tone="danger"
              reason={cooldown > 0 ? `此地还需等待 ${duration(cooldown)}` : undefined}
              onClick={() => confirm({
                title: '接受不法提议',
                text: '善恶 −6，成功时获得 10 G。被发现的概率为 50%。',
                warning: '若被发现，当地通缉 +25，地区声望 −8。',
                label: '确认接受',
                run: () => send({ type: 'ABSTRACT_CRIME' }),
              })}
            >
              接受提议
            </Action>
          </div>
        </article>
      </div>
      {receiving.length > 0 && (
        <>
          <h3 className="facility-section-title">待交接物品</h3>
          {receiving.map(quest => <QuestCard key={quest.id} {...props} quest={quest} />)}
        </>
      )}
      <h3 className="facility-section-title">广场上的人</h3>
      {local.length > 0 ? (
        <div className="facility-grid">{local.map(npc => <Persona key={npc.id} state={state} send={send} npc={npc} allowGift />)}</div>
      ) : <Empty>目前没有居民停留在广场上。</Empty>}
    </div>
  );
}

function BlackMarket(props: PanelProps) {
  const { state } = props;
  const [section, setSection] = useState<'board' | 'market'>('board');
  if (!canUseBlackMarket(state)) return <Notice danger>善恶 ≤ −25 或黑市关系 ≥ 20 时，寒石堡的黑市才会接待你。</Notice>;
  const offers = offeredQuests(state, state.location.nodeId, true);
  const open = Object.values(state.quests).filter(quest => quest.illegal && activeQuest(quest) && quest.originNodeId === state.location.nodeId);
  return (
    <>
      <Tabs label="黑市服务" options={[{ id: 'board', label: '秘密委托', count: offers.length }, { id: 'market', label: '货品' }]} selected={section} select={setSection} />
      {section === 'board' ? (
        <div className="facility-stack">
          {[...open, ...offers].map(quest => <QuestCard key={quest.id} {...props} quest={quest} board />)}
          {open.length + offers.length === 0 && <Empty>目前没有秘密委托。</Empty>}
        </div>
      ) : <Market state={state} send={props.send} illicit />}
    </>
  );
}

function Journal(props: PanelProps) {
  const { state } = props;
  const [section, setSection] = useState<'active' | 'archive' | 'history' | 'life'>('active');
  const quests = Object.values(state.quests);
  const active = quests.filter(activeQuest).sort((a, b) => (a.deadlineHour ?? Infinity) - (b.deadlineHour ?? Infinity));
  const archive = quests.filter(quest => !activeQuest(quest) && quest.acceptedHour !== undefined)
    .sort((a, b) => (b.acceptedHour ?? 0) - (a.acceptedHour ?? 0));
  const history = state.history.slice(-30).reverse();
  return (
    <>
      <Tabs label="日志内容" options={[
        { id: 'active', label: '进行中', count: active.length },
        { id: 'archive', label: '委托旧档', count: archive.length },
        { id: 'history', label: '旅途记录' },
        { id: 'life', label: '人生线索' },
      ]} selected={section} select={setSection} />
      {section === 'life' && <StoryJournal state={state} onLocate={props.onLocate} />}
      {section === 'active' && (
        <div className="facility-stack">
          {active.length === 0 && <Empty>尚无进行中的委托。可以到城镇酒馆查看委托公告。</Empty>}
          {active.map(quest => <QuestCard key={quest.id} {...props} quest={quest} journal />)}
        </div>
      )}
      {section === 'archive' && (
        <div className="facility-stack">
          {archive.length === 0 && <Empty>还没有结算过的委托。</Empty>}
          {archive.map(quest => <QuestCard key={quest.id} {...props} quest={quest} journal />)}
        </div>
      )}
      {section === 'history' && (
        <div className="facility-stack">
          {history.length === 0 && <Empty>旅途才刚刚开始。</Empty>}
          {history.map(event => (
            <article className="facility-card facility-card-compact" key={event.id}>
              <p className="facility-copy">{event.text}</p>
              <p className="facility-meta">{NODES[event.locationId]?.name} · {dateText(event.hour, true)}</p>
            </article>
          ))}
        </div>
      )}
    </>
  );
}

function ActorSheet({ actor, state, send, temporary }: Pick<PanelProps, 'state' | 'send'> & { actor: Actor; temporary: boolean }) {
  const attributes = derived(actor);
  const arsenal = state.settings.expandedArsenal !== false;
  const busy = state.combat || travelBusy(state) || state.guard || state.ending ? '当前不能调整装备' : undefined;
  const mainHand = ITEMS[actor.equipment.mainHand ?? ''];
  const resistance = resistanceText(attributes.resistances);
  const learned = [
    { label: '武技', ids: actor.skills ?? [] },
    { label: '法术', ids: actor.spells },
  ].map(group => ({ label: group.label, abilities: group.ids.flatMap(id => SKILLS[id] ? [SKILLS[id]] : []) }));
  return (
    <div className="facility-stack">
      <article className="facility-card">
        <div className="facility-card-head">
          <h3 className="facility-hero-name">{actor.name}</h3>
          <span className="facility-badge">{temporary ? '临时同行' : ORIGINS[actor.origin].name}</span>
        </div>
        <div className="facility-bars">
          <ProgressBar label="HP" value={actor.hp} max={attributes.maxHP} />
          <ProgressBar label="MP" value={actor.mp} max={attributes.maxMP} mana />
          {arsenal && <ProgressBar label="SP" value={actor.sp ?? attributes.maxSP} max={attributes.maxSP} stamina />}
        </div>
        <dl className="facility-stats">
          {STATS.map(stat => <div key={stat}><dt>{STAT_NAMES[stat]}</dt><dd>{actor.stats[stat]}</dd></div>)}
          <div><dt>攻击</dt><dd>{attributes.attack}</dd></div>
          <div><dt>防御</dt><dd>{attributes.defense}</dd></div>
          <div><dt>法强</dt><dd>{attributes.magicAttack}</dd></div>
          <div><dt>法防</dt><dd>{attributes.magicDefense}</dd></div>
          {arsenal && <div><dt>格挡率</dt><dd>{Math.round(attributes.block * 100)}%</dd></div>}
        </dl>
        {resistance && <p className="facility-meta">{resistance}</p>}
        <p className="facility-meta">
          <span>疲劳 {actor.fatigue} / 100</span>
          <span>经验 {actor.lifetimeXP}</span>
          <span>可用潜能 {actor.potential}</span>
          {state.npcs[actor.id] && <span>好感 {state.npcs[actor.id].affinity}</span>}
        </p>
        {temporary && <p className="facility-meta">委托期间随队行动。请留意此人的生命值。</p>}
        {actor.id !== state.player.id && !temporary && <label className="battle-setting">
          <input type="checkbox" checked={state.settings.autoBattleIds.includes(actor.id)} disabled={Boolean(busy)}
            onChange={event => send({ type: 'SET_AUTO_BATTLE', npcId: actor.id, enabled: event.target.checked })} />
          <span>战斗时自动行动</span>
        </label>}
      </article>
      <div className="facility-grid facility-loadout">
        <article className="facility-card">
          <h3 className="facility-section-title">装备</h3>
          {SLOTS.map(slot => {
            const item = ITEMS[actor.equipment[slot] ?? ''];
            const reserved = slot === 'offHand' && mainHand?.twoHanded;
            const itemSource = item ? NODES[state.relics?.[item.id]?.sourceNodeId ?? '']?.name : undefined;
            return (
              <div className="facility-gear-slot" key={slot}>
                <div className="facility-info">
                  <span className="facility-meta">
                    {SLOT_NAMES[slot]} <strong>{item?.name ?? (reserved ? `${mainHand.name}占用` : '空')}</strong>
                  </span>
                  {item && <span className="facility-meta">{itemEffects(item)}</span>}
                  {itemSource && <span className="facility-meta">遗物来源 {itemSource}</span>}
                </div>
                {item && !temporary && <Action tone="quiet" reason={busy ?? unequipError(state, actor, slot)}
                  onClick={() => send({ type: 'UNEQUIP_ITEM', slot, actorId: actor.id })}>卸下</Action>}
              </div>
            );
          })}
        </article>
        <article className="facility-card">
          <h3 className="facility-section-title">已习能力</h3>
          {actor.trapTraining && <p className="facility-meta"><strong>机关拆解</strong> · 提高陷阱解除成功率</p>}
          {!actor.trapTraining && !learned.some(group => group.abilities.length > 0) && <p className="facility-meta">尚未习得技能。</p>}
          {learned.filter(group => group.abilities.length > 0).map(group => <div className="facility-info" key={group.label}>
            <h4 className="facility-meta facility-proficiency">{group.label}</h4>
            {group.abilities.map(skill => (
              <p className="facility-key-value facility-meta" key={skill.id}>
                <strong>{skill.name}</strong>
                <span>{skill.resourceCost} {skill.resourceType.toUpperCase()}{skill.cooldown ? ` · 冷却 ${skill.cooldown}` : ''}</span>
              </p>
            ))}
          </div>)}
        </article>
      </div>
    </div>
  );
}

function Party({ state, send }: PanelProps) {
  const guests = questGuests(state);
  const guestIds = new Set(guests.map(guest => guest.id));
  const members = [...party(state), ...guests];
  const [chosen, setChosen] = useState(state.player.id);
  const actor = members.find(member => member.id === chosen) ?? state.player;
  const temporary = guestIds.has(actor.id);
  const items = bagEntries(state);
  const bound = Object.values(state.questItems);
  const busy = state.combat || travelBusy(state) || state.guard || state.ending ? '当前不能使用背包物品' : undefined;
  return (
    <>
      <Tabs label="队伍成员" options={members.map(member => ({ id: member.id, label: guestIds.has(member.id) ? `${member.name} · 临时` : member.name }))} selected={actor.id} select={setChosen} />
      <ActorSheet actor={actor} state={state} send={send} temporary={temporary} />
      <h3 className="facility-section-title">队伍背包 · {bagLoad(state)} / {BALANCE.economy.capacity}</h3>
      {items.length > 0 ? (
        <div className="facility-card facility-item-list">
          {items.map(({ item, count }) => {
            const slot = itemSlot(item);
            const use = item.type === 'consumable';
            const category = itemCategory(item);
            const requirements = requirementsText(item.requirements);
            const occupiedOffHand = item.twoHanded ? ITEMS[actor.equipment.offHand ?? ''] : undefined;
            const itemSource = NODES[state.relics?.[item.id]?.sourceNodeId ?? '']?.name;
            const itemLocked = state.settings.expandedArsenal === false && item.rarity ? '请先启用扩展战斗' : undefined;
            return (
              <div className="facility-item-row" key={item.id}>
                <div className="facility-info">
                  <strong>{item.name} <span className="facility-count">×{count}</span></strong>
                  {category && <span className="facility-meta">{category}</span>}
                  {itemSource && <span className="facility-meta">来源 {itemSource}</span>}
                </div>
                <div className="facility-info">
                  <span className="facility-copy facility-muted">{itemEffects(item)}</span>
                  {requirements && <span className="facility-meta">需要 {requirements}</span>}
                  {occupiedOffHand && <span className="facility-meta">装备后会卸下{occupiedOffHand.name}</span>}
                </div>
                {slot && !temporary && <Action tone="quiet" reason={busy ?? equipmentError(state, actor, item)}
                  onClick={() => send({ type: 'EQUIP_ITEM', itemId: item.id, actorId: actor.id })}>装备</Action>}
                {use && (
                  <Action tone="quiet" reason={busy ?? itemLocked ?? fieldItemError(actor, item)}
                    onClick={() => send({ type: 'USE_ITEM', itemId: item.id, actorId: actor.id })}>使用</Action>
                )}
              </div>
            );
          })}
        </div>
      ) : <Empty>背包里没有普通物品。</Empty>}
      {bound.length > 0 && (
        <article className="facility-card">
          <h3 className="facility-section-title">委托物品</h3>
          {bound.map(entry => (
            <p className="facility-key-value facility-meta" key={entry.questId}>
              <strong>{ITEMS[entry.itemId]?.name} ×{entry.count}</strong>
              <span>{state.quests[entry.questId]?.title}</span>
            </p>
          ))}
        </article>
      )}
    </>
  );
}

const ROOMS: Record<FacilityName, (props: PanelProps) => ReactNode> = {
  tavern: Tavern,
  inn: Inn,
  shop: Market,
  training: Training,
  info: Info,
  square: Square,
  blackmarket: BlackMarket,
  housing: Housing,
  temple: Temple,
  journal: Journal,
  party: Party,
};

export function Facilities({ screen, ...props }: FacilitiesProps) {
  const [prompt, setPrompt] = useState<Confirmation | null>(null);
  const Room = ROOMS[screen];
  return (
    <section className="facility-panel" aria-label={FACILITY_NAMES[screen]}>
      <Room {...props} confirm={setPrompt} />
      {prompt && <ConfirmDialog prompt={prompt} close={() => setPrompt(null)} />}
    </section>
  );
}
