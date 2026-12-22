import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { recruitmentCost } from '../src/systems/recruitment'
import { ITEMS, SKILLS } from '../src/content/catalog'
import { classicStarterId, starterGold } from '../src/content/bounties.json'
import { dispatch, newGame } from '../src/core/game'
import { derived } from '../src/core/shared'
import type { Command, GameState } from '../src/core/types'
import { observeNpc } from '../src/systems/npc-intelligence'
import { BattleScreen } from '../src/ui/BattleScreen'
import { Facilities, RecruitPreview, type FacilityName } from '../src/ui/Facilities'
import { Family } from '../src/ui/Housing'
import { Intelligence } from '../src/ui/Intelligence'

const start = () => newGame({ name: '晴初', origin: 'warrior', gender: '非二元', worldMode: 'classic', seed: 42 })
const noAction = (): never => { throw Error('查看页面不应执行操作') }
const facility = (state: GameState, screen: FacilityName) => renderToStaticMarkup(
  <Facilities state={state} screen={screen} send={noAction} onLocate={noAction} onLeave={noAction} />,
)

function play(state: GameState, command: Command) {
  const result = dispatch(state, command)
  if (!result.ok) throw Error(result.error)
  return result.state
}

describe('居民互动界面', () => {
  it('广场区分通缉者和普通居民，同行者、离开当地者和被拘押者不可作为目标', () => {
    const state = start()
    const wanted = state.npcs[classicStarterId]
    const before = structuredClone(state)
    const square = facility(state, 'square')
    expect(square).toContain(`class="npc-wanted">${wanted.name}<span class="npc-wanted-tag">通缉`)
    expect(square).toContain(`悬赏 ${starterGold} G`)
    expect(square).toContain('对阿兰采取行动')
    for (const action of ['袭击', '暗杀', '偷窃']) expect(square).toContain(`>${action}</button>`)
    expect(state).toEqual(before)
    state.npcs.home_aran.status = 'party'
    state.partyIds.push('home_aran')
    state.npcs.home_tovin.nodeId = 'oak'
    state.eventFlags[`custody:${classicStarterId}`] = true
    const after = facility(state, 'square')
    for (const name of [wanted.name, '阿兰', '托温']) expect(after).not.toContain(`对${name}采取行动`)
  })

  it('广场可单独结清重罪罚款，辖区通缉为零也显示城镇账目', () => {
    const state = play(start(), { type: 'NPC_ACTION', action: 'assault', npcId: 'home_aran' })
    const square = facility(state, 'square')
    expect(square).toContain('暂无辖区通缉罚款或违约债')
    expect(square).toContain('缴清重罪罚款 · 1000 G')
    expect(square).toContain('袭击阿兰')
  })

  it('招募预览忠实展示当前资源、主属性、已学技能和招募条件，不改变角色或消耗金币', () => {
    const state = start()
    const npc = state.npcs.home_aran
    Object.assign(npc, { hp: 23, mp: 8, sp: 5, spells: ['spark'], skills: ['quick_combo'], stealthLevel: 3 })
    const before = structuredClone(state)
    const stats = derived(npc)
    const html = renderToStaticMarkup(<RecruitPreview npc={npc} reason="等候委托交接" />)
    for (const value of [`23 / ${stats.maxHP}`, `8 / ${stats.maxMP}`, `5 / ${stats.maxSP}`,
      '力量', '敏捷', '智力', '精神', SKILLS.spark.name, SKILLS.quick_combo.name, '潜行 3 级',
      `招募费用 ${recruitmentCost(npc)} G`, '等候委托交接']) expect(html).toContain(value)
    expect(state).toEqual(before)
  })

  it('队伍、住宅、恋爱候选人与伴侣显示已有性别，训练所提供潜行训练', () => {
    const state = start()
    const npc = state.npcs.home_aran
    expect(facility(state, 'party')).toContain('性别 非二元')
    expect(facility(state, 'housing')).toContain('性别 非二元')
    const family = () => renderToStaticMarkup(<Family state={state} send={noAction} ask={noAction} />)
    expect(family()).toContain(`性别 ${npc.gender} · ${npc.role}`)
    expect(family()).toContain('表达心意')
    state.partner = { npcId: npc.id, sinceHour: 0, nodeId: 'home', lastContactDay: 0 }
    expect(family()).toContain(`性别 ${npc.gender} · ${npc.role} · 家庭住处`)
    state.location.nodeId = 'oak'
    expect(facility(state, 'training')).toContain('学习潜行')
  })

  it('通缉对象在战场有通缉标记和实际装备，普通居民有卫士助阵', () => {
    const state = start()
    const battle = (npcId: string) => renderToStaticMarkup(
      <BattleScreen state={play(state, { type: 'NPC_ACTION', action: 'assault', npcId })} send={noAction} />,
    )
    const wanted = battle(classicStarterId)
    expect(wanted).toContain('追讨悬赏')
    expect(wanted).toContain('npc-wanted-tag')
    expect(wanted).toContain(ITEMS[state.npcs[classicStarterId].equipment.mainHand!].name)
    expect(wanted).not.toContain('巡城卫士')
    const ordinary = battle('home_aran')
    expect(ordinary).toContain('城镇袭击')
    expect(ordinary).toContain('巡城卫士')
    expect(ordinary).not.toContain('npc-wanted-tag')
  })

  it('尚未领取的赏金在日志可定位，只有发布地酒馆允许领取', () => {
    const state = start()
    state.rngState = 1
    const killed = play(state, { type: 'NPC_ACTION', action: 'assassinate', npcId: classicStarterId })
    expect(facility(killed, 'journal')).toContain('待领取赏金')
    expect(facility(killed, 'journal')).toContain('定位溪桥村')
    expect(facility(killed, 'journal')).not.toContain('>领取赏金</button>')
    expect(facility(killed, 'tavern')).toContain('>领取赏金</button>')
    killed.location.nodeId = 'oak'
    expect(facility(killed, 'tavern')).not.toContain('>领取赏金</button>')
  })

  it('历史人物档案沿用相遇时的通缉标记，不实时读取通缉记录', () => {
    const state = start()
    observeNpc(state, classicStarterId)
    state.location.nodeId = 'oak'
    state.bounties![classicStarterId].status = 'cancelled'
    const html = renderToStaticMarkup(<Intelligence state={state} onLocate={noAction} />)
    expect(html).toContain('npc-wanted-tag')
    expect(html).toContain('最后已知位置')
  })
})
