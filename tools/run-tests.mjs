#!/usr/bin/env node
/* 无浏览器跑测试：node tools/run-tests.mjs
 *
 * 为什么需要它：浏览器里双击 tests.html 是最零依赖的方式，但 CI 里没有浏览器。
 * 这个脚本用一个最小 DOM 挡板在 Node 的 vm 沙箱里按 tests.html 的顺序加载同一批
 * js 文件，然后读 tests.js 写进 #results 的结果。它不复制任何断言逻辑——
 * 断言只有一份，写在 js/tests.js 里。
 *
 * 退出码：0 = 全绿，1 = 有失败，2 = 连加载都没成功（语法错/文件缺失）。
 * 只用动态 import，方便在任意 Node 环境（REPL、CI）里整段求值。 */

const fs = await import('node:fs');
const path = await import('node:path');
const vm = await import('node:vm');
const url = await import('node:url');

const here = path.dirname(url.fileURLToPath(import.meta.url));
const root = path.dirname(here);
// 允许在没有 process 的环境（如某些 REPL/沙箱）里求值本文件，只是不真的退出进程
const exit = typeof process !== 'undefined' && process.exit
	? code => process.exit(code)
	: code => { globalThis.__runTestsExit = code; };

// 与 tests.html 里的 <script> 顺序保持一致
const FILES = [
	'js/engine/core.js',
	'js/engine/rules.js',
	'js/engine/stack.js',
	'js/engine/turn.js',
	'js/engine/deck.js',
	'js/data/cards.js',
	'js/ai/ai.js',
	'js/tests.js'
];

// ---- 最小 DOM 挡板：只给到 tests.js 需要的东西（#results 与 document.title） ----
function makeEl() {
	return {
		children: [], style: {}, dataset: {}, innerHTML: '', textContent: '',
		classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
		appendChild() {}, removeChild() {}, remove() {}, addEventListener() {},
		setAttribute() {}, getAttribute() { return null; }, focus() {}, click() {},
		querySelector() { return makeEl(); }, querySelectorAll() { return []; },
		closest() { return null; }, scrollIntoView() {}
	};
}

function makeContext() {
	const els = new Map();
	const doc = {
		title: '',
		getElementById(id) {
			if (!els.has(id)) els.set(id, makeEl());
			return els.get(id);
		},
		querySelector(sel) {
			if (!els.has(sel)) els.set(sel, makeEl());
			return els.get(sel);
		},
		querySelectorAll() { return []; },
		createElement() { return makeEl(); },
		addEventListener() {}, removeEventListener() {},
		body: makeEl(), documentElement: makeEl(), head: makeEl()
	};
	const sandbox = {
		console,
		document: doc,
		location: { href: 'file:///tests.html', hash: '' },
		navigator: { userAgent: 'node' },
		setTimeout: (fn) => setTimeout(() => { try { fn(); } catch (e) { /* 定时器里的错误不影响断言 */ } }, 0),
		clearTimeout() {}, setInterval: () => 0, clearInterval() {},
		requestAnimationFrame(fn) { return setTimeout(() => fn(0), 0); },
		matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
		addEventListener() {}, removeEventListener() {}
	};
	sandbox.window = sandbox;
	sandbox.globalThis = sandbox;
	return { ctx: vm.createContext(sandbox), sandbox, doc, els };
}

let loaded;
try {
	const h = makeContext();
	for (const f of FILES) {
		const src = fs.readFileSync(path.join(root, f), 'utf8');
		vm.runInContext(src, h.ctx, { filename: f });
	}
	loaded = h;
} catch (e) {
	console.error('加载失败：' + e.message);
	console.error(e.stack);
	exit(2);
}

const html = (loaded.els.get('results') || { innerHTML: '' }).innerHTML;
const lines = html.split('</div>')
	.map(s => s.replace(/<[^>]+>/g, '').trim())
	.filter(Boolean);
const head = lines.shift() || '（没有结果——tests.js 是否跑起来了？）';
const fails = lines.filter(l => l.startsWith('✗'));
for (const l of lines) if (l.startsWith('✗')) console.log(l);
console.log(head);
console.log('document.title = ' + loaded.doc.title);
if (fails.length) {
	console.log('失败 ' + fails.length + ' 项（打开 tests.html 可以看完整列表）');
	exit(1);
}
console.log('ALL PASS');
exit(0);
