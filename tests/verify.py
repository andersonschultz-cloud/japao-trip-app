from pathlib import Path
import json, subprocess, sys, re

ROOT=Path(__file__).resolve().parents[1]
app=(ROOT/'app.js').read_text()
css=(ROOT/'styles.css').read_text()
html=(ROOT/'index.html').read_text()
schema=(ROOT/'supabase/schema.sql').read_text()
config=(ROOT/'config.js').read_text()
manifest=json.loads((ROOT/'manifest.json').read_text())
sw=(ROOT/'sw.js').read_text()
edge=(ROOT/'supabase/functions/manage-travel-user/index.ts').read_text()
edgecfg=(ROOT/'supabase/config.toml').read_text()
data=json.loads((ROOT/'data/cronograma.json').read_text())

checks=[]
def ok(name, cond):
    checks.append((name,bool(cond)))
    print(('OK  ' if cond else 'FAIL')+name)

ok('Base oficial: 186 atividades', len(data.get('items',[]))==186)
ok('Base oficial: 11 despesas', len(data.get('expenses',[]))==11)
ok('Base oficial: 7 hospedagens', len(data.get('lodgings',[]))==7)
ok('Base oficial: 58 transportes', len(data.get('transports',[]))==58)
ok('Marca Schultz Trip na meta', data.get('meta',{}).get('brand_name')=='Schultz Trip')
ok('Nome padrão Japão 2026 separado da marca', data.get('meta',{}).get('default_trip_name')=='Japão 2026')
trav={x.get('name'):x.get('email') for x in data.get('meta',{}).get('travelers_list',[])}
ok('E-mail Fernanda na base tratada', trav.get('Fernanda Schultz Ribeiro')=='fernanda.schultzribeiro@gmail.com')
ok('E-mail Róberson na base tratada', trav.get('Róberson José Machado Belmiro')=='robersonbelmiro@hotmail.com')
ok('E-mail Luciana na base tratada', trav.get('Luciana Oliveira de Souza')=='luciana_oliveira_desouza@hotmail.com')

lod25=[x for x in data['lodgings'] if x.get('check_in','') <= '2026-09-25' <= x.get('check_out','')]
tr25=[x for x in data['transports'] if x.get('date')=='2026-09-25']
ok('25/09 possui hospedagem Tokyo relacionada', any(x.get('city')=='Tokyo' and 'SkyHotel' in x.get('name','') for x in lod25))
ok('25/09 possui transporte oficial', len(tr25)>=1 and any('Narita' in x.get('origin','') for x in tr25))
ok('Hospedagens preservam hyperlinks', sum(bool(x.get('url')) for x in data['lodgings'])>=5)
ok('Transportes preservam hyperlinks oficiais', sum(bool(x.get('official_url')) for x in data['transports'])>=40)
ok('Despesas de hospedagem têm relação cidade/período', all(x.get('related_city') and x.get('related_date_start') and x.get('related_date_end') for x in data['expenses'] if x.get('related_type')=='lodging'))

ok('Rotas incluem hospedagens e transportes', "'hospedagens','transportes'" in app)
ok('Bottom nav tem 6 rotas', html.count('data-route=')==6 and 'grid-template-columns:repeat(6' in css)
ok('Nome da viagem editável', 'id="sName"' in app and 'trip_name:$(\'#sName\')' in app)
ok('Sincronização preserva nome customizado', 'trip_name:state.settings?.trip_name||data.meta.trip_name' in app and 'sem alterar o nome da viagem' in app)
ok('Indicador Supabase no topo', 'connectionBtn' in html and 'connection-dot' in css and "setConnection('online'" in app)
ok('Realtime inclui novas tabelas no app', "table:'lodgings'" in app and "table:'transports'" in app)
ok('Agenda cria atalhos contextuais', 'dayContextBar' in app and 'data-context-route="hospedagens"' in app and 'data-context-route="transportes"' in app and 'data-context-route="custos"' in app)
ok('Hospedagem linka roteiro, transporte e gastos', 'data-lodging-agenda' in app and 'data-lodging-transport' in app and 'data-lodging-cost' in app)
ok('Transporte linka roteiro, hospedagem e gastos', 'data-transport-agenda' in app and 'data-transport-lodging' in app and 'data-transport-cost' in app)
ok('CRUD de hospedagens', "from('lodgings').insert" in app and "from('lodgings').update" in app and "from('lodgings').delete" in app)
ok('CRUD de transportes', "from('transports').insert" in app and "from('transports').update" in app and "from('transports').delete" in app)

