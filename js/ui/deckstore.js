/* 本地牌库存储：localStorage 的薄封装。属于 UI 层——引擎（js/engine/）不碰浏览器 API。
 * 牌库编辑器写这里，主菜单（js/ui/ui.js）从这里读，两边共用一份数据。 */
(function () {
	'use strict';
	const ARC = window.ARC;
	const KEY = 'arcanum.decks.v1';
	const MAX = 20;

	function read() {
		try {
			const arr = JSON.parse(localStorage.getItem(KEY) || '[]');
			return Array.isArray(arr) ? arr.filter(d => d && typeof d.name === 'string' && Array.isArray(d.cards)) : [];
		} catch (e) { return []; }
	}
	function write(arr) {
		try { localStorage.setItem(KEY, JSON.stringify(arr)); return { ok: true }; }
		catch (e) { return { ok: false, error: '本地存储不可用（可能是隐私模式）：' + e.message }; }
	}

	ARC.deckStore = {
		key: KEY,
		list: read,
		get: name => read().find(d => d.name === name) || null,
		// 同名即覆盖，最新的排在最前
		save: function (deck) {
			if (!deck || !deck.name) return { ok: false, error: '请先给牌库起名字' };
			if (!deck.cards.length) return { ok: false, error: '空牌库不能保存' };
			const arr = read().filter(d => d.name !== deck.name);
			arr.unshift({ name: deck.name, cards: deck.cards.slice(), updated: Date.now() });
			if (arr.length > MAX) arr.length = MAX;
			return write(arr);
		},
		remove: function (name) {
			const arr = read().filter(d => d.name !== name);
			return write(arr);
		}
	};
})();
