// npm run audit:markets — the simulation and the sampling route share no RNG.
import { BALANCE } from '../src/content/catalog'
import rules from '../src/content/commodity-market.json'
import { equilibriumStock, isCommodity, localQuote, supplyStatus } from '../src/core/economy'
import { newGame } from '../src/core/game'
import { advanceTime } from '../src/core/time'
import type { GameState, Segment } from '../src/core/types'
import { decodeSave, saveGame } from '../src/persistence/save'
import { borderRestriction } from '../src/systems/law'
import { roadMerchantOffer } from '../src/systems/road-merchants'
import { worldEdges, worldNodes } from '../src/world/access'
import { pick, randomStream, streamSeed } from '../src/world/generation-rng'

const { daysPerYear, daysPerMonth, hoursPerDay } = BALANCE.time
const years = 10
const seed = 42
const round = (x: number) => +x.toFixed(3)
const bytes = (text: string) => new TextEncoder().encode(text).length
type Counts = Record<string, number>
function count(hist: Counts, key: string | number) { hist[key] = (hist[key] ?? 0) + 1 }

function checkpoint(state: GameState) {
  let data = ''
  const saved = saveGame('1', state, false, { getItem: () => null, setItem: (_, file) => { data = file } })
  if (!saved.ok || !decodeSave(data).ok) throw Error('经济模拟存档无法读写')
  return { file: bytes(data), markets: bytes(JSON.stringify([state.marketState, state.commodityMarket])) }
}

// A virtual traveller samples one connected town road at a time. Reuse actual
// midpoint generation, legal departures and cooldowns without interfering with
// the stationary player's finances, health, combat, quest log or save file.
function merchantProbe(state: GameState) {
  const roll = randomStream(streamSeed(seed, 'audit-route'))
  const roads = worldEdges(state).filter(({ a, b }) => worldNodes(state)[a].kind === 'town' && worldNodes(state)[b].kind === 'town')
  let at = state.location.nodeId
  let nextHour = 0, lastMerchantHour: number | undefined, leg: Segment | undefined
  const stats = { crossings: 0, meetings: 0, kinds: {} as Counts }
  function sample() {
    while (nextHour < state.worldHour + hoursPerDay) {
      if (!leg) {
        const choices = roads.filter(({ a, b }) => (a === at || b === at) && !borderRestriction(state, at, at === a ? b : a))
        if (!choices.length) { nextHour += hoursPerDay; continue }
        const { a, b, hours } = pick(choices, roll)
        leg = { from: at, to: at === a ? b : a, hours, elapsed: hours / 2, encounter: [], resolved: false }
        nextHour += hours / 2
      } else {
        stats.crossings++
        const merchant = roadMerchantOffer({ ...state, lastMerchantHour, worldHour: nextHour }, leg)
        if (merchant) {
          lastMerchantHour = nextHour
          stats.meetings++
          count(stats.kinds, merchant.kind)
        }
        at = leg.to
        nextHour += leg.hours / 2
        leg = undefined
      }
    }
  }
  return { sample, stats }
}

