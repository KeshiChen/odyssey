import { describe, expect, it } from 'vitest'
import { itemPrice, marketTransactionTax } from '../src/core/economy'
import { dispatch, newGame } from '../src/core/game'
import { teachableSkills } from '../src/core/skill-learning'
import type { Command, GameState } from '../src/core/types'
import { borderQuote, fineCost, payFine, recordViolation, settleBorder, updateLaw, wantedAt } from '../src/systems/law'
import {
  actorIdentity, adjustCountryReputation, changeTownOwner, countryAt, diplomacyBetween, factionActions, inheritPoliticalIdentity,
  initializePolitics, tradeTaxAt, updatePoliticalResidence, validatePolitics,
} from '../src/systems/politics'
import { initializeWorldSimulation } from '../src/systems/world-events'

const create = (dynamicWorld = true) => newGame({ name: '照河', origin: 'warrior', seed: 1284, dynamicWorld })

function apply(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw new Error(result.error)
  return result.state
}

describe('P3 国家、文化和组织', () => {
  it('独立政治种子建立国境与文化，并保留五种实用外交状态', () => {
    const fresh = create(false)
    const before = fresh.rngState
    initializePolitics(fresh)
    initializeWorldSimulation(fresh)
    expect(fresh.rngState).toBe(before)
    expect(fresh.politics).toEqual(create().politics)
    expect(validatePolitics(fresh)).toBe(true)
    expect(Object.keys(fresh.politics!.countries)).toHaveLength(5)
    expect(Object.values(fresh.politics!.factions).every(faction => new Set(faction.territoryIds.map(id => countryAt(fresh, id)?.id)).size >= 2)).toBe(true)
    expect(new Set(Object.values(fresh.politics!.countries).flatMap(country => Object.values(country.diplomacy).map(relation => relation.status))))
      .toEqual(new Set(['friendly', 'neutral', 'hostile', 'war', 'truce']))
    expect(diplomacyBetween(fresh, 'iron_crown', 'oasis_compact')?.status).toBe('war')
    expect(countryAt(fresh, 'port')?.id).toBe(countryAt(fresh, 'harbor')?.id)
    expect(countryAt(fresh, 'port')?.id).not.toBe(countryAt(fresh, 'oak')?.id)
    expect(tradeTaxAt(fresh, 'iron')).toBeGreaterThan(tradeTaxAt(fresh, 'home'))
    expect(tradeTaxAt(create(false), 'iron')).toBe(0)
  })

  it('用入籍所在地续算居民的公民身份，同时保留其文化', () => {
    const state = create()
    const resident = state.npcs.home_tovin
    const identity = actorIdentity(state, resident.id)!
    const previousCulture = identity.cultureId
    identity.citizenshipId = 'oak_charter'
    resident.status = 'alive'
    resident.nodeId = 'iron'
    updatePoliticalResidence(state)
    expect(identity.residentCountryId).toBe('iron_crown')
    state.worldHour += 90 * 24
    updatePoliticalResidence(state)
    expect(identity.citizenshipId).toBe('iron_crown')
    expect(identity.cultureId).toBe(previousCulture)
    expect(identity.residenceSince).toBeUndefined()
  })

  it('随机世界按实际文化为居民选名，同城可有移居少数文化', () => {
    const state = newGame({ name: '照河', origin: 'warrior', worldMode: 'random', worldSize: 'small', worldSeed: 93085 })
    const politics = state.politics!
    expect(state.world).toBeDefined()
    const residents = Object.values(state.npcs)
    expect(new Set(residents.map(npc => npc.name)).size).toBe(residents.length)
    expect(residents.every(npc => politics.cultures[actorIdentity(state, npc.id)!.cultureId].namingPool
      .some(prefix => npc.name.startsWith(prefix)))).toBe(true)
    expect(residents.some(npc => actorIdentity(state, npc.id)?.citizenshipId !== countryAt(state, npc.homeNodeId)?.id)).toBe(true)
  })

  it('只有在组织据点加入、承办有实效的委托并提升位阶后才能学习组织能力', () => {
    let state = create()
    const factionId = 'lantern_guard'
    const skillId = state.politics!.factions[factionId].skillId
    const before = state.politics!.towns.home.security
    const funds = state.gold
    expect(factionActions(state, factionId).work).toBeDefined()
    state = apply(state, { type: 'FACTION_ACTION', factionId, action: 'join' })
    expect(factionActions(state, factionId).learn).toBeDefined()
    state = apply(state, { type: 'FACTION_ACTION', factionId, action: 'work' })
    expect(state.worldHour).toBe(6)
    expect(state.gold).toBeGreaterThan(funds)
    expect(state.politics!.towns.home.security).toBeGreaterThan(before)
    expect(state.politics!.orderChaos).toBeGreaterThan(0)
    expect(state.politics!.factionReputation[factionId]).toBe(10)
    state = apply(state, { type: 'FACTION_ACTION', factionId, action: 'leave' })
    state = apply(state, { type: 'FACTION_ACTION', factionId, action: 'join' })
    expect(factionActions(state, factionId).work).toBeDefined()
    state = apply(state, { type: 'WAIT', days: 2 })
    state = apply(state, { type: 'FACTION_ACTION', factionId, action: 'work' })
    expect(actorIdentity(state)?.memberships[factionId].rank).toBe('trusted')
    state.player.potential = 100
    const startHour = state.worldHour
    state = apply(state, { type: 'FACTION_ACTION', factionId, action: 'learn' })
    expect(state.player.potential).toBe(74)
    expect(state.worldHour - startHour).toBe(120)
    expect(state.player.skills).toContain(skillId)
    expect(state.politics!.countryReputation.oak_charter).toBe(0)
    expect(teachableSkills({ ...state, location: { kind: 'town', nodeId: 'oak' } }).map(skill => skill.id)).not.toContain(skillId)
    expect(validatePolitics(state)).toBe(true)
  })

  it('互助行动可同时增加善恶和偏向混沌，国家声望与地区声望各自记录', () => {
    let state = create()
    state.location = { kind: 'town', nodeId: 'oak' }
    state.inventory.herb = 2
    state = apply(state, { type: 'FACTION_ACTION', factionId: 'free_wayfarers', action: 'join' })
    state = apply(state, { type: 'FACTION_ACTION', factionId: 'free_wayfarers', action: 'work' })
    expect(state.alignment).toBeGreaterThan(0)
    expect(state.politics!.orderChaos).toBeLessThan(0)
    expect(state.inventory.herb).toBeUndefined()
    adjustCountryReputation(state, 'oak', 8)
    expect(state.politics!.countryReputation.oak_charter).toBe(8)
    expect(state.regionalReputation.river).toBe(0)
  })
})

