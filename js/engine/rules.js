/* 规则层：费用、攻防计算、关键词、合法性判定、状态检查（SBA）、目标收集。 */
(function () {
	'use strict';
	const MD = window.MD;

	// ---- 法力费用 ----
	// def.cost 形如 { g: 2, r: 1 }（g=任意，其余为指定色）
	MD.normCost = function (cost) {
		const c = { g: 0, W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
		Object.assign(c, cost || {});
		return c;
	};
	MD.canPay = function (p, cost) {
		const c = MD.normCost(cost);
		for (const col of MD.COLORS) if (p.mana[col] < c[col]) return false;
		const rest = ['W', 'U', 'B', 'R', 'G', 'C'].reduce((s, k) => s + p.mana[k] - c[k], 0);
		return rest >= c.g;
	};
	MD.pay = function (p, cost) {
		const c = MD.normCost(cost);
		for (const col of MD.COLORS) p.mana[col] -= c[col];
		let g = c.g;
		// 通用费用：优先花无色，再花存量最多的色
		const order = ['C'].concat(MD.COLORS.slice().sort((a, b) => p.mana[b] - p.mana[a]));
		for (const col of order) {
			const take = Math.min(g, p.mana[col]);
			p.mana[col] -= take; g -= take;
			if (g === 0) break;
		}
	};
	MD.costText = function (cost) {
		const c = MD.normCost(cost);
		let s = c.g ? String(c.g) : '';
		for (const col of MD.COLORS) s += col.repeat(c[col]);
		return s || '0';
	};

	// ---- 关键词 / 攻防 ----
	MD.hasKw = function (perm, kw) {
		const def = MD.permDef(perm);
		if ((def.keywords || []).includes(kw)) return true;
		return perm.pumps.some(x => (x.kw || []).includes(kw));
	};
	function anthemBonus(st, perm) {
		let p = 0, t = 0;
		const owner = st.players[perm.controller];
		for (const e of owner.battlefield) {
			const d = MD.permDef(e);
			if (d.type === 'enchantment' && d.static) { p += d.static.p || 0; t += d.static.t || 0; }
		}
		return { p, t };
	}
	MD.effPower = function (st, perm) {
		const d = MD.permDef(perm);
		let v = (d.power || 0) + anthemBonus(st, perm).p;
		for (const x of perm.pumps) v += x.p || 0;
		return Math.max(0, v);
	};
	MD.effToughness = function (st, perm) {
		const d = MD.permDef(perm);
		let v = (d.toughness || 0) + anthemBonus(st, perm).t;
		for (const x of perm.pumps) v += x.t || 0;
		return v; // 可为负（衰弱效果），SBA 会处理
	};

	// ---- 合法性 ----
	MD.isCreature = function (perm) { return MD.permDef(perm).type === 'creature'; };
	MD.isLand = function (perm) { return MD.permDef(perm).type === 'land'; };
	MD.isArtifact = function (perm) {
		const d = MD.permDef(perm);
		return d.type === 'artifact' || !!d.artifact;
	};
	MD.canAttack = function (st, perm) {
		return MD.isCreature(perm) && perm.controller === st.active &&
			!perm.tapped && !MD.hasKw(perm, 'defender') &&
			(!perm.sick || MD.hasKw(perm, 'haste'));
	};
	MD.canBlock = function (st, blocker, attacker) {
		if (!MD.isCreature(blocker) || blocker.tapped) return false;
		if (blocker.controller === attacker.controller) return false;
		if (MD.hasKw(attacker, 'flying') &&
			!MD.hasKw(blocker, 'flying') && !MD.hasKw(blocker, 'reach')) return false;
		return true;
	};
	MD.sorcerySpeed = function (st, playerIdx) {
		return st.waitingFor && st.waitingFor.type === 'priority' &&
			st.waitingFor.player === playerIdx && playerIdx === st.active &&
			MD.MAIN_STEPS.includes(MD.step(st)) && st.stack.length === 0;
	};
	MD.canCast = function (st, playerIdx, card) {
		const d = MD.def(card.defId);
		if (d.type === 'land') return false;
		const wf = st.waitingFor;
		if (!wf || wf.type !== 'priority' || wf.player !== playerIdx) return false;
		if (d.type !== 'instant' && !MD.sorcerySpeed(st, playerIdx)) return false;
		return MD.canPay(st.players[playerIdx], d.cost);
	};

	// ---- 目标 ----
	// 返回卡牌需要的目标规格（取第一个带 target 的效果），'none' 表示无需目标
	MD.targetSpec = function (d) {
		for (const eff of (d.effects || [])) if (eff.target) return eff.target;
		return 'none';
	};
	MD.legalTargets = function (st, playerIdx, d) {
		const spec = MD.targetSpec(d);
		const out = { perms: [], players: [], spells: [] };
		if (spec === 'none') return out;
		const all = [];
		for (const p of st.players) all.push(...p.battlefield);
		if (spec === 'any' || spec === 'creature')
			out.perms = all.filter(MD.isCreature).map(x => x.uid);
		if (spec === 'artifact')
			out.perms = all.filter(MD.isArtifact).map(x => x.uid);
		if (spec === 'any' || spec === 'player') out.players = [0, 1];
		if (spec === 'opponent') out.players = [1 - playerIdx];
		if (spec === 'spell') out.spells = st.stack.map(x => x.uid);
		return out;
	};
	MD.targetValid = function (st, playerIdx, d, t) {
		const lt = MD.legalTargets(st, playerIdx, d);
		if (t.kind === 'perm') return lt.perms.includes(t.uid);
		if (t.kind === 'player') return lt.players.includes(t.player);
		if (t.kind === 'spell') return lt.spells.includes(t.uid);
		return false;
	};

	// ---- 状态检查（SBA）：任何玩家获得优先权前执行 ----
	MD.sba = function (st) {
		if (st.over) return;
		let changed = true;
		while (changed) {
			changed = false;
			for (const p of st.players) {
				for (const perm of p.battlefield.slice()) {
					if (!MD.isCreature(perm)) continue;
					const tough = MD.effToughness(st, perm);
					const lethal = perm.damage >= tough || (perm.dtMark && perm.damage > 0);
					if (tough <= 0 || lethal) {
						p.battlefield.splice(p.battlefield.indexOf(perm), 1);
						p.graveyard.push({ uid: perm.uid, defId: perm.defId });
						MD.log(st, MD.permDef(perm).name + ' 被消灭，进入坟墓场。');
						changed = true;
					}
				}
			}
		}
		const dead = st.players.map(p => p.life <= 0);
		if (dead[0] || dead[1]) {
			st.over = dead[0] && dead[1]
				? { winner: 'draw', reason: '双方生命同时归零' }
				: { winner: dead[0] ? 1 : 0, reason: st.players[dead[0] ? 0 : 1].name + ' 生命归零' };
			st.waitingFor = { type: 'gameOver' };
			MD.log(st, '对局结束：' + st.over.reason + '。');
		}
	};

	// 把永久物移回拥有者手牌（回手）
	MD.bouncePerm = function (st, perm) {
		const found = MD.findPerm(st, perm.uid);
		if (!found) return;
		found.owner.battlefield.splice(found.owner.battlefield.indexOf(perm), 1);
		found.owner.hand.push({ uid: perm.uid, defId: perm.defId });
	};
	MD.permToGrave = function (st, perm) {
		const found = MD.findPerm(st, perm.uid);
		if (!found) return;
		found.owner.battlefield.splice(found.owner.battlefield.indexOf(perm), 1);
		found.owner.graveyard.push({ uid: perm.uid, defId: perm.defId });
	};
})();