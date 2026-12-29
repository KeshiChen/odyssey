<a name="en"></a>

# P4.2.5 · Ten years of commodity markets · v0.10.0

**English** · [简体中文](#zh-cn)

## Reproduce the audit

After `npm ci`, run `npm run audit:markets`. The [audit script](../scripts/economic-simulation.ts) emits one JSON record per world. Seed 42, Warrior, world simulation on. Each world advances 3,600 days through the normal time system. The random-world labels include initial chaos. The protagonist stays in the starting town and makes no trades. Residents keep their normal schedules. No individual commercial simulation runs.

Each observation is one shop, commodity and day. Sampling covers the opening commercial assortment plus salt and grain. Quotes are in gold, include local tax and use the protagonist's reputation. We record the quoted buy price even if no unit can be bought. War groups include all towns whose current owner participates in an ongoing war. The mix of goods differs by region, so group means also reflect availability.

## Prices

Each pair gives the mean price to **buy / sell** one unit from the player's perspective.

| World | River | North | West | Coast | South | War | Peace |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Classic | 7.17/4.15 | 12.81/7.14 | 9.13/5.33 | 13.71/7.74 | 14.18/7.80 | 11.99/6.73 | 11.36/6.40 |
| Small · 0 | 8.04/4.56 | 14.38/8.14 | 9.97/5.62 | 13.85/8.00 | 13.68/7.64 | 15.70/8.83 | 11.62/6.61 |
| Standard · 50 | 8.22/4.51 | 12.61/7.11 | 9.04/5.16 | 12.19/6.87 | 14.47/7.92 | 12.17/6.78 | 11.26/6.26 |
| Large · 100 | 7.88/4.48 | 12.66/6.79 | 10.00/5.75 | 12.45/6.91 | 12.60/6.89 | 12.00/6.59 | 10.94/6.06 |

| World | Buy range | Sell range | Year 1 | Year 10 | Mean absolute daily buy price change | Round trips tested |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Classic | 2–43 | 1–26 | 11.48/6.47 | 11.86/6.70 | 5.089% | 15120 |
| Small · 0 | 2–45 | 1–25 | 12.67/7.09 | 11.95/6.81 | 5.19% | 13200 |
| Standard · 50 | 2–46 | 1–28 | 11.65/6.42 | 11.45/6.40 | 5.166% | 24720 |
| Large · 100 | 2–45 | 1–24 | 11.50/6.33 | 11.24/6.22 | 5.202% | 45960 |

Every month we tested the bid after removing one unit from each stocked line. None of the 99,000 immediate reverse quotes covered the purchase cost. Across the four samples average prices at the end stayed close to year one. Integer rounding makes changes on cheap goods more visible. Cross-town margins remain possible.

## Supply and recovery

Shortages start below 60% of equilibrium and include severe shortages. Durations are in days. Means include completed episodes. Postwar recovery counts from the first day of peace, inclusive, for shortages carried over from war and resolved before fighting resumes.

| World | Severe | Short | Normal | Ample | Surplus | Mean shortage | Longest | Mean postwar recovery |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Classic | 0.001% | 0.166% | 99.335% | 0.478% | 0.020% | 5.622 | 29 | 1.762 |
| Small · 0 | 0.001% | 0.125% | 97.212% | 2.662% | 0.000% | 5.134 | 16 | 1.917 |
| Standard · 50 | 0.001% | 0.438% | 98.636% | 0.925% | 0.000% | 4.823 | 28 | 2.098 |
| Large · 100 | 0.002% | 0.424% | 98.015% | 1.559% | 0.000% | 5.026 | 33 | 1.973 |

| World | Empty observations | 1–4 units | 5–9 | 10–19 | 20+ | Max units | Longest empty run |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Classic | 0 | 21.969% | 20.239% | 44.281% | 13.511% | 41 | 0 |
| Small · 0 | 0 | 26.289% | 43.347% | 29.043% | 1.321% | 25 | 0 |
| Standard · 50 | 1 | 33.759% | 39.998% | 24.565% | 1.678% | 26 | 1 |
| Large · 100 | 20 | 33.602% | 37.855% | 27.213% | 1.329% | 25 | 1 |

An early run found a full ten-year shortage in one market. Some towns have only wilderness connections and were receiving no abstract imports. Giving junction roads 32% weight and introducing reserve supply below 82% of baseline reduced the longest shortage to 33 days. In the final run 10,384 of 2,970,000 observations were below 60% (0.350%). Only 21 had no stock and none remained empty for two consecutive days. Three shortages remained open at the end, aged 1–3 days. Most goods usually stayed in the normal band. This tuning favors reliable access over frequent crises.

## Road encounters and storage

The script separately samples a lawful virtual traveler on connected town roads, starting at the player's town. It uses the real border rules, midpoint generator and cooldown. It does not include combat or time spent shopping. The rates describe these routes, which do not visit every road. There were 1,592 merchant stops in 10,922 midpoint checks (14.58%). The observer does not change the saved game.

| World | Shops | Observations | Stops / crossings | Audit seconds | Save bytes, start → end | Market bytes, start → end |
| --- | ---: | ---: | --- | ---: | ---: | ---: |
| Classic | 24 | 453600 | 256/1517 · 16.875% | 25.826 | 172524 → 1586343 | 7355 → 9848 |
| Small · 0 | 16 | 396000 | 362/2205 · 16.417% | 10.437 | 174061 → 1531564 | 6689 → 8739 |
| Standard · 50 | 33 | 741600 | 512/3600 · 14.222% | 26.528 | 307385 → 1713768 | 12872 → 16749 |
| Large · 100 | 63 | 1378800 | 462/3600 · 12.833% | 61.946 | 577678 → 2082200 | 24931 → 32179 |

The timed loop includes measurements. Both checkpoints passed save and decode checks. Market bytes measure UTF-8 JSON for stock plus the fractional ledger. Total save size includes the entire world's history, residents, quests and wars. No reports were purchased in these runs. The separate intelligence tests exercise the five-commodity limit.

## Performance against v0.9.0

Measured separately on the same two-CPU cloud environment with Node.js 24.22.3. The baseline source matches `b09e6e4`. Each case warmed up on a disposable 24-day copy, then advanced a fresh game by ten years in one call without daily sampling. Times are in seconds. Each configuration ran once per build, old version first. Timing noise, runtime warm-up and different later world events affect the comparison.

| World | v0.9.0 elapsed | v0.10.0 elapsed | Change | v0.9.0 CPU | v0.10.0 CPU |
| --- | ---: | ---: | ---: | ---: | ---: |
| Classic | 13.986 | 13.388 | -4.3% | 15.141 | 15.025 |
| Small · 0 | 7.277 | 6.669 | -8.4% | 7.933 | 7.300 |
| Standard · 50 | 17.354 | 17.477 | +0.7% | 17.758 | 18.027 |
| Large · 100 | 49.441 | 54.441 | +10.1% | 50.827 | 54.431 |

The largest case took five additional seconds over ten years. These timings describe a long unattended simulation, not a single frame. The four v0.9.0 day-24 checkpoints also loaded in v0.10.0 with identical world data, residents, market inventories, quests, politics, warfare, bounties and event state. See [market rules and manual checks](commodity-economy.md).

<a name="zh-cn"></a>

# P4.2.5 · 城镇市场十年模拟 · v0.10.0

[English](#en) · **简体中文**

## 复现方法

执行 `npm ci` 后运行 `npm run audit:markets`。[模拟脚本](../scripts/economic-simulation.ts)为每个世界输出一条 JSON 记录。种子 42，战士，开启世界模拟。各组使用正常时间系统推进 3,600 天，随机世界名称后的数字为初始混乱度。主角留在起点，不进行交易。居民照常行动，离线期间没有个人商业买卖模拟。

一条样本代表一家商铺的一种商品在一天中的记录。覆盖初始商货以及海盐、谷物。价格以金币计，含当地税费和主角适用的声望折扣。无货时仍记录当日报价。战时组按当前属国是否参与未结束的战争划分。不同地区供应的商品组合不同，平均值也会受品类影响。

## 价格

每组数字按玩家视角列出单件平均**买入价 / 卖出价**。

| 世界 | 中央河谷 | 北部边境 | 西部林地 | 东部沿海 | 南部 | 战时 | 和平 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 经典 | 7.17/4.15 | 12.81/7.14 | 9.13/5.33 | 13.71/7.74 | 14.18/7.80 | 11.99/6.73 | 11.36/6.40 |
| 小型 · 0 | 8.04/4.56 | 14.38/8.14 | 9.97/5.62 | 13.85/8.00 | 13.68/7.64 | 15.70/8.83 | 11.62/6.61 |
| 标准 · 50 | 8.22/4.51 | 12.61/7.11 | 9.04/5.16 | 12.19/6.87 | 14.47/7.92 | 12.17/6.78 | 11.26/6.26 |
| 大型 · 100 | 7.88/4.48 | 12.66/6.79 | 10.00/5.75 | 12.45/6.91 | 12.60/6.89 | 12.00/6.59 | 10.94/6.06 |

| 世界 | 买入范围 | 卖出范围 | 第一年 | 第十年 | 买价日变化绝对值均值 | 往返检验次数 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 经典 | 2–43 | 1–26 | 11.48/6.47 | 11.86/6.70 | 5.089% | 15120 |
| 小型 · 0 | 2–45 | 1–25 | 12.67/7.09 | 11.95/6.81 | 5.19% | 13200 |
| 标准 · 50 | 2–46 | 1–28 | 11.65/6.42 | 11.45/6.40 | 5.166% | 24720 |
| 大型 · 100 | 2–45 | 1–24 | 11.50/6.33 | 11.24/6.22 | 5.202% | 45960 |

每月对有货的商品模拟买走一件，再按减少后的库存查询卖回价。99,000 次即时反向报价均低于买入成本。四组世界第十年的均价与第一年接近，低价货物受整数取整影响更明显。异地仍有获利机会。

## 供应与恢复

现货不足常备量的 60% 即计为短缺，包含严重短缺。时长单位为天，平均值统计已结束的连续短缺。战后恢复统计从战时延续至停战、并在再次开战前恢复的短缺，从停战首日算起，含当日。

| 世界 | 严重短缺 | 短缺 | 正常 | 充足 | 过剩 | 平均短缺天数 | 最长天数 | 平均战后恢复天数 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 经典 | 0.001% | 0.166% | 99.335% | 0.478% | 0.020% | 5.622 | 29 | 1.762 |
| 小型 · 0 | 0.001% | 0.125% | 97.212% | 2.662% | 0.000% | 5.134 | 16 | 1.917 |
| 标准 · 50 | 0.001% | 0.438% | 98.636% | 0.925% | 0.000% | 4.823 | 28 | 2.098 |
| 大型 · 100 | 0.002% | 0.424% | 98.015% | 1.559% | 0.000% | 5.026 | 33 | 1.973 |

| 世界 | 无货样本数 | 1–4 件 | 5–9 件 | 10–19 件 | 20 件以上 | 最多件数 | 最长连续无货天数 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 经典 | 0 | 21.969% | 20.239% | 44.281% | 13.511% | 41 | 0 |
| 小型 · 0 | 0 | 26.289% | 43.347% | 29.043% | 1.321% | 25 | 0 |
| 标准 · 50 | 1 | 33.759% | 39.998% | 24.565% | 1.678% | 26 | 1 |
| 大型 · 100 | 20 | 33.602% | 37.855% | 27.213% | 1.329% | 25 | 1 |

首轮模拟中有市场连续十年短缺。部分城镇仅通过荒野路口与外界连接，原先无法获得抽象进口。将荒野道路权重设为 32%，并在库存低于常备量 82% 时引入储备补给后，最长连续短缺降到 33 天。复测 2,970,000 条记录中，共 10,384 条低于常备量的 60%（0.350%），其中 21 条为零库存，没有连续两天断货。结束时仍有三次短缺尚未恢复，已持续 1–3 天。大部分商品通常处于正常区间，当前参数偏向保障日常供应。

## 商人偶遇和存档

独立的虚拟旅人从主角起点出发，在连通的城镇道路上采样，使用正式入境规则、中点生成逻辑和冷却时间。该旅人守法，不计入战斗和购物停留时间，也不改变存档。采样路线没有覆盖全图每条道路。10,922 次路段中点检查共遇到商人 1,592 次（14.58%）。

| 世界 | 商铺数 | 样本数 | 偶遇 / 路段 | 含统计耗时（秒） | 整档字节数，初始 → 最终 | 市场字节数，初始 → 最终 |
| --- | ---: | ---: | --- | ---: | ---: | ---: |
| 经典 | 24 | 453600 | 256/1517 · 16.875% | 25.826 | 172524 → 1586343 | 7355 → 9848 |
| 小型 · 0 | 16 | 396000 | 362/2205 · 16.417% | 10.437 | 174061 → 1531564 | 6689 → 8739 |
| 标准 · 50 | 33 | 741600 | 512/3600 · 14.222% | 26.528 | 307385 → 1713768 | 12872 → 16749 |
| 大型 · 100 | 63 | 1378800 | 462/3600 · 12.833% | 61.946 | 577678 → 2082200 | 24931 → 32179 |

初始和最终存档均通过保存与解码。市场字节数按库存与产销余量的 UTF-8 JSON 计算。整档还包含世界历史、居民、任务及战争。模拟中未购买行情，另有专项测试检查只保留五种商品报告的上限。

## 与 v0.9.0 的性能对比

另在同一台双核云环境中使用 Node.js 24.22.3 测量。基线源码与 `b09e6e4` 一致。每组先在独立副本上预热 24 天，再对全新游戏一次推进十年，省去每日采样。单位为秒。每个版本每种配置测一次，先测旧版。运行时预热、机器负载、后续世界事件的差异都会影响结果。

| 世界 | v0.9.0 耗时 | v0.10.0 耗时 | 变化 | v0.9.0 处理器时间 | v0.10.0 处理器时间 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 经典 | 13.986 | 13.388 | -4.3% | 15.141 | 15.025 |
| 小型 · 0 | 7.277 | 6.669 | -8.4% | 7.933 | 7.300 |
| 标准 · 50 | 17.354 | 17.477 | +0.7% | 17.758 | 18.027 |
| 大型 · 100 | 49.441 | 54.441 | +10.1% | 50.827 | 54.431 |

大型世界连续推进十年多用了五秒。该耗时反映长时间推进的成本，无法据此推断每帧性能。另将四组 v0.9.0 等待 24 天后的存档载入 v0.10.0，核对地图、居民、市场库存、任务、政治、战争、悬赏与事件状态均保持一致。详见[市场规则与试玩路线](commodity-economy.md#zh-cn)。