function simulate(size: 'classic' | 'small' | 'standard' | 'large', initialChaos?: number) {
  const state = newGame({ name: '账房', origin: 'warrior', seed, dynamicWorld: true,
    ...(size === 'classic' ? { worldMode: 'classic' as const } : { worldMode: 'random' as const, worldSize: size, initialChaos }) })
  if (state.settings.worldFallback) throw Error('世界生成回退')
  const before = checkpoint(state)
  const probe = merchantProbe(state)
  const towns = Object.values(worldNodes(state)).filter(node => node.facilities.includes('shop')).map(node => ({
    node, goods: [...new Set([...Object.keys(state.marketState[node.id]), ...rules.staples])]
      .filter(id => isCommodity(state, id)).map(id => ({
        id, base: equilibriumStock(state, node, id), run: 0, dry: 0, previous: 0, recoveryDay: 0, war: false,
      })),
  }))
  const prices: Record<string, { n: number; buy: number; sell: number }> = {}
  function price(group: string, buy: number, sell: number) {
    const totals = prices[group] ??= { n: 0, buy: 0, sell: 0 }
    totals.n++
    totals.buy += buy
    totals.sell += sell
  }
  const inventory: Counts = {}, supply: Counts = {}
  let longestRun: { town: string; item: string; from: number; until: number } | undefined
  let reversals = 0, dry = 0, longestDry = 0
  let n = 0, shortages = 0, completed = 0, exposure = 0, longest = 0, recoveries = 0, recoveryDays = 0
  let min = Infinity, max = 0, maxRatio = 0, minSell = Infinity, maxSell = 0, relativeChange = 0, pairs = 0
  const start = performance.now()
  let engineMs = 0
  for (let day = 1; day <= years * daysPerYear; day++) {
    probe.sample()
    const t = performance.now()
    advanceTime(state, hoursPerDay)
    engineMs += performance.now() - t
    if (state.worldHour !== day * hoursPerDay) throw Error('模拟提前结束')
    const atWar = new Set(state.warfare!.wars.flatMap(w => w.phase === 'ended' ? [] : [w.attackerId, w.defenderId]))
    for (const { node, goods } of towns) {
      const war = atWar.has(state.politics!.towns[node.id].ownerCountryId)
      const shop = state.marketState[node.id]
      for (const row of goods) {
        const { id, base } = row
        const units = shop[id]
        const { buy, sell } = localQuote(state, id, node.id)
        if (!Number.isSafeInteger(units) || units < 0 || units > rules.maxStock ||
            !Number.isSafeInteger(sell) || !Number.isSafeInteger(buy) || sell < 1 || sell >= buy) {
          throw Error(`${size} 第${day}日 ${node.id}/${id} 库存或价格异常`)
        }
        // Sample the reverse leg at the actual post-purchase stock level.
        if (units > 0 && day % daysPerMonth === 0) {
          const reduced = { ...state, marketState: { ...state.marketState, [node.id]: { ...shop, [id]: units - 1 } } }
          if (localQuote(reduced, id, node.id).sell >= buy) throw Error(`${node.id}/${id} 同店往返套利`)
          reversals++
        }
        if (units === 0) {
          dry++
          longestDry = Math.max(longestDry, ++row.dry)
        } else row.dry = 0
        n++
        price(node.region, buy, sell)
        price(war ? 'war' : 'peace', buy, sell)
        price('year' + Math.ceil(day / daysPerYear), buy, sell)
        min = Math.min(min, buy)
        max = Math.max(max, buy)
        minSell = Math.min(minSell, sell)
        maxSell = Math.max(maxSell, sell)
        maxRatio = Math.max(maxRatio, units / base)
        if (row.previous) {
          relativeChange += Math.abs(buy / row.previous - 1)
          pairs++
        }
        row.previous = buy
        count(inventory, units)
        count(supply, supplyStatus(units, base))
        // Track runs by shop and commodity. Durations exclude still-open runs.
        if (!war && row.war && row.run) row.recoveryDay = day
        if (units < rules.bands[1] * base) {
          row.run++
          shortages++
          if (row.run > longest) {
            longest = row.run
            longestRun = { town: node.id, item: id, from: day - row.run + 1, until: day }
          }
        } else if (row.run) {
          completed++
          exposure += row.run
          row.run = 0
          if (!war && row.recoveryDay) {
            recoveries++
            recoveryDays += day - row.recoveryDay + 1
          }
          row.recoveryDay = 0
        }
        if (war) row.recoveryDay = 0
        row.war = war
      }
    }
  }
  const elapsedMs = performance.now() - start
  const after = checkpoint(state)
  const open = towns.flatMap(({ node, goods }) => goods.filter(g => g.run > 0).map(g => [node.id, g.id, g.run]))
  return {
    size, initialChaos, seed, years, towns: towns.length, observations: n,
    engineMs: Math.round(engineMs), elapsedMs: Math.round(elapsedMs), before, after,
    prices: Object.fromEntries(Object.entries(prices).map(([group, v]) =>
      [group, { n: v.n, buy: round(v.buy / v.n), sell: round(v.sell / v.n) }])),
    buyRange: [min, max], sellRange: [minSell, maxSell], dailyChangePct: round(100 * relativeChange / pairs),
    dryPct: round(100 * dry / n), longestDry, reversals, longestRun,
    inventory, maxRatio: round(maxRatio), supply, shortagePct: round(100 * shortages / n),
    completed, meanShortageDays: completed ? round(exposure / completed) : null, longest,
    open: open.length, longestOpen: open.sort((a, b) => Number(b[2]) - Number(a[2])).slice(0, 3),
    postwarRecoveries: recoveries, meanPostwarDays: recoveries ? round(recoveryDays / recoveries) : null,
    merchants: { ...probe.stats, pct: round(100 * probe.stats.meetings / probe.stats.crossings) },
  }
}

for (const [size, chaos] of [['classic'], ['small', 0], ['standard', 50], ['large', 100]] as const) {
  console.log(JSON.stringify(simulate(size, chaos)))
}
