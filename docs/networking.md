# 联网对战设计稿 · Networking Design（未实现）

> 状态：**设计文档，尚未实现**。
> 直接原因是托管方式：项目现在部署在 GitHub Pages 上，Pages 只提供静态文件，
> 跑不了常驻服务器，也就没有权威裁判（authority）。
> 这份文档先把协议和落点定下来，等有了能跑 Node 的地方就能照着做。

## 一、为什么必须有一个"服务器说了算"的角色

本地对局里 `st` 是共享内存，谁点都是同一份数据。一旦跨网络，就必须回答：

- 客户端能不能自己改 `st.players[0].life`？（不能，否则刷血）
- 双方同时施放，谁的先结算？（需要服务器定序）
- 掉线的一方手牌还看得见吗？（需要按座位裁剪信息）

XMage 的做法是：服务端持有唯一权威 `Game` 对象，客户端只是"能显示的画面 +
一串待确认的动作"。我们照这个思路，但把消息做成 JSON over WebSocket，
因为我们没有 Java 后端，而 **引擎本来就是纯 JS、不碰 DOM**，可以原样搬进 Node。

## 二、复用现在的分层

| 现在 | 联网后 |
| --- | --- |
| `js/engine/*`、`js/data/*`、`js/ai/*` | 原封不动搬进 Node 进程（它们不含任何浏览器 API，这是硬约束，见 architecture.md） |
| `js/ui/ui.js` 里 `ARC.startCast(st, …)` 之类的直接调用 | 换成 `send({ type:'cast', cardUid, target })` |
| `render()` 读 `st` 重画 | 读服务器推来的**该座位可见的** `st` 快照重画 |
| `js/ai/ai.js` 当对手 | 服务器端直接调 `ARC.ai.step(st)`，匹配不到真人时补位 |
| `js/tests.js` 59 项断言 | 变成服务器端的规则回归测试，一条都不用改 |

也就是说，UI 层从"调用引擎"变成"申报意图"，引擎与数据层是同一份代码——
这正是把引擎和 DOM 分开的回报。

## 三、消息协议草案

客户端 → 服务器（意图，全部要服务器校验）：

```jsonc
{ "id": 12, "type": "join",  "token": "...", "deck": "RG" }
{ "id": 13, "type": "action", "gameId": "g-7", "act": "pass" }
{ "id": 14, "type": "action", "gameId": "g-7", "act": "cast", "cardUid": 123,
  "target": { "kind": "spell", "uid": 98 } }
{ "id": 15, "type": "action", "gameId": "g-7", "act": "keepHand" }   // 调度
```

服务器 → 客户端（事实，客户端只渲染不推断）：

```jsonc
{ "type": "state", "seq": 88, "you": 0, "st": { /* 可见信息裁剪后的 st */ } }
{ "type": "rejected", "forId": 14, "error": "法力不足" }
{ "type": "log", "lines": ["结算 失效。", "…"] }
{ "type": "over", "winner": 1, "reason": "生命归零" }
```

要点：

1. **`seq` 单调递增**，客户端丢弃旧快照；断线重连时按 `seq` 补发或直接给全量。
2. **服务器只接受 `waitingFor` 指向你的动作**，其余一律 `rejected`——
   这条规则引擎里已经有了（`ARC.startCast` 会检查优先权），服务器只是把它当门卫用。
3. **信息裁剪在服务端做**：对手手牌不下发（本地 UI 现在也有对应表现：
   人机模式下对手手牌是扣置的，见 `.card.back`）。
4. 超时兜底：轮到某座位 N 秒无动作，服务器代它 `passPriority`；
   两边都超时则按规则推进步骤，避免死锁。
5. 幂等：客户端每条 `action` 带自增 `id`，服务器记住最近若干个，重复投递不重演。

## 四、部署候选

| 方案 | 说明 | 代价 |
| --- | --- | --- |
| 单个 Node + `ws`，内存里存对局 | 最贴近现在的"零依赖"气质，够 demo | 需要一台常驻机器；重启丢对局 |
| 同上 + SQLite/Redis 存对局 | 可重连、可复盘 | 引入运维 |
| Serverless WebSocket（如 Cloudflare Durable Objects） | 免运维、免费额度够玩具项目 | 引擎要跑在它的运行时里，需验证 |

无论哪种，**服务端都必须是同一个 `js/engine/`**，不要出现"服务器另写一套规则"。

## 五、建议的实施顺序

1. `server/`（新目录）：`node --experimental-vm-modules` 或直接 `import` 现有引擎文件，
   提供 `POST /game`（开局）与 WebSocket（对局），先用两个终端跑通"两个人各自点让过"。
2. 把 `ui.js` 的调用点抽成一层 `transport`：本地模式直接调 `ARC.*`，
   联机模式发 WS 消息（保留单机模式，Pages 上仍然能玩人机）。
3. 加房间号/邀请链接、匹配队列（人不够时用 `ARC.ai` 补位——这一步几乎免费，
   因为 AI 已经是纯引擎调用）。
4. 回归：把 `js/tests.js` 接进服务器 CI，联网改动不可能悄悄破坏规则。

## 六、现在能做的替代方案

- 同机双人（`index.html` 的双人同屏模式）；
- 人机（内置 AI 对手）；
- 牌表交换：`deck-editor.html` 的导出 JSON 可以贴给对方，
  对方导入后各开各的本地对局，相当于"异步同构筑"。
