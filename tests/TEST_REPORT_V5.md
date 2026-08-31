# Japan 2026 — Premium v5 / Base Oficial + Câmbio

## Fonte
- `CRONOGRAMA OFICIAL.xlsx`
- Cronograma importado: 186 atividades com conteúdo na coluna Atividade.
- Período detectado: 23/09/2026 a 14/10/2026.
- Despesas importadas: 11 registros com valor > 0.
- Total das despesas oficiais: R$ 48.381,30.

## Alterações v5
- Conversor BRL / USD / JPY usando Frankfurter API v2, sem API key.
- Fallback para última cotação salva e, depois, referências da planilha (R$/¥ 0,034 e R$/US$ 5,40).
- Snapshot da cotação usado ao salvar despesas em USD ou JPY (`rate_brl_per_unit`).
- Divisão de despesas compartilhadas por pessoas específicas, não apenas pela quantidade.
- Gastos pessoais continuam vinculáveis a uma pessoa específica.
- Dados oficiais da aba DESPESAS migrados para a base inicial.
- Campo de link do cronograma preservado.
- Admin pode sincronizar/substituir o cronograma pela base oficial em Ajustes.

## Verificações
- `node --check app.js`: aprovado.
- JSON da base oficial: válido.
- 186 atividades: conferidas.
- 11 despesas oficiais: conferidas.
- Soma oficial: R$ 48.381,30.
- Status suportados: N/A, PENDENTE DE AGENDAMENTO, PENDENTE DE COMPRA, RESERVADO.
- Schema contém USD, JPY e BRL, seleção de participantes e cotação por lançamento.
- Service Worker atualizado para cache v5.
