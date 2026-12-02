/* 回合层：步骤状态机、优先权、法力异能、下地、战斗宣告与伤害、清理、调度。 */
(function () {
	'use strict';
	const MD = window.MD;

	// ---- 步骤推进 ----
	MD.beginStep = function (st) {
		if (st.over) return;
		const step = MD.step(st);
		const act = st.players[st.active];
		for (const p of st.players) MD.emptyMana(p); // 法力池每步骤清空
		st.manaTaps = []; // 本步骤的产费记录随之作废（撤销仅限当前步骤）
		switch (step) {
		case 'untap':
			for (const perm of act.battlefield) { perm.tapped = false; perm.sick = false; }
			act.landPlayed = false;
			MD.log(st, '—— 第 ' + st.turnNumber + ' 回合：' + act.name + '（重置）——');
			return MD.advance(st);
		case 'draw':
			if (!(st.turnNumber === 1 && st.active === st.first)) {
				MD.drawCards(st, act, 1);
				if (st.over) return;
			} else MD.log(st, act.name + ' 为先手，第一回合跳过抽牌。');
			break;
		case 'attackers':
			st.attackers = []; st.blocks = {};
			st.waitingFor = { type: 'attackers', player: st.active };
			return;
		case 'blockers':
			if (st.attackers.length === 0) {
				MD.log(st, '没有攻击者，跳过阻挡与战斗伤害。');
				st.stepIndex = MD.STEPS.indexOf('combat_end');
				return MD.beginStep(st);
			}
			st.blocks = {};
			st.waitingFor = { type: 'blockers', player: 1 - st.active };
			return;
		case 'damage': {
			// 先算「分配计划」不改状态；演出模式下交给 UI 播对撞，再 resolveCombatFx 落地
			const plan = MD.planCombatDamage(st);
			if (st.fxMode && plan.hits.length) {
				st.combatFx = plan;
				st.waitingFor = { type: 'combatFx', player: st.active };
				return;
			}
			MD.applyCombatPlan(st, plan);
			MD.sba(st);
			if (st.over) return;
			return MD.advance(st);
		}
		case 'cleanup': {
			for (const p of st.players) for (const perm of p.battlefield) {
				perm.damage = 0; perm.dtMark = false; perm.pumps = [];
			}
			for (const p of st.players) MD.emptyMana(p);
			if (act.hand.length > 7) {
				st.waitingFor = { type: 'discard', player: st.active, count: act.hand.length - 7, selected: [] };
				MD.log(st, act.name + ' 手牌超过 7 张，需弃 ' + (act.hand.length - 7) + ' 张。');
				return;
			}
			return MD.nextTurn(st);
		}
		}
		st.priority = st.active;
		st.passed = [false, false];
		st.waitingFor = { type: 'priority', player: st.active };
	};

	MD.advance = function (st) {
		st.stepIndex++;
		if (st.stepIndex >= MD.STEPS.length) return MD.nextTurn(st);
		MD.beginStep(st);
	};

	MD.nextTurn = function (st) {
		st.turnNumber++;
		st.active = 1 - st.active;
		st.stepIndex = 0;
		MD.beginStep(st);
	};

	// ---- 优先权 ----
	MD.passPriority = function (st, playerIdx) {
		const wf = st.waitingFor;
		if (!wf || wf.type !== 'priority' || wf.player !== playerIdx)
			return { ok: false, error: '现在没有你的优先权' };
		st.passed[playerIdx] = true;
		if (st.passed[0] && st.passed[1]) {
			if (st.stack.length > 0) MD.resolveTop(st);
			else MD.advance(st);
		} else {
			st.priority = 1 - playerIdx;
			st.waitingFor = { type: 'priority', player: st.priority };
		}
		return { ok: true };
	};

	// ---- 法力异能（不用堆叠，不能被响应）----
	MD.tapForMana = function (st, playerIdx, permUid) {
		const wf = st.waitingFor;
		const allowed = wf && ['priority', 'attackers', 'blockers', 'target'].includes(wf.type) && wf.player === playerIdx;
		if (!allowed) return { ok: false, error: '现在不能产法力' };
		const f = MD.findPerm(st, permUid);
		if (!f || f.perm.controller !== playerIdx) return { ok: false, error: '不是你的永久物' };
		const d = MD.permDef(f.perm);
		if (!d.tapMana || f.perm.tapped) return { ok: false, error: '该永久物不能产法力或已横置' };
		f.perm.tapped = true;
		for (const c in d.tapMana) st.players[playerIdx].mana[c] += d.tapMana[c];
		st.manaTaps.push({ uid: permUid, player: playerIdx, gain: Object.assign({}, d.tapMana) });
		MD.log(st, st.players[playerIdx].name + ' 横置 ' + d.name + ' 产法力。');
		return { ok: true };
	};

	// 撤销本步骤内的产费横置：再点一次已横置的地/产费永久物。
	// 仅当产费记录存在且所产法力尚未被花掉时允许。
	MD.undoTap = function (st, playerIdx, permUid) {
		const wf = st.waitingFor;
		const allowed = wf && ['priority', 'attackers', 'blockers', 'target'].includes(wf.type) && wf.player === playerIdx;
		if (!allowed) return { ok: false, error: '现在不能撤销产费' };
		const ri = st.manaTaps.findIndex(r => r.uid === permUid && r.player === playerIdx);
		if (ri < 0) return { ok: false, error: '它不是本步骤产费横置的，无法撤销' };
		const f = MD.findPerm(st, permUid);
		if (!f) return { ok: false, error: '永久物已离场' };
		const rec = st.manaTaps[ri];
		const pool = st.players[playerIdx].mana;
		for (const c in rec.gain)
			if (pool[c] < rec.gain[c]) return { ok: false, error: '所产法力已被使用，无法撤销横置' };
		for (const c in rec.gain) pool[c] -= rec.gain[c];
		f.perm.tapped = false;
		st.manaTaps.splice(ri, 1);
		MD.log(st, st.players[playerIdx].name + ' 撤销横置 ' + MD.permDef(f.perm).name + '，退回法力。');
		return { ok: true };
	};

	// ---- 下地（每回合一张，行动阶段、堆叠为空）----
	MD.playLand = function (st, playerIdx, cardUid) {
		const p = st.players[playerIdx];
		const i = p.hand.findIndex(c => c.uid === cardUid);
		if (i < 0) return { ok: false, error: '手牌中没有这张牌' };
		const d = MD.def(p.hand[i].defId);
		if (d.type !== 'land') return { ok: false, error: '这不是地' };
		if (!MD.sorcerySpeed(st, playerIdx)) return { ok: false, error: '只能在自己的行动阶段且堆叠为空时下地' };
		if (p.landPlayed) return { ok: false, error: '本回合已经下过地了' };
		const card = p.hand.splice(i, 1)[0];
		p.battlefield.push(MD.makePerm(card, playerIdx));
		p.landPlayed = true;
		MD.log(st, p.name + ' 下地：' + d.name + '。');
		return { ok: true };
	};

	// ---- 战斗宣告 ----
	MD.toggleAttacker = function (st, permUid) {
		if (st.waitingFor.type !== 'attackers') return { ok: false };
		const f = MD.findPerm(st, permUid);
		if (!f) return { ok: false };
		const i = st.attackers.indexOf(permUid);
		if (i >= 0) { st.attackers.splice(i, 1); return { ok: true }; }
		if (!MD.canAttack(st, f.perm)) return { ok: false, error: '该生物不能攻击（横置/召唤失调/守军）' };
		st.attackers.push(permUid);
		return { ok: true };
	};

	MD.confirmAttackers = function (st) {
		if (st.waitingFor.type !== 'attackers') return { ok: false };
		for (const uid of st.attackers) {
			const f = MD.findPerm(st, uid);
			if (f && !MD.hasKw(f.perm, 'vigilance')) f.perm.tapped = true;
		}
		if (st.attackers.length)
			MD.log(st, st.players[st.active].name + ' 宣告 ' + st.attackers.length + ' 个攻击者。');
		else MD.log(st, st.players[st.active].name + ' 不攻击。');
		st.priority = st.active;
		st.passed = [false, false];
		st.waitingFor = { type: 'priority', player: st.active };
		return { ok: true };
	};

	// 阻挡：点选阻挡者再点攻击者；同一阻挡者只能挡一个，攻击者可被合挡
	MD.assignBlock = function (st, blockerUid, attackerUid) {
		if (st.waitingFor.type !== 'blockers') return { ok: false };
		// 再点一次已分配的阻挡 = 取消（先于攻击者校验）
		for (const a in st.blocks) {
			const i = st.blocks[a].indexOf(blockerUid);
			if (i >= 0) {
				st.blocks[a].splice(i, 1);
				return { ok: true };
			}
		}
		const fb = MD.findPerm(st, blockerUid), fa = MD.findPerm(st, attackerUid);
		if (!fb || !fa || !st.attackers.includes(attackerUid)) return { ok: false, error: '非法阻挡' };
		if (!MD.canBlock(st, fb.perm, fa.perm)) return { ok: false, error: '该生物不能阻挡此攻击者（飞行/横置）' };
		(st.blocks[attackerUid] = st.blocks[attackerUid] || []).push(blockerUid);
		return { ok: true };
	};

	MD.confirmBlockers = function (st) {
		if (st.waitingFor.type !== 'blockers') return { ok: false };
		const n = Object.values(st.blocks).reduce((s, a) => s + a.length, 0);
		MD.log(st, st.players[1 - st.active].name + ' 宣告 ' + n + ' 个阻挡。');
		st.priority = st.active;
		st.passed = [false, false];
		st.waitingFor = { type: 'priority', player: st.active };
		return { ok: true };
	};

	// ---- 战斗伤害 ----
	// 分两段：planCombatDamage 只算「分配计划」不改状态（供 UI 先播对撞演出），
	// applyCombatPlan 一次性标记全部伤害（simultaneous），随后由调用方执行 SBA。
	MD.planCombatDamage = function (st) {
		const defIdx = 1 - st.active;
		const plan = { defIdx, hits: [], life: [0, 0], lifegain: [0, 0] };
		for (const aUid of st.attackers) {
			const fa = MD.findPerm(st, aUid);
			if (!fa) continue; // 攻击者已离场
			const atk = fa.perm, ad = MD.permDef(atk);
			const power = MD.effPower(st, atk);
			if (power <= 0) continue;
			const blockers = (st.blocks[aUid] || []).map(u => {
				const f = MD.findPerm(st, u); return f ? f.perm : null;
			}).filter(Boolean);
			let dealt = 0;
			if (blockers.length === 0) {
				plan.life[defIdx] -= power; dealt = power;
				plan.hits.push({ kind: 'face', src: aUid, srcName: ad.name, player: defIdx, amount: power, controller: atk.controller });
			} else {
				let remaining = power;
				const trample = MD.hasKw(atk, 'trample');
				blockers.forEach((blk, i) => {
					const need = MD.hasKw(atk, 'deathtouch') ? 1
						: Math.max(1, MD.effToughness(st, blk) - blk.damage);
					const last = i === blockers.length - 1;
					const assign = trample ? Math.min(remaining, need)
						: (last ? remaining : Math.min(remaining, need));
					dealt += assign; remaining -= assign;
					plan.hits.push({
						kind: 'clash', src: aUid, srcName: ad.name, target: blk.uid, targetName: MD.permDef(blk).name,
						amount: assign, dt: MD.hasKw(atk, 'deathtouch') && assign > 0,
						controller: atk.controller, targetController: blk.controller
					});
				});
				if (trample && remaining > 0) {
					plan.life[defIdx] -= remaining; dealt += remaining;
					plan.hits.push({ kind: 'trample', src: aUid, srcName: ad.name, player: defIdx, amount: remaining, controller: atk.controller });
				}
				// 阻挡者同时反击
				for (const blk of blockers) {
					const bp = MD.effPower(st, blk);
					if (bp > 0) plan.hits.push({
						kind: 'riposte', src: blk.uid, srcName: MD.permDef(blk).name, target: aUid, targetName: ad.name,
						amount: bp, dt: MD.hasKw(blk, 'deathtouch'),
						controller: blk.controller, targetController: atk.controller
					});
				}
			}
			if (MD.hasKw(atk, 'lifelink')) plan.lifegain[atk.controller] += dealt;
			for (const blk of blockers)
				if (MD.hasKw(blk, 'lifelink')) plan.lifegain[blk.controller] += MD.effPower(st, blk);
		}
		return plan;
	};

	MD.applyCombatPlan = function (st, plan) {
		for (const h of plan.hits) {
			if (h.kind === 'face' || h.kind === 'trample') {
				st.players[h.player].life -= h.amount;
				MD.log(st, h.kind === 'face'
					? h.srcName + ' 未被阻挡，对 ' + st.players[h.player].name + ' 造成 ' + h.amount + ' 点伤害。'
					: h.srcName + ' 践踏溢出 ' + h.amount + ' 点伤害给 ' + st.players[h.player].name + '。');
			} else {
				const f = MD.findPerm(st, h.target);
				if (!f) continue; // 目标已离场
				f.perm.damage += h.amount;
				if (h.dt) f.perm.dtMark = true;
				MD.log(st, h.kind === 'clash'
					? h.srcName + ' 对 ' + h.targetName + ' 分配 ' + h.amount + ' 点伤害。'
					: h.srcName + ' 对 ' + h.targetName + ' 造成 ' + h.amount + ' 点伤害。');
			}
		}
		for (let i = 0; i < 2; i++) if (plan.lifegain[i] > 0) {
			st.players[i].life += plan.lifegain[i];
			MD.log(st, st.players[i].name + ' 系命回复 ' + plan.lifegain[i] + ' 点生命。');
		}
	};

	MD.combatDamage = function (st) {
		MD.applyCombatPlan(st, MD.planCombatDamage(st));
	};

	// 演出模式（UI 开启）：伤害步骤先停在 combatFx，播完对撞动画再落地伤害
	MD.resolveCombatFx = function (st) {
		if (!st.combatFx || st.waitingFor.type !== 'combatFx') return { ok: false, error: '当前没有待结算的战斗伤害' };
		const plan = st.combatFx;
		st.combatFx = null;
		MD.applyCombatPlan(st, plan);
		MD.sba(st);
		if (!st.over) MD.advance(st);
		return { ok: true };
	};

	// ---- 宣告辅助 ----
	MD.legalAttackers = function (st) {
		return st.players[st.active].battlefield.filter(p => MD.canAttack(st, p));
	};
	// 全部攻击；已全选时再点则清空
	MD.attackAll = function (st) {
		if (st.waitingFor.type !== 'attackers') return { ok: false, error: '现在不是宣告攻击者步骤' };
		const legal = MD.legalAttackers(st);
		if (!legal.length) return { ok: false, error: '没有可攻击的生物' };
		const all = legal.every(p => st.attackers.includes(p.uid));
		st.attackers = all ? [] : legal.map(p => p.uid);
		return { ok: true, selected: st.attackers.length };
	};
	MD.anyLegalBlock = function (st) {
		const def = st.players[1 - st.active];
		for (const b of def.battlefield)
			for (const aUid of st.attackers) {
				const fa = MD.findPerm(st, aUid);
				if (fa && MD.canBlock(st, b, fa.perm)) return true;
			}
		return false;
	};

	// ---- 清理弃牌 ----
	// 两段式：先点选（可再点取消），选满后确认弃牌。
	MD.toggleDiscard = function (st, cardUid) {
		const wf = st.waitingFor;
		if (!wf || wf.type !== 'discard') return { ok: false };
		const i = wf.selected.indexOf(cardUid);
		if (i >= 0) wf.selected.splice(i, 1);
		else if (wf.selected.length < wf.count) wf.selected.push(cardUid);
		else return { ok: false, error: '已选满 ' + wf.count + ' 张，先取消一张再换' };
		return { ok: true };
	};

	MD.confirmDiscard = function (st) {
		const wf = st.waitingFor;
		if (!wf || wf.type !== 'discard' || wf.selected.length !== wf.count) return { ok: false };
		const p = st.players[wf.player];
		for (const uid of wf.selected) {
			const i = p.hand.findIndex(c => c.uid === uid);
			if (i >= 0) {
				const card = p.hand.splice(i, 1)[0];
				p.graveyard.push(card);
				MD.log(st, p.name + ' 弃掉 ' + MD.def(card.defId).name + '。');
			}
		}
		MD.nextTurn(st);
		return { ok: true };
	};

	MD.chooseDiscard = function (st, cardUid) {
		const wf = st.waitingFor;
		if (!wf || wf.type !== 'discard') return { ok: false };
		const p = st.players[wf.player];
		const i = p.hand.findIndex(c => c.uid === cardUid);
		if (i < 0) return { ok: false };
		const card = p.hand.splice(i, 1)[0];
		p.graveyard.push(card);
		MD.log(st, p.name + ' 弃掉 ' + MD.def(card.defId).name + '。');
		wf.count--;
		if (wf.count <= 0) MD.nextTurn(st);
		return { ok: true };
	};

	// ---- 伦敦调度 ----
	MD.mulliganDecision = function (st, keep) {
		const wf = st.waitingFor;
		if (!wf || wf.type !== 'mulligan') return { ok: false };
		const p = st.players[wf.player];
		if (!keep) {
			p.mulligans++;
			p.library = MD.shuffle(p.library.concat(p.hand));
			p.hand = [];
			MD.drawCards(st, p, 7, true);
			MD.log(st, p.name + ' 第 ' + p.mulligans + ' 次调度，重抽 7 张。');
			return { ok: true };
		}
		MD.log(st, p.name + ' 保留起手。');
		if (wf.player === 0) {
			st.waitingFor = { type: 'mulligan', player: 1 };
		} else {
			// 双方都保留后，调度过的玩家把 N 张牌放到牌库底
			const needBottom = st.players.findIndex(x => x.mulligans > 0);
			if (needBottom >= 0) {
				st.waitingFor = { type: 'bottom', player: needBottom, count: st.players[needBottom].mulligans, selected: [] };
			} else MD.startFirstTurn(st);
		}
		return { ok: true };
	};

	MD.toggleBottom = function (st, cardUid) {
		const wf = st.waitingFor;
		if (!wf || wf.type !== 'bottom') return { ok: false };
		const i = wf.selected.indexOf(cardUid);
		if (i >= 0) wf.selected.splice(i, 1);
		else if (wf.selected.length < wf.count) wf.selected.push(cardUid);
		return { ok: true };
	};

	MD.confirmBottom = function (st) {
		const wf = st.waitingFor;
		if (!wf || wf.type !== 'bottom' || wf.selected.length !== wf.count) return { ok: false };
		const p = st.players[wf.player];
		for (const uid of wf.selected) {
			const i = p.hand.findIndex(c => c.uid === uid);
			if (i >= 0) p.library.push(p.hand.splice(i, 1)[0]); // 牌库底 = 数组尾
		}
		MD.log(st, p.name + ' 将 ' + wf.count + ' 张牌放到牌库底。');
		const next = st.players.findIndex((x, i) => i > wf.player && x.mulligans > 0);
		if (next >= 0) st.waitingFor = { type: 'bottom', player: next, count: st.players[next].mulligans, selected: [] };
		else MD.startFirstTurn(st);
		return { ok: true };
	};

	MD.startFirstTurn = function (st) {
		st.turnNumber = 1;
		st.active = st.first;
		st.stepIndex = 0;
		MD.beginStep(st);
	};
})();