<a name="en"></a>

# P4.2.2 NPC interactions and stealth

**English** · [简体中文](#zh-cn)

## Try two independent checks

Start a Classic World (经典世界) with seed `7`, world simulation enabled, and a warrior (战士). Go to **Tavern → Travelers and companions** (酒馆 → 旅人和同伴). Open **View attributes and hiring conditions** (查看属性与招募条件) for Aran (阿兰). You can inspect her current resources, stats, skills, spells, stealth and fee for free. Hire her for 15 G.

1. Go straight to the square (广场). Select **Theft** (偷窃) on Tovin’s (托温) card. Aran has the best chance in this party, 60%. Browsing the list or cancelling a confirmation consumes no random draws.
2. Choose one unit of grain (谷物) and confirm. Aran takes it and puts it in the protagonist’s bag. On this seed, trying the remaining ore next fails. Tovin and the guards fight on the same side. Other actions that use randomness may change this sequence.
3. To compare a wanted target, start a fresh game with the same settings. Without hiring anyone or taking a quest, try **Assassination** (暗杀) on Bren (布伦). This first check succeeds. The 150 G reward waits at the village tavern. See [crime and bounties](crime-and-bounties.md) for payment, live capture and guard interception.

## Who can act

You can interact during a town stop without cancelling your destination. Finish any road encounter, battle or guard interception first. Only living residents physically present in the same town can be targeted. Party members, escort and rescue guests, travelers and people in custody are unavailable. An active quest alone gives no protection. Killing a required contact can close a quest or cause another resident to take over a handoff.

| Action | Success or immediate effect | If a check fails |
| --- | --- | --- |
| Assault (袭击) | Fight the actual resident with their current HP, MP, SP, gear and abilities. Their affinity drops by 35. An ordinary target also costs 10 alignment and a town fine. | No stealth check. Two to five guards join an ordinary target. |
| Assassination (暗杀) | Immediate death without a battle or fine. Killing an ordinary target costs 20 alignment. | One assault begins under the same wanted and guard rules. |
| Theft (偷窃) | Transfer one carried unit to the protagonist. Lose 2 alignment. A further attempt requires another confirmation and check. | No item changes hands. One assault begins, even if the failed thief was a companion. |

Only transferable backpack items appear. Worn equipment and protected items are excluded. A spare copy in a bag can be taken even when the owner wears the same model. A full backpack or stack blocks the attempt before the roll. Use [item holder reports](information-agency.md) to distinguish carried and equipped quantities as of a particular date.

## Stealth training and probability

Select a permanent party member at a **Training hall** (训练所) and choose **Stealth** (潜行). At level `L` a lesson costs `20 + 5L` personal gold and `5 + L` potential, and lasts 24 hours. Proficiency runs from 0 to 10. Temporary guests, fallen characters and characters at 100 fatigue cannot act.

Effective agility uses combat’s fatigue penalty. For the actor and target, multiply agility by the fatigue speed factor above the threshold and round down. Each eligible member gets a separate probability calculation, with no random roll until confirmation.

```text
power = 2 × effective AGI + 5 × stealth level
awareness = 2 × target effective AGI
assassination % = clamp(35 + power − awareness, 5, 95)
theft % = clamp(50 + power − awareness, 5, 95)
```

The highest final percentage wins. Ties favor the protagonist, then the lowest stable NPC ID. The preview and the action share [one calculation](../src/systems/stealth.ts). Adjust training and supplies in [balance.json](../src/content/balance.json).

## Equipment and persistence

In a shop (商铺), choose the buyer, then **Buy and equip** (购买并装备). Check the personal balance, slot, displaced gear and stat changes before confirming. The purchase uses the ordinary quote and tax. Replaced gear returns to the same buyer. A full bag works if nothing needs to go back into it. If any check fails, the stock, money, gear and treasury stay unchanged.

A lethal fight records the resident’s death even if a guard is still fighting. Direct kills give no automatic corpse loot. The existing capture command remains nonlethal. You can save after battle while the party is stopped in a town, even with another leg to travel. The history records the assault’s target, cause and wanted status at the start of combat. Earlier saves retain existing backpacks. Only newly created residents receive seeded supplies. Succession keeps the world’s deaths and residents’ personal skills. A new protagonist learns stealth independently.

---

<a name="zh-cn"></a>

# P4.2.2 居民互动与潜行

[English](#en) · **简体中文**

## 试试连续两次检定

选择经典世界、种子 `7`、战士出身，启用世界模拟。在「酒馆 → 旅人和同伴」找到阿兰，点「查看属性与招募条件」。可免费查看当前生命、灵力、体力、属性、武技、法术、潜行等级和招募费用。花 15 G 招募她。

1. 直接前往广场，在托温的卡片上点「偷窃」。这支队伍中阿兰成功率最高，为 60%。查看清单或取消确认都不会消耗随机数。
2. 选一份谷物并确认。阿兰取走谷物，放进主角背包。用相同开局紧接着偷取剩余的矿石，第二次检定会失败，托温与巡城卫士一起迎战。穿插其他消耗随机数的操作可能改变结果。
3. 用同样的设置重新开局，先不招募队友或接取委托，直接对布伦使用「暗杀」。这次检定会成功，150 G 赏金可在溪桥村酒馆领取。领赏、活捉和入城拦截详见[犯罪、城镇罚款与悬赏](crime-and-bounties.md#zh-cn)。

## 行动条件

在中途城镇停靠时可以保留目的地与居民互动。路上遭遇、战斗或卫兵拦截须先处理完。只能对同城且实际在场的存活居民行动。队员、临时护送或营救对象、在途和被拘押的居民均不可选。参与委托本身不提供豁免，杀死关键人物可能导致委托终止或改由其他居民接手交接。

| 行动 | 成功或立即生效的结果 | 检定失败 |
| --- | --- | --- |
| 袭击 | 按对方当前的生命、灵力、体力、装备和能力交战。对方好感降低 35。袭击普通居民还会降低 10 点善恶值并产生城镇罚款。 | 无需潜行检定。普通居民有 2～5 名卫兵助战。 |
| 暗杀 | 目标立即死亡，不开战、不罚款。杀死普通居民降低 20 点善恶值。 | 按当前通缉状态转为一次袭击。 |
| 偷窃 | 一件随身物品转入主角背包，善恶值降低 2。再次行动需要重新确认和检定。 | 物品不转移，转为一次袭击。即使同伴执行，责任也由主角承担。 |

只能偷取背包中可转让的物品。穿戴中的装备和受保护物品不在清单内。对方穿戴某种装备时，背包里同款的备用件仍可偷取。主角背包已满或物品达到堆叠上限时，行动会在掷骰前被拒绝。[物品持有人情报](information-agency.md#zh-cn)会分别列出查询当时的携带和穿戴数量。

## 潜行训练与成功率

在「训练所」选择正式队员，找到「潜行」。当前等级为 `L` 时，每课花费该角色 `20 + 5L` 金币和 `5 + L` 潜能，耗时 24 小时。潜行从 0 级起步，最高 10 级。临时同行者、倒下或疲劳达到 100 的角色不能执行潜行行动。

双方的有效敏捷沿用战斗疲劳惩罚。疲劳超过阈值时，敏捷乘以速度系数后向下取整。系统先分别计算每位合格队员的成功率，确认行动后才掷骰。

```text
行动力 = 2 × 有效敏捷 + 5 × 潜行等级
警觉度 = 2 × 目标有效敏捷
暗杀成功率（%）= 限定在 5 至 95 之间（35 + 行动力 − 警觉度）
偷窃成功率（%）= 限定在 5 至 95 之间（50 + 行动力 − 警觉度）
```

优先选择最终成功率最高的队员。同率时主角优先，其余按固定角色编号升序选择。预览和实际行动使用[同一套计算](../src/systems/stealth.ts)，训练和初始物资参数见 [balance.json](../src/content/balance.json)。

## 装备与存档

在商铺选好交易队员，再点「购买并装备」。确认前可查看个人余额、栏位、卸下的装备与属性变化。沿用普通购买的报价与税费，换下的装备回到买家本人的背包。无需收回旧装备时，背包满了也可直接穿戴。任一条件不符合，库存、金币、装备和国库都保持原状。

居民在交战中死亡时立即结算，即使卫兵还在战斗。直接击杀不会自动搜取遗物，原有拘捕指令仍会活捉目标。中途停靠时，战斗结束后即可保存，旅途记录保留开战时的目标、起因和通缉状态。旧档保留原有背包，仅新创建的居民按种子获得随身物资。换代保留居民的死亡结果与个人技能，新主角独立学习潜行。
