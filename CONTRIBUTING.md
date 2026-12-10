# 贡献指南 · Contributing

欢迎来玩，也欢迎来改。这个项目**没有构建步骤、没有第三方依赖**，
所以贡献的门槛很低：改一个数据文件、加一条断言、修一句文案，都是有效贡献。

先花 30 秒确认环境：

```bash
git clone https://github.com/andersonzhao/Arcanum.git
cd Arcanum
```

然后**双击 `index.html`** 就能玩，**双击 `tests.html`** 就能看到
`67 通过 / 0 失败（共 67）`。不需要 `npm install`，也不需要 Python、Node
（有 Node 的话可以 `node tools/run-tests.mjs`，CI 用的就是它）。

> Quick start (EN): no build, no dependencies. Open `index.html` to play,
> `tests.html` to run the 67 engine tests in the browser, or
> `node tools/run-tests.mjs` for a headless run. Pick an issue labeled
> `good first issue` — adding one card is the easiest way in.

---

## 一、三种最容易上手的贡献

| 你想做的事 | 改哪里 | 需要动引擎吗 |
| --- | --- | --- |
| 加一张原创卡 | `js/data/cards.js`（必要时在 `ARC.DECKS` 里把它放进预组） | 不需要 |
| 给现有规则补测试 | `js/tests.js` | 不需要 |
| 改文案 / 界面 / 翻译 | `js/ui/ui.js` 的 `helpHtml`、`css/style.css`、README | 不需要 |
| 加一个新的效果动作（op） | `js/engine/stack.js` + `js/tests.js` | 需要，见第四节 |
| 调 AI 的棋风 | `js/ai/ai.js` 的打分函数 | 不需要 |

如果你只是想试试水，**加一张卡**是成本最低、也最受欢迎的一类 PR：
只改数据、只加一条测试、diff 很小、几乎不可能引入回归。

---

## 二、加一张卡（完整走查）

### 1. 在 `js/data/cards.js` 里加一条数据

```js
C({ id: 'r_corsair', name: '烬火私掠者', colors: ['R'], type: 'creature',
	cost: { g: 2, R: 1 }, power: 3, toughness: 2, keywords: ['haste'],
	text: '敏捷（进场当回合即可攻击）。' });
```

字段含义（全部可选，除 `id / name / colors / type`）：

| 字段 | 说明 |
| --- | --- |
| `id` | 唯一标识，小写 + 颜色首字母前缀：`w_` 白、`u_` 蓝、`b_` 黑、`r_` 红、`g_` 绿、`plains` 等基本地不加前缀 |
| `name` | 中文卡名，**必须原创**，不要用万智牌卡名或现实中已有的品牌 |
| `colors` | `['R']` 单色、`['W','U']` 多色、`[]` 无色 |
| `type` | `land` / `creature` / `instant` / `sorcery` / `enchantment` / `artifact` |
| `cost` | `{ g: 2, R: 1 }`：`g` 是任意法力，其余是指定色；`{ R: 1 }` 表示只能红色付 |
| `power` / `toughness` | 生物必填，防御力可以是 0 或负数（会被状态检查消灭） |
| `keywords` | 见 `ARC.KEYWORDS`：`flying / reach / defender / haste / vigilance / trample / lifelink / deathtouch / firstStrike / doubleStrike` |
| `effects` | 瞬间/法术（或需要时的其他牌）的效果数组，见下表 |
| `etbEffects` | 进场触发的效果数组（生物/神器/结界进场时执行一次） |
| `static` | 结界光环 `{ p: 1, t: 1 }`，给操控者的所有生物 +1/+1 |
| `tapMana` | 地的产费：`{ G: 1 }`；双 lands 可以 `{ G: 1, R: 1 }` |
| `basic` | `true` 只用于五个基本地，表示组牌时不受同名 4 张限制 |
| `artifact` | 神器生物用 `artifact: true` 且 `type: 'creature'` |
| `text` | 展示在卡面上的规则叙述，建议顺带解释关键词（如"警戒（攻击不横置）"） |

可用的效果动作 `op`（`js/engine/stack.js` 的 `applyEffect`）：

