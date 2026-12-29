import { Traits } from './Traits'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Heart, House as HouseIcon, PackageOpen } from 'lucide-react'
import { worldNode } from '../world/access'
import { BALANCE, ITEMS } from '../content/catalog'
import { dateText, deadlineConflicts, hasBagSpace, npcIsLocal } from '../core/shared'
import type { Dispatch, GameState, ID, NPC } from '../core/types'
import { actorAge, courtshipBlocker, housePrice, LIFE_RULES, separationBlocker } from '../systems/life'
import { latestIntel } from '../systems/npc-intelligence'
import { CurrentName, NpcName } from './NpcName'
import { FamilyLine } from './Dynasty'
import { familyWhereabouts } from './Intelligence'
import './facilities.css'
import './Housing.css'

interface Props { state: GameState; send: Dispatch }

interface ConfirmChoice {
  title: ReactNode
  detail: ReactNode
  label: string
  work: () => void
}

function HousingConfirm({ choice, cancel }: { choice: ConfirmChoice; cancel: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const headingId = useId()

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [])

  return <dialog className="facility-confirm" aria-labelledby={headingId} ref={dialog} onCancel={cancel}>
    <h3 id={headingId}>{choice.title}</h3>
    <p>{choice.detail}</p>
    <div className="facility-actions">
      <button className="facility-button" type="button" data-tone="quiet" onClick={cancel} autoFocus>取消</button>
      <button className="facility-button" type="button" data-tone="primary" onClick={() => { cancel(); choice.work() }}>{choice.label}</button>
    </div>
  </dialog>
}

function HousingAction({ children, onClick, reason, tone = 'primary' }: {
  children: ReactNode; onClick: () => void; reason?: string; tone?: 'primary' | 'quiet' | 'danger'
}) {
  const reasonId = useId()
  return <span className="facility-action">
    <button type="button" className="facility-button" aria-disabled={Boolean(reason)} aria-describedby={reason ? reasonId : undefined}
      data-tone={tone} onClick={() => { if (!reason) onClick() }}>{children}</button>
    {reason && <small id={reasonId}>{reason}</small>}
  </span>
}

const TITLES = { home: '住宅', storage: '储藏', family: '家庭' } as const
type Tab = keyof typeof TITLES

function Property({ state, send, ask }: Props & { ask: (choice: ConfirmChoice) => void }) {
  const place = state.location.nodeId
  const name = worldNode(state, place).name
  const price = housePrice(state)
  const property = state.houses[place]
  const duration = BALANCE.time.rest
  const clashes = deadlineConflicts(state, duration)
  const otherHomes = Object.keys(state.houses).filter(id => id !== place)
  if (price === undefined) return <p className="facility-empty">这座城镇没有可置办的住宅。</p>
  return <>
    {property ? <div className="facility-grid">
      <article className="facility-card">
        <div className="facility-card-head"><h3>{name}的住宅</h3><span className="facility-badge">已购置</span></div>
        <p className="facility-meta">购置于 {dateText(property.purchasedHour)}</p>
        <p className="facility-copy">可在此储放货品，与旅伴留宿。</p>
      </article>
      <article className="facility-card">
        <div className="facility-card-head"><h3>回家休息</h3><span className="facility-badge">免费</span></div>
        <p className="facility-copy">休息一天，恢复全队生命与灵力，消除疲劳。</p>
        <p className="facility-meta">结束时间 {dateText(state.worldHour + duration, true)}</p>
        {clashes.length > 0 && <p className="facility-notice" data-danger="true">休息期间，{clashes.map(quest => `「${quest.title}」`).join('、')}将到期。</p>}
        <div className="facility-actions">
          <HousingAction onClick={() => ask({
            title: '回家休息',
            detail: `休息至${dateText(state.worldHour + duration, true)}。${clashes.length ? `${clashes.length} 项委托将在休息期间过期。` : ''}`,
            label: '确认休息',
            work: () => send({ type: 'REST_HOUSE' }),
          })}>休息一天</HousingAction>
        </div>
      </article>
    </div> : <article className="facility-card">
      <div className="facility-card-head"><h3>购置{name}住宅</h3><span className="facility-gold">{price} G</span></div>
      <p className="facility-copy">购置后可免费留宿，也能把装备和补给留在当地。</p>
      <p className="facility-meta">持有 {state.gold} G</p>
      <div className="facility-actions">
        <HousingAction reason={state.gold < price ? '金币不足' : undefined} onClick={() => ask({
          title: '购置住宅',
          detail: `花费 ${price} G 购置{name}的住宅？`,
          label: '确认购置',
          work: () => send({ type: 'BUY_HOUSE' }),
        })}>购买住宅 · {price} G</HousingAction>
      </div>
    </article>}
    {otherHomes.length > 0 && <p className="facility-meta">其他住宅 {otherHomes.map(id => worldNode(state, id).name).join('、')}</p>}
  </>
}

