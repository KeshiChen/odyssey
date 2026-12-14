import { worldNode } from '../world/access'
import { log, town } from './shared'
import type { EndingType, GameState } from './types'

const TITLES: Record<Exclude<EndingType, 'retirement'>, string> = {
  death: '旅途止于此地',
  old_age: '漫长的旅途',
  ennobled: '王国受封者',
  underworld: '暗潮掌印人',
  guardian: '四方的守望者',
  spirit_destroyed: '灵界的最后一刻',
}

export function endLife(state: GameState, type: EndingType, reason?: string, title?: string) {
  if (state.ending) return
  const place = town(state).name
  const retirementTitle = () => {
    if (state.alignment >= 40 && Object.values(state.regionalReputation).some(value => value >= 50)) return '地方英雄'
    if (state.alignment <= -40 && state.underworldReputation >= 30) return '阴影之名'
    return state.history.slice(state.dynasty.historyStart).filter(event => event.type === 'ItemSold').length >= 5 ? '行路商旅' : '归乡旅人'
  }
  const finalReason = reason ?? (type === 'death' ? `在${place}的战斗中倒下。` : type === 'old_age' ?
    `在${place}走完了自然的一生。` : `在${place}放下装备，结束冒险生涯。`)
  state.ending = { type, hour: state.worldHour, reason: finalReason, title: title ?? (type === 'retirement' ? retirementTitle() : TITLES[type]) }
  state.combat = undefined
  state.travel = undefined
  state.guard = undefined
  if (type === 'death' || type === 'old_age') {
    state.player.hp = 0
    state.player.alive = false
  }
  if (state.location.kind === 'travel') state.location = { kind: worldNode(state, state.location.nodeId).kind, nodeId: state.location.nodeId }
  log(state, 'EndingReached', finalReason, ['player'])
}
