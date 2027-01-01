<a name="en"></a>

# Odyssey — An Adventurer’s Life

**English** · [简体中文](#zh-cn)

Odyssey is an original, single-player sandbox RPG set on the continent of Ailsran. Take on quests, explore dungeons, settle down in a town, or pass the adventure to the next generation in the same world. Countries declare war, besiege towns, and negotiate peace on their own. Residents leave home to trade, visit family and friends, look for work, or escape a war.

[Play online](https://endless-odyssey-playtest.saltysheep9.chatgpt.site) · [Game design document v1.1](docs/game-design.md) · [Information Agency walkthrough](docs/information-agency.md)

The game interface is in Simplified Chinese. The English guides include the labels you’ll see on screen. This README covers the playable release. The design document also covers planned features.

## Playing offline and building from source

If you have the standalone build, open `dist/Odyssey.html` in Chrome or Chromium. The file contains the scripts, styles, maps, and illustrations you need to play offline.

To build from source, use Node.js 18 or later. The dependency versions are pinned in `package-lock.json`.

```sh
npm ci
npm run dev
npm test
npm run audit:residents
npm run audit:traits
npm run audit:markets
npm run audit:builds
npm run audit:skills
npm run build
npm run preview
```

The development and preview servers both use port 3000. Stop the development server before starting the preview. The build produces `dist/index.html`, the web assets, and the standalone offline file.

## P4.3.2 Character creation and progression (v0.12.0)

- [Build your first adventurer](docs/character-creation.md). Start with 15 creation points, raise attributes and pick up to five positive or mixed traits. Up to three negative traits can refund at most ten points. Quick start uses the original origin with no extra traits. See [nine examples and 1,000 random builds](docs/character-builds.md).
- [Personal potential](docs/character-progression.md) is the spendable reward for combat, completed quests and disarmed traps. Loading a v0.11.0 save keeps each character's remaining balance and learned skills. Retired founders keep their traits. Descendants continue with their own development.
- [All 59 courses](docs/skill-learning.md) require the learner's own gold and potential. Native and universal courses take five days. Cross-class study takes ten days and doubles potential before talent discounts. Tuition stays the same. The confirmation warns about approaching quest deadlines.

## P4.3.1 Character traits (v0.11.0)

- Inspect **36 [traits](docs/character-traits.md)** in the tavern, party or family panel. Try Classic World, Warrior, seed 7 and inspect 托温. His attack is 58 with 天生神力.
- Actions can trigger [15 personal events](docs/trait-events.md). Training, stealth, [combat](docs/combat-traits.md), [travel and prices](docs/travel-trade-traits.md) use the acting character's own modifiers.
- Established characters keep their possessions and stats. Missing traits start empty. New residents and children receive individual traits. See the [14,350-resident generation and performance audit](docs/trait-generation.md).

## Family life and roadside encounters (v0.11.0)

- [Raise children](docs/family.md). Talk to your spouse, name each newborn and choose a growth direction. You can change it at home once after each birthday until adulthood.
- Invite a retired protagonist at the tavern. Companions retain their training, and all four attributes decline gradually from age 45. The party screen folds departed companions into a single row. Conversation varies with personality and circumstances.
- [Search by full name](docs/information-agency.md#search-by-name) at an Information Agency, or select your predecessor's companions from the list. [Roadside merchants](docs/merchant-encounters.md#robbery-and-theft) now support robbery and theft.

## P4.2.5 Trading and settlement markets (v0.10.0)

- **Trade in person.** Choose Trade (交易) on a resident's card in the square, tavern or a peaceful road encounter. Select a party member, quantity and direction. Both people keep the resulting gold and goods. [Try three trades](docs/npc-trade.md).
- **Meet a roadside merchant.** With Classic World, Warrior, simulation enabled and seed `50`, head straight to White Oak (白橡镇). An apothecary stops you halfway there. Try `74` for a clearance sale or `21` for a premium grain request. [All eight merchant types](docs/merchant-encounters.md).
- **Find a profitable route.** Buy a timestamped Commodity Market Report (商品市场行情) for 10 G at the Information Agency. Compare tax-inclusive quotes, stock and supply, then locate a town on the map. With seed `42`, try carrying five river flax from 溪桥村 to 柳灯村. [Trade routes and pricing](docs/commodity-economy.md) · [Ten-year simulations](docs/economic-simulation.md).
- **Watch markets recover.** Dynamic markets update once per day. Wars, sieges, harvests and trade access change supply without requiring a particular merchant to arrive. Existing v0.9.0 inventories and journeys carry over. With world simulation off, shop refills keep the previous behavior.

## P4.2.4 Road encounters and rescues (v0.9.0)

- **Meet a traveler.** Start a Classic World with simulation enabled, choose Warrior and enter seed `41`. Head straight from Creekbridge Village (溪桥村) to White Oak (白橡镇). After 36 hours, meet Luo Lan (洛岚). You can inspect his abilities, talk, give him an item, recruit him or take a hostile action. A road recruit keeps their own belongings and pays travel expenses from the time they join.
- **Intervene in an attack.** Start again with seed `29`. Wait eight days at the village inn before taking the same road. Assist the traveler in battle, watch the outcome, or leave. Other travelers can face delays, injury and robbery even while you are elsewhere.
- **Follow a lead.** On the map, select an endpoint of a reported road. Recent intelligence improves your chance of noticing a traveler if you cross paths. Reports retain their original dates and positions.
- **Resume an old journey.** v0.8.0 saves keep resident identities and routes. Save at safe stops after resolving the encounter. Turning world simulation off keeps personal meetings on the weekly schedule and disables background incidents.

[Road encounter guide, timing and jurisdiction](docs/road-encounters.md) · [Information Agency](docs/information-agency.md)

## World and character progression

- **Explore the map.** The Classic World spans the Central River Valley, Northern Frontier, Western Woodlands, Eastern Coast, and Southern Wastes. It starts with 24 towns, 18 dungeons, 56 floors, 69 roads, and 132 named residents. Wide screens show the continent by default. Narrow screens open on your current region. Switch views at any time, zoom in and drag with a finger or mouse, or select a location to see its danger level, travel time, costs, and encounter risk.
- **Find work.** Recruit companions at a tavern (酒馆) and take on deliveries, procurement, hunts, treasure searches, escorts, missing-person cases, debt collection, arrests, rescues, and abstract black market jobs. After completing an objective, return to the town that issued the quest to report back. Shop prices vary with region, date, stock, and reputation.
- **Train.** Standard training takes five days per session and raises an individual stat up to 40. Once it reaches 40, towns with specialist training can raise it to 80 in ten-day sessions. Training halls also teach physical skills. Temples offer spells and lifespan readings. Each party member can learn separately.
- **Escort a guest.** Escort clients join you when you accept the quest. Win the escort battle at the destination before handing them over. A rescued character joins at the start of the rescue battle. Lead them out of the dungeon and back to the town that issued the quest. Select **Hand over** (交接) in town or in the Quest Log to let the guest leave, then report to the issuing tavern for payment. You can visit other towns, stay overnight, or reload before the handoff. Temporary guests have their own HP and battle commands. If a guest dies, the quest fails. Older saves with completed objectives can proceed directly to reporting.
- **Make an arrest.** Targets fight with their own stats, equipment, and skills. Defeating a target captures them alive and transfers their gold and equipment to the party. If your bags are full, return to the arrest location and claim the remaining equipment through the Quest Log.
- **Explore a dungeon.** Move with the arrow keys, WASD, or the touch controls. Use E, Space, or **Interact** (互动) for mechanisms and stairs. Choose **Observe** (观察) to read a description of what you can see. The field log records the results of interactions. Near a trap, the most capable party member can attempt to disarm it. Agility, intelligence, and the **Trap Disarm** skill (机关拆解) taught at training halls affect the chance of success. The character earns personal potential on success. Failure triggers the trap.
- **Explore the lower floors.** Moss Stone Cave (苔石洞), Ringing Iron Mine (鸣铁旧矿), and Starfall Pit (星陨深坑) have 4, 5, and 6 floors respectively. Deeper floors bring stronger groups. Even familiar enemies have higher stats and yield greater rewards. Existing saves retain boss and quest locations on earlier floors. Ordinary supply chests refill 14 days after opening.

## Individual residents and recruitment (v0.8.0)

Residents can share a profession and still differ in strengths, techniques, spells, stealth, trap training, equipment and savings. A trained fighter may carry little gold. A shopkeeper may keep an heirloom in a backpack. The protagonist starts with the selected origin plus any custom allocation.

- Try Classic World seed `7`. Open **Tavern → Travelers and companions → View attributes and hiring conditions** (酒馆 → 旅人和同伴 → 查看属性与招募条件). Aran has 13 agility, level 2 stealth and a 46 G fee. With seed `42` she costs 25 G.
- Fees reflect current abilities and belongings. At affinity 10 the invitation is free. Companions retain ownership of their money, equipment and bags. Dismissing and rehiring someone never refills their bag.
- The **Information Agency** distinguishes worn items from carried goods. Only backpack items are eligible for theft. A purchased report stays dated until you query again.
- The changes apply to new worlds and replacement residents. Save format 5 stays unchanged. Existing residents retain their current stats, abilities, gold, inventory and worn gear. Their next hiring quote uses those values.
- [Generation rules and audit of 14,350 residents](docs/resident-generation.md) · [Recruitment and stealth walkthrough](docs/npc-interactions.md)

## P4.2.2 NPC interactions, crime and bounties (v0.7.1)

- Visit the **Square** (广场) or **Tavern → Travelers and companions** (酒馆 → 旅人和同伴). Inspect a recruit for free. The cards also offer assault, assassination and theft. Check the executor, success chance and risks before committing. Learn stealth (潜行) at a training hall.
- Red names marked **Wanted** (通缉) carry a bounty. In a new Classic World, look for Bren (布伦) in Creekbridge Village. Defeating him in a lethal fight earns a 150 G claim at the village tavern even without a quest. Use **Attempt capture** (尝试拘捕) for a live arrest.
- Assaulting an ordinary resident in town brings 2–5 guards into the same battle, with larger patrols more likely in safer towns, and immediately incurs a 1,000 G town fine. Pay from **Current location** (当前地点) or at the gate. A partial payment leaves active enforcement in place.
- The Information Agency’s **Item holders** (物品持有人) search costs 10 G and marks the reported town or road on the map. In shops, **Buy and equip** (购买并装备) uses the selected buyer’s personal gold and backpack.
- Save format 5 remains compatible with v0.6.0. Existing residents keep their belongings and ongoing trips. The heir keeps outstanding bounty claims and starts free of the previous protagonist’s personal fines.
- [Interaction walkthrough and stealth rules](docs/npc-interactions.md) · [Crime and bounties](docs/crime-and-bounties.md) · [Item holder reports](docs/information-agency.md)

## P4.2.1 Autonomous NPC travel and the Information Agency (v0.6.0)

- With world simulation enabled, residents choose destinations based on health, wealth, family, occupation, personality, and current conditions. They follow roads one segment at a time. Border closures, wars, and changing road conditions can force a detour. Turning off the simulation preserves the original schedules and access to the agency.
- Visit the **Information Agency** (情报所) in Creekbridge Village (溪桥村) in the Classic World or at the starting settlement of a new Random World. First meet someone in the square (广场), or accept a quest with a named contact or recipient. Choose **Known characters** (已认识的角色) or **Quest-related characters** (任务相关角色), select a person, and press **Query whereabouts** (查询行踪). Each successful query costs the protagonist 10 G.
- Open **Quest Log → Character Records** (委托日志 → 人物档案) to see the last report and its date. **Locate on map** (地图定位) marks the town or road segment in that report. Reports can go out of date. Meet the character again or buy a new report to refresh one.
- Residents traveling in v0.5.2 saves continue from their current road segment. Succession preserves the world and ongoing journeys. The new protagonist starts with knowledge of their own family.
- [Travel rules and configuration](docs/npc-travel.md) · [Information Agency and Character Records](docs/information-agency.md) · [Six ten-year simulations and benchmarks](docs/npc-simulation.md)

## P4.1.1 Initial world chaos (v0.5.2)

- When starting a journey, choose **Random World** (随机世界) and leave **Enable world simulation** (启用世界模拟) checked. Set **Initial world chaos** (世界初始混乱度) to an integer from 0 to 100. The default is 50. The slider explains each range. World Affairs and the save list retain the initial value.
- Try a small world with seed `42` at both `0` and `100`. The map, residents, and first letter delivery are identical. At the first setting all countries are friendly. At the second, two wars are underway. Check **World Affairs → Wars** (世界时局 → 战争), then compare local security, shop stock, and ambush risk on ordinary trade routes.
- Chaos sets the starting conditions. Diplomacy, warfare, security, and markets then respond to time and actions. The first outbound letter delivery is safe at departure. The Classic World keeps its original setup. Disabling simulation disables the slider. Loading a save preserves existing conditions, and succession carries progress forward.
- See the [seven chaos ranges and generation rules](docs/initial-chaos.md).

## P4.1 Warfare and territory

- Enable world simulation during character creation. Open **World Affairs → Wars** to compare military strength, manpower, supplies, mobilization, and war exhaustion. Check siege progress, truce dates, and recent reports. Select a place name in a report to see its jurisdiction and route on the map.
- Sieges affect road danger, border restrictions, local security, prices, and restocking. An attacker must control a town with a direct road to the enemy target. Capitals are protected. At most one town changes hands per war. A peace agreement begins a 40-day truce.
- To see a siege, start a Classic World with seed `42`. Wait 24 days at the inn in Creekbridge Village. The Duchy of White Oak (白橡公领) will be besieging Red Cedar Town (赤杉镇). Wait another 6 days for the town to change hands and talks to begin, then 3 more days for the truce. You can watch the entire war without accepting a quest.
- See the [warfare guide](docs/warfare.md) for the rules, configuration, save format, and verification steps.

## P3 World simulation

- Choose the classic map or generate a small, standard, or large world from a seed. These sizes contain 12–16, 24–36, and 48–64 towns respectively, with roughly seven dungeons for every ten towns. The same size and seed reproduce the map. Each generation attempt validates roads, dungeons, and a safe starting route. If all 20 attempts fail, the game explains why and opens the classic map.
- World simulation is enabled by default on both map types. Turn it off during character creation to keep the chosen map, regional law enforcement, and the original life systems while disabling countries, organizations, changing town conditions, world events, and warfare.
- Random world saves store the terrain, towns, roads, resident templates, dungeons, and baseline market data. Loading restores that snapshot. The starting tavern offers a low-risk delivery to a nearby town. Stories tied to fixed people and locations, including the mentor storyline, appear only on the classic map.
- Countries have territory, capitals, laws, tariffs, treasuries, and diplomatic relations. Each jurisdiction tracks its own wanted level. Culture and citizenship are independent, and organizations can operate across borders. Moral alignment is separate from order and chaos. Join an organization to take on exclusive work, earn reputation and rank, and learn special abilities.
- Each day, towns update their security, unrest, prosperity, garrison, and supplies. **World Affairs** (世界时局) lists regional notices, wars, countries and cultures, and organizations. Twelve kinds of world events can occur far away and affect roads, diplomacy, markets, and quests. Donate gold or food, patrol, encourage a protest, or let residents respond on their own.
- Each of the four organizations teaches one exclusive ability, for a total of two physical skills and two spells. Join at its headquarters, take on assignments, and meet the training requirements.

## Companions, property, and training

- The protagonist and each regular companion have a personal purse and a 60-item bag. Equipping, unequipping, and using consumables affect that character’s inventory. Quest items are stored separately.
- In shops and black markets, use **Trading party member** (交易队员) to choose the protagonist or a regular companion who can act. Buyers pay from their own purse and receive their purchases. Sellers see only their own eligible items and keep the proceeds. The selection persists when switching between buying and selling. Every completed trade triggers an autosave. Shop prices reflect local warfare, and a change of control brings the new jurisdiction’s sales tax.
- Eligible regular party members split gold from combat, quests, and dungeon chests. They also share travel costs. Party order settles leftover whole coins. For each piece of equipment, members roll 1–100. The highest roller with room wins, with ties decided by party order. The combat log shows the winner and winning roll.
- Select a companion in **Party** (冒险队伍) to give gold, items, or equipment, or ask them to transfer property voluntarily. The first gift to each companion each day raises affinity. You can make one request per companion per day. The chance of agreement depends on your relationship, their personality, and the value of the property.
- After a regular companion dies, you can recover their estate at the place of death. The first transfer costs 5 points of moral alignment and 4 affinity with good-aligned companions. Carry the body to town for burial or bury it on the spot. Burial in the wilderness or a dungeon costs 3 alignment and 2 affinity with good-aligned companions.
- When the protagonist trains a stat, companions with enough gold and potential train at the same time according to their individual preferences. Each pays their own fee and spends their own potential. Set preferences in the party screen or training hall. Members who cannot afford a session skip it.
- The protagonist can also use auto-battle. Configure it before combat or toggle individual characters under **Automatic actions** (自动行动) during a battle.

## P2 Combat

- The game includes 70 pieces of equipment for seven slots covering the main hand, off hand, head, body, hands, feet, and accessories. Two-handed weapons occupy the off hand as well. Shields can block. Gear has stat requirements, quality, and resistances. The 45 other items include supplies, combat scrolls, materials, trade goods, keys, and quest items. Each relic has its own identity and acquisition location.
- The 30 spells and 25 physical skills share the Active Time Battle (ATB) and effect systems. Abilities have targets, costs, and cooldowns. Physical skills consume stamina. Basic attacks restore 5 points and rest refills it. Poison, freezing, shields, and other effects resolve as characters act. Each side can have one temporary summon in battle.
- The 50 enemy templates and 3 dedicated summon templates cover different regions and dungeon floors. Danger and local ecology determine encounters. Enemies choose actions based on behavior and remaining resources. Some flee or surrender, and bosses can change phases mid-battle. The enemies you defeat determine loot and potential.
- Content data controls equipment stats, stock, learning requirements, damage parameters, encounter budgets, and drops. Weight is for display. Bags use item-count limits, and durability is off by default. See [content packs](docs/content-packs.md) to add content.

Shops stock different goods by town. Some equipment, keys, and materials drop in road or dungeon battles. If your bags are full, guaranteed boss loot remains where the boss fell. You can save and return for it later.

Temples in White Oak Town, Ironridge City (铁岭城), Red Cedar Town, and Tidegate City (潮门城) each teach a local selection of spells. Expand **Courses in other towns** (其他城镇的课程) to see lessons and locate them on the map. Start with Firebolt (炽弹) in White Oak, learn Poison Pod (毒荚) or Summon Forest Wolf (唤林狼) in Red Cedar, or visit Tidegate for Chain Lightning (连电) and Bone Bell (骨钟).

## Family and succession

After buying a home, you can live with a consenting adult partner once you meet the relationship requirements. After 1–10 conversations, pregnancy lasts ten months. One or two children are born. Children appear in their hometown when they reach adulthood. Vacant resident roles are filled at the start of the year.

When a life ends, choose an heir on the family screen. If the heir is underage, you can confirm a time advance to adulthood. The next generation keeps the world date, history, houses, and stored possessions. The heir keeps their own stats, training and belongings and receives half of the previous protagonist’s gold. A retired protagonist retains all carried and equipped items and the remaining gold. Read earlier biographies in the family chronicle.

## Save compatibility

The save menu in the upper-right corner offers three manual slots, one autosave, and JSON import and export. New saves use IndexedDB when available and fall back to localStorage. Slots that have yet to migrate still read their original localStorage data.

Saves from P0 through P3 can migrate to format 5. Dynamic worlds from v0.4.1 retain their maps and diplomacy. Existing wars and truces are registered on the day the save loads. Earlier static worlds and saves with simulation disabled keep those settings. Loading an older save leaves the original manual slot intact. Failed imports preserve existing slots. Legacy weapons, armor, and accessories move to their corresponding main-hand, body, and accessory slots. The protagonist receives the old shared bag. Companions keep their own gold and equipped gear.

New games use expanded combat by default. P0 and P1 saves gain the expanded map and family features while retaining classic combat. After loading, select **Enable expanded combat** (启用扩展战斗) from the current location, world map, or settings to add the P2 encounters, items, spells, and physical skills to the current journey. The save list shows each slot’s combat mode. The page footer shows the game version.

The online and offline versions use separate browser storage. Transfer a save between them by exporting and importing JSON. From v0.7.1, arriving at an intermediate town triggers an autosave. You can save manually, visit the tavern and interact with residents while keeping your destination. Loading restores the remaining route and its encounters. Choose **Continue travel** (继续旅行) to leave or **End route here** (在此结束路线) to stay. Finish road encounters, combat and guard interceptions before saving. Use v0.7.1 or later to load saves made at a stopover.

## Verification

`npm test` covers quests, combat, the economy, training, relationships, saves, map generation, jurisdictions, daily events, warfare, territorial changes, truce protection, war save validation, and inheritance. It also checks autonomous travel, resident replacement, intelligence purchases, report persistence, stealth, assault outcomes, bounty receipts, gate interceptions, and equipment purchases.

---

<a name="zh-cn"></a>

# 无尽旅途：冒险者的一生

[English](#en) · **简体中文**

艾尔岚大陆的原创离线单机沙盒 RPG。玩家可接委托、探索迷宫、在城镇安家，或让下一代接续同一世界。国家会自主宣战、围城、议和。居民也会出门经商、拜访亲友、寻找工作或避开战火。

[在线试玩](https://endless-odyssey-playtest.saltysheep9.chatgpt.site) · [游戏设计文档 v1.1](docs/game-design.md#zh-cn) · [情报所试玩指南](docs/information-agency.md#zh-cn)

游戏界面使用简体中文，英文指南在操作步骤中附有中文按钮名称。本页介绍已实装的玩法，设计文档还包含后续规划。

## 试玩与构建

在 Chrome 或 Chromium 打开 `dist/Odyssey.html` 即可离线试玩。单个文件包含脚本、样式、地图和插画。

使用 Node.js 18 或更高版本构建。依赖锁定在 `package-lock.json`。

```sh
npm ci
npm run dev
npm test
npm run audit:residents
npm run audit:traits
npm run audit:markets
npm run audit:builds
npm run audit:skills
npm run build
npm run preview
```

开发与预览使用 3000 端口。启动预览前，请先停止开发服务器。构建输出 `dist/index.html`、网页资源和离线单文件版。

## P4.3.2 角色创建与成长（v0.12.0）

- [构筑初代冒险者](docs/character-creation.md#zh-cn)。初始有 15 点创建潜力点，可提高属性或选择特质。正面与混合特质合计最多 5 项，最多 3 项负面特质可返还合计 10 点。快速开始沿用出身原值，开局无特质。参阅 [9 种构筑示例和 1,000 份随机抽样](docs/character-builds.md#zh-cn)。
- 战斗、完成委托和拆解机关可获得[个人潜能](docs/character-progression.md#zh-cn)。导入 v0.11.0 存档时保留每个人的剩余潜能与已学技能。退隐主角保留原有特质，子女沿用自己的成长成果。
- [全部 59 门课程](docs/skill-learning.md#zh-cn)都需要学习者本人的金币和潜能。本职和通用课用时 5 天，跨职业课程用时 10 天，基础潜能消耗翻倍后再算特质折扣，金币学费不变。确认时会提示即将到期的委托。

## P4.3.1 角色特质（v0.11.0）

- 在酒馆、队伍或家庭面板查看 [36 项特质](docs/character-traits.md#zh-cn)。经典世界选战士、种子 7，到酒馆查看托温。「天生神力」让他的物攻达到 58。
- 实际行动可触发 [15 项个人事件](docs/trait-events.md#zh-cn)。训练、潜行、[战斗](docs/combat-traits.md#zh-cn)、[旅行和交易](docs/travel-trade-traits.md#zh-cn)均按本人特质结算。
- 旧档保留已有角色的属性和身家，缺失的特质按空列表处理。新居民和新生儿会生成各自的特质。详见 [14,350 名居民的生成统计与性能对照](docs/trait-generation.md#zh-cn)。

## 家庭成长与旅途互动（v0.11.0）

- [培养子女](docs/family.md#zh-cn)。与配偶交谈后有机会收到怀孕喜讯。出生时为每个孩子取名、指定成长方向。成年前每次生日后可在住宅调整一次。
- 可在酒馆邀请退隐的主角。队友保留训练成果，45 岁后四项属性逐年下降。队伍里的故去旅伴默认折叠，交谈也会随性格和处境变化。
- [情报所](docs/information-agency.md#zh-cn)支持手动输入完整姓名，也可以直接从熟人名单选择上一代队友。[旅途商人](docs/merchant-encounters.md#zh-cn)新增打劫和偷窃。

## P4.2.5 居民交易、旅途商人与城镇市场（v0.10.0）

- **当面交易。** 在广场、酒馆或和平的旅途偶遇中，点击居民卡片上的「交易」，选择队员、数量和买卖方向。交易后，双方各自保留金币和物品。详见[三条居民交易路线](docs/npc-trade.md#zh-cn)。
- **遇见行商。** 选择经典世界、战士，开启世界模拟，使用种子 `50`。立即前往白橡镇，半路会遇到药品商人。种子 `74` 可以试试折价货，种子 `21` 有人高价求购谷物。详见[八类旅途商人](docs/merchant-encounters.md#zh-cn)。
- **寻找商机。** 在情报所用 10 G 查询「商品市场行情」，比较各地含税报价、库存与供应状况，再从报告定位地图。种子 `42` 可以从溪桥村购入五件溪纺亚麻，带到柳灯村卖出。详见[跑商路线与定价](docs/commodity-economy.md#zh-cn)和[十年模拟](docs/economic-simulation.md#zh-cn)。
- **观察市场恢复。** 动态市场每天结算一次。战争、围城、收成和道路通行条件会改变供应，无需特定商人抵达。v0.9.0 存档保留原有库存与行程。关闭世界模拟时，商铺沿用原补货规则。

## P4.2.4 旅途偶遇与路边救援（v0.9.0）

- **遇见旅人。** 新建经典世界，启用世界模拟，选战士，种子填 `41`。从溪桥村直接去白橡镇，36 小时后会遇见洛岚。可查看详情、交谈、赠礼、招募，也可袭击、暗杀或偷窃。途中招募的队员保留个人财产，从加入时开始累计旅费。
- **介入险情。** 换用种子 `29` 新开一局，在溪桥村旅店等 8 天，再走同一条路。遇到强盗袭击时，可出手相助、袖手旁观或离开。即使玩家身在别处，旅人也可能延误、受伤或被劫。
- **循线找人。** 在地图上选择情报所报路段的端点规划路线。近期情报能提高实际交会时的发现率。旧报告保留原日期和位置。
- **延续旧档。** 读取 v0.8.0 存档时保留居民身份与行程。处理完偶遇后可在安全停靠点保存。关闭世界模拟时，原有每周日程仍可触发偶遇，额外的后台险情关闭。

[偶遇指南、交会时机与辖区规则](docs/road-encounters.md#zh-cn) · [情报所](docs/information-agency.md#zh-cn)

## 世界与成长

- 经典地图有中央河谷、北部边境、西部林地、东部沿海和南部荒原，共 24 座城镇、18 座迷宫、56 个楼层、69 条道路和 132 位初始具名居民。宽屏默认显示全域，窄屏默认显示当前位置的地区，均可切换全域和地区。放大后可用手指或鼠标拖动。点选地点可查看危险、预计路程、旅费和遭遇风险。
- 酒馆可招募旅伴并接取配送、采购、讨伐、寻宝、护卫、寻人、追讨、缉捕、救援和抽象黑市委托。达成目标后须回发布地报告。商铺价格随地区、日期、库存与声望变化。
- 普通训练每次耗时五天，单项属性可练到 40。属性达到 40 后，可在有专业训练所的城镇继续提升至 80，每次耗时十天。训练所另行教授物理技能，神殿提供法术与寿数占卜。主角和队员可分别学习。
- 护送旅客在接单后同行，到达指定城镇并赢得护卫战后可交接。获救者从救援战开始随队，出地牢后继续护送回委托发布城。在城镇或委托日志点「交接」后，对应旅客离队，再到发布地酒馆报告领赏。交接前可途经其他城镇、住宿或读档，临时同行者有自己的生命和指令，途中阵亡会导致委托失败。已在旧版本完成目标的委托仍可直接报告。
- 拘捕对象使用本人属性、装备和技能，战败后被活捉，其金币和装备转交队伍。背包放不下的装备可在拘捕地点通过委托日志领取。
- 迷宫可用方向键、WASD 或触屏按钮移动，按 E、空格或「互动」操作机关和楼梯。点「观察」可读到视野内的环境描述，互动结果记入现场记录。靠近陷阱后可让最擅长的队员尝试解除，敏捷、智力与训练所教授的「机关拆解」都会影响成功率。成功时操作者获得个人潜能，失败触发陷阱。
- 苔石洞、鸣铁旧矿和星陨深坑分别延伸至 4、5、6 层。越深的楼层有更强的敌群，同种敌人的属性与战斗收益也随楼层提高。既有楼层的首领和委托坐标可继续读档。普通补给箱每次开启后 14 天补货。

## 居民个体差异与招募（v0.8.0）

同职业的居民也有不同的长处、武技、法术、潜行等级、机关拆解能力、装备和积蓄。身手出众的旅人可能身无长物，普通店主也可能随身带着一件传家宝。主角以所选出身为基础，加上创建时分配的属性。

- 新建经典世界，种子填 `7`。在「酒馆 → 旅人和同伴 → 查看属性与招募条件」中，阿兰有 13 点敏捷、2 级潜行，招募费为 46 G。用种子 `42` 开局时，她的报价是 25 G。
- 招募按当前实力与财产计价，好感达到 10 可免费邀请。队友保留自己的金币、装备与背包，解除同行再招募也不会补回已用掉的财物。
- 情报所区分穿戴物品和背包物品。只可偷取背包物品，已购情报保留查询当时的记录，复查后更新。
- 新世界和后续补充的新居民使用个体生成规则。存档格式仍为 5，旧居民的能力、装备、背包和金币照原样保留，下次招募时按现状报价。
- [生成规则与 14,350 人统计](docs/resident-generation.md#zh-cn) · [招募与潜行试玩指南](docs/npc-interactions.md#zh-cn)

## P4.2.2 居民互动、犯罪与悬赏（v0.7.1）

- 在「广场」或「酒馆 → 旅人和同伴」可对居民发起袭击、暗杀或偷窃，招募前可免费查看属性。潜行行动会显示执行者、成功率与风险，潜行可在训练所学习。
- 红名旁带「通缉」标记的角色有独立悬赏。经典世界开局可在溪桥村找到布伦，不接委托也能在击杀后到村中酒馆领取 150 G。需活捉时请使用委托里的「尝试拘捕」。
- 在城内袭击普通居民时，目标与 2～5 名卫兵共同迎战，并立即记下该城 1000 G 重罪罚款。治安越好，派出较多卫兵的概率越高。可在「当前地点」或入城时缴纳。已启动的拦截会持续到欠款全部结清。
- 情报所新增「物品持有人」，每次查询 10 G，可定位报告中的城镇或路段。商铺新增「购买并装备」，使用所选交易队员本人的金币与背包。
- 存档格式仍为 5，兼容 v0.6.0，保留已有居民的财物和在途行程。继承人可领取家族未领赏金，无需承担前代个人罚款。
- [互动试玩与潜行规则](docs/npc-interactions.md#zh-cn) · [犯罪、城镇罚款与悬赏](docs/crime-and-bounties.md#zh-cn) · [持有人查询](docs/information-agency.md#zh-cn)

## P4.2.1 居民自主旅行与情报所（v0.6.0）

- 开启世界模拟后，居民根据健康、财富、家庭、职业、性格与实时局势选择目的地，沿路逐段行走。边境关闭、战事或路况变化可能使他们改道。关闭世界模拟仍可使用原有日程与情报所。
- 经典世界从溪桥村、新随机世界从起点就可以进入「情报所」。先在广场与居民交谈，或接下一份有明确联系人或收件人的委托。选择「已认识的角色」或「任务相关角色」，再选择人物，点击「查询行踪」。每次成功查询由主角支付 10 G。
- 在「委托日志 → 人物档案」查看最后已知消息和获取日期。「地图定位」标示消息中的城镇或路段。消息会过时，再次遇见对方或购买新情报可刷新。
- v0.5.2 在途居民可从原路段继续。家族继承保留世界和居民行程，新主角从自己的亲属关系开始积累消息。
- [旅行规则与配置](docs/npc-travel.md#zh-cn) · [情报所与人物档案](docs/information-agency.md#zh-cn) · [六组十年模拟与性能对照](docs/npc-simulation.md#zh-cn)

## P4.1.1 世界初始混乱度（v0.5.2）

- 开始旅程时选择「随机世界」，保留「启用世界模拟」，即可把「世界初始混乱度」设为 0–100 的整数，默认 50。滑块会显示当前档位和开局提示。世界时局与存档列表均可回看初始值。
- 可选小型世界，种子填 `42`，分别尝试 `0` 和 `100`。两次的地图、居民和首封驿信相同。前者各国交好，后者有两场战争。查看「世界时局 → 战争」，再比较当地治安、商铺库存和普通商路的遇袭风险。
- 混乱度只设定开局。此后外交、战争、治安与市场随时间和行动发展。首封驿信的去程在启程时保持安全。经典世界沿用原设定，关闭模拟时滑块停用。旧存档不重新生成局势，换代保留已有进度。
- 详见[七档说明与生成规则](docs/initial-chaos.md#zh-cn)。

## P4.1 战争与领土

- 创建角色时勾选「启用世界模拟」。进入「世界时局 → 战争」比较双方军力、兵源、补给、动员度与厌战度，查看围城进度、停战期限与近期战报。点战报里的地名可以在地图上查看辖区与路线。
- 围城会影响道路风险、入境限制、治安、物价和补货。交战双方只能从己方城镇沿一条直接相连的道路进攻敌方非首都城镇。每场战争最多易主一城，签约后双方停战 40 天。
- 快速试玩可选经典世界，种子填 `42`。从开局在溪桥村旅店等待 24 天，会看到白橡公领围攻赤杉镇。再等待 6 天查看易主和议和，最后等待 3 天查看停战协定。整个过程无需接取任务。
- 规则、参数、存档和验证方法见 [战争系统说明](docs/warfare.md#zh-cn)。

## P3 世界模拟

- 创建角色时选择经典地图，或以种子生成小型、标准或大型世界。城镇数量分别为 12–16、24–36、48–64，地牢约为城镇的七成。同一大小和种子可复现地图。每次生成验证道路、地牢和安全起步线路，20 次尝试均失败时会在经典地图开局并说明原因。
- 两种地图都默认勾选「启用世界模拟」，创建角色时可关闭。关闭后保留所选地图、地区执法和原有生活系统，国家、组织、城镇局势、世界事件和战争随之停用。
- 随机地图存档保存地形、城镇、道路、居民模板、地牢和市场基准。读取时以存档快照为准。随机开局的酒馆提供一份送往附近城镇的低风险配送。导师等依赖固定地点和人物的剧情仅在经典地图出现。
- 国家有领土、首都、法律、关税、国库和外交关系。国家通缉按司法辖区结算。文化与国籍独立，组织可以跨国办事。善恶仍独立于秩序与混沌。入会后可做专属差事，提升组织声望与职位，学习专属能力。
- 城镇每天更新治安、混乱、繁荣、驻军和物资。打开「世界时局」查看各地公告、战争、国家与文化、组织。12 种世界事件可在异地发生，影响道路、外交、市场和委托。玩家可捐钱、捐粮、巡逻或鼓动抗议，也可以等待当地居民自行应对。
- 四个组织各提供一种专属技能，共两种武技和两种法术。前往组织据点加入，接取差事并满足要求后即可学习。

## 旅伴、财产与训练

- 主角和每位正式旅伴都有个人钱包和 60 件容量的背包。装备、取下装备和使用消耗品都从行动者的背包结算。任务物品单独存放。
- 在商铺和黑市，点选「交易队员」可指定主角或能行动的正式旅伴买卖。买入由所选队员付款并收货，卖出只列出该队员的可售物品，收入归本人。切换买卖时保留人选，每笔成交后自动存档。商铺按当地战况报价，城镇易主后按新辖区结算交易税。
- 战斗、委托和迷宫宝箱的金币由符合条件的正式队员均分，旅费也按人分摊。余下的整数金币按队伍顺序结算。装备逐件掷 1–100 点，点数最高且能收纳者获得，同点按队伍顺序。战斗记录可查看归属和赢家点数。
- 在「冒险队伍」选择旅伴后，可赠送金币、物品或装备，也可征求对方同意来转让财物。每天送给同一位旅伴的第一份礼物增加好感。请求成功率受关系、性格和财物价值影响，每位旅伴每天可请求一次。
- 正式旅伴阵亡后，可到死亡地点接管遗产。首次实际接管使善恶减少 5 点，善良旅伴的好感减少 4 点。可携带遗体前往城镇安葬，也可原地安葬。野外或迷宫安葬使善恶减少 3 点，善良旅伴的好感减少 2 点。
- 主角参加属性训练时，能负担课程的旅伴会同时按个人偏好训练，各自支付学费并消耗潜能。可在「队伍」或训练所设置偏好。课堂时间并行计算，学费或潜能不足的成员会跳过课程。
- 主角也可开启自动战斗。可在开战前配置，也可在战斗中的「自动行动」区域逐人开启或取消。

## P2 战斗

- 70 件装备分为主手、副手、头部、身体、手部、脚部、饰品七个槽位。双手武器占用副手，盾牌可格挡，装备自带属性门槛、品质和抗性。45 件非装备物品包括补给、战斗卷轴、材料、贸易货物、钥匙和任务物品。遗物有独立实例和取得地点。
- 30 个法术和 25 个物理技能使用同一套 ATB 与效果结算。技能有目标、消耗和冷却。物理技能消耗体力，普攻恢复 5 点，休息补满。中毒、冻结、护盾等效果随行动结算，每方同场可有一个临时召唤。
- 50 个敌人模板与 3 个专用召唤模板覆盖各地区与楼层。危险度和生态表决定遭遇。敌人按行为和剩余资源选招，部分敌人会逃跑或投降，首领可在战斗中进入新阶段。掉落与潜能按实际击败的敌人结算。
- 装备属性、物品库存、学习条件、伤害参数、遭遇预算和掉落均可通过内容数据调整。重量仅用于展示，背包沿用件数上限，耐久默认关闭。新增内容的方法见 [内容包说明](docs/content-packs.md#zh-cn)。

商店按城镇进货。部分装备、钥匙和材料来自道路或迷宫的战斗掉落。若背包空间不足，首领的必掉战利品会留在击败首领的位置，存档后仍可回来拾取。

在白橡镇、铁岭城、赤杉镇和潮门城的神殿学习法术。同一座神殿只教授当地课程。展开「其他城镇的课程」可查看课程并在地图上定位。可从白橡镇的「炽弹」入门，在赤杉镇学习「毒荚」或「唤林狼」，或到潮门城学习「连电」与「骨钟」。

## 家族与继承

在城镇置业后，可与满足感情条件并同意的成年伴侣共同生活。与伴侣交谈 1 至 10 次后怀孕，10 个月后自动迎来一位孩子或一对双胞胎。孩子成年后会出现在家乡，居民职位也会在新年按空缺补充。

人生结束后，可主动从家族页面选择继承人。若继承人尚未成年，可确认推进到其成年。下一代保留世界日期、历史、家宅与储藏，继承上一代一半金币，保留自己的属性、训练和财物。退隐的主角带着其余金币、背包与装备回家。前代传记可在家族纪事中回看。

## 存档兼容

右上角有三个手动档和一个自动档，支持 JSON 导入导出。新存档优先写入 IndexedDB，浏览器不支持时回退到 localStorage。未写入新格式的槽位会继续读取原 localStorage 数据。P0 至 P3 存档均可迁移到格式 5。v0.4.1 的动态世界沿用存档中的地图和外交，在读档日登记已有战争与停战。关闭世界模拟的存档和早期静态世界维持原设置。读取旧档不会改写原手动槽。导入失败时现有槽位仍可继续读取。旧装备的武器、护甲、饰品分别迁至主手、身体、饰品。旧版共用背包归入主角，旅伴继续持有各自的金币和穿戴装备。

新档默认启用扩展战斗。P0、P1 存档会直接获得扩展地图与家族内容，并沿用经典战斗。载入后可从当前地点、世界地图或设置选择「启用扩展战斗」，当前旅程即可使用 P2 的新敌群、物品、法术和武技。存档列表显示每个档位的战斗模式，页面底部显示游戏版本。

预览页与离线文件使用各自地址的浏览器存档，可通过 JSON 在两者间转移。从 v0.7.1 起，抵达中途城镇时会自动存档。保留目的地也能手动保存、去酒馆与居民互动。读档后可选择「继续旅行」或「在此结束路线」，剩余路段和原定遭遇会保留。路上遭遇、战斗和卫兵拦截仍需处理完才能保存。中途停靠存档请用 v0.7.1 或更新版本读取。

## 验证

`npm test` 覆盖原有任务、战斗、经济、训练、关系与存档，以及地图生成、司法辖区、每日事件、战争进程、领土变动、停战保护、战争存档校验与继承。还会检查居民自主旅行、岗位补员、情报购买与快照存读档、潜行、袭击结算、赏金收据、卫兵拦截和装备交易。
