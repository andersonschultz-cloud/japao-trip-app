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

  const defaults = {
    trip_name:'Japão 2026', travelers:4, exchange_rate_brl_per_jpy:.034, exchange_rate_brl_per_usd:5.4,
    budget_brl:50000, period_start:'2026-09-23', period_end:'2026-10-14'
  };

  const state = {
    route:'agenda', session:null, member:null, profile:null, settings:null,
    items:[], expenses:[], profiles:[], invites:[], filterDate:'all', filterCity:'all', filterStatus:'all',
    channel:null, demo:!configured, packageData:null, officialTravelers:[],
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
      localStorage.setItem('japan2026-rates-v1',JSON.stringify(state.rates));
      if(state.route==='custos') renderCosts();
      if(!silent) toast('Cotações atualizadas');
    }catch(err){
      const cached=localStorage.getItem('japan2026-rates-v1');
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

  function nav(route){
    state.route = route;
    if(location.hash !== '#'+route) history.replaceState(null,'','#'+route);
    $$('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.route === route));
    render();
    window.scrollTo({top:0,behavior:'smooth'});
  }

  async function demoInit(){
    const raw = localStorage.getItem('japan2026-demo-v5');
    if(raw){
      Object.assign(state, JSON.parse(raw));
      state.demo = true;
      state.route = 'agenda';
      await loadPackageData();
      return;
    }
    const data = await loadPackageData();
    const demoProfiles = (data.meta?.travelers_list || []).map((t,i)=>({
      id:`demo-traveler-${i+1}`,display_name:t.name,email:'',avatar_url:'',avatar_path:null
    }));
    state.session = {user:{id:'demo-traveler-1',email:'demo@local'}};
    state.member = {role:'admin'};
    state.profile = demoProfiles[0] || {id:'demo-traveler-1',display_name:'Viajante',email:'demo@local',avatar_url:'',avatar_path:null};
    state.settings = {...defaults,...data.meta,budget_brl:Math.max(defaults.budget_brl,Number(data.meta?.planned_total_brl||0))};
    state.items = data.items.map(x => ({...x,id:uid(),sort_order:x.seq,updated_at:new Date().toISOString()}));
    state.expenses = (data.expenses || []).map(x=>({...x,id:uid(),split_member_ids:[],updated_at:new Date().toISOString()}));
    state.profiles = demoProfiles;
    state.invites = [];
    saveDemo();
  }

  function saveDemo(){
    if(!state.demo) return;
    localStorage.setItem('japan2026-demo-v5', JSON.stringify({
      session:state.session, member:state.member, profile:state.profile, settings:state.settings,
      items:state.items, expenses:state.expenses, profiles:state.profiles, invites:state.invites
    }));
  }

  async function init(){
    await loadPackageData();
    const cachedRates=localStorage.getItem('japan2026-rates-v1');
    if(cachedRates){ try{ state.rates={...JSON.parse(cachedRates),status:'cached'}; }catch{} }
    const requestedRoute = location.hash.replace('#','');
    if(['agenda','custos','pessoas','ajustes'].includes(requestedRoute)) state.route = requestedRoute;
    $$('.nav-btn').forEach(b => b.addEventListener('click', () => nav(b.dataset.route)));
    $('#profileBtn').addEventListener('click', openProfile);
    if('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

    if(state.demo){
      await demoInit();
      if(['agenda','custos','pessoas','ajustes'].includes(requestedRoute)) state.route = requestedRoute;
      renderProfileButton();
      $$('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.route === state.route));
      render();
      refreshRates(true);
      return;
    }

    const {data:{session}} = await sb.auth.getSession();
    state.session = session;
    sb.auth.onAuthStateChange((_e,s) => {
      state.session = s;
      if(!s) renderAuth();
      else loadAll();
    });
    if(!session) renderAuth();
    else await loadAll();
    refreshRates(true);
  }

  function renderAuth(){
    $('#mainContent').innerHTML = `
      <section class="auth"><div class="auth-card">
        <img class="auth-logo" src="./assets/logo.jpg" alt="Schultz Trip">
        <h1>Japan 2026</h1>
        <p class="muted small">Entre com o e-mail autorizado para acessar o cronograma compartilhado.</p>
        <form id="authForm">
          <div class="field"><label>E-mail</label><input name="email" type="email" autocomplete="email" required></div>
          <div class="field"><label>Senha</label><input name="password" type="password" minlength="6" autocomplete="current-password" required></div>
          <div class="actions"><button type="button" id="signupBtn" class="secondary">Criar conta</button><button class="primary">Entrar</button></div>
        </form>
        <p class="small muted">O primeiro usuário vira administrador. Depois, convide os demais participantes em Pessoas.</p>
      </div></section>`;

    $('#authForm').addEventListener('submit', async e => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      const {error} = await sb.auth.signInWithPassword({email:f.get('email'),password:f.get('password')});
      if(error) toast(error.message);
    });
    $('#signupBtn').onclick = async () => {
      const f = new FormData($('#authForm'));
      const {error} = await sb.auth.signUp({email:f.get('email'),password:f.get('password')});
      toast(error ? error.message : 'Conta criada. Confira seu e-mail se a confirmação estiver ativa.');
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
      const [ps,st,it,ex,pr,iv] = await Promise.all([
        sb.from('profiles').select('*').eq('id',state.session.user.id).maybeSingle(),
        sb.from('trip_settings').select('*').eq('id',1).maybeSingle(),
        sb.from('itinerary_items').select('*').order('date').order('sort_order'),
        sb.from('expenses').select('*').order('spent_at',{ascending:false}),
        sb.from('profiles').select('*'),
        state.member.role === 'admin' ? sb.from('trip_invites').select('*').order('created_at',{ascending:false}) : Promise.resolve({data:[]})
      ]);
      state.profile = ps.data || {id:state.session.user.id,email:state.session.user.email,display_name:state.session.user.email?.split('@')[0] || 'Viajante',avatar_url:'',avatar_path:null};
      state.settings = st.data || defaults;
      state.items = it.data || [];
      state.expenses = ex.data || [];
      state.profiles = pr.data || [];
      state.invites = iv.data || [];
      renderProfileButton();
      subscribeRealtime();
      render();
    }catch(e){
      console.error(e);
      toast('Falha ao carregar dados');
    }
  }

  function renderNoAccess(){
    $('#mainContent').innerHTML = `<section class="auth"><div class="auth-card"><h1>Acesso ainda não liberado</h1><p class="muted">Seu usuário <b>${esc(state.session.user.email)}</b> existe, mas esse e-mail ainda não foi convidado para a viagem.</p><div class="actions"><button id="logout" class="secondary">Sair</button></div></div></section>`;
    $('#logout').onclick = () => sb.auth.signOut();
  }

  function subscribeRealtime(){
    if(state.channel) sb.removeChannel(state.channel);
    state.channel = sb.channel('trip-live-v2')
      .on('postgres_changes',{event:'*',schema:'public',table:'itinerary_items'},() => loadQuiet('itinerary_items'))
      .on('postgres_changes',{event:'*',schema:'public',table:'expenses'},() => loadQuiet('expenses'))
      .on('postgres_changes',{event:'*',schema:'public',table:'trip_settings'},() => loadQuiet('trip_settings'))
      .on('postgres_changes',{event:'*',schema:'public',table:'profiles'},() => loadQuiet('profiles'))
      .subscribe();
  }

  async function loadQuiet(table){
    if(table === 'itinerary_items'){
      const {data} = await sb.from(table).select('*').order('date').order('sort_order');
      state.items = data || [];
    }
    if(table === 'expenses'){
      const {data} = await sb.from(table).select('*').order('spent_at',{ascending:false});
      state.expenses = data || [];
    }
    if(table === 'trip_settings'){
      const {data} = await sb.from(table).select('*').eq('id',1).maybeSingle();
      state.settings = data || state.settings;
    }
    if(table === 'profiles'){
      const {data} = await sb.from(table).select('*');
      state.profiles = data || [];
      state.profile = state.profiles.find(p => p.id === state.session.user.id) || state.profile;
      renderProfileButton();
    }
    render();
  }

  function render(){
    if(!state.session){ renderAuth(); return; }
    $$('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.route === state.route));
    const title = state.settings?.trip_name || 'Japão 2026';
    $('#tripTitle').textContent = title;
    $('#tripSubtitle').textContent = state.demo ? 'Modo demonstração local' : 'Sincronizado em tempo real';
    ({agenda:renderAgenda,custos:renderCosts,pessoas:renderPeople,ajustes:renderSettings}[state.route] || renderAgenda)();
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
      html += `<section class="day-section"><div class="day-head"><h2>${fmtDate(date)}</h2><span>${esc([...new Set(arr.map(x=>x.city).filter(Boolean))].join(' • '))}</span></div><div class="timeline">${arr.map(itemCard).join('')}</div></section>`;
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

  function actualByCategory(type='all'){
    return Object.entries(state.expenses.reduce((acc,e) => {
      if(type !== 'all' && expenseType(e) !== type) return acc;
      const key = e.category || 'Outros';
      acc[key] = (acc[key] || 0) + expenseBRL(e);
      return acc;
    },{})).sort((a,b) => b[1]-a[1]);
  }

  function personalByPerson(){
    return Object.entries(state.expenses.reduce((acc,e) => {
      if(expenseType(e) !== 'personal') return acc;
      const key = e.personal_for_name || personName(e.personal_for_id || e.payer_id);
      acc[key] = (acc[key] || 0) + expenseBRL(e);
      return acc;
    },{})).sort((a,b) => b[1]-a[1]);
  }

  function sharedByTraveler(){
    const acc={};
    state.expenses.forEach(e=>{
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
    const allRegistered = state.expenses.reduce((a,e) => a + expenseBRL(e),0);
    const sharedRegistered = state.expenses.filter(e => expenseType(e)==='shared').reduce((a,e) => a + expenseBRL(e),0);
    const personalActual = state.expenses.filter(e => expenseType(e)==='personal').reduce((a,e) => a + expenseBRL(e),0);
    const travelersCount=Math.max(1,Number(state.settings?.travelers||4));
    const sharedAverage=sharedRegistered/travelersCount;
    const paidShared = state.expenses.filter(e=>expenseType(e)==='shared' && String(e.payment_status||'').toUpperCase()==='PAGO').reduce((a,e)=>a+expenseBRL(e),0);
    const programmed = state.expenses.filter(e=>expenseType(e)==='shared' && String(e.payment_status||'').toUpperCase()==='PROGRAMADO').reduce((a,e)=>a+expenseBRL(e),0);
    const estimate = Number(state.packageData?.meta?.planned_total_brl || sharedRegistered);
    const budget = Number(state.settings?.budget_brl || 0);
    const sharedCats = actualByCategory('shared');
    const personalCats = actualByCategory('personal');
    const personalPeople = personalByPerson();
    const sharedPeople = sharedByTraveler();
    const pct = budget > 0 ? Math.min(100,(sharedRegistered/budget)*100) : 0;

    $('#mainContent').innerHTML = `
      <h1 class="page-title">Custos</h1>
      <p class="page-subtitle">Planejamento oficial + despesas compartilhadas e pessoais, com conversão BRL / USD / JPY.</p>
      <section class="hero">
        <div class="eyebrow">Planejado na planilha oficial</div>
        <h1>${money(estimate)}</h1>
        <div class="muted small">${state.expenses.filter(e=>expenseType(e)==='shared').length} despesas compartilhadas • divisão individual detalhada abaixo</div>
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

      <div class="section-title"><h2>Lançamentos</h2><span class="muted small">${state.expenses.length} registros</span></div>
      <div class="expense-list">${state.expenses.map(e => {
        const personal = expenseType(e)==='personal';
        const names=splitNames(e);
        const who=names.length?names.map(n=>n.split(' ')[0]).join(', '):`${expenseSplitCount(e)} pessoa${expenseSplitCount(e)>1?'s':''}`;
        const detail = personal ? `Pessoal • ${e.personal_for_name || personName(e.personal_for_id || e.payer_id)}` : `Compartilhado • ${who} • ${money(expensePerPersonBRL(e))}/pessoa`;
        const status=e.payment_status?` • ${e.payment_status}`:'';
        return `<button class="expense" data-exp="${e.id}"><span><b>${esc(e.description)}</b><small>${esc(e.category || 'Outros')}${esc(status)}</small><small class="expense-kind ${personal?'personal':'shared'}">${esc(detail)}</small></span><strong>${formatCurrency(e.amount,e.currency)}</strong></button>`;
      }).join('') || '<div class="empty">Nenhum gasto registrado ainda.</div>'}</div>`;

    $('#addExpense').onclick = () => openExpense();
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

  function renderPeople(){
    const members = state.profiles;
    $('#mainContent').innerHTML = `
      <h1 class="page-title">Pessoas</h1><p class="page-subtitle">Participantes com acesso à viagem.</p>
      <div class="section-title"><h2>Participantes</h2>${state.member?.role==='admin'?'<button id="invite" class="primary">+ Convidar</button>':''}</div>
      <div class="person-grid">${members.map(p => `<div class="person">${p.avatar_url?`<img class="person-avatar" src="${esc(p.avatar_url)}" alt="${esc(p.display_name||'Participante')}">`:`<div class="person-avatar">${esc((p.display_name||p.email||'?')[0].toUpperCase())}</div>`}<div class="grow"><b>${esc(p.display_name||'Sem nome')}</b><div class="small muted">${esc(p.email||'')}</div></div>${p.id===state.session.user.id?'<span class="role">Você</span>':''}</div>`).join('')}</div>
      ${state.member?.role==='admin'?`<div class="settings-card" style="margin-top:16px"><h3>Convites</h3>${state.invites.map(i => `<div class="expense"><span><b>${esc(i.email)}</b><small>${esc(i.role)}</small></span><strong>${i.used_at?'Usado':'Pendente'}</strong></div>`).join('') || '<div class="muted small">Nenhum convite criado.</div>'}</div>`:''}`;
    if($('#invite')) $('#invite').onclick = openInvite;
  }

  function openInvite(){
    modal(`<h2>Convidar participante</h2><div class="field"><label>E-mail</label><input id="invEmail" type="email" placeholder="pessoa@email.com"></div><div class="field"><label>Permissão</label><select id="invRole"><option value="member">Participante</option><option value="admin">Administrador</option></select></div><div class="actions"><button type="button" id="cancel" class="secondary">Cancelar</button><button type="button" id="saveInv" class="primary">Criar convite</button></div>`);
    $('#cancel').onclick = closeModal;
    $('#saveInv').onclick = async () => {
      const email = $('#invEmail').value.trim().toLowerCase();
      if(!email) return toast('Informe o e-mail');
      if(state.demo){ state.invites.unshift({id:uid(),email,role:$('#invRole').value,created_at:new Date().toISOString()}); saveDemo(); closeModal(); renderPeople(); return; }
      const {error} = await sb.from('trip_invites').upsert({email,role:$('#invRole').value,invited_by:state.session.user.id},{onConflict:'email'});
      if(error) toast(error.message); else{ closeModal(); toast('Convite liberado'); loadAll(); }
    };
  }

  function renderSettings(){
    const s = state.settings || defaults;
    $('#mainContent').innerHTML = `
      <h1 class="page-title">Ajustes</h1><p class="page-subtitle">Configurações compartilhadas da viagem.</p>
      <div class="settings-card"><h3>Parâmetros compartilhados</h3>
        <div class="field"><label>Nome da viagem</label><input id="sName" value="${esc(s.trip_name || 'Japão 2026')}"></div>
        <div class="field"><label>Viajantes</label><input id="sTrav" type="number" min="1" value="${Number(s.travelers || 4)}"></div>
        <div class="grid2"><div class="field"><label>Referência R$/¥</label><input id="sRate" type="number" step="0.0001" value="${Number(s.exchange_rate_brl_per_jpy || .034)}"></div><div class="field"><label>Referência R$/US$</label><input id="sRateUsd" type="number" step="0.01" value="${Number(s.exchange_rate_brl_per_usd || 5.4)}"></div></div>
        <div class="field"><label>Orçamento total R$</label><input id="sBudget" type="number" step="0.01" value="${Number(s.budget_brl || 50000)}"></div>
        <div class="actions"><button id="saveSettings" class="primary">Salvar para todos</button></div>
      </div>
      <div class="settings-card"><h3>Base oficial</h3><p class="small muted">Pacote atualizado com <b>${state.packageData?.items?.length||0} atividades</b> e <b>${state.packageData?.expenses?.length||0} despesas</b> da planilha “CRONOGRAMA OFICIAL.xlsx”.</p>
        <div class="actions"><button id="seed" class="secondary">Importar se estiver vazio</button>${state.member?.role==='admin'?'<button id="syncOfficial" class="danger">Substituir cronograma oficial</button>':''}</div>
      </div>
      <div class="settings-card"><h3>Conta</h3><button id="editProfile" class="secondary">Editar nome e foto</button> <button id="logout" class="danger">Sair</button></div>
      ${state.demo?'<div class="settings-card"><h3>Modo demonstração</h3><p class="small muted">Supabase ainda não foi configurado. As alterações ficam neste navegador via localStorage.</p><button id="resetDemo" class="danger">Restaurar base oficial</button></div>':''}`;

    $('#saveSettings').onclick = saveSettings;
    $('#seed').onclick = seedData;
    if($('#syncOfficial')) $('#syncOfficial').onclick=syncOfficialData;
    $('#editProfile').onclick = openProfile;
    $('#logout').onclick = () => state.demo ? toast('Configure o Supabase para usar autenticação') : sb.auth.signOut();
    if($('#resetDemo')) $('#resetDemo').onclick = () => { ['japan2026-demo-v5','japan2026-demo-v2','japan2026-demo'].forEach(k=>localStorage.removeItem(k)); location.reload(); };
  }

  async function saveSettings(){
    const p = {id:1,trip_name:$('#sName').value.trim(),travelers:Number($('#sTrav').value || 4),exchange_rate_brl_per_jpy:Number($('#sRate').value || .034),exchange_rate_brl_per_usd:Number($('#sRateUsd').value || 5.4),budget_brl:Number($('#sBudget').value || 0),period_start:state.settings?.period_start || defaults.period_start,period_end:state.settings?.period_end || defaults.period_end,updated_by:state.session.user.id,updated_at:new Date().toISOString()};
    if(state.demo){ state.settings={...state.settings,...p}; saveDemo(); render(); toast('Parâmetros salvos'); }
    else{
      const {error}=await sb.from('trip_settings').upsert(p);
      toast(error ? error.message : 'Atualizado para todos');
    }
  }

  function itineraryPayload(x){
    return {date:x.date,day:x.day,city:x.city,region:x.region,time:x.time,activity:x.activity,address:x.address,link:x.link||null,notes:x.notes,duration:x.duration,status:x.status,cost_jpy_per_person:Number(x.cost_jpy_per_person||0),cost_brl_per_person:Number(x.cost_brl_per_person||0),cost_brl_total:Number(x.cost_brl_total||0),sort_order:x.seq,source_file:x.source_file||null,source_row:x.source_row||null,updated_by:state.session.user.id};
  }
  function expensePayload(x){
    return {...x,split_member_ids:[],payer_id:null,updated_at:new Date().toISOString()};
  }

  async function seedData(){
    const data=await loadPackageData();
    if(state.demo){
      state.items=data.items.map(x=>({...x,id:uid(),sort_order:x.seq}));
      state.expenses=(data.expenses||[]).map(x=>({...x,id:uid(),split_member_ids:[]}));
      state.settings={...state.settings,...data.meta,budget_brl:Math.max(Number(state.settings?.budget_brl||0),Number(data.meta?.planned_total_brl||0))};
      saveDemo(); render(); toast('Base oficial restaurada'); return;
    }
    if(state.items.length || state.expenses.length) return toast('Já existem dados. Use “Substituir cronograma oficial” se necessário.');
    const items=data.items.map(itineraryPayload), expenses=(data.expenses||[]).map(expensePayload);
    const ir=await sb.from('itinerary_items').insert(items); if(ir.error) return toast(ir.error.message);
    const er=await sb.from('expenses').insert(expenses); if(er.error) return toast(er.error.message);
    await sb.from('trip_settings').upsert({id:1,...data.meta,budget_brl:Math.max(50000,Number(data.meta.planned_total_brl||0)),updated_by:state.session.user.id,updated_at:new Date().toISOString()});
    toast(`${items.length} atividades e ${expenses.length} despesas importadas`);
  }

  async function syncOfficialData(){
    const data=await loadPackageData();
    if(!confirm('Isso substituirá o cronograma atual pela planilha oficial. Despesas pessoais serão preservadas. Continuar?')) return;
    if(state.demo){ await seedData(); return; }
    const del=await sb.from('itinerary_items').delete().not('id','is',null);
    if(del.error) return toast(del.error.message);
    const oldOfficial=await sb.from('expenses').delete().eq('source_file','CRONOGRAMA OFICIAL.xlsx');
    if(oldOfficial.error) return toast(oldOfficial.error.message);
    const ir=await sb.from('itinerary_items').insert(data.items.map(itineraryPayload)); if(ir.error) return toast(ir.error.message);
    const er=await sb.from('expenses').insert((data.expenses||[]).map(expensePayload)); if(er.error) return toast(er.error.message);
    await sb.from('trip_settings').upsert({id:1,trip_name:data.meta.trip_name,travelers:data.meta.travelers,exchange_rate_brl_per_jpy:data.meta.exchange_rate_brl_per_jpy,exchange_rate_brl_per_usd:data.meta.exchange_rate_brl_per_usd,budget_brl:Math.max(Number(state.settings?.budget_brl||0),Number(data.meta.planned_total_brl||0)),period_start:data.meta.period_start,period_end:data.meta.period_end,updated_by:state.session.user.id,updated_at:new Date().toISOString()});
    toast('Base oficial sincronizada');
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
