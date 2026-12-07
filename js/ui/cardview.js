/* 共享视图原语：卡牌外观（原创秘仪纹章、费用符号、配色）——只读引擎数据、只产 HTML 字符串。
 * 对局界面（js/ui/ui.js）与牌库编辑器（js/ui/deckeditor.js）都用这里，避免两套卡面长得不一样。
 * 注意：这里放的是"怎么看一张牌"，不是规则；规则一律在 js/engine/ 里。 */
(function () {
	'use strict';
	const ARC = window.ARC;
	const VIEW = {};
	ARC.view = VIEW;

	// 卡牌边框色 / 纹章字符（单色牌用本族符号，多色与地用通用星芒）
	const FRAME = { W: '#d8c890', U: '#4aa3ff', B: '#a06ad8', R: '#d4482e', G: '#58a05c', C: '#9a9a9a' };
	const RUNE = { W: '✶', U: '≋', B: '☍', R: '△', G: '❋', C: '◇' };
	VIEW.FRAME = FRAME;
	VIEW.RUNE = RUNE;

	VIEW.esc = function (s) {
		return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
	};
	VIEW.frameColor = function (d) {
		if (d.type === 'land' || !d.colors || d.colors.length !== 1) return FRAME.C;
		return FRAME[d.colors[0]] || FRAME.C;
	};
	VIEW.hash = function (s) {
		let h = 2166136261;
		for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
		return h >>> 0;
	};
	// 原创秘仪纹章：由卡牌 id 确定性生成的几何法阵（不含任何现成卡图）
	VIEW.sigilSvg = function (d) {
		const h = VIEW.hash(d.id);
		const col = VIEW.frameColor(d);
		const n = 3 + (h % 4);
		const rot = (h % 360) * Math.PI / 180;
		const rays = 6 + ((h >> 5) % 6);
		let poly = '';
		for (let i = 0; i < n; i++) {
			const a = rot + i * 2 * Math.PI / n;
			poly += (50 + 15 * Math.cos(a)).toFixed(1) + ',' + (31 + 15 * Math.sin(a)).toFixed(1) + ' ';
		}
		let lines = '';
		for (let i = 0; i < rays; i++) {
			const a = rot + i * 2 * Math.PI / rays;
			lines += '<line x1="' + (50 + 24 * Math.cos(a)).toFixed(1) + '" y1="' + (31 + 24 * Math.sin(a)).toFixed(1) +
				'" x2="' + (50 + 28 * Math.cos(a)).toFixed(1) + '" y2="' + (31 + 28 * Math.sin(a)).toFixed(1) +
				'" stroke="' + col + '" stroke-opacity=".45" stroke-width=".7"/>';
		}
		const rune = (d.colors && d.colors.length === 1) ? RUNE[d.colors[0]] : '✦';
		return '<svg viewBox="0 0 100 62" preserveAspectRatio="xMidYMid meet" aria-hidden="true">' +
			'<circle cx="50" cy="31" r="24" fill="none" stroke="' + col + '" stroke-opacity=".55" stroke-width="1"/>' +
			'<circle cx="50" cy="31" r="19" fill="none" stroke="' + col + '" stroke-opacity=".3" stroke-width=".6" stroke-dasharray="2 3"/>' +
			lines +
			'<polygon points="' + poly.trim() + '" fill="' + col + '" fill-opacity=".14" stroke="' + col + '" stroke-opacity=".85" stroke-width=".8"/>' +
			'<text x="50" y="36" text-anchor="middle" font-size="13" fill="' + col + '" fill-opacity=".95" font-family="Georgia,serif">' + rune + '</text>' +
			'</svg>';
	};
	VIEW.costHtml = function (cost) {
		const c = ARC.normCost(cost);
		let s = c.g ? '<span class="pip pip-g">' + c.g + '</span>' : '';
		for (const col of ARC.COLORS)
			for (let i = 0; i < c[col]; i++) s += '<span class="pip pip-' + col + '">' + col + '</span>';
		return s || '<span class="pip pip-g">0</span>';
	};
	VIEW.colorClass = function (d) {
		if (d.type === 'land') return 'cC';
		if (!d.colors || d.colors.length === 0) return 'cC';
		if (d.colors.length > 1) return 'cC';
		return 'c' + d.colors[0];
	};
	// 类型行文案：生物带攻防，神器/结界/地给出类别
	VIEW.typeLine = function (d) {
		const t = { land: '地', creature: '生物', instant: '瞬间', sorcery: '法术', enchantment: '结界', artifact: '神器' };
		let s = (d.artifact ? '神器 · ' : '') + (t[d.type] || d.type);
		if (d.type === 'land') s += d.basic ? ' · 基本地' : '';
		if (d.keywords && d.keywords.length) s += ' · ' + d.keywords.map(k => ARC.KEYWORDS[k] || k).join('·');
		return s;
	};
	// 完整卡面（编辑器/预览用；对局内的横置、受伤、选中态由 ui.js 自己加类名）
	VIEW.defCardHtml = function (d, extraCls) {
		return '<div class="card ' + VIEW.colorClass(d) + (extraCls ? ' ' + extraCls : '') + '">' +
			'<div class="crown"><span class="cname">' + VIEW.esc(d.name) + '</span>' +
			(d.type !== 'land' ? '<span class="ccost">' + VIEW.costHtml(d.cost) + '</span>' : '') + '</div>' +
			'<div class="art">' + VIEW.sigilSvg(d) + '</div>' +
			'<div class="typeline"><span>' + VIEW.esc(VIEW.typeLine(d)) + '</span><span class="setglyph">✦</span></div>' +
			'<div class="ctext">' + VIEW.esc(d.text || '') + '</div>' +
			(d.type === 'creature' ? '<div class="cpt"><span class="cp">' + d.power + '</span><span class="pslash">/</span><span class="ct">' + d.toughness + '</span></div>' : '') +
			'</div>';
	};
})();
