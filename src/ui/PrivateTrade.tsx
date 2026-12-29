import { useEffect, useId, useRef, useState } from 'react'
import { ArrowRight, Check, Coins, Minus, Plus, Store, X } from 'lucide-react'
import { BALANCE, ITEMS } from '../content/catalog'
import { marketTraders } from '../core/economy'
import { itemSlot } from '../core/equipment'
import { personalBagLoad, personalGold, personalInventory, personalItemError } from '../core/party-property'
import { actorById, durationText, REGION_NAME } from '../core/shared'
import type { Actor, Dispatch, GameState, ID, Item, RoadMerchant } from '../core/types'
import { ITEM_CATEGORIES, type ItemCategory } from '../systems/item-intelligence'
import { merchantCargo, merchantSecurity } from '../systems/merchant-crime'
import { countryAt } from '../systems/politics'
import { privateTradeError, privateTradeStock, tradeQuote } from '../systems/private-trade'
import { worldNode } from '../world/access'
import { ConfirmDialog, type Confirmation } from './Facilities'
import { CurrentName } from './NpcName'
import { equipmentOffer, itemCategory, itemEffects, PartyTraderPicker, requirementsText } from './TradeWidgets'
import './PrivateTrade.css'

type Props = { state: GameState; send: Dispatch; partnerId: ID }
type Side = 'buy' | 'sell'

function merchantTerms(merchant: RoadMerchant) {
  if (merchant.request) {
    const { itemId, remaining } = merchant.request
    return remaining ? `高价求购 · ${ITEMS[itemId].name}（还收 ${remaining} 件）` : '求购已结束'
  }
  const accepts = merchant.accepts.map(category => ITEM_CATEGORIES[category as ItemCategory]).filter(Boolean)
  const terms = accepts.length ? `收购 · ${accepts.join('、')}` : '只售不收'
  return merchant.kind === 'clearance' ? `清仓价约为当地参考价的 ${merchant.buyRate}% · ${terms}` : terms
}

