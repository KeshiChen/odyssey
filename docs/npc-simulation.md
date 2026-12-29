<a name="en"></a>

# P4.2.1 Long-term NPC travel simulation

**English** · [简体中文](#zh-cn)

## Reproducing the results

Install the dependencies specified in the lockfile, then run the [test script](../scripts/npc-simulation.ts) from the project root. It uses an in-memory save slot and leaves browser saves untouched. The first command runs the one-year benchmark. The second runs all ten-year simulations.

```sh
NPC_BENCH=1 node_modules/.bin/vite-node scripts/npc-simulation.ts
node_modules/.bin/vite-node scripts/npc-simulation.ts
```

The script prints one line of JSON per case. Set `NPC_CASE=3` to run only the ten-year simulation for the large world. Cases are numbered from 0 in table order. Every case enables world simulation and uses the same seed for the character and the map. The Classic World keeps its fixed opening conditions. Both the map and initial world chaos vary across the Random World cases, so these comparisons cannot isolate the effect of chaos on travel frequency.

## One-year performance comparison

The baseline is `0582941` (v0.5.2). To repeat the baseline measurement, copy the same script into the `scripts` directory of a baseline checkout and run the first command above.

Each version ran in three separate processes using Node.js 24.22.3 with a two-core CPU quota. Each process first simulated 30 days in the Classic World to warm up. Each timing column shows the median of three runs. The timer covers one call to `advanceTime` advancing 360 days, including quest board updates, markets, aging, politics and warfare. It excludes world generation, rendering, saving and loading. Process CPU time includes helper threads. Other workloads on a shared machine can affect elapsed time.

| World, seed / chaos | Baseline elapsed (ms) | New elapsed (ms) | Change | Baseline CPU (ms) | New CPU (ms) | Baseline year-end save (bytes) | New year-end save (bytes) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Classic 42 / — | 838 | 1082 | +29.1% | 1144 | 1525 | 342,525 | 480,549 |
| Small 9 / 0 | 497 | 617 | +24.1% | 683 | 929 | 345,487 | 393,355 |
| Standard 37 / 25 | 761 | 1076 | +41.4% | 974 | 1276 | 437,408 | 505,664 |
| Large 42 / 50 | 3515 | 4144 | +17.9% | 3050 | 4252 | 737,890 | 876,204 |
| Small 72 / 75 | 340 | 456 | +34.1% | 381 | 470 | 337,956 | 372,797 |
| Standard 42 / 100 | 984 | 1428 | +45.1% | 1070 | 1545 | 484,542 | 568,033 |

Median elapsed time for one year increased by 17.9% to 45.1% over the baseline. Advancing a full year in the large world took about 4.14 seconds. Skipping several years on the main thread can cause a noticeable pause, particularly on phones. Year-end saves grew by 34,841 to 138,314 bytes compared with the baseline. This difference reflects both the new journey fields and differences in how quests, local events and other systems evolved.

## Ten-year simulations

The player character talks to a recruitable resident in their hometown, buys a report on that resident from the Information Agency (情报所) and stays in town. Each case runs from the start of the game through the end of day 3,600, a total of 86,400 in-game hours. The timings below include checks on each road segment, assertions and save/load verification. The one-year benchmarks above use a narrower timing window.

| World, seed / chaos | Departures | Completed | Interrupted | Reroutes | Cancelled | In transit | Mean hours | Travellers (non-recruitable) | Elapsed (s) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Classic 42 / — | 18188 | 17994 | 205 | 33 | 172 | 22 | 89.96 | 119 (49) | 13.37 |
| Small 9 / 0 | 7166 | 7134 | 26 | 0 | 26 | 6 | 72.68 | 40 (4) | 5.90 |
| Standard 37 / 25 | 12391 | 12355 | 33 | 2 | 31 | 5 | 50.06 | 58 (6) | 12.73 |
| Large 42 / 50 | 27455 | 27416 | 28 | 0 | 28 | 11 | 38.28 | 133 (10) | 60.45 |
| Small 72 / 75 | 6272 | 6253 | 15 | 0 | 15 | 4 | 48.22 | 30 (3) | 5.88 |
| Standard 42 / 100 | 15420 | 15402 | 13 | 0 | 13 | 5 | 35.81 | 71 (5) | 15.27 |

Completed journeys include returns home. The script counts each interrupted journey once by character and original departure time, and counts every reroute. A journey can be interrupted, rerouted and completed. Cancellations include deaths in transit. Mean duration covers completed journeys only. Each traveller counts once, including residents who joined the world during the ten years.

| World, seed / chaos | Towns (with agencies) | Final population | Lowest count | No recruits | No issuer | Empty board days (longest streak) | Wars | Initial save (bytes) | Final save (bytes) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Classic 42 / — | 24 (16) | 2 / 3.5 / 12 | 2 | 0 | 0 | 21 (21) | 100 | 159,316 | 1,570,607 |
| Small 9 / 0 | 16 (6) | 2 / 3 / 5 | 2 | 0 | 0 | 0 (0) | 95 | 168,778 | 1,547,362 |
| Standard 37 / 25 | 27 (7) | 2 / 3 / 5 | 2 | 0 | 0 | 0 (0) | 74 | 252,864 | 1,614,563 |
| Large 42 / 50 | 63 (10) | 2 / 3 / 7 | 2 | 0 | 0 | 287 (34) | 94 | 526,304 | 2,033,220 |
| Small 72 / 75 | 15 (6) | 2 / 3 / 5 | 2 | 0 | 0 | 0 (0) | 50 | 165,821 | 1,442,612 |
| Standard 42 / 100 | 33 (9) | 2 / 3 / 5 | 2 | 0 | 0 | 224 (32) | 52 | 311,184 | 1,679,971 |

Final population gives the minimum, median and maximum number of residents present in each town at the end of the run. It excludes travellers in transit and deceased residents. The lowest count is the smallest population recorded in any single town at any midnight.

Each town contributes at most one count per day to each of the no-recruit, no-issuer and empty-board columns. For towns with a tavern, the script checks whether the board has any unexpired public quests. The number in parentheses gives the longest consecutive stretch of empty days in a single town. Wars are counted by unique war ID. Save sizes cover the entire world and history, measured in UTF-8 bytes of compact JSON in the in-memory slot.

Across the six worlds, 451 residents travelled, including 77 who could not be recruited. The runs recorded 86,892 departures, 86,554 completions, 285 cancellations and 53 journeys still in progress at the end. Travellers crossed 143,815 road segments. In all, 320 journeys were interrupted and there were 35 reroutes. Completed journeys took a weighted average of about 53.82 hours, with a maximum of 480 hours. The six runs took 113.60 seconds in total.

All 640,800 daily checks across 178 towns found at least one recruitable resident and one non-recruitable resident. Public quest boards were temporarily empty on 532 checks (about 0.08%), with a longest streak of 34 days. Quest issuers were still present. Generating a quest also depends on conditions such as an open route in both directions. All six worlds generated new quests every year. No board stayed empty for a full year.

Each resident's travel history held at most 10 entries, and each run retained at most one intelligence report. All 60 annual saves loaded successfully and matched the saved state. These runs used a single paid query and in-memory storage. The [Information Agency tests](../tests/npc-intelligence.test.ts) cover multiple characters and repeat purchases. Actual storage quotas vary by device and browser.

## Waiting for an heir to come of age

```sh
NPC_SUCCESSION=1 node_modules/.bin/vite-node scripts/npc-simulation.ts
```

This test uses a large Random World with simulation enabled, seed 42 and initial world chaos 50. As of v0.11.0, the script sets up the household, recruits the spouse and uses the normal conversation command on successive days until pregnancy begins. It advances to the due hour, names each newborn, retires and selects the first child. The timer covers only the final `dispatch` call for `SUCCEED`. Warfare and NPC activity continue at every midnight during the wait. Quest boards refresh together at the end.

In the original P4.2.1 benchmark, one isolated run advanced 6,480 days (18 years) in 10.418 seconds, using 11.525 seconds of process CPU time. At succession, 18 residents were still travelling. The script separately verified that the chosen child became the player character, the generation and war simulation date were correct, new quests appeared, the 3,066,690-byte save loaded successfully, and advancing the original and reloaded states by 7 days produced identical results. Saving, loading and those extra days were outside the timed interval. Long succession waits still run synchronously and may cause a pause on the player's device.

A v0.11.0 run alongside regression tests took 43.794 seconds for the same 6,480-day wait (36.272 seconds of process CPU time). At succession 19 residents were travelling. The 3,249,494-byte save passed the same reload and seven-day continuity checks. Shared CPU load and changes to the world simulation since P4.2.1 limit comparisons between timings.

## Checks performed

- At each segment deadline and at midnight, check character IDs, locations, life and party status, road connectivity and travel times. A character may move to the next node only when the current segment ends. A blocked traveller may stay in place or reroute. The next segment deadline must lie in the future. Each journey must take less than a year and allow at most three reroutes.
- Read each resident's rolling history and verify that total departures equal completed journeys plus cancellations plus journeys still in progress. Check daily for duplicate roster entries, the number of reports, valid NPC references and acquisition times. Each year, verify that the original paid report has stayed unchanged. Check any deaths witnessed in the same town separately.
- Check inns, taverns, shops, town squares and Information Agencies daily, along with potion stock, the war simulation date and population distribution. Every town must retain residents, no quest board may stay empty for a year, and new quests must appear each year.
- Save and reload every year and compare the entire serialized state. In years 5 and 10, advance a copy of the pre-save state and a copy of the reloaded state by 7 days and compare all persisted data again. These checks run on copies and do not contribute to the main statistics.

---

<a name="zh-cn"></a>

# P4.2.1 居民旅行长期模拟

[English](#en) · **简体中文**

## 复现

安装锁文件指定的依赖后，在项目根目录运行[测试脚本](../scripts/npc-simulation.ts)。脚本使用内存存档槽，不访问浏览器存档。下列命令分别运行一年性能测试和全套十年模拟。

```sh
NPC_BENCH=1 node_modules/.bin/vite-node scripts/npc-simulation.ts
node_modules/.bin/vite-node scripts/npc-simulation.ts
```

脚本每组输出一行 JSON。设置 `NPC_CASE=3` 可单独运行大型世界十年模拟。编号从 0 开始，顺序与表格一致。每组开启世界模拟，角色种子和地图种子相同。经典世界沿用固定开局。随机世界各组使用不同地图和混乱度，不能据此单独推断混乱度对旅行频率的因果影响。

## 一年性能对照

基线为 `0582941`（v0.5.2）。可把同一脚本复制到基线副本的 `scripts` 目录，使用第一条命令复测。使用 Node.js 24.22.3、两核 CPU 配额，每版独立启动三次，每次先在经典世界预热 30 天。各列计时取三次中位数。计时仅包含一次 `advanceTime` 推进 360 天，保留委托刷新、市场、老化、政治和战争，排除世界生成、界面渲染和存读档。进程 CPU 时间包含辅助线程。共享机器上的实际耗时会受其他任务影响。

| 世界 种子 / 混乱度 | 旧版耗时 ms | 新版耗时 ms | 耗时变化 | 旧版 CPU ms | 新版 CPU ms | 旧版年末字节 | 新版年末字节 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 经典 42 / — | 838 | 1082 | +29.1% | 1144 | 1525 | 342,525 | 480,549 |
| 小型 9 / 0 | 497 | 617 | +24.1% | 683 | 929 | 345,487 | 393,355 |
| 标准 37 / 25 | 761 | 1076 | +41.4% | 974 | 1276 | 437,408 | 505,664 |
| 大型 42 / 50 | 3515 | 4144 | +17.9% | 3050 | 4252 | 737,890 | 876,204 |
| 小型 72 / 75 | 340 | 456 | +34.1% | 381 | 470 | 337,956 | 372,797 |
| 标准 42 / 100 | 984 | 1428 | +45.1% | 1070 | 1545 | 484,542 | 568,033 |

新版一年耗时中位数比基线增加 17.9% 至 45.1%。大型世界单次连续推进一年约 4.14 秒。在主线程连续跳过多年时，尤其在手机上，仍可能有明显等待。年末存档相比基线多 34,841 至 138,314 字节。这个差额同时包含新增行程字段，以及委托、地方事件等演化差异。

## 十年模拟

主角在出生地与一位可招募居民交谈，随后在情报所付费查询此人，之后留在当地。每组从开局推进至第 3,600 日结束，共 86,400 游戏小时。下表计时包含逐段检查、断言和存读档复核。与上表的年度计时口径不同。

| 世界 种子 / 混乱度 | 出发 | 完成 | 受阻 | 改道 | 取消 | 在途 | 平均小时 | 出行人数（非招募） | 实耗秒 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 经典 42 / — | 18188 | 17994 | 205 | 33 | 172 | 22 | 89.96 | 119（49） | 13.37 |
| 小型 9 / 0 | 7166 | 7134 | 26 | 0 | 26 | 6 | 72.68 | 40（4） | 5.90 |
| 标准 37 / 25 | 12391 | 12355 | 33 | 2 | 31 | 5 | 50.06 | 58（6） | 12.73 |
| 大型 42 / 50 | 27455 | 27416 | 28 | 0 | 28 | 11 | 38.28 | 133（10） | 60.45 |
| 小型 72 / 75 | 6272 | 6253 | 15 | 0 | 15 | 4 | 48.22 | 30（3） | 5.88 |
| 标准 42 / 100 | 15420 | 15402 | 13 | 0 | 13 | 5 | 35.81 | 71（5） | 15.27 |

完成数含返乡。受阻数按角色和原出发时间去重，改道按实际次数计。一趟旅行可能受阻、改道后完成。取消包括途中死亡终止。平均时长仅计算已完成旅程。人数含十年中新增的居民，每人仅计一次。

| 世界 种子 / 混乱度 | 城镇（情报所） | 期末人口分布 | 期间最低 | 无招募 | 无发布人 | 空板城日（最长天数） | 战争 | 开局字节 | 十年后字节 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 经典 42 / — | 24（16） | 2 / 3.5 / 12 | 2 | 0 | 0 | 21（21） | 100 | 159,316 | 1,570,607 |
| 小型 9 / 0 | 16（6） | 2 / 3 / 5 | 2 | 0 | 0 | 0（0） | 95 | 168,778 | 1,547,362 |
| 标准 37 / 25 | 27（7） | 2 / 3 / 5 | 2 | 0 | 0 | 0（0） | 74 | 252,864 | 1,614,563 |
| 大型 42 / 50 | 63（10） | 2 / 3 / 7 | 2 | 0 | 0 | 287（34） | 94 | 526,304 | 2,033,220 |
| 小型 72 / 75 | 15（6） | 2 / 3 / 5 | 2 | 0 | 0 | 0（0） | 50 | 165,821 | 1,442,612 |
| 标准 42 / 100 | 33（9） | 2 / 3 / 5 | 2 | 0 | 0 | 224（32） | 52 | 311,184 | 1,679,971 |

期末人口为各镇在场居民数的最小值、中位数与最大值，排除在途及已故人物。期间最低为所有午夜里的单镇最小值。「无招募」「无发布人」和「空板」按照一个城镇一天计一次。空板仅检查有酒馆的城镇是否存在未过期的公开委托，括号内为同一城镇连续最长天数。战争数按唯一战争编号累计。存档大小按内存存档槽中的紧凑 JSON 的 UTF-8 字节数计算，包括整份世界与历史。

六个世界共 451 人出行，其中 77 人不可招募。共记录 86,892 次出发、86,554 次完成、285 次取消和 53 次期末在途，累计通过 143,815 段道路。320 趟旅程受阻，总计改道 35 次。已完成旅程的加权平均时长约 53.82 小时，最长 480 小时。六组测试耗时合计 113.60 秒。

178 个城镇共检查 640,800 次，每次均有至少一名可招募居民和一名非招募居民。公开委托有 532 次暂时空缺（约 0.08%），最长连续 34 天，期间仍有发布人。委托生成还需满足往返通行等条件。六组每年都有新委托，未发现持续一年的空板。

每名居民的历史最多 10 条，单次测试最多一份情报记录，60 个年度存档均通过载入与状态核对。测试使用单次查询和内存存储。多人物查询与重复购买另见[情报所测试](../tests/npc-intelligence.test.ts)，真实浏览器的存档配额取决于所用设备和浏览器。

## 未成年继承人等待

```sh
NPC_SUCCESSION=1 node_modules/.bin/vite-node scripts/npc-simulation.ts
```

使用大型动态随机世界、种子 42、混乱度 50。从 v0.11.0 起，脚本预置家庭后邀请配偶同行，通过实际交谈指令逐日推进至怀孕，到达预产时刻后为新生儿逐一取名，再退休并选择首位子女继承。只计最后一次 `dispatch` 执行 `SUCCEED` 的时间。等待期间每个午夜仍结算战争和居民行动，委托公告在等待结束后统一刷新。

原 P4.2.1 基准测试单独运行一次，跨越 6,480 天（18 年）耗时 10.418 秒，进程 CPU 时间 11.525 秒。继承时仍有 18 人在途。脚本另行验证已切换到指定子女、代数与战争日期正确、新委托出现、3,066,690 字节的存档可以载入，并且读档前后继续推进 7 天的结果一致。存读档和继续推进不计入继承耗时。长跨度继承仍为同步操作，实际设备上可能出现等待。

v0.11.0 与回归测试并行运行时，等待同样的 6,480 天耗时 43.794 秒，进程 CPU 时间为 36.272 秒。继承时有 19 人在途中，3,249,494 字节的存档通过读档与后续七天的一致性检查。两次测量的机器负载和世界模拟内容有差异，耗时仅供参考。

## 检查范围

- 每逢路段到期或午夜，检查角色 ID、位置、生死、队伍状态、路段连通性和耗时。位置只能在对应路段到期时移至下一节点。受阻时允许停留或改道。路段终点必须在未来到期，单程少于一年，改道不超过三次。
- 逐人读取滚动记录，核对出发总数等于完成、取消和期末在途三项之和。逐日检查名单去重、情报数量以及人物和获取时间引用。每年检查开局的付费记录没有自行刷新，如有同城目击的死亡记录则另行核对。
- 每日检查旅店、酒馆、商铺、广场和情报所的设施状态、商铺药水库存、战争日期和居民分布。要求各镇有人留守，公告板连续空缺时间少于一年，且每年都有新委托生成。
- 每年执行真实存读档并比较全部序列化状态。在第 5 年和第 10 年将存前副本与读档副本分别推进 7 天，再比较全部持久化状态。复核使用副本，不计入主线统计。
