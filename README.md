# ARCANUM · 空想对决

一个开源的集换式卡牌对战游戏网页原型，玩法机制致敬《万智牌》（Magic: The Gathering），
但**全部卡牌、名称、美术均为原创**，与威世智（Wizards of the Coast）无任何关联。

> 正式名 **ARCANUM · 空想对决**（Phantasm Duel）；GitHub 仓库与本地文件夹同名 `Arcanum`，
> 代码中的全局命名空间为 `ARC`。

## English

**ARCANUM · Phantasm Duel** is an open-source collectible card game prototype that runs
entirely in the browser — no build step, no dependencies, no server.

- **Play**: live at <https://andersonzhao.github.io/Arcanum/> (or open `index.html` locally),
  pick a mode on the setup screen — **play against the built-in AI**
  or two-player hotseat on one device. Seven preset decks are ready to play (see below).
  Online play is still on the roadmap (design doc: [docs/networking.md](docs/networking.md)).
- **Deck builder**: open `deck-editor.html` to build, validate, auto-fill, save
  (browser `localStorage`) and import/export decks; those decks are playable right away.
- **Test**: open `tests.html` — 67 white-box engine tests, executed in the browser
  (`node tools/run-tests.mjs` runs the same assertions headless).
- **Rules**: a deliberately reduced subset — the real stack with response windows, the 13-step
  turn (including a separate first-strike damage step), 10 keywords (flying, reach, defender,
  haste, vigilance, trample, lifelink, deathtouch, first strike, double strike),
  London mulligan and state-based actions. Planeswalkers, triggered abilities and the layer
  system are out of scope. See [docs/rules.md](docs/rules.md).
- **Architecture**: the rules engine (`js/engine/`), card data (`js/data/`) and the AI
  (`js/ai/`) never touch the DOM and are tested independently of the UI (`js/ui/`) —
  a layering idea borrowed from XMage. See [docs/architecture.md](docs/architecture.md).
- **Contributing**: adding a card is a data-only change; see
  [CONTRIBUTING.md](CONTRIBUTING.md) and the `good first issue` label.
- **IP**: mechanics only. No Wizards of the Coast trademarks, card names, rules text, artwork
  or mana symbols; all 91 cards are original.
- **License**: MIT. AI assistance was used and is disclosed in the section below.

## 运行

无需构建、无需依赖、无需服务器：

- **玩游戏**：双击 `index.html` → 选择「人机对战」或「双人同屏」与双方牌库 → 开始对局
- **组牌库**：双击 `deck-editor.html`（筛选、±1、自动补牌、校验、保存、导入导出）
- **跑测试**：双击 `tests.html`（67 项引擎规则单元测试，浏览器内运行）；
  装了 Node 也可以 `node tools/run-tests.mjs`，CI 用的就是它

## 玩法

双人 1v1，各 20 点生命、60 张牌库（**七副预组**任选，也可换成自己在编辑器里组的牌库）。
完整回合结构（13 步骤，含独立的先攻伤害步骤）、五色法力、**真堆叠与响应窗口**（后进先出、瞬间可响应）、
战斗宣告与合挡、10 个关键词异能（飞行/延势/践踏/敏捷/警戒/系命/死触/守军/**先攻**/**连击**）、
伦敦调度、状态检查（SBA）。先攻与连击按**每个生物各自**分轮，攻防两侧同等生效：
2/2 先攻阻挡 2/2 普通时，是阻挡者先出手、攻击者连还手的机会都没有；
但第一轮杀不死对手的话，第二轮照样挨打——先攻不是免伤。
规则细节与裁剪范围见 [docs/rules.md](docs/rules.md)。

**人机对战**：内置 AI 对手「空想傀儡」坐在二号位，手牌扣置，每步动作（下地/施放/反击/
攻击/阻挡/让过）都会写进右侧对局日志，方便复盘。它是启发式打分而非搜索树——
会算法力、会权衡交换、会留反击给大咒语，但不会预埋三步计划。
换到「双人同屏」仍是原来两人共用一台设备的玩法。

界面：己方手牌与战场信息常显，行动按钮（让过/全部攻击/确认攻击/确认阻挡…）在各自玩家栏内；
无可宣告的生物时按钮显示「放弃攻击」「放弃阻挡」。战斗伤害分先攻轮与正常轮，每轮各播放一次
生物对撞演出（冲锋、撞击火花、致命预告，可一键跳过，尊重系统的减少动态偏好）；伤害按万智牌习惯
直接扣在卡牌右下角 x/y 的防御力上（死触标记 ☠），清理步骤回满。音效为 WebAudio 合成，
顶栏一键静音。

**EN: Gameplay**