export function MerchantEncounter({ state, send }: Pick<Props, 'state' | 'send'>) {
  const panel = useRef<HTMLElement>(null)
  const [mode, setMode] = useState<'goods' | 'theft'>()
  const [prompt, confirm] = useState<Confirmation>()
  const preview = mode === 'goods'
  const trip = state.travel!
  const merchant = trip.merchant!
  const leg = trip.segments[trip.edgeIndex]
  const actor = marketTraders(state)[0]
  const stock = preview && actor ? privateTradeStock(state, merchant.id, actor.id, 'buy') : []

  const { escorts, check, jurisdictionId } = merchantSecurity(state)
  const authority = countryAt(state, jurisdictionId)?.name ?? REGION_NAME[worldNode(state, jurisdictionId).region]
  const cargo = merchantCargo(state, merchant)
  const [selection, select] = useState<ID>()
  const item = selection && cargo.some(([id]) => id === selection) ? ITEMS[selection] : undefined
  const reason = item && personalItemError(state, state.player.id, item.id, 1, true)
  const performer = check && actorById(state, check.actorId)
  const last = state.history.at(-1)
  const stealth = check && performer && `执行者 ${performer.name} · 成功率 ${check.chance}%`
  const opposition = escorts ? `${merchant.name}与 ${escorts} 名商队护卫` : merchant.name

  function ask(action: 'rob' | 'theft') {
    const theft = action === 'theft'
    const label = theft ? '偷窃' : '打劫'
    const details = theft && item && stealth
      ? [stealth, '成功后放入主角背包，善恶值下降。失败后即使打赢也拿不到财物。']
      : ['获胜后由队伍平分金币，装备掷点分配，装不下的货物将留下。']
    confirm({
      title: `${label} · ${merchant.name}`,
      text: theft && item ? `尝试偷取「${item.name}」 ×1。` : `索要对方的 ${merchant.gold} G 和剩余货物。`,
      details,
      warning: `${theft ? '偷窃失败将' : '立即'}与${opposition}交战。善恶值和声望下降，${authority}通缉值增加 ${BALANCE.townJustice.assaultSeverity}，撤退或投降仍保留通缉。`,
      label: `确认${label}`,
      run: () => {
        const result = send({ type: 'MERCHANT_ACTION', merchantId: merchant.id, action, itemId: theft ? item?.id : undefined })
        if (result.ok) select(undefined)
      },
    })
  }

  useEffect(() => {
    const element = panel.current
    if (!element) return
    element.focus({ preventScroll: true })
    const top = element.getBoundingClientRect().top
    if (top < 0 || top > window.innerHeight / 2) element.scrollIntoView({ block: 'start' })
  }, [merchant.id])

  return <section ref={panel} className="journey-card facility-panel road-meeting" tabIndex={-1} aria-label="旅途商贩">
    <div className="card-kicker"><Store size={16} /> {worldNode(state, leg.from).name} → {worldNode(state, leg.to).name} · 还需 {durationText(leg.hours - leg.elapsed)}</div>
    <h2>{merchant.name}</h2>
    {merchant.summary ? <p role="status">{merchant.summary}</p> : <>
      <p>{merchant.description}</p>
      <div className="road-destination">
        <span className="facility-gold">商人持有 {merchant.gold} G</span>
        <span>{merchantTerms(merchant)}</span>
      </div>
      <div className="road-choices">
        <TradeAction state={state} send={send} partnerId={merchant.id} />
        <button type="button" className="secondary" aria-expanded={preview} onClick={() => setMode(preview ? undefined : 'goods')}>{preview ? '收起商品' : '查看商品'}</button>
        <button type="button" className="facility-button" data-tone="danger" onClick={() => ask('rob')}>打劫</button>
        <button type="button" className="facility-button" data-tone="danger" aria-expanded={mode === 'theft'}
          onClick={() => setMode(mode === 'theft' ? undefined : 'theft')}>{mode === 'theft' ? '收起偷窃' : '偷窃'}</button>
      </div>
      {mode === 'theft' && <div className="npc-theft-item">
        {last?.type === 'TheftSucceeded' && last.hour === state.worldHour && <div role="status" className="trade-receipt">{last.text}</div>}
        {!cargo.length ? <p>货包里已没有可偷取的物品。</p> : <>
          <select className="facility-select" aria-label="选择要偷取的货物" value={item?.id ?? ''} onChange={event => select(event.target.value)}>
            <option value="" disabled>选择要偷取的货物</option>
            {cargo.map(([id, count]) => <option key={id} value={id}>{ITEMS[id].name} ×{count}</option>)}
          </select>
          {item && <p className="facility-meta">{item.description} · 基础价格 {item.price} G</p>}
          <p className="facility-meta">{stealth ?? '没有能执行潜行的正式队员。'}</p>
          {reason && <p className="facility-danger">{reason}</p>}
          <button type="button" className="facility-button" data-tone="danger" disabled={!item || !check || !!reason}
            onClick={() => ask('theft')}>偷取一件</button>
        </>}
      </div>}
      {preview && <div className="facility-card" aria-label="商人货品">
        {stock.length ? stock.map(([id, count]) =>
          <div key={id} className="facility-key-value facility-copy">
            <span>{ITEMS[id].name} ×{count}</span>
            <span className="facility-gold">单价 {tradeQuote(state, merchant.id, actor.id, id, 'buy').unitPrice} G</span>
          </div>) : <span className="facility-meta">商人没有可售商品。</span>}
      </div>}
    </>}
    {prompt && <ConfirmDialog prompt={prompt} close={() => confirm(undefined)} />}
    <button type="button" className="primary wide" onClick={() => send({ type: 'CONTINUE_TRAVEL' })}>继续旅行 <ArrowRight size={16} /></button>
  </section>
}

export function TradeAction(props: Props) {
  const [open, setOpen] = useState(false)
  if (privateTradeError(props.state, props.partnerId)) return null
  return <>
    <button type="button" className="facility-button" aria-haspopup="dialog" onClick={() => setOpen(true)}>交易</button>
    {open && <PrivateTrade key={props.partnerId} {...props} close={() => setOpen(false)} />}
  </>
}

