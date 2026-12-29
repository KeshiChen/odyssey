<a name="en"></a>

# Information Agency, market prices and personal records · v0.11.0

**English** · [简体中文](#zh-cn)

## Try it in the game

1. Start a new Classic World (经典世界) with seed `42`, world simulation enabled and a warrior (战士). Talk to Aran (阿兰) in the square (广场) in Creekbridge Village (溪桥村), then accept **A Letter to White Oak** (送往白橡的信) at the tavern (酒馆).
2. Stay in Creekbridge Village. Before delivering the letter, visit the **Information Agency** (情报所). Under **Query category** (查询对象), choose **Quest-related characters** (任务相关角色). Find the recipient, Fenn (斐恩), under **Select character** (选择角色). An active quest lets you ask about the recipient even if you have never met.
3. Switch to **Known characters** (已认识的角色), choose Aran, and compare **Gold held** (持有金币) with the **Consultation fee** (查询费用). Select **Query whereabouts** (查询行踪). Each successful query costs 10 G by default. Choose **Locate on map** (地图定位) to see the town or road segment where Aran was at the time of the report.
4. Save in a manual slot. To see how a report ages, wait 21 days at the inn (旅店). **This will expire the delivery quest.** Open **Quest Log → Character Records** (委托日志 → 人物档案) and compare the **Report date** (情报获取日期) with **Time elapsed** (距今时间). The report still places Aran in Creekbridge Village. Buy an update to see her traveling home on the road from 蕨坳镇 to 榆溪村.
5. Reload the manual save, reach White Oak Town (白橡镇) before the deadline, deliver the letter, and return to report back. When the quest closes, characters linked only to that quest disappear from **Quest-related characters**. Fenn stays on your list of known characters.

In the Classic World, Creekbridge Village, White Oak Town, Red Cedar Town (赤杉镇), and other settlements have an Information Agency. New random worlds also provide one at the starting settlement, each regional center, and every city. You can still buy reports with world simulation disabled. Missing details, such as citizenship, appear as **Unknown** (不详).

## Search by name

Choose **Enter a name** (手动输入姓名) under **Query category**. Enter a full name, such as 托温. You can ask about someone you have never met. Partial names do not produce suggestions. If several people share a name, choose one by profession, hometown and, if needed, number.

Select **Query whereabouts** to pay the usual fee. A missing name, a mismatch or insufficient funds costs nothing. The agency withholds concealed quest identities and dungeon locations. Buying a report leaves your acquaintance list unchanged. Enter the same name again to read the saved report for free or pay for updated information.

## Compare markets

Select **Commodity market prices** (商品市场行情), a category (商品类别) and a commodity (选择商品). **Check prices** (查询行情) charges the protagonist 10 G once. Reports cover public shops. The buy column shows what you pay, the sell column what you receive. Both include local taxes and the protagonist's reputation and [trading traits](travel-trade-traits.md) at the time of purchase. A quotation with no stock (无货) cannot be filled at that moment.

Sort by buy or sell price, scarcity or Chinese town name. Each page has up to eight towns. **Locate on map** (地图定位) opens the normal route planner. Stock and prices may change before arrival. The highlighted difference compares single units before travel expenses. The report does not check border admission or promise a profit.

**Recent prices** (近期行情) recalls up to five distinct commodities free of charge. A new purchase for the same commodity replaces that report. Time, war, ownership changes and personal trades never rewrite a purchased report. Shops show live local prices and label any historical bid from elsewhere. The successor keeps the world's stock and starts with no purchased reports. The shared fee and report limit are in `src/content/npc-intelligence.json`. See [examples](commodity-economy.md).

## Find an item holder

1. In the Information Agency, set **Query category** (查询对象) to **Item holders** (物品持有人). Choose **Item category** (物品类别), then **Select item** (选择物品). The lists cover weapons, armor, accessories, consumables, materials and trade goods. Quest items, keys, bound items and items that cannot be sold are excluded.
2. Check the price and select **Query holders** (查询持有人). A completed search costs the protagonist 10 G by default, including a search with no matches. An invalid selection or insufficient funds costs nothing. You can investigate strangers and travelers in other regions. The search excludes shops, the protagonist, companions, temporary guests, deceased residents and people whose location cannot be disclosed.
3. Each card shows one person's name, profession, status, total quantity, last known location and report date. **Backpack** (背包) counts carried copies that can be targeted for theft when the person is accessible. **Equipped** (已装备) counts worn gear, which cannot be stolen. Use **Previous page** (上一页) and **Next page** (下一页) to browse six holders per page. **Locate on map** marks the recorded town or road.
4. **Recent reports** (近期记录) reopens the last five distinct item searches for free. A repeat purchase replaces the report for that item. Later changes in ownership, equipment, location, wanted status or life status do not change an old report, even after you personally meet the holder. Finding someone this way gives you no other personal details and does not add them to your acquaintances.

### Searches to try

Each resident receives their own gear and backpack at creation. Search results reflect actual holdings, which can vary by seed even for residents with the same profession. Start the first two searches in a fresh game with the same settings as above.

- **Rare equipment.** Before waiting, search **Armor → Bronze mirror shield** (防具 → 铜镜法盾). Runa (露娜) and Melira (梅莉拉) each have one equipped. Their reports show **背包 ×0** and **已装备 ×1**.
- **A traveling holder.** Wait seven days at the inn in Creekbridge Village. Search **Weapons → Road saber** (武器 → 驿路短刀). Aldren (阿尔德伦) has one equipped and is on the road from White Oak Town to Shallowford Town (浅川镇). Wait another seven days and reopen the old report. The map still highlights the original road. A paid update now shows him working in Shallowford Town.
- **An item changing hands.** Start a separate game with seed `7` and follow the [theft walkthrough](npc-interactions.md). Search **Consumables → Dried fruit** (消耗品 → 余火晾果) before the first theft. After the successful check, reopen the report. Tovin still has two fruits in that report. Pay for an update and his count drops to one.

Searches read saved equipment and backpack contents, including those of newly arrived replacement residents. Opening the agency never restocks anyone. Loading a pre-v0.8.0 save preserves that world's possessions and existing item reports, so the examples above may differ there.

## Follow a reported road

Choose either reported endpoint on the map to plan your approach. A character report, personal observation or holder report from the past seven days raises the chance of spotting that person on the same road from 55% to 95% if your paths actually cross. [Meeting a traveler](road-encounters.md) updates the character record. To check what they carry now, buy a fresh holder report.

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
- `src/systems/item-intelligence.ts` handles `QUERY_ITEM_INTEL`. The command validates the agency, enabled item definition and funds, then looks up carriers by item ID. It reads each resident's own inventory and equipment. The newest report for each searched item goes into `itemIntel`, limited by `itemReportLimit` in `src/content/npc-intelligence.json`. Save validation checks holder IDs, quantities, timestamps and map references. Both character and item reports store the **Wanted** (通缉) marker as seen at the time. An older v0.6.0 save starts without item reports and keeps the original character reports without inferring past warrants. Newly purchased item reports stay private to the current generation.
- `knownNpcIds` tracks the people the current player character has met. `npcIntel` keeps the latest report per character ID. Each report copies the relevant values and timestamp without retaining references to live characters, activities, or routes. Save validation checks character and town references, road connectivity, and timestamps. An old report may contain an estimated arrival time that has already passed.
- If an older save, including v0.5.2, lacks a list of acquaintances, the game reconstructs it from the current generation's interactions, relationships, and family records. For someone elsewhere with no reliable location record, the game displays “No whereabouts report yet. Visit an Information Agency to ask.” (暂无行踪情报，请前往情报所查询。) Heirs know their close relatives, the previous protagonist, that protagonist's spouse and past party members, including those who left. Other private contacts and purchased reports stay with the previous generation. Residents and journeys continue in the same world.

Run `npm test -- tests/npc-intelligence.test.ts tests/item-intelligence.test.ts tests/companions-intel.test.tsx` to check queries, item ownership, character lists, historical map locations, and succession rules in isolation.

---

<a name="zh-cn"></a>

# 情报所、商品行情与人物档案 · v0.11.0

[English](#en) · **简体中文**

## 试玩路线

1. 新建经典世界，种子填 `42`，选择战士出身，启用世界模拟。在溪桥村广场与阿兰交谈，到酒馆接取「送往白橡的信」。
2. 留在溪桥村。在交信前进入「情报所」，从「查询对象」选择「任务相关角色」，再从「选择角色」找到收件人斐恩。即使双方从未见面，也能凭正在进行的委托打听此人的行踪。
3. 切换到「已认识的角色」，选择阿兰，查看主角持有的金币和费用，点「查询行踪」。默认每次收取 10 G。点击「地图定位」查看当时所在的城镇或路段。
4. 先手动存档，再到旅店等待 21 天，观察情报如何过时。**等待这么久会让送信委托过期。** 打开「委托日志」中的「人物档案」，对照获取日期和距今时间。旧报告仍显示阿兰在溪桥村。再次付费查询，可看到她正在从蕨坳镇前往榆溪村的路上，准备返回故乡。
5. 读取刚才的手动存档，在送信期限内前往白橡镇，交信后返回报告。委托结案后，专属于这份委托的角色会从「任务相关角色」移除，斐恩仍在熟人名册中。

经典世界的溪桥村、白橡镇、赤杉镇等地设有情报所。新随机世界的起点、各地区中心和城市也有这项设施。关闭动态世界模拟后仍可查询，缺少国籍等资料时显示「不详」。

## 手动输入姓名

在「查询对象」中选择「手动输入姓名」，输入完整姓名，例如「托温」。即使从未见过本人，也能打听行踪。只输入部分姓名时不会列出候选人。遇到同名者，可按职业、故乡和必要的序号选择。

点击「查询行踪」后按原价收费。查无此人、对象不符或金币不足时不收费。情报所会保留未揭开的委托身份和地下城位置。购买情报不会把陌生人加入熟人名册。再次输入同一姓名即可免费回看旧记录，也可以付费更新。

## 比较各地行情

选择「商品市场行情」，通过「商品类别」和「选择商品」确定商货，点击「查询行情」。一次成功查询从主角扣除 10 G。报告覆盖各地普通商铺。买入价是你支付的金额，卖出价是你收到的金额，均已计入当地税费、适用的声望折扣和查询时主角的[交易特质](travel-trade-traits.md#zh-cn)。标有「无货」的报价当时无法购入。

可按买入价、卖出价、供应状况或城镇名称排序，每页最多八座城镇。「地图定位」可打开常规路线规划。突出显示的单件价差未扣除旅费，报告也不会替你检查入境资格。实际成交价以抵达时的商铺为准。

「近期行情」免费保留五种不同商货的记录。同一种商品重新付费后替换旧报告。时间推进、战争、易主和买卖不会改写历史报告。商铺显示本地现价，异地报价注明采集日期。继承人延续世界库存，需要自行购买行情。费用与报告数量上限见 `src/content/npc-intelligence.json`。详见[跑商示例](commodity-economy.md#zh-cn)。

## 查找物品持有人

1. 在情报所把「查询对象」切换为「物品持有人」，依次选择「物品类别」和「选择物品」。可查武器、防具、饰品、消耗品、材料和贸易品。委托物品、钥匙、绑定或不可出售的物品不在列表内。
2. 核对费用后点击「查询持有人」。完成一次查询默认收取主角 10 G，即使没有查到持有人也会收费。无效选择和余额不足时不收费。可查外地陌生人和旅途中的居民，结果排除商店、主角、正式队员、临时同行者、已故居民及位置无法公开的人物。
3. 每张卡片列出一位持有人的姓名、职业、状态、持有总数、最后已知位置和情报日期。「背包」显示随身携带的数量，实际接触到本人时可尝试偷窃。「已装备」显示穿戴中的数量，无法偷取。每页最多六人，用「上一页」「下一页」翻页。点击「地图定位」查看当时的城镇或路段。
4. 「近期记录」可免费回看最近查询的五种物品。再次付费查询同一种物品会替换该物品的旧记录。此后即使物品转手、换装、人物移动、通缉状态变化、人物离世或亲自见面，旧报告仍保留查询时的信息。查出陌生人不会获得其他个人资料，也不会使对方进入熟人名册。

### 查询示例

居民创建时各自获得装备和背包物品。查询结果取自个人实际财物，即使职业相同，换个种子也可能查到不同的物品。前两项查询用上文的设置重新开局。

- **稀有装备。** 开局先不等待，查询「防具 → 铜镜法盾」。露娜和梅莉拉各装备了一面，报告都显示「背包 ×0」「已装备 ×1」。
- **在途持有人。** 在溪桥村旅店等待七天，查询「武器 → 驿路短刀」。阿尔德伦装备着一把，正从白橡镇前往浅川镇。再等七天后打开旧报告，地图依然标出原来的道路。再次付费查询，可以看到他正在浅川镇工作。
- **物品转手。** 另用种子 `7` 按[偷窃示例](npc-interactions.md#zh-cn)的步骤操作。第一次偷窃前先查询「消耗品 → 余火晾果」。偷窃成功后重看旧报告，托温仍有两份晾果。再次付费查询，持有量才会变成一份。

查询会读取居民实际保存的装备和背包，包括后续补充的新居民。打开情报所不会补充任何人的物品。读取 v0.8.0 之前的旧档会保留原有财物和物品情报，结果可能与上面的新开局示例不同。

## 循线寻找旅人

在地图上选择报告所示路段的任一端点规划路线。过去七天内的行踪、目击或物品持有人记录，能让同一段路上实际交会时的发现率从 55% 提高到 95%。[亲身遇见旅人](road-encounters.md#zh-cn)会刷新人物行踪。要核对当前持有物品，需重新查询。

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
- `src/systems/item-intelligence.ts` 处理 `QUERY_ITEM_INTEL`。先核验设施、已启用的物品定义和支付能力，再按物品标识查询每位居民的个人背包与装备。每种物品仅保留最新报告，储存在 `itemIntel` 中，数量上限由 `src/content/npc-intelligence.json` 的 `itemReportLimit` 配置。存档会校验持有人标识、数量、时间及地图引用。人物与物品报告均保存查询时的「通缉」标记。v0.6.0 旧档初始没有物品报告，原有人物情报原样保留，不追补当时的通缉状态。新购买的物品情报也不会传给继承人。
- `knownNpcIds` 保存本代主角结识的人，`npcIntel` 以人物标识索引最新一份记录。记录复制当时的字段和时间，不持有角色、活动或路线对象的引用。存档校验会核对人物与城镇引用、路段连通性和时间，允许预计抵达时间早于当前日期。
- v0.5.2 等旧档缺少名册时，从本代的交往记录、关系和家庭资料恢复。没有可信位置记录的异地人物显示「暂无行踪情报，请前往情报所查询。」继承时新主角认识近亲、上一代主角及其配偶和正式队友，包括已离队的旅伴。上一代的其他私人联系人和情报不会传给继承人，世界中的居民和旅程继续存在。

运行 `npm test -- tests/npc-intelligence.test.ts tests/item-intelligence.test.ts tests/companions-intel.test.tsx` 可单独检查查询、物品归属、名册、历史定位和代际规则。
