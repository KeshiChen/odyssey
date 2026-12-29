<a name="en"></a>

# Starting abilities and belongings · v0.11.0

**English** · [简体中文](#zh-cn)

Two rangers can have different strengths, techniques, gear and savings. In Classic World seed `7`, Aran can disarm traps, uses a camp knife, and costs 47 G to hire. In seed `42` her fee is 25 G. Inspect the resident at the [tavern](npc-interactions.md) before making an offer.

## What the game generates

[Resident creation](../src/systems/resident-generation.ts) runs once for a new identity in either world mode. The seed comes from the Random World's resident stream or the Classic World's game seed. Each stable ID has separate draws for age, aptitude, each of the four stats, wealth, equipment, backpack and skills. No draw uses initial chaos or mutable market stock. Classic creation reserves the two old adventure draws per template to keep quest generation and the next player action reproducible. A replenished vacancy uses a new `settler/year/template` ID, birthday, name and belongings.

The save stores actual character fields. Aptitude is a private creation parameter. Opening a menu, waiting, recruiting, dismissing, querying a holder or loading cannot reroll the character. A stolen or sold item stays gone. Replacements do not copy personal stat or equipment overrides. The protagonist, dynasty members and existing residents in old saves keep their own creation or migration rules. No save format change is needed.

### Attributes and gold

The [generation table](../src/content/resident-generation.json) draws one weighted band for each independent factor. A uniform integer drawn from the inclusive band limits is divided by 100. The sample figures below come from the audit at the end of this guide. The skill mean counts physical techniques and spells.

| Aptitude | Target | Factor | Residents | Observed | Mean skills |
| --- | ---: | ---: | ---: | ---: | ---: |
| Below average | 15% | 0.70–0.89 | 2,147 | 14.96% | 0.948 |
| Average | 50% | 0.90–1.09 | 7,207 | 50.22% | 1.316 |
| Excellent | 25% | 1.10–1.29 | 3,568 | 24.86% | 1.756 |
| Exceptional | 8% | 1.30–1.59 | 1,134 | 7.90% | 2.230 |
| Genius | 1.8% | 1.60–1.99 | 270 | 1.88% | 2.859 |
| Legendary | 0.2% | 2.00–2.50 | 24 | 0.17% | 3.333 |

| Wealth | Target | Factor | Residents | Observed |
| --- | ---: | ---: | ---: | ---: |
| Poor | 20% | 0.20–0.50 | 2,870 | 20.00% |
| Ordinary | 50% | 0.50–1.50 | 7,160 | 49.90% |
| Wealthy | 23% | 1.50–4.00 | 3,324 | 23.16% |
| Rich | 6% | 4.00–10.00 | 851 | 5.93% |
| Extremely wealthy | 1% | 10.00–25.00 | 145 | 1.01% |

Each stat starts at `round(origin × aptitude × age factor × independent roll)`. Each roll runs from 0.82 to 1.18 in increments of 0.01. Ages 20–24 use 1.04 for STR/AGI and 0.97 for INT/SPI. Ages 25–39 use 1.00. Ages 40 and up use 0.96 and 1.05. Initial residents start at 20–51 years and replacements at 20–34. Stats stay within 1–80 and meet the requirements of prescribed gear and spells. From v0.11.0 onward, living characters lose one point in each of STR, AGI, INT and SPI on birthdays 45–59, and two points on each birthday from 60. Each stat has a minimum of 1. HP, MP and SP stay within their new limits. Existing equipment and training carry over across succession. Loading a save never applies penalties for past birthdays.

An author may fix individual values, for example `"stats": {"INT": 21}, "equipment": {"mainHand": "staff"}`. The content loader rejects incompatible slots, unique gear, two-handed conflicts and conflicting fixed requirements. Unspecified slots and stats remain eligible for variation. Background and template spells are retained.

The [standard formulas](../src/core/shared.ts) set full resources after creation. HP is `35 + 4 STR + 2 AGI`, MP is `10 + 3 INT + 2 SPI` and SP is `20 + 2 STR + AGI`. Equipment enters combat through the same derived attributes used in the preview. Aptitude never multiplies these totals.

Gold is `clamp(round(base × wealth), 1, 450)`. The previous range was 25–65 G for all backgrounds. The new profile bases vary around that range. A merchant role keyword takes priority over the background. Unknown profiles use the scholar settings.

| Profile | Gold base | Stealth rate | Trap training rate |
| --- | ---: | ---: | ---: |
| Warrior | 42 G | 8% | 6% |
| Ranger | 35 G | 54% | 46% |
| Mage | 50 G | 10% | 12% |
| Priest | 38 G | 4% | 5% |
| Scholar | 32 G | 12% | 24% |
| Merchant | 60 G | 21% | 14% |

### Skills and equipment

- **Skills.** Four chances use `clamp(base + 0.5 × (aptitude − 1), 0, 1)` with bases 72%, 24%, 4% and 0%. Each success draws without replacement from the [weighted profession pool](../src/content/resident-skills.json). A separate 6% roll can add one eligible skill outside the profile. Candidates must meet stat, equipment tag and maximum MP/SP requirements. Faction skills stay exclusive. With expanded combat disabled, added skills are limited to the original spells.
- **Field training.** Trap training and stealth each use `min(1, profile rate × aptitude)`. A stealth success gives level 1 plus three separate chances for one extra level each. Those rates are 40%, 15% and 5% multiplied by aptitude, each capped at 100%. The existing training limit stays at 10.
- **Item choice.** Let `f = min(2.5, √wealth)`. Draw from shop goods with positive prices and stock definitions that the [Information Agency](information-agency.md) can search. Unique items, relics, keys, bound goods and quest items stay out. Weights are relative to the sum of eligible weights. Common, fine, rare and epic weights are 1, 0.32, 0.042 and 0.006. Iron swords and leather armor count as fine. Multiply non-common weights by `f` and imports by 0.28. Apply [profession weights](../src/content/resident-loadout.json) for weapon tags or supply categories. Unlisted weapons use 0.15. The background weapon, starter armor and favorite supply receive factors of 2.5, 3 and 6 respectively.
- **Equipment.** Fill the main hand and body first. Off-hand, head, hands, feet and accessory chances are 9%, 10%, 8%, 12% and 6% times `f`. Stat requirements, occupied slots and two-handed weapons narrow the pool.
- **Backpack.** A 6% roll leaves it empty. Otherwise add one stack and independently try two more at 34% and 8% times `f`. Each stack contains one or two units of a different item. A separate 0.8% roll tries to add one rare or epic heirloom. If it fails, a `5.5% × f` chance adds a spare piece of gear. A resident can carry gear they cannot yet equip. Worn items cannot appear in the initial bag. Stack limits and the 60-unit capacity apply.

### Recruitment and ownership

The [fee](../src/content/recruitment.json) is free from 10 affinity. Otherwise round the following sum to the nearest G with an 8 G minimum. The starting term is `15 + 0.15 × (sum of primary stats − 42) + 0.06 × (sum of physical and magical attacks and defenses − 80) + 8 × block fraction`. Add 1.5 per learned technique or spell, 1.2 per stealth level, 1 for trap training, 5% of worn value, 4% of sellable backpack value and 18% of personal gold. Use catalog prices. [Innate traits](trait-generation.md) adjust derived attacks and defenses. The fee also includes trait effects on resource caps, action speed, initial action, critical hits and survival. [Existing recruitment conditions](npc-interactions.md) still apply.

Hiring spends the protagonist’s money. A companion keeps their property. Dismissal pays no refund and preserves the daily request limit. Selling, requesting, gifting and taking items change the actual inventories used in combat and theft. Agency reports keep their historical counts until refreshed.

## Reproducing the audit

Run `npm run audit:residents`. The [script](../scripts/resident-simulation.ts) validates 120 starting states using a warrior and the default simulation. Seeds 1000–1029 cover Classic (3,960 residents), 2000–2029 Small (1,604), 3000–3029 Standard (3,169) and 4000–4029 Large (5,617). Each resident counts once. The audit measures initial holdings using base prices. Percentiles use nearest ranks.

| Metric | Min | Mean | P05 | Median | P90 | P99 | Max |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| STR | 4 | 10.343 | 6 | 9 | 16 | 23 | 42 |
| AGI | 4 | 10.935 | 7 | 10 | 16 | 23 | 44 |
| INT | 4 | 12.770 | 6 | 12 | 19 | 27 | 42 |
| SPI | 4 | 10.985 | 6 | 10 | 16 | 23 | 38 |
| Gold | 6 | 70.465 | 11 | 43 | 152 | 450 | 450 |
| Worn value (G) | 42 | 71.512 | 42 | 59 | 120 | 193 | 330 |
| Backpack value (G) | 0 | 28.627 | 0 | 24 | 58 | 123 | 228 |
| Hiring fee (8,718 recruits, G) | 16 | 38.589 | 23 | 34 | 57 | 106 | 121 |

| Techniques + spells | 0 | 1 | 2 | 3 | 4 | 5 | 6 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Residents | 2,008 | 5,950 | 4,375 | 1,641 | 340 | 35 | 1 |
| Share | 13.99% | 41.46% | 30.49% | 11.44% | 2.37% | 0.24% | 0.01% |

Of **14,350** residents, 2,724 had stealth training, 2,969 could disarm traps and 879 had empty backpacks. **397 (2.77%)** owned a rare or epic item. Of these, 211 wore one, 187 carried one, and one did both. Nine had an epic item. All 120 starting towns had at least one recruitable resident priced within the 120 G starting budget. One recruit in the sample cost 121 G.

Pearson correlation was **−0.00343** for aptitude versus wealth multiplier and **−0.00691** for aptitude versus gold. There were 56 poor residents with aptitude of at least 1.60 and 517 average-aptitude residents in the top two wealth bands. These figures describe starting conditions. Prices and personal property can change during play.

<a name="zh-cn"></a>

# 居民初始能力与财产 · v0.11.0

[English](#en) · **简体中文**

同为游侠，擅长的本领和随身财物也会有差别。经典世界种子 `7` 中，阿兰懂得机关拆解，装备营地匕首，招募费为 47 G。换成种子 `42`，她的报价为 25 G。可以先在[酒馆](npc-interactions.md#zh-cn)查看属性与招募条件。

## 生成时机

经典和随机世界只在创建居民时运行一次[生成流程](../src/systems/resident-generation.ts)。随机世界使用世界的居民种子，经典世界使用游戏种子。年龄、资质、每项属性、财富、装备、背包和技能分别按稳定角色编号使用独立随机流。初始混乱度和实时市场库存都不参与抽取。经典世界保留旧版每个模板占用的两次冒险随机数，确保开局委托和后续玩家操作的随机序列一致。填补空缺的居民获得新的 `settler/年份/模板编号` 身份、生日、姓名和财物。

存档直接记录角色的实际数据。资质只在生成时使用，游戏内不显示档次。打开菜单、等待、招募、解除同行、查询持有人或读档都不会重新抽取。被偷走或卖掉的物品不会补回。新居民不继承前任的专属属性和装备。主角、家族成员及旧档已有居民沿用既有创建或迁移规则。存档格式保持不变。

### 属性与金币

[生成参数表](../src/content/resident-generation.json)按权重分别抽取资质和财富档次，在各档上下限之间等概率取整数，再除以 100，两端都可取到。下表列出设计值与文末实测结果。平均技能数统计武技和法术。

| 资质 | 目标 | 倍率 | 人数 | 实测 | 平均技能数 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 偏低 | 15% | 0.70–0.89 | 2,147 | 14.96% | 0.948 |
| 普通 | 50% | 0.90–1.09 | 7,207 | 50.22% | 1.316 |
| 优秀 | 25% | 1.10–1.29 | 3,568 | 24.86% | 1.756 |
| 杰出 | 8% | 1.30–1.59 | 1,134 | 7.90% | 2.230 |
| 天才 | 1.8% | 1.60–1.99 | 270 | 1.88% | 2.859 |
| 传奇 | 0.2% | 2.00–2.50 | 24 | 0.17% | 3.333 |

| 财富 | 目标 | 倍率 | 人数 | 实测 |
| --- | ---: | ---: | ---: | ---: |
| 贫穷 | 20% | 0.20–0.50 | 2,870 | 20.00% |
| 普通 | 50% | 0.50–1.50 | 7,160 | 49.90% |
| 宽裕 | 23% | 1.50–4.00 | 3,324 | 23.16% |
| 富有 | 6% | 4.00–10.00 | 851 | 5.93% |
| 巨富 | 1% | 10.00–25.00 | 145 | 1.01% |

每项属性取 `出身基值 × 资质倍率 × 年龄系数 × 独立浮动`，四舍五入取整。每项浮动范围为 0.82–1.18，步长为 0.01。20–24 岁的力量与敏捷系数为 1.04，智力与精神为 0.97。25–39 岁均为 1。40 岁起分别为 0.96 和 1.05。开局居民年龄为 20–51 岁，补充居民为 20–34 岁。生成属性限制在 1–80 之间，并满足预设装备和法术的最低要求。从 v0.11.0 起，所有在世角色在 45 至 59 岁的每次生日扣除力量、敏捷、智力和精神各 1 点，满 60 岁起每次各扣 2 点。每项最低为 1，生命、法力和体力不超过调整后的上限。换代时保留已有装备和训练成果，读档时不追扣过往年份的属性。

内容包可指定部分属性与槽位，例如 `"stats": {"INT": 21}, "equipment": {"mainHand": "staff"}`。加载时会拒绝错误槽位、唯一装备、双手冲突和不满足条件的固定属性。其余属性与槽位继续参与生成，出身与模板预设的法术始终保留。

最后用[通用公式](../src/core/shared.ts)填满资源。生命值为 `35 + 4 × 力量 + 2 × 敏捷`，魔力值为 `10 + 3 × 智力 + 2 × 精神`，体力值为 `20 + 2 × 力量 + 敏捷`。战斗和预览共用同一套装备加成和派生属性公式，资质不会重复乘入这些结果。

个人金币取 `职业基数 × 财富倍率`，四舍五入并限制在 1–450 G。旧版所有出身统一抽取 25–65 G。新版参照这一范围设置各职业的基数。职业名称匹配商人关键词时优先使用商人配置，其余按出身匹配，未知职业采用学者配置。

| 职业 | 金币基数 | 潜行基础概率 | 机关拆解基础概率 |
| --- | ---: | ---: | ---: |
| 战士 | 42 G | 8% | 6% |
| 游侠 | 35 G | 54% | 46% |
| 法师 | 50 G | 10% | 12% |
| 祭司 | 38 G | 4% | 5% |
| 学者 | 32 G | 12% | 24% |
| 商人 | 60 G | 21% | 14% |

### 技能与装备

- **武技和法术**分四次判定。各次概率为 `基础概率 + 0.5 ×（资质倍率 − 1）`，限制在 0–100%。基础概率分别为 72%、24%、4% 和 0%。每次成功从[职业技能池](../src/content/resident-skills.json)按权重抽取一项，不重复。另有 6% 的机会尝试抽取一项本职业池外的技能。候选项须满足属性、装备标签和最大魔力或体力要求，排除势力专属技能。关闭扩展战斗时，只会额外获得基础法术。
- **机关拆解与潜行**分别按 `职业基础概率 × 资质倍率` 判定，上限为 100%。潜行成功后从 1 级起步，分别按 40%、15%、5% 乘资质倍率判定三次，每次概率最多 100%，成功一次加一级。后续训练上限仍为 10 级。
- **物品权重**使用 `f = min(2.5, √财富倍率)`。候选物品须有正价、常规供货量且可由[情报所](information-agency.md#zh-cn)查询。排除唯一品、遗物、钥匙、绑定物和任务品。各物品按自身权重占合格物品总权重的比例抽取。普通、精良、稀有、史诗的权重分别为 1、0.32、0.042、0.006。铁剑和皮甲按精良处理。非普通物品再乘 `f`，家乡货单以外的物品乘 0.28。按武器标签或物资类别应用[职业权重](../src/content/resident-loadout.json)。未列出的武器权重为 0.15。出身武器、起始衣装、偏好物资分别再乘 2.5、3、6。
- **穿戴**先确定主手与身体。副手、头部、手部、脚部和饰品出现的概率分别为 9%、10%、8%、12% 和 6% 乘 `f`。按属性、已占槽位和双手武器规则筛选。
- **背包**有 6% 概率为空。其余先放一组物资，再分别按 34% 和 8% 乘 `f` 尝试增加一组。每组 1–2 件，种类互不重复。另有 0.8% 的概率尝试携带一件稀有或史诗传家装备。判定失败时，按 `5.5% × f` 尝试携带一件备用装备。可以携带暂时无法穿戴的装备。初始背包排除身上已有的装备，遵守单项堆叠上限和 60 件总容量。

### 招募和所有权

好感达到 10 即可免费邀请。其余情况按[费用表](../src/content/recruitment.json)计算，四舍五入，最低 8 G。基础部分为 `15 + 0.15 ×（四项主属性总和 − 42）+ 0.06 ×（攻击、防御、法强、法防之和 − 80）+ 8 × 格挡概率小数`。每项武技或法术加 1.5，每级潜行加 1.2，会机关拆解加 1。再加上穿戴价值的 5%、背包可售物品价值的 4% 和个人金币的 18%。物品按基础标价计价。[先天特质](trait-generation.md#zh-cn)影响实际攻防，报价也考虑特质对资源上限、行动速度、初始行动值、暴击和幸存率的影响。其他[招募条件](npc-interactions.md#zh-cn)维持原有规则。

主角支付招募费，队友保留个人财产。解除同行不退费，也不会重置当日请求记录。出售、请求、赠送与偷窃都作用于实际物品栏。战斗和偷窃读取当前数据，已购情报则保留查询当时的数量，直至再次查询。

## 复现统计

运行 `npm run audit:residents`。[统计脚本](../scripts/resident-simulation.ts)使用战士出身、默认世界模拟，校验 120 个实际开局。种子 1000–1029 用于经典世界（3,960 人），2000–2029 用于小型随机世界（1,604 人），3000–3029 用于标准随机世界（3,169 人），4000–4029 用于大型随机世界（5,617 人）。每位居民只统计一次，物品按基础标价计算，分位数使用最近秩法。

| 指标 | 最小 | 平均 | P05 | 中位数 | P90 | P99 | 最大 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 力量 | 4 | 10.343 | 6 | 9 | 16 | 23 | 42 |
| 敏捷 | 4 | 10.935 | 7 | 10 | 16 | 23 | 44 |
| 智力 | 4 | 12.770 | 6 | 12 | 19 | 27 | 42 |
| 精神 | 4 | 10.985 | 6 | 10 | 16 | 23 | 38 |
| 个人金币 | 6 | 70.465 | 11 | 43 | 152 | 450 | 450 |
| 穿戴价值（G） | 42 | 71.512 | 42 | 59 | 120 | 193 | 330 |
| 背包价值（G） | 0 | 28.627 | 0 | 24 | 58 | 123 | 228 |
| 招募费（8,718 人，G） | 16 | 38.589 | 23 | 34 | 57 | 106 | 121 |

| 武技与法术总数 | 0 | 1 | 2 | 3 | 4 | 5 | 6 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 人数 | 2,008 | 5,950 | 4,375 | 1,641 | 340 | 35 | 1 |
| 占比 | 13.99% | 41.46% | 30.49% | 11.44% | 2.37% | 0.24% | 0.01% |

**14,350 人**中有 2,724 人学过潜行，2,969 人会机关拆解，879 人背包为空。**397 人（2.77%）**拥有稀有或史诗物品，其中 211 人穿在身上，187 人放在背包里，有 1 人两者兼有。9 人拥有史诗物品。120 个起始城镇中，每个都至少有一名招募报价不超过开局 120 G 的候选人。样本最高报价为 121 G。

资质与财富倍率的皮尔逊相关系数为 **−0.00343**，资质与实际金币的相关系数为 **−0.00691**。样本中有 56 人资质倍率至少为 1.60 且贫穷，另有 517 人资质普通但财富处于最高两档。以上统计只描述开局，后续训练和财产变动均会影响下一次报价。
