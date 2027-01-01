import { describe, expect, it } from 'vitest'
import {
  CONTENT_PROVENANCE, DUNGEON_LAYOUTS, ITEMS, NODES, ORIGINS, PACKS, REGIONS, SKILLS, edgeBetween, shortestPath,
} from '../src/content/catalog'
import { buildContentCatalog } from '../src/content/content-packs'
import type { ContentSections } from '../src/content/content-packs'
import { FACTION_CHARTERS } from '../src/world/politics-content'

const references = { startNodeId: 'home', originIds: ['warrior'], spellIds: ['ward'] }
const home = {
  id: 'home', name: '溪桥村', description: '测试村落', kind: 'town', region: 'river',
  x: 100, y: 100, danger: 0, facilities: ['shop', 'training'],
}
const basicItem = { id: 'herb', name: '药草', description: '用以治疗', type: 'consumable', price: 4, hp: 10 }
const base: ContentSections = {
  regions: { river: { id: 'river', name: '河谷', description: '测试地域' } },
  nodes: [home], items: [basicItem],
  npcs: ['a', 'b', 'c'].map(id => ({
    id, name: '旅人', gender: '女', homeNodeId: 'home', origin: 'warrior', role: '向导',
    recruitable: id !== 'c', personality: ['正直', '重情'], alignment: 0, preferredItem: 'herb', dialogue: '启程吧。',
  })),
}
const dungeonNode = {
  id: 'new_cave', name: '雾洞', description: '名不见经传的小洞', kind: 'dungeon', region: 'river',
  x: 300, y: 300, danger: 1, facilities: [], floors: 1,
}
const newEnemy = {
  id: 'fog_wolf', name: '雾狼', hp: 20, agi: 8, attack: 6, defense: 1, magicDefense: 1, xp: 5, gold: 2,
  drop: { itemId: 'herb', chance: .5 },
}
const openRows = [
  '############',
  '#<.........#',
  '#..........#',
  '#..H.......#',
  '#..........#',
  '#.....B....#',
  '#..........#',
  '#......Q...#',
  '#..........#',
  '#..........#',
  '#..........#',
  '############',
]
const mapPack = {
  id: 'wall-map', formatVersion: 1, nodes: [dungeonNode], edges: [{ a: 'home', b: 'new_cave', hours: 24, risk: .1 }],
  dungeons: { new_cave: [{ name: '初阶', rows: openRows, boss: 'fog_wolf' }] },
}
const enemyPack = { id: 'fog-fiends', formatVersion: 1, enemies: [newEnemy] }

function merge(...data: unknown[]) {
  return buildContentCatalog(base, data.map((data, index) => ({ path: `pack-${index}.json`, data })), references)
}

