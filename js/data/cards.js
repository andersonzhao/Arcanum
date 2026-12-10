/* 自创卡牌数据（数据驱动）。全部为原创设计，不含任何万智牌真实卡名/卡面/规则文本。
 * 字段：id, name, colors, type, cost{g,W,U,B,R,G}, power/toughness, keywords[],
 *       effects[]（瞬间/法术）, etbEffects[]（进场触发）, static{p,t}（结界光环）,
 *       tapMana{色:量}, artifact:true（神器生物）, basic:true（基本地，组牌不受 4 张限制）,
 *       text（规则叙述） */
(function () {
	'use strict';
	const ARC = window.ARC;
	const C = ARC.registerCard;

	// ---- 基本地（basic: true → 组牌时不受同名 4 张限制，见 js/engine/deck.js）----
	C({ id: 'plains', name: '平原', colors: ['W'], type: 'land', basic: true, tapMana: { W: 1 }, text: '横置：产 1 点白法力。' });
	C({ id: 'island', name: '海岛', colors: ['U'], type: 'land', basic: true, tapMana: { U: 1 }, text: '横置：产 1 点蓝法力。' });
	C({ id: 'swamp', name: '沼泽', colors: ['B'], type: 'land', basic: true, tapMana: { B: 1 }, text: '横置：产 1 点黑法力。' });
	C({ id: 'mountain', name: '山脉', colors: ['R'], type: 'land', basic: true, tapMana: { R: 1 }, text: '横置：产 1 点红法力。' });
	C({ id: 'forest', name: '树林', colors: ['G'], type: 'land', basic: true, tapMana: { G: 1 }, text: '横置：产 1 点绿法力。' });

	// ---- 白：秩序 / 治疗 ----
	C({ id: 'w_soldier', name: '白盾步兵', colors: ['W'], type: 'creature', cost: { g: 1, W: 1 }, power: 2, toughness: 2, keywords: ['vigilance'], text: '警戒（攻击不横置）。' });
	C({ id: 'w_healer', name: '晨光医师', colors: ['W'], type: 'creature', cost: { g: 2, W: 1 }, power: 1, toughness: 3, keywords: ['lifelink'], text: '系命（造成伤害时你回复等量生命）。' });
	C({ id: 'w_angel', name: '苍穹天使', colors: ['W'], type: 'creature', cost: { g: 3, W: 2 }, power: 4, toughness: 4, keywords: ['flying'], text: '飞行（只能被飞行或延势生物阻挡）。' });
	C({ id: 'w_guard', name: '城墙哨卫', colors: ['W'], type: 'creature', cost: { W: 1 }, power: 0, toughness: 4, keywords: ['defender'], text: '守军（不能攻击）。' });
	C({ id: 'w_heal', name: '圣光祝福', colors: ['W'], type: 'instant', cost: { W: 1 }, effects: [{ op: 'gainLife', amount: 3 }], text: '你回复 3 点生命。' });
	C({ id: 'w_wrath', name: '净化之光', colors: ['W'], type: 'sorcery', cost: { g: 2, W: 2 }, effects: [{ op: 'destroyAll' }], text: '消灭所有生物。' });
	C({ id: 'w_anthem', name: '团结旗帜', colors: ['W'], type: 'enchantment', cost: { g: 2, W: 1 }, static: { p: 1, t: 1 }, text: '你的生物得 +1/+1。' });
	C({ id: 'w_exile', name: '放逐令', colors: ['W'], type: 'instant', cost: { g: 1, W: 1 }, effects: [{ op: 'exile', target: 'creature' }], text: '放逐目标生物。' });
	C({ id: 'w_griffin', name: '银羽狮鹫', colors: ['W'], type: 'creature', cost: { g: 2, W: 1 }, power: 2, toughness: 3, keywords: ['flying'], text: '飞行。' });
	C({ id: 'w_paladin', name: '誓约圣骑', colors: ['W'], type: 'creature', cost: { g: 2, W: 2 }, power: 3, toughness: 3, keywords: ['lifelink', 'vigilance'], text: '系命，警戒。' });
	C({ id: 'w_valor', name: '勇气礼赞', colors: ['W'], type: 'instant', cost: { W: 1 }, effects: [{ op: 'pump', p: 1, t: 3, target: 'creature' }], text: '目标生物得 +1/+3 直到回合结束。' });
	C({ id: 'w_ward', name: '庇护法阵', colors: ['W'], type: 'enchantment', cost: { g: 2, W: 1 }, static: { p: 0, t: 2 }, text: '你的生物得 +0/+2。' });

	// ---- 蓝：控制 / 抽牌 ----
	C({ id: 'u_sprite', name: '云雾精灵', colors: ['U'], type: 'creature', cost: { g: 1, U: 1 }, power: 1, toughness: 1, keywords: ['flying'], text: '飞行。' });
	C({ id: 'u_serpent', name: '深海巨蛇', colors: ['U'], type: 'creature', cost: { g: 4, U: 2 }, power: 5, toughness: 5, text: '深海中的庞然大物。' });
	C({ id: 'u_wall', name: '风墙', colors: ['U'], type: 'creature', cost: { g: 2, U: 1 }, power: 0, toughness: 5, keywords: ['defender'], text: '守军。' });
	C({ id: 'u_scholar', name: '博学者', colors: ['U'], type: 'creature', cost: { g: 2, U: 1 }, power: 2, toughness: 2, etbEffects: [{ op: 'draw', amount: 1 }], text: '进场时：抽 1 张牌。' });
	C({ id: 'u_insight', name: '灵感涌现', colors: ['U'], type: 'instant', cost: { g: 1, U: 1 }, effects: [{ op: 'draw', amount: 2 }], text: '抽 2 张牌。' });
	C({ id: 'u_tide', name: '退潮', colors: ['U'], type: 'instant', cost: { U: 1 }, effects: [{ op: 'bounce', target: 'creature' }], text: '将目标生物移回其拥有者手牌。' });
	C({ id: 'u_counter', name: '失效', colors: ['U'], type: 'instant', cost: { g: 1, U: 1 }, effects: [{ op: 'counter', target: 'spell' }], text: '反击目标咒语（将其移出堆叠并置入坟墓场）。' });
	C({ id: 'u_frost', name: '冰封', colors: ['U'], type: 'instant', cost: { U: 1 }, effects: [{ op: 'tap', target: 'creature' }], text: '横置目标生物。' });
	C({ id: 'u_drake', name: '云纹龙兽', colors: ['U'], type: 'creature', cost: { g: 2, U: 1 }, power: 2, toughness: 3, keywords: ['flying'], text: '飞行。' });
	C({ id: 'u_siren', name: '塞壬歌者', colors: ['U'], type: 'creature', cost: { g: 3, U: 1 }, power: 2, toughness: 4, keywords: ['flying'], text: '飞行。' });
	C({ id: 'u_illusion', name: '幻象壁', colors: ['U'], type: 'creature', cost: { g: 1, U: 1 }, power: 0, toughness: 4, keywords: ['defender', 'flying'], text: '守军，飞行（能阻挡飞行生物）。' });
	C({ id: 'u_vision', name: '远见卓识', colors: ['U'], type: 'sorcery', cost: { g: 2, U: 2 }, effects: [{ op: 'draw', amount: 3 }], text: '抽 3 张牌。' });

	// ---- 黑：牺牲 / 去除 ----
	C({ id: 'b_rat', name: '疫鼠', colors: ['B'], type: 'creature', cost: { B: 1 }, power: 1, toughness: 1, keywords: ['deathtouch'], text: '死触（它造成的任何伤害都致命）。' });
	C({ id: 'b_knight', name: '堕落骑士', colors: ['B'], type: 'creature', cost: { g: 2, B: 1 }, power: 3, toughness: 2, text: '为力量背弃了誓言。' });
	C({ id: 'b_vampire', name: '夜访吸血鬼', colors: ['B'], type: 'creature', cost: { g: 2, B: 1 }, power: 2, toughness: 2, keywords: ['flying', 'lifelink'], text: '飞行，系命。' });
	C({ id: 'b_demon', name: '深渊恶魔', colors: ['B'], type: 'creature', cost: { g: 4, B: 2 }, power: 5, toughness: 5, keywords: ['flying'], text: '飞行。' });
	C({ id: 'b_kill', name: '送终', colors: ['B'], type: 'instant', cost: { g: 1, B: 1 }, effects: [{ op: 'destroy', target: 'creature' }], text: '消灭目标生物。' });
	C({ id: 'b_drain', name: '吸命', colors: ['B'], type: 'instant', cost: { g: 2, B: 1 }, effects: [{ op: 'damage', amount: 2, target: 'any' }, { op: 'gainLife', amount: 2 }], text: '对任意目标造成 2 点伤害，你回复 2 点生命。' });
	C({ id: 'b_weaken', name: '衰弱', colors: ['B'], type: 'instant', cost: { B: 1 }, effects: [{ op: 'pump', p: -2, t: -2, target: 'creature' }], text: '目标生物得 -2/-2 直到回合结束。' });
	C({ id: 'b_pact', name: '黑暗契约', colors: ['B'], type: 'enchantment', cost: { g: 1, B: 1 }, static: { p: 1, t: 0 }, text: '你的生物得 +1/+0。' });
	C({ id: 'b_zombie', name: '腐沼行尸', colors: ['B'], type: 'creature', cost: { g: 1, B: 1 }, power: 2, toughness: 2, text: '从沼泽里爬出来的旧兵。' });
	C({ id: 'b_wraith', name: '怨念幽魂', colors: ['B'], type: 'creature', cost: { g: 2, B: 1 }, power: 2, toughness: 1, keywords: ['flying'], text: '飞行。' });
	C({ id: 'b_plague', name: '疫病使者', colors: ['B'], type: 'creature', cost: { g: 3, B: 1 }, power: 3, toughness: 3, keywords: ['deathtouch'], text: '死触。' });
	C({ id: 'b_feast', name: '血色飨宴', colors: ['B'], type: 'sorcery', cost: { g: 2, B: 2 }, effects: [{ op: 'damage', amount: 3, target: 'any' }, { op: 'gainLife', amount: 3 }], text: '对任意目标造成 3 点伤害，你回复 3 点生命。' });
	C({ id: 'b_pact2', name: '亡者契约', colors: ['B'], type: 'enchantment', cost: { g: 2, B: 1 }, static: { p: 2, t: 0 }, text: '你的生物得 +2/+0。' });

	// ---- 红：直接伤害 / 速度 ----
	C({ id: 'r_bolt', name: '熔岩箭', colors: ['R'], type: 'instant', cost: { R: 1 }, effects: [{ op: 'damage', amount: 3, target: 'any' }], text: '对任意目标造成 3 点伤害。' });
	C({ id: 'r_goblin', name: '鬼怪突袭者', colors: ['R'], type: 'creature', cost: { R: 1 }, power: 1, toughness: 1, keywords: ['haste'], text: '敏捷（无视召唤失调）。' });
	C({ id: 'r_warrior', name: '鬼怪战士', colors: ['R'], type: 'creature', cost: { g: 1, R: 1 }, power: 2, toughness: 1, text: '冲锋在前。' });
	C({ id: 'r_dragon', name: '幼龙', colors: ['R'], type: 'creature', cost: { g: 3, R: 2 }, power: 4, toughness: 4, keywords: ['flying'], text: '飞行。' });
	C({ id: 'r_giant', name: '熔核巨人', colors: ['R'], type: 'creature', cost: { g: 5, R: 1 }, power: 6, toughness: 5, keywords: ['trample'], text: '践踏（溢出伤害打脸）。' });
	C({ id: 'r_flame', name: '烈焰冲击', colors: ['R'], type: 'sorcery', cost: { g: 2, R: 1 }, effects: [{ op: 'damageAll', amount: 2 }], text: '对所有生物造成 2 点伤害。' });
	C({ id: 'r_charge', name: '狂热冲锋', colors: ['R'], type: 'instant', cost: { R: 1 }, effects: [{ op: 'pump', p: 2, t: 0, kw: ['haste'], target: 'creature' }], text: '目标生物得 +2/+0 并获得敏捷直到回合结束。' });
	C({ id: 'r_shatter', name: '粉碎', colors: ['R'], type: 'instant', cost: { g: 1, R: 1 }, effects: [{ op: 'destroy', target: 'artifact' }], text: '消灭目标神器。' });
	C({ id: 'r_pirate', name: '掠帆海盗', colors: ['R'], type: 'creature', cost: { g: 1, R: 1 }, power: 2, toughness: 2, keywords: ['haste'], text: '敏捷。' });
	C({ id: 'r_ogre', name: '熔岩食人魔', colors: ['R'], type: 'creature', cost: { g: 3, R: 1 }, power: 4, toughness: 3, text: '皮薄肉厚，拳头更厚。' });
	C({ id: 'r_hellion', name: '地狱熔兽', colors: ['R'], type: 'creature', cost: { g: 4, R: 2 }, power: 5, toughness: 5, keywords: ['trample', 'haste'], text: '践踏，敏捷。' });
	C({ id: 'r_frenzy', name: '血怒爆发', colors: ['R'], type: 'instant', cost: { g: 1, R: 1 }, effects: [{ op: 'pump', p: 3, t: 0, target: 'creature' }], text: '目标生物得 +3/+0 直到回合结束。' });
	C({ id: 'r_inferno', name: '焚天烈焰', colors: ['R'], type: 'sorcery', cost: { g: 4, R: 2 }, effects: [{ op: 'damageAll', amount: 4 }], text: '对所有生物造成 4 点伤害。' });

	// ---- 绿：大生物 / 加速 ----
	C({ id: 'g_elf', name: '林地妖精', colors: ['G'], type: 'creature', cost: { G: 1 }, power: 1, toughness: 1, tapMana: { G: 1 }, text: '横置：产 1 点绿法力。' });
	C({ id: 'g_bear', name: '灰熊', colors: ['G'], type: 'creature', cost: { g: 1, G: 1 }, power: 2, toughness: 2, text: '森林的常客。' });
	C({ id: 'g_spider', name: '巨网蜘蛛', colors: ['G'], type: 'creature', cost: { g: 2, G: 1 }, power: 2, toughness: 3, keywords: ['reach'], text: '延势（能阻挡飞行生物）。' });
	C({ id: 'g_archer', name: '林地射手', colors: ['G'], type: 'creature', cost: { g: 3, G: 1 }, power: 2, toughness: 3, keywords: ['reach', 'deathtouch'], text: '延势，死触。' });
	C({ id: 'g_beast', name: '苔原野兽', colors: ['G'], type: 'creature', cost: { g: 3, G: 1 }, power: 4, toughness: 4, keywords: ['trample'], text: '践踏。' });
	C({ id: 'g_colossus', name: '远古巨像', colors: ['G'], type: 'creature', cost: { g: 6, G: 2 }, power: 8, toughness: 8, keywords: ['trample'], text: '践踏。' });
	C({ id: 'g_growth', name: '成长', colors: ['G'], type: 'instant', cost: { G: 1 }, effects: [{ op: 'pump', p: 3, t: 3, target: 'creature' }], text: '目标生物得 +3/+3 直到回合结束。' });
	C({ id: 'g_harmonize', name: '和谐颂歌', colors: ['G'], type: 'sorcery', cost: { g: 2, G: 2 }, effects: [{ op: 'draw', amount: 3 }], text: '抽 3 张牌。' });
	C({ id: 'g_druid', name: '橡树德鲁伊', colors: ['G'], type: 'creature', cost: { g: 1, G: 1 }, power: 1, toughness: 3, tapMana: { G: 1 }, text: '横置：产 1 点绿法力。' });
	C({ id: 'g_ranger', name: '荒野巡林客', colors: ['G'], type: 'creature', cost: { g: 2, G: 1 }, power: 3, toughness: 2, keywords: ['reach'], text: '延势。' });
	C({ id: 'g_elder', name: '林地长者', colors: ['G'], type: 'creature', cost: { g: 3, G: 1 }, power: 3, toughness: 5, keywords: ['reach'], text: '延势。' });
	C({ id: 'g_hydra', name: '棘皮多头蛇', colors: ['G'], type: 'creature', cost: { g: 4, G: 2 }, power: 5, toughness: 5, keywords: ['trample'], text: '践踏。' });
	C({ id: 'g_vines', name: '缠藤束缚', colors: ['G'], type: 'instant', cost: { g: 1, G: 1 }, effects: [{ op: 'tap', target: 'creature' }], text: '横置目标生物。' });

	// ---- 先攻 / 连击（v0.2 新增，需引擎 first_damage 步骤）----
	C({ id: 'w_duelist', name: '破晓剑客', colors: ['W'], type: 'creature', cost: { g: 1, W: 1 }, power: 2, toughness: 2, keywords: ['firstStrike'], text: '先攻（在战斗伤害步骤前先造成一轮伤害）。' });
	C({ id: 'w_lancer', name: '白垩枪骑', colors: ['W'], type: 'creature', cost: { g: 3, W: 2 }, power: 3, toughness: 3, keywords: ['firstStrike', 'vigilance'], text: '先攻，警戒。' });
	C({ id: 'w_flurry', name: '疾风令', colors: ['W'], type: 'instant', cost: { g: 1, W: 1 }, effects: [{ op: 'pump', p: 1, t: 0, kw: ['firstStrike'], target: 'creature' }], text: '目标生物得 +1/+0 并获得先攻，直到回合结束。' });
	C({ id: 'w_sanctuary', name: '庇护圣坛', colors: ['W'], type: 'enchantment', cost: { g: 2, W: 1 }, static: { p: 0, t: 1 }, text: '你的生物得 +0/+1。' });
	C({ id: 'r_fencer', name: '疾剑学徒', colors: ['R'], type: 'creature', cost: { R: 1 }, power: 1, toughness: 1, keywords: ['firstStrike', 'haste'], text: '先攻，敏捷。' });
	C({ id: 'r_twinblade', name: '双持狂徒', colors: ['R'], type: 'creature', cost: { g: 3, R: 2 }, power: 2, toughness: 2, keywords: ['doubleStrike'], text: '连击（战斗伤害步骤中造成两轮伤害）。' });
	C({ id: 'r_havoc', name: '碎岩风暴', colors: ['R'], type: 'sorcery', cost: { g: 3, R: 2 }, effects: [{ op: 'damageAll', amount: 3 }], text: '对所有生物造成 3 点伤害。' });
	C({ id: 'b_shadowblade', name: '影缝刺客', colors: ['B'], type: 'creature', cost: { g: 2, B: 2 }, power: 2, toughness: 1, keywords: ['firstStrike', 'deathtouch'], text: '先攻，死触。' });
	C({ id: 'u_mirrorstep', name: '镜华步法', colors: ['U'], type: 'instant', cost: { g: 2, U: 1 }, effects: [{ op: 'pump', p: 0, t: 1, kw: ['doubleStrike'], target: 'creature' }], text: '目标生物得 +0/+1 并获得连击，直到回合结束。' });
	C({ id: 'g_mantis', name: '镰刀螳螂', colors: ['G'], type: 'creature', cost: { g: 2, G: 1 }, power: 3, toughness: 2, keywords: ['firstStrike'], text: '先攻。' });
	C({ id: 'g_stampede', name: '兽群奔踏', colors: ['G'], type: 'sorcery', cost: { g: 3, G: 1 }, effects: [{ op: 'pump', p: 2, t: 2, kw: ['trample'], target: 'creature' }], text: '目标生物得 +2/+2 并获得践踏，直到回合结束。' });

	// ---- 神器（无色）----
	C({ id: 'a_rock', name: '法力石', colors: [], type: 'artifact', cost: { g: 3 }, tapMana: { C: 2 }, text: '横置：产 2 点无色法力。' });
	C({ id: 'a_golem', name: '石像守卫', colors: [], type: 'creature', artifact: true, cost: { g: 3 }, power: 3, toughness: 3, text: '神器生物。' });
	C({ id: 'a_dancer', name: '刃舞人偶', colors: [], type: 'creature', artifact: true, cost: { g: 4 }, power: 2, toughness: 2, keywords: ['doubleStrike'], text: '神器生物，连击。' });
	C({ id: 'a_servo', name: '机枢仆从', colors: [], type: 'creature', artifact: true, cost: { g: 1 }, power: 1, toughness: 1, text: '神器生物。' });
	C({ id: 'a_engine', name: '机枢核心', colors: [], type: 'artifact', cost: { g: 4 }, tapMana: { C: 3 }, text: '横置：产 3 点无色法力。' });
	C({ id: 'a_titan', name: '机枢巨像', colors: [], type: 'creature', artifact: true, cost: { g: 6 }, power: 5, toughness: 5, keywords: ['trample'], text: '神器生物，践踏。' });

	// ---- 多色（v0.6 新增：colors 与 cost 里的指定色一致，两色地才供得起）----
	C({ id: 'wb_oath', name: '暮光誓骑', colors: ['W', 'B'], type: 'creature', cost: { g: 1, W: 1, B: 1 }, power: 2, toughness: 3, keywords: ['lifelink'], text: '系命。' });
	C({ id: 'ub_sphinx', name: '谜雾斯芬克斯', colors: ['U', 'B'], type: 'creature', cost: { g: 3, U: 1, B: 1 }, power: 4, toughness: 4, keywords: ['flying'], etbEffects: [{ op: 'draw', amount: 1 }], text: '飞行。进场时：抽 1 张牌。' });
	C({ id: 'gw_knight', name: '林冠骑士', colors: ['G', 'W'], type: 'creature', cost: { g: 1, G: 1, W: 1 }, power: 3, toughness: 3, keywords: ['vigilance'], text: '警戒。' });
	C({ id: 'br_warlock', name: '灰烬术士', colors: ['B', 'R'], type: 'creature', cost: { g: 1, B: 1, R: 1 }, power: 3, toughness: 2, keywords: ['deathtouch'], text: '死触。' });
	C({ id: 'rg_hunter', name: '荒野猎手', colors: ['R', 'G'], type: 'creature', cost: { g: 2, R: 1, G: 1 }, power: 4, toughness: 4, keywords: ['trample'], text: '践踏。' });
	C({ id: 'uw_warden', name: '苍穹守望者', colors: ['W', 'U'], type: 'creature', cost: { g: 2, W: 1, U: 1 }, power: 3, toughness: 4, keywords: ['flying', 'vigilance'], text: '飞行，警戒。' });

	// ---- 预组牌库（各 60 张：地 + 咒语，同名最多 4 张；颜色与地一一对应）----
	// 开局设置与牌库编辑器都直接枚举 ARC.DECKS，加一副预组不用改任何 UI 代码。
	function build(pairs) {
		const out = [];
		for (const [id, n] of pairs) for (let i = 0; i < n; i++) out.push(id);
		return out;
	}
	ARC.DECKS = {
		RG: {
			name: '野性怒火（红绿）',
			cards: build([
				['mountain', 12], ['forest', 12],
				['r_bolt', 4], ['r_goblin', 4], ['g_bear', 1], ['g_elf', 2],
				['g_growth', 3], ['r_warrior', 1], ['g_beast', 3], ['g_spider', 2],
				['r_charge', 2], ['g_archer', 2], ['r_flame', 2], ['r_dragon', 2],
				['g_mantis', 2], ['r_fencer', 1], ['rg_hunter', 2],
				['g_harmonize', 1], ['r_giant', 1], ['g_colossus', 1]
			])
		},
		WU: {
			name: '苍穹秩序（白蓝）',
			cards: build([
				['plains', 12], ['island', 12],
				['w_soldier', 3], ['u_sprite', 4], ['w_healer', 2], ['u_insight', 3],
				['u_counter', 3], ['u_tide', 2], ['u_scholar', 3], ['w_guard', 2],
				['w_heal', 2], ['w_anthem', 2], ['uw_warden', 1], ['w_exile', 2],
				['w_duelist', 2], ['w_flurry', 1], ['w_sanctuary', 1],
				['w_angel', 1], ['u_serpent', 1], ['w_wrath', 1]
			])
		},
		WB: {
			name: '暮光誓约（白黑）',
			cards: build([
				['plains', 12], ['swamp', 12],
				['w_soldier', 3], ['w_duelist', 3], ['w_healer', 2], ['w_griffin', 2],
				['w_paladin', 1], ['wb_oath', 3],
				['b_zombie', 3], ['b_rat', 2], ['b_vampire', 2], ['b_plague', 1],
				['b_kill', 3], ['w_exile', 2], ['b_drain', 2], ['w_heal', 2],
				['b_weaken', 2], ['w_valor', 1], ['b_pact2', 1], ['w_wrath', 1]
			])
		},
		UB: {
			name: '深渊谋略（蓝黑）',
			cards: build([
				['island', 12], ['swamp', 12],
				['u_sprite', 3], ['u_scholar', 3], ['u_drake', 2], ['u_siren', 1],
				['ub_sphinx', 2], ['b_wraith', 2], ['b_vampire', 2], ['b_demon', 1],
				['u_counter', 3], ['u_tide', 3], ['u_insight', 3], ['u_vision', 1],
				['u_frost', 2], ['b_kill', 3], ['b_weaken', 2], ['b_drain', 2], ['b_feast', 1]
			])
		},
		R: {
			name: '烈焰快攻（纯红）',
			cards: build([
				['mountain', 20],
				['r_goblin', 4], ['r_fencer', 4], ['r_pirate', 4], ['r_warrior', 4],
				['r_twinblade', 3], ['r_ogre', 3], ['r_dragon', 2],
				['r_hellion', 1], ['r_giant', 1],
				['r_bolt', 4], ['r_charge', 3], ['r_frenzy', 3],
				['r_flame', 2], ['r_havoc', 1], ['r_inferno', 1]
			])
		},
		GW: {
			name: '林冠誓约（绿白）',
			cards: build([
				['forest', 12], ['plains', 12],
				['g_elf', 2], ['g_druid', 1], ['g_bear', 3], ['g_ranger', 2],
				['g_spider', 2], ['g_mantis', 2], ['g_beast', 1],
				['w_soldier', 3], ['w_duelist', 2], ['gw_knight', 3], ['w_angel', 1],
				['g_growth', 3], ['w_valor', 2], ['g_vines', 2], ['w_anthem', 2],
				['g_stampede', 2], ['w_exile', 1], ['g_harmonize', 1], ['w_wrath', 1]
			])
		},
		BR: {
			name: '灰烬契约（红黑）',
			cards: build([
				['mountain', 12], ['swamp', 12],
				['b_rat', 3], ['r_goblin', 3], ['r_fencer', 2], ['b_zombie', 2],
				['r_pirate', 2], ['b_shadowblade', 2], ['br_warlock', 3],
				['b_knight', 2], ['r_ogre', 2], ['b_demon', 1],
				['r_bolt', 4], ['b_kill', 3], ['b_drain', 2], ['b_weaken', 2],
				['r_charge', 2], ['b_feast', 1]
			])
		}
	};
})();