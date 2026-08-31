# Japan 2026 • Schultz Trip — Premium v5

Aplicativo mobile-first/PWA baseado na planilha **CRONOGRAMA OFICIAL.xlsx**. Esta versão contém **186 atividades** do cronograma oficial, período de **23/09/2026 a 14/10/2026**, e **11 despesas** com valor informado, somando **R$ 48.381,30**.

## Principais recursos

- Agenda colaborativa com filtros iOS por data, cidade e status.
- Dashboard interativo: atividades, pendências, viajantes e custos.
- CRUD do cronograma: criar, editar e excluir atividades.
- Preservação de endereço, link, observações, duração e status da planilha.
- Custos compartilhados e gastos pessoais separados.
- Divisão de um gasto por **viajantes específicos**, não apenas por quantidade.
- Gráfico de gasto compartilhado por categoria e por viajante.
- Gráficos de gastos pessoais por categoria e por viajante.
- Conversor de moedas **BRL / USD / JPY** com cotação online.
- Snapshot da taxa usada em despesas lançadas em USD/JPY para evitar que um gasto antigo mude quando a cotação futura mudar.
- Supabase Auth, RLS, Realtime e Storage para avatares.
- PWA otimizado para iPhone, com safe area e ícones próprios.

## 1. Configurar o Supabase

1. Crie o projeto no Supabase.
2. Abra **SQL Editor** e execute todo o arquivo `supabase/schema.sql`.
3. Em Authentication, mantenha Email/Password habilitado.
4. Copie a **Project URL** e a chave pública `anon`/`publishable`.
5. Preencha `config.js`.

```js
window.APP_CONFIG = {
  supabaseUrl: 'https://SEU-PROJETO.supabase.co',
  supabaseAnonKey: 'SUA_CHAVE_PUBLICA',
  appName: 'Japan 2026 • Schultz Trip'
};
```

Nunca publique a chave `service_role` no GitHub.

## 2. Carregar a base oficial

O arquivo `data/cronograma.json` já contém a base convertida da planilha oficial.

- Supabase novo: abra **Ajustes → Base oficial → Importar se estiver vazio**.
- Supabase com cronograma antigo: use **Substituir cronograma oficial**. A ação pede confirmação, substitui o cronograma e reimporta as despesas oficiais. Gastos pessoais existentes são preservados.

## 3. Conversão BRL / USD / JPY

O app usa a **Frankfurter API v2**, que não exige API key:

- `https://api.frankfurter.dev/v2/rate/BRL/USD`
- `https://api.frankfurter.dev/v2/rate/BRL/JPY`

Se a conexão falhar, o app usa a última cotação salva no navegador. Se ainda não houver cotação salva, utiliza as referências da planilha: **R$/¥ 0,034** e **R$/US$ 5,40**.

Ao lançar um gasto em USD ou JPY, a taxa BRL por unidade usada naquele momento é salva no registro (`rate_brl_per_unit`).

## 4. Divisão de despesas

Em um gasto **Compartilhado**, selecione exatamente os viajantes que participam. O app divide o valor igualmente somente entre os selecionados e atualiza o gráfico “Gasto por viajante”.

Em um gasto **Pessoal**, escolha a pessoa responsável. Esse valor não entra na divisão compartilhada e aparece nos gráficos pessoais.

## 5. Publicar no GitHub Pages

Suba o conteúdo desta pasta para a raiz do repositório. Em **Settings → Pages**, selecione **Deploy from a branch**, branch `main` e `/ (root)`.

O projeto não exige build ou servidor próprio.

## 6. Instalar no iPhone

Abra a URL no Safari e use **Compartilhar → Adicionar à Tela de Início**. O pacote já inclui manifest, Apple Touch Icon, safe areas e Service Worker.

## Estrutura

- `index.html` — shell da aplicação.
- `styles.css` — visual premium/mobile-first.
- `app.js` — agenda, filtros, custos, câmbio, perfis e Supabase.
- `data/cronograma.json` — base oficial convertida.
- `supabase/schema.sql` — tabelas, migrações, RLS, Realtime e Storage.
- `assets/` — logo e ícones.
- `tests/TEST_REPORT_V5.md` — validações desta versão.

## Base oficial importada

- 186 atividades com conteúdo na coluna “Atividade”.
- 11 despesas com valor final maior que zero.
- Total oficial das despesas: **R$ 48.381,30**.
- Status encontrados: **N/A**, **PENDENTE DE AGENDAMENTO**, **PENDENTE DE COMPRA** e **RESERVADO**.
- Período detectado no cronograma: **23/09/2026 a 14/10/2026**.
