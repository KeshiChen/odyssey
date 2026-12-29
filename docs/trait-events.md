<a name="en"></a>

# Personal trait events · v0.11.0

**English** · [简体中文](#zh-cn)

The [rules](../src/content/trait-events.json) run after the relevant action succeeds. The next column pair gives the cumulative counts and corresponding success chances. For example, the first Veteran check occurs at 50 wins. A failure leaves the next check for win 60.

| Event | Credit | Milestones | Chances | Change |
| --- | --- | --- | --- | --- |
| campaigns | standing combat wins | 50 / 60 / 70 | 65% / 85% / 100% | +Veteran |
| close_calls | critical wins | 3 / 5 / 7 | 45% / 70% / 100% | +Survivor |
| scars | severe battles | 3 / 6 / 9 | 25% / 30% / 35% | +War Trauma |
| trader | trading days | 20 / 25 / 30 | 60% / 80% / 100% | +Seasoned Trader |
| light_fingers | successful theft days | 8 / 11 / 14 | 55% / 80% / 100% | +Pickpocket |
| shadow | successful assassinations | 5 / 7 / 9 | 50% / 75% / 100% | +Silent Killer |
| outdoors | full travel days | 20 / 25 / 30 | 50% / 75% / 100% | +Survivalist |
| watch | disarmed traps | 4 / 6 / 8 | 60% / 80% / 100% | +Alert |
| practice | completed lessons | 12 / 16 / 20 | 50% / 75% / 100% | +Diligent |
| rapport | social days | 20 / 25 / 30 | 60% / 80% / 100% | +Friendly |
| fitness | STR or AGI sessions | 4 / 6 / 8 | 65% / 90% / 100% | −Frail |
| confidence | social days | 8 / 11 / 14 | 60% / 85% / 100% | −Awkward |
| method | completed lessons | 5 / 7 / 9 | 60% / 85% / 100% | −Poor Student |
| healing | rest days with trauma | 7 / 9 / 11 | 60% / 85% / 100% | −War Trauma |
| orientation | full travel days | 45 / 50 / 55 | 60% / 80% / 100% | −Poor Direction +Good Direction |

[Combat](combat-traits.md) requires participation. A severe battle requires taking damage and finishing at or below 15% HP or surviving a knockout. A critical win also requires finishing on your feet. A [trade](travel-trade-traits.md) must be worth 10 G or more. Social days require a conversation or gift that actually increases affinity. Training includes completed stat sessions, field skills and learning a new skill or spell. Recovery counts inn and house rests after trauma. Each person receives at most one credit per calendar day for trade, theft, social contact and recovery.

The seed, permanent identity, rule and attempt determine the result. Inspecting, loading, waiting and failed actions give no new rolls. Counts stop at the last relevant threshold. A successful check closes its rule permanently, even if a duplicate or conflict prevents the award. Each change records its own history entry. A short notification queue waits for combat, guard decisions and road movement to finish. The history survives reloads.

Only Frail, Awkward, Poor Student and War Trauma can be removed. Poor Direction has a single explicit transformation. Other traits persist for life. Recovery grants no points, no instant healing and no automatic opposite trait. Diligent and Friendly have independent requirements. [Return to the catalogue](character-traits.md).

---

<a name="zh-cn"></a>

# 个人特质事件 · v0.11.0

[English](#en) · **简体中文**

[事件规则](../src/content/trait-events.json)在对应行动实际成功后检查。表中的累计次数和概率一一对应。例如第 50 场有效胜利首次检定「身经百战」，未通过就等到第 60 场再试。

| 个人事件 | 触发条件 | 各次门槛 | 对应概率 | 变化 |
| --- | --- | --- | --- | --- |
| 久经沙场 | 有效胜场 | 50 / 60 / 70 | 65% / 85% / 100% | +身经百战 |
| 死里逃生 | 濒死获胜 | 3 / 5 / 7 | 45% / 70% / 100% | +九死一生 |
| 挥之不去的梦魇 | 重伤战斗 | 3 / 6 / 9 | 25% / 30% / 35% | +战争创伤 |
| 识货识人 | 交易日 | 20 / 25 / 30 | 60% / 80% / 100% | +老练商人 |
| 指间绝活 | 偷窃成功日 | 8 / 11 / 14 | 55% / 80% / 100% | +妙手空空 |
| 暗影无声 | 暗杀成功 | 5 / 7 / 9 | 50% / 75% / 100% | +无声杀手 |
| 以野为家 | 旅行整日 | 20 / 25 / 30 | 50% / 75% / 100% | +荒野生存 |
| 察觉异样 | 成功拆解机关 | 4 / 6 / 8 | 60% / 80% / 100% | +警觉 |
| 日有所进 | 完成课程 | 12 / 16 / 20 | 50% / 75% / 100% | +勤学 |
| 与人为善 | 社交日 | 20 / 25 / 30 | 60% / 80% / 100% | +平易近人 |
| 重拾气力 | 力量或敏捷训练 | 4 / 6 / 8 | 65% / 90% / 100% | −体弱 |
| 敞开心扉 | 社交日 | 8 / 11 / 14 | 60% / 85% / 100% | −不善交际 |
| 渐入佳境 | 完成课程 | 5 / 7 / 9 | 60% / 85% / 100% | −不善学习 |
| 一夜安眠 | 创伤后休养日 | 7 / 9 / 11 | 60% / 85% / 100% | −战争创伤 |
| 识途 | 旅行整日 | 45 / 50 / 55 | 60% / 80% / 100% | −路痴 +方向感强 |

[战斗](combat-traits.md#zh-cn)要求实际参战。重伤指受到伤害并以不高于 15% 生命结束战斗，或倒地后仍幸存。濒死获胜还要求站立到最后。[交易](travel-trade-traits.md#zh-cn)金额至少 10 G。交谈或赠礼须真正增加好感。完成训练包括提升属性、学习冒险技能、习得新武技或法术。只有创伤发生后在旅店或住宅休息才算休养。交易、偷窃、社交、休养四类各自每天每人最多计一次。

世界种子、个人固定身份、规则编号和尝试次数共同决定结果。查看、读档、单纯等待和失败的行动都不会重掷。计数在最后一个相关门槛封顶。通过检定后该规则永久结算，即使已有同名或互斥特质也不会重复奖励。每次变化都存入旅历，通知会等战斗、卫兵拦截和路上移动结束后再显示。读档后可回看历史记录。

只有体弱、不善交际、不善学习、战争创伤可以消除。路痴有一条专属转化规则，其余特质终身保留。消除负面特质不会返还点数、立即补血或自动获得相反特质。勤学、平易近人各自有独立条件。[返回特质一览](character-traits.md#zh-cn)。
