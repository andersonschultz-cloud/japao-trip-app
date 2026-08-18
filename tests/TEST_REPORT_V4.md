# Relatório de validação — Premium v4

## Escopo
Atualização da área de custos para separar despesas compartilhadas e gastos pessoais.

## Validado
- 191 atividades do cronograma preservadas.
- Total planejado preservado: R$ 9.193,00.
- Planejado por pessoa usa os campos `cost_brl_per_person` já importados da planilha.
- Novo campo visual **Gasto por pessoa** para despesas compartilhadas.
- Lançamento pode ser **Compartilhado** ou **Pessoal**.
- Despesa compartilhada permite definir a quantidade de pessoas na divisão e mostra prévia do valor por pessoa.
- Despesa pessoal permite selecionar o viajante e registrar descrição, categoria, data, moeda, valor e observação.
- Gráfico de despesas compartilhadas por categoria.
- Gráfico de gastos pessoais por categoria.
- Gráfico de gastos pessoais por viajante.
- Lançamentos antigos continuam compatíveis e são tratados como compartilhados por padrão.
- Migração SQL idempotente com `ADD COLUMN IF NOT EXISTS`.
- RLS e Realtime existentes continuam aplicados à tabela `expenses`.
- Sintaxe JavaScript validada com `node --check`.
- Cache do PWA atualizado para a versão v4.

## Resultado
A atualização está pronta para GitHub Pages. Para projetos Supabase já existentes, executar novamente `supabase/schema.sql` antes de usar os novos campos.
