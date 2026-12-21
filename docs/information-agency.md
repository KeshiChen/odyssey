<a name="en"></a>

# P4.2.1 Information Agency and character records

**English** · [简体中文](#zh-cn)

## Try it in the game

1. Start a Classic World (经典世界). Talk to Aran (阿兰) in the square (广场) in Creekbridge Village (溪桥村), then accept **A Letter to White Oak** (送往白橡的信) at the tavern (酒馆).
2. Stay in Creekbridge Village. Before delivering the letter, visit the **Information Agency** (情报所). Under **Query category** (查询对象), choose **Quest-related characters** (任务相关角色). Find the recipient under **Select character** (选择角色). An active quest lets you ask about the recipient even if you have never met.
3. Switch to **Known characters** (已认识的角色), choose Aran, and compare **Gold held** (持有金币) with the **Consultation fee** (查询费用). Select **Query whereabouts** (查询行踪). Each successful query costs 10 G by default. Choose **Locate on map** (地图定位) to see the town or road segment where Aran was at the time of the report.
4. Wait several weeks at the inn (旅店). Open **Quest Log → Character Records** (委托日志 → 人物档案) and compare the **Report date** (情报获取日期) with **Time elapsed** (距今时间). If Aran has moved on, her record still shows her last known location. Buy another report or travel to the town where she is staying and talk to her.
5. In a separate game, take the same quest, reach White Oak Town (白橡镇) before the deadline, deliver the letter, and return to report back. When the quest closes, characters linked only to that quest disappear from **Quest-related characters**. The recipient you met stays on your list of known characters.

In the Classic World, Creekbridge Village, White Oak Town, Red Cedar Town (赤杉镇), and other settlements have an Information Agency. New random worlds also provide one at the starting settlement, each regional center, and every city. You can still buy reports with world simulation disabled. Missing details, such as citizenship, appear as **Unknown** (不详).

## Sources and freshness

| Source | What you can learn |
| --- | --- |
| Seen in person (亲眼所见) | Current information about acquaintances present with you, regular party members, and escort or rescue guests traveling with you. |
| Encounter record (相遇记录) | What you observed during your last direct interaction or when you saw an acquaintance on arrival in town. |
| Agency report (情报所记录) | Name, profession, citizenship, hometown, status, and any location details the agency could share when you last paid. |

- **Known characters** includes people you have spoken to or given gifts to, former companions, your partner, close relatives, and quest characters you have met personally. A mention in world news alone does not add someone to the list.
- **Quest-related characters** includes the issuers and identified targets of accepted quests and quests awaiting a final report. Each person appears once, even if several quests involve them. Buying a report about a stranger leaves them outside your list of acquaintances.
- A travel report records the origin, destination, purpose, and estimated arrival as of the query date. [Autonomous travelers](npc-travel.md) may reroute or encounter delays. The map marks the recorded position and lets you preview a route there. It does not track later movements.
- When a route passes through a dungeon, the map points only to the last town visited. Reports on people still awaiting rescue conceal hidden locations, floor numbers, and quest solutions. **Quest clues** (委托线索) remain a separate service.
- For detained, missing, or deceased characters, reports include only confirmed facts. Changes far away leave existing reports intact. A time of death appears only when an existing death record supplies it.
- A consultation consumes no in-game time, triggers no quest handoff, and completes no objectives. Only the player character pays. Each successful purchase updates that person's record. Invalid selections and insufficient funds incur no charge.

## Configuration and saves

- The `info` facility provides this service. The Classic World defines its locations in `src/content/world.json`. Random worlds assign it through `src/world/generated-settlements.ts`. In `src/content/npc-intelligence.json`, `consultationGold` sets the fee per query.
- `src/systems/npc-intelligence.ts` builds the lists and sorts them by Chinese name. Professions, hometowns, and sequence numbers where necessary distinguish people with identical names. The `QUERY_NPC_INTEL` command checks the character ID and category, then verifies the facility, current eligibility, and the player's gold before charging.
- `knownNpcIds` tracks the people the current player character has met. `npcIntel` keeps the latest report per character ID. Each report copies the relevant values and timestamp without retaining references to live characters, activities, or routes. Save validation checks character and town references, road connectivity, and timestamps. An old report may contain an estimated arrival time that has already passed.
- If an older save, including v0.5.2, lacks a list of acquaintances, the game reconstructs it from the current generation's interactions, relationships, and family records. For someone elsewhere with no reliable location record, the game displays “No whereabouts report yet. Visit an Information Agency to ask.” (暂无行踪情报，请前往情报所查询。) An heir starts out knowing their close relatives. The previous character's private contact list and reports stay behind when the heir receives the estate. Residents and journeys continue in the same world.

Run `npm test -- tests/npc-intelligence.test.ts` to check queries, character lists, historical map locations, and succession rules in isolation.

---

<a name="zh-cn"></a>

# P4.2.1 情报所与人物档案

[English](#en) · **简体中文**

## 试玩路线

1. 在经典世界的溪桥村广场与阿兰交谈，到酒馆接取「送往白橡的信」。
2. 留在溪桥村。在交信前进入「情报所」，从「查询对象」选择「任务相关角色」，再从「选择角色」找到收件人。即使双方从未见面，也能凭正在进行的委托打听此人的行踪。
3. 切换到「已认识的角色」，选择阿兰，查看主角持有的金币和费用，点「查询行踪」。默认每次收取 10 G。点击「地图定位」查看当时所在的城镇或路段。
4. 在旅店等待数周，打开「委托日志」中的「人物档案」，对照获取日期和距今时间。若阿兰已离开原地，档案仍然保留上次得知的位置。可以再次付费查询，也可以在旅途中到达她所在的城镇并与她交谈。
5. 另开一局，在送信期限内前往白橡镇，交信后返回报告。委托结案后，专属于这份委托的角色会从「任务相关角色」移除，见过面的收件人仍在熟人名册中。

经典世界的溪桥村、白橡镇、赤杉镇等地设有情报所。新随机世界的起点、各地区中心和城市也有这项设施。关闭动态世界模拟后仍可查询，缺少国籍等资料时显示「不详」。

## 消息来源与时效

| 来源 | 可知内容 |
| --- | --- |
| 亲眼所见 | 已认识、此刻在场的人物，以及正式队员和随队的护送、营救对象。 |
| 相遇记录 | 最近一次直接互动或到达城镇时亲眼见到熟人的情况。 |
| 情报所记录 | 上次付费时的姓名、职业、国籍、故乡、状态和可公开的行踪。 |

- 「已认识的角色」包括交谈或赠礼的对象、曾经的同伴、伴侣、近亲和亲自接触的委托人物。只在世界新闻中出现过的人不会自动进入名册。
- 「任务相关角色」汇总已接取与待报告委托的发布人和已明确身份的目标。同一人关联多项委托时合并显示。购买记录不会使陌生人成为熟人。
- 旅行情报会列出当时的出发地、目的地、旅行目的和预计抵达时间。[自主旅行](npc-travel.md#zh-cn)途中可能改道或受阻。地图用原记录标注位置，保留路线预览，无法追踪后续移动。
- 路段经过地下城时，定位只指向此前经过的城镇。营救目标尚未获救时，不显示隐藏位置、楼层或解法。调查「委托线索」仍使用原有独立交互。
- 人物被拘押、行踪不明或死亡时，仅报告可确认的信息。远处人物的变化不会改写旧记录。死亡时间以已有离世记录为准。
- 咨询不消耗旅历时间，不会触发任务交接或完成目标，也不会使用队友财产。每次成功购买都会更新这一人的记录。无效选择或金币不足时不收费。

## 配置与存档

- 城镇由设施 `info` 提供服务。经典地图在 `src/content/world.json` 中配置，随机地图的分配规则在 `src/world/generated-settlements.ts`。单次费用在 `src/content/npc-intelligence.json` 的 `consultationGold` 中配置。
- `src/systems/npc-intelligence.ts` 生成候选名册，按中文名称排序，同名者用职业、故乡和必要的序号区分。命令 `QUERY_NPC_INTEL` 用角色标识和类别校验查询，付款前重新核对设施、当前资格和主角金币。
- `knownNpcIds` 保存本代主角结识的人，`npcIntel` 以人物标识索引最新一份记录。记录复制当时的字段和时间，不持有角色、活动或路线对象的引用。存档校验会核对人物与城镇引用、路段连通性和时间，允许预计抵达时间早于当前日期。
- v0.5.2 等旧档缺少名册时，从本代的交往记录、关系和家庭资料恢复。没有可信位置记录的异地人物显示「暂无行踪情报，请前往情报所查询。」继承时新主角认识近亲，上一代的私人名册和情报不随财产传递，世界中的居民和旅程继续存在。

运行 `npm test -- tests/npc-intelligence.test.ts` 可单独检查查询、名册、历史定位和代际规则。
