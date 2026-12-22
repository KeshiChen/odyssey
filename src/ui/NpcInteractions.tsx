import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { BALANCE, ITEMS } from '../content/catalog'
import { activeQuest, dateText, REGION_NAME } from '../core/shared'
import type { Dispatch, GameState, ID, NPC, Quest } from '../core/types'
import { activeBounty, bountyAuthority, claimableBounties } from '../systems/bounties'
import { interactionError } from '../systems/npc-interactions'
import { countryAt } from '../systems/politics'
import { stealthPreview, theftError, theftItems } from '../systems/stealth'
import { ASSAULT_FINE } from '../systems/town-fines'
import { worldNode } from '../world/access'
import type { Confirmation } from './Facilities'
import type { Locate } from './Intelligence'
import { CurrentName, NpcName } from './NpcName'

interface Props {
  state: GameState
  npc: NPC
  send: Dispatch
  confirm: (prompt: Confirmation) => void
}

export function NpcActions({ state, npc, send, confirm }: Props) {
  const [browsing, setBrowsing] = useState(false)
  const npcId = npc.id
  if (interactionError(state, npcId)) return null
  const bounty = activeBounty(state, npcId)
  const authority = bounty && worldNode(state, bounty.townId).name
  const canSneak = Boolean(stealthPreview(state, npcId, 'assassinate'))
  const theft = browsing ? stealthPreview(state, npcId, 'theft') : undefined
  const items = browsing ? theftItems(state, npcId) : []
  const executor = (id: ID) => state.player.id === id ? state.player : state.npcs[id]
  const { min, max } = BALANCE.townJustice.guardResponse
  const nodeId = state.travel?.meeting?.jurisdictionId
  const jurisdiction = nodeId && (countryAt(state, nodeId)?.name ?? REGION_NAME[worldNode(state, nodeId).region])
  const combatRisk = bounty
    ? '只与通缉对象交战，卫兵不会参战，也不会产生袭击罚款。'
    : jurisdiction ? `卫兵不会赶来，但${jurisdiction}的通缉值将增加 ${BALANCE.townJustice.assaultSeverity}。当地声望、善恶和好感都会下降。`
    : `立即记下本城重罪罚款 ${ASSAULT_FINE} G，将有 ${min}～${max} 名卫兵协助目标迎战，治安越好，增援通常越多。善恶、声望和好感都会下降。无论胜败，欠款结清前再次入城都会受到拦截。`
  const liveCapture = bounty && Object.values(state.quests).find(quest =>
    quest.targetNpcId === npcId && quest.templateId === 'capture' && quest.status === 'accepted')
  const lethalRisk = liveCapture
    ? `击杀会使「${liveCapture.title}」失败。若要活捉，请从委托中发起拘捕。`
    : '目标死亡后无法复生，相关委托可能失败。'

  function ask(action: 'assault' | 'assassinate' | 'theft', itemId?: ID) {
    const label = { assault: '袭击', assassinate: '暗杀', theft: '偷窃' }[action]
    const check = action === 'assault' ? undefined : stealthPreview(state, npcId, action)
    const details = [bounty ? `通缉中 · 击杀后到${authority}酒馆领取 ${bounty.rewardGold} G 赏金。` : '未被通缉']
    if (check) details.push(`执行者 ${executor(check.actorId).name} · 成功率 ${check.chance}%`)
    if (action === 'theft' || !bounty && action === 'assassinate') details.push('成功会降低主角的善恶值。')
    if (action !== 'theft') details.push(lethalRisk)
    confirm({
      title: <>{label} · <CurrentName state={state} actor={npc} /></>,
      text: itemId ? `尝试偷取 1 件「${ITEMS[itemId].name}」，成功后放入主角背包。`
        : action === 'assassinate' ? '尝试暗杀。成功会立即杀死目标，不会惊动卫兵或产生罚款。'
        : '立刻发起战斗，可能杀死目标。请确认是否行动。',
      details,
      warning: action === 'assault' ? combatRisk : `失败将转为袭击。${combatRisk}`,
      label: `确认${label}`,
      run: () => send({ type: 'NPC_ACTION', action, npcId, itemId }),
    })
  }

  return <div className="npc-action-menu" role="group" aria-label={`对${npc.name}采取行动`}>
    {bounty && <p className="facility-meta"><span className="facility-gold">悬赏 {bounty.rewardGold} G</span>{authority}酒馆</p>}
    <div className="npc-action-buttons">
      <button className="facility-button" data-tone="danger" type="button" onClick={() => ask('assault')}>袭击</button>
      <button className="facility-button" data-tone="danger" type="button" disabled={!canSneak} onClick={() => ask('assassinate')}>暗杀</button>
      <button className="facility-button" data-tone="danger" type="button" aria-expanded={browsing}
        onClick={() => setBrowsing(!browsing)}>{browsing ? '收起' : '偷窃'}</button>
    </div>
    {!canSneak && <p className="facility-meta">暂无能执行潜行的正式队员。</p>}
    {browsing && <div className="npc-theft-list">
      <p className="facility-meta">只显示可偷取的背包物品。每次尝试偷取一件，失败会触发战斗。</p>
      {!items.length && <p className="facility-meta">背包中没有可偷取的物品。</p>}
      {items.map(([itemId, count]) => {
        const item = ITEMS[itemId]
        const reason = theftError(state, npcId, itemId)
        return <div key={itemId} className="npc-theft-item">
          <h4>{item.name} ×{count}</h4>
          <p className="facility-meta">{item.description} · 基础价格 {item.price} G</p>
          {theft && <p className="facility-meta">执行者 <CurrentName state={state} actor={executor(theft.actorId)} /> · 成功率 {theft.chance}%</p>}
          <button className="facility-button" type="button" data-tone="danger" disabled={!theft || Boolean(reason)}
            onClick={() => ask('theft', itemId)}>偷取一件</button>
          {reason && <p className="facility-meta">{reason}</p>}
        </div>
      })}
    </div>}
  </div>
}

