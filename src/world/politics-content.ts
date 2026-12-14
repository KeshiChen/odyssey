import type { ID, Region } from '../core/types'
import { integerRoll, pick, randomStream, streamSeed } from './generation-rng'
import type { Country, Culture, DiplomaticStatus, Faction } from './politics-types'

export const CULTURES: Record<Region, Culture> = {
  river: { id: 'riverfolk', name: '河渠民', namingPool: ['水槿', '嘉禾', '戈舟', '丹芦', '岸青'], languages: ['共通语', '渡口土语'], clothing: '染青亚麻与翻边绑腿', customs: ['每年检修水车后共食新谷', '以红线记渡口人情'], startingPerks: ['熟知河谷的航运和市集习俗'] },
  north: { id: 'ridgefolk', name: '岩脊民', namingPool: ['安砾', '砚松', '冬芒', '岩汀', '斯灰'], languages: ['共通语', '岩脊语'], clothing: '羊毛披肩与铜扣', customs: ['冬至在炉前共享热食', '在山口石堆留路标'], startingPerks: ['熟知寒地通行礼节'] },
  west: { id: 'woodfolk', name: '杉林民', namingPool: ['阿蕨', '榛铃', '杉寻', '暮松', '菲绿'], languages: ['共通语', '林歌语'], clothing: '树皮染布与草绳饰物', customs: ['新春把第一捆药草赠给邻里', '以树轮谚语记远行日期'], startingPerks: ['熟知林间采集和庇护约定'] },
  coast: { id: 'tidefolk', name: '潮洲民', namingPool: ['汀火', '岬露', '岚贝', '岸鲭', '泽潮'], languages: ['共通语', '潮洲语'], clothing: '盐蓝短衣与防潮腰绳', customs: ['满月夜点灯指引晚归船只', '用贝片记录家族航线'], startingPerks: ['熟知港口交换和礼节'] },
  south: { id: 'sandfolk', name: '赤砂民', namingPool: ['微砾', '阿炽', '砂棠', '棱朱', '晨驼'], languages: ['共通语', '赤砂语'], clothing: '赭色薄斗篷与宽边头巾', customs: ['井台为过路人留第一瓢水', '以陶珠记录商队回程'], startingPerks: ['熟知荒原泉眼和集市习俗'] },
}

export function townCultureMix(politicalSeed: number, townId: ID, region: Region) {
  const roll = randomStream(streamSeed(politicalSeed, `town-culture:${townId}`))
  const secondary = pick((Object.keys(CULTURES) as Region[]).filter(candidate => region !== candidate), roll)
  const primaryShare = integerRoll(roll, 66, 88)
  return { [CULTURES[region].id]: primaryShare, [CULTURES[secondary].id]: 100 - primaryShare }
}

export function residentCultureRegion(
  politicalSeed: number, townId: ID, hometownRegion: Region, residentId: ID,
  mix = townCultureMix(politicalSeed, townId, hometownRegion),
) {
  let draw = randomStream(streamSeed(politicalSeed, `resident-culture:${residentId}`))() * 100
  for (const region of Object.keys(CULTURES) as Region[]) {
    draw -= mix[CULTURES[region].id] ?? 0
    if (draw < 0) return region
  }
  return hometownRegion
}

type NationCharter = Omit<Country, 'capitalNodeId' | 'memberTownIds' | 'treasury' | 'diplomacy'> & { preferredCapital: ID }
export const NATIONS: Record<Region, NationCharter> = {
  river: { id: 'oak_charter', name: '白橡公领', preferredCapital: 'oak', government: '村镇代表议事', lawProfile: { tradeTax: .03, borderDuty: 0, contrabandTags: ['illegal'], entryPolicy: 'open', extradition: false } },
  north: { id: 'iron_crown', name: '铁脊王国', preferredCapital: 'iron', government: '王室与铁匠行会共治', lawProfile: { tradeTax: .07, borderDuty: 2, contrabandTags: ['illegal', 'restricted'], entryPolicy: 'screened', extradition: false } },
  west: { id: 'cedar_concord', name: '杉林同盟', preferredCapital: 'thorn', government: '林镇轮值议会', lawProfile: { tradeTax: .02, borderDuty: 0, contrabandTags: ['illegal'], entryPolicy: 'open', extradition: false } },
  coast: { id: 'tidal_league', name: '潮门联邦', preferredCapital: 'harbor', government: '港务议事会', lawProfile: { tradeTax: .04, borderDuty: 1, contrabandTags: ['restricted'], entryPolicy: 'screened', extradition: false } },
  south: { id: 'oasis_compact', name: '赤台水盟', preferredCapital: 'mesa', government: '守井人和商队公议', lawProfile: { tradeTax: .05, borderDuty: 2, contrabandTags: ['illegal'], entryPolicy: 'closed', extradition: false } },
}

