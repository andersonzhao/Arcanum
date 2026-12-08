/* 简单 AI 对手：只读引擎状态、只通过引擎公开 API 落子，不碰 DOM，也不直接改 st 的字段。
 * 因此它能被 tests.html 单测，联网对战时也能原样搬到服务器端跑（见 docs/networking.md）。
 * 决策方式是启发式打分（不是搜索树）：给每个候选动作算分，取最高分；没有值得做的就让过。 */
(function () {
	'use strict';
	const ARC = window.ARC;
	const AI = {};
	ARC.ai = AI;

	AI.label = '空想傀儡';
	AI.maxSteps = 60; // 一次连续行动的安全上限

	const KW_WORTH = {
		flying: 1.6, deathtouch: 1.6, doubleStrike: 2, firstStrike: 1.2, trample: 1.2,
		lifelink: 1, haste: .6, vigilance: .5, reach: .5, defender: -1.2
	};

	function def(cardOrPerm) { return ARC.def(cardOrPerm.defId); }
	function cmc(d) {
		const c = ARC.normCost(d.cost);
		return c.g + c.W + c.U + c.B + c.R + c.G;
	}
	function foeOf(st, idx) { return st.players[1 - idx]; }
	function foesOnBattlefield(st, idx) {
		return foeOf(st, idx).battlefield.filter(p => ARC.isCreature(p) && p.controller === 1 - idx);
	}
	function threat(st, perm) {
		const d = def(perm);
		if (d.type !== 'creature') return 0;
		return ARC.effPower(st, perm) * 1.4 + Math.max(0, ARC.effToughness(st, perm)) +
			(d.keywords || []).reduce((s, k) => s + (KW_WORTH[k] || 0), 0);
	}

	// ---- 起手 ----
	AI.keepHand = function (st, idx) {
		const p = st.players[idx];
		const lands = p.hand.filter(c => def(c).type === 'land').length;
		const spells = p.hand.length - lands;
		if (p.mulligans >= 3) return true; // 调三次够了，别跟随机较劲
		const minLands = Math.max(1, 2 - Math.max(0, p.mulligans - 1));
		const maxLands = Math.max(2, 6 - p.mulligans);
		return lands >= minLands && lands <= maxLands && spells >= 1;
	};
	// 伦敦调度放回牌库底的牌：多余的地 + 费用最高的咒语
	AI.pickBottom = function (st, idx, n) {
		const p = st.players[idx];
		const lands = p.hand.filter(c => def(c).type === 'land');
		const extraLands = lands.slice(Math.min(lands.length, 4));
		const spells = p.hand.filter(c => def(c).type !== 'land')
			.sort((a, b) => cmc(def(b)) - cmc(def(a)));
		return extraLands.concat(spells).slice(0, n).map(c => c.uid);
	};
	// 清理弃牌：先扔最没用的（非生物、高费用、小身材）
	AI.pickDiscard = function (st, idx, n) {
		const score = card => {
			const d = def(card);
			if (d.type === 'creature') return (d.power || 0) + (d.toughness || 0) + 2 - cmc(d) * .2;
			if (d.type === 'land') return -1;
			return 1.5 - cmc(d) * .3;
		};
		return st.players[idx].hand.slice().sort((a, b) => score(a) - score(b)).slice(0, n).map(c => c.uid);
	};

	// ---- 目标 ----
	// 返回 {ok, target} 或 {ok:false, why}
	AI.pickTarget = function (st, idx, d) {
		const spec = ARC.targetSpec(d);
		if (spec === 'none') return { ok: true, target: null };
		const lt = ARC.legalTargets(st, idx, d);
		const all = lt.perms.map(uid => ARC.findPerm(st, uid)).filter(Boolean).map(f => f.perm);
		const foes = all.filter(p => p.controller !== idx);
		const mine = all.filter(p => p.controller === idx);
		const effects = d.effects || [];
		const onlyPump = effects.length && effects.every(e => e.op === 'pump');
		const killable = foes.filter(p => effects.some(e =>
			e.op === 'destroy' || e.op === 'exile' || e.op === 'bounce' ||
			(e.op === 'damage' && e.amount >= ARC.effToughness(st, p) - p.damage) ||
			(e.op === 'pump' && (e.p || 0) > 0)));

		if (spec === 'spell') {
			const hostile = st.stack.filter(s => s.controller !== idx && lt.spells.includes(s.uid));
			if (!hostile.length) return { ok: false, why: '堆叠里没有对手的咒语' };
			const top = hostile.reduce((a, b) => cmc(def(b)) > cmc(def(a)) ? b : a);
			if (cmc(def(top)) < 2) return { ok: false, why: '对手只施放了小咒语，不值得交反击' };
			return { ok: true, target: { kind: 'spell', uid: top.uid } };
		}
		if (onlyPump) {
			if (!mine.length) return { ok: false, why: '自己没有可强化的目标' };
			const best = mine.reduce((a, b) => threat(st, b) > threat(st, a) ? b : a);
			return { ok: true, target: { kind: 'perm', uid: best.uid } };
		}
		if (killable.length) {
			const best = killable.reduce((a, b) => threat(st, b) > threat(st, a) ? b : a);
			if (threat(st, best) < 3) return { ok: false, why: '目标太不重要，不值得交牌' };
			return { ok: true, target: { kind: 'perm', uid: best.uid } };
		}
		if (foes.length && spec !== 'player' && spec !== 'opponent') {
			const best = foes.reduce((a, b) => threat(st, b) > threat(st, a) ? b : a);
			return { ok: true, target: { kind: 'perm', uid: best.uid } };
		}
		if (lt.players.length) {
			const foe = foeOf(st, idx);
			const dmg = effects.reduce((s, e) => s + (e.op === 'damage' ? e.amount : 0), 0);
			if (dmg && foe.life > dmg) return { ok: false, why: '打脸不致命，伤害留着解场更划算' };
			return { ok: true, target: { kind: 'player', player: 1 - idx } };
		}
		return { ok: false, why: '没有合法目标' };
	};

	// ---- 出牌 ----
	function cardScore(st, idx, card) {
		const d = def(card);
		if (d.type === 'land') return 0;
		const p = st.players[idx];
		const foe = foeOf(st, idx);
		const foes = foesOnBattlefield(st, idx).filter(x => x.controller === 1 - idx);
		const mineN = p.battlefield.filter(x => ARC.isCreature(x)).length;
		let v = 1 + cmc(d) * .5; // 有得打总比空过好
		if (d.type === 'creature') {
			v += (d.power || 0) * 1.3 + Math.max(0, d.toughness || 0);
			for (const k of (d.keywords || [])) v += KW_WORTH[k] || 0;
			if (d.etbEffects) v += d.etbEffects.length;
		}
		if (d.static) v += (d.static.p || 0) + (d.static.t || 0) + 1;
		for (const eff of (d.effects || [])) {
			if (eff.op === 'destroy' || eff.op === 'exile') v += foes.length ? 3 + Math.max(...foes.map(x => threat(st, x))) : -4;
			if (eff.op === 'bounce') v += foes.some(x => threat(st, x) >= 4) ? 3 : -2;
			if (eff.op === 'tap') v += foes.some(x => ARC.effPower(st, x) >= 3) ? 2 : -2;
			if (eff.op === 'damage') {
				if (foe.life <= eff.amount) v += 40;
				else v += foes.some(x => eff.amount >= ARC.effToughness(st, x)) ? 3 : -1;
			}
			if (eff.op === 'damageAll') {
				const dies = foes.filter(x => eff.amount >= ARC.effToughness(st, x)).length;
				const mineDie = p.battlefield.filter(x => ARC.isCreature(x)).filter(x => eff.amount >= ARC.effToughness(st, x)).length;
				v += dies * 2.4 - mineDie * 2.2;
			}
			if (eff.op === 'counter') v += st.stack.some(s => s.controller !== idx) ? 4 : -4;
			if (eff.op === 'draw') v += eff.amount * (p.hand.length <= 2 ? 2.6 : 1.3);
			if (eff.op === 'gainLife') v += p.life <= 10 ? eff.amount * .8 : eff.amount * .2;
			if (eff.op === 'pump') v += (st.attackers.length || foes.length) && mineN ? 1.6 : -1;
		}
		return v;
	}

	// 时机是否合法（不看法力）：ARC.canCast 连法力一起判，AI 需要"凑得出来就算能打"
	function timingOk(st, idx, d) {
		const wf = st.waitingFor;
		if (d.type === 'land') return false;
		if (!wf || wf.type !== 'priority' || wf.player !== idx) return false;
		return d.type === 'instant' ? true : ARC.sorcerySpeed(st, idx);
	}
	// 把未横置的产费来源算进来判断"凑得出来吗"
	function projectedPool(st, idx) {
		const p = st.players[idx];
		const avail = Object.assign({}, p.mana);
		for (const x of p.battlefield) {
			const tm = ARC.permDef(x).tapMana;
			if (!tm || x.tapped) continue;
			for (const col in tm) avail[col] = (avail[col] || 0) + tm[col];
		}
		return avail;
	}
	function affordable(st, idx, d) {
		const c = ARC.normCost(d.cost);
		const avail = projectedPool(st, idx);
		for (const col of ARC.COLORS) if ((avail[col] || 0) < c[col]) return false;
		const rest = ['W', 'U', 'B', 'R', 'G', 'C'].reduce((s, k) => s + (avail[k] || 0) - c[k], 0);
		return rest >= c.g;
	}
	function canPlayNow(st, idx, card) {
		const d = def(card);
		return timingOk(st, idx, d) && affordable(st, idx, d);
	}

	// 为一张牌凑法力：用引擎的 tapForMana，凑不出来就 undoTap 原样退回
	function tapToPay(st, idx, d) {
		const p = st.players[idx];
		const mark = st.manaTaps.length;
		const wanted = ARC.normCost(d.cost);
		const sources = () => p.battlefield.filter(x => !x.tapped && ARC.permDef(x).tapMana);
		for (const col of ARC.COLORS) {
			let guard = 0;
			while (p.mana[col] < wanted[col] && guard++ < 20) {
				const cand = sources()
					.filter(x => ARC.permDef(x).tapMana[col] > 0)
					.sort((a, b) => ARC.permDef(b).tapMana[col] - ARC.permDef(a).tapMana[col])[0];
				if (!cand || !ARC.tapForMana(st, idx, cand.uid).ok) break;
			}
		}
		let guard = 0;
		while (!ARC.canPay(p, wanted) && guard++ < 30) {
			const cand = sources()[0];
			if (!cand || !ARC.tapForMana(st, idx, cand.uid).ok) break;
		}
		if (ARC.canPay(p, wanted)) return true;
		while (st.manaTaps.length > mark) {
			if (!ARC.undoTap(st, idx, st.manaTaps[st.manaTaps.length - 1].uid).ok) break;
		}
		return false;
	}

	// 挑一张最缺颜色的地来下
	function pickLand(st, idx, hand) {
		const p = st.players[idx];
		const need = {};
		for (const c of p.hand) {
			const d = def(c);
			if (d.type === 'land') continue;
			const cc = ARC.normCost(d.cost);
			for (const col of ARC.COLORS) need[col] = (need[col] || 0) + cc[col];
		}
		const supplied = {};
		for (const x of p.battlefield) {
			const tm = ARC.permDef(x).tapMana;
			if (!tm) continue;
			for (const col in tm) supplied[col] = (supplied[col] || 0) + tm[col];
		}
		const value = card => {
			const tm = ARC.permDef(card).tapMana || {};
			let v = 0;
			for (const col in tm) v += Math.max(0, (need[col] || 0) - (supplied[col] || 0)) * tm[col];
			return v;
		};
		return hand.slice().sort((a, b) => value(b) - value(a))[0];
	}

	function castNow(st, idx, card, d) {
		if (!ARC.startCast(st, idx, card.uid).ok) return null;
		if (ARC.targetSpec(d) === 'none') return '施放：' + d.name;
		const t = AI.pickTarget(st, idx, d);
		if (!t.ok || !t.target) { ARC.cancelCast(st); return null; }
		if (!ARC.chooseTarget(st, t.target).ok) { ARC.cancelCast(st); return null; }
		return '施放：' + d.name;
	}

	function actPriority(st, idx) {
		const p = st.players[idx];
		const step = ARC.step(st);
		const main = ARC.MAIN_STEPS.includes(step) && st.stack.length === 0;
		const hostile = st.stack.filter(s => s.controller !== idx);

		// 1) 对手的咒语在堆叠上：该反击就反击（先做这件事，法力要留给它）
		if (hostile.length) {
			const top = hostile.reduce((a, b) => cmc(def(b)) > cmc(def(a)) ? b : a);
			const counters = p.hand.filter(c => canPlayNow(st, idx, c) &&
				(def(c).effects || []).some(e => e.op === 'counter'));
			for (const card of counters) {
				const d = def(card);
				if (!tapToPay(st, idx, d)) continue;
				const r = castNow(st, idx, card, d);
				if (r) return r + '（反击 ' + def(top).name + '）';
			}
		}

		// 2) 该下地就下地
		if (main && !p.landPlayed) {
			const lands = p.hand.filter(c => def(c).type === 'land');
			if (lands.length) {
				const best = pickLand(st, idx, lands);
				if (ARC.playLand(st, idx, best.uid).ok) return '下地：' + def(best).name;
			}
		}

		// 3) 出牌：按分数从高到低试
		const candidates = p.hand
			.filter(c => canPlayNow(st, idx, c))
			.map(c => ({ c, d: def(c), s: cardScore(st, idx, c) }))
			.filter(x => x.s > 0)
			.sort((a, b) => b.s - a.s);
		for (const x of candidates) {
			if (!tapToPay(st, idx, x.d)) continue;
			const r = castNow(st, idx, x.c, x.d);
			if (r) return r;
		}

		// 4) 没事做就交优先权
		return ARC.passPriority(st, idx).ok ? '让过' : null;
	}

	// ---- 战斗 ----
	function wouldBeGoodTrade(st, idx, perm) {
		const foes = foesOnBattlefield(st, idx).filter(x => !ARC.hasKw(x, 'defender'));
		if (!foes.length) return true;
		const blockers = foes.filter(b => ARC.canBlock(st, b, perm));
		if (!blockers.length) return true;
		const myT = ARC.effToughness(st, perm) - perm.damage;
		const worst = Math.max(...blockers.map(b => ARC.effPower(st, b)));
		const kills = blockers.some(b => ARC.hasKw(perm, 'deathtouch') || ARC.effPower(st, perm) >= ARC.effToughness(st, b));
		if (worst >= myT && !kills) return false; // 白送
		// 对面有先攻阻挡者时它先出手：我没有先攻/连击又杀不掉它，这一刀必吃，别上
		const iFirst = ARC.hasKw(perm, 'firstStrike') || ARC.hasKw(perm, 'doubleStrike');
		const eatenFirst = !iFirst && blockers.some(b =>
			(ARC.hasKw(b, 'firstStrike') || ARC.hasKw(b, 'doubleStrike')) &&
			ARC.effPower(st, b) >= myT &&
			!(ARC.hasKw(perm, 'deathtouch') || ARC.effPower(st, perm) >= ARC.effToughness(st, b)));
		if (eatenFirst) return false;
		return true;
	}
	function actAttackers(st, idx) {
		const legal = ARC.legalAttackers(st);
		const foe = foeOf(st, idx);
		const myPower = legal.reduce((s, p) => s + ARC.effPower(st, p), 0);
		const lethal = myPower >= foe.life;
		const incoming = legal.reduce((s, p) => s + (ARC.hasKw(p, 'defender') ? 0 : ARC.effPower(st, p)), 0);
		const desperate = st.players[idx].life <= incoming; // 不挡就要死，逼它交换
		let chosen = 0;
		for (const perm of legal) {
			if (ARC.effPower(st, perm) <= 0) continue;
			if (!lethal && !desperate && !wouldBeGoodTrade(st, idx, perm)) continue;
			if (ARC.toggleAttacker(st, perm.uid).ok) chosen++;
		}
		ARC.confirmAttackers(st);
		return chosen ? '宣告 ' + chosen + ' 个攻击者' : '不攻击';
	}
	function actBlockers(st, idx) {
		const me = st.players[idx];
		const attackers = st.attackers.map(uid => ARC.findPerm(st, uid)).filter(Boolean).map(f => f.perm)
			.sort((a, b) => ARC.effPower(st, b) - ARC.effPower(st, a));
		const incoming = attackers.reduce((s, a) => s + ARC.effPower(st, a), 0);
		const mustSaveLife = me.life <= incoming;
		const blocked = uid => Object.keys(st.blocks).some(k => st.blocks[k].includes(uid));
		let n = 0;
		for (const atk of attackers) {
			const cand = me.battlefield
				.filter(b => !blocked(b.uid) && ARC.canBlock(st, b, atk))
				.sort((a, b) => ARC.effPower(st, b) - ARC.effPower(st, a));
			if (!cand.length) continue;
			const blocker = cand[0];
			const kills = ARC.hasKw(blocker, 'deathtouch') || ARC.effPower(st, blocker) >= ARC.effToughness(st, atk);
			const survives = ARC.effToughness(st, blocker) - blocker.damage > ARC.effPower(st, atk);
			const bigThreat = threat(st, atk) >= 6;
			// 换得动、挡得住、或者不挡就要死，才挡；否则留着力气打回去
			if (!(kills || survives || mustSaveLife || bigThreat)) continue;
			if (ARC.assignBlock(st, blocker.uid, atk.uid).ok) n++;
		}
		ARC.confirmBlockers(st);
		return n ? '用 ' + n + ' 个生物阻挡' : '不阻挡';
	}

	// ---- 对外：走一步 ----
	// 返回人类可读的动作描述（写日志用），null 表示"该轮到别人/演出/结束了"
	AI.step = function (st) {
		if (st.over) return null;
		const wf = st.waitingFor;
		const idx = wf.player;
		if (idx == null) return null;
		switch (wf.type) {
		case 'mulligan': {
			const keep = AI.keepHand(st, idx);
			ARC.mulliganDecision(st, keep);
			return keep ? '保留起手' : '重洗调度（' + st.players[idx].mulligans + ' 次）';
		}
		case 'bottom': {
			const uids = AI.pickBottom(st, idx, wf.count);
			for (const uid of uids) ARC.toggleBottom(st, uid);
			ARC.confirmBottom(st);
			return '把 ' + uids.length + ' 张牌放到牌库底';
		}
		case 'discard': {
			const uids = AI.pickDiscard(st, idx, wf.count);
			for (const uid of uids) ARC.toggleDiscard(st, uid);
			ARC.confirmDiscard(st);
			return '弃 ' + uids.length + ' 张牌';
		}
		case 'attackers': return actAttackers(st, idx);
		case 'blockers': return actBlockers(st, idx);
		case 'target': {
			const pc = st.pendingCast;
			const card = st.players[pc.player].hand.find(c => c.uid === pc.cardUid);
			const d = ARC.def(card.defId);
			const t = AI.pickTarget(st, pc.player, d);
			if (t.ok && t.target) { ARC.chooseTarget(st, t.target); return '选定目标'; }
			ARC.cancelCast(st);
			return '取消施放（' + (t.why || '没有合适目标') + '）';
		}
		case 'priority': return actPriority(st, idx);
		default: return null; // gameOver / combatFx 由 UI 处理
		}
	};
	AI.isWaitingFor = function (st, idx) {
		const wf = st.waitingFor;
		return !st.over && wf && wf.type !== 'gameOver' && wf.type !== 'combatFx' && wf.player === idx;
	};
	// 局面指纹：只用来发现"这一步什么都没改变"的死循环
	function fingerprint(st) {
		return [st.turnNumber, st.stepIndex, st.waitingFor.type, st.waitingFor.player, st.stack.length,
		st.players.map(p => p.hand.length + ':' + p.battlefield.length + ':' + p.library.length + ':' + p.life + ':' + ARC.totalMana(p)).join('|')
		].join('/');
	}
	// 一口气把该 AI 走的步骤走完（自对弈与服务器端用；UI 按节奏自己调 step）
	AI.run = function (st, idx) {
		const log = [];
		let last = '';
		for (let i = 0; i < AI.maxSteps; i++) {
			if (st.over) break;
			if (idx != null && !AI.isWaitingFor(st, idx)) break;
			if (st.waitingFor.type === 'gameOver' || st.waitingFor.type === 'combatFx') break;
			const what = AI.step(st);
			if (!what) break;
			const fp = fingerprint(st);
			log.push(what);
			if (fp === last) break; // 没有任何推进，交给上层处理，别空转
			last = fp;
		}
		return log;
	};
})();
