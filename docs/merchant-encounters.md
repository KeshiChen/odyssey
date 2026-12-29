<a name="en"></a>

# Roadside merchants · v0.11.0

**English** · [简体中文](#zh-cn)

## Three routes to try

Start a fresh **Classic World** (经典世界) as a **Warrior** (战士) with world simulation enabled for each row. Enter the seed before starting. Travel from Creekbridge Village (溪桥村) directly to White Oak (白橡镇) without waiting. The merchant stops you at hour 24 on this 48-hour road.

| Test | Seed | Before departure | At the midpoint |
| --- | ---: | --- | --- |
| 4 · Apothecary | 50 | Leave immediately. | Choose **View goods** (查看商品). Buy 2 of the 5 healing potions (治疗药) through **Trade** (交易). Close and reopen the window. There are 3 left, and the merchant has the gold you spent. |
| 5 · Clearance | 74 | Leave immediately. | Look for the merchant in a hurry (急于脱手的商人). Buy the single leather armor (皮甲) at the clearance price. It disappears from the list. |
| 6 · Premium request | 21 | Buy 5 grain (谷物) from the village shop. Use the same character for the sale. | The buyer (求购货物的商人) asks for 5 grain. Open Trade, choose **Sell** (出售), select grain and confirm all 5. The request closes. You can't buy that grain back from the merchant. |

Choose **Leave** (离开) to return to the encounter and **Continue traveling** (继续旅行) to depart. Continue past any later [traveling resident](npc-trade.md) without spending time on conversation or gifts to arrive at hour 48. Opening the preview, trading and closing the window consume no travel time. Remaining road expenses still apply.

## Who might you meet?

Rates use the reference price of the **departure end of the current road segment**, before shop discounts and taxes. “Pay” is your purchase rate and “Receive” is your sale rate. Gold is rounded per unit as in [resident trading](npc-trade.md). Weights are relative among eligible merchants.

| Merchant | Weight | Pay / Receive | Specialty |
| --- | ---: | ---: | --- |
| Wandering merchant (流浪商人) | 27 | 108% / 68% | Provisions, medicines and basic equipment |
| Foreign caravan (远方商队) | 18 | 87% / 64% | Materials and specialties from other regions when available |
| Arms merchant (武器商人) | 14 | 104% / 72% | Weapons, armor and accessories |
| Apothecary (药品商人) | 15 | 101% / 69% | Healing and recovery items |
| Treasure merchant (珍宝商人) | 3 | 138% / 78% | Uncommon and valuable gear |
| Black market merchant (黑市商人) | 5 | 114% / 75% | Unusual equipment, scrolls and eligible black market wares |
| Clearance merchant (急于脱手的商人) | 8 | 64% / 42% | A few discounted lots |
| Purchasing merchant (求购货物的商人) | 10 | 110% / 146% | A premium for 2–6 units of one specific item, subject to budget |

The black market requires alignment ≤ −25 or underworld reputation ≥ 20. Road danger increases this merchant's relative weight by the factor `1 + 5 × risk`. The pool can include transferable restricted goods, subject to ordinary border rules. Quest contraband, unique relics and bound items are excluded. A short list of basic goods is available if an entire category is disabled.

## Robbery and theft

Choose **Rob** (打劫) or **Steal** (偷窃) on the encounter card. A confirmation shows the opposition, the jurisdiction and the consequences. A wandering merchant, apothecary or clearance merchant travels alone. Arms, black market and purchasing merchants have one escort. Foreign caravans and treasure merchants have two.

- **Theft** uses the best eligible [stealth performer](npc-interactions.md). Each escort adds 3 to the merchant’s effective agility of 12. A successful check puts one unit of the selected cargo in the protagonist’s backpack and costs 2 alignment. A full bag or an empty stack prevents the attempt. Goods previously sold to the merchant are physical cargo too. Taking one back does not reopen a completed purchase order.
- **Robbery** starts a battle. On victory, living party members split the remaining wallet and take what fits from the actual cargo, starting with the most valuable items. Equipment follows the regular party dice rolls. The combat profiles grant no extra loot, experience or hunt credit.
- **Robbery or failed theft** triggers one [road assault](road-encounters.md). Alignment falls by 10, local reputation falls by 8 and wanted level rises by 40. Midpoint ties use the endpoint with the smaller internal ID. Town guards do not join this fight. A failed theft yields no goods even on victory. Retreat and surrender also leave the merchant’s property intact and the wanted record in force.
- After combat, **Continue traveling** resumes at the same point. The merchant has left and any pending hostile road encounter still applies.

## Timing, budgets and saves

- Each forward road segment between settlements gets one midpoint check. The base chance is 12%, plus 5 percentage points for a shop at both ends and 3 points for a regional crossing. Multiply by `1 − 0.8 × road risk` and by `1 + (mean prosperity − 50) / 200`. A siege at either end halves the result. After a successful encounter there is a 48-hour cooldown, even if you decline to trade. Turning back does not create another check.
- When several events coincide, resolve pending [real traveler encounters](road-encounters.md) first, then the merchant, then the scheduled hostile encounter. Each keeps its own progress. The world seed, ordered endpoints and encounter hour determine the merchant's random stream. Reopening the window changes neither prices nor stock.
- The displayed wallet limits purchases. The same inventory and equipment checks apply as for private trades. You can change the participating party member. Only the active encounter holds the merchant's remaining goods, gold and request. Continue traveling to remove this merchant. Your completed purchases and sales persist.
- Temporary merchants cannot be hired. They never enter the population, relationship records, item holder reports or NPC travel schedules. Their stock never comes from a public shop and does not replenish one. Town markets can recover without a caravan arriving.
- Roadside saving remains unavailable. Save at a safe town stopover to preserve the party's property and the cooldown. A previous save with no encounter timestamp starts without a cooldown.

[Encounter settings and item pools](../src/content/road-merchants.json) · [Merchant generation](../src/systems/road-merchants.ts) · [Encounter tests](../tests/road-merchants.test.ts) · [Robbery and theft tests](../tests/merchant-crime.test.ts)

<a name="zh-cn"></a>

# 旅途商贩 · v0.11.0

[English](#en) · **简体中文**

## 三条可以亲自尝试的路线

每一行都重新开局，选择**经典世界**、**战士**，开启世界模拟，填入对应的世界种子。不要等待，从溪桥村直接前往白橡镇。全程 48 小时，在第 24 小时遇到商人。

| 测试 | 种子 | 出发前 | 路段中点 |
| --- | ---: | --- | --- |
| 4 · 药品商人 | 50 | 立即出发 | 点击**查看商品**。选择**交易**，从 5 瓶治疗药中买下 2 瓶。关闭再打开交易窗口，商人还剩 3 瓶，金币增加了你支付的金额。 |
| 5 · 折价出售 | 74 | 立即出发 | 找到**急于脱手的商人**，以清仓价买下仅有的一件皮甲。成交后，皮甲从商品列表消失。 |
| 6 · 高价求购 | 21 | 在村里商铺买入 5 份谷物，留给同一名队员出售 | **求购货物的商人**要收 5 份谷物。打开交易，选择**出售**，选中谷物后一次卖出 5 份。求购结束，无法再从这名商人手中买回这批谷物。 |

选择**离开**返回偶遇界面，选择**继续旅行**启程。之后如果遇到[出行的居民](npc-trade.md#zh-cn)，直接继续旅行，不花时间交谈或送礼，即可在第 48 小时抵达。查看商品、交易和关闭窗口均不消耗旅行时间。剩余路程照常计费。

## 途中可能遇到谁

报价参考**当前路段出发地**的未税价格，不计商铺折扣。下表买入、卖出均从玩家角度计算。每件物品按[私人交易](npc-trade.md#zh-cn)的规则取整。权重用于比较满足条件的行商出现的相对可能性。

| 商人 | 权重 | 买入 / 卖出 | 特色 |
| --- | ---: | ---: | --- |
| 流浪商人 | 27 | 108% / 68% | 补给、药物与普通装备 |
| 远方商队 | 18 | 87% / 64% | 优先带来其他地区的材料与特产 |
| 武器商人 | 14 | 104% / 72% | 武器、防具与饰品 |
| 药品商人 | 15 | 101% / 69% | 治疗与恢复用品 |
| 珍宝商人 | 3 | 138% / 78% | 罕见或贵重的装备 |
| 黑市商人 | 5 | 114% / 75% | 少见的装备、卷轴及可交易的黑市货物 |
| 急于脱手的商人 | 8 | 64% / 42% | 少量折价货物 |
| 求购货物的商人 | 10 | 110% / 146% | 高价收购指定物品 2～6 件，受实际预算限制 |

黑市商人要求善恶值不高于 −25 或黑市关系达到 20。道路越危险，该类商人的相对权重越高，倍率为 `1 + 5 × 道路风险`。可转让的受限物品可以进入货池，过境仍按原有规则查验。任务违禁品、唯一遗物与绑定物品不能进入货池。某个类别的商品全部不可用时，改从基础货品中挑选。

## 打劫与偷窃

在旅途商贩界面选择**打劫**或**偷窃**，确认前可以看到对手、管辖地与行动后果。流浪商人、药品商人和急于脱手的商人独自出行。武器商人、黑市商人和求购货物的商人各有一名护卫，远方商队与珍宝商人各有两名护卫。

- **偷窃**由[潜行成功率最高的队员](npc-interactions.md#zh-cn)执行。商人基础敏捷为 12，每名护卫令检定时的敏捷增加 3。成功后主角背包获得所选货物一件，善恶值下降 2。背包已满或货物耗尽时不能尝试。商人刚收购的物品也在货包中，偷回物品不会恢复求购额度。
- **打劫**会立即交战。获胜后，存活队员平分商人现有的金币，优先带走价值较高的货物。装备按队伍掷点分配，装不下的货物留在原地。战斗不额外发放怪物掉落、潜能或讨伐进度。
- **发起打劫或偷窃败露**都会记一次[道路袭击](road-encounters.md#zh-cn)。善恶值下降 10，当地声望下降 8，通缉值增加 40。道路中点归两端内部编号较小的一方管辖，城镇卫兵不会参战。偷窃败露后即使战胜对方也拿不到财物。撤退或投降同样没有收获，通缉记录仍然有效。
- 战斗结束后，商人离开。点击**继续旅行**从原位置出发，原定的敌袭仍须处理。

## 时机、预算与存档

- 城镇间每段去程在中点检查一次。基础概率为 12%，两端均有商铺时增加 5 个百分点，跨地区再增加 3 个百分点。依次乘以 `1 − 0.8 × 道路风险` 和 `1 + (两端平均繁荣度 − 50) / 200`。任一端被围城时概率减半。遇见商人后有 48 小时冷却期，即使没有交易也一样。折返不再检查。
- 多种事件同时发生时，先处理[真实旅人偶遇](road-encounters.md#zh-cn)，再见商人，最后处理原定的敌袭。各自独立记录进度。世界种子、按方向排列的道路两端及相遇时刻共同决定商人的随机序列。反复打开窗口不会刷新价格或库存。
- 商人能收多少货取决于实际持有的金币。背包和装备校验沿用私人交易规则，可以更换交易队员。商人的余货、金币与求购数量只在本次偶遇中保留。继续旅行后商人离场，已成交的买卖仍然有效。
- 临时商人无法招募，不进入人口、关系记录、物品持有人报告或居民旅行日程。商人的货物既不从公共商铺扣除，也不补入公共商铺。即使没有商队抵达，城镇市场也会自行恢复。
- 路上偶遇期间仍不能存档。在安全的中途城镇可以保存队员财产与冷却时间。旧存档没有行商相遇时间时，默认没有冷却限制。

[相遇参数与商品池](../src/content/road-merchants.json) · [商人生成](../src/systems/road-merchants.ts) · [偶遇测试](../tests/road-merchants.test.ts) · [打劫与偷窃测试](../tests/merchant-crime.test.ts)
