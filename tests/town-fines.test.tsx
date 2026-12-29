import { renderToStaticMarkup } from 'react-dom/server'
import { withLegacyChild } from './legacy-child'
import { describe, expect, it } from 'vitest'
import { BALANCE } from '../src/content/catalog'
import { dispatch, newGame } from '../src/core/game'
import type { Command, GameState } from '../src/core/types'
import { CONTENT_VERSION, decodeSave, importSave, SCHEMA_VERSION } from '../src/persistence/save'
import { validateGameState } from '../src/persistence/validate'
import { adulthoodHour, advanceDescendants } from '../src/systems/dynasty'
import { changeTownOwner, countryAt } from '../src/systems/politics'
import { ASSAULT_FINE, recordAssault } from '../src/systems/town-fines'
import { TownFines } from '../src/ui/TownFines'

function act(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(`${command.type} · ${result.error}`)
  return result.state
}

function fined(dynamicWorld = false) {
  const state = newGame({ name: '林间', origin: 'warrior', seed: 42, dynamicWorld })
  state.gold = 4000
  expect(recordAssault(state, 'home_aran')).toBeUndefined()
  return state
}

function travel(state: GameState, nodeId: string) {
  state.rngState = 123456789 // Keep this trip clear of hostile encounters.
  const trip = act(state, { type: 'TRAVEL_TO', nodeId })
  return trip.travel?.paused === 'merchant' ? act(trip, { type: 'CONTINUE_TRAVEL' }) : trip
}

const pay = (state: GameState, amount: number, townId = 'home') => act(state, { type: 'PAY_TOWN_FINE', townId, amount })
const gate = (state = fined()) => travel(travel(state, 'oak'), 'home')
const serialized = (state: GameState) => JSON.stringify({
  schemaVersion: SCHEMA_VERSION, contentVersion: CONTENT_VERSION, savedAt: new Date().toISOString(), state,
})
function reload(state: GameState) {
  const decoded = decodeSave(serialized(state))
  if (!decoded.ok) throw new Error(decoded.error)
  return decoded.value.state
}

