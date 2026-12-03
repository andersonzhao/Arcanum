/* 规则层：费用、攻防计算、关键词、合法性判定、状态检查（SBA）、目标收集。 */
(function () {
	'use strict';
	const ARC = window.ARC;

	// ---- 法力费用 ----
	// def.cost 形如 { g: 2, r: 1 }（g=任意，其余为指定色）
	ARC.normCost = function (cost) {
		const c = { g: 0, W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
		Object.assign(c, cost || {});
		return c;
	};
	ARC.canPay = function (p, cost) {
		const c = ARC.normCost(cost);
		for (const col of ARC.COLORS) if (p.mana[col] < c[col]) return false;
		const rest = ['W', 'U', 'B', 'R', 'G', 'C'].reduce((s, k) => s + p.mana[k] - c[k], 0);
		return rest >= c.g;
	};
	ARC.pay = function (p, cost) {
		const c = ARC.normCost(cost);
		for (const col of ARC.COLORS) p.mana[col] -= c[col];
		let g = c.g;
		// 通用费用：优先花无色，再花存量最多的色
		const order = ['C'].concat(ARC.COLORS.slice().sort((a, b) => p.mana[b] - p.mana[a]));
		for (const col of order) {
			const take = Math.min(g, p.mana[col]);
			p.mana[col] -= take; g -= take;
			if (g === 0) break;
		}
	};
	ARC.costText = function (cost) {
		const c = ARC.normCost(cost);
		let s = c.g ? String(c.g) : '';
		for (const col of ARC.COLORS) s += col.repeat(c[col]);
		return s || '0';
	};

	// ---- 关键词 / 攻防 ----
	ARC.hasKw = function (perm, kw) {
		const def = ARC.permDef(perm);
		if ((def.keywords || []).includes(kw)) return true;
		return perm.pumps.some(x => (x.kw || []).includes(kw));
	};
	function anthemBonus(st, perm) {
		let p = 0, t = 0;
		const owner = st.players[perm.controller];
		for (const e of owner.battlefield) {
			const d = ARC.permDef(e);
			if (d.type === 'enchantment' && d.static) { p += d.static.p || 0; t += d.static.t || 0; }
		}
		return { p, t };
	}
	ARC.effPower = function (st, perm) {
		const d = ARC.permDef(perm);
		let v = (d.power || 0) + anthemBonus(st, perm).p;
		for (const x of perm.pumps) v += x.p || 0;
		return Math.max(0, v);
	};
	ARC.effToughness = function (st, perm) {
		const d = ARC.permDef(perm);
		let v = (d.toughness || 0) + anthemBonus(st, perm).t;
		for (const x of perm.pumps) v += x.t || 0;
		return v; // 可为负（衰弱效果），SBA 会处理
	};

	// ---- 合法性 ----
	ARC.isCreature = function (perm) { return ARC.permDef(perm).type === 'creature'; };
	ARC.isLand = function (perm) { return ARC.permDef(perm).type === 'land'; };
	ARC.isArtifact = function (perm) {
		const d = ARC.permDef(perm);
		return d.type === 'artifact' || !!d.artifact;
	};
	ARC.canAttack = function (st, perm) {
		return ARC.isCreature(perm) && perm.controller === st.active &&
			!perm.tapped && !ARC.hasKw(perm, 'defender') &&
			(!perm.sick || ARC.hasKw(perm, 'haste'));
	};
	ARC.canBlock = function (st, blocker, attacker) {
		if (!ARC.isCreature(blocker) || blocker.tapped) return false;
		if (blocker.controller === attacker.controller) return false;
		if (ARC.hasKw(attacker, 'flying') &&
			!ARC.hasKw(blocker, 'flying') && !ARC.hasKw(blocker, 'reach')) return false;
		return true;
	};
	ARC.sorcerySpeed = function (st, playerIdx) {
		return st.waitingFor && st.waitingFor.type === 'priority' &&
			st.waitingFor.player === playerIdx && playerIdx === st.active &&
			ARC.MAIN_STEPS.includes(ARC.step(st)) && st.stack.length === 0;
	};
	ARC.canCast = function (st, playerIdx, card) {
		const d = ARC.def(card.defId);
		if (d.type === 'land') return false;
		const wf = st.waitingFor;
		if (!wf || wf.type !== 'priority' || wf.player !== playerIdx) return false;
		if (d.type !== 'instant' && !ARC.sorcerySpeed(st, playerIdx)) return false;
		return ARC.canPay(st.players[playerIdx], d.cost);
	};

	// ---- 目标 ----
	// 返回卡牌需要的目标规格（取第一个带 target 的效果），'none' 表示无需目标
	ARC.targetSpec = function (d) {
		for (const eff of (d.effects || [])) if (eff.target) return eff.target;
		return 'none';
	};
	ARC.legalTargets = function (st, playerIdx, d) {
		const spec = ARC.targetSpec(d);
		const out = { perms: [], players: [], spells: [] };
		if (spec === 'none') return out;
		const all = [];
		for (const p of st.players) all.push(...p.battlefield);
		if (spec === 'any' || spec === 'creature')
			out.perms = all.filter(ARC.isCreature).map(x => x.uid);
		if (spec === 'artifact')
			out.perms = all.filter(ARC.isArtifact).map(x => x.uid);
		if (spec === 'any' || spec === 'player') out.players = [0, 1];
		if (spec === 'opponent') out.players = [1 - playerIdx];
		if (spec === 'spell') out.spells = st.stack.map(x => x.uid);
		return out;
	};
	ARC.targetValid = function (st, playerIdx, d, t) {
		const lt = ARC.legalTargets(st, playerIdx, d);
		if (t.kind === 'perm') return lt.perms.includes(t.uid);
		if (t.kind === 'player') return lt.players.includes(t.player);
		if (t.kind === 'spell') return lt.spells.includes(t.uid);
		return false;
	};

	// ---- 状态检查（SBA）：任何玩家获得优先权前执行 ----
	ARC.sba = function (st) {
		if (st.over) return;
		let changed = true;
		while (changed) {
			changed = false;
			for (const p of st.players) {
				for (const perm of p.battlefield.slice()) {
					if (!ARC.isCreature(perm)) continue;
					const tough = ARC.effToughness(st, perm);
					const lethal = perm.damage >= tough || (perm.dtMark && perm.damage > 0);
					if (tough <= 0 || lethal) {
						p.battlefield.splice(p.battlefield.indexOf(perm), 1);
						p.graveyard.push({ uid: perm.uid, defId: perm.defId });
						ARC.log(st, ARC.permDef(perm).name + ' 被消灭，进入坟墓场。');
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
			ARC.log(st, '对局结束：' + st.over.reason + '。');
		}
	};

	// 把永久物移回拥有者手牌（回手）
	ARC.bouncePerm = function (st, perm) {
		const found = ARC.findPerm(st, perm.uid);
		if (!found) return;
		found.owner.battlefield.splice(found.owner.battlefield.indexOf(perm), 1);
		found.owner.hand.push({ uid: perm.uid, defId: perm.defId });
	};
	ARC.permToGrave = function (st, perm) {
		const found = ARC.findPerm(st, perm.uid);
		if (!found) return;
		found.owner.battlefield.splice(found.owner.battlefield.indexOf(perm), 1);
		found.owner.graveyard.push({ uid: perm.uid, defId: perm.defId });
	};
})();