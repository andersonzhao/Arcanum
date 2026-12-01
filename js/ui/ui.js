/* UI 层：只读引擎状态并渲染，所有交互转发给引擎 API。不含任何规则逻辑。 */
(function () {
	'use strict';
	const MD = window.MD;
	let st = null;
	let selBlocker = null;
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
		if (result && result.ok === false && result.error) toast(result.error);
		selBlocker = null;
		render();
	}

	// ---- 渲染 helpers ----
	function costHtml(cost) {
		const c = MD.normCost(cost);
		let s = c.g ? '<span class="cost-g">' + c.g + '</span>' : '';
		for (const col of MD.COLORS)
			for (let i = 0; i < c[col]; i++) s += '<span class="cost-' + col + '">' + col + '</span>';
		return s || '<span class="cost-g">0</span>';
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
		return '<div class="cname">' + esc(d.name) + '</div>' +
			(d.type !== 'land' ? '<div class="ccost">' + costHtml(d.cost) + '</div>' : '') +
			'<div class="ctype">' + typeName(d) + (d.artifact ? '·神器' : '') + '</div>' +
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
		if (wf.type === 'attackers' && perm.controller === st.active) clickable = true;
		if (wf.type === 'blockers') clickable = true;
		if (wf.type === 'target') {
			const pc = st.pendingCast;
			const pd = MD.def(st.players[pc.player].hand.find(c => c.uid === pc.cardUid).defId);
			if (MD.legalTargets(st, pc.player, pd).perms.includes(perm.uid)) { cls.push('targetable'); clickable = true; }
		}
		if (selBlocker === perm.uid) cls.push('selected');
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
		let mana = '';
		for (const c of ['W', 'U', 'B', 'R', 'G', 'C'])
			mana += '<span class="mchip ' + (p.mana[c] > 0 ? 'has' : '') + '">' + MD.COLOR_ICONS[c] + p.mana[c] + '</span>';
		return '<div class="' + cls + '" data-act="player" data-idx="' + idx + '">' +
			'<span class="pname">' + esc(p.name) + (idx === st.active ? ' ⚔' : '') + '</span>' +
			'<span class="life">' + p.life + '</span>' +
			'<span class="manapool">' + mana + '</span>' +
			'<span class="counts">牌库' + p.library.length + ' · 坟场' + p.graveyard.length + ' · 放逐' + p.exile.length +
			(p.landPlayed ? ' · 已下地' : '') + '</span></div>';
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
	function actionBarHtml() {
		const wf = st.waitingFor;
		const p = wf.player !== undefined ? st.players[wf.player] : null;
		let hint = '', btns = '';
		switch (wf.type) {
		case 'mulligan':
			hint = esc(p.name) + '：保留起手，还是调度重抽？（伦敦调度：每次调度后需将 ' + (p.mulligans + 1) + ' 张牌置于牌库底）';
			btns = '<button data-act="keep">保留起手</button><button class="ghost" data-act="mull">调度重抽</button>';
			break;
		case 'bottom':
			hint = esc(p.name) + '：选择 ' + wf.count + ' 张放到牌库底（已选 ' + wf.selected.length + '/' + wf.count + '）';
			btns = '<button data-act="confirm-bottom" ' + (wf.selected.length !== wf.count ? 'disabled' : '') + '>确认</button>';
			break;
		case 'priority':
			hint = esc(p.name) + ' 的优先权 · ' + MD.STEP_NAMES[MD.step(st)] +
				' — 点手牌施放/下地，点自己的地产法力；变灰的手牌=法力不足或时机不对' + (st.stack.length ? '；双方让过则结算堆叠顶' : '；双方让过则推进步骤');
			btns = '<button data-act="pass">让过</button>';
			break;
		case 'target': {
			const pc = st.pendingCast;
			const d = MD.def(st.players[pc.player].hand.find(c => c.uid === pc.cardUid).defId);
			hint = '为【' + esc(d.name) + '】选择目标（红色虚线框）';
			btns = '<button class="ghost" data-act="cancel-cast">取消施放</button>';
			break;
		}
		case 'attackers':
			hint = esc(p.name) + '：点击生物宣告攻击（已选 ' + st.attackers.length + '），确认后横置（警戒除外）';
			btns = '<button data-act="confirm-attack">确认攻击</button>';
			break;
		case 'blockers':
			hint = esc(p.name) + '：先点自己的生物选为阻挡者，再点攻击者分配；再点一次该阻挡者取消';
			btns = '<button data-act="confirm-block">确认阻挡</button>';
			break;
		case 'discard':
			hint = esc(p.name) + '：手牌超过 7 张，点击手牌弃掉（还需 ' + wf.count + ' 张）';
			break;
		}
		return '<div class="actionbar"><span class="hint">' + hint + '</span>' + btns + '</div>';
	}

	// ---- 主渲染 ----
	function render() {
		if (!st) return;
		const wf = st.waitingFor;
		const showPlayer = wf.player !== undefined ? wf.player : st.active;
		const sp = st.players[showPlayer];
		// 手牌可点性
		let handClickable = false, selectedUids = [];
		if (wf.type === 'priority') handClickable = true;
		if (wf.type === 'discard') handClickable = true;
		if (wf.type === 'bottom') { handClickable = true; selectedUids = wf.selected; }
		let hand = '';
		for (const card of sp.hand) {
			let clickable = handClickable;
			if (wf.type === 'priority') {
				const d = MD.def(card.defId);
				clickable = d.type === 'land'
					? (MD.sorcerySpeed(st, showPlayer) && !sp.landPlayed)
					: MD.canCast(st, showPlayer, card);
			}
			hand += handCardHtml(card, clickable, selectedUids.includes(card.uid), wf.type === 'priority' && !clickable);
		}
		const steps = MD.STEPS.map(s =>
			'<span class="' + (s === MD.step(st) ? 'on' : '') + '">' + MD.STEP_NAMES[s] + '</span>').join('');
		let overBanner = '';
		if (st.over) {
			const w = st.over.winner === 'draw' ? '平局' : st.players[st.over.winner].name + ' 获胜';
			overBanner = '<div class="banner over">🏆 ' + esc(w) + ' — ' + esc(st.over.reason) + '</div>';
		}
		app.innerHTML =
			'<div class="topbar"><h1>法力对决</h1>' +
			'<span class="turninfo">第 ' + st.turnNumber + ' 回合 · ' + esc(st.players[st.active].name) + ' 的回合</span>' +
			'<div class="steps">' + steps + '</div><span class="spacer"></span>' +
			'<button class="ghost" data-act="newgame">新对局</button></div>' +
			overBanner +
			(wf.type !== 'gameOver' ? actionBarHtml() : '') +
			'<div class="main"><div>' +
			playerPanelHtml(1) +
			'<div class="bf-label">' + esc(st.players[1].name) + ' 的战场</div>' +
			'<div class="battlefield">' + st.players[1].battlefield.map(permHtml).join('') + '</div>' +
			'<div class="battlefield">' + st.players[0].battlefield.map(permHtml).join('') + '</div>' +
			'<div class="bf-label">' + esc(st.players[0].name) + ' 的战场</div>' +
			playerPanelHtml(0) +
			'<div class="handzone"><h3>' + esc(sp.name) + ' 的手牌（' + sp.hand.length + '）' +
			(wf.type === 'priority' && showPlayer !== st.active ? ' · 响应窗口' : '') + '</h3>' +
			'<div class="hand">' + (hand || '<span class="counts">无手牌</span>') + '</div></div>' +
			'</div><div class="side">' + stackHtml() +
			'<div class="panel"><h3>对局日志</h3><div class="log" id="log">' +
			st.log.map(l => '<div>' + esc(l) + '</div>').join('') + '</div></div>' +
			'</div></div>';
		const logEl = document.getElementById('log');
		if (logEl) logEl.scrollTop = logEl.scrollHeight;
	}

	// ---- 交互路由 ----
	function onPermClick(uid) {
		const wf = st.waitingFor;
		const f = MD.findPerm(st, uid);
		if (!f) return;
		if (wf.type === 'target') {
			act(MD.chooseTarget(st, { kind: 'perm', uid }));
		} else if (wf.type === 'attackers') {
			if (MD.isLand(f.perm)) act(MD.tapForMana(st, wf.player, uid));
			else act(MD.toggleAttacker(st, uid));
		} else if (wf.type === 'blockers') {
			if (f.perm.controller === wf.player) {
				if (MD.isLand(f.perm)) { act(MD.tapForMana(st, wf.player, uid)); return; }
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
			act(MD.tapForMana(st, wf.player, uid));
		}
	}
	function onHandClick(uid) {
		const wf = st.waitingFor;
		if (wf.type === 'priority') {
			const card = st.players[wf.player].hand.find(c => c.uid === uid);
			if (!card) return;
			const d = MD.def(card.defId);
			if (d.type === 'land') act(MD.playLand(st, wf.player, uid));
			else act(MD.startCast(st, wf.player, uid));
		} else if (wf.type === 'discard') {
			act(MD.chooseDiscard(st, uid));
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
		case 'cancel-cast': act(MD.cancelCast(st)); break;
		case 'newgame': newGame(); break;
		}
	});

	function newGame() {
		st = MD.newGame(MD.DECKS.RG.cards, MD.DECKS.WU.cards, '玩家一·红绿', '玩家二·白蓝');
		selBlocker = null;
		render();
	}
	newGame();
})();