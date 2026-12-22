<a name="en"></a>

# Crime, town fines, and bounties · v0.9.0

**English** · [简体中文](#zh-cn)

## Collect a bounty without accepting a quest

1. Start a new Classic World (经典世界) with seed `7`, world simulation enabled and a warrior (战士). Go directly to the square (广场) in Creekbridge Village (溪桥村). Look for Bren (布伦). His name appears in red with the **Wanted** (通缉) marker. The village offers 150 G for his death. If you wait before visiting, he may travel.
2. Check the warrant and choose **Assassination** (暗杀). With the protagonist alone, the preview shows **27%**. The first attempt succeeds on this seed if you follow these steps. A failed attempt starts the same fight as **Assault** (袭击). A wanted target fights without guards or a new assault fine.
3. If the party kills him, open **Quest Log → Active → Unclaimed bounties** (委托日志 → 进行中 → 待领取赏金). The notice gives the original authority, town, date, and amount. **Locate Creekbridge Village** (定位溪桥村) opens the map at the paying town, even if Bren died elsewhere.
4. At the issuing town, open **Tavern → Quest board** (酒馆 → 委托公告) and choose **Collect bounty** (领取赏金). In this example the protagonist still has 120 G after the kill and 270 G after collection. Payment happens once. The living party members present at collection split it under the usual quest reward rules. A change of government leaves the paying town and original authority on the warrant intact.

To try combat instead, start over with the same settings and choose **Assault**. Bren starts with 105 HP, 50 MP, 55 SP and a short bow (芦渡短弓). Each encounter uses the resident’s actual stats, skills and equipment. Another seed can change his abilities and belongings. The opening warrant still pays 150 G. [Recruitment fees](npc-interactions.md) and the value of a resident’s possessions do not set the bounty.

An [Information Agency report](information-agency.md) records the wanted status at the time of consultation. Check the current interaction confirmation before acting on an old report.

## Which payment applies?

| Outcome | Result |
| --- | --- |
| The party kills a wanted resident in a direct fight or by assassination | The independent bounty becomes claimable. Any active quest requiring that person alive closes without a completion reward. The party leaves the victim’s possessions untouched. |
| The player chooses **Attempt capture** (尝试拘捕) in a capture quest and wins | The target survives in custody. The warrant closes. Existing confiscation rules apply, and reporting the quest pays the contract reward. |
| The player uses the separate black market assassination objective | The warrant closes. The original contract alone can pay for this outcome. |
| The resident dies of old age or another unrelated cause | The warrant closes without payment. |
| A tavern offer expires, is abandoned, or disappears when a resident moves | The independent warrant remains in effect while the target is alive and free. |

A warrant can predate a capture contract. A different town may subsequently offer a separate price for bringing that person in alive. Use the quest action to pursue a live capture. Killing the target cannot count as a successful arrest.

## Road jurisdiction

During a [road encounter](road-encounters.md), only the target fights back. Assault on an ordinary traveler raises the wanted level by 40 under the authority controlling the nearer endpoint. At the exact midpoint the smaller node ID wins in either direction. No town fine or local security loss applies. An existing town fine still triggers its normal gate interception. A wanted target keeps the original bounty, and an independent death earns no reward.

## Settle a town fine

Assaulting an ordinary resident in town immediately incurs a 1,000 G fine in that town. The resident fights alongside 2–5 guards. The same rule applies when a failed theft or assassination turns into an assault. Each incident is charged once, regardless of the battle outcome. The assault also costs 8 regional reputation and, where applicable, 8 national reputation.

For both town assaults and gate interceptions, two guards always respond. Each of three additional guards independently joins with a probability that increases linearly from 15% at security 0 to 85% at security 100. Without local security data, each has a 50% chance. The town and in-game hour determine the seeded draw. Once the guards stop you, payment options and partial payments keep the same group.

- In any town, open **Major fines** (重罪罚款) under **Current location** (当前地点) or at the **Square** (广场). Expand a debt to see each victim, date, original authority, charge, and amount paid. **Pay in full** (缴清重罪罚款) and **Partial payment** (部分缴纳) use the protagonist’s own gold and pay the oldest charges first.
- At 500 G of unpaid fines in a town, guards begin intercepting every return. Paying 600 G of a 1,000 G fine leaves 400 G due and keeps interception active. Pay the remaining 400 G to stop it. Time, escape, surrender, detention, and victory leave the debt in place.
- The gate battle pauses before the first turn. You can pay, **Turn back** (原路折返), **Accept detention** (接受拘押), or **Fight the guards** (迎战卫兵). Detention costs time and permits entry even if the party cannot pay.
- Town fines are tracked separately from ordinary regional or national wanted levels and contract debts. Clearing a town fine leaves any other hold for separate resolution. Each incident retains its original jurisdiction after a transfer of territory.

## Generation and saves

[The bounty settings](../src/content/bounties.json) specify the Classic World opening target, the 150 G opening reward, and the 80–500 G range for newly issued warrants. A Random World can start with a local warrant for a recruitable resident with nonpositive alignment. For further capture offers, a stable draw using the resident seed and NPC ID qualifies roughly 55% of eligible residents with nonpositive alignment. An offer must actually be posted to create a warrant. Board refreshes cannot reroll eligibility or replace an existing warrant. [Town justice settings](../src/content/balance.json) control fines and the enforcement threshold.

The registry retains one record per target. A warrant starts as `active`, becomes `claimable` on a qualifying kill, and ends as `claimed` after collection. An arrest or unrelated death moves an active record to `cancelled`. Saves retain dated receipts for earned and paid rewards. When loading a v0.6.0 save with no registry, existing accepted capture quests take priority over unaccepted offers. Past deaths and arrests do not earn retroactive rewards.

The next generation keeps the world’s warrants, outstanding bounty claims, and payment records. The predecessor’s personal fines stay in the family archive. The heir starts without those liabilities.

---

<a name="zh-cn"></a>

# 犯罪、城镇罚款与悬赏 · v0.9.0

[English](#en) · **简体中文**

## 不接委托也能领取赏金

1. 新建经典世界，种子填 `7`，选择战士出身，启用世界模拟。直接前往溪桥村的「广场」找到布伦。红色姓名旁有「通缉」标记，溪桥村悬赏 150 G。如果先等待一段时间，布伦可能已经出门。
2. 核对通缉状态后选择「暗杀」。主角独自行动时预览显示 **27%**，按上述顺序操作，第一次检定就会成功。若检定失败，则转为「袭击」战斗。袭击通缉对象时，卫兵不会参战，也不会新增袭击罚款。
3. 队伍击杀布伦后，打开「委托日志 → 进行中 → 待领取赏金」，查看签发机关、城镇、击杀日期与金额。即使布伦在别处身亡，「定位溪桥村」也会在地图上标出发放赏金的城镇。
4. 回到签发城镇，在「酒馆 → 委托公告」选择「领取赏金」。本例中主角击杀布伦后仍有 120 G，领赏后才增至 270 G。每笔只能领取一次，按委托报酬规则由领取时在队的存活正式成员均分。领土易主后，原签发机关和领取地点保持不变。

想试试正面交战，可用相同设置重新开局，改选「袭击」。本局布伦有 105 点生命、50 点灵力、55 点体力，装备芦渡短弓。战斗沿用居民本人的实际属性、技能与装备。换个种子，布伦的能力和身家可能改变，但开局悬赏仍是 150 G。[招募费](npc-interactions.md#zh-cn)和个人财产价值都不决定赏金。

[情报所的报告](information-agency.md#zh-cn)保留查询时的通缉状态。旧情报可能已经过时，行动前请核对确认窗口里的当前状态。

## 道路辖区

[旅途偶遇](road-encounters.md#zh-cn)时，只有目标本人迎战。袭击普通旅人时，较近端点的管辖方将通缉提高 40。正中间按端点标识符的字典序取较小者，两种行进方向结果一致。不会新增城镇罚款或降低当地治安。此前未清的重罪罚款仍会触发入城拦截。通缉犯沿用原签发地的悬赏，自行遇难不会产生可领赏金。

## 不同结果怎样结算

| 结果 | 结算方式 |
| --- | --- |
| 队伍在直接交战中击杀通缉对象，或暗杀成功 | 独立悬赏转为待领取。要求目标存活的进行中委托终止，无法取得完成报酬。队伍不会自动拿走死者财物。 |
| 在拘捕委托中选择「尝试拘捕」并获胜 | 目标活着被收押，通缉令注销。沿用原有财物缴获规则，回去报告后领取委托报酬。 |
| 执行黑市委托中单独的暗杀目标 | 通缉令注销，只能按原黑市委托结算。 |
| 居民寿终或因其他与玩家无关的原因离世 | 通缉令注销，不产生赏金。 |
| 酒馆公告到期、玩家放弃委托，或居民离开后公告撤下 | 只要目标仍存活且未被收押，独立通缉令继续有效。 |

通缉令可能早于拘捕委托。其他城镇后来也可能开出不同金额的活捉报酬。想活捉目标，请从委托中发起拘捕，击杀无法完成活捉要求。

## 缴纳城镇罚款

在城内袭击普通居民时，当地立即记下 1,000 G 重罪罚款，居民与 2～5 名卫兵一起迎战。偷窃或暗杀失败转入袭击时也沿用这一规则。无论战斗结果如何，同一事件只罚一次。袭击还会降低 8 点地区声望，有国家管辖时另降 8 点国家声望。

城内袭击普通居民和城门拦截均有 2 名卫兵到场，另有 3 名卫兵分别独立判定是否增援。每人的增援概率随当地治安从 0 到 100 线性提高，由 15% 升至 85%。没有治安数据时按 50% 计算。相同种子下，同一城镇在同一游戏小时内的抽取结果一致。被拦截后，查看选项和部分缴款都不会重抽人数。

- 在任意城镇的「当前地点」或「广场」查看「重罪罚款」。展开账目可查看每起事件的受害人、日期、原签发机关、罚金和已缴金额。「缴清重罪罚款」和「部分缴纳」都使用主角的个人金币，按时间先后清偿。
- 某城累计欠款达到 500 G 后，每次再次入城都会遭到卫兵拦截。例如，欠款 1,000 G 时缴纳 600 G，仍欠 400 G，拦截继续。缴清剩余 400 G 后才会解除。等待、逃跑、投降、拘押和战胜卫兵都不会抵扣欠款。
- 城门战斗在首回合前暂停。此时可缴款、「原路折返」、「接受拘押」或「迎战卫兵」。无力缴款时，可选择接受拘押，花费时间后入城。
- 城镇重罪罚款与普通地区或国家通缉、委托违约债分别记录。缴清某城罚款后，其他拦截仍须单独处理。领土易主后，每笔事件保留原管辖机关。

## 生成规则与存档

[悬赏配置](../src/content/bounties.json)指定经典世界的开局目标、150 G 开局赏金和新通缉令 80–500 G 的金额范围。随机世界可从起始城镇善恶值不高于零的可招募居民中选择悬赏目标。其他拘捕公告使用居民种子和角色编号进行稳定抽样，约 55% 满足条件且善恶值不高于零的居民可成为候选人。实际发布公告时才登记通缉令。刷新公告不会重抽资格或改写已有悬赏。[城镇司法配置](../src/content/balance.json)控制罚款数额和持续拦截门槛。

每名目标只有一条悬赏记录。通缉令从有效（`active`）转为待领取（`claimable`），发放后记为已领取（`claimed`）。收押或无关死亡会使有效通缉令转为已注销（`cancelled`）。存档保留取得赏金资格与实际领款的时间和凭据。读取没有悬赏登记的 v0.6.0 旧档时，优先从已接取的拘捕委托恢复，再处理尚未接取的公告。过去的死亡或拘捕不补发赏金。

换代后，世界中的通缉令、待领取赏金和已付款记录继续保留。前代的个人罚款留在家族档案中，继承人无需代为偿还。
