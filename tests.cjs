const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const R = require('./mechanics.js');
const ModelClient = require('./model-client.js');
test('birth draws are unique; mixed traits raise and lower different checks', () => {
  for(let i=0;i<100;i++) assert.equal(new Set(R.draw().map(x=>x.id)).size,3);
  const s=R.migrate({attrs:{...R.base},birth:R.origins[0]});
  const intel={check:{skill:'intellect',difficulty:45}};
  const emp={check:{skill:'empathy',difficulty:45}};
  assert.equal(R.odds(s,intel)-R.odds({...s,birth:null},intel),R.origins[0].traits.intellect);
  assert.equal(R.odds(s,emp)-R.odds({...s,birth:null},emp),R.origins[0].traits.empathy);
  assert.ok(R.odds({...s,attrs:{...s.attrs,intellect:80}},intel)>R.odds(s,intel));
  // 旧存档只有单字段 skill(+8)，不能因为改版就让它失效
  assert.equal(R.traitBonus(R.migrate({attrs:{...R.base},birth:{skill:'grit'}}),'grit'),8);
});
test('success, failure, scene effects and bounds use one settlement', () => {
  const s=R.migrate({attrs:{...R.base}, scene:{pressure:50, opportunity:50, danger:60}});
  const o={check:{skill:'intellect',difficulty:45,risk:'high',reward:'wealth',cost:'health'}};
  const win=R.resolve(s,o,()=>0), lose=R.resolve(s,o,()=>0.99);
  assert.equal(win.success,true);assert.equal(lose.success,false);
  assert.equal(win.delta.wealth,16);assert.equal(lose.delta.health,-13);assert.equal(lose.delta.intellect,3);
  assert.equal(s.attrs.wealth,30);
  assert.ok(R.odds({...s,scene:{...s.scene,pressure:100}},o)<R.odds(s,o));
  for(let i=0;i<400;i++) {
    const r=R.resolve(s,o);s.attrs=r.attrs;s.scene=R.nextScene(s.scene,r);
    Object.values(s.attrs).forEach(v=>assert.ok(v>=0&&v<=100));
    Object.values(s.scene).forEach(v=>assert.ok(v>=0&&v<=100));
  }
});
test('old saves, invalid checks and bounded narrative memory', () => {
  const s=R.migrate({attrs:{health:22,wealth:Infinity}});
  assert.equal(s.attrs.health,22);assert.equal(s.attrs.intellect,45);assert.equal(s.attrs.wealth,30);
  assert.equal(R.check({skill:'bad',difficulty:999,risk:'bad'}).difficulty,80);
  const m=R.memory(s.memory,{summary:'x'.repeat(900),cast:['a',{},null],threads:['clue']});
  assert.equal(m.summary.length,600);assert.deepEqual(m.cast,['a']);assert.equal(m.goal,s.memory.goal);
});
function harness() {
  const elements=new Map(),store=new Map();
  function element(id='') {
    if(elements.has(id)) return elements.get(id);
    const classes=new Set(id==='screen-play'||id==='screen-end'?['hidden']:[]);
    const el={textContent:'',innerHTML:'',value:'',disabled:false,dataset:{},children:[],
      classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x),toggle:(x,v)=>v?classes.add(x):classes.delete(x)},
      appendChild(x){this.children.push(x)},setAttribute(){},querySelectorAll(){return this.children}};
    elements.set(id,el);return el;
  }
  const c=vm.createContext({LifeRules:R,ModelClient,console,structuredClone,setTimeout,clearTimeout,AbortController,
    localStorage:{setItem:(k,v)=>store.set(k,v),getItem:k=>store.get(k),removeItem:k=>store.delete(k)},
    document:{querySelector:s=>element(s.slice(1)),querySelectorAll:()=>[],createElement:()=>element(Math.random().toString())}});
  vm.runInContext(fs.readFileSync(__dirname+'/app.js','utf8').replace(/boot\(\);\s*$/,''),c);
  const run=s=>vm.runInContext(s,c);
  c.response={yearTitle:'约定', narrative:'你把钥匙交给林舟。他答应在桥边等你。',profile:{name:'小林',startAge:18,origin:'修理铺'},
    options:['real','leap','weird'].map((type,i)=>({type,title:'行动'+i,desc:'寻找证据并承担后果',stake:'付出代价',check:{skill:'intellect',difficulty:45,risk:'low',reward:'wealth',cost:'health'}})),
    memory:{summary:'林舟保管钥匙',cast:['林舟：盟友'],threads:['欠条主人']},milestone:'林舟收下钥匙'};
  run('callJSON = async (payload) => { globalThis.payload = payload; return structuredClone(response); };');
  return {run,c,store,elements};
}
test('candidate testing selects cheapest passed model and does not change custom provider',async()=>{
  const {run,c}=harness();c.probeCalls=[];
  c.WorkBuddyCloud={createWorkBuddyCloud:()=>({llm:{
    models:{list:async()=>ModelClient.WORKBUDDY_POOL.map((m,i)=>({name:m.name,id:'actual-'+i}))},
    chat:{completions:{async *create(req){
      c.probeCalls.push(req.model);
      if(req.model==='actual-0')throw Error('unavailable');
      yield {choices:[{delta:{content:JSON.stringify(c.response)}}]};
    }}},
  }})};
  await run('testWorkBuddyPool()');
  assert.equal(run('modelId'),'actual-1');assert.equal(c.probeCalls.length,5);
  assert.equal(run('workBuddyPoolStatus[0].passed'),false);
  run('activeModelConfig={provider:"custom"};modelId="my-model"');
  await run('testWorkBuddyPool()');assert.equal(run('modelId'),'my-model');
});
test('gateway failure marks all candidates unverified and never substitutes outside pool',async()=>{
  const {run}=harness();
  run('globalThis.WorkBuddyCloud={createWorkBuddyCloud:()=>({llm:{models:{list:async()=>{throw Error("gateway offline")}}}})}');
  await assert.rejects(run('testWorkBuddyPool()'));
  assert.equal(run('modelId'),null);assert.equal(run('workBuddyPoolStatus.every(c=>c.status.startsWith("未验证"))'),true);
  run('WorkBuddyCloud.createWorkBuddyCloud=()=>({llm:{models:{list:async()=>[{id:"expensive-outside-pool",enabled:true}]}}})');
  await run('connectModel()');assert.equal(run('modelId'),null);
});
test('opening → turn → ending keeps memory and actual attributes',async()=>{
  const {run,c,store}=harness();
  await run('begin("测试", "", LifeRules.origins[0])');
  assert.equal(c.payload.attrs.intellect,72);
  await run('advance(state.options[0])');
  assert.equal(run('state.choiceCount'),1);assert.equal(run('state.journal.length'),1);
  assert.equal(c.payload.opening,c.response.narrative);
  assert.equal(run('state.attrs.wealth'),c.payload.resolution.attrs.wealth);
  run('state.alive=false;state.endingCause="limit"');
  await run('finish("limit")');assert.ok(store.size);assert.equal(c.payload.journal.length,1);
});
test('failed request preserves age and attributes, retries exact roll',async()=>{
  const {run}=harness();await run('begin("测试", "", LifeRules.origins[0])');
  const before=run('JSON.stringify(state.attrs)');
  run('callJSON=async()=>{throw Error("offline")};');
  await assert.rejects(run('advance(state.options[0])'));
  const roll=run('state.pending.result.roll');
  assert.equal(run('state.age'),18);assert.equal(run('state.choiceCount'),0);assert.equal(run('JSON.stringify(state.attrs)'),before);
  run('callJSON=async()=>structuredClone(response)');
  await run('advance(state.options[1])');assert.equal(run('state.choiceCount'),0);
  await run('advance(state.options[0])');assert.equal(run('state.lastResolution.roll'),roll);assert.equal(run('state.choiceCount'),1);
});
test('major turn flags follow the next batch; empty stories rejected',async()=>{
  const {run}=harness();await run('begin("测试", "0", LifeRules.origins[0])');
  run('state.majorTurns=[2]');await run('advance(state.options[0])');
  assert.equal(run('state.options.every(o=>o.major)'),true);
  assert.equal(run('acceptTurnRelaxed({narrative:"text",options:[]})'),false);
  assert.equal(run('pickStage("0").n'),run('STAGE_POOL[0].n'));
  const selected=new Set(Array.from({length:40},()=>run('pickStage("").n')));assert.ok(selected.size>1);
});
test('busy guard ignores double clicks and ending failure is recoverable',async()=>{
  const {run}=harness();
  await run('begin("测试", "0", LifeRules.origins[0])');
  await run('Promise.all([run(async()=>{await new Promise(r=>setTimeout(r,10));globalThis.count=(globalThis.count||0)+1}),run(async()=>{globalThis.count=(globalThis.count||0)+1})])');
  assert.equal(run('globalThis.count'),1);
  run('state.choiceCount=29;state.attrs.health=100;state.age=30;callJSON=async p=>{if(p.task==="ending")throw Error("offline");return structuredClone(response)}');
  await assert.rejects(run('advance(state.options[0])'));
  assert.equal(run('state.alive'),false);assert.equal(run('state.options.length'),0);
  run('callJSON=async()=>structuredClone(response)');await run('finish(state.endingCause)');assert.ok(run('state.ending'));
});
test('danger scales only the failure price; success price stays fixed',()=>{
  const o={check:{skill:'intellect',difficulty:45,risk:'high',reward:'wealth',cost:'health'}};
  const at=d=>R.migrate({attrs:{...R.base},scene:{pressure:50,opportunity:50,danger:d}});
  const low=R.stakes(at(0),o),high=R.stakes(at(100),o);
  assert.ok(high.price>low.price,`低${low.price} 高${high.price}`);
  assert.equal(high.successPrice,low.successPrice);
  assert.equal(R.resolve(at(0),o,()=>0).delta.health,-low.successPrice);
  assert.equal(R.resolve(at(100),o,()=>0.99).delta.health,-high.price);
  assert.equal(R.resolve(at(0),o,()=>0.99).delta.health,-low.price);
  assert.match(R.sceneInfo.find(x=>x.key==='danger').desc,/受挫/);
});
test('origin pool is 20 distinct starts, each with mixed positive/negative traits',()=>{
  assert.equal(R.origins.length,20);
  assert.equal(new Set(R.origins.map(x=>x.id)).size,20);
  assert.ok(R.origins.every(x=>x.hook&&x.goal&&x.attrs&&x.talent));
  for(const b of R.origins){
    const vals=Object.values(b.traits);
    assert.ok(Object.keys(b.traits).every(k=>R.keys.includes(k)),`${b.name} 特性键非法`);
    assert.ok(vals.some(v=>v>0)&&vals.some(v=>v<0),`${b.name} 没有正负混合`);
    assert.ok(vals.length>=3,`${b.name} 特性不足三条`);
    assert.ok(vals.every(v=>Math.abs(v)>=4&&Math.abs(v)<=16),`${b.name} 特性幅度越界`);
  }
  const seen=new Set();for(let i=0;i<400;i++)R.draw().forEach(x=>seen.add(x.id));
  assert.ok(seen.size>=18,`实际抽到 ${seen.size} 种`);
});
test('trait shifts are bounded, cumulative and clamped; invalid ones are dropped',()=>{
  const s=R.migrate({attrs:{...R.base},birth:R.origins[0]});
  assert.equal(R.traitView(s).intellect,12);
  const a=R.applyTraitShift(s,{skill:'intellect',delta:99,reason:'**工具箱**被搬走'});
  assert.equal(a.delta,8);assert.equal(R.traitView(s).intellect,20);
  const b=R.applyTraitShift(s,{skill:'empathy',delta:-99,reason:'欠条被撕'});
  assert.equal(b.delta,-8);assert.equal(R.traitView(s).empathy,-16);
  assert.equal(R.applyTraitShift(s,{skill:'nope',delta:5,reason:'x'}),null);
  assert.equal(R.applyTraitShift(s,{skill:'grit',delta:5,reason:''}),null);
  for(let i=0;i<10;i++)R.applyTraitShift(s,{skill:'grit',delta:8,reason:'反复'});
  assert.equal(R.traitView(s).grit,16); // -4 起步 +20 上限
  assert.ok(R.traitView(s).grit<=30);
});
test('world, moment and factions survive memory updates and old saves',()=>{
  const m=R.migrate({attrs:{...R.base}}).memory;
  assert.deepEqual(m.factions,[]);assert.equal(m.world,'');assert.equal(m.moment,'');
  const out=R.memory(m,{world:'被雾围住的城',moment:'雾今夜合拢',factions:['守夜人｜守住钟楼｜**铜钟**'],
    cast:['林舟｜账房｜盟友｜**半把钥匙**'],threads:['**欠条**的主人']});
  assert.equal(out.world,'被雾围住的城');assert.equal(out.moment,'雾今夜合拢');
  assert.equal(out.factions.length,1);assert.match(out.cast[0],/账房/);
  const next=R.memory(out,{summary:'后来'});
  assert.equal(next.world,'被雾围住的城');assert.equal(next.factions.length,1);
});
test('temper votes, bold rendering, world sections and ending MBTI',async()=>{
  const {run,c}=harness();
  assert.match(run('EXTRA_RULES'),/世界背景/);
  assert.match(run('EXTRA_RULES'),/mbtiReason/);
  assert.equal(run('mdBold("**铜钟**与<坏人>")'),'<strong>铜钟</strong>与&lt;坏人&gt;');
  await run('begin("测试","",LifeRules.origins[0])');
  const temps=Array.from(run('state.options.map(o=>o.temper)'));
  assert.equal(new Set(temps).size,3);
  assert.equal(run('state.memory.factions.length'),0);
  await run('advance(state.options[0])');
  assert.equal(run('Object.values(state.temperVote).reduce((a,b)=>a+b,0)'),1);
  assert.ok(run('typeof payload==="object"'));
  run('state.memory.world="雾城";state.memory.moment="雾合拢";state.memory.factions=["守夜人｜**铜钟**"];state.memory.cast=["林舟｜账房｜**半把钥匙**"];state.memory.threads=["**欠条**"]');
  await run('render()');
  const html=run('document.querySelector("#storyMemory").innerHTML');
  assert.match(html,/世界背景/);assert.match(html,/主要势力/);assert.match(html,/当前特性/);assert.match(html,/<strong>铜钟<\/strong>/);
  assert.doesNotMatch(run('document.querySelector("#goalText").textContent'),/修理铺保下来/);
  run('state.alive=false;state.endingCause="limit"');
  c.response={...c.response,mbti:'INFP',mbtiReason:'他一次次独自消化**半把钥匙**留下的事。'};
  await run('finish("limit")');
  assert.equal(run('state.ending.mbti'),'INFP');
  assert.match(run('state.ending.mbtiReason'),/半把钥匙/);
  assert.equal(run('state.ending.mbtiProfile.name'),'理想主义者');
  assert.match(run('document.querySelector("#endMbti").textContent'),/INFP/);
  assert.match(run('document.querySelector("#endMbtiName").textContent'),/理想主义者/);
  assert.match(run('document.querySelector("#endMbtiStrengths").textContent'),/共情力/);
  assert.match(run('document.querySelector("#endMbtiAdvice").textContent'),/柔软/);
  assert.equal(run('deriveMbti({E:3,I:0,S:0,N:5,T:1,F:0,J:0,P:2})'),'ENTP');
});
test('narrative bans stat numbers; settlement is story; wish stays hidden until chosen',async()=>{
  const {run,c}=harness();
  assert.match(run('SYSTEM_PROMPT'),/严禁写出任何「属性名＋数字／分数／增减」/);
  assert.match(run('EXTRA_RULES'),/正文绝不写结算数字/);
  // 终局正文必须显式要求，否则模型会把正文全塞进 novel、narrative 留空
  assert.match(run('EXTRA_RULES'),/终局必须给 narrative/);
  assert.match(require('fs').readFileSync(require('path').join(__dirname,'app.js'),'utf8'),/data\.narrative \|\| data\.novel/);
  run('Math.random=()=>0.99'); // 关掉所有随机窗口
  await run('begin("测试","",LifeRules.origins[0])');
  assert.equal('goal' in c.payload.birth,false);
  assert.equal('goal' in c.payload.memory,false);
  assert.equal(c.payload.hiddenWish,null);
  assert.ok(run('state.options.every(o=>!o.wish)'));
  c.response={...c.response,traitShift:{skill:'empathy',delta:6,reason:'他替**账房**挡了那杯酒'},milestone:'半张**欠条**换回一口箱子'};
  run('state.wishHeat=1;Math.random=()=>0');
  await run('advance(state.options[0])');
  assert.equal(run('LifeRules.traitView(state).empathy'),R.origins[0].traits.empathy+6);
  assert.ok(run('state.traitLog.length')>=1);
  assert.match(run('state.lastResolution.consequence'),/欠条/);
  assert.match(run('state.lastResolution.traitShift'),/账房/);
  assert.doesNotMatch(run('document.querySelector("#resolution").textContent'),/[+＋]\s?\d|[-−]\s?\d/);
  assert.ok(c.payload.hiddenWish&&c.payload.hiddenWish.text===R.origins[0].goal);
  assert.equal(run('state.options.filter(o=>o.wish).length'),1);
  await run('advance(state.options.find(o=>o.wish))');
  assert.equal(run('state.wishHeat'),2);
});
test('world database covers every stage and canon is sent to the narrator',async()=>{
  const {run,c}=harness();
  const db=fs.readFileSync(require('path').join(__dirname,'database/worlds.txt'),'utf8');
  const names=Array.from(run('STAGE_POOL.map(x=>x.n)'));
  for(const n of names) assert.ok(db.includes('@@ '+n+'\n'),`缺少舞台资料：${n}`);
  c.fetch=async()=>({ok:true,text:async()=>db});
  await run('begin("测试","0",LifeRules.origins[0])');
  assert.equal(c.payload.canon.source,'database/worlds.txt');
  assert.match(c.payload.canon.people,/钢铁侠/);
  assert.match(run('SYSTEM_PROMPT'),/advance正文520—760字/);
  assert.match(run('SYSTEM_PROMPT'),/空行分成三段/);
  assert.match(run('EXTRA_RULES'),/一年跨度与原作依据/);
});
test('all 16 MBTI profiles explain the type, strengths and encouragement',()=>{
  const {run}=harness();
  assert.equal(run('Object.keys(MBTI_PROFILES).length'),16);
  assert.equal(run('Object.values(MBTI_PROFILES).every(p=>p.name&&p.desc&&p.strengths&&p.advice)'),true);
});
test('option check explains experience gain instead of the old practice label',async()=>{
  const {run}=harness();await run('begin("测试","0",LifeRules.origins[0])');
  const text=run('checkText(state,state.options[0])');
  assert.match(text,/经历：/);assert.doesNotMatch(text,/练习/);
});
