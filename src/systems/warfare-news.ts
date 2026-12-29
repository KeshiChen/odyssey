import { BALANCE } from '../content/catalog'
import type { GameState, ID } from '../core/types'
import { worldNode } from '../world/access'
import type { War, WarReport } from '../world/warfare-types'

function headline(state: GameState, war: War, report: WarReport) {
  const countries = state.politics!.countries
  const left = countries[war.attackerId].name
  const right = countries[war.defenderId].name
  const army = report.attackerId === war.defenderId ? right : left
  const town = report.townId && worldNode(state, report.townId).name
  switch (report.kind) {
    case 'declaration': return ['两国交战', `${left}与${right}进入战争状态，各地守军开始集结，粮盐、军械与药品需求上升。`]
    case 'mobilized': return ['动员完成', `${left}与${right}的军队已经集结，边境商路愈发危险。`]
    case 'siege': return ['城镇被围', `${army}围困了${town}，进城的货车日渐稀少。`]
    case 'repelled': return ['围城解除', `${army}从${town}城外撤兵，守军仍在城头戒备。`]
    case 'capture': return ['城镇易主', `${army}占领了${town}，当地关税和司法管辖随之改变。`]
    case 'talks': return ['议和开始', `${left}与${right}暂停进攻，双方使者开始商议停战。`]
    case 'peace': return ['签订停战协定', `${left}与${right}同意维持现有边界，军队陆续撤回驻地。脱离战事的城镇开始恢复通商。`]
  }
}

// Reports belong to the bounded war archive. Never copy daily military activity into life history.
export function warNews(state: GameState, nodeId?: ID) {
  if (!state.politics || !state.warfare) return []
  const { countries } = state.politics
  return state.warfare.wars.flatMap(war => {
    const capital = countries[war.attackerId].capitalNodeId
    return war.reports.flatMap((report, index) => {
      const place = report.townId ?? capital
      if (nodeId && nodeId !== place && (report.townId || nodeId !== countries[war.defenderId].capitalNodeId)) return []
      const [title, text] = headline(state, war, report)
      return [{
        id: `${war.id}-${index}`, warId: war.id, kind: report.kind, title, text,
        startedHour: report.day * BALANCE.time.hoursPerDay, nodeId: nodeId ?? place,
      }]
    })
  }).reverse().sort((a, b) => b.startedHour - a.startedHour).slice(0, 24)
}
