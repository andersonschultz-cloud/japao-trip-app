from pathlib import Path
import json, subprocess, re, sys
ROOT=Path(__file__).resolve().parents[1]
checks=[]
def ok(name, cond, detail=''):
    checks.append((name,bool(cond),detail))

data=json.loads((ROOT/'data/cronograma.json').read_text(encoding='utf-8'))
items=data['items']
ok('191 atividades importadas', len(items)==191, str(len(items)))
ok('Período inicial correto', items[0]['date']=='2026-09-25', items[0]['date'])
ok('Período final correto', items[-1]['date']=='2026-10-14', items[-1]['date'])
total=round(sum(float(x.get('cost_brl_total') or 0) for x in items),2)
ok('Total planejado da planilha', total==9193.00, str(total))
ok('Sequência sem duplicações', len({x['seq'] for x in items})==191)
ok('Todas as datas em ISO', all(re.fullmatch(r'\d{4}-\d{2}-\d{2}', str(x.get('date') or '')) for x in items))
city={}
for x in items:
    v=float(x.get('cost_brl_total') or 0)
    if v>0: city[x.get('city') or 'Outros']=city.get(x.get('city') or 'Outros',0)+v
expected={'Osaka':2674.0,'Tokyo':2617.0,'Hiroshima':1384.0,'Universal City':1339.0,'Kyoto':685.0,'Kanazawa':494.0}
ok('Custos por cidade preservados', all(round(city.get(k,0),2)==v for k,v in expected.items()), str(city))

required=['index.html','styles.css','app.js','config.js','manifest.json','sw.js','supabase/schema.sql','assets/icon-192.png','assets/icon-512.png']
for f in required: ok(f'Arquivo {f}', (ROOT/f).exists())
html=(ROOT/'index.html').read_text(encoding='utf-8')
ok('Viewport com safe-area', 'viewport-fit=cover' in html)
ok('PWA manifest', 'manifest.json' in html)
ok('Navegação com SVG iOS-like', '<svg viewBox="0 0 24 24"' in html and html.count('class="nav-btn')==4)
css=(ROOT/'styles.css').read_text(encoding='utf-8')
ok('Safe area iPhone', 'env(safe-area-inset-bottom)' in css and '100dvh' in css)
ok('Tab bar premium com blur', 'backdrop-filter:blur(28px)' in css and '.bottom-nav' in css)
ok('Tipografia SF/system', 'SF Pro Display' in css and '-apple-system' in css)
ok('Avatar circular premium', '.avatar-button' in css and '.profile-photo' in css)
ok('Gráfico circular de orçamento', '.ring{' in css and 'conic-gradient' in css)
app=(ROOT/'app.js').read_text(encoding='utf-8')
for token in ['postgres_changes','itinerary_items','expenses','trip_settings','profiles','avatars','bootstrap_first_member','claim_trip_invite']:
    ok(f'Integração {token}', token in app)
ok('Gráfico usa custos da planilha', 'plannedByCity' in app and 'Planejado por cidade' in app and 'dados da planilha' in app)
ok('Total planejado calculado dinamicamente', "state.items.reduce((a,x) => a + Number(x.cost_brl_total || 0),0)" in app)
ok('Avatar tem prévia antes de salvar', 'previewProfileImage' in app and 'URL.createObjectURL' in app)
ok('Avatar usa arquivo versionado', 'avatar-${Date.now()}' in app and 'upsert:false' in app)
ok('Avatar atualiza estado imediatamente', 'updateProfileInState' in app and 'renderProfileButton();' in app)
ok('Avatar remove anterior', "remove([oldPath])" in app)
ok('Hash routing para teste/navegação', "['agenda','custos','pessoas','ajustes']" in app and 'location.hash' in app)

ok('Filtro por data em seletor visual', 'openDateFilter' in app and 'date-picker-grid' in css and 'data-pick-date' in app)
ok('Filtro por cidade em lista nativa', 'openCityFilter' in app and 'data-pick-city' in app)
ok('Filtro por status solicitado', 'filterStatus' in app and 'PENDENTE DE AGENDAMENTO' in app and 'PENDENTE DE COMPRA' in app and "['N/A'" in app)
ok('Dashboard clicável', 'data-dashboard' in app and 'openDashboardDetail' in app and 'dashboard-list' in css)
ok('Dashboard viajantes detalhado', "type==='travelers'" in app and 'state.profiles' in app)
ok('Dashboard pendências detalhado', "type==='pending'" in app and 'data-pending-filter' in app)
ok('Criação de atividade', 'Nova atividade' in app and "sb.from('itinerary_items').insert(patch)" in app)
ok('Exclusão de atividade', 'deleteItem' in app and "sb.from('itinerary_items').delete().eq('id',x.id)" in app)
ok('Edição de atividade preservada', "sb.from('itinerary_items').update(patch).eq('id',x.id)" in app)
config=(ROOT/'config.js').read_text(encoding='utf-8')
ok('Sem service_role no config', 'service_role' not in config.lower())
schema=(ROOT/'supabase/schema.sql').read_text(encoding='utf-8')
for token in ['enable row level security','bootstrap_first_member','claim_trip_invite','storage.buckets','supabase_realtime','is_trip_member_id']:
    ok(f'Schema {token}', token in schema)
ok('Schema suporta avatar_path em upgrade', 'add column if not exists avatar_path' in schema)
ok('Storage restringe pasta por usuário', "(storage.foldername(name))[1]=auth.uid()::text" in schema)
sw=(ROOT/'sw.js').read_text(encoding='utf-8')
ok('Cache PWA atualizado para v3', "japan2026-v3-premium-crud" in sw)
for js in ['app.js','sw.js','config.js']:
    r=subprocess.run(['node','--check',str(ROOT/js)],capture_output=True,text=True)
    ok(f'Sintaxe JS {js}', r.returncode==0, r.stderr.strip())
manifest=json.loads((ROOT/'manifest.json').read_text(encoding='utf-8'))
ok('Ícone 192 no manifest', any(i.get('sizes')=='192x192' for i in manifest['icons']))
ok('Ícone 512 no manifest', any(i.get('sizes')=='512x512' for i in manifest['icons']))
failed=[x for x in checks if not x[1]]
for name,passed,detail in checks:
    print(('PASS' if passed else 'FAIL'), '-', name, ('('+detail+')' if detail else ''))
print(f'\n{len(checks)-len(failed)}/{len(checks)} verificações aprovadas')
sys.exit(1 if failed else 0)
