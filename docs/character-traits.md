<a name="en"></a>

# Character traits · P4.3.2 · v0.12.0

**English** · [简体中文](#zh-cn)

Open a character sheet in Party or expand the inspection panel at the tavern. Select **特质** to see each description, source and mechanical effect. The signs +, − and ± indicate positive, negative and mixed traits. Purple marks a trait earned only during play. The same details appear in direct encounters, at home and in archived biographies. Intelligence reports retain their historical scope.

Choose traits during [character creation](character-creation.md) or quick start with none. New residents and newborns have their own [deterministic draws](trait-generation.md). A character may [gain, recover from or transform traits](trait-events.md) through personal experience. Personality continues to govern behaviour. There is no daily scan for milestones.

## Catalogue

The [definitions](../src/content/traits.json) set the cost in creation points. Negative numbers are refunds. A dash means acquired only. These points have no effect on current potential. Probability changes in pp use percentage points. Other percentages are relative changes.

| Trait and game label | Effect | Creation points | Excludes |
| --- | --- | ---: | --- |
| Strong Arm · 天生神力 | physical attack +15% | 4 | — |
| Nimble · 身手敏捷 | ATB speed +12% | 4 | Clumsy |
| Robust · 强健 | max HP +20% | 4 | Frail |
| Energetic · 精力充沛 | max SP +20% | 3 | — |
| Mana Rich · 魔力充盈 | max MP +20% | 3 | Mana Poor |
| Eagle Eye · 鹰眼 | critical chance +5 pp | 4 | — |
| Frail · 体弱 | max HP -15% | -3 | Robust |
| Clumsy · 笨拙 | ATB speed -10% | -3 | Nimble |
| Mana Poor · 魔力贫乏 | max MP -20% | -3 | Mana Rich |
| Glass Cannon · 玻璃大炮 | physical attack +15%, magic attack +15%, physical defense -20%, magic defense -20% | 2 | — |
| Gifted · 天资聪颖 | potential gain +20% | 5 | Slow Learner |
| Diligent · 勤学 | stat and field training potential cost -15% | 4 | Poor Student |
| Martial Genius · 武学奇才 | physical lesson potential cost -20% | 4 | — |
| Magic Talent · 魔法天赋 | spell potential cost -20% | 4 | — |
| Slow Learner · 迟钝 | potential gain -15% | -4 | Gifted |
| Poor Student · 不善学习 | stat and field training potential cost +15% | -3 | Diligent |
| Swift Walker · 健步如飞 | own travel fatigue -20% | 3 | Easily Tired |
| Survivalist · 荒野生存 | own travel costs -20% | 3 | — |
| Good Direction · 方向感强 | party ambush risk -15% | 3 | Poor Direction |
| Alert · 警觉 | resistance to theft or assassination +10 pp | 3 | — |
| Easily Tired · 容易疲劳 | own travel fatigue +25% | -3 | Swift Walker |
| Poor Direction · 路痴 | party ambush risk +15% | -2 | Good Direction |
| Eloquent · 能言善辩 | negotiation +10 pp | 3 | — |
| Business Sense · 经商头脑 | buy price -5%, sale price +5% | 4 | Spendthrift |
| Friendly · 平易近人 | positive affinity +20% | 3 | Awkward |
| Generous · 慷慨 | gift gains +30% | 2 | — |
| Awkward · 不善交际 | positive affinity -20% | -3 | Friendly |
| Spendthrift · 不善理财 | buy price +8% | -3 | Business Sense |
| Pickpocket · 妙手空空 | theft chance +10 pp | 4 | — |
| Silent Killer · 无声杀手 | assassination chance +10 pp | 4 | — |
| Lucky · 幸运 | party bonus loot chance +20% | 5 | Unlucky |
| Unlucky · 厄运 | party bonus loot chance -20% | -4 | Lucky |
| Veteran · 身经百战 | physical defense +10%, magic defense +10% | — | — |
| Survivor · 九死一生 | survive first lethal hit at 1 HP 35% | — | — |
| War Trauma · 战争创伤 | starting ATB -20 | — | — |
| Seasoned Trader · 老练商人 | buy from residents -5%, sell to residents +5% | — | — |

## Calculations

- Use base attributes and gear, add same-key percentages, scale once, then apply contextual limits. Round integers to nearest with halves up. A positive potential cost has a floor of one. [Combat](combat-traits.md) and [travel and trade](travel-trade-traits.md) describe temporary effects, personal expense fractions, party stacking and price spreads.
- Battles, quest reporting and trap disarming award [personal potential](character-progression.md) once per eligible recipient. Stat training applies the origin rate and specialist multiplier before the learner's modifier. Stealth and disarming courses also use the learner's own potential.
- [Paid techniques and spells](skill-learning.md) require both personal gold and potential. Native lessons take five days. Cross-class lessons take ten days and double the base potential cost before applying the relevant talent discount. Gold tuition stays fixed, including faction fees.
- Stealth compares every eligible member after adding their own action bonus and subtracting target awareness. The usual 5–95% limits apply. Ties favor the protagonist, then stable ID order. An unidentified temporary merchant uses the original awareness profile.
- For a positive affinity change, add the protagonist's general bonus and the gift bonus when applicable. Round the magnitude of the adjustment once, with a minimum adjustment of one for a nonzero bonus. The gain stays positive. Penalties keep their original size.

## Saving and succession

Format 5 stores individual trait IDs, sources, acquisition hours, event references and capped progress. Derived totals are calculated on demand. Older saves without these fields start with empty lists and retain their established characters. Invalid imports leave the selected slot intact. An adult heir keeps their own earned traits and progress. A younger heir retains the traits established at birth. The former protagonist keeps a separate copy in their biography and on their resident record. No genetic transfer is applied.

## Reproducible checks

1. For inspection, hiring and combat statistics, start a Classic Warrior with seed 7. Inspect 托温 in 溪桥村, recruit him and check his attack of 58 in Party. See [generation](trait-generation.md).
2. For training quotes, theft and assassination selection, run `npm test -- tests/traits.test.tsx`. The fixtures compare the same actor at 白橡镇 with and without training modifiers, and a less agile companion who wins both stealth checks on probability.
3. For selected-trader pricing, use seed 5 and compare the staff price with 阿兰 and the hero. See [travel and trade](travel-trade-traits.md).
4. For acquisition, recovery, transformation, save/load and succession, run `npm test -- tests/trait-events.test.ts`. The fixtures train 20 times, recover from frailty, validate a changed route skill and retire with an experienced heir.
5. For the first lethal hit, run `npm test -- tests/trait-combat.test.ts`. The [survival fixture](combat-traits.md) exercises both outcomes in a repeatable battle. These are development tests only.

---

<a name="zh-cn"></a>

# 角色特质 · P4.3.2 · v0.12.0

[English](#en) · **简体中文**

在队伍面板或酒馆的招募预览里展开「特质」，即可查看每项的描述、来源和实际效果。＋、−、± 分别代表正面、负面和混合特质。紫色表示只能在游戏中获得。与居民当面交互、查看家庭成员和翻阅历代纪事时也能看到相关特质。情报所的历史报告保持原样。

初代主角可以在[角色构筑](character-creation.md#zh-cn)时选择特质，也可以快速开始，开局不带特质。新居民和新生儿各自[独立生成](trait-generation.md#zh-cn)。[个人历练](trait-events.md#zh-cn)会带来新特质，也可能消除或转化特定特质。人物的性格依旧影响行为决策。系统仅在实际行动后检查进度。

## 特质一览

[特质定义](../src/content/traits.json)规定每项所需的创建潜力点。负数表示返还，横线表示只能后天获得。当前游戏不会因此扣除或增加潜能。标明「百分点」的效果直接加减概率，其他百分比按比例计算。

| 特质 | 效果 | 创建潜力点 | 互斥 |
| --- | --- | ---: | --- |
| 天生神力 | 物攻 +15% | 4 | — |
| 身手敏捷 | 行动条速度 +12% | 4 | 笨拙 |
| 强健 | 生命上限 +20% | 4 | 体弱 |
| 精力充沛 | 体力上限 +20% | 3 | — |
| 魔力充盈 | 魔力上限 +20% | 3 | 魔力贫乏 |
| 鹰眼 | 暴击率 +5 个百分点 | 4 | — |
| 体弱 | 生命上限 -15% | -3 | 强健 |
| 笨拙 | 行动条速度 -10% | -3 | 身手敏捷 |
| 魔力贫乏 | 魔力上限 -20% | -3 | 魔力充盈 |
| 玻璃大炮 | 物攻 +15%，法攻 +15%，物防 -20%，法防 -20% | 2 | — |
| 天资聪颖 | 潜能获取 +20% | 5 | 迟钝 |
| 勤学 | 属性与冒险技能训练潜能 -15% | 4 | 不善学习 |
| 武学奇才 | 学习武技所需潜能 -20% | 4 | — |
| 魔法天赋 | 学习法术所需潜能 -20% | 4 | — |
| 迟钝 | 潜能获取 -15% | -4 | 天资聪颖 |
| 不善学习 | 属性与冒险技能训练潜能 +15% | -3 | 勤学 |
| 健步如飞 | 旅途疲劳 -20% | 3 | 容易疲劳 |
| 荒野生存 | 个人路费 -20% | 3 | — |
| 方向感强 | 队伍遇袭风险 -15% | 3 | 路痴 |
| 警觉 | 抵抗偷窃与暗杀概率 +10 个百分点 | 3 | — |
| 容易疲劳 | 旅途疲劳 +25% | -3 | 健步如飞 |
| 路痴 | 队伍遇袭风险 +15% | -2 | 方向感强 |
| 能言善辩 | 交涉成功率 +10 个百分点 | 3 | — |
| 经商头脑 | 买价 -5%，卖价 +5% | 4 | 不善理财 |
| 平易近人 | 正向好感 +20% | 3 | 不善交际 |
| 慷慨 | 赠礼增益 +30% | 2 | — |
| 不善交际 | 正向好感 -20% | -3 | 平易近人 |
| 不善理财 | 买价 +8% | -3 | 经商头脑 |
| 妙手空空 | 偷窃成功率 +10 个百分点 | 4 | — |
| 无声杀手 | 暗杀成功率 +10 个百分点 | 4 | — |
| 幸运 | 队伍额外掉落率 +20% | 5 | 厄运 |
| 厄运 | 队伍额外掉落率 -20% | -4 | 幸运 |
| 身经百战 | 物防 +10%，法防 +10% | — | — |
| 九死一生 | 首次致命伤保留 1 生命的概率 35% | — | — |
| 战争创伤 | 初始行动值 -20 | — | — |
| 老练商人 | 向居民买入 -5%，向居民卖出 +5% | — | — |

## 计算规则

- 先按基础属性与装备计算，同类特质百分比相加后只乘一次，最后应用场景限制。整数值四舍五入，原本需要潜能时最低消耗 1 点。详见[战斗特质](combat-traits.md#zh-cn)与[旅行和交易](travel-trade-traits.md#zh-cn)中的临时效果、路费余数、队伍叠加与价格差规则。
- 战斗、委托结案和拆解机关按获得者的特质计算[个人潜能](character-progression.md#zh-cn)，每人只结算一次。属性训练先计算出身效率和专业训练倍率，最后应用个人修正。潜行、机关拆解课程也按本人的特质计算。
- [付费武技和法术课程](skill-learning.md#zh-cn)同时消耗个人金币与潜能。本职业学习用时 5 天，跨职业学习用时 10 天。跨职业先将基础潜能消耗加倍，再应用对应天赋的减免。金币学费保持原价，组织传承沿用组织学费。
- 潜行先为每位合格队员加上本人的行动加成、减去目标的警觉，按 5% 至 95% 限制后再选概率最高者。同分时主角优先，其次按稳定编号排序。临时商人沿用自己的警戒规则。
- 好感上升时，先合并主角的通用加成与适用的赠礼加成。修正量按绝对值四舍五入，有修正时至少改变 1 点，正向收益最低为 1 点。负向好感变化保持原值。

## 存档与继承

沿用第 5 版存档格式。每个角色保存特质编号、来源、获得时间、相关事件引用和有上限的进度。衍生效果按需计算。旧档角色缺少特质时从空列表开始，保留原有数据。导入失败不会覆盖原存档。成年继承人保留自己的经历与特质，未成年继承人保留出生时确定的特质。上一代的纪事与退隐后的本人各有独立记录。本版没有遗传机制。

## 复现步骤

1. 经典世界选战士，输入种子 7。到溪桥村酒馆查看托温的天生神力和平易近人，招募后在队伍中核对物攻 58。详见[生成审计](trait-generation.md#zh-cn)。
2. 运行 `npm test -- tests/traits.test.tsx`。用白橡镇的同一名角色对比训练报价和实扣潜能，再检查敏捷略低的队友如何凭特质成为偷窃、暗杀的优先执行者。
3. 经典世界种子 5，招募阿兰后切换交易人，对比木杖买价。详见[旅行和交易](travel-trade-traits.md#zh-cn)。
4. 运行 `npm test -- tests/trait-events.test.ts`，复现连续训练 20 次、克服体弱、路痴转化、存读档及由已有个人经历的子女接任。
5. 运行 `npm test -- tests/trait-combat.test.ts`，复现[九死一生](combat-traits.md#zh-cn)首次致命伤检定的成功与失败。以上测试入口仅供开发验证。
