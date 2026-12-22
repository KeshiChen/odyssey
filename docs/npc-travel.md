<a name="en"></a>

# P4.2.1 Autonomous NPC travel

**English** · [简体中文](#zh-cn)

## See residents travel in the game

Start a Classic World (经典世界) with **Enable world simulation** (启用世界模拟) checked. Expand **World seed** (世界种子) and enter `42`. In Creekbridge Village (溪桥村), go to the square (广场) and talk to Aran (阿兰) and Tovin (托温). Ask about Aran at the Information Agency (情报所), then wait 21 days at the inn (旅店). Open **Quest Log → Character Records** (委托日志 → 人物档案) to check the old report before buying an update at the agency.

With this seed, Aran sets out for home from Fern Hollow Town (蕨坳镇) while Tovin stays in White Oak Town (白橡镇). Accepting quests that involve these characters, recruiting them, or changing local conditions can affect the outcome.

In a new Random World (随机世界) with simulation enabled, each city starts with a town clerk, three potential companions, and one independent traveler. Smaller settlements have a clerk and two potential companions. Existing random worlds keep the map and resident templates in their saves. With simulation disabled, recruitable residents follow their original seven-day schedule and the Information Agency remains open.

## How a journey works

1. `src/core/time.ts` advances to the earliest of midnight, a quest deadline, a legal event, or the time returned by `nextNpcBoundary()`. At midnight, the world updates before residents attempt crossings or start journeys. Time already spent on a road segment carries over past midnight.
2. In `src/systems/life.ts`, `advanceNpcSchedules()` handles both arrivals and decisions. With simulation enabled, the world's resident seed and each character's stable ID spread weekly decisions across different days. Residents due to decide on the same day act in ID order. Scheduling leaves the random streams for player adventures and warfare untouched.
3. `src/systems/npc-decisions.ts` makes a weighted choice among rest, work, and the different reasons to travel. Only a resident considering travel requests a route table from the current node. The scheduler reuses that table throughout the decision. The shortlist includes nearby places and places with social ties, then samples other destinations. By default, up to eight places receive detailed scores. Separate deterministic draws govern the activity, the candidate sample, and the final destination.
4. `src/systems/npc-routes.ts` reuses `worldRoutesFrom()`, `worldRoadRisk()`, and `borderRestriction()`. Border checks use the resident's own political identity, the country that controls the territory, entry policies, wars, and sieges. The player's wanted status, reputation, and assets have no bearing on admission. NPC travel never charges the player customs duties or travel expenses.
5. `startNpcRoute()` records the route and its timing. While the resident has `travel` status, `nodeId` identifies the last node legally reached and `edgeIndex` points to the start of the current segment. `arrivalHour` is when that segment ends. `estimatedArrivalHour` is the expected end of the whole journey. Residents in transit are unavailable for conversation or recruitment in towns along the way.
6. At the end of each segment, `arriveNpc()` checks whether the resident can enter the next node. If the crossing has closed, the elapsed time still counts and the resident stays at the last legal node. The next segment also requires a check before departure. If necessary, the resident reroutes from the current node, preserving the original departure time. If no route is available or the reroute limit has been reached, the resident cancels the journey and rests.
7. On arrival, the resident is present in town again and eligible for local encounters, recruitment, or quests as appropriate. The same character object retains its equipment, personal property, relationships, and memories. Completing an independent quest journey earns the original schedule's 5 G arrival reward. An unfinished journey pays nothing.

## Travel purposes

| ID | In-game label | What influences the choice |
| --- | --- | --- |
| `visit` | Visit (拜访) | Loyalty to loved ones, friends and relatives, and the family home |
| `explore` | Explore (游历) | Adventurers favor unfamiliar places. Travelers are more willing to go farther. |
| `trade` | Trade (经商) | Shops, market supply, prosperity, and a taste for profit |
| `seek_work` | Seek work (寻找工作) | Low funds, a struggling local economy, and prosperity at the destination |
| `return_home` | Return home (返回故乡) | Hometown or shared marital home. Danger makes a hometown less attractive. |
| `avoid_danger` | Flee danger (逃离危险) | Security, unrest, war, and sieges. Safer towns take priority. |
| `quest` | Pursue a quest (执行任务) | Profession, personality, and taverns. These journeys are separate from quests the player accepts. |

Scholars favor large cities, Information Agencies, and training facilities that are open. Soldiers prefer their own country's territory. Unrecognized professions use ordinary residents' preferences. Serious injury or exhaustion makes rest the priority. Destination scores account for risk on each road, hours of travel, number of segments, diplomatic relations, and recent journeys. Initial world chaos influences travel indirectly through actual conditions in the world.

## Keeping essential roles and quests available

- Party members, deceased or detained residents, travelers already on the road, and characters reserved as quest targets cannot set off independently. Escort and rescue guests still move with the temporary party system. Quest givers remain available until the player reports back. If an unaccepted posting loses its issuer or a required target, the next board refresh removes it and tries to offer a replacement.
- Town clerks in generated worlds and key characters in the classic storyline stay at their posts. Before allowing a departure, the scheduler counts local residents present to keep a quest giver and a recruit available. A visitor cannot fill the last local slot. Player recruitment, detention, quest commitments, and family arrangements can still affect who is available.
- When a natural death leaves an essential role vacant, `src/systems/population.ts` uses the vacant resident template to fill the position early. Travelers and party members still occupy their template slots. Annual replenishment checks those slots to prevent duplicates. Each new resident gets an individual political identity and schedule.
- New autonomous journeys use roads and ferry routes between connected towns. Ordinary residents cannot reach places on a random map that require passage through a dungeon. Residents returning from a rescue or already traveling in a legacy save can follow roads out of a dungeon. If blocked, they try to reach an accessible town. If all exits are closed, they wait until their next decision day.
- Spouses prioritize the family home. Other residents continue traveling during succession. The heir starts without the previous character's private intelligence. See [Information Agency and Character Records](information-agency.md).

## Configuration, compatibility, and testing

`src/content/npc-travel.json` defines profession keywords and weights, danger thresholds, diplomatic weights, and the following limits.

| Parameter | Default | Meaning |
| --- | ---: | --- |
| `intervalDays` | 7 | Days between decisions for each resident |
| `cooldownDays` | 3 | Minimum rest period in days after arrival or cancellation |
| `maxReplans` | 3 | Maximum reroutes per journey |
| `maxRoadRisk` | 0.7 | Residents temporarily avoid roads above this risk level |
| `candidateLimit` | 8 | Maximum destinations scored in detail |
| `historyLimit` | 10 | Recent travel events retained per resident |

Travel history records departures, arrivals, returns home, interruptions, reroutes, cancellations, significant [road incidents and rescues](road-encounters.md). Each road has a midpoint check and, when needed, a delay deadline. These events use the existing schedule. Each decision and crossing check uses current world conditions. The scheduler does not cache crossing permissions across days. The player character's intelligence table stores purchased reports separately.

Save schema version 5 remains in use. Existing journeys keep their path, progress, and next arrival time. When dynamic simulation first resolves that segment, it infers the travel purpose and full timetable. Save validation checks road connectivity, chronological order, conflicting character states, destinations, and history limits. Existing worlds retain their generation snapshot, politics, territory, wars, markets, and quests.

Run `npm test` to check scheduling, decisions, population, intelligence, persistence, and existing gameplay. See the [ten-year simulation report](npc-simulation.md) for long-term tests and performance comparisons. In this release, trade and danger avoidance affect travel choices only. Merchandise circulation, permanent migration and autonomous dungeon exploration remain outside the simulation.

---

<a name="zh-cn"></a>

# P4.2.1 居民自主旅行

[English](#en) · **简体中文**

## 在游戏里观察

创建开启「世界模拟」的经典世界，种子填 `42`。在溪桥村广场与阿兰和托温交谈，在情报所查询阿兰，然后去旅店等待 21 天。回到「委托日志 → 人物档案」先查看旧记录，再到情报所购买新的行踪。这个种子中，阿兰会从蕨坳镇踏上归途，托温则在白橡镇停留。玩家接下涉及这些人物的委托、招募他们或改变局势都会影响结果。

在新开的动态随机世界中，五人城市有一名镇务文书、三名潜在同伴和一名独立出行的居民。小聚落保留文书和两名潜在同伴。现有随机世界保留存档中的居民模板和地图。关闭世界模拟时，原有每七天一次的可招募居民日程继续工作，情报所仍能查询。

## 一次旅程如何运行

1. `src/core/time.ts` 继续按午夜、委托期限、法律事件和 `nextNpcBoundary()` 中最早的时间推进。午夜先更新世界局势，再结算居民过境及新行程。路段跨越午夜时，途中经过的时间不会丢失。
2. `src/systems/life.ts` 中的 `advanceNpcSchedules()` 统一处理抵达与决策。动态居民按世界居民种子和稳定人物标识错开每周的决策日。当天需要决策的人按标识排序。日程不消耗玩家的冒险随机数或战争随机数。
3. `src/systems/npc-decisions.ts` 先在休息、工作和旅行意图中加权选择。只有确定考虑出行时，才请求当前节点的路线表。同一决策复用这张表。候选目的地保留邻近和社交地点，再从其余地点抽样，默认最多评估八处。活动、候选抽样和目的地选择使用独立的确定性抽样。
4. `src/systems/npc-routes.ts` 复用 `worldRoutesFrom()`、`worldRoadRisk()` 和 `borderRestriction()`。通关使用该居民的政治身份，按当地领有国、入境政策、战况和围城情况判定。不会读取主角的通缉、声望或财产来决定居民是否可以入境。居民旅行不结算玩家的关税与路费。
5. `startNpcRoute()` 写入路线和时刻。途中人物处于 `travel` 状态，`nodeId` 为最后合法节点，`edgeIndex` 指向正在行走的路段起点，`arrivalHour` 是本段到期时间，`estimatedArrivalHour` 是整趟预计抵达时刻。此时无法在沿途城镇招募或交谈。
6. `arriveNpc()` 在路段到期后复核通行条件，成功才能进入下一节点。若该段已经关闭，耗时仍然计入旅历，人物留在上一合法节点。开始下一段前再次核对，必要时从所在节点改道，保留原始出发时刻。没有可用路线或耗尽改道次数时取消旅行并休整。
7. 正常抵达后，人物恢复在场状态，可在当地被遇见、招募或接收委托。行程不会替换人物对象，也不会重置装备、私产、关系或记忆。独立执行任务沿用旧日程的抵达奖励 5 G，未完成时不发放。

## 出行意图

| 标识 | 显示名称 | 决策依据 |
| --- | --- | --- |
| `visit` | 拜访 | 重情倾向、亲友关系及家庭住处 |
| `explore` | 游历 | 冒险者偏好新地点，旅人更能接受远路 |
| `trade` | 经商 | 商铺、市场供应、繁荣和逐利倾向 |
| `seek_work` | 寻找工作 | 手头拮据、当地萧条、目的地繁荣程度 |
| `return_home` | 返回故乡 | 故乡或伴侣共同住处，危险的故乡吸引力会降低 |
| `avoid_danger` | 逃离危险 | 治安、动荡、交战与围城，优先前往更安全的城镇 |
| `quest` | 执行任务 | 职业、性格与酒馆设施，和玩家承接的委托分别处理 |

学者偏爱大城、情报所与可用的训练设施，军人青睐本国领土。无法识别的职业采用普通居民的偏好。受重伤或过度疲劳时优先休息。各条道路的风险、路程小时数、经过路段数、外交关系和近期行程都参与评分。创建世界时的混乱度通过实际局势间接影响旅行。

## 保留岗位与委托

- 正式队员、已故者、被拘押者、在途人物及已预约的委托目标不参加自主出行。护送和营救对象继续由临时队伍逻辑移动。待报告的委托仍会保留发布人。未接公告若失去发布人或必要目标，刷新时会撤下并尝试补充。
- 生成世界的镇务文书和经典剧情的关键人物留守。决定是否能出发时，按本地在场人数保留发布人和可招募对象。来访旅客不能代替最后一个本地名额。玩家主动招募、拘押、任务占用和个人家庭安排仍会影响实际可用人选。
- `src/systems/population.ts` 在自然死亡引起必要岗位空缺时，使用空出的原居民模板提前补员。外出与入队者仍占其模板名额，年初补员也会检查占用，避免重复生成。新居民获得自己的政治身份和日程。
- 新的自主行程只沿相连城镇之间的道路和航线规划。随机地图中若某处只能经地牢通行，普通居民不会借道进入。营救返程和旧存档中的在途人物可以沿路离开地牢。受阻时尝试前往可达城镇，完全封锁时等待下一个决策日。
- 配偶以家庭住宅为优先目的地。继承期间其他居民照常旅行，原角色的私人情报不传给继承人。详见[情报所与人物档案](information-agency.md#zh-cn)。

## 配置、兼容与验证

`src/content/npc-travel.json` 提供职业关键词及权重、危险阈值、外交权重和以下限制。

| 参数 | 默认值 | 含义 |
| --- | ---: | --- |
| `intervalDays` | 7 | 每位居民的决策间隔 |
| `cooldownDays` | 3 | 抵达或取消后的最短休整天数 |
| `maxReplans` | 3 | 同一旅程允许的改道次数 |
| `maxRoadRisk` | 0.7 | 超过此风险的道路暂时避开 |
| `candidateLimit` | 8 | 参与详细评分的目标数上限 |
| `historyLimit` | 10 | 每位居民保存的最近事件条数 |

行程历史记录出发、抵达、返乡、中断、改道、取消和重要的[道路险情与救援](road-encounters.md#zh-cn)。原有日程会在路段中点检定危险，需要时再处理延误到期。新一轮决策与通行复核均读取当时的世界条件，不保留跨日的许可缓存。购买记录保存在主角的独立情报表中。

沿用存档架构版本 5。旧行程保留原路径、进度和下一段的到期时间，动态模拟首次结算该路段时再推断目的和完整时刻。存档校验会检查道路相连、时间顺序、人物身份冲突、目的地与历史上限。已有世界的生成快照、政治、领地、战争、市场和委托随原存档继续。

运行 `npm test` 检查日程、决策、人口、情报、持久化以及原有玩法。长期测试与性能对照见[十年模拟报告](npc-simulation.md#zh-cn)。本版经商和避险只改变旅行选择，不模拟商品流转、永久迁移或自主地牢探索。