ok('Schema cria lodgings', 'create table if not exists public.lodgings' in schema)
ok('Schema cria transports', 'create table if not exists public.transports' in schema)
ok('Schema adiciona relações de despesas', 'related_type text' in schema and 'related_date_start date' in schema and 'related_date_end date' in schema)
ok('RLS de hospedagens', 'lodgings_members_all' in schema)
ok('RLS de transportes', 'transports_members_all' in schema)
ok('Realtime de hospedagens', 'add table public.lodgings' in schema)
ok('Realtime de transportes', 'add table public.transports' in schema)

ok('Pessoas usa os participantes oficiais', 'officialTravelers' in app and 'findProfileForTraveler' in app)
ok('Admin pode informar senha temporária', 'admPassword' in app and "action==='provision'" in app)
ok('Admin gera link pela Edge Function', 'sb.functions.invoke' in app and "userAdminFunction || 'manage-travel-user'" in app)
ok('Edge Function valida caller autenticado', 'admin.auth.getUser(token)' in edge)
ok('Edge Function exige role admin', "membership?.role !== 'admin'" in edge)
ok('Edge Function cria usuário', 'admin.auth.admin.createUser' in edge)
ok('Edge Function atualiza senha do usuário existente', 'admin.auth.admin.updateUserById' in edge)
ok('Edge Function gera recovery link', "type: 'recovery'" in edge and 'admin.auth.admin.generateLink' in edge)
ok('Edge Function não retorna senha', 'password,' not in re.search(r"return json\(\{\s*ok: true,[\s\S]*?\}\)",edge).group(0) if re.search(r"return json\(\{\s*ok: true,[\s\S]*?\}\)",edge) else False)
ok('Function config desabilita JWT de gateway para validação manual', 'verify_jwt = false' in edgecfg)
ok('Nenhuma Secret key real aparece no frontend config', not re.search(r'sb_secret_[A-Za-z0-9_-]{12,}',config) and 'SUPABASE_SERVICE_ROLE_KEY=' not in config)
ok('Frontend não usa auth.admin', 'auth.admin' not in app)

ok('Botão Lembrar senha', '>Lembrar senha</button>' in app)
ok('Reset por e-mail usa redirect', 'resetPasswordForEmail(email,{redirectTo})' in app)
ok('PASSWORD_RECOVERY tratado', "event==='PASSWORD_RECOVERY'" in app)
ok('Nova senha via updateUser', 'sb.auth.updateUser({password:a})' in app)
ok('Manifest é reutilizável Schultz Trip', manifest.get('name')=='Schultz Trip' and manifest.get('short_name')=='Schultz Trip')
ok('Cache PWA v7', "schultz-trip-v7-ios-mobile" in sw)
ok('Cache de câmbio genérico', 'schultz-trip-rates-v1' in app)
ok('Viewport iPhone usa viewport-fit sem bloquear zoom', 'viewport-fit=cover' in html and 'user-scalable=no' not in html)
ok('HTML e body bloqueiam overflow horizontal', 'html{' in css and 'overflow-x:hidden' in css and 'overflow-x:clip' in css)
ok('Formulários iPhone evitam zoom automático', 'input,select,textarea{font-size:16px}' in css)
ok('Grid de formulário reflow em tela móvel', '@media (max-width:520px)' in css and '.grid2{grid-template-columns:minmax(0,1fr)}' in css)
ok('Modal respeita largura e safe-area', 'max-width:calc(100% - 20px)' in css and 'env(safe-area-inset-bottom)' in css)
ok('Bottom nav respeita safe-area lateral', 'left:max(6px, env(safe-area-inset-left))' in css and 'right:max(6px, env(safe-area-inset-right))' in css)
ok('Gráfico reflow sem scroll horizontal', '.chart-row>strong{grid-column:2;grid-row:1' in css and '.chart-row>.bar{grid-column:1/-1;grid-row:2' in css)


node=subprocess.run(['node','--check',str(ROOT/'app.js')],capture_output=True,text=True)
ok('JavaScript passa node --check', node.returncode==0)

# Check for accidental secrets/personal identity document fields in public JSON.
serialized=json.dumps(data,ensure_ascii=False).lower()
ok('JSON público não contém campos de documento pessoal', all(k not in serialized for k in ['cpf_number','passport_number','numero_passaporte','número_passaporte']))

failed=[n for n,c in checks if not c]
print(f"\n{len(checks)-len(failed)}/{len(checks)} verificações aprovadas")
if failed:
    print('Falhas:')
    for n in failed: print('-',n)
    sys.exit(1)
