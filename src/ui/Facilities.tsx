import { Traits } from './Traits';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUpRight, MapPin } from 'lucide-react';
import { worldNode, worldNodes } from '../world/access'
import type { Actor, Dispatch, Facility, GameState, ID, NPC, PropertyAsset, Quest, SkillDef, Slot, Stat } from '../core/types';
import { activeQuest, potentialReward, dateText, deadlineConflicts, derived, durationText as duration, itemStock, npcIsLocal, party, REGION_NAME, restCost, STAT_NAME as STAT_NAMES, STATS, trapTrainingQuote } from '../core/shared';
import { postwarDays } from '../content/commodity-market.json';
import eventTemplates from '../content/world-events.json';
import { activeWorldEvents } from '../systems/world-events';
import { involves, warDay } from '../systems/warfare-rules';
import { dynamicMarkets, equilibriumStock, isCommodity, localQuote, marketTraders, regionalPriceIndex, supplyStatus } from '../core/economy';
import { EQUIPMENT_SLOTS as SLOT_NAMES, equipmentError, fieldItemError, itemSlot, unequipError } from '../core/equipment';
import { canHelpStranger } from '../core/game';
import { personalBagLoad, personalGold, personalInventory, personalItemError, propertyTransferQuote } from '../core/party-property';
import { questGuests } from '../core/quest-guests';
import { skillLearningQuote, teachableSkills, type SkillLearningQuote } from '../core/skill-learning';
import { preferredTrainingStat, trainingPlan } from '../core/training';
import { BALANCE, ITEMS, ORIGINS, SKILLS } from '../content/catalog';
import { canUseBlackMarket, crimeCooldown, fineCost, wantedAt } from '../systems/law';
import { actorIdentity, countryAt } from '../systems/politics';
import { actorAge, LIFE_RULES } from '../systems/life';
import { isSearchableItem } from '../systems/item-intelligence';
import { fallenCompanionEstates } from '../systems/party-estates';
import { rewardParticipants } from '../systems/party-rewards';
import { recruitmentCost } from '../systems/recruitment';
import { canDeliverQuest, offeredQuests, questDestination, questDurationHours, questObjectiveAction, questReservesNpc, questTypeLabel } from '../systems/quests';
import { getLifeRumor } from '../systems/stories';
import { Housing } from './Housing';
import { TownFines } from './TownFines';
import { CurrentName } from './NpcName';
import { BountyClaims, NpcActions, QuestText } from './NpcInteractions';
import { stealthTrainingQuote } from '../systems/stealth';
import { Intelligence, type Locate } from './Intelligence';
import { Stories, StoryJournal } from './Stories';
import { equipmentOffer, itemCategory, itemEffects, PartyTraderPicker, requirementsText, resistanceText } from './TradeWidgets';
import { TradeAction } from './PrivateTrade';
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

export interface Confirmation {
  title: ReactNode;
  text: string;
  details?: string[];
  warning?: string;
  label: string;
  run: () => void;
}

export function ConfirmDialog({ prompt, close }: { prompt: Confirmation; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
  }, []);

  return (
    <dialog ref={dialog} className="facility-confirm" onCancel={close} aria-labelledby="facility-confirm-title">
      <h3 id="facility-confirm-title">{prompt.title}</h3>
      <p>{prompt.text}</p>
      {prompt.details && prompt.details.length > 0 && <ul className="facility-confirm-list">{prompt.details.map(detail => <li key={detail}>{detail}</li>)}</ul>}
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
  label: ReactNode;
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
  onLocate: Locate;
  onLeave: () => void;
}

type PanelProps = Omit<FacilitiesProps, 'screen'> & { confirm: (prompt: Confirmation) => void };

const SLOTS = Object.keys(SLOT_NAMES) as Slot[];
const GEAR_TAGS: Record<string, string> = {
  axe: '斧', bow: '弓', dagger: '匕首', hammer: '战锤', shield: '盾牌', spear: '长枪', staff: '法杖', sword: '剑',
};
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

function bagEntries(state: GameState, ownerId = state.player.id) {
  return Object.entries(personalInventory(state, ownerId)).flatMap(([itemId, count]) =>
    count > 0 && ITEMS[itemId] ? [{ item: ITEMS[itemId], count }] : [],
  );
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
  const reportNode = worldNode(state, quest.originNodeId);
  const targetNode = worldNode(state, quest.targetNodeId);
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
  const blockedReport = !quest.illegal && wantedAt(state, reportNode.id) >= 80 ? '须先结清通缉' : undefined;
  const completed = quest.status === 'objectiveComplete';
  const handoffItem = quest.itemId ? ITEMS[quest.itemId]?.name : undefined;
  const riskText = quest.risk <= 1 ? '低危' : quest.risk === 2 ? '中危' : '高危';
  const urgent = isActive && remaining <= 48;
  const objective = questObjectiveAction(state, quest);
  const captureLoot = Object.entries(quest.captureLoot ?? {});

  return (
    <article className="facility-card">
      <div className="facility-card-head">
        <h3><QuestText state={state} quest={quest} text={quest.title} /></h3>
        <span className="facility-badge" data-danger={quest.illegal || urgent}>
          {quest.handoffReady ? '待交接' : journal || quest.status !== 'offered' ? STATUS_LABELS[quest.status] : questTypeLabel(quest.templateId)}
        </span>
      </div>
      <p className="facility-copy"><QuestText state={state} quest={quest} text={quest.description} /></p>
      <div className="facility-meta">
        <span><MapPin size={12} aria-hidden="true" /> {quest.handoffReady ? `交接地点 · ${worldNode(state, destination).name}` : completed ? reportNode.name : targetNode.name}</span>
        <span>{riskText}</span>
        {quest.chainStep && <span>连续委托 · 第 {quest.chainStep} 段</span>}
        <span className="facility-gold">{quest.rewardGold} G</span>
        <span>{potentialReward(state.player, quest.rewardXP)} 潜能</span>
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
          {quest.status === 'accepted' && targetNpc && <span>{quest.escorting && (quest.templateId === 'escort' || quest.templateId === 'rescue') ? '临时同行' : '委托对象'} <CurrentName state={state} actor={targetNpc} /></span>}
          {quest.status === 'accepted' && handoffItem && <span>{handoffItem} ×{quest.quantity}</span>}
        </div>
      )}
      {quest.status === 'offered' && (
        <p className="facility-meta">
          <span>接取后限时 {duration(questDurationHours(quest, state))}</span>
          {!quest.special && <span>公告保留至 {dateText(quest.offerExpiryHour, true)}</span>}
        </p>
      )}
      {completed && <p className="facility-meta">{here ? '在' : '返回'}{reportNode.name}{quest.illegal ? '黑市' : '酒馆'}报告领取报酬。</p>}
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
            {targetNpc ? <>交给<CurrentName state={state} actor={targetNpc} /></> : '交付物品'}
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
          ? <Action tone="primary" reason={rewardParticipants(state).some(actor => personalBagLoad(state, actor.id) < BALANCE.economy.capacity) ? undefined : '请先腾出一位队员的背包空间'} onClick={() => send({ type: 'CLAIM_CAPTURE_LOOT', questId: quest.id })}>领取缴获装备</Action>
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
  const road = state.travel?.meeting?.npcId === npc.id;
  const gifts = bagEntries(state).filter(({ item }) => item.type !== 'quest' && !item.unique && (!road || isSearchableItem(item.id)));
  const [choice, setChoice] = useState('');
  const current = gifts.find(({ item }) => item.id === choice) ?? gifts[0];
  const day = Math.floor(state.worldHour / 24);
  const reason = npc.lastGiftDay === day ? '今日已送过礼物' : !current ? '没有可赠送的物品' :
    road ? personalItemError(state, npc.id, current.item.id, 1, true) : undefined;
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
        {road ? `赠送物品 · ${duration(BALANCE.time.talk)}` : '赠送礼物'}
      </Action>
    </div>
  );
}