| op | 参数 | 作用 | 目标 |
| --- | --- | --- | --- |
| `damage` | `amount` | 造成伤害 | `creature` / `player` / `opponent` / `any` |
| `damageAll` | `amount` | 对所有生物造成伤害 | 无需目标 |
| `destroy` | — | 消灭目标永久物 | `creature` / `artifact` / `any` |
| `destroyAll` | — | 消灭所有生物 | 无需目标 |
| `exile` | — | 放逐目标永久物 | `creature` / `artifact` / `any` |
| `bounce` | — | 移回拥有者手牌 | `creature` / `artifact` / `any` |
| `tap` | — | 横置目标 | `creature` / `artifact` / `any` |
| `counter` | — | 反击堆叠上的咒语 | `spell` |
| `draw` | `amount` | 抽牌 | 无需目标 |
| `gainLife` | `amount` | 回复生命 | 无需目标 |
| `pump` | `p`、`t`、`kw[]` | +p/+t 直到回合结束，可临时给关键词 | `creature` / `any`（自己或对手的生物都能选） |

只要卡上有**任意一个**带 `target` 的效果，施放时就会进入目标选择界面
（`ARC.targetSpec` 取第一个带 target 的效果）。目标规格取值：
`creature` / `artifact` / `any` / `player` / `opponent` / `spell`。

### 2. 决定它进不进预组

在文件底部的 `ARC.DECKS` 里挑一副预组（`RG` / `WU` / `WB` / `UB` / `R` / `GW` / `BR`），
加一行 `['r_corsair', 2]`。每副预组必须**正好 60 张**（`ARC.validateDeck` 会检查，测试里也有断言），
加牌时记得同时从别的牌里减掉相应张数。三条硬性自检（都有对应单测）：
**颜色闭合**——新卡要的色，这副牌的地必须产得出；**零警告**——地数 20~26、平均费用 ≤4；
**数据自洽**——`colors` 与 `cost` 里的指定色一致，进场触发不能带 `target`。

### 3. 加一条测试（`js/tests.js`）

```js
['烬火私掠者：敏捷无视召唤失调', () => {
	const st = setup();
	const bear = putPerm(st, st.active, 'g_bear', { sick: true });
	const pirate = putPerm(st, st.active, 'r_corsair', { sick: true });
	assert(!ARC.canAttack(st, bear), '召唤失调的生物不能攻击');
	assert(ARC.canAttack(st, pirate), '敏捷应无视失调');
}],
```

`setup()` / `putPerm()` / `putHand()` / `setStep()` 是 `js/tests.js` 顶部已有的
测试工具函数，直接复用即可。写完**双击 `tests.html`**，标题变成
`ALL PASS - ARCANUM Tests` 即通过。

### 4. 自检清单

- [ ] `id` 没和现有卡重名（`grep "id: 'r_corsair'" js/data/cards.js`）
- [ ] 费用与身材/效果相称：参考同色同费位（1 费 2/2、3 费带关键词 3/3）
- [ ] `text` 与真实行为一致（不要写"抓两张"而 `effects` 里是 3）
- [ ] 卡名、卡图、规则文本全部原创，没有借用万智牌内容
- [ ] `tests.html` 全绿；预组仍是 60 张
- [ ] 同步「卡牌数据自洽」那条测试里的总数断言（当前 91）——`registerCard` 会静默覆盖重名 id，
      总数就是重复 id 的哨兵
- [ ] 提交信息形如 `feat: 新增红牌「烬火私掠者」（敏捷 3/2）`

---

## 三、跑测试

**浏览器（推荐，零依赖）**：双击 `tests.html`。
标题栏 `ALL PASS` 表示全绿；有失败时标题变成 `FAIL n`，页面会列出哪几条、以及断言消息。

**Node（可选，CI 用）**：

```bash
node tools/run-tests.mjs
```

退出码 0 = 全绿，1 = 有失败，2 = 连加载都没成功。它用 `node:vm` 建一个带最小
DOM 挡板的沙箱，按 `tests.html` 里同样的顺序加载同一批文件，**不复制任何断言**——
断言只有一份，在 `js/tests.js` 里。

**手动验收入口**：`index.html`（人机 / 双人同屏）、`deck-editor.html`（组牌、
校验、导入导出、存到浏览器本地）。改完界面请至少把这两页各点一遍。

---

## 四、什么时候需要动引擎，以及怎么动

引擎与 UI 严格分层，**核心不变式**（详见 [docs/architecture.md](docs/architecture.md)）：

