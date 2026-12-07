/* Rules are local and testable: the narrator cannot change a roll or its reward. */
(function (root) {
  const keys = ['health', 'influence', 'wealth', 'fame', 'unreal', 'intellect', 'empathy', 'grit'];
  const labels = ['健康', '影响力', '财富', '声望', '非现实', '才智', '共情', '意志'];
  const base = { health: 70, influence: 22, wealth: 30, fame: 12, unreal: 0, intellect: 45, empathy: 45, grit: 45 };
  const descriptions = {
    health: '体力与身体状态。用于奔跑、救援等检定；过低会增加后期终局风险。',
    influence: '调动人脉、组织和局势的能力。用于协调与号召，也让故事更可能围绕你的决定展开。',
    wealth: '可支配资源，不等于现金金额。用于筹资、交易，也可能作为行动代价。',
    fame: '被认识与信任的程度。用于公开交涉和争取支持；高声望也会引来故事中的关注。',
    unreal: '与舞台中非常规力量的联系。用于异常现象检定，不代表恐怖或邪恶；达到60后故事可能改变存在形态。',
    intellect: '分析、学习和发现线索的能力。用于调查、解谜、技术判断。',
    empathy: '理解他人和建立信任的能力。用于劝说、谈判、修复关系。',
    grit: '面对压力仍坚持行动的能力。用于坚持、克服恐惧、抵抗诱惑。',
  };
  const sceneInfo = [
    {key:'pressure', label:'局势压力', desc:'越高越难从容行动。每高于50约6点，成功率降低1个百分点；低于50则提高。'},
    {key:'opportunity', label:'机会', desc:'环境里可争取的资源。每25点使成功的主要收益增加1点。'},
    {key:'danger', label:'危险度', desc:'只影响受挫时的代价。危险度越高，失败要付出的属性越多；成功只付固定的一半基础代价。低危险度下失手只是小挫折。'},
  ];
  function newScene(rng = Math.random) {
    return {pressure: 25 + Math.floor(rng()*31), opportunity: 35 + Math.floor(rng()*31), danger: 20 + Math.floor(rng()*31)};
  }
  function nextScene(scene, result) {
    return {pressure: clamp(scene.pressure + (result.success ? -4 : 6),0,100),
      opportunity: clamp(scene.opportunity + (result.success ? 3 : -2),0,100),
      danger: clamp(scene.danger + (result.risk === 'high' ? 5 : -3),0,100)};
  }
  // traits = 按人物写死的多条检定加成/减成（至少一个正、至少一个负）。局中还会被
  // 关键事件、关键物品得失改写，累加在 state.traitMods 上。
  const origins = [
    ['repair', '修理铺的孩子', '家里欠着一笔旧债，你却能从废品里拼出别人需要的东西。', '把家里的修理铺保下来', '拆解直觉', {intellect:12, wealth:6, empathy:-8, grit:-4}, {wealth: 15, intellect: 72, grit: 58}, '父亲的工具箱里藏着一张没有署名的欠条。'],
    ['heir', '失势家族的继承人', '你受过最好的教育，也继承了一群等你出丑的熟人。', '查清家族失势的真相', '旧日人脉', {influence:14, fame:8, health:-8, grit:-10}, {wealth: 65, influence: 36, fame: 30, health: 58, grit: 30}, '一位旧管家只肯交给你半把钥匙。'],
    ['clinic', '小镇医家的孩子', '从小帮家里照看病人，懂得听懂别人没有说出口的话。', '让一个被放弃的人重新得到帮助', '察言观色', {empathy:14, intellect:6, wealth:-8, influence:-6}, {wealth: 20, empathy: 76, intellect: 55, health: 62}, '你曾救助的人寄来一封要求你保密的信。'],
    ['runner', '码头长大的孤儿', '没有家底，认识每一条小路，也记得谁曾给你一碗热饭。', '为自己和同伴找到安身之所', '逆风求生', {grit:12, health:12, intellect:-10, influence:-8}, {wealth: 8, health: 85, grit: 78, intellect: 32}, '昔日同伴突然穿着不属于他的制服回来。'],
    ['scholar', '落榜的神童', '曾经被所有人寄予厚望，如今要学会在没有掌声时做决定。', '完成一件真正属于自己的作品', '举一反三', {intellect:16, empathy:-10, fame:-8, grit:-6}, {intellect: 85, health: 52, empathy: 28, wealth: 25}, '你的旧笔记里出现了一页不是自己写的推导。'],
    ['troupe', '流动剧团的孩子', '随着剧团四处迁徙，擅长赢得信任，却没有真正的归处。', '找到一个愿意留下来的地方', '人群知己', {empathy:12, fame:10, wealth:-8, grit:-8}, {empathy: 73, fame: 35, wealth: 16, grit: 37}, '剧团散伙前，团长把最后一张门票留给了你。'],
    ['keeper', '边境守望者后人', '家里的规矩是守住承诺，即使没有人知道你守过。', '查清上代守望者失踪的原因', '守诺之心', {grit:14, health:8, influence:-10, empathy:-6}, {health: 80, grit: 72, influence: 15, wealth: 18, empathy: 38}, '一座早已停用的信号塔再次发出家族暗号。'],
    ['archive', '异闻馆的养子', '在奇怪的旧物间长大，知道一点别人不愿相信的规则。', '找到自己身世的记录', '异常感知', {unreal:14, intellect:8, empathy:-10, health:-6}, {unreal: 32, intellect: 63, health: 56, wealth: 20}, '一份出生记录上的名字每天都会改变，只有你的不变。'],
    ['bell', '钟楼守夜人的孩子', '在整点报时的钟声里长大，认得城里每一条夜里才开门的巷子。', '查清父亲最后一次敲错钟的夜晚', '听声辨位', {intellect:10, grit:8, fame:-8, wealth:-6}, {intellect: 68, grit: 60, wealth: 12, fame: 20, health: 62}, '钟楼夹墙里有一份被划掉名字的值夜表。'],
    ['map', '制图局抄录员的学徒', '每天描别人走过的路，自己却没出过城。', '画一张属于自己的、标注真相的地图', '过目成图', {intellect:14, empathy:-10, health:-6, influence:-6}, {intellect: 80, empathy: 34, wealth: 18, health: 55}, '一份官方地图上，有一座城被反复擦掉又补上。'],
    ['salt', '盐商家族的庶子', '家里最有钱，也最不把你的话当话。', '拿到一本能自己作主的账', '账目心算', {wealth:14, intellect:8, grit:-10, empathy:-8}, {wealth: 78, influence: 28, empathy: 30, grit: 35, health: 60}, '账房里有一笔支出，收款人写的是你的名字。'],
    ['stagehand', '戏台后台的道具师', '台上演的都是别人的悲欢，你负责让刀在恰当的时候落地。', '让一出被禁的戏重新上台', '临场应变', {empathy:10, grit:8, fame:-8, wealth:-6}, {empathy: 66, grit: 62, fame: 26, wealth: 14, health: 60}, '一只道具箱底压着半张没有落款的戏单。'],
    ['courier', '驿站的老信使', '替别人送了十年信，只有一封是写给自己的。', '把一封没能送到的信送到该去的地方', '认路记人', {grit:12, health:8, intellect:-8, wealth:-6}, {health: 78, grit: 70, influence: 24, wealth: 10, intellect: 40}, '一封盖着作废邮戳的信，收件人是十年前的你。'],
    ['foundry', '铸造厂炉前工的孩子', '从小在铁水与火星边长大，知道什么东西经得住烧。', '铸出一件不被人拿去当兵器的东西', '火候手感', {grit:12, health:10, empathy:-8, intellect:-6}, {health: 82, grit: 68, intellect: 50, wealth: 12, empathy: 32}, '炉底清出一块刻着陌生徽记的残模。'],
    ['exile', '被除名的世家旁支', '族谱上你的那一行被人用墨涂了，宅子还认得你。', '把自己的名字重新写回去', '旧礼熟稔', {influence:12, intellect:8, fame:-10, empathy:-6}, {influence: 40, fame: 24, intellect: 58, wealth: 16, health: 60}, '祠堂供着一份没有正文的除名文书。'],
    ['diver', '采珠船上的潜水少年', '水下的事只有你见过，岸上的人只问值多少钱。', '弄清海底那盏灯为什么一直亮着', '闭气定神', {grit:12, health:12, unreal:6, intellect:-10, wealth:-8}, {health: 88, grit: 74, unreal: 18, wealth: 8, intellect: 38}, '你捞上来一只不会进水的旧铜匣。'],
    ['printer', '地下印书坊的排字工', '夜里排的字白天就会被人查禁，你记得每一个被删掉的句子。', '印完那本没有结尾的书', '过字不忘', {intellect:14, fame:-8, health:-6, influence:-6}, {intellect: 76, fame: 18, wealth: 12, empathy: 40, health: 58}, '一版校样上多出一段不是任何人写下的文字。'],
    ['watch', '巡夜更夫的养女', '跟着养父走遍全城的更道，学会在别人睡下时看清事情。', '查清养父最后一夜没敲的那梆子', '夜眼察微', {empathy:10, grit:8, wealth:-8, fame:-6}, {empathy: 70, grit: 64, health: 64, wealth: 10, intellect: 52}, '更房墙上刻着一串不属于任何时辰的记号。'],
    ['apothecary', '药铺的尝药学徒', '每一味新药都先过你的舌头，没人问过你愿不愿意。', '配出一张不必有人试药的药方', '辨味识性', {intellect:12, empathy:8, health:-8, grit:-6}, {intellect: 70, empathy: 58, health: 58, wealth: 18, grit: 40}, '药柜最底层有一只贴着你自己名字的瓷瓶。'],
    ['signal', '灯塔看守的孩子', '替过往的船守着一盏灯，也替它们记下没回来的那些。', '等一艘本该十年前回港的船', '守灯不误', {grit:14, health:8, unreal:6, influence:-10, wealth:-6}, {grit: 76, health: 72, unreal: 20, wealth: 12, influence: 14}, '灯塔日志里有一页写着尚未发生的风暴。'],
  ].map(([id, name, desc, goal, talent, traits, attrs, hook]) => ({id, name, desc, goal, talent, traits, attrs: {...base, ...attrs}, hook, age: 18}));
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const num = (n, fallback) => Number.isFinite(Number(n)) ? Number(n) : fallback;
  // ponytail: 旧存档只有单字段 skill(+8)，没有 traits 时按老规则回退，不迁移历史存档。
  function traitBonus(s, skill) {
    const b = s?.birth;
    const fromBirth = b?.traits ? (num(b.traits[skill], 0)) : (b?.skill === skill ? 8 : 0);
    return clamp(Math.round(fromBirth + num(s?.traitMods?.[skill], 0)), -30, 30);
  }
  function traitView(s) {
    return Object.fromEntries(keys.filter(k => traitBonus(s, k)).map(k => [k, traitBonus(s, k)]));
  }
  // 模型每回合最多给一条 traitShift；本地限幅并把单属性累计修正钳在 ±20，防止滚雪球。
  function applyTraitShift(s, raw) {
    if (!raw || !keys.includes(raw.skill)) return null;
    const delta = clamp(Math.round(num(raw.delta, 0)), -8, 8);
    const reason = String(raw.reason || '').slice(0, 60);
    if (!delta || !reason.trim()) return null;
    const old = clamp(num(s.traitMods?.[raw.skill], 0), -20, 20);
    const next = clamp(old + delta, -20, 20);
    const applied = next - old;
    if (!applied) return null;
    s.traitMods = {...(s.traitMods || {}), [raw.skill]: next};
    return {skill: raw.skill, delta: applied, reason, total: traitBonus(s, raw.skill)};
  }
  function draw(rng = Math.random) {
    const pool = [...origins];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, 3);
  }
  function migrate(s) {
    s.attrs = Object.fromEntries(keys.map(k => [k, clamp(num(s.attrs?.[k], base[k]), 0, 100)]));
    s.memory ||= {goal: s.birth?.goal || '找到值得自己坚持的生活', cast: [], threads: [], summary: '', world: '', moment: '', factions: []};
    s.memory.world ||= '';
    s.memory.moment ||= '';
    s.memory.factions ||= [];
    s.journal ||= [];
    s.log ||= [];
    s.styleVote ||= {};
    s.temperVote ||= {};
    s.choiceCount ||= 0;
    s.traitMods ||= {};
    s.traitLog ||= [];
    s.wishHeat ||= 0;
    s.scene = Object.fromEntries(sceneInfo.map(x => [x.key, clamp(num(s.scene?.[x.key], 40),0,100)]));
    return s;
  }
  function check(raw, index = 0) {
    const defaults = ['empathy', 'grit', 'intellect'];
    return {
      skill: keys.includes(raw?.skill) ? raw.skill : defaults[index % 3],
      difficulty: clamp(Math.round(num(raw?.difficulty, 45)), 25, 80),
      risk: ['low', 'medium', 'high'].includes(raw?.risk) ? raw.risk : ['low', 'medium', 'high'][index % 3],
      reward: keys.includes(raw?.reward) ? raw.reward : ['influence', 'wealth', 'unreal'][index % 3],
      cost: keys.includes(raw?.cost) ? raw.cost : 'health',
    };
  }
  function odds(s, option) {
    const c = check(option.check);
    const bonus = traitBonus(s, c.skill);
    return clamp(Math.round(60 + (s.attrs[c.skill] - c.difficulty) * 0.75 + bonus - Math.round(((s.scene?.pressure ?? 50)-50)/6)), 15, 95);
  }
  function stakes(s, option) {
    const c = check(option.check);
    const basePrice = {low:2,medium:5,high:9}[c.risk] + (option.major ? 2 : 0);
    const danger = clamp(num(s.scene?.danger, 40), 0, 100);
    // 危险度只放大「受挫」的代价：0→0.5倍，50→1.25倍，100→2倍。
    // 成功代价固定为基础的一半，不随危险度上涨，低危险度失手才真的只是小挫折。
    return {reward: {low:5,medium:9,high:14}[c.risk] + (option.major ? 4 : 0) + Math.floor((s.scene?.opportunity || 0)/25),
      price: Math.max(1, Math.round(basePrice * (0.5 + danger / 100 * 1.5))),
      successPrice: Math.max(1, Math.ceil(basePrice / 2))};
  }
  function resolve(s, option, rng = Math.random) {
    const c = check(option.check), chance = odds(s, option);
    const roll = Math.floor(rng() * 100) + 1, success = roll <= chance;
    const {reward, price, successPrice} = stakes(s,option);
    const delta = Object.fromEntries(keys.map(k => [k, 0]));
    delta[c.skill] += success ? 2 : 3;
    delta[c.reward] += success ? reward : 0;
    delta[c.cost] -= success ? successPrice : price;
    const attrs = Object.fromEntries(keys.map(k => [k, clamp(s.attrs[k] + delta[k], 0, 100)]));
    keys.forEach(k => delta[k] = attrs[k] - s.attrs[k]);
    return {success, chance, roll, skill: c.skill, delta, attrs, risk: c.risk};
  }
  function memory(previous, raw) {
    const short = (v, max) => typeof v === 'string' ? v.slice(0, max) : '';
    const list = (v, fallback) => Array.isArray(v) ? v.filter(x => typeof x === 'string').slice(0, 6).map(x => short(x, 100)) : fallback;
    return {goal: previous.goal, summary: short(raw?.summary, 600) || previous.summary,
      cast: list(raw?.cast, previous.cast), threads: list(raw?.threads, previous.threads),
      world: short(raw?.world, 300) || previous.world || '',
      moment: short(raw?.moment, 120) || previous.moment || '',
      factions: list(raw?.factions, previous.factions || [])};
  }
  const api = {keys, labels, base, descriptions, sceneInfo, newScene, nextScene, stakes, origins, draw, migrate, check, odds, resolve, memory, traitBonus, traitView, applyTraitShift};
  if (typeof module !== 'undefined') module.exports = api;
  root.LifeRules = api;
})(globalThis);