function ActorVitals({ actor, attributes, arsenal }: { actor: Actor; attributes: ReturnType<typeof derived>; arsenal: boolean }) {
  return <>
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
      <div><dt>暴击率</dt><dd>{+(attributes.critChance * 100).toFixed(1)}%</dd></div>
      <div><dt>行动值/秒</dt><dd>{attributes.atbPerSecond.toFixed(2)}</dd></div>
      {arsenal && <div><dt>格挡率</dt><dd>{Math.round(attributes.block * 100)}%</dd></div>}
    </dl>
  </>;
}

export function RecruitPreview({ npc, fee = recruitmentCost(npc), reason, inspectOnly = false }: {
  npc: NPC; fee?: number; reason?: string; inspectOnly?: boolean;
}) {
  const skillNames = (ids: string[]) => ids.flatMap(id => SKILLS[id] ? [SKILLS[id].name] : []).join('、') || '无';
  const equipment = SLOTS.flatMap(slot => {
    const id = npc.equipment[slot];
    return id ? [`${SLOT_NAMES[slot]}·${ITEMS[id].name}`] : [];
  });
  return <details className="npc-inspect">
    <summary>{inspectOnly ? '查看详情' : npc.status === 'travel' ? '查看详情与招募条件' : '查看属性与招募条件'}</summary>
    <div className="facility-stack">
      <Traits actor={npc} />
      <ActorVitals actor={npc} attributes={derived(npc)} arsenal />
      <p className="facility-meta">武技 · {skillNames(npc.skills ?? [])}</p>
      <p className="facility-meta">法术 · {skillNames(npc.spells)}</p>
      <p className="facility-meta">当前潜能 {npc.potential} · 潜行 {npc.stealthLevel ?? 0} 级{npc.trapTraining && ' · 机关拆解'}</p>
      <p className="facility-meta">装备 · {equipment.join('、') || '无'}</p>
      {!inspectOnly && <>
        <p className="facility-meta">招募费用 {fee} G · 好感达到 {BALANCE.party.recruitAffinity} 可免费邀请</p>
        <p className="facility-meta">招募费根据实力和身家而定。同行后，金币、装备和背包物品仍归本人。</p>
        <p className="facility-meta">队伍需有空位，且此人未被委托占用。{npc.personality.includes('正直') && '主角善恶须达到 −25。'}</p>
        {reason && <p className="facility-meta">暂不可招募 · {reason}</p>}
      </>}
    </div>
  </details>;
}

