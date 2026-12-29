<a name="en"></a>

# Raising a family · v0.11.0

**English** · [简体中文](#zh-cn)

## From conversation to birth

After marriage, talk to your spouse in person. You can use **Housing → Family → Catch up** (住宅 → 家庭 → 聊聊近况) or talk in the tavern, including when travelling together. One successful conversation per day counts. Gifts and stays at home do not count. Each pregnancy takes 1–10 conversations, with a fresh threshold for the next pregnancy. The game announces pregnancy and records the due date in the family panel.

Birth occurs automatically 300 days later, at the same hour. You may be away from home. Each birth has an equal chance of one child or twins. Once this generation has at least three children, conversations stop triggering pregnancies. If the third child is a twin, both children join the household. Only children who have already been born are available for succession.

The newborn panel appears at the next safe stop. Keep the suggested name, choose **Random name** (随机姓名), or enter up to 20 characters. Confirm each twin separately. If you close the panel, return to Housing → Family before adulthood. The child keeps the suggested name until you confirm another. Names do not affect other rolls.

## Guidance and growth

Each child receives a gender, one of the five existing professions and four separate attribute rolls at birth. Choose the initial direction with the name. From the first through the seventeenth birthday, visit an owned residence to adjust the direction once per year of the child's life. The next birthday unlocks a new choice, even when it falls midyear. Skipped changes do not accumulate. Each child has an independent schedule. Guidance affects future growth only.

| Direction | Examples of skills |
| --- | --- |
| Balanced (均衡成长) | A random direction for each lesson |
| Strength (力量) | Brace, armor split, heavy strike |
| Agility (敏捷) | Stealth, trap disarming, quick combo |
| Intelligence (智力) | Trap disarming, elemental spells |
| Spirit (精神) | Healing, support spells, field dressing |

Each attribute starts at half the profession's template value rounded to the nearest integer, plus a separate integer from −2 to +2, with a minimum of 1. Every full month of life, each attribute has a 3% chance to gain one point. The chosen attribute has a 6.8% chance instead. Childhood growth stops at the normal training cap of 40. Starting at age six, a child has a 2.8% chance each month to try a lesson. The game checks the required attributes and enabled content. A new lesson may raise stealth by one level or teach one ability. Existing techniques and spells cannot be learned twice.

The [childhood rules](../src/systems/childhood.ts) use separate seeded rolls by child and month. Saving, reloading, changing a name or waiting in shorter steps preserves these rolls. Selecting a minor as an heir runs the remaining months with the last guidance in effect.

## Succession and aging

At 18, children become residents. An adult heir keeps personal belongings, abilities, skills and training. In addition, the heir receives half the previous protagonist's gold rounded down, the houses and their storage. The retired protagonist keeps the balance, backpack and equipped items. Go to the tavern in the retirement town and choose **Invite** (邀请同行) while there is room in your party. If the previous protagonist dies during a long wait for the heir, the family chronicle remains.

Previous companions keep their attributes. On each birthday from 45 through 59, living characters lose one point in each primary attribute. From the 60th birthday they lose two, with a minimum of one. Loading a save applies no retrospective penalties. The [Information Agency](information-agency.md) recognizes the previous generation's spouse and companions without transferring their private reports.

Older saves retain recorded possessions and trained stats. The game fills missing gender for generated descendants and makes living retired protagonists recruitable. It cannot reconstruct belongings that an older save already discarded during succession.

---

<a name="zh-cn"></a>

# 家庭与子女培养 · v0.11.0

[English](#en) · **简体中文**

## 从交谈到出生

结婚后，在「住宅 → 家庭」选择「聊聊近况」，也可以在酒馆与伴侣当面交谈，包括已经入队的伴侣。每天最多计入一次有效交谈，赠礼、留宿不计入。每次怀孕需要随机 1 至 10 次交谈。收到怀孕喜讯后，可在家庭页查看预产期。

满 10 个月（300 天）后，孩子会在预产时刻自动出生。外出期间也不会错过出生。单胎与双胞胎的概率各为一半。本代有三名或更多子女后不再触发怀孕。如果第三个孩子是双胞胎之一，两个孩子都会出生。退休时只有已经出生的子女可以接任。

到达可安全操作的地点后会弹出取名窗口。可以保留系统起的名字、点「随机姓名」或输入 1 至 20 个字。双胞胎分别确认。关闭窗口后，成年前仍可回到「住宅 → 家庭」取名。未确认时沿用系统给的名字，换名字不会重抽其他信息。

## 成长方向

出生时随机决定性别、五种职业之一和四项初始属性。取名时可以指定成长方向。**从 1 岁至 17 岁，每次生日后都可以在自家住宅调整一次。** 每个孩子独立计算，以出生时刻为准。错过的次数不会累积，改变方向只影响此后的成长。

| 成长方向 | 可能领悟的技能 |
| --- | --- |
| 均衡成长 | 每次领悟时随机选择一个方向 |
| 侧重力量 | 固守、拆甲、蓄劲重击 |
| 侧重敏捷 | 潜行、机关拆解、快斩连式 |
| 侧重智力 | 机关拆解、元素法术 |
| 侧重精神 | 治疗、防护法术、战场包扎 |

每项初始属性取职业模板数值的一半，四舍五入后再独立加上 −2 至 2 的随机整数，最低为 1。每长满一个月，四项属性各有 3% 的机会提升 1 点，侧重属性的概率提高至 6.8%，成长上限为普通训练上限 40。满 6 岁后，每月有 2.8% 的机会尝试领悟技能。系统会检查属性要求和已启用的内容。每次可提升一级潜行或学会一项新技能，已掌握的武技和法术不会重复学习。

[成长规则](../src/systems/childhood.ts)按孩子和月龄分别生成随机结果。存读档、改名、分段等待都不会重抽。选择未成年子女接任时，将沿用最后一次指导的方向，逐月成长至成年。

## 继承与衰老

18 岁时，子女成为独立居民。成年继承人保留自己的属性、训练成果、技能和财物，另获得上一代主角一半金币（向下取整）、住宅和储藏。退隐的主角会带着剩余金币、背包与装备回家。队伍有空位时，可在当地酒馆选择「邀请同行」。若长辈在等待继承人成年期间寿终，仍可查阅家族传记。

上一代队友保留个人属性。所有在世角色从 45 岁到 59 岁，每次生日四项基础属性各减 1 点，从 60 岁生日开始各减 2 点，最低为 1。读档不追扣过去的衰老值。[情报所](information-agency.md#zh-cn)会把上一代主角、配偶与正式旅伴列入熟人名单，已购报告仍归上一代所有。

旧档中已有的训练成果和财物会保留。系统会补全缺少性别的子女和兄弟姐妹，并开放在世退隐主角的招募。旧版本换代时已丢失且没有记录的财物无法从该存档还原。
