/* ARCANUM（空想对决）引擎核心：常量、工具、对局状态工厂。
 * 本文件及 engine/ 下所有文件不依赖 DOM，可独立单元测试。 */
(function () {
	'use strict';
	const MD = {};
	window.MD = MD;

	MD.COLORS = ['W', 'U', 'B', 'R', 'G'];
	MD.COLOR_NAMES = { W: '白', U: '蓝', B: '黑', R: '红', G: '绿', C: '无色' };
	MD.COLOR_ICONS = { W: '☀', U: '💧', B: '☠', R: '🔥', G: '🌲', C: '◇' };

	// 回合 12 步骤（见 docs/rules.md）
	MD.STEPS = ['untap', 'upkeep', 'draw', 'main1', 'combat_begin',
		'attackers', 'blockers', 'damage', 'combat_end', 'main2', 'end', 'cleanup'];
	MD.STEP_NAMES = {
		untap: '重置', upkeep: '维持', draw: '抽牌', main1: '行动阶段一',
		combat_begin: '战斗开始', attackers: '宣告攻击者', blockers: '宣告阻挡者',
		damage: '战斗伤害', combat_end: '战斗结束', main2: '行动阶段二',
		end: '结束步骤', cleanup: '清理'
	};
	MD.MAIN_STEPS = ['main1', 'main2'];

	MD.KEYWORDS = {
		flying: '飞行', reach: '延势', defender: '守军', haste: '敏捷',
		vigilance: '警戒', trample: '践踏', lifelink: '系命', deathtouch: '死触'
	};

	// ---- 卡牌注册表（数据驱动，见 js/data/cards.js）----
	MD.cards = {};
	MD.registerCard = function (def) { MD.cards[def.id] = def; };
	MD.def = function (id) { return MD.cards[id]; };

	// ---- 工具 ----
	let uidSeq = 0;
	MD.newUid = function () { return ++uidSeq; };
	MD.shuffle = function (arr) {
		for (let i = arr.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[arr[i], arr[j]] = [arr[j], arr[i]];
		}
		return arr;
	};
	MD.makeCard = function (defId) { return { uid: MD.newUid(), defId }; };
	MD.log = function (st, msg) {
		st.log.push(msg);
		if (st.log.length > 400) st.log.shift();
	};

	// ---- 永久物查找 ----
	MD.findPerm = function (st, uid) {
		for (const p of st.players) {
			const perm = p.battlefield.find(x => x.uid === uid);
			if (perm) return { perm, owner: p };
		}
		return null;
	};
	MD.allCreatures = function (st) {
		const out = [];
		for (const p of st.players)
			for (const perm of p.battlefield)
				if (MD.permDef(perm).type === 'creature') out.push(perm);
		return out;
	};
	MD.permDef = function (perm) { return MD.cards[perm.defId]; };
	MD.makePerm = function (card, controller) {
		return {
			uid: card.uid, defId: card.defId, controller,
			tapped: false, damage: 0, dtMark: false, pumps: [], sick: true
		};
	};

	// ---- 玩家与对局状态 ----
	function newPlayer(name) {
		return {
			name, life: 20, library: [], hand: [], battlefield: [],
			graveyard: [], exile: [], mana: { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 },
			landPlayed: false, mulligans: 0
		};
	}
	MD.emptyMana = function (p) {
		for (const c of ['W', 'U', 'B', 'R', 'G', 'C']) p.mana[c] = 0;
	};
	MD.totalMana = function (p) {
		return ['W', 'U', 'B', 'R', 'G', 'C'].reduce((s, c) => s + p.mana[c], 0);
	};

	// deckA/deckB: 卡牌定义 id 数组（各 60 张）
	MD.newGame = function (deckA, deckB, nameA, nameB) {
		const st = {
			players: [newPlayer(nameA || '玩家一'), newPlayer(nameB || '玩家二')],
			first: Math.random() < 0.5 ? 0 : 1,
			active: 0, turnNumber: 0, stepIndex: -1,
			stack: [], priority: 0, passed: [false, false],
			waitingFor: { type: 'mulligan', player: 0 },
			attackers: [], blocks: {}, pendingCast: null,
			manaTaps: [],
			fxMode: false, combatFx: null,
			over: null, log: []
		};
		st.players[0].library = MD.shuffle(deckA.map(MD.makeCard));
		st.players[1].library = MD.shuffle(deckB.map(MD.makeCard));
		for (const p of st.players) MD.drawCards(st, p, 7, true);
		MD.log(st, '对局开始，' + st.players[st.first].name + ' 先手（先手第一回合跳过抽牌）。');
		return st;
	};

	// 抽牌；opening=true 时不判牌库耗尽（开局不会触发）
	MD.drawCards = function (st, p, n, opening) {
		for (let i = 0; i < n; i++) {
			if (p.library.length === 0) {
				if (!opening && !st.over) {
					const winner = 1 - st.players.indexOf(p);
					st.over = { winner, reason: p.name + ' 的牌库已耗尽' };
					st.waitingFor = { type: 'gameOver' };
					MD.log(st, p.name + ' 试图从空牌库抽牌，输掉对局！');
				}
				return;
			}
			p.hand.push(p.library.shift());
		}
	};

	MD.step = function (st) { return MD.STEPS[st.stepIndex] || '(调度)'; };
	MD.playerIdx = function (st, p) { return st.players.indexOf(p); };
})();