export function Persona({ npc, state, send, confirm, allowRecruit, allowGift, journey, readOnly }: Pick<PanelProps, 'state' | 'send' | 'confirm'> & {
  npc: NPC;
  allowRecruit?: boolean;
  allowGift?: boolean;
  journey?: ReactNode;
  readOnly?: boolean;
}) {
  const day = Math.floor(state.worldHour / 24);
  const inParty = npc.status === 'party';
  const showRecruit = allowRecruit && npc.recruitable && !inParty;
  const recruitPrice = showRecruit ? recruitmentCost(npc) : 0;
  const opposed = npc.personality.includes('正直') && state.alignment < -25;
  const recruitReason = opposed ? '拒绝与你同行' : questReservesNpc(state, npc.id) ? '等候委托交接' :
    state.partyIds.length >= BALANCE.party.maxActors - 1 ? '队伍已满' : state.gold < recruitPrice ? '资金不足' : undefined;
  const identity = actorIdentity(state, npc.id);
  const citizenship = identity && state.politics?.countries[identity.citizenshipId];
  const culture = identity && state.politics?.cultures[identity.cultureId];
  return (
    <article className="facility-card">
      <div className="facility-card-head">
        <h3><CurrentName state={state} actor={npc} /></h3>
        <span className="facility-badge">好感 {npc.affinity}</span>
      </div>
      <p className="facility-meta">性别 {npc.gender} · {npc.role} · {actorAge(state, npc)} 岁 · {npc.personality.join(' / ')}</p>
      {citizenship && culture && <p className="facility-meta">{culture.name} · {citizenship.name}公民</p>}
      {journey}
      {!journey && !showRecruit && !readOnly && <Traits actor={npc} />}
      {(journey || showRecruit) && <RecruitPreview npc={npc} fee={recruitPrice} reason={recruitReason} inspectOnly={!showRecruit} />}
      {!readOnly && <>
        {npc.lastTalkDay === day && <p className="facility-copy">「{npc.lastDialogue ?? npc.dialogue}」</p>}
        <div className="facility-actions">
          <Action
            tone="quiet"
            reason={npc.lastTalkDay === day ? '今日已交谈' : undefined}
            onClick={() => send({ type: 'TALK', npcId: npc.id })}
          >
            交谈 · {duration(BALANCE.time.talk)}
          </Action>
          {!inParty && <TradeAction state={state} send={send} partnerId={npc.id} />}
          {showRecruit && (
            <Action tone="primary" reason={recruitReason} onClick={() => send({ type: 'RECRUIT', npcId: npc.id })}>
              {recruitPrice ? `招募 · ${recruitPrice} G` : '邀请同行'}
            </Action>
          )}
          {allowRecruit && inParty && <Action tone="danger" onClick={() => send({ type: 'DISMISS', npcId: npc.id })}>解除同行</Action>}
        </div>
        {allowGift && <GiftChooser state={state} npc={npc} send={send} />}
        {!inParty && <NpcActions npc={npc} state={state} send={send} confirm={confirm} />}
      </>}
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
          <BountyClaims state={state} send={send} onLocate={props.onLocate} />
          {active.length > 0 && <h3 className="facility-section-title">已接委托</h3>}
          {active.map(quest => <QuestCard key={quest.id} {...props} quest={quest} board />)}
          {active.length > 0 && offered.length > 0 && <h3 className="facility-section-title">新委托</h3>}
          {offered.map(quest => <QuestCard key={quest.id} {...props} quest={quest} board />)}
          {active.length + offered.length === 0 && <Empty>目前没有本地委托。</Empty>}
        </div>
      )}
      {section === 'company' && (
        <div className="facility-stack">
          {locals.length > 0 && <div className="facility-grid">{locals.map(npc => <Persona confirm={props.confirm} key={npc.id} npc={npc} state={state} send={send} allowRecruit />)}</div>}
          {teammates.length > 0 && (
            <>
              <h3 className="facility-section-title">在队同伴</h3>
              <div className="facility-grid">{teammates.map(npc => <Persona confirm={props.confirm} key={npc.id} npc={npc} state={state} send={send} allowRecruit />)}</div>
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
              <p className="facility-meta">{worldNode(state, event.locationId)?.name} · {dateText(event.hour, true)}</p>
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
  const travelers = party(state);
  const share = cost / travelers.length;
  const short = travelers.filter(actor => personalGold(state, actor.id) < share);
  const here = worldNode(state, state.location.nodeId);
  const aidAvailable = here.id === 'home' && !state.eventFlags.homeAid && state.gold < 5 && !(state.inventory.potion > 0);
  return (
    <div className="facility-stack">
      <article className="facility-card">
        <div className="facility-card-head">
          <h3>住宿</h3>
          <span className="facility-gold">{share} G / 人</span>
        </div>
        <p className="facility-copy">休息 {duration(restHours)}，恢复全队的生命、灵力{state.settings.expandedArsenal !== false ? '和体力' : ''}，消除疲劳。</p>
        <p className="facility-meta">预计结束 {dateText(state.worldHour + restHours, true)}</p>
        <DeadlineWarning quests={restConflicts} />
        <div className="facility-actions">
          <Action
            tone="primary"
            reason={short.length > 0 ? `${short.map(actor => actor.name).join('、')}的住宿费不足` : undefined}
            onClick={() => confirm({
              title: '留宿一晚',
              text: `每人从自己的钱袋支付 ${share} G，休息至${dateText(state.worldHour + restHours, true)}。`,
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

function LocalMarketNews({ state }: { state: GameState }) {
  const id = state.location.nodeId;
  const country = countryAt(state, id);
  const wars = country ? state.warfare?.wars.filter(war => involves(war, country.id)) ?? [] : [];
  const notices = activeWorldEvents(state, id).flatMap(event => {
    const template = eventTemplates.find(entry => entry.id === event.templateId);
    return template?.market ? [template.text] : [];
  });
  if (wars.some(war => war.siege?.townId === id)) notices.unshift('城镇被围，进货受阻，军需物资吃紧。');
  else if (wars.some(war => war.phase !== 'ended')) notices.unshift('战事阻碍运输，军队加紧采购粮盐和矿料。');
  else if (wars.some(war => war.endedDay !== undefined && warDay(state) - war.endedDay < postwarDays)) {
    notices.unshift('战后商路恢复，商铺正加紧补货。');
  }
  return <div className="facility-info">
    {notices.length > 0 && <p className="facility-copy"><strong className="facility-gold">本地行情　</strong>{notices.join('')}</p>}
    <span className="facility-meta">商货价格随库存逐件调整。前往情报所可比较各地行情。</span>
  </div>;
}

function Market({ state, send, confirm, illicit = false }: Pick<PanelProps, 'state' | 'send' | 'confirm'> & { illicit?: boolean }) {
  const [mode, setMode] = useState<'buy' | 'sell'>('buy');
  const [query, setQuery] = useState('');
  const [traderId, setTraderId] = useState(state.player.id);
  const traders = marketTraders(state);
  const trader = traders.find(actor => actor.id === traderId) ?? traders[0];
  if (!trader) return <Empty>当前没有能交易的队员。</Empty>;
  const inventory = personalInventory(state, trader.id);
  const gold = personalGold(state, trader.id);
  const full = personalBagLoad(state, trader.id) >= BALANCE.economy.capacity;
  const nodeId = state.location.nodeId;
  const node = worldNode(state, nodeId);
  const tax = !illicit && countryAt(state, nodeId)?.lawProfile.tradeTax;
  const stall = illicit ? 'blackmarket' : nodeId;
  const stock = Object.keys(state.marketState[stall] ?? {}).flatMap(id => {
    const item = ITEMS[id];
    return item && item.type !== 'quest' && item.sellable !== false &&
      (!item.rarity || state.settings.expandedArsenal !== false) ? [item] : [];
  });
  const sellable = bagEntries(state, trader.id).filter(({ item }) => item.type !== 'quest' && item.sellable !== false && item.price > 0);
  const equipped = [...new Set(Object.values(trader.equipment)
    .filter(id => id && !inventory[id])
    .map(id => ITEMS[id].name))];
  const items = mode === 'buy'
    ? stock.map(item => ({ item, count: itemStock(state, item.id, stall) }))
    : sellable;
  const shown = items.filter(({ item }) => item.name.includes(query.trim()));
  return (
    <div className="facility-stack">
      <div className="facility-info">
        <div className="facility-card-head">
          <h3>交易队员</h3>
          <span className="facility-meta" aria-live="polite">
            {mode === 'buy' ? '由' : '卖出所得归'}<CurrentName state={state} actor={trader} />{mode === 'buy' ? '付款并收货' : ''}
          </span>
        </div>
        <PartyTraderPicker state={state} traders={traders} trader={trader} select={id => {
          if (mode === 'sell' && id !== trader.id) setQuery('');
          setTraderId(id);
        }} />
      </div>
      <div className="facility-items-head">
        <Tabs label="货品交易" options={[{ id: 'buy', label: '买入' }, { id: 'sell', label: '卖出' }]} selected={mode} select={next => {
          if (next !== mode) setQuery('');
          setMode(next);
        }} />
        {tax && <span className="facility-meta">报价已计入当地 {Math.round(tax * 100)}% 的贸易税。</span>}
      </div>
      {!illicit && dynamicMarkets(state) && <LocalMarketNews state={state} />}
      {items.length > 0 && (
        <label className="facility-meta facility-market-search">
          {mode === 'buy' ? '搜索本地货品' : '搜索可卖物品'}
          <input className="facility-select" type="search" value={query} onChange={event => setQuery(event.target.value)} />
        </label>
      )}
      {shown.length > 0 && (
        <div className="facility-card facility-item-list">
          {shown.map(({ item, count }) => {
            const quote = localQuote(state, item.id, nodeId, illicit ? 'blackmarket' : undefined, trader);
            const price = quote[mode];
            const held = inventory[item.id] ?? 0;
            const reachedLimit = item.stackLimit !== undefined && held >= item.stackLimit;
            const blocked = count < 1 ? '已售罄' : gold < price ? '资金不足' :
              item.unique && state.relics?.[item.id] ? '此遗物已有归属' : undefined;
            const reason = mode === 'buy' ? blocked ?? (reachedLimit ? '已达携带上限' : full ? '背包已满' : undefined) : undefined;
            const slot = mode === 'buy' && itemSlot(item);
            const trade = { actorId: trader.id, itemId: item.id, market: illicit ? 'blackmarket' as const : undefined };
            const category = itemCategory(item);
            const required = requirementsText(item.requirements);
            const commercial = !illicit && isCommodity(state, item.id);
            const units = itemStock(state, item.id, stall);
            const baseline = commercial && equilibriumStock(state, node, item.id);
            const specialty = commercial && regionalPriceIndex(state, node, item) < 1;
            const comparison = commercial && state.marketIntel?.find(entry => entry.itemId === item.id);
            const highestBid = comparison && comparison.towns.filter(row => row.nodeId !== nodeId).sort((a, b) => b.sell - a.sell)[0];
            return (
              <div key={item.id} className="facility-item-row">
                <div className="facility-info">
                  <strong>{item.name}{specialty && <span className="facility-count">地区特产</span>}</strong>
                  <span className="facility-meta">{mode === 'buy' ? `库存 ${count} · 已有 ${held}` : `持有 ${count}`}{category ? ` · ${category}` : ''}</span>
                  {baseline && <>
                    <span className="facility-meta">
                      <strong>{supplyStatus(units, baseline)}</strong>
                      {mode === 'sell' && `库存 ${units} · `}常备 {baseline}
                    </span>
                    <span className="facility-meta">买入价 {quote.buy} G · 卖出价 {quote.sell} G</span>
                  </>}
                  {comparison && highestBid && <span className="facility-meta">上次行情 · {worldNode(state, highestBid.nodeId).name} 收购 {highestBid.sell} G（{dateText(comparison.hour)}）</span>}
                </div>
                <div className="facility-info">
                  <span className="facility-copy facility-muted">{itemEffects(item)}</span>
                  {required && <span className="facility-meta">装备要求 {required}</span>}
                </div>
                <div className="market-choices" data-blocked={Boolean(blocked)}>
                  <Action tone={mode === 'buy' ? 'primary' : 'quiet'} reason={reason}
                    onClick={() => send({ type: mode === 'buy' ? 'BUY_ITEM' : 'SELL_ITEM', ...trade })}>
                    {mode === 'buy' ? '购买' : '卖出'} · {price} G
                  </Action>
                  {slot && (
                    <Action reason={blocked ?? equipmentError(state, trader, item, 'shop')} onClick={() => confirm({
                      title: '购买并装备',
                      text: `${trader.name}将花费 ${price} G 购买并装备${item.name}。个人金币 ${gold} G → ${gold - price} G。`,
                      details: equipmentOffer(trader, slot, item),
                      label: '确认购买并装备',
                      run: () => send({ type: 'BUY_AND_EQUIP', ...trade }),
                    })}>购买并装备</Action>
                  )}
                </div>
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

export function SkillLesson({ state, actor, skill, quote, confirm, run }: Pick<PanelProps, 'state' | 'confirm'> & {
  actor: Actor; skill: SkillDef; quote: SkillLearningQuote; run: () => void;
}) {
  const requirement = requirementsText(skill.requiredStats);
  const equipmentTags = skill.requiredTags?.map(tag => GEAR_TAGS[tag] ?? tag).join('、');
  const native = quote.universal ? '全部职业' : quote.nativeOrigins.map(id => ORIGINS[id].name).join('、');
  const mode = quote.isCrossClass ? '跨职业学习' : '本职业学习';
  const extra = (quote.learningMultiplier - 1) * 100;
  const learner = `${actor.name}（${ORIGINS[actor.origin].name}）`;
  const conflicts = deadlineConflicts(state, quote.hours);
  return <article className="facility-card facility-catalog-card" data-skill={skill.id}>
    <div className="facility-card-head">
      <h4>{skill.name}</h4>
      <span className="facility-badge">{quote.known ? '已经习得' : `${skill.resourceCost} ${skill.resourceType.toUpperCase()}`}</span>
    </div>
    <p className="facility-copy">{skill.description}</p>
    {requirement && <p className="facility-meta">学习要求 {requirement}</p>}
    {equipmentTags && <p className="facility-meta">施展需要 {equipmentTags}</p>}
    {skill.cooldown > 0 && <p className="facility-meta">冷却 {skill.cooldown} 次行动</p>}
    <p className="facility-meta">擅长职业 · {native}</p>
    {!quote.known && <>
      <div className="facility-lesson-quote">
        <p className="facility-meta">学习者 · {learner}</p>
        <p className="facility-meta facility-key-value"><strong>{mode}</strong><span>学习时间 {duration(quote.hours)}</span></p>
        {quote.isCrossClass && <p className="facility-meta">跨职业修正 · 潜能消耗 +{extra}% · 学习时间 +{extra}%</p>}
        {quote.traitModifier !== 0 && <p className="facility-meta">特质加成 · 潜能消耗 {quote.traitModifier > 0 ? '+' : ''}{quote.traitModifier}%</p>}
        <p className="facility-meta facility-key-value"><strong>学习费用 {quote.goldCost} G</strong><span>持有 {quote.availableGold} G</span></p>
        <p className="facility-meta facility-key-value"><strong>潜能消耗 {quote.potentialCost}</strong><span>当前潜能 {quote.availablePotential}</span></p>
      </div>
      {quote.eligible && <DeadlineWarning quests={conflicts} />}
      <div className="facility-actions">
        <Action tone="primary" reason={quote.reason} onClick={() => confirm({
          title: `学习「${skill.name}」`,
          text: `${learner} · ${mode}。支付个人金币 ${quote.goldCost} G 与 ${quote.potentialCost} 潜能，学习 ${duration(quote.hours)}。`,
          details: [`预计完成于${dateText(state.worldHour + quote.hours, true)}。若中途离世，已付费用不退。`],
          warning: deadlineDescription(conflicts), label: '确认学习', run,
        })}>{skill.kind === 'spell' ? '学习法术' : '学习武技'}</Action>
      </div>
    </>}
  </article>;
}

function SkillLessons({ state, send, onLocate, confirm, actor, kind }: Pick<PanelProps, 'state' | 'send' | 'onLocate' | 'confirm'> & {
  actor: Actor;
  kind: SkillDef['kind'];
}) {
  if (kind === 'physical' && state.settings.expandedArsenal === false) return null;
  const lessons = teachableSkills(state).filter(skill => skill.kind === kind);
  const localIds = new Set(lessons.map(skill => skill.id));
  const facility = kind === 'spell' ? 'temple' : 'training';
  const otherSchools = Object.values(worldNodes(state)).flatMap(node => {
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
      {lessons.map(skill => <SkillLesson key={skill.id} state={state} actor={actor} skill={skill}
        quote={skillLearningQuote(state, actor, skill)} confirm={confirm}
        run={() => send({ type: 'LEARN_SKILL', skillId: skill.id, actorId: actor.id })} />)}
    </div>
  </section>;
}

function Training({ state, send, confirm, onLocate }: PanelProps) {
  const [member, setMember] = useState(state.player.id);
  const [mode, setMode] = useState<'ordinary' | 'specialist'>('ordinary');
  const residents = party(state);
  const hero = residents.find(actor => actor.id === member) ?? state.player;
  const companion = state.npcs[hero.id];
  const hasSpecialist = worldNode(state, state.location.nodeId).highTraining;
  const specialist = Boolean(hasSpecialist && mode === 'specialist');
  const { cap: ordinaryCap, specialistCap } = BALANCE.training;
  const specialistTowns = Object.values(worldNodes(state)).filter(node => node.highTraining).map(node => node.name).join('、');
  const courses = STATS.map(stat => trainingPlan(state, hero.id, stat, specialist));
  const trapCourse = trapTrainingQuote(state, hero);
  const stealth = stealthTrainingQuote(state, hero);
  const conflicts = deadlineConflicts(state, specialist ? BALANCE.time.specialistTrain : BALANCE.time.train);
  return (
    <>
      <div className="facility-items-head">
        <Tabs label="训练队员" options={residents.map(actor => ({ id: actor.id, label: <CurrentName state={state} actor={actor} /> }))} selected={hero.id} select={setMember} />
        {state.settings.expandedArsenal !== false && <a className="text-button facility-lesson-jump" href="#physical-lessons">查看武技传授 <ArrowDown size={14} aria-hidden="true" /></a>}
      </div>
      {hasSpecialist && <Tabs label="训练课程" options={[{ id: 'ordinary', label: '普通训练' }, { id: 'specialist', label: '专业训练' }]} selected={specialist ? 'specialist' : 'ordinary'} select={setMode} />}
      <Notice>{specialist
        ? `单项属性达到 ${ordinaryCap} 后可接受专业训练。每次提升 1 点，最高 ${specialistCap}。`
        : `普通训练每次提升 1 点，单项属性最高练到 ${ordinaryCap}。专业训练可从 ${ordinaryCap} 练到 ${specialistCap}。${hasSpecialist ? '达到上限后可切换课程。' : `${specialistTowns}提供专业训练。`}`}
      </Notice>
      <p className="facility-meta">
        <strong><CurrentName state={state} actor={hero} /></strong>
        <span>当前潜能 {hero.potential}</span>
        <span>个人余额 {personalGold(state, hero.id)} G</span>
      </p>
      {companion ? <label className="facility-meta">
        随队训练偏好
        <select className="facility-select" value={companion.trainingPreference ?? ''} onChange={event => {
          const preference = (event.target.value || null) as Stat | null;
          send({ type: 'SET_TRAINING_PREFERENCE', npcId: companion.id, stat: preference });
        }}>
          <option value="">按出身决定</option>
          {STATS.map(stat => <option key={stat} value={stat}>{STAT_NAMES[stat]}</option>)}
        </select>
        <span>当前偏好 {STAT_NAMES[preferredTrainingStat(companion)]}</span>
      </label> : residents.length > 1 && <p className="facility-meta">主角训练时，符合要求的旅伴按各自的偏好同时训练，费用从自己的钱袋支付。</p>}
      {courses.some(({ primary }) => !primary.reason) && <DeadlineWarning quests={conflicts} />}
      <div className="facility-grid">
        {courses.map(({ primary: quote, companions }) => {
          const { stat } = quote;
          const value = hero.stats[stat];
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
                  reason={quote.reason}
                  onClick={() => confirm({
                    title: `${specialist ? '专业训练' : '普通训练'} · ${STAT_NAMES[stat]}`,
                    text: `${hero.name}支付 ${quote.gold} G 与 ${quote.potential} 潜能，花 ${duration(quote.hours)} 将${STAT_NAMES[stat]}从 ${value} 提升至 ${value + 1}。`,
                    details: companions.map(entry => {
                      const lesson = `${entry.actor.name} · ${STAT_NAMES[entry.stat]}`;
                      return entry.reason ? `${lesson} · ${entry.reason}` : `${lesson} +1 · 自付 ${entry.gold} G、${entry.potential} 潜能`;
                    }),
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
          <h3>潜行</h3>
          <span className="facility-badge">{stealth.level} / {stealth.maxLevel} 级</span>
        </div>
        <p className="facility-copy">每级提高暗杀和偷窃的成功率 {BALANCE.stealth.levelBonus} 个百分点，最高 {BALANCE.stealth.maxChance}%。行动时由队伍中成功率最高的正式成员出手。</p>
        {stealth.level < stealth.maxLevel && <div className="facility-actions">
          <Action tone="primary" reason={stealth.reason} onClick={() => confirm({
            title: stealth.level ? '提升潜行' : '学习潜行',
            text: `${hero.name}使用个人金币 ${stealth.gold} G 和 ${stealth.potential} 潜能，训练 ${duration(stealth.hours)}，将潜行提升到 ${stealth.level + 1} 级。`,
            warning: deadlineDescription(deadlineConflicts(state, stealth.hours)),
            label: '确认训练',
            run: () => send({ type: 'LEARN_STEALTH', actorId: hero.id }),
          })}>{stealth.level ? '提升潜行' : '学习潜行'} · {stealth.gold} G · {stealth.potential} 潜能 · {duration(stealth.hours)}</Action>
        </div>}
      </article>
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
      <SkillLessons confirm={confirm} state={state} send={send} onLocate={onLocate} actor={hero} kind="physical" />
    </>
  );
}

function Info({ state, send, onLocate, onLeave }: PanelProps) {
  const rumor = [...state.history].reverse().find(event => event.type === 'LifeRumor');
  const active = Object.values(state.quests).filter(activeQuest);
  return (
    <div className="facility-stack">
      <Intelligence state={state} onLocate={onLocate} agency={{ send, leave: onLeave }} />
      <h3 className="facility-section-title">委托线索</h3>
      {active.length === 0 && <Empty>接取委托后，可向这里的情报人打听目标。</Empty>}
      {active.map(quest => (
        <article className="facility-card" key={quest.id}>
          <div className="facility-card-head"><h4><QuestText state={state} quest={quest} text={quest.title} /></h4><span className="facility-badge">{quest.intel ? '已获取线索' : '可打听'}</span></div>
          {quest.intel && (
            <p className="facility-copy">
              {worldNode(state, quest.targetNodeId).name}
              {quest.targetFloor !== undefined && `，地下 ${quest.targetFloor} 层`}
              {quest.targetNpcId && state.npcs[quest.targetNpcId] && <>，寻找<CurrentName state={state} actor={state.npcs[quest.targetNpcId]} /></>}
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

function Temple({ state, send, onLocate, confirm }: PanelProps) {
  const [member, setMember] = useState(state.player.id);
  const members = party(state);
  const disciple = members.find(actor => actor.id === member) ?? state.player;
  const omen = [...state.history].reverse().find(event => event.type === 'Divination');
  return (
    <div className="facility-stack">
      {members.length > 1 && <Tabs label="习法队员" options={members.map(actor => ({ id: actor.id, label: <CurrentName state={state} actor={actor} /> }))} selected={disciple.id} select={setMember} />}
      <SkillLessons confirm={confirm} state={state} send={send} onLocate={onLocate} actor={disciple} kind="spell" />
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
  const node = worldNode(state, state.location.nodeId);
  const region = node.region;
  const jurisdiction = countryAt(state, node.id);
  const wanted = wantedAt(state, node.id);
  const fines = fineCost(state, region, node.id);
  const cooldown = crimeCooldown(state);
  const local = [...localNPCs(state), ...state.partyIds.map(id => state.npcs[id]).filter(npc => npc.alive)];
  const receiving = Object.values(state.quests).filter(quest => quest.status === 'accepted' &&
    (quest.templateId === 'purchase' ? quest.originNodeId === node.id :
      quest.targetNodeId === node.id && (quest.templateId === 'delivery' || quest.templateId === 'contraband' || Boolean(questObjectiveAction(state, quest)))));
  return (
    <div className="facility-stack">
      <div className="facility-grid">
        <article className="facility-card">
          <div className="facility-card-head"><h3>{jurisdiction?.name ?? REGION_NAME[region]}治安</h3><span className="facility-badge" data-danger={wanted >= 20}>通缉 {wanted}</span></div>
          <p className="facility-meta">地区声望 {state.regionalReputation[region]} · 善恶 {state.alignment} · 黑市关系 {state.underworldReputation}</p>
          {fines > 0 ? (
            <div className="facility-actions">
              <Action tone="primary" reason={state.gold < fines ? '资金不足' : undefined} onClick={() => send({ type: 'PAY_FINE' })}>缴清辖区罚款及债务 · {fines} G</Action>
            </div>
          ) : <p className="facility-meta">暂无辖区通缉罚款或违约债。</p>}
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
                text: `善恶 −6，成功时获得 10 G。${jurisdiction ? '当地治安会影响成功及被发现的概率。' : '被发现的概率为 50%。'}`,
                warning: `若被发现，当地通缉 +25，地区声望 −8${jurisdiction ? '，国家声望 −8' : ''}。`,
                label: '确认接受',
                run: () => send({ type: 'ABSTRACT_CRIME' }),
              })}
            >
              接受提议
            </Action>
          </div>
        </article>
      </div>
      <TownFines state={state} send={send} />
      {receiving.length > 0 && (
        <>
          <h3 className="facility-section-title">待交接物品</h3>
          {receiving.map(quest => <QuestCard key={quest.id} {...props} quest={quest} />)}
        </>
      )}
      <h3 className="facility-section-title">广场上的人</h3>
      {local.length > 0 ? (
        <div className="facility-grid">{local.map(npc => <Persona confirm={props.confirm} key={npc.id} state={state} send={send} npc={npc} allowGift />)}</div>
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
      ) : <Market state={state} send={props.send} confirm={props.confirm} illicit />}
    </>
  );
}

function Journal(props: PanelProps) {
  const { state } = props;
  const [section, setSection] = useState<'active' | 'archive' | 'history' | 'life' | 'characters'>('active');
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
        { id: 'characters', label: '人物档案' },
      ]} selected={section} select={setSection} />
      {section === 'characters' && <Intelligence state={state} onLocate={props.onLocate} />}
      {section === 'life' && <StoryJournal state={state} onLocate={props.onLocate} />}
      {section === 'active' && (
        <div className="facility-stack">
          <BountyClaims state={state} onLocate={props.onLocate} />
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
              <p className="facility-meta">
                {!['NpcDied', 'Widowed'].includes(event.type) && <>{worldNode(state, event.locationId)?.name} · </>}
                {dateText(event.hour, true)}</p>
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
  const identity = actorIdentity(state, actor.id);
  const learned = [
    { label: '武技', ids: actor.skills ?? [] },
    { label: '法术', ids: actor.spells },
  ].map(group => ({ label: group.label, abilities: group.ids.flatMap(id => SKILLS[id] ? [SKILLS[id]] : []) }));
  return (
    <div className="facility-stack">
      <article className="facility-card">
        <div className="facility-card-head">
          <h3 className="facility-hero-name"><CurrentName state={state} actor={actor} /></h3>
          <span className="facility-badge">{temporary ? '临时同行' : ORIGINS[actor.origin].name}</span>
        </div>
        <p className="facility-meta">性别 {actor.gender} · {state.npcs[actor.id]?.role ?? ORIGINS[actor.origin].name} · {actorAge(state, actor)} 岁 · 潜行 {actor.stealthLevel ?? 0} 级</p>
        <Traits actor={actor} />
        <ActorVitals actor={actor} attributes={attributes} arsenal={arsenal} />
        {resistance && <p className="facility-meta">{resistance}</p>}
        {identity && state.politics && <p className="facility-meta">
          <span>{state.politics.cultures[identity.cultureId]?.name}</span>
          <span>{state.politics.countries[identity.citizenshipId]?.name}公民</span>
          {Object.keys(identity.memberships).map(id => <span key={id}>{state.politics?.factions[id]?.name}</span>)}
        </p>}
        <p className="facility-meta">
          <span>疲劳 {actor.fatigue} / 100</span>
          <span>当前潜能 {actor.potential}</span>
          {!temporary && <span>个人金币 <strong>{personalGold(state, actor.id)} G</strong></span>}
          {state.npcs[actor.id] && <span>好感 {state.npcs[actor.id].affinity}</span>}
        </p>
        {temporary && <p className="facility-meta">委托期间随队行动。请留意此人的生命值。</p>}
        {!temporary && <label className="battle-setting">
          <input type="checkbox" checked={state.settings.autoBattleIds.includes(actor.id)} disabled={Boolean(busy) || !actor.alive}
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
            const itemSource = item ? worldNode(state, state.relics?.[item.id]?.sourceNodeId ?? '')?.name : undefined;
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
          {Boolean(actor.stealthLevel) && <p className="facility-meta"><strong>潜行</strong> · {actor.stealthLevel} 级</p>}
          {actor.trapTraining && <p className="facility-meta"><strong>机关拆解</strong> · 提高陷阱解除成功率</p>}
          {!actor.stealthLevel && !actor.trapTraining && !learned.some(group => group.abilities.length > 0) && <p className="facility-meta">尚未习得技能。</p>}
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

function propertyChoices(state: GameState, owner: Actor) {
  const choices: { id: string; label: string; asset: PropertyAsset }[] = [];
  const gold = personalGold(state, owner.id);
  if (gold > 0) choices.push({ id: 'gold', label: `金币 · ${gold} G`, asset: { kind: 'gold', quantity: gold } });
  for (const { item, count } of bagEntries(state, owner.id)) {
    choices.push({ id: `bag:${item.id}`, label: `${item.name} · 背包 ×${count}`, asset: { kind: 'item', itemId: item.id, quantity: count } });
  }
  for (const slot of SLOTS) {
    const item = ITEMS[owner.equipment[slot] ?? ''];
    if (item) choices.push({ id: `gear:${slot}`, label: `${item.name} · 装备中的${SLOT_NAMES[slot]}`, asset: { kind: 'item', itemId: item.id, slot, quantity: 1 } });
  }
  return choices;
}

function PropertyExchange({ state, send, confirm, npc }: Pick<PanelProps, 'state' | 'send' | 'confirm'> & { npc: NPC }) {
  const [direction, setDirection] = useState<'gift' | 'request'>('gift');
  const [choiceId, choose] = useState('');
  const [amount, setAmount] = useState('1');
  const asking = direction === 'request';
  const choices = propertyChoices(state, asking ? npc : state.player);
  const current = choices.find(choice => choice.id === choiceId) ?? choices[0];
  const quantity = current?.asset.kind === 'item' && current.asset.slot ? 1 : Number(amount);
  const asset = current && { ...current.asset, quantity };
  const quote = asset && propertyTransferQuote(state, npc.id, asset, direction);
  const assetName = asset?.kind === 'gold' ? `${quantity} G` : asset ? `${ITEMS[asset.itemId].name} ×${quantity}` : '';

  return <details className="facility-card facility-property">
    <summary>赠送或请求财物</summary>
    <div className="facility-stack">
      <Tabs label="财物往来" options={[{ id: 'gift', label: '赠送' }, { id: 'request', label: '请求' }]} selected={direction}
        select={next => {
          if (next !== direction) { choose(''); setAmount('1'); }
          setDirection(next);
        }} />
      {choices.length === 0 ? <Empty>{asking ? `${npc.name}暂时没有可请求的财物。` : '你的钱袋和背包里没有可赠送的财物。'}</Empty> : <>
        <div className="facility-exchange-fields">
          <label className="facility-meta">选择财物
            <select className="facility-select" value={current.id} onChange={event => { choose(event.target.value); setAmount('1'); }}>
              {choices.map(entry => <option value={entry.id} key={entry.id}>{entry.label}</option>)}
            </select>
          </label>
          {!(asset?.kind === 'item' && asset.slot) && <label className="facility-meta">数量
            <input className="facility-select facility-number" type="number" min={1} max={current.asset.quantity} step={1} value={amount}
              onChange={event => setAmount(event.target.value)} />
          </label>}
        </div>
        {asking && quote?.chance !== undefined && <p className="facility-meta">预计同意概率 <strong>{Math.round(quote.chance * 100)}%</strong> · 好感 {npc.affinity}</p>}
        <Action tone="quiet" reason={quote?.reason} onClick={() => {
          if (!asset) return;
          confirm({
            title: asking ? `向${npc.name}请求财物` : `赠送财物给${npc.name}`,
            text: asking ? `请求${npc.name}交给你 ${assetName}。每天可向同一位旅伴提出一次请求。` : `将你的 ${assetName} 交给${npc.name}。`,
            warning: asking && quote?.chance !== undefined ? `预计同意概率 ${Math.round(quote.chance * 100)}%。` : undefined,
            label: asking ? '确认请求' : '确认赠送',
            run: () => send({ type: asking ? 'REQUEST_PARTY_PROPERTY' : 'GIVE_PARTY_PROPERTY', npcId: npc.id, asset }),
          });
        }}>{asking ? `向${npc.name}请求` : `赠送给${npc.name}`}</Action>
      </>}
    </div>
  </details>;
}

function estateConsequences(moral: number, affinity: number) {
  const effects = [moral > 0 && `善恶 −${moral}`, affinity > 0 && `正直、重情或善良旅伴好感 −${affinity}`].filter(Boolean);
  return effects.length > 0 ? `${effects.join('、')}。` : undefined;
}

function FallenCompanions({ state, send, confirm }: Pick<PanelProps, 'state' | 'send' | 'confirm'>) {
  const [expanded, setExpanded] = useState(false);
  const estates = fallenCompanionEstates(state);
  if (estates.length === 0) return null;
  const unburied = estates.filter(estate => !estate.buried).length;
  return <section className="facility-stack" aria-label="故去的旅伴">
    <button type="button" className="facility-button facility-card-head" aria-expanded={expanded}
      onClick={() => setExpanded(open => !open)}>
      <span>故去的旅伴 · {estates.length} 人{unburied > 0 && `（待安葬 ${unburied} 人）`}</span>
      <span>{expanded ? '收起' : '展开'}</span>
    </button>
    {expanded && <div className="facility-grid">
      {estates.map(estate => {
        const hasAssets = estate.gold > 0 || estate.assets.length > 0;
        const recoveryWarning = estateConsequences(estate.recoveryMoralCost, estate.recoveryAffinityCost);
        const burialWarning = estateConsequences(estate.burialMoralCost, estate.burialAffinityCost);
        return <article className="facility-card" key={estate.npcId}>
          <div className="facility-card-head">
            <h4>{estate.name}</h4>
            <span className="facility-badge">{estate.buried ? '已安葬' : estate.carried ? '随队安置' : '等待安葬'}</span>
          </div>
          <p className="facility-meta">{estate.site}</p>
          {hasAssets && <p className="facility-copy">遗有 {[estate.gold > 0 && `${estate.gold} G`, ...estate.assets.map(asset => `${asset.name} ×${asset.quantity}`)].filter(Boolean).join('、')}。</p>}
          <div className="facility-actions">
            {hasAssets && <Action tone="quiet" reason={estate.recoveryReason} onClick={() => confirm({
              title: `领取${estate.name}的遗留财物`,
              text: '领回金币及能放入背包的物品，余下财物会留在原处。',
              warning: recoveryWarning,
              label: '确认领取',
              run: () => send({ type: 'RECOVER_FALLEN_ESTATE', npcId: estate.npcId }),
            })}>领取财物</Action>}
            {!estate.buried && !estate.carried && <Action tone="quiet" reason={estate.carryReason} onClick={() => confirm({
              title: `带走${estate.name}的遗体`,
              text: '把遗体和随身财物带在队伍中，可以前往城镇安葬。',
              label: '确认带走',
              run: () => send({ type: 'CARRY_FALLEN', npcId: estate.npcId }),
            })}>带走遗体</Action>}
            {!estate.buried && <Action tone="quiet" reason={estate.burialReason} onClick={() => confirm({
              title: `安葬${estate.name}`,
              text: `在${worldNode(state, state.location.nodeId).name}安葬旅伴，未领取的财物会留在墓旁。`,
              warning: burialWarning,
              label: '确认安葬',
              run: () => send({ type: 'BURY_FALLEN', npcId: estate.npcId }),
            })}>就地安葬</Action>}
          </div>
        </article>;
      })}
    </div>}
  </section>;
}

function Party({ state, send, confirm }: PanelProps) {
  const guests = questGuests(state);
  const guestIds = new Set(guests.map(guest => guest.id));
  const members = [...party(state), ...guests];
  const [chosen, setChosen] = useState(state.player.id);
  const actor = members.find(member => member.id === chosen) ?? state.player;
  const temporary = guestIds.has(actor.id);
  const companion = !temporary && state.npcs[actor.id];
  const items = temporary ? [] : bagEntries(state, actor.id);
  const bound = actor.id === state.player.id ? Object.values(state.questItems) : [];
  const busy = state.combat || travelBusy(state) || state.guard || state.ending ? '当前不能使用背包物品' : undefined;
  return (
    <>
      <Tabs label="队伍成员" options={members.map(member => ({ id: member.id, label: <><CurrentName state={state} actor={member} /> · {member.gender}{guestIds.has(member.id) && ' · 临时'}</> }))} selected={actor.id} select={setChosen} />
      <FallenCompanions state={state} send={send} confirm={confirm} />
      <ActorSheet actor={actor} state={state} send={send} temporary={temporary} />
      {companion && <PropertyExchange key={companion.id} state={state} send={send} confirm={confirm} npc={companion} />}
      {!temporary && <h3 className="facility-section-title"><CurrentName state={state} actor={actor} />的背包 · {personalBagLoad(state, actor.id)} / {BALANCE.economy.capacity}</h3>}
      {items.length > 0 ? (
        <div className="facility-card facility-item-list">
          {items.map(({ item, count }) => {
            const slot = itemSlot(item);
            const use = item.type === 'consumable';
            const category = itemCategory(item);
            const requirements = requirementsText(item.requirements);
            const occupiedOffHand = item.twoHanded ? ITEMS[actor.equipment.offHand ?? ''] : undefined;
            const itemSource = worldNode(state, state.relics?.[item.id]?.sourceNodeId ?? '')?.name;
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
      ) : !temporary && <Empty>背包里没有普通物品。</Empty>}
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
