/* UI 层：只读引擎状态并渲染，所有交互转发给引擎 API。不含任何规则逻辑。 */
(function () {
	'use strict';
	const MD = window.MD;
	let st = null;
	let selBlocker = null;
	let selHand = null;
	let prevSnap = null;
	let prevFocus = null;
	const app = document.getElementById('app');
	const toastEl = document.getElementById('toast');
	let toastTimer = null;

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
		if (result && result.ok === false && result.error) { toast(result.error); MD.sound.error(); }
		selBlocker = null;
		selHand = null;
		render();
	}

	// ---- 渲染 helpers ----
	const FRAME = { W: '#d8c890', U: '#4aa3ff', B: '#a06ad8', R: '#d4482e', G: '#58a05c', C: '#9a9a9a' };
	const RUNE = { W: '✶', U: '≋', B: '☍', R: '△', G: '❋', C: '◇' };
	function frameColor(d) {
		if (d.type === 'land' || !d.colors || d.colors.length !== 1) return FRAME.C;
		return FRAME[d.colors[0]] || FRAME.C;
	}
	function hash(s) {
		let h = 2166136261;
		for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
		return h >>> 0;
	}
	// 原创秘仪纹章：由卡牌 id 确定性生成的几何法阵（非任何现成卡图）
	function sigilSvg(d) {
		const h = hash(d.id);
		const col = frameColor(d);
		const n = 3 + (h % 4);
		const rot = (h % 360) * Math.PI / 180;
		const rays = 6 + ((h >> 5) % 6);
		let poly = '';
		for (let i = 0; i < n; i++) {
			const a = rot + i * 2 * Math.PI / n;
			poly += (50 + 15 * Math.cos(a)).toFixed(1) + ',' + (31 + 15 * Math.sin(a)).toFixed(1) + ' ';
		}
		let lines = '';
		for (let i = 0; i < rays; i++) {
			const a = rot + i * 2 * Math.PI / rays;
			lines += '<line x1="' + (50 + 24 * Math.cos(a)).toFixed(1) + '" y1="' + (31 + 24 * Math.sin(a)).toFixed(1) +
				'" x2="' + (50 + 28 * Math.cos(a)).toFixed(1) + '" y2="' + (31 + 28 * Math.sin(a)).toFixed(1) +
				'" stroke="' + col + '" stroke-opacity=".45" stroke-width=".7"/>';
		}
		const rune = (d.colors && d.colors.length === 1) ? RUNE[d.colors[0]] : '✦';
		return '<svg viewBox="0 0 100 62" preserveAspectRatio="xMidYMid meet" aria-hidden="true">' +
			'<circle cx="50" cy="31" r="24" fill="none" stroke="' + col + '" stroke-opacity=".55" stroke-width="1"/>' +
			'<circle cx="50" cy="31" r="19" fill="none" stroke="' + col + '" stroke-opacity=".3" stroke-width=".6" stroke-dasharray="2 3"/>' +
			lines +
			'<polygon points="' + poly.trim() + '" fill="' + col + '" fill-opacity=".14" stroke="' + col + '" stroke-opacity=".85" stroke-width=".8"/>' +
			'<text x="50" y="36" text-anchor="middle" font-size="13" fill="' + col + '" fill-opacity=".95" font-family="Georgia,serif">' + rune + '</text>' +
			'</svg>';
	}
	function costHtml(cost) {
		const c = MD.normCost(cost);
		let s = c.g ? '<span class="pip pip-g">' + c.g + '</span>' : '';
		for (const col of MD.COLORS)
			for (let i = 0; i < c[col]; i++) s += '<span class="pip pip-' + col + '">' + col + '</span>';
		return s || '<span class="pip pip-g">0</span>';
	}
	function colorClass(d) {
		if (d.type === 'land') return 'cC';
		if (!d.colors || d.colors.length === 0) return 'cC';
		if (d.colors.length > 1) return 'cC';
		return 'c' + d.colors[0];
	}
	function kwText(perm) {
		const d = MD.permDef(perm);
		const kws = (d.keywords || []).slice();
		for (const x of perm.pumps) for (const k of (x.kw || [])) if (!kws.includes(k)) kws.push(k);
		return kws.map(k => MD.KEYWORDS[k]).join('·');
	}
	function cardInner(d, perm) {
		let pt = '';
		if (d.type === 'creature') {
			let p = d.power, t = d.toughness, cls = '';
			if (perm) {
				p = MD.effPower(st, perm); t = MD.effToughness(st, perm);
				cls = (p !== d.power || t !== d.toughness) ? (t <= d.toughness && p >= d.power ? 'pt-buffed' : 'pt-hurt') : '';
				if (perm.damage > 0) cls = 'pt-hurt';
			}
			pt = '<div class="cpt ' + cls + '">' + p + '/' + t + '</div>';
		}
		const kw = perm ? kwText(perm) : (d.keywords || []).map(k => MD.KEYWORDS[k]).join('·');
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
		const d = MD.def(card.defId);
		const cls = ['card', colorClass(d), clickable ? 'playable' : '', selected ? 'selected' : '', dim ? 'dim' : ''].join(' ');
		return '<div class="' + cls + '" data-act="hand" data-uid="' + card.uid + '">' + cardInner(d, null) + '</div>';
	}
	function permHtml(perm) {
		const d = MD.permDef(perm);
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
			const pd = MD.def(st.players[pc.player].hand.find(c => c.uid === pc.cardUid).defId);
			if (MD.legalTargets(st, pc.player, pd).perms.includes(perm.uid)) { cls.push('targetable'); clickable = true; }
		}
		if (selBlocker === perm.uid) cls.push('selected');
		if (clickable) cls.push('playable');
		let badges = '';
		if (perm.damage > 0) badges += '<div class="dmg">-' + perm.damage + '</div>';
		const blockers = st.blocks[perm.uid];
		if (blockers && blockers.length) {
			const names = blockers.map(u => { const f = MD.findPerm(st, u); return f ? MD.permDef(f.perm).name : '?'; });
			badges += '<div class="blockbadge">被挡：' + esc(names.join(',')) + '</div>';
		}
		for (const a in st.blocks) if (st.blocks[a].includes(perm.uid)) {
			const f = MD.findPerm(st, Number(a));
			badges += '<div class="blockbadge">挡→ ' + esc(f ? MD.permDef(f.perm).name : '?') + '</div>';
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
			const pd = MD.def(st.players[pc.player].hand.find(c => c.uid === pc.cardUid).defId);
			targetable = MD.legalTargets(st, pc.player, pd).players.includes(idx);
		}
		const cls = ['ppanel', idx === st.active ? 'active' : '', targetable ? 'targetable' : ''].join(' ');
		const hasPriority = wf.player === idx && wf.type !== 'gameOver';
		let mana = '';
		for (const c of ['W', 'U', 'B', 'R', 'G', 'C'])
			mana += '<span class="mchip ' + (p.mana[c] > 0 ? 'has' : '') + '">' + MD.COLOR_ICONS[c] + p.mana[c] + '</span>';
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
			const pd = MD.def(st.players[pc.player].hand.find(c => c.uid === pc.cardUid).defId);
			lt = MD.legalTargets(st, pc.player, pd);
		}
		let items = '';
		for (let i = st.stack.length - 1; i >= 0; i--) {
			const it = st.stack[i];
			const d = MD.def(it.defId);
			const tgt = it.targets[0];
			let tdesc = '';
			if (tgt) {
				if (tgt.kind === 'player') tdesc = ' → ' + st.players[tgt.player].name;
				else if (tgt.kind === 'perm') { const f = MD.findPerm(st, tgt.uid); tdesc = ' → ' + (f ? MD.permDef(f.perm).name : '(已离场)'); }
				else if (tgt.kind === 'spell') { const s = st.stack.find(x => x.uid === tgt.uid); tdesc = ' → ' + (s ? MD.def(s.defId).name : '(已离场)'); }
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
			const d = MD.def(st.players[pc.player].hand.find(c => c.uid === pc.cardUid).defId);
			hint = '为【' + esc(d.name) + '】选择目标';
			btns = '<button class="ghost" data-act="cancel-cast">取消施放</button>';
			break;
		}
		case 'attackers':
			hint = '已选 ' + st.attackers.length + ' 个攻击者';
			btns = '<button data-act="confirm-attack">确认攻击</button>';
			break;
		case 'blockers': {
			const n = Object.values(st.blocks).reduce((s, a) => s + a.length, 0);
			hint = '已分配 ' + n + ' 个阻挡';
			btns = '<button data-act="confirm-block">确认阻挡</button>';
			break;
		}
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
		let clickable = false, selectedUids = [];
		if (mine && wf.type === 'priority') { clickable = true; if (selHand != null) selectedUids = [selHand]; }
		if (mine && wf.type === 'discard') { clickable = true; selectedUids = wf.selected; }
		if (mine && wf.type === 'bottom') { clickable = true; selectedUids = wf.selected; }
		let cards = '';
		for (const card of p.hand) {
			let can = clickable;
			if (mine && wf.type === 'priority') {
				const d = MD.def(card.defId);
				can = d.type === 'land' ? (MD.sorcerySpeed(st, idx) && !p.landPlayed) : MD.canCast(st, idx, card);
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
		switch (wf.type) {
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
			text = '点击生物宣告攻击，再点一次取消；确认后横置（警戒除外）。横置/召唤失调/守军不能攻击。';
			break;
		case 'blockers':
			text = '先点自己的生物选为阻挡者，再点攻击者分配；再点一次该阻挡者取消。飞行需延势/飞行才能挡。';
			break;
		case 'discard':
			text = '手牌超过 7 张：点击手牌选择弃牌，再点一次取消；选满后点「确认弃牌」。';
			break;
		default:
			text = '对局结束。点右上「新对局」重开。';
		}
		return '<div class="panel help"><h3>✦ 指引 · ' + esc(MD.STEP_NAMES[MD.step(st)] || '调度') + '</h3><p>' + esc(text) + '</p></div>';
	}
	function bfZonesHtml(idx) {
		const bf = st.players[idx].battlefield;
		const lands = bf.filter(p => MD.isLand(p));
		const others = bf.filter(p => !MD.isLand(p));
		return '<div class="bf-zone"><div class="zone-label">地脉</div>' +
			'<div class="battlefield lands">' + (lands.map(permHtml).join('') || '<span class="zone-empty">无地</span>') + '</div></div>' +
			'<div class="bf-zone"><div class="zone-label">生物 · 神器 · 结界</div>' +
			'<div class="battlefield">' + (others.map(permHtml).join('') || '<span class="zone-empty">无永久物</span>') + '</div></div>';
	}

	// ---- 主渲染 ----
	function render() {
		if (!st) return;
		const wf = st.waitingFor;
		// 音效：对比上一帧快照，把声音绑定到可见事件
		const snap = {
			l0: st.players[0].life, l1: st.players[1].life,
			dmg: st.players.reduce((s, p) => s + p.battlefield.reduce((x, e) => x + e.damage, 0), 0),
			turn: st.turnNumber, over: !!st.over
		};
		if (prevSnap) {
			if (snap.l0 < prevSnap.l0 || snap.l1 < prevSnap.l1 || snap.dmg > prevSnap.dmg) MD.sound.damage();
			if (snap.turn !== prevSnap.turn) MD.sound.turn();
			if (snap.over && !prevSnap.over) MD.sound.win();
		}
		prevSnap = snap;
		const cur = MD.STEPS.indexOf(MD.step(st));
		const steps = MD.STEPS.map((s, i) =>
			'<span class="' + (s === MD.step(st) ? 'on' : (cur >= 0 && i < cur ? 'done' : '')) + '">' + MD.STEP_NAMES[s] + '</span>').join('');
		let overBanner = '';
		if (st.over) {
			const w = st.over.winner === 'draw' ? '平局' : st.players[st.over.winner].name + ' 获胜';
			overBanner = '<div class="banner over">✦ ' + esc(w) + ' — ' + esc(st.over.reason) + ' ✦</div>';
		}
		app.innerHTML =
			'<div class="topbar"><div class="brand"><h1>ARCANUM</h1><span class="brandsub">空想对决 · PHANTASM DUEL</span></div>' +
			'<span class="turninfo">第 ' + st.turnNumber + ' 回合 · ' + esc(st.players[st.active].name) + ' 的回合</span>' +
			'<div class="steps">' + steps + '</div><span class="spacer"></span>' +
			'<button class="ghost soundbtn' + (MD.sound.on ? '' : ' off') + '" data-act="sound">' + (MD.sound.on ? '♪ 音效开' : '♪ 音效关') + '</button>' +
			'<button class="ghost" data-act="newgame">新对局</button></div>' +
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
		if (wf.type !== 'gameOver' && wf.player !== prevFocus) {
			prevFocus = wf.player;
			const zones = app.querySelectorAll('.handzone');
			const target = zones[wf.player === 1 ? 0 : 1];
			if (target && target.scrollIntoView) {
				const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
				target.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
			}
		}
	}

	// ---- 交互路由 ----
	// 产费/撤销：本步骤产费横置的再点一次 = 撤销；否则尝试产费
	function tapOrUndo(wf, uid) {
		const f = MD.findPerm(st, uid);
		if (f && f.perm.tapped && st.manaTaps.some(r => r.uid === uid && r.player === wf.player)) {
			const r = MD.undoTap(st, wf.player, uid);
			if (r.ok) MD.sound.mana();
			act(r);
		} else {
			const r = MD.tapForMana(st, wf.player, uid);
			if (r.ok) MD.sound.mana();
			act(r);
		}
	}
	function onPermClick(uid) {
		const wf = st.waitingFor;
		const f = MD.findPerm(st, uid);
		if (!f) return;
		if (wf.type === 'target') {
			act(MD.chooseTarget(st, { kind: 'perm', uid }));
		} else if (wf.type === 'attackers') {
			if (MD.isLand(f.perm)) tapOrUndo(wf, uid);
			else act(MD.toggleAttacker(st, uid));
		} else if (wf.type === 'blockers') {
			if (f.perm.controller === wf.player) {
				if (MD.isLand(f.perm)) { tapOrUndo(wf, uid); return; }
				// 已分配过 → 再点取消；否则选为阻挡者
				let assigned = false;
				for (const a in st.blocks) if (st.blocks[a].includes(uid)) assigned = true;
				if (assigned) { act(MD.assignBlock(st, uid, -1)); return; }
				selBlocker = (selBlocker === uid) ? null : uid; render();
			} else if (st.attackers.includes(uid)) {
				if (selBlocker == null) { toast('先点选一个自己的阻挡者'); return; }
				const b = selBlocker; selBlocker = null;
				act(MD.assignBlock(st, b, uid));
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
			const d = MD.def(card.defId);
			if (d.type === 'land') {
				// 两段式：先点选，再点确认下地
				if (selHand === uid) { selHand = null; act(MD.playLand(st, wf.player, uid)); }
				else { selHand = uid; render(); }
			} else if (MD.targetSpec(d) !== 'none') {
				// 需要目标：进入目标选择（本身可取消）
				selHand = null;
				const r = MD.startCast(st, wf.player, uid);
				if (r.ok) MD.sound.cast();
				act(r);
			} else {
				// 无目标咒语：先点选，再点确认施放
				if (selHand === uid) {
					selHand = null;
					const r = MD.startCast(st, wf.player, uid);
					if (r.ok) MD.sound.cast();
					act(r);
				} else { selHand = uid; render(); }
			}
		} else if (wf.type === 'discard') {
			act(MD.toggleDiscard(st, uid));
		} else if (wf.type === 'bottom') {
			act(MD.toggleBottom(st, uid));
		}
	}

	app.addEventListener('click', function (e) {
		const el = e.target.closest('[data-act]');
		if (!el || !st) return;
		const a = el.dataset.act;
		const uid = Number(el.dataset.uid);
		const wf = st.waitingFor;
		switch (a) {
		case 'hand': onHandClick(uid); break;
		case 'perm': onPermClick(uid); break;
		case 'player':
			if (wf.type === 'target') act(MD.chooseTarget(st, { kind: 'player', player: Number(el.dataset.idx) }));
			break;
		case 'spell':
			if (wf.type === 'target') act(MD.chooseTarget(st, { kind: 'spell', uid }));
			break;
		case 'pass': act(MD.passPriority(st, wf.player)); break;
		case 'confirm-attack': act(MD.confirmAttackers(st)); break;
		case 'confirm-block': act(MD.confirmBlockers(st)); break;
		case 'keep': act(MD.mulliganDecision(st, true)); break;
		case 'mull': act(MD.mulliganDecision(st, false)); break;
		case 'confirm-bottom': act(MD.confirmBottom(st)); break;
		case 'confirm-discard': act(MD.confirmDiscard(st)); break;
		case 'cancel-cast': act(MD.cancelCast(st)); break;
		case 'sound': MD.sound.toggle(); render(); break;
		case 'newgame': newGame(); break;
		}
	});

	function newGame() {
		st = MD.newGame(MD.DECKS.RG.cards, MD.DECKS.WU.cards, '玩家一·红绿', '玩家二·白蓝');
		selBlocker = null;
		selHand = null;
		prevSnap = null;
		prevFocus = null;
		MD.sound.shuffle();
		render();
	}
	newGame();
})();