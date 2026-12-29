import type { GameState, NPC, Personality } from '../core/types'
import { worldNode } from '../world/access'
import { streamSeed } from '../world/generation-rng'

const voices: Record<Personality, string[]> = {
  正直: ['我答应过替人带封信。走了四天，那人拆开一看，信上只有一句「我很好」。', '上回掌柜多找了两枚钱，我送回去，倒换了他一大碗热汤。'],
  逐利: ['我爱听人抱怨什么东西贵。听完就知道下一趟该带什么货了。', '别急着在城门口买东西。再走两条街，省下的钱够吃一顿饭。'],
  勇敢: ['有一回我走夜路，身后一直有脚步声。拔刀回头，跟着我的是只小羊。', '下次碰见没走过的岔道，我想去瞧瞧路的那一头。'],
  谨慎: ['风把沙子吹进锁眼了。借我根针，别硬拧。', '鞋底磨平了，比没带刀还麻烦。过一回湿石桥你就知道了。'],
  重情: ['我习惯多烤一块饼。要是碰见赶路的熟人，正好分着吃。', '你还记得上回讲到哪儿了吗？我又想起了一个细节。'],
}

const vocation: Record<string, string[]> = {
  warrior: ['握剑的手别攥太紧。来，试试把拇指松一点。', '我头一回举盾的时候，差点把自己的鼻子撞歪。'],
  ranger: ['草丛里突然没了虫声，先停下来听一听。', '我能认出二十种鸟叫，学得最像的偏偏是乌鸦。'],
  mage: ['刚学会点火那会儿，没少赔人家桌布。', '昨晚梦里把咒文念顺了，一睁眼又忘了最后两个字。'],
  scholar: ['老地图上那些涂掉的地名，往往比留下的更有意思。', '我学会的第一笔账，是算一盏油灯能读完几页书。'],
  priest: ['替人包扎前，先问问他叫什么。有人应声，心里就踏实得多。', '刚晒干的草药，闻起来跟我小时候住的屋子一模一样。'],
}

// Roll only on TALK. A separate stream keeps combat and world events unaffected.
export function conversationLine(state: GameState, npc: NPC, day: number) {
  const home = worldNode(state, npc.homeNodeId).name
  const choices = [
    ...npc.personality.flatMap(trait => voices[trait]),
    ...(vocation[npc.origin] ?? []),
    `我小时候总觉得${home}大得走不完。后来才知道，最远的地方就是回家的路。`,
    '听过有人把沿途的路碑都拓在纸上。你说，他得背多大一个包袱？',
  ]
  if (npc.homeNodeId === state.location.nodeId && state.location.kind === 'town') choices.push(npc.dialogue)
  if (npc.status === 'party') choices.push(
    '今晚我来守前半夜。你一早还得领路，多睡一会儿。',
    '每次走散了，我只要听见你那串行囊扣响，就知道该往哪边去。',
    '你的水囊还够重吗？我这儿还有半袋。',
    '下一顿换你挑地方。上回我选的那家，连汤都能嚼出沙子。',
  )
  if (npc.status === 'travel') choices.push('赶了半天路，总算有人能说上几句话了。', '前头的路好走吗？我怕天黑还找不到落脚处。')
  if (npc.id === state.partner?.npcId) choices.push(
    '下回回家，我想把桌子挪到窗边。早饭时就能看见天亮了。',
    '你睡着了还在念叨路费。我替你算过了，今天先歇一歇吧。',
    '你把手伸过来。袖口又开了，趁我还记得，给你缝两针。',
  )
  if (state.dynasty.archives.some(entry => entry.lineageId === npc.id)) choices.push(
    '当年我也把地图折成你这样，偏偏每道折痕都压在要紧的路口上。',
    '家里的纪事簿还空着好几页，留给你写。字小点，路还长呢。',
  )
  else if (state.dynasty.children.some(child => child.id === npc.id)) choices.push(
    '小时候我最喜欢翻家里的旧行囊，总能在角落里摸到点新鲜玩意儿。',
    '我也想给家里捎点东西。要是路上看见好看的石头，记得叫我。',
  )
  const previous = npc.lastDialogue ?? (npc.lastTalkDay === undefined ? undefined : npc.dialogue)
  const pool = choices.filter(line => line && line !== previous)
  return pool[streamSeed(state.seed, `talk/${state.dynasty.lineageId}/${npc.id}/${day}`) % pool.length]
}
