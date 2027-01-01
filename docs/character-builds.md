<a name="en"></a>

# Starting builds and balance · v0.12.0

**English** · [简体中文](#zh-cn)

The [creation rules](character-creation.md) gave **1,000 valid builds and zero invalid builds**. Each spent 18.551 points on average, including 3.551 points refunded by traits. All spent their full budget. Players can still leave points unused.

Run `npm run --silent audit:builds` to reproduce the [audit](../scripts/build-audit.ts). The sample rotates through Warrior, Ranger, Mage, Priest and Scholar using seeds 12000–12999 and draw index zero. Each origin gets 200 draws. The audit passes every result through the budget check, starting actor factory and derived statistics, checking full HP, MP, SP and zero progression potential. It prints exact attribute histograms, trait counts and nine separate fixed comparisons. These frequencies describe the random allocation button. Players may choose very different combinations.

## Results by origin

Each attribute shows minimum / mean / maximum after allocation. Spent includes both attribute and trait purchases.

| Origin | Mean spent | STR | AGI | INT | SPI |
| --- | ---: | --- | --- | --- | --- |
| Warrior | 18.150 | 16 / 19.585 / 26 | 11 / 12.815 / 18 | 7 / 8.710 / 13 | 8 / 9.870 / 15 |
| Ranger | 18.705 | 11 / 12.895 / 18 | 16 / 19.825 / 25 | 8 / 10.015 / 16 | 7 / 8.895 / 13 |
| Mage | 18.755 | 7 / 8.990 / 14 | 9 / 11.010 / 17 | 17 / 21.015 / 27 | 9 / 11.155 / 17 |
| Priest | 18.635 | 9 / 10.710 / 16 | 8 / 9.775 / 15 | 10 / 11.935 / 17 | 15 / 18.640 / 24 |
| Scholar | 18.510 | 8 / 9.380 / 13 | 9 / 10.460 / 16 | 14 / 16.905 / 23 | 11 / 14.065 / 21 |
| All | 18.551 | 7 / 12.312 / 26 | 8 / 12.777 / 25 | 7 / 13.716 / 27 | 7 / 12.525 / 24 |

Highest sampled values were **68 physical attack, 82 magical attack, 186 HP, 124 MP and 31.696 ATB per second**. These are independent observations. A hand-built Warrior below reaches 73 physical attack.

## Trait choices

Each cell counts builds with the given number of traits of that kind. A mixed trait shares the five-slot cap with positive traits.

| Kind | Mean | 0 | 1 | 2 | 3 | 4 | 5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Positive | 2.306 | 189 | 178 | 156 | 174 | 221 | 82 |
| Negative | 1.153 | 318 | 368 | 157 | 157 | — | — |
| Mixed | 0.139 | 861 | 139 | — | — | — | — |

Selections per 1,000 builds, by [catalogue ID](../src/content/traits.json).

| Trait | Count | Trait | Count | Trait | Count | Trait | Count |
| --- | ---: | --- | ---: | --- | ---: | --- | ---: |
| strong_arm | 116 | nimble | 90 | robust | 117 | energetic | 108 |
| mana_rich | 105 | eagle_eye | 122 | frail | 104 | clumsy | 116 |
| mana_poor | 118 | glass_cannon | 139 | gifted | 97 | diligent | 107 |
| martial_genius | 115 | magic_talent | 104 | slow_learner | 106 | poor_student | 109 |
| swift_walker | 108 | survivalist | 124 | navigator | 104 | alert | 119 |
| weary | 129 | lost | 117 | eloquent | 112 | business | 99 |
| friendly | 101 | generous | 131 | awkward | 135 | spendthrift | 116 |
| pickpocket | 116 | silent_killer | 113 | lucky | 98 | unlucky | 103 |

## Nine builds to try

Each comparison starts from the same origin with default gear and no custom build. All examples cost 15 points except the last, which spends 25. The order of bonuses is STR / AGI / INT / SPI.

| Build | Bonuses | Traits | Change from baseline |
| --- | --- | --- | --- |
| Physical Warrior | 7 / 0 / 0 / 0 | Strong Arm, Glass Cannon | Attack 42 → 73, magic defense 13 → 10 |
| Defensive Warrior | 5 / 3 / 0 / 0 | Robust, Energetic | HP 121 → 176, defense 20 → 25, SP 63 → 91 |
| Offensive Mage | 0 / 0 / 7 / 1 | Mana Rich, Glass Cannon | Magic attack 51 → 76, MP 79 → 122, defense 11 → 9 |
| Support Priest | 0 / 0 / 1 / 6 | Magic Talent, Mana Rich | MP 70 → 102, magic defense 22 → 28, spell potential cost −20% before rounding |
| Stealth Ranger | 0 / 6 / 0 / 0 | Pickpocket, Silent Killer | AGI 16 → 22, ATB/s 24.4 → 28.3, +10 percentage points on each stealth check before caps |
| Merchant Scholar | 0 / 0 / 0 / 3 | Business, Generous, Friendly, Eloquent | SPI 11 → 14, buy −5% and sell +5% before price limits |
| Balanced Ranger | 4 / 4 / 4 / 3 | None | HP 111 → 135, MP 48 → 66, attack 32 → 40 |
| Hybrid Mage | 3 / 4 / 0 / 0 | Martial Genius, Magic Talent | STR 7 → 10, qualifies for Brace at 21 G and 34 potential over ten days |
| Maximum refund Warrior | 10 / 6 / 1 / 0 | Slow Learner, Frail, Clumsy | Attack 42 → 62, HP 121 → 147, ATB/s 21.15 → 22.545, future potential −15% |

**Balance follow-up.** Compare the first few battles for the two Warrior builds before changing the cost of Glass Cannon. The physical build nearly matches the maximum-refund build's HP while dealing more damage, but loses magic defense. Track missed quest deadlines for hybrid learners separately. Their potential discounts leave [cross-class course durations](skill-learning.md) unchanged. This audit measures starting values only.

---

<a name="zh-cn"></a>

# 初始构筑与平衡核查 · v0.12.0

[English](#en) · **简体中文**

按[创建规则](character-creation.md#zh-cn)抽样，**1,000 份构筑全部有效，非法构筑 0 份**。平均花费 18.551 点，其中 3.551 点来自特质返还。样本平均剩余 0 点。手动创建时可以保留未分配点数，确认后作废。

运行 `npm run --silent audit:builds` 可复现[核查](../scripts/build-audit.ts)。种子为 12000 至 12999，按战士、游侠、法师、祭司、学者的顺序轮换，每个职业 200 份，随机分配序号为 0。每份构筑都经过预算校验、初始角色生成和衍生属性计算，并检查生命、魔力、体力均已充满，个人潜能为零。脚本输出各属性逐值频数、特质统计和九个独立的固定案例。样本反映「随机分配」的结果，手动选择可能有很大差异。

## 各职业统计

属性按最终数值的最小值 / 平均值 / 最大值列出。花费包含属性加点和特质购买。

| 职业 | 平均花费 | 力量 | 敏捷 | 智力 | 精神 |
| --- | ---: | --- | --- | --- | --- |
| 战士 | 18.150 | 16 / 19.585 / 26 | 11 / 12.815 / 18 | 7 / 8.710 / 13 | 8 / 9.870 / 15 |
| 游侠 | 18.705 | 11 / 12.895 / 18 | 16 / 19.825 / 25 | 8 / 10.015 / 16 | 7 / 8.895 / 13 |
| 法师 | 18.755 | 7 / 8.990 / 14 | 9 / 11.010 / 17 | 17 / 21.015 / 27 | 9 / 11.155 / 17 |
| 祭司 | 18.635 | 9 / 10.710 / 16 | 8 / 9.775 / 15 | 10 / 11.935 / 17 | 15 / 18.640 / 24 |
| 学者 | 18.510 | 8 / 9.380 / 13 | 9 / 10.460 / 16 | 14 / 16.905 / 23 | 11 / 14.065 / 21 |
| 全部 | 18.551 | 7 / 12.312 / 26 | 8 / 12.777 / 25 | 7 / 13.716 / 27 | 7 / 12.525 / 24 |

样本中的各项最高值为**物攻 68、法攻 82、生命 186、魔力 124、行动条每秒积累 31.696**。这些数值分别统计。手动构筑还能超过抽样峰值，例如下文的物攻战士可达 73 物攻。

## 特质选择

各列表示恰好选择该数量特质的构筑份数。混合特质与正面特质共用五个名额。

| 类型 | 平均数量 | 0 个 | 1 个 | 2 个 | 3 个 | 4 个 | 5 个 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 正面 | 2.306 | 189 | 178 | 156 | 174 | 221 | 82 |
| 负面 | 1.153 | 318 | 368 | 157 | 157 | — | — |
| 混合 | 0.139 | 861 | 139 | — | — | — | — |

每个[可选特质](../src/content/traits.json)在 1,000 份样本中的入选次数如下。

| 特质 | 次数 | 特质 | 次数 | 特质 | 次数 | 特质 | 次数 |
| --- | ---: | --- | ---: | --- | ---: | --- | ---: |
| 天生神力 | 116 | 身手敏捷 | 90 | 强健 | 117 | 精力充沛 | 108 |
| 魔力充盈 | 105 | 鹰眼 | 122 | 体弱 | 104 | 笨拙 | 116 |
| 魔力贫乏 | 118 | 玻璃大炮 | 139 | 天资聪颖 | 97 | 勤学 | 107 |
| 武学奇才 | 115 | 魔法天赋 | 104 | 迟钝 | 106 | 不善学习 | 109 |
| 健步如飞 | 108 | 荒野生存 | 124 | 方向感强 | 104 | 警觉 | 119 |
| 容易疲劳 | 129 | 路痴 | 117 | 能言善辩 | 112 | 经商头脑 | 99 |
| 平易近人 | 101 | 慷慨 | 131 | 不善交际 | 135 | 不善理财 | 116 |
| 妙手空空 | 116 | 无声杀手 | 113 | 幸运 | 98 | 厄运 | 103 |

## 九种构筑示例

各项变化均与同职业、默认装备、未分配创建潜力点的角色比较。前八种花费 15 点，最后一种花费 25 点。加点顺序为力量 / 敏捷 / 智力 / 精神。

| 构筑 | 加点 | 特质 | 主要变化 |
| --- | --- | --- | --- |
| 物攻战士 | 7 / 0 / 0 / 0 | 天生神力、玻璃大炮 | 物攻 42 → 73，法防 13 → 10 |
| 防守战士 | 5 / 3 / 0 / 0 | 强健、精力充沛 | 生命 121 → 176，物防 20 → 25，体力 63 → 91 |
| 进攻法师 | 0 / 0 / 7 / 1 | 魔力充盈、玻璃大炮 | 法攻 51 → 76，魔力 79 → 122，物防 11 → 9 |
| 辅助祭司 | 0 / 0 / 1 / 6 | 魔法天赋、魔力充盈 | 魔力 70 → 102，法防 22 → 28，法术学习潜能消耗在取整前降低 20% |
| 潜行游侠 | 0 / 6 / 0 / 0 | 妙手空空、无声杀手 | 敏捷 16 → 22，每秒行动值 24.4 → 28.3，偷窃、暗杀各有 10 个百分点的额外成功率，受上限约束 |
| 经商学者 | 0 / 0 / 0 / 3 | 经商头脑、慷慨、平易近人、能言善辩 | 精神 11 → 14，买价降低 5%，卖价提高 5%，受价格范围约束 |
| 均衡游侠 | 4 / 4 / 4 / 3 | 无 | 生命 111 → 135，魔力 48 → 66，物攻 32 → 40 |
| 跨职法师 | 3 / 4 / 0 / 0 | 武学奇才、魔法天赋 | 力量 7 → 10，达到固守的属性要求，需 21 G、34 潜能和 10 天 |
| 返还满额战士 | 10 / 6 / 1 / 0 | 迟钝、体弱、笨拙 | 物攻 42 → 62，生命 121 → 147，每秒行动值 21.15 → 22.545，今后潜能获取降低 15% |

**平衡建议**　物攻战士的生命接近返还满额战士，攻击更强，代价是法防降低。调整玻璃大炮定价前，建议比较两者在前几场战斗中的表现。跨职学习的特质折扣会节省潜能，[学习时间](skill-learning.md#zh-cn)仍为十天，建议单独观察委托逾期情况。本次仅核查开局数值。