function StockTransfer({ stock, state, send, deposit }: Props & { stock: Record<ID, number>; deposit: boolean }) {
  const choices = Object.entries(stock).filter(([id, quantity]) => quantity > 0 && ITEMS[id] && ITEMS[id].type !== 'quest')
  const [selected, setSelected] = useState('')
  const [input, setInput] = useState('1')
  const [id, available] = choices.find(([id]) => id === selected) ?? choices[0] ?? ['', 0]
  const amount = Number(input)
  const reason = !id ? '没有可移动的物品' : !Number.isSafeInteger(amount) || amount < 1 || amount > available ?
    `请输入 1–${available} 件` : !deposit && !hasBagSpace(state, amount) ? '背包容量不足' : undefined
  const verb = deposit ? '存入' : '取出'
  return <article className="facility-card">
    <div className="facility-card-head"><h3>{deposit ? '随身背包' : '住宅储藏'}</h3><span className="facility-badge">{choices.length} 种物品</span></div>
    {choices.length > 0 ? <form className="housing-transfer" onSubmit={event => {
      event.preventDefault()
      if (!reason && send({ type: deposit ? 'DEPOSIT' : 'WITHDRAW', itemId: id, quantity: amount }).ok) setInput('1')
    }}>
      <label className="housing-field">
        物品
        <select className="facility-select" value={id} onChange={event => { setSelected(event.target.value); setInput('1') }}>
          {choices.map(([itemId, total]) => <option key={itemId} value={itemId}>{ITEMS[itemId].name} ×{total}</option>)}
        </select>
      </label>
      <label className="housing-field">
        数量
        <input className="facility-select facility-number" type="number" min={1} max={available} value={input} onChange={event => setInput(event.target.value)} />
      </label>
      <button className="facility-button" data-tone="primary" type="submit" disabled={Boolean(reason)}>{verb}</button>
      {reason && <p className="facility-meta housing-transfer-reason">{reason}</p>}
    </form> : <p className="facility-meta">{deposit ? '背包中没有可储藏的普通物品。' : '尚未存入物品。'}</p>}
  </article>
}

function Storage(props: Props) {
  const property = props.state.houses[props.state.location.nodeId]
  if (!property) return <p className="facility-empty">购置当地住宅后即可使用储藏。</p>
  return <div className="facility-grid">
    <StockTransfer {...props} stock={props.state.inventory} deposit />
    <StockTransfer {...props} stock={property.storage} deposit={false} />
  </div>
}

function PartnerCard({ state, send, ask }: Props & { ask: (choice: ConfirmChoice) => void }) {
  const relationship = state.partner!
  const npc = state.npcs[relationship.npcId]
  const blocked = separationBlocker(state)
  const day = Math.floor(state.worldHour / BALANCE.time.hoursPerDay)
  return <article className="facility-card">
    <div className="facility-card-head"><h3><NpcName name={npc.name} wanted={latestIntel(state, npc.id)?.wanted} /></h3><span className="facility-badge">伴侣 · 好感 {npc.affinity}</span></div>
    {npcIsLocal(state, npc) && <Traits actor={npc} />}
    <p className="facility-meta">性别 {npc.gender} · {npc.role} · 家庭住处 {worldNode(state, relationship.nodeId).name} · {dateText(relationship.sinceHour)}结为伴侣</p>
    <p className="facility-meta">{familyWhereabouts(state, npc.id)} · 上次相处 {dateText(relationship.lastContactDay * BALANCE.time.hoursPerDay)}</p>
    {relationship.neglectedAtDay !== undefined && <p className="facility-notice">分别已久。见面交谈或在家一起留宿可以重新相处。</p>}
    {npc.lastTalkDay === day && <p className="facility-copy">「{npc.lastDialogue ?? npc.dialogue}」</p>}
    <div className="facility-actions">
      <HousingAction reason={blocked || (npc.lastTalkDay === day ? '今日已交谈' : undefined)}
        onClick={() => send({ type: 'TALK', npcId: npc.id })}>聊聊近况 · 1 小时</HousingAction>
      <HousingAction tone="danger" reason={blocked} onClick={() => ask({
        title: '商量分离',
        detail: <>与<CurrentName state={state} actor={npc} />（{npc.gender}）结束伴侣关系？如果目前同队，仍可继续并肩旅行。</>,
        label: '确认分离',
        work: () => send({ type: 'SEPARATE' }),
      })}>商量分离</HousingAction>
    </div>
  </article>
}