export const RELATIONS: readonly [Region, Region, DiplomaticStatus, number][] = [
  ['river', 'north', 'friendly', 48],
  ['river', 'west', 'friendly', 60],
  ['river', 'coast', 'neutral', 17],
  ['river', 'south', 'truce', -14],
  ['north', 'west', 'hostile', -41],
  ['north', 'coast', 'neutral', 8],
  ['north', 'south', 'war', -68],
  ['west', 'coast', 'friendly', 51],
  ['west', 'south', 'neutral', 0],
  ['coast', 'south', 'truce', 13],
]

type FactionCharter = Omit<Faction, 'territoryIds' | 'memberIds'> & {
  regions: Region[]
  preferredTowns: ID[]
  supplies?: { itemId: ID; count: number }
  work: { title: string; hours: number; gold: number; security: number; unrest: number; alignment: number }
}

export const FACTION_CHARTERS: Record<ID, FactionCharter> = {
  lantern_guard: {
    id: 'lantern_guard', name: '灯桥护民团', type: '民防团', orderChaos: 65,
    description: '在渡口与城门巡夜，优先保障商旅和住户安全。',
    regions: ['river', 'north', 'coast'], preferredTowns: ['home', 'oak', 'iron', 'harbor'], skillId: 'guild_watch_guard',
    service: '护民巡查', reputationRules: { rankAt: 20, workCooldownDays: 2, learnFee: 26 },
    work: { title: '巡查夜街', hours: 6, gold: 14, security: 4, unrest: -2, alignment: 3 },
  },
  sealed_tribunal: {
    id: 'sealed_tribunal', name: '律印教团', type: '教团', orderChaos: 80,
    description: '以严厉的戒律为城镇维持秩序，常引起居民反感。',
    regions: ['north', 'south', 'coast'], preferredTowns: ['iron', 'frost', 'harbor', 'mesa'], skillId: 'guild_sigil',
    service: '查验禁令', reputationRules: { rankAt: 20, workCooldownDays: 2, learnFee: 29 },
    work: { title: '强制巡查', hours: 6, gold: 19, security: 6, unrest: 5, alignment: -3 },
  },
  free_wayfarers: {
    id: 'free_wayfarers', name: '自由旅团', type: '互助社团', orderChaos: -65,
    description: '互济物资，照应出行的散户和遇险旅人。',
    regions: ['river', 'west', 'south'], preferredTowns: ['oak', 'cedar', 'oasis', 'dawn'], skillId: 'guild_trail_breath',
    service: '救急补给', reputationRules: { rankAt: 20, workCooldownDays: 2, learnFee: 25 },
    supplies: { itemId: 'herb', count: 2 },
    work: { title: '救助流离居民', hours: 6, gold: 17, security: 1, unrest: -6, alignment: 5 },
  },
  red_claw: {
    id: 'red_claw', name: '赤爪同盟', type: '黑市行会', orderChaos: -85,
    description: '盘踞商路的投机团伙，借城镇紧张局势抽取私利。',
    regions: ['north', 'coast', 'south'], preferredTowns: ['frost', 'brine', 'cinder', 'ember'], skillId: 'guild_sand_cut',
    service: '经营隐秘货线', reputationRules: { rankAt: 20, workCooldownDays: 2, learnFee: 34 },
    supplies: { itemId: 'grain', count: 1 },
    work: { title: '盘剥隐秘货线', hours: 5, gold: 23, security: -5, unrest: 4, alignment: -6 },
  },
}

export function isFactionSkill(skillId: ID): boolean {
  return Object.values(FACTION_CHARTERS).some(faction => faction.skillId === skillId)
}
