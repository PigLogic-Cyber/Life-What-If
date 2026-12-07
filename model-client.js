/* A small OpenAI-compatible Chat Completions client. No SDK or key logging. */
(function(root) {
  const CONFIG_KEY = 'life-what-if/model-config/v1';
  // Historical provider adapter example. Display coefficients,
  // not API prices or promises that a promotional rate will remain available.
  // id = 实测可调通的规范模型 ID。Hy4 flash 的目录条目 hy4flash-free/hy4flash 对已发布
  // 应用返回 model_not_granted；fast-model 是同一模型的可用别名（响应 model=hy4-flash-free）。
  const WORKBUDDY_POOL = [
    {name:'Hy4 flash',factor:0.00,id:'fast-model'},
    {name:'GLM-5.3-Flash',factor:0.08,id:'glm-5.3-flash'},
    {name:'Space-Bunny',factor:0.08,id:'space-bunny'},
    {name:'MiniMax-M3.1-Flash',factor:0.08,id:'minimax-m3.1-flash'},
    {name:'DeepSeek-V4.1-Flash',factor:0.11,id:'deepseek-v4.1-flash'},
  ];
  const modelNameKey = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g,'');
  function describeWorkBuddyError(error, stage, endpoint) {
    const code = error?.error?.code || error?.code || '';
    if (stage === 'sdk') return '默认服务的 SDK 未成功加载。可刷新重试，或使用自定义兼容接口；自定义接口不依赖此 SDK。';
    if (code === 'WB_MODEL_LIST_TIMEOUT' || error?.name === 'AbortError') return `模型 SDK 已加载，但读取默认网关 ${endpoint} 的模型列表超时。尚未进入模型生成阶段。请检查原项目云服务或改用自定义兼容接口。`;
    if (code === 'gateway_network_error' || error instanceof TypeError) return `模型 SDK 已加载，但无法连接默认网关 ${endpoint} 的模型列表（TLS 握手前连接被重置，常见于线上站点已下线或平台域名服务异常）。这不是本机网页未启动，也不是五个模型都不可用；尚未取得模型列表。请在「设置—数据管理—应用」确认该应用仍在线，必要时重新发布站点；也可配置自定义兼容接口。`;
    // 这两个都比状态码更具体，必须排在 401/403 分支之前，否则会被笼统的“拒绝访问”吃掉。
    if (code === 'capability_disabled') return `已连上默认网关 ${endpoint}，但这个应用是「轻量发布」，创建时没有声明接入大模型，服务端因此拒绝全部模型调用（不是网络故障，也不是五个模型各自不可用）。「设置—数据管理—应用」没有事后补开的开关：请打开该应用的原任务对话，说明「给这个应用接入大模型，升级为网站应用」并更新发布（链接不变）；或改用已接入大模型能力的站点 / 在「模型接口配置」里填自定义兼容接口。刷新、换模型、反复重连都无效。`;
    if (String(code).startsWith('auth_')) return `默认服务拒绝了本次请求：请求来源（Origin）与线上应用域名不匹配。默认服务必须从 ${endpoint} 打开；本机 127.0.0.1 / localhost 页面请改用自定义兼容接口。`;
    if ([401,403].includes(error?.status)) return '默认网关拒绝访问。请检查原 WorkBuddy 项目的应用访问配置；更换候选模型不能解决访问权限问题。';
    return `模型 SDK 已加载，但默认网关 ${endpoint} 没有成功返回模型列表。请检查原项目云服务状态或配置自定义兼容接口。`;
  }
  function resolveWorkBuddyPool(models) {
    if (!Array.isArray(models)) throw new Error('模型列表格式不正确。');
    const usable = m => m && typeof m.id === 'string' && m.id.trim()
      && m.disabled !== true && m.enabled !== false;
    return WORKBUDDY_POOL.map(candidate => {
      const matches = models.filter(m => m && typeof m.id === 'string' && m.id.trim()
        && [m.name,m.id].some(name => modelNameKey(name) === modelNameKey(candidate.name)));
      // 同名目录条目未必对应用开放（hy4flash-free → model_not_granted）：列表里有
      // 实测可用的预置 ID 时优先用它；否则维持原来的按名字匹配，不擅自改用池外模型。
      const preferred = candidate.id ? models.find(m => usable(m) && m.id === candidate.id) : null;
      const model = preferred || matches.find(usable) || null;
      return {...candidate,model:model || null,status:model ? '列表可选，未生成测试' : matches.length ? '接口标记为停用' : '接口列表未提供'};
    });
  }
  async function probeWorkBuddy(client, id, timeoutMs = 30000) {
    const controller = new AbortController();
    let timer;
    const probe = async () => {
      let text = '';
      for await (const chunk of client.llm.chat.completions.create({
        model:id,stream:true,response_format:{type:'json_object'},signal:controller.signal,
        messages:[{role:'system',content:'只输出合法JSON，不要推理或解释。'},
          {role:'user',content:'为互动小说生成一个简短测试场景，narrative限30字。输出yearTitle、narrative和3个options。每项需type（real、leap、weird各一个）、title、desc、check。check需skill（intellect/empathy/grit之一）、difficulty（整数45）、risk（low/medium/high各一个）、reward（wealth）、cost（health）。各选项行动不同。'}],
      })) text += chunk.choices?.[0]?.delta?.content || '';
      return text;
    };
    try {
      return await Promise.race([probe(),new Promise((_,reject)=>{
        timer=setTimeout(()=>{controller.abort();reject(new Error('30秒内未完成故事格式测试'));},timeoutMs);
      })]);
    } finally {clearTimeout(timer);controller.abort();}
  }
  function normalize(raw = {}) {
    if (raw.provider !== 'custom') return {provider:'workbuddy'};
    let url;
    try { url = new URL(String(raw.baseUrl || '').trim()); }
    catch { throw new Error('请输入完整的接口地址，例如 https://你的服务地址/v1'); }
    const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
      throw new Error('远程接口需使用 HTTPS；本机 localhost / 127.0.0.1 接口可使用 HTTP。');
    }
    if (url.username || url.password || url.search || url.hash) throw new Error('接口地址不能包含账号、密码、查询参数或片段；API Key 请填在专用输入框。');
    const model = String(raw.model || '').trim();
    if (!model || model.length > 200) throw new Error('请填写服务商提供的模型 ID（最多200字符）。');
    const apiKey = String(raw.apiKey || '').trim();
    if (/[\r\n]/.test(apiKey)) throw new Error('API Key 不能包含换行。');
    return {provider:'custom',baseUrl:url.href.replace(/\/+$/,''),model,apiKey,
      rememberKey:raw.rememberKey === true,jsonMode:raw.jsonMode === true};
  }
  function endpoint(config) {
    return config.baseUrl.endsWith('/chat/completions') ? config.baseUrl : config.baseUrl + '/chat/completions';
  }
  function persist(storage, config) {
    const c = normalize(config);
    const saved = {...c};
    if (!c.rememberKey) delete saved.apiKey;
    storage.setItem(CONFIG_KEY, JSON.stringify(saved));
    return c;
  }
  function restore(storage) {
    try { return normalize(JSON.parse(storage.getItem(CONFIG_KEY) || '{}')); }
    catch { return {provider:'workbuddy'}; }
  }
  async function complete(raw, messages, options = {}) {
    const c = normalize(raw);
    if (c.provider !== 'custom') throw new Error('尚未选择自定义接口。');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs || 90000);
    try {
      const headers = {'Content-Type':'application/json'};
      if (c.apiKey) headers.Authorization = 'Bearer ' + c.apiKey;
      const body = {model:c.model,messages,stream:false};
      // Temperature is deliberately omitted for compatibility with reasoning models.
      if (c.jsonMode && !options.probe) body.response_format = {type:'json_object'};
      const response = await (options.fetchImpl || fetch)(endpoint(c), {
        method:'POST',headers,body:JSON.stringify(body),signal:controller.signal,
        credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
      });
      if (!response.ok) {
        const labels = {400:'请求格式或模型参数不兼容，请检查模型 ID，并尝试关闭 JSON 模式',
          401:'API Key 无效或未填写',403:'接口拒绝访问，请检查模型权限或访问限制',
          404:'接口路径或模型不存在，请检查 Base URL 和模型 ID',
          429:'额度不足或请求过于频繁，请检查服务商账户'};
        // Do not display the remote body: some gateways echo headers or secrets.
        throw new Error(`接口返回 HTTP ${response.status}：${labels[response.status] || '服务暂时不可用，请稍后重试'}`);
      }
      let data;
      try { data = await response.json(); }
      catch { throw new Error('接口没有返回 JSON，请确认它是 Chat Completions 兼容接口。'); }
      const content = data.choices?.[0]?.message?.content;
      const text = typeof content === 'string' ? content : Array.isArray(content)
        ? content.filter(x => x?.type === 'text' && typeof x.text === 'string').map(x => x.text).join('') : '';
      if (!text.trim()) throw new Error('接口没有返回正文（choices[0].message.content），请换用支持文本对话的模型。');
      return text;
    } catch (error) {
      if (error.name === 'AbortError') throw new Error('模型请求超时，请重试或换用响应更快的模型。');
      if (error instanceof TypeError) throw new Error('无法连接接口：请检查网络、地址及服务商是否允许浏览器跨域（CORS）访问；本机服务也需允许当前网页来源。');
      throw error;
    } finally { clearTimeout(timer); }
  }
  const api = {CONFIG_KEY,WORKBUDDY_POOL,describeWorkBuddyError,resolveWorkBuddyPool,probeWorkBuddy,normalize,endpoint,persist,restore,complete};
  if (typeof module !== 'undefined') module.exports = api;
  root.ModelClient = api;
})(globalThis);
