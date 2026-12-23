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
		['牌库构成：每副预组 60 张，同名非地≤4', () => {
			for (const key of Object.keys(ARC.DECKS)) {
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
		}],
		['先攻在防守方同样成立：阻挡者先出手，普通攻击者还没打就被杀', () => {
			const st = setup();
			const bear = putPerm(st, st.active, 'g_bear');      // 2/2 无先攻
			const duel = putPerm(st, 1 - st.active, 'w_duelist'); // 2/2 先攻
			attackMode(st);
			ARC.toggleAttacker(st, bear.uid);
			ARC.confirmAttackers(st); passBoth(st);
			ARC.assignBlock(st, duel.uid, bear.uid);
			ARC.confirmBlockers(st); passBoth(st);
			assert(!ARC.findPerm(st, bear.uid), '先攻阻挡者第一轮出手，灰熊被 2 点伤害杀死');
			assert(ARC.findPerm(st, duel.uid), '剑客存活：第二轮已没有攻击者');
			eq(duel.damage, 0, '先攻阻挡者不吃反击');
		}],
		['演出模式：先攻阻挡者的第一轮演出只有反击这一击', () => {
			const st = setup(); st.fxMode = true;
			const bear = putPerm(st, st.active, 'g_bear');
			const duel = putPerm(st, 1 - st.active, 'w_duelist');
			attackMode(st);
			ARC.toggleAttacker(st, bear.uid);
			ARC.confirmAttackers(st); passBoth(st);
			ARC.assignBlock(st, duel.uid, bear.uid);
			ARC.confirmBlockers(st); passBoth(st);
			eq(ARC.step(st), 'first_damage', '应停在先攻伤害步骤');
			eq(st.waitingFor.type, 'combatFx', '演出窗口打开');
			eq(st.combatFx.hits.map(h => h.kind).join(','), 'riposte', '计划里只有阻挡者反击');
			eq(bear.damage, 0, '演出期间伤害尚未落地');
			assert(ARC.resolveCombatFx(st).ok);
			assert(!ARC.findPerm(st, bear.uid), '灰熊第一轮就被杀死');
			eq(duel.damage, 0, '剑客不吃反击');
			eq(ARC.step(st), 'combat_end', '攻击者已离场，正常伤害轮自动跳过');
		}],
		['分轮计划：攻击者无先攻而阻挡者有先攻时，第一轮只有阻挡者的反击', () => {
			const st = setup();
			const bear = putPerm(st, st.active, 'g_bear');
			const duel = putPerm(st, 1 - st.active, 'w_duelist');
			st.attackers = [bear.uid];
			st.blocks = {}; st.blocks[bear.uid] = [duel.uid];
			const first = ARC.planCombatDamage(st, 'first');
			const second = ARC.planCombatDamage(st, 'normal');
			eq(first.hits.length, 1, '第一轮只有一击');
			eq(first.hits[0].kind, 'riposte', '出手的是阻挡者的反击');
			eq(first.hits[0].src, duel.uid);
			eq(second.hits.length, 1, '第二轮只剩攻击者的分配');
			eq(second.hits[0].kind, 'clash');
			eq(ARC.planCombatDamage(st, 'all').hits.length, 2, '不分轮时两侧都算');
		}],
		['先攻阻挡者杀不死对手时，第二轮仍会被打（先攻不是免伤）', () => {
			const st = setup();
			const beast = putPerm(st, st.active, 'g_beast');      // 4/4 践踏
			const duel = putPerm(st, 1 - st.active, 'w_duelist'); // 2/2 先攻
			attackMode(st);
			ARC.toggleAttacker(st, beast.uid);
			ARC.confirmAttackers(st); passBoth(st);
			ARC.assignBlock(st, duel.uid, beast.uid);
			ARC.confirmBlockers(st); passBoth(st);
			eq(beast.damage, 2, '第一轮吃到先攻的 2 点');
			assert(ARC.findPerm(st, beast.uid), '4/4 扛得住，进第二轮');
			assert(!ARC.findPerm(st, duel.uid), '第二轮被 4 点伤害打死');
		}],
		['0 攻击力的攻击者不会吞掉先攻阻挡者的反击', () => {
			const st = setup();
			const limp = putPerm(st, st.active, 'g_bear', { pumps: [{ p: -2, t: 0 }] }); // 0/2
			const duel = putPerm(st, 1 - st.active, 'w_duelist');
			attackMode(st);
			ARC.toggleAttacker(st, limp.uid);
			ARC.confirmAttackers(st); passBoth(st);
			ARC.assignBlock(st, duel.uid, limp.uid);
			ARC.confirmBlockers(st); passBoth(st);
			assert(!ARC.findPerm(st, limp.uid), '阻挡者的先攻照常结算');
			eq(duel.damage, 0, '0 攻击力的攻击者造不出伤害');
		}],
		['连击进攻 vs 先攻阻挡：第一轮双方都出手，进攻方撑不到第二轮', () => {
			const st = setup();
			const twin = putPerm(st, st.active, 'r_twinblade');  // 2/2 连击
			const lance = putPerm(st, 1 - st.active, 'w_lancer'); // 3/3 先攻
			attackMode(st);
			ARC.toggleAttacker(st, twin.uid);
			ARC.confirmAttackers(st); passBoth(st);
			ARC.assignBlock(st, lance.uid, twin.uid);
			ARC.confirmBlockers(st); passBoth(st);
			assert(!ARC.findPerm(st, twin.uid), '连击者被先攻的 3 点在第一轮打死');
			eq(lance.damage, 2, '先攻阻挡者只挨第一轮那一次');
		}],
		['组牌校验：七副预组都合法、零警告，地数在建议区间', () => {
			eq(Object.keys(ARC.DECKS).length, 7, '预组数量');
			for (const key of Object.keys(ARC.DECKS)) {
				const v = ARC.validateDeck(ARC.DECKS[key].cards);
				assert(v.ok, key + ' 应合法：' + v.errors.join('；'));
				eq(v.stats.total, 60, key + ' 张数');
				assert(v.stats.lands >= ARC.LAND_SUGGEST[0] && v.stats.lands <= ARC.LAND_SUGGEST[1],
					key + ' 地数 ' + v.stats.lands + ' 超出建议区间');
				eq(v.warnings.length, 0, key + ' 不该有警告：' + v.warnings.join('；'));
				assert(v.stats.creatures > 0, key + ' 得有生物');
			}
			eq(ARC.validateDeck(ARC.DECKS.R.cards).stats.lands, 20, '纯红快攻是 20 地');
		}],
		['预组颜色闭合：咒语要的色，它的地都产得出', () => {
			for (const key of Object.keys(ARC.DECKS)) {
				const cards = ARC.DECKS[key].cards;
				const produced = new Set();
				for (const id of cards) {
					const d = ARC.def(id);
					if (d.type === 'land') for (const c in (d.tapMana || {})) produced.add(c);
				}
				for (const id of cards) {
					const d = ARC.def(id);
					if (d.type === 'land') continue;
					for (const c of (d.colors || []))
						assert(produced.has(c), key + ' 的【' + d.name + '】要 ' + c + ' 法力，这副牌的地不产');
				}
			}
		}],
		['卡牌数据自洽：91 张，颜色/费用/关键词/效果动作都对得上', () => {
			const ids = Object.keys(ARC.cards);
			// registerCard 会静默覆盖同名 id，所以总数就是重复 id 的哨兵；加卡时同步这个数字
			eq(ids.length, 91, '注册卡牌总数');
			const OPS = ['damage', 'damageAll', 'destroy', 'destroyAll', 'exile', 'bounce',
				'tap', 'counter', 'draw', 'gainLife', 'pump'];
			const TYPES = ['land', 'creature', 'instant', 'sorcery', 'enchantment', 'artifact'];
			for (const id of ids) {
				const d = ARC.def(id);
				assert(TYPES.includes(d.type), id + ' 类型非法：' + d.type);
				assert(d.name && d.text, id + ' 要有中文名与规则叙述');
				for (const k of (d.keywords || [])) assert(ARC.KEYWORDS[k], id + ' 未知关键词 ' + k);
				const cost = ARC.normCost(d.cost);
				if (d.type !== 'land') {
					const paid = ARC.COLORS.filter(c => cost[c] > 0).sort().join('');
					eq((d.colors || []).slice().sort().join(''), paid, id + ' 的 colors 要与费用里的指定色一致');
				}
				if (d.type === 'creature')
					assert(Number.isFinite(d.power) && Number.isFinite(d.toughness), id + ' 生物要有攻防');
				for (const eff of (d.effects || [])) assert(OPS.includes(eff.op), id + ' 未知效果动作 ' + eff.op);
				// 进场触发结算时不传目标（stack.js 里 t = null），所以不能带 target
				for (const eff of (d.etbEffects || [])) {
					assert(OPS.includes(eff.op), id + ' 未知进场动作 ' + eff.op);
					assert(!eff.target, id + ' 的进场触发不能需要目标');
				}
				for (const c in (d.tapMana || {}))
					assert(ARC.COLORS.includes(c) || c === 'C', id + ' 产费色非法 ' + c);
			}
		}],
		['组牌校验：张数不足/同名超限/未知 id 都能报出来', () => {
			const short = ARC.validateDeck(ARC.DECKS.RG.cards.slice(0, 40));
			assert(!short.ok && short.errors.some(e => e.indexOf('60') >= 0), '缺牌要报错');
			const over = ARC.validateDeck(ARC.DECKS.RG.cards.slice(0, 56).concat(['r_bolt', 'r_bolt', 'r_bolt', 'r_bolt']));
			assert(!over.ok && over.errors.some(e => e.indexOf('熔岩箭') >= 0), '同名 8 张要报错');
			assert(ARC.validateDeck(['plains', 'no_such_card']).errors.some(e => e.indexOf('no_such_card') >= 0), '未知 id 要报错');
			assert(!ARC.validateDeck([]).ok, '空牌库要报错');
		}],
		['同名上限：基本地不限，其余最多 4 张', () => {
			eq(ARC.copyLimit(ARC.def('plains')), Infinity);
			eq(ARC.copyLimit(ARC.def('r_bolt')), 4);
			const onlyLands = new Array(60).fill('mountain');
			assert(ARC.validateDeck(onlyLands).ok, '60 张基本地不违反同名规则');
		}],
		['牌库画像：费用曲线与颜色分布', () => {
			const s = ARC.deckStats(['w_angel', 'r_bolt', 'plains', 'g_bear']);
			eq(s.lands, 1); eq(s.creatures, 2); eq(s.spells, 1);
			eq(s.curve[1], 1, '熔岩箭在 1 费格');
			eq(s.curve[5], 1, '苍穹天使在 5 费格');
			eq(s.avgCost, 2.67, '三张咒语平均费用');
			eq(s.colors.W, 1); eq(s.colors.R, 1); eq(s.colors.U, 0, '地不计入颜色分布');
		}],
		['牌库画像：7 费与 8 费归入 7+，未知卡名不计入费用', () => {
			const high = ['test_curve_seven', 'test_curve_eight'];
			const unknown = 'test_curve_eigth';
			assert([...high, unknown].every(id => !ARC.def(id)), '测试用卡名不能覆盖已有卡');
			try {
				high.forEach((id, i) => ARC.registerCard({
					id, type: 'creature', colors: [], cost: { g: 7 + i }
				}));
				const s = ARC.deckStats(['plains', 'r_bolt', ...high, unknown]);
				eq(Object.keys(s.curve).join(','), '0,1,2,3,4,5,6,7', '没有额外费用栏');
				eq(Object.values(s.curve).join(','), '0,1,0,0,0,0,0,2', '地与未知卡不进入费用曲线');
				eq(s.unknown.join(','), unknown, '保留拼错的卡名');
			} finally {
				for (const id of high) delete ARC.cards[id];
			}
		}],
		['导入：三种 JSON 写法解析为同一副牌', () => {
			const a = ARC.parseDeck('["plains","plains","island"]');
			const b = ARC.parseDeck('{"name":"测试","cards":["plains","plains","island"]}');
			const c = ARC.parseDeck('{"name":"测试","cards":{"plains":2,"island":1}}');
			eq(a.cards.join(','), 'plains,plains,island');
			eq(b.cards.join(','), a.cards.join(','));
			eq(c.cards.join(','), a.cards.join(','));
			eq(c.name, '测试', '名字要带出来');
			assert(!ARC.parseDeck('{oops').ok, '坏 JSON 报错而不是抛异常');
			assert(!ARC.parseDeck('{"plains":"two"}').ok, '张数非正整数要报错');
			assert(!ARC.parseDeck('{"cards":[1,2]}').ok, 'id 非字符串要报错');
			// 导出 → 导入 原样往返，且导出的是严格 JSON
			const json = ARC.exportDeck({ name: '我的牌库', cards: ARC.DECKS.RG.cards });
			JSON.parse(json);
			eq(ARC.parseDeck(json).cards.length, 60, '往返后张数不变');
			eq(ARC.parseDeck(json).name, '我的牌库');
			assert(ARC.deckListText({ cards: ['plains', 'plains', 'r_bolt'] }).indexOf('2 × 平原') === 0, '牌表按费用排序且带张数');
		}],
		['自动补牌：从空牌库补出合法 60 张', () => {
			const rand = () => 0; // 固定随机源，结果可复现
			const deck = ARC.autoFill([], { rand });
			eq(deck.length, 60);
			assert(ARC.validateDeck(deck).ok, '补出来的牌库应合法：' + ARC.validateDeck(deck).errors.join('；'));
			const count = ARC.tally(deck);
			for (const id in count) assert(count[id] <= ARC.copyLimit(ARC.def(id)), id + ' 超限');
			// 已有牌保留并被纳入颜色范围
			const half = ARC.autoFill(['w_angel'], { rand });
			eq(half[0], 'w_angel', '已有的牌不能被丢掉');
			eq(half.length, 60);
		}],
		// ---- v0.6 新卡 ----
		['多色卡：暮光誓骑要白+黑，单白地供不起', () => {
			const st = setup(); setStep(st, 'main1');
			const idx = st.active;
			for (let i = 0; i < 3; i++) putPerm(st, idx, 'plains');
			st.players[idx].battlefield.forEach(p => ARC.tapForMana(st, idx, p.uid));
			const oath = putHand(st, idx, 'wb_oath');
			assert(!ARC.canCast(st, idx, oath), '只有白法力时付不起 1WB');
			const swamp = putPerm(st, idx, 'swamp');
			ARC.tapForMana(st, idx, swamp.uid);
			assert(ARC.canCast(st, idx, oath), '补上黑法力就能施放');
			assert(ARC.startCast(st, idx, oath.uid).ok);
			passBoth(st);
			const f = ARC.findPerm(st, oath.uid);
			assert(f, '暮光誓骑进场');
			eq(ARC.effPower(st, f.perm), 2); eq(ARC.effToughness(st, f.perm), 3);
			assert(ARC.hasKw(f.perm, 'lifelink'), '带系命');
		}],
		['神器产无色：机枢核心 3 点无色付得起通用费用', () => {
			const st = setup(); setStep(st, 'main1');
			const idx = st.active;
			const core = putPerm(st, idx, 'a_engine');
			ARC.tapForMana(st, idx, core.uid);
			eq(st.players[idx].mana.C, 3, '核心产 3 点无色');
			const servo = putHand(st, idx, 'a_servo');
			assert(ARC.canCast(st, idx, servo), '1 点通用费用可以用无色付');
			assert(ARC.startCast(st, idx, servo.uid).ok);
			passBoth(st);
			const f = ARC.findPerm(st, servo.uid);
			assert(f && ARC.isArtifact(f.perm), '机枢仆从是神器生物');
			eq(st.players[idx].mana.C, 2, '付掉 1 点还剩 2 点');
		}],
		['新光环叠加：庇护法阵 +0/+2 与亡者契约 +2/+0', () => {
			const st = setup();
			const idx = st.active;
			const bear = putPerm(st, idx, 'g_bear');
			eq(ARC.effPower(st, bear), 2); eq(ARC.effToughness(st, bear), 2);
			putPerm(st, idx, 'w_ward');
			eq(ARC.effToughness(st, bear), 4, '庇护法阵 +0/+2');
			eq(ARC.effPower(st, bear), 2, '庇护法阵不加攻');
			putPerm(st, idx, 'b_pact2');
			eq(ARC.effPower(st, bear), 4, '亡者契约 +2/+0');
			const foe = putPerm(st, 1 - idx, 'g_bear');
			eq(ARC.effToughness(st, foe), 2, '对手的生物不吃我的光环');
		}],
		['缠藤束缚：绿色也能横置目标生物，但不能打脸', () => {
			const st = setup(); setStep(st, 'main1');
			const idx = st.active;
			putPerm(st, idx, 'forest'); putPerm(st, idx, 'forest');
			st.players[idx].battlefield.forEach(p => ARC.tapForMana(st, idx, p.uid));
			const beast = putPerm(st, 1 - idx, 'g_beast');
			const vines = putHand(st, idx, 'g_vines');
			assert(ARC.startCast(st, idx, vines.uid).ok);
			eq(st.waitingFor.type, 'target', '需要选目标');
			assert(!ARC.chooseTarget(st, { kind: 'player', player: 1 - idx }).ok, '目标是生物，不能打脸');
			assert(ARC.chooseTarget(st, { kind: 'perm', uid: beast.uid }).ok);
			passBoth(st);
			assert(beast.tapped, '目标被横置');
			assert(st.players[idx].graveyard.some(g => g.defId === 'g_vines'), '结算后进坟墓场');
		}],
		['谜雾斯芬克斯：飞行 + 进场抽 1', () => {
			const st = setup(); setStep(st, 'main1');
			const idx = st.active;
			for (let i = 0; i < 4; i++) putPerm(st, idx, 'island');
			putPerm(st, idx, 'swamp');
			st.players[idx].battlefield.forEach(p => ARC.tapForMana(st, idx, p.uid));
			const sph = putHand(st, idx, 'ub_sphinx');
			const before = st.players[idx].hand.length;
			assert(ARC.startCast(st, idx, sph.uid).ok, '4 海岛 + 1 沼泽够付 3UB');
			passBoth(st);
			const f = ARC.findPerm(st, sph.uid);
			assert(f, '斯芬克斯进场');
			assert(ARC.hasKw(f.perm, 'flying'), '带飞行');
			eq(ARC.effPower(st, f.perm), 4);
			eq(st.players[idx].hand.length, before, '施放掉 1 张、进场抽回 1 张');
		}],
		// ---- AI 决策 ----
		['AI 起手：只有地会调度，牌力正常就保留', () => {
			const st = ARC.newGame(ARC.DECKS.RG.cards, ARC.DECKS.WU.cards);
			st.players[0].hand = ['mountain', 'mountain', 'mountain', 'mountain', 'mountain', 'mountain', 'mountain'].map(ARC.makeCard);
			assert(!ARC.ai.keepHand(st, 0), '7 张全地应重洗');
			st.players[0].hand = ['mountain', 'forest', 'r_bolt', 'g_bear', 'g_beast', 'r_dragon', 'mountain'].map(ARC.makeCard);
			assert(ARC.ai.keepHand(st, 0), '3 地 4 咒语应保留');
			st.players[0].hand = ['r_bolt', 'g_bear', 'g_beast'].map(ARC.makeCard);
			assert(!ARC.ai.keepHand(st, 0), '一张地都没有应重洗');
		}],
		['AI 有优先权：先下地，没事做才让过', () => {
			const st = setup(); setStep(st, 'main1');
			const idx = st.active;
			st.players[idx].hand = [ARC.makeCard('mountain')];
			eq(ARC.ai.step(st), '下地：山脉');
			assert(st.players[idx].battlefield.some(p => p.defId === 'mountain'), '地要真的进场');
			st.players[idx].hand = [];
			eq(ARC.ai.step(st), '让过');
		}],
		['AI 会反击对手的大咒语，不浪费在小咒语上', () => {
			const st = setup(); setStep(st, 'main1');
			const idx = 1 - st.active; // 模拟响应窗口：非行动方拿到优先权
			st.waitingFor = { type: 'priority', player: idx };
			st.players[idx].battlefield.push(ARC.makePerm(ARC.makeCard('island'), idx));
			st.players[idx].battlefield.push(ARC.makePerm(ARC.makeCard('island'), idx));
			const serpent = ARC.makeCard('u_serpent');
			st.stack.push({ uid: serpent.uid, defId: 'u_serpent', controller: st.active, targets: [] });
			putHand(st, idx, 'u_counter');
			ARC.ai.step(st);
			const top = st.stack[st.stack.length - 1];
			eq(top.defId, 'u_counter', '应把反击放上堆叠');
			eq(top.targets[0].kind, 'spell');
			eq(top.targets[0].uid, serpent.uid, '目标应是那条 6 费蛇');
			// 换成 1 费小咒语：不值得交反击
			st.stack.length = 0;
			st.stack.push({ uid: 999, defId: 'w_heal', controller: st.active, targets: [] });
			ARC.emptyMana(st.players[idx]);
			st.players[idx].battlefield.forEach(p => { p.tapped = false; });
			st.players[idx].hand = [ARC.makeCard('u_counter')];
			ARC.ai.step(st);
			assert(!st.stack.some(s => s.defId === 'u_counter'), '1 费咒语不该吃反击');
		}],
		['AI 攻击：对方空场就全上，明显白送就不打', () => {
			const st = setup();
			const idx = st.active;
			putPerm(st, idx, 'g_bear');
			putPerm(st, idx, 'g_beast');
			attackMode(st);
			eq(ARC.ai.step(st), '宣告 2 个攻击者');
			passBoth(st);                    // → 阻挡步骤
			ARC.confirmBlockers(st);         // 无人阻挡
			passBoth(st);                    // → 先攻伤害（无人）→ 战斗伤害
			eq(st.players[1 - idx].life, 14, '2/2 + 4/4 打脸共 6 点');
			const st2 = setup();
			putPerm(st2, st2.active, 'r_goblin');
			putPerm(st2, 1 - st2.active, 'g_colossus');
			attackMode(st2);
			eq(ARC.ai.step(st2), '不攻击');
			eq(st2.attackers.length, 0);
		}],
		['AI 阻挡：换得动才挡，白死不放手', () => {
			const st = setup();
			const me = 1 - st.active;
			const angel = putPerm(st, st.active, 'w_angel');   // 4/4 飞行，大威胁
			const pawn = putPerm(st, st.active, 'r_warrior');  // 2/1
			const spider = putPerm(st, me, 'g_spider');        // 2/3 延势
			const rat = putPerm(st, me, 'b_rat');              // 1/1 死触，挡不了飞行
			st.attackers = [angel.uid, pawn.uid]; st.blocks = {};
			st.waitingFor = { type: 'blockers', player: me };
			eq(ARC.ai.step(st), '用 2 个生物阻挡');
			assert(st.blocks[angel.uid].includes(spider.uid), '延势蜘蛛去挡天使');
			assert(!st.blocks[angel.uid].includes(rat.uid), '1/1 死触挡不了飞行');
			assert(st.blocks[pawn.uid].includes(rat.uid), '死触鼠换掉 2/1');
		}],
		['AI 认得先攻：换不掉的先攻阻挡者不打，没有先攻的同样局面可以换', () => {
			const st = setup();
			const idx = st.active;
			putPerm(st, idx, 'g_bear');         // 我方 2/2 无先攻
			putPerm(st, 1 - idx, 'w_duelist');  // 2/2 先攻：换得掉
			putPerm(st, 1 - idx, 'w_lancer');   // 3/3 先攻：换不掉，还会先手把我打死
			attackMode(st);
			eq(ARC.ai.step(st), '不攻击', '对面有先攻阻挡者能白吃我，就别冲');
			const st2 = setup();
			const j = st2.active;
			putPerm(st2, j, 'g_bear');
			putPerm(st2, 1 - j, 'g_bear');      // 2/2 无先攻：换得掉
			putPerm(st2, 1 - j, 'g_spider');    // 2/3 无先攻：打得死我但我要的就是交换
			attackMode(st2);
			eq(ARC.ai.step(st2), '宣告 1 个攻击者', '没有先攻时同一副牌力对比是可接受的交换');
		}],
		['AI 自对弈：自动打完能分出胜负，且不会卡死', () => {
			const st = ARC.newGame(ARC.DECKS.RG.cards.slice(), ARC.DECKS.WU.cards.slice());
			let rounds = 0;
			while (!st.over && rounds++ < 800) {
				const acted = ARC.ai.run(st, null);
				assert(acted.length > 0 || st.over,
					'AI 卡在第 ' + st.turnNumber + ' 回合的 ' + st.waitingFor.type);
			}
			assert(st.over, '800 次行动内应结束，实际停在第 ' + st.turnNumber + ' 回合');
			assert([0, 1, 'draw'].includes(st.over.winner), '胜负判定合法');
		}],
		['AI 自对弈：七副预组都能自动打完，不卡死', () => {
			for (const key of Object.keys(ARC.DECKS)) {
				const st = ARC.newGame(ARC.DECKS[key].cards.slice(), ARC.DECKS.WU.cards.slice());
				let rounds = 0;
				while (!st.over && rounds++ < 800) {
					const acted = ARC.ai.run(st, null);
					assert(acted.length > 0 || st.over,
						key + ' 卡在第 ' + st.turnNumber + ' 回合的 ' + st.waitingFor.type);
				}
				assert(st.over, key + ' 应在 800 次行动内结束');
				assert([0, 1, 'draw'].includes(st.over.winner), key + ' 胜负判定合法');
			}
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
