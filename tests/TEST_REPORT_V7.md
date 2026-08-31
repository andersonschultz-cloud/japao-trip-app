# Schultz Trip Premium v7 — Relatório de validação mobile/iOS

## Objetivo
Eliminar rolagem horizontal involuntária e melhorar o comportamento do Schultz Trip no Safari/iPhone, mantendo o layout centralizado e com aparência de aplicativo.

## Ajustes validados

- Viewport responsivo com `width=device-width` + `viewport-fit=cover`.
- Remoção de `user-scalable=no`.
- `html`, `body` e shell bloqueiam overflow horizontal.
- Safe-area aplicada no topo, conteúdo, modais e navegação inferior.
- Formulários usam 16px no iPhone para evitar zoom automático do Safari.
- `input[type=date]`, número e horários respeitam `width: 100%` e `min-width: 0`.
- Formulários de duas colunas passam para uma coluna em telas de até 520px.
- Grids usam `minmax(0, 1fr)` para impedir que conteúdo intrínseco alargue a página.
- Cards de custos, hospedagens, transportes, pessoas e agenda quebram texto sem expandir a viewport.
- Gráficos reorganizam rótulo/valor/barra em telas estreitas.
- Conversor de moedas reflow em telas muito estreitas.
- Modais ficam contidos na viewport e respeitam safe-area inferior.
- Bottom navigation com 6 itens fica contida na largura do aparelho e respeita notch/safe-area lateral.
- Cache PWA alterado para `schultz-trip-v7-ios-mobile` para evitar CSS antigo no Safari.

## Testes automatizados

`python tests/verify.py`

Resultado: **60/60 verificações aprovadas**.

Inclui validações da base oficial, CRUD, Supabase/Realtime, Auth/Edge Function, recuperação de senha, PWA e regras específicas de responsividade mobile.

## Observação
O ambiente automatizado não disponibiliza o WebKit/Safari real. As correções foram aplicadas seguindo o comportamento do Safari móvel (safe-area, intrinsic sizing de inputs/date, zoom de campos e overflow do documento) e verificadas estaticamente no pacote.
