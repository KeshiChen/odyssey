<a name="en"></a>

# P4.1.1 Initial world chaos

**English** · [简体中文](#zh-cn)

In **Create an Adventurer** (创建冒险者), choose **Random World** (随机世界) and check **Enable world simulation** (启用世界模拟). Set the **Initial world chaos** (世界初始混乱度) slider to choose the starting conditions. The default is 50. Once the game begins, **World Affairs** (世界时局) shows the initial value and seed. A town's **Unrest** (混乱度) measures current local instability. Your character's **Order and Chaos** (秩序与混沌) reflects personal choices. Both are independent of the world's initial value.

| Starting value | Level | Starting conditions |
| --- | --- | --- |
| 0 | Golden age (太平盛世) | Friendly relations, strong town patrols, and plentiful supplies |
| 1–20 | Peace (和平) | Friendly or neutral relations and relatively safe trade routes |
| 21–40 | Stability (安定) | Hostile relations are possible, but no wars have begun |
| 41–60 | Turbulence (动荡) | A local war may be underway |
| 61–80 | Chaos (混乱) | A second war is possible and town security deteriorates |
| 81–99 | Turmoil (乱世) | At least one war, struggling towns, and scarce supplies |
| 100 | Total chaos (天下大乱) | Four countries mobilize for two simultaneous wars |

## Two starts on the same map

Choose a small world with seed `42`. At chaos `0`, all countries are friendly. At `100`, the Cedar Alliance (杉林同盟) is at war with the Duchy of White Oak (白橡公领), and the Kingdom of Ironridge (铁脊王国) is at war with the Tidegate Federation (潮门联邦). Wait 6 days at the inn, then open **World Affairs → Wars** (世界时局 → 战争) to see two sieges underway at once.

On this map, the average starting risk across all direct road segments rises from about 18.7% to 36.0%. Total starting stock in regular shops falls from 2,330 to 1,105 units. These measurements compare two starts with a fixed seed. Risk and supplies vary across maps. Both towns on the first letter delivery route have special protection at the start, so you can still deliver the letter. Local events after departure can change conditions on the return trip.

## Generation rules

- The [configuration file](../src/content/initial-chaos.json) defines chaos levels, diplomatic attitudes, war probabilities, town adjustments, and patrol strength. The [initialization code](../src/world/initial-chaos.ts) uses independent random streams derived from the politics seed. Country pairs are sorted by ID, and each pair gets its own random attitude offset. As chaos rises, that offset stays the same while the base attitude falls from +70 to −60. Attitudes of +30 or higher are friendly, −10 or lower are hostile, and values in between are neutral.
- The chance of a first war rises linearly from 35% at chaos 41 to 100% at 75. If the first war occurs, the chance of a second rises linearly from 10% at chaos 61 to 100% at 100. The game reuses the same sequence of war rolls, so increasing chaos with the same seed and map size cannot reduce the number of starting wars.
- Initial matchups follow the [warfare system](warfare.md) limits of two simultaneous wars and one war per country. The game gives priority to two distinct pairs with attack routes and no country in common, then favors pairs with the lowest diplomatic attitudes. If the map lacks a second viable front, a distant conflict can still occur. Without a legal attack route, the two sides can only mobilize, consume resources, and negotiate peace. Later declarations and sieges still require direct road connections and respect capital protection.
- `setDiplomacy()` updates relations in both directions. `initializeWarfare()` registers each resulting war once and generates its opening report. The usual daily rules take over from there. Even at an initial value of 0, border disputes can break the peace. Countries in a world that started at 100 can still recover and negotiate peace.
- Terrain, roads, town tiers, base supplies, residents, dungeons, and the first letter delivery follow the existing generation process. Starting stock and border access influence quest selection. After generating the first batch of quests, new random worlds switch to an independent adventure stream. This keeps the number of quest rolls from changing the random draw for the character's first action.

## Towns, markets, and travel

| Measure | 0 | 50 | 100 |
| --- | --- | --- | --- |
| Security change | +24 | 0 | −38 |
| Local unrest change | −18 | 0 | +46 |
| Prosperity change | +20 | 0 | −26 |
| Starting supply multiplier | 1.30 | 1.00 | 0.80 |

Values interpolate linearly between adjacent columns. Town indicators are rounded to integers and capped at 0–100. Both towns on the first letter delivery route start with at least 58 security and at most 32 unrest. The starting supply multiplier, unrest, and warfare together determine stock in regular shops, with at least 1 unit of each stocked item. The black market is unchanged. Later restocking uses base supplies and current conditions.

In new random worlds, road patrols depend on current security and unrest in towns along the route. A town with security above 70 and unrest below 20 can reduce base risk by up to 55%. If both ends of a segment are towns, the weaker patrol determines the reduction. Segments with no town at either end receive no patrol protection. Existing risks from low security, unrest, war, and local events still apply. Total risk is capped at 88%. Map previews and actual encounters use the same calculation.

## Saves and verification

- Save format 5 and content version `1.4.0` remain unchanged. New random worlds with simulation enabled store an integer from 0 to 100 in `state.world.initialChaos`. Explicitly passing an invalid value prevents world creation. An invalid save import fails and leaves the existing slot intact.
- Classic worlds retain their original diplomatic relations, including when random generation fails and the game falls back to the classic map. With simulation disabled, the game ignores chaos and skips initialization of politics and warfare. Saves from v0.5.1 and earlier that lack this field keep their existing road rules and world conditions. The game leaves the field absent. Loading a game or passing it to an heir preserves the original starting conditions without rerolling them.
- Run `npm test -- tests/initial-chaos*.test.ts tests/warfare*.test.ts` to check this feature and the warfare regression tests. For full verification, run `npm ci`, `npm test`, and `npm run build`.

---

<a name="zh-cn"></a>

# P4.1.1 世界初始混乱度

[English](#en) · **简体中文**

在「创建冒险者」中选择随机世界，启用世界模拟。用滑块设定开局，默认值为 50。进入游戏后，可在「世界时局」查看初始值和种子。城镇的「混乱度」表示当地此刻的动荡程度，角色的「秩序与混沌」记录个人选择。两者都独立于世界的初始值。

| 初始值 | 档位 | 开局表现 |
| --- | --- | --- |
| 0 | 太平盛世 | 各国友好，城镇巡防有力，货源充足 |
| 1–20 | 和平 | 友好或中立，商路相对安全 |
| 21–40 | 安定 | 可能出现敌对关系，尚未开战 |
| 41–60 | 动荡 | 有机会发生一场局部战争 |
| 61–80 | 混乱 | 可能出现第二场战争，城镇治安转差 |
| 81–99 | 乱世 | 至少一场战争，城镇萧条，物资紧张 |
| 100 | 天下大乱 | 两场战争同时动员，四国参战 |

## 同一张地图上的两种开局

选择小型世界、种子 `42`。混乱度为 `0` 时各国交好。设为 `100` 时，杉林同盟与白橡公领、铁脊王国与潮门联邦分别交战。在旅店等待 6 天，打开「世界时局 → 战争」可同时看到两处围城。

在该地图上，所有直连路段的平均开局风险约从 18.7% 升至 36.0%，全图普通商铺的开局库存合计从 2330 件降至 1105 件。这是固定种子的两次测量，其他地图的风险和物资分布会有差异。首封驿信两端的城镇享有开局保护，仍可正常送信。启程后，地方事件可能改变返程路况。

## 生成规则

- [参数表](../src/content/initial-chaos.json)定义档位、外交态度、战争概率、城镇调整和巡防强度。[初始化逻辑](../src/world/initial-chaos.ts)复用政治种子下的独立随机流。国家对按 ID 排序，每对独立抽取态度偏差。混乱度升高时沿用同一偏差，基础态度从 +70 降至 −60。态度至少 +30 为友好，至多 −10 为敌对，其余为中立。
- 第一场战争的开战概率从混乱度 41 时的 35% 线性增至 75 时的 100%。已有第一场时，第二场的概率从混乱度 61 时的 10% 线性增至 100 时的 100%。使用相同的战争抽样序列，因此同种子、同规模下调高混乱度不会减少开局战争。
- 开局配对遵守[战争系统](warfare.md#zh-cn)的两场上限和每国只参与一场的限制。优先选择两组互不重叠且有进攻路线的国家，再按外交态度从低到高选择。地图缺少第二条可用战线时，仍可存在远方冲突。没有合法进攻路线的双方只能动员、消耗和议和。后续宣战和攻城继续检查直连道路及首都保护。
- `setDiplomacy()` 写入双向外交，`initializeWarfare()` 据此一次性登记战争并生成开战报告。此后每日演化沿用通常规则，即使初始值为 0，边境争端也可能破坏和平。初始值为 100 的国家同样可以恢复与议和。
- 地形、道路、城镇等级、原始货源、居民、地牢和首封驿信沿用原有生成流程。开局库存与国境会影响委托选择。新随机世界在首批委托生成后切换到独立的冒险随机流，避免首批委托的抽样次数改变角色首次行动的随机数。

## 城镇、市场与旅行

| 项目 | 0 | 50 | 100 |
| --- | --- | --- | --- |
| 治安变化 | +24 | 0 | −38 |
| 当地动荡变化 | −18 | 0 | +46 |
| 繁荣度变化 | +20 | 0 | −26 |
| 初始供货系数 | 1.30 | 1.00 | 0.80 |

各段线性插值，城镇指标取整并限制在 0–100。首封驿信两端的治安最低 58，当地动荡最高 32。开局供货系数与动荡、战争共同影响普通商铺，每种商品至少 1 件。黑市不变。后续补货按实际局势从原始货源计算。

新随机世界的道路巡防根据沿途城镇当下的治安和动荡计算。治安高于 70 且动荡低于 20 的城镇能减少基础风险，减幅最高 55%。两端都有城镇时取保护较弱的一端。两端都没有城镇时无巡防减免。原有低治安、动荡、战争与地方事件的风险仍生效，总风险上限为 88%。地图报价和实际遭遇共用同一计算。

## 存档与验证

- 存档格式仍为 5，内容版本仍为 `1.4.0`。新建并启用模拟的随机地图在 `state.world.initialChaos` 保存 0–100 的整数。显式传入非法值会拒绝创建，导入非法存档也会失败并保留原槽位。
- 经典世界和随机地图生成失败后回退的经典世界沿用原始外交。关闭模拟时忽略混乱度，不初始化政治或战争。v0.5.1 及更早的无此字段存档沿用原有道路规则和局势，不补写默认值。读档与家族继承均不重掷开局。
- 执行 `npm test -- tests/initial-chaos*.test.ts tests/warfare*.test.ts` 可单独检查本切片与战争回归。完整验证使用 `npm ci`、`npm test` 和 `npm run build`。