// Only annotate a target's name when the quest already spells it out. Archived text stays unchanged.
export function QuestText({ state, quest, text }: { state: GameState; quest: Quest; text: string }) {
  const target = quest.targetNpcId && state.npcs[quest.targetNpcId]
  if (!target || (!activeQuest(quest) && quest.status !== 'offered') || !activeBounty(state, target.id)) return <>{text}</>
  const start = text.indexOf(target.name)
  if (start === -1) return <>{text}</>
  return <>{text.slice(0, start)}<NpcName name={target.name} wanted />{text.slice(start + target.name.length)}</>
}

export function BountyClaims({ state, send, onLocate }: { state: GameState; send?: Dispatch; onLocate: Locate }) {
  const pending = claimableBounties(state).filter(record => !send || record.townId === state.location.nodeId)
  if (!pending.length) return null
  return <section className="npc-bounty-list" aria-label="待领取赏金">
    <h3 className="facility-section-title">待领取赏金</h3>
    {pending.map(record => {
      const town = worldNode(state, record.townId)
      return <article key={record.id} className="facility-card">
        <div className="facility-card-head">
          <h4>{state.npcs[record.targetNpcId].name}</h4>
          <span className="facility-gold">{record.rewardGold} G</span>
        </div>
        <p className="facility-meta">{bountyAuthority(state, record)} · 前往{town.name}酒馆领取</p>
        {record.resolvedHour !== undefined && <p className="facility-meta">击杀日期 {dateText(record.resolvedHour, true)}</p>}
        <div className="facility-actions">
          {send && <button type="button" className="facility-button" data-tone="primary"
            onClick={() => send({ type: 'CLAIM_BOUNTY', bountyId: record.id })}>领取赏金</button>}
          <button type="button" className="facility-button" data-tone="quiet"
            onClick={() => onLocate(town.id)}>定位{town.name} <ArrowUpRight size={12} aria-hidden="true" /></button>
        </div>
      </article>
    })}
  </section>
}
