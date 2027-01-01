<a name="en"></a>

# Innate traits and generation audit · v0.11.0

**English** · [简体中文](#zh-cn)

## Reproduce a hire

Create a Classic World with seed `7` and choose Warrior (战士). Visit the tavern, open 旅人和同伴 and inspect Tovin (托温). His traits are 天生神力 and 平易近人. His physical attack rises from 50 to 58 after rounding. Hiring him costs 31 G. The same attack and traits appear on his party sheet. Aran (阿兰) has 身手敏捷 and 方向感强 and costs 47 G. [A regression test](../tests/trait-generation.test.ts) checks this hire against the displayed abilities.

## Generation rules

[Resident creation](resident-generation.md) first resolves existing personal stats, gear, inventory and skills. [Trait generation](../src/systems/trait-generation.ts) draws once for each new identity and records each trait with source `innate` and the creation hour. The game fills health, mana and stamina using the resulting caps. Family births use the child's ID, origin and birth hour. Existing characters in older saves retain their recorded traits or start with none. Since v0.12.0, the first protagonist can [select traits](character-creation.md) or quick start with none.

The [weights](../src/content/trait-generation.json) use a dedicated stream named `resident/<id>/traits` under the Random World resident seed or Classic World game seed. Replacement residents use their own settler IDs. Reloading and changing party membership preserve the list. There is no daily scan for trait generation.

1. Draw a count from the table below, independently of wealth, aptitude and chaos.
2. Multiply the [catalogue weight](../src/content/traits.json) by profession and personality factors, each defaulting to one. Merchants favor 经商头脑 at four times its base weight. A 逐利 personality adds a further factor of 1.5. Other professions can draw it too.
3. Before each draw, exclude unavailable sources, duplicates, incompatible traits and unmet prerequisites. Select in proportion to the remaining weights. The four experience-only traits have zero initial weight.
4. A content pack may set `"innateTraits": ["nimble", "alert"]` for an exact list, or `[]` for none. The loader checks membership and exclusions. Replacements ignore personal overrides.

The [hiring quote](../src/systems/recruitment.ts) uses actual attacks and defenses. [Additional rates](../src/content/recruitment.json) in gold per signed modifier point are 0.10 for HP cap and survival, 0.05 for MP cap, SP cap and opening action value, 0.15 for action speed and 0.25 for critical chance. Add these adjustments before the single final rounding step. The 8 G floor and free invitation at 10 affinity remain in effect.

## Statistical audit

Run `npm run audit:traits` after `npm ci`. This extends the [resident audit](../scripts/resident-simulation.ts) and validates the actual generated states. Seeds 1000–1029 cover Classic, 2000–2029 Small, 3000–3029 Standard and 4000–4029 Large. The 120 worlds produced **14,350 residents, 20,434 trait assignments, zero conflicts, zero duplicate traits and zero experience-only traits**.

| Traits | Target | Residents | Observed |
| --- | ---: | ---: | ---: |
| 0 | 20% | 2,919 | 20.34% |
| 1 | 35% | 5,028 | 35.04% |
| 2 | 30% | 4,251 | 29.62% |
| 3 | 12% | 1,704 | 11.87% |
| 4 | 3% | 448 | 3.12% |

A character can have more than one kind. Each person counts once per kind in the holder columns.

| Kind | Assignments | Share of traits | Holders | Share of residents |
| --- | ---: | ---: | ---: | ---: |
| Positive | 13,870 | 67.88% | 9,347 | 65.14% |
| Negative | 6,193 | 30.31% | 5,203 | 36.26% |
| Mixed | 371 | 1.82% | 371 | 2.59% |

### Individual frequency by profession

Each percentage uses all residents of that profession, including those with no traits. For example, 256 of 1,725 merchants had 经商头脑.

| Trait | Holders | Overall | Warrior | Ranger | Mage | Priest | Scholar | Merchant |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Sample size | 14,350 | 100% | 2,287 | 2,346 | 2,000 | 1,946 | 4,046 | 1,725 |
| `strong_arm` | 657 | 4.58% | 10.28% | 3.45% | 4.00% | 3.29% | 3.29% | 3.71% |
| `nimble` | 559 | 3.90% | 3.54% | 6.91% | 2.75% | 3.13% | 3.68% | 2.96% |
| `robust` | 626 | 4.36% | 9.09% | 3.71% | 2.75% | 3.44% | 3.68% | 3.48% |
| `energetic` | 821 | 5.72% | 9.84% | 5.92% | 4.85% | 4.42% | 4.92% | 4.35% |
| `mana_rich` | 814 | 5.67% | 4.07% | 4.31% | 12.10% | 7.71% | 4.42% | 2.84% |
| `eagle_eye` | 650 | 4.53% | 3.67% | 10.49% | 3.50% | 3.29% | 3.39% | 2.84% |
| `frail` | 670 | 4.67% | 4.02% | 4.22% | 7.90% | 3.75% | 3.83% | 5.39% |
| `clumsy` | 742 | 5.17% | 4.02% | 4.05% | 3.90% | 3.65% | 8.40% | 3.83% |
| `mana_poor` | 604 | 4.21% | 3.98% | 3.84% | 4.50% | 3.75% | 4.55% | 4.41% |
| `glass_cannon` | 371 | 2.59% | 2.23% | 2.30% | 4.10% | 2.11% | 2.30% | 2.90% |
| `gifted` | 457 | 3.18% | 1.97% | 1.88% | 2.10% | 2.00% | 6.43% | 1.57% |
| `diligent` | 952 | 6.63% | 4.37% | 3.28% | 3.80% | 9.15% | 11.37% | 3.54% |
| `martial_genius` | 556 | 3.87% | 6.65% | 3.32% | 3.10% | 2.62% | 3.81% | 3.42% |
| `magic_talent` | 744 | 5.18% | 3.80% | 3.54% | 10.10% | 3.19% | 6.23% | 3.36% |
| `slow_learner` | 561 | 3.91% | 3.37% | 4.05% | 4.40% | 3.65% | 4.10% | 3.71% |
| `poor_student` | 589 | 4.10% | 3.85% | 4.22% | 4.70% | 3.91% | 3.93% | 4.23% |
| `swift_walker` | 647 | 4.51% | 3.32% | 7.50% | 4.50% | 4.06% | 4.00% | 3.71% |
| `survivalist` | 644 | 4.49% | 3.98% | 4.22% | 3.75% | 3.70% | 4.20% | 7.94% |
| `navigator` | 696 | 4.85% | 4.11% | 9.89% | 3.40% | 4.21% | 3.98% | 3.42% |
| `alert` | 733 | 5.11% | 4.46% | 4.73% | 5.75% | 4.98% | 5.88% | 4.06% |
| `weary` | 598 | 4.17% | 4.50% | 3.54% | 3.95% | 4.73% | 4.23% | 4.06% |
| `lost` | 603 | 4.20% | 3.80% | 4.48% | 3.55% | 4.06% | 4.40% | 4.81% |
| `eloquent` | 690 | 4.81% | 3.89% | 4.13% | 3.95% | 4.01% | 4.28% | 10.09% |
| `business` | 760 | 5.30% | 3.94% | 3.75% | 3.50% | 3.91% | 4.45% | 14.84% |
| `friendly` | 767 | 5.34% | 3.80% | 3.79% | 3.75% | 11.36% | 3.88% | 8.00% |
| `generous` | 869 | 6.06% | 5.77% | 4.22% | 5.15% | 13.77% | 4.55% | 4.81% |
| `awkward` | 610 | 4.25% | 3.85% | 4.52% | 4.55% | 4.06% | 4.00% | 4.87% |
| `spendthrift` | 599 | 4.17% | 3.80% | 3.92% | 5.05% | 4.37% | 3.83% | 4.58% |
| `pickpocket` | 460 | 3.21% | 3.32% | 3.20% | 3.05% | 3.34% | 3.19% | 3.13% |
| `silent_killer` | 492 | 3.43% | 3.54% | 3.50% | 4.35% | 2.77% | 3.48% | 2.72% |
| `lucky` | 276 | 1.92% | 1.88% | 2.09% | 1.95% | 1.80% | 1.75% | 2.26% |
| `unlucky` | 617 | 4.30% | 3.76% | 4.48% | 4.40% | 4.42% | 4.72% | 3.54% |

### Derived capabilities and recruitment

The combat sum includes physical and magical attacks and defenses with equipment and traits. Fees cover the 8,718 recruitable residents. All 120 starting towns had at least one candidate within the initial 120 G budget. Percentiles use nearest ranks.

| Metric | Min | Mean | P05 | Median | P90 | P99 | Max |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Attack and defense sum | 54 | 104.935 | 77 | 102 | 129 | 169 | 237 |
| Max HP | 54 | 98.473 | 72 | 93 | 129 | 169 | 257 |
| Max MP | 28 | 70.513 | 42 | 70 | 96 | 130 | 204 |
| Max SP | 33 | 52.238 | 39 | 49 | 68 | 88 | 131 |
| Fee (G) | 16 | 38.589 | 23 | 34 | 57 | 106 | 121 |

## Simulation comparison

Run `npm run bench:traits`. For v0.10.0 (commit `cf0d9e8`), copy [the benchmark](../scripts/trait-bench.ts) into that checkout’s `scripts/` directory and run `node_modules/.bin/vite-node scripts/trait-bench.ts`. The test uses Node 24.22.3, seed 42, dynamic simulation, Random World chaos 50 and a 90-day warm-up. It verifies each save round trip before and after 720 days. Initial fingerprints covering residents excluding traits and derived resources, world map, random state, diplomacy, wars and markets matched across versions.

Values go from v0.10.0 to v0.11.0. Each generation time is the median of 11 starts. Time columns give median process CPU across three runs per version. Save columns give actual UTF-8 byte counts from the final pair.

| World | Residents | Generation (ms) | Two years (s) | Initial bytes | Final bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Classic | 132 | 18.99 → 19.89 | 6.152 → 5.584 | 172,524 → 182,803 | 632,829 → 643,139 |
| Standard | 115 | 46.81 → 47.55 | 7.255 → 7.553 | 307,385 → 315,864 | 719,219 → 727,361 |
| Large | 207 | 125.02 → 116.61 | 19.085 → 17.518 | 548,512 → 564,911 | 1,052,688 → 1,069,079 |

Median CPU changed by less than 10% in each comparison. Concurrent jobs affected elapsed time. Large World runs ranged from 18.15 to 42.71 s on the baseline and 13.13 to 28.53 s on the update. These measurements do not establish a speedup. Initial saves grew by 2.8–6.0% with the added character ownership records. After two years the byte differences remained near their starting values, accounting for 1.1–1.6% of the larger saves. Waiting adds no artificial training or commerce.

---

<a name="zh-cn"></a>

# 先天特质与生成统计 · v0.11.0

[English](#en) · **简体中文**

## 复现一次招募

创建种子为 `7` 的经典世界，选择战士出身。前往酒馆，在「旅人和同伴」查看托温。他拥有「天生神力」和「平易近人」，物理攻击从 50 提高到 58，招募费为 31 G。入队后可在队伍详情核对攻击和特质。阿兰拥有「身手敏捷」和「方向感强」，招募费为 47 G。[自动化测试](../tests/trait-generation.test.ts)会核对招募前后的实际能力与扣费。

## 生成规则

[居民生成](resident-generation.md#zh-cn)先按原有规则生成属性、装备、背包和技能。[特质生成](../src/systems/trait-generation.ts)只在新身份创建时抽取一次，记录来源 `innate` 和生成时刻，再按特质调整后的上限填满生命、魔力和体力。新生子女使用自己的编号、出身和出生时刻。旧档中缺少特质的角色默认无特质。从 v0.12.0 起，首代主角可以在[角色构筑](character-creation.md#zh-cn)时选择特质，也可快速开始，开局无特质。

[生成配置](../src/content/trait-generation.json)从随机世界的居民种子或经典世界的游戏种子派生独立随机流 `resident/<id>/traits`。补员使用新的移居者编号。读档、入队和离队均保留特质。生成特质无需每日扫描居民。

1. 根据下表抽取特质数量，不受财富、资质和混乱度影响。
2. 将[特质表](../src/content/traits.json)中的基础权重乘以职业和性格系数，未指定的系数均为 1。商人抽中「经商头脑」的权重为基础值的 4 倍，性格「逐利」再乘 1.5。其他职业也可以抽中。
3. 每次抽取前排除来源不符、已持有、互斥或前置条件不满足的特质，再按剩余权重抽取。四种仅可后天获得的特质初始权重均为 0。
4. 内容包可填写 `"innateTraits": ["nimble", "alert"]` 来指定完整列表，填写 `[]` 表示没有先天特质。加载时检查合法性和冲突。新补员不会继承原居民的指定特质。

[招募费](../src/systems/recruitment.ts)根据实际攻防计算。[特质附加费](../src/content/recruitment.json)按带正负号的修正值逐点计算，生命上限和幸存率每点 0.10 G，魔力上限、体力上限和初始行动值每点 0.05 G，行动速度每点 0.15 G，暴击率每点 0.25 G。加总后统一四舍五入。保留最低 8 G 和好感达到 10 时免费邀请的规则。

## 生成统计

安装依赖后运行 `npm run audit:traits`。该命令复用[居民生成统计](../scripts/resident-simulation.ts)并校验真实开局状态。经典世界种子为 1000–1029，小型随机世界为 2000–2029，标准为 3000–3029，大型为 4000–4029。120 个世界共 **14,350 名居民，分配 20,434 项特质，冲突、重复、误发后天专属特质均为 0**。

| 特质数 | 设定概率 | 居民人数 | 实测占比 |
| --- | ---: | ---: | ---: |
| 0 | 20% | 2,919 | 20.34% |
| 1 | 35% | 5,028 | 35.04% |
| 2 | 30% | 4,251 | 29.62% |
| 3 | 12% | 1,704 | 11.87% |
| 4 | 3% | 448 | 3.12% |

一人可拥有多种类型的特质。统计同一类型的持有人数时，每人只计一次。

| 类型 | 分配次数 | 占全部特质 | 持有人数 | 占全部居民 |
| --- | ---: | ---: | ---: | ---: |
| 正面 | 13,870 | 67.88% | 9,347 | 65.14% |
| 负面 | 6,193 | 30.31% | 5,203 | 36.26% |
| 混合 | 371 | 1.82% | 371 | 2.59% |

### 各职业特质出现频率

各列百分比以该职业的全部居民为分母，包含无特质者。例如 1,725 名商人中有 256 人拥有「经商头脑」。

| 特质 | 持有人数 | 占比 | 战士 | 游侠 | 法师 | 祭司 | 学者 | 商人 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 样本人数 | 14,350 | 100% | 2,287 | 2,346 | 2,000 | 1,946 | 4,046 | 1,725 |
| 天生神力 | 657 | 4.58% | 10.28% | 3.45% | 4.00% | 3.29% | 3.29% | 3.71% |
| 身手敏捷 | 559 | 3.90% | 3.54% | 6.91% | 2.75% | 3.13% | 3.68% | 2.96% |
| 强健 | 626 | 4.36% | 9.09% | 3.71% | 2.75% | 3.44% | 3.68% | 3.48% |
| 精力充沛 | 821 | 5.72% | 9.84% | 5.92% | 4.85% | 4.42% | 4.92% | 4.35% |
| 魔力充盈 | 814 | 5.67% | 4.07% | 4.31% | 12.10% | 7.71% | 4.42% | 2.84% |
| 鹰眼 | 650 | 4.53% | 3.67% | 10.49% | 3.50% | 3.29% | 3.39% | 2.84% |
| 体弱 | 670 | 4.67% | 4.02% | 4.22% | 7.90% | 3.75% | 3.83% | 5.39% |
| 笨拙 | 742 | 5.17% | 4.02% | 4.05% | 3.90% | 3.65% | 8.40% | 3.83% |
| 魔力贫乏 | 604 | 4.21% | 3.98% | 3.84% | 4.50% | 3.75% | 4.55% | 4.41% |
| 玻璃大炮 | 371 | 2.59% | 2.23% | 2.30% | 4.10% | 2.11% | 2.30% | 2.90% |
| 天资聪颖 | 457 | 3.18% | 1.97% | 1.88% | 2.10% | 2.00% | 6.43% | 1.57% |
| 勤学 | 952 | 6.63% | 4.37% | 3.28% | 3.80% | 9.15% | 11.37% | 3.54% |
| 武学奇才 | 556 | 3.87% | 6.65% | 3.32% | 3.10% | 2.62% | 3.81% | 3.42% |
| 魔法天赋 | 744 | 5.18% | 3.80% | 3.54% | 10.10% | 3.19% | 6.23% | 3.36% |
| 迟钝 | 561 | 3.91% | 3.37% | 4.05% | 4.40% | 3.65% | 4.10% | 3.71% |
| 不善学习 | 589 | 4.10% | 3.85% | 4.22% | 4.70% | 3.91% | 3.93% | 4.23% |
| 健步如飞 | 647 | 4.51% | 3.32% | 7.50% | 4.50% | 4.06% | 4.00% | 3.71% |
| 荒野生存 | 644 | 4.49% | 3.98% | 4.22% | 3.75% | 3.70% | 4.20% | 7.94% |
| 方向感强 | 696 | 4.85% | 4.11% | 9.89% | 3.40% | 4.21% | 3.98% | 3.42% |
| 警觉 | 733 | 5.11% | 4.46% | 4.73% | 5.75% | 4.98% | 5.88% | 4.06% |
| 容易疲劳 | 598 | 4.17% | 4.50% | 3.54% | 3.95% | 4.73% | 4.23% | 4.06% |
| 路痴 | 603 | 4.20% | 3.80% | 4.48% | 3.55% | 4.06% | 4.40% | 4.81% |
| 能言善辩 | 690 | 4.81% | 3.89% | 4.13% | 3.95% | 4.01% | 4.28% | 10.09% |
| 经商头脑 | 760 | 5.30% | 3.94% | 3.75% | 3.50% | 3.91% | 4.45% | 14.84% |
| 平易近人 | 767 | 5.34% | 3.80% | 3.79% | 3.75% | 11.36% | 3.88% | 8.00% |
| 慷慨 | 869 | 6.06% | 5.77% | 4.22% | 5.15% | 13.77% | 4.55% | 4.81% |
| 不善交际 | 610 | 4.25% | 3.85% | 4.52% | 4.55% | 4.06% | 4.00% | 4.87% |
| 不善理财 | 599 | 4.17% | 3.80% | 3.92% | 5.05% | 4.37% | 3.83% | 4.58% |
| 妙手空空 | 460 | 3.21% | 3.32% | 3.20% | 3.05% | 3.34% | 3.19% | 3.13% |
| 无声杀手 | 492 | 3.43% | 3.54% | 3.50% | 4.35% | 2.77% | 3.48% | 2.72% |
| 幸运 | 276 | 1.92% | 1.88% | 2.09% | 1.95% | 1.80% | 1.75% | 2.26% |
| 厄运 | 617 | 4.30% | 3.76% | 4.48% | 4.40% | 4.42% | 4.72% | 3.54% |

### 派生战力与招募费

攻防之和为装备与特质生效后的物理攻击、物理防御、魔法攻击和魔法防御之和。招募费只统计 8,718 名可招募居民。120 个开局城镇都至少有 1 人可用初始的 120 G 招募。分位数采用最近秩法。

| 项目 | 最低 | 均值 | P05 | 中位 | P90 | P99 | 最高 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 攻防之和 | 54 | 104.935 | 77 | 102 | 129 | 169 | 237 |
| 生命上限 | 54 | 98.473 | 72 | 93 | 129 | 169 | 257 |
| 魔力上限 | 28 | 70.513 | 42 | 70 | 96 | 130 | 204 |
| 体力上限 | 33 | 52.238 | 39 | 49 | 68 | 88 | 131 |
| 招募费（G） | 16 | 38.589 | 23 | 34 | 57 | 106 | 121 |

## 性能比较

运行 `npm run bench:traits`。对照组使用 v0.10.0 的 `cf0d9e8` 提交，将[同一脚本](../scripts/trait-bench.ts)复制到该版本的 `scripts/` 目录下并执行 `node_modules/.bin/vite-node scripts/trait-bench.ts`。环境为 Node 24.22.3，种子 42，开启世界模拟，随机世界混乱度 50。预热 90 天后分别推进 720 天，推进前后都验证存读档。排除特质和派生资源后，三个世界的居民、地理、随机数状态、政治、战争和市场开局校验值均与旧版相同。

数据顺序为 v0.10.0 → v0.11.0。各轮开局耗时取 11 次中位数，各版本耗时取 3 轮进程 CPU 时间的中位数。存档大小使用最后一组实测 UTF-8 字节数。

| 世界 | 居民 | 生成（毫秒） | 两年模拟（秒） | 初始字节 | 两年后字节 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 经典 | 132 | 18.99 → 19.89 | 6.152 → 5.584 | 172,524 → 182,803 | 632,829 → 643,139 |
| 标准 | 115 | 46.81 → 47.55 | 7.255 → 7.553 | 307,385 → 315,864 | 719,219 → 727,361 |
| 大型 | 207 | 125.02 → 116.61 | 19.085 → 17.518 | 548,512 → 564,911 | 1,052,688 → 1,069,079 |

各项 CPU 时间中位数变化均低于 10%。并行任务影响了实际等待时间，大型世界的两年模拟在旧版耗时 18.15–42.71 秒，在新版耗时 13.13–28.53 秒，无法据此认定提速。新增角色特质归属记录后，初始存档增大 2.8%–6.0%。两年后的字节差额与初始接近，约占旧版同期存档的 1.1%–1.6%。等待期间不会模拟额外的训练或交易来增加特质进度。
