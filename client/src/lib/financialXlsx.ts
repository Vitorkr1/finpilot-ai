import { strToU8, zipSync } from 'fflate'
import type { FinancialEntry } from './types'
import { localDateISO } from './format'

const escapeXml = (value: unknown) => String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;').slice(0, 32767)
const textCell = (ref: string, value: unknown, style = 7) => `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`
const numberCell = (ref: string, value: number, style = 8, formula?: string) => `<c r="${ref}" s="${style}">${formula ? `<f>${escapeXml(formula)}</f>` : ''}<v>${Number.isFinite(value) ? value : 0}</v></c>`
const daySerial = (value?: string | null) => {
  if (!value) return null
  const [year, month, day] = value.slice(0, 10).split('-').map(Number)
  return year && month && day ? Date.UTC(year, month - 1, day) / 86400000 + 25569 : null
}
const isoDay = (value?: string | null) => value ? value.slice(0, 10) : ''
const column = (index: number) => String.fromCharCode(65 + index)

const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="2"><numFmt numFmtId="164" formatCode="&quot;R$&quot; #,##0.00;[Red]-&quot;R$&quot; #,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts>
<fonts count="6"><font><sz val="11"/><name val="Aptos"/></font><font><b/><sz val="16"/><color rgb="FFFFFFFF"/><name val="Aptos"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Aptos"/></font><font><b/><sz val="10"/><color rgb="FF334155"/><name val="Aptos"/></font><font><b/><sz val="14"/><color rgb="FF15803D"/><name val="Aptos"/></font><font><b/><sz val="14"/><color rgb="FFB91C1C"/><name val="Aptos"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF172554"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="hair"><color rgb="FFCBD5E1"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="10"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="0" fillId="3" borderId="0" applyFill="1"/><xf numFmtId="0" fontId="3" fillId="0" borderId="0" applyFont="1"/><xf numFmtId="164" fontId="4" fillId="0" borderId="0" applyFont="1" applyNumberFormat="1"/><xf numFmtId="164" fontId="5" fillId="0" borderId="0" applyFont="1" applyNumberFormat="1"/><xf numFmtId="0" fontId="2" fillId="2" borderId="1" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" applyBorder="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="164" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="1" applyNumberFormat="1" applyBorder="1"/></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`

function sheetXml(entries: FinancialEntry[], periodStart: string, periodEnd: string) {
  const rows: string[] = []
  rows.push(`<row r="1" ht="33" customHeight="1">${textCell('A1', 'Relatório financeiro · CriaOS', 1)}</row>`)
  rows.push(`<row r="2" ht="25" customHeight="1">${textCell('A2', `Período: ${periodStart || 'todos'} até ${periodEnd || 'todos'} · ${entries.length} lançamento(s)`, 2)}</row>`)
  const sums = {
    received: entries.filter(e => e.type === 'receita' && e.paidDate).reduce((sum, e) => sum + e.amount, 0),
    paid: entries.filter(e => e.type === 'despesa' && e.paidDate).reduce((sum, e) => sum + e.amount, 0),
    toReceive: entries.filter(e => e.type === 'receita' && !e.paidDate).reduce((sum, e) => sum + e.amount, 0),
    toPay: entries.filter(e => e.type === 'despesa' && !e.paidDate).reduce((sum, e) => sum + e.amount, 0),
  }
  const last = Math.max(9, 8 + entries.length)
  rows.push(`<row r="4" ht="22" customHeight="1">${textCell('A4', 'Recebido', 3)}${textCell('D4', 'Pago', 3)}${textCell('G4', 'A receber', 3)}${textCell('J4', 'A pagar', 3)}</row>`)
  rows.push(`<row r="5" ht="28" customHeight="1">${numberCell('A5', sums.received, 4, `SUMIFS(I9:I${last},A9:A${last},"Receita",L9:L${last},"Pago")`)}${numberCell('D5', sums.paid, 5, `SUMIFS(I9:I${last},A9:A${last},"Despesa",L9:L${last},"Pago")`)}${numberCell('G5', sums.toReceive, 4, `SUMIFS(I9:I${last},A9:A${last},"Receita",L9:L${last},"<>Pago")`)}${numberCell('J5', sums.toPay, 5, `SUMIFS(I9:I${last},A9:A${last},"Despesa",L9:L${last},"<>Pago")`)}</row>`)
  const headers = ['Tipo', 'Descrição', 'Categoria', 'Cliente / fornecedor', 'Projeto', 'Conta / centro de custo', 'Distribuição', 'Pagamento', 'Valor (R$)', 'Vencimento', 'Data da baixa', 'Situação', 'Comprovante', 'Observações']
  rows.push(`<row r="8" ht="32" customHeight="1">${headers.map((header, index) => textCell(`${column(index)}8`, header, 6)).join('')}</row>`)
  entries.forEach((entry, index) => {
    const row = index + 9
    const status = entry.paidDate ? 'Pago' : isoDay(entry.dueDate) < localDateISO() ? 'Vencido' : 'Pendente'
    const values = [entry.type === 'receita' ? 'Receita' : 'Despesa', entry.description, entry.category, entry.counterparty, entry.project, entry.account, entry.distribution, entry.paymentMethod]
    const cells = values.map((value, col) => textCell(`${column(col)}${row}`, value)).join('')
    const due = daySerial(entry.dueDate)
    const paid = daySerial(entry.paidDate)
    rows.push(`<row r="${row}" ht="29" customHeight="1">${cells}${numberCell(`I${row}`, entry.amount)}${due === null ? '' : numberCell(`J${row}`, due, 9)}${paid === null ? '' : numberCell(`K${row}`, paid, 9)}${textCell(`L${row}`, status)}${textCell(`M${row}`, entry.receiptName)}${textCell(`N${row}`, entry.notes)}</row>`)
  })
  const widths = [13, 34, 20, 27, 20, 27, 20, 20, 16, 17, 17, 15, 28, 40]
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:N${last}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="8" topLeftCell="A9" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A9" sqref="A9"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="18"/><cols>${widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('')}</cols><sheetData>${rows.join('')}</sheetData><mergeCells count="2"><mergeCell ref="A1:N1"/><mergeCell ref="A2:N2"/></mergeCells><autoFilter ref="A8:N${last}"/></worksheet>`
}

export function createFinancialXlsx(entries: FinancialEntry[], periodStart: string, periodEnd: string): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    'xl/workbook.xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Financeiro" sheetId="1" r:id="rId1"/></sheets><calcPr fullCalcOnLoad="1"/></workbook>'),
    'xl/_rels/workbook.xml.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'),
    'xl/styles.xml': strToU8(styles),
    'xl/worksheets/sheet1.xml': strToU8(sheetXml(entries, periodStart, periodEnd)),
  }
  return zipSync(files, { level: 6 })
}

export function downloadFinancialXlsx(entries: FinancialEntry[], periodStart: string, periodEnd: string, filename: string) {
  const bytes = createFinancialXlsx(entries, periodStart, periodEnd)
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const link = document.createElement('a')
  link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
