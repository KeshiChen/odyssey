import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { classicStarterId } from '../src/content/bounties.json'
import { BALANCE, ITEMS } from '../src/content/catalog'
import { dispatch, newGame } from '../src/core/game'
import { tradeQuote } from '../src/systems/private-trade'
import { openNextMeeting } from '../src/systems/road-encounters'
import { Atlas } from '../src/ui/Atlas'
import { Facilities, Persona } from '../src/ui/Facilities'
import { PrivateTrade } from '../src/ui/PrivateTrade'
import { worldEdge } from '../src/world/access'
import type { GameState, ID } from '../src/core/types'

const start = () => newGame({ name: '晨星', origin: 'warrior', worldMode: 'classic', seed: 42 })
const noAction = (): never => { throw Error('浏览报价不应执行指令') }
const dialog = (state: GameState, partnerId: ID) => renderToStaticMarkup(
  <PrivateTrade state={state} partnerId={partnerId} send={noAction} close={noAction} />,
)
const atlas = (state: GameState) => renderToStaticMarkup(
  <Atlas state={state} selected="home" begin={noAction} select={noAction} send={noAction} visit={noAction} confirmTravel={noAction} />,
)

function onRoad() {
  const state = start()
  const from = 'oak'
  const to = 'home'
  const { hours } = worldEdge(state, from, to)!
  const elapsed = hours / 2
  state.quests = {}
  state.worldHour = elapsed
  state.location = { kind: 'travel', nodeId: from }
  state.travel = {
    path: [from, to], segments: [{ from, to, hours, elapsed, encounter: ['wolf'], resolved: false }],
    paused: 'road', edgeIndex: 0,
  }
  return state
}

describe('私人交易与旅途商贩界面', () => {
  it('广场与酒馆共用的居民卡为通缉者保留交易和原有互动，同行、拘押或敌对时不可交易', () => {
    const state = start()
    const npc = state.npcs[classicStarterId]
    const persona = () => renderToStaticMarkup(<Persona state={state} npc={npc} confirm={noAction} send={noAction} allowRecruit />)
    const square = renderToStaticMarkup(<Facilities state={state} screen="square" send={noAction} onLocate={noAction} onLeave={noAction} />)
    expect(square).toContain('>交易</button>')
    const html = persona()
    for (const name of ['通缉', '交谈', '交易', '袭击', '暗杀', '偷窃']) expect(html).toContain(name)
    state.eventFlags[`custody:${npc.id}`] = true
    expect(persona()).not.toContain('>交易</button>')
    delete state.eventFlags[`custody:${npc.id}`]
    npc.affinity = BALANCE.party.leaveAffinity
    expect(persona()).not.toContain('>交易</button>')
    npc.affinity = 20
    npc.status = 'party'
    state.partyIds.push(npc.id)
    expect(persona()).not.toContain('>交易</button>')
  })

  it('预览对方背包、装备对比、个人金币、队员选择与精确报价，不暴露委托物或改写存档', () => {
    const state = start()
    const npc = state.npcs[classicStarterId]
    const ally = state.npcs.home_aran
    state.gold = 460
    state.partyIds.push(ally.id)
    ally.status = 'party'
    ally.gold = 117
    npc.inventory = { iron_sword: 1, grain: 3, parcel: 1 }
    const before = structuredClone(state)
    const html = dialog(state, npc.id)
    const quote = tradeQuote(state, npc.id, state.player.id, 'iron_sword', 'buy')
    for (const label of [npc.name, npc.gender, npc.role, '通缉', `好感 ${npc.affinity}`, `对方持有 ${npc.gold} G`, '460 G',
      '背包', ally.name, '117 G', '交易队员', '购买', '出售', '购买并装备', '装备对比', ITEMS.iron_sword.description,
      ITEMS.grain.name, '×3', '交易数量', `单价 ${quote.unitPrice} G`, `合计 ${quote.unitPrice} G`, '确认交易', '离开']) {
      expect(html).toContain(label)
    }
    expect(html).not.toContain(ITEMS.parcel.name)
    expect(state).toEqual(before)
  })

  it('明确显示空货单、超出支付能力、背包容量及远程交易限制', () => {
    const state = start()
    const npc = state.npcs.home_aran
    npc.inventory = {}
    expect(dialog(state, npc.id)).toContain('对方暂无愿意出售的物品')
    npc.inventory = { grain: 4 }
    state.gold = 0
    expect(dialog(state, npc.id)).toContain('队员的金币不足')
    expect(dialog(state, npc.id)).toMatch(/disabled=""[^>]*>确认交易/)
    state.gold = 100
    state.inventory = { salt: BALANCE.economy.capacity }
    expect(dialog(state, npc.id)).toContain('背包已满')
    npc.nodeId = 'oak'
    expect(dialog(state, npc.id)).not.toContain(ITEMS.grain.name)
  })

  it('只允许和眼前的旅人交易，商人界面不会覆盖旅人', () => {
    const state = onRoad()
    const route = state.travel!
    const { from, to, hours, elapsed } = route.segments[0]
    const npc = state.npcs.home_aran
    npc.status = 'travel'
    npc.activity = { kind: 'travel', path: [to, from], edgeIndex: 0, purpose: 'trade', arrivalHour: hours }
    route.metIds = [npc.id]
    route.waiting = [{ id: 'meeting', hour: elapsed, from, to, npcId: npc.id, jurisdictionId: to, playerElapsed: elapsed, npcElapsed: elapsed, kind: 'meeting' }]
    expect(openNextMeeting(state)).toBe(true)
    const html = atlas(state)
    expect(html).toContain('>交易</button>')
    expect(html).not.toContain('查看商品')
    expect(dialog(state, 'home_olia')).not.toContain('交易队员')
  })

  it('临时商人展示求购限额和预算，默认进入出售，提供打劫和偷窃而不显示居民专属选项', () => {
    const result = dispatch(newGame({ name: '晨星', origin: 'warrior', worldMode: 'classic', seed: 21 }), { type: 'TRAVEL_TO', nodeId: 'oak' })
    if (!result.ok) throw Error(result.error)
    const state = result.state
    const merchant = state.travel?.merchant
    if (!merchant?.request) throw Error('测试种子没有求购商人')
    const { itemId, remaining } = merchant.request
    state.inventory = { [itemId]: remaining + 1 }
    const before = structuredClone(state)
    const html = atlas(state)
    for (const label of [merchant.name, merchant.description, `商人持有 ${merchant.gold} G`, ITEMS[itemId].name, `还收 ${remaining} 件`,
      '>交易</button>', '查看商品', '>打劫</button>', '>偷窃</button>', '继续旅行', 'data-meeting="true"']) expect(html).toContain(label)
    for (const action of ['招募', '交谈', '暗杀', '袭击', '迎战']) expect(html).not.toContain(action)
    const preview = dialog(state, merchant.id)
    expect(preview).toContain('aria-pressed="true">出售')
    expect(preview).toContain(`×${remaining}`)
    expect(preview).not.toContain('购买并装备')
    expect(state).toEqual(before)
  })
})