describe('P3 独立司法辖区', () => {
  it('同案只结算一次，隐匿案件影响治安但不发出通缉', () => {
    const state = create()
    recordViolation(state, 'river', 0, '未发现', 'port', 'mail-run', 15)
    const incident = Object.values(state.politics!.cases)[0]
    expect(incident.discovered).toBe(false)
    expect(state.worldSimulation?.pending.port?.crime).toBe(1.5)
    expect(wantedAt(state, 'port')).toBe(0)
    recordViolation(state, 'river', 15, '发现', 'port', 'mail-run', 15)
    recordViolation(state, 'coast', 15, '再次处理同案', 'harbor', 'mail-run', 15)
    expect(Object.keys(state.politics!.cases)).toHaveLength(1)
    expect(Object.values(state.politics!.cases)[0].discovered).toBe(true)
    expect(state.worldSimulation?.pending.port?.crime).toBe(1.5)
    expect(wantedAt(state, 'harbor')).toBe(15)
    expect(wantedAt(state, 'oak')).toBe(0)
    expect(state.wanted.river).toBe(0)
    state.debts.oak_bill = { regionId: 'river', countryId: 'oak_charter', amount: 8, createdHour: 0, escalated: false }
    state.debts.port_bill = { regionId: 'river', countryId: 'tidal_league', amount: 13, createdHour: 0, escalated: false }
    expect(fineCost(state, 'river', 'port')).toBe(58)
    state.location = { kind: 'town', nodeId: 'harbor' }
    expect(payFine(state)).toBeUndefined()
    expect(state.debts.port_bill).toBeUndefined()
    expect(state.debts.oak_bill.amount).toBe(8)
    expect(wantedAt(state, 'port')).toBe(0)
  })

  it('边境关税由同行人员均摊，资金不足时不扣款，返籍免关税且可入境', () => {
    const state = apply(create(), { type: 'RECRUIT', npcId: 'home_tovin' })
    const partner = state.npcs.home_tovin
    partner.gold = 1
    const before = state.gold
    expect(borderQuote(state, 'oak', 'iron')).toMatchObject({ duty: 4, perPersonDuty: 2, affordable: false })
    expect(settleBorder(state, 'oak', 'iron')).toMatch(/各付 2 G/)
    expect(state.gold).toBe(before)
    expect(partner.gold).toBe(1)
    partner.gold = 10
    const treasury = countryAt(state, 'iron')!.treasury
    expect(settleBorder(state, 'oak', 'iron')).toBeUndefined()
    expect(state.gold).toBe(before - 2)
    expect(partner.gold).toBe(8)
    expect(countryAt(state, 'iron')!.treasury).toBe(treasury + 4)
    expect(borderQuote(state, 'iron', 'mesa').blocked).toBeDefined()
    actorIdentity(state)!.citizenshipId = 'iron_crown'
    state.questItems.package = { questId: 'package', itemId: 'contraband', count: 1 }
    expect(borderQuote(state, 'mesa', 'iron')).toMatchObject({ duty: 0, affordable: true, blocked: undefined, contraband: ['contraband'] })
  })

  it('买卖实际按国家税率入账，并保持城镇易主前的原司法记账', () => {
    const state = create()
    state.location = { kind: 'town', nodeId: 'iron' }
    state.gold = 1000
    const tax = marketTransactionTax(state, 'iron_sword', 'buy')
    const price = itemPrice(state, 'iron_sword', 'buy')
    const treasury = countryAt(state, 'iron')!.treasury
    expect(tax).toBeGreaterThan(0)
    const bought = apply(state, { type: 'BUY_ITEM', itemId: 'iron_sword' })
    expect(bought.gold).toBe(state.gold - price)
    expect(countryAt(bought, 'iron')!.treasury).toBe(treasury + tax)
    bought.debts.old_bill = { regionId: 'west', countryId: 'oak_charter', amount: 19, createdHour: 0, escalated: false }
    expect(changeTownOwner(bought, 'fern', 'cedar_concord')).toBe(true)
    expect(countryAt(bought, 'fern')?.id).toBe('cedar_concord')
    expect(fineCost(bought, 'west', 'fern')).toBe(0)
    expect(fineCost(bought, 'river', 'oak')).toBe(19)
    expect(validatePolitics(bought)).toBe(true)
  })

  it('既有地区通缉只迁移一次，保留原辖区而不会累加罚款', () => {
    const state = create(false)
    state.wanted.river = 40
    state.debts.bill = { regionId: 'river', amount: 10, createdHour: 0, escalated: false }
    expect(wantedAt(state, 'home')).toBe(40)
    initializePolitics(state)
    initializePolitics(state)
    expect(fineCost(state, 'river', 'home')).toBe(130)
    expect(wantedAt(state, 'port')).toBe(0)
    state.worldHour = 15 * 24
    updateLaw(state)
    updateLaw(state)
    expect(wantedAt(state, 'oak')).toBe(60)
    expect(wantedAt(state, 'port')).toBe(0)
    expect(state.wanted.river).toBe(40)
  })

  it('换代保留政治世界与祖辈案卷，但子辈不会继承罚款和秩序分', () => {
    const state = apply(create(), { type: 'FACTION_ACTION', factionId: 'lantern_guard', action: 'join' })
    recordViolation(state, 'river', 15, '第一代的案卷', 'home', 'repeatable')
    state.politics!.orderChaos = 22
    state.npcs.former = { ...state.npcs.home_aran, id: 'former' }
    const heirId = 'home_tovin'
    const heir = actorIdentity(state, heirId)
    const world = state.politics!.countries
    const oldIdentity = actorIdentity(state)
    delete state.npcs[heirId]
    state.dynasty.lineageId = 'next-generation'
    inheritPoliticalIdentity(state, 'former', heirId)
    expect(actorIdentity(state)).toBe(heir)
    expect(actorIdentity(state, 'former')).toBe(oldIdentity)
    expect(state.politics!.countries).toBe(world)
    expect(state.politics!.orderChaos).toBe(0)
    expect(wantedAt(state, 'home')).toBe(0)
    expect(Object.values(state.politics!.cases)[0].actorId).toBe('former')
    recordViolation(state, 'river', 15, '第二代的案卷', 'home', 'repeatable')
    expect(Object.keys(state.politics!.cases)).toHaveLength(2)
    expect(wantedAt(state, 'home')).toBe(15)
    expect(validatePolitics(state)).toBe(true)
  })

  it('经典存档继续按地区结算，并拒绝悬空的国境引用', () => {
    const classic = create(false)
    recordViolation(classic, 'river', 25, '经典案件')
    expect(classic.politics).toBeUndefined()
    expect(wantedAt(classic, 'port')).toBe(25)
    expect(wantedAt(classic, 'iron')).toBe(0)
    const broken = create()
    broken.politics!.towns.port.ownerCountryId = 'missing'
    expect(validatePolitics(broken)).toBe(false)
  })
})
