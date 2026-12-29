import { describe, expect, it } from 'vitest'
import { withLegacyChild } from './legacy-child'
import rules from '../src/content/bounties.json'
import { advanceTime, dispatch, newGame } from '../src/core/game'
import type { Command, GameState, Quest } from '../src/core/types'
import { CONTENT_VERSION, decodeSave, importSave, saveGame, SCHEMA_VERSION } from '../src/persistence/save'
import { activeBounty, bountyAuthority, claimableBounties, initializeBounties, registerCaptureOffer, resolveBountyDeath } from '../src/systems/bounties'
import { adulthoodHour, advanceDescendants } from '../src/systems/dynasty'
import { loseCompanion } from '../src/systems/life'
import { changeTownOwner, countryAt } from '../src/systems/politics'
import { refreshOffers } from '../src/systems/quests'

const targetId = rules.classicStarterId
const start = (dynamicWorld = true, seed = 1) => newGame({ name: '逐风', origin: 'warrior', seed, dynamicWorld })

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(result.error)
  return result.state
}

function load(state: GameState) {
  const raw = { savedAt: '2026-12-16T00:00:00Z', contentVersion: CONTENT_VERSION, schemaVersion: SCHEMA_VERSION, state }
  const decoded = decodeSave(JSON.stringify(raw))
  if (!decoded.ok) throw new Error(decoded.error)
  return decoded.value.state
}

function at(state: GameState, nodeId: string) {
  state.location = { kind: 'town', nodeId }
  state.recentTown = nodeId
}

function assassinate(state: GameState, npcId = targetId) {
  state.rngState = 1 // The next draw is below even the minimum success chance.
  return play(state, { type: 'NPC_ACTION', action: 'assassinate', npcId })
}

function finishFight(state: GameState) {
  const target = state.combat!.enemies[0]
  expect(target.npcId).toBeTruthy()
  state.combat!.readyQueue = ['player']
  target.hp = 1
  return play(state, { type: 'COMBAT_ACTION', action: 'attack', actorId: 'player', targetId: target.id })
}

function acceptCapture() {
  const state = start()
  const offer = Object.values(state.quests).find(quest => quest.templateId === 'capture')!
  at(state, offer.originNodeId)
  const ready = play(state, { type: 'ACCEPT_QUEST', questId: offer.id })
  at(ready, offer.targetNodeId)
  return { state: ready, quest: ready.quests[offer.id], npcId: offer.targetNpcId! }
}

