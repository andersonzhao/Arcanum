/* 堆叠层：施放、目标选择、结算（后进先出）、效果执行。 */
(function () {
	'use strict';
	const ARC = window.ARC;

	// 发起施放：需要目标则进入目标选择模式，否则直接入堆叠
	ARC.startCast = function (st, playerIdx, cardUid) {
		const p = st.players[playerIdx];
		const card = p.hand.find(c => c.uid === cardUid);
		if (!card) return { ok: false, error: '手牌中没有这张牌' };
		const d = ARC.def(card.defId);
		if (d.type === 'land') return { ok: false, error: '地不能施放，只能每回合下一张' };
		const wf = st.waitingFor;
		if (!wf || wf.type !== 'priority' || wf.player !== playerIdx)
			return { ok: false, error: '现在不是你的优先权窗口' };
		if (d.type !== 'instant' && !ARC.sorcerySpeed(st, playerIdx))
			return { ok: false, error: '只能在自己的行动阶段、堆叠为空时施放（瞬间除外）' };
		if (!ARC.canPay(st.players[playerIdx], d.cost))
			return { ok: false, error: '法力不足：需要 ' + ARC.costText(d.cost) + '，先点自己场上未横置的地产生法力' };
		if (ARC.targetSpec(d) !== 'none') {
			st.pendingCast = { player: playerIdx, cardUid };
			st.waitingFor = { type: 'target', player: playerIdx, cardUid };
			return { ok: true };
		}
		return ARC.finishCast(st, playerIdx, cardUid, []);
	};

	ARC.chooseTarget = function (st, target) {
		const pc = st.pendingCast;
		if (!pc || st.waitingFor.type !== 'target') return { ok: false, error: '当前没有待选目标的咒语' };
		const d = ARC.def(st.players[pc.player].hand.find(c => c.uid === pc.cardUid).defId);
		if (!ARC.targetValid(st, pc.player, d, target)) return { ok: false, error: '非法目标' };
		return ARC.finishCast(st, pc.player, pc.cardUid, [target]);
	};

	ARC.cancelCast = function (st) {
		if (!st.pendingCast) return { ok: false };
		st.pendingCast = null;
		st.waitingFor = { type: 'priority', player: st.priority };
		return { ok: true };
	};

	ARC.finishCast = function (st, playerIdx, cardUid, targets) {
		const p = st.players[playerIdx];
		const i = p.hand.findIndex(c => c.uid === cardUid);
		if (i < 0) return { ok: false, error: '手牌中没有这张牌' };
		const card = p.hand[i];
		const d = ARC.def(card.defId);
		if (!ARC.canPay(p, d.cost)) return { ok: false, error: '法力不足' };
		ARC.pay(p, d.cost);
		p.hand.splice(i, 1);
		st.stack.push({ uid: card.uid, defId: card.defId, controller: playerIdx, targets });
		st.pendingCast = null;
		ARC.log(st, p.name + ' 施放 ' + d.name + '（费用 ' + ARC.costText(d.cost) + '），进入堆叠。');
		st.passed = [false, false];
		st.priority = playerIdx; // 施放者保留优先权，可继续响应；让过后轮到对手
		st.waitingFor = { type: 'priority', player: playerIdx };
		return { ok: true };
	};

	// 结算堆叠顶
	ARC.resolveTop = function (st) {
		const item = st.stack.pop();
		if (!item) return;
		const d = ARC.def(item.defId);
		const p = st.players[item.controller];
		ARC.log(st, '结算 ' + d.name + '。');
		if (['creature', 'artifact', 'enchantment'].includes(d.type)) {
			const perm = ARC.makePerm({ uid: item.uid, defId: item.defId }, item.controller);
			p.battlefield.push(perm);
			ARC.log(st, d.name + ' 进入战场。');
			for (const eff of (d.etbEffects || [])) ARC.applyEffect(st, item, eff, null);
		} else {
			for (const eff of (d.effects || [])) {
				const t = eff.target ? item.targets[0] : null;
				ARC.applyEffect(st, item, eff, t);
			}
			p.graveyard.push({ uid: item.uid, defId: item.defId });
		}
		ARC.sba(st);
		if (!st.over) {
			st.passed = [false, false];
			st.priority = st.active;
			st.waitingFor = { type: 'priority', player: st.active };
		}
	};

	// 目标失效则单个效果失效（规则：目标不合法的效应部分不生效）
	function resolveTargetPerm(st, t) {
		if (!t || t.kind !== 'perm') return null;
		const f = ARC.findPerm(st, t.uid);
		return f ? f.perm : null;
	};

	ARC.applyEffect = function (st, item, eff, t) {
		const p = st.players[item.controller];
		const srcName = ARC.def(item.defId).name;
		switch (eff.op) {
		case 'damage': {
			if (t && t.kind === 'player') {
				st.players[t.player].life -= eff.amount;
				ARC.log(st, srcName + ' 对 ' + st.players[t.player].name + ' 造成 ' + eff.amount + ' 点伤害。');
			} else {
				const perm = resolveTargetPerm(st, t);
				if (perm) {
					perm.damage += eff.amount;
					ARC.log(st, srcName + ' 对 ' + ARC.permDef(perm).name + ' 造成 ' + eff.amount + ' 点伤害。');
				} else ARC.log(st, srcName + ' 的目标已不存在，伤害失效。');
			}
			break;
		}
		case 'damageAll': {
			for (const perm of ARC.allCreatures(st)) perm.damage += eff.amount;
			ARC.log(st, srcName + ' 对所有生物造成 ' + eff.amount + ' 点伤害。');
			break;
		}
		case 'destroy': {
			const perm = resolveTargetPerm(st, t);
			if (perm) { ARC.permToGrave(st, perm); ARC.log(st, srcName + ' 消灭了 ' + ARC.permDef(perm).name + '。'); }
			break;
		}
		case 'destroyAll': {
			for (const perm of ARC.allCreatures(st)) ARC.permToGrave(st, perm);
			ARC.log(st, srcName + ' 消灭了所有生物。');
			break;
		}
		case 'exile': {
			const perm = resolveTargetPerm(st, t);
			if (perm) {
				const f = ARC.findPerm(st, perm.uid);
				f.owner.battlefield.splice(f.owner.battlefield.indexOf(perm), 1);
				f.owner.exile.push({ uid: perm.uid, defId: perm.defId });
				ARC.log(st, srcName + ' 放逐了 ' + ARC.permDef(perm).name + '。');
			}
			break;
		}
		case 'bounce': {
			const perm = resolveTargetPerm(st, t);
			if (perm) { ARC.bouncePerm(st, perm); ARC.log(st, srcName + ' 将 ' + ARC.permDef(perm).name + ' 移回手牌。'); }
			break;
		}
		case 'tap': {
			const perm = resolveTargetPerm(st, t);
			if (perm) { perm.tapped = true; ARC.log(st, srcName + ' 横置了 ' + ARC.permDef(perm).name + '。'); }
			break;
		}
		case 'counter': {
			const i = st.stack.findIndex(x => x.uid === (t && t.uid));
			if (i >= 0) {
				const c = st.stack.splice(i, 1)[0];
				st.players[c.controller].graveyard.push({ uid: c.uid, defId: c.defId });
				ARC.log(st, srcName + ' 反击了 ' + ARC.def(c.defId).name + '，后者进入坟墓场。');
			} else ARC.log(st, srcName + ' 的目标咒语已不在堆叠上。');
			break;
		}
		case 'draw': {
			ARC.drawCards(st, p, eff.amount);
			ARC.log(st, p.name + ' 抽 ' + eff.amount + ' 张牌。');
			break;
		}
		case 'gainLife': {
			p.life += eff.amount;
			ARC.log(st, p.name + ' 回复 ' + eff.amount + ' 点生命。');
			break;
		}
		case 'pump': {
			const perm = resolveTargetPerm(st, t);
			if (perm) {
				perm.pumps.push({ p: eff.p || 0, t: eff.t || 0, kw: eff.kw || [] });
				ARC.log(st, srcName + ' 使 ' + ARC.permDef(perm).name + ' 获得 +' + (eff.p || 0) + '/+' + (eff.t || 0) +
					(eff.kw && eff.kw.length ? '（' + eff.kw.map(k => ARC.KEYWORDS[k]).join('、') + '）' : '') + ' 直到回合结束。');
			}
			break;
		}
		default:
			ARC.log(st, '未知效果：' + eff.op);
		}
	};
})();