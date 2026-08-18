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
    trip_name:'Japão 2026', travelers:4, exchange_rate_brl_per_jpy:.034,
    budget_brl:30000, period_start:'2026-09-25', period_end:'2026-10-14'
  };

  const state = {
    route:'agenda', session:null, member:null, profile:null, settings:null,
    items:[], expenses:[], profiles:[], invites:[], filterDate:'all', filterCity:'all', filterStatus:'all',
    channel:null, demo:!configured
  };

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
    const raw = localStorage.getItem('japan2026-demo-v2') || localStorage.getItem('japan2026-demo');
    if(raw){
      Object.assign(state, JSON.parse(raw));
      state.demo = true;
      state.route = 'agenda';
      if(!state.profile) state.profile = {id:'demo-user',display_name:'Schultz',email:'demo@local',avatar_url:''};
      return;
    }
    const data = await fetch('./data/cronograma.json').then(r => r.json());
    state.session = {user:{id:'demo-user',email:'demo@local'}};
    state.member = {role:'admin'};
    state.profile = {id:'demo-user',display_name:'Schultz',email:'demo@local',avatar_url:'',avatar_path:null};
    state.settings = {...defaults,...data.meta};
    state.items = data.items.map(x => ({...x,id:uid(),sort_order:x.seq,updated_at:new Date().toISOString()}));
    state.expenses = [];
    state.profiles = [state.profile];
    state.invites = [];
    saveDemo();
  }

  function saveDemo(){
    if(!state.demo) return;
    localStorage.setItem('japan2026-demo-v2', JSON.stringify({
      session:state.session, member:state.member, profile:state.profile, settings:state.settings,
      items:state.items, expenses:state.expenses, profiles:state.profiles, invites:state.invites
    }));
  }

  async function init(){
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
    const estimate = state.items.reduce((a,x) => a + Number(x.cost_brl_total || 0),0);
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
    const estimate = state.items.reduce((a,x)=>a+Number(x.cost_brl_total||0),0);
    if(type==='activities'){
      modal(`<div class="sheet-head"><div><span class="eyebrow">DASHBOARD</span><h2>${state.items.length} atividades</h2></div><button id="closeSheet" class="sheet-close">×</button></div>${dashboardList(state.items.slice().sort((a,b)=>String(a.date).localeCompare(String(b.date)) || Number(a.sort_order||0)-Number(b.sort_order||0)))}`);
    }else if(type==='pending'){
      const p=state.items.filter(x=>normStatus(x.status).startsWith('PENDENTE'));
      const ag=p.filter(x=>normStatus(x.status)==='PENDENTE DE AGENDAMENTO').length;
      const cp=p.filter(x=>normStatus(x.status)==='PENDENTE DE COMPRA').length;
      modal(`<div class="sheet-head"><div><span class="eyebrow">DASHBOARD</span><h2>${p.length} pendências</h2></div><button id="closeSheet" class="sheet-close">×</button></div><div class="mini-kpis"><button data-pending-filter="PENDENTE DE AGENDAMENTO"><b>${ag}</b><span>agendamentos</span></button><button data-pending-filter="PENDENTE DE COMPRA"><b>${cp}</b><span>compras</span></button></div>${dashboardList(p,'Nenhuma pendência 🎉')}`);
    }else if(type==='travelers'){
      const members=state.profiles;
      modal(`<div class="sheet-head"><div><span class="eyebrow">DASHBOARD</span><h2>Viajantes</h2></div><button id="closeSheet" class="sheet-close">×</button></div><div class="person-grid">${members.map(p=>`<div class="person">${p.avatar_url?`<img class="person-avatar" src="${esc(p.avatar_url)}" alt="${esc(p.display_name||'Participante')}">`:`<div class="person-avatar">${esc((p.display_name||p.email||'?')[0].toUpperCase())}</div>`}<div class="grow"><b>${esc(p.display_name||'Sem nome')}</b><div class="small muted">${esc(p.email||'')}</div></div>${p.id===state.session.user.id?'<span class="role">Você</span>':''}</div>`).join('') || '<div class="empty">Nenhum viajante carregado.</div>'}</div>`);
    }else if(type==='estimate'){
      const rows=plannedByCity();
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
    const base=x || {date:state.filterDate!=='all'?state.filterDate:(state.settings?.period_start||defaults.period_start),time:'',activity:'',city:state.filterCity!=='all'?state.filterCity:'',region:'',address:'',notes:'',duration:'',status:'N/A',cost_brl_total:0};
    modal(`<div class="sheet-head"><div><span class="eyebrow">CRONOGRAMA</span><h2>${editing?'Editar atividade':'Nova atividade'}</h2></div><button type="button" id="cancel" class="sheet-close">×</button></div>
      <div class="grid2"><div class="field"><label>Data</label><input id="iDate" type="date" value="${esc(base.date||'')}"></div><div class="field"><label>Horário</label><input id="iTime" placeholder="09:00" value="${esc(base.time||'')}"></div></div>
      <div class="field"><label>Atividade</label><input id="iActivity" placeholder="Ex.: Visitar Tokyo Skytree" value="${esc(base.activity||'')}"></div>
      <div class="grid2"><div class="field"><label>Cidade</label><input id="iCity" placeholder="Tokyo" value="${esc(base.city||'')}"></div><div class="field"><label>Região</label><input id="iRegion" placeholder="Asakusa" value="${esc(base.region||'')}"></div></div>
      <div class="field"><label>Duração</label><input id="iDuration" placeholder="Ex.: 2h" value="${esc(base.duration||'')}"></div>
      <div class="field"><label>Endereço</label><input id="iAddress" value="${esc(base.address||'')}"></div>
      <div class="field"><label>Observações</label><textarea id="iNotes">${esc(base.notes||'')}</textarea></div>
      <div class="grid2"><div class="field"><label>Status</label><select id="iStatus">${['N/A','PENDENTE DE AGENDAMENTO','PENDENTE DE COMPRA','RESERVADO','CONFIRMADO'].map(v => `<option ${normStatus(base.status)===v?'selected':''}>${v}</option>`).join('')}</select></div><div class="field"><label>Custo total R$</label><input id="iCost" type="number" min="0" step="0.01" value="${Number(base.cost_brl_total || 0)}"></div></div>
      <div class="actions item-actions">${editing?'<button type="button" id="deleteItem" class="danger">Excluir</button>':''}<span class="actions-spacer"></span><button type="button" id="saveItem" class="primary">${editing?'Salvar':'Criar atividade'}</button></div>`);
    $('#cancel').onclick = closeModal;
    $('#saveItem').onclick = async () => {
      const activity=$('#iActivity').value.trim();
      const date=$('#iDate').value;
      if(!activity) return toast('Informe o nome da atividade');
      if(!date) return toast('Informe a data');
      const patch = {date,time:$('#iTime').value.trim(),activity,city:$('#iCity').value.trim(),region:$('#iRegion').value.trim(),duration:$('#iDuration').value.trim(),address:$('#iAddress').value.trim(),notes:$('#iNotes').value.trim(),status:$('#iStatus').value,cost_brl_total:Number($('#iCost').value || 0),updated_at:new Date().toISOString(),updated_by:state.session.user.id};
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
    return e.currency === 'JPY' ? Number(e.amount || 0) * Number(state.settings?.exchange_rate_brl_per_jpy || .034) : Number(e.amount || 0);
  }

  function expenseType(e){ return e.expense_type === 'personal' ? 'personal' : 'shared'; }
  function expenseSplitCount(e){
    const travelers = Math.max(1,Number(state.settings?.travelers || 4));
    return expenseType(e) === 'personal' ? 1 : Math.max(1,Number(e.split_count || travelers));
  }
  function expensePerPersonBRL(e){ return expenseBRL(e) / expenseSplitCount(e); }
  function personName(id){
    const p = state.profiles.find(x => String(x.id) === String(id));
    return p?.display_name || p?.email || (String(id) === String(state.session?.user?.id) ? 'Você' : 'Participante');
  }

  function plannedByCity(){
    return Object.entries(state.items.reduce((acc,x) => {
      const v = Number(x.cost_brl_total || 0);
      if(v > 0){ const key = x.city || 'Outros'; acc[key] = (acc[key] || 0) + v; }
      return acc;
    },{})).sort((a,b) => b[1]-a[1]);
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
      const key = personName(e.personal_for_id || e.payer_id);
      acc[key] = (acc[key] || 0) + expenseBRL(e);
      return acc;
    },{})).sort((a,b) => b[1]-a[1]);
  }

  function bars(entries){
    const max = Math.max(1,...entries.map(x => x[1]));
    return entries.map(([name,value]) => `<div class="chart-row"><span>${esc(name)}</span><div class="bar"><i style="width:${Math.max(3,Math.min(100,value/max*100))}%"></i></div><strong>${money(value)}</strong></div>`).join('');
  }

  function renderCosts(){
    const allActual = state.expenses.reduce((a,e) => a + expenseBRL(e),0);
    const sharedActual = state.expenses.filter(e => expenseType(e)==='shared').reduce((a,e) => a + expenseBRL(e),0);
    const personalActual = state.expenses.filter(e => expenseType(e)==='personal').reduce((a,e) => a + expenseBRL(e),0);
    const sharedPerPerson = state.expenses.filter(e => expenseType(e)==='shared').reduce((a,e) => a + expensePerPersonBRL(e),0);
    const estimate = state.items.reduce((a,x) => a + Number(x.cost_brl_total || 0),0);
    const budget = Number(state.settings?.budget_brl || 0);
    const travelers = Math.max(1,Number(state.settings?.travelers || 4));
    const plannedPerPerson = state.items.reduce((a,x) => a + Number(x.cost_brl_per_person || 0),0) || (estimate / travelers);
    const planned = plannedByCity();
    const sharedCats = actualByCategory('shared');
    const personalCats = actualByCategory('personal');
    const personalPeople = personalByPerson();
    const jpySpent = state.expenses.filter(e => e.currency === 'JPY').reduce((a,e) => a + Number(e.amount || 0),0);
    const pct = budget > 0 ? Math.min(100,(sharedActual/budget)*100) : 0;

    $('#mainContent').innerHTML = `
      <h1 class="page-title">Custos</h1>
      <p class="page-subtitle">Despesas compartilhadas divididas entre os viajantes + gastos pessoais separados.</p>
      <section class="hero">
        <div class="eyebrow">Custo compartilhado</div>
        <h1>${money(sharedActual)}</h1>
        <div class="muted small">${money(sharedPerPerson)} por pessoa • ${state.expenses.filter(e=>expenseType(e)==='shared').length} lançamentos compartilhados</div>
        <div class="kpis">
          <div class="kpi"><b>${money(sharedPerPerson)}</b><span>gasto por pessoa</span></div>
          <div class="kpi"><b>${money(plannedPerPerson)}</b><span>planejado por pessoa</span></div>
          <div class="kpi"><b>${money(personalActual)}</b><span>gastos pessoais</span></div>
          <div class="kpi"><b>${money(allActual)}</b><span>total registrado</span></div>
        </div>
      </section>

      <div class="section-title"><h2>Visão geral</h2><button id="addExpense" class="primary">+ Lançar</button></div>
      <div class="chart-card">
        <div class="cost-overview">
          <div class="ring" style="--progress:${pct*3.6}deg"><div class="ring-label"><b>${pct.toFixed(0)}%</b><span>do orçamento</span></div></div>
          <div class="overview-copy">
            <div class="overview-line"><span>Compartilhado</span><strong>${money(sharedActual)}</strong></div>
            <div class="overview-line"><span>Por pessoa</span><strong>${money(sharedPerPerson)}</strong></div>
            <div class="overview-line"><span>Pessoal</span><strong>${money(personalActual)}</strong></div>
            <div class="overview-line"><span>Planejado</span><strong>${money(estimate)}</strong></div>
            <div class="overview-line"><span>Orçamento</span><strong>${money(budget)}</strong></div>
          </div>
        </div>
      </div>

      <div class="section-title"><h2>Planejado por cidade</h2><span class="muted small">dados da planilha</span></div>
      <div class="chart-card">
        <div class="chart-card-head"><div><h3>Distribuição dos custos previstos</h3><p>Valores do cronograma; média planejada de ${money(plannedPerPerson)} por pessoa.</p></div><div class="chart-total"><b>${money(estimate)}</b><span>TOTAL</span></div></div>
        ${planned.length ? bars(planned) : '<div class="empty">Nenhum custo planejado encontrado.</div>'}
      </div>

      <div class="section-title"><h2>Compartilhados por categoria</h2></div>
      <div class="chart-card">${sharedCats.length ? bars(sharedCats) : '<div class="empty">Ainda não há gastos compartilhados lançados.</div>'}</div>

      <div class="section-title"><h2>Gastos pessoais</h2><span class="muted small">não entram na divisão</span></div>
      <div class="chart-card">
        <div class="chart-card-head"><div><h3>Pessoal por categoria</h3><p>Compras e despesas individuais registradas pelos viajantes.</p></div><div class="chart-total"><b>${money(personalActual)}</b><span>PESSOAL</span></div></div>
        ${personalCats.length ? bars(personalCats) : '<div class="empty">Nenhum gasto pessoal registrado ainda.</div>'}
      </div>
      ${personalPeople.length ? `<div class="chart-card"><div class="chart-card-head"><div><h3>Pessoal por viajante</h3><p>Total individual de cada participante.</p></div></div>${bars(personalPeople)}</div>` : ''}

      <div class="section-title"><h2>Lançamentos</h2><span class="muted small">Cotação ¥: ${Number(state.settings?.exchange_rate_brl_per_jpy || 0).toFixed(3)}</span></div>
      <div class="expense-list">${state.expenses.map(e => {
        const personal = expenseType(e)==='personal';
        const detail = personal ? `Pessoal • ${personName(e.personal_for_id || e.payer_id)}` : `Compartilhado • ${expenseSplitCount(e)} pessoa${expenseSplitCount(e)>1?'s':''} • ${money(expensePerPersonBRL(e))}/pessoa`;
        return `<button class="expense" data-exp="${e.id}"><span><b>${esc(e.description)}</b><small>${esc(e.category || 'Outros')} • ${esc(e.spent_at || '')}</small><small class="expense-kind ${personal?'personal':'shared'}">${esc(detail)}</small></span><strong>${e.currency==='JPY'?jpy(e.amount):money(e.amount)}</strong></button>`;
      }).join('') || '<div class="empty">Nenhum gasto registrado ainda.</div>'}</div>`;

    $('#addExpense').onclick = () => openExpense();
    $$('[data-exp]').forEach(b => b.onclick = () => openExpense(state.expenses.find(e => String(e.id) === b.dataset.exp)));
  }

  function openExpense(e={}){
    const editing = !!e.id;
    const travelers = Math.max(1,Number(state.settings?.travelers || 4));
    const currentType = expenseType(e);
    const selectedPerson = e.personal_for_id || state.session.user.id;
    const participants = state.profiles.length ? state.profiles : [state.profile].filter(Boolean);
    modal(`<h2>${editing?'Editar':'Novo'} gasto</h2>
      <div class="field"><label>Tipo do gasto</label><div class="expense-type-switch"><button type="button" id="typeShared" class="${currentType==='shared'?'active':''}">Compartilhado</button><button type="button" id="typePersonal" class="${currentType==='personal'?'active':''}">Pessoal</button></div></div>
      <input id="eType" type="hidden" value="${currentType}">
      <div id="sharedFields" class="${currentType==='shared'?'':'hidden'}">
        <div class="field"><label>Dividir entre quantas pessoas?</label><input id="eSplit" type="number" min="1" max="${travelers}" step="1" value="${expenseSplitCount(e)}"><div id="splitPreview" class="field-hint">Informe o valor para visualizar o gasto por pessoa.</div></div>
      </div>
      <div id="personalFields" class="${currentType==='personal'?'':'hidden'}">
        <div class="field"><label>De quem é este gasto?</label><select id="ePerson">${participants.map(p => `<option value="${esc(p.id)}" ${String(selectedPerson)===String(p.id)?'selected':''}>${esc(p.display_name || p.email || 'Participante')}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label>Com o que gastou?</label><input id="eDesc" value="${esc(e.description || '')}" placeholder="Ex.: jantar, tênis, souvenir..." required></div>
      <div class="grid2"><div class="field"><label>Categoria</label><select id="eCat">${['Hospedagem','Transporte','Alimentação','Ingressos','Compras','Saúde','Presentes','Eletrônicos','Outros'].map(v => `<option ${e.category===v?'selected':''}>${v}</option>`).join('')}</select></div><div class="field"><label>Data</label><input id="eDate" type="date" value="${esc(e.spent_at || new Date().toISOString().slice(0,10))}"></div></div>
      <div class="grid2"><div class="field"><label>Moeda</label><select id="eCur"><option ${e.currency==='BRL'?'selected':''}>BRL</option><option ${e.currency==='JPY'?'selected':''}>JPY</option></select></div><div class="field"><label>Valor total</label><input id="eAmount" type="number" min="0" step="0.01" value="${Number(e.amount || 0)}"></div></div>
      <div class="field"><label>Observação</label><textarea id="eNotes" placeholder="Opcional">${esc(e.notes || '')}</textarea></div>
      <div class="actions">${editing?'<button type="button" id="deleteExp" class="danger">Excluir</button>':''}<button type="button" id="cancel" class="secondary">Cancelar</button><button type="button" id="saveExp" class="primary">Salvar</button></div>`);

    const setType = type => {
      $('#eType').value=type;
      $('#typeShared').classList.toggle('active',type==='shared'); $('#typePersonal').classList.toggle('active',type==='personal');
      $('#sharedFields').classList.toggle('hidden',type!=='shared'); $('#personalFields').classList.toggle('hidden',type!=='personal');
      updateSplitPreview();
    };
    const amountBRLPreview = () => $('#eCur').value==='JPY' ? Number($('#eAmount').value||0)*Number(state.settings?.exchange_rate_brl_per_jpy||.034) : Number($('#eAmount').value||0);
    const updateSplitPreview = () => {
      const el=$('#splitPreview'); if(!el || $('#eType').value!=='shared') return;
      const n=Math.max(1,Number($('#eSplit').value||travelers)); const total=amountBRLPreview();
      el.innerHTML= total>0 ? `<b>${money(total/n)}</b> por pessoa (${n} ${n===1?'pessoa':'pessoas'})` : 'Informe o valor para visualizar o gasto por pessoa.';
    };
    $('#typeShared').onclick=()=>setType('shared'); $('#typePersonal').onclick=()=>setType('personal');
    $('#eAmount').oninput=updateSplitPreview; $('#eSplit').oninput=updateSplitPreview; $('#eCur').onchange=updateSplitPreview; updateSplitPreview();

    $('#cancel').onclick = closeModal;
    $('#saveExp').onclick = async () => {
      const type=$('#eType').value;
      const p = {description:$('#eDesc').value.trim(),category:$('#eCat').value,spent_at:$('#eDate').value,currency:$('#eCur').value,amount:Number($('#eAmount').value || 0),payer_id:state.session.user.id,notes:$('#eNotes').value.trim()||null,expense_type:type,split_count:type==='shared'?Math.max(1,Number($('#eSplit').value||travelers)):1,personal_for_id:type==='personal'?$('#ePerson').value:null,updated_at:new Date().toISOString()};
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
        <div class="grid2"><div class="field"><label>Viajantes</label><input id="sTrav" type="number" min="1" value="${Number(s.travelers || 4)}"></div><div class="field"><label>Cotação R$/¥</label><input id="sRate" type="number" step="0.001" value="${Number(s.exchange_rate_brl_per_jpy || .034)}"></div></div>
        <div class="field"><label>Orçamento total R$</label><input id="sBudget" type="number" step="0.01" value="${Number(s.budget_brl || 30000)}"></div>
        <div class="actions"><button id="saveSettings" class="primary">Salvar para todos</button></div>
      </div>
      <div class="settings-card"><h3>Cronograma inicial</h3><p class="small muted">O pacote contém as 191 atividades e os custos extraídos da planilha. Use somente se a tabela do Supabase estiver vazia.</p><button id="seed" class="secondary">Importar cronograma da planilha</button></div>
      <div class="settings-card"><h3>Conta</h3><button id="editProfile" class="secondary">Editar nome e foto</button> <button id="logout" class="danger">Sair</button></div>
      ${state.demo?'<div class="settings-card"><h3>Modo demonstração</h3><p class="small muted">Supabase ainda não foi configurado. As alterações ficam neste navegador via localStorage.</p><button id="resetDemo" class="danger">Restaurar dados locais</button></div>':''}`;

    $('#saveSettings').onclick = saveSettings;
    $('#seed').onclick = seedData;
    $('#editProfile').onclick = openProfile;
    $('#logout').onclick = () => state.demo ? toast('Configure o Supabase para usar autenticação') : sb.auth.signOut();
    if($('#resetDemo')) $('#resetDemo').onclick = () => { localStorage.removeItem('japan2026-demo-v2'); localStorage.removeItem('japan2026-demo'); location.reload(); };
  }

  async function saveSettings(){
    const p = {id:1,trip_name:$('#sName').value.trim(),travelers:Number($('#sTrav').value || 4),exchange_rate_brl_per_jpy:Number($('#sRate').value || .034),budget_brl:Number($('#sBudget').value || 0),period_start:state.settings?.period_start || defaults.period_start,period_end:state.settings?.period_end || defaults.period_end,updated_by:state.session.user.id,updated_at:new Date().toISOString()};
    if(state.demo){ state.settings={...state.settings,...p}; saveDemo(); render(); toast('Parâmetros salvos'); }
    else{
      const {error}=await sb.from('trip_settings').upsert(p);
      toast(error ? error.message : 'Atualizado para todos');
    }
  }

  async function seedData(){
    if(state.items.length && !state.demo) return toast('O cronograma já possui dados');
    const data = await fetch('./data/cronograma.json').then(r => r.json());
    if(state.demo){ state.items=data.items.map(x=>({...x,id:uid(),sort_order:x.seq})); saveDemo(); render(); return; }
    const payload = data.items.map(x => ({date:x.date,day:x.day,city:x.city,region:x.region,time:x.time,activity:x.activity,address:x.address,notes:x.notes,duration:x.duration,status:x.status,cost_jpy_per_person:x.cost_jpy_per_person,cost_brl_per_person:x.cost_brl_per_person,cost_brl_total:x.cost_brl_total,sort_order:x.seq,updated_by:state.session.user.id}));
    const {error}=await sb.from('itinerary_items').insert(payload);
    toast(error ? error.message : `${payload.length} atividades importadas`);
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
