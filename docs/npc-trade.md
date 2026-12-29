<a name="en"></a>

# P4.2.5 · Trading with residents · v0.10.0

**English** · [简体中文](#zh-cn)

## Three trades to try

Start a **Classic World** (经典世界) as a **Warrior** (战士), keep world simulation enabled and enter **41** as the world seed. Use the default party. You can make the first two trades in sequence without passing time.

| Test | Where to go | What to do |
| --- | --- | --- |
| 1 · Buy | Creekbridge Village (溪桥村) → Square (广场) → Tovin (托温) | Choose **Trade** (交易) → **Buy** (购买) → grain (谷物). Set quantity to 2 and confirm (确认交易). Both units move into your backpack and Tovin runs out of grain. |
| 2 · Sell | Tavern (酒馆) → Travelers and companions (旅人和同伴) → Tarn (塔伦), the stonemason | Choose **Trade** → **Sell** (出售). Sell him one of your two healing potions (治疗药). Check both wallets and your remaining potion. A fresh item holder search can find the potion he bought. |
| 3 · Meet a traveling resident | Start again with seed 41. Travel straight to White Oak (白橡镇). | At hour 36, meet Luo Lan (洛岚). Buy his last piece of trail bread (炉背干饼). Close and reopen Trade to check the sale. Choose **Continue traveling** (继续旅行) and arrive at hour 48. |

These steps use named residents with their own belongings. For one-time offers on the same road, see [Merchant encounters](merchant-encounters.md).

## Choosing a trading party member

Select the person who will trade under **Trading character** (交易队员). A purchase uses that person's gold and backpack. A sale pays the same person. **Maximum** (最多) respects both sides' resources. Check the unit price, quantity, total and resulting balance before confirming.

**Buy and equip** (购买并装备) buys one eligible piece of equipment. Compare the two pieces before accepting. A replaced item goes back into the buyer's bag, so even a full bag can work when the slot is empty. Insufficient funds, a full receiving bag, an equipment restriction or a changed quote cancels the whole order.

## Which residents will trade?

- Approach someone in person in a safe settlement, at a town stopover or during their peaceful [road encounter](road-encounters.md). Wanted residents can still trade if otherwise eligible. An affinity of −30 or lower rules it out. Combat, detention, a guard stop or a pending roadside rescue must be resolved first.
- Active companions can trade on your side. They cannot act as the other party. Escort and rescue guests cannot trade on either side. The [Information Agency](information-agency.md) can help locate a seller. Its reports grant no access to their inventory.
- Only transferable goods in a backpack can change hands. Worn items, bound or unique items, quest goods and disabled content are excluded. Cautious or injured non-merchants keep one of each carried healing item for themselves.
- Ordinary residents generally buy consumables and trade goods. Soldiers also buy weapons and armor. Scholars accept materials and accessories. Merchants consider every eligible category. A useful item, a profit-seeking personality or affinity of at least 40 can broaden a buyer's interests.
- A non-merchant typically stops buying when they hold 3 of that item. A merchant stops at 16. Trust or personal usefulness raises the limit by 2 once. Gold, capacity and stack limits still apply.

## How offers work

Resident prices use the current public market as a reference before shop reputation discounts and taxes. A roadside meeting uses the nearer endpoint, with ties settled by the lower node ID in lexical order. Private trades generate no shop tax and leave public stock untouched.

| Counterparty | You pay | You receive |
| --- | ---: | ---: |
| Merchant by profession | 108% | 73% |
| Other resident | 115% | 55% |

Every 8 affinity points improve each side of the quote by one percentage point in your favor. Negative affinity reverses the adjustment. Profit-seeking residents widen each margin by six points. Non-merchants value favorite items, healing when injured and mana recovery when they know spells at 12 extra points in either direction. Before [trading traits](travel-trade-traits.md), your purchase rate stays within 96–145% and your sale rate within 38–88%. Purchases round up to at least 2 G and sales round down to at least 1 G per unit. Selling the same goods straight back costs gold.

The sale changes actual ownership. Recruitment, dismissal, a journey to trade, opening menus and saving or loading never refill a resident's bag. A subsequent theft uses the remaining goods. Meeting the resident refreshes character knowledge, while the item report keeps its original date and quantities until another paid search. The settlement economy works independently of these trips.

[Pricing and preferences](../src/content/private-trade.json) · [Profession matching](../src/content/npc-travel.json) · [Transaction checks](../src/systems/private-trade.ts)

<a name="zh-cn"></a>

# P4.2.5 · 与居民交易 · v0.10.0

[English](#en) · **简体中文**

## 三笔可以亲自尝试的交易

选择**经典世界**和**战士**出身，开启世界模拟，将世界种子设为 **41**。保持初始队伍不变。前两笔交易可以连续进行，期间无需等待。

| 测试 | 地点 | 操作 |
| --- | --- | --- |
| 1 · 买入 | 溪桥村 → 广场 → 托温 | 选择**交易 → 购买 → 谷物**，数量调为 2，点击**确认交易**。两份谷物进入你的背包，托温的谷物售罄。 |
| 2 · 卖出 | 酒馆 → 旅人和同伴 → 桥面石匠塔伦 | 选择**交易 → 出售**，把开局两瓶治疗药中的一瓶卖给他。核对双方金币与自己剩下的一瓶药。重新查询物品持有人，可以查到他买下的药。 |
| 3 · 途中交易 | 重新用种子 41 开局，立即前往白橡镇 | 第 36 小时偶遇洛岚。买下他最后一份炉背干饼，关闭交易再打开，确认已经售罄。选择**继续旅行**，第 48 小时抵达。 |

这三笔交易都会改变具名居民的个人财产。同一路段的临时商贩示例见[旅途商贩](merchant-encounters.md#zh-cn)。

## 指定交易队员

在**交易队员**中选择经手人。买入由该队员付款并收货，卖出所得归该队员。**最多**会考虑双方的实际交易能力。确认前可核对单价、数量、总价与交易后的余额。

勾选**购买并装备**可以直接买入一件适用装备。确认前可以比较新旧装备。替换下来的旧装备要放回购买者自己的背包。如果对应部位原本为空，即使满包也可以直接穿戴。金额不足、接收方放不下、装备条件不符或报价变化时，整笔交易取消。

## 哪些居民愿意交易

- 在安全的城镇、中途停靠的城镇或和平的[旅途偶遇](road-encounters.md#zh-cn)中当面交易。被通缉的居民仍可交易。好感不高于 −30 时，对方会拒绝。战斗、羁押、卫兵拦截和待处理的路边救援都要先解决。
- 正式队员可以代表己方买卖，不能作为交易对方。护送和营救中的临时同行者不能参与买卖。[情报所](information-agency.md#zh-cn)能帮你找到卖家，凭报告无法远程交易。
- 双方只能转让背包中的可交易物品。身上穿戴的装备、绑定物品、唯一物品、任务物品和尚未启用的内容均不参与交易。性格谨慎或受伤的非商人会为自己保留每种随身治疗物品各一件。
- 普通居民通常收购消耗品和贸易品。士兵还收武器与防具，学者还收材料与饰品。职业商人考虑所有可交易类别。物品对本人有用、性格逐利或好感达到 40 时，居民可能接受更多类别。
- 同类物品一般收到持有 3 件为止，职业商人通常收到 16 件。信任你或物品有用时，上限提高 2 件，两者不叠加。实际还要看金币、背包容量和堆叠上限。

## 报价如何计算

以当地商铺尚未应用声望折扣和税费的报价为基础。路上遇到居民时参考较近的一端，正好在中点时按地点编号的字典序取靠前者。私人交易不收商铺税，也不改变公共库存。

| 交易对象 | 玩家买入 | 玩家卖出 |
| --- | ---: | ---: |
| 职业商人 | 108% | 73% |
| 其他居民 | 115% | 55% |

好感每增加 8 点，买入比例降低 1 个百分点，卖出比例提高 1 个百分点。负好感反向调整。逐利者会把买入比例调高 6 个百分点、卖出比例调低 6 个百分点。对非商人来说，心爱之物、受伤时的治疗物品及掌握法术后需要的法力恢复物品更有价值，买卖两种比例均提高 12 个百分点。在应用[交易特质](travel-trade-traits.md#zh-cn)之前，买入比例为 96%～145%，卖出比例为 38%～88%。买入单价向上取整，最低 2 G。卖出单价向下取整，最低 1 G。原地买入再卖回会损失金币。

成交后物品归属随之改变。招募、解散、经商旅行、打开界面和存读档都不会补满居民背包。之后的偷窃以实际剩余物品为准。当面接触会刷新人物行踪，已购的物品报告则保留查询时的日期和数量，直到再次付费查询。城镇经济可以独立运转。

[价格与收购偏好](../src/content/private-trade.json) · [职业匹配](../src/content/npc-travel.json) · [交易校验](../src/systems/private-trade.ts)
