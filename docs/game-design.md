<a name="en"></a>

# Odyssey — An Adventurer’s Life

**English** · [简体中文](#zh-cn)

## Game Design Document (GDD) v1.1 / AI Implementation Specification

> **About this specification**
>
> The v1.1 design includes early balance values and planned features such as endgame crises. For the rules in v0.12.0, see the [player guide](../README.md), [character creation](character-creation.md), [personal potential](character-progression.md), [skill learning](skill-learning.md), [road encounters](road-encounters.md), [individual residents](resident-generation.md), [NPC interactions](npc-interactions.md) and [warfare documentation](warfare.md).

[Vision](#en-2) · [World](#en-3) · [Characters](#en-5) · [Quests](#en-7) · [Dungeons](#en-8) · [Combat](#en-9) · [Relationships](#en-10) · [Economy](#en-12) · [Architecture](#en-15) · [Testing](#en-17) · [Expansions](#en-19) · [References](#en-a)

- **Reference game.** ARTDINK’s *Lunatic Dawn Odyssey* (PS1, released 1999-12-02, often called 《侠客游：奥德赛》 in Chinese).
- **Project scope.** This independent, original spiritual successor uses its own implementation and assets. Reworking the original ROM, reproducing its source code and porting its assets are outside the project’s scope.
- **Goal.** Build a standalone, single-player sandbox RPG with saved progress, replay value and choices that shape a character’s life over the long term.
- **Default technology.** Use TypeScript, Vite, React for menus and the HUD, and Canvas 2D for dungeons and battles. The game runs offline in a browser without a server, an LLM API or remotely hosted assets. If a Godot or Unity project already exists, keep the rules and data contracts and adapt the implementation to that engine. The default platform and the values below are original design choices. They carry no claim of accuracy for the reference game.
- **Milestones.** P0 delivers the smallest complete, playable game. P1 deepens the life simulation. P2 expands the world and its content. P3 introduces dynamic world simulation. P4 adds world evolution and endgame crises. See Section 19 for the expansion specifications. Complete the entire P0 gameplay loop before expanding it.

## 0. General instructions for the development AI

Act as the game programmer, systems designer and QA tester. Treat this document as an implementation specification. Create source code, configuration, original sample data, tests and a README in the working project. Run the build and tests, then fix any errors. Static pages, concept art, noninteractive interfaces and pseudocode alone are insufficient. Every visible button must invoke real game rules. Screens must share the same state and persist its values. Deliver P0 first. Never use placeholder buttons to imply that P1–P4 features are complete. If the environment cannot support the default framework, document the alternative and preserve the core gameplay. Use the defaults in this document wherever details are unspecified and keep them in a central configuration. Do not substitute a linear main quest, automatic level progression or action combat. If some modules remain incomplete, deliver the runnable version, identify missing features, report test results and describe the next steps. Only claim functionality that works.

## 1. Research and design decisions

Public sources confirm that the reference game lets players choose their own goals in life. Finding the protagonist’s father provides an optional opening motive. Travel between map nodes is automatic. Towns use menus, while dungeons allow direct movement and show enemies in the field. Battles use an Active Time Battle (ATB) command system. Experience opens up opportunities for growth, which players realize through paid training. The game includes lawful and criminal quests, relationships, hidden events and multiple endings. Published guides report a regular training cap of 100, a specialist cap of 200 and a three-day stay at an inn. Failing certain quests can make a character wanted.

Odyssey retains the causal links between these systems while creating its own world, characters, names, writing, balance, art and audio. An inn stay lasts one day by default. Characters spend potential to develop their abilities, and breaching a contract can gradually lead to a wanted level. Public sources do not fully establish the reference game’s AI algorithms, internal probabilities, population parameters or combat values. The rules and data that follow define an original design ready for implementation. They should not be used as a reference table for the original game.

<a name="en-2"></a>

## 2. Product vision

### 2.1 In one sentence

On a fantasy continent where people age, remember and live by social rules, an unknown young adult can become a hero, villain, traveling merchant, explorer or ordinary family member, in a world that goes on without them and offers many ways to live well.

### 2.2 Design pillars in priority order

1. **Freedom of choice.** Give beginners a safe starting region while leaving dangerous places open. Players can decline storylines. Marriage, combat, kindness and becoming a ruler must all remain optional.
2. **Time has a cost.** Traveling, training, resting and exploring all take time out of a character’s life. Quest deadlines and NPC activity run on the same clock.
3. **Growth has a cost.** Earning potential leaves attributes unchanged. Training turns potential into ability, forcing choices about money, time, equipment and relationships.
4. **Actions have consequences.** Track reputation, alignment, regional law and NPC feelings independently. A good person can break the law, and a villain can honor a contract.
5. **Stories emerge from play.** Generate biographies from events that actually happened. Never invent achievements for the player.
6. **Keep production manageable.** Use a node map, town menus, 2D dungeons and ATB combat. A seamless 3D open world is outside the scope.

### 2.3 Core gameplay loop

Gather intelligence or take a quest in town → choose a destination and companions, then buy supplies → travel and face encounters → complete the objective or retreat after a setback → turn in the quest, collect rewards and update reputation → train, recover, improve equipment and build relationships → choose what to do next.

Players may skip or replace any step. They can explore, trade or settle down without taking quests. Aim for 3–12 minutes per short loop and 30–90 minutes per intermediate goal. Players set their own long-term goals.

<a name="en-3"></a>

## 3. World and map

The original continent of Ailsran spans northern mountains, the Central River Valley, the Western Woodlands, the Eastern Coast and the Southern Wastes. Human cities coexist with nature spirits. P0 uses two regions, the Central River Valley and the Northern Frontier, with fixed geography and randomized characters and events. P1 expands to four regions. P2 covers five regions with about 24 towns and 18 dungeons. A graph of nodes and edges determines travel independently of the distance between drawn coordinates.

The P0 map uses normalized coordinates from 0 to 1000 for rendering only.

| ID | Name | Region | Coordinates | Features |
|---|---|---|---|---|
| home | Creekbridge Village | river | 160,620 | Home, inn, shop, tavern |
| oak | White Oak Town | river | 370,550 | Tavern, arms and armor, training, Information Agency |
| port | Saltbay Harbor | river | 650,710 | Trade, inn, Information Agency |
| iron | Ironridge City | north | 470,270 | Advanced training, guards, arms and armor |
| frost | Coldstone Keep | north | 790,180 | Tavern, black market, training |
| cave | Moss Stone Cave | river | 320,780 | Dungeon, danger 1, 2 floors |
| ruin | Ancient Bell Ruins | north | 640,390 | Dungeon, danger 2, 3 floors |

Each undirected edge lists its two endpoints followed by travel hours and encounter probability per segment. The edges are `home-oak 48/0.10`, `home-cave 24/0.15`, `oak-cave 24/0.15`, `oak-port 72/0.15`, `oak-iron 72/0.22`, `iron-ruin 24/0.30`, `port-ruin 72/0.25`, `iron-frost 72/0.30` and `ruin-frost 48/0.32`. All these nodes are visible at the start, with no level requirements. Use Dijkstra’s algorithm to minimize estimated travel time and allow travel one segment at a time. Show the arrival time, danger and any expected deadline conflicts.

Lock in the route and the random encounter rolls at departure. Each edge can trigger at most one ordinary random encounter. Pause at the midpoint to resolve it. After victory, a successful escape or a peaceful resolution, continue along the remaining stretch. Turning back costs as much time as the party has already traveled along the edge. Pause at every town on the route and resolve arrival events before continuing. Players can check destinations, explored nodes, regions where they are wanted and danger ratings in stars on the world map at any time. Hidden quest and story nodes appear only after the player unlocks them.

## 4. Time and life

The internal clock, `worldHour`, starts at 0 and holds a nonnegative integer. A day lasts 24 hours. A year lasts 360 days (12 months × 30 days). Display the year, month, day and character age. The protagonist starts at age 18. Reading menus pauses the clock. Travel, actions and training explicitly call `advanceTime(hours)`. When advancing time, resolve expired quests and offers at `deadlineHour+1` or `offerExpiryHour+1`. At each day boundary, process events in a fixed order. Recheck expired quests → update NPC behavior (P1) → replenish markets and quest boards → resolve family, reputation and lifespan events. Split long advances into daily intervals and never skip an expiration. Update ages at each year boundary.

| Action | Time |
|---|---:|
| Buying, selling or viewing information | 0 hours |
| One meaningful interaction with an NPC | 1 hour |
| Resting at an inn or at home | 24 hours |
| Regular training | 120 hours |
| Advanced training (P1) | 240 hours |
| Moving one dungeon step / opening a chest | 1 hour / 1 hour |
| Resolving a battle | 1 hour |

P0 keeps travel expenses and the risk of death on the road but excludes death by starvation. Travel costs 2 G per person per day. Accumulate actual hours traveled along each edge and settle the cost every 24 hours. Insufficient funds add 15 fatigue without creating debt. Fatigue ranges from 0 to 100. Each 24 hours of travel adds 5 fatigue and each battle adds 8. Rest restores HP and MP to full and resets fatigue to zero. Above 70 fatigue, multiply ATB speed by 0.8. At 100, characters can return to town but cannot train. Show the estimated finish time when confirming costs and duration.

Under the [v0.11.0 family rules](family.md), each birthday from 45 through 59 reduces all four primary attributes by 1. From age 60 each falls by 2, with a minimum of 1. The protagonist and every NPC have individual lifespans of 55–75 years determined by the seed. The exact date stays hidden, though divination can offer a vague hint. Trigger a death event on the day each character reaches the end of their lifespan. P0 supports voluntary retirement and endings in which the protagonist falls in battle. P1 introduces natural death and family succession. Players can pass long periods only by resting, training or explicitly choosing “Wait N days” (1–30). Waiting must resolve all intervening events.

<a name="en-5"></a>

## 5. Character creation, attributes and growth

Choose a name (1–20 characters), the adult character’s gender and appearance, and an origin. An origin affects starting attributes and training efficiency while leaving future professions open. Begin at `home` with 120 G, one basic weapon, cloth armor and 2 potions. Start with 0 alignment, 0 regional reputation, no wanted level and no potential. The origin determines whether the starting weapon is a staff or a short sword. Mages start with the Spark spell.

| Origin | STR | AGI | INT | SPI | Training cost multiplier for favored attributes |
|---|---:|---:|---:|---:|---|
| Warrior | 16 | 11 | 7 | 8 | STR 0.8 |
| Ranger | 11 | 16 | 8 | 7 | AGI 0.8 |
| Mage | 7 | 9 | 17 | 9 | INT 0.8 |
| Priest | 9 | 8 | 10 | 15 | SPI 0.8 |
| Scholar | 8 | 9 | 14 | 11 | INT/SPI 0.9 |

The training cost multiplier for all other attributes is 1.0. The four basic attributes are strength (STR), agility (AGI), intelligence (INT) and spirit (SPI). Round integer results down unless a formula explicitly calls `round` or `ceil`.

```
maxHP = 35 + 4*STR + 2*AGI
maxMP = 10 + 3*INT + 2*SPI
attack = 2*STR + weapon.power
defense = STR + armor.defense + accessory.defense
magicAttack = 2*INT + SPI + weapon.magicPower
magicDefense = SPI + floor(INT/2) + armor.magicDefense
critChance = clamp(0.03 + SPI*0.002, 0.03, 0.35)
atbPerSecond = (14 + 0.65*AGI) * fatigueMultiplier
```

Empty equipment slots contribute 0. Recalculating derived stats must never refill HP or MP automatically. Characters earn personal potential (`potential`) from battles, completed quests and successful trap disarming. One training session raises a chosen attribute by 1. It costs `ceil((8+currentStat)*costMultiplier)` potential, `ceil((8+currentStat)*2)` G and 120 hours. Regular training caps at 40. P1 specialist training raises the cap to 80 and doubles the cost and time. If requirements are unmet, take no payment and advance no time. Warn about deadline conflicts before training and let the player cancel. Aim for midgame attributes of 20–30. There are no traditional experience levels. Adventurer ranks may serve as descriptive titles without restricting access.

## 6. Towns and facilities

The main town screen shows an illustration or pixel art scene, the town name, region, weather text (P1), date, party portraits, HP, MP, gold, danger and wanted status, facility buttons and a message log. Facilities open through menus without loading separate 3D spaces.

- **Tavern.** Browse, accept and report quests, talk, recruit, dismiss companions and hear rumors. Replace expired or missing offers daily and keep accepted quests intact.
- **Inn.** Restore the entire party in 24 hours for 6 G per person (2 G at `home`). Preview the cost and deadlines.
- **Shop and armory.** Buy, sell, check stock, compare prices and equip items. Give clear feedback on purchases and equipment changes. Players must unequip items before selling them. Replenish stocks to their base quantities daily.
- **Training hall.** Show each attribute’s current value and cap, available potential, costs and time. Allow the player to choose a party member. In P0 only the protagonist can train.
- **Information Agency.** Pay 5 G to learn a quest target’s location and dungeon floor, or 8 G for a rumor about a life event (P1). Base all clues on actual world state.
- **Town square.** List local NPCs and allow conversations, gifts and lawful negotiations. Guards intercept the party at high wanted levels.
- **Housing (P1).** Buy a home, spend time with family, rest and store belongings. Hide the button for any facility a town lacks.
- **Black market.** Unlock this hidden facility in `frost` at `alignment ≤ -25` or a relationship score of at least 20 with the criminal organization. It offers illegal quests and goods. Reopening the screen must never grant duplicate rewards.

<a name="en-7"></a>

## 7. Quest engine

Quests generate much of the game’s content and can unfold in many sequences. The normal state progression is `offered → accepted → objectiveComplete → reported`. Quests in `offered`, `accepted` or `objectiveComplete` can become `expired`. Players can voluntarily move `accepted` or `objectiveComplete` quests to `abandoned`. Expiry and abandonment both trigger settlement. The terminal states are `reported`, `expired` and `abandoned`.

Lock all relevant NPCs, items, locations, deadlines and rewards at acceptance. Completing the objective leaves the reward pending. Allow a single report per quest and grant the entire reward in one atomic transaction. After completing the objective, report at the issuing tavern while `worldHour <= deadlineHour`. A quest expires only after that hour. Explain the consequences of abandonment before the player confirms this irreversible choice. Allow up to 3 active quests in P0 and 8 in P1. Public offers stay open for 72 hours. Black market offers also last 72 hours. Recalculate the deadline on acceptance. Escort guests use a separate follow flag and occupy no combat party slots. Arrival at the destination triggers one escort battle against 1 low-risk bandit. Victory completes the objective. Fleeing fails the escort quest.

| Type | Milestone | Objective check | Base risk |
|---|---|---|---|
| `delivery` Delivery | P0 | Deliver the quest parcel to the designated NPC | 1 |
| `purchase` Procurement | P0 | Obtain and deliver the specified goods, with separate reimbursement of the agreed purchase cost | 1 |
| `hunt` Hunt | P0 | Defeat the required number of target monsters | 2–4 |
| `retrieve` Treasure hunt | P0 | Open the specified dungeon quest chest and return the item | 2–4 |
| `escort` Escort | P0 | Reach the destination town with the escort still active | 2 |
| `contraband` Smuggling | P0 | Deliver fictional contraband to a black market NPC | 2 |
| `find_person` Missing person | P1 | Speak to the target NPC | 1–2 |
| `collect_debt` Debt collection | P1 | Negotiate to obtain the payment or target item | 2 |
| `capture` Arrest | P1 | Defeat and arrest the wanted person | 3 |
| `rescue` Rescue | P1 | Rescue the NPC and lead them to safety | 4 |
| `theft` / `kidnapping` / `assassination` | P1 | Complete the fictional event involving the target NPC or item | 2–5 |

Each day, use a seeded random pool to maintain 3 public quests in the `offered` state per town and 2 offers per black market. Give priority to including at least 1 lawful, low-risk quest. Choose targets among reachable nodes and valid existing NPCs and dungeons. Verify that there is enough time for a round trip. Exclude dead NPCs, inaccessible locations and items reserved exclusively for other quests. Give every quest a unique ID. Reserve entities that accepted quests depend on, or provide a reasonable failure or alternative path. Generate descriptions from templates without an LLM.

```
roundTripDays = ceil(shortestRoundTripHours / 24)
workDays = delivery/purchase:1, escort:2, hunt/retrieve:4, contraband:2
deadlineHour = acceptedHour + 24*(roundTripDays + workDays + 5 + risk)
rewardGold = 12 + 8*roundTripDays + 15*risk + (illegal ? 20 : 0)
rewardXP = 15 + 12*risk + 3*roundTripDays
```

For `purchase`, add the advertised fixed reimbursement, equal to the listed unit price at generation times the quantity. Paying a higher price later cannot increase the reimbursement. Success on a lawful quest grants +3 alignment, +4 regional reputation and +8 affinity with the issuer. Success on an illegal quest gives −5 alignment and +5 black market standing. The wanted level increases only on detection. For smuggling, make one 30% detection roll at delivery. Detection still allows completion but raises the wanted level in the destination region by 15. Save the `discovered` flag alongside quest progress.

Failure costs 5 regional reputation and 10 affinity with the issuer, incurs a breach-of-contract debt of `ceil(rewardGold*0.5)` and returns any quest items still held. Apply each settlement exactly once. Three consecutive outstanding debts or a single debt overdue by 15 days raise the regional wanted level by 20. The game does not automatically end when a character breaks a contract.

**Quest chains (P1).** At regional reputation ≥ 25, reporting a lawful quest has a 15% chance of generating a follow-up. The illegal route uses black market standing instead. Players may decline follow-ups without penalty. In the original example, “The Missing Clockmaker,” the player delivers gears → investigates the ruins → rescues the clockmaker → receives a unique amulet. Each step unlocks only after the previous one succeeds. If the target dies, branch to a failure outcome so the quest cannot get stuck.

<a name="en-8"></a>

## 8. Dungeons

P0 has two dungeons with fixed maps defined as ASCII grids or JSON. Each map contains walls, floors, an entrance, stairs, chests, monsters, quest objectives and an exit. Each floor measures at least 12×12 tiles. Players move in four directions using WASD, arrow keys or on-screen directional controls. Each valid move takes 1 hour. Walking into a wall takes no time. Contact with a visible enemy starts a separate ATB battle. Fog of war conceals unexplored areas, and exploration progress persists. A breadth-first search from the entrance must reach all objectives, stairs up and down, and the exit on every map. Reject any unsolvable floor.

Mark defeated enemies as dead. Ordinary enemies respawn only after the player leaves the dungeon and 7 days have passed. Quest monsters never respawn. Chests stay open permanently, though P1 may give ordinary supply chests their own refill timers. Loot goes into the inventory. Capacity limits take effect in P1. Retreat returns the party to the last safe tile before contact and grants immunity from combat for 1 step. Retreating must never let players collect the same loot twice. P0 has no automatic HP recovery. Players can retrace their steps to leave a dungeon. Within a dungeon, saving is available only outside combat and while no travel outcome is being resolved.

Each area has a fixed difficulty independent of the protagonist’s strength. Moss Stone Cave contains rats and wolves, with a quest treasure chest on floor 2. The Ancient Bell Ruins contain skeletons and bandits, with a sentinel boss on floor 3. Players can enter dangerous areas early, with a warning before entry. Additional high-level areas beyond the initial map, traps, locked doors that require keys and seed-generated dungeons are planned for P1/P2.

<a name="en-9"></a>

## 9. Combat with Active Time Battle (ATB)

The party can have up to 4 members (the protagonist and 3 NPCs), and the enemy side can field up to 4 units. The battle clock runs independently of the world calendar. When combat ends, advance world time by 1 hour. A fixed simulation step updates every living unit’s ATB gauge every 100 ms. A unit can act at 100. In the default Wait Mode, pause all gauges when an ally is ready and let the player select that character, an action and a target. Queue any other ready allies in entity ID order. Enemy AI submits an action as soon as the enemy is ready. Reset the acting unit’s gauge to zero after resolving the action. Actions cannot target dead units. If the target becomes invalid, allow reselection at no cost. Animations show the resolved outcome and do not control when damage applies. P1 lets players toggle automatic combat for companions.

Available actions include a basic attack against an enemy, Guard, casting a spell, using a consumable and attempting to flee. Guard applies to the acting unit and multiplies incoming damage by 0.5 until the start of its next action. An escape attempt covers the whole party. Failure costs only the current action. P1 adds surrender and negotiation. Basic attacks and spells hit by default. P1 may add accuracy checks for status effects. Prioritize clear feedback in the prototype.

```
physical = max(1, floor(attack * rng(0.9,1.1) - 0.65*target.defense))
physicalCrit = floor(physical * 1.5) if rng01 < critChance else physical
spellDamage = max(1, floor((magicAttack*power + flat) * rng(0.9,1.1) - 0.7*target.magicDefense))
finalDamage = max(1, floor(damage * (target.guarding ? 0.5 : 1)))
escapeChance = clamp(0.50 + 0.015*(partyAvgAGI-enemyAvgAGI), 0.15, 0.90)
```

Spark costs 5 MP and hits a single target with power 0.85 and a flat bonus of 5. Ice Spike costs 8 MP, with power 1.05 and a flat bonus of 8. Heal costs 6 MP and restores `floor(10+0.8*magicAttack)` HP, up to `maxHP`. Protection (P1) costs 8 MP and reduces damage from the next 2 hits by 25%. In P0, characters learn spells through their starting origin or from the instructor beside the Information Agency. Spark costs 20 G and requires INT ≥ 10, Heal costs 25 G and requires SPI ≥ 12, and Ice Spike costs 35 G and requires INT ≥ 16. P1 moves instruction to local spirit temples and retains previously learned abilities. Disable spells when the caster lacks sufficient MP. In v0.12.0, [paid lessons](skill-learning.md) require personal gold and potential and take five days for native skills or ten days for cross-class skills.

Enemy AI prioritizes self-healing at HP ≤ 30% if healing is available. Otherwise, if the enemy can cast a spell, it has a 40% chance to do so. In all other cases it uses a basic attack. Target the living opponent with the lowest fraction of HP remaining 70% of the time. For the other 30%, choose uniformly among living opponents. Use a seeded RNG so both decisions and damage are reproducible.

At HP = 0, a unit falls immediately and can no longer act. If the protagonist falls, the party loses and the protagonist’s life ends. In normal mode, the player may load a save. In P0, downed companions recover with 1 HP if the party wins. P1 adds optional permadeath. Victory awards the configured gold, potential and one loot roll for each enemy. Each standing permanent party member receives the full base potential, adjusted for personal traits. The protagonist can spend potential, and companions can train from P1 onward. Fleeing yields no loot. Resolve the outcome exactly once, even across multiple frames. The battle screen shows both sides' status, commands, action gauges, target selection and the last 8 log entries.

**P0 enemy data**

| ID | HP | ATK | DEF | MDEF | AGI | Potential | G | Drop |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| rat | 26 | 12 | 4 | 3 | 12 | 8 | 4 | Herb 25% |
| wolf | 44 | 18 | 7 | 5 | 15 | 14 | 6 | Wolf Hide 40% |
| bandit | 70 | 25 | 12 | 8 | 12 | 20 | 15 | Short Sword 15% |
| skeleton | 85 | 30 | 17 | 9 | 10 | 25 | 12 | Bone Fragment 50% |
| sentinel | 170 | 40 | 22 | 16 | 11 | 65 | 50 | Bronze Amulet 100% |

Use the derived enemy stats in the table directly, without applying the protagonist’s formulas again. Enemies default to 0 MP, a 5% critical hit chance and no fatigue. Ordinary low-risk encounters contain 1–2 rats or wolves, and high-risk encounters contain 1–2 bandits or skeletons. The sentinel fights alone. A starting protagonist should be able to handle one rat alone. Stronger foes call for companions, training and medicine.

<a name="en-10"></a>

## 10. NPCs, companions and relationships

Every NPC has a persistent identity and personal history. Track a stable ID, name, gender, age, origin, stats, HP/MP, occupation, current location, hometown, personality, `alignment`, affinity with the player (`affinity`, −100 to 100), status (`alive`, `party`, `travel` or `dead`), equipment, personal funds, relationships and memories. P0 generates 15 named NPCs for social interactions, with at least 2 recruitable adventurers in each town. Dedicated service providers such as shopkeepers are separate from those 15. P1 expands the population to 80–120 people and gives them personal lives.

Give each character 1 primary and 1 secondary personality trait. The choices are principled, profit-seeking, brave, cautious and loyal. The first conversation of the day grants +2 affinity. A gift grants +3 to +8 depending on preferences, once per day. A shared victory grants +3, and completing the NPC’s quest grants +8. Fleeing gives brave companions −2 and cautious companions +1. Each completed illegal quest gives principled companions −12, profit-seeking companions +3 and other companions −3. At affinity ≤ −30, the companion leaves after the outcome is resolved and returns to the nearest town. Prevent repeated clicks from farming affinity and record the reason for every change.

P0 recruitment requires a living NPC in the same town who is neither a dedicated service provider nor a member of another party. The player needs affinity ≥ 10 or must pay a one-time recruitment fee of 15 G. Principled NPCs refuse if the player’s alignment is below −25. The party can recruit up to 3 companions. They have full stats and abilities, fight in battle, and keep their own equipment on departure. Player quest items stay with the player. To keep quests accessible, P0 excludes random NPC deaths and relocation. In P1, roll for each NPC’s intent every 7 days. Options include work, travel, rest or taking a quest from another NPC. Movement follows roads and takes the stated travel time. Decisions must respect established relationships, housing, injuries and death. Batch updates on each daily tick are sufficient, without simulating every town in real time.

P1 romance and marriage require adults with mutual interest, affinity ≥ 70, interactions on at least 10 distinct dates, a home and no existing exclusive partner. NPCs independently accept or refuse based on affinity and values. After marriage, partners can continue adventuring, live together, disagree or separate. Relationship status is independent of party membership. Reserve optional children and succession for P2. Do not promise them for P0. In P1, a house costs 250 G in a village, 500 G in a town or 900 G in a city. Owners can rest for free and store assets. Going 60 consecutive days without contact lowers affinity without forcing a family storyline. In P2, players can explicitly choose an heir at the ending to begin a new life with the designated assets and historical records.

## 11. Alignment, regional reputation and law

Keep three independent measures. `alignment` ranges from −100 to 100 and reflects moral conduct. Each region tracks social trust through `regionReputation` from −100 to 100 and legal risk through `wanted` from 0 to 100. Track `underworldReputation` separately from 0 to 100. Clamp each value after changes. Rest alone cannot reset alignment.

| Event | Alignment | Regional reputation | Wanted level |
|---|---:|---:|---:|
| Complete a legal quest | +3 | +4 | 0 |
| Help a stranger (P1) | +5 | +3 | 0 |
| Complete an illegal quest | −5 | 0 | +15 if detected |
| Theft (abstract fictional event) | −6 | −8 if detected | +25 if detected |
| Breach of contract | 0 | −5 | +20 when the debt conditions are met |
| Voluntarily pay a fine | 0 | 0 | Clear the local wanted level |

P0 offers an abstract fictional crime event in town outside the black market, so players can unlock the black market without first accepting an illegal quest. Omit any real-world criminal instructions. Both success and failure cost 6 alignment points. The chance of detection is fixed at 50%. Success pays 10 G, and failure pays nothing. Allow one attempt per town every 3 days. A successful act still raises the wanted level if detected. Both legal and illegal activities must be financially viable, with ways to earn money outside the black market.

A regional wanted level of 20–49 triggers a warning on entering town. At 50–79, guards always stop the party on entry. Players can pay a fine or turn back along the previous road. P1 also allows detention or combat. At 80 or higher, guards stop the party and block ordinary tavern hand-ins until the player pays or leaves. The fine equals `3*wanted` plus outstanding local debts from broken contracts. Players who cannot pay may turn back and retain their wanted level. P0 adds no extra battle on the return trip. Reduce `wanted` by 5 for every 30 days without a new offense or outstanding debt. Regional wanted levels do not automatically carry over to other regions. Apply each offense’s relationship effects once when resolving the outcome. Show potential consequences before players take high-risk actions.

<a name="en-12"></a>

## 12. Items and the economy

Configure all items through `id`, `name`, `type`, `price`, `stackable`, `power`, `defense`, `magicPower`, `magicDefense`, `effects` and `tags`. Gold (G) uses nonnegative integers. Prevent duplication, negative transactions, sale of quest items and use of items the player does not own. The equipment slots are `weapon`, `armor` and `accessory`. Equipping an item moves it from the inventory to the character’s equipment, and unequipping it returns it to the inventory. Only consumables can be used as items in combat. Prices are fixed by default. P1 introduces fluctuations based on supply and demand.

| ID | Name | Purchase price (G) | Rules |
|---|---|---:|---|
| sword | Short Sword | 28 | ATK +10 |
| staff | Wooden Staff | 24 | ATK +3, magicPower +8 |
| iron_sword | Iron Sword | 95 | ATK +22 |
| cloth | Cloth Armor | 18 | DEF +4, MDEF +2 |
| leather | Leather Armor | 55 | DEF +11, MDEF +4 |
| charm | Bronze Amulet | 80 | DEF +3, MDEF +5 (rare drop, unavailable in shops) |
| potion | Healing Potion | 12 | HP +45 |
| ether | Ether | 15 | MP +25 |
| herb | Herb | 4 | HP +10 |
| wolf_hide | Wolf Hide | 10 | Trade good |
| bone | Bone Fragment | 8 | Trade good |
| salt | Sea Salt | 6 | Trade good available at the port |
| grain | Grain | 4 | Trade good |
| parcel | Quest Parcel | 0 | Bound to a quest, cannot be traded or discarded |
| relic | Ruin Fragment | 0 | Bound to a quest, cannot be traded |

In P0, every shop sells basic weapons, armor and medicine. The port sells salt, villages and towns sell grain, and `iron` and `frost` sell Iron Swords. For sellable items, the sale price is `floor(purchasePrice*0.5)`, with a minimum of 1 G. P1 applies a regional supply and demand multiplier of 0.7–1.5 and a regional reputation discount of up to 10%. The sale price in a town must always be lower than the purchase price there. Trading between towns may earn a profit. Starting supplies and travel funds must suffice for the first delivery quest. A delivery to an adjacent settlement should pay about 59 G, leaving roughly 51 G after 8 G in round-trip travel costs (4 days for a solo traveler), excluding combat. To prevent an early cash shortage from blocking progress, provide free emergency quest supplies at home once per P0 save. A player with less than 5 G and no Healing Potion can claim 10 G and 1 potion. Leaving and reentering must never reset the claim.

## 13. World events, exploration and life endings

Events consist of conditions, triggers, choices and outcomes. Use original writing for every event and store state in `eventFlags` and `eventHistory`. Events occur once by default. After failure or refusal, only events explicitly marked as repeatable can recur. Quests, rumors and biographies read the same event records. Generated text must never directly modify world state.

**Three original P0 events**

- **Setting Out.** After character creation, the player hears a rumor in Creekbridge Village about a missing mentor. The player can dismiss it without taking a mandatory quest and travel to any node.
- **Echoes of the Ancient Bell.** The first victory over the `sentinel` awards the Bronze Amulet, unlocks an achievement, adds a journal entry and triggers a rumor about the past. Play continues afterward.
- **The Night Watcher’s Request.** Once the player reaches reputation ≥ 20 in `river` and completes at least 3 legal quests, returning to White Oak Town triggers a one-time special treasure hunt. The player may decline. Use the quest template and a dedicated quest chest. Completion awards 100 G and a title. If all quest slots are full, hold the event until a slot opens.

P1 offers independent, optional life stories. Investigate the missing mentor, follow clues, meet an old friend and discover the truth. Follow the guardian spirits of the four directions by training at different temples, discovering another realm and choosing whether to protect or destroy it. With high reputation, take on a great calamity for the crown, then accept or refuse a royal honor. High black market reputation opens a struggle for control of an underground organization, with the option to betray it. Stories of friends and family cover bereavement, reunions and romance. Pursuing any of these paths costs time or opportunities, but participation is voluntary. World events select outcomes based on time, location, NPC survival, faction and completed flags. P1 event definitions may defer an event until conditions are met again, so players need not catch a single unannounced time window.

In P0, the protagonist’s death immediately triggers the fallen-in-battle ending. Players can retire outside combat in any town by selecting **End Adventure** and confirming again. On retirement, alignment ≥ 40 and reputation ≥ 50 in any region earn the title **Local Hero**. Alignment ≤ −40 and black market reputation ≥ 30 earn **A Name in the Shadows**. Otherwise, describe the character as a traveler, traveling merchant or another fitting role based on their life record. P1 adds endings for natural death, royal honors, leading the underground, protecting the world and destroying the spirit realm. An event the player may decline must never end the game automatically. After the ending, show a biography and statistics. Players can start a new save or load a separate earlier one. Keep completed saves unchanged unless the player explicitly chooses succession mode (P2).

The biography must include at least the character’s name, origin, age, days elapsed, successful and failed quest counts, explored locations, boss victories, highest reputation, alignment, assets, notable companions, life events and the reason for the ending. Build it from the actual event log. A sample biography might read, “At eighteen, I left Creekbridge. Over two years I completed seventeen quests and crossed the northern frontier with two companions. At last I laid down my sword in White Oak Town.” Never invent marriages, achievements or deaths.

## 14. Interface and player experience

Use an original retro PS1-era JRPG style, with low-resolution pixel scenes, hand-drawn maps, parchment-colored panels and simple character illustrations. Do not use the reference game’s screenshots, music, character art or names in the release. P0 may use procedurally drawn graphics and original placeholder assets. Replacing images must leave game logic intact. A 960×540 logical canvas with proportional scaling is recommended. Adapt the interface to desktop screens and phones in landscape orientation. Use Chinese for player-facing text and English for data IDs. Default to silence or original sound effects and offer volume controls. Target at least 30 FPS in a typical desktop browser. Separate game logic from rendering.

**Screen routes and minimum required interactions**

| Screen | Required content and interactions |
|---|---|
| title | New game, continue, load, settings |
| create | Name, origin, stat preview, confirmation |
| world | Nodes, roads, party, travel preview, journal |
| town | Facility entrances, return to map, regional information |
| tavern | Quest list, acceptance, reporting, recruitment, dismissal |
| shop | Buying and selling, item descriptions, stock and balance |
| training | Trainee, stat, cost in gold, potential and days, confirmation |
| info | Quest clues, spell instruction |
| square | NPCs, conversations, relationships, abstract crime choices, fines |
| dungeon | Map and fog of war, movement, interactions, stairs, exit |
| battle | ATB, character commands, targets, log, victory, defeat and retreat |
| journal | Quest status, countdowns, clues, targets that can be located on the map |
| party | Members, stats, equipment, spells, inventory, medicine use |
| ending | Final biography, statistics, main menu |

Keep the calendar, age, gold and current location visible at the top of the HUD. Allow the party panel to collapse. Use color to flag urgent quests in the journal and display exact deadlines. Every disabled button must explain why its action is unavailable. Ask for a second confirmation before major irreversible actions such as abandoning a quest, undertaking long-term training, retiring or overwriting a save. Display errors in Chinese and support both keyboard and touch input. Opening a modal must pause any combat logic that requires a pause. When the browser returns from the background, do not fast-forward through missed frames.

<a name="en-15"></a>

## 15. Software architecture and data contracts

By default, separate pure game rules from rendering. The following directory structure is recommended.

```
src/
  core/          types.ts, rng.ts, state.ts, commands.ts, eventBus.ts, invariants.ts
  systems/       time.ts, travel.ts, quests.ts, economy.ts, progression.ts,
                 dungeon.ts, combat.ts, npc.ts, law.ts, events.ts, ending.ts
  content/       world.json, items.json, enemies.json, npcTemplates.json,
                 quests.json, dungeons.json, events.json, balance.json
  ui/            screens/, components/, canvas/, input/
  persistence/   save.ts, migrations.ts
  tests/         unit/, integration/, e2e/
  main.tsx
```

Use GameState as the single source of truth. All screens read state and dispatch commands. Validate the command → deduct costs and update state → emit domain events → run dependent systems → log the result → save when safe. A failed command must leave the entire state unchanged. Process time events and quest settlement as transactions so that repeated UI renders cannot grant rewards twice. At startup, validate content for unique IDs, valid references, a connected map, and nonnegative item costs.

The core TypeScript interfaces below illustrate the design. Complete them during implementation.

```ts
type ID = string;
type QuestStatus = 'offered'|'accepted'|'objectiveComplete'|'reported'|'expired'|'abandoned';
type Stats = { STR:number; AGI:number; INT:number; SPI:number };
type Location = { kind:'town'|'dungeon'|'travel'; nodeId:ID; floor?:number; x?:number; y?:number };
interface Actor {
  id:ID; name:string; birthHour:number; origin:ID; stats:Stats;
  hp:number; mp:number; fatigue:number; potential:number;
  equipment:Partial<Record<'weapon'|'armor'|'accessory',ID>>;
  spells:ID[]; location:Location; alive:boolean;
}
interface NPC extends Actor {
  homeNodeId:ID; personality:string[]; alignment:number; affinity:number;
  gold:number; role:string; status:'alive'|'party'|'travel'|'dead';
  relationships:Record<ID,number>; memory:ID[];
}
interface Quest {
  id:ID; templateId:ID; issuerId:ID; originNodeId:ID; targetNodeId:ID;
  targetNpcId?:ID; targetEntityId?:ID; itemId?:ID; quantity:number;
  status:QuestStatus; risk:number; illegal:boolean; progress:number;
  offerExpiryHour:number; acceptedHour?:number; deadlineHour?:number;
  rewardGold:number; rewardXP:number; reimbursement:number;
  discovered:boolean; settled:boolean;
}
interface GameState {
  schemaVersion:number; seed:number; rngState:number; worldHour:number;
  player:Actor; npcs:Record<ID,NPC>; partyIds:ID[]; gold:number;
  inventory:Record<ID,number>; questItems:Record<ID,{questId:ID;itemId:ID;count:number}>;
  alignment:number; regionalReputation:Record<ID,number>;
  wanted:Record<ID,number>; debts:Record<ID,{regionId:ID;amount:number;createdHour:number;escalated:boolean}>;
  underworldReputation:number; quests:Record<ID,Quest>;
  dungeonState:Record<ID,unknown>; marketState:Record<ID,unknown>;
  location:Location; travel?:TravelState; combat?:CombatState;
  eventFlags:Record<ID,boolean>; history:HistoryEvent[];
  ending?:{type:string;hour:number;reason:string};
}
```

TravelState must store at least path, edgeIndex, edgeElapsedHours, encounters rolled in advance for each segment, whether settlement has occurred, and the origin and destination. CombatState must store at least the runtime stats of both sides, HP/MP/ATB, readyQueue, guard state, encounter source, combat log, outcome, and settled. HistoryEvent stores a unique id, hour, type, subjectIds, locationId, and payload. Use a single serializable seeded PRNG for all random gameplay choices, such as xorshift32 with seed=0 mapped to a nonzero default. Give UI animations their own RNG so they cannot affect the rules engine’s RNG. The same seed and command sequence must reproduce the same game results.

The recommended public commands are NEW_GAME, TRAVEL_TO, CONTINUE_TRAVEL, RETREAT_TRAVEL, ACCEPT_QUEST, DELIVER_QUEST_ITEM, REPORT_QUEST, ABANDON_QUEST, BUY_ITEM, SELL_ITEM, EQUIP_ITEM, UNEQUIP_ITEM, USE_ITEM, TRAIN_STAT, REST, TALK, RECRUIT, DISMISS, QUERY_INTEL, LEARN_SPELL, PAY_FINE, ABSTRACT_CRIME, MOVE_DUNGEON, INTERACT, COMBAT_TICK, COMBAT_ACTION, and RETIRE. Each command returns `{ok, errorCode?, events}`. Invalid commands must leave state and rngState unchanged. Reject town commands that are unavailable during combat or travel.

The events shared across systems are TimeAdvanced, DayPassed, Arrived, BattleStarted, BattleEnded, EnemyDefeated, ItemAcquired, QuestAccepted, QuestProgressed, QuestReported, QuestExpired, StatTrained, RelationshipChanged, CrimeDiscovered, NpcDied, and EndingReached. Process dependent handlers in a fixed priority order and deduplicate events by unique transaction ID so that an event cannot keep triggering itself.

For P0, use browser localStorage with 3 manual slots and 1 autosave slot. Allow manual saves in safe states, either in town or in a dungeon outside combat, with no travel underway. Autosave after travel or combat concludes successfully and the game returns to a safe state, when the player reports a quest, and when the player trains. Keep autosaves separate from manual slots and never overwrite an existing manual save automatically. Store schemaVersion, the content version, game state, and a timestamp. Support JSON export and import with format validation. Display an error for a corrupt save without clearing other slots, and reject unknown versions. Plan to expand storage with IndexedDB. P0 must prevent saves during combat or travel. On exit, tell the player clearly that play will resume from the most recent safe save. Loading must never grant an existing reward again.

## 16. Development milestones (feature acceptance takes precedence over line counts)

| Stage | Deliverables |
|---|---|
| M0 Project foundation | A runnable project with types, configuration loading, a seeded RNG, a command bus, state validation, and a testing framework |
| M1 Basic economic loop | Character creation, map, travel, time, towns, delivery quests, handoffs, shops, and saves. Start with an encounter-free test route. |
| M2 Combat and dungeons | ATB, enemy AI, medicines, equipment, escape and death, two dungeons, resuming travel after encounters, and loot |
| M3 Foundations for different life paths | Training, companions, all P0 quests, relationships, alignment and regional law, the black market, events, and a retirement biography |
| M4 Full P0 acceptance | Complete all 5 towns, 2 dungeons, 15 NPCs, 6 templates, and every screen. Run automated tests and play through the game manually from a new save. |
| M5 P1 | NPC schedules, aging and natural death, housing, romance and marriage, quest chains, four regions, spirits and advanced training, and more endings |
| M6 P2 | Five regions, about 24 towns, 18 dungeons, family and succession, extensible content packs, balance adjustments, and improved art |
| M7–M8 P1/P2 expansions | NPC crime, dynamic dungeon monsters, personal events, and more equipment, skills, and enemies (Section 19) |
| M9 P3 | Random worlds, cultures, countries, organizations, order and chaos, security, and world events |
| M10 P4 | World evolution, warfare, endgame crises, and postwar reconstruction |

Keep the game runnable throughout M1–M4. Implement the core rules while art is still in production. A 30–90 minute P0 session should let the player experience a progression cycle, one dungeon, and one alternative path, with the option to keep playing. P1 and P2 can be reviewed separately. Both must preserve P0 stability.

<a name="en-17"></a>

## 17. Minimum coverage for acceptance and automated tests

1. **New game.** Create a warrior with a fixed seed. Verify the starting 120 G, stats, location, and items. Starting again with the same seed must produce the same NPCs and quests.
2. **Travel.** With no encounters, home → oak takes 48 hours, costs a solo traveler 4 G, and ends at the correct node. Simulate an encounter and resume from the midpoint. Verify that no time or fare is charged twice.
3. **Quests.** Accept a delivery, hand the parcel to the recipient, and return to report. Remove the quest parcel correctly and pay the reward exactly once. A second report must fail and leave state unchanged.
4. **Deadlines.** Allow a report at deadlineHour. At deadlineHour+1 the quest must be expired. A single training session spanning several days must also trigger expiry and create the debt only once.
5. **Progression.** Victories and quests award personal potential without automatic level gains. With enough potential and gold, training raises the chosen stat by +1 and takes 120 hours. Insufficient resources must cost neither money nor time.
6. **Shops.** Buying, selling, equipping, and unequipping must never duplicate items. Quest items cannot be sold, balances must stay nonnegative, and recalculating derived stats must never restore HP for free.
7. **Dungeons.** Walking into a wall costs no time. All stairs and exits must be reachable. Saving and reloading after opening a chest must never regenerate its contents. Quest monsters are excluded from regular respawns.
8. **ATB.** Pause when a character is ready for input. Check damage reduction while guarding, healing caps, MP requirements, and target reselection if a target dies. A successful escape grants no rewards. Resolve an enemy victory only once.
9. **Companions.** Recruits must appear in battle. A companion who reaches the departure threshold leaves only once. Limit the party to 4 members. Upright characters must refuse to join a player who has committed serious misdeeds.
10. **Law.** A detected crime affects the wanted level in its own region independently of other regions. Verify that guards intercept the player correctly. Payment clears local debt and the local wanted level together and leaves a nonnegative balance. Turning back must never trigger an endless loop of guard encounters.
11. **Black market.** Repeated misdeeds can unlock access. Completing an illegal quest reduces alignment, changes companion affinity, and improves underworld reputation. Pay out only once.
12. **Saves.** After saving in a safe state and reloading, compare the world clock, gold, NPCs, quests, dungeons, and RNG. A corrupt file must never overwrite a valid save. The simulation stops when the game reaches an ending.
13. **Economy.** At least one low-risk starting delivery must be profitable without extra combat. Players can spend the proceeds on training or medicine. A penniless player can claim one-time assistance and cannot collect it repeatedly.
14. **Nonlinear play.** Players must be able to travel, fight, complete quests, train, and retire without starting the mentor storyline. The black market and lawful paths must each work independently.
15. **UI.** Every visible button works, errors explain the cause, and players can use the interface in landscape mode on a phone. ATB must pause when the browser moves to the background. All content must be accessible offline.
16. **P1 checks.** Cover aging across a year boundary, appropriate quest failure or substitution after an NPC dies, relationship and marriage requirements and refusals, home storage, a biography after natural death, and mutually exclusive endings.

For final P0 acceptance, play through three routes manually. **Route A** — Start a new game → earn money on a delivery → train → recruit a companion → explore a cave → defeat monsters → sell the loot → report the quest → retire. **Route B** — Start a new game → trigger an abstract crime event → face a regional wanted level and a fine → unlock the black market → undertake an illegal quest → lose companion affinity → retire. **Route C** — Enter a high-risk dungeon → retreat or die in battle → reload a manual save and continue. All three routes must work without a mandatory storyline. During implementation, report the actual number of tests passed, coverage gaps, and steps to reproduce the results. Never claim a test passed unless you ran it.

## 18. AI implementation guidelines and delivery checklist

- The default project commands are `npm install`, `npm run dev`, `npm run build`, and `npm test`. Use Vitest for unit and integration tests and Playwright for browser workflows when available. If the environment lacks any of these tools, state which commands can actually run. Lock all dependency versions. The core simulation must run independently of cloud services.
- Deliver the source directory, a complete dependency list, a lockfile, game data in JSON, tests, original or procedurally generated assets, a README covering setup, controls, current scope, known issues, and future plans, and compiled output when the environment supports it.
- Resolve rule conflicts in descending order of precedence. P0–P4 scope > state invariants > explicit module rules > sample data > art style. For unspecified details, choose the simplest working implementation and document it in the README.
- Runtime generative AI is optional. Use state machines and weighted decisions for NPCs and event templates for narrative. An optional LLM dialogue system may only read actual game data and generate text for display. It must never modify game state directly.
- If the scope must shrink, preserve the complete core gameplay loop first, then reduce the amount of content or the complexity of the art. Training, time, quests, and ATB must remain interactive.

### Starter prompt to copy into a coding AI

> Read the entire attached GDD v1.1 for *Odyssey — An Adventurer’s Life*. Your task now is to develop the game. Move on from design work to implementation. Inspect the current project, environment, and existing code first, then create the necessary project files. Implement P0 in order from M0 through M4, keeping the game runnable at each stage. Default to TypeScript + Vite + React + Canvas 2D. Use original placeholder assets and avoid dependencies on external AI APIs. Use a fixed seed, data-driven rules, and a single source of truth for state. Prioritize a complete playable loop. Create a character → travel on the map → accept a quest at the tavern → make the delivery → collect the reward → train → recruit a companion → fight an ATB battle in a dungeon → experience the consequences of alignment and wanted levels → save → retire or die in battle. Run the build and tests, fix failures, and deliver the source, run commands, implementation checklist, test results, and outstanding work. Code snippets, visual mockups, or plans alone are insufficient. Never fabricate test results. Leave P1–P4 for later development until P0 has passed all acceptance checks. Use Section 19 as the specification for future expansions and only claim features that have been implemented.

<a name="en-19"></a>

## 19. Expansion specifications (new in GDD v1.1, P1–P4)

This chapter turns the nine future features requested by the user into implementation requirements. The original P0 rules remain in force. Work on new features must never hold up the prototype. P1 deepens individual interactions and dungeon AI. P2 expands the content. P3 introduces random worlds and political and social simulation. P4 adds world evolution and endgame crises. All counts and values below are configurable starting points. They have yet to be implemented and tested for balance. Once an expansion feature is enabled, the corresponding rules in this chapter take precedence over earlier versions of those rules.

### 19.1 P1 · Social consequences of attacking or stealing from NPCs

- NPCs in the social simulation have their own stats, equipment, inventory, money, hometown, alignment, relationships, occupation and life status. In P1, service providers such as merchants the player can interact with also become individual entities. Each NPC has finite resources. Keep personal assets separate from the assets of any shop they operate.
- The NPC detail screen offers conversation, trade, gifts, recruitment, duels, theft, threats and attacks. Show which actions are available and their potential consequences based on the location, relationship, NPC status and local laws. Record duels and illegal attacks separately. Only living NPCs within reach can be targeted. By default, town commands cannot directly target allies in the current battle.
- Resolve theft with a single fictional RPG stat check, without simulating real-world techniques. Use `successChance=clamp(0.45+0.012*(player.AGI-target.AGI)+0.003*pickpocketSkill-0.20*security/100,0.05,0.90)`. Roll separately for detection based on town security, the NPC’s alertness and the presence of witnesses. One attempt may transfer a single non-quest item the target owns or a portion of their gold. Apply both the debit and the credit in one atomic transaction. A failed attempt creates no assets. Each attempt takes 1 hour. After a failure, impose a 24-hour cooldown for that target to prevent repeated attempts at no cost. Until P1 includes the town security system, use `security=50`.
- An attack starts an encounter in the existing ATB system. The victim may fight back, flee, call for help or surrender according to their stats and personality. If the incident is discovered, guards may join the next battle, detain the player or issue a warrant. Victory need not kill the victim. A nonlethal duel leaves the target with at least 1 HP. In an illegal fight, the combat outcome determines whether the victim dies. Existing rules apply if the protagonist loses. Looting can transfer only eligible assets the target actually holds. It must never replenish the target’s inventory.
- Record each `CrimeIncident` with `id`, `actorId`, `victimId`, `townId`, `jurisdictionId`, `type`, `severity`, `hour`, `witnessIds`, `discovered` and `resolved`. Suggested severity values are 15 for theft, 30 for robbery, 40 for assault and 80 for homicide. Moral alignment changes independently of detection. Upon discovery, record changes to the wanted level, regional reputation and the attitudes of relatives, friends and affiliated factions. Apply each consequence only once per incident. Undetected acts must never become common knowledge without a plausible reason.
- NPC deaths persist permanently. News reaches partners, relatives, friends, employers and affiliated organizations after a plausible delay. Their reactions depend on their relationships with the deceased. Recheck whether targets of accepted quests, including missing-person and escort quests, are still alive. Configurable outcomes include assigning a substitute, delivering an inheritance, failing the quest or explicitly cancelling it. When an operator dies, suspend the facility until a successor can take over within 7–30 days. Essential services must never all disappear permanently. Important NPCs cannot return to life without a reason. The story may protect designated characters if the game clearly identifies that protection. Ordinary NPCs have no such protection by default.
- Retain P0’s `ABSTRACT_CRIME` only for compatibility. When this module is enabled, replace it with commands that target individual entities to prevent duplicate rewards. Add the commands `STEAL_FROM_NPC`, `ASSAULT_NPC`, `DUEL_NPC`, `THREATEN_NPC`, `SURRENDER` and `LOOT_NPC`. Add the domain events `CrimeCommitted`, `CrimeDiscovered`, `NpcInjured`, `NpcKilled`, `OwnershipTransferred` and `NpcRoleVacant`.

### 19.2 P1 · Dynamic dungeon monsters and stealth

- Each valid exploration action advances `dungeonTurn` by one. Invalid moves, reading menus, switching to the background and refreshing only the interface leave monsters in place. Resolve the player’s move or interaction, check for contact, determine active monsters’ intentions in stable ID order, resolve conflicts over cells, check for contact and combat again, then advance time by 1 hour and process relevant events. If an earlier step starts combat, suspend the remaining exploration steps. Only one battle may start per turn. Dungeon monsters take no extra turns during combat. Existing combat time costs still apply.
- Keep monster entities separate from their templates. Each has `id`, `templateId`, `floor`, `x`, `y`, `hp`, `state`, `homeCell`, `patrolRoute`, `lastKnownPlayerCell`, `alertTurns`, `factionId`, `alive` and `respawnHour`. Save deaths, positions, pursuit states and RNG state. In P1, leaving a floor suspends its grid simulation. Apply any respawns that have come due when the player reenters. Avoid simulating the whole world second by second.
- The state machine progresses from dormant → patrol → alert → pursue → search → return. Monsters with low health or a timid temperament switch to fleeing. Monsters that live in groups may alert nearby members of their kind. Suggested defaults are a sight range of 5 cells with Bresenham line-of-sight checks, a sound radius of 3 cells, 4 turns spent searching after losing the target and a territory radius of 8 cells. Configure movement speed as one cell every N turns. Resolve competing moves by stable ID priority. Monsters cannot pass through walls or occupied cells, or teleport between floors.
- Use BFS or A* for pathfinding. Monsters unable to reach a target return home or stay in place. Resume the exploration state after combat. Sneaking reduces the range at which enemies detect the player and takes 2 hours per cell by default. Players may observe enemy intentions without gaining access to hidden information in unexplored areas. Hostile monster factions that meet may fight a simplified battle. Record the outcome without awarding the player a direct reward.
- Dungeon layouts may remain fixed. P2 may add dungeons generated from a seed. Preserve a viable route to the exit and safeguards for retreat. A player must never spawn in a trap with no escape. Add `TOGGLE_SNEAK` and `WAIT_DUNGEON`. Retain ATB combat and do not introduce real-time action combat.

### 19.3 P2 · More equipment, items, spells and physical skills

The suggested totals for a complete P2 release, including existing content, are 70 pieces of equipment, 45 non-equipment items, 30 spells, 25 physical skills, 50 distinct enemy templates beyond simple recolors and 18 dungeons. Implement at least 3 representative examples in each category to verify the rules before adding data in bulk. Reduce the counts if necessary while keeping the mechanics fully functional.

- **Equipment.** Include one-handed and two-handed swords, axes, spears, bows, daggers, war hammers and staves. The slots are head, body, hands, feet, main hand, off hand and accessory. Two-handed gear occupies both weapon slots. Shields increase block chance. Configurable requirements may include stats, skills and culture. Quality tiers are common, fine, rare, epic and relic. Durability is optional and disabled by default. Migrate the legacy `weapon`, `armor` and `accessory` slots to main hand, body and accessory respectively, without losing or duplicating items.
- **Items.** Include healing and recovery items, food, antidotes, scrolls, keys, trade goods, crafting materials and relics. Item templates define `stackLimit`, `weight`, `rarity`, `effects`, `requirements`, `tags` and `sellable`. Each unique relic has an `instanceId`, a recorded source and exactly one owner. Keep quest items separate. Inventory weight limits are optional and leave P0 unchanged by default.
- **Physical skills.** Include combinations, heavy strikes, armor breaks, sweeps, blocks, counters, taunts, thrusts, ranged shots and disarms. Characters learn through training, mentors, practical experience or books, with no permanent class restriction. The expanded rules add a stamina pool (SP). The defaults are `maxSP=20+2*STR+AGI`, 5 SP restored by a basic attack and a full refill after resting. All are configurable. Skills consume SP. Measure cooldowns in actions and never process them per frame.
- **Schools of magic.** Include fire, ice, lightning, nature, holy, shadow, summoning, healing and support. A shared effect interpreter handles attacks, healing, status effects and summoning. Elemental resistance ranges from −50% to 75%. Multiply damage by `1-resist` and round down. Explicit tags grant immunity. Status effects include poison, burn, freeze, silence, bleeding, armor break and shields. Decrease remaining duration at the end of the affected character’s action. Configure each stacking rule as `refresh`, `stack` or `replace` and specify a maximum stack count. Summons count toward combat capacity or a separate summon limit, which defaults to 1. Remove temporary entities at the end of combat.
- **Skill definitions.** A `SkillDef` contains `id`, `name`, `kind`, `requiredStats`, `requiredTags`, `learnCost`, `resourceType`, `resourceCost`, `cooldown`, `targetMode`, `effects` and `aiWeight`. Each effect must explicitly define `target`, `power`, `duration`, `chance` and `stackRule`. Spells and physical skills share ATB, target validation, resource consumption and event resolution. Every described effect must work in play.
- Configure loot, shop stock, equipment requirements, skill prerequisites and damage formulas through data. Add simulations to test the economy and combat. Give high-tier gear costs and specific uses beyond straightforward increases in stats.

### 19.4 P2 · Enemy ecology, combat AI and encounter composition

Enemy groups include beasts, humanoid bandits and mercenaries, undead, monsters, elementals and constructs, fantasy creatures, otherworldly beings, and special hostile adventurers and bosses. Each group may have multiple templates. Add `habitatTags`, `factionId`, `behaviorProfile`, `resistances`, `skills`, `lootTableId`, `threatCost`, `morale` and `movementProfile` to templates. Each habitat and dungeon floor has its own encounter table. For example, wolves prefer to surround their prey, skeletons are immune to poison, fire elementals resist fire but are weak to ice, trolls regenerate, ghosts resist basic attacks, bandits may surrender, and hostile adventurers carry gear and skills suited to their professions.

Select enemy combinations by weighted draws using the region’s fixed danger rating and `threatBudget`. Do not scale encounters automatically to the protagonist’s level. Keep the existing limit of 4 enemies per battle. Increasing that limit requires separate acceptance testing. Bosses may switch tactics between phases. Each phase triggers once and must play out consistently after reloading a save. Never force an instant kill without warning. Enemy AI chooses legal actions according to behavior weights and falls back to basic attacks or defense when resources run low. Enemies with low morale may flee or surrender. Grant rewards only once per outcome. Monster reproduction, migration and attacks on towns belong to P3/P4. P2 does not require individual simulation of every monster in the world.

### 19.5 P3 · Random world maps and world generation

At the start of a new game, offer the existing fixed map in Classic World or a Random World. Random world sizes are Small (12–16 towns), Standard (24–36 towns) and Large (48–64 towns). Standard is the recommended default. Aim for roughly 70% as many dungeons as towns. Retain the node-and-edge map instead of switching to a seamless 3D world. Players can enter a `worldSeed` or let the game generate one. Derive independent RNG streams from `worldSeed` for terrain, roads, countries, NPCs, dungeons and events. Rendering the interface or changing the call order for new content must never alter existing maps.

Generate the world in six steps. ① Set normalized 2D coordinates, terrain and climate zones. ② Place settlements (villages, towns, cities and ports) and dungeons. Put ports by water and mining towns near mountains. ③ Build a minimum spanning tree to connect all locations, then add 20–40% more roads as optional routes. ④ Assign regions, cultures, countries, political borders and resources. ⑤ Assign NPCs, facilities, markets, quest templates and regional danger ratings. ⑥ Choose a safe starting point and validate the world. On failure, retry with a deterministic `attemptSeed`. Limit generation to 20 attempts, then fall back to the validated classic map and inform the player. Never retry indefinitely.

The starting town must have an inn, a shop, a profitable low-risk delivery quest and at least one safe neighboring town. Every major faction needs at least one town. Every dungeon entrance must be reachable, and islands must have shipping routes. Reject dangling references, negative travel costs and unreachable mandatory objectives. Danger may vary across the map independently of the protagonist’s level. Save the full map snapshot, `generatorVersion` and `worldSeed`. Only generate a world when starting a new game. Loading a save restores its map without regenerating it or automatically converting an older save to a random world.

### 19.6 P3 · Cultures, countries, organizations and the order–chaos axis

Keep four concepts distinct. Ethnicity and culture describe identity and customs. Countries govern territory and law. Organizations are membership networks such as guilds, religious orders and merchant associations. The order–chaos axis describes values ranging from order through neutrality to chaos. Ethnicity is independent of biological species, nationality and moral character. Culture influences names, language, clothing, traditions and cultural events. Configure stat differences through specific origins or training only. Never assign a mandatory moral label to an ethnic group. NPCs can live abroad, join international organizations or change citizenship.

- A `Culture` defines `id`, `name`, `namingPool`, `languages`, `customs` and `startingPerks`. A `Country` defines `id`, `name`, `capitalNodeId`, `memberTownIds`, `government`, `lawProfile`, `treasury` and `diplomacy`. A `Faction` defines `id`, `name`, `type`, `orderChaos`, `territoryIds`, `memberIds` and `reputationRules`. A `TownState` defines `ownerCountryId`, `cultureMix`, `security`, `unrest`, `population`, `prosperity`, `garrisonStrength` and `marketModifiers`.
- Keep `alignment` as the good–evil axis in `[-100,100]`. Add `orderChaos` in `[-100,100]`, with −100 for chaos and +100 for order. Order need not imply good, and chaos need not imply evil. Keeping promises and upholding institutions favor order. Challenging institutions and pursuing autonomy favor chaos. Whether an action harms innocent people is a separate question. Track `reputation` in `[-100,100]` for each country and organization, along with `membership` and `rank`. Track diplomatic attitudes separately in `[-100,100]`. Keep all these values independent of the existing regional reputation system.
- Examples include a lawful good order of knights protecting civilians, a lawful evil authoritarian religious order, a chaotic good company of free adventurers and a chaotic evil band of raiders. These describe organizations and must never become ethnic stereotypes. Countries can be friendly, neutral, hostile, at war or under a truce. P3 may use fixed diplomacy or infrequent changes driven by events. P4 introduces the full warfare system.
- Countries set taxes and fees, manage guards, define contraband, determine jurisdiction over warrants and restrict entry. Organizations offer exclusive quests, facilities and skills. By default, warrants spread across borders only through diplomatic or extradition events. Preserve the legacy regional `wanted` field until an explicit migration to jurisdictions. During migration, deduplicate by case ID and keep the highest severity per case to avoid charging the same fine more than once.

### 19.7 P3 · Town security, unrest and public order

Both `security` and `unrest` range from 0 to 100. They are related but can vary independently. Use the same bounds for prosperity (`prosperity`, 0–100) and garrison strength (`garrisonStrength`, 0–100). Security measures the town’s ability to enforce the law and defend itself. Unrest reflects public discontent, social conflict and disorder. Towns start with default values of 70/20/50/50 for security, unrest, prosperity and garrison strength respectively, adjusted for geography, politics and the economy.

Example daily updates are `security=clamp(security+0.04*(garrisonStrength-security)+patrolEffect-crimeImpact-raidImpact,0,100)` and `unrest=clamp(unrest+0.02*(50-prosperity)+foodShortage+oppression+warImpact-0.03*security-aidEffect,0,100)`. Keep fractional values internally and display whole numbers. The day’s events supply the modifiers, which default to 0. Sum incident severities for the daily `crimeImpact` and cap the total at 8 to prevent excessive changes in one day. Low security increases crime, illegal quests and trade route risks. High unrest drives up prices and makes refugee movements, protests and riots more likely. Military crackdowns can raise security and unrest at the same time.

Security bands are 0–24 collapsed, 25–49 dangerous, 50–74 stable and 75–100 tightly guarded. Unrest bands are 0–24 calm, 25–49 discontent, 50–74 turmoil and 75–100 crisis. Thresholds affect only event weights or explicit rules. Repeatedly crossing a threshold must never grant repeat rewards. Low security reduces guard support and increases bandit quests. High unrest can trigger events that suspend services, reduce merchant stock or prompt residents to move. Players can influence these values through donations, escort work, raids against hostile groups, running businesses or supporting rebellions. Track whether each crime has been discovered. An undiscovered incident cannot directly raise the player’s wanted level. To keep setbacks from permanently blocking progress, provide ways for towns to recover, alternative services nearby and at least one way for the player to survive.

### 19.8 P1/P3/P4 · Additional personal and world events

Each event template defines structured conditions, weights, cooldowns, choices, effects and follow-up events. Event records identify the subject, location, cause, affected entities, expiration time and status. Filter candidate templates once per daily tick. Avoid checking every template for every resident. Under normal conditions, limit major personal events to one per person every 30 days. At most 2 new major town events may begin worldwide each day, except for crises and mandatory resolutions. Events outside the player’s view change the actual world state. Players learn of them through rumors, notices and letters. Never attribute experiences to the player that did not occur.

Personal events include birthdays, illness and injury, reunions with old friends, companion disputes, romance and marriage, betrayal, inheritance, career changes, becoming wanted, disappearances, revenge, family requests for help, mentorships and the rise of rivals. Players may defer a choice, decline to participate or delegate to someone else. If an event’s target dies, cancel the event, replace the target or trigger a follow-up. Implement at least 12 templates in P1.

World events include harvest failures, booms, epidemics, severed trade routes, rising bandit activity, monster migrations, refugee movements, coups, territorial disputes, wars and truces, religious conflicts and town reconstruction. Implement at least 12 templates in P3, triggered by world conditions. P4 adds chains of events across towns. For example, a failed harvest causes shortages, grain prices rise, unrest grows, and quests appear to escort caravans or deliver grain. A player or NPC who completes one can ease the shortage. Each chain needs a way to mitigate its effects and a limit on escalation. Resolve wars in weekly ticks using national strength, town adjacency, supplies and random event draws. A town retains its ID when ownership changes. Quests record changes to applicable law, and towns can rebuild after a war. World events can occur in the protagonist’s absence.

### 19.9 P4 · Endgame crises

An endgame crisis is an optional, evolving disaster on a global scale. It requires neither a mandatory storyline nor a fixed final boss. When creating a game, set `crisisMode` to `off`, `one` or `randomMultiple`, with `one` as the default. The earliest signs can appear in game year 5, with a full outbreak no earlier than year 8. These dates are configurable and independent of player level. World conditions and a separate RNG stream determine when a crisis occurs. Players may also choose to meet trigger conditions early, with a clear warning. By default, only one crisis may be active at a time to prevent uncontrolled chain reactions.

The four prototypes are the Chaos Rift (otherworldly invasion and spreading corruption), Undead Scourge (awakening tombs and the spread of undead), Imperial Conquest (international wars and towns changing hands) and Ancient Dragon Awakening (monster migrations and attacks on towns). Each crisis has five phases, progressing from omens → outbreak → expansion → decisive battle or decline → reconstruction. Each definition includes trigger conditions, source node, crisis faction, threat level, expansion rate, target weights, mitigation conditions, available quests and ending flags.

- `threat` ranges from 0 to 100. Resolve growth, expansion, defense and mitigation weekly, selecting neighboring towns directly connected by a road or shipping route. The recommended limit is 1 newly affected town per week. Expansion favors towns with lower security near the source of the crisis. Defenses, supplies and successful quests offset growth. Affected towns can be `normal`, `threatened`, `occupied`, `ruined` or `recovering`. A `ruined` town remains on the map as a site that can be rebuilt. By default, the crisis must leave at least one town available as a refuge.
- Countries and organizations independently deploy troops, raise funds, form alliances and offer quests. Simulate outcomes outside the player’s view using the participants’ strength and resources. Players can attack the source, escort refugees, provide supplies, organize defenses, join the crisis faction where applicable, profit from the turmoil, move to safety or retire. NPC efforts alone may overcome a crisis. The world may also suffer defeat, fragment or face a prolonged recovery.
- Resolving a crisis leaves the player free to continue the same life. The biography records deeds or indifference according to the player’s actual conduct. Defeat ends the game only if the protagonist dies or the player explicitly chooses an ending. With crises disabled, the entire original life cycle remains playable. Crises, national wars and town events share the same time and event systems. Apply any given loss only once.

### 19.10 Expansion data and implementation order

The proposed modules are `npcInteractions.ts`, `crime.ts`, `dungeonAI.ts`, `skills.ts`, `effects.ts`, `worldgen.ts`, `politics.ts`, `townSimulation.ts`, `worldEvents.ts` and `crisis.ts`. Add content tables in `cultures.json`, `countries.json`, `factions.json`, `skills.json`, `encounters.json` and `crises.json`. Use versioned migrations to add `worldSnapshot`, `generatorVersion`, `rngStreams`, `crimeIncidents`, `orderChaos`, `factionReputation`, `townStates`, `countryStates`, `activeWorldEvents` and `crisisState` to `GameState`. Extend `Actor` with `skills`, `sp`, `statusEffects`, `cultureId`, `citizenshipId`, `factionMemberships` and `inventory`. Reuse the existing combat, time and quest systems.

The recommended sequence starts with M7 (P1), covering crimes against specific NPCs, dungeon AI and personal events. This work may proceed on a separate branch alongside M5. In M8 (P2), which can run alongside M6, implement the unified effect engine, then equipment and skills, enemy ecology and finally large-scale content additions. In M9 (P3), implement world snapshots and generation, countries, cultures and alignment, then town security and markets, followed by event chains. In M10 (P4), implement the crisis state machine, autonomous national responses, crisis expansion and reconstruction across the world, then endgame records. Enable each feature only when its prerequisites are complete. Never present an empty interface as working functionality. Use feature flags to isolate stages. Older saves retain their original feature set by default. Each schema change requires an explicit migration, a backup and a way to roll back on failure. Only replace the existing version once the expanded save data passes persistence tests. From P2 onward, consider IndexedDB for larger maps and histories. Archiving history must preserve biography statistics.

Keep the original P0 tests running alongside these expansion acceptance checks.

1. Verify that theft and assault against the same NPC update actual assets, combat, time and incident records. Undetected acts must leave the wanted level unchanged. Apply each penalty only once per case. Reloading must preserve deaths and succession to vacant roles.
2. After an NPC dies, verify that affected quests fail or receive replacements as configured, shops acquire suitable successors and the same body cannot yield unlimited gold.
3. Monsters must respect walls and never overlap. Pursuit, searching and flight must follow visibility rules. Menus must not advance time. Replaying the same commands after loading must yield the same results.
4. Check SP for physical skills, MP for spells, cooldowns, resistances, status effects and equipment slots. Reject illegal actions without spending resources. Prevent duplicate rewards.
5. Batch-test at least 100 `worldSeed` values across all three world sizes. Check connectivity, valid references, safe starts and identical snapshots for the same seed and settings. Verify that old classic saves retain their maps.
6. Verify that order and chaos are independent of good and evil. A national warrant must never become global automatically. Entity IDs, saves and quests must continue working after a town changes hands.
7. Check that security and unrest can change independently and always remain within bounds. Apply each crime or war event once. Towns must have a path to recovery and essential services must remain available.
8. Check personal and world event conditions, cooldowns, expiration and follow-up chains. Players who opt out can still live normally, while events beyond their view produce real consequences.
9. Simulate 20 game years at accelerated speed. Verify the earliest permitted crisis timing, limits on expansion, autonomous NPC responses and the player’s freedom to ignore or join the response. The world must remain playable afterward. Crises must never trigger in `off` mode.
10. Verify independent feature switches, save migrations, deterministic RNG and the full P0 regression suite. Report the results of tests actually run. A design specification alone does not demonstrate that a feature works.

<a name="en-a"></a>

## Appendix A. References and limits of verification

1. ARTDINK, official overview of the original game — https://www.artdink.co.jp/japanese/title/ldo/gaiyou.html
2. ARTDINK, product information — https://www.artdink.co.jp/japanese/title/ldo/jouhou.html
3. Shiniki guide, core mechanics and release information — https://shiniki.games/lunaticdawn-odyssey/
4. Shiniki guide, stat progression — https://shiniki.games/lunaticdawn-odyssey/status/
5. Shiniki guide, quests and the dark path — https://shiniki.games/lunaticdawn-odyssey/request/
6. Shiniki guide, training and divination — https://shiniki.games/lunaticdawn-odyssey/training-fortune/
7. Shiniki guide, inns — https://shiniki.games/lunaticdawn-odyssey/hotel/
8. Shiniki guide, NPC events — https://shiniki.games/lunaticdawn-odyssey/npc-event/
9. Shiniki guide, endings — https://shiniki.games/lunaticdawn-odyssey/ending/
10. MobyGames, packaging description — https://www.mobygames.com/game/201617/lunatic-dawn-odyssey/

The verification date was 2026-12-09. The review cross-checked the official design concepts against public guides. It did not examine the original source code or ROM, conduct comprehensive measurements on the original hardware, or verify every value, NPC behavior and ending. This is an original development specification. The designer proposed all new maps, formulas, characters, platform choices and development stages as defaults. They have yet to undergo gameplay balance testing. Values can be adjusted in `balance.json`. The original title appears only for reference. The released project uses its own name and original assets.

---

<a name="zh-cn"></a>

# 无尽旅途：冒险者的一生

[English](#en) · **简体中文**

## 游戏设计文档 GDD v1.1 / AI 实施规格

> **文档范围**
>
> v1.1 设计稿保留了早期平衡参数和终局危机等规划内容。v0.12.0 的实际玩法请参阅[游戏指南](../README.md#zh-cn)、[角色创建](character-creation.md#zh-cn)、[个人潜能](character-progression.md#zh-cn)、[技能学习](skill-learning.md#zh-cn)、[旅途偶遇](road-encounters.md#zh-cn)、[居民生成](resident-generation.md#zh-cn)、[居民互动](npc-interactions.md#zh-cn)和[战争系统说明](warfare.md#zh-cn)。

[产品愿景](#zh-cn-2) · [世界地图](#zh-cn-3) · [角色成长](#zh-cn-5) · [委托](#zh-cn-7) · [地下城](#zh-cn-8) · [战斗](#zh-cn-9) · [人际关系](#zh-cn-10) · [经济](#zh-cn-12) · [软件架构](#zh-cn-15) · [验收测试](#zh-cn-17) · [后续扩展](#zh-cn-19) · [参考资料](#zh-cn-a)

- 参考作品：ARTDINK《Lunatic Dawn Odyssey》（PS1，1999-12-02，中文常称《侠客游：奥德赛》）。
- 项目性质：独立原创精神续作，不是原作 ROM 重制、源码复刻或素材移植。
- 目标：制作可独立运行、可保存进度、可重复游玩、有长期人生后果的单机沙盒 RPG。
- 默认技术：TypeScript + Vite + React（菜单与 HUD）+ Canvas 2D（地下城与战斗场景），浏览器离线单机；无需服务器、LLM API 或联网资产。若已有 Godot/Unity 工程，保留规则与数据契约，仅迁移实现。默认平台与以下具体数值均为新作设计决策，而非原作实测数据。
- 版本：P0 是完整可玩最小版本；P1 增加人生深度；P2 增加内容与世界规模；P3 动态世界模拟；P4 世界演化与终局危机。扩展规格见第 19 章。先完成 P0 全闭环再扩充。

## 0. 给开发 AI 的总指令

你是本项目的游戏程序员、系统设计师与 QA。将本文视为规格，而不是只供参考的概念稿。在实际工程内创建源码、配置、原创示例数据、测试与 README，运行构建和测试并修复错误。不要只生成静态网页、概念图、不可交互 UI 或伪代码。每一个可见按钮必须真正调用游戏规则，数值状态须跨界面共享并持久化。以 P0 为交付目标，P1–P4 不得以空按钮冒充已实现。若运行环境不支持默认框架，记录替代方案并保持核心玩法。未指定细节采用本文默认值，集中写入配置，不要擅自改成线性主线、自动升级或动作战斗。若无法完成所有模块，交付当前已可运行版本、明确缺失功能、测试结果与下一步，不得声称已经实现未实现功能。

## 1. 原作考证与设计取舍

公开资料确认：原作以自选人生目标为理念，开局有寻父动机但不强制；地图节点自动旅行，城镇菜单，迷宫直接操作与可见敌人，ATB 指令战斗；以经验解锁成长空间，再付费训练；正邪委托、关系及隐藏事件、多个终局。原作攻略记载一般训练上限 100、特殊训练可至 200，旅店一次消耗三天；部分委托失败会引发通缉。新作保留这些系统之间的因果关系，但重新设计世界、角色、名称、文本、数值、音画素材；新作旅店默认一天，成长采用可消费的潜能池，违约可逐步演变为通缉，不完全复制原规则。原作具体 AI 算法、完整内部概率、人口与战斗参数未能通过公开资料全面验证。本文后续所有规则和数据是可执行的原创设计，不能当作原作准确数值表。

<a name="zh-cn-2"></a>

## 2. 产品愿景

### 2.1 一句话

在有寿命、记忆、社会规则的奇幻大陆上，从默默无闻的青年成为英雄、恶徒、商旅、探险家或平凡的家人；世界不围绕你转，人生没有唯一正确答案。

### 2.2 设计支柱（优先级从高至低）

1. 自由选择：初始区域安全但不封锁高危区域；可以拒绝剧情，不把结婚、战斗、善良或称王变成通关必需。
2. 时间有代价：旅行、训练、休息、探索均消耗人生时间，委托期限与 NPC 变化共享同一时钟。
3. 成长有成本：获得潜能不会直接提升属性；能力通过训练兑现，金钱、时间、装备与关系形成取舍。
4. 行为有后果：名声、善恶、地区法律和 NPC 情感分离；善人也可能违法，恶人也可能信守合同。
5. 故事由系统涌现：由真实发生的事件生成传记，而非凭空编造玩家事迹。
6. 克制制作成本：节点地图 + 城镇菜单 + 2D 迷宫 + ATB；不制作无缝 3D 开放世界。

### 2.3 核心循环

城镇获取情报/委托 → 选目标与队友、采购补给 → 旅行与遭遇 → 完成目标或失败撤退 → 交付、报酬与声望变化 → 训练、恢复、改善装备与关系 → 选择下一段人生。所有环节都可跳过或替换，玩家可以不接委托直接探索、经商或定居。短循环 3–12 分钟，阶段目标 30–90 分钟；长期目标由玩家自定。

<a name="zh-cn-3"></a>

## 3. 世界与地图

原创世界「艾尔岚大陆」：北方山地、中央河谷、西部林地、东部沿海、南部荒原；人类诸城与自然灵体共存。P0 使用中央河谷与北部边境两个地区；固定地理，随机人物与事件。P1 扩展四地区，P2 五地区约 24 城镇、18 迷宫。地图采用节点与边，不依赖真实坐标距离。

P0 世界数据（坐标归一化 0–1000，仅用于地图绘制）：

| ID | 名称 | 地区 | 坐标 | 特色 |
|---|---|---|---|---|
| home | 溪桥村 | river | 160,620 | 家、旅店、商店、酒馆 |
| oak | 白橡镇 | river | 370,550 | 酒馆、武具、训练、情报 |
| port | 盐湾港 | river | 650,710 | 贸易、旅店、情报 |
| iron | 铁岭城 | north | 470,270 | 高阶训练、卫兵、武具 |
| frost | 寒石堡 | north | 790,180 | 酒馆、黑市、训练 |
| cave | 苔石洞 | river | 320,780 | 迷宫，危险 1，2 层 |
| ruin | 古钟遗迹 | north | 640,390 | 迷宫，危险 2，3 层 |

无向边（起点,终点,小时,单段遭遇概率）：home-oak 48/0.10；home-cave 24/0.15；oak-cave 24/0.15；oak-port 72/0.15；oak-iron 72/0.22；iron-ruin 24/0.30；port-ruin 72/0.25；iron-frost 72/0.30；ruin-frost 48/0.32。所有节点开局可见；无等级门槛。路径按预计耗时 Dijkstra，允许玩家逐段旅行。必须显示到达时间、危险和预计期限是否冲突。

旅行开始时锁定路径与 RNG 遭遇结果；每条边最多发生一次普通随机遭遇，在该边中点停下处理，胜利/成功逃跑/和平解决后继续剩余路程；主动折返需耗费已走过的时间。跨越城镇时暂停并结算抵达事件，不自动跳过。世界地图可随时查看目标、已探索节点、通缉地区、危险星级；任务和剧情的隐藏节点仅在解锁后出现。

## 4. 时间与人生

内部时钟 worldHour 为非负整数，起始 0；一天 24 小时，一年 360 天（12 月 × 30 日）。显示年/月/日与年龄，起始 18 岁。玩家在菜单阅读时不走时；旅行、行动、训练等显式调用 advanceTime(hours)。每次时间推进须在 deadlineHour+1 或 offerExpiryHour+1 的时刻结算到期委托；每次跨日依次更新：到期委托复核 → NPC 行为（P1）→ 市场和委托补充 → 家庭/声望/寿命事件。事件顺序确定；按日分段，长时间推进不得跳过到期事件。每次跨年更新年龄。

| 行为 | 耗时 |
|---|---:|
| 买卖、查看信息 | 0 小时 |
| 一次有意义的 NPC 交流 | 1 小时 |
| 旅店/在家休息 | 24 小时 |
| 普通训练 | 120 小时 |
| 高阶训练（P1） | 240 小时 |
| 地下城移动一步/开箱 | 1 小时 / 1 小时 |
| 一场战斗结算 | 1 小时 |

P0 不设饥饿硬死亡，保留旅费与生命风险；旅行消耗每人每天 2G（按每条边实际行程小时累计，每满 24 小时结算，若不足则疲劳 +15，不负债）。疲劳 0–100，旅行每 24h +5，战斗 +8；休息恢复 HP/MP 至满、疲劳归零。疲劳超过 70 时 ATB 速度乘 0.8；达 100 不可训练，但允许回城。费用与时间确认界面显示预计完成时间。

按 [v0.11.0 家庭规则](family.md#zh-cn)，45 至 59 岁每次生日四项基础属性各减 1 点，从 60 岁开始各减 2 点，最低为 1。NPC 和主角均有独立寿命（55–75 岁，seed 固定，未知具体日期，可在占卜获得模糊提示）。达到寿命的当日产生死亡事件。P0 支持主动退休与主角战死结局，P1 才启用自然寿终与家庭世代。长时间等待仅通过休息、训练或明确的「等待 N 天」（1–30）功能，不能空转跳过事件。

<a name="zh-cn-5"></a>

## 5. 创建人物、属性与成长

姓名（1–20 字）、成年性别/外观、出身类型。无固定职业锁定，出身只影响初始属性与训练效率。起始地点 home，120G，一把基础武器、一件布甲、2 瓶药水；起始善恶 0、地区声望 0、无通缉、无潜能。不同出身替换初始武器（法杖或短剑），法师拥有火花初始法术。

| 出身 | STR | AGI | INT | SPI | 擅长属性训练成本系数 |
|---|---:|---:|---:|---:|---|
| 战士 | 16 | 11 | 7 | 8 | STR 0.8 |
| 游侠 | 11 | 16 | 8 | 7 | AGI 0.8 |
| 法师 | 7 | 9 | 17 | 9 | INT 0.8 |
| 祭司 | 9 | 8 | 10 | 15 | SPI 0.8 |
| 学者 | 8 | 9 | 14 | 11 | INT/SPI 0.9 |

其余训练成本系数为 1.0。四项基本属性：力量 STR、敏捷 AGI、智力 INT、精神 SPI。派生公式（整数向下取整，除非明确 round/ceil）：

```
maxHP = 35 + 4*STR + 2*AGI
maxMP = 10 + 3*INT + 2*SPI
attack = 2*STR + weapon.power
defense = STR + armor.defense + accessory.defense
magicAttack = 2*INT + SPI + weapon.magicPower
magicDefense = SPI + floor(INT/2) + armor.magicDefense
critChance = clamp(0.03 + SPI*0.002, 0.03, 0.35)
atbPerSecond = (14 + 0.65*AGI) * fatigueMultiplier
```

装备不存在时贡献 0；重算派生值不得自动回满 HP/MP。战斗、委托结案与成功拆解机关可获得个人潜能（`potential`）。训练一次指定一个属性提升 1：花费 ceil((8+currentStat)*costMultiplier) 潜能、ceil((8+currentStat)*2) G、120h。普通训练上限 40，P1 专业训练上限 80（双倍费用/时间）。条件不足不得扣款或走时；训练前警告期限冲突并允许取消。目标为中期属性 20–30。无传统经验等级；可显示冒险评价称号而非等级限制。

## 6. 城镇与设施

城镇主界面：插画/像素场景、城镇名、地区、天气文本（P1）、当前年月日、队伍头像/HP/MP、金钱、危险/通缉状态、设施按钮、消息日志。进入设施不切换真实 3D 空间。

- 酒馆：委托列表、接取/报告、交谈、招募、传闻。每天刷新过期或空缺委托；不会删除已接任务。队友可在酒馆解雇。
- 旅店：全队每人 6G（home 2G），花 24h，恢复全队。预览费用和截止时间。
- 商店/武具店：买卖、库存、比价、装备。点击购买或装备有明确反馈；出售已装备品须先卸下。库存每日补充至基础数量。
- 训练所：显示每项属性当前值/上限、潜能、费用与时间，允许指定队员；P0 只给主角训练。
- 情报所：5G 查询任务目标地点、迷宫目标层数；8G 查询一条人生传闻（P1）。线索必须来自真实世界状态。
- 广场：NPC 列表、谈话、赠礼、合法交涉；高通缉时触发卫兵拦截。
- 住宅（P1）：购买、家庭、休息、储藏；城镇没有设施则不显示对应按钮。
- 黑市：frost 的隐秘设施，alignment ≤ -25 或犯罪组织关系 ≥ 20 解锁，提供非法委托与货品；不可通过重开界面重复奖励。

<a name="zh-cn-7"></a>

## 7. 委托引擎

委托是核心内容生成器，不是单一线性脚本。状态：offered → accepted → objectiveComplete → reported；offered/accepted/objectiveComplete 可在过期时转 expired；accepted/objectiveComplete 可主动转 abandoned（均触发结算）。reported/expired/abandoned 为终态。接受时锁定所有 NPC、物品、地点、期限与奖励，目标完成不等于领赏。每项委托仅能报告一次，奖励事务原子执行。完成目标后可在发布酒馆报告，时钟 <= deadlineHour 才有效；跨过该时刻才判过期。主动放弃不可撤回，明确提示后果。P0 同时最多 3 项，P1 最多 8 项。公开委托发布后保留 72h；黑市委托保留 72h。接取时重新计算截止时间。护卫使用独立跟随标记，不占战斗队伍名额；目的地到达时触发一次护卫战（低危盗匪 1 名），战胜则完成，逃跑则护卫任务失败。

| 类型 | 阶段 | 目标判定 | 基础风险 |
|---|---|---|---|
| delivery 配送 | P0 | 任务包裹送到指定 NPC | 1 |
| purchase 采购 | P0 | 持有并交付指定商品；另补约定进货成本 | 1 |
| hunt 讨伐 | P0 | 指定目标怪物数量达标 | 2–4 |
| retrieve 寻宝 | P0 | 打开指定迷宫任务宝箱并交回 | 2–4 |
| escort 护卫 | P0 | 护送状态有效且到达目标城镇 | 2 |
| contraband 秘密运送 | P0 | 虚构禁运道具交付黑市 NPC | 2 |
| find_person 寻人 | P1 | 与目标 NPC 交谈 | 1–2 |
| collect_debt 追讨 | P1 | 交涉取得债款或目标物 | 2 |
| capture 缉捕 | P1 | 战胜并拘捕通缉对象 | 3 |
| rescue 救援 | P1 | 救出 NPC 后安全带离 | 4 |
| theft / kidnapping / assassination | P1 | 虚构 NPC/物品目标事件完成 | 2–5 |

生成逻辑：每日每座城镇保持 3 个公开 offered（黑市 2 个），使用固定 seed 随机池。优先分布合法低风险任务至少 1 个；从可达图节点、现存且有效 NPC/迷宫选目标，验证有足够时间完成往返，不选死去 NPC、不可访问地点或已被别的任务独占的物品。每条 quest 有唯一 ID。已接任务依赖实体需锁定或提供合理失败/替代路径。任务说明由模板填充，不依赖 LLM。

```
roundTripDays = ceil(最短往返小时 / 24)
workDays = delivery/purchase:1, escort:2, hunt/retrieve:4, contraband:2
deadlineHour = acceptedHour + 24*(roundTripDays + workDays + 5 + risk)
rewardGold = 12 + 8*roundTripDays + 15*risk + (illegal ? 20 : 0)
rewardXP = 15 + 12*risk + 3*roundTripDays
```

purchase 另加已公示的固定补偿额（生成时商品标价×数量；不按玩家实际高价购买无限报销）。合法成功：alignment +3、地区声望 +4、委托人好感 +8；非法成功：alignment -5、黑市关系 +5，是否增加通缉取决于是否被发现（秘密运送在交付时以 30% 概率抽样一次，发现时仍可完成任务，目的地区通缉 +15；任务进度与 discovered 一并保存）。失败：地区声望 -5、委托人好感 -10、违约债 = ceil(rewardGold*0.5)，归还仍持有任务物品；每次只结算一次。连续三笔未清债务或单笔逾期 15 天，地区通缉 +20。违约并非自动永久游戏结束。

任务链（P1）：当地区声望 ≥ 25 时，合法任务报告后 15% 生成连续委托；非法路线用黑市关系替代。后续允许拒绝，无惩罚。原创范例「失踪的制钟师」：配送齿轮→调查遗迹→营救制钟师→获独特护符；前一步成功才开启下一步，若目标死亡则产生失败分支而非卡死。

<a name="zh-cn-8"></a>

## 8. 地下城

P0 两个迷宫，固定地图由 ASCII 网格/JSON 定义，墙体、地面、入口、阶梯、宝箱、怪物、任务点与出口。每层最少 12×12，四方向格子移动，键盘 WASD/方向键与触屏方向键。一次合法移动消耗 1h；撞墙不耗时；可见敌人接触进入独立 ATB 战斗。未探索区域以战争迷雾隐藏；探索记录持久化。所有地图必须从入口 BFS 可达目标、上下楼梯和出口，不能产生无解楼层。

敌人战胜后标记死亡；普通敌人在离开迷宫后且过 7 天才重生，任务怪物不重复刷新。宝箱永久开启（普通迷宫补给箱 P1 可独立刷新）。掉落进入背包，满载限制在 P1 才启用。撤退回到接战前安全格，并给予 1 步免战；不能靠撤退重复刷掉落。P0 无自动回血。迷宫中保存仅限非战斗/非旅行结算状态；玩家可原路离开。

难度固定区域，不根据主角实力动态缩放。苔石洞：鼠群/野狼，2 层有寻宝箱；古钟遗迹：骷髅/盗匪，3 层有守卫首领。允许初期闯高危区域，进入前显示警告。地图之外的高级区域、陷阱、钥匙门与种子生成迷宫属 P1/P2。

<a name="zh-cn-9"></a>

## 9. 战斗：半即时 ATB

队伍最多 4 名（主角 + 3 NPC）；敌方最多 4。战斗时钟独立于世界日历；战斗结束统一消耗 1h。每 100ms 固定 simulation step 更新每个存活单位的 ATB，达到 100 可行动。默认 Wait Mode：任一友方准备行动时暂停所有 ATB，玩家选择该角色、行动和目标；其余 ready 角色按实体 ID 排序入队。敌人准备时按 AI 即时提交。单次行为结算后自身 ATB 清零；行动不可在死亡目标上执行；目标失效时重新选择，不扣费。动画仅展示结算结果，不决定伤害时机。玩家可切换队友自动战斗（P1）。

行动：普攻（敌人）、防御（自身，至下次行动开始受伤×0.5）、施法、使用消耗品、尝试逃跑（全队，单次失败仅耗当前行动）、投降/交涉（P1）。普攻与魔法默认命中，P1 可加入状态命中；原型重视清晰反馈。

```
physical = max(1, floor(attack * rng(0.9,1.1) - 0.65*target.defense))
physicalCrit = floor(physical * 1.5) if rng01 < critChance else physical
spellDamage = max(1, floor((magicAttack*power + flat) * rng(0.9,1.1) - 0.7*target.magicDefense))
finalDamage = max(1, floor(damage * (target.guarding ? 0.5 : 1)))
escapeChance = clamp(0.50 + 0.015*(partyAvgAGI-enemyAvgAGI), 0.15, 0.90)
```

火花：MP 5，power 0.85，flat 5，单体；冰刺：MP 8，power 1.05，flat 8；治疗：MP 6，恢复 floor(10+0.8*magicAttack)，不能超过 maxHP；守护（P1）：MP 8，2 次受击减伤 25%。P0 法术由初始出身或情报所旁的导师学习（火花 20G/INT≥10，治疗 25G/SPI≥12，冰刺 35G/INT≥16）；P1 改为各地灵体神殿教学，保留已习得技能。MP 不足时不可选择。v0.12.0 的[付费课程](skill-learning.md#zh-cn)同时消耗个人金币和潜能，本职业学习用时 5 天，跨职业学习用时 10 天。

敌人 AI：若 HP≤30% 且有治疗，优先治疗自己；否则若可施法则 40% 概率施法；否则普攻。目标 70% 概率选择当前 HP 比率最低的存活敌对角色，30% 从存活者均匀抽取。使用 seed RNG，决策与伤害须可重现。

HP=0 立即倒地，不再行动。主角倒地判战败并进入人生结局（普通模式可读档）；队友 P0 倒地且队伍胜利时以 1HP 恢复，P1 增加可选永久死亡模式。胜利获得每只敌人设定的金钱、潜能和一次掉落抽样。参战且未倒地的正式成员各按完整基础奖励与个人特质获得潜能（主角潜能可消费，队友 P1 可训练）；逃跑无战利品。禁止每帧重复结算。战斗屏显示双方状态、指令、行动条、目标选择与最近 8 条日志。

P0 敌人数据：

| ID | HP | ATK | DEF | MDEF | AGI | 潜能 | G | 掉落 |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| rat | 26 | 12 | 4 | 3 | 12 | 8 | 4 | 药草 25% |
| wolf | 44 | 18 | 7 | 5 | 15 | 14 | 6 | 狼皮 40% |
| bandit | 70 | 25 | 12 | 8 | 12 | 20 | 15 | 短剑 15% |
| skeleton | 85 | 30 | 17 | 9 | 10 | 25 | 12 | 骨片 50% |
| sentinel | 170 | 40 | 22 | 16 | 11 | 65 | 50 | 古铜护符 100% |

敌人直接使用数据表派生值，不再套主角公式；默认 MP0、crit 5%、无疲劳。普通遭遇组合：低危 1–2 rat/wolf，高危 1–2 bandit/skeleton；守卫单只。初始主角可独自应付一只鼠，强敌需要组队、训练与药物。

<a name="zh-cn-10"></a>

## 10. NPC、伙伴与关系

NPC 不是纯对话按钮。每人有稳定 ID、姓名、性别、年龄、出身、属性、HP/MP、职业、当前位置、家乡、个性、alignment、与玩家好感 affinity（-100..100）、状态 alive/party/travel/dead、装备、个人资金、关系和记忆。P0 生成 15 名具名社会 NPC（每城至少 2 个可招募冒险者，商店等设施另用功能性角色，不计入 15 名）；P1 扩展到 80–120 人及个人生活。

个性标签：正直、逐利、勇敢、谨慎、重情；每人 1 主 1 副。交谈首次当天 +2；礼物根据偏好 +3..8，每日有效一次；共历一次胜利 +3；完成其委托 +8；逃跑时勇敢者 -2、谨慎者 +1。每次非法任务完成，正直伙伴 -12、逐利伙伴 +3、其他 -3；若好感 ≤ -30，结算后离队，回最近城镇。好感禁止无限点击刷取。所有变化记录原因。

P0 招募条件：同城、存活、非功能 NPC、非其他队伍，affinity≥10 或支付一次 15G 招募费（正直且玩家 alignment<-25 时拒绝）；最多 3 名伙伴。队友拥有完整属性与技能并参与战斗，离队保留自身装备，不带走玩家任务物。P0 NPC 不随机死亡或迁徙，保证任务可达。P1 每 7 日抽样 NPC 意图：工作、旅行、休息、接受 NPC 委托；按道路耗时迁移，不瞬移；有稳定关系/住房与受伤、死亡的约束。仅每次日 tick 批量更新，不需要实时模拟所有城镇。

P1 婚恋：成年人、互相有意、好感≥70、至少 10 次不同日期互动、拥有房产且未有排他伴侣；NPC 根据好感与价值观自主同意或拒绝。婚后可继续冒险、同居、争执、分离；关系与同队状态独立。可选子女与继承属 P2，不能作为 P0 承诺。P1 房屋：村 250G、镇 500G、城 900G；可免费休息、存储资产；连续 60 天不互动只降低关系不强制家庭剧情。P2 继承人模式从结局明确选择开始新角色，继承规定资产和历史记录。

## 11. 善恶、地区声望、法律

三套指标不合并：alignment [-100,100]（道德行为）；regionReputation 每地区 [-100,100]（社会信任）；wanted 每地区 [0,100]（法律风险）。另有 underworldReputation [0,100]。修改后 clamp。不能通过单纯休息消除善恶。

| 事件 | 善恶 | 地区声望 | 通缉 |
|---|---:|---:|---:|
| 合法委托成功 | +3 | +4 | 0 |
| 救助陌生人（P1） | +5 | +3 | 0 |
| 非法委托成功 | -5 | 0 | 发现时 +15 |
| 盗窃行为（虚构抽象事件） | -6 | 发现时 -8 | 发现时 +25 |
| 违约 | 0 | -5 | 满足债务条件 +20 |
| 主动缴罚款 | 0 | 0 | 清除当地通缉 |

P0 在城镇黑市之外提供抽象的违法选择事件（不包含现实犯罪操作方法），用于不依赖非法任务解锁黑市：成功或失败均 alignment -6，固定发现概率 50%，成功得到 10G，失败无收入；同城每 3 天最多一次。若同时成功且被发现，仍加通缉。合法与非法内容均应有经济可行性，黑市不是唯一赚钱方式。

地区通缉 20–49：进城提示；50–79：进城必触发卫兵对话，可缴罚款或退回原道路，P1 可接受拘押/对战；≥80：卫兵对话且不允许普通酒馆交付，直到缴罚或离开。罚款 = 3*wanted + 当地未清违约债，资金不足可选择退回并保留通缉；P0 逃返无额外战斗。每 30 天无新违法且无未清债，wanted -5；不跨地区自动同步。违法行为影响 NPC 关系只在结算时处理一次。高风险操作前展示可能后果而非隐藏全部信息。

<a name="zh-cn-12"></a>

## 12. 道具与经济

全部物品配置化：id/name/type/price/stackable/power/defense/magicPower/magicDefense/effects/tags。货币 G，非负整数；不允许复制、负数交易、卖任务物或消耗不存在物品。装备槽 weapon/armor/accessory；装备从背包移入角色装备，卸下回背包。战斗只能用消耗品。道具价格默认固定，P1 供需浮动。

| ID | 名称 | 买价 G | 规则 |
|---|---|---:|---|
| sword | 短剑 | 28 | ATK +10 |
| staff | 木杖 | 24 | ATK +3，magicPower +8 |
| iron_sword | 铁剑 | 95 | ATK +22 |
| cloth | 布甲 | 18 | DEF +4，MDEF +2 |
| leather | 皮甲 | 55 | DEF +11，MDEF +4 |
| charm | 古铜护符 | 80 | DEF +3，MDEF +5（稀有掉落，不出售） |
| potion | 治疗药 | 12 | HP +45 |
| ether | 灵力药 | 15 | MP +25 |
| herb | 药草 | 4 | HP +10 |
| wolf_hide | 狼皮 | 10 | 贸易品 |
| bone | 骨片 | 8 | 贸易品 |
| salt | 海盐 | 6 | 贸易品，港口可采购 |
| grain | 谷物 | 4 | 贸易品 |
| parcel | 委托包裹 | 0 | 不可交易/丢弃，绑定任务 |
| relic | 遗迹碎片 | 0 | 不可交易，绑定任务 |

P0 各商店出售基础武具与药品，港口出售盐，村镇出售谷物，iron/frost 出售铁剑。卖出价 floor(买价*0.5)，最低 1（不可卖的排除）。P1 价格按地区供需乘数 0.7–1.5、地区声望折扣最多 10%；同城卖价永远低于同城买价，跨城贸易允许盈利。基础道具与初始旅费必须足以完成第一项配送任务；一条相邻配送预计奖励约 59G，扣往返旅费 8G（单人 4 天）后约 51G，不计战斗。家免费任务补给（P0 每存档一次：10G+1 potion，若金钱<5 且无治疗药），防止早期无钱死锁。不得通过反复进出领取。

## 13. 世界事件、探索与人生终局

事件系统由条件、触发器、选项及结果组成。所有事件使用原创文本，状态采用 eventFlags 与 eventHistory，默认一次性；失败/拒绝后只有明确规定可重触发的事件才能再次出现。任务、传闻、传记读取同一事件记录。禁止使用文本生成结果直接修改世界状态。

P0 三个原创事件：

- 「启程」：创建角色后在溪桥村获得一条关于失踪导师的传闻（可关闭，不生成强制任务）；玩家可自行前往任意节点。
- 「古钟的回响」：第一次战胜 sentinel 获古铜护符，获得成就与日志，触发前史传闻；不强制结束游戏。
- 「守夜人的委托」：river 声望≥20 且完成至少 3 项合法委托后，回白橡镇出现一次可拒绝的特殊寻宝委托（使用任务模板、独立任务箱）；完成后获得 100G 与称号。若当前委托已满，将事件保留至有空位。

P1 可选人生线：失踪导师（调查、线索、故友、发现真相）；四方守护灵（不同神殿修行、发现异界、选择保护或破坏）；王室（高声望讨伐大灾厄，受封或拒绝）；地下组织（黑市声望高，争夺控制权或背叛）；亲友（故人离世、重逢、婚恋）。各线相互独立，有机会成本但不强迫参与；世界事件根据时间、地点、NPC 生存、阵营和已完成 flags 选择结果。P1 事件定义允许延迟到下次符合条件，而非只有一次无法察觉的时间窗口。

人生结局规则：P0 主角死亡立即触发战死结局；在任意城镇非战斗状态选择「结束冒险」并二次确认触发退休结局；退休时若 alignment≥40 且任一区声望≥50 标记「地方英雄」，alignment≤-40 且黑市声望≥30 标记「阴影之名」，否则依据人生记录呈现旅人、商旅等描述。P1 增加自然寿终、受封、地下领袖、守护世界、毁灭灵界等终局。终局可由玩家拒绝的事件不得自动结束游戏。终局后显示传记及统计，允许新开档或读取独立旧档；不得继续修改已终局存档，除非启用明确的继承模式（P2）。

传记至少包含姓名、出身、年龄、经历天数、委托成功/失败数、探索地点、首领战绩、最高声望、阵营、资产、重要同伴、人生事件与结局原因。使用实际事件日志拼接，例如：「十八岁离开溪桥。两年间完成了十七项委托，并与两名旅伴走过北境。最终在白橡镇放下长剑。」不可凭空添加未发生的婚姻、功绩或死亡。

## 14. 界面与体验规范

视觉：原创复古 PS1/JRPG 氛围，低分辨率像素场景、手绘式地图、羊皮纸色面板、简洁人物立绘；不用原作截图、音乐、立绘或名称作为发布素材。P0 可用程序绘制的图形和原创占位资源；图像替换不影响逻辑。推荐 960×540 逻辑画布按比例缩放，UI 响应式适配桌面与手机横屏；正文中文，数据 ID 英文。默认静音或原创音效，可调音量。最低目标 30 FPS（正常桌面浏览器），逻辑与渲染分离。

界面路由与最少功能：

| Screen | 内容/必须交互 |
|---|---|
| title | 新游戏、继续、载入、设置 |
| create | 姓名、出身、属性预览、确认 |
| world | 节点、道路、队伍、旅行预览、日志 |
| town | 设施入口、返回地图、地区信息 |
| tavern | 委托列表、接取、报告、招募、解雇 |
| shop | 买卖、物品说明、库存/余额 |
| training | 训练对象、属性、费用/潜能/天数、确认 |
| info | 委托线索、学习法术 |
| square | NPC、对话、关系、抽象违法选项、罚款 |
| dungeon | 地图/迷雾、移动、互动、阶梯、出口 |
| battle | ATB、角色指令、目标、日志、胜负/撤退 |
| journal | 任务状态、倒计时、线索、可定位目标 |
| party | 队伍成员、属性、装备、法术、背包、用药 |
| ending | 结局传记、统计、主菜单 |

HUD：顶部常驻日历、年龄、金钱、当前地点；可折叠队伍栏；任务日志有紧急颜色提示与准确截止时间；所有按钮在不可执行时显示原因。重要不可逆操作（放弃、长期训练、退休、覆盖存档）二次确认。错误提示中文，键盘和触屏均可操作。所有模态框打开时暂停需要暂停的战斗逻辑，浏览器切后台时不跳帧追赶。

<a name="zh-cn-15"></a>

## 15. 软件架构与数据契约

默认采用纯规则层 + 渲染层。建议目录：

```
src/
  core/          types.ts, rng.ts, state.ts, commands.ts, eventBus.ts, invariants.ts
  systems/       time.ts, travel.ts, quests.ts, economy.ts, progression.ts,
                 dungeon.ts, combat.ts, npc.ts, law.ts, events.ts, ending.ts
  content/       world.json, items.json, enemies.json, npcTemplates.json,
                 quests.json, dungeons.json, events.json, balance.json
  ui/            screens/, components/, canvas/, input/
  persistence/   save.ts, migrations.ts
  tests/         unit/, integration/, e2e/
  main.tsx
```

单一真实状态 GameState，所有界面只读并 dispatch 命令。命令验证 → 扣除成本/更新状态 → 发领域事件 → 运行依赖系统 → 记录日志 → 安全存档。失败命令不得部分修改状态。时间事件与任务结算必须事务化，避免 UI 重复渲染导致双重奖励。内容数据启动时校验 ID 唯一、引用有效、地图连通、道具费用非负。

核心 TypeScript 接口示意（实现需补全，不是完整源码）：

```ts
type ID = string;
type QuestStatus = 'offered'|'accepted'|'objectiveComplete'|'reported'|'expired'|'abandoned';
type Stats = { STR:number; AGI:number; INT:number; SPI:number };
type Location = { kind:'town'|'dungeon'|'travel'; nodeId:ID; floor?:number; x?:number; y?:number };
interface Actor {
  id:ID; name:string; birthHour:number; origin:ID; stats:Stats;
  hp:number; mp:number; fatigue:number; potential:number;
  equipment:Partial<Record<'weapon'|'armor'|'accessory',ID>>;
  spells:ID[]; location:Location; alive:boolean;
}
interface NPC extends Actor {
  homeNodeId:ID; personality:string[]; alignment:number; affinity:number;
  gold:number; role:string; status:'alive'|'party'|'travel'|'dead';
  relationships:Record<ID,number>; memory:ID[];
}
interface Quest {
  id:ID; templateId:ID; issuerId:ID; originNodeId:ID; targetNodeId:ID;
  targetNpcId?:ID; targetEntityId?:ID; itemId?:ID; quantity:number;
  status:QuestStatus; risk:number; illegal:boolean; progress:number;
  offerExpiryHour:number; acceptedHour?:number; deadlineHour?:number;
  rewardGold:number; rewardXP:number; reimbursement:number;
  discovered:boolean; settled:boolean;
}
interface GameState {
  schemaVersion:number; seed:number; rngState:number; worldHour:number;
  player:Actor; npcs:Record<ID,NPC>; partyIds:ID[]; gold:number;
  inventory:Record<ID,number>; questItems:Record<ID,{questId:ID;itemId:ID;count:number}>;
  alignment:number; regionalReputation:Record<ID,number>;
  wanted:Record<ID,number>; debts:Record<ID,{regionId:ID;amount:number;createdHour:number;escalated:boolean}>;
  underworldReputation:number; quests:Record<ID,Quest>;
  dungeonState:Record<ID,unknown>; marketState:Record<ID,unknown>;
  location:Location; travel?:TravelState; combat?:CombatState;
  eventFlags:Record<ID,boolean>; history:HistoryEvent[];
  ending?:{type:string;hour:number;reason:string};
}
```

TravelState 至少保存 path、edgeIndex、edgeElapsedHours、各段预抽样遭遇、是否已结算、起点/终点。CombatState 至少保存双方运行时属性、HP/MP/ATB、readyQueue、防御状态、遭遇来源、战斗日志、outcome、settled；HistoryEvent 保存唯一 id、hour、type、subjectIds、locationId、payload。所有随机选择使用统一的可序列化 seeded PRNG（例如 xorshift32，seed=0 转换为非零默认值）；UI 动画使用独立 RNG，禁止污染规则 RNG。复现同 seed + 同命令序列的游戏结果。

建议公开命令：NEW_GAME、TRAVEL_TO、CONTINUE_TRAVEL、RETREAT_TRAVEL、ACCEPT_QUEST、DELIVER_QUEST_ITEM、REPORT_QUEST、ABANDON_QUEST、BUY_ITEM、SELL_ITEM、EQUIP_ITEM、UNEQUIP_ITEM、USE_ITEM、TRAIN_STAT、REST、TALK、RECRUIT、DISMISS、QUERY_INTEL、LEARN_SPELL、PAY_FINE、ABSTRACT_CRIME、MOVE_DUNGEON、INTERACT、COMBAT_TICK、COMBAT_ACTION、RETIRE。每个命令返回 `{ok, errorCode?, events}`，无效命令不得改变 state 或 rngState。战斗与旅行时拒绝不适用的城镇命令。

跨系统事件：TimeAdvanced、DayPassed、Arrived、BattleStarted、BattleEnded、EnemyDefeated、ItemAcquired、QuestAccepted、QuestProgressed、QuestReported、QuestExpired、StatTrained、RelationshipChanged、CrimeDiscovered、NpcDied、EndingReached。依赖处理有固定优先级，事件以唯一事务 ID 去重，避免循环触发同一事件。

存档：P0 使用浏览器 localStorage（3 手动槽 + 1 自动槽），安全状态（城镇、非战斗迷宫、非旅行）允许手动保存；成功结束旅行/战斗并返回安全状态、报告委托、训练时自动存档。自动存档独立于手动槽；禁止覆盖旧手动档。包含 schemaVersion、内容版本、游戏状态、时间戳；支持 JSON 导出/导入与格式验证。损坏存档显示错误而不清空其他槽；未知版本拒绝加载。未来用 IndexedDB 扩容。进行中的 P0 战斗/旅行禁止保存，退出时明确提示回到最近安全存档；读档不重复发放既有奖励。

## 16. 开发里程碑（以功能验收而非代码行数计）

| 阶段 | 交付 |
|---|---|
| M0 工程基线 | 初始化可运行项目、类型、配置加载、seed RNG、命令总线、状态校验、测试框架 |
| M1 最小经济循环 | 创建人物、地图/旅行/时间、城镇、配送、交付、商店、存档；先用无遭遇测试路径 |
| M2 战斗与迷宫 | ATB、敌人 AI、药品、装备、逃跑/死亡、两个迷宫、遭遇恢复、战利品 |
| M3 多元人生基础 | 训练、伙伴、所有 P0 委托、关系、善恶与地区法律、黑市、事件与退休传记 |
| M4 P0 完整验收 | 补齐 5 城镇、2 迷宫、15 NPC、6 模板、所有界面；运行自动测试及手动新档通关路径 |
| M5 P1 | NPC 日程、老化/自然死亡、住房、婚恋、任务链、四地区、灵体与高阶训练、更多终局 |
| M6 P2 | 五地区、约 24 城镇、18 迷宫、家族/继承、可扩展内容包、平衡与美术提升 |
| M7–M8 P1/P2 扩展 | NPC 犯罪、动态地牢怪物、个人事件、装备技能与敌人扩展（第 19 章） |
| M9 P3 | 随机世界、文化国家组织、秩序/混沌、治安及世界事件 |
| M10 P4 | 世界演化、战争、终局危机及战后重建 |

M1–M4 均应保持可运行；不可等待所有美术完成再实现核心规则。P0 目标单局 30–90 分钟可体验一轮成长、一个迷宫和一条另类路线，允许持续游玩。P1/P2 可独立评审，不能牺牲 P0 稳定性。

<a name="zh-cn-17"></a>

## 17. 验收与自动测试（至少覆盖以下）

1. 新档：固定 seed 创建战士，初始 120G、属性、地点及道具正确；同 seed 重建 NPC、任务一致。
2. 旅行：home→oak 无遭遇时耗 48h，单人旅费 4G，抵达正确节点；模拟遭遇后从中点继续，最终不重复耗时/扣款。
3. 委托：配送接取、收件人交付、返回报告，正确扣除任务包裹且仅一次发奖；重复报告失败且状态不变。
4. 期限：deadlineHour 时刻可报告；deadlineHour+1 后 expired；一次跨越多日训练也须触发过期并只生成一次债务。
5. 成长：战斗胜利和委托结案可获得个人潜能，不自动升级；潜能、金钱充足训练 +1 且消耗 120h；不足时不扣款/走时。
6. 商店：买入、卖出、装备、卸下不复制物品，任务物不可出售，资金不得为负，HP 不因重算派生属性免费恢复。
7. 地下城：撞墙不消耗时间，可到达全部楼梯/出口；开启宝箱后存读档不会再生成物品；任务怪不会普通刷新。
8. ATB：待命角色出现时暂停；防御减伤、治疗上限、MP 校验、目标死亡重选、逃跑成功无奖励、敌人胜利一次性结算。
9. 伙伴：招募成功实际出现在战斗中，达到离队阈值时只离队一次；队伍不超 4 人，正直者拒绝严重恶行者。
10. 法律：违法发现后通缉地区独立；卫兵拦截正确；付款同时清当地债与通缉且余额不为负；退回不会触发无限拦截。
11. 黑市：累积恶行可解锁；完成非法委托降低 alignment、改变伙伴好感，黑市关系提升且无双重奖励。
12. 保存：安全状态保存再加载，世界时钟、金钱、NPC、任务、迷宫、RNG 一致；损坏文件不覆盖有效档；终局后不继续模拟。
13. 经济：至少一条初始低风险配送无需额外战斗即可盈利；可花收益训练或买药；无钱时存在一次性援助且不可刷。
14. 非线性：不开启导师剧情也能旅行、战斗、完成任务、训练并退休；黑市路线和正道路线均能单独运行。
15. UI：所有显示按钮有功能，错误原因可见，手机横屏可操作，切后台不推进 ATB，所有内容均可离线访问。
16. P1 专项：跨年老化、NPC 死亡导致任务合理失败或替代、婚恋条件/拒绝、住宅存储、自然死亡传记、互斥终局。

P0 最终手动验收路径 A：新档→配送赚钱→训练→招募→洞穴探索→击败怪物→卖掉战利品→完成报告→退休。路径 B：新档→抽象违法事件→地区通缉/罚款→解锁黑市→非法委托→伙伴关系下降→退休。路径 C：进入高危迷宫→撤退或战死→读取手动存档继续。三条均不得依赖强制剧情。实现阶段输出实际测试通过数、未覆盖项和复现步骤；未运行测试不得称通过。

## 18. AI 实施细则与交付清单

- 默认工程命令：`npm install`、`npm run dev`、`npm run build`、`npm test`；使用 Vitest 单元/集成测试，Playwright 可用时进行浏览器流程测试。无相应环境则说明实际可运行命令。所有依赖锁版本，核心模拟不得依赖云服务。
- 交付：源码目录、完整依赖清单、锁文件、游戏数据 JSON、测试、原创/程序生成资产、README（运行说明、操作指南、当前范围、已知问题、后续计划）、编译产物（环境支持时）。
- 规则冲突优先级：P0–P4 范围 > 状态不变量 > 模块明确规则 > 示例数据 > 美术风格。对于未定义细节，选最简单可运行实现并在 README 中记录。
- 不要求真正的运行时生成式 AI；NPC 采用状态机/权重决策，叙事采用事件模板。可选 LLM 对话只能读取真实数据并生成表现文本，不得直接改写状态。
- 若需要缩小范围，减少内容数量或美术复杂度之前先保留核心系统闭环；不得将训练、时间、委托或 ATB 替换为不可交互展示。

### 可直接复制给编码 AI 的启动提示词

> 阅读附带的《无尽旅途：冒险者的一生》GDD v1.1 全文。你现在负责实际开发，而非继续写策划案。先检查当前项目、环境与已有代码，创建必要的工程文件。按照 M0→M4 的顺序实现 P0，保持每阶段可运行。默认使用 TypeScript + Vite + React + Canvas 2D，使用原创占位素材，不依赖外部 AI API。采用固定 seed、数据驱动和单一状态源。优先交付真实可玩的闭环：角色创建→地图旅行→酒馆接单→交付→获报酬→训练→招募→迷宫 ATB 战斗→善恶/通缉→存档→退休或战死结局。请实际运行构建和测试，修复失败；最后提供源码、运行命令、实现清单、测试结果、尚未完成事项。不要只返回代码片段、视觉稿或方案，不要虚构测试结果。P1–P4 留待后续开发，除非 P0 已完全通过验收。后续扩展以第 19 章为规格，不提前承诺已实现。

<a name="zh-cn-19"></a>

## 19. 后续扩展规格（GDD v1.1 新增，P1–P4）

本章将用户提出的九项未来功能转化为可实施需求。P0 原规则仍有效，不允许因新功能阻塞原型。P1 加强个体互动与地牢 AI；P2 扩充内容；P3 引入随机世界与政治社会模拟；P4 引入世界演化及终局危机。以下数量和数值均为建议初值，可配置，并非已经实现或平衡验证。扩展功能启用后，本章对应规则优先于前文旧版本规则。

### 19.1 P1：NPC 袭击、偷窃与社会后果

- 社会 NPC 具有真实属性、装备、个人背包、资金、家乡、阵营、关系、职务、存活状态；P1 将可交互商贩等功能 NPC 也纳入实体系统。NPC 不是无限产出资源的容器。个人资产与商店经营资产分开。
- NPC 详情提供交谈、交易、赠礼、招募、决斗、偷窃、威胁、袭击等动作，依据地点、关系、NPC 状态及法律显示可用性及潜在后果。决斗与非法袭击分别记录；只允许对可到达的存活 NPC 发起行为。默认不允许对当前战斗友方直接执行城镇命令。
- 偷窃为单次虚构 RPG 属性判定，不模拟现实操作。`successChance=clamp(0.45+0.012*(player.AGI-target.AGI)+0.003*pickpocketSkill-0.20*security/100,0.05,0.90)`；发现概率与成功独立，由安全度、NPC 警觉及是否有目击者决定。一次仅转移目标已有的一个非任务物品或部分金币，使用事务原子扣除及增加；失败不产生资产。消耗 1h；同目标失败后 24h 冷却，防止重复无成本尝试。P1 未实现治安模块时 security=50。
- 袭击进入现有 ATB，受害者按属性与性格反抗、逃跑、求助或投降；发现事件可触发卫兵加入下一场战斗、拘押或通缉。胜利不必杀死受害者；非致死决斗结束时目标最低 1HP，非法战斗中死亡依据战斗结果确定。主角战败沿用原规则。夺取战利品只能转移实际持有的可转移资产，不能刷新目标背包。
- 记录 CrimeIncident：id、actorId、victimId、townId、jurisdictionId、type、severity、hour、witnessIds、discovered、resolved。建议偷窃/抢劫/袭击/杀人严重度 15/30/40/80；道德变化独立于发现。发现时记录通缉、地区声望、亲友及所属势力态度变化；同一案件同一后果只结算一次。未发现行为不凭空导致全世界知晓。
- NPC 死亡永久持久化；伴侣、亲友、雇主、所属组织得到合理延迟的消息，按关系变化。已接受寻人、护送等任务重新验证目标存活性：可配置替代者、遗产交付、任务失败或明确取消。经营者死亡后设施暂停，可在 7–30 日内由继任者接手；不得让必要服务永久全部消失。不得无理由复活重要 NPC。可设置剧情保护对象，但必须明确说明，默认普通社会 NPC 不受保护。
- P0 的 ABSTRACT_CRIME 仅为兼容机制；启用本模块后替换为针对具体实体的命令，避免重复收益。新增命令 STEAL_FROM_NPC、ASSAULT_NPC、DUEL_NPC、THREATEN_NPC、SURRENDER、LOOT_NPC；域事件 CrimeCommitted、CrimeDiscovered、NpcInjured、NpcKilled、OwnershipTransferred、NpcRoleVacant。

### 19.2 P1：地牢动态怪物与潜行

- 每次有效探索行动推进一个 dungeonTurn；无效移动、菜单阅读、切后台和纯 UI 刷新不推进怪物。行动顺序：玩家移动/交互→检测接触→按稳定 ID 顺序计算活跃怪物意图→解决格子冲突→检测接触/战斗→推进 1h 与相关事件；若前一步已发起战斗，暂停余下探索行动，禁止同一回合重复发起多个战斗。战斗内不额外推进地牢怪物；原战斗耗时照旧。
- 怪物实体独立于模板：id、templateId、floor、x/y、hp、state、homeCell、patrolRoute、lastKnownPlayerCell、alertTurns、factionId、alive、respawnHour；死亡、位置、追击状态和 RNG 必须保存。离开楼层后 P1 暂停其格子模拟，只在再次进入时根据已到期的刷新规则更新；不逐秒模拟整个世界。
- 状态机：休眠→巡逻→警戒→追击→搜索→返回；低血量或胆小类型转逃跑，群居怪可通知附近同类。建议视野 5 格（Bresenham 遮挡）、声音半径 3 格、失去目标后搜索 4 回合、领地半径 8 格。速度通过每 N 回合可走一格配置；格子冲突由稳定 ID 优先，禁止穿墙、穿越已占据格、跨楼层瞬移。
- 寻路使用 BFS/A*，怪物无法到达目标则返回或停留；战斗结束后延续探索状态。玩家可通过潜行降低虚构感知范围，潜行默认每格 2h；可观察敌人意图但不显示未探索区域隐私信息。敌对怪物阵营遭遇可触发简化战斗，结果记录并不直接给玩家奖励。
- 地牢地图仍可固定；P2 可增加种子生成地牢。必须保留通往出口的可行路线及撤退保护机制，不允许出生点直接困死。新增命令 TOGGLE_SNEAK、WAIT_DUNGEON；不引入实时动作战斗。

### 19.3 P2：装备、物品、法术与物理技能内容扩展

完整 P2 建议内容预算（含已有内容）：70 件装备、45 件非装备物品、30 个法术、25 个物理技能、50 个敌人模板（非单纯换色）、18 个地牢。先实现每类至少 3 个代表内容验证规则，再批量增加数据；数量可缩减但不牺牲真实逻辑。

- 装备：单手/双手剑、斧、枪、弓、匕首、战锤、法杖；头、身体、手、脚、主手、副手、饰品槽。双手装备占主副手；盾牌增加格挡；装备条件由属性、技能、文化等配置。品质普通/精良/稀有/史诗/遗物；耐久可选，默认关闭。已有 weapon/armor/accessory 存档迁移至主手/身体/饰品，不能吞掉或复制物品。
- 物品：治疗、恢复、食物、解毒、卷轴、钥匙、贸易、锻造材料及遗物。物品模板具有 stackLimit、weight、rarity、effects、requirements、tags、sellable；独特遗物有 instanceId、来源和唯一归属。任务物继续隔离。背包重量限制可选，默认不影响 P0。
- 物理技能：连击、重击、破甲、横扫、格挡、反击、嘲讽、突刺、射击、缴械等；通过训练、导师、使用经验或书籍获得，不绑定永久职业。扩展版增加 SP 体力池（`maxSP=20+2*STR+AGI`，普通攻击恢复 5，休息补满，均可配置）；技能消耗 SP、冷却以行动次数计，不能每帧结算。
- 法术系：火、冰、雷、自然、神圣、暗影、召唤、治疗、辅助。攻击/治疗/状态/召唤使用统一效果解释器；元素抗性 -50%..75%，伤害乘 `1-resist` 后向下取整，免疫由显式标签表示。状态包括中毒、灼烧、冻结、沉默、流血、破甲、护盾；在目标行动结束时扣持续回合，叠加规则 refresh/stack/replace 配置，最大层数明确。召唤单位计入战斗容量或独立召唤上限（默认 1），战斗结束销毁临时实体。
- SkillDef：id/name/kind/requiredStats/requiredTags/learnCost/resourceType/resourceCost/cooldown/targetMode/effects/aiWeight；效果必须有明确 target、power、duration、chance、stackRule。法术与物理技能复用 ATB、目标校验、资源扣减和事件结算。禁止只增加文本描述而不实现效果。
- 掉落、商店库存、装备需求、技能学习条件以及伤害公式均由配置驱动。建立经济和战斗模拟测试；高阶装备有代价和适用场景，不只做线性数值替换。

### 19.4 P2：敌人生态、战斗 AI 与组合

敌人分类（每类可含不同模板）：野兽、人形强盗/佣兵、不死、魔物、元素/构装、幻想生物、异界生物、特殊敌对冒险者/首领。模板新增 habitatTags、factionId、behaviorProfile、resistances、skills、lootTableId、threatCost、morale、movementProfile；每个生态区与地牢层有独立遭遇表。示例：狼群优先围攻、骷髅免疫毒、火元素抗火弱冰、巨魔再生、幽灵抗普通攻击、强盗可能投降、敌对冒险者携带与其职业相符的技能装备。

遭遇组合按地区固定危险与 threatBudget 加权选择，不按主角等级自动缩放；同场最多 4 敌沿用原规则，扩容必须另行验收。首领可以分阶段改变策略，但每个阶段触发一次、可存档复现；不得无提示强制秒杀。敌人 AI 按行为权重选择合法行动，资源不足时回退普通攻击/防御；士气低可逃跑或投降，结果不得重复领奖。怪物繁殖、迁移及侵袭城镇属于 P3/P4，不要求 P2 全世界逐个怪物模拟。

### 19.5 P3：随机世界地图与世界生成器

开新档选择经典固定地图（保留旧模式）或随机世界；随机世界分小型（12–16 城镇）、标准（24–36 城镇）、大型（48–64 城镇），推荐默认标准，地牢约为城镇数量的 70%。使用 node-edge 地图，不改成无缝 3D。新档输入或自动产生 worldSeed；地形、道路、国家、NPC、地牢、事件各有由 worldSeed 派生的独立 RNG 流，不能因 UI 渲染或新内容调用顺序改变旧地图。

生成流程：① 归一化二维坐标、地形与气候区；② 放置城镇（村、镇、城、港）与地牢，保证港口有水域、矿镇近山；③ 以最小生成树保证交通连通，再添加 20–40% 可选道路；④ 分配地区、民族、国家、政治边界和资源；⑤ 分配 NPC、设施、市场、委托模板、地区危险；⑥ 选择安全起点并验证。失败时使用确定性 attemptSeed 重试，最多 20 次，仍失败回退经过验证的经典地图并告知玩家。不得无限循环。

约束：出生城必须有旅店、商店和可盈利的低风险配送；至少一相邻安全城镇；各主要势力至少一城；地牢入口可达；海岛须有船运边；不存在悬空引用、负旅费或无法抵达的必需目标。危险允许高低不均，不能由主角等级动态匹配。世界生成结果（完整地图快照、generatorVersion、worldSeed）存档，读档不重新生成。旧存档不得自动变成随机地图；世界生成只在创建新档发生。

### 19.6 P3：民族、国家、组织与秩序/混沌阵营

区分四个概念：民族/文化（身份与习俗）、国家（领土与法律主体）、组织（公会/教团/商会等成员网络）、阵营（秩序/中立/混沌价值观）。民族不等同于生物种族或国家，也不固有善恶；文化影响姓名、语言、服饰、传统和文化事件，属性差异仅按具体出身或训练配置，不给民族强制道德标签。NPC 可在异国生活、加入跨国组织或改变国籍。

- Culture：id/name/namingPool/languages/customs/startingPerks；Country：id/name/capitalNodeId/memberTownIds/government/lawProfile/treasury/diplomacy；Faction：id/name/type/orderChaos/territoryIds/memberIds/reputationRules；TownState：ownerCountryId、cultureMix、security、unrest、population、prosperity、garrisonStrength、marketModifiers。
- 原有 alignment 继续表示善恶 [-100,100]，新增 orderChaos [-100,100]（-100 混沌，+100 秩序）。秩序不必善良，混沌不必邪恶；守约/维护制度倾向秩序，挑战制度/追求自主倾向混沌，独立于是否伤害无辜。新增对各国及组织 reputation [-100,100]、membership/rank 与独立外交态度 [-100,100]，不与原地区声望合并。
- 示例：善良秩序的护民骑士团、邪恶秩序的专制教团、善良混沌的自由旅团、邪恶混沌的掠夺团。以上为组织示例而非民族刻板设定。国家关系支持友好、中立、敌对、战争、停战；P3 可先固定外交或低频事件变化，P4 才完整战争系统。
- 国家决定税费、卫兵、禁物、通缉司法辖区与入境限制；组织提供专属委托、设施和技能。跨境通缉默认不自动共享，仅在外交/引渡事件下传播。保留旧地区 wanted 字段直到明确迁移司法辖区，迁移时以最大严重度与案件 ID 去重，不能重复累加罚款。

### 19.7 P3：城镇治安、混乱度及社会秩序

security 与 unrest 各为 0..100，彼此相关但不是互补值；繁荣 prosperity 0..100、驻军 garrisonStrength 0..100。安全度反映执法和防御能力，混乱度反映民众不满、社会冲突及失序程度。默认城镇初值 70/20/50/50（顺序 security/unrest/prosperity/garrison），按地理、政治和经济调整。

日更新示例：`security=clamp(security+0.04*(garrisonStrength-security)+patrolEffect-crimeImpact-raidImpact,0,100)`；`unrest=clamp(unrest+0.02*(50-prosperity)+foodShortage+oppression+warImpact-0.03*security-aidEffect,0,100)`；内部保留小数，显示整数。影响项由当天事件提供，默认 0；每日 crimeImpact 按事件严重度合计并封顶 8，避免一日刷爆。低安全度增加犯罪事件、非法委托与商路风险；高混乱度增加物价、难民、抗议及暴乱概率；强军镇压可同时提高治安和混乱。

治安等级 0–24 崩溃、25–49 危险、50–74 稳定、75–100 严密；混乱 0–24 平静、25–49 不满、50–74 动荡、75–100 危机。阈值只改变事件权重或明确规则，不每次跨线重复发奖。治安低时卫兵支援减少、盗匪委托增加；混乱高时设施按事件暂停、商人库存下降、居民迁移。玩家可通过捐助、护卫、清剿、经营、支持叛乱等影响数值；犯罪事件必须区分真实案件及未被发现的案件，不能因未发现案件直接产生玩家通缉。避免过度惩罚导致永久死锁：城镇恢复机制、邻近替代服务和至少一种求生途径。

### 19.8 P1/P3/P4：更多个人事件与世界事件

事件模板采用结构化条件+权重+冷却+选择+效果+后续事件；事件记录拥有主体、地点、原因、受影响实体、过期时间和状态。每次每日 tick 对候选模板筛选，不为每个居民遍历全部模板；普通个人事件每人每 30 日最多一次重大事件，城镇事件每日全世界最多 2 个新增重大事件（危机/强制结算除外）。离屏事件真实更新状态，玩家经传闻、公告、书信得知；不凭空改变玩家经历。

个人事件：生日、病伤、故友重逢、同伴争执、婚恋、背叛、继承、职业变化、被通缉、失踪、寻仇、家人求助、师徒关系、对手崛起。个人选择可推迟、拒绝或委托他人；事件目标死亡时要取消、替换或产生后续。P1 先实现至少 12 个模板。

世界事件：歉收、繁荣、疫病、商路断绝、盗匪崛起、魔物迁徙、难民、政变、领土争端、战争/停战、宗教冲突、城镇重建。P3 先实现至少 12 个模板，按状态条件触发；P4 增加跨城因果链。例：歉收→物资稀缺→粮价上涨→混乱度上升→商路护卫/运粮委托→玩家或 NPC 完成后缓解短缺。每条链应有缓解路径和上限，不能永久无限升级。战争以国家力量、邻接城镇、补给及事件抽样进行周 tick；城镇易主不删除城镇 ID，任务记录法律变化，战后有重建机制。世界事件无需主角到场才发生。

### 19.9 P4：终局危机（Endgame Crisis）

终局危机是可选的世界级动态灾难，不是强制主线或固定最终 Boss。新档配置 crisisMode=off/one/randomMultiple，默认 one；危机最早第 5 游戏年出现征兆、第 8 年正式爆发（可配置，不跟玩家等级绑定），由世界状态与独立 RNG 决定。玩家也可选择提前触发条件（须有明确提示）。默认不同时激活多个危机，避免不可控连锁。

四种危机原型：混沌裂隙（异界入侵、污染扩散）、不死天灾（墓穴复苏、亡灵扩张）、帝国征服（跨国战争及城镇易主）、古龙苏醒（魔物迁徙与城镇袭击）。每个危机由预兆→爆发→扩张→决战或衰退→战后重建五阶段构成。危机定义包含触发条件、源节点、危机势力、威胁值、扩张速度、目标权重、缓解条件、可用任务与结局标记。

- threat 0..100；每周结算增长、扩张、防御与缓解，按边相邻选候选城镇。建议每周新增影响城镇最多 1 个；扩张优先治安较低、邻近危机源的城镇；守备、物资及成功委托抵消增长。受影响城镇状态 normal/threatened/occupied/ruined/recovering；ruined 不删除节点，而改为遗址并保留可重建机制。默认不能同时破坏全部可用城镇（至少保留一个避难所）。
- 国家与组织自主派兵、募资、结盟、提供委托；离屏结果由力量与资源模拟，不要求玩家必须参与。玩家可讨伐源头、护送难民、提供物资、组织防御、加入危机势力（若适用）、利用动荡牟利、迁居避难或退休。世界可在 NPC 努力下自行渡过危机，也可战败、分裂或长期恢复。
- 不将危机胜利自动等同于人生结束。解决后继续游戏，传记根据真实行为生成功绩或冷漠等记录；危机失败不必直接 game over，除非主角死亡或明确选择终局。危机开关关闭时原人生流程完全可用。终局危机、国家战争、城镇事件共享时间与事件系统，不重复结算同一损失。

### 19.10 扩展数据与实施顺序

扩展建议新增模块：npcInteractions.ts、crime.ts、dungeonAI.ts、skills.ts、effects.ts、worldgen.ts、politics.ts、townSimulation.ts、worldEvents.ts、crisis.ts；内容表 cultures/countries/factions/skills/encounters/crises.json。GameState 新字段按版本迁移：worldSnapshot、generatorVersion、rngStreams、crimeIncidents、orderChaos、factionReputation、townStates、countryStates、activeWorldEvents、crisisState；Actor 增加 skills、sp、statusEffects、cultureId、citizenshipId、factionMemberships、inventory。不要重建一套平行战斗、时间或任务逻辑。

建议实现顺序：M7(P1) NPC 实体犯罪与地牢 AI、个人事件（可在 M5 同期分支开发）；M8(P2) 统一效果引擎→装备/技能→敌人生态→数据批量扩展（可在 M6 同期）；M9(P3) 世界快照/生成器→国家/文化/阵营→治安与市场→事件链；M10(P4) 危机状态机→国家自主应对→世界扩张与重建→终局记录。完成对应前置模块再启用，不得空 UI 冒充功能。阶段以功能开关隔离，旧档默认保持旧功能范围，新增 schema 必须明确迁移、备份、可失败回滚。扩展存档数据持久化测试通过后方可替代原版本。建议 P2 以后使用 IndexedDB 保存更大地图与历史，历史可归档但不能影响传记统计。

扩展验收（P0 原测试继续运行）：
1. 针对同一 NPC 偷窃、袭击时真实资产、战斗、时间与案件更新；未发现不产生通缉；同案件不重复惩罚，死亡及职务继承可读档复现。
2. NPC 死亡后委托正确失败/替换、商店合理继任，无法从尸体无限获取金币。
3. 怪物不穿墙或互相重叠，追击/搜索/逃跑符合视野，菜单不走时，读档后相同命令得到相同结果。
4. 物理技能 SP、法术 MP、冷却、抗性、状态效果、装备占槽均正确，非法操作不扣资源，不产生重复奖励。
5. 至少批量测试 100 个 worldSeed 及三种世界规模，验证连通、合法引用、安全起点、同 seed 同快照；经典旧档不改地图。
6. 秩序/混沌与善恶独立；国家通缉不自动变全球通缉；城镇易主后实体 ID、存档和任务可正常使用。
7. 治安和混乱分别变化且始终在范围内；一次犯罪/战争事件不重复计算，城镇有恢复路径，至少保留可用服务。
8. 个人/世界事件条件、冷却、过期和后续链正确；不参与事件的玩家仍能正常生活，事件离屏有真实结果。
9. 用加速时间测试 20 个游戏年，危机按预定最早时刻触发、扩张受限、NPC 可自主应对、玩家能忽略或参与；结束后世界可继续游玩；off 模式永不触发。
10. 各扩展独立开关、存档迁移、固定 RNG 及 P0 全部回归测试通过；报告实际运行的结果，不将此策划案视为已经实现的游戏。

<a name="zh-cn-a"></a>

## 附录 A：参考资料与核验边界

1. ARTDINK 原作官网，游戏概述：https://www.artdink.co.jp/japanese/title/ldo/gaiyou.html
2. ARTDINK 产品资料：https://www.artdink.co.jp/japanese/title/ldo/jouhou.html
3. 神域攻略，原作总体机制与发行信息：https://shiniki.games/lunaticdawn-odyssey/
4. 神域攻略，能力成长：https://shiniki.games/lunaticdawn-odyssey/status/
5. 神域攻略，委托与黑暗路线：https://shiniki.games/lunaticdawn-odyssey/request/
6. 神域攻略，训练与占卜：https://shiniki.games/lunaticdawn-odyssey/training-fortune/
7. 神域攻略，旅店：https://shiniki.games/lunaticdawn-odyssey/hotel/
8. 神域攻略，NPC 事件：https://shiniki.games/lunaticdawn-odyssey/npc-event/
9. 神域攻略，结局：https://shiniki.games/lunaticdawn-odyssey/ending/
10. MobyGames，包装说明：https://www.mobygames.com/game/201617/lunatic-dawn-odyssey/

核验日期：2026-12-09。以官方理念与公开攻略互证；未读取原作源码、ROM 或进行完整实机测量，未验证其全部数值、NPC 逻辑及所有结局。本文是一份原创开发规格，所有新地图、公式、角色、平台选择与阶段划分均为设计者提出的默认方案，未进行实际游戏平衡测试，可通过 balance.json 调整。原作名称仅用于参考说明，发布项目使用原创名称和资产。
