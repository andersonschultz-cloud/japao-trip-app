# Schultz Trip Premium v6 — Relatório de validação

Data da validação: 30/08/2026

## Resultado automatizado

**53/53 verificações aprovadas** pelo script `tests/verify.py`.

Foram validados:

- integridade da base oficial: 186 atividades, 11 despesas, 7 hospedagens e 58 trechos de transporte;
- separação entre a marca `Schultz Trip` e o nome customizável da viagem;
- participantes oficiais e seus e-mails, sem exportar CPF, passaporte, telefone ou endereço pessoal da planilha;
- relação contextual em 25/09 entre roteiro, hospedagem em Tokyo, transporte e gastos;
- hyperlinks de hospedagens e transportes;
- novas rotas `Hospedagens` e `Transportes` na navegação;
- atalhos clicáveis entre Agenda ↔ Hospedagens ↔ Transportes ↔ Custos;
- CRUD de hospedagens e transportes;
- indicador visual de conectividade com o Supabase;
- Supabase Realtime nas tabelas compartilhadas;
- criação/gerenciamento de acessos por administrador através de Edge Function;
- senha temporária informada somente no fluxo administrativo e não armazenada no frontend;
- geração de link de recuperação/troca de senha;
- botão `Lembrar senha` e tratamento do evento `PASSWORD_RECOVERY`;
- RLS e publicação Realtime das tabelas novas;
- ausência de chave administrativa real no frontend;
- PWA/cache v6;
- sintaxe do `app.js` com `node --check`;
- ausência de campos de documentos pessoais no JSON público.

## Teste de navegador

Foi feita uma tentativa de smoke test headless com viewport de iPhone no ambiente de execução. O navegador corporativo do ambiente bloqueou tanto `localhost` quanto URLs `file://`, exibindo uma política de organização antes que o app pudesse ser carregado. Portanto, **não considero esse teste visual como aprovado** e não o conto nas 53 verificações acima.

Antes de publicar em produção, recomendo o smoke test final no próprio GitHub Pages em um iPhone/Safari depois de configurar o Supabase e a Edge Function.

## Observações de segurança

A criação/atualização de usuários e a geração do link administrativo ficam na Edge Function `manage-travel-user`. A chave `service_role`/secret nunca deve ser colocada em `config.js` nem publicada no GitHub Pages.
