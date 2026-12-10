# 艾尔岚内容包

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
| `npcs` | 定义姓名、家乡、出身、性格、偏好和台词。家乡、出身、礼物、法术使用现有 ID。 |
| `dungeons` | 以地下城节点 ID 为键的楼层数组，每层包含 `name` 和 `rows`。可用 `boss` 指定首领 ID。 |

每层地下城至少 12×12，所有行等宽。从 `<` 出发要能到达所有可行走地块，非末层还需一个 `>`。一组 `K` 和 `D` 分别表示钥匙与锁门，`^` 表示陷阱。随机地块 `?` 要与固定可走地块相邻。指定 `boss` 的楼层放置一个 `B`。楼层中的 `H` 与 `Q` 分别让该处进入程序化讨伐和寻宝的候选池，`E` 从该楼层的生态遭遇表选择敌人。

技能 `resourceType` 可为 `mp` 或 `sp`，`resourceCost` 和 `cooldown` 使用非负整数。效果按数组顺序执行。`status` 效果需要状态 ID 和正整数 `duration`，`stackRule` 为 `stack` 时还需要 `maxStacks`。召唤效果的 `summonId` 指向已有敌人模板。敌人、装备的元素抗性范围为 −0.50 至 0.75。核心 `skills.json` 与包内 `skills` 使用同一种格式，已有火花、冰刺、治疗和守护的 ID 仍由核心提供。

每种记录的 ID 在整个目录中唯一。构建错误会给出内容包或数据位置；修改文件后重新构建即可。已发放委托和存档保留已引用的 ID，发布过的内容建议保持 ID 稳定。

`southern-wastes.json` 加入南部荒原的城镇、道路、人物和道具，`southern-dungeons.json` 提供这些地下城的实际布局。程序可通过 `PACKS` 查看包清单，并通过 `CONTENT_PROVENANCE` 查看每条数据的来源 ID。
