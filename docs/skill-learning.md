<a name="en"></a>

# Learning techniques and spells · v0.12.0

**English** · [简体中文](#zh-cn)

At a training ground or temple, choose a learner. Each paid course uses that learner's personal gold **and** potential. The confirmation lists the final price and any quest deadlines at risk. Check the learner's origin, attributes and known abilities before planning a trip. A companion can take a course independently of the protagonist's profession and savings.

| Course | Gold | Potential before traits | Time |
| --- | ---: | ---: | ---: |
| Native or universal | Full tuition | Base | 5 days (120 h) |
| Cross-class | Full tuition | 2 × base | 10 days (240 h) |

**Worked examples**

- Brace (固守) requires STR 10. A Warrior pays 21 G and 21 potential for five days. A Mage starts at STR 7 and needs three more points. After meeting the requirement, the Mage pays 21 G and 42 potential for ten days, or 34 potential with Martial Genius (武学奇才).
- Firebolt (炽弹) requires INT 12. A Mage pays 28 G and 28 potential for five days. An eligible Warrior pays 28 G and 56 potential for ten days, or 45 potential with Magic Talent (魔法天赋).

## Eligibility and payment

- Teaching varies by town. The original four spells follow regional temple lists. Expanded techniques, spells and faction lessons require expanded combat. In random worlds, expanded courses use the regions of their Classic World teachers. If those regions lack the relevant facility, any facility of the right type may teach that course. Equipment requirements for using abilities still apply in combat.
- Only the protagonist can take a faction lesson. Visit a faction base as a trusted member with the required reputation (currently 20). The faction charter sets gold tuition through `learnFee`. Potential follows the skill definition, with a base of 25 if the paid faction skill has no positive potential price.
- The game reads each base price from `learnCost`, with optional `goldCost` and `potentialCost` overrides. It multiplies potential by the profession factor first, then applies the relevant 20% discount to physical techniques or spells. It rounds once with `Math.round` and charges at least one potential for a paid course. See [content packs](content-packs.md) for legacy free lessons. [Learning rules](../src/content/learning-rules.json) set duration, the cross-class multiplier and the faction fallback.
- On confirmation, the game checks the quote again. Rejection costs nothing. Enrollment commits both payments and advances world time. Quests can expire, relatives age and political events continue. Only a surviving learner who completes the course gains the ability and one training credit toward trait milestones. Death or an early end keeps the costs spent. A successor receives no unfinished lesson.
- Starting abilities, previously learned skills, scripted gifts, quest awards and equipment effects keep their existing rules. Attribute training, stealth and trap disarming retain their separate fees and durations.

## Complete course catalogue

Find the profession in the native column. All others use cross-class costs unless the lesson is universal. The table shows prices before trait discounts and uses the in-game Chinese names for lookup. The four faction courses appear once in their own section.

### Training ground techniques

| Ability | Native origins | Minimum | Gold | Native potential | Cross-class potential |
| --- | --- | --- | ---: | ---: | ---: |
| `quick_combo` 快斩连式 | Warrior, Ranger | AGI 11 | 24 | 24 | 48 |
| `heavy_strike` 蓄劲重击 | Warrior | STR 14 | 34 | 34 | 68 |
| `armor_split` 拆甲 | Warrior | STR 13 | 36 | 36 | 72 |
| `sweeping_arc` 平扫 | Warrior | STR 15 | 48 | 48 | 96 |
| `brace` 固守 | Warrior | STR 10 | 21 | 21 | 42 |
| `riposte` 回手击 | Warrior, Ranger | AGI 14 | 42 | 42 | 84 |
| `provoke` 引战 | Warrior | SPI 10 | 26 | 26 | 52 |
| `spear_thrust` 贯步刺 | Warrior, Ranger | STR 12 + AGI 11 | 37 | 37 | 74 |
| `quick_shot` 快羽 | Ranger | AGI 13 | 32 | 32 | 64 |
| `disarm` 夺势 | Ranger | AGI 13 | 40 | 40 | 80 |
| `blood_cut` 裂口斩 | Ranger | AGI 12 | 34 | 34 | 68 |
| `volley` 散羽 | Ranger | AGI 17 | 61 | 61 | 122 |
| `crush_strike` 坠石击 | Warrior | STR 17 | 57 | 57 | 114 |
| `sand_taunt` 迎砂阵 | Warrior | STR 14 + SPI 12 | 56 | 56 | 112 |
| `dagger_flurry` 疾匕三刺 | Ranger | AGI 16 | 54 | 54 | 108 |
| `shield_bash` 盾撞 | Warrior | STR 12 | 35 | 35 | 70 |
| `longshot` 长弓远击 | Ranger | AGI 16 | 54 | 54 | 108 |
| `pinning_arrow` 钉衣箭 | Ranger | AGI 14 | 46 | 46 | 92 |
| `axe_rend` 斧开伤 | Warrior | STR 15 | 47 | 47 | 94 |
| `hammer_quake` 震场 | Warrior | STR 20 | 86 | 86 | 172 |
| `duelist_step` 换步护身 | Ranger | AGI 15 | 48 | 48 | 96 |
| `field_mend` 战场包扎 | Priest, Ranger | SPI 11 | 35 | 35 | 70 |
| `battle_focus` 调息 | All | SPI 10 | 27 | 27 | — |
| `staff_sweep` 杖尾扫 | Priest, Scholar, Ranger | AGI 12 | 45 | 45 | 90 |
| `feint` 虚招 | Ranger | AGI 12 | 33 | 33 | 66 |

### Temple spells

| Ability | Native origins | Minimum | Gold | Native potential | Cross-class potential |
| --- | --- | --- | ---: | ---: | ---: |
| `spark` 火花 | Mage | INT 10 | 20 | 20 | 40 |
| `ice` 冰刺 | Mage, Scholar | INT 16 | 35 | 35 | 70 |
| `heal` 治疗 | Priest | SPI 12 | 25 | 25 | 50 |
| `ward` 守护 | Priest, Scholar | SPI 15 | 40 | 40 | 80 |
| `firebolt` 炽弹 | Mage | INT 12 | 28 | 28 | 56 |
| `flame_lash` 炎鞭 | Mage | INT 16 | 54 | 54 | 108 |
| `ember_wave` 余烬潮 | Mage | INT 21 | 93 | 93 | 186 |
| `frost_bolt` 冷矢 | Mage, Scholar | INT 13 | 36 | 36 | 72 |
| `glacier_ring` 凝霜环 | Mage | INT 22 | 102 | 102 | 204 |
| `rime_armor` 霜衣 | Mage, Priest | SPI 15 | 48 | 48 | 96 |
| `storm_spear` 霹雳枪 | Mage | INT 17 | 58 | 58 | 116 |
| `chain_flash` 连电 | Mage | INT 21 | 85 | 85 | 170 |
| `thunderclap` 惊雷 | Mage, Scholar | INT 16 | 50 | 50 | 100 |
| `venom_seed` 毒荚 | Scholar, Ranger | INT 12 | 35 | 35 | 70 |
| `root_snare` 根牢 | Scholar, Ranger | INT 15 | 46 | 46 | 92 |
| `thornburst` 棘雨 | Mage, Ranger | INT 19 | 72 | 72 | 144 |
| `renewal` 回春 | Priest | SPI 14 | 48 | 48 | 96 |
| `holy_ray` 灯祝矢 | Mage, Priest | SPI 16 | 59 | 59 | 118 |
| `dawn_chorus` 晨颂 | Priest | SPI 20 | 94 | 94 | 188 |
| `clear_water` 澄泉 | Priest | SPI 13 | 43 | 43 | 86 |
| `oath_barrier` 并誓之盾 | Priest | SPI 19 | 82 | 82 | 164 |
| `shadow_bind` 沉影 | Scholar | INT 17 | 60 | 60 | 120 |
| `bone_rattle` 骨钟 | Mage, Scholar | INT 20 | 79 | 79 | 158 |
| `night_branch` 夜枝 | Mage | INT 15 | 52 | 52 | 104 |
| `twilight_screen` 暮帷 | Priest, Scholar | SPI 17 | 60 | 60 | 120 |
| `mind_well` 灵涌 | Scholar | SPI 16 | 57 | 57 | 114 |
| `vital_surge` 振旅 | Priest, Scholar | SPI 15 | 56 | 56 | 112 |
| `summon_wisp` 唤灯灵 | Mage, Scholar | INT 15 | 58 | 58 | 116 |
| `summon_guardian` 唤石侍 | Mage, Priest | SPI 18 | 75 | 75 | 150 |
| `summon_wolf` 唤林狼 | Mage, Ranger | SPI 14 | 53 | 53 | 106 |

### Faction lessons

| Ability | Faction and type | Native origins | Minimum | Gold | Native potential | Cross-class potential |
| --- | --- | --- | --- | ---: | ---: | ---: |
| `guild_watch_guard` 桥灯卫势 | 灯桥护民团 · technique | Warrior | STR 11 | 26 | 26 | 52 |
| `guild_sigil` 律印 | 律印教团 · spell | Priest, Scholar | SPI 12 | 29 | 29 | 58 |
| `guild_trail_breath` 沿途互息 | 自由旅团 · spell | Priest, Scholar | SPI 12 | 25 | 25 | 50 |
| `guild_sand_cut` 赤爪截式 | 赤爪同盟 · technique | Warrior, Ranger | AGI 12 | 34 | 34 | 68 |

## Catalogue audit

Run `npm run audit:skills` to reproduce the v0.12.0 audit. It checks all 295 origin–course pairs and asks the game for eligible quotes at Classic World venues (seed 7, expanded combat and simulation on). The test learner starts with empty skill lists, enough resources, attributes at the specialist cap of 80 and trusted membership at each relevant faction. This checks course access and attribute limits. It does not simulate a full campaign or guarantee a nearby teacher on every random map.

| Native courses, including universal | Techniques | Spells |
| --- | ---: | ---: |
| Warrior | 16 | 0 |
| Ranger | 16 | 4 |
| Mage | 1 | 18 |
| Priest | 3 | 13 |
| Scholar | 2 | 14 |

The 59 courses include 27 techniques and 32 spells, with four faction lessons and one universal technique. The audit found zero missing classifications, invalid cost or time configurations, or unreachable courses. Counting each course once, mean native tuition was **48.73 G**. Mean cross-class potential was **98.21** across the 58 non-universal courses before discounts.

**Balance recommendation.** A Warrior pays cross-class rates for every spell. A Mage pays them for every technique except Battle Focus (调息). Watch whether ten-day commitments cause these two groups to abandon early hybrid builds. Compare deadline conflicts and completion rates against Rangers before adjusting prices.

---

<a name="zh-cn"></a>

# 武技与法术学习 · v0.12.0

[English](#en) · **简体中文**

在训练所或灵体神殿选择学习者。每门收费课程都要同时支付学习者本人的金币和潜能。确认框列出实际费用，并提醒可能逾期的委托。出发前可先核对学习者的职业、属性和已学能力。队友的课程按队友自己的职业和财产计算。

| 课程 | 金币 | 特质折扣前的潜能 | 学习时间 |
| --- | ---: | ---: | ---: |
| 本职业或通用 | 原价 | 基础消耗 | 5 天（120 小时） |
| 跨职业 | 原价 | 基础消耗 × 2 | 10 天（240 小时） |

**费用示例**

- 固守要求力量 10。战士支付 21 G 和 21 潜能，学习 5 天。法师初始力量 7，需先补足 3 点。达标后支付 21 G 和 42 潜能，学习 10 天。有「武学奇才」时只需 34 潜能。
- 炽弹要求智力 12。法师支付 28 G 和 28 潜能，学习 5 天。达标的战士支付 28 G 和 56 潜能，学习 10 天。有「魔法天赋」时只需 45 潜能。

## 报名与结算

- 各地教授的课程不同。原有四种法术沿用各地区的神殿课程表。扩展武技、法术和组织传承需要启用扩展战斗。随机世界的扩展课程按经典世界授课地所在地区安排。若这些地区均无对应设施，其他地区的同类设施也可授课。战斗中使用能力仍需满足装备要求。
- 组织传承仅限主角。须前往该组织据点，取得信任并满足声望要求（当前为 20）。金币按组织章程的 `learnFee` 收取，潜能按技能配置计算。收费组织课程缺少有效的正数潜能费用时，基础消耗按 25 计算。
- 金币和潜能均以 `learnCost` 为基础，可用 `goldCost` 和 `potentialCost` 分别覆盖。潜能先乘职业倍率，再应用「武学奇才」的武技八折或「魔法天赋」的法术八折。最后用 `Math.round` 四舍五入一次，收费课程至少消耗 1 点潜能。旧版免费课程见[内容包说明](content-packs.md#zh-cn)。天数、跨职业倍率和组织潜能保底值见[学习配置](../src/content/learning-rules.json)。
- 确认时重新核验费用与条件。报名失败没有消耗。报名成功立即扣除两项费用并推进世界时间。期间委托可能逾期，家人继续成长，世界局势照常变化。只有本人存活并完成全部课时才能学会能力，特质里程碑计入一次训练。中途死亡或提前结束游戏时费用不退，后代不会接手未完成的课程。
- 初始能力、已学技能、剧情赠予、委托奖励和装备效果沿用原有规则。属性训练、潜行和机关拆解保留各自的费用与时长。

## 完整课程表

擅长职业栏所列职业按本职学习，其他职业按跨职学习。通用课程面向全部职业。下表为特质折扣前的费用，四门组织传承单独列出。

### 训练所武技

| 课程 | 擅长职业 | 属性要求 | 金币 | 本职潜能 | 跨职潜能 |
| --- | --- | --- | ---: | ---: | ---: |
| 快斩连式 | 战士、游侠 | AGI 11 | 24 | 24 | 48 |
| 蓄劲重击 | 战士 | STR 14 | 34 | 34 | 68 |
| 拆甲 | 战士 | STR 13 | 36 | 36 | 72 |
| 平扫 | 战士 | STR 15 | 48 | 48 | 96 |
| 固守 | 战士 | STR 10 | 21 | 21 | 42 |
| 回手击 | 战士、游侠 | AGI 14 | 42 | 42 | 84 |
| 引战 | 战士 | SPI 10 | 26 | 26 | 52 |
| 贯步刺 | 战士、游侠 | STR 12 + AGI 11 | 37 | 37 | 74 |
| 快羽 | 游侠 | AGI 13 | 32 | 32 | 64 |
| 夺势 | 游侠 | AGI 13 | 40 | 40 | 80 |
| 裂口斩 | 游侠 | AGI 12 | 34 | 34 | 68 |
| 散羽 | 游侠 | AGI 17 | 61 | 61 | 122 |
| 坠石击 | 战士 | STR 17 | 57 | 57 | 114 |
| 迎砂阵 | 战士 | STR 14 + SPI 12 | 56 | 56 | 112 |
| 疾匕三刺 | 游侠 | AGI 16 | 54 | 54 | 108 |
| 盾撞 | 战士 | STR 12 | 35 | 35 | 70 |
| 长弓远击 | 游侠 | AGI 16 | 54 | 54 | 108 |
| 钉衣箭 | 游侠 | AGI 14 | 46 | 46 | 92 |
| 斧开伤 | 战士 | STR 15 | 47 | 47 | 94 |
| 震场 | 战士 | STR 20 | 86 | 86 | 172 |
| 换步护身 | 游侠 | AGI 15 | 48 | 48 | 96 |
| 战场包扎 | 祭司、游侠 | SPI 11 | 35 | 35 | 70 |
| 调息 | 全职业 | SPI 10 | 27 | 27 | — |
| 杖尾扫 | 祭司、学者、游侠 | AGI 12 | 45 | 45 | 90 |
| 虚招 | 游侠 | AGI 12 | 33 | 33 | 66 |

### 灵体神殿法术

| 课程 | 擅长职业 | 属性要求 | 金币 | 本职潜能 | 跨职潜能 |
| --- | --- | --- | ---: | ---: | ---: |
| 火花 | 法师 | INT 10 | 20 | 20 | 40 |
| 冰刺 | 法师、学者 | INT 16 | 35 | 35 | 70 |
| 治疗 | 祭司 | SPI 12 | 25 | 25 | 50 |
| 守护 | 祭司、学者 | SPI 15 | 40 | 40 | 80 |
| 炽弹 | 法师 | INT 12 | 28 | 28 | 56 |
| 炎鞭 | 法师 | INT 16 | 54 | 54 | 108 |
| 余烬潮 | 法师 | INT 21 | 93 | 93 | 186 |
| 冷矢 | 法师、学者 | INT 13 | 36 | 36 | 72 |
| 凝霜环 | 法师 | INT 22 | 102 | 102 | 204 |
| 霜衣 | 法师、祭司 | SPI 15 | 48 | 48 | 96 |
| 霹雳枪 | 法师 | INT 17 | 58 | 58 | 116 |
| 连电 | 法师 | INT 21 | 85 | 85 | 170 |
| 惊雷 | 法师、学者 | INT 16 | 50 | 50 | 100 |
| 毒荚 | 学者、游侠 | INT 12 | 35 | 35 | 70 |
| 根牢 | 学者、游侠 | INT 15 | 46 | 46 | 92 |
| 棘雨 | 法师、游侠 | INT 19 | 72 | 72 | 144 |
| 回春 | 祭司 | SPI 14 | 48 | 48 | 96 |
| 灯祝矢 | 法师、祭司 | SPI 16 | 59 | 59 | 118 |
| 晨颂 | 祭司 | SPI 20 | 94 | 94 | 188 |
| 澄泉 | 祭司 | SPI 13 | 43 | 43 | 86 |
| 并誓之盾 | 祭司 | SPI 19 | 82 | 82 | 164 |
| 沉影 | 学者 | INT 17 | 60 | 60 | 120 |
| 骨钟 | 法师、学者 | INT 20 | 79 | 79 | 158 |
| 夜枝 | 法师 | INT 15 | 52 | 52 | 104 |
| 暮帷 | 祭司、学者 | SPI 17 | 60 | 60 | 120 |
| 灵涌 | 学者 | SPI 16 | 57 | 57 | 114 |
| 振旅 | 祭司、学者 | SPI 15 | 56 | 56 | 112 |
| 唤灯灵 | 法师、学者 | INT 15 | 58 | 58 | 116 |
| 唤石侍 | 法师、祭司 | SPI 18 | 75 | 75 | 150 |
| 唤林狼 | 法师、游侠 | SPI 14 | 53 | 53 | 106 |

### 组织传承

| 课程 | 组织及类型 | 擅长职业 | 属性要求 | 金币 | 本职潜能 | 跨职潜能 |
| --- | --- | --- | --- | ---: | ---: | ---: |
| 桥灯卫势 | 灯桥护民团 · 武技 | 战士 | STR 11 | 26 | 26 | 52 |
| 律印 | 律印教团 · 法术 | 祭司、学者 | SPI 12 | 29 | 29 | 58 |
| 沿途互息 | 自由旅团 · 法术 | 祭司、学者 | SPI 12 | 25 | 25 | 50 |
| 赤爪截式 | 赤爪同盟 · 武技 | 战士、游侠 | AGI 12 | 34 | 34 | 68 |

## 课程核查

运行 `npm run audit:skills` 可复现 v0.12.0 核查。脚本逐项检查 295 个职业与课程组合，并在经典世界各授课点调用游戏内报名校验。世界种子为 7，开启扩展战斗与世界模拟。测试角色清空已学能力，持有足够的金币与潜能，四项属性均达到专业训练上限 80，并取得相应组织的信任。核查范围为授课点和属性门槛，未模拟完整养成流程。随机地图上的授课地点和距离可能不同。

| 擅长职业（含通用课程） | 武技 | 法术 |
| --- | ---: | ---: |
| 战士 | 16 | 0 |
| 游侠 | 16 | 4 |
| 法师 | 1 | 18 |
| 祭司 | 3 | 13 |
| 学者 | 2 | 14 |

共 59 门课程，含 27 门武技、32 门法术，其中组织传承 4 门、通用武技 1 门。职业分类缺失、费用或时间配置无效、无法满足报名条件的课程均为 0。每门课程等权计算，本职平均学费 **48.73 G**。排除通用课后，58 门跨职课程在特质折扣前平均消耗 **98.21 潜能**。

**平衡建议。** 战士学任何法术都要跨职。法师学习武技时仅「调息」享受本职待遇。建议观察这两类角色在前期兼修时，会不会因 10 天课时放弃学习，并与游侠的委托期限冲突率和完课率比较后再决定是否调价。
