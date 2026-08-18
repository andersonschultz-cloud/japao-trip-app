# Relatório de testes — Japan 2026

Data do teste: 17/08/2026.

## Validação estática

`tests/verify.py`: **38/38 verificações aprovadas**.

Cobertura: integridade dos 191 itens importados, período 25/09/2026–14/10/2026, datas ISO, total estimado R$ 9.193, arquivos PWA, safe areas para iPhone, sintaxe JavaScript (`node --check`), presença de RLS/Realtime/Storage no schema e ausência de `service_role` no config público.

## Teste funcional em navegador

Executado em Chromium headless com viewport **390 × 844 px** e device scale factor 3, simulando a dimensão de uso em iPhone. O teste utilizou o modo demonstração para isolar o front-end da dependência de rede.

Cenários aprovados:

- carregamento das 191 atividades;
- nenhuma data inválida na agenda;
- 191 ações de edição disponíveis;
- inclusão de gasto;
- edição de atividade;
- edição de perfil;
- abertura da tela de participantes;
- alteração e persistência da cotação compartilhada no modo demo;
- **0 erros JavaScript** capturados no console/pageerror.

A imagem `iphone-home.png` é o registro visual do teste da tela de Ajustes no viewport de iPhone.

## Observação

A integração real com Supabase depende das credenciais do seu projeto e da execução de `supabase/schema.sql`. Por segurança, o pacote é entregue com `config.js` usando placeholders e entra automaticamente em modo demonstração até você preencher a URL e a chave pública `anon`/`publishable`.
