<a name="en"></a>

# Creating your first adventurer · v0.12.0

**English** · [简体中文](#zh-cn)

For a first game, try a Mage with three extra points in Strength. This raises STR from 7 to 10, enough to qualify for Brace at a training hall. Choosing Martial Genius (武学奇才) costs another four points. After earning some [personal potential](character-progression.md), this Mage can study Brace for 21 G, 34 potential and ten days. See the [course catalogue](skill-learning.md) for other combinations.

## Building a character

1. **World settings (世界设定)**. Choose Classic or Random, the seed, world simulation and companion permadeath. Random worlds also offer size and, when simulation is on, initial chaos.
2. **Basic information (基本信息)**. Pick a name, gender, appearance and origin. Go back to change any of these without losing your world settings. Changing origin rechecks the whole build and refreshes starting gear, spells and specializations. A rejected change leaves the original selection intact.
3. **Character build (角色构筑)**. The plus and minus controls show the next cost and refund. The preview includes equipment and selected traits. Arrows compare the original adventurer with the current proposal. Filter traits by category, type or selected status. Disabled cards explain exclusions. Reset clears only the build. Random allocation replaces the whole build.
4. **Review (确认角色)**. Check the character, world settings and any unused points before setting out. Unspent points expire. To skip allocation, choose **Quick start (快速开始)** from either of the first two steps with an empty build.

## Costs and limits

Start with **15 creation points** (创建潜力点). Negative costs refund up to **10** points. The total budget cannot exceed **25**. Allocate up to ten levels above each origin stat. An origin's baseline cannot be reduced. The prices below apply separately to STR, AGI, INT and SPI.

| Additional levels | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Cost to reach this level from the previous one | — | 1 | 1 | 1 | 1 | 1 | 2 | 2 | 2 | 3 | 3 |
| Total cost | 0 | 1 | 2 | 3 | 4 | 5 | 7 | 9 | 11 | 14 | 17 |

The game recomputes the balance from the full proposal on every edit and at confirmation. **Remaining = 15 + refunds − total attribute costs − trait purchases.** Dropping from +9 to +8 returns three points. If removing a refund would cause overspending, first undo some purchases.

- Select up to **five positive and mixed traits combined** and **three negative traits**. Each mixed trait uses its signed price. [The catalogue](character-traits.md) contains 21 selectable positive, ten negative and one mixed trait. Veteran, Survivor, War Trauma and Seasoned Trader can only be earned in play.
- [Trait definitions](../src/content/traits.json) control prices, effects, allowed sources and conflicts. Only definitions with a signed creation cost and the source `character_creation` can be selected. The game rejects repeated IDs, unmet prerequisites, invalid origins, noninteger bonuses and over-budget proposals.
- [Allocation rules](../src/content/character-creation.json) are separate from gold, ordinary potential and training. Extra points cannot buy starting skills. Each new protagonist starts with full HP, MP and SP, zero personal potential and the usual starting purse.

## Randomness and saves

[The builder](../src/systems/character-creation.ts) creates the same actor for preview and play. Preview uses only origin and character data. Random allocation uses a separate stream based on the seed, origin and draw number. With a blank seed the builder gets fresh entropy independently. It draws legal traits without replacement, then spends on affordable attributes with double weight for the origin's training specialties. Both loops are bounded. See [1,000 sampled builds and nine fixed examples](character-builds.md).

Only a customized founder keeps a copy of the starting origin, bonuses and trait IDs. Creation traits have acquisition hour zero. The loader validates the initial purchases, the founder's identity and documented trait losses. The retired founder and archived biography share the original build. An archive reflects only events through retirement. Training, aging, additional traits and recovery remain possible. Losing a trait later never refunds points. Children keep their own development and receive no new creation budget. [Legacy saves](character-progression.md) do not require a build record.

---

<a name="zh-cn"></a>

# 创建初代冒险者 · v0.12.0

[English](#en) · **简体中文**

初次尝试可以选法师，把力量从 7 加到 10，满足训练所「固守」的属性要求。再花 4 点选择「武学奇才」，还剩 8 点可分配。冒险中积攒足够的[个人潜能](character-progression.md#zh-cn)后，这名法师用 21 G、34 点潜能和 10 天就能学会固守。其他组合可查阅[完整课程表](skill-learning.md#zh-cn)。

## 四步创建

1. **世界设定**。选择经典或随机世界，设置种子，决定是否启用世界模拟、是否允许旅伴永久阵亡。随机世界还可选择规模，开启模拟时可以设置初始混乱度。
2. **基本信息**。确定姓名、性别、外观和出身。返回调整时保留世界设定。更换出身会重新核对构筑，并更新初始装备、法术和擅长课程。若原有分配与新出身不兼容，界面会说明原因并保留原选择。
3. **角色构筑**。加减按钮旁标明下次加点消耗和撤销返还。预览包含装备和已选特质，箭头左右分别是出身原值与调整后的数值。可按类别、正负类型或已选状态筛选特质。无法选择的卡片会列出原因。「重置」只清空本次分配，「随机分配」会替换整份构筑。
4. **确认角色**。核对人物、世界设定与未用点数。确认后剩余点数清零。想按出身原值开局，可在空构筑时从前两步直接「快速开始」。

## 费用与上限

初始 **15 点创建潜力点**，负费用特质最多返还 **10 点**，总预算上限 **25 点**。力量、敏捷、智力、精神分别计费，每项最多增加 10 级，不能调低出身原值。

| 额外等级 | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 升至该级的费用 | — | 1 | 1 | 1 | 1 | 1 | 2 | 2 | 2 | 3 | 3 |
| 累计费用 | 0 | 1 | 2 | 3 | 4 | 5 | 7 | 9 | 11 | 14 | 17 |

每次调整和确认时都会按完整构筑重新计算。**剩余点数 = 15 + 特质返还 − 四项属性总费用 − 购买特质费用**。例如从 +9 撤销到 +8，返还 3 点。若移除负面特质会导致超支，须先撤销部分加点或已购买的特质。

- **正面与混合特质合计最多 5 项，负面最多 3 项**。混合特质按费用的正负扣点或返还。当前[特质目录](character-traits.md#zh-cn)提供 21 项正面、10 项负面和 1 项混合特质。「身经百战」「九死一生」「战争创伤」「老练商人」仅能在冒险中获得。
- [特质定义](../src/content/traits.json)规定费用、效果、来源和互斥关系。可选特质须有有效费用且来源包含 `character_creation`。系统拒绝重复特质、不满足前置条件的组合、无效出身、非整数加点和超预算分配。
- [创建点数](../src/content/character-creation.json)与金币、个人潜能及训练分别计算。余点无法购买初始技能。新主角以满生命、满魔力、满体力、零潜能和原有初始金币出发。

## 随机分配与存档

[构筑系统](../src/systems/character-creation.ts)用同一套规则生成预览与开局角色。预览只需出身和角色资料。随机分配使用种子、出身及抽取序号组成的独立随机流。种子留空时会独立取随机值。系统先从合法特质中不重复抽取，再把余点分配给可负担的属性，出身擅长训练的属性权重加倍。两个步骤均有次数上限。详见 [1,000 份抽样与 9 种固定构筑](character-builds.md#zh-cn)。

只有自定义过的初代主角才保存出身、加点和特质编号的初始副本。创建特质的获得时间为第 0 小时。读档时核对原始分配、初代身份和特质移除记录。退隐前辈和历代纪事保留相同的初始构筑，纪事中的人物只反映退隐当时的状态。训练、衰老、后天获得特质和康复可以继续改变人物，后天移除特质不会退还创建点数。继承人保留自己的成长成果，不再领取创建点数。[旧档](character-progression.md#zh-cn)无需补填构筑。
