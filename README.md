# ARCANUM · 空想对决

一个开源的集换式卡牌对战游戏网页原型，玩法机制致敬《万智牌》（Magic: The Gathering），
但**全部卡牌、名称、美术均为原创**，与威世智（Wizards of the Coast）无任何关联。

> 正式名 **ARCANUM · 空想对决**（Phantasm Duel）；GitHub 仓库与本地文件夹同名 `Arcanum`，
> 代码中的全局命名空间为 `ARC`。

## English

**ARCANUM · Phantasm Duel** is an open-source collectible card game prototype that runs
entirely in the browser — no build step, no dependencies, no server.

- **Play**: open `index.html`. Local two-player hotseat only (both players share one device);
  an AI opponent and online play are on the roadmap, not implemented yet.
- **Test**: open `tests.html` — 40 white-box engine tests, executed in the browser.
- **Rules**: a deliberately reduced subset — the real stack with response windows, the 13-step
  turn (including a separate first-strike damage step), 10 keywords (flying, reach, defender,
  haste, vigilance, trample, lifelink, deathtouch, first strike, double strike),
  London mulligan and state-based actions. Planeswalkers, triggered abilities and the layer
  system are out of scope. See [docs/rules.md](docs/rules.md).
- **Architecture**: the rules engine (`js/engine/`) never touches the DOM and is tested
  independently of the UI (`js/ui/`) — a layering idea borrowed from XMage.
- **IP**: mechanics only. No Wizards of the Coast trademarks, card names, rules text, artwork
  or mana symbols; all 59 cards are original.
- **License**: MIT. AI assistance was used and is disclosed in the section below.

## 运行

无需构建、无需依赖、无需服务器：

- **玩游戏**：双击 `index.html`（本地双人同屏，轮流操作同一设备）
- **跑测试**：双击 `tests.html`（40 项引擎规则单元测试，浏览器内运行）

## 玩法

双人 1v1，各 20 点生命、60 张预组牌库（红绿快攻 vs 白蓝控制）。
完整回合结构（13 步骤，含独立的先攻伤害步骤）、五色法力、**真堆叠与响应窗口**（后进先出、瞬间可响应）、
战斗宣告与合挡、10 个关键词异能（飞行/延势/践踏/敏捷/警戒/系命/死触/守军/**先攻**/**连击**）、
伦敦调度、状态检查（SBA）。规则细节与裁剪范围见 [docs/rules.md](docs/rules.md)。

界面：双方手牌整局可见，行动按钮（让过/全部攻击/确认攻击/确认阻挡…）在各自玩家栏内；
无可宣告的生物时按钮显示「放弃攻击」「放弃阻挡」。战斗伤害分先攻轮与正常轮，每轮各播放一次
生物对撞演出（冲锋、撞击火花、致命预告，可一键跳过，尊重系统的减少动态偏好）；伤害按万智牌习惯
直接扣在卡牌右下角 x/y 的防御力上（死触标记 ☠），清理步骤回满。音效为 WebAudio 合成，
顶栏一键静音。

## 架构

学 XMage 的分层思路：**引擎与 UI 完全分离**。

```
js/engine/   纯逻辑，不碰 DOM，可独立单测
  core.js    常量、状态工厂、抽牌、日志
  rules.js   费用、攻防计算、关键词、合法性、SBA、目标
  stack.js   施放、目标选择、堆叠结算、效果执行
  turn.js    回合状态机、优先权、战斗、清理、调度
js/data/     数据驱动卡牌定义 + 预组牌库（cards.js）
js/ui/       渲染与交互路由（ui.js），不含规则逻辑
css/         样式
tests.html   引擎单元测试入口
```

加一张新牌只需在 `cards.js` 里加一条数据（效果用声明式描述：damage/destroy/exile/
bounce/tap/counter/draw/gainLife/pump 等），无需改引擎。

## 路线图

- [x] v0.1 基本版：规则子集 + 47 张原创卡 + 两副预组牌库 + 35 项单测
- [x] v0.2 先攻/连击（独立的先攻伤害步骤，回合结构 12→13 步）+ 12 张新卡（共 59 张）+ 40 项单测
- [ ] 牌库编辑器（组卡、校验、导入导出）
- [ ] 简单 AI 对手
- [ ] 联网对战（客户端-服务器，参考 XMage 架构）
- [ ] GitHub Pages 部署，浏览器直接玩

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