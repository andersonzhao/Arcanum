/* 牌库构筑规则：统计、校验、导入导出、自动补牌。
 * 与 engine/ 其他文件一样是纯逻辑——不碰 DOM，牌库编辑器（js/ui/deckeditor.js）
 * 与单元测试共用同一套判定，避免"编辑器说合法、引擎玩起来非法"。 */
(function () {
	'use strict';
	const ARC = window.ARC;

	ARC.DECK_SIZE = 60;
	ARC.LAND_SUGGEST = [20, 26]; // 建议地带，超出只给提示不算错误

	// 同名卡最多 4 张；基本地不限（def.basic 由 js/data/cards.js 声明）
	ARC.copyLimit = function (def) {
		return def && def.basic ? Infinity : 4;
	};

	// id 数组 → { id: 张数 }
	ARC.tally = function (ids) {
		const count = {};
		for (const id of ids) count[id] = (count[id] || 0) + 1;
		return count;
	};

	// 总费用：{ g, W, U, ... } 之和
	ARC.cmc = function (def) {
		if (!def || def.type === 'land') return 0;
		const c = ARC.normCost(def.cost);
		return c.g + c.W + c.U + c.B + c.R + c.G;
	};

	// 牌库画像：数量、类型、法力曲线、颜色分布、平均费用
	ARC.deckStats = function (ids) {
		const s = {
			total: ids.length, lands: 0, creatures: 0, spells: 0, other: 0,
			nonbasic: 0, curve: {}, colors: {}, avgCost: 0, unknown: []
		};
		for (let i = 0; i <= 7; i++) s.curve[i] = 0;
		for (const c of ARC.COLORS) s.colors[c] = 0;
		let costSum = 0, costN = 0;
		for (const id of ids) {
			const d = ARC.def(id);
			if (!d) { s.unknown.push(id); continue; }
			if (d.type === 'land') {
				s.lands++;
				if (!d.basic) s.nonbasic++;
			} else if (d.type === 'creature') s.creatures++;
			else if (d.type === 'instant' || d.type === 'sorcery') s.spells++;
			else s.other++;
			if (d.type !== 'land') {
				const cmc = ARC.cmc(d);
				s.curve[Math.min(7, cmc)]++;
				costSum += cmc; costN++;
				for (const c of (d.colors || [])) s.colors[c]++;
			}
		}
		s.avgCost = costN ? Math.round(costSum / costN * 100) / 100 : 0;
		return s;
	};

	// 校验：errors 阻断开局，warnings 只提示
	ARC.validateDeck = function (ids, opts) {
		opts = opts || {};
		const size = opts.size || ARC.DECK_SIZE;
		const errors = [], warnings = [];
		if (!Array.isArray(ids) || !ids.length) {
			return { ok: false, errors: ['牌库为空'], warnings, stats: ARC.deckStats([]) };
		}
		const stats = ARC.deckStats(ids);
		for (const id of stats.unknown) errors.push('未注册的卡牌 id：' + id);
		if (stats.total !== size) errors.push('需要 ' + size + ' 张，当前 ' + stats.total + ' 张');
		const count = ARC.tally(ids);
		for (const id in count) {
			const d = ARC.def(id);
			if (d && count[id] > ARC.copyLimit(d))
				errors.push('【' + d.name + '】超出上限：' + count[id] + ' 张（同名最多 ' + ARC.copyLimit(d) + ' 张）');
		}
		if (!errors.length) {
			if (stats.lands < ARC.LAND_SUGGEST[0]) warnings.push('地只有 ' + stats.lands + ' 张，建议 ' + ARC.LAND_SUGGEST.join('~') + ' 张');
			if (stats.lands > ARC.LAND_SUGGEST[1]) warnings.push('地有 ' + stats.lands + ' 张，偏多（建议 ' + ARC.LAND_SUGGEST.join('~') + ' 张）');
			if (stats.creatures === 0) warnings.push('牌库里没有生物，只能靠咒语取胜');
			if (stats.avgCost > 4) warnings.push('平均费用 ' + stats.avgCost + ' 偏高，容易卡手');
			if (stats.nonbasic > 0) warnings.push('含 ' + stats.nonbasic + ' 张非基本地，注意其产出可能不稳定');
		}
		return { ok: errors.length === 0, errors, warnings, stats };
	};

	// 自动补牌：先补地到目标比例，再从"已有颜色范围内"的卡池里挑咒语。
	// rand 可注入，便于单测复现；遵守 copyLimit，凑不满时放宽到全卡池。
	ARC.autoFill = function (ids, opts) {
		opts = opts || {};
		const rand = opts.rand || Math.random;
		const size = opts.size || ARC.DECK_SIZE;
		const landRatio = opts.landRatio == null ? 0.4 : opts.landRatio;
		const out = ids.filter(id => ARC.def(id)).slice();
		const targetLands = Math.min(size, Math.round(size * landRatio));

		const all = Object.values(ARC.cards);
		const basics = all.filter(d => d.basic);
		const nonland = all.filter(d => d.type !== 'land');

		// 颜色锁定：取牌库里已有咒语的颜色；空牌库则随机取一色对
		const palette = new Set();
		for (const id of out) {
			const d = ARC.def(id);
			if (d.type !== 'land') (d.colors || []).forEach(c => palette.add(c));
		}
		if (!palette.size) {
			const pair = [['W', 'U'], ['R', 'G'], ['W', 'B'], ['U', 'B'], ['G', 'W'], ['R', 'G']][Math.floor(rand() * 6) % 6];
			pair.forEach(c => palette.add(c));
		}
		const within = pool => pool.filter(d => (d.colors || []).every(c => palette.has(c)));

		function pickAdd(pool, count) {
			// count 张，遵守同名上限；三选一取费用最低者（保证曲线不飙）
			const have = ARC.tally(out);
			for (let i = 0; i < count; i++) {
				const legal = pool.filter(d => (have[d.id] || 0) < ARC.copyLimit(d));
				if (!legal.length) return false;
				let best = legal[Math.floor(rand() * legal.length)];
				for (let k = 0; k < 2; k++) {
					const alt = legal[Math.floor(rand() * legal.length)];
					if (ARC.cmc(alt) < ARC.cmc(best)) best = alt;
				}
				out.push(best.id);
				have[best.id] = (have[best.id] || 0) + 1;
			}
			return true;
		}

		const lands = out.filter(id => ARC.def(id).type === 'land').length;
		if (lands < targetLands) pickAdd(within(basics).length ? within(basics) : basics, targetLands - lands);
		let fill = within(nonland);
		if (!pickAdd(fill.length ? fill : nonland, size - out.length)) {
			pickAdd(nonland, size - out.length); // 颜色放宽后再补一次
			if (out.length > size) out.length = size;
		}
		return out;
	};

	// 导入：接受 ["id",…]、{name, cards:[…]}、{name, cards:{id: 张数}}、{id: 张数} 四种写法
	ARC.parseDeck = function (text) {
		let data;
		try { data = JSON.parse(text); } catch (e) {
			return { ok: false, error: '不是合法的 JSON：' + e.message };
		}
		const cards = [];
		function fromList(list) {
			for (const id of list) {
				if (typeof id !== 'string') return '牌库条目必须是卡牌 id 字符串';
				cards.push(id);
			}
			return null;
		}
		function fromMap(map) {
			for (const id in map) {
				const n = Number(map[id]);
				if (!Number.isInteger(n) || n <= 0) return id + ' 的张数必须是正整数';
				for (let i = 0; i < n; i++) cards.push(id);
			}
			return null;
		}
		let err = null, name = '';
		if (Array.isArray(data)) err = fromList(data);
		else if (data && typeof data === 'object') {
			name = typeof data.name === 'string' ? data.name : '';
			if (Array.isArray(data.cards)) err = fromList(data.cards);
			else if (data.cards && typeof data.cards === 'object') err = fromMap(data.cards);
			else err = fromMap(data); // 顶层直接就是 {id: 张数}
		} else err = '无法识别的牌库格式';
		if (!err) err = cards.length ? null : '牌库为空（应为 id 数组、{cards:[…]} 或 {id: 张数}）';
		if (err) return { ok: false, error: err };
		return { ok: true, name, cards };
	};

	// 导出：严格 JSON，能被 parseDeck 原样读回（不要在这里塞注释）
	ARC.exportDeck = function (deck) {
		return JSON.stringify({
			name: deck.name || '未命名牌库',
			size: deck.cards.length,
			cards: ARC.tally(deck.cards)
		}, null, 2);
	};

	// 人类可读牌表（按费用排序），用于展示与贴到 issue 里
	ARC.deckListText = function (deck) {
		const count = ARC.tally(deck.cards);
		const byCost = (id) => { const d = ARC.def(id); return d ? ARC.cmc(d) : -1; };
		const ids = Object.keys(count).sort((a, b) => byCost(a) - byCost(b) || String(a).localeCompare(String(b)));
		return ids.map(id => {
			const d = ARC.def(id);
			return count[id] + ' × ' + (d ? d.name : '未知卡牌 ' + id) + '（' + id + '）';
		}).join('\n');
	};
})();
