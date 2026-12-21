<a name="en"></a>

# P4.1 Warfare and territorial conflict

**English** · [简体中文](#zh-cn)

Wars advance with the in-game calendar. You can wait at an inn, travel, train, or let the next generation carry on the adventure. No time passes in the simulation while the game is closed.

## Try it in the game

Open `dist/Odyssey.html`, create a character, and leave **Enable world simulation** (启用世界模拟) checked. In **World Affairs** (世界时局), select **Wars** (战争) or open the latest war report under **Regional notices** (各地公告). In the classic world, the Kingdom of Ironridge (铁脊王国) and the Red Mesa Water League (赤台水盟) start at war. No road directly connects their towns, so they can make peace without a siege. Since P4.1.1, a random world's starting diplomatic relations depend on the seed and [initial world chaos](initial-chaos.md).

Start at the inn and wait for the intervals shown below. Each column gives the additional days to wait after the previous step. Providing relief, intervening in world events, or choosing a different seed can change how the war unfolds.

| Map and seed | First wait | Second wait | Final wait |
| --- | --- | --- | --- |
| Classic world `42` | 24 days. The Duchy of White Oak (白橡公领) has besieged Red Cedar Town (赤杉镇). Siege progress is 40%. | 6 days. Red Cedar Town falls to the duchy and peace talks begin. | 3 days. The two sides sign a 40-day truce. |
| Small random world `1`, chaos `50` | 25 days. Cedar Trail (杉痕道镇) is under siege. | 9 days. The town changes hands and peace talks begin. | 3 days. The truce takes effect. |
| Small random world `9` saved in v0.5.1 | 16 days. Far Sail Road (远帆道镇) is under siege. | 6 days. The town changes hands and peace talks begin. | 3 days. The truce takes effect. |

Select the town name on a siege card to see who controls the town, how far the siege has progressed, and how to get there. You can save during a siege, reload, and follow the same war. **Military readiness** (军备状况) under **Countries and cultures** (国家与文化) shows all five military indicators even for countries at peace.

## Daily simulation

`advanceTime()` processes each midnight in sequence. `advanceWorldSimulation()` calls `advanceWarfare()` before applying local pressures, expiring events, and generating new events. The regular update cycle then handles shop stock, quests, residents, and law enforcement. Each day is processed once, even if you split it across several actions.

The game uses `streamSeed(seed, 'warfare')` with the classic starting seed or the random world's `worldSeed`. It derives separate random streams by day and war ID, with a dedicated daily stream for declarations of war. Loading a save resumes from the stored seed and `lastDay`. Warfare leaves the random streams for adventures and P3 events untouched. Player choices can still affect the outcome through shared inputs such as diplomacy and town conditions.

| Stage | Rules |
| --- | --- |
| Declaration | Each day at most one pair of neutral or hostile neighbors with a valid attack route can go to war. The base chances are 16% for hostile neighbors and 3.5% for neutral neighbors, multiplied by `1 - attitude / 100`. Both countries need at least 40 each in military strength, manpower, and supplies, with war exhaustion at or below 30. New declarations are limited to two simultaneous wars worldwide and one per country. |
| Mobilization | The armies muster for 4 days. Each day mobilization rises by 20 points, military strength, manpower, and supplies fall, and war exhaustion builds. |
| Active warfare | Either side can launch a siege. Each war can have only one siege target at a time. The towns must be directly connected on the map, including by ferry in random worlds. Neither capital can fall. |
| Siege | Progress depends on both armies' strength, mobilization, manpower, supplies, and exhaustion, the town garrison, and a daily random roll. A siege can advance by up to 30 points per day. It ends if supplies run short, the staging town falls, or the target changes hands. The attackers also withdraw after 12 days if they have failed to take the town. |
| Capture | At 100 progress, the game rechecks ownership, road access, capital protection, and the number of towns remaining before calling `changeTownOwner()`. At most one town can change hands per war. The transfer updates the town's owner and both countries' lists of towns. |
| Peace talks | After 9 days of war, talks begin if the capture limit has been reached, either side has at least 75 war exhaustion, or a peace roll succeeds while no siege is underway. Talks must begin by day 32. Both sides lift any siege and halt attacks, although they remain formally at war. |
| Truce | After 3 days of talks, the two sides sign a truce and keep their current territory. Neither side can restart the war for 40 days. Relations then return to neutral and the usual declaration checks resume. |

`setDiplomacy()` updates relations in both directions. A war record must exist before relations can change to war, and peace talks must conclude before that status can end. The P3 **Border truce** (边境停战) event applies only to hostile relations. Local events cannot override an active war or truce. Wars from earlier saves still progress through mobilization, resource consumption, and peace talks even if the participants share no border.

## Effects on the world

- Roads crossing the border between warring countries gain 9 percentage points of risk. Roads leading to a besieged town gain 16 percentage points. Where both apply, the larger increase wins. Total road risk remains capped at 88%. Travelers arriving from enemy territory cannot enter a besieged town, though citizens returning to their own country may pass. Both route planning and border checks use current territorial control. A change en route can force travelers to turn back.
- Prices and restocking depend on mobilization, active warfare, whether the town is a staging point or under siege, and peace talks. Each town applies only the strongest war effect. During a siege, prices use a multiplier of 1.35 and restocking uses 0.55. After local events, the total multipliers are capped at 0.7–1.75 for prices and 0.3–1.6 for restocking. Each day the game recalculates supplies from the original stock levels and brings each item due for restocking up to at least 1 unit. The black market retains its usual rules.
- Sieges raise unrest and weaken security. War pressure stops reducing security at 30 and stops raising unrest at 65. Local events and crime still affect both independently. In peacetime or during peace talks, a town with no local event and prosperity below 35 regains 0.5 prosperity per day, up to 35.
- A transfer of control preserves the town ID, residents, houses, personal property, relationships, quests, and handoff targets. The current jurisdiction governs new transactions and border crossings. Existing cases stay with the original jurisdiction. Existing travel risks and quest deadlines remain in effect.
- All five military indicators are integers from 0 to 100. During war, military strength, manpower, and supplies have a floor of 12 and update once per country per day. Outside war, armies gradually demobilize. Recovery of strength, supplies, and other resources depends on the size of the country's holdings and its garrisons. Military spending uses abstract resources, so it cannot steadily drain the treasury or the player's purse.

## Configuration, saves, and verification

- [Warfare parameters](../src/content/warfare.json) control phase lengths, declaration thresholds, force recovery, combat, and history limits. [Warfare effects](../src/content/warfare-effects.json) govern trade routes, markets, and pressure on towns. Review legacy save migration whenever you change durations or numeric limits that the save validator enforces.
- The game uses save format 5 and content version `1.4.0`. When reading a v0.4.1 save in format 4 with content version `1.3.0`, it first validates the original world, then registers wars and truces from the saved diplomatic relations. Earlier saves lack war start dates, remaining truce durations, and the identity of the aggressor. The game uses the in-game day at load time as the starting point and sorts the two participants by country ID for display. It skips any retroactive simulation of past fighting. Worlds with simulation disabled have no military state. P0–P2 saves follow their respective migration paths.
- Succession preserves wars, truce periods, and borders. The simulation continues day by day while an underage heir grows up. Loading a save or attempting an invalid import leaves the existing slot intact. The game rejects new-format saves that lack required warfare data. Keep a separate JSON backup that your earlier version can read.
- `state.warfare` retains all active wars and the last 12 concluded wars. Reports stay with their wars. Regional notices show up to 24 recent reports, and the Wars page shows up to 12. Daily war reports stay out of the character's life story. The validator checks the sequence of reports for mobilization, sieges, captures, negotiations, and truces. It also verifies borders, participating countries, dates, reciprocal diplomatic relations, and numeric bounds.
- Run `npm ci`, `npm test`, and `npm run build` in the project directory. To run just the warfare-related tests, use `npm test -- tests/warfare*.test.ts tests/world-events.test.ts`. After building, you can repeat the two new-game walkthroughs above offline.

Countries make their own decisions in this release. Players can influence events through existing local actions. Real-time army units, tactical siege battles, multinational alliances, country elimination, and endgame crises are outside its scope.

---

<a name="zh-cn"></a>

# P4.1 战争与领土冲突

[English](#en) · **简体中文**

战争随游戏日历推进。玩家可以在旅店等待、旅行、训练或交给下一代继续冒险。离开游戏不会按现实时间结算战争。

## 试玩路线

打开 `dist/Odyssey.html`，新建角色，保留「启用世界模拟」。在「世界时局」点「战争」，或从「各地公告」的最新战报进入。经典世界中，开局铁脊王国与赤台水盟已交战。两国没有直接相连的城镇，因此这场战争可以不发生攻城就议和。P4.1.1 起，随机世界按[世界初始混乱度](initial-chaos.md#zh-cn)和种子决定开局外交。

下表按新开局连续在旅店等待计算，每一列是相对上一步增加的天数。主动赈济、改变世界事件或选择其他种子可能改变后续战况。

| 地图与种子 | 先等待 | 再等待 | 最后等待 |
| --- | --- | --- | --- |
| 经典世界 `42` | 24 天，白橡公领围攻赤杉镇，进度 40% | 6 天，赤杉镇归白橡公领，开始议和 | 3 天，签订 40 天停战协定 |
| 小型随机世界 `1`，混乱度 `50` | 25 天，杉痕道镇被围 | 9 天，城镇易主并议和 | 3 天，双方停战 |
| v0.5.1 的小型随机世界旧档 `9` | 16 天，远帆道镇被围 | 6 天，城镇易主并议和 | 3 天，双方停战 |

点围城卡片上的城名查看当地辖区、围城进度和路线。可在围城期间存档、重新载入，继续观察同一场战争。「国家与文化」中的「军备状况」也显示未参战国家的五项军情。

## 每日结算

`advanceTime()` 依次处理每个午夜。`advanceWorldSimulation()` 先调用 `advanceWarfare()`，再处理地方压力、到期事件和新事件。随后原有流程刷新商铺库存、委托、居民和司法状态。一天分成多次行动也只结算一次。

战争种子由经典开局种子或随机世界的 `worldSeed` 通过 `streamSeed(seed, 'warfare')` 产生。每天再按日期和战争 ID 分流，宣战使用独立的每日子流。读档时用持久化的种子与 `lastDay` 接续。战争不消耗冒险或 P3 事件的随机数。外交、城镇状态等共同输入仍会让不同操作产生不同结果。

| 阶段 | 规则 |
| --- | --- |
| 宣战 | 每天最多选择一组有进攻路线的中立或敌对邻国。敌对与中立的基础概率分别为 16% 与 3.5%，再乘以 `1 - 态度 / 100`。双方军力、兵源、补给至少 40，厌战度至多 30。新战争最多同时两场，每国只参与一场。 |
| 动员 | 开战后集结 4 天。每天增加 20 点动员度，扣减军力、兵源和补给，累积厌战度。 |
| 交战 | 双方都能发起攻城，每场战争同时只有一个围城目标。只接受地图上的直接城镇连接，含随机世界渡船。双方的首都均不可被攻占。 |
| 围城 | 攻守军力、动员度、兵源、补给、厌战度、城镇驻军与当日抽样共同决定进度。每日最多推进 30 点。补给不足、出发地失守或目标归属变化会解围。12 天仍未攻克也会撤兵。 |
| 易主 | 进度达到 100 时，复核归属、道路、首都和剩余城镇数后调用 `changeTownOwner()`。每战最多易主一座城。领土变更同时更新旧国、新国的辖镇列表和城镇所有者。 |
| 议和 | 开战满 9 天后，达到占领上限、任一方厌战度达到 75，或无围城时通过议和抽样，都会启动谈判。最迟开战后第 32 天进入谈判。双方撤围并停止进攻，外交仍维持战争状态。 |
| 停战 | 谈判 3 天后签约，保留当前领土。40 天内任何一方都不能重启战争，期满恢复中立，之后重新检查宣战条件。 |

`setDiplomacy()` 统一写入双向关系。战争记录成立后才能写入战争，完成议和后才能退出战争。P3 的「边境停战」只面向敌对关系。交战和有效停战期间，地方事件不能绕过这些约束。没有共同边境的旧战争仍会动员、消耗资源和议和。

## 世界中的影响

- 敌对交战双方边界的道路风险增加 9 个百分点，通往被围城镇的道路增加 16 个百分点，二者取较高值。道路总风险沿用 88% 上限。来自交战对方的旅客不能进入被围城镇，本国公民返籍仍可通行。路线规划和实际过境都检查当前辖区，旅途中形势改变可能导致折返。
- 物价和补货系数按动员、交战、出发地、围城及议和阶段计算。同一城镇仅采用最强的一项战争影响。围城的价格系数为 1.35，补货系数为 0.55。叠加地方事件后总系数分别限制在 0.7–1.75 和 0.3–1.6。每天从原始货源重新计算，每种应补货品至少补到 1 件。黑市维持原规则。
- 围城提高混乱并损害治安。战争自身的额外压力在治安 30、混乱 65 处分别停止。地方事件和犯罪仍会独立影响这些数值。没有当地事件且处于和平或议和时，繁荣度低于 35 的城镇每日恢复 0.5，至多恢复到 35。
- 易主保留城镇 ID、居民、房屋、个人资产、关系、委托与交接目标。新交易和过境按当前辖区计算，既有案件仍归原司法辖区。原有旅行风险和委托截止日期继续生效。
- 军情各项为 0–100 的整数。战时军力、兵源和补给保留 12 点下限，按国家每天结算一次。非交战期逐渐复员，军力与补给等按辖镇规模和驻军恢复。军费由抽象资源表示，不会持续扣空国库或玩家钱包。

## 配置、存档和验证

- [战争参数](../src/content/warfare.json) 控制阶段时长、宣战门槛、兵力恢复、战斗和历史上限。[战争影响](../src/content/warfare-effects.json) 控制商路、市场和城镇压力。更改约束存档的时长或数值范围时，需要同步检查旧档迁移。
- 存档格式 5，内容版本 `1.4.0`。读取 v0.4.1 的格式 4、内容版本 `1.3.0` 时，先校验原始世界，再按存档内实际外交登记战争与停战。旧档没有开战日、停战剩余期和宣战方，因而以读取的游戏日为起点，按国家 ID 排序确定双方显示顺序。不会补演过去的战争。关闭模拟的世界不建立军情。P0–P2 继续走各自迁移流程。
- 继承时保留战争、停战期和疆界。未成年继承人等待成年期间照常逐日推进。读档或无效导入不会覆盖原槽位，新格式存档缺失战争数据时会拒绝载入。建议另存旧版本可用的 JSON。
- 所有活跃战争与最近 12 场已结束战争保留在 `state.warfare`。战报随所属战争归档，世界公告最多展示最近 24 条，战争页最多展示 12 条。战争日报不会追加到人物生平。校验器按战报顺序检查动员、围城、易主、议和及停战，并核对边界、参与国、日期、双向外交和数值范围。
- 在项目目录执行 `npm ci`、`npm test` 和 `npm run build`。只跑战争相关测试可执行 `npm test -- tests/warfare*.test.ts tests/world-events.test.ts`。构建后可在断网环境复测上面的两条试玩路线。

本阶段的决策由国家自动执行，玩家可通过已有的地方行动影响局势。未加入实时军队单位、战术攻城战、多国同盟、国家灭亡或终局危机。
