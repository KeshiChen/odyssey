<a name="en"></a>

# Character traits in combat · v0.11.0

**English** · [简体中文](#zh-cn)

## Character and battle calculations

The character sheet and battle units both use [derived statistics](../src/core/shared.ts). A permanent companion, a rescued traveller, an escort guest and a named opponent each use their own attributes, gear, fatigue and traits. Ordinary monsters and temporary merchant guards use their existing creature profiles.

- Apply equipment bonuses first. Add all [trait percentages](../src/content/traits.json) for the same statistic, multiply once and round maximum resources and combat ratings to the nearest integer with a minimum of one. For example, Strong Arm and Glass Cannon raise physical attack by 30% together. Sunder and disarm apply in battle after that calculation.
- Eagle Eye adds five percentage points to physical critical chance before the existing 3–35% limit. ATB gain uses the speed multiplier before fatigue, with no intermediate rounding. War Trauma starts the unit at −20 ATB. The meter shows the remaining delay until ATB reaches zero. Subsequent actions reset ATB to zero as usual.
- During an eligible bandit encounter, the party's base negotiation probability remains `35% + 1.2 percentage points × protagonist SPI + 0.2 percentage points × alignment`. Eloquent adds ten percentage points when the speaking character has it. Both the preview and the roll use the same 20–80% limits.
- Luck affects only chance-based drops from defeated creatures. Among surviving reward recipients, take the largest positive and largest negative modifier once each. Lucky raises a 25% chance to 30%, Unlucky lowers it to 20%, and they cancel each other. Random drops have a 99% ceiling. Guaranteed drops remain guaranteed. Gold, captured assets, the equipment ownership roll and quest rewards keep their previous rules.

## Close calls

Survivor (九死一生) gives each bearer a 35% chance to stay at 1 HP on the first lethal combat hit after mitigation. Shields can prevent a hit from reaching that point. A counterattack, a subsequent strike in a combo or a damaging status can still kill the bearer. Success and failure both consume the single opportunity. The next battle resets it. It has no effect on a live-capture target, scripted death, assassination, old age or offscreen losses.

At settlement, a character must have acted or taken damage and finished standing to earn victory credit. At least one real opponent must have fallen. Fleeing enemies and disappearing summons do not qualify. Named opponents can earn a win when they defeat the protagonist. A survivor who actually took a hit and finished at or below 15% HP records a severe experience. A knocked-out companion who survives also qualifies for this record. A critical victory requires both a victory and a severe experience while still standing. See [personal events](trait-events.md) for the milestone rolls.

## Repeatable checks

Run `npm test -- tests/trait-combat.test.ts`. The development fixtures use classic seed 62 and the warrior origin. Compare the same gear before and after applying combat traits. Inspect the named NPC as both an opponent and an escort guest. The survival fixture earns Survivor after seven critical victories, then uses a lethal hit with a combat RNG state of 1. The first hit leaves 1 HP. Repeating the lethal hit defeats the character. An initial RNG state of 32 demonstrates a failed opportunity. No test controls are available in the game.

---

<a name="zh-cn"></a>

# 战斗中的角色特质 · v0.11.0

[English](#en) · **简体中文**

## 从角色面板到战场

角色面板和战斗单位共用[派生属性公式](../src/core/shared.ts)。正式队友、沿途受救者、护送对象和具名对手都使用各自的属性、装备、疲劳与特质。普通怪物和临时商队护卫沿用原有战斗模板。

- 先计入装备，再合计修改同一数值的[特质百分比](../src/content/traits.json)，统一乘算一次。资源上限和攻防数值四舍五入，最低为 1。例如，天生神力和玻璃大炮同时生效时，物理攻击提高 30%。战斗中的破甲、缴械等状态最后生效。
- 鹰眼让物理暴击率提高 5 个百分点，最终限制在 3% 至 35%。行动条积累先计算特质加成，再计入疲劳，中间不取整。战争创伤让开战行动值从 −20 开始。行动条旁会提示还需积累的点数。以后每次行动后仍从零开始。
- 遇到可交涉的盗匪时，基础成功率沿用原公式，每点主角精神在 35% 的基础上增加 1.2 个百分点，每点善恶增加 0.2 个百分点。实际出面交涉的角色拥有能言善辩时再加 10 个百分点。预览和实际检定都限制在 20% 至 80%。
- 幸运和厄运只改变击败敌人时的随机掉落率。在可分得奖励的存活队员中，取最强增益与最强减益各一次。原本 25% 的掉落率，幸运可使其升至 30%，厄运可使其降至 20%，两者共存时相抵。随机掉落最高 99%，必掉物品仍然必掉。金币、拘捕缴获、装备归属掷点和任务奖励沿用原规则。

## 死里逃生

九死一生让每名持有者在每场战斗首次受到致命伤时，有 35% 概率保留 1 点生命。先结算减伤和护盾，再判断是否致命。反击、连击和持续伤害都能触发，也可能在机会耗尽后致命。无论成功与否，本场均不再检定。下场战斗重新获得机会。活捉目标、剧情指定死亡、暗杀、寿终及离屏损失不适用。

胜利结算时，实际行动过或受过伤且仍站立的角色才记录胜场。至少要击败一名真实对手，敌人逃跑或召唤物消失不计。具名对手击败主角也能记录胜场。战斗中确实受到过伤害且结束时生命不高于 15% 的幸存者，会记下一次重伤经历。倒地但幸存的队友也会记录重伤。濒危获胜则必须同时满足胜场和重伤条件，并在战斗结束时仍然站立。具体检定见[个人特质事件](trait-events.md)。

## 复现步骤

运行 `npm test -- tests/trait-combat.test.ts`。测试采用经典世界、种子 62、战士出身，比较相同装备下获得特质前后的数值，并分别以同一名居民为敌人和护送对象检查战斗属性。九死一生测试以七次濒危胜利取得该特质，将战斗随机状态设为 1，首次致命命中后剩余 1 点生命，再次命中时倒下。初始随机状态为 32 时首次检定失败。游戏内不提供这些测试操作。
