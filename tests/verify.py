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
ok('Total estimado reconstruído', total==9193.00, str(total))
ok('Sequência sem duplicações', len({x['seq'] for x in items})==191)
ok('Todas as datas em ISO', all(re.fullmatch(r'\d{4}-\d{2}-\d{2}', str(x.get('date') or '')) for x in items))
required=['index.html','styles.css','app.js','config.js','manifest.json','sw.js','supabase/schema.sql','assets/icon-192.png','assets/icon-512.png']
for f in required: ok(f'Arquivo {f}', (ROOT/f).exists())
html=(ROOT/'index.html').read_text(encoding='utf-8')
ok('Viewport com safe-area', 'viewport-fit=cover' in html)
ok('PWA manifest', 'manifest.json' in html)
css=(ROOT/'styles.css').read_text(encoding='utf-8')
ok('Safe area iPhone', 'env(safe-area-inset-bottom)' in css and '100dvh' in css)
app=(ROOT/'app.js').read_text(encoding='utf-8')
for token in ['postgres_changes','itinerary_items','expenses','trip_settings','profiles','avatars','bootstrap_first_member','claim_trip_invite']:
    ok(f'Integração {token}', token in app)
config=(ROOT/'config.js').read_text(encoding='utf-8')
ok('Sem service_role no config', 'service_role' not in config.lower())
schema=(ROOT/'supabase/schema.sql').read_text(encoding='utf-8')
for token in ['enable row level security','bootstrap_first_member','claim_trip_invite','storage.buckets','supabase_realtime','is_trip_member_id']:
    ok(f'Schema {token}', token in schema)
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
