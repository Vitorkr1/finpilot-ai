import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { unzipSync, strFromU8 } from 'fflate'

const require = createRequire(import.meta.url)
const source = readFileSync(new URL('../src/lib/financialXlsx.ts', import.meta.url), 'utf8')
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
const compiled = { exports: {} }
new Function('module', 'exports', 'require', javascript)(compiled, compiled.exports, name => name === './format' ? { localDateISO: () => '2027-01-02' } : require(name))
const { createFinancialXlsx } = compiled.exports

test('planilha financeira contém valores numéricos, datas, totais e texto seguro', async () => {
  const entries = [
    { type: 'receita', description: '=SOMA(1;2)', amount: 120.5, dueDate: '2027-01-02T12:00:00.000Z', paidDate: '2027-01-02T12:00:00.000Z', notes: 'João & Maria' },
    { type: 'despesa', description: 'Compra de peças', amount: 30, dueDate: '2027-01-03T12:00:00.000Z', paidDate: null, receiptName: 'nota.pdf' },
  ]
  const bytes = createFinancialXlsx(entries, '2027-01-01', '2027-01-31')
  assert.equal(Buffer.from(bytes).subarray(0, 2).toString(), 'PK')
  const files = unzipSync(bytes)
  const sheet = strFromU8(files['xl/worksheets/sheet1.xml'])
  const styles = strFromU8(files['xl/styles.xml'])
  assert.match(sheet, /<c r="I9" s="8"><v>120\.5<\/v><\/c>/)
  assert.match(sheet, /<c r="I10" s="8"><v>30<\/v><\/c>/)
  assert.match(sheet, /<c r="J9" s="9"><v>46389<\/v><\/c>/)
  assert.match(sheet, /<f>SUMIFS\(/)
  assert.match(sheet, /<t xml:space="preserve">=SOMA\(1;2\)<\/t>/)
  assert.match(sheet, /João &amp; Maria/)
  assert.match(sheet, /<autoFilter ref="A8:N10"\/>/)
  assert.match(sheet, /state="frozen"/)
  assert.match(styles, /numFmtId="164"/)
  const [{ data }] = await require('read-excel-file/node')(Buffer.from(bytes))
  assert.equal(data[8][8], 120.5)
  assert.equal(data[9][8], 30)
  assert.equal(data[8][1], '=SOMA(1;2)')
})
