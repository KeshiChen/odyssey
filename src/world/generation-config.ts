import type { Region } from '../core/types'
import type { WorldSettlement, WorldSize } from './world-types'

export const WORLD_REGIONS: readonly Region[] = ['river', 'north', 'west', 'coast', 'south']

export const WORLD_SIZES: Record<WorldSize, { minimum: number; maximum: number; townSpacing: number; dungeonSpacing: number }> = {
  small: { minimum: 12, maximum: 16, townSpacing: 50, dungeonSpacing: 39 },
  standard: { minimum: 24, maximum: 36, townSpacing: 42, dungeonSpacing: 34 },
  large: { minimum: 48, maximum: 64, townSpacing: 36, dungeonSpacing: 29 },
}

export const DISTRICT_NAMES: Record<Region, { prefixes: string[]; resources: string[]; description: string }> = {
  river: {
    prefixes: ['禾光', '白菱', '浅芦', '青汊', '泉柳', '铜畦', '渡杉', '栖鹭', '阔水', '新渠', '汀麦', '烟桥'],
    resources: ['grain', 'river_flax'],
    description: '雨后的水道穿过农田，行商沿河往来。',
  },
  north: {
    prefixes: ['灰铁', '凛原', '霜隘', '高炉', '松垣', '山鸣', '冬砧', '墨脊', '雪钩', '千锻', '银罅', '白脉'],
    resources: ['blue_ore', 'cold_iron'],
    description: '岩坡上的栈道常有风雪，采矿与锻造支撑着当地生计。',
  },
  west: {
    prefixes: ['老枝', '松灯', '隐木', '葱岭', '纹橡', '裁藤', '雨盖', '暮叶', '青苔', '栽屏', '杉痕', '叶径'],
    resources: ['amber_resin', 'grain'],
    description: '窄路在林冠下绕过树根，居民采集树脂与山野草木。',
  },
  coast: {
    prefixes: ['潮钩', '雾桅', '湿浪', '照湾', '贝灯', '环潮', '织网', '潮牙', '礁影', '船歌', '远帆', '潮砂'],
    resources: ['salt', 'salt_fish'],
    description: '盐雾留在屋瓦和桅杆上，货物沿水路进出。',
  },
  south: {
    prefixes: ['砂焰', '晒岩', '灼井', '炉岸', '风罅', '赤砾', '黯星', '沙杉', '余烬', '石炭', '干池', '夜燧'],
    resources: ['sunspice', 'ember_clay'],
    description: '沙径连起井口与炉灶，商队趁夜色赶路。',
  },
}

export const SETTLEMENT_SUFFIXES: Record<WorldSettlement, readonly string[]> = {
  village: ['村', '桥村', '里', '驿村'],
  town: ['镇', '道镇', '驿镇', '集镇'],
  city: ['城', '关城', '壁城', '新城'],
  port: ['港', '湾港', '渡港', '灯港'],
  miningTown: ['矿镇', '矿城', '炉镇', '矿垒'],
}

export const DUNGEON_SUFFIXES = ['遗穴', '回窟', '石洞', '深井', '旧廊', '地陵']

export const FIRST_NAMES = ['阿', '伊', '卢', '莱', '罗', '玛', '米', '诺', '佩', '萨', '塔', '西', '维', '叶', '洛', '索', '岚']
export const LAST_NAMES = ['安', '汀', '远', '格', '言', '茵', '玟', '谷', '沙', '树', '黎', '风', '松', '光', '山', '枝', '桥', '露', '潮', '墨', '初', '冬', '夏', '星', '望', '舟', '宁', '帆']
