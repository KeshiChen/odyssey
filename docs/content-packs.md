<a name="en"></a>

# Ailsran content packs

**English** · [简体中文](#zh-cn)

Place UTF-8 JSON files in `src/content/packs/` and run `npm run build`. The build reads packs in filename order and validates the merged data. Files can reference one another. Both the web game and the standalone offline file include all content that passes validation.

This example adds a celadon cup to the shop in Tidegate City (潮门城).

```json
{
  "id": "harbor-ceramics",
  "formatVersion": 1,
  "items": [
    {
      "id": "celadon_cup",
      "name": "潮青釉杯",
      "type": "trade",
      "price": 26,
      "description": "潮门炉匠烧成的小杯，釉下有像浪痕一样的细纹。",
      "towns": ["harbor"],
      "stock": 3
    }
  ]
}
```

| Field | Format and purpose |
| --- | --- |
| `id`, `formatVersion` | Give each pack a unique ID. The current format version is the integer `1`. Record IDs must start with a lowercase English letter. Subsequent characters may be lowercase English letters, digits, hyphens or underscores. |
| `regions` | An object keyed by region ID. Each entry includes an `id` matching its key, a `name` and a `description`. The map supports five region slots, `river`, `north`, `west`, `coast` and `south`. |
| `nodes` | An array of towns or dungeons. Coordinates `x` and `y` are integers from 0 to 1000. Each town needs at least two recruitable characters and one permanent resident. Dungeon nodes declare `floors`. |
| `edges` | Undirected roads such as `{"a":"home","b":"outpost","hours":24,"risk":0.12}`. Risk ranges from 0 to 1. Travel time must be a positive, even number of hours so that the midpoint falls on a whole hour. Every location must be reachable from Creekbridge Village (溪桥村). |
| `items` | Define prices, descriptions, equipment stats, quality, slots, requirements, stack limits and effects. Use `towns` and `stock` to specify which towns carry an item and how many units they stock. Each listed town must have a shop. |
| `enemies` | Define combat stats, behavior weights, morale, skills, boss phases and `loot`. Each drop specifies an item ID, a probability from 0 to 1 and an optional quantity. |
| `skills` | Define costs, cooldowns, targets and effects for spells or physical skills. Use `availableAt` to specify which towns teach the skill. |
| `npcs` | Define names, hometowns, backgrounds, personalities, preferences and dialogue. Use existing IDs for hometowns, backgrounds, gifts and spells. Optional partial `stats` and `equipment` fix selected values for a named character. See [resident generation](resident-generation.md). |
| `dungeons` | An object keyed by dungeon node ID. Each value is an array of floors. Each floor includes `name` and `rows`, plus an optional `boss` ID. |

Each dungeon floor must be at least 12×12 tiles with rows of equal width. Every walkable tile must be reachable from `<`. Every floor except the last also needs a `>`. Use a paired `K` and `D` for a key and a locked door, and `^` for a trap. Each random tile `?` must border a fixed walkable tile. A floor with a `boss` needs one `B`. Mark tiles with `H` or `Q` to make them eligible for procedurally generated hunts or treasure hunts respectively. An `E` draws enemies from the floor's encounter table.

A skill's `resourceType` may be `mp` or `sp`. Both `resourceCost` and `cooldown` must be nonnegative integers. Effects resolve in array order. A `status` effect requires a status ID and a positive integer `duration`. If `stackRule` is `stack`, also specify `maxStacks`. A summon effect's `summonId` must reference an existing enemy template. Elemental resistance on enemies and equipment ranges from −0.50 to 0.75. The core `skills.json` and each pack's `skills` array use the same format. The core still supplies the original IDs for Spark, Ice Spike, Heal and Ward.

For a new course, set either `"nativeOrigins": ["warrior", "ranger"]` or `"universalLearning": true`. The list must contain at least one distinct origin ID from `warrior`, `ranger`, `mage`, `priest` and `scholar`. Unknown and repeated IDs fail validation. Core and faction courses require an explicit classification. External format-1 courses that omit both fields default to universal for compatibility.

`learnCost` supplies both gold tuition and base potential. Optional positive integer `goldCost` and `potentialCost` override each independently. With `learnCost: 0`, an ordinary course requires both overrides to charge a fee. Without overrides it stays free and still takes lesson time. A faction's `learnFee` sets gold tuition. See the [course rules and catalogue](skill-learning.md) for specialization, discounts and faction potential.

IDs must be unique across the entire catalog within each record type. Build errors identify the pack or the location of the invalid data. Correct the file and rebuild. Keep published IDs stable because existing quests and save files retain references to them.

`southern-wastes.json` adds towns, roads, characters and items to the Southern Wastes. `southern-dungeons.json` supplies the corresponding dungeon layouts. In code, use `PACKS` to list packs and `CONTENT_PROVENANCE` to look up the source ID of each record.

---

<a name="zh-cn"></a>

# 艾尔岚内容包

[English](#en) · **简体中文**

将 UTF-8 JSON 文件放入 `src/content/packs/`，之后运行 `npm run build`。构建器按文件名顺序读取内容包，然后检查合并结果。文件之间可以互相引用，游戏和可双击打开的离线版都会包含通过检查的内容。

下面的内容包为潮门城商店增加一种商品。

```json
{
  "id": "harbor-ceramics",
  "formatVersion": 1,
  "items": [
    {
      "id": "celadon_cup",
      "name": "潮青釉杯",
      "type": "trade",
      "price": 26,
      "description": "潮门炉匠烧成的小杯，釉下有像浪痕一样的细纹。",
      "towns": ["harbor"],
      "stock": 3
    }
  ]
}
```

| 字段 | 格式与用途 |
| --- | --- |
| `id`、`formatVersion` | 包 ID 唯一，当前版本为整数 `1`。记录 ID 由小写英文字母起头，后续可用小写字母、数字、短划线和下划线。 |
| `regions` | 以地区 ID 为键的对象，条目包含同名 `id`、`name` 和 `description`。地图支持 `river`、`north`、`west`、`coast`、`south` 五个地区槽位。 |
| `nodes` | 城镇或地下城数组。坐标 `x`、`y` 为 0–1000 整数。城镇至少有两名可招募人物和一位常驻人物。地下城节点声明 `floors`。 |
| `edges` | 形如 `{"a":"home","b":"outpost","hours":24,"risk":0.12}` 的无向道路。风险 0–1，时长为正偶数小时，便于在整数小时处结算道路中点。所有地点须能由溪桥村抵达。 |
| `items` | 定义价格、描述、装备属性、品质、槽位、需求、堆叠上限和效果。商店库存用 `towns` 和 `stock` 指向带商店设施的城镇。 |
| `enemies` | 定义战斗属性、行为权重、士气、技能、首领阶段和 `loot`。掉落以物品 ID、0–1 概率和可选数量描述。 |
| `skills` | 定义法术或物理技能的消耗、冷却、目标和实际效果。可用 `availableAt` 指定教学城镇。 |
| `npcs` | 定义姓名、家乡、出身、性格、偏好和台词。家乡、出身、礼物、法术使用现有 ID。可用可选的 `stats` 和 `equipment` 固定指定属性及装备槽，见[居民生成](resident-generation.md#zh-cn)。 |
| `dungeons` | 以地下城节点 ID 为键的楼层数组，每层包含 `name` 和 `rows`。可用 `boss` 指定首领 ID。 |

每层地下城至少 12×12，所有行等宽。从 `<` 出发要能到达所有可行走地块，非末层还需一个 `>`。一组 `K` 和 `D` 分别表示钥匙与锁门，`^` 表示陷阱。随机地块 `?` 要与固定可走地块相邻。指定 `boss` 的楼层放置一个 `B`。楼层中的 `H` 与 `Q` 分别让该处进入程序化讨伐和寻宝的候选池，`E` 从该楼层的生态遭遇表选择敌人。

技能 `resourceType` 可为 `mp` 或 `sp`，`resourceCost` 和 `cooldown` 使用非负整数。效果按数组顺序执行。`status` 效果需要状态 ID 和正整数 `duration`，`stackRule` 为 `stack` 时还需要 `maxStacks`。召唤效果的 `summonId` 指向已有敌人模板。敌人、装备的元素抗性范围为 −0.50 至 0.75。核心 `skills.json` 与包内 `skills` 使用同一种格式，已有火花、冰刺、治疗和守护的 ID 仍由核心提供。

为新课程填写擅长职业，例如 `"nativeOrigins": ["warrior", "ranger"]`，或指定通用学习 `"universalLearning": true`，二选一。职业列表从 `warrior`、`ranger`、`mage`、`priest`、`scholar` 中至少选一个，未知或重复的 ID 无法通过校验。内置和组织课程必须明确分类。为兼容旧版，格式 1 的外部课程同时省略两个字段时按通用课程处理。

`learnCost` 同时设定金币学费和基础潜能消耗。可选的正整数 `goldCost` 和 `potentialCost` 分别覆盖对应费用。普通课程的 `learnCost` 为 0 时，收费必须同时提供两项正整数费用。两项均省略则课程免费，仍需学习时间。组织课程按章程的 `learnFee` 收取金币。跨职业修正、特质折扣和组织潜能规则详见[学习规则与完整课程表](skill-learning.md#zh-cn)。

每种记录的 ID 在整个目录中唯一。构建错误会给出内容包或数据位置；修改文件后重新构建即可。已发放委托和存档保留已引用的 ID，发布过的内容建议保持 ID 稳定。

`southern-wastes.json` 加入南部荒原的城镇、道路、人物和道具，`southern-dungeons.json` 提供这些地下城的实际布局。程序可通过 `PACKS` 查看包清单，并通过 `CONTENT_PROVENANCE` 查看每条数据的来源 ID。
