const {test}=require('node:test');
const assert=require('node:assert/strict');
const M=require('./model-client.js');
const config={provider:'custom',baseUrl:'https://example.com/v1/',model:'test-model',apiKey:'test-only-key'};
const ok=text=>({ok:true,json:async()=>({choices:[{message:{content:text}}]})});
test('SDK and gateway errors have different actionable explanations',()=>{
  assert.match(M.describeWorkBuddyError({},'sdk','https://example.com'),/SDK 未成功加载/);
  const gateway=M.describeWorkBuddyError({error:{code:'gateway_network_error'}},'gateway','https://example.com');
  assert.match(gateway,/SDK 已加载/);assert.match(gateway,/尚未取得模型列表/);assert.match(gateway,/https:\/\/example.com/);
  assert.match(M.describeWorkBuddyError({code:'WB_MODEL_LIST_TIMEOUT'},'gateway','https://example.com'),/超时/);
  assert.match(M.describeWorkBuddyError({status:403},'gateway','https://example.com'),/拒绝访问/);
  const capMsg = M.describeWorkBuddyError({status:403,error:{code:'capability_disabled'}},'gateway','https://example.com');
  assert.match(capMsg,/轻量发布/);
  assert.match(capMsg,/接入大模型/);
  assert.match(capMsg,/自定义兼容接口/);
  assert.doesNotMatch(capMsg,/开启 AI \/ 大模型能力/);
  assert.match(M.describeWorkBuddyError({error:{code:'auth_origin_mismatch'}},'gateway','https://example.com'),/Origin/);
});
test('five screenshot candidates stay ordered; resolve actual IDs without expensive fallback',()=>{
  assert.equal(M.WORKBUDDY_POOL.length,5);
  assert.deepEqual(M.WORKBUDDY_POOL.map(c=>c.factor),[0,0.08,0.08,0.08,0.11]);
  const rows=M.resolveWorkBuddyPool([
    {id:'server-specific-id',name:'Hy4 flash',enabled:true},
    {id:'glm-5.3-flash',enabled:false},
    {id:'space-bunny',disabled:true},
    {id:'minimax-m3.1-flash',enabled:true},
    {id:'deepseek-v4-flash',name:'DeepSeek-V4-Flash'},
    {id:'expensive-default',isDefault:true},
  ]);
  assert.equal(rows[0].model.id,'server-specific-id');
  assert.equal(rows[1].model,null);assert.equal(rows[2].model,null);
  assert.equal(rows[3].model.id,'minimax-m3.1-flash');assert.equal(rows[4].model,null);
  assert.ok(M.resolveWorkBuddyPool([{id:'auto'}]).every(c=>!c.model));
});
test('five candidates carry IDs that are actually granted; Hy4 flash avoids model_not_granted',()=>{
  assert.deepEqual(M.WORKBUDDY_POOL.map(c=>c.id),
    ['fast-model','glm-5.3-flash','space-bunny','minimax-m3.1-flash','deepseek-v4.1-flash']);
  // 目录里同名的 hy4flash-free 对已发布应用返回 model_not_granted，必须优先用预置的 fast-model。
  const live=M.WORKBUDDY_POOL.map(c=>({id:c.id,name:c.name,enabled:true}))
    .concat([{id:'hy4flash-free',name:'Hy4 flash',enabled:true}]);
  assert.deepEqual(M.resolveWorkBuddyPool(live).map(r=>r.model?.id),M.WORKBUDDY_POOL.map(c=>c.id));
});
test('pool probes use supplied real ID, streaming JSON and bounded timeout',async()=>{
  let request;
  const client={llm:{chat:{completions:{async *create(req){request=req;yield {choices:[{delta:{content:'{"ok":true}'}}]}}}}}};
  assert.equal(await M.probeWorkBuddy(client,'actual-id'),'{"ok":true}');
  assert.equal(request.model,'actual-id');assert.equal(request.response_format.type,'json_object');
  const stuck={llm:{chat:{completions:{async *create(req){await new Promise((_,reject)=>req.signal.addEventListener('abort',()=>reject(new Error('aborted'))));}}}}};
  await assert.rejects(M.probeWorkBuddy(stuck,'actual-id',5));
});
test('endpoint normalization and protocol validation',()=>{
  assert.equal(M.endpoint(M.normalize(config)),'https://example.com/v1/chat/completions');
  assert.equal(M.endpoint(M.normalize({...config,baseUrl:'http://127.0.0.1:1234/v1/chat/completions'})),'http://127.0.0.1:1234/v1/chat/completions');
  for(const baseUrl of ['http://example.com/v1','javascript:alert(1)','https://user:pass@example.com/v1','https://example.com/v1?api_key=test'])assert.throws(()=>M.normalize({...config,baseUrl}));
  assert.throws(()=>M.normalize({...config,model:''}));
  assert.throws(()=>M.normalize({...config,apiKey:'key\nheader'}));
});
test('key persistence is explicit and clearing removes stored credentials',()=>{
  const values=new Map();const storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};
  M.persist(storage,config);assert.ok(!values.get(M.CONFIG_KEY).includes(config.apiKey));
  assert.equal(M.restore(storage).apiKey,'');
  M.persist(storage,{...config,rememberKey:true});assert.equal(M.restore(storage).apiKey,config.apiKey);
  M.persist(storage,{...config,rememberKey:false});assert.ok(!values.get(M.CONFIG_KEY).includes(config.apiKey));
  M.persist(storage,{...config,rememberKey:true});M.persist(storage,{provider:'workbuddy'});assert.ok(!values.get(M.CONFIG_KEY).includes(config.apiKey));
});
test('custom request routes key in headers only and supports text parts',async()=>{
  let request;
  const text=await M.complete(config,[{role:'user',content:'test'}],{fetchImpl:async(url,opts)=>{request={url,...opts};return ok([{type:'text',text:'connected'}])}});
  assert.equal(text,'connected');assert.equal(request.headers.Authorization,'Bearer '+config.apiKey);
  assert.equal(request.credentials,'omit');assert.equal(request.redirect,'error');assert.ok(!request.body.includes(config.apiKey));
  const body=JSON.parse(request.body);assert.equal(body.model,config.model);assert.equal(body.stream,false);assert.ok(!body.response_format);assert.ok(!('temperature' in body));
});
test('JSON mode is opt-in and skipped for simple connection probes',async()=>{
  const bodies=[];const fetchImpl=async(_,o)=>{bodies.push(JSON.parse(o.body));return ok('connected')};
  await M.complete({...config,jsonMode:true},[],{fetchImpl});
  await M.complete({...config,jsonMode:true},[],{fetchImpl,probe:true});
  assert.equal(bodies[0].response_format.type,'json_object');assert.ok(!bodies[1].response_format);
});
test('actionable errors do not echo gateway response or secrets',async()=>{
  await assert.rejects(M.complete(config,[],{fetchImpl:async()=>({ok:false,status:401,json:async()=>({error:config.apiKey})})}),e=>e.message.includes('401')&&!e.message.includes(config.apiKey));
  await assert.rejects(M.complete(config,[],{fetchImpl:async()=>{throw new TypeError('Failed to fetch')}}),/CORS/);
  await assert.rejects(M.complete(config,[],{fetchImpl:async()=>ok('')}),/没有返回正文/);
  await assert.rejects(M.complete(config,[],{timeoutMs:5,fetchImpl:async(_,o)=>new Promise((_,reject)=>o.signal.addEventListener('abort',()=>reject(Object.assign(new Error(),{name:'AbortError'}))))}),/超时/);
});