export function PrivateTrade({ state, send, partnerId, close }: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const merchant = state.travel?.merchant?.id === partnerId ? state.travel.merchant : undefined
  const npc = state.npcs[partnerId]
  const [side, setSide] = useState<Side>(merchant?.request?.remaining ? 'sell' : 'buy')
  const [actorId, setActorId] = useState(state.player.id)
  const traders = marketTraders(state)
  const trader = traders.find(actor => actor.id === actorId) ?? traders[0]
  const error = privateTradeError(state, partnerId) ?? (!trader ? '当前没有能交易的队员。' : undefined)
  const stock = error ? [] : privateTradeStock(state, partnerId, trader.id, side)

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [])

  return <dialog ref={dialog} className="game-dialog large private-trade" aria-labelledby={titleId} onClose={close}>
    <div className="dialog-heading">
      <h2 id={titleId}><Store aria-hidden="true" size={20} /> {merchant ? '旅途交易' : '私人交易'}</h2>
      <button className="icon-button" type="button" aria-label="关闭交易" onClick={() => dialog.current?.close()}><X size={18} /></button>
    </div>
    <div className="facility-panel">
      {error ? <p role="alert" className="facility-danger">{error}</p> : <>
        <div className="facility-card-head">
          <div className="facility-info">
            <h3>{merchant ? merchant.name : <CurrentName state={state} actor={npc} />}</h3>
            <span className="facility-meta">{merchant ? merchantTerms(merchant) : `${npc.gender} · ${npc.role} · 好感 ${npc.affinity}`}</span>
          </div>
          <div className="facility-meta">
            <span className="facility-gold"><Coins size={14} aria-hidden="true" /> 对方持有 {merchant ? merchant.gold : personalGold(state, partnerId)} G</span>
            {!merchant && <span>背包 {personalBagLoad(state, partnerId)}/{BALANCE.economy.capacity}</span>}
          </div>
        </div>
        <div className="facility-info">
          <h3 className="facility-section-title">交易队员</h3>
          <PartyTraderPicker state={state} traders={traders} trader={trader} select={setActorId} resident={!merchant} />
        </div>
        <div className="facility-tabs" role="group" aria-label="交易方向">
          <button type="button" className="facility-tab" aria-pressed={side === 'buy'} onClick={() => setSide('buy')}>购买</button>
          <button type="button" className="facility-tab" aria-pressed={side === 'sell'} onClick={() => setSide('sell')}>出售</button>
          <span className="facility-meta">共 {stock.length} 种 · 免商铺税</span>
        </div>
        <TradeDesk key={trader.id + side} state={state} send={send} partnerId={partnerId} trader={trader} side={side} stock={stock} />
      </>}
      <button type="button" className="facility-button trade-leave" data-tone="quiet" onClick={() => dialog.current?.close()}>离开</button>
    </div>
  </dialog>
}

type DeskProps = Props & { trader: Actor; side: Side }

function TradeDesk({ stock, ...props }: DeskProps & { stock: [ID, number][] }) {
  const { state, partnerId, trader, side } = props
  const [selected, select] = useState<ID | undefined>(stock[0]?.[0])
  const [receipt, setReceipt] = useState('')
  const item = selected && stock.some(([id]) => id === selected) && ITEMS[selected]
  return <>
    {receipt && <div role="status" className="trade-receipt"><Check size={16} /> {receipt}</div>}
    {!stock.length ? <p className="facility-empty">{side === 'buy' ? '对方暂无愿意出售的物品。' : '这名队员的背包中没有对方愿意收购的物品。'}</p> :
      <div className="trade-desk">
        <div className="trade-goods" role="group" aria-label={side === 'buy' ? '可购买商品' : '可出售物品'}>
          {stock.map(([itemId, quantity]) => <button type="button" key={itemId} aria-pressed={itemId === selected}
            onClick={() => { select(itemId); setReceipt('') }}>
            <span>{ITEMS[itemId].name} <small>×{quantity}</small></span>
            <span className="facility-gold">{tradeQuote(state, partnerId, trader.id, itemId, side).unitPrice} G</span>
          </button>)}
        </div>
        {item ? <TradeOrder key={item.id} {...props} item={item} complete={text => {
          // Don't switch to another item under the player's cursor after selling out.
          select(undefined)
          setReceipt(text)
        }} /> : <p className="facility-empty">选择商品可查看详情并继续交易。</p>}
      </div>}
  </>
}

