(() => {
  'use strict';

  const cfg = window.APP_CONFIG || {};
  const configured = cfg.supabaseUrl && !cfg.supabaseUrl.includes('SEU-PROJETO') && cfg.supabaseAnonKey && !cfg.supabaseAnonKey.includes('SUA_CHAVE');
  const sb = configured ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}
  }) : null;

  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
  const money = n => Number(n || 0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
  const jpy = n => `¥ ${Math.round(Number(n || 0)).toLocaleString('pt-BR')}`;
  const uid = () => crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  const fmtDate = iso => {
    if(!iso) return '';
    const [y,m,d] = iso.split('-').map(Number);
    return new Date(y,m-1,d).toLocaleDateString('pt-BR',{weekday:'short',day:'2-digit',month:'2-digit'}).replace('.','');
  };

  const ROUTES=['agenda','hospedagens','transportes','custos','pessoas','ajustes'];
  const defaults = {
    trip_name:'Japão 2026', travelers:4, exchange_rate_brl_per_jpy:.034, exchange_rate_brl_per_usd:5.4,
    budget_brl:50000, period_start:'2026-09-23', period_end:'2026-10-14'
  };

  const state = {
    route:'agenda', session:null, member:null, profile:null, settings:null,
    items:[], expenses:[], lodgings:[], transports:[], profiles:[], invites:[], filterDate:'all', filterCity:'all', filterStatus:'all',
    contextDate:null, contextCity:null, channel:null, demo:!configured, packageData:null, officialTravelers:[],
    connection: configured ? 'connecting' : 'offline', connectionDetail: configured ? 'Conectando ao Supabase' : 'Supabase não configurado', recoveryMode:false,
    rates:{brlPerUnit:{BRL:1,USD:null,JPY:null},updatedAt:null,status:'idle'}
  };

  async function loadPackageData(){
    if(state.packageData) return state.packageData;
    const data = await fetch('./data/cronograma.json').then(r => r.json());
    state.packageData = data;
    state.officialTravelers = data.meta?.travelers_list || [];
    return data;
  }

  function fallbackBrlPerUnit(currency){
    if(currency === 'BRL') return 1;
    if(currency === 'USD') return Number(state.settings?.exchange_rate_brl_per_usd || defaults.exchange_rate_brl_per_usd);
    if(currency === 'JPY') return Number(state.settings?.exchange_rate_brl_per_jpy || defaults.exchange_rate_brl_per_jpy);
    return 1;
  }

  function liveBrlPerUnit(currency){
    return Number(state.rates?.brlPerUnit?.[currency] || 0) || fallbackBrlPerUnit(currency);
  }

  function convertCurrency(amount,from,to){
    const value = Number(amount || 0);
    if(!Number.isFinite(value)) return 0;
    if(from === to) return value;
    const inBRL = value * liveBrlPerUnit(from);
    return inBRL / liveBrlPerUnit(to);
  }

  async function refreshRates(silent=false){
    state.rates.status='loading';
    try{
      const [usdRes,jpyRes] = await Promise.all([
        fetch('https://api.frankfurter.dev/v2/rate/BRL/USD',{cache:'no-store'}),
        fetch('https://api.frankfurter.dev/v2/rate/BRL/JPY',{cache:'no-store'})
      ]);
      if(!usdRes.ok || !jpyRes.ok) throw new Error('Cotação indisponível');
      const [usd,jpy] = await Promise.all([usdRes.json(),jpyRes.json()]);
      if(!usd.rate || !jpy.rate) throw new Error('Resposta de cotação inválida');
      state.rates = {
        brlPerUnit:{BRL:1,USD:1/Number(usd.rate),JPY:1/Number(jpy.rate)},
        updatedAt:new Date().toISOString(),status:'ok'
      };
      localStorage.setItem('schultz-trip-rates-v1',JSON.stringify(state.rates));
      if(state.route==='custos') renderCosts();
      if(!silent) toast('Cotações atualizadas');
    }catch(err){
      const cached=localStorage.getItem('schultz-trip-rates-v1') || localStorage.getItem('japan2026-rates-v1');
      if(cached){
        try{ state.rates={...JSON.parse(cached),status:'cached'}; }catch{}
      }else state.rates.status='fallback';
      if(state.route==='custos') renderCosts();
      if(!silent) toast('Usando a última cotação disponível');
    }
  }

  function toast(msg){
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => t.classList.remove('show'), 2600);
  }

  function modal(html){
    $('#modalBody').innerHTML = html;
    const d = $('#modal');
    if(!d.open) d.showModal();
  }

  function closeModal(){ try{$('#modal').close()}catch{} }
  function avatarUrl(p){ return p?.avatar_url || ''; }
  function profileInitial(){ return (state.profile?.display_name || state.session?.user?.email || 'A')[0].toUpperCase(); }

  function renderProfileButton(){
    const b = $('#profileBtn');
    if(!b) return;
    const url = avatarUrl(state.profile);
    b.innerHTML = url
      ? `<img src="${esc(url)}" alt="Foto de perfil" onerror="this.remove();this.parentElement.innerHTML='<span>${esc(profileInitial())}</span>'">`
      : `<span>${esc(profileInitial())}</span>`;
  }

  function setConnection(status,detail=''){
    state.connection=status;
    state.connectionDetail=detail || ({online:'Conectado ao Supabase',connecting:'Conectando ao Supabase',offline:'Sem conexão com o Supabase'}[status] || status);
    const dot=$('#connectionDot'),btn=$('#connectionBtn');
    if(dot){ dot.className=`connection-dot ${status}`; }
    if(btn){ btn.setAttribute('aria-label',`Supabase: ${state.connectionDetail}`); btn.title=state.connectionDetail; }
  }

  async function checkConnection(silent=true){
    if(!configured || !sb){ setConnection('offline','Supabase não configurado'); return false; }
    if(!navigator.onLine){ setConnection('offline','Sem internet'); return false; }
    setConnection('connecting','Verificando Supabase…');
    try{
      const {error}=await sb.from('trip_settings').select('id').limit(1);
      if(error && !['PGRST116','42501'].includes(String(error.code||''))) throw error;
      setConnection('online','Conectado ao Supabase');
      if(!silent) toast('Supabase conectado');
      return true;
    }catch(err){
      setConnection('offline','Supabase indisponível');
      if(!silent) toast('Não foi possível conectar ao Supabase');
      return false;
    }
  }

  function nav(route){
    state.route = route;
    if(location.hash !== '#'+route) history.replaceState(null,'','#'+route);
    $$('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.route === route));
    render();
    window.scrollTo({top:0,behavior:'smooth'});
  }

  async function demoInit(){
    const raw = localStorage.getItem('schultz-trip-demo-v6') || localStorage.getItem('japan2026-demo-v5');
    if(raw){
      Object.assign(state, JSON.parse(raw));
      state.demo = true;
      state.route = 'agenda';
      await loadPackageData();
      return;
    }
    const data = await loadPackageData();
    const demoProfiles = (data.meta?.travelers_list || []).map((t,i)=>({
      id:`demo-traveler-${i+1}`,display_name:t.name,email:t.email||'',avatar_url:'',avatar_path:null
    }));
    state.session = {user:{id:'demo-traveler-1',email:'demo@local'}};
    state.member = {role:'admin'};
    state.profile = demoProfiles[0] || {id:'demo-traveler-1',display_name:'Viajante',email:'demo@local',avatar_url:'',avatar_path:null};
    state.settings = {...defaults,...data.meta,budget_brl:Math.max(defaults.budget_brl,Number(data.meta?.planned_total_brl||0))};
    state.items = data.items.map(x => ({...x,id:uid(),sort_order:x.seq,updated_at:new Date().toISOString()}));
    state.expenses = (data.expenses || []).map(x=>({...x,id:uid(),split_member_ids:[],updated_at:new Date().toISOString()}));
    state.lodgings = (data.lodgings || []).map(x=>({...x,id:uid(),updated_at:new Date().toISOString()}));
    state.transports = (data.transports || []).map(x=>({...x,id:uid(),updated_at:new Date().toISOString()}));
    state.profiles = demoProfiles;
    state.invites = [];
    saveDemo();
  }

  function saveDemo(){
    if(!state.demo) return;
    localStorage.setItem('schultz-trip-demo-v6', JSON.stringify({
      session:state.session, member:state.member, profile:state.profile, settings:state.settings,
      items:state.items, expenses:state.expenses, lodgings:state.lodgings, transports:state.transports, profiles:state.profiles, invites:state.invites
    }));
  }

  async function init(){
    await loadPackageData();
    const cachedRates=localStorage.getItem('schultz-trip-rates-v1') || localStorage.getItem('japan2026-rates-v1');
    if(cachedRates){ try{ state.rates={...JSON.parse(cachedRates),status:'cached'}; }catch{} }
    const requestedRoute = location.hash.replace('#','');
    if(ROUTES.includes(requestedRoute)) state.route = requestedRoute;
    $$('.nav-btn').forEach(b => b.addEventListener('click', () => nav(b.dataset.route)));
    $('#profileBtn').addEventListener('click', openProfile);
    $('#connectionBtn')?.addEventListener('click',()=>{ toast(state.connectionDetail); if(!state.demo) checkConnection(true); });
    window.addEventListener('online',()=>checkConnection(true));
    window.addEventListener('offline',()=>setConnection('offline','Sem internet'));
    if('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

    if(state.demo){
      await demoInit();
      if(ROUTES.includes(requestedRoute)) state.route = requestedRoute;
      renderProfileButton();
      $$('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.route === state.route));
      render();
      setConnection('offline','Modo demonstração — Supabase não conectado');
      refreshRates(true);
      return;
    }

    await checkConnection(true);
    const {data:{session}} = await sb.auth.getSession();
    state.session = session;
    sb.auth.onAuthStateChange((event,s) => {
      state.session = s;
      if(event==='PASSWORD_RECOVERY'){
        state.recoveryMode=true;
        setTimeout(openPasswordRecovery,80);
        return;
      }
      if(!s) renderAuth();
      else loadAll();
    });
    if(!session) renderAuth();
    else await loadAll();
    refreshRates(true);
  }

  function renderAuth(){
    const tripName=localStorage.getItem('schultz-trip-name') || state.packageData?.meta?.default_trip_name || state.packageData?.meta?.trip_name || 'Japão 2026';
    $('#tripTitle').textContent=tripName;
    $('#tripSubtitle').textContent=state.connection==='online'?'Supabase conectado':'Acesso colaborativo';
    $('#mainContent').innerHTML = `
      <section class="auth"><div class="auth-card">
        <img class="auth-logo" src="./assets/logo.jpg" alt="Schultz Trip">
        <span class="brand-kicker">SCHULTZ TRIP</span>
        <h1>${esc(tripName)}</h1>
        <p class="muted small">Entre com seu e-mail e senha para acessar os dados compartilhados da viagem.</p>
        <form id="authForm">
          <div class="field"><label>E-mail</label><input name="email" type="email" autocomplete="email" required></div>
          <div class="field"><label>Senha</label><input name="password" type="password" minlength="6" autocomplete="current-password" required></div>
          <button type="button" id="forgotBtn" class="forgot-link">Lembrar senha</button>
          <div class="actions"><button type="button" id="signupBtn" class="secondary">Criar conta</button><button class="primary">Entrar</button></div>
        </form>
        <p class="small muted">Contas podem ser liberadas por um administrador em Pessoas. O primeiro usuário do projeto continua sendo o administrador inicial.</p>
      </div></section>`;

    $('#authForm').addEventListener('submit', async e => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      const {error} = await sb.auth.signInWithPassword({email:f.get('email'),password:f.get('password')});
      if(error) toast(error.message);
    });
    $('#signupBtn').onclick = async () => {
      const f = new FormData($('#authForm'));
      const email=String(f.get('email')||'').trim().toLowerCase(),password=String(f.get('password')||'');
      if(!email || password.length<6) return toast('Informe e-mail e senha com pelo menos 6 caracteres');
      const {error} = await sb.auth.signUp({email,password});
      toast(error ? error.message : 'Conta criada. Se o e-mail foi convidado, o acesso será liberado ao entrar.');
    };
    $('#forgotBtn').onclick = openForgotPassword;
  }

  function openForgotPassword(prefill=''){
    if(state.demo) return toast('Recuperação de senha exige Supabase configurado');
    const current=prefill || document.querySelector('#authForm input[name="email"]')?.value || state.session?.user?.email || '';
    modal(`<div class="sheet-head"><div><span class="eyebrow">CONTA</span><h2>Lembrar senha</h2></div><button type="button" id="cancel" class="sheet-close">×</button></div>
      <p class="muted small">Enviaremos um link de redefinição para o e-mail cadastrado.</p>
      <div class="field"><label>E-mail</label><input id="forgotEmail" type="email" value="${esc(current)}" autocomplete="email"></div>
      <div class="actions"><button type="button" id="sendReset" class="primary">Enviar link</button></div>`);
    $('#cancel').onclick=closeModal;
    $('#sendReset').onclick=async()=>{
      const email=$('#forgotEmail').value.trim().toLowerCase();
      if(!email) return toast('Informe o e-mail');
      const redirectTo=location.href.split('#')[0];
      const {error}=await sb.auth.resetPasswordForEmail(email,{redirectTo});
      if(error) toast(error.message); else{ closeModal(); toast('Link de redefinição enviado para o e-mail'); }
    };
  }

  function openPasswordRecovery(){
    if(!state.session || state.demo) return;
    modal(`<div class="sheet-head"><div><span class="eyebrow">SEGURANÇA</span><h2>Crie uma nova senha</h2></div></div>
      <p class="muted small">Você entrou pelo link de recuperação. Defina sua nova senha para continuar.</p>
      <div class="field"><label>Nova senha</label><input id="newPassword" type="password" minlength="8" autocomplete="new-password" placeholder="Mínimo 8 caracteres"></div>
      <div class="field"><label>Confirmar senha</label><input id="newPassword2" type="password" minlength="8" autocomplete="new-password"></div>
      <div class="actions"><button type="button" id="saveNewPassword" class="primary">Atualizar senha</button></div>`);
    $('#saveNewPassword').onclick=async()=>{
      const a=$('#newPassword').value,b=$('#newPassword2').value;
      if(a.length<8) return toast('Use pelo menos 8 caracteres');
      if(a!==b) return toast('As senhas não coincidem');
      const {error}=await sb.auth.updateUser({password:a});
      if(error) return toast(error.message);
      state.recoveryMode=false; closeModal(); toast('Senha atualizada com sucesso');
      history.replaceState(null,'',location.pathname+location.search+'#agenda');
      await loadAll();
    };
  }

  async function ensureMembership(){
    let {data} = await sb.from('trip_members').select('*').eq('user_id',state.session.user.id).maybeSingle();
    if(!data){
      await sb.rpc('claim_trip_invite');
      ({data} = await sb.from('trip_members').select('*').eq('user_id',state.session.user.id).maybeSingle());
    }
    if(!data){
      const r = await sb.rpc('bootstrap_first_member');
      if(r.error && !String(r.error.message).includes('not first')) console.warn(r.error);
      ({data} = await sb.from('trip_members').select('*').eq('user_id',state.session.user.id).maybeSingle());
    }
    state.member = data || null;
  }

  async function loadAll(){
    try{
      await ensureMembership();
      if(!state.member){ renderNoAccess(); return; }
      const [ps,st,it,ex,lo,tr,pr,iv] = await Promise.all([
        sb.from('profiles').select('*').eq('id',state.session.user.id).maybeSingle(),
        sb.from('trip_settings').select('*').eq('id',1).maybeSingle(),
        sb.from('itinerary_items').select('*').order('date').order('sort_order'),
        sb.from('expenses').select('*').order('spent_at',{ascending:false}),
        sb.from('lodgings').select('*').order('check_in'),
        sb.from('transports').select('*').order('date').order('sort_order'),
        sb.from('profiles').select('*'),
        state.member.role === 'admin' ? sb.from('trip_invites').select('*').order('created_at',{ascending:false}) : Promise.resolve({data:[]})
      ]);
      const critical=[st,it,ex,lo,tr];
      const criticalError=critical.find(r=>r?.error)?.error;
      if(criticalError) throw criticalError;
      state.profile = ps.data || {id:state.session.user.id,email:state.session.user.email,display_name:state.session.user.email?.split('@')[0] || 'Viajante',avatar_url:'',avatar_path:null};
      state.settings = st.data || defaults;
      if(state.settings?.trip_name) localStorage.setItem('schultz-trip-name',state.settings.trip_name);
      state.items = it.data || [];
      state.expenses = ex.data || [];
      state.lodgings = lo.data || [];
      state.transports = tr.data || [];
      state.profiles = pr.data || [];
      state.invites = iv.data || [];
      setConnection('online','Conectado ao Supabase');
      renderProfileButton();
      subscribeRealtime();
      render();
      if(state.recoveryMode) setTimeout(openPasswordRecovery,80);
    }catch(e){
      console.error(e);
      setConnection('offline','Erro ao ler dados do Supabase');
      toast('Falha ao carregar dados');
    }
  }

  function renderNoAccess(){
    $('#mainContent').innerHTML = `<section class="auth"><div class="auth-card"><h1>Acesso ainda não liberado</h1><p class="muted">Seu usuário <b>${esc(state.session.user.email)}</b> existe, mas esse e-mail ainda não foi convidado para a viagem.</p><div class="actions"><button id="logout" class="secondary">Sair</button></div></div></section>`;
    $('#logout').onclick = () => sb.auth.signOut();
  }

  function subscribeRealtime(){
    if(state.channel) sb.removeChannel(state.channel);
    state.channel = sb.channel('schultz-trip-live-v6')
      .on('postgres_changes',{event:'*',schema:'public',table:'itinerary_items'},() => loadQuiet('itinerary_items'))
      .on('postgres_changes',{event:'*',schema:'public',table:'expenses'},() => loadQuiet('expenses'))
      .on('postgres_changes',{event:'*',schema:'public',table:'lodgings'},() => loadQuiet('lodgings'))
      .on('postgres_changes',{event:'*',schema:'public',table:'transports'},() => loadQuiet('transports'))
      .on('postgres_changes',{event:'*',schema:'public',table:'trip_settings'},() => loadQuiet('trip_settings'))
      .on('postgres_changes',{event:'*',schema:'public',table:'profiles'},() => loadQuiet('profiles'))
      .subscribe(status=>{
        if(status==='SUBSCRIBED') setConnection('online','Supabase + Realtime conectados');
        if(['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status) && navigator.onLine) setConnection('connecting','Realtime reconectando…');
      });
  }

  async function loadQuiet(table){
    try{
      if(table === 'itinerary_items'){
        const {data,error} = await sb.from(table).select('*').order('date').order('sort_order'); if(error) throw error;
        state.items = data || [];
      }
      if(table === 'expenses'){
        const {data,error} = await sb.from(table).select('*').order('spent_at',{ascending:false}); if(error) throw error;
        state.expenses = data || [];
      }
      if(table === 'lodgings'){
        const {data,error} = await sb.from(table).select('*').order('check_in'); if(error) throw error;
        state.lodgings = data || [];
      }
      if(table === 'transports'){
        const {data,error} = await sb.from(table).select('*').order('date').order('sort_order'); if(error) throw error;
        state.transports = data || [];
      }
      if(table === 'trip_settings'){
        const {data,error} = await sb.from(table).select('*').eq('id',1).maybeSingle(); if(error) throw error;
        state.settings = data || state.settings;
      }
      if(table === 'profiles'){
        const {data,error} = await sb.from(table).select('*'); if(error) throw error;
        state.profiles = data || [];
        state.profile = state.profiles.find(p => p.id === state.session.user.id) || state.profile;
        renderProfileButton();
      }
      setConnection('online','Supabase + Realtime conectados');
      render();
    }catch(e){ console.error(e); setConnection('offline','Falha de sincronização com o Supabase'); }
  }

  function render(){
    if(!state.session){ renderAuth(); return; }
    $$('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.route === state.route));
    const title = state.settings?.trip_name || 'Japão 2026';
    $('#tripTitle').textContent = title;
    $('#tripSubtitle').textContent = state.demo ? 'Modo demonstração local' : (state.connection==='online' ? 'Sincronizado em tempo real' : 'Sincronização indisponível');
    ({agenda:renderAgenda,hospedagens:renderLodgings,transportes:renderTransports,custos:renderCosts,pessoas:renderPeople,ajustes:renderSettings}[state.route] || renderAgenda)();
  }

  function countdown(){
    const d = new Date((state.settings?.period_start || defaults.period_start) + 'T00:00:00');
    return Math.ceil((d - new Date()) / 864e5);
  }

  function normStatus(v){ return String(v || 'N/A').trim().toUpperCase(); }

  function filteredItems(){
    return state.items.filter(x =>
      (state.filterDate === 'all' || x.date === state.filterDate) &&
      (state.filterCity === 'all' || x.city === state.filterCity) &&
      (state.filterStatus === 'all' || normStatus(x.status) === state.filterStatus)
    );
  }

  function selectedDateLabel(){
    return state.filterDate === 'all' ? 'Todos os dias' : fmtDate(state.filterDate);
  }

  function selectedStatusLabel(){
    const labels = {
      all:'Todos os status',
      'N/A':'N/A',
      'PENDENTE DE AGENDAMENTO':'Pendente de agendamento',
      'PENDENTE DE COMPRA':'Pendente de compra',
      'RESERVADO':'Reservado',
      'CONFIRMADO':'Confirmado'
    };
    return labels[state.filterStatus] || state.filterStatus;
  }

  function normalizePlace(v){ return String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(); }
  function primaryCityForDate(date){
    const cities=state.items.filter(x=>x.date===date && x.city).map(x=>x.city);
    if(!cities.length) return '';
    const counts=cities.reduce((a,c)=>(a[c]=(a[c]||0)+1,a),{});
    return Object.entries(counts).sort((a,b)=>b[1]-a[1])[0]?.[0] || cities[0];
  }
  function dateWithin(date,start,end,inclusiveEnd=true){
    if(!date || !start || !end) return false;
    return date>=start && (inclusiveEnd ? date<=end : date<end);
  }
  function lodgingsFor(date,city=''){
    const c=normalizePlace(city);
    return state.lodgings.filter(l=>dateWithin(date,l.check_in,l.check_out,true) && (!c || normalizePlace(l.city).includes(c) || c.includes(normalizePlace(l.city))));
  }
  function transportsFor(date,city=''){
    const c=normalizePlace(city);
    return state.transports.filter(t=>t.date===date && (!c || [t.origin,t.destination,t.departure,t.arrival].some(v=>normalizePlace(v).includes(c)) || c==='tokyo'));
  }
  function expensesFor(date,city=''){
    const c=normalizePlace(city);
    return state.expenses.filter(e=>{
      const dateMatch = e.spent_at===date || (e.related_date_start && e.related_date_end && dateWithin(date,e.related_date_start,e.related_date_end,true));
      const cityMatch = !c || !e.related_city || normalizePlace(e.related_city).includes(c) || c.includes(normalizePlace(e.related_city));
      return dateMatch && cityMatch;
    });
  }
  function dayContextBar(date,cities){
    const city=(cities||[])[0]||'';
    const lodging=lodgingsFor(date,city).length || lodgingsFor(date).length;
    const transport=transportsFor(date,city).length || transportsFor(date).length;
    const costs=expensesFor(date,city).length || expensesFor(date).length;
    return `<div class="day-links"><button data-context-route="hospedagens" data-context-date="${esc(date)}" data-context-city="${esc(city)}"><span>⌂</span><b>${lodging}</b><small>Hospedagem</small></button><button data-context-route="transportes" data-context-date="${esc(date)}" data-context-city="${esc(city)}"><span>⇄</span><b>${transport}</b><small>Transportes</small></button><button data-context-route="custos" data-context-date="${esc(date)}" data-context-city="${esc(city)}"><span>¥</span><b>${costs}</b><small>Gastos</small></button></div>`;
  }
  function goContext(route,date=null,city=null){
    state.contextDate=date||null; state.contextCity=city||null;
    if(route==='agenda' && date){ state.filterDate=date; state.filterCity='all'; state.filterStatus='all'; }
    nav(route);
  }

  function renderAgenda(){
    const items = filteredItems();
    const pendingItems = state.items.filter(x => normStatus(x.status).startsWith('PENDENTE'));
    const pending = pendingItems.length;
    const estimate = Number(state.packageData?.meta?.planned_total_brl || state.expenses.filter(e=>expenseType(e)==='shared').reduce((a,e)=>a+expenseBRL(e),0));
    const c = countdown();
    const activeFilters = [state.filterDate,state.filterCity,state.filterStatus].filter(v => v !== 'all').length;

    let html = `
      <div class="title-row"><div><h1 class="page-title">Roteiro</h1><p class="page-subtitle">Tudo da viagem em um só lugar.</p></div><button id="newItemTop" class="add-circle" aria-label="Nova atividade">+</button></div>
      <section class="hero">
        <div class="eyebrow">${c>0?`Faltam ${c} dias`:c===0?'É hoje!':'Viagem em andamento / concluída'}</div>
        <h1>${esc(state.settings?.trip_name || 'Japão 2026')}</h1>
        <div class="muted small">${esc(state.settings?.period_start || '')} → ${esc(state.settings?.period_end || '')}</div>
        <div class="kpis dashboard-kpis">
          <button class="kpi kpi-button" data-dashboard="activities"><b>${state.items.length}</b><span>atividades</span><em>Ver detalhes ›</em></button>
          <button class="kpi kpi-button" data-dashboard="pending"><b>${pending}</b><span>pendências</span><em>Ver detalhes ›</em></button>
          <button class="kpi kpi-button" data-dashboard="travelers"><b>${state.settings?.travelers || 4}</b><span>viajantes</span><em>Ver detalhes ›</em></button>
          <button class="kpi kpi-button" data-dashboard="estimate"><b>${money(estimate)}</b><span>estimado</span><em>Ver detalhes ›</em></button>
        </div>
      </section>

      <div class="section-title filter-title"><h2>Filtrar roteiro</h2>${activeFilters?`<button id="clearFilters" class="linklike">Limpar ${activeFilters}</button>`:''}</div>
      <section class="filter-panel">
        <button class="filter-choice" id="dateFilter"><span class="filter-icon">▦</span><span><small>Data</small><b>${esc(selectedDateLabel())}</b></span><i>›</i></button>
        <button class="filter-choice" id="cityFilter"><span class="filter-icon">⌖</span><span><small>Cidade</small><b>${esc(state.filterCity === 'all' ? 'Todas as cidades' : state.filterCity)}</b></span><i>›</i></button>
        <button class="filter-choice" id="statusFilter"><span class="filter-icon">✓</span><span><small>Status</small><b>${esc(selectedStatusLabel())}</b></span><i>›</i></button>
      </section>
      <div class="result-summary"><span>${items.length} ${items.length===1?'atividade':'atividades'}</span>${activeFilters?'<span>Filtros ativos</span>':''}</div>`;

    const groups = Object.groupBy ? Object.groupBy(items,x => x.date || 'sem-data') : items.reduce((a,x) => ((a[x.date || 'sem-data'] ??= []).push(x),a),{});
    for(const [date,arr] of Object.entries(groups)){
      const dayCities=[...new Set(arr.map(x=>x.city).filter(Boolean))];
      html += `<section class="day-section"><div class="day-head"><h2>${fmtDate(date)}</h2><span>${esc(dayCities.join(' • '))}</span></div>${dayContextBar(date,dayCities)}<div class="timeline">${arr.map(itemCard).join('')}</div></section>`;
    }
    if(!items.length) html += `<div class="empty">Nenhuma atividade com esses filtros.<br><button id="emptyClear" class="secondary compact">Limpar filtros</button></div>`;

    $('#mainContent').innerHTML = html;
    $('#newItemTop').onclick = () => openItem();
    $('#dateFilter').onclick = openDateFilter;
    $('#cityFilter').onclick = openCityFilter;
    $('#statusFilter').onclick = openStatusFilter;
    if($('#clearFilters')) $('#clearFilters').onclick = clearAgendaFilters;
    if($('#emptyClear')) $('#emptyClear').onclick = clearAgendaFilters;
    $$('[data-dashboard]').forEach(b => b.onclick = () => openDashboardDetail(b.dataset.dashboard));
    $$('[data-edit-item]').forEach(b => b.onclick = () => openItem(state.items.find(x => String(x.id) === b.dataset.editItem)));
    $$('[data-context-route]').forEach(b=>b.onclick=()=>goContext(b.dataset.contextRoute,b.dataset.contextDate,b.dataset.contextCity));
  }

  function clearAgendaFilters(){
    state.filterDate='all'; state.filterCity='all'; state.filterStatus='all'; renderAgenda();
  }

  function itemCard(x){
    const status = normStatus(x.status);
    const cls = status.includes('RESERVADO') || status.includes('CONFIRMADO') ? 'reservado' : status.includes('PENDENTE') ? 'pendente' : '';
    return `<article class="item-card">
      <div class="item-top"><span class="time">${esc(x.time || '—')}</span><span class="status ${cls}">${esc(status)}</span></div>
      <h3>${esc(x.activity)}</h3>
      <div class="meta"><span>⌖ ${esc(x.region || x.city || '')}</span>${x.duration?`<span>◷ ${esc(x.duration)}</span>`:''}</div>
      ${x.notes?`<div class="notes">${esc(x.notes)}</div>`:''}
      ${x.link?`<a class="activity-link" href="${esc(x.link)}" target="_blank" rel="noopener">Abrir link da atividade ↗</a>`:''}
      <div class="cost-line"><span>${Number(x.cost_brl_total || 0)>0?money(x.cost_brl_total):''}</span><button class="linklike" data-edit-item="${esc(x.id)}">Editar</button></div>
    </article>`;
  }

  function openDateFilter(){
    const dates = [...new Set(state.items.map(x => x.date).filter(Boolean))].sort();
    const counts = state.items.reduce((a,x)=>{ if(x.date) a[x.date]=(a[x.date]||0)+1; return a; },{});
    modal(`<div class="sheet-head"><div><span class="eyebrow">FILTRO</span><h2>Escolha o dia</h2></div><button type="button" id="closeSheet" class="sheet-close">×</button></div>
      <button class="select-all ${state.filterDate==='all'?'selected':''}" data-pick-date="all"><span>Todo o roteiro</span><b>${state.items.length} atividades</b></button>
      <div class="date-picker-grid">${dates.map(d=>{
        const dt=new Date(d+'T12:00:00');
        const wd=dt.toLocaleDateString('pt-BR',{weekday:'short'}).replace('.','');
        const day=dt.toLocaleDateString('pt-BR',{day:'2-digit'});
        const mon=dt.toLocaleDateString('pt-BR',{month:'short'}).replace('.','');
        return `<button class="date-tile ${state.filterDate===d?'selected':''}" data-pick-date="${d}"><small>${esc(wd)}</small><strong>${day}</strong><span>${esc(mon)}</span><em>${counts[d]||0}</em></button>`;
      }).join('')}</div>`);
    $('#closeSheet').onclick=closeModal;
    $$('[data-pick-date]').forEach(b=>b.onclick=()=>{state.filterDate=b.dataset.pickDate;closeModal();renderAgenda();});
  }

  function openCityFilter(){
    const cities = [...new Set(state.items.map(x => x.city).filter(x => x && x !== '—'))].sort();
    const counts = state.items.reduce((a,x)=>{ if(x.city && x.city!=='—') a[x.city]=(a[x.city]||0)+1; return a; },{});
    modal(`<div class="sheet-head"><div><span class="eyebrow">FILTRO</span><h2>Escolha a cidade</h2></div><button type="button" id="closeSheet" class="sheet-close">×</button></div>
      <div class="option-list"><button class="option-row ${state.filterCity==='all'?'selected':''}" data-pick-city="all"><span><b>Todas as cidades</b><small>Mostrar roteiro completo</small></span><strong>${state.items.length}</strong></button>
      ${cities.map(city=>`<button class="option-row ${state.filterCity===city?'selected':''}" data-pick-city="${esc(city)}"><span><b>${esc(city)}</b><small>${counts[city]} ${counts[city]===1?'atividade':'atividades'}</small></span><strong>›</strong></button>`).join('')}</div>`);
    $('#closeSheet').onclick=closeModal;
    $$('[data-pick-city]').forEach(b=>b.onclick=()=>{state.filterCity=b.dataset.pickCity;closeModal();renderAgenda();});
  }

  function openStatusFilter(){
    const opts=[
      ['all','Todos os status','Sem filtro de situação'],
      ['N/A','N/A','Itens sem ação necessária'],
      ['PENDENTE DE AGENDAMENTO','Pendente de agendamento','Reservas e horários a definir'],
      ['PENDENTE DE COMPRA','Pendente de compra','Ingressos e itens a comprar'],
      ['RESERVADO','Reservado','Itens já reservados'],
      ['CONFIRMADO','Confirmado','Itens confirmados']
    ];
    modal(`<div class="sheet-head"><div><span class="eyebrow">FILTRO</span><h2>Status da atividade</h2></div><button type="button" id="closeSheet" class="sheet-close">×</button></div>
      <div class="option-list">${opts.map(([v,l,d])=>{
        const count=v==='all'?state.items.length:state.items.filter(x=>normStatus(x.status)===v).length;
        return `<button class="option-row ${state.filterStatus===v?'selected':''}" data-pick-status="${v}"><span><b>${l}</b><small>${d}</small></span><strong>${count}</strong></button>`;
      }).join('')}</div>`);
    $('#closeSheet').onclick=closeModal;
    $$('[data-pick-status]').forEach(b=>b.onclick=()=>{state.filterStatus=b.dataset.pickStatus;closeModal();renderAgenda();});
  }

  function dashboardList(items, empty='Nenhum item encontrado.'){
    return items.length ? `<div class="dashboard-list">${items.map(x=>`<button class="dashboard-row" data-dash-item="${esc(x.id)}"><span><b>${esc(x.activity)}</b><small>${esc(fmtDate(x.date))} • ${esc(x.city||x.region||'')}</small></span><strong>${esc(x.time||'—')}</strong></button>`).join('')}</div>` : `<div class="empty">${empty}</div>`;
  }

  function openDashboardDetail(type){
    const estimate = Number(state.packageData?.meta?.planned_total_brl || state.expenses.filter(e=>expenseType(e)==='shared').reduce((a,e)=>a+expenseBRL(e),0));
    if(type==='activities'){
      modal(`<div class="sheet-head"><div><span class="eyebrow">DASHBOARD</span><h2>${state.items.length} atividades</h2></div><button id="closeSheet" class="sheet-close">×</button></div>${dashboardList(state.items.slice().sort((a,b)=>String(a.date).localeCompare(String(b.date)) || Number(a.sort_order||0)-Number(b.sort_order||0)))}`);
    }else if(type==='pending'){
      const p=state.items.filter(x=>normStatus(x.status).startsWith('PENDENTE'));
      const ag=p.filter(x=>normStatus(x.status)==='PENDENTE DE AGENDAMENTO').length;
      const cp=p.filter(x=>normStatus(x.status)==='PENDENTE DE COMPRA').length;
      modal(`<div class="sheet-head"><div><span class="eyebrow">DASHBOARD</span><h2>${p.length} pendências</h2></div><button id="closeSheet" class="sheet-close">×</button></div><div class="mini-kpis"><button data-pending-filter="PENDENTE DE AGENDAMENTO"><b>${ag}</b><span>agendamentos</span></button><button data-pending-filter="PENDENTE DE COMPRA"><b>${cp}</b><span>compras</span></button></div>${dashboardList(p,'Nenhuma pendência 🎉')}`);
    }else if(type==='travelers'){
      const members=availableTravelers();
      modal(`<div class="sheet-head"><div><span class="eyebrow">DASHBOARD</span><h2>Viajantes</h2></div><button id="closeSheet" class="sheet-close">×</button></div><div class="person-grid">${members.map(p=>`<div class="person">${p.avatar_url?`<img class="person-avatar" src="${esc(p.avatar_url)}" alt="${esc(p.display_name||'Participante')}">`:`<div class="person-avatar">${esc((p.display_name||p.email||'?')[0].toUpperCase())}</div>`}<div class="grow"><b>${esc(p.display_name||'Sem nome')}</b><div class="small muted">${esc(p.email||'')}</div></div>${p.id===state.session.user.id?'<span class="role">Você</span>':''}</div>`).join('') || '<div class="empty">Nenhum viajante carregado.</div>'}</div>`);
    }else if(type==='estimate'){
      const rows=actualByCategory('shared');
      modal(`<div class="sheet-head"><div><span class="eyebrow">DASHBOARD</span><h2>Custo estimado</h2></div><button id="closeSheet" class="sheet-close">×</button></div><div class="big-value">${money(estimate)}<small>planejado no cronograma</small></div><div class="chart-card flat">${rows.length?bars(rows):'<div class="empty">Sem custos informados.</div>'}</div>`);
    }
    if($('#closeSheet')) $('#closeSheet').onclick=closeModal;
    $$('[data-dash-item]').forEach(b=>b.onclick=()=>{const x=state.items.find(i=>String(i.id)===b.dataset.dashItem);closeModal();setTimeout(()=>openItem(x),120);});
    $$('[data-pending-filter]').forEach(b=>b.onclick=()=>{state.filterStatus=b.dataset.pendingFilter;closeModal();renderAgenda();});
  }

  function nextSortOrder(date){
    const same=state.items.filter(x=>x.date===date).map(x=>Number(x.sort_order||0));
    return same.length?Math.max(...same)+1:1;
  }

  function openItem(x=null){
    const editing=!!x?.id;
    const base=x || {date:state.filterDate!=='all'?state.filterDate:(state.settings?.period_start||defaults.period_start),time:'',activity:'',city:state.filterCity!=='all'?state.filterCity:'',region:'',address:'',link:'',notes:'',duration:'',status:'N/A',cost_brl_total:0};
    modal(`<div class="sheet-head"><div><span class="eyebrow">CRONOGRAMA</span><h2>${editing?'Editar atividade':'Nova atividade'}</h2></div><button type="button" id="cancel" class="sheet-close">×</button></div>
      <div class="grid2"><div class="field"><label>Data</label><input id="iDate" type="date" value="${esc(base.date||'')}"></div><div class="field"><label>Horário</label><input id="iTime" placeholder="09:00" value="${esc(base.time||'')}"></div></div>
      <div class="field"><label>Atividade</label><input id="iActivity" placeholder="Ex.: Visitar Tokyo Skytree" value="${esc(base.activity||'')}"></div>
      <div class="grid2"><div class="field"><label>Cidade</label><input id="iCity" placeholder="Tokyo" value="${esc(base.city||'')}"></div><div class="field"><label>Região</label><input id="iRegion" placeholder="Asakusa" value="${esc(base.region||'')}"></div></div>
      <div class="field"><label>Duração</label><input id="iDuration" placeholder="Ex.: 2h" value="${esc(base.duration||'')}"></div>
      <div class="field"><label>Endereço</label><input id="iAddress" value="${esc(base.address||'')}"></div>
      <div class="field"><label>Link</label><input id="iLink" inputmode="url" placeholder="https://..." value="${esc(base.link||'')}"></div>
      <div class="field"><label>Observações</label><textarea id="iNotes">${esc(base.notes||'')}</textarea></div>
      <div class="grid2"><div class="field"><label>Status</label><select id="iStatus">${['N/A','PENDENTE DE AGENDAMENTO','PENDENTE DE COMPRA','RESERVADO','CONFIRMADO'].map(v => `<option ${normStatus(base.status)===v?'selected':''}>${v}</option>`).join('')}</select></div><div class="field"><label>Custo total R$</label><input id="iCost" type="number" min="0" step="0.01" value="${Number(base.cost_brl_total || 0)}"></div></div>
      <div class="actions item-actions">${editing?'<button type="button" id="deleteItem" class="danger">Excluir</button>':''}<span class="actions-spacer"></span><button type="button" id="saveItem" class="primary">${editing?'Salvar':'Criar atividade'}</button></div>`);
    $('#cancel').onclick = closeModal;
    $('#saveItem').onclick = async () => {
      const activity=$('#iActivity').value.trim();
      const date=$('#iDate').value;
      if(!activity) return toast('Informe o nome da atividade');
      if(!date) return toast('Informe a data');
      const patch = {date,time:$('#iTime').value.trim(),activity,city:$('#iCity').value.trim(),region:$('#iRegion').value.trim(),duration:$('#iDuration').value.trim(),address:$('#iAddress').value.trim(),link:$('#iLink').value.trim(),notes:$('#iNotes').value.trim(),status:$('#iStatus').value,cost_brl_total:Number($('#iCost').value || 0),updated_at:new Date().toISOString(),updated_by:state.session.user.id};
      if(!editing) patch.sort_order=nextSortOrder(date);
      if(state.demo){
        if(editing) Object.assign(x,patch); else state.items.push({...patch,id:uid()});
        state.items.sort((a,b)=>String(a.date).localeCompare(String(b.date)) || Number(a.sort_order||0)-Number(b.sort_order||0));
        saveDemo(); closeModal(); renderAgenda(); toast(editing?'Atividade atualizada':'Atividade criada');
      } else {
        const q=editing?sb.from('itinerary_items').update(patch).eq('id',x.id):sb.from('itinerary_items').insert(patch);
        const {error}=await q;
        if(error) toast(error.message); else{closeModal();toast(editing?'Atualizado para todos':'Atividade criada para todos');}
      }
    };
    if(editing) $('#deleteItem').onclick=async()=>{
      if(!confirm(`Excluir “${x.activity}”?`)) return;
      if(state.demo){state.items=state.items.filter(i=>i.id!==x.id);saveDemo();closeModal();renderAgenda();toast('Atividade excluída');}
      else{const {error}=await sb.from('itinerary_items').delete().eq('id',x.id);if(error)toast(error.message);else{closeModal();toast('Atividade excluída para todos');}}
    };
  }

  function contextHeader(label){
    if(!state.contextDate && !state.contextCity) return '';
    const parts=[];
    if(state.contextDate) parts.push(fmtDate(state.contextDate));
    if(state.contextCity) parts.push(state.contextCity);
    return `<div class="context-banner"><div><span class="eyebrow">RELACIONADO AO ROTEIRO</span><b>${esc(parts.join(' • '))}</b><small>${esc(label)}</small></div><button id="clearContext" type="button">×</button></div>`;
  }

  function wireContextClear(renderFn){
    if($('#clearContext')) $('#clearContext').onclick=()=>{state.contextDate=null;state.contextCity=null;renderFn();};
  }

  function renderLodgings(){
    let list=state.lodgings.slice().sort((a,b)=>String(a.check_in||'').localeCompare(String(b.check_in||'')));
    if(state.contextDate){
      const byDate=list.filter(l=>dateWithin(state.contextDate,l.check_in,l.check_out,true));
      if(byDate.length) list=byDate;
    }
    if(state.contextCity){
      const c=normalizePlace(state.contextCity),byCity=list.filter(l=>normalizePlace(l.city).includes(c)||c.includes(normalizePlace(l.city)));
      if(byCity.length) list=byCity;
    }
    $('#mainContent').innerHTML=`
      <div class="title-row"><div><h1 class="page-title">Hospedagens</h1><p class="page-subtitle">Check-ins, endereços, regras e links da planilha oficial.</p></div><button id="newLodging" class="add-circle" aria-label="Nova hospedagem">+</button></div>
      ${contextHeader(`${list.length} hospedagem${list.length===1?'':'ns'} relacionada${list.length===1?'':'s'}`)}
      <div class="stay-list">${list.map(l=>lodgingCard(l)).join('') || '<div class="empty">Nenhuma hospedagem encontrada para este contexto.</div>'}</div>`;
    $('#newLodging').onclick=()=>openLodging();
    wireContextClear(renderLodgings);
    $$('[data-edit-lodging]').forEach(b=>b.onclick=()=>openLodging(state.lodgings.find(x=>String(x.id)===b.dataset.editLodging)));
    $$('[data-lodging-agenda]').forEach(b=>b.onclick=()=>goContext('agenda',b.dataset.lodgingAgenda,b.dataset.city));
    $$('[data-lodging-cost]').forEach(b=>b.onclick=()=>goContext('custos',b.dataset.lodgingCost,b.dataset.city));
    $$('[data-lodging-transport]').forEach(b=>b.onclick=()=>goContext('transportes',b.dataset.lodgingTransport,b.dataset.city));
  }

  function lodgingCard(l){
    const expense=state.expenses.find(e=>e.related_type==='lodging' && Number(e.related_source_row||0)===Number(l.source_row||0));
    const total=expense?money(expenseBRL(expense)):'';
    return `<article class="stay-card">
      <div class="stay-head"><div><span class="eyebrow">${esc(l.city||'Hospedagem')}</span><h3>${esc(l.name||l.period_label||'Hospedagem')}</h3></div><span class="status ${String(l.status||'').toUpperCase().includes('RESERV')?'reservado':''}">${esc(l.platform||l.status||'')}</span></div>
      <div class="stay-dates"><b>${esc(fmtDate(l.check_in))}</b><span>→</span><b>${esc(fmtDate(l.check_out))}</b><small>${esc(l.period_label||'')}</small></div>
      ${l.address?`<div class="detail-line"><span>⌖</span><p>${esc(l.address)}</p></div>`:''}
      ${l.check_info?`<div class="detail-line"><span>◷</span><p>${esc(l.check_info)}</p></div>`:''}
      ${l.phone?`<div class="detail-line"><span>☎</span><p>${esc(l.phone)}</p></div>`:''}
      ${l.notes?`<div class="notes">${esc(l.notes)}</div>`:''}
      ${total?`<div class="linked-cost"><span>Custo relacionado</span><b>${total}</b></div>`:''}
      <div class="card-actions">
        ${l.url?`<a class="secondary mini" href="${esc(l.url)}" target="_blank" rel="noopener">Abrir link ↗</a>`:''}
        <button class="secondary mini" data-lodging-agenda="${esc(l.check_in||'')}" data-city="${esc(l.city||'')}">Roteiro</button>
        <button class="secondary mini" data-lodging-transport="${esc(l.check_in||'')}" data-city="${esc(l.city||'')}">Transportes</button>
        <button class="secondary mini" data-lodging-cost="${esc(l.check_in||'')}" data-city="${esc(l.city||'')}">Gastos</button>
        <button class="linklike" data-edit-lodging="${esc(l.id)}">Editar</button>
      </div>
    </article>`;
  }

  function openLodging(l={}){
    const editing=!!l.id;
    modal(`<div class="sheet-head"><div><span class="eyebrow">HOSPEDAGEM</span><h2>${editing?'Editar hospedagem':'Nova hospedagem'}</h2></div><button type="button" id="cancel" class="sheet-close">×</button></div>
      <div class="grid2"><div class="field"><label>Cidade</label><input id="lCity" value="${esc(l.city||'')}"></div><div class="field"><label>Plataforma</label><input id="lPlatform" value="${esc(l.platform||'')}"></div></div>
      <div class="field"><label>Nome</label><input id="lName" value="${esc(l.name||'')}"></div>
      <div class="grid2"><div class="field"><label>Check-in</label><input id="lIn" type="date" value="${esc(l.check_in||'')}"></div><div class="field"><label>Check-out</label><input id="lOut" type="date" value="${esc(l.check_out||'')}"></div></div>
      <div class="field"><label>Endereço</label><textarea id="lAddress">${esc(l.address||'')}</textarea></div>
      <div class="field"><label>Horários / check-in</label><textarea id="lCheck">${esc(l.check_info||'')}</textarea></div>
      <div class="field"><label>Telefone</label><input id="lPhone" value="${esc(l.phone||'')}"></div>
      <div class="field"><label>Link</label><input id="lUrl" inputmode="url" value="${esc(l.url||'')}"></div>
      <div class="field"><label>Cancelamento</label><textarea id="lCancel">${esc(l.cancellation||'')}</textarea></div>
      <div class="field"><label>Regras</label><textarea id="lRules">${esc(l.rules||'')}</textarea></div>
      <div class="field"><label>Observações</label><textarea id="lNotes">${esc(l.notes||'')}</textarea></div>
      <div class="field"><label>Status</label><input id="lStatus" value="${esc(l.status||'')}"></div>
      <div class="actions">${editing?'<button type="button" id="deleteLodging" class="danger">Excluir</button>':''}<span class="actions-spacer"></span><button type="button" id="saveLodging" class="primary">Salvar</button></div>`);
    $('#cancel').onclick=closeModal;
    $('#saveLodging').onclick=async()=>{
      const p={city:$('#lCity').value.trim(),name:$('#lName').value.trim(),check_in:$('#lIn').value||null,check_out:$('#lOut').value||null,address:$('#lAddress').value.trim(),check_info:$('#lCheck').value.trim(),phone:$('#lPhone').value.trim(),url:$('#lUrl').value.trim(),cancellation:$('#lCancel').value.trim(),rules:$('#lRules').value.trim(),notes:$('#lNotes').value.trim(),platform:$('#lPlatform').value.trim(),status:$('#lStatus').value.trim(),updated_by:state.session.user.id,updated_at:new Date().toISOString()};
      if(!p.name || !p.check_in || !p.check_out) return toast('Informe nome, check-in e check-out');
      if(p.check_out<p.check_in) return toast('Check-out deve ser após o check-in');
      if(state.demo){ if(editing)Object.assign(l,p);else state.lodgings.push({...p,id:uid()}); saveDemo();closeModal();renderLodgings();toast('Hospedagem salva'); }
      else{ const q=editing?sb.from('lodgings').update(p).eq('id',l.id):sb.from('lodgings').insert(p); const {error}=await q; if(error)toast(error.message);else{closeModal();toast('Hospedagem sincronizada');} }
    };
    if(editing) $('#deleteLodging').onclick=async()=>{
      if(!confirm(`Excluir “${l.name}”?`)) return;
      if(state.demo){state.lodgings=state.lodgings.filter(x=>x.id!==l.id);saveDemo();closeModal();renderLodgings();}
      else{const {error}=await sb.from('lodgings').delete().eq('id',l.id);if(error)toast(error.message);else closeModal();}
    };
  }

  function renderTransports(){
    let list=state.transports.slice().sort((a,b)=>String(a.date||'').localeCompare(String(b.date||'')) || Number(a.sort_order||a.source_row||0)-Number(b.sort_order||b.source_row||0));
    if(state.contextDate) list=list.filter(t=>t.date===state.contextDate);
    if(state.contextCity){
      const c=normalizePlace(state.contextCity),byCity=list.filter(t=>[t.origin,t.destination,t.departure,t.arrival].some(v=>normalizePlace(v).includes(c)));
      if(byCity.length) list=byCity;
    }
    const groups=list.reduce((a,x)=>((a[x.date||'sem-data']??=[]).push(x),a),{});
    $('#mainContent').innerHTML=`
      <div class="title-row"><div><h1 class="page-title">Transportes</h1><p class="page-subtitle">Trechos oficiais, reservas, tarifas e links das operadoras.</p></div><button id="newTransport" class="add-circle" aria-label="Novo transporte">+</button></div>
      ${contextHeader(`${list.length} trecho${list.length===1?'':'s'} relacionado${list.length===1?'':'s'}`)}
      ${Object.entries(groups).map(([date,arr])=>`<section class="day-section transport-day"><div class="day-head"><h2>${fmtDate(date)}</h2><span>${arr.length} trecho${arr.length===1?'':'s'}</span></div><div class="transport-list">${arr.map(transportCard).join('')}</div></section>`).join('') || '<div class="empty">Nenhum transporte encontrado para este contexto.</div>'}`;
    $('#newTransport').onclick=()=>openTransport();
    wireContextClear(renderTransports);
    $$('[data-edit-transport]').forEach(b=>b.onclick=()=>openTransport(state.transports.find(x=>String(x.id)===b.dataset.editTransport)));
    $$('[data-transport-agenda]').forEach(b=>b.onclick=()=>goContext('agenda',b.dataset.transportAgenda,b.dataset.city));
    $$('[data-transport-lodging]').forEach(b=>b.onclick=()=>goContext('hospedagens',b.dataset.transportLodging,b.dataset.city));
    $$('[data-transport-cost]').forEach(b=>b.onclick=()=>goContext('custos',b.dataset.transportCost,b.dataset.city));
  }

  function transportCard(t){
    const needs=String(t.reservation_required||'').toLowerCase().startsWith('sim') || String(t.advance_purchase||'').toLowerCase().startsWith('sim');
    const contextCity=primaryCityForDate(t.date) || '';
    return `<article class="transport-card">
      <div class="transport-top"><span class="mode-icon">${t.mode==='Shinkansen'?'🚄':t.mode?.includes('Ônibus')?'🚌':t.mode?.includes('Ferry')?'⛴':'🚆'}</span><div class="grow"><small>${esc(t.time||'—')} • ${esc(t.mode||'Transporte')}</small><h3>${esc(t.origin||'Origem')} <i>→</i> ${esc(t.destination||'Destino')}</h3></div><span class="status ${needs?'pendente':''}">${needs?'RESERVAR':'LIVRE'}</span></div>
      <div class="transport-service">${esc(t.service||'')} ${t.duration?`<span>• ${esc(t.duration)}</span>`:''}</div>
      <div class="route-stations"><span>${esc(t.departure||'')}</span><i>→</i><span>${esc(t.arrival||'')}</span></div>
      <div class="transport-meta"><span>Por pessoa <b>${esc(t.fare_jpy_per_person||'—')}</b></span><span>Grupo <b>${esc(t.fare_jpy_total||'—')}</b></span></div>
      ${t.notes?`<div class="notes">${esc(t.notes)}</div>`:''}
      <div class="card-actions">${t.official_url?`<a class="secondary mini" href="${esc(t.official_url)}" target="_blank" rel="noopener">Site oficial ↗</a>`:''}<button class="secondary mini" data-transport-agenda="${esc(t.date||'')}" data-city="${esc(contextCity)}">Roteiro</button><button class="secondary mini" data-transport-lodging="${esc(t.date||'')}" data-city="${esc(contextCity)}">Hospedagem</button><button class="secondary mini" data-transport-cost="${esc(t.date||'')}" data-city="${esc(contextCity)}">Gastos</button><button class="linklike" data-edit-transport="${esc(t.id)}">Editar</button></div>
    </article>`;
  }

  function openTransport(t={}){
    const editing=!!t.id;
    modal(`<div class="sheet-head"><div><span class="eyebrow">TRANSPORTE</span><h2>${editing?'Editar trecho':'Novo trecho'}</h2></div><button type="button" id="cancel" class="sheet-close">×</button></div>
      <div class="grid2"><div class="field"><label>Data</label><input id="tDate" type="date" value="${esc(t.date||state.contextDate||'')}"></div><div class="field"><label>Horário</label><input id="tTime" value="${esc(t.time||'')}"></div></div>
      <div class="grid2"><div class="field"><label>Origem</label><input id="tOrigin" value="${esc(t.origin||'')}"></div><div class="field"><label>Destino</label><input id="tDestination" value="${esc(t.destination||'')}"></div></div>
      <div class="grid2"><div class="field"><label>Terminal saída</label><input id="tDeparture" value="${esc(t.departure||'')}"></div><div class="field"><label>Terminal chegada</label><input id="tArrival" value="${esc(t.arrival||'')}"></div></div>
      <div class="grid2"><div class="field"><label>Tipo</label><input id="tMode" value="${esc(t.mode||'')}"></div><div class="field"><label>Duração</label><input id="tDuration" value="${esc(t.duration||'')}"></div></div>
      <div class="field"><label>Linha / serviço</label><input id="tService" value="${esc(t.service||'')}"></div>
      <div class="grid2"><div class="field"><label>¥ por pessoa</label><input id="tFarePerson" value="${esc(t.fare_jpy_per_person||'')}"></div><div class="field"><label>¥ grupo</label><input id="tFareTotal" value="${esc(t.fare_jpy_total||'')}"></div></div>
      <div class="grid2"><div class="field"><label>Reserva?</label><input id="tReserve" value="${esc(t.reservation_required||'')}"></div><div class="field"><label>Compra antecipada?</label><input id="tAdvance" value="${esc(t.advance_purchase||'')}"></div></div>
      <div class="field"><label>Site oficial</label><input id="tUrl" inputmode="url" value="${esc(t.official_url||'')}"></div>
      <div class="field"><label>Observações</label><textarea id="tNotes">${esc(t.notes||'')}</textarea></div>
      <div class="actions">${editing?'<button type="button" id="deleteTransport" class="danger">Excluir</button>':''}<span class="actions-spacer"></span><button type="button" id="saveTransport" class="primary">Salvar</button></div>`);
    $('#cancel').onclick=closeModal;
    $('#saveTransport').onclick=async()=>{
      const p={date:$('#tDate').value||null,time:$('#tTime').value.trim(),origin:$('#tOrigin').value.trim(),destination:$('#tDestination').value.trim(),departure:$('#tDeparture').value.trim(),arrival:$('#tArrival').value.trim(),mode:$('#tMode').value.trim(),duration:$('#tDuration').value.trim(),service:$('#tService').value.trim(),fare_jpy_per_person:$('#tFarePerson').value.trim(),fare_jpy_total:$('#tFareTotal').value.trim(),reservation_required:$('#tReserve').value.trim(),advance_purchase:$('#tAdvance').value.trim(),official_url:$('#tUrl').value.trim(),notes:$('#tNotes').value.trim(),sort_order:Number(t.sort_order||t.source_row||state.transports.length+1),updated_by:state.session.user.id,updated_at:new Date().toISOString()};
      if(!p.date || !p.origin || !p.destination) return toast('Informe data, origem e destino');
      if(state.demo){if(editing)Object.assign(t,p);else state.transports.push({...p,id:uid()});saveDemo();closeModal();renderTransports();toast('Transporte salvo');}
      else{const q=editing?sb.from('transports').update(p).eq('id',t.id):sb.from('transports').insert(p);const {error}=await q;if(error)toast(error.message);else{closeModal();toast('Transporte sincronizado');}}
    };
    if(editing) $('#deleteTransport').onclick=async()=>{
      if(!confirm(`Excluir trecho ${t.origin} → ${t.destination}?`)) return;
      if(state.demo){state.transports=state.transports.filter(x=>x.id!==t.id);saveDemo();closeModal();renderTransports();}
      else{const {error}=await sb.from('transports').delete().eq('id',t.id);if(error)toast(error.message);else closeModal();}
    };
  }

  function expenseBRL(e){
    const currency=(e.currency || 'BRL').toUpperCase();
    const rate = Number(e.rate_brl_per_unit || 0) || liveBrlPerUnit(currency);
    return Number(e.amount || 0) * rate;
  }

  function expenseType(e){ return e.expense_type === 'personal' ? 'personal' : 'shared'; }
  function expenseSplitCount(e){
    if(expenseType(e) === 'personal') return 1;
    const named=Array.isArray(e.split_member_names)?e.split_member_names.filter(Boolean):[];
    if(named.length) return named.length;
    const ids=Array.isArray(e.split_member_ids)?e.split_member_ids.filter(Boolean):[];
    if(ids.length) return ids.length;
    return Math.max(1,Number(e.split_count || state.settings?.travelers || 4));
  }
  function expensePerPersonBRL(e){ return expenseBRL(e) / expenseSplitCount(e); }
  function personName(id){
    const p = state.profiles.find(x => String(x.id) === String(id));
    return p?.display_name || p?.email || (String(id) === String(state.session?.user?.id) ? 'Você' : 'Participante');
  }

  function availableTravelers(){
    const merged=[];
    const seen=new Set();
    [...state.profiles,...(state.officialTravelers||[]).map((t,i)=>({id:null,display_name:t.name,official_index:i}))].forEach(p=>{
      const name=(p.display_name || p.email || '').trim();
      if(!name) return;
      const k=name.toLocaleLowerCase('pt-BR');
      if(seen.has(k)) return;
      seen.add(k); merged.push({...p,display_name:name});
    });
    return merged;
  }

  function splitNames(e){
    const names=Array.isArray(e.split_member_names)?e.split_member_names.filter(Boolean):[];
    if(names.length) return names;
    const ids=Array.isArray(e.split_member_ids)?e.split_member_ids.filter(Boolean):[];
    return ids.map(personName);
  }

  function actualByCategory(type='all',pool=state.expenses){
    return Object.entries(pool.reduce((acc,e) => {
      if(type !== 'all' && expenseType(e) !== type) return acc;
      const key = e.category || 'Outros';
      acc[key] = (acc[key] || 0) + expenseBRL(e);
      return acc;
    },{})).sort((a,b) => b[1]-a[1]);
  }

  function personalByPerson(pool=state.expenses){
    return Object.entries(pool.reduce((acc,e) => {
      if(expenseType(e) !== 'personal') return acc;
      const key = e.personal_for_name || personName(e.personal_for_id || e.payer_id);
      acc[key] = (acc[key] || 0) + expenseBRL(e);
      return acc;
    },{})).sort((a,b) => b[1]-a[1]);
  }

  function sharedByTraveler(pool=state.expenses){
    const acc={};
    pool.forEach(e=>{
      if(expenseType(e)!=='shared') return;
      const names=splitNames(e), n=expenseSplitCount(e), total=expenseBRL(e);
      if(names.length){
        const share=total/n;
        names.forEach(name=>{acc[name]=(acc[name]||0)+share;});
      }else{
        const key=`Não especificado (${n} ${n===1?'pessoa':'pessoas'})`;
        acc[key]=(acc[key]||0)+total;
      }
    });
    return Object.entries(acc).sort((a,b)=>b[1]-a[1]);
  }

  function bars(entries){
    const max = Math.max(1,...entries.map(x => x[1]));
    return entries.map(([name,value]) => `<div class="chart-row"><span>${esc(name)}</span><div class="bar"><i style="width:${Math.max(3,Math.min(100,value/max*100))}%"></i></div><strong>${money(value)}</strong></div>`).join('');
  }

  function formatCurrency(amount,currency){
    currency=(currency||'BRL').toUpperCase();
    if(currency==='JPY') return `¥ ${Math.round(Number(amount||0)).toLocaleString('pt-BR')}`;
    return Number(amount||0).toLocaleString('pt-BR',{style:'currency',currency});
  }

  function rateAgeLabel(){
    if(!state.rates.updatedAt) return 'cotação de referência da planilha';
    const d=new Date(state.rates.updatedAt);
    return `${state.rates.status==='cached'?'última cotação salva':'atualizado'} ${d.toLocaleDateString('pt-BR')} ${d.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}`;
  }

  function renderCosts(){
    const contextual=!!(state.contextDate||state.contextCity);
    let pool=contextual?state.expenses.filter(e=>{
      const dateOk=!state.contextDate || e.spent_at===state.contextDate || (e.related_date_start&&e.related_date_end&&dateWithin(state.contextDate,e.related_date_start,e.related_date_end,true));
      const c=normalizePlace(state.contextCity),cityOk=!state.contextCity || !e.related_city || normalizePlace(e.related_city).includes(c) || c.includes(normalizePlace(e.related_city));
      return dateOk&&cityOk;
    }):state.expenses;
    const allRegistered = pool.reduce((a,e) => a + expenseBRL(e),0);
    const sharedRegistered = pool.filter(e => expenseType(e)==='shared').reduce((a,e) => a + expenseBRL(e),0);
    const personalActual = pool.filter(e => expenseType(e)==='personal').reduce((a,e) => a + expenseBRL(e),0);
    const travelersCount=Math.max(1,Number(state.settings?.travelers||4));
    const sharedAverage=sharedRegistered/travelersCount;
    const paidShared = pool.filter(e=>expenseType(e)==='shared' && String(e.payment_status||'').toUpperCase()==='PAGO').reduce((a,e)=>a+expenseBRL(e),0);
    const programmed = pool.filter(e=>expenseType(e)==='shared' && String(e.payment_status||'').toUpperCase()==='PROGRAMADO').reduce((a,e)=>a+expenseBRL(e),0);
    const estimate = contextual ? sharedRegistered : Number(state.packageData?.meta?.planned_total_brl || sharedRegistered);
    const budget = Number(state.settings?.budget_brl || 0);
    const sharedCats = actualByCategory('shared',pool);
    const personalCats = actualByCategory('personal',pool);
    const personalPeople = personalByPerson(pool);
    const sharedPeople = sharedByTraveler(pool);
    const pct = budget > 0 ? Math.min(100,(sharedRegistered/budget)*100) : 0;

    $('#mainContent').innerHTML = `
      <h1 class="page-title">Custos</h1>
      <p class="page-subtitle">Planejamento oficial + despesas compartilhadas e pessoais, com conversão BRL / USD / JPY.</p>
      ${contextHeader(`${pool.length} gasto${pool.length===1?'':'s'} relacionado${pool.length===1?'':'s'}`)}
      <section class="hero">
        <div class="eyebrow">Planejado na planilha oficial</div>
        <h1>${money(estimate)}</h1>
        <div class="muted small">${pool.filter(e=>expenseType(e)==='shared').length} despesas compartilhadas • divisão individual detalhada abaixo</div>
        <div class="kpis">
          <div class="kpi"><b>${money(sharedAverage)}</b><span>média geral / viajante</span></div>
          <div class="kpi"><b>${money(paidShared)}</b><span>já pago</span></div>
          <div class="kpi"><b>${money(programmed)}</b><span>programado</span></div>
          <div class="kpi"><b>${money(personalActual)}</b><span>gastos pessoais</span></div>
        </div>
      </section>

      <div class="section-title"><h2>Conversor de moedas</h2><button id="refreshRates" class="secondary compact">Atualizar</button></div>
      <div class="chart-card currency-card">
        <div class="currency-grid">
          <div class="field"><label>Valor</label><input id="fxAmount" type="number" inputmode="decimal" min="0" step="0.01" value="1000"></div>
          <div class="currency-pair">
            <div class="field"><label>De</label><select id="fxFrom"><option>BRL</option><option>USD</option><option>JPY</option></select></div>
            <button type="button" id="fxSwap" class="swap-button" aria-label="Inverter moedas">⇄</button>
            <div class="field"><label>Para</label><select id="fxTo"><option>JPY</option><option>USD</option><option>BRL</option></select></div>
          </div>
        </div>
        <div class="conversion-result"><span id="fxInputLabel"></span><strong id="fxResult">—</strong><small id="fxRateInfo">${esc(rateAgeLabel())}</small></div>
        <p class="field-hint">Cotação online pela Frankfurter. Sem chave de API; em caso de falha, o app usa a última cotação salva ou a referência da planilha.</p>
      </div>

      <div class="section-title"><h2>Visão geral</h2><button id="addExpense" class="primary">+ Lançar</button></div>
      <div class="chart-card">
        <div class="cost-overview">
          <div class="ring" style="--progress:${pct*3.6}deg"><div class="ring-label"><b>${pct.toFixed(0)}%</b><span>do orçamento</span></div></div>
          <div class="overview-copy">
            <div class="overview-line"><span>Compartilhado</span><strong>${money(sharedRegistered)}</strong></div>
            <div class="overview-line"><span>Pago</span><strong>${money(paidShared)}</strong></div>
            <div class="overview-line"><span>Programado</span><strong>${money(programmed)}</strong></div>
            <div class="overview-line"><span>Pessoal</span><strong>${money(personalActual)}</strong></div>
            <div class="overview-line"><span>Total registrado</span><strong>${money(allRegistered)}</strong></div>
          </div>
        </div>
      </div>

      <div class="section-title"><h2>Compartilhados por categoria</h2><span class="muted small">dados da planilha + lançamentos</span></div>
      <div class="chart-card">${sharedCats.length ? bars(sharedCats) : '<div class="empty">Ainda não há gastos compartilhados.</div>'}</div>

      <div class="section-title"><h2>Gasto por viajante</h2><span class="muted small">considera apenas quem participa de cada despesa</span></div>
      <div class="chart-card">${sharedPeople.length ? bars(sharedPeople) : '<div class="empty">Nenhuma divisão por viajante disponível.</div>'}</div>

      <div class="section-title"><h2>Gastos pessoais</h2><span class="muted small">não entram na divisão</span></div>
      <div class="chart-card">
        <div class="chart-card-head"><div><h3>Pessoal por categoria</h3><p>Compras e despesas individuais registradas pelos viajantes.</p></div><div class="chart-total"><b>${money(personalActual)}</b><span>PESSOAL</span></div></div>
        ${personalCats.length ? bars(personalCats) : '<div class="empty">Nenhum gasto pessoal registrado ainda.</div>'}
      </div>
      ${personalPeople.length ? `<div class="chart-card"><div class="chart-card-head"><div><h3>Pessoal por viajante</h3><p>Total individual de cada participante.</p></div></div>${bars(personalPeople)}</div>` : ''}

      <div class="section-title"><h2>Lançamentos</h2><span class="muted small">${pool.length} registros</span></div>
      <div class="expense-list">${pool.map(e => {
        const personal = expenseType(e)==='personal';
        const names=splitNames(e);
        const who=names.length?names.map(n=>n.split(' ')[0]).join(', '):`${expenseSplitCount(e)} pessoa${expenseSplitCount(e)>1?'s':''}`;
        const detail = personal ? `Pessoal • ${e.personal_for_name || personName(e.personal_for_id || e.payer_id)}` : `Compartilhado • ${who} • ${money(expensePerPersonBRL(e))}/pessoa`;
        const status=e.payment_status?` • ${e.payment_status}`:'';
        const rel=e.related_type==='lodging' && e.related_source_row ? `<small class="relation-hint">↗ Vinculado à hospedagem</small>` : '';
        return `<button class="expense" data-exp="${e.id}"><span><b>${esc(e.description)}</b><small>${esc(e.category || 'Outros')}${esc(status)}</small><small class="expense-kind ${personal?'personal':'shared'}">${esc(detail)}</small>${rel}</span><strong>${formatCurrency(e.amount,e.currency)}</strong></button>`;
      }).join('') || '<div class="empty">Nenhum gasto registrado ainda.</div>'}</div>`;

    $('#addExpense').onclick = () => openExpense();
    wireContextClear(renderCosts);
    $$('[data-exp]').forEach(b => b.onclick = () => openExpense(state.expenses.find(e => String(e.id) === b.dataset.exp)));
    $('#refreshRates').onclick=()=>refreshRates(false);
    const updateFx=()=>{
      const amount=Number($('#fxAmount').value||0),from=$('#fxFrom').value,to=$('#fxTo').value;
      $('#fxInputLabel').textContent=`${formatCurrency(amount,from)} em ${to}`;
      $('#fxResult').textContent=formatCurrency(convertCurrency(amount,from,to),to);
      const one=convertCurrency(1,from,to);
      $('#fxRateInfo').textContent=`1 ${from} ≈ ${Number(one).toLocaleString('pt-BR',{maximumFractionDigits:6})} ${to} • ${rateAgeLabel()}`;
    };
    ['fxAmount','fxFrom','fxTo'].forEach(id=>$('#'+id).addEventListener(id==='fxAmount'?'input':'change',updateFx));
    $('#fxSwap').onclick=()=>{const a=$('#fxFrom').value;$('#fxFrom').value=$('#fxTo').value;$('#fxTo').value=a;updateFx();};
    updateFx();
  }

  function openExpense(e={}){
    const editing = !!e.id;
    const currentType = expenseType(e);
    const travelers = availableTravelers();
    const currentNames=splitNames(e);
    const defaultAll=!editing || (!currentNames.length && expenseSplitCount(e)===travelers.length);
    const selectedPersonalName=e.personal_for_name || personName(e.personal_for_id || state.session.user?.id);
    modal(`<h2>${editing?'Editar':'Novo'} gasto</h2>
      <div class="field"><label>Tipo do gasto</label><div class="expense-type-switch"><button type="button" id="typeShared" class="${currentType==='shared'?'active':''}">Compartilhado</button><button type="button" id="typePersonal" class="${currentType==='personal'?'active':''}">Pessoal</button></div></div>
      <input id="eType" type="hidden" value="${currentType}">
      <div id="sharedFields" class="${currentType==='shared'?'':'hidden'}">
        <div class="field"><label>Quem participa deste gasto?</label>
          <div class="participant-picker">${travelers.map((p,i)=>{
            const checked=defaultAll || currentNames.some(n=>n.toLocaleLowerCase('pt-BR')===p.display_name.toLocaleLowerCase('pt-BR'));
            return `<label class="participant-option"><input type="checkbox" name="splitPerson" data-index="${i}" ${checked?'checked':''}><span>${esc(p.display_name)}</span></label>`;
          }).join('')}</div>
          <div id="splitPreview" class="field-hint">${editing && !currentNames.length && expenseSplitCount(e)!==travelers.length?`A planilha informa divisão entre ${expenseSplitCount(e)} pessoas, mas não especifica todos os nomes. Selecione-os acima para detalhar.`:'Selecione as pessoas que dividirão o valor.'}</div>
        </div>
      </div>
      <div id="personalFields" class="${currentType==='personal'?'':'hidden'}">
        <div class="field"><label>De quem é este gasto?</label><select id="ePerson">${travelers.map((p,i)=>`<option value="${i}" ${p.display_name===selectedPersonalName?'selected':''}>${esc(p.display_name)}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label>Com o que gastou?</label><input id="eDesc" value="${esc(e.description || '')}" placeholder="Ex.: jantar, tênis, souvenir..." required></div>
      <div class="grid2"><div class="field"><label>Categoria</label><select id="eCat">${['Hospedagem','Transporte','Alimentação','Ingressos','Compras','Saúde','Presentes','Eletrônicos','Outros'].map(v => `<option ${e.category===v?'selected':''}>${v}</option>`).join('')}</select></div><div class="field"><label>Data</label><input id="eDate" type="date" value="${esc(e.spent_at || '')}"></div></div>
      <div class="grid2"><div class="field"><label>Moeda</label><select id="eCur"><option ${e.currency==='BRL'?'selected':''}>BRL</option><option ${e.currency==='USD'?'selected':''}>USD</option><option ${e.currency==='JPY'?'selected':''}>JPY</option></select></div><div class="field"><label>Valor total</label><input id="eAmount" type="number" min="0" step="0.01" value="${Number(e.amount || 0)}"></div></div>
      <div id="conversionPreview" class="conversion-inline"></div>
      <div class="field"><label>Observação</label><textarea id="eNotes" placeholder="Opcional">${esc(e.notes || '')}</textarea></div>
      <div class="actions">${editing?'<button type="button" id="deleteExp" class="danger">Excluir</button>':''}<button type="button" id="cancel" class="secondary">Cancelar</button><button type="button" id="saveExp" class="primary">Salvar</button></div>`);

    const selectedShared=()=>$$('input[name="splitPerson"]:checked').map(ch=>travelers[Number(ch.dataset.index)]).filter(Boolean);
    const setType = type => {
      $('#eType').value=type;
      $('#typeShared').classList.toggle('active',type==='shared'); $('#typePersonal').classList.toggle('active',type==='personal');
      $('#sharedFields').classList.toggle('hidden',type!=='shared'); $('#personalFields').classList.toggle('hidden',type!=='personal');
      updatePreview();
    };
    const amountBRLPreview = () => Number($('#eAmount').value||0) * liveBrlPerUnit($('#eCur').value);
    const updatePreview = () => {
      const total=amountBRLPreview(),currency=$('#eCur').value;
      const selected=selectedShared();
      let n=selected.length;
      if($('#eType').value==='shared' && !n && editing && !currentNames.length) n=expenseSplitCount(e);
      if($('#eType').value==='shared'){
        $('#splitPreview').innerHTML=n>0 && total>0 ? `<b>${money(total/n)}</b> por pessoa • ${n} ${n===1?'participante':'participantes'}` : 'Selecione ao menos uma pessoa para dividir o gasto.';
      }
      $('#conversionPreview').innerHTML=currency==='BRL' ? '' : `≈ <b>${money(total)}</b> pela cotação ${state.rates.status==='ok'?'online':'disponível'} (${Number(liveBrlPerUnit(currency)).toLocaleString('pt-BR',{maximumFractionDigits:6})} R$ por ${currency})`;
    };
    $('#typeShared').onclick=()=>setType('shared'); $('#typePersonal').onclick=()=>setType('personal');
    $('#eAmount').oninput=updatePreview; $('#eCur').onchange=updatePreview;
    $$('input[name="splitPerson"]').forEach(ch=>ch.addEventListener('change',updatePreview)); updatePreview();

    $('#cancel').onclick = closeModal;
    $('#saveExp').onclick = async () => {
      const type=$('#eType').value;
      const selected=selectedShared();
      const personalTraveler=travelers[Number($('#ePerson')?.value||0)] || travelers[0] || {};
      let splitCount=type==='shared'?selected.length:1;
      if(type==='shared' && !splitCount && editing && !currentNames.length) splitCount=expenseSplitCount(e);
      if(type==='shared' && splitCount<1) return toast('Selecione quem dividirá o gasto');
      const currency=$('#eCur').value;
      const p = {
        description:$('#eDesc').value.trim(),category:$('#eCat').value,spent_at:$('#eDate').value||null,currency,
        amount:Number($('#eAmount').value || 0),payer_id:state.session.user.id,notes:$('#eNotes').value.trim()||null,
        expense_type:type,split_count:splitCount,
        split_member_ids:type==='shared'?selected.map(x=>x.id).filter(id=>id && !String(id).startsWith('demo-')):[],
        split_member_names:type==='shared'?selected.map(x=>x.display_name):[],
        personal_for_id:type==='personal' && personalTraveler.id && !String(personalTraveler.id).startsWith('demo-')?personalTraveler.id:null,
        personal_for_name:type==='personal'?personalTraveler.display_name:null,
        rate_brl_per_unit:currency==='BRL'?1:liveBrlPerUnit(currency),
        updated_at:new Date().toISOString()
      };
      if(!p.description) return toast('Informe com o que gastou');
      if(p.amount<=0) return toast('Informe o valor do gasto');
      if(state.demo){
        if(editing) Object.assign(e,p); else state.expenses.unshift({...p,id:uid()});
        saveDemo(); closeModal(); renderCosts(); toast(type==='personal'?'Gasto pessoal salvo':'Gasto compartilhado salvo');
      }else{
        const q = editing ? sb.from('expenses').update(p).eq('id',e.id) : sb.from('expenses').insert(p);
        const {error} = await q;
        if(error) toast(error.message); else{ closeModal(); toast('Gasto sincronizado'); }
      }
    };
    if(editing) $('#deleteExp').onclick = async () => {
      if(!confirm('Excluir este gasto?')) return;
      if(state.demo){ state.expenses=state.expenses.filter(x=>x.id!==e.id); saveDemo(); closeModal(); renderCosts(); }
      else{
        const {error}=await sb.from('expenses').delete().eq('id',e.id);
        if(error) toast(error.message); else closeModal();
      }
    };
  }

  function findProfileForTraveler(t){
    const email=String(t.email||'').toLowerCase(),name=normalizePlace(t.name||t.display_name);
    return state.profiles.find(p=>(email && String(p.email||'').toLowerCase()===email) || (name && normalizePlace(p.display_name)===name));
  }

  function renderPeople(){
    const travelers=availableTravelers().map(t=>({name:t.display_name,email:t.email||state.officialTravelers.find(o=>normalizePlace(o.name)===normalizePlace(t.display_name))?.email||'',profile:findProfileForTraveler({name:t.display_name,email:t.email})}));
    $('#mainContent').innerHTML = `
      <h1 class="page-title">Pessoas</h1><p class="page-subtitle">Contas, avatares e acesso dos participantes da viagem.</p>
      <div class="person-grid access-grid">${travelers.map(t=>{
        const p=t.profile,active=!!p;
        return `<article class="person access-person">${p?.avatar_url?`<img class="person-avatar" src="${esc(p.avatar_url)}" alt="${esc(t.name)}">`:`<div class="person-avatar">${esc((t.name||'?')[0].toUpperCase())}</div>`}<div class="grow"><b>${esc(t.name||'Sem nome')}</b><div class="small muted">${esc(t.email||p?.email||'E-mail não definido')}</div><span class="access-status ${active?'online':'pending'}"><i></i>${active?'Conta ativa':'Acesso ainda não criado'}</span></div>${p?.id===state.session.user.id?'<span class="role">Você</span>':state.member?.role==='admin'?`<button class="secondary mini" data-manage-user="${esc(t.email||'')}" data-manage-name="${esc(t.name||'')}">${active?'Gerenciar':'Convidar'}</button>`:''}</article>`;
      }).join('')}</div>
      ${state.member?.role==='admin'?`<div class="settings-card" style="margin-top:16px"><div class="section-title"><h3>Acessos e convites</h3><button id="invite" class="primary">+ Novo acesso</button></div><p class="small muted">Crie uma conta com e-mail + senha temporária e gere um link para a pessoa entrar e definir a própria senha.</p>${state.invites.map(i => `<div class="expense"><span><b>${esc(i.email)}</b><small>${esc(i.role)}</small></span><strong>${i.used_at?'Ativo':'Preparado'}</strong></div>`).join('') || '<div class="muted small">Nenhum convite extra criado.</div>'}</div>`:''}`;
    if($('#invite')) $('#invite').onclick = () => openManageTraveler({});
    $$('[data-manage-user]').forEach(b=>b.onclick=()=>openManageTraveler({email:b.dataset.manageUser,name:b.dataset.manageName}));
  }

  async function callManageUser(payload){
    if(state.demo){
      const email=payload.email||'demo@example.com';
      return {ok:true,user_id:`demo-${email}`,action_link:`${location.href.split('#')[0]}#demo-recovery`,existing:false};
    }
    const {data,error}=await sb.functions.invoke(cfg.userAdminFunction || 'manage-travel-user',{body:payload});
    if(error) throw new Error(error.message || 'Falha na função administrativa');
    if(!data?.ok) throw new Error(data?.error || 'Não foi possível gerenciar o usuário');
    return data;
  }

  function showInviteLink(email,link){
    modal(`<div class="sheet-head"><div><span class="eyebrow">ACESSO PRONTO</span><h2>Enviar para ${esc(email)}</h2></div><button type="button" id="cancel" class="sheet-close">×</button></div>
      <p class="muted small">Este link autentica a recuperação da conta e permite que o participante defina uma nova senha. Envie somente para a pessoa correta.</p>
      <div class="field"><label>Link de acesso / troca de senha</label><textarea id="inviteLink" readonly>${esc(link)}</textarea></div>
      <div class="actions"><button type="button" id="copyInvite" class="primary">Copiar link</button></div>`);
    $('#cancel').onclick=closeModal;
    $('#copyInvite').onclick=async()=>{
      const text=$('#inviteLink').value;
      try{await navigator.clipboard.writeText(text);toast('Link copiado');}catch{$('#inviteLink').select();toast('Selecione e copie o link');}
    };
  }

  function openManageTraveler(t={}){
    if(state.member?.role!=='admin') return toast('Somente administradores podem criar acessos');
    const existing=findProfileForTraveler(t);
    modal(`<div class="sheet-head"><div><span class="eyebrow">ADMINISTRAÇÃO</span><h2>${existing?'Gerenciar acesso':'Criar acesso'}</h2></div><button type="button" id="cancel" class="sheet-close">×</button></div>
      <div class="field"><label>Nome</label><input id="admName" value="${esc(t.name||existing?.display_name||'')}"></div>
      <div class="field"><label>E-mail</label><input id="admEmail" type="email" value="${esc(t.email||existing?.email||'')}"></div>
      <div class="field"><label>Senha temporária</label><div class="password-row"><input id="admPassword" type="password" minlength="8" autocomplete="new-password" placeholder="Mínimo 8 caracteres"><button id="genPass" type="button" class="secondary mini">Gerar</button></div></div>
      <p class="field-hint">A senha temporária não é salva no aplicativo. O ideal é enviar o link de troca de senha logo depois.</p>
      <div class="field"><label>Permissão</label><select id="admRole"><option value="member">Participante</option><option value="admin">Administrador</option></select></div>
      <div class="actions">${existing?'<button type="button" id="onlyLink" class="secondary">Gerar só link</button>':''}<span class="actions-spacer"></span><button type="button" id="saveAccess" class="primary">${existing?'Atualizar + gerar link':'Criar + gerar link'}</button></div>`);
    $('#cancel').onclick=closeModal;
    $('#genPass').onclick=()=>{const chars='ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$';let v='';crypto.getRandomValues(new Uint32Array(14)).forEach(n=>v+=chars[n%chars.length]);$('#admPassword').value=v;$('#admPassword').type='text';};
    const run=async(action)=>{
      const email=$('#admEmail').value.trim().toLowerCase(),name=$('#admName').value.trim(),password=$('#admPassword').value,role=$('#admRole').value;
      if(!email) return toast('Informe o e-mail');
      if(action==='provision' && password.length<8) return toast('Informe uma senha temporária com pelo menos 8 caracteres');
      const btn=action==='provision'?$('#saveAccess'):$('#onlyLink'); if(btn){btn.disabled=true;btn.textContent='Gerando…';}
      try{
        const result=await callManageUser({action,email,display_name:name,role,password:action==='provision'?password:undefined,redirect_to:location.href.split('#')[0]});
        if(state.demo && action==='provision'){
          const p={id:result.user_id,email,display_name:name||email.split('@')[0],avatar_url:'',avatar_path:null};state.profiles.push(p);state.invites.unshift({id:uid(),email,role,used_at:new Date().toISOString()});saveDemo();
        }
        closeModal();
        showInviteLink(email,result.action_link);
        if(!state.demo) setTimeout(loadAll,250);
      }catch(e){toast(e.message);}finally{if(btn)btn.disabled=false;}
    };
    $('#saveAccess').onclick=()=>run('provision');
    if($('#onlyLink')) $('#onlyLink').onclick=()=>run('recovery');
  }

  function renderSettings(){
    const s = state.settings || defaults;
    $('#mainContent').innerHTML = `
      <h1 class="page-title">Ajustes</h1><p class="page-subtitle">Personalize a viagem e os parâmetros compartilhados.</p>
      <div class="settings-card"><div class="settings-title-line"><div><span class="brand-kicker">SCHULTZ TRIP</span><h3>Identidade da viagem</h3></div><span class="connection-state ${state.connection}"><i></i>${state.connection==='online'?'Supabase conectado':state.connection==='connecting'?'Conectando':'Supabase offline'}</span></div>
        <p class="small muted">“Schultz Trip” é a marca do aplicativo. O nome abaixo pode ser alterado para Japão 2026, Europa 2027 ou qualquer viagem futura.</p>
        <div class="field"><label>Nome da viagem</label><input id="sName" value="${esc(s.trip_name || 'Japão 2026')}" placeholder="Ex.: Japão 2026"></div>
        <div class="grid2"><div class="field"><label>Início</label><input id="sStart" type="date" value="${esc(s.period_start||defaults.period_start)}"></div><div class="field"><label>Fim</label><input id="sEnd" type="date" value="${esc(s.period_end||defaults.period_end)}"></div></div>
        <div class="field"><label>Viajantes</label><input id="sTrav" type="number" min="1" value="${Number(s.travelers || 4)}"></div>
        <div class="grid2"><div class="field"><label>Referência R$/¥</label><input id="sRate" type="number" step="0.0001" value="${Number(s.exchange_rate_brl_per_jpy || .034)}"></div><div class="field"><label>Referência R$/US$</label><input id="sRateUsd" type="number" step="0.01" value="${Number(s.exchange_rate_brl_per_usd || 5.4)}"></div></div>
        <div class="field"><label>Orçamento total R$</label><input id="sBudget" type="number" step="0.01" value="${Number(s.budget_brl || 50000)}"></div>
        <div class="actions"><button id="saveSettings" class="primary">Salvar para todos</button></div>
      </div>
      <div class="settings-card"><h3>Base oficial</h3><p class="small muted">A planilha oficial contém <b>${state.packageData?.items?.length||0} atividades</b>, <b>${state.packageData?.lodgings?.length||0} hospedagens</b>, <b>${state.packageData?.transports?.length||0} trechos de transporte</b> e <b>${state.packageData?.expenses?.length||0} despesas</b>.</p>
        <div class="actions"><button id="seed" class="secondary">Importar se estiver vazio</button>${state.member?.role==='admin'?'<button id="syncOfficial" class="danger">Sincronizar base oficial</button>':''}</div>
      </div>
      <div class="settings-card"><h3>Conta</h3><div class="actions"><button id="editProfile" class="secondary">Editar nome e foto</button>${!state.demo?'<button id="changePassword" class="secondary">Trocar senha</button>':''}<button id="logout" class="danger">Sair</button></div></div>
      ${state.demo?'<div class="settings-card"><h3>Modo demonstração</h3><p class="small muted">Supabase ainda não está configurado. As alterações ficam somente neste navegador.</p><button id="resetDemo" class="danger">Restaurar base oficial</button></div>':''}`;

    $('#saveSettings').onclick = saveSettings;
    $('#seed').onclick = seedData;
    if($('#syncOfficial')) $('#syncOfficial').onclick=syncOfficialData;
    $('#editProfile').onclick = openProfile;
    if($('#changePassword')) $('#changePassword').onclick=()=>openForgotPassword(state.session?.user?.email||'');
    $('#logout').onclick = () => state.demo ? toast('Configure o Supabase para usar autenticação') : sb.auth.signOut();
    if($('#resetDemo')) $('#resetDemo').onclick = () => { ['schultz-trip-demo-v6','japan2026-demo-v5','japan2026-demo-v2','japan2026-demo'].forEach(k=>localStorage.removeItem(k)); location.reload(); };
  }

  async function saveSettings(){
    const start=$('#sStart').value,end=$('#sEnd').value;
    if(start && end && end<start) return toast('A data final deve ser após o início');
    const p = {id:1,trip_name:$('#sName').value.trim()||'Minha viagem',travelers:Number($('#sTrav').value || 4),exchange_rate_brl_per_jpy:Number($('#sRate').value || .034),exchange_rate_brl_per_usd:Number($('#sRateUsd').value || 5.4),budget_brl:Number($('#sBudget').value || 0),period_start:start||defaults.period_start,period_end:end||defaults.period_end,updated_by:state.session.user.id,updated_at:new Date().toISOString()};
    localStorage.setItem('schultz-trip-name',p.trip_name);
    if(state.demo){ state.settings={...state.settings,...p}; saveDemo(); render(); toast('Nome e parâmetros salvos'); }
    else{
      const {error}=await sb.from('trip_settings').upsert(p);
      toast(error ? error.message : 'Nome da viagem atualizado para todos');
    }
  }

  function itineraryPayload(x){
    return {date:x.date,day:x.day,city:x.city,region:x.region,time:x.time,activity:x.activity,address:x.address,link:x.link||null,notes:x.notes,duration:x.duration,status:x.status,cost_jpy_per_person:Number(x.cost_jpy_per_person||0),cost_brl_per_person:Number(x.cost_brl_per_person||0),cost_brl_total:Number(x.cost_brl_total||0),sort_order:x.seq||x.sort_order||0,source_file:x.source_file||null,source_row:x.source_row||null,updated_by:state.session.user.id};
  }
  function expensePayload(x){
    return {...x,split_member_ids:[],payer_id:null,updated_at:new Date().toISOString()};
  }
  function lodgingPayload(x){
    return {city:x.city,period_label:x.period_label||null,name:x.name,address:x.address||null,check_info:x.check_info||null,phone:x.phone||null,notes:x.notes||null,url:x.url||null,cancellation:x.cancellation||null,rules:x.rules||null,platform:x.platform||null,status:x.status||null,check_in:x.check_in,check_out:x.check_out,related_expense_source_row:x.related_expense_source_row||null,source_file:x.source_file||null,source_row:x.source_row||null,updated_by:state.session.user.id};
  }
  function transportPayload(x){
    return {date:x.date,time:x.time||null,origin:x.origin,destination:x.destination,departure:x.departure||null,arrival:x.arrival||null,mode:x.mode||null,service:x.service||null,duration:x.duration||null,fare_jpy_per_person:x.fare_jpy_per_person||null,fare_jpy_total:x.fare_jpy_total||null,reservation_required:x.reservation_required||null,advance_purchase:x.advance_purchase||null,official_url:x.official_url||null,notes:x.notes||null,sort_order:Number(x.sort_order||x.source_row||0),source_file:x.source_file||null,source_row:x.source_row||null,updated_by:state.session.user.id};
  }

  async function seedData(){
    const data=await loadPackageData();
    if(state.demo){
      state.items=data.items.map(x=>({...x,id:uid(),sort_order:x.seq}));
      state.expenses=(data.expenses||[]).map(x=>({...x,id:uid(),split_member_ids:[]}));
      state.lodgings=(data.lodgings||[]).map(x=>({...x,id:uid()}));
      state.transports=(data.transports||[]).map(x=>({...x,id:uid(),sort_order:x.source_row||0}));
      state.settings={...state.settings,...data.meta,budget_brl:Math.max(Number(state.settings?.budget_brl||0),Number(data.meta?.planned_total_brl||0))};
      saveDemo(); render(); toast('Base oficial restaurada'); return;
    }
    if(state.items.length || state.expenses.length || state.lodgings.length || state.transports.length) return toast('Já existem dados. Use “Sincronizar base oficial” se necessário.');
    const items=data.items.map(itineraryPayload),expenses=(data.expenses||[]).map(expensePayload),lodgings=(data.lodgings||[]).map(lodgingPayload),transports=(data.transports||[]).map(transportPayload);
    for(const [table,rows] of [['itinerary_items',items],['expenses',expenses],['lodgings',lodgings],['transports',transports]]){
      if(!rows.length) continue; const r=await sb.from(table).insert(rows); if(r.error) return toast(`${table}: ${r.error.message}`);
    }
    await sb.from('trip_settings').upsert({id:1,trip_name:data.meta.trip_name,travelers:data.meta.travelers,exchange_rate_brl_per_jpy:data.meta.exchange_rate_brl_per_jpy,exchange_rate_brl_per_usd:data.meta.exchange_rate_brl_per_usd,budget_brl:Math.max(50000,Number(data.meta.planned_total_brl||0)),period_start:data.meta.period_start,period_end:data.meta.period_end,updated_by:state.session.user.id,updated_at:new Date().toISOString()});
    toast(`Base importada: ${items.length} atividades, ${lodgings.length} hospedagens e ${transports.length} transportes`);
    await loadAll();
  }

  async function syncOfficialData(){
    const data=await loadPackageData();
    if(!confirm('Isso substituirá atividades, hospedagens, transportes e despesas oficiais pela planilha. Gastos pessoais e o nome personalizado da viagem serão preservados. Continuar?')) return;
    if(state.demo){
      const keep={...state.settings};
      state.items=data.items.map(x=>({...x,id:uid(),sort_order:x.seq}));
      state.expenses=state.expenses.filter(e=>e.source_file!=='CRONOGRAMA OFICIAL.xlsx').concat((data.expenses||[]).map(x=>({...x,id:uid(),split_member_ids:[]})));
      state.lodgings=(data.lodgings||[]).map(x=>({...x,id:uid()}));
      state.transports=(data.transports||[]).map(x=>({...x,id:uid(),sort_order:x.source_row||0}));
      state.settings={...data.meta,...keep,trip_name:keep.trip_name||data.meta.trip_name,budget_brl:Math.max(Number(keep.budget_brl||0),Number(data.meta?.planned_total_brl||0))};
      saveDemo(); render(); toast('Base oficial sincronizada sem alterar o nome da viagem'); return;
    }
    for(const table of ['itinerary_items','lodgings','transports']){
      const del=await sb.from(table).delete().not('id','is',null); if(del.error) return toast(`${table}: ${del.error.message}`);
    }
    const oldOfficial=await sb.from('expenses').delete().eq('source_file','CRONOGRAMA OFICIAL.xlsx');
    if(oldOfficial.error) return toast(oldOfficial.error.message);
    for(const [table,rows] of [['itinerary_items',data.items.map(itineraryPayload)],['expenses',(data.expenses||[]).map(expensePayload)],['lodgings',(data.lodgings||[]).map(lodgingPayload)],['transports',(data.transports||[]).map(transportPayload)]]){
      if(!rows.length) continue; const r=await sb.from(table).insert(rows); if(r.error) return toast(`${table}: ${r.error.message}`);
    }
    await sb.from('trip_settings').upsert({id:1,trip_name:state.settings?.trip_name||data.meta.trip_name,travelers:state.settings?.travelers||data.meta.travelers,exchange_rate_brl_per_jpy:state.settings?.exchange_rate_brl_per_jpy||data.meta.exchange_rate_brl_per_jpy,exchange_rate_brl_per_usd:state.settings?.exchange_rate_brl_per_usd||data.meta.exchange_rate_brl_per_usd,budget_brl:Math.max(Number(state.settings?.budget_brl||0),Number(data.meta.planned_total_brl||0)),period_start:state.settings?.period_start||data.meta.period_start,period_end:state.settings?.period_end||data.meta.period_end,updated_by:state.session.user.id,updated_at:new Date().toISOString()});
    toast('Base oficial sincronizada sem alterar o nome da viagem');
    await loadAll();
  }

  function openProfile(){
    const p = state.profile || {};
    const initial = esc((p.display_name || state.session?.user?.email || 'A')[0].toUpperCase());
    const avatar = p.avatar_url ? `<img id="profilePreview" src="${esc(p.avatar_url)}" class="profile-photo" alt="Foto de perfil">` : `<div id="profilePreviewFallback" class="profile-photo">${initial}</div>`;
    modal(`<h2>Meu perfil</h2><div class="profile-editor">
      <div class="profile-photo-wrap">${avatar}<span class="profile-photo-badge">⌁</span></div>
      <input id="pAvatar" class="file-input" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/*">
      <label class="photo-picker" for="pAvatar">Escolher nova foto</label>
      <p class="profile-help">A foto escolhida aparecerá no avatar do canto superior direito e será sincronizada com os demais participantes.</p>
    </div>
    <div class="field"><label>Nome</label><input id="pName" value="${esc(p.display_name || '')}" autocomplete="name"></div>
    <div class="actions"><button type="button" id="cancel" class="secondary">Cancelar</button><button type="button" id="saveProfile" class="primary">Salvar perfil</button></div>`);

    $('#cancel').onclick = closeModal;
    $('#pAvatar').addEventListener('change', previewProfileImage);
    $('#saveProfile').onclick = saveProfile;
  }

  function previewProfileImage(){
    const file = $('#pAvatar')?.files?.[0];
    if(!file) return;
    if(!file.type.startsWith('image/')){ toast('Escolha um arquivo de imagem'); $('#pAvatar').value=''; return; }
    const url = URL.createObjectURL(file);
    const oldImg = $('#profilePreview');
    const oldFallback = $('#profilePreviewFallback');
    const img = document.createElement('img');
    img.id='profilePreview'; img.className='profile-photo'; img.alt='Prévia da foto'; img.src=url;
    img.onload=()=>URL.revokeObjectURL(url);
    (oldImg || oldFallback)?.replaceWith(img);
  }

  function updateProfileInState(patch){
    state.profile = {...(state.profile || {}),...patch};
    const idx = state.profiles.findIndex(p => p.id === patch.id);
    if(idx >= 0) state.profiles[idx] = {...state.profiles[idx],...patch};
    else state.profiles.push(state.profile);
  }

  async function saveProfile(){
    const name = $('#pName').value.trim();
    const file = $('#pAvatar')?.files?.[0];
    const button = $('#saveProfile');
    button.classList.add('save-progress');
    button.textContent = 'Salvando…';

    try{
      if(state.demo){
        const patch = {id:state.session.user.id,email:state.session.user.email,display_name:name || 'Schultz'};
        if(file){
          if(file.size > 8*1024*1024){ toast('Escolha uma foto com até 8 MB'); return; }
          const dataUrl = await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(file);});
          patch.avatar_url = dataUrl;
        }
        updateProfileInState(patch);
        saveDemo();
        renderProfileButton();
        closeModal();
        render();
        toast('Foto de perfil atualizada');
        return;
      }

      let avatarUrlValue = state.profile?.avatar_url || null;
      let avatarPathValue = state.profile?.avatar_path || null;
      const oldPath = avatarPathValue;

      if(file){
        if(file.size > 5*1024*1024) return toast('A foto deve ter no máximo 5 MB');
        const mimeOk = /^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) || file.type.startsWith('image/');
        if(!mimeOk) return toast('Formato de imagem não suportado');
        const extByType = {'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/heic':'heic','image/heif':'heif'};
        const ext = extByType[file.type.toLowerCase()] || (file.name.split('.').pop() || 'jpg').toLowerCase();
        avatarPathValue = `${state.session.user.id}/avatar-${Date.now()}.${ext}`;

        const up = await sb.storage.from('avatars').upload(avatarPathValue,file,{upsert:false,cacheControl:'31536000',contentType:file.type || undefined});
        if(up.error) throw up.error;
        avatarUrlValue = sb.storage.from('avatars').getPublicUrl(avatarPathValue).data.publicUrl + `?v=${Date.now()}`;
      }

      const patch = {
        id:state.session.user.id,
        email:state.session.user.email,
        display_name:name || state.session.user.email.split('@')[0],
        avatar_url:avatarUrlValue,
        avatar_path:avatarPathValue,
        updated_at:new Date().toISOString()
      };

      const {error} = await sb.from('profiles').upsert(patch,{onConflict:'id'});
      if(error){
        if(file && avatarPathValue) await sb.storage.from('avatars').remove([avatarPathValue]).catch(()=>{});
        throw error;
      }

      updateProfileInState(patch);
      renderProfileButton();
      if(file && oldPath && oldPath !== avatarPathValue) sb.storage.from('avatars').remove([oldPath]).catch(()=>{});
      closeModal();
      render();
      toast('Foto de perfil atualizada');
    }catch(e){
      console.error(e);
      toast(e?.message || 'Não foi possível atualizar a foto');
    }finally{
      if(button){ button.classList.remove('save-progress'); button.textContent='Salvar perfil'; }
    }
  }

  init().catch(e => { console.error(e); toast('Erro ao iniciar aplicativo'); });
})();
