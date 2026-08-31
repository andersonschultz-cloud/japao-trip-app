# Schultz Trip — Premium v7

Aplicativo PWA colaborativo para viagens, otimizado para iPhone e GitHub Pages. A marca fica como **Schultz Trip**, enquanto o nome da viagem é um parâmetro compartilhado e editável (por exemplo: `Japão 2026`, `Europa 2027`, `Chile 2028`).

## O que mudou na v7


- **Compatibilidade iPhone/Safari reforçada**: removido overflow horizontal, grids e formulários passam a reflow em uma coluna quando necessário, modais respeitam safe-area e todos os cards ficam contidos na largura da tela.
- Campos de formulário usam 16 px no iPhone para evitar zoom automático do Safari.
- Navegação inferior respeita recortes/safe-area em retrato e paisagem.
- Gráficos e cards financeiros foram reorganizados em telas estreitas para não exigir arrastar a página lateralmente.
- **Nome da viagem personalizável** em `Ajustes → Identidade da viagem`.
- Novas abas **Hospedagens** e **Transportes**, alimentadas pela `CRONOGRAMA OFICIAL.xlsx`.
- Relação por **data + cidade**: em cada dia do roteiro aparecem atalhos para hospedagem, transportes e gastos relacionados. Os cards de hospedagem e transporte também levam de volta ao roteiro e aos custos.
- **Indicador do Supabase** no topo: verde = conectado/Realtime; vermelho = offline/não configurado; amarelo = conectando.
- Administração de participantes: o admin pode definir **e-mail + senha temporária**, criar/atualizar a conta e gerar um **link de acesso/troca de senha**.
- Botão **Lembrar senha** no login. O fluxo usa o e-mail de recuperação do Supabase e, ao voltar ao app, solicita a nova senha.
- O cache do PWA foi atualizado para `schultz-trip-v7-ios-mobile`.

## Base oficial incluída

O arquivo `data/cronograma.json` já contém a base tratada da planilha oficial, incluindo roteiro, despesas, hospedagens, transportes, links oficiais e os e-mails dos participantes usados na tela Pessoas.

> Dados sensíveis que não são necessários para autenticação (documentos, passaporte etc.) não são colocados no JSON público do GitHub Pages.

## 1. Atualizar o banco Supabase

Abra **Supabase → SQL Editor**, cole o conteúdo de:

`supabase/schema.sql`

e execute o script. Ele é incremental: cria as novas tabelas/colunas e políticas sem exigir que você recrie o projeto.

A v6 acrescenta principalmente:

- `lodgings`
- `transports`
- campos de relacionamento em `expenses`
- RLS para as duas novas tabelas
- Realtime para hospedagens e transportes

## 2. Configurar o frontend

Edite `config.js`:

```js
window.APP_CONFIG = {
  supabaseUrl: 'https://SEU-PROJETO.supabase.co',
  supabaseAnonKey: 'SUA_CHAVE_PUBLICAVEL_OU_ANON',
  appName: 'Schultz Trip',
  userAdminFunction: 'manage-travel-user'
};
```

Use apenas a **Publishable key** ou a chave `anon` legada no GitHub Pages.

**Nunca** coloque uma Secret key ou `service_role` no `config.js`, no GitHub ou em qualquer JavaScript entregue ao navegador.

## 3. Publicar a função administrativa de usuários

Criar usuários e gerar links de recuperação é uma operação administrativa. Por segurança, ela fica em uma **Supabase Edge Function**, e não no JavaScript público.

A função já está no pacote:

`supabase/functions/manage-travel-user/index.ts`

E a configuração está em:

`supabase/config.toml`

Com a Supabase CLI instalada:

```bash
supabase login
supabase link --project-ref SEU_PROJECT_REF
supabase functions deploy manage-travel-user --no-verify-jwt
```

A função valida a sessão recebida e só executa se o usuário estiver com `role = admin` em `trip_members`. A chave administrativa permanece no ambiente seguro da Edge Function.

## 4. Configurar a URL do GitHub Pages no Auth

No Supabase, vá em:

**Authentication → URL Configuration**

Configure:

- **Site URL:** a URL do seu app publicado.
- **Redirect URLs:** inclua a mesma URL do GitHub Pages.

Exemplo:

```text
https://SEU-USUARIO.github.io/SEU-REPOSITORIO/
```

Isso é necessário para que os links de convite/recuperação retornem corretamente ao aplicativo.

## 5. Sincronizar a planilha oficial

Depois de executar o novo schema e entrar como administrador:

**Ajustes → Base oficial → Sincronizar base oficial**

A sincronização atualiza a base oficial de roteiro, hospedagens, transportes e despesas. O **nome personalizado da viagem** é preservado.

## 6. Criar acesso para Fernanda, Róberson e Luciana

Entre com a conta administradora e abra **Pessoas**.

Para cada participante:

1. Toque em **Convidar** ou **Gerenciar**.
2. O nome/e-mail oficial já aparece preenchido quando disponível.
3. Informe uma senha temporária ou toque em **Gerar**.
4. Toque em **Criar + gerar link**.
5. Copie o link exibido e envie somente àquela pessoa.
6. Ao abrir o link, o participante entra no fluxo de recuperação e define sua própria senha.

Se a conta já existir, **Gerenciar → Gerar só link** cria um novo link de troca de senha sem precisar recriar o usuário.

A senha temporária **não é armazenada** no aplicativo, no JSON ou no `localStorage`.

## 7. Lembrar senha

Na tela de login existe **Lembrar senha**. O usuário informa o e-mail e o Supabase envia o link de recuperação. Quando o link retorna ao Schultz Trip, o app abre automaticamente a tela **Crie uma nova senha**.

## 8. Hospedagens, transportes e relações do roteiro

Na aba **Agenda**, cada dia possui três atalhos:

- Hospedagem
- Transportes
- Gastos

Ao tocar, o app abre a aba correspondente já filtrada pelo contexto daquele dia/cidade. Exemplo: um dia em Tokyo aponta para a hospedagem vigente, os trechos de transporte daquele dia e as despesas relacionadas à estadia/período.

As abas **Hospedagens** e **Transportes** também possuem CRUD: é possível criar, editar e excluir registros. Links de hotéis, mapas, operadoras e sites oficiais continuam clicáveis.

## 9. Reutilizar para outra viagem

Para uma viagem futura:

1. Altere o **Nome da viagem** e as datas em Ajustes.
2. Atualize/remova roteiro, hospedagens, transportes e custos conforme necessário.
3. Mantenha `Schultz Trip` como identidade do aplicativo.

A v6 ainda trabalha com **uma viagem ativa por projeto Supabase**. Para manter várias viagens históricas simultâneas no mesmo projeto, seria necessária uma evolução futura para `trips` + `trip_id` em todas as tabelas.

## 10. GitHub Pages

Publique o conteúdo desta pasta na raiz do repositório ou na branch/pasta configurada no GitHub Pages. Não publique a planilha Excel original se ela contiver informações que você não quer tornar públicas.

### Arquivos principais

- `index.html` — shell PWA/iOS
- `styles.css` — interface premium
- `app.js` — regras de negócio
- `data/cronograma.json` — base oficial tratada
- `supabase/schema.sql` — banco/RLS/Realtime
- `supabase/functions/manage-travel-user/index.ts` — administração segura de contas
- `config.js` — URL + chave pública do Supabase
- `manifest.json` / `sw.js` — PWA

## Testes

Execute:

```bash
python tests/verify.py
```

O relatório da v6 fica em `tests/TEST_REPORT_V6.md`.