function Candidate({ npc, state, send, ask }: Props & { npc: NPC; ask: (choice: ConfirmChoice) => void }) {
  const mutual = Boolean(npc.courtship?.interested)
  const rules = LIFE_RULES.courtship
  const blocker = courtshipBlocker(state, npc.id, mutual)
  const cooldown = npc.courtship?.nextProposalHour
  return <article className="facility-card">
    <div className="facility-card-head">
      <h3><CurrentName state={state} actor={npc} /></h3>
      <span className="facility-badge">{mutual ? '彼此有意' : `好感 ${npc.affinity}`}</span>
    </div>
    {npcIsLocal(state, npc) && <Traits actor={npc} />}
    <p className="facility-meta">性别 {npc.gender} · {npc.role} · {actorAge(state, npc)} 岁 · {npc.personality.join(' / ')}</p>
    <p className="facility-meta">好感 {npc.affinity} / {rules.marriageAffinity} · 相处 {npc.interactionDays?.length ?? 0} / {rules.interactionDays} 天</p>
    {cooldown !== undefined && cooldown > state.worldHour && <p className="facility-meta">{dateText(cooldown, true)}后可再次谈起。</p>}
    <div className="facility-actions">
      <HousingAction reason={blocker} onClick={() => {
        if (mutual) ask({
          title: <>与<CurrentName state={state} actor={npc} />（{npc.gender}）商议婚事</>,
          detail: '谈话耗时 1 小时。对方会根据好感和价值观作出自己的决定。',
          label: '提出婚事',
          work: () => send({ type: 'PROPOSE', npcId: npc.id }),
        })
        else send({ type: 'COURT', npcId: npc.id })
      }}>{mutual ? '商议婚事' : '表达心意 · 1 小时'}</HousingAction>
    </div>
  </article>
}

export function Family(props: Props & { ask: (choice: ConfirmChoice) => void }) {
  const { state } = props
  const local = Object.values(state.npcs).filter(npc => npcIsLocal(state, npc))
  const { interestAffinity, interactionDays, marriageAffinity } = LIFE_RULES.courtship
  if (state.partner) return <><PartnerCard {...props} /><FamilyLine state={state} send={props.send} /></>
  return <>
    <FamilyLine state={state} send={props.send} />
    <p className="facility-copy">好感达到 {interestAffinity} 可表达心意。双方有意、好感达到 {marriageAffinity}、在 {interactionDays} 个不同日期相处并拥有住宅后，可商议婚事。</p>
    {local.length > 0 ? <div className="facility-grid">
      {local.slice().sort((a, b) => b.affinity - a.affinity).map(npc => <Candidate {...props} npc={npc} key={npc.id} />)}
    </div> : <p className="facility-empty">目前没有当地居民或旅伴可以交谈。</p>}
  </>
}

const TAB_ICONS = { home: HouseIcon, storage: PackageOpen, family: Heart }

export function Housing({ state, send }: Props) {
  const [tab, setTab] = useState<Tab>('home')
  const [choice, ask] = useState<ConfirmChoice | null>(null)
  const here = worldNode(state, state.location.nodeId)
  return <section className="facility-panel housing-panel" aria-label={`${here.name}住宅`}>
    <Traits actor={state.player} />
    <p className="facility-meta">{state.player.name} · 性别 {state.player.gender}</p>
    <div className="facility-tabs housing-tabs" role="group" aria-label="住宅事务">
      {(Object.keys(TITLES) as Tab[]).map(id => {
        const Icon = TAB_ICONS[id]
        return <button type="button" className="facility-tab" key={id} aria-pressed={id === tab} onClick={() => setTab(id)}>
          <Icon size={15} aria-hidden="true" />{TITLES[id]}
        </button>
      })}
    </div>
    {tab === 'home' && <Property state={state} send={send} ask={ask} />}
    {tab === 'storage' && <Storage state={state} send={send} />}
    {tab === 'family' && <Family state={state} send={send} ask={ask} />}
    {choice && <HousingConfirm choice={choice} cancel={() => ask(null)} />}
  </section>
}
