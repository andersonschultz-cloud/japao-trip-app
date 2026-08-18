# Japan 2026 • Schultz Trip

Aplicativo mobile-first/PWA criado a partir da planilha **CRONOGRAMA_JAPAO 2026.1608.xlsx**. O pacote inclui as **191 atividades** do cronograma (25/09/2026 a 14/10/2026), total estimado original de **R$ 9.193**, controle colaborativo via Supabase, avatares e painel de custos.

## O que já está pronto

- Agenda agrupada por dia, filtros por data/cidade, status, custos e edição de cada atividade.
- Sincronização em tempo real entre participantes com Supabase Realtime.
- Login por e-mail/senha, primeiro usuário como administrador e convites por e-mail.
- Perfil individual com upload de avatar para Supabase Storage.
- Custos reais em BRL/JPY, conversão pela cotação compartilhada, total/per capita e gráfico por categoria.
- Parâmetros compartilhados: nome, quantidade de viajantes, cotação e orçamento.
- PWA preparado para iPhone: `viewport-fit=cover`, safe areas, 100dvh, bottom navigation e ícones 192/512.
- Modo demonstração automático quando `config.js` ainda não contém as credenciais Supabase. Nesse modo, alterações usam apenas localStorage.

## 1. Criar o Supabase

1. Crie um projeto no Supabase.
2. Abra **SQL Editor** e execute todo o arquivo `supabase/schema.sql`.
3. Em **Authentication > Providers > Email**, mantenha Email/Password habilitado. Você decide se exige confirmação de e-mail.
4. Copie **Project URL** e **anon public key** de **Project Settings > API**.
5. Edite `config.js`:

```js
window.APP_CONFIG = {
  supabaseUrl: 'https://SEU-PROJETO.supabase.co',
  supabaseAnonKey: 'SUA_CHAVE_ANON_PUBLICA',
  appName: 'Japan 2026 • Schultz Trip'
};
```

> Use somente a chave `anon`/`publishable` no GitHub Pages. **Nunca** coloque `service_role` no repositório.

## 2. Primeiro acesso e participantes

1. Publique o app e crie a primeira conta. Se ainda não houver membros, ela é inicializada automaticamente como **admin**.
2. Vá em **Pessoas > Convidar**, informe os e-mails dos participantes.
3. Cada participante cria/entra na própria conta com o mesmo e-mail convidado. O acesso é liberado automaticamente.
4. Se a conta da pessoa já existia antes do convite, o app chama `claim_trip_invite()` ao entrar e libera o acesso.

## 3. Importar o cronograma da planilha

O arquivo `data/cronograma.json` já contém as 191 linhas úteis extraídas da planilha. Depois de configurar o Supabase:

1. Entre como participante autorizado.
2. Vá em **Ajustes**.
3. Toque em **Importar cronograma da planilha**.
4. A importação só é oferecida para tabela vazia, evitando duplicação acidental.

## 4. Publicar no GitHub Pages

Suba **o conteúdo desta pasta** para a raiz do repositório. Em **Settings > Pages**, selecione **Deploy from a branch**, branch `main` e pasta `/ (root)`. O app não precisa de build, Node ou servidor próprio.

Se o repositório estiver em `https://usuario.github.io/repositorio/`, os caminhos relativos já funcionam nesse subdiretório.

## 5. Instalar no iPhone

Abra a URL publicada no Safari, toque em **Compartilhar > Adicionar à Tela de Início**. O manifesto, ícones e safe areas já estão preparados para execução em tela cheia.

## Segurança

O banco usa RLS. Só membros autorizados leem/escrevem agenda, gastos e parâmetros. Convites e gerenciamento de membros ficam com admins. Avatares têm upload limitado à pasta do próprio usuário e 5 MB. O bucket de avatar é público apenas para facilitar a exibição das fotos; não use-o para documentos privados.

## Estrutura

- `index.html` — shell do app.
- `styles.css` — interface responsiva para iPhone.
- `app.js` — autenticação, realtime, agenda, custos, participantes e perfil.
- `config.js` — URL/key pública do Supabase.
- `data/cronograma.json` — conteúdo importável da planilha.
- `supabase/schema.sql` — tabelas, RLS, funções, Storage e Realtime.
- `manifest.json` / `sw.js` — PWA.
- `assets/` — logo e ícones.
- `tests/` — validações locais usadas antes da entrega.

## Observação sobre a planilha

A aba `Resumo` contém um `#REF!` no “Total estimado em R$”. Para o app, o valor foi reconstruído a partir da coluna **TT R$** do cronograma, totalizando **R$ 9.193** nas 191 atividades.

## Atualização premium v2
- Interface redesenhada com navegação, tipografia, transparências e safe areas inspiradas no iOS.
- Tela Custos agora mostra imediatamente os valores já existentes no cronograma/planilha, inclusive gráfico por cidade (total planejado de R$ 9.193,00 no arquivo fornecido).
- Avatar corrigido: seleção com prévia, upload em arquivo versionado no Supabase Storage, atualização do perfil em tempo real e remoção do avatar anterior quando possível.
- Se o schema antigo já foi executado, execute novamente `supabase/schema.sql`; ele adiciona `avatar_path` com `IF NOT EXISTS` sem apagar os dados existentes.

## Premium v3 — filtros e cronograma interativo

Esta versão adiciona filtros em estilo iOS para **data**, **cidade** e **status**, incluindo N/A, Pendente de Agendamento e Pendente de Compra. Os quatro cards do dashboard da Agenda agora são interativos e mostram seus respectivos detalhes. O cronograma também passou a ter CRUD completo: **criar, editar e excluir atividades**. Em modo Supabase, todas essas alterações são refletidas para os demais participantes por Realtime.

## Custos v4 — compartilhado x pessoal

A tela **Custos** separa despesas compartilhadas dos gastos pessoais. Em um gasto compartilhado, informe quantas pessoas participam da divisão; o app calcula e exibe automaticamente o valor por pessoa. Em um gasto pessoal, selecione o viajante responsável e descreva com o que gastou. O dashboard mostra gráficos distintos para despesas compartilhadas por categoria, gastos pessoais por categoria e gastos pessoais por viajante.

Se o banco já foi criado com uma versão anterior, execute novamente `supabase/schema.sql` no SQL Editor. A migração usa `ADD COLUMN IF NOT EXISTS` e preserva os lançamentos existentes, tratando-os como compartilhados por padrão.
