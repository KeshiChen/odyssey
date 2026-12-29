<a name="en"></a>

# NPC interactions, recruitment and stealth · v0.11.0

**English** · [简体中文](#zh-cn)

From v0.10.0, a resident can offer a [private trade](npc-trade.md) in town or on the road. The bag used for theft, recruitment and trade belongs to the same person. Past ownership reports remain historical until you buy another report.

## Try two independent checks

Start a new Classic World (经典世界) with seed `7`, world simulation enabled, and a warrior (战士). Go to **Tavern → Travelers and companions** (酒馆 → 旅人和同伴). Open **View attributes and hiring conditions** (查看属性与招募条件) for Aran (阿兰). In this game she has 13 agility, level 2 stealth, a camp knife (营地匕首) and the physical skill 裂口斩. Inspection is free. Hire her for **47 G**.

1. Go straight to the square (广场). Select **Theft** (偷窃) on Tovin’s (托温) card. He has 16 agility. Aran has the best chance in this party at **54%**. Browsing the list or cancelling a confirmation consumes no random draws.
2. Choose one of Tovin’s two dried fruits (余火晾果) and confirm. Aran puts one in the protagonist’s bag. Immediately try the remaining fruit. The second check fails, Tovin keeps the fruit, and three guards join him in combat. Other actions that use randomness may change this sequence.
3. To compare a wanted target, start a fresh game with the same settings. Without hiring anyone or taking a quest, try **Assassination** (暗杀) on Bren (布伦). The preview shows **27%**. This first check succeeds. The 150 G reward waits at the village tavern. See [crime and bounties](crime-and-bounties.md) for payment, live capture and guard interception.

## How recruitment costs work

Compare two candidates of the same profession. Their attributes, learned skills, equipment and possessions can differ. Even the same resident can start differently in another world. For example, with seed `42` Aran’s opening fee is **25 G**. Each quote uses the resident’s current abilities and possessions. Training, new gear and transfers can change the next quote.

At 10 affinity you can invite a companion for free. You still need an open slot and an available recruit. An upright (正直) resident refuses a protagonist with alignment below −25. Otherwise the [fee calculation](../src/systems/recruitment.ts) starts at 15 G and applies [these rates](../src/content/recruitment.json).

| Contribution | Adjustment in G |
| --- | --- |
| Strength, agility, intelligence and spirit | 0.15 × (sum − 42) |
| Physical attack and defense, magic attack and defense | 0.06 × (sum − 80) plus 8 × block chance as a fraction |
| [Combat traits](trait-generation.md) | Resource caps, action speed, initial action, critical hits and survival. Attack and defense already include traits. |
| Learned abilities | 1.5 per physical skill or spell, 1.2 per stealth level and 1 for trap disarming |
| Assets | 5% of equipped value, 4% of sellable backpack value and 18% of personal gold |

Item values use catalog prices. Round the final total to the nearest whole G, with an 8 G minimum for paid recruitment. The protagonist pays the fee once per hire. The fee leaves circulation. The companion keeps their own gold, equipment and backpack. Dismissal gives no refund, restores no transferred items and leaves the daily property request limit in effect.

## Who can act

A [road encounter](road-encounters.md) lets you interact with the person you actually meet. You cannot select a traveler elsewhere. During a roadside attack, choose whether to intervene first.

The following table covers town interactions. You can interact during a town stop without cancelling your destination. Finish any battle or guard interception first. Only living residents present in town are eligible. Party members, escort and rescue guests and people in custody are unavailable. An active quest alone gives no protection. Killing a required contact can close a quest or cause another resident to take over a handoff.

| Action | Success or immediate effect | If a check fails |
| --- | --- | --- |
| Assault (袭击) | Fight the actual resident with their current HP, MP, SP, gear and abilities. Their affinity drops by 35. An ordinary target also costs 10 alignment and a town fine. | No stealth check. Two to five guards join an ordinary target. |
| Assassination (暗杀) | Immediate death without a battle or fine. Killing an ordinary target costs 20 alignment. | One assault begins under the same wanted and guard rules. |
| Theft (偷窃) | Transfer one carried unit to the protagonist. Lose 2 alignment. A further attempt requires another confirmation and check. | No item changes hands. One assault begins, even if the failed thief was a companion. |

Only transferable backpack items appear. Worn equipment and protected items are excluded. A spare copy in a bag can be taken even when the owner wears the same model. A full backpack or stack blocks the attempt before the roll. Use [item holder reports](information-agency.md) to distinguish carried and equipped quantities as of a particular date.

## Stealth training and probability

Select a permanent party member at a **Training hall** (训练所) and choose **Stealth** (潜行). At level `L` a lesson costs `20 + 5L` personal gold and `5 + L` potential before the −15% from 勤学 or +15% from 不善学习, and lasts 24 hours. Proficiency runs from 0 to 10. A new recruit may already have training. Temporary guests, fallen characters and characters at 100 fatigue cannot act.

Effective agility uses combat’s fatigue penalty. For the actor and target, multiply agility by the fatigue speed factor above the threshold and round down. Each eligible member gets a separate probability calculation, with no random roll until confirmation.

```text
power = 2 × effective AGI + 5 × stealth level
awareness = 2 × target effective AGI + 10 if the target has 警觉
assassination % = clamp(35 + power + bonus from 无声杀手 (10) − awareness, 5, 95)
theft % = clamp(50 + power + bonus from 妙手空空 (10) − awareness, 5, 95)
```

Each bonus is zero without the corresponding trait. The highest final percentage wins. Ties favor the protagonist, then the lowest stable NPC ID. The preview and the action share [one calculation](../src/systems/stealth.ts). Configure training in [balance.json](../src/content/balance.json), starting skills in [resident-skills.json](../src/content/resident-skills.json) and equipment and supplies in [resident-loadout.json](../src/content/resident-loadout.json).

## Equipment and persistence

In a shop (商铺), choose the buyer, then **Buy and equip** (购买并装备). Check the personal balance, slot, displaced gear and stat changes before confirming. The purchase uses the ordinary quote and tax. Replaced gear returns to the same buyer. A full bag works if nothing needs to go back into it. If any check fails, the stock, money, gear and treasury stay unchanged.

A lethal fight records the resident’s death even if a guard is still fighting. Direct kills give no automatic corpse loot. The existing capture command remains nonlethal. You can save after battle while the party is stopped in a town, even with another leg to travel. The history records the assault’s target, cause and wanted status at the start of combat.

Only new residents, including replacements, receive starting abilities and possessions from the world seed and their identity. Loading an older save preserves existing attributes, skills, gold, gear and backpacks. The current hiring formula applies to those saved values. Succession keeps the world’s deaths and residents’ personal skills. A new protagonist learns stealth independently.

---

<a name="zh-cn"></a>

# 居民互动、招募与潜行 · v0.11.0

[English](#en) · **简体中文**

自 v0.10.0 起，在城镇或路上可与居民进行[私人交易](npc-trade.md#zh-cn)。交易、偷窃和招募使用同一位居民的真实背包。旧物品持有人报告只在重新购买后更新。

## 试试连续两次检定

新建经典世界，种子填 `7`，选择战士出身，启用世界模拟。在「酒馆 → 旅人和同伴」找到阿兰，点「查看属性与招募条件」。本局她有 13 点敏捷、2 级潜行，装备营地匕首，掌握武技「裂口斩」。查看详情免费。花 **47 G** 招募她。

1. 直接前往广场，在托温的卡片上点「偷窃」。托温有 16 点敏捷，队里阿兰的偷窃成功率最高，为 **54%**。查看清单或取消确认都不会消耗随机数。
2. 托温带着两份余火晾果。选一份并确认，阿兰会将它放进主角背包。紧接着偷取剩下的一份，第二次检定会失败。托温保留这份晾果，与三名巡城卫士一起迎战。穿插其他消耗随机数的操作可能改变结果。
3. 用同样的设置重新开局，先不招募队友或接取委托，直接对布伦使用「暗杀」。预览显示成功率为 **27%**。这次检定会成功，150 G 赏金可在溪桥村酒馆领取。领赏、活捉和入城拦截详见[犯罪、城镇罚款与悬赏](crime-and-bounties.md#zh-cn)。

## 招募费用怎么算

同职业的居民也可能有不同的属性、技能、装备和财物。同一位居民在不同世界的开局条件也会变化。例如，换用种子 `42` 时，阿兰的开局招募费为 **25 G**。每次报价都按当前实力和身家计算，训练、换装、财物转让都可能影响下次报价。

好感达到 10 时可以免费邀请。队伍仍须有空位，对方须可招募且未被委托占用。性格「正直」的居民会拒绝善恶值低于 −25 的主角。未达到免费条件时，[招募费用](../src/systems/recruitment.ts)以 15 G 为基准，按[招募配置](../src/content/recruitment.json)逐项调整。

| 计价项目 | 调整金额（G） |
| --- | --- |
| 力量、敏捷、智力、精神 | 0.15 ×（总和 − 42） |
| 攻击、防御、法强、法防 | 0.06 ×（总和 − 80）加上 8 × 格挡率（按小数计） |
| [战斗特质](trait-generation.md#zh-cn) | 另计资源上限、行动速度、初始行动值、暴击和幸存率。攻防已经计入对应属性。 |
| 已学能力 | 每项武技或法术加 1.5，每级潜行加 1.2，会机关拆解再加 1 |
| 个人财产 | 已装备物品价值的 5%、背包可出售物品价值的 4% 和个人金币的 18% |

物品按基础标价计算。合计后四舍五入到整数，付费招募最低 8 G。每次招募由主角支付一次费用，费用不会存入同伴的钱袋。同伴保留自己的金币、装备和背包。解除同行不会退款，重新招募也不会补回已转出的财物或重置当天的财物请求次数。

## 行动条件

[旅途偶遇](road-encounters.md#zh-cn)时可以与眼前的旅人互动，不能选择远处的在途居民。碰到有人遇袭时，须先选择是否介入。

下表列出城内行动的规则。在中途城镇停靠时可以保留目的地与居民互动。战斗或卫兵拦截须先处理完。只能对同城且实际在场的存活居民行动。队员、临时护送或营救对象和被拘押的居民均不可选。参与委托本身不提供豁免，杀死关键人物可能导致委托终止或改由其他居民接手交接。

| 行动 | 成功或立即生效的结果 | 检定失败 |
| --- | --- | --- |
| 袭击 | 按对方当前的生命、灵力、体力、装备和能力交战。对方好感降低 35。袭击普通居民还会降低 10 点善恶值并产生城镇罚款。 | 无需潜行检定。普通居民有 2～5 名卫兵助战。 |
| 暗杀 | 目标立即死亡，不开战、不罚款。杀死普通居民降低 20 点善恶值。 | 按当前通缉状态转为一次袭击。 |
| 偷窃 | 一件随身物品转入主角背包，善恶值降低 2。再次行动需要重新确认和检定。 | 物品不转移，转为一次袭击。即使同伴执行，责任也由主角承担。 |

只能偷取背包中可转让的物品。穿戴中的装备和受保护物品不在清单内。对方穿戴某种装备时，背包里同款的备用件仍可偷取。主角背包已满或物品达到堆叠上限时，行动会在掷骰前被拒绝。[物品持有人情报](information-agency.md#zh-cn)会分别列出查询当时的携带和穿戴数量。

## 潜行训练与成功率

在「训练所」选择正式队员，找到「潜行」。当前等级为 `L` 时，每课花费该角色 `20 + 5L` 金币和 `5 + L` 潜能（勤学减少 15%，不善学习增加 15%，四舍五入），耗时 24 小时。潜行等级范围为 0～10 级，新同伴入队时可能已学过潜行。临时同行者、倒下或疲劳达到 100 的角色不能执行潜行行动。

双方的有效敏捷沿用战斗疲劳惩罚。疲劳超过阈值时，敏捷乘以速度系数后向下取整。系统先分别计算每位合格队员的成功率，确认行动后才掷骰。

```text
行动力 = 2 × 有效敏捷 + 5 × 潜行等级
警觉度 = 2 × 目标有效敏捷 + 目标警觉加成（10）
暗杀成功率（%）= 限定在 5 至 95 之间（35 + 行动力 + 无声杀手加成（10）− 警觉度）
偷窃成功率（%）= 限定在 5 至 95 之间（50 + 行动力 + 妙手空空加成（10）− 警觉度）
```

未持有相应特质时，加成为 0。优先选择最终成功率最高的队员。同率时主角优先，其余按固定角色编号升序选择。预览和实际行动使用[同一套计算](../src/systems/stealth.ts)。训练参数见 [balance.json](../src/content/balance.json)，初始技能见 [resident-skills.json](../src/content/resident-skills.json)，装备和物资见 [resident-loadout.json](../src/content/resident-loadout.json)。

## 装备与存档

在商铺选好交易队员，再点「购买并装备」。确认前可查看个人余额、栏位、卸下的装备与属性变化。沿用普通购买的报价与税费，换下的装备回到买家本人的背包。无需收回旧装备时，背包满了也可直接穿戴。任一条件不符合，库存、金币、装备和国库都保持原状。

居民在交战中死亡时立即结算，即使卫兵还在战斗。直接击杀不会自动搜取遗物，原有拘捕指令仍会活捉目标。中途停靠时，战斗结束后即可保存，旅途记录保留开战时的目标、起因和通缉状态。

只有新建居民和后续补充的新居民才会按世界种子和个人编号生成初始能力与财产。读取旧档会保留已有属性、技能、金币、装备和背包，并用这些现有数据计算招募费。换代保留居民的死亡结果与个人技能，新主角独立学习潜行。