describe('课程职业与收费配置', () => {
  const technique = {
    id: 'fog_guard', name: '雾中御守', kind: 'physical', description: '迎击来敌。',
    learnCost: 12, resourceType: 'sp', resourceCost: 5, cooldown: 1, targetMode: 'self',
    effects: [{ kind: 'ward', target: 'self', power: 2 }],
  }
  function load(terms: object) {
    const data = { id: 'mist', formatVersion: 1, skills: [{ ...technique, ...terms }] }
    return buildContentCatalog(base, [{ path: 'mist.json', data }], { ...references, originIds: ['warrior', 'ranger'] })
      .skills.fog_guard
  }

  it('原版、扩展与组织课程逐项明确擅长职业或通用学习', () => {
    for (const skill of Object.values(SKILLS)) {
      const origins = skill.nativeOrigins ?? []
      expect(origins.length > 0, skill.id).toBe(!skill.universalLearning)
      expect(new Set(origins).size).toBe(origins.length)
      expect(origins.every(id => Object.hasOwn(ORIGINS, id))).toBe(true)
    }
    for (const { skillId } of Object.values(FACTION_CHARTERS)) expect(SKILLS[skillId]?.nativeOrigins?.length).toBeGreaterThan(0)
    expect(SKILLS.brace.nativeOrigins).toEqual(['warrior'])
    expect(SKILLS.firebolt.nativeOrigins).toEqual(['mage'])
    expect(SKILLS.ward.nativeOrigins).toEqual(['priest', 'scholar'])
    expect(SKILLS.battle_focus.universalLearning).toBe(true)
  })

  it('来源决定旧数据兼容策略，缺少分类的内置或组织课程报错，旧外部课程按通用处理', () => {
    expect(() => buildContentCatalog({ ...base, skills: [technique] }, [], references)).toThrow(/内置课程/)
    expect(() => load({ id: 'guild_sigil' })).toThrow(/内置课程/)
    expect(load({}).universalLearning).toBe(true)
    expect(load({ learnCost: 0 }).learnCost).toBe(0)
    expect(load({ nativeOrigins: ['warrior', 'ranger'], goldCost: 14, potentialCost: 9 }))
      .toMatchObject({ nativeOrigins: ['warrior', 'ranger'], goldCost: 14, potentialCost: 9 })
    expect(load({ universalLearning: true }).universalLearning).toBe(true)
  })

  it('拒绝重复、错误或含糊的职业定义以及非法的金币和潜能消耗', () => {
    for (const nativeOrigins of [[], ['warrior', 'warrior'], ['mage'], [false], 'warrior']) {
      expect(() => load({ nativeOrigins })).toThrow()
    }
    expect(() => load({ universalLearning: true, nativeOrigins: ['ranger'] })).toThrow(/通用课程/)
    expect(() => load({ universalLearning: false })).toThrow(/nativeOrigins/)
    expect(() => load({ universalLearning: 1 })).toThrow(/布尔值/)
    for (const key of ['goldCost', 'potentialCost']) {
      for (const n of [0, -1, 0.5, '1', 2 ** 53]) expect(() => load({ [key]: n })).toThrow()
      expect(() => load({ learnCost: 0, [key]: 10 })).toThrow(/同时配置/)
    }
  })
})

