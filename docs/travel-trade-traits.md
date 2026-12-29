<a name="en"></a>

# Travel and trade traits · v0.11.0

**English** · [简体中文](#zh-cn)

## Try it in Creekbridge Village

1. Start a Classic World (经典世界) as a Warrior (战士) with world seed **5** and default settings. In the tavern, inspect Aran (阿兰). She has Swift Walker (健步如飞), Business Sense (经商头脑) and Energetic (精力充沛).
2. Recruit her for **23 G**. In the shop, compare the staff (木杖) with each character selected. The protagonist pays **23 G** and Aran pays **22 G**. Leave without buying.
3. Travel straight to Moss Cave (苔石洞). After 24 hours the protagonist has **95 G** and 5 fatigue. Aran has **27 G** and 4 fatigue.

## On the road

Each able permanent member pays for their own full 24 hours of travel. A roadside recruit starts their clock at the meeting. Survivalist (荒野生存) reduces personal expenses by 20%. The game carries hundredths forward, so five days at the ordinary rate of 2 G cost a survivalist **8 G**. The route preview uses the same calculation and shows each share when they differ. Border duties and payments to avoid a fight remain separate.

Swift Walker reduces travel fatigue by 20%. Easily Tired (容易疲劳) increases it by 25%. The adjustment applies to both the usual 5 points per day and the 15 points for an unpaid day. Fractions carry forward until full rest or the fatigue cap.

Navigation modifies the party's chance of a hostile encounter on each road. Good Direction (方向感强) reduces this risk by 15% relative to its current value. Poor Direction (路痴) raises it by 15%. The strongest bonus and penalty apply once each. A 20% risk becomes 17%, 23% or 20% with both. The maximum adjusted risk per road is 88%. The departure preview combines the individual road probabilities. The game rolls those encounters when the party sets out. Navigation leaves enemy strength, meetings with travelers and merchants, offscreen incidents and market connectivity unchanged.

## Trading as a party

The selected trader supplies the wallet, bag and modifiers. The trader buttons show the applicable rates. Business Sense reduces purchase prices by 5% and improves sale prices by 5%. Spendthrift (不善理财) raises purchase prices by 8%. Seasoned Trader (老练商人) adds a further 5% in each favorable direction when dealing with a **named resident**, including on the road.

- Shops use regional conditions, stock and the usual reputation discount, then adjust for traits before rounding and tax. Buying and equipping in one action uses the same price. Market intelligence records the protagonist's quote at consultation time. New traits never rewrite a report.
- Resident and caravan offers start with the untaxed market reference without shop discounts. The trader's modifier applies once to the counterparty's rate. Buy prices round up and sale prices round down. Caravans and shops allow a 5% trait discount, private resident deals allow 10%, and all other trait price adjustments are limited to 10%.
- A bid stays below the cheapest repurchase price of the same unit, even if the party switches traders. Premium requisitions go into sealed cargo. They cannot be bought back. Character traits leave settlement production and consumption unchanged.

A transaction worth at least 10 G counts toward the trader's personal experience once per calendar day. Each traveler gets credit for completed travel days. See [trait events](trait-events.md), [balance settings](../src/content/balance.json) and [regression cases](../tests/travel-trade-traits.test.tsx).

<a name="zh-cn"></a>

# 旅行与交易特质 · v0.11.0

[English](#en) · **简体中文**

## 在溪桥村试一试

1. 创建经典世界，选择战士，展开「世界种子」填入 **5**，其余设置保持默认。在酒馆查看阿兰，她拥有健步如飞、经商头脑和精力充沛。
2. 花 **23 G** 招募阿兰。进商铺，分别选择主角和阿兰，比较木杖的买价。主角需 **23 G**，阿兰需 **22 G**。先不购买，离开商铺。
3. 直接前往苔石洞。24 小时后，主角还剩 **95 G**、疲劳 5，阿兰还剩 **27 G**、疲劳 4。

## 在路上

能行动的正式队员每走满 24 小时，从自己的钱包支付旅费。半路入队的队友从偶遇时刻开始计时。「荒野生存」让个人路费降低 20%。每人的小数余量保留到百分位，普通旅费每天 2 G，有此特质的角色走五天共付 **8 G**。路线预览按相同规则估算，各人开销不同时会列出明细。入境税和避战费用另算。

「健步如飞」让旅途疲劳降低 20%，「容易疲劳」让旅途疲劳增加 25%。付得起旅费时，以每天 5 点计算，付不起时以每天 15 点计算。小数余量留到下次结算，充分休息或疲劳达到上限后清零。

「方向感强」让各路段当前遇敌风险相对降低 15%，「路痴」让风险相对提高 15%。全队各取最强的一项增益和惩罚，同类不叠加。例如，原有风险为 20% 时，分别变为 17% 或 23%，两者都有时仍为 20%。单段风险最高 88%。路线预览综合各路段概率，启程时按相同规则逐段判定。导航特质不改变敌人强度、旅人或行商偶遇、离屏事故和市场连通性。

## 选择交易队员

选中谁，就用谁的钱包、背包和特质。队员按钮列出本次适用的修正。「经商头脑」使买价降低 5%、卖价提高 5%。「不善理财」使买价提高 8%。和**有姓名的居民**交易时，无论在城里还是路上，「老练商人」还可让买价降低 5%、卖价提高 5%。

- 商铺结合当地行情、库存及声望折扣，再计入特质、取整和计税。「购买并装备」沿用同一价格。情报所记录查询当时主角的报价，后来获得或失去特质都不会改写旧报告。
- 居民与行商采用未计算商铺声望折扣和税费的市场参考价。在对方的报价倍率上应用一次交易者的合计修正，买入向上取整、卖出向下取整。特质在行商和商铺最多优惠 5%，与居民交易最多优惠 10%，其余价格修正最高 10%。
- 同一件商品的收购价低于潜在最低回购价，换人也不能原地倒卖获利。高价求购的货物会封箱，不能买回。个人特质不改变城镇生产和消费。

单笔交易达到 10 G 才能积累经商经验，每人每天最多计一次。旅途经验按各人实际走满的天数累计。详见[特质事件](trait-events.md)、[平衡配置](../src/content/balance.json)和[回归用例](../tests/travel-trade-traits.test.tsx)。