Two players play head-to-head, each starting with 20 life and a 60-card deck.
Choose from seven preset decks or bring a deck built in the editor. The game
has a 13-step turn, including a separate first-strike damage step, five mana
colors, and a stack that resolves last in, first out, with response windows
for instants. Players declare attackers and blockers, and several creatures
can block the same attacker. The ten keyword abilities are flying, reach,
trample, haste, vigilance, lifelink, deathtouch, defender, first strike, and
double strike. The game also implements the London mulligan and state-based
actions.

First strike and double strike are evaluated per creature and work the same
for attackers and blockers. A 2/2 blocker with first strike defeats an
ordinary 2/2 attacker before the attacker can deal damage back. If the
opposing creature survives the first-strike step, it can still deal damage
in the regular damage step; first strike is not damage prevention. See
[docs/rules.md](docs/rules.md) for rule details and what is out of scope.

In the AI mode, the built-in opponent **Phantasm Puppet** (空想傀儡) takes seat
two and keeps its hand hidden. The match log on the right records each action:
playing lands, casting or countering spells, attacking, blocking, and passing
priority. The AI scores choices heuristically rather than searching a game tree:
it counts mana, weighs combat trades, and saves counterspells for big spells,
but does not plan several moves ahead. Hotseat mode still lets two players
share one device.

Your hand and battlefield information stay visible. Action buttons such as
Pass, Attack All, Confirm Attackers, and Confirm Blockers are in each player's
panel. If no eligible creatures can be declared, the buttons offer to skip
attacking or blocking. First-strike and regular combat damage each have their
own clash animation with charges, sparks, and lethal-damage indicators. The
animations can be skipped with one click and respect the system's reduced-motion
preference. Marked damage is subtracted from the toughness displayed in the
bottom-right power/toughness label, without changing base toughness. Deathtouch
is marked with ☠, and the display resets at cleanup. Sound effects are synthesized
with Web Audio and can be muted from the top bar.

## 预组牌库

开局设置面板与牌库编辑器都直接列这七副，选完就能打（每副 60 张，同名 ≤4，基本地不限）：

| 预组 | 色组 | 地 | 打法 | 关键牌 |
| --- | --- | --- | --- | --- |
| 野性怒火 | 红绿 | 24 | 中速压制：膨胀 + 践踏溢出 | 荒野猎手、苔原野兽、熔岩箭 |
| 苍穹秩序 | 白蓝 | 24 | 节奏控制：飞行 + 反击 + 回手 | 苍穹守望者、失效、净化之光 |
| 暮光誓约 | 白黑 | 24 | 系命换血：先攻站场 + 硬去除 | 暮光誓骑、破晓剑客、送终 |
| 深渊谋略 | 蓝黑 | 24 | 慢速控制：抽牌 + 反击 + 大飞行 | 谜雾斯芬克斯、远见卓识、血色飨宴 |
| 烈焰快攻 | 纯红 | 20 | 极速抢血：敏捷 / 先攻 + 烧 | 疾剑学徒、掠帆海盗、地狱熔兽 |
| 林冠誓约 | 绿白 | 24 | 生物膨胀：光环 + 警戒 + 延势 | 林冠骑士、团结旗帜、勇气礼赞 |
| 灰烬契约 | 红黑 | 24 | 去除开路：死触 + 先攻 + 直伤 | 灰烬术士、影缝刺客、熔岩箭 |

七副预组都由单测守着：张数、同名上限、地数区间、**颜色闭合**（咒语要的色，它的地一定产得出）、
零警告，以及「AI 用每副预组都能自动打完一局」。卡池共 **91 张原创卡**，
编辑器里可以按颜色/类型/关键词筛选后自己组。

## 架构

学 XMage 的分层思路：**引擎与 UI 完全分离**。

```
js/engine/   纯逻辑，不碰 DOM，可独立单测
  core.js    常量、状态工厂、抽牌、日志
  rules.js   费用、攻防计算、关键词、合法性、SBA、目标
  stack.js   施放、目标选择、堆叠结算、效果执行
  turn.js    回合状态机、优先权、战斗、清理、调度
  deck.js    构筑规则：统计、校验、自动补牌、导入导出
js/data/     数据驱动卡牌定义 + 预组牌库（cards.js）
js/ai/       简单 AI 对手（ai.js），只调用引擎公开 API
js/ui/       渲染与交互路由，不含规则逻辑
  ui.js          对局页面 + 开局设置面板
  cardview.js    卡面外观（对局与编辑器共用）
  deckstore.js   localStorage 封装（浏览器 API 只出现在 UI 层）
  deckeditor.js  牌库编辑器页面
css/         样式
index.html       对局入口
deck-editor.html 牌库编辑器入口
tests.html       引擎单元测试入口
tools/run-tests.mjs  同一批断言的无头运行器（CI 用）
docs/          rules.md / architecture.md / networking.md / good-first-issues.md
.github/       issue 与 PR 模板、tests 工作流
```

