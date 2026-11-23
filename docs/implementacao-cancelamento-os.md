# Cancelamento de Ordem de Serviço com justificativa

## Comportamento

- O cancelamento exige um motivo não vazio (até 2.000 caracteres).
- A API valida o motivo, independentemente da interface.
- A O.S. mantém `status: cancelada` e registra `cancellationReason`, `cancelledAt`, `cancelledBy` e `cancelledByName`.
- A auditoria recebe um evento `cancel` com a justificativa e o horário.
- A O.S. continua disponível na listagem, nos detalhes e no histórico do cliente.
- O CSV inclui justificativa, data/hora e responsável.
- A exclusão permanente pelo endpoint DELETE foi desativada.
- Uma O.S. cancelada não pode ser reaberta por esta operação, para preservar o histórico do cancelamento.

## Banco de dados

O projeto usa MongoDB com Mongoose. Não é necessária migração manual: os novos campos fazem parte do schema e passam a ser persistidos quando uma O.S. é cancelada após a atualização. O histórico antigo continua compatível; cancelamentos anteriores sem justificativa são exibidos como registros antigos sem motivo registrado.

## Arquivos principais

- `client/src/components/DeleteServiceOrderDialog.tsx`
- `client/src/pages/ServiceOrdersPage.tsx`
- `client/src/components/ServiceOrderRecord.tsx`
- `client/src/lib/types.ts`
- `client/src/lib/serviceOrders.ts`
- `server/controllers/serviceOrderController.js`
- `server/models/ServiceOrder.js`

## Testes

Foram atualizados os testes de integração e exportação para cobrir justificativa obrigatória, persistência dos metadados e bloqueio da exclusão permanente. A execução integral depende da instalação das dependências com `npm ci`.