1. `js/engine/` 与 `js/data/`、`js/ai/` **不碰 DOM**、不用 `localStorage`——
   它们能在 Node 沙箱里原样跑，联网对战时也能整块搬到服务器。
2. 加一张卡**只改数据**，不改引擎。如果你发现"必须改引擎才能描述这张卡"，
   说明你其实在加一个新机制，请开 issue 讨论。
3. `js/ui/` 不含任何规则判断：按钮的可用性来自 `ARC.canCast` /
   `ARC.sorcerySpeed` 这类引擎函数，UI 只负责显示与转发点击。

加一个新效果动作（op）的步骤：

1. `js/engine/stack.js` 的 `applyEffect` 里加 `case`；
2. 需要新目标类型时，改 `js/engine/rules.js` 的 `legalTargets` / `targetValid`；
3. 想让 AI 会用，`js/ai/ai.js` 的 `cardScore` 给它加分（否则 AI 会**忽略**这张牌）；
4. **必须**在 `js/tests.js` 加至少一条断言；
5. `docs/rules.md` 的裁剪章节里说明它与完整规则的差异。

### 改战斗相关代码时的一个坑

`ARC.planCombatDamage(st, phase)` 里的"这一轮谁能出手"必须**逐生物独立判断**，
不能因为攻击者本轮不出手就跳过整段循环——阻挡者可能有先攻/连击，
它本轮照样要打（见 `js/engine/turn.js` 里的 `atkActs`）。
同类判断还有：横置/未横置、`sick`、`power > 0`，都属于单个生物，不属于"这一轮"。
这条规则有专门的回归用例守着，改坏了 `tests.html` 会直接变红。

---

## 五、代码风格

- **缩进用 Tab**，不用空格；行宽大致 110 以内，长逻辑宁可换行也不要压成一团。
- 每个文件是一个 IIFE：`(function () { 'use strict'; const ARC = window.ARC; … })();`
- 对外函数一律挂在 `ARC` 上：`ARC.foo = function (st, x) { … };`，私有函数用 `function foo() {}`。
- **注释写中文**，解释"为什么"而不是"是什么"；常量表、状态字段处尤其需要一句话说明。
- 字符串里出现中文标点是可以的，但**代码位置必须是半角**（`,` `(` `"` `;`）。
  全角括号 / 全角引号是本项目最常见的低级错误，提交前扫一眼：
  `grep -nP "[‘’“”：，、（）]" js/**/*.js` 的命中应当只出现在中文注释与字符串里。
- 不引入任何运行时依赖、不加构建工具、不引 prettier/eslint（保持"双击就能玩"）。
- 状态对象 `st` 是**唯一**的可变数据源；不要往 `window` 上挂私有状态，也不要在
  UI 里直接改 `st` 的字段（`st.fxMode` 是唯一例外，它只是给引擎的开关）。

## 六、提交与 PR 约定

- 提交信息用 **Conventional Commits**，中文描述即可：
  `feat: …` / `fix: …` / `refactor: …` / `test: …` / `docs: …` / `chore: …`
- 一个提交只做一件事；功能与对应测试放在同一个提交里。
- 分支名随意，PR 标题对齐提交信息。
- PR 描述请写清楚：**为什么改**、**怎么验的**（`tests.html` 截图或
  `node tools/run-tests.mjs` 输出，界面改动请说明点到了哪一步）。模板已经备好。
- 主分支 `main` 直接接收 squash 后的 PR；不要 force push。

## 七、行为准则与知识产权红线

- 卡牌**必须是原创设计**：不使用万智牌（Wizards of the Coast）的卡名、规则文本、
  插画、商标、法力符号图标。规则机制本身不受版权保护，本项目复刻的是**机制**。
- 参考过 Forge（GPL-3.0）与 XMage（MIT）的**架构思路**，但不得复制它们的代码或卡牌数据。
- 讨论对事不对人；中文与英文都欢迎。
- **AI 参与请披露**。本项目本身在 AI 辅助下写成并已在 README 声明；
  如果你的 PR 大量借助 AI，请在 PR 描述里说一句，这不算减分项，隐瞒才算。

## 八、好上手任务

见 issue 列表里的 [`good first issue`](https://github.com/andersonzhao/Arcanum/labels/good%20first%20issue)
标签，四类最典型：加一张某色卡、给某条规则补测试、把 README 翻成英文、
修一个界面文案/样式问题。想做别的，先开 issue 说一声。