加一张新牌只需在 `cards.js` 里加一条数据（效果用声明式描述：damage/destroy/exile/
bounce/tap/counter/draw/gainLife/pump 等），无需改引擎——细节见
[CONTRIBUTING.md](CONTRIBUTING.md) 与 [docs/architecture.md](docs/architecture.md)。

**EN: Architecture**

Inspired by XMage's layering, the rules engine and UI are completely separate.

```text
js/engine/       Pure logic: no DOM access, testable independently
  core.js        Constants, state factories, card draws, and logging
  rules.js       Costs, combat calculations, keywords, legality checks, state-based actions, and targets
  stack.js       Casting spells, choosing targets, resolving the stack, and applying effects
  turn.js        Turn state machine, priority, combat, cleanup, and mulligans
  deck.js        Deck construction: statistics, validation, autofill, import, and export
js/data/         Data-driven card definitions and preset decks (cards.js)
js/ai/           Simple AI opponent (ai.js), using only the engine's public API
js/ui/           Rendering and routing user interactions, with no rules logic
  ui.js          Match screen and game setup panel
  cardview.js    Card rendering shared by the match and deck editor
  deckstore.js   localStorage wrapper; browser APIs are used only in the UI layer
  deckeditor.js  Deck editor page
css/             Styles
index.html       Game entry point
deck-editor.html Deck editor entry point
tests.html       Engine unit test entry point
tools/run-tests.mjs  Headless runner for the same assertions, used in CI
docs/            rules.md / architecture.md / networking.md / good-first-issues.md
.github/         Issue and pull request templates and the tests workflow
```

To add a card, add a data entry in `cards.js`. Effects use declarative
operations such as `damage`, `destroy`, `exile`, `bounce`, `tap`, `counter`,
`draw`, `gainLife`, and `pump`; no engine changes are needed. See
[CONTRIBUTING.md](CONTRIBUTING.md) and [docs/architecture.md](docs/architecture.md).

## 在线试玩

**<https://andersonzhao.github.io/Arcanum/>** —— GitHub Pages 托管的纯静态站点，
打开就是游戏本体，无需安装或构建。同一批断言也能在浏览器里跑：
[tests.html](https://andersonzhao.github.io/Arcanum/tests.html)（标题显示 `ALL PASS` 即全绿）。

## 路线图

- [x] v0.1 基本版：规则子集 + 47 张原创卡 + 两副预组牌库 + 35 项单测
- [x] v0.2 先攻/连击（独立的先攻伤害步骤，回合结构 12→13 步）+ 12 张新卡（共 59 张）+ 40 项单测
- [x] v0.3 牌库编辑器（组卡、引擎侧校验、自动补牌、导入导出、本地保存）
- [x] v0.4 简单 AI 对手（人机对战模式，+6 项单测，共 52 项）
- [x] 社区基础设施：CONTRIBUTING、架构文档、issue/PR 模板、CI
- [x] v0.5 规则修正：先攻/连击的分轮判定改为**逐生物独立**——先攻阻挡者不再"只挨打不出手"，
  补 7 项回归单测（共 59 项）
- [x] v0.6 卡池扩充：+32 张原创卡（含 6 张多色卡，共 91 张）+ 5 副新预组（共 7 副），
  补 8 项单测（共 67 项，含预组颜色闭合与数据自洽检查）
- [x] GitHub Pages 部署，浏览器直接玩（<https://andersonzhao.github.io/Arcanum/>）
- [ ] 联网对战（客户端-服务器，参考 XMage 架构；设计稿见 docs/networking.md）

## 参与贡献

先看 [CONTRIBUTING.md](CONTRIBUTING.md)：加一张卡的字段表、可用效果动作、
怎么跑测试、提交约定都在里面。想挑活，看
[`good first issue`](https://github.com/andersonzhao/Arcanum/labels/good%20first%20issue)
标签，或 [docs/good-first-issues.md](docs/good-first-issues.md) 里的候选清单。
设计约束见 [docs/architecture.md](docs/architecture.md)。

## AI 参与披露

本项目的代码与文档在 AI 助手（Qoder）辅助下生成，由维护者审核、测试并决定设计范围。
与 Luanti 社区"禁止 AI 代写贡献"的政策不同，这是维护者自己的项目，AI 参与在此披露并保持透明。
欢迎人类贡献者提交 issue 与 PR。

## 知识产权声明

- 游戏规则机制本身不受版权保护，本项目复刻的是**机制**。
- 不使用万智牌的商标、真实卡名、卡牌规则文本、插画或法力符号图标。
- 参考过的开源引擎：[Forge](https://github.com/Card-Forge/forge)（GPL-3.0，仅参考架构）、
  [XMage](https://github.com/magefree/mage)（MIT，仅参考分层思路）。未复制其代码与卡牌数据。

## 许可

[MIT](LICENSE)