describe('可扩展内容包', () => {
  it('居民可指定先天特质，拒绝重复、冲突、未知和仅可后天获得的特质', () => {
    const first = (base.npcs as { id: string }[])[0]
    const pack = (innateTraits: unknown) => merge({ id: 'story', formatVersion: 1, npcs: [{ ...first, id: 'guest', innateTraits }] })
    expect(pack(['robust']).npcs.guest.innateTraits).toEqual(['robust'])
    expect(pack([]).npcs.guest.innateTraits).toEqual([])
    for (const ids of [null, 'frail', ['unknown'], ['veteran'], ['frail', 'robust'], ['nimble', 'nimble']]) {
      expect(() => pack(ids)).toThrow(/特质/)
    }
  })

  it('允许指定居民属性和装备，拒绝非法部位、遗物、双手冲突及未满足的属性要求', () => {
    const first = (base.npcs as { id: string }[])[0]
    const blade = { ...basicItem, id: 'blade', type: 'weapon', requirements: { STR: 13 }, twoHanded: true }
    const shield = { ...basicItem, id: 'shield', type: 'armor', slot: 'offHand' }
    const pack = (stats: object, equipment: object, unique = false) => merge({
      id: 'story', formatVersion: 1, items: [{ ...blade, unique }, shield],
      npcs: [{ ...first, id: 'guest', stats, equipment }],
    })
    const fixed = { mainHand: 'blade' }
    expect(pack({ STR: 13 }, fixed).npcs.guest).toMatchObject({ stats: { STR: 13 }, equipment: fixed })
    expect(() => pack({ STR: 12 }, fixed)).toThrow(/指定属性/)
    expect(() => pack({ STR: 81 }, fixed)).toThrow(/stats/)
    expect(() => pack({}, { offHand: 'blade' })).toThrow(/居民装备/)
    expect(() => pack({}, fixed, true)).toThrow(/居民装备/)
    expect(() => pack({}, { ...fixed, offHand: 'shield' })).toThrow(/双手武器/)
  })

  it('按来源合并正式荒原内容，并连接到完整地图', () => {
    expect(PACKS.map(pack => pack.id)).toEqual(expect.arrayContaining(['southern-dungeons', 'southern-wastes']))
    expect(Object.values(NODES).filter(node => node.kind === 'town')).toHaveLength(24)
    expect(Object.keys(DUNGEON_LAYOUTS)).toHaveLength(18)
    expect(REGIONS.south.name).toBe('南部荒原')
    expect(CONTENT_PROVENANCE.nodes.oasis).toBe('southern-wastes')
    expect(CONTENT_PROVENANCE.dungeons.cistern).toBe('southern-dungeons')
    expect(Object.values(ITEMS).some(item => CONTENT_PROVENANCE.items[item.id] === 'southern-wastes')).toBe(true)
    expect(shortestPath('home', 'cistern')).not.toBeNull()
  })

  it('允许内容包前向引用，且按文件名确定处理顺序', () => {
    const result = buildContentCatalog(base, [
      { path: 'z-enemy.json', data: enemyPack }, { path: 'a-map.json', data: mapPack },
    ], references)
    expect(result.packs.map(pack => pack.id)).toEqual(['wall-map', 'fog-fiends'])
    expect(result.dungeons.new_cave[0].boss).toBe('fog_wolf')
    expect(result.edges).toEqual(mapPack.edges)
    expect(result.provenance.nodes.home).toBe('builtin')
    expect(result.provenance.enemies.fog_wolf).toBe('fog-fiends')
  })

  it('拒绝重定义内建 ID、重复内容包，以及反向重复的无向道路', () => {
    expect(() => merge({ id: 'copy', formatVersion: 1, nodes: [home] })).toThrow(/home.*builtin/)
    expect(() => merge(enemyPack, enemyPack)).toThrow(/内容包 ID fog-fiends/)
    const reverse = { id: 'roads', formatVersion: 1, edges: [{ a: 'new_cave', b: 'home', hours: 24, risk: .1 }] }
    expect(() => merge(mapPack, reverse, enemyPack)).toThrow(/home\/new_cave.*wall-map/)
  })

  it('拒绝未知字段和版本、不安全的键名，以及损坏的数值', () => {
    expect(() => merge({ id: 'bad-version', formatVersion: 2 })).toThrow(/版本/)
    expect(() => merge({ id: 'unknown', formatVersion: 1, streets: [] })).toThrow(/未知字段 streets/)
    expect(() => merge(JSON.parse('{"id":"bad-key","formatVersion":1,"regions":{"constructor":{}}}'))).toThrow(/键名 constructor/)
    expect(() => merge({ ...enemyPack, enemies: [{ ...newEnemy, hp: -1 }] })).toThrow(/enemies\[0\].hp/)
  })

  it('拒绝断开的道路、未知首领，以及入口无法抵达的地块', () => {
    const brokenRoad = { ...mapPack, edges: [{ a: 'home', b: 'ghost', hours: 24, risk: .1 }] }
    expect(() => merge(brokenRoad, enemyPack)).toThrow(/道路引用了未知节点/)
    expect(() => merge({ ...mapPack, edges: [] }, enemyPack)).toThrow(/无法从起始城镇抵达/)
    expect(() => merge(mapPack)).toThrow(/未知首领 fog_wolf/)
    const rows = [...openRows]
    rows[2] = '############'
    expect(() => merge({ ...mapPack, dungeons: { new_cave: [{ name: '断路', rows, boss: 'fog_wolf' }] } }, enemyPack))
      .toThrow(/入口无法抵达/)
  })

  it('缓存后的路线仍提供独立副本、实际道路时长和组合风险', () => {
    const route = shortestPath('home', 'oasis')!
    const edges = route.path.slice(1).map((end, index) => edgeBetween(route.path[index], end)!)
    expect(route.hours).toBe(edges.reduce((total, edge) => total + edge.hours, 0))
    expect(route.risk).toBeCloseTo(1 - edges.reduce((total, edge) => total * (1 - edge.risk), 1))
    route.path.splice(0)
    expect(shortestPath('home', 'oasis')?.path.at(-1)).toBe('oasis')
    expect(shortestPath('does_not_exist', 'home')).toBeNull()
  })

  it('旧法术经统一技能表保留资源、目标和效果参数', () => {
    expect(SKILLS.spark).toMatchObject({
      resourceType: 'mp', resourceCost: 5, cooldown: 0, targetMode: 'enemy',
      effects: [{ kind: 'damage', power: 0.85, flat: 5, element: 'fire' }],
    })
    expect(SKILLS.heal).toMatchObject({ targetMode: 'ally', effects: [{ kind: 'heal', power: 0.8, flat: 10 }] })
    expect(SKILLS.ward).toMatchObject({ targetMode: 'ally', effects: [{ kind: 'ward', power: 2 }] })
  })

  it('加载新增装备、持续效果和敌人技能，允许跨包引用', () => {
    const skill = {
      id: 'fog_slash', name: '雾斩', description: '挥动盾沿击破护甲。', kind: 'physical',
      requiredStats: { STR: 12 }, requiredTags: ['shield'],
      learnCost: 20, resourceType: 'sp', resourceCost: 5, cooldown: 2, targetMode: 'enemy', availableAt: ['home'],
      effects: [{ kind: 'status', power: .15, duration: 2, status: 'sunder', chance: .95, stackRule: 'stack', maxStacks: 2 }],
    }
    const item = {
      id: 'mist_plate', name: '雾纹护盾', description: '有时可封住敌人的攻势。', type: 'armor', slot: 'offHand',
      price: 18, weight: 1.25, rarity: 'fine', block: .15, tags: ['shield'],
      requirements: { STR: 8 }, resistances: { ice: -.1 },
    }
    const enemy = {
      ...newEnemy, drop: undefined, skills: ['fog_slash'], morale: 45,
      phase: { threshold: .5, skillIds: ['fog_slash'] }, loot: [{ itemId: 'mist_plate', chance: .01, quantity: 1 }],
    }
    delete enemy.drop
    const content = merge(
      { id: 'fog-skill', formatVersion: 1, skills: [skill] },
      { id: 'fog-enemies', formatVersion: 1, enemies: [enemy] },
      { id: 'fog-equipment', formatVersion: 1, items: [item] },
    )
    expect(content.skills.fog_slash.effects[0].maxStacks).toBe(2)
    expect(content.items.mist_plate.slot).toBe('offHand')
    expect(content.enemies.fog_wolf.loot?.[0].itemId).toBe('mist_plate')
    expect(content.provenance.skills.fog_slash).toBe('fog-skill')
    expect(() => merge({ id: 'fog-skill', formatVersion: 1, skills: [skill] })).toThrow(/找不到带 shield 标签的装备/)
  })

  it('拒绝无效槽位、抗性、效果配置和找不到的技能', () => {
    expect(() => merge({ id: 'bad-gear', formatVersion: 1, items: [{ ...basicItem, slot: 'offHand' }] }))
      .toThrow(/槽位/)
    expect(() => merge({ ...enemyPack, enemies: [{ ...newEnemy, resistances: { fire: 0.76 } }] }))
      .toThrow(/resistances\.fire/)
    expect(() => merge({ ...enemyPack, enemies: [{ ...newEnemy, phase: { threshold: .5, skillIds: ['typo'] } }] }))
      .toThrow(/未知技能 typo/)
    const invalidEffect = { kind: 'status', power: 1, status: 'burn', duration: 0 }
    const item = { ...basicItem, id: 'charred_leaf', effects: [invalidEffect] }
    expect(() => merge({ id: 'bad-herb', formatVersion: 1, items: [item] })).toThrow(/effects\[0\]\.duration/)
  })
})

it('扩展城镇发布实际地层上可完成的本地寻宝或讨伐', async () => {
  const { newGame } = await import('../src/core/game')
  const seenSouthernDungeons = new Set<string>()
  let homeCaveCount = 0
  for (let seed = 1; seed <= 10; seed++) {
    const state = newGame({ name: '探路者', origin: 'warrior', seed })
    for (const quest of Object.values(state.quests)) {
      if (quest.templateId !== 'hunt' && quest.templateId !== 'retrieve') continue
      const marker = quest.templateId === 'hunt' ? 'H' : 'Q'
      expect(DUNGEON_LAYOUTS[quest.targetNodeId][quest.targetFloor! - 1].rows.some(row => row.includes(marker))).toBe(true)
      if (NODES[quest.originNodeId].region === 'south') {
        expect(NODES[quest.targetNodeId].region).toBe('south')
        seenSouthernDungeons.add(quest.targetNodeId)
      }
      if (quest.originNodeId === 'home') {
        expect(quest.targetNodeId).toBe('cave')
        homeCaveCount++
      }
    }
  }
  expect(seenSouthernDungeons.size).toBeGreaterThan(3)
  expect(homeCaveCount).toBeGreaterThan(0)
})
