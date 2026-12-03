/* 音效层：WebAudio 合成，无外部资源。每个音效对应一个可见事件。 */
(function () {
	'use strict';
	const ARC = window.ARC;
	let ctx = null;
	let on = true;
	try { on = localStorage.getItem('md_sound') !== 'off'; } catch (e) { /* file:// 隐私模式等 */ }

	function ac() {
		const AC = window.AudioContext || window.webkitAudioContext;
		if (!AC) return null;
		if (!ctx) ctx = new AC();
		if (ctx.state === 'suspended') ctx.resume();
		return ctx;
	}
	function tone(freq, dur, type, peak, delay) {
		if (!on) return;
		const c = ac();
		if (!c) return;
		const t = c.currentTime + (delay || 0);
		const o = c.createOscillator(), g = c.createGain();
		o.type = type || 'sine';
		o.frequency.value = freq;
		g.gain.setValueAtTime(0.0001, t);
		g.gain.exponentialRampToValueAtTime(peak || 0.12, t + 0.012);
		g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
		o.connect(g); g.connect(c.destination);
		o.start(t); o.stop(t + dur + 0.05);
	}
	function noise(dur, peak, cutoff, delay) {
		if (!on) return;
		const c = ac();
		if (!c) return;
		const t = c.currentTime + (delay || 0);
		const n = Math.floor(c.sampleRate * dur);
		const buf = c.createBuffer(1, n, c.sampleRate);
		const d = buf.getChannelData(0);
		for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
		const src = c.createBufferSource(); src.buffer = buf;
		const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff;
		const g = c.createGain(); g.gain.value = peak;
		src.connect(f); f.connect(g); g.connect(c.destination);
		src.start(t);
	}

	ARC.sound = {
		get on() { return on; },
		toggle() {
			on = !on;
			try { localStorage.setItem('md_sound', on ? 'on' : 'off'); } catch (e) { /* ignore */ }
			if (on) tone(660, 0.12, 'sine', 0.08);
			return on;
		},
		cast() { tone(523, 0.18, 'triangle', 0.10); tone(784, 0.22, 'triangle', 0.08, 0.06); tone(1046, 0.3, 'sine', 0.06, 0.12); },
		mana() { tone(880, 0.09, 'sine', 0.07); tone(1320, 0.07, 'sine', 0.045, 0.03); },
		damage() { noise(0.18, 0.2, 900); tone(110, 0.22, 'sine', 0.16); },
		// 战斗演出：冲锋（上扬）→ 对撞（金属噪声+低频）→ 致命（下沉）
		charge() { tone(196, 0.3, 'sawtooth', 0.045); tone(294, 0.28, 'triangle', 0.05, 0.1); tone(392, 0.22, 'sine', 0.04, 0.2); },
		clash() { noise(0.1, 0.22, 3200); noise(0.22, 0.16, 700, 0.02); tone(150, 0.2, 'square', 0.07); tone(78, 0.3, 'sine', 0.16); },
		lethal() { tone(330, 0.16, 'triangle', 0.07); tone(196, 0.22, 'triangle', 0.07, 0.1); tone(98, 0.4, 'sine', 0.12, 0.2); noise(0.3, 0.09, 500, 0.18); },
		turn() { tone(392, 0.3, 'sine', 0.07); tone(587, 0.35, 'sine', 0.055, 0.08); },
		error() { tone(160, 0.16, 'sawtooth', 0.05); },
		win() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.4, 'triangle', 0.1, i * 0.12)); },
		shuffle() { noise(0.35, 0.1, 1600); noise(0.2, 0.07, 2400, 0.18); }
	};
})();