<a name="en"></a>

# P4.2.5 · Trading between settlements · v0.10.0

**English** · [简体中文](#zh-cn)

## Routes to try

Use a fresh Classic World (经典世界), Warrior (战士), seed **42**, with world simulation enabled for each group. Leave immediately unless the instructions say to wait. [Resident trades](npc-trade.md) cover checks 1–3 and [merchant encounters](merchant-encounters.md) cover 4–6.

**7–9 · A profitable trip.** In Creekbridge Village (溪桥村), open the shop (商铺) and search for river flax (溪纺亚麻). Buy five units singly. The quotes are 8, 8, 8, 9 and 9 G. Local stock falls from 20 to 15. Travel directly to Willow Lantern Village (柳灯村), continuing past any encounters. Sell those five units to its shop for 17, 13, 10, 9 and 8 G. Your purse rises from 120 to 131 G including travel expenses. The last sale earns much less than the first.

**10–11 · War and recovery.** Stay in Creekbridge and wait 24 days at the inn. Pay the agency for salt (海盐) prices. Sort by supply and find 蕨坳镇. Its country is at war. The report shows a shortage, 2 of 4 units, at 14 G to buy and 8 G to sell. Wait another nine days and purchase a fresh report. After peace, stock reaches 4 of 4 and quotes are 9 and 6 G. These are observations for this route and date. Other wars can close different roads.

**12–14 · Historical intelligence and saves.** At the agency (情报所), choose 商品市场行情 → 贸易品 → 谷物 and press 查询行情. The protagonist pays 10 G. Creekbridge has 12 grain at 2 G. Buy four in its shop. The next unit now costs 3 G and the shop has eight. Save manually in town, reload and reopen the report. It still shows 12 at 2 G until you pay again. Sort by sale price, page through the towns and choose 地图定位 to plan a trip. The price gap excludes travel costs and changes as you trade.

## Which inventory changes?

| Action | What changes |
| --- | --- |
| Trade with a resident in person | The two participants' own gold and belongings. A traveler keeps them after arriving. |
| Trade with a roadside merchant | The selected character's belongings and that encounter's stock, budget and remaining request. |
| Trade with a public shop | The selected character, the town's inventory and the current owner's tax receipts. |
| A day passes | Abstract local output, demand, imports and exports change participating shop stock. |

A resident's trade journey is a personal motive. No named trader, shipment, household or background profit calculation is required. Imports and exports are intentional sources and sinks. The world does not conserve commodity units globally.

## What determines stock?

[Balance settings](../src/content/commodity-market.json) cover all trade goods, six materials and four food or drink items. The initial assortment still comes from the classic data or saved world. At midnight every shop processes existing commercial lines and both staples, grain and salt. Selling a foreign commodity to a new market opens that line. Its fallback baseline is 3, 4 or 5 units in a village, town or city. Absent goods have zero available units. Equipment, basic medicines and the black market use ordinary refill rules. Turning world simulation off retains legacy stock and pricing rules.

[Daily accounting](../src/systems/commodity-market.ts) runs after world events and warfare. It reads each road once and each shop's participating goods twice, first to freeze regional supply and then to apply the following change. Let **B** be baseline units, **r** current stock divided by B, **g** equal to 1 − r, and **p** the regional price index.

```text
change = B × ((production + imports + reserves) × supplyFactor
              − consumption − exports + 0.075 × g)
```

- Production starts at 11.5% of baseline for low-index goods, 7.9% for ordinary goods and 4.7% for imports. Multiply by 0.66 + 0.004 × prosperity + 0.0025 × security.
- Demand uses 0.79 + min(population, 300) / 1000 + prosperity / 500, with −0.05 for villages and +0.07 for cities. Clamp to 0.8–1.3. Daily consumption is 9% for grain and prepared foods, 7.6% otherwise, multiplied by demand. Wartime food, salt and mineral demand rises by 28%.
- Road access weights each link by safety, diplomatic relations and both border policies. War or closure cuts a foreign link. Wilderness junctions contribute 32% of a direct connection. Take the square root of the sum, capped at 1.35, with a 45% boost for eight days after fighting ends if the country remains at peace.
- Imports equal 0.20 × positive gap × access × p × (0.55 + 0.45 × regional supply ratio), with regional supply capped at 2. Exports equal 0.18 × positive surplus × access / p. Local reserve supply is 0.22 × max(0, 0.82 − r).
- The existing supply factor applies once to incoming supply. Shortages can persist during a siege. Harvest, drought and mining accidents use the [world event schedule](../src/content/world-events.json). Notices appear in the shop and World Affairs. Their effects expire normally.
- Carry thousandths of a unit between days and apply whole units to the existing shop inventory. The range is 0–9,999. A larger legacy balance can fall through exports but cannot increase. Player trades are already in the stock figure and never replay.

## How prices change

[Shop pricing](../src/core/economy.ts) combines the regional index and the existing three-day trend, then multiplies by local demand, the event and war price factor and the supply adjustment. Below baseline, supply adds 88% of the proportional shortfall. Above baseline, it subtracts 32% of the proportional excess, with a floor of 0.5. The final multiplier is bounded to 0.4–3.25 before the shop reputation discount and local tax.

Each shop purchase removes one unit. The bid for a sale uses stock **after** adding that unit and stays below its repurchase price. The spread uses the existing trade rate for goods and materials and 50% for foods. Public quotes include tax. Private quotes use the local reference before reputation or tax. A procurement contract fixes its reimbursement when posted.

| Supply ratio | Shop label |
| --- | --- |
| Below 25% | Severe shortage (严重短缺) |
| 25% to below 60% | Shortage (短缺) |
| 60% to below 140% | Normal (正常) |
| 140% to below 200% | Ample (充足) |
| 200% or more | Surplus (过剩) |

## Continuity

Schema 5 saves retain their original stock and NPCs. Missing fractional balances start at zero on the next midnight with no catch-up. World stock, fractions, wars and active economic events continue through succession. The new protagonist starts without the previous character's market reports. Safe saves still require resolving road encounters first. See the [ten-year measurements](economic-simulation.md).

<a name="zh-cn"></a>

# P4.2.5 · 城镇商货与供需 · v0.10.0

[English](#en) · **简体中文**

## 可复现的试玩路线

每组用经典世界、战士、种子 **42** 单独开局，开启世界模拟。除指定等待外，直接行动。第 1–3 项见[居民交易](npc-trade.md#zh-cn)，第 4–6 项见[旅途商人](merchant-encounters.md#zh-cn)。

**7–9 · 跑一趟有利润的商路。** 在溪桥村商铺搜索溪纺亚麻，逐件购入五件，价格依次为 8、8、8、9、9 G，库存从 20 降到 15。立即前往柳灯村，途中偶遇选择继续旅行。进商铺将五件依次卖出，可得到 17、13、10、9、8 G。扣除旅费，个人金币从 120 增至 131 G。最后一件的收购价已经比第一件低了 9 G。

**10–11 · 观察战时短缺与停战后的恢复。** 在溪桥村旅店等待 24 天，用情报所查询海盐行情。按供应状况排序，找到蕨坳镇。此时当地所属国正在交战，海盐库存为 2，常备量为 4，供应短缺，买入价 14 G、卖出价 8 G。再等待 9 天，重新付费查询。当地已停战，海盐恢复到 4 件，买入价 9 G、卖出价 6 G。其他战局可能阻断不同的商路。

**12–14 · 对比历史行情并存读档。** 在情报所选择「商品市场行情 → 贸易品 → 谷物」，点击「查询行情」，主角支付 10 G。溪桥村有 12 件谷物，买入价 2 G。去商铺买四件，现货剩八件，下一件要 3 G。在城镇手动保存、读取，再看旧报告，仍显示 12 件、2 G。重新付费才会更新。按卖出价排序，翻页后点「地图定位」规划路线。单件价差没有扣除旅费，也会随交易改变。

## 哪些库存会变化

| 行动 | 影响范围 |
| --- | --- |
| 与居民当面交易 | 双方各自的金币与财物。旅人到达下一座城镇仍保留交易结果。 |
| 与路边商人交易 | 选中队员的财物，以及本次偶遇的库存、预算与求购余量。 |
| 在城镇商铺交易 | 选中队员、当地商铺库存和当前属国的税收。 |
| 跨越午夜 | 参与模拟的商品按城镇生产、消费和抽象进出口结算。 |

居民的「经商」只表示其出行目的。市场无需等待特定居民送货，也不跟踪家庭消费、单笔货运或商人的离线盈亏。抽象进口和出口分别代表外部供给和需求，不强求全世界的商货总数守恒。

## 每日库存怎样变化

[平衡配置](../src/content/commodity-market.json)覆盖全部贸易品、六种材料和四种食品饮品。开局沿用经典地图或随机世界的原始铺货。每天处理商铺已有的商货以及谷物、海盐。首次向当地卖入外来商货会开出新的库存条目。没有预设常备量时，村、镇、城分别采用 3、4、5 件。未进货时现货为零。装备、基础药品与黑市仍按原规则补货。关闭世界模拟时保留原有的库存和计价逻辑。

[每日结算](../src/systems/commodity-market.ts)在世界事件和战争更新后运行。先检查各条道路，再统计同地区各类商品的供给，最后统一更新库存。设常备量为 **B**，现货与常备量之比为 **r**，缺口 **g** 等于 1 − r，地区价格指数为 **p**。

```text
库存变化 = B × ((产出 + 进口 + 储备补给) × 供应系数
                − 消费 − 出口 + 0.075 × g)
```

- 低价产区、一般商品和依赖进口的商品，日产出率分别为 11.5%、7.9% 和 4.7%，再乘以「0.66 + 0.004 × 繁荣 + 0.0025 × 治安」。
- 需求系数为「0.79 + 人口（最多按 300 人）/ 1000 + 繁荣 / 500」，村减 0.05，城加 0.07，最终限制在 0.8–1.3。谷物和食品饮品每日消耗率为 9%，其他商品为 7.6%，再乘以需求系数。战时粮食、盐和矿料需求额外增长 28%。
- 各条商路的通行能力取决于道路安全、外交和双方边境政策。交战或闭关会阻断跨国商路。荒野路口按直连道路的 32% 计算。合计后开平方，最高为 1.35。停战后八天内，未卷入其他战争的国家获得 45% 的贸易恢复加成。
- 进口率为「0.20 × 正缺口 × 通行能力 × p ×（0.55 + 0.45 × 地区供应比）」，地区供应比最多按 2 计算。出口率为「0.18 × 超额比例 × 通行能力 / p」。本地储备补给率为「0.22 × max(0, 0.82 − r)」。
- 现有供应系数只作用于流入量一次，围城仍可能造成持续短缺。丰收、干旱和矿难沿用[世界事件调度](../src/content/world-events.json)，在商铺和世界时局显示，结束后对应影响消退。
- 不足一件的变化以千分之一件为单位结转。整件直接写入商铺库存，范围为 0–9,999。已超过上限的旧库存允许逐步出口，暂停新增。玩家交易即时入账，跨日不重复结算。

## 报价怎样变化

[商铺计价](../src/core/economy.ts)将地区指数与原有三日行情相加，再乘以当地需求、事件和战况的价格系数及供需调整值。低于常备量时，按缺口比例的 88% 提价。高于常备量时，按超额比例的 32% 降价，供需调整值最低为 0.5。总倍率限制在 0.4–3.25，再计算商铺声望折扣和当地税费。

商铺每次卖给玩家一件。玩家卖回时，按商店**收货后**的库存计价，回收价低于该件的重新买入价。贸易品和材料沿用原有折价率，食品按 50% 折价。商铺报价含税。私人交易采用计税和声望折扣前的当地参考价。采购委托的报销额按发布时的报价确定。

| 现货占常备量比例 | 供应状况 |
| --- | --- |
| 低于 25% | 严重短缺 |
| 25% 至不足 60% | 短缺 |
| 60% 至不足 140% | 正常 |
| 140% 至不足 200% | 充足 |
| 200% 及以上 | 过剩 |

## 存档与继承

继续使用第 5 版存档结构。旧档保留原有库存和居民，首次跨日从零余量开始计算，不回补过去的交易。继承时延续各地库存、产销余量、战争和经济事件，新主角需要自行购买行情。途中遇到商人仍须处理完偶遇，到达安全地点方可保存。详见[十年模拟结果](economic-simulation.md#zh-cn)。