describe('城镇重罪罚款及守卫', () => {
  it('调整门槛后，达到门槛才启动追缴，直到欠款还清', () => {
    const threshold = BALANCE.townJustice.enforcementThreshold
    try {
      BALANCE.townJustice.enforcementThreshold = ASSAULT_FINE * 2
      const state = fined()
      expect(state.townFines!.home.enforced).toBe(false)
      expect(gate(state).guard).toBeUndefined()
      recordAssault(state, 'home_tovin')
      expect(state.townFines!.home.enforced).toBe(true)
      const partial = reload(pay(state, 1999))
      expect(gate(partial).guard?.awaitingDecision).toBe(true)
      expect(gate(pay(partial, 1)).guard).toBeUndefined()
    } finally {
      BALANCE.townJustice.enforcementThreshold = threshold
    }
  })

  it.each([true, false])('同城累加，先还最早的罚单，等待与读档不会解除追缴，动态世界 %s', dynamic => {
    let state = fined(dynamic)
    expect(recordAssault(state, 'home_tovin')).toBeUndefined()
    const first = state.townFines!.home
    expect(first).toMatchObject({ enforced: true, outstanding: 2 * ASSAULT_FINE })
    expect(first.incidents).toHaveLength(2)
    state = reload(pay(state, 1600))
    expect(state.townFines!.home.incidents.map(item => item.paid)).toEqual([1000, 600])
    state = reload(act(state, { type: 'WAIT', days: 30 }))
    expect(state.townFines!.home).toMatchObject({ outstanding: 400, enforced: true })
    expect(state.gold).toBe(2400)
    expect(state.townFines?.oak).toBeUndefined()
  })

  it('别处可代缴，余额不足、重复、越界或非整数缴款完全拒绝', () => {
    const state = travel(fined(), 'oak')
    expect(state.guard).toBeUndefined()
    state.gold = 99
    for (const amount of [100, 0, -1, 0.5, NaN, Infinity, 1001]) {
      expect(dispatch(state, { type: 'PAY_TOWN_FINE', amount, townId: 'home' }).ok).toBe(false)
    }
    expect(state.gold).toBe(99)
    expect(state.townFines!.home.outstanding).toBe(1000)
    state.gold = 1050
    const paid = reload(pay(state, 1000))
    expect(paid.gold).toBe(50)
    expect(dispatch(paid, { type: 'PAY_TOWN_FINE', amount: 1, townId: 'home' }).ok).toBe(false)
    expect(travel(paid, 'home').guard).toBeUndefined()
  })

  it('进城卫兵暂停行动等待决定，部分缴纳后可折返，下次进城仍会拦截，缴清即时放行', () => {
    let state = gate()
    expect(state.guard).toMatchObject({ awaitingDecision: true, townOnly: true, to: 'home' })
    expect(state.combat?.source.type).toBe('guard')
    const guards = state.combat!.enemies
    expect(state.guard?.count).toBe(guards.length)
    expect(guards.length).toBeGreaterThanOrEqual(2)
    expect(guards.length).toBeLessThanOrEqual(5)
    expect(guards.every(unit => unit.enemyId === 'guard')).toBe(true)
    expect(new Set(guards.map(unit => unit.id)).size).toBe(guards.length)
    expect(dispatch(state, { type: 'COMBAT_TICK' }).ok).toBe(false)
    expect(dispatch(state, { type: 'WAIT', days: 1 }).ok).toBe(false)
    expect(dispatch(state, { type: 'PAY_FINE' }).ok).toBe(false)
    const markup = renderToStaticMarkup(<TownFines state={state} send={() => ({ ok: true })} />)
    for (const label of ['卫兵持续拦截', '迎战卫兵', '原路折返', '部分缴纳', '缴清重罪罚款', '阿兰']) expect(markup).toContain(label)
    state = pay(state, 900)
    expect(state.townFines!.home.enforced).toBe(true)
    expect(state.guard?.awaitingDecision).toBe(true)
    expect(state.guard?.count).toBe(guards.length)
    expect(state.combat!.enemies).toEqual(guards)
    state = reload(act(state, { type: 'RETREAT_TRAVEL' }))
    expect(state.location.nodeId).toBe('oak')
    expect(state.combat).toBeUndefined()
    state = travel(state, 'home')
    expect(state.guard?.awaitingDecision).toBe(true)
    const hour = state.worldHour
    state = reload(pay(state, 100))
    expect(state.worldHour).toBe(hour)
    expect(state.guard).toBeUndefined()
    expect(state.travel).toBeUndefined()
    expect(state.combat).toBeUndefined()
    expect(state.location.nodeId).toBe('home')
    expect(state.townFines!.home).toMatchObject({ enforced: false, outstanding: 0 })
    expect(gate(state).guard).toBeUndefined()
  })

  it.each(['attack', 'escape', 'surrender'] as const)('卫兵交战后仍欠款，再进城会重新拦截 · %s', action => {
    const stopped = gate()
    let state = act(stopped, { type: 'GUARD_BATTLE' })
    expect(state.combat!.enemies).toEqual(stopped.combat!.enemies)
    expect(dispatch(state, { type: 'PAY_TOWN_FINE', townId: 'home', amount: 1 }).ok).toBe(false)
    const guards = state.combat!.enemies
    state.rngState = 1
    for (const [index, guard] of guards.entries()) {
      const battle = state.combat!
      battle.readyQueue = [state.player.id]
      battle.allies[0].atb = 100
      if (action === 'attack') battle.enemies[index].hp = 1
      state = act(state, { type: 'COMBAT_ACTION', actorId: state.player.id, action, targetId: guard.id })
      if (action !== 'attack') break
    }
    state = reload(state)
    expect(state.townFines!.home.outstanding).toBe(1000)
    expect(state.guard).toBeUndefined()
    expect(state.combat).toBeUndefined()
    expect(state.wanted.river).toBe(0)
    expect((action === 'escape' ? travel(state, 'home') : gate(state)).guard?.awaitingDecision).toBe(true)
  })

  it('折返原城不能绕开值守，两地都欠款也可接受拘押结束拦截', () => {
    let state = travel(fined(), 'oak')
    recordAssault(state, 'oak_seren')
    state.gold = 0
    state = act(travel(state, 'home'), { type: 'RETREAT_TRAVEL' })
    expect(state.guard?.to).toBe('oak')
    state = act(state, { type: 'GUARD_DETENTION' })
    expect(state.location.nodeId).toBe('oak')
    expect(state.guard).toBeUndefined()
    expect(state.travel).toBeUndefined()
    expect(state.combat).toBeUndefined()
    expect(state.townFines!.oak.enforced).toBe(true)
    expect(state.townFines!.home.enforced).toBe(true)
  })

  it('当地罚款与原有辖区通缉分开结算，不可用罚款支付跳过其他拦截', () => {
    const state = travel(fined(), 'oak')
    state.wanted.river = 60
    const arriving = travel(state, 'home')
    expect(arriving.guard?.townOnly).toBe(false)
    const settled = pay(arriving, 1000)
    expect(settled.combat).toBeUndefined()
    expect(settled.guard?.to).toBe('home')
    expect(settled.guard?.count).toBe(arriving.combat!.enemies.length)
    expect(settled.wanted.river).toBe(60)
    const fighting = act(settled, { type: 'GUARD_BATTLE' })
    expect(fighting.combat!.enemies).toEqual(arriving.combat!.enemies)
    const admitted = act(settled, { type: 'PAY_FINE' })
    expect(admitted.guard).toBeUndefined()
    expect(admitted.wanted.river).toBe(0)
    expect(admitted.gold).toBe(settled.gold - 180)
  })

  it('易主后仍按每笔案发时的辖区入账，旧罚款不转给新领主', () => {
    const state = fined(true)
    state.location = { kind: 'town', nodeId: 'fern' }
    const resident = Object.values(state.npcs).find(npc => npc.nodeId === 'fern')!
    recordAssault(state, resident.id)
    const issuer = countryAt(state, 'fern')!
    expect(changeTownOwner(state, 'fern', 'cedar_concord')).toBe(true)
    const successor = countryAt(state, 'fern')!
    recordAssault(state, resident.id)
    const result = reload(pay(state, 1400, 'fern'))
    expect(result.townFines!.fern.jurisdictionId).toBe(issuer.id)
    expect(result.politics!.countries[issuer.id].treasury).toBe(issuer.treasury + 1000)
    expect(result.politics!.countries[successor.id].treasury).toBe(successor.treasury + 400)
    expect(result.townFines!.home.outstanding).toBe(1000)
  })

  it('继承只封存前代案件，不让新主角承担前代罚款', () => {
    let state = fined()
    state.houses.home = { purchasedHour: 0, storage: {} }
    state.partner = { npcId: 'home_tovin', sinceHour: 0, nodeId: 'home', lastContactDay: 0 }
    state.npcs.home_tovin.affinity = 85
    state = withLegacyChild(state, '秋草', 'ranger')
    const child = state.dynasty.children[0]
    state.worldHour = adulthoodHour(child)
    advanceDescendants(state)
    recordAssault(state, child.id)
    state = act(state, { type: 'RETIRE' })
    state = reload(act(state, { type: 'SUCCEED', childId: child.id }))
    expect(state.townFines).toBeUndefined()
    const archived = state.dynasty.archives[0].townFines!.home
    expect(archived.outstanding).toBe(2000)
    archived.enforced = false
    expect(validateGameState(state)).toBe(false)
  })

  it('拒绝余额、执法状态、原始司法辖区和收据被篡改的存档，并保留已有槽位', () => {
    const state = pay(fined(true), 650)
    const store = { getItem: () => '原有数据', setItem: () => { throw new Error('不应写入') } }
    const changes: ((game: GameState) => void)[] = [
      s => { delete s.townFines },
      s => { s.townFines!.home.outstanding++ },
      s => { s.townFines!.home.jurisdictionId = 'unknown' },
      s => { s.townFines!.home.enforced = false },
      s => { s.townFines!.home.incidents[0].amount = -1 },
      s => { s.townFines!.home.incidents[0].hour++ },
      s => { s.townFines!.home.incidents[0].paid = 1000 },
      s => { s.townFines!.home.incidents[0].targetId = 'unknown' },
      s => { s.history.at(-1)!.fineGold = 500 },
    ]
    for (const change of changes) {
      const broken = structuredClone(state)
      change(broken)
      expect(decodeSave(serialized(broken)).ok).toBe(false)
      expect(importSave('1', serialized(broken), true, store).ok).toBe(false)
    }
  })
})
