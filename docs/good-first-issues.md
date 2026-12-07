# good first issue 清单（可直接复制建 issue）

下面每条都写成了"标题 + 正文"的形式，维护者复制粘贴到
[New issue](https://github.com/andersonzhao/Arcanum/issues/new) 并打上
`good first issue` 标签即可；贡献者按 CONTRIBUTING.md 的流程提交 PR。

判据统一是：**双击 `tests.html` 标题为 `ALL PASS`**（或 `node tools/run-tests.mjs` 输出 `ALL PASS`）。

---

## 1. card: 给黑色补一张原创生物（带一个已有关键词）

**标签**：`good first issue`, `cards`

只改 `js/data/cards.js`：在"黑：牺牲 / 去除"一节下加一条 `C({ … })`，
`type: 'creature'`，费用 2~3，身材与费用相称，关键词从
`deathtouch / lifelink / firstStrike / haste` 里挑一个，`text` 顺带解释关键词。

- 卡名必须原创，不要借用万智牌卡名或现实品牌；
- 记得在 `ARC.DECKS` 某副预组里放 1~2 张，并把该副牌数保持 60 张；
- 在 `js/tests.js` 加一条断言验证它的关键词真的生效（可参考"召唤失调与敏捷"那条）。

---

## 2. test: 补上"神器"目标判定（`ARC.isArtifact` 目前无直接断言）

**标签**：`good first issue`, `test`

现状：`js/engine/rules.js` 里 `ARC.isArtifact` 决定 `target: 'artifact'` 的咒语
能选谁，但 `js/tests.js` 没有一条直接断言。数据里已经有
`a_golem`（石像守卫，神器生物）与 `r_shatter`（粉碎，`{ op: 'destroy', target: 'artifact' }`）。

请补一条：场上同时放一个神器生物和一个普通生物，断言
`ARC.legalTargets(st, idx, ARC.def('r_shatter')).perms` 只包含神器那张；
再加一条 `ARC.isArtifact` 对结界返回 false。

---

## 3. test: 补上 `ARC.sorcerySpeed` 的边界断言

**标签**：`good first issue`, `test`

`ARC.canCast` 间接用到它，但没有直接测试。请断言这几种情况下
`ARC.sorcerySpeed(st, idx)` 的返回值：行动阶段一 + 堆叠为空（true）、
堆叠上有自己的咒语（false）、战斗阶段（false）、
不是当前回合玩家（false）、瞬间在对手回合能施放但法术不能（配合 `startCast` 的报错）。

---

## 4. docs: 把 README 的「玩法」与「架构」两节翻成英文

**标签**：`good first issue`, `docs`, `i18n`

README 现在只有一段英文摘要（`## English`），正文是中文。
请在不删中文的前提下，为"玩法""架构"补一段对应的英文（可放在同一节里用
`EN:` 起头，或加 `README.en.md` 并在顶部互链）。
术语参考：堆叠 stack、优先权 priority、状态检查 state-based actions、
先攻 first strike、连击 double strike、践踏 trample、死触 deathtouch、
延势 reach、守军 defender、警戒 vigilance、系命 lifelink、召唤失调 sickness、
伦敦调度 London mulligan。

---

## 5. ui: 开局设置面板记住上次的选择

**标签**：`good first issue`, `ui`

`js/ui/ui.js` 里的 `picks` 每次刷新都回到 `RG / WU`。
请把它存进 `localStorage`（键名带版本号，如 `arcanum.setup.v1`），
下次打开默认选中上次的模式与牌库；读写要包 `try/catch`（隐私模式会抛），
并且**只能写在 `js/ui/` 里**——引擎不碰 DOM/存储是硬约定。

---

## 6. ui: 对手行动时的提示音 / 视觉提示

**标签**：`good first issue`, `ui`

人机模式下对手思考中已经有一个 `✦ 思考中…` 的呼吸提示
（`panelActionsHtml` 的 `.ahint.thinking`），但没有声音。
请在 `js/ui/sound.js` 里加一个很轻的提示音，并在 `aiTick` 里只在
"对手做了一件实事（返回值非 `让过`）"时播放，避免连播噪音。

---

## 7. style: 手机竖屏下检查开局设置面板

**标签**：`good first issue`, `ui`

用 375px 宽打开 `index.html`：`.setup` 的
`grid-template-columns: repeat(auto-fit, minmax(250px, 1fr))`
在极窄屏上会不会挤？`<select>` 文字是否被截断？
把结论与修复（或"已验证无需修改"的截图）写进 PR。
样式集中在 `css/style.css` 末尾的"人机对战"一节。

---

## 8. data: 给基本地之外加一张"双色地"（需要讨论）

**标签**：`good first issue`, `cards`, `needs-discussion`

现在只有五张基本地，多色预组只能靠基本地凑色。加一张
`tapMana` 能在两种颜色里选一的地，需要引擎支持"选一种颜色产费"——
现有 `tapMana: { W: 1, U: 1 }` 是**同时**产两点。
所以这条的正确产出可能是：先开 issue 讨论要不要给地加
`anyOf: ['W','U']` 之类的字段，再决定实不实现。**在讨论收敛前不要直接提 PR。**

---

## 9. test: 牌库编辑器的曲线统计（`ARC.deckStats`）补断言

**标签**：`good first issue`, `test`

`ARC.deckStats` 返回 `curve`（键为 0~7 的计费分布，7 费及以上都落在 `curve[7]`）、
`colors`、`avgCost`、`nonbasic`、`unknown`。请补一条：
用一副已知的牌表断言 `curve` 分布正确、7 费与 8 费都落在 `curve[7]`、
`unknown` 能抓到拼错的 id。这是纯函数，很好测。

---

## 认领方式

在下面这条 issue 里回一句"我要做 #N"即可，一个人一次认领一条，
做不完也没关系，说明情况后放给别人。PR 里写 `Closes #N`。
