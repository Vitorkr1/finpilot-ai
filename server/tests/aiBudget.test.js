const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseBudgetItems } = require('../services/ai');

test('rascunho de orçamento aceita resposta estruturada e formato anterior', () => {
  const items = [{ description: 'Instalação', qty: 2, unitPrice: 125.5 }];
  assert.deepEqual(parseBudgetItems(JSON.stringify({ items })), items);
  assert.deepEqual(parseBudgetItems(JSON.stringify(items)), items);
});

test('rascunho inválido retorna erro controlado', () => {
  assert.throws(() => parseBudgetItems('{"items":[{"description":"Instalação","qty":2,"unitPrice":"125"}]}'), { status: 502 });
  assert.throws(() => parseBudgetItems('sem JSON'), { status: 502 });
});
