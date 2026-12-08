# 架构说明 · Architecture

这份文档回答三个问题：**代码为什么这么分**、**改东西应该改哪里**、
**哪些是改动时不能破坏的约定**。它是给第一次接手这个项目的人写的，
也假定你还没读过引擎代码。

## 一、分层

思路借鉴 [XMage](https://github.com/magefree/mage)（MIT）：**规则引擎与表现层完全分开**。
一个对局游戏的"真相"只有一份，界面只是它的一扇窗户。

```
┌──────────────────────────────────────────────────────────────┐
│ 表现层  js/ui/                                                │
│   ui.js        对局页面：渲染、点击路由、战斗演出、开局设置面板 │
│   cardview.js  卡面外观（纹章/费用/配色），对局与编辑器共用      │
│   deckstore.js localStorage 薄封装（浏览器 API 只允许出现在这里）│
│   deckeditor.js 牌库编辑器页面                                 │
│   sound.js     WebAudio 合成音效                              │
├──────────────────────────────────────────────────────────────┤
│ 决策层  js/ai/ai.js   启发式打分，只调用引擎公开 API            │
├──────────────────────────────────────────────────────────────┤
│ 数据层  js/data/cards.js  59 张原创卡 + 两副预组牌库            │
├──────────────────────────────────────────────────────────────┤
│ 规则层  js/engine/     纯函数式状态机，不碰 DOM                 │
│   core.js    常量、uid、洗牌、状态工厂 newGame、日志            │
│   rules.js   费用、攻防、关键词、合法性、状态检查(SBA)、目标     │
│   stack.js   施放、目标选择、堆叠 LIFO 结算、效果执行            │
│   turn.js    13 步骤状态机、优先权、战斗宣告、清理、调度          │
│   deck.js    构筑规则：统计、校验、自动补牌、导入导出            │
└──────────────────────────────────────────────────────────────┘
        tests.html + js/tests.js   59 项白盒单测（只加载 engine/data/ai）
        tools/run-tests.mjs        同一批断言的无头运行器（CI 用）
```

## 二、四条不变式

改代码时如果破坏了下面任何一条，这个 PR 就偏离设计了：

1. **引擎不碰 DOM。** `js/engine/`、`js/data/`、`js/ai/` 里出现
   `document` / `localStorage` / `querySelector` 就是 bug。
   正因为如此，`tests.html` 能在没有界面渲染的情况下验规则，
   联网对战时这三块也能原样搬到服务端进程里跑。
2. **加一张卡只改数据。** 新卡是 `cards.js` 里的一条
   `C({ id, name, colors, type, cost, … })`。
   如果你发现必须改引擎才能描述它，说明你在加新机制，先开 issue。
3. **UI 不做规则判断。** 按钮是否可点、牌是否变灰，来自
   `ARC.canCast` / `ARC.sorcerySpeed` / `ARC.canAttack` 这些引擎函数；
   UI 只把点击翻译成 `ARC.startCast(st, …)` 之类的调用。
   唯一允许 UI 写的状态字段是 `st.fxMode`（一个"要不要在战斗伤害步骤停下等我演出"的开关）。
4. **`st` 是唯一的数据源。** 没有第二份"界面状态"和"引擎状态"，
   重渲染靠读 `st` 生成 HTML；因此任何动作之后只要 `render()` 一次就能自洽。

## 三、状态对象 `st`

`ARC.newGame(deckA, deckB, nameA, nameB)` 返回一个普通对象，测试和 UI 都在读它。

| 字段 | 含义 |
| --- | --- |
| `players[2]` | 每人：`name, life, library, hand, battlefield, graveyard, exile, mana{W,U,B,R,G,C}, landPlayed, mulligans` |
| `first` / `active` | 先手座位 / 当前回合玩家 |
| `turnNumber` / `stepIndex` | 回合数 / 当前步骤在 `ARC.STEPS` 里的下标（`ARC.step(st)` 取名字） |
| `stack` | 堆叠：`{ uid, defId, controller, targets }`，数组尾部是顶 |
| `priority` / `passed[2]` | 当前持有优先权的座位 / 双方本窗口是否已让过 |
| `waitingFor` | **界面唯一该看的东西**：`{ type, player, … }`，见下表 |
| `attackers` / `blocks` | 攻击者 uid 数组 / `{ 攻击者uid: [阻挡者uid…] }` |
| `pendingCast` | 正在选目标的那次施放 `{ player, cardUid }` |
| `manaTaps` | 本步骤的产费横置记录，支持"再点一次撤销" |
| `fxMode` / `combatFx` | 演出开关 / 待播放的伤害分配计划 |
| `over` | `null` 或 `{ winner, reason }`，`winner` 是座位号或 `'draw'` |
| `log` | 字符串数组，超过 400 条从头裁剪（只影响回看，不影响规则） |

`waitingFor.type` 是一个封闭集合，UI 的按钮、AI 的分支都按它分派：

| type | 谁在行动 | 界面提供 | AI 行为 |
| --- | --- | --- | --- |
| `mulligan` | 调度中的玩家 | 保留 / 调度 | `AI.keepHand` 按地数判 |
| `bottom` | 调度过的玩家 | 点选后确认置底 | 退回多余的地 + 最贵的咒语 |
| `priority` | 持优先权者 | 让过、点手牌施放、点地产费 | 反击→下地→出牌→让过 |
| `target` | 施放者 | 高亮合法目标，可取消 | `AI.pickTarget` |
| `attackers` | 当前回合玩家 | 点选/全部攻击/确认 | 掂量交换后确认 |
| `blockers` | 防御方 | 先选阻挡者再分配 | 换得动或要保命才挡 |
| `combatFx` | 无（等演出） | 播放对撞，可跳过 | `isWaitingFor` 直接排除 |
| `discard` | 当前回合玩家 | 点选手牌后确认弃牌 | 先扔最没用的 |
| `gameOver` | 无 | 结束横幅 | 返回 `null` |

## 四、一次点击走完整条链

以"施放一张需要目标的瞬间"为例：

```
点手牌          ui.js onHandClick
  └─ ARC.startCast(st, p, uid)          stack.js  检查优先权/时机/法力
       └─ waitingFor = { type:'target' }  ← 界面据此高亮目标
点目标          ui.js onPermClick / onPlayerClick
  └─ ARC.chooseTarget(st, target)
       └─ ARC.targetValid(...)           rules.js  合法目标集合
            └─ ARC.finishCast(...)       付费用 → 手牌移入堆叠 → 保留优先权
让过            ARC.passPriority(st, p)  turn.js
  └─ 双方都让过：堆叠非空 → ARC.resolveTop（LIFO 结算）
                堆叠为空 → ARC.advance（进步骤）
结算            ARC.resolveTop
  └─ 永久物进战场 / 瞬间法术逐条 applyEffect
  └─ ARC.sba(st)   ← 任何玩家重新获得优先权之前执行状态检查
```

回合骨架在 `turn.js`：`beginStep` 做该步骤的固定动作并设置 `waitingFor`，
需要玩家介入的步骤直接 `return`，不需要的（重置、抽牌、清理）走
`advance → beginStep` 递归推进；`cleanup` 之后 `nextTurn` 交换 `active`。
13 个步骤的定义与规则含义见 [rules.md](rules.md)。

## 五、战斗伤害为什么要"先算再落地"

`ARC.planCombatDamage(st, phase)` 是**纯规划**：只读 `st`，返回
`{ defIdx, phase, hits, life, lifegain }`（`hits` 是"谁打到谁、几点、带不带死触"
的列表），不修改任何状态。`ARC.applyCombatPlan` 才真的扣血，
然后 `ARC.sba` 判死亡。

这么切是为了界面：`st.fxMode` 打开时，`beginStep` 在伤害步骤把计划塞进
`st.combatFx` 并把 `waitingFor` 设成 `combatFx`，UI 拿同一份计划去播
"冲锋 → 对撞 → 致命预告（☠）→ 落地"，播完调 `ARC.resolveCombatFx` 落地。
测试里 `fxMode` 关闭，规划与落地由同一次调用连续完成——所以演出永远不可能
改变规则结果，它只是同一份数据换了个画法。

先攻/连击靠 `phase` 参数复用同一条路：`'first'` 轮只让有先攻或连击的生物出手，
`'normal'` 轮让没先攻的（以及连击的第二轮）出手。

**分轮判定必须"逐生物"独立**：同一对战斗单位里，攻击者本轮不出手，不代表阻挡者也不出手
（2/2 无先攻撞 2/2 先攻，第一轮该由阻挡者单方面打死对方）。
`planCombatDamage` 里判定攻击者本轮能否行动的 `atkActs` 绝不能写成整轮 `continue`，
否则会连带跳过阻挡者的 `riposte`，先攻在防守方就静默失效了——
这条已有回归用例兜着（`js/tests.js` 的"先攻在防守方同样成立""0 攻击力的攻击者不会吞掉先攻阻挡者的反击"）。

## 六、构筑规则也在引擎里

`js/engine/deck.js` 是"什么算一副牌"的唯一答案：

- `ARC.copyLimit(def)`：基本地不限张数，其余最多 4 张；
- `ARC.validateDeck(ids)`：返回 `{ ok, errors, warnings, stats }`。
  `errors` 阻断开局（张数、未注册 id、同名超限），
  `warnings` 只是建议（地数区间 `20~26`、没有生物、平均费用 > 4、含非基本地）；
- `ARC.autoFill` / `ARC.parseDeck` / `ARC.exportDeck` / `ARC.deckListText`：
  补牌、导入、导出、人读牌表。

牌库编辑器 `deck-editor.html` 和开局设置面板都调用 `ARC.validateDeck`，
所以"编辑器说合法"与"引擎开局时认账"天然是同一件事，不会出现两边判得不一样。
浏览器本地存储（`localStorage`）留在 `js/ui/deckstore.js`，引擎对它的存在毫不知情。

## 七、AI 的边界

`js/ai/ai.js` 是一个"只读 `st`、只写通过引擎 API 的改动"的决策器：

- 入口是 `ARC.ai.step(st)`：看 `st.waitingFor`，代它座位上的玩家走**一步**，
  返回一句人类可读的动作描述（UI 拿去写日志），`null` 表示不该它动；
- `ARC.ai.isWaitingFor(st, idx)` 让 UI 判断"现在是不是该叫 AI"；
- `ARC.ai.run(st, idx)` 一口气走完，自对弈与未来的服务器端用它。

它是启发式打分（`cardScore`、`threat`、`KW_WORTH`），不是搜索树，
所以它能被单测（`tests.js` 里 6 项）、能原样搬到服务器，也随时可以被换成
更强的实现——只要还遵守上面那两个入口的契约。

## 八、联网对战的落点

静态托管（GitHub Pages）跑不了权威服务器，所以联网对战目前是设计文档：
[docs/networking.md](docs/networking.md)。关键是**现在的分层已经为它准备好了**：
`engine/` + `data/` + `ai/` 三块不含任何浏览器 API，可以直接放进 Node 进程；
`ui/` 把"点一下调 ARC.xxx"换成"点一下发一条消息"。
