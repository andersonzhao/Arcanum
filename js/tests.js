/* 引擎单元测试（白盒）：直接构造状态并断言规则行为。不依赖 UI。 */
(function () {
	'use strict';
	const ARC = window.ARC;
	const results = [];
	function assert(cond, msg) { if (!cond) throw new Error(msg || '断言失败'); }
	function eq(a, b, msg) { if (a !== b) throw new Error((msg || '') + ' 期望 ' + b + '，实际 ' + a); }

	// ---- 测试工具 ----
	function setup() {
		const st = ARC.newGame(ARC.DECKS.RG.cards, ARC.DECKS.WU.cards);
		ARC.mulliganDecision(st, true);
		ARC.mulliganDecision(st, true);
		return st;
	}
	function putPerm(st, idx, defId, opts) {
		const perm = ARC.makePerm(ARC.makeCard(defId), idx);
		perm.sick = false;
		Object.assign(perm, opts || {});
		st.players[idx].battlefield.push(perm);
		return perm;
	}
	function putHand(st, idx, defId) {
		const c = ARC.makeCard(defId);
		st.players[idx].hand.push(c);
		return c;
	}
	function setStep(st, name) {
		st.stepIndex = ARC.STEPS.indexOf(name);
		st.priority = st.active;
		st.passed = [false, false];
		st.waitingFor = { type: 'priority', player: st.active };
	}
	function passBoth(st) {
		ARC.passPriority(st, st.waitingFor.player);
		if (st.waitingFor.type === 'priority') ARC.passPriority(st, st.waitingFor.player);
	}
	function attackMode(st) {
		st.stepIndex = ARC.STEPS.indexOf('attackers');
		st.waitingFor = { type: 'attackers', player: st.active };
	}
	function toDamage(st) {
		// 从宣告攻击者一路推进到战斗伤害结算完毕
		ARC.confirmAttackers(st);
		passBoth(st); // → blockers
		if (st.waitingFor.type === 'blockers') ARC.confirmBlockers(st);
		passBoth(st); // → damage → combat_end
	}

	const tests = [
		['牌库构成：各60张，同名非地≤4', () => {
			for (const key of ['RG', 'WU']) {
				const deck = ARC.DECKS[key].cards;
				eq(deck.length, 60, key + ' 牌数');
				const count = {};
				for (const id of deck) count[id] = (count[id] || 0) + 1;
				for (const id in count)
					if (ARC.def(id).type !== 'land') assert(count[id] <= 4, id + ' 超过4张');
			}
		}],
		['开局：先手第一回合跳过抽牌，双方7张', () => {
			const st = setup();
			eq(st.turnNumber, 1); eq(st.active, st.first);
			eq(st.players[0].hand.length, 7); eq(st.players[1].hand.length, 7);
			eq(ARC.step(st), 'upkeep');
		}],
		['下地：每回合一张，行动阶段限定', () => {
			const st = setup(); setStep(st, 'main1');
			const m1 = putHand(st, st.active, 'mountain'), m2 = putHand(st, st.active, 'mountain');
			assert(ARC.playLand(st, st.active, m1.uid).ok);
			assert(!ARC.playLand(st, st.active, m2.uid).ok, '第二张地应被拒绝');
			eq(st.players[st.active].battlefield.length, 1);
		}],
		['法力：横置地产法力，再横置被拒，费用支付', () => {
			const st = setup(); setStep(st, 'main1');
			const land = putPerm(st, st.active, 'mountain');
			assert(ARC.tapForMana(st, st.active, land.uid).ok);
			eq(st.players[st.active].mana.R, 1);
			assert(!ARC.tapForMana(st, st.active, land.uid).ok, '已横置');
			const bolt = putHand(st, st.active, 'r_bolt');
			assert(ARC.startCast(st, st.active, bolt.uid).ok);
			assert(ARC.chooseTarget(st, { kind: 'player', player: 1 - st.active }).ok);
			eq(st.players[st.active].mana.R, 0, '法力应被支付');
			eq(st.stack.length, 1);
		}],
		['堆叠：伤害咒语结算打脸', () => {
			const st = setup(); setStep(st, 'main1');
			st.players[st.active].mana.R = 1;
			const bolt = putHand(st, st.active, 'r_bolt');
			ARC.startCast(st, st.active, bolt.uid);
			ARC.chooseTarget(st, { kind: 'player', player: 1 - st.active });
			passBoth(st);
			eq(st.players[1 - st.active].life, 17);
			eq(st.players[st.active].graveyard.length, 1, '瞬间结算后进坟场');
		}],
		['堆叠LIFO：响应+3/+3救下生物', () => {
			const st = setup(); setStep(st, 'main1');
			const bear = putPerm(st, 1 - st.active, 'g_bear');
			st.players[st.active].mana.R = 1;
			const bolt = putHand(st, st.active, 'r_bolt');
			ARC.startCast(st, st.active, bolt.uid);
			ARC.chooseTarget(st, { kind: 'perm', uid: bear.uid });
			ARC.passPriority(st, st.active); // 让过 → 对手优先权
			const def = 1 - st.active;
			st.players[def].mana.G = 1;
			const growth = putHand(st, def, 'g_growth');
			assert(ARC.canCast(st, def, growth), '瞬间可在对手回合响应');
			ARC.startCast(st, def, growth.uid);
			ARC.chooseTarget(st, { kind: 'perm', uid: bear.uid });
			passBoth(st); // 成长先结算
			eq(bear.pumps.length, 1); eq(ARC.effToughness(st, bear), 5);
			passBoth(st); // 熔岩箭后结算
			assert(ARC.findPerm(st, bear.uid), '2/2 吃3点伤害前被+3/+3救下');
			eq(bear.damage, 3);
		}],
		['反击咒语：目标移出堆叠进坟场', () => {
			const st = setup(); setStep(st, 'main1');
			st.players[st.active].mana.R = 1;
			const bolt = putHand(st, st.active, 'r_bolt');
			ARC.startCast(st, st.active, bolt.uid);
			ARC.chooseTarget(st, { kind: 'player', player: 1 - st.active });
			ARC.passPriority(st, st.active);
			const def = 1 - st.active;
			st.players[def].mana = { W: 0, U: 2, B: 0, R: 0, G: 0, C: 0 };
			const counter = putHand(st, def, 'u_counter');
			ARC.startCast(st, def, counter.uid);
			ARC.chooseTarget(st, { kind: 'spell', uid: st.stack[0].uid });
			passBoth(st);
			eq(st.players[1 - st.active].life, 20, '伤害被反击');
			assert(st.players[st.active].graveyard.some(c => c.defId === 'r_bolt'), '被反击咒语进坟场');
		}],
		['法术时机：对手优先权时不能施放生物', () => {
			const st = setup(); setStep(st, 'main1');
			ARC.passPriority(st, st.active);
			const def = 1 - st.active;
			st.players[def].mana.U = 2;
			const sprite = putHand(st, def, 'u_sprite');
			assert(!ARC.canCast(st, def, sprite), '生物只能法术时机');
			const insight = putHand(st, def, 'u_insight');
			assert(ARC.canCast(st, def, insight), '瞬间可以');
		}],
		['战斗：未阻挡伤害打脸', () => {
			const st = setup();
			putPerm(st, st.active, 'g_beast');
			attackMode(st);
			const beast = st.players[st.active].battlefield[0];
			ARC.toggleAttacker(st, beast.uid);
			toDamage(st);
			eq(st.players[1 - st.active].life, 16);
			assert(beast.tapped, '攻击后横置');
		}],
		['飞行：无延势/飞行不能挡', () => {
			const st = setup();
			const sprite = putPerm(st, st.active, 'u_sprite');
			const bear = putPerm(st, 1 - st.active, 'g_bear');
			const spider = putPerm(st, 1 - st.active, 'g_spider');
			assert(!ARC.canBlock(st, bear, sprite), '灰熊不能挡飞行');
			assert(ARC.canBlock(st, spider, sprite), '延势可挡飞行');
		}],
		['践踏：溢出伤害打脸', () => {
			const st = setup();
			const giant = putPerm(st, st.active, 'r_giant');
			const bear = putPerm(st, 1 - st.active, 'g_bear');
			attackMode(st);
			ARC.toggleAttacker(st, giant.uid);
			ARC.confirmAttackers(st);
			passBoth(st);
			ARC.assignBlock(st, bear.uid, giant.uid);
			ARC.confirmBlockers(st);
			passBoth(st);
			eq(st.players[1 - st.active].life, 16, '6攻 - 2分配 = 4溢出');
			assert(!ARC.findPerm(st, bear.uid), '灰熊死亡');
			assert(ARC.findPerm(st, giant.uid), '巨人存活');
		}],
		['死触：1点伤害杀8/8，同归于尽', () => {
			const st = setup();
			const rat = putPerm(st, st.active, 'b_rat');
			const colossus = putPerm(st, 1 - st.active, 'g_colossus');
			attackMode(st);
			ARC.toggleAttacker(st, rat.uid);
			ARC.confirmAttackers(st);
			passBoth(st);
			ARC.assignBlock(st, colossus.uid, rat.uid);
			ARC.confirmBlockers(st);
			passBoth(st);
			assert(!ARC.findPerm(st, rat.uid), '疫鼠被8点反击伤害杀死');
			assert(!ARC.findPerm(st, colossus.uid), '巨像死于死触标记');
			eq(st.players[1 - st.active].life, 20, '被挡无溢出');
		}],
		['系命：造成伤害同时回血', () => {
			const st = setup();
			const healer = putPerm(st, st.active, 'w_healer');
			attackMode(st);
			ARC.toggleAttacker(st, healer.uid);
			toDamage(st);
			eq(st.players[1 - st.active].life, 19);
			eq(st.players[st.active].life, 21);
		}],
		['召唤失调与敏捷', () => {
			const st = setup();
			const bear = putPerm(st, st.active, 'g_bear', { sick: true });
			const goblin = putPerm(st, st.active, 'r_goblin', { sick: true });
			assert(!ARC.canAttack(st, bear), '失调不能攻击');
			assert(ARC.canAttack(st, goblin), '敏捷无视失调');
		}],
		['警戒攻击不横置，守军不能攻击', () => {
			const st = setup();
			const soldier = putPerm(st, st.active, 'w_soldier');
			const guard = putPerm(st, st.active, 'w_guard');
			assert(!ARC.canAttack(st, guard), '守军不能攻击');
			attackMode(st);
			ARC.toggleAttacker(st, soldier.uid);
			ARC.confirmAttackers(st);
			assert(!soldier.tapped, '警戒不横置');
		}],
		['合挡：多个阻挡者按序分配伤害', () => {
			const st = setup();
			const beast = putPerm(st, st.active, 'g_beast'); // 4/4 践踏
			const bear = putPerm(st, 1 - st.active, 'g_bear');   // 2/2
			const soldier = putPerm(st, 1 - st.active, 'w_soldier'); // 2/2
			attackMode(st);
			ARC.toggleAttacker(st, beast.uid);
			ARC.confirmAttackers(st);
			passBoth(st);
			ARC.assignBlock(st, bear.uid, beast.uid);
			ARC.assignBlock(st, soldier.uid, beast.uid);
			ARC.confirmBlockers(st);
			passBoth(st);
			assert(!ARC.findPerm(st, bear.uid) && !ARC.findPerm(st, soldier.uid), '两个阻挡者各吃2点死亡');
			eq(st.players[1 - st.active].life, 20, '4攻全部分配，无溢出');
			assert(!ARC.findPerm(st, beast.uid), '野兽吃2+2=4点伤害，达到防御力4，死亡');
		}],
		['SBA：生命归零判负', () => {
			const st = setup(); setStep(st, 'main1');
			st.players[1 - st.active].life = 1;
			st.players[st.active].mana.R = 1;
			const bolt = putHand(st, st.active, 'r_bolt');
			ARC.startCast(st, st.active, bolt.uid);
			ARC.chooseTarget(st, { kind: 'player', player: 1 - st.active });
			passBoth(st);
			assert(st.over && st.over.winner === st.active);
		}],
		['牌库耗尽：抽牌判负', () => {
			const st = setup();
			const def = 1 - st.active;
			st.players[def].library = [];
			ARC.drawCards(st, st.players[def], 1);
			assert(st.over && st.over.winner === st.active);
		}],
		['清理：伤害清除、膨胀到期、弃牌到7', () => {
			const st = setup();
			const bear = putPerm(st, st.active, 'g_bear');
			bear.damage = 1; bear.pumps = [{ p: 3, t: 3, kw: [] }];
			st.players[st.active].hand = [];
			for (let i = 0; i < 9; i++) putHand(st, st.active, 'mountain');
			st.stepIndex = ARC.STEPS.indexOf('cleanup');
			ARC.beginStep(st);
			eq(bear.damage, 0); eq(bear.pumps.length, 0);
			eq(st.waitingFor.type, 'discard'); eq(st.waitingFor.count, 2);
			ARC.chooseDiscard(st, st.players[st.active].hand[0].uid);
			ARC.chooseDiscard(st, st.players[st.active].hand[0].uid);
			eq(st.players[st.active].hand.length, 7);
			eq(st.turnNumber, 2, '清理后进入对手回合');
		}],
		['伦敦调度：重抽7张后放1张底', () => {
			const st = ARC.newGame(ARC.DECKS.RG.cards, ARC.DECKS.WU.cards);
			ARC.mulliganDecision(st, false);
			eq(st.players[0].hand.length, 7); eq(st.players[0].mulligans, 1);
			ARC.mulliganDecision(st, true);
			ARC.mulliganDecision(st, true);
			eq(st.waitingFor.type, 'bottom'); eq(st.waitingFor.count, 1);
			ARC.toggleBottom(st, st.players[0].hand[0].uid);
			ARC.confirmBottom(st);
			eq(st.players[0].hand.length, 6);
			eq(st.players[0].library.length, 54);
			eq(st.turnNumber, 1);
		}],
		['法力池每步骤清空', () => {
			const st = setup(); setStep(st, 'main1');
			st.players[st.active].mana.R = 5;
			passBoth(st); // main1 → combat_begin
			eq(ARC.totalMana(st.players[st.active]), 0);
		}],
		['结界光环：你的生物+1/+1', () => {
			const st = setup();
			putPerm(st, st.active, 'w_anthem');
			const bear = putPerm(st, st.active, 'g_bear');
			const foe = putPerm(st, 1 - st.active, 'g_bear');
			eq(ARC.effPower(st, bear), 3); eq(ARC.effToughness(st, bear), 3);
			eq(ARC.effPower(st, foe), 2, '不影响对手生物');
		}],
		['进场触发：博学者抽1张', () => {
			const st = setup(); setStep(st, 'main1');
			st.players[st.active].mana = { W: 0, U: 3, B: 0, R: 0, G: 0, C: 0 };
			const scholar = putHand(st, st.active, 'u_scholar');
			const before = st.players[st.active].hand.length;
			ARC.startCast(st, st.active, scholar.uid);
			passBoth(st);
			assert(st.players[st.active].battlefield.some(p => p.defId === 'u_scholar'));
			eq(st.players[st.active].hand.length, before, '施放-1 进场抽+1');
		}],
		['撤销产费：再点一次重置并退回法力', () => {
			const st = setup(); setStep(st, 'main1');
			const land = putPerm(st, st.active, 'mountain');
			assert(ARC.tapForMana(st, st.active, land.uid).ok);
			eq(st.players[st.active].mana.R, 1);
			assert(ARC.undoTap(st, st.active, land.uid).ok);
			eq(st.players[st.active].mana.R, 0, '法力气退回');
			assert(!land.tapped, '地应重置');
			eq(st.manaTaps.length, 0);
			assert(ARC.tapForMana(st, st.active, land.uid).ok, '撤销后可再产费');
		}],
		['撤销产费：法力已花则拒绝，跨步骤作废', () => {
			const st = setup(); setStep(st, 'main1');
			const land = putPerm(st, st.active, 'mountain');
			ARC.tapForMana(st, st.active, land.uid);
			st.players[st.active].mana.R = 0; // 模拟法力已被花掉
			assert(!ARC.undoTap(st, st.active, land.uid).ok, '法力已用应拒绝');
			st.players[st.active].mana.R = 1;
			assert(ARC.undoTap(st, st.active, land.uid).ok);
			ARC.tapForMana(st, st.active, land.uid);
			passBoth(st); // 推进步骤 → 记录作废
			assert(!ARC.undoTap(st, st.active, land.uid).ok, '跨步骤应拒绝');
		}],
		['弃牌两段式：点选可取消，选满确认', () => {
			const st = setup();
			const p = st.players[st.active];
			st.waitingFor = { type: 'discard', player: st.active, count: 2, selected: [] };
			const a = p.hand[0].uid, b = p.hand[1].uid, c = p.hand[2].uid;
			ARC.toggleDiscard(st, a); ARC.toggleDiscard(st, b);
			ARC.toggleDiscard(st, a); // 再点取消
			eq(st.waitingFor.selected.length, 1);
			ARC.toggleDiscard(st, c);
			assert(ARC.confirmDiscard(st).ok, '选满应可确认');
			eq(p.hand.length, 5);
			eq(p.graveyard.length, 2);
			eq(st.turnNumber, 2, '弃牌后进入对手回合');
		}],
		['攻击者再点一次取消', () => {
			const st = setup(); attackMode(st);
			const bear = putPerm(st, st.active, 'g_bear');
			assert(ARC.toggleAttacker(st, bear.uid).ok);
			eq(st.attackers.length, 1);
			assert(ARC.toggleAttacker(st, bear.uid).ok);
			eq(st.attackers.length, 0, '再点应取消');
		}],
		['全部攻击：一键全选合法攻击者，再点清空', () => {
			const st = setup(); attackMode(st);
			const bear = putPerm(st, st.active, 'g_bear');
			const goblin = putPerm(st, st.active, 'r_goblin');
			putPerm(st, st.active, 'g_beast', { sick: true });
			putPerm(st, st.active, 'g_elf', { tapped: true });
			putPerm(st, st.active, 'w_guard');
			eq(ARC.legalAttackers(st).length, 2, '失调/横置/守军都不合法');
			const r = ARC.attackAll(st);
			assert(r.ok); eq(r.selected, 2);
			assert(st.attackers.includes(bear.uid) && st.attackers.includes(goblin.uid));
			eq(ARC.attackAll(st).selected, 0, '已全选时再点应清空');
		}],
		['全部攻击：无合法攻击者 / 非宣告步骤时拒绝', () => {
			const st = setup(); attackMode(st);
			putPerm(st, st.active, 'g_bear', { sick: true });
			putPerm(st, st.active, 'w_guard');
			const r = ARC.attackAll(st);
			assert(!r.ok && r.error, '应给出「没有可攻击的生物」提示');
			eq(st.attackers.length, 0);
			setStep(st, 'main1');
			assert(!ARC.attackAll(st).ok, '非宣告攻击者步骤应拒绝');
		}],
		['放弃阻挡判定：飞行 / 延势 / 横置', () => {
			const st = setup(); attackMode(st);
			const sprite = putPerm(st, st.active, 'u_sprite');
			putPerm(st, 1 - st.active, 'g_bear');
			ARC.toggleAttacker(st, sprite.uid);
			assert(!ARC.anyLegalBlock(st), '灰熊挡不了飞行 → 可放弃阻挡');
			const spider = putPerm(st, 1 - st.active, 'g_spider');
			assert(ARC.anyLegalBlock(st), '延势可挡飞行');
			spider.tapped = true;
			assert(!ARC.anyLegalBlock(st), '横置的延势也不能挡');
		}],
		['伤害计划是纯函数，apply 与直接结算完全等价', () => {
			function scenario() {
				const st = setup();
				st.active = 0; // 固定攻方，便于两份状态逐位对比
				const beast = putPerm(st, st.active, 'g_beast');      // 4/4 践踏
				const bear = putPerm(st, 1 - st.active, 'g_bear');    // 2/2
				const healer = putPerm(st, 1 - st.active, 'w_healer');// 1/3 系命
				st.attackers = [beast.uid];
				st.blocks[beast.uid] = [bear.uid, healer.uid];
				st.stepIndex = ARC.STEPS.indexOf('damage');
				st.waitingFor = { type: 'priority', player: st.active };
				return { st, beast, bear, healer };
			}
			function snapshot(st) {
				return JSON.stringify([st.players.map(p => p.life),
					st.players.map(p => p.battlefield.map(e => [e.damage, !!e.dtMark, e.tapped]))]);
			}
			const A = scenario();
			const before = snapshot(A.st);
			const plan = ARC.planCombatDamage(A.st);
			eq(snapshot(A.st), before, 'plan 不得修改任何状态');
			eq(plan.hits.length, 4, '2 次分配 + 2 次反击');
			ARC.applyCombatPlan(A.st, plan);
			const B = scenario();
			ARC.combatDamage(B.st);
			eq(snapshot(A.st), snapshot(B.st), '两条路径结果必须一致');
			eq(A.st.log.length, B.st.log.length, '日志条数一致');
			eq(A.st.players[1 - A.st.active].life, 21, '医师系命回复 1 点');
			eq(A.beast.damage, 3, '野兽吃 2+1 反击');
			eq(A.healer.damage, 2, '践踏只分配致命所需的 2 点');
		}],
		['演出模式：伤害步骤暂停，resolveCombatFx 落地并推进', () => {
			const st = setup(); st.fxMode = true;
			const beast = putPerm(st, st.active, 'g_beast');
			attackMode(st);
			ARC.toggleAttacker(st, beast.uid);
			ARC.confirmAttackers(st); passBoth(st);
			ARC.confirmBlockers(st); passBoth(st);
			eq(st.waitingFor.type, 'combatFx', '应停在演出窗口');
			eq(ARC.step(st), 'damage');
			assert(st.combatFx && st.combatFx.hits.length === 1);
			eq(st.players[1 - st.active].life, 20, '演出期间伤害尚未落地');
			assert(!ARC.resolveCombatFx(setup()).ok, '没有待结算伤害时应拒绝');
			assert(ARC.resolveCombatFx(st).ok);
			eq(st.players[1 - st.active].life, 16);
			eq(st.combatFx, null);
			eq(ARC.step(st), 'combat_end', '结算后推进到战斗结束');
			assert(beast.tapped, '攻击者横置');
		}],
		['演出模式：死触标记与同归于尽', () => {
			const st = setup(); st.fxMode = true;
			const rat = putPerm(st, st.active, 'b_rat');
			const colossus = putPerm(st, 1 - st.active, 'g_colossus');
			attackMode(st);
			ARC.toggleAttacker(st, rat.uid);
			ARC.confirmAttackers(st); passBoth(st);
			ARC.assignBlock(st, colossus.uid, rat.uid);
			ARC.confirmBlockers(st); passBoth(st);
			eq(st.waitingFor.type, 'combatFx');
			assert(st.combatFx.hits.some(h => h.dt), '计划应携带死触标记');
			ARC.resolveCombatFx(st);
			assert(!ARC.findPerm(st, rat.uid), '疫鼠被 8 点反击杀死');
			assert(!ARC.findPerm(st, colossus.uid), '巨像死于死触');
		}],
		['演出模式：致死伤害在结算后才判负', () => {
			const st = setup(); st.fxMode = true;
			const colossus = putPerm(st, st.active, 'g_colossus');
			st.players[1 - st.active].life = 5;
			attackMode(st);
			ARC.toggleAttacker(st, colossus.uid);
			ARC.confirmAttackers(st); passBoth(st);
			ARC.confirmBlockers(st); passBoth(st);
			eq(st.waitingFor.type, 'combatFx');
			eq(st.players[1 - st.active].life, 5, '演出中还没扣血');
			assert(!st.over, '演出中不应提前判负');
			ARC.resolveCombatFx(st);
			assert(st.over && st.over.winner === st.active);
			eq(st.waitingFor.type, 'gameOver');
		}],
		['演出模式：攻击者已离场则不播演出', () => {
			const st = setup(); st.fxMode = true;
			const bear = putPerm(st, st.active, 'g_bear');
			attackMode(st);
			ARC.toggleAttacker(st, bear.uid);
			ARC.confirmAttackers(st); passBoth(st);
			st.players[st.active].battlefield = [];
			st.players[st.active].graveyard.push(bear);
			ARC.confirmBlockers(st); passBoth(st);
			assert(st.waitingFor.type !== 'combatFx', '没有伤害事件就不该暂停');
			eq(ARC.step(st), 'combat_end');
		}],
		['先攻：第一轮先结算，被杀的阻挡者无法还手', () => {
			const st = setup();
			const duel = putPerm(st, st.active, 'w_duelist');   // 2/2 先攻
			const bear = putPerm(st, 1 - st.active, 'g_bear');   // 2/2 无先攻
			attackMode(st);
			ARC.toggleAttacker(st, duel.uid);
			ARC.confirmAttackers(st); passBoth(st);
			ARC.assignBlock(st, bear.uid, duel.uid);
			ARC.confirmBlockers(st); passBoth(st);
			assert(!ARC.findPerm(st, bear.uid), '剑客先出手，灰熊被 2 点伤害杀死');
			assert(ARC.findPerm(st, duel.uid), '剑客存活：第二轮已没有阻挡者');
			eq(duel.damage, 0, '先攻者不吃反击');
			eq(st.players[1 - st.active].life, 20, '被阻挡过的生物第二轮不打脸');
		}],
		['连击：未被阻挡时造成两轮伤害', () => {
			const st = setup();
			const twin = putPerm(st, st.active, 'r_twinblade');  // 2/2 连击
			attackMode(st);
			ARC.toggleAttacker(st, twin.uid);
			ARC.confirmAttackers(st); passBoth(st);
			ARC.confirmBlockers(st); passBoth(st);
			eq(st.players[1 - st.active].life, 16, '连击 2+2 共 4 点');
		}],
		['先攻与普通生物同场：伤害分两轮各算各的', () => {
			const st = setup();
			const duel = putPerm(st, st.active, 'w_duelist');    // 2/2 先攻
			const bear = putPerm(st, st.active, 'g_bear');        // 2/2 普通
			attackMode(st);
			ARC.toggleAttacker(st, duel.uid); ARC.toggleAttacker(st, bear.uid);
			ARC.confirmAttackers(st); passBoth(st);
			ARC.confirmBlockers(st); passBoth(st);
			eq(st.players[1 - st.active].life, 16, '先攻轮 2 点 + 普通轮 2 点');
		}],
		['先攻+践踏：溢出只在第一轮，阻挡者死后不再补刀', () => {
			const st = setup();
			const beast = putPerm(st, st.active, 'g_beast', { pumps: [{ p: 0, t: 0, kw: ['firstStrike'] }] });
			const rat = putPerm(st, 1 - st.active, 'b_rat');      // 1/1
			attackMode(st);
			ARC.toggleAttacker(st, beast.uid);
			ARC.confirmAttackers(st); passBoth(st);
			ARC.assignBlock(st, rat.uid, beast.uid);
			ARC.confirmBlockers(st); passBoth(st);
			assert(!ARC.findPerm(st, rat.uid), '先攻轮 4/4 践踏碾过 1/1');
			eq(st.players[1 - st.active].life, 17, '溢出 3 点只发生在第一轮');
		}],
		['pump 授予的关键词同样参与分轮判定', () => {
			const st = setup();
			const plain = putPerm(st, st.active, 'g_bear');
			const boosted = putPerm(st, st.active, 'g_bear');
			boosted.pumps = [{ p: 0, t: 0, kw: ['firstStrike'] }];
			st.attackers = [plain.uid, boosted.uid]; st.blocks = {};
			const first = ARC.planCombatDamage(st, 'first');
			const second = ARC.planCombatDamage(st, 'normal');
			eq(first.hits.length, 1, '第一轮只有先攻者出手');
			eq(first.hits[0].src, boosted.uid, '出手的是被临时授予先攻的那只');
			eq(second.hits.length, 1, '第二轮只有普通者出手');
			eq(second.hits[0].src, plain.uid);
			eq(ARC.planCombatDamage(st, 'all').hits.length, 2, '不分轮时两者都算');
		}]
	];

	// ---- 运行 ----
	let pass = 0, fail = 0;
	for (const [name, fn] of tests) {
		try { fn(); results.push({ name, ok: true }); pass++; }
		catch (e) { results.push({ name, ok: false, err: e.message }); fail++; }
	}
	const out = document.getElementById('results');
	out.innerHTML = '<h2>' + pass + ' 通过 / ' + fail + ' 失败（共 ' + tests.length + '）</h2>' +
		results.map(r => '<div class="' + (r.ok ? 'pass' : 'fail') + '">' +
			(r.ok ? '✓ ' : '✗ ') + r.name + (r.err ? ' — ' + r.err : '') + '</div>').join('');
	document.title = (fail === 0 ? 'ALL PASS' : 'FAIL ' + fail) + ' - ARCANUM Tests';
	console.log('Tests:', pass, 'pass,', fail, 'fail');
})();