/* UI 层：只读引擎状态并渲染，所有交互转发给引擎 API。不含任何规则逻辑。 */
(function () {
	'use strict';
	const ARC = window.ARC;
	let st = null;
	let selBlocker = null;
	let selHand = null;
	let prevSnap = null;
	let prevFocus = null;
	const app = document.getElementById('app');
	const toastEl = document.getElementById('toast');
	let toastTimer = null;
	// 对战模式：'ai' = 人机（二号位由 js/ai/ai.js 决策），'human' = 双人同屏
	let mode = 'ai';
	const AI_SEAT = 1;
	let aiTimer = null, aiBusy = false, aiKey = '', aiStall = 0;
	// 开局设置面板（模式 + 双方牌库），牌库数据来自 js/data/cards.js 与 js/ui/deckstore.js
	let setupEl = null;
	const picks = { 0: 'RG', 1: 'WU' };
	// 战斗演出层：浮空伤害数字、冲击波、火花（脱离 #app，重渲染不会打断动画）
	const fxLayer = document.createElement('div');
	fxLayer.id = 'fxlayer';
	document.body.appendChild(fxLayer);
	let fxTimers = [];
	let fxRunning = false;
	// 悬浮「跳过动画」：演出期间固定在视口底部，任何屏宽都点得到
	const fxSkip = document.createElement('button');
	fxSkip.className = 'fxskip';
	fxSkip.dataset.act = 'skip-fx';
	fxSkip.textContent = '跳过动画 ⏩';
	fxSkip.addEventListener('click', () => finishFx());

	function toast(msg) {
		toastEl.textContent = msg;
		toastEl.classList.add('show');
		clearTimeout(toastTimer);
		toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2200);
	}
	function esc(s) {
		return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
	}
	function act(result) {
		if (result && result.ok === false && result.error) { toast(result.error); ARC.sound.error(); }
		selBlocker = null;
		selHand = null;
		render();
	}

	// ---- 渲染 helpers ----
	// 卡面外观（纹章/费用/配色）统一放在 js/ui/cardview.js，牌库编辑器共用同一套
	const sigilSvg = ARC.view.sigilSvg;
	const costHtml = ARC.view.costHtml;
	const colorClass = ARC.view.colorClass;
	function kwText(perm) {
		const d = ARC.permDef(perm);
		const kws = (d.keywords || []).slice();
		for (const x of perm.pumps) for (const k of (x.kw || [])) if (!kws.includes(k)) kws.push(k);
		return kws.map(k => ARC.KEYWORDS[k]).join('·');
	}
	function cardInner(d, perm) {
		let pt = '';
		if (d.type === 'creature') {
			let p = d.power, t = d.toughness, cls = '', mark = '';
			if (perm) {
				p = ARC.effPower(st, perm);
				const tough = ARC.effToughness(st, perm);
				// 伤害直接扣在右下角 x/y 的 y 上（万智牌式标记），清理步骤回满
				t = Math.max(0, tough - perm.damage);
				cls = perm.damage > 0 ? 'pt-hurt'
					: (p > d.power || tough > d.toughness ? 'pt-buffed'
						: (p < d.power || tough < d.toughness ? 'pt-hurt' : ''));
				if (perm.dtMark && perm.damage > 0) { cls += ' pt-dead'; mark = '<span class="dtskull">☠</span>'; }
			else if (st.waitingFor.type === 'combatFx' && st.combatFx &&
				st.combatFx.hits.some(h => h.target === perm.uid && h.dt && h.amount > 0)) {
				// 演出中预告：这次对撞里被死触碰到的生物必死
				cls += ' pt-dead'; mark = '<span class="dtskull">☠</span>';
			}
			}
			pt = '<div class="cpt ' + cls + '"><span class="cp">' + p + '</span><span class="pslash">/</span><span class="ct">' + t + '</span>' + mark + '</div>';
		}
		const kw = perm ? kwText(perm) : (d.keywords || []).map(k => ARC.KEYWORDS[k]).join('·');
		return '<div class="crown"><span class="cname">' + esc(d.name) + '</span>' +
			(d.type !== 'land' ? '<span class="ccost">' + costHtml(d.cost) + '</span>' : '') + '</div>' +
			'<div class="art">' + sigilSvg(d) + '</div>' +
			'<div class="typeline"><span class="ctype">' + typeName(d) + (d.artifact ? '·神器' : '') + '</span><span class="setglyph">✦</span></div>' +
			(kw ? '<div class="kw">' + esc(kw) + '</div>' : '') +
			'<div class="ctext">' + esc(d.text || '') + '</div>' + pt;
	}
	function typeName(d) {
		return { land: '地', creature: '生物', instant: '瞬间', sorcery: '法术', enchantment: '结界', artifact: '神器' }[d.type] || d.type;
	}
	function handCardHtml(card, clickable, selected, dim) {
		const d = ARC.def(card.defId);
		const cls = ['card', colorClass(d), clickable ? 'playable' : '', selected ? 'selected' : '', dim ? 'dim' : ''].join(' ');
		return '<div class="' + cls + '" data-act="hand" data-uid="' + card.uid + '">' + cardInner(d, null) + '</div>';
	}
	function permHtml(perm) {
		const d = ARC.permDef(perm);
		const wf = st.waitingFor;
		let cls = ['card', colorClass(d)];
		let clickable = false;
		if (perm.tapped) cls.push('tapped');
		if (perm.sick && d.type === 'creature') cls.push('sick');
		if (st.attackers.includes(perm.uid)) cls.push('attacking');
		if (wf.type === 'priority' && wf.player === perm.controller && d.tapMana && !perm.tapped) clickable = true;
		// 本步骤产费横置的永久物：再点一次可撤销
		if (perm.tapped && wf.player === perm.controller &&
			['priority', 'attackers', 'blockers', 'target'].includes(wf.type) &&
			st.manaTaps.some(r => r.uid === perm.uid && r.player === perm.controller)) clickable = true;
		if (wf.type === 'attackers' && perm.controller === st.active) clickable = true;
		if (wf.type === 'blockers') clickable = true;
		if (wf.type === 'target') {
			const pc = st.pendingCast;
			const pd = ARC.def(st.players[pc.player].hand.find(c => c.uid === pc.cardUid).defId);
			if (ARC.legalTargets(st, pc.player, pd).perms.includes(perm.uid)) { cls.push('targetable'); clickable = true; }
		}
		if (selBlocker === perm.uid) cls.push('selected');
		if (perm.damage > 0 && d.type === 'creature') cls.push('hurt');
		if (clickable) cls.push('playable');
		let badges = '';
		const blockers = st.blocks[perm.uid];
		if (blockers && blockers.length) {
			const names = blockers.map(u => { const f = ARC.findPerm(st, u); return f ? ARC.permDef(f.perm).name : '?'; });
			badges += '<div class="blockbadge">被挡：' + esc(names.join(',')) + '</div>';
		}
		for (const a in st.blocks) if (st.blocks[a].includes(perm.uid)) {
			const f = ARC.findPerm(st, Number(a));
			badges += '<div class="blockbadge">挡→ ' + esc(f ? ARC.permDef(f.perm).name : '?') + '</div>';
		}
		return '<div class="' + cls.join(' ') + '" data-act="perm" data-uid="' + perm.uid + '">' +
			cardInner(d, perm) + badges + '</div>';
	}
	function playerPanelHtml(idx) {
		const p = st.players[idx];
		const wf = st.waitingFor;
		let targetable = false;
		if (wf.type === 'target') {
			const pc = st.pendingCast;
			const pd = ARC.def(st.players[pc.player].hand.find(c => c.uid === pc.cardUid).defId);
			targetable = ARC.legalTargets(st, pc.player, pd).players.includes(idx);
		}
		const cls = ['ppanel', idx === st.active ? 'active' : '', targetable ? 'targetable' : ''].join(' ');
		const hasPriority = wf.player === idx && wf.type !== 'gameOver';
		let mana = '';
		for (const c of ['W', 'U', 'B', 'R', 'G', 'C'])
			mana += '<span class="mchip ' + (p.mana[c] > 0 ? 'has' : '') + '">' + ARC.COLOR_ICONS[c] + p.mana[c] + '</span>';
		return '<div class="' + cls + '" data-act="player" data-idx="' + idx + '">' +
			'<div class="pinfo">' +
			'<span class="pname">' + esc(p.name) + (idx === st.active ? ' ❖' : '') + '</span>' +
			(hasPriority ? '<span class="pri-badge">✦ 优先权</span>' : '') +
			'<span class="life">' + p.life + '</span>' +
			'<span class="manapool">' + mana + '</span>' +
			'<span class="counts">牌库' + p.library.length + ' · 坟场' + p.graveyard.length + ' · 放逐' + p.exile.length +
			(p.landPlayed ? ' · 已下地' : '') + '</span></div>' +
			panelActionsHtml(idx) + '</div>';
	}
	function stackHtml() {
		const wf = st.waitingFor;
		let lt = null;
		if (wf.type === 'target') {
			const pc = st.pendingCast;
			const pd = ARC.def(st.players[pc.player].hand.find(c => c.uid === pc.cardUid).defId);
			lt = ARC.legalTargets(st, pc.player, pd);
		}
		let items = '';
		for (let i = st.stack.length - 1; i >= 0; i--) {
			const it = st.stack[i];
			const d = ARC.def(it.defId);
			const tgt = it.targets[0];
			let tdesc = '';
			if (tgt) {
				if (tgt.kind === 'player') tdesc = ' → ' + st.players[tgt.player].name;
				else if (tgt.kind === 'perm') { const f = ARC.findPerm(st, tgt.uid); tdesc = ' → ' + (f ? ARC.permDef(f.perm).name : '(已离场)'); }
				else if (tgt.kind === 'spell') { const s = st.stack.find(x => x.uid === tgt.uid); tdesc = ' → ' + (s ? ARC.def(s.defId).name : '(已离场)'); }
			}
			const targetable = lt && lt.spells.includes(it.uid);
			items += '<div class="stackitem ' + (targetable ? 'targetable' : '') + '" data-act="spell" data-uid="' + it.uid + '">' +
				(i === st.stack.length - 1 ? '▶ ' : '') + esc(d.name) + esc(tdesc) +
				'<div class="who">' + esc(st.players[it.controller].name) + ' · ' + typeName(d) + '</div></div>';
		}
		return '<div class="panel"><h3>堆叠（' + st.stack.length + '）' + (st.stack.length ? ' · 顶先结算' : '') + '</h3>' +
			(items || '<div class="counts">空 — 咒语施放后进入这里，双方可响应</div>') + '</div>';
	}
	// 行动按钮并入对应玩家面板：只有持有优先权/决策权的一方显示
	function panelActionsHtml(idx) {
		const wf = st.waitingFor;
		if (wf.player !== idx || wf.type === 'gameOver') return '';
		// 人机模式：行动按钮由 AI 自己按，这里只给个状态提示
		if (seatIsAi(idx))
			return '<div class="pactions"><span class="ahint thinking">' + (aiBusy ? '✦ 思考中…' : '✦ 对手行动') + '</span></div>';
		let hint = '', btns = '';
		switch (wf.type) {
		case 'mulligan':
			hint = '保留起手，还是调度重抽？';
			btns = '<button data-act="keep">保留起手</button><button class="ghost" data-act="mull">调度重抽</button>';
			break;
		case 'bottom':
			hint = '置于牌库底 ' + wf.selected.length + '/' + wf.count;
			btns = '<button data-act="confirm-bottom" ' + (wf.selected.length !== wf.count ? 'disabled' : '') + '>确认</button>';
			break;
		case 'priority':
			btns = '<button data-act="pass">让过</button>';
			break;
		case 'target': {
			const pc = st.pendingCast;
			const d = ARC.def(st.players[pc.player].hand.find(c => c.uid === pc.cardUid).defId);
			hint = '为【' + esc(d.name) + '】选择目标';
			btns = '<button class="ghost" data-act="cancel-cast">取消施放</button>';
			break;
		}
		case 'attackers': {
			const legal = ARC.legalAttackers(st);
			const all = legal.length > 0 && legal.every(p => st.attackers.includes(p.uid));
			if (!legal.length) {
				hint = '没有可攻击的生物（横置/召唤失调/守军）';
				btns = '<button data-act="confirm-attack">放弃攻击</button>';
			} else {
				hint = '已选 ' + st.attackers.length + ' / ' + legal.length + ' 个攻击者';
				btns = '<button class="ghost" data-act="attack-all">' + (all ? '取消全选' : '全部攻击') + '</button>' +
					'<button data-act="confirm-attack">' + (st.attackers.length ? '确认攻击' : '放弃攻击') + '</button>';
			}
			break;
		}
		case 'blockers': {
			const n = Object.values(st.blocks).reduce((s, a) => s + a.length, 0);
			const any = ARC.anyLegalBlock(st);
			hint = any ? '已分配 ' + n + ' 个阻挡' : '没有能阻挡的生物（横置/飞行不可挡）';
			btns = '<button data-act="confirm-block">' + (n ? '确认阻挡' : '放弃阻挡') + '</button>';
			break;
		}
		case 'combatFx':
			// 跳过按钮做成悬浮控件（见 fxSkip），窄屏上也始终够得到
			hint = '战斗伤害结算中…';
			break;
		case 'discard':
			hint = '弃牌 ' + wf.selected.length + '/' + wf.count;
			btns = '<button data-act="confirm-discard" ' + (wf.selected.length !== wf.count ? 'disabled' : '') + '>确认弃牌</button>';
			break;
		}
		return '<div class="pactions">' + (hint ? '<span class="ahint">' + hint + '</span>' : '') + btns + '</div>';
	}
	// 双方手牌整局可见，各自锚定在自己的玩家区域；仅决策方可点
	function handHtml(idx) {
		const p = st.players[idx];
		const wf = st.waitingFor;
		const mine = wf.player === idx;
		// 人机模式：对手手牌扣置（它打了什么，看堆叠和日志）
		if (seatIsAi(idx)) {
			const back = p.hand.map(() => '<div class="card back"><div class="art"><span class="backglyph">✦</span></div></div>').join('');
			return '<div class="handzone"><h3>' + esc(p.name) + ' 的手牌（' + p.hand.length + '）</h3>' +
				'<div class="hand">' + (back || '<span class="counts">无手牌</span>') + '</div></div>';
		}
		let clickable = false, selectedUids = [];
		if (mine && wf.type === 'priority') { clickable = true; if (selHand != null) selectedUids = [selHand]; }
		if (mine && wf.type === 'discard') { clickable = true; selectedUids = wf.selected; }
		if (mine && wf.type === 'bottom') { clickable = true; selectedUids = wf.selected; }
		let cards = '';
		for (const card of p.hand) {
			let can = clickable;
			if (mine && wf.type === 'priority') {
				const d = ARC.def(card.defId);
				can = d.type === 'land' ? (ARC.sorcerySpeed(st, idx) && !p.landPlayed) : ARC.canCast(st, idx, card);
			}
			cards += handCardHtml(card, can, selectedUids.includes(card.uid), mine && wf.type === 'priority' && !can);
		}
		const responding = wf.type === 'priority' && mine && idx !== st.active;
		const confirmHint = wf.type === 'priority' && mine && selHand != null;
		return '<div class="handzone' + (mine && wf.type !== 'gameOver' ? ' mine' : '') + '"><h3>' + esc(p.name) + ' 的手牌（' + p.hand.length + '）' +
			(responding ? ' · 响应窗口' : '') + (confirmHint ? ' · 再点一次确认，点其他牌换选' : '') + '</h3>' +
			'<div class="hand">' + (cards || '<span class="counts">无手牌</span>') + '</div></div>';
	}
	function helpHtml() {
		const wf = st.waitingFor;
		let text;
		if (seatIsAi(wf.player) && !st.over)
			text = '对手（' + ARC.ai.label + '）正在行动。它是启发式打分决策，不是搜索树：会先下地、按法力凑得出就出牌、' +
				'值得的咒语才反击、攻击前掂量要不要白送、不挡就要死才阻挡。具体想法记在右侧日志里。';
		else switch (wf.type) {
		case 'mulligan':
			text = '伦敦调度：每次调度重抽 7 张，之后需将调度次数张牌置于牌库底。双方保留后开局。';
			break;
		case 'bottom':
			text = '点击手牌选择要放到牌库底的牌，再点一次取消；选满后点「确认」。';
			break;
		case 'priority':
			text = '点手牌施放/下地：先点选，再点一次确认（需要目标的咒语进入目标选择，可取消）。' +
				'点自己的地产法力；再点一次本步骤产费横置的地可撤销（法力未花时）。' +
				'变灰的手牌 = 法力不足或时机不对。' +
				(st.stack.length ? '双方让过则结算堆叠顶。' : '双方让过则推进步骤。');
			break;
		case 'target':
			text = '点击红色虚线框的目标（永久物/玩家/堆叠咒语）；点「取消施放」可退回手牌。';
			break;
		case 'attackers':
			text = '点击生物宣告攻击，再点一次取消；「全部攻击」一键选上所有可攻击生物（再点取消全选）。' +
				'确认后横置（警戒除外）。横置/召唤失调/守军不能攻击；无可攻击生物时按钮为「放弃攻击」。';
			break;
		case 'blockers':
			text = '先点自己的生物选为阻挡者，再点攻击者分配；再点一次该阻挡者取消。飞行需延势/飞行才能挡。' +
				'不分配任何阻挡即「放弃阻挡」，攻击者将直接打脸。';
			break;
		case 'combatFx':
			text = '生物对撞：伤害同时标记，随后一次性检查死亡。右下角 x/y 的 y 是剩余耐久（受伤变红，☠ 为死触标记），' +
				'伤害在清理步骤清空。可点「跳过动画」直接结算。';
			break;
		case 'discard':
			text = '手牌超过 7 张：点击手牌选择弃牌，再点一次取消；选满后点「确认弃牌」。';
			break;
		default:
			text = '对局结束。点右上「新对局」重开。';
		}
		return '<div class="panel help"><h3>✦ 指引 · ' + esc(ARC.STEP_NAMES[ARC.step(st)] || '调度') + '</h3><p>' + esc(text) + '</p></div>';
	}
	function bfZonesHtml(idx) {
		const bf = st.players[idx].battlefield;
		const lands = bf.filter(p => ARC.isLand(p));
		const others = bf.filter(p => !ARC.isLand(p));
		return '<div class="bf-zone"><div class="zone-label">地脉</div>' +
			'<div class="battlefield lands">' + (lands.map(permHtml).join('') || '<span class="zone-empty">无地</span>') + '</div></div>' +
			'<div class="bf-zone"><div class="zone-label">生物 · 神器 · 结界</div>' +
			'<div class="battlefield">' + (others.map(permHtml).join('') || '<span class="zone-empty">无永久物</span>') + '</div></div>';
	}

	// ---- 战斗伤害演出：冲锋 → 对撞 → 致命预告 → 落地 ----
	const reduceMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
	const fxClamp = v => Math.max(-180, Math.min(180, v));
	function fxLater(fn, ms) { fxTimers.push(setTimeout(fn, ms)); }
	function clearFx() {
		for (const t of fxTimers) clearTimeout(t);
		fxTimers = [];
		fxRunning = false;
		fxLayer.innerHTML = '';
		app.classList.remove('fx-shake');
		if (fxSkip.parentNode) fxSkip.parentNode.removeChild(fxSkip);
	}
	function cardEl(uid) { return app.querySelector('.card[data-uid="' + uid + '"]'); }
	function centerOf(el) {
		const r = el.getBoundingClientRect();
		return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
	}
	function fxNum(x, y, text, cls) {
		const n = document.createElement('div');
		n.className = 'fxnum' + (cls ? ' ' + cls : '');
		n.textContent = text;
		// 夹在视口内：面板/卡牌滚出屏幕时，伤害反馈依然看得见
		const pad = 28;
		n.style.left = Math.max(pad, Math.min(window.innerWidth - pad, x)) + 'px';
		n.style.top = Math.max(pad, Math.min(window.innerHeight - pad, y)) + 'px';
		fxLayer.appendChild(n);
	}
	function fxWave(x, y) {
		const w = document.createElement('div');
		w.className = 'fxwave';
		const pad = 20;
		x = Math.max(pad, Math.min(window.innerWidth - pad, x));
		y = Math.max(pad, Math.min(window.innerHeight - pad, y));
		w.style.left = x + 'px'; w.style.top = y + 'px';
		fxLayer.appendChild(w);
		for (let i = 0; i < 7; i++) {
			const s = document.createElement('div');
			s.className = 'fxspark';
			const a = (i / 7) * Math.PI * 2 + Math.random() * 0.6;
			const dist = 34 + Math.random() * 40;
			s.style.left = x + 'px'; s.style.top = y + 'px';
			s.style.setProperty('--sx', (Math.cos(a) * dist).toFixed(1) + 'px');
			s.style.setProperty('--sy', (Math.sin(a) * dist).toFixed(1) + 'px');
			fxLayer.appendChild(s);
		}
	}
	function playCombatFx() {
		const plan = st.combatFx;
		if (!plan) return;
		fxRunning = true;
		// 战场中心先入视野，保证对撞看得见（瞬时定位，避免与动画抢滚动）
		const divider = app.querySelector('.vs-divider');
		if (divider && divider.scrollIntoView) divider.scrollIntoView({ block: 'center', behavior: 'auto' });
		const parts = new Set();
		const incoming = {};
		for (const h of plan.hits) if (h.target) incoming[h.target] = (incoming[h.target] || 0) + h.amount;
		for (const aUid of st.attackers) {
			const ae = cardEl(aUid);
			const fa = ARC.findPerm(st, aUid);
			if (!ae || !fa) continue;
			parts.add(aUid);
			const ac = centerOf(ae);
			const ar = ae.getBoundingClientRect();
			const bl = (st.blocks[aUid] || []).map(cardEl).filter(Boolean);
			let dy;
			if (bl.length) {
				// 双方各冲一半，直到牌边几乎贴上：对撞而不是原地抖一下
				let by = 0, bh = 0;
				const cs = bl.map(b => { const r = b.getBoundingClientRect(); return { y: r.top + r.height / 2, h: r.height }; });
				for (const c of cs) { by += c.y / cs.length; bh += c.h / cs.length; }
				const dist = Math.abs(by - ac.y);
				const close = Math.max(0, dist - (ar.height / 2 + bh / 2) - 12);
				const move = Math.min(close / 2, 170);
				const dir = by > ac.y ? 1 : -1;
				bl.forEach(b => {
					parts.add(Number(b.dataset.uid));
					b.style.setProperty('--lunge', (-dir * move).toFixed(1) + 'px');
					b.classList.add('fx-lunge', 'fx-part');
				});
				dy = dir * move;
			} else {
				const panel = app.querySelector('.ppanel[data-idx="' + (1 - fa.perm.controller) + '"]');
				dy = panel ? (centerOf(panel).y - ac.y) * 0.3 : (fa.perm.controller === 0 ? -70 : 70);
			}
			ae.style.setProperty('--lunge', fxClamp(dy) + 'px');
			ae.classList.add('fx-lunge', 'fx-part');
		}
		for (const c of app.querySelectorAll('.battlefield .card'))
			if (!parts.has(Number(c.dataset.uid))) c.classList.add('fx-dim');
		ARC.sound.charge();
		// 对撞瞬间
		fxLater(() => {
			if (!st || st.waitingFor.type !== 'combatFx') return;
			ARC.sound.clash();
			let faceTotal = 0, anyLethal = false;
			const faceHits = plan.hits.filter(h => h.kind === 'face' || h.kind === 'trample');
			let faceN = 0;
			for (const h of plan.hits) {
				const se = cardEl(h.src);
				if (se) se.classList.add('fx-impact');
				if (h.kind === 'face' || h.kind === 'trample') {
					faceTotal += h.amount;
					const panel = app.querySelector('.ppanel[data-idx="' + h.player + '"]');
					if (panel) {
						panel.classList.add('fx-hit');
						const c = centerOf(panel.querySelector('.life') || panel);
						// 多次打脸时横向错开，避免数字叠在一起
						const stagger = (faceN - (faceHits.length - 1) / 2) * 38;
						faceN++;
						fxNum(c.x + stagger, c.y - 12, '-' + h.amount, 'face');
					}
				} else {
					if (h.amount <= 0) continue; // 合挡时 0 点分配不飘数字
					const te = cardEl(h.target);
					if (!te) continue;
					te.classList.add('fx-impact');
					const c = centerOf(te);
					fxNum(c.x + (h.kind === 'riposte' ? 18 : -18), c.y - 8, '-' + h.amount, h.dt ? 'dt' : '');
					if (se && h.kind === 'clash') {
						const a = centerOf(se), b = centerOf(te);
						fxWave((a.x + b.x) / 2, (a.y + b.y) / 2);
					}
				}
			}
			for (const uid in incoming) {
				const f = ARC.findPerm(st, Number(uid));
				if (!f) continue;
				const dt = plan.hits.some(h => h.target === Number(uid) && h.dt);
				if (dt || incoming[uid] >= ARC.effToughness(st, f.perm) - f.perm.damage) {
					anyLethal = true;
					const e = cardEl(Number(uid));
					if (e) e.classList.add('fx-lethal');
				}
			}
			if (faceTotal > 0) ARC.sound.damage();
			if (anyLethal) fxLater(() => ARC.sound.lethal(), 160);
			if (faceTotal >= 4 || anyLethal) {
				app.classList.add('fx-shake');
				fxLater(() => app.classList.remove('fx-shake'), 340);
			}
		}, 400);
		// 收势：卡片归位（致命者保持淡出），随后落地伤害
		fxLater(() => {
			for (const e of app.querySelectorAll('.fx-lunge')) {
				e.classList.remove('fx-lunge');
				e.style.removeProperty('--lunge');
			}
			for (const e of app.querySelectorAll('.fx-impact')) e.classList.remove('fx-impact');
			for (const e of app.querySelectorAll('.fx-hit')) e.classList.remove('fx-hit');
		}, 940);
		fxLater(() => finishFx(), 1320);
	}
	function finishFx() {
		if (!st || st.waitingFor.type !== 'combatFx') { clearFx(); return; }
		const gy = st.players.map(p => p.graveyard.length);
		clearFx();
		act(ARC.resolveCombatFx(st));
		st.players.forEach((p, i) => {
			if (p.graveyard.length > gy[i]) {
				const el = app.querySelector('.ppanel[data-idx="' + i + '"] .counts');
				if (el) {
					el.classList.add('gy-pulse');
					setTimeout(() => el.classList.remove('gy-pulse'), 900);
				}
			}
		});
	}

	// ---- 主渲染 ----
	function render() {
		if (!st) return;
		const wf = st.waitingFor;
		// 音效：对比上一帧快照，把声音绑定到可见事件
		const snap = {
			l0: st.players[0].life, l1: st.players[1].life,
			dmg: st.players.reduce((s, p) => s + p.battlefield.reduce((x, e) => x + e.damage, 0), 0),
			turn: st.turnNumber, over: !!st.over, fx: wf.type === 'combatFx'
		};
		if (prevSnap) {
			// 战斗演出已经放过撞击声，落地那一帧不再重复
			if (!prevSnap.fx && (snap.l0 < prevSnap.l0 || snap.l1 < prevSnap.l1 || snap.dmg > prevSnap.dmg)) ARC.sound.damage();
			if (snap.turn !== prevSnap.turn) ARC.sound.turn();
			if (snap.over && !prevSnap.over) ARC.sound.win();
		}
		prevSnap = snap;
		const cur = ARC.STEPS.indexOf(ARC.step(st));
		const steps = ARC.STEPS.map((s, i) =>
			'<span class="' + (s === ARC.step(st) ? 'on' : (cur >= 0 && i < cur ? 'done' : '')) + '">' + ARC.STEP_NAMES[s] + '</span>').join('');
		let overBanner = '';
		if (st.over) {
			const w = st.over.winner === 'draw' ? '平局' : st.players[st.over.winner].name + ' 获胜';
			overBanner = '<div class="banner over">✦ ' + esc(w) + ' — ' + esc(st.over.reason) + ' ✦</div>';
		}
		app.innerHTML =
			'<div class="topbar"><div class="brand"><h1>ARCANUM</h1><span class="brandsub">空想对决 · PHANTASM DUEL</span></div>' +
			'<span class="turninfo">第 ' + st.turnNumber + ' 回合 · ' + esc(st.players[st.active].name) + ' 的回合</span>' +
			'<div class="steps">' + steps + '</div><span class="spacer"></span>' +
			'<button class="ghost soundbtn' + (ARC.sound.on ? '' : ' off') + '" data-act="sound">' + (ARC.sound.on ? '♪ 音效开' : '♪ 音效关') + '</button>' +
			'<button class="ghost" data-act="newgame">新对局 · 换牌库</button></div>' +
			overBanner +
			'<div class="main"><div class="board">' +
			playerPanelHtml(1) +
			handHtml(1) +
			bfZonesHtml(1) +
			'<div class="vs-divider"><span>⚔</span></div>' +
			bfZonesHtml(0) +
			handHtml(0) +
			playerPanelHtml(0) +
			'</div><div class="side">' + stackHtml() + helpHtml() +
			'<div class="panel"><h3>对局日志</h3><div class="log" id="log">' +
			st.log.map(l => '<div>' + esc(l) + '</div>').join('') + '</div></div>' +
			'</div></div>';
		const logEl = document.getElementById('log');
		if (logEl) logEl.scrollTop = logEl.scrollHeight;
		// 步骤条窄屏横向滚动时，把当前步骤滚到可见处
		const stepsEl = app.querySelector('.steps');
		const onStep = stepsEl && stepsEl.querySelector('.on');
		if (stepsEl && onStep)
			stepsEl.scrollLeft = Math.max(0, onStep.offsetLeft - (stepsEl.clientWidth - onStep.offsetWidth) / 2);
		// 双方手牌常显、页面较长：决策权易手时把该方手牌区滚到视野中央
		if (wf.type === 'combatFx') prevFocus = wf.player;
		else if (wf.type !== 'gameOver' && wf.player !== prevFocus) {
			prevFocus = wf.player;
			const zones = app.querySelectorAll('.handzone');
			const target = zones[wf.player === 1 ? 0 : 1];
			if (target && target.scrollIntoView)
				target.scrollIntoView({ block: 'center', behavior: reduceMotion() ? 'auto' : 'smooth' });
		}
		// 战斗伤害演出（减少动态偏好时直接结算）
		if (wf.type === 'combatFx' && !reduceMotion() && !fxSkip.parentNode)
			document.body.appendChild(fxSkip);
		if (wf.type === 'combatFx' && !fxRunning) {
			if (reduceMotion()) finishFx();
			else {
				// rAF 等下一帧布局稳定；后台标签页 rAF 会暂停，用定时器兜底避免卡住对局
				let started = false;
				const start = () => {
					if (started || fxRunning) return;
					started = true;
					if (st && st.waitingFor.type === 'combatFx') playCombatFx();
				};
				requestAnimationFrame(start);
				fxLater(start, 90);
			}
		}
		aiPump(); // 对手窗口：渲染完再排队，避免与战斗演出抢帧
	}

	// ---- 交互路由 ----
	// 产费/撤销：本步骤产费横置的再点一次 = 撤销；否则尝试产费
	function tapOrUndo(wf, uid) {
		const f = ARC.findPerm(st, uid);
		if (f && f.perm.tapped && st.manaTaps.some(r => r.uid === uid && r.player === wf.player)) {
			const r = ARC.undoTap(st, wf.player, uid);
			if (r.ok) ARC.sound.mana();
			act(r);
		} else {
			const r = ARC.tapForMana(st, wf.player, uid);
			if (r.ok) ARC.sound.mana();
			act(r);
		}
	}
	function onPermClick(uid) {
		const wf = st.waitingFor;
		const f = ARC.findPerm(st, uid);
		if (!f) return;
		if (wf.type === 'target') {
			act(ARC.chooseTarget(st, { kind: 'perm', uid }));
		} else if (wf.type === 'attackers') {
			if (ARC.isLand(f.perm)) tapOrUndo(wf, uid);
			else act(ARC.toggleAttacker(st, uid));
		} else if (wf.type === 'blockers') {
			if (f.perm.controller === wf.player) {
				if (ARC.isLand(f.perm)) { tapOrUndo(wf, uid); return; }
				// 已分配过 → 再点取消；否则选为阻挡者
				let assigned = false;
				for (const a in st.blocks) if (st.blocks[a].includes(uid)) assigned = true;
				if (assigned) { act(ARC.assignBlock(st, uid, -1)); return; }
				selBlocker = (selBlocker === uid) ? null : uid; render();
			} else if (st.attackers.includes(uid)) {
				if (selBlocker == null) { toast('先点选一个自己的阻挡者'); return; }
				const b = selBlocker; selBlocker = null;
				act(ARC.assignBlock(st, b, uid));
			}
		} else if (wf.type === 'priority') {
			tapOrUndo(wf, uid);
		}
	}
	function onHandClick(uid) {
		const wf = st.waitingFor;
		if (wf.type === 'priority') {
			const card = st.players[wf.player].hand.find(c => c.uid === uid);
			if (!card) return;
			const d = ARC.def(card.defId);
			if (d.type === 'land') {
				// 两段式：先点选，再点确认下地
				if (selHand === uid) { selHand = null; act(ARC.playLand(st, wf.player, uid)); }
				else { selHand = uid; render(); }
			} else if (ARC.targetSpec(d) !== 'none') {
				// 需要目标：进入目标选择（本身可取消）
				selHand = null;
				const r = ARC.startCast(st, wf.player, uid);
				if (r.ok) ARC.sound.cast();
				act(r);
			} else {
				// 无目标咒语：先点选，再点确认施放
				if (selHand === uid) {
					selHand = null;
					const r = ARC.startCast(st, wf.player, uid);
					if (r.ok) ARC.sound.cast();
					act(r);
				} else { selHand = uid; render(); }
			}
		} else if (wf.type === 'discard') {
			act(ARC.toggleDiscard(st, uid));
		} else if (wf.type === 'bottom') {
			act(ARC.toggleBottom(st, uid));
		}
	}

	app.addEventListener('click', function (e) {
		const el = e.target.closest('[data-act]');
		if (!el || !st) return;
		const a = el.dataset.act;
		const uid = Number(el.dataset.uid);
		const wf = st.waitingFor;
		// 人机模式：对手座位的一切决策由 AI 执行，人类点不动（只保留全局按钮）
		if (seatIsAi(wf.player) && a !== 'newgame' && a !== 'sound' && a !== 'skip-fx') return;
		switch (a) {
		case 'hand': onHandClick(uid); break;
		case 'perm': onPermClick(uid); break;
		case 'player':
			if (wf.type === 'target') act(ARC.chooseTarget(st, { kind: 'player', player: Number(el.dataset.idx) }));
			break;
		case 'spell':
			if (wf.type === 'target') act(ARC.chooseTarget(st, { kind: 'spell', uid }));
			break;
		case 'pass': act(ARC.passPriority(st, wf.player)); break;
		case 'attack-all': act(ARC.attackAll(st)); break;
		case 'confirm-attack': act(ARC.confirmAttackers(st)); break;
		case 'confirm-block': act(ARC.confirmBlockers(st)); break;
		case 'skip-fx': finishFx(); break;
		case 'keep': act(ARC.mulliganDecision(st, true)); break;
		case 'mull': act(ARC.mulliganDecision(st, false)); break;
		case 'confirm-bottom': act(ARC.confirmBottom(st)); break;
		case 'confirm-discard': act(ARC.confirmDiscard(st)); break;
		case 'cancel-cast': act(ARC.cancelCast(st)); break;
		case 'sound': {
			ARC.sound.toggle();
			// 演出中不能整体重渲染（会清掉对撞动画的类），只就地更新按钮
			const sb = app.querySelector('.soundbtn');
			if (fxRunning && sb) {
				sb.textContent = ARC.sound.on ? '♪ 音效开' : '♪ 音效关';
				sb.classList.toggle('off', !ARC.sound.on);
			} else render();
			break;
		}
		case 'newgame': showSetup(); break;
		}
	});

	// ---- AI 对手驱动 ----
	// 只在对手的决策窗口里代它走一步，其余时间照常等人；动作全部经由 ARC.ai → 引擎公开 API。
	function seatIsAi(idx) { return mode === 'ai' && idx === AI_SEAT; }
	function aiPump() {
		if (!st || st.over || mode !== 'ai') { aiBusy = false; return; }
		if (!ARC.ai.isWaitingFor(st, AI_SEAT)) { aiBusy = false; return; }
		aiBusy = true;
		clearTimeout(aiTimer);
		aiTimer = setTimeout(aiTick, 620);
	}
	function aiTick() {
		aiTimer = null;
		if (!st || st.over || mode !== 'ai') { aiBusy = false; return; }
		if (!ARC.ai.isWaitingFor(st, AI_SEAT)) { aiBusy = false; render(); return; }
		const key = [st.turnNumber, st.stepIndex, st.waitingFor.type, st.waitingFor.player,
		st.stack.length, st.attackers.length, Object.keys(st.blocks).length].join(':');
		const what = ARC.ai.step(st);
		if (what) ARC.log(st, '【' + st.players[AI_SEAT].name + '】' + what);
		aiStall = key === aiKey ? aiStall + 1 : 0;
		aiKey = key;
		if (aiStall >= 5) { // 兜底：连续几步局面没变就强制让过，绝不让页面空转
			aiStall = 0;
			ARC.log(st, '【' + st.players[AI_SEAT].name + '】让过（无待办行动）');
			if (!ARC.passPriority(st, AI_SEAT).ok) { render(); return; }
		}
		render(); // 末尾的 aiPump 会接着排下一步
	}

	// ---- 开局设置：对战模式 + 双方牌库 ----
	// 牌库合法性由引擎判定（js/engine/deck.js），这里只展示，规则与牌库编辑器完全一致
	function deckOf(key) {
		if (ARC.DECKS[key]) return ARC.DECKS[key];
		if (key.indexOf('store:') === 0) {
			const d = ARC.deckStore.get(key.slice(6));
			if (d) return { name: d.name, cards: d.cards };
		}
		return ARC.DECKS.RG; // 选中的自定义牌库被删掉了，退回预组
	}
	function opt(v, label, sel) {
		return '<option value="' + esc(v) + '"' + (v === sel ? ' selected' : '') + '>' + esc(label) + '</option>';
	}
	function deckOptions(sel) {
		let h = '';
		for (const k in ARC.DECKS) h += opt(k, ARC.DECKS[k].name, sel);
		const mine = ARC.deckStore.list();
		if (mine.length) {
			h += '<optgroup label="我保存的牌库">';
			for (const d of mine) h += opt('store:' + d.name, d.name + '（' + d.cards.length + ' 张）', sel);
			h += '</optgroup>';
		}
		return h;
	}
	function pickStatHtml(key) {
		const r = ARC.validateDeck(deckOf(key).cards);
		if (!r.ok) return '<div class="sstat bad">✕ ' + esc(r.errors[0]) + '</div>';
		const warn = r.warnings.length ? ' · ' + esc(r.warnings[0]) : '';
		return '<div class="sstat ok">✓ ' + r.stats.total + ' 张（' + r.stats.lands + ' 地 / ' +
			r.stats.creatures + ' 生物）' + warn + '</div>';
	}
	function setupHtml() {
		const note = mode === 'ai'
			? '二号位由内置 AI「' + ARC.ai.label + '」自动行动，手牌扣置；它的每一步都写进对局日志。'
			: '两人共用这台设备，双方手牌全程可见（原型演示用）。';
		return '<div class="setup">' +
			'<div class="sbrand"><h2>ARCANUM</h2><span>空想对决 · PHANTASM DUEL</span></div>' +
			'<div class="sgrp"><h3>对战模式</h3><div class="chiprow">' +
			'<button class="chip mode' + (mode === 'ai' ? ' on' : '') + '" data-mode="ai">人机对战</button>' +
			'<button class="chip mode' + (mode === 'human' ? ' on' : '') + '" data-mode="human">双人同屏</button>' +
			'</div><p class="snote">' + esc(note) + '</p></div>' +
			'<div class="scols">' +
			'<div class="sgrp"><h3>座位一 · ' + (mode === 'ai' ? '你' : '玩家一') + '</h3>' +
			'<select data-pick="0">' + deckOptions(picks[0]) + '</select>' + pickStatHtml(picks[0]) + '</div>' +
			'<div class="sgrp"><h3>座位二 · ' + (mode === 'ai' ? '对手（AI）' : '玩家二') + '</h3>' +
			'<select data-pick="1">' + deckOptions(picks[1]) + '</select>' + pickStatHtml(picks[1]) + '</div>' +
			'</div>' +
			'<div class="sbtns"><button data-act="start-game">开始对局</button>' +
			(st && !st.over ? '<button class="ghost" data-act="close-setup">取消，回到当前对局</button>' : '') +
			'<a class="ghost" href="deck-editor.html">牌库编辑器 →</a></div>' +
			'<p class="snote">构筑规则（60 张、同名 ≤4、基本地不限）由引擎侧 js/engine/deck.js 判定，' +
			'所以「这里说合法」与「开局时引擎认账」是同一件事。</p></div>';
	}
	function renderSetup() { if (setupEl) setupEl.innerHTML = setupHtml(); }
	function closeSetup() { if (setupEl) setupEl.style.display = 'none'; }
	function showSetup() {
		clearTimeout(aiTimer);
		aiTimer = null;
		aiBusy = false;
		if (!setupEl) {
			setupEl = document.createElement('div');
			setupEl.className = 'setup-mask';
			document.body.appendChild(setupEl);
			setupEl.addEventListener('click', function (e) {
				const b = e.target.closest('[data-mode],[data-act]');
				if (!b) return;
				if (b.dataset.mode) { mode = b.dataset.mode; renderSetup(); return; }
				if (b.dataset.act === 'start-game') { if (startGame()) closeSetup(); }
				else if (b.dataset.act === 'close-setup') closeSetup();
			});
			setupEl.addEventListener('change', function (e) {
				const s = e.target.closest('select[data-pick]');
				if (!s) return;
				picks[Number(s.dataset.pick)] = s.value;
				renderSetup();
			});
		}
		setupEl.style.display = 'flex';
		renderSetup();
	}
	function startGame() {
		const d0 = deckOf(picks[0]), d1 = deckOf(picks[1]);
		const v0 = ARC.validateDeck(d0.cards), v1 = ARC.validateDeck(d1.cards);
		if (!v0.ok || !v1.ok) { toast('牌库不合法：' + (v0.errors[0] || v1.errors[0])); return false; }
		clearFx();
		st = ARC.newGame(d0.cards, d1.cards,
			mode === 'ai' ? '你' : '玩家一',
			mode === 'ai' ? ARC.ai.label : '玩家二');
		st.fxMode = true; // UI 在战斗伤害步骤暂停，先播对撞演出再落地伤害
		selBlocker = null;
		selHand = null;
		prevSnap = null;
		prevFocus = null;
		aiKey = '';
		aiStall = 0;
		ARC.sound.shuffle();
		render(); // 末尾的 aiPump 让对手接着行动（调度阶段就会轮到它）
		return true;
	}
	showSetup();
})();