function TradeOrder({ state, send, partnerId, trader, side, item, complete }: DeskProps & { item: Item; complete: (text: string) => void }) {
  const [amount, setAmount] = useState('1')
  const [equip, setEquip] = useState(false)
  const [failure, setFailure] = useState('')
  const actorId = trader.id
  const buy = side === 'buy'
  const slot = buy && itemSlot(item)
  const quantity = equip ? 1 : Number(amount)
  const valid = Number.isSafeInteger(quantity) && quantity > 0
  const { unitPrice, maxQuantity, error } = tradeQuote(state, partnerId, actorId, item.id, side, valid ? quantity : 1, equip)
  const total = unitPrice * quantity
  const reason = !valid || !Number.isSafeInteger(total) ? '请输入有效的交易数量。' : error
  const gold = personalGold(state, actorId)
  const required = requirementsText(item.requirements)
  const effects = itemEffects(item, false)
  const label = equip ? '购买并装备' : buy ? '购买' : '出售'

  function changeAmount(value: string) {
    setAmount(value)
    setFailure('')
  }

  function commit() {
    if (reason) return
    const result = send({ type: 'PRIVATE_TRADE', partnerId, actorId, itemId: item.id, side, quantity, unitPrice, equip })
    if (result.ok) complete(`${trader.name}已${label}${item.name} ×${quantity}，${buy ? '支付' : '获得'} ${total} G。`)
    else setFailure(result.error ?? '交易失败，请核对报价。')
  }

  return <div className="facility-card trade-order">
    <div className="facility-card-head">
      <h3>{item.name}</h3>
      <span className="facility-meta">{itemCategory(item)} · 背包已有 {personalInventory(state, actorId)[item.id] ?? 0}</span>
    </div>
    <p className="facility-copy">{item.description}</p>
    {effects && <span className="facility-meta">{effects}</span>}
    {required && <span className="facility-meta">装备要求 {required}</span>}
    {slot && <>
      <label className="trade-equip"><input type="checkbox" checked={equip} onChange={event => { setEquip(event.target.checked); setFailure('') }} />购买并装备</label>
      <details open={equip}>
        <summary>装备对比</summary>
        {equipmentOffer(trader, slot, item).map(detail => <div key={detail} className="facility-copy">{detail}</div>)}
      </details>
    </>}
    <div className="facility-key-value">
      <span>数量 <small className="facility-muted">最多 {maxQuantity}</small></span>
      <div className="trade-count">
        <button type="button" aria-label="减少数量" disabled={equip || !valid || quantity <= 1} onClick={() => changeAmount(String(quantity - 1))}><Minus size={15} /></button>
        <input type="number" inputMode="numeric" aria-label="交易数量" disabled={equip || !maxQuantity} min={1} max={maxQuantity || 1}
          value={equip ? '1' : amount} onChange={event => changeAmount(event.target.value)} />
        <button type="button" aria-label="增加数量" disabled={equip || !valid || quantity >= maxQuantity} onClick={() => changeAmount(String(quantity + 1))}><Plus size={15} /></button>
        <button type="button" disabled={equip || !maxQuantity} onClick={() => changeAmount(String(maxQuantity))}>最多</button>
      </div>
    </div>
    <div className="facility-key-value trade-total">
      <span>单价 {unitPrice} G</span>
      <strong className="facility-gold">合计 {valid && Number.isSafeInteger(total) ? total : '—'} G</strong>
    </div>
    <div className="facility-meta" aria-live="polite">
      <span><CurrentName actor={trader} state={state} /> · {gold} G{!reason && ` → ${gold + (buy ? -total : total)} G`}</span>
      {(reason || failure) && <span className="facility-danger">{reason || failure}</span>}
    </div>
    <button className="facility-button" data-tone="primary" type="button" aria-disabled={!!reason} disabled={!!reason} onClick={commit}>确认交易</button>
  </div>
}
