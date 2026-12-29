import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ITEMS } from '../src/content/catalog'
import { localQuote } from '../src/core/economy'
import { newGame } from '../src/core/game'
import { dateText } from '../src/core/shared'
import type { GameState } from '../src/core/types'
import { purchaseMarketIntel } from '../src/systems/market-intelligence'
import { initializeWorldSimulation } from '../src/systems/world-events'
import { Facilities } from '../src/ui/Facilities'
import { MarketIntel } from '../src/ui/MarketIntel'
import { worldNode } from '../src/world/access'

const preview = (): never => { throw Error('查看行情不能发起交易或查询') }
const facility = (state: GameState, screen: 'shop' | 'info') => renderToStaticMarkup(
  <Facilities screen={screen} state={state} send={preview} onLocate={preview} onLeave={preview} />,
)

describe('商铺与商品市场行情', () => {
  it.each([true, false])('动态模拟 %s 时，只有已购情报能显示异地报价，异地库存变化不刷新本地提示', dynamicWorld => {
    const state = newGame({ name: '行商', origin: 'warrior', seed: 42, dynamicWorld })
    expect(facility(state, 'info')).toContain('商品市场行情')
    const first = facility(state, 'shop')
    const { buy, sell } = localQuote(state, 'grain')
    expect(first).toContain('地区特产')
    expect(first).toContain(`买入价 ${buy} G · 卖出价 ${sell} G`)
    expect(first).not.toContain('上次行情')
    expect(first).not.toContain('异地参考收购')
    expect(purchaseMarketIntel(state, 'grain')).toBeUndefined()
    const after = facility(state, 'shop')
    const report = state.marketIntel![0]
    const best = report.towns.filter(row => row.nodeId !== 'home').sort((a, b) => b.sell - a.sell)[0]
    expect(after).toContain(`上次行情 · ${worldNode(state, best.nodeId).name} 收购 ${best.sell} G`)
    state.marketState[best.nodeId].grain = 900
    expect(facility(state, 'shop')).toBe(after)
  })

  it('丰收消息和实时供需标记随当地情况更新', () => {
    const state = newGame({ name: '行商', origin: 'warrior', seed: 42, dynamicWorld: true })
    state.worldSimulation!.events.push({ id: 'world-1', templateId: 'harvest', nodeId: 'home', status: 'active',
      startedHour: 0, expiresHour: 288, progress: 0 })
    initializeWorldSimulation(state)
    state.marketState.home.grain = 36
    const html = facility(state, 'shop')
    expect(html).toContain('本地行情')
    expect(html).toContain('谷场上铺满新粮')
    expect(html).toContain('过剩')
    expect(html).toContain('购买并装备')
  })

  it('大型随机世界的行情表分页展示含税报价、供应、地图定位和四种排序，购买后的新变化不会改变报告', () => {
    const state = newGame({ name: '行商', origin: 'warrior', seed: 42, worldMode: 'random', worldSize: 'large' })
    const agency = Object.values(state.world!.nodes).find(node => node.facilities.includes('info'))!
    state.location = { kind: 'town', nodeId: agency.id }
    expect(purchaseMarketIntel(state, 'salt')).toBeUndefined()
    const report = state.marketIntel![0]
    const markup = () => renderToStaticMarkup(<MarketIntel report={report} state={state} onLocate={preview} />)
    const html = markup()
    for (const label of [ITEMS.salt.name, '单价已含当地税费', dateText(report.hour, true), '买入价从低到高', '卖出价从高到低',
      '供应从短缺到过剩', '城镇名称', '下一页', '地图定位', '供应状况']) expect(html).toContain(label)
    expect(html.match(/scope="row"/g)).toHaveLength(8)
    const cheapest = report.towns.filter(row => row.stock > 0).sort((a, b) => a.buy - b.buy)[0]
    expect(html.split('<tbody>')[1]).toContain(`<th scope="row">${worldNode(state, cheapest.nodeId).name}`)
    expect(html).toContain(cheapest.status)
    expect(html).toContain(`买入价">${cheapest.buy} G`)
    state.marketState[cheapest.nodeId].salt = 0
    state.worldHour += 240
    expect(markup()).toBe(html)
  })
})
