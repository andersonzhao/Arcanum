/* 牌库编辑器：浏览卡池、组牌、校验、导入导出、保存到本地。
 * 这里只做"输入与展示"，一切判定（合法与否、曲线、补牌算法）都调用 js/engine/deck.js，
 * 所以编辑器里显示"合法"的牌库，引擎一定也认。 */
(function () {
	'use strict';
	const ARC = window.ARC;
	const VIEW = ARC.view;
	const app = document.getElementById('app');
	let toastTimer = null;
	const toastEl = document.createElement('div');
	toastEl.id = 'toast';
	document.body.appendChild(toastEl);

	function toast(msg) {
		toastEl.textContent = msg;
		toastEl.classList.add('show');
		clearTimeout(toastTimer);
		toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2000);
	}
	const esc = VIEW.esc;

	// ---- 状态 ----
	let deck = { name: '我的牌库', cards: [] };
	let filter = { q: '', colors: [], type: 'all', kw: 'all', onlyLegal: false, sort: 'curve' };
	let preview = null;
	let dirty = false;

	const TYPE_NAMES = { all: '全部类型', land: '地', creature: '生物', instant: '瞬间', sorcery: '法术', enchantment: '结界', artifact: '神器' };

	function isType(d, t) {
		if (t === 'all') return true;
		if (t === 'artifact') return d.type === 'artifact' || d.artifact === true;
		return d.type === t;
	}
	function inDeck(id) { return deck.cards.filter(x => x === id).length; }
	function canAdd(id) {
		const d = ARC.def(id);
		if (!d) return '卡池里没有这张牌';
		if (deck.cards.length >= ARC.DECK_SIZE) return '牌库已经 ' + ARC.DECK_SIZE + ' 张，先删掉一些';
		if (inDeck(id) >= ARC.copyLimit(d)) return '【' + d.name + '】已达同名上限 ' + ARC.copyLimit(d) + ' 张';
		return null;
	}
	function add(id, n) {
		n = n || 1;
		for (let i = 0; i < n; i++) {
			const why = canAdd(id);
			if (why) { if (i === 0) toast(why); break; }
			deck.cards.push(id);
			preview = id;
			dirty = true;
		}
		render();
	}
	function remove(id) {
		const i = deck.cards.lastIndexOf(id);
		if (i >= 0) { deck.cards.splice(i, 1); dirty = true; render(); }
	}

	// ---- 卡池列表 ----
	function poolCards() {
		const q = filter.q.trim().toLowerCase();
		let list = Object.values(ARC.cards).filter(d => {
			if (q && (d.name + ' ' + d.id + ' ' + (d.text || '')).toLowerCase().indexOf(q) < 0) return false;
			if (!isType(d, filter.type)) return false;
			if (filter.kw !== 'all' && !(d.keywords || []).includes(filter.kw)) return false;
			const cols = d.colors || [];
			if (filter.colors.length) {
				// 勾"无色"只看没有颜色的牌（神器）；勾多个色则要求牌面同时含这些色
				if (filter.colors.includes('C')) { if (cols.length || filter.colors.length > 1) return false; }
				else if (!filter.colors.every(c => cols.includes(c))) return false;
			}
			if (filter.onlyLegal && canAdd(d.id)) return false;
			return true;
		});
		const cmp = {
			curve: (a, b) => ARC.cmc(a) - ARC.cmc(b) || a.name.localeCompare(b.name, 'zh'),
			name: (a, b) => a.name.localeCompare(b.name, 'zh'),
			color: (a, b) => (a.colors.join('') || 'C').localeCompare(b.colors.join('') || 'C') || ARC.cmc(a) - ARC.cmc(b),
			type: (a, b) => (a.type + ARC.cmc(a)).localeCompare(b.type + ARC.cmc(b))
		}[filter.sort];
		return list.sort(cmp);
	}
	function poolRow(d) {
		const n = inDeck(d.id);
		const blocked = canAdd(d.id);
		return '<div class="prow' + (preview === d.id ? ' on' : '') + (n ? ' has' : '') + '" data-act="card" data-id="' + d.id + '">' +
			'<span class="pcost">' + (d.type === 'land' ? '<span class="pip pip-g">地</span>' : VIEW.costHtml(d.cost)) + '</span>' +
			'<span class="pmain"><b>' + esc(d.name) + '</b>' +
			'<i>' + esc(VIEW.typeLine(d)) + '</i>' +
			'<em>' + esc(d.text || '') + '</em></span>' +
			'<span class="pnum">' + (n ? n + '×' : '') + '</span>' +
			'<span class="pbtns">' +
			'<button class="ghost" data-act="dec" data-id="' + d.id + '" ' + (n ? '' : 'disabled') + '>−</button>' +
			'<button data-act="inc" data-id="' + d.id + '"' + (blocked ? ' disabled' : '') + '>+</button>' +
			'</span></div>';
	}

	// ---- 当前牌库 ----
	function deckGroups() {
		const groups = { land: [], creature: [], spell: [], other: [] };
		for (const id of Object.keys(ARC.tally(deck.cards))) {
			const d = ARC.def(id);
			if (!d) { groups.other.push(id); continue; }
			if (d.type === 'land') groups.land.push(id);
			else if (d.type === 'creature') groups.creature.push(id);
			else if (d.type === 'instant' || d.type === 'sorcery') groups.spell.push(id);
			else groups.other.push(id);
		}
		const byCost = ids => ids.sort((a, b) => ARC.cmc(ARC.def(a)) - ARC.cmc(ARC.def(b)) || a.localeCompare(b));
		for (const k in groups) byCost(groups[k]);
		return groups;
	}
	function deckRow(id) {
		const d = ARC.def(id);
		return '<div class="drow" data-act="peek" data-id="' + id + '">' +
			'<span class="dnum">' + inDeck(id) + '</span>' +
			'<span class="dname">' + esc(d ? d.name : '未知：' + id) + '</span>' +
			'<span class="dcost">' + (d && d.type !== 'land' ? VIEW.costHtml(d.cost) : '') + '</span>' +
			'<span class="dbtns">' +
			'<button class="ghost" data-act="dec" data-id="' + id + '">−</button>' +
			'<button class="ghost" data-act="inc" data-id="' + id + '">+</button>' +
			'</span></div>';
	}
	function deckHtml() {
		const g = deckGroups();
		const sec = (label, ids) => ids.length
			? '<div class="dsec"><h4>' + label + '<span>' + ids.reduce((s, id) => s + inDeck(id), 0) + '</span></h4>' +
			ids.map(deckRow).join('') + '</div>' : '';
		return sec('地脉', g.land) + sec('生物', g.creature) + sec('瞬间 · 法术', g.spell) + sec('结界 · 神器 · 未知', g.other) ||
			'<div class="zone-empty">还没挑牌：左边点 +，或用「随机补满」先拿一副能打的。</div>';
	}

	// ---- 统计面板 ----
	function curveHtml(s) {
		const max = Math.max(1, ...Object.values(s.curve));
		let h = '<div class="curve">';
		for (let i = 0; i <= 7; i++) {
			const v = s.curve[i] || 0;
			h += '<div class="cbar"><span class="cv">' + (v || '') + '</span>' +
				'<i style="height:' + Math.round(v / max * 54) + 'px"></i>' +
				'<b>' + (i === 7 ? '7+' : i) + '</b></div>';
		}
		return h + '</div>';
	}
	function colorsHtml(s) {
		const total = Math.max(1, ARC.COLORS.reduce((a, c) => a + s.colors[c], 0));
		return '<div class="colors">' + ARC.COLORS.map(c =>
			'<div class="ccol c-' + c + '"><i style="height:' + Math.round(s.colors[c] / total * 46) + 'px"></i>' +
			'<b>' + ARC.COLOR_NAMES[c] + '</b><span>' + s.colors[c] + '</span></div>').join('') + '</div>';
	}
	function previewHtml(id) {
		id = id || preview;
		if (!id) return '<p class="hint">鼠标移到牌上看卡面；点一下固定在预览区。</p>';
		const d = ARC.def(id);
		if (!d) return '<p class="hint">未知卡牌：' + esc(id) + '</p>';
		const lim = ARC.copyLimit(d);
		return VIEW.defCardHtml(d, 'big') + '<p class="hint"><code>' + esc(d.id) + '</code> · 同名上限 ' +
			(lim === Infinity ? '不限（基本地）' : lim + ' 张') + (preview === id ? ' · 已固定，再点一次取消' : '') + '</p>';
	}
	function savedHtml() {
		const list = ARC.deckStore.list();
		if (!list.length) return '<p class="hint">还没有保存的牌库。保存后会出现在这里，主菜单也能直接选用。</p>';
		return list.map(d => {
			const v = ARC.validateDeck(d.cards);
			return '<div class="srow"><span class="sname">' + esc(d.name) + '</span>' +
				'<span class="sstat ' + (v.ok ? 'ok' : 'bad') + '">' + d.cards.length + ' 张' + (v.ok ? ' ✓' : ' ✗') + '</span>' +
				'<button class="ghost" data-act="load" data-name="' + esc(d.name) + '">载入</button>' +
				'<button class="ghost danger" data-act="del" data-name="' + esc(d.name) + '">删除</button></div>';
		}).join('');
	}

	// ---- 渲染 ----
	function render() {
		const v = ARC.validateDeck(deck.cards);
		const s = v.stats;
		const pool = poolCards();
		// 整块重渲染会丢掉滚动位置，先记下再还原
		const keep = {};
		for (const sel of ['.plist', '.dlist']) {
			const el = app.querySelector(sel);
			if (el) keep[sel] = el.scrollTop;
		}
		app.innerHTML =
			'<div class="topbar"><div class="brand"><h1>ARCANUM</h1><span class="brandsub">牌库编辑器 · DECK FORGE</span></div>' +
			'<span class="turninfo">' + (v.ok ? '✓ 合法牌库' : '还需调整：' + v.errors.length + ' 项') + '</span>' +
			'<span class="spacer"></span>' +
			'<a class="ghost" href="index.html">← 返回对战</a>' +
			'<a class="ghost" href="docs/rules.md">规则</a>' +
			'<a class="ghost" href="tests.html">测试</a></div>' +

			'<div class="editor">' +
			// 卡池
			'<section class="panel pool"><h3>卡池（' + Object.keys(ARC.cards).length + ' 张原创卡）</h3>' +
			'<div class="filters">' +
			'<input id="fq" type="search" placeholder="搜名字 / id / 叙述" value="' + esc(filter.q) + '">' +
			'<div class="fchips">' + ARC.COLORS.concat(['C']).map(c =>
				'<button class="chip f-' + c + (filter.colors.includes(c) ? ' on' : '') + '" data-act="color" data-c="' + c + '">' + ARC.COLOR_NAMES[c] + '</button>').join('') + '</div>' +
			'<div class="fsels">' +
			'<select data-act="type">' + Object.keys(TYPE_NAMES).map(t =>
				'<option value="' + t + '"' + (filter.type === t ? ' selected' : '') + '>' + TYPE_NAMES[t] + '</option>').join('') + '</select>' +
			'<select data-act="kw"><option value="all">全部关键词</option>' + Object.keys(ARC.KEYWORDS).map(k =>
				'<option value="' + k + '"' + (filter.kw === k ? ' selected' : '') + '>' + ARC.KEYWORDS[k] + '</option>').join('') + '</select>' +
			'<select data-act="sort">' + [['curve', '按费用'], ['name', '按名字'], ['color', '按颜色'], ['type', '按类型']].map(o =>
				'<option value="' + o[0] + '"' + (filter.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select>' +
			'<label class="fcheck"><input type="checkbox" data-act="onlylegal"' + (filter.onlyLegal ? ' checked' : '') + '> 只看还能加的</label>' +
			'</div></div>' +
			'<div class="plist">' + (pool.map(poolRow).join('') || '<div class="zone-empty">没有符合条件的牌，换个筛选试试。</div>') + '</div>' +
			'</section>' +

			// 当前牌库
			'<section class="panel deck"><h3>当前牌库 <span class="cnt ' + (v.ok ? 'ok' : '') + '">' + s.total + ' / ' + ARC.DECK_SIZE + '</span></h3>' +
			'<div class="dhead"><input id="dname" value="' + esc(deck.name) + '" placeholder="牌库名字">' +
			'<button class="ghost" data-act="autofill">随机补满</button>' +
			'<button class="ghost" data-act="clear">清空</button></div>' +
			'<div class="dlist">' + deckHtml() + '</div>' +
			'</section>' +

			// 侧栏
			'<aside class="side">' +
			'<div class="panel"><h3>校验</h3>' +
			(v.errors.length ? '<ul class="errs">' + v.errors.map(e => '<li>✗ ' + esc(e) + '</li>').join('') + '</ul>' : '<p class="okline">✓ 可以开局</p>') +
			(v.warnings.length ? '<ul class="warns">' + v.warnings.map(e => '<li>· ' + esc(e) + '</li>').join('') + '</ul>' : '') +
			'<p class="hint">地 ' + s.lands + ' · 生物 ' + s.creatures + ' · 咒语 ' + s.spells + ' · 其他 ' + s.other + ' · 平均费用 ' + s.avgCost + '</p>' +
			'</div>' +
			'<div class="panel"><h3>法力曲线</h3>' + curveHtml(s) + colorsHtml(s) + '</div>' +
			'<div class="panel"><h3>卡面预览</h3><div id="pvbox">' + previewHtml() + '</div></div>' +
			'<div class="panel"><h3>存盘与分享</h3>' +
			'<div class="sbtns"><button data-act="save">保存到本机</button>' +
			'<button class="ghost" data-act="export">复制 JSON</button>' +
			'<button class="ghost" data-act="download">下载 .json</button></div>' +
			'<div class="preset">' + Object.keys(ARC.DECKS).map(k =>
				'<button class="ghost" data-act="preset" data-k="' + k + '">载入预组：' + esc(ARC.DECKS[k].name) + '</button>').join('') + '</div>' +
			'<textarea id="imp" placeholder=\'粘贴牌库 JSON，如 {"name":"x","cards":{"r_bolt":4}}\'></textarea>' +
			'<div class="sbtns"><button class="ghost" data-act="import">导入 JSON</button>' +
			'<label class="filebtn ghost">导入文件<input type="file" accept="application/json,.json" data-act="file"></label>' +
			'<button class="ghost" data-act="copylist">复制牌表</button></div>' +
			'</div>' +
			'<div class="panel"><h3>我的牌库</h3>' + savedHtml() + '</div>' +
			'</aside></div>';

		for (const sel in keep) {
			const el = app.querySelector(sel);
			if (el) el.scrollTop = keep[sel];
		}
	}

	// ---- 剪贴板（file:// 下 navigator.clipboard 可能不可用，退回临时 textarea）----
	function copyText(text, okMsg) {
		const done = () => toast(okMsg);
		if (navigator.clipboard && navigator.clipboard.writeText) {
			navigator.clipboard.writeText(text).then(done, () => fallback());
		} else fallback();
		function fallback() {
			const ta = document.createElement('textarea');
			ta.value = text;
			ta.style.position = 'fixed'; ta.style.opacity = '0';
			document.body.appendChild(ta);
			ta.select();
			let ok = false;
			try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
			document.body.removeChild(ta);
			if (ok) done(); else toast('复制失败，请手动全选文本框内容');
		}
	}

	// ---- 交互 ----
	app.addEventListener('click', function (e) {
		const el = e.target.closest('[data-act]');
		if (!el || el.tagName === 'INPUT' || el.tagName === 'SELECT') return;
		const a = el.dataset.act;
		const id = el.dataset.id;
		switch (a) {
		case 'inc': add(id); break;
		case 'dec': remove(id); break;
		case 'card': preview = (preview === id) ? null : id; render(); break;
		case 'peek': preview = id; render(); break;
		case 'color': {
			const c = el.dataset.c;
			const i = filter.colors.indexOf(c);
			if (i < 0) filter.colors.push(c); else filter.colors.splice(i, 1);
			render();
			break;
		}
		case 'clear':
			if (deck.cards.length && !confirm('清空当前 ' + deck.cards.length + ' 张牌？')) return;
			deck.cards = []; render();
			break;
		case 'autofill': {
			const filled = ARC.autoFill(deck.cards);
			if (filled.length !== ARC.DECK_SIZE) { toast('卡池不够补满，只能补到 ' + filled.length + ' 张'); return; }
			deck.cards = filled; dirty = true; render();
			toast('已按当前颜色补到 ' + ARC.DECK_SIZE + ' 张（地 ' + ARC.deckStats(filled).lands + ' 张）');
			break;
		}
		case 'preset': {
			const p = ARC.DECKS[el.dataset.k];
			deck = { name: p.name, cards: p.cards.slice() };
			dirty = false; render();
			toast('已载入预组 ' + p.name + '，改动后记得保存');
			break;
		}
		case 'save': {
			const r = ARC.deckStore.save(deck);
			toast(r.ok ? '已保存到本机（主菜单可选用）' : r.error);
			if (r.ok) dirty = false;
			render();
			break;
		}
		case 'export': copyText(ARC.exportDeck(deck), '牌库 JSON 已复制'); break;
		case 'copylist': copyText(ARC.deckListText(deck) + '\n\n共 ' + deck.cards.length + ' 张', '牌表已复制'); break;
		case 'download': {
			const blob = new Blob([ARC.exportDeck(deck)], { type: 'application/json' });
			const a2 = document.createElement('a');
			a2.href = URL.createObjectURL(blob);
			a2.download = (deck.name || 'deck').replace(/[\\/:*?"<>|\s]+/g, '_') + '.json';
			a2.click();
			setTimeout(() => URL.revokeObjectURL(a2.href), 4000);
			break;
		}
		case 'import': {
			const box = document.getElementById('imp');
			const r = ARC.parseDeck(box.value);
			if (!r.ok) { toast(r.error); return; }
			deck = { name: r.name || deck.name, cards: r.cards };
			dirty = true; render();
			const v = ARC.validateDeck(r.cards);
			toast(v.ok ? '导入成功，牌库合法' : '导入成功但牌库不合法：' + v.errors[0]);
			break;
		}
		case 'load': {
			const d = ARC.deckStore.get(el.dataset.name);
			if (!d) { toast('找不到这个牌库'); return; }
			deck = { name: d.name, cards: d.cards.slice() };
			dirty = false; render();
			break;
		}
		case 'del': {
			const r = ARC.deckStore.remove(el.dataset.name);
			toast(r.ok ? '已删除' : r.error);
			render();
			break;
		}
		}
	});
	// 文件导入用 change 而不是 click
	app.addEventListener('change', function (e) {
		const el = e.target;
		const a = el.dataset && el.dataset.act;
		if (a === 'file' && el.files && el.files[0]) {
			const fr = new FileReader();
			fr.onload = () => {
				const r = ARC.parseDeck(String(fr.result));
				if (!r.ok) { toast(r.error); return; }
				deck = { name: r.name || el.files[0].name.replace(/\.json$/i, ''), cards: r.cards };
				dirty = true; render();
			};
			fr.onerror = () => toast('文件读不出来');
			fr.readAsText(el.files[0]);
		} else if (a === 'type') { filter.type = el.value; render(); }
		else if (a === 'kw') { filter.kw = el.value; render(); }
		else if (a === 'sort') { filter.sort = el.value; render(); }
		else if (a === 'onlylegal') { filter.onlyLegal = el.checked; render(); }
	});
	// 输入框：搜索即时过滤；牌库名就地改
	app.addEventListener('input', function (e) {
		const el = e.target;
		if (el.id === 'fq') {
			filter.q = el.value;
			render();
			const box = document.getElementById('fq');
			box.focus();
			box.setSelectionRange(box.value.length, box.value.length);
		} else if (el.id === 'dname') {
			deck.name = el.value;
			dirty = true;
		}
	});
	// 悬停预览：只换预览区，不整页重渲染（否则列表会抖）
	app.addEventListener('mouseover', function (e) {
		const el = e.target.closest('[data-id]');
		if (!el || !el.dataset.id || el.dataset.id === preview) return;
		const box = document.getElementById('pvbox');
		if (box) box.innerHTML = previewHtml(el.dataset.id);
	});
	window.addEventListener('beforeunload', function (e) {
		if (dirty) { e.preventDefault(); e.returnValue = ''; }
	});

	render();
})();