describe('P4.2.2 独立通缉登记', () => {
  it('截止时刻不能开始注定过期的拘捕，仍可在截止前一小时完成', () => {
    const { state, quest, npcId } = acceptCapture()
    quest.deadlineHour = state.worldHour
    const command = { type: 'QUEST_OBJECTIVE', questId: quest.id } as const
    const before = structuredClone(state)
    expect(dispatch(state, command)).toEqual({ ok: false, error: '委托剩余时间不足以完成拘捕。' })
    expect(state).toEqual(before)
    quest.deadlineHour++
    const finished = finishFight(play(state, command))
    expect(finished.quests[quest.id].status).toBe('objectiveComplete')
    expect(finished.eventFlags['custody:' + npcId]).toBe(true)
    expect(activeBounty(finished, npcId)).toBeUndefined()
  })

  it.each([true, false])('世界模拟 %s 时开局已通缉，刷新公告、过期和再次发布均不改原签发地与赏格', dynamic => {
    const state = start(dynamic)
    const original = structuredClone(activeBounty(state, targetId)!)
    expect(original).toMatchObject({
      id: `bounty/${targetId}`, targetNpcId: targetId, rewardGold: rules.starterGold, townId: 'home',
      jurisdictionId: countryAt(state, 'home')?.id ?? 'river', status: 'active', issuedHour: 0,
    })
    expect(Object.values(state.quests).every(quest => quest.status === 'offered')).toBe(true)
    const capture = Object.values(state.quests).find(quest => quest.templateId === 'capture')!
    registerCaptureOffer(state, { ...capture, originNodeId: 'oak', targetNpcId: targetId, rewardGold: 399 })
    const posted = structuredClone(activeBounty(state, capture.targetNpcId!)!)
    advanceTime(state, capture.offerExpiryHour + 1)
    refreshOffers(state)
    expect(state.quests[capture.id]).toBeUndefined()
    expect(activeBounty(state, targetId)).toEqual(original)
    expect(activeBounty(state, capture.targetNpcId!)).toEqual(posted)
    expect(load(state).bounties).toEqual(state.bounties)
  })

  it.each(['classic', 'random'] as const)('%s 世界按种子稳定抽样，不会通缉所有负善恶居民', worldMode => {
    const init = () => newGame({ name: '秋林', origin: 'warrior', worldMode, worldSize: 'small', seed: 3 })
    const state = init()
    expect(state.bounties).toEqual(init().bounties)
    expect(Object.values(state.bounties!).some(entry => entry.townId === state.location.nodeId)).toBe(true)
    expect(Object.values(state.npcs).some(npc => npc.recruitable && npc.alignment < 0 && !activeBounty(state, npc.id))).toBe(true)
    for (const quest of Object.values(state.quests)) {
      if (quest.templateId === 'capture') expect(activeBounty(state, quest.targetNpcId!)).toBeDefined()
    }
    const seed = state.rngState
    initializeBounties(state)
    expect(state.rngState).toBe(seed)
  })

  it('未接委托时异地击杀通缉犯，原发布地易主后仍只可在当地领一次，队员均分', () => {
    let state = start()
    const warrant = activeBounty(state, targetId)!
    const authority = bountyAuthority(state, warrant)
    const claim = { type: 'CLAIM_BOUNTY', bountyId: warrant.id } as const
    expect(dispatch(state, claim).ok).toBe(false)
    state.npcs[targetId].nodeId = 'oak'
    at(state, 'oak')
    const { gold } = state
    const possessions = structuredClone(state.npcs[targetId].inventory)
    state = play(state, { type: 'NPC_ACTION', action: 'assault', npcId: targetId })
    expect(state.combat!.enemies).toHaveLength(1)
    expect(state.combat!.source).toMatchObject({ type: 'assault', wanted: true })
    state = finishFight(state)
    expect(state.combat).toBeUndefined()
    expect(state.townFines).toBeUndefined()
    expect(state.gold).toBe(gold)
    expect(state.npcs[targetId]).toMatchObject({ alive: false, status: 'dead', hp: 0, inventory: possessions })
    expect(activeBounty(state, targetId)).toBeUndefined()
    expect(claimableBounties(state)).toEqual([{ ...warrant, status: 'claimable', resolvedHour: 0 }])
    const notification = state.history.find(event => event.type === 'BountyClaimable')!.text
    for (const part of [authority, '溪桥村酒馆', state.npcs[targetId].name, `${warrant.rewardGold} G`]) expect(notification).toContain(part)
    expect(dispatch(state, claim).ok).toBe(false)
    const newOwner = Object.keys(state.politics!.countries).find(id => id !== warrant.jurisdictionId)!
    expect(changeTownOwner(state, 'home', newOwner)).toBe(true)
    state = load(state)
    at(state, 'home')
    expect(bountyAuthority(state, claimableBounties(state)[0])).toBe(authority)
    expect(dispatch(state, { ...claim, bountyId: '不存在' }).ok).toBe(false)
    state = play(state, { type: 'RECRUIT', npcId: 'home_aran' })
    const heroGold = state.gold
    const allyGold = state.npcs.home_aran.gold
    state = load(play(state, claim))
    expect(state.gold).toBe(heroGold + warrant.rewardGold / 2)
    expect(state.npcs.home_aran.gold).toBe(allyGold + warrant.rewardGold / 2)
    expect(state.bounties![targetId]).toMatchObject({ status: 'claimed', claimedHour: state.worldHour })
    expect(dispatch(state, claim).ok).toBe(false)
    expect(claimableBounties(state)).toEqual([])
  })

  it('暗杀通缉对象使活捉委托终止，只产生一份待领赏金，重复死亡不重复结算', () => {
    const { state, quest, npcId } = acceptCapture()
    const next = assassinate(state, npcId)
    expect(next.quests[quest.id]).toMatchObject({ status: 'abandoned', settled: true })
    expect(next.combat).toBeUndefined()
    expect(next.gold).toBe(state.gold)
    expect(next.eventFlags[`custody:${npcId}`]).toBeUndefined()
    loseCompanion(next, npcId, '重复死亡', true)
    resolveBountyDeath(next, npcId, true)
    expect(next.history.filter(event => event.type === 'BountyClaimable')).toHaveLength(1)
    at(next, quest.originNodeId)
    expect(dispatch(next, { type: 'REPORT_QUEST', questId: quest.id }).ok).toBe(false)
    expect(claimableBounties(load(next))).toHaveLength(1)
  })

  it('活捉时取消通缉令，按原委托领取报酬，不能另领击杀赏金', () => {
    const { state, quest, npcId } = acceptCapture()
    const warrant = activeBounty(state, npcId)!
    const next = load(finishFight(play(state, { type: 'QUEST_OBJECTIVE', questId: quest.id })))
    expect(next.npcs[npcId]).toMatchObject({ alive: true, hp: 1 })
    expect(next.eventFlags[`custody:${npcId}`]).toBe(true)
    expect(next.bounties![npcId].status).toBe('cancelled')
    expect(next.quests[quest.id].status).toBe('objectiveComplete')
    at(next, quest.originNodeId)
    const reported = play(next, { type: 'REPORT_QUEST', questId: quest.id })
    expect(reported.gold).toBe(next.gold + quest.rewardGold)
    at(reported, warrant.townId)
    expect(dispatch(reported, { type: 'CLAIM_BOUNTY', bountyId: warrant.id }).ok).toBe(false)
  })

  it('按黑市暗杀委托的专用目标结算时，不叠加独立赏金', () => {
    let state = start(false)
    const offer = Object.values(state.quests).find(q => q.illegal)!
    Object.assign(offer, { templateId: 'assassination', targetNpcId: targetId, targetNodeId: 'home', itemId: undefined })
    state.alignment = -25
    at(state, offer.originNodeId)
    state = play(state, { type: 'ACCEPT_QUEST', questId: offer.id })
    at(state, offer.targetNodeId)
    state = play(state, { type: 'QUEST_OBJECTIVE', questId: offer.id })
    expect(state.npcs[targetId].alive).toBe(false)
    expect(state.bounties![targetId].status).toBe('cancelled')
    expect(claimableBounties(load(state))).toHaveLength(0)
    at(state, offer.originNodeId)
    const before = state.gold
    state = play(state, { type: 'REPORT_QUEST', questId: offer.id })
    expect(state.gold).toBe(before + offer.rewardGold)
    at(state, 'home')
    expect(dispatch(state, { type: 'CLAIM_BOUNTY', bountyId: state.bounties![targetId].id }).ok).toBe(false)
  })

  it('自然死亡和与玩家无关的死亡均注销通缉且不会变为可领', () => {
    const state = start()
    state.npcs[targetId].lifespanHour = 24
    advanceTime(state, 24)
    expect(state.bounties![targetId]).toMatchObject({ status: 'cancelled', resolvedHour: 24 })
    const other = Object.values(state.bounties!).find(entry => entry.status === 'active')!
    loseCompanion(state, other.targetNpcId, '因病去世')
    resolveBountyDeath(state, targetId, true)
    expect(claimableBounties(load(state))).toEqual([])
    expect(state.history.some(event => event.type === 'BountyClaimable')).toBe(false)
  })

  it('v0.6.0 未登记的存档优先从已接拘捕委托恢复赏格和原签发地', () => {
    const { state, quest, npcId } = acceptCapture()
    const competing: Quest = { ...quest, id: 'other', originNodeId: 'home', rewardGold: 480, status: 'offered' }
    state.quests = { other: competing, ...state.quests }
    delete state.bounties
    const loaded = load(state)
    expect(loaded.quests).toEqual(state.quests)
    expect(loaded.rngState).toBe(state.rngState)
    expect(activeBounty(loaded, npcId)).toMatchObject({
      townId: quest.originNodeId, jurisdictionId: countryAt(state, quest.originNodeId)!.id,
      rewardGold: Math.max(rules.minimumGold, Math.min(rules.maximumGold, quest.rewardGold)),
    })
    expect(load(loaded).bounties).toEqual(loaded.bounties)
  })

  it('换代保留可领取记录、已付记录及其他居民的通缉令', () => {
    let state = start(false)
    state.houses.home = { purchasedHour: 0, storage: {} }
    state.partner = { npcId: 'home_aran', sinceHour: 0, nodeId: 'home', lastContactDay: 0 }
    state.npcs.home_aran.affinity = 80
    state = withLegacyChild(state, '流光', 'mage')
    const child = state.dynasty.children[0]
    state.worldHour = adulthoodHour(child)
    advanceDescendants(state)
    const entry = activeBounty(state, targetId)!
    state = play(assassinate(state), { type: 'CLAIM_BOUNTY', bountyId: entry.id })
    const other = Object.values(state.bounties!).find(record => record.status === 'active')!
    at(state, state.npcs[other.targetNpcId].nodeId)
    state = assassinate(state, other.targetNpcId)
    const prior = structuredClone(state.bounties)
    expect(claimableBounties(state)).toHaveLength(1)
    const retired = play(state, { type: 'RETIRE' })
    const heir = load(play(retired, { type: 'SUCCEED', childId: child.id }))
    for (const [id, record] of Object.entries(prior!)) expect(heir.bounties![id]).toEqual(record)
    expect(dispatch(heir, { type: 'CLAIM_BOUNTY', bountyId: entry.id }).ok).toBe(false)
    at(heir, other.townId)
    expect(play(heir, { type: 'CLAIM_BOUNTY', bountyId: other.id }).gold).toBe(heir.gold + other.rewardGold)
  })

  it('拒绝伪造的引用、金额、历史收据和生命周期，不能覆盖原槽位', () => {
    const earned = assassinate(start())
    const paid = play(earned, { type: 'CLAIM_BOUNTY', bountyId: earned.bounties![targetId].id })
    let raw = ''
    const store = { getItem: () => raw || null, setItem: (_: string, value: string) => { raw = value } }
    expect(saveGame('1', paid, false, store).ok).toBe(true)
    const original = raw
    const invalid: ((s: GameState) => void)[] = [
      s => { delete s.bounties },
      s => { s.bounties!.other = s.bounties![targetId] },
      s => { s.bounties![targetId].id = 'duplicate' },
      s => { s.bounties![targetId].townId = 'cave' },
      s => { s.bounties![targetId].jurisdictionId = 'absent' },
      s => { s.bounties![targetId].targetNpcId = 'missing' },
      s => { s.bounties![targetId].rewardGold++ },
      s => { s.bounties![targetId].rewardGold = -5 },
      s => { s.bounties![targetId].issuedHour = s.worldHour + 1 },
      s => { s.bounties![targetId].resolvedHour = -1 },
      s => { s.bounties![targetId].claimedHour = s.worldHour + 1 },
      s => { s.bounties![targetId].status = 'claimable'; delete s.bounties![targetId].claimedHour },
      s => { s.history = s.history.filter(e => e.type !== 'BountyClaimed') },
      s => { s.history.push(s.history.find(e => e.type === 'BountyClaimable')!) },
    ]
    for (const change of invalid) {
      const file = JSON.parse(original)
      change(file.state)
      expect(importSave('1', JSON.stringify(file), true, store).ok, String(change)).toBe(false)
      expect(raw).toBe(original)
    }
  })
})
