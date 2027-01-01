<a name="en"></a>

# Personal potential · P4.3.2 · v0.12.0

**English** · [简体中文](#zh-cn)

Check **当前潜能** on each party member's sheet. A character can spend their own potential on training or [paid lessons](skill-learning.md). [Creation points](character-creation.md) apply only when building the first protagonist. Unspent creation points expire on confirmation. Heirs keep their own growth and remaining potential.

## Who earns potential?

| Action | Recipient | Base amount |
| --- | --- | --- |
| Win a battle | The protagonist and each standing, permanent companion who fought in the party | Sum of defeated enemies' configured rewards, including applicable dungeon scaling. Fleeing enemies, summoned units and merchant security contribute zero. |
| Report a completed quest | The protagonist | The quest's configured reward. The party shares gold separately. |
| Disarm a trap | The person who successfully disarmed it, including an eligible temporary guest | 4 + twice the danger rating. A failed attempt grants zero. |

The journal and trap preview use the same [reward calculation](../src/core/shared.ts) as the final award. Apply the recipient's own **Gifted** (+20%) or **Slow Learner** (−15%) to the base amount. Round once to the nearest integer, with halves up and a minimum of one for positive rewards. A base reward of 10 gives 12 to a gifted hero and 9 to a slow-learning companion. Zero stays zero. Refunds, reimbursements, creation points and existing balances bypass these modifiers.

## Audit and save compatibility

In v0.11.0, each award increased both `lifetimeXP` and `potential` by the same amount. Only potential could be spent. The cumulative total appeared on character sheets and in save validation. No level, stat, lesson, quest, recruitment, combat, story, generation or inheritance rule depended on it. [Personal milestones](trait-events.md) track actions independently and still use the `experience` acquisition source where appropriate. The reward fields `enemy.xp` and `quest.rewardXP` remain compatible with existing content and saves.

Format 5 continues to accept v0.11.0 saves and the supported formats 1–4. The [loader](../src/persistence/migrations.ts) checks any old cumulative value for a nonnegative safe integer and drops it. The remaining potential is kept exactly. A character with 39 cumulative points and 19 left still has 19. Loading never replays rewards or charges for existing abilities. This applies to the protagonist, party and other residents, descendants, retired protagonists and archived biographies. Old narrative entries retain their wording. Invalid imports leave the destination slot intact.

Run `npm test -- tests/character-progression.test.tsx tests/dungeon-actions.test.ts tests/save-migration.test.ts tests/trait-events.test.ts` for the reward, migration and milestone fixtures.

---

<a name="zh-cn"></a>

# 个人潜能 · P4.3.2 · v0.12.0

[English](#en) · **简体中文**

在队伍面板查看每人的「当前潜能」。训练和[付费课程](skill-learning.md#zh-cn)消耗学习者本人的潜能。[创建潜力点](character-creation.md#zh-cn)只用于构筑初代主角，确认角色后剩余点数作废。继承人保留自己的成长成果和剩余潜能。

## 谁能获得潜能？

| 行动 | 获得者 | 基础奖励 |
| --- | --- | --- |
| 战斗胜利 | 主角和参战且结算时未倒地的正式队员各获一份 | 先合计击败的敌人奖励，包括适用的地牢深度修正。逃走的敌人、召唤物和商人护卫不计入。 |
| 报告已完成的委托 | 主角 | 委托规定的奖励。队伍另外分配金币。 |
| 拆解机关 | 成功拆解的执行者，包括符合条件的临时同行者 | 4 加上危险度的两倍。失败时没有奖励。 |

委托日志、机关拆解预览与最终结算使用同一套[奖励计算](../src/core/shared.ts)。按获得者本人的「天资聪颖」提高 20%，或按「迟钝」降低 15%。最后四舍五入一次，有正数奖励时至少获得 1 点。例如基础奖励为 10 点时，天资聪颖的主角获得 12 点，迟钝的队友获得 9 点。没有基础奖励时仍为零。退款、报销、创建潜力点和已有余额不受这些特质影响。

## 旧机制核查与存档兼容

v0.11.0 每次发放奖励时，累计经验 `lifetimeXP` 和可用潜能 `potential` 同额增加。角色只能消费潜能。累计经验曾用于角色面板和存档校验，等级、属性、课程、委托、招募、战斗、剧情、人物生成和继承都不以它为条件。[个人历练](trait-events.md#zh-cn)单独记录实际行动，继续保留适用的 `experience` 特质来源。内容与存档中的 `enemy.xp` 和 `quest.rewardXP` 继续作为基础奖励数值。

继续使用第 5 版存档格式，兼容 v0.11.0 和原先支持的第 1 至 4 版旧档。[读取存档](../src/persistence/migrations.ts)时，若存在累计经验，先校验其为非负安全整数，再移除该字段。个人潜能原样保留。例如累计 39 点、剩余 19 点的角色，读档后仍有 19 点。系统不会重发历史奖励或补收已学技能的费用。主角、队友、其他居民、子女、退隐前辈和历代纪事中的人物均按此处理。历史叙事保留原文。导入失败时原槽位不变。

运行 `npm test -- tests/character-progression.test.tsx tests/dungeon-actions.test.ts tests/save-migration.test.ts tests/trait-events.test.ts` 可复核奖励、旧档迁移与个人历练。
