<a name="en"></a>

# P4.2.4 · Meeting travelers on the road · v0.9.0

**English** · [简体中文](#zh-cn)

As of v0.10.0, peaceful encounters support [resident trading](npc-trade.md). At a shared midpoint, the game resolves personal encounters first, checks for a [temporary merchant](merchant-encounters.md) once, then handles any remaining hostile encounter. The checks have separate state.

## Two routes to try

Start a **Classic World** (经典世界) as a **Warrior** (战士) with world simulation enabled. Set **World seed** (世界种子) before starting. Each example uses a fresh game.

| Seed | What to do | What to expect |
| --- | --- | --- |
| 41 | Travel directly from Creekbridge Village (溪桥村) to White Oak (白橡镇). | After 36 hours, meet Luo Lan (洛岚) coming the other way. Inspect his skills, talk, give him a potion, or invite him along. |
| 29 | Wait eight days at the village inn (旅店), then follow the same road. | At hour 216, a bandit is attacking Luo Lan. Try each response by loading the save from the inn. |

**Continue traveling** (继续旅行) costs no extra time. Talking and giving a gift each take one hour and use the usual daily limits. A gift moves from your backpack to the recipient’s backpack. If the item cannot fit, the action fails before time advances. Hiring ends the resident’s independent trip. Their own wealth, equipment, skills and relationships travel with them. A new road recruit starts accumulating travel expenses and fatigue when they join. Route previews show a range when party members owe different amounts.

## Finding a particular person

1. Ask the [Information Agency](information-agency.md) for a character or item holder report. Choose **Locate on map** (地图定位).
2. Check the report date, direction and destination. Select either endpoint of the reported road to plan a trip. Try approaching from ahead of the traveler.
3. A crossing may open **Road encounter** (旅途偶遇). The person you see is the original resident. This refreshes your personal observation. An old item report still shows what that person owned when you paid for the search.

When both parties actually cross, the default chance of noticing a traveler is 55%. A report or observation of the same person on that road within 168 hours raises it to 95%. These settings never move someone onto the road or disclose their live position. A new border, a delay or a change of plan can make even a recent lead miss. Regular party members, detained people, protected quest contacts and temporary guests cannot appear as strangers. A roadside conversation cannot turn in a quest.

## When a traveler is under attack

| Choice | Effect |
| --- | --- |
| Assist (出手相助) | Fight the actual attackers in ATB combat. The traveler fights automatically as a temporary ally. Injuries and death persist. A surviving traveler gains 12 affinity on victory. Regional and, where applicable, national reputation rise by 3. The traveler leaves independently and receives no party loot. |
| Observe (袖手旁观) | Resolve the incident immediately and read its outcome. The traveler may be robbed, injured or killed. |
| Leave (离开此地) | Continue traveling. The existing background event resolves at its original deadline. The party receives no updates about the outcome. |

Assistance takes over the incident entirely. Even a withdrawal cannot cause a second background battle. Losing the traveler grants no rescue reward or bounty.

During a peaceful meeting, the normal [interaction rules](npc-interactions.md) apply to the person in front of you. Assaulting an ordinary traveler, including after failed stealth, starts a fight against that person alone. The nearer endpoint determines the authority at the time of the attack. At the midpoint the lexicographically smaller node ID breaks the tie in both directions. The offense adds 40 wanted points, costs 8 regional and applicable national reputation and costs 10 alignment. The road has no town patrol or municipal assault fine. Existing fines, border laws and gate checks remain in force. Successful assassination keeps its stealth exemption. Killing a wanted person through assault or assassination earns one claim at the original [issuing tavern](crime-and-bounties.md).

## Timing, risk and persistence

- The game uses one event clock. Before advancing, it compares the player’s current edge and direction with each active traveler on that edge. Distance uses whole hours of uninterrupted travel. Opposing travelers close two units per hour. The player closes one against a stopped traveler. A fractional crossing rounds up to the next hour. Arrival at an endpoint belongs to the settlement. Equal speeds cannot produce an overtake, but the player can see an attack that begins alongside them.
- At a shared hour, quest expiration and daily world changes run before NPC hazards, arrivals and new departures. A pending assault is open for six hours, excluding its expiration hour. The game then presents eligible incidents before peaceful contacts, with ties ordered by stable resident ID. A preselected hostile encounter still awaits after those choices. Border checks, guard interception and escort fights keep their normal arrival order. Turning back reverses the traveled distance. The same resident cannot trigger twice on that traversal.
- Opening a card freezes the choice. During conversation or battle only the current contact and others at that crossing wait with you. All other residents follow their own schedules. Only actual movement counts toward travel fees. Meeting, hazard and background resolution rolls have separate deterministic seeds. Conventional combat and stealth use their usual gameplay rolls.
- With simulation enabled, a resident faces one check halfway along each edge. Its probability is the smaller of 45% and `worldRoadRisk × 0.55 × purpose weight`. The risk already includes local conditions, war, sieges and events. War also enables wartime opponents in the hazard selection. Accidents and delays cost 2–8 hours. Avoidance and escape use movement speed, HP and stealth. The remaining fight weighs effective attack, armor, skills, spells, health and fatigue against the attackers. Only after a failed defense is there a death roll, capped at 1.2%. Robbery takes at most 35 G and one eligible backpack item. A traveler at 25% HP or below can stop at the next legal intermediate town.
- With simulation disabled, the weekly schedule still permits personal crossings. It creates no additional autonomous hazards. Each traveler retains at most ten journey records. The player’s crossing queue lasts only for that segment. No per-frame travel simulation or separate NPC battle clock runs.
- Save format 5 supports existing v0.8.0 and earlier supported saves. A traveler already past halfway on a legacy road keeps the original arrival time. Future edges use the new rules. Safe saves include current delays, unfinished background attacks, recent outcomes, individual travel clocks and legal records. You can save at a town stop without cancelling the destination. Finish a meeting or battle before saving. Imports reject transient meeting or battle state.

Tune discovery and rescue rewards in [road-encounters.json](../src/content/road-encounters.json). Tune hazard weights, attackers and outcome limits in [road-incidents.json](../src/content/road-incidents.json). Run `npm test` for the complete regression suite.

---

<a name="zh-cn"></a>

# P4.2.4 · 旅途偶遇与路边救援 · v0.9.0

[English](#en) · **简体中文**

自 v0.10.0 起，和平偶遇时可与[旅人交易](npc-trade.md#zh-cn)。若多种事件同时发生在路段中点，先处理居民偶遇，再检定一次[临时商人](merchant-encounters.md#zh-cn)，最后处理尚未解决的敌袭。三类事件分别记录处理状态。

## 两条试玩路线

新建「经典世界」，选「战士」，保持「启用世界模拟」勾选。展开「世界种子」填写数字。两个例子分别从新游戏开始。

| 种子 | 操作 | 途中见闻 |
| --- | --- | --- |
| 41 | 从溪桥村直接前往白橡镇。 | 出发 36 小时后，迎面遇到洛岚。可以查看他的本领、交谈、送一瓶治疗药，或邀请他同行。 |
| 29 | 在溪桥村旅店等待 8 天，再前往白橡镇。 | 旅历第 216 小时，洛岚遭遇强盗。读取旅店等待后的存档，可以分次体验三种选择。 |

点击「继续旅行」不会额外耗时。交谈和赠礼各用 1 小时，沿用每日次数限制。礼物从主角背包转入对方的背包，放不下时不会扣物品或时间。招募后，旅人结束独自行程，保留自己的财物、装备、本领和人际关系。途中加入的队员从入队时开始累计同行旅费与疲劳。成员应付数额不同时，路线预览会显示每人旅费的范围。

## 怎样寻找特定旅人

1. 到[情报所](information-agency.md#zh-cn)查询行踪或物品持有人，点击「地图定位」。
2. 看清报告日期、行进方向和目的地。可以选中报告路段的任一端点规划路线，尝试从旅人前方迎面赶来。
3. 双方实际交会时，可能出现「旅途偶遇」。见到本人会刷新人物行踪记录。旧的物品报告仍保留查询时的持有情况。

实际交会时，默认有 55% 的机会注意到对方。过去 168 小时内的行踪、目击或物品报告若指向同一个人和同一段路，发现率提高到 95%。情报不会改变旅人的路线，也不会显示实时位置。封关、延误、改道都可能让你错过目标。正式队员、被拘押者、受委托保护的人物和临时同行者不会被当作陌生旅人。路边交谈不能替代委托交接。

## 遇到有人被袭击

| 选择 | 结果 |
| --- | --- |
| 出手相助 | 与实际袭击者展开指令战斗。旅人临时助战并默认自动行动，伤亡会保留。获胜且对方存活，好感增加 12，地区及适用的国家声望各增加 3。对方自行上路，不参与队伍分赃。 |
| 袖手旁观 | 当场结算并显示结果。对方可能损失财物、负伤或死亡。 |
| 离开此地 | 队伍继续赶路，事件按原定期限在后台结算。玩家不会自动获知后续情况。 |

出手相助后，即使中途撤离，后台也不会再模拟一次战斗。旅人遇难不会产生救援奖励或可领赏金。

平常偶遇时，可以对眼前的旅人使用[居民互动](npc-interactions.md#zh-cn)。袭击普通旅人，或暗杀、偷窃失败后转入袭击时，只有目标本人迎战。犯罪归行进位置较近的路段端点管辖，取事发时的领土归属。恰好在中点时，按标识符字典序取较小的端点，两个方向结果相同。通缉增加 40，地区及适用的国家声望各降低 8，善恶值降低 10。道路上不会凭空出现巡城卫兵，也不产生城镇袭击罚款。原有欠款、边检与入城拦截仍然有效。暗杀成功沿用潜行豁免。袭击或暗杀击杀通缉犯后，可到[原签发城镇的酒馆](crime-and-bounties.md#zh-cn)领取一次赏金。

## 时间、风险与存档

- 旅行与居民日程共用世界时钟。每次推进前，按当前道路、方向与进度计算交点，距离用不间断赶路所需的小时数表示。迎面而行每小时缩短两单位距离，追赶停步者每小时缩短一单位。交点落在两小时之间时向上取整。端点归到达流程处理。同向等速不会追上对方，但并肩赶路时可以目击刚发生的袭击。
- 同一时刻先处理委托到期与每日局势变化，再结算旅人险情、到达和新出发。遇袭可介入 6 小时，到期时立即结算。玩家先处理呼救，再与普通旅人相遇，同类按固定人物标识排序。原定的路上遇敌随后单独处理。抵达时依次处理边检、卫兵拦截和护送战。折返按已走过的距离反向移动，同一路段不会重复遇见同一人。
- 打开界面时暂停选择。交谈或战斗期间，只有当前旅人和同一时刻在此相遇的人会等你，其他居民照常行动。只有实际赶路才累计旅费。发现旅人、遭遇危险与后台结算分别使用独立种子。指令战斗和潜行仍使用原有的游戏随机数。
- 开启世界模拟时，居民每段路只在中点检定一次。触发概率取 45% 和「当前道路风险 × 0.55 × 旅行目的权重」中的较小值。道路风险已计入治安、战争、围城和临时事件。战区还会出现战时袭扰。事故与延误耽搁 2～8 小时。避险、逃脱取决于行动速度、生命和潜行。随后按实际攻防、技能、法术、伤势与疲劳评估胜算。只有落败后才判定死亡，条件概率上限为 1.2%。被劫最多损失 35 G 和一件可转让的背包物品。生命不高于 25% 的旅人可以在下一个准许入境的中途城镇停下。
- 关闭世界模拟时，原有每周日程仍可触发偶遇，不产生额外的自主险情。每位居民最多保留 10 条行程记录，偶遇队列只保留到当前路段结束。后台无需逐帧计算，也没有第二套战斗时钟。
- 存档格式仍为 5，兼容 v0.8.0 及此前已支持的旧档。旧档中已过中点的旅人沿用原抵达时刻，后续路段再按新规则运行。安全存档保留延误、未决的后台袭击、近期结果、个人旅费计时与法律记录。中途停靠城镇可保留目的地保存，偶遇或战斗中须先完成当前事件。导入时会拒绝伪造的临时偶遇或战斗状态。

发现率与救援回报见 [road-encounters.json](../src/content/road-encounters.json)，险情权重、敌人组合和损失上限见 [road-incidents.json](../src/content/road-incidents.json)。运行 `npm test` 可执行完整回归测试。
