import { useEffect, useState, type FormEvent } from 'react'
import { AppLayout } from '../components/AppLayout'
import { Icon } from '../components/Icon'
import { downloadCsv, formatDate, isOverdue, localDateISO } from '../lib/format'
import { api } from '../lib/api'
import type { FinancialEntry, FinancialEntryType } from '../lib/types'

const currency = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
})

type FormState = { type: FinancialEntryType; status: 'pendente' | 'pago'; description: string; amount: string; dueDate: string; paidDate: string; category: string; paymentMethod: string; counterparty: string; project: string; account: string; distribution: string; notes: string }
const blankForm = (): FormState => ({ type: 'receita', status: 'pendente', description: '', amount: '', dueDate: localDateISO(), paidDate: localDateISO(), category: '', paymentMethod: '', counterparty: '', project: '', account: 'Caixa geral', distribution: '', notes: '' })

export function FinancialPage() {
  const [filter, setFilter] = useState('todos')
  const [query, setQuery] = useState('')
  const [periodStart, setPeriodStart] = useState(`${localDateISO().slice(0, 7)}-01`)
  const [periodEnd, setPeriodEnd] = useState(localDateISO())
  const [pending, setPending] = useState<string | null>(null)
  const [entries, setEntries] = useState<FinancialEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState<FormState>(blankForm)
  const [receipt, setReceipt] = useState<File | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  async function loadEntries() {
    setLoading(true)
    setError(null)
    try {
      const { data } = await api.get<FinancialEntry[]>('/financial-entries')
      setEntries(data)
    } catch {
      setError('Não foi possível carregar o financeiro.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadEntries()
  }, [])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (form.type === 'despesa' && form.status === 'pago' && !receipt) { setError('Anexe o comprovante para registrar uma saída paga.'); return }
    if (receipt && (receipt.size > 500 * 1024 || !['application/pdf', 'image/jpeg', 'image/png'].includes(receipt.type))) { setError('Use um PDF, JPG ou PNG de até 500 KB.'); return }
    setSubmitting(true)
    setError(null)
    let createdId = ''
    try {
      const { data } = await api.post<FinancialEntry>('/financial-entries', { type: form.type, description: form.description, amount: Number(form.amount), dueDate: form.dueDate, category: form.category, paymentMethod: form.paymentMethod, counterparty: form.counterparty, project: form.project, account: form.account, distribution: form.distribution, notes: form.notes })
      createdId = data._id
      if (receipt) { const body = new FormData(); body.append('receipt', receipt); await api.post(`/financial-entries/${createdId}/receipt`, body) }
      if (form.status === 'pago') await api.patch(`/financial-entries/${createdId}/mark-paid`, { paidDate: form.paidDate })
      setForm(blankForm()); setReceipt(null); setFormOpen(false)
      await loadEntries()
    } catch (err) {
      const message = (err as { response?: { data?: { error?: string } } })?.response?.data?.error
      setError(createdId ? `Lançamento criado, mas não foi possível concluir o comprovante ou a baixa. Confira o registro na lista. ${message || ''}` : message || 'Não foi possível criar o lançamento.')
      if (createdId) { setFormOpen(false); await loadEntries() }
    } finally {
      setSubmitting(false)
    }
  }

  async function markPaid(entry: FinancialEntry) {
    if (entry.type === 'despesa' && !entry.receiptName) { setError('Anexe um comprovante antes de registrar esta saída como paga.'); return }
    setPending(entry._id)
    setError(null)
    try {
      await api.patch(`/financial-entries/${entry._id}/mark-paid`, { paidDate: localDateISO() })
      await loadEntries()
    } catch {
      setError('Não foi possível registrar o pagamento. Tente novamente.')
    } finally {
      setPending(null)
    }
  }

  async function attachReceipt(entry: FinancialEntry, file: File) {
    if (file.size > 500 * 1024) { setError('O comprovante deve ter até 500 KB.'); return }
    setPending(entry._id); setError(null)
    try { const body = new FormData(); body.append('receipt', file); await api.post(`/financial-entries/${entry._id}/receipt`, body); await loadEntries() }
    catch { setError('Não foi possível anexar o comprovante.') }
    finally { setPending(null) }
  }

  async function downloadReceipt(entry: FinancialEntry) {
    setPending(entry._id); setError(null)
    try { const { data } = await api.get<Blob>(`/financial-entries/${entry._id}/receipt`, { responseType: 'blob' }); const url = URL.createObjectURL(data); const link = document.createElement('a'); link.href = url; link.download = entry.receiptName || 'comprovante'; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 60_000) }
    catch { setError('Não foi possível baixar o comprovante.') }
    finally { setPending(null) }
  }

  async function remove(id: string) {
    if (!confirm('Excluir este lançamento?')) return
    setPending(id)
    setError(null)
    try {
      await api.delete(`/financial-entries/${id}`)
      await loadEntries()
    } catch {
      setError('Não foi possível excluir o lançamento. Tente novamente.')
    } finally {
      setPending(null)
    }
  }

  const receitas = entries
    .filter((e) => e.type === 'receita' && e.paidDate)
    .reduce((s, e) => s + e.amount, 0)
  const despesas = entries
    .filter((e) => e.type === 'despesa' && e.paidDate)
    .reduce((s, e) => s + e.amount, 0)
  const aReceber = entries.filter(e => e.type === 'receita' && !e.paidDate).reduce((s, e) => s + e.amount, 0)
  const aPagar = entries.filter(e => e.type === 'despesa' && !e.paidDate).reduce((s, e) => s + e.amount, 0)
  const inPeriod = entries.filter(e => { const day = (e.paidDate || e.dueDate).slice(0, 10); return (!periodStart || day >= periodStart) && (!periodEnd || day <= periodEnd) })
  const periodIn = inPeriod.filter(e => e.type === 'receita' && e.paidDate).reduce((s, e) => s + e.amount, 0)
  const periodOut = inPeriod.filter(e => e.type === 'despesa' && e.paidDate).reduce((s, e) => s + e.amount, 0)

  const filtered = inPeriod.filter(
    (e) =>
      e.description.toLowerCase().includes(query.toLowerCase()) &&
      (filter === 'todos' ||
        (filter === 'entradas' && e.type === 'receita') ||
        (filter === 'saidas' && e.type === 'despesa') ||
        (filter === 'a_receber' && e.type === 'receita' && !e.paidDate) ||
        (filter === 'a_pagar' && e.type === 'despesa' && !e.paidDate) ||
        (filter === 'pendentes' && !e.paidDate) ||
        (filter === 'pagos' && !!e.paidDate) ||
        (filter === 'vencidos' && !e.paidDate && isOverdue(e.dueDate))),
  )
  function exportEntries() {
    const totalFor = (type: FinancialEntryType, paid: boolean) => filtered.filter(entry => entry.type === type && Boolean(entry.paidDate) === paid).reduce((sum, entry) => sum + entry.amount, 0).toFixed(2).replace('.', ',')
    downloadCsv(`criaos-financeiro-${localDateISO()}.csv`, [
      ['Relatório financeiro CriaOS'], ['Período', periodStart || 'Todos', 'até', periodEnd || 'Todos'], [],
      ['Tipo', 'Descrição', 'Categoria', 'Cliente/fornecedor', 'Projeto', 'Conta/centro de custo', 'Distribuição', 'Pagamento', 'Valor (R$)', 'Vencimento', 'Data da baixa', 'Situação', 'Comprovante', 'Observações'],
      ...filtered.map((e) => [
        e.type,
        e.description,
        e.category || '', e.counterparty || '', e.project || '', e.account || '', e.distribution || '', e.paymentMethod || '',
        e.amount.toFixed(2).replace('.', ','),
        formatDate(e.dueDate),
        e.paidDate ? formatDate(e.paidDate) : '',
        e.paidDate ? 'Pago' : isOverdue(e.dueDate) ? 'Vencido' : 'Pendente', e.receiptName || '', e.notes || '',
      ]),
      [], ['Total recebido no filtro', totalFor('receita', true)], ['Total pago no filtro', totalFor('despesa', true)], ['Total a receber no filtro', totalFor('receita', false)], ['Total a pagar no filtro', totalFor('despesa', false)],
    ])
  }

  return (
    <AppLayout>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-semibold text-slate-900">Financeiro</h2><p className="page-description">Entradas, saídas e contas previstas da empresa.</p></div><button type="button" className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white" onClick={() => { setForm(blankForm()); setReceipt(null); setFormOpen(true) }}>+ Novo lançamento</button></div>
      <div className="finance-period mb-4 flex flex-wrap items-end gap-2"><label className="form-field"><span>De</span><input type="date" value={periodStart} onChange={e => setPeriodStart(e.target.value)} /></label><label className="form-field"><span>Até</span><input type="date" value={periodEnd} onChange={e => setPeriodEnd(e.target.value)} /></label><button className="secondary-button" onClick={() => { setPeriodStart(localDateISO()); setPeriodEnd(localDateISO()) }}>Hoje</button><button className="secondary-button" onClick={() => { const day = new Date(); day.setDate(day.getDate() - 29); setPeriodStart(localDateISO(day)); setPeriodEnd(localDateISO()) }}>30 dias</button><button className="secondary-button" onClick={() => { setPeriodStart(''); setPeriodEnd('') }}>Todos os períodos</button></div>
      <div className="mb-5 grid gap-3 sm:grid-cols-3"><div className="rounded-xl border border-slate-200 bg-slate-900 p-4 text-white"><p className="text-xs">Saldo do período</p><strong className="text-xl">{currency.format(periodIn - periodOut)}</strong></div><div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Entrou no período</p><strong className="text-xl text-green-700">{currency.format(periodIn)}</strong></div><div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Saiu no período</p><strong className="text-xl text-red-700">{currency.format(periodOut)}</strong></div></div>
      <h3 className="mb-2 text-sm font-semibold text-slate-800">Posição atual · todos os períodos</h3>
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{[['Saldo realizado', receitas - despesas], ['A receber', aReceber], ['A pagar', aPagar], ['Saldo previsto', receitas + aReceber - despesas - aPagar]].map(([label, value]) => <div key={label} className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">{label}</p><strong className="text-lg">{currency.format(Number(value))}</strong></div>)}</div>
      {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {formOpen && <div role="presentation" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3"><div role="dialog" aria-modal="true" aria-label="Novo lançamento" className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white p-5"><div className="mb-4 flex justify-between"><h3 className="text-lg font-semibold">Novo lançamento</h3><button type="button" onClick={() => setFormOpen(false)} aria-label="Fechar">✕</button></div><form onSubmit={handleSubmit} className="finance-entry-form grid gap-3 sm:grid-cols-2">
        <label className="form-field"><span>Movimento</span><select value={form.type} onChange={e => setForm({ ...form, type: e.target.value as FinancialEntryType })}><option value="receita">Entrada</option><option value="despesa">Saída</option></select></label>
        <label className="form-field"><span>Situação</span><select value={form.status} onChange={e => setForm({ ...form, status: e.target.value as FormState['status'] })}><option value="pendente">Pendente</option><option value="pago">{form.type === 'receita' ? 'Recebido' : 'Pago'}</option></select></label>
        <label className="form-field"><span>Valor (R$)</span><input type="number" min="0.01" step="0.01" required value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} /></label>
        <label className="form-field"><span>Vencimento</span><input type="date" required value={form.dueDate} onChange={e => setForm({ ...form, dueDate: e.target.value })} /></label>
        {form.status === 'pago' && <label className="form-field"><span>Data da baixa</span><input type="date" required max={localDateISO()} value={form.paidDate} onChange={e => setForm({ ...form, paidDate: e.target.value })} /></label>}
        <label className="form-field sm:col-span-2"><span>Descrição</span><input required maxLength={200} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></label>
        {([['Categoria', 'category'], ['Forma de pagamento', 'paymentMethod'], ['Cliente ou fornecedor', 'counterparty'], ['Projeto', 'project'], ['Conta ou centro de custo', 'account'], ['Distribuição', 'distribution']] as const).map(([label, key]) => <label key={key} className="form-field"><span>{label}</span><input maxLength={200} value={form[key]} onChange={e => setForm({ ...form, [key]: e.target.value })} /></label>)}
        <label className="form-field sm:col-span-2"><span>Comprovante · PDF, JPG ou PNG até 500 KB{form.type === 'despesa' && form.status === 'pago' ? ' (obrigatório)' : ''}</span><input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" required={form.type === 'despesa' && form.status === 'pago'} onChange={e => setReceipt(e.target.files?.[0] || null)} /></label>
        <label className="form-field sm:col-span-2"><span>Observações</span><textarea maxLength={1000} rows={3} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></label>
        <div className="sm:col-span-2 flex justify-end gap-2"><button type="button" className="secondary-button" onClick={() => setFormOpen(false)}>Cancelar</button><button type="submit" disabled={submitting} className="rounded-lg bg-brand-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">{submitting ? 'Salvando...' : 'Salvar lançamento'}</button></div>
      </form></div></div>}

      <div className="list-toolbar">
        <div className="filter-tabs" aria-label="Filtrar lançamentos">
          {[
            ['todos', 'Todos'],
            ['entradas', 'Entradas'],
            ['saidas', 'Saídas'],
            ['a_receber', 'A receber'],
            ['a_pagar', 'A pagar'],
            ['pendentes', 'Pendentes'],
            ['pagos', 'Pagos'],
            ['vencidos', 'Vencidos'],
          ].map(([value, label]) => (
            <button
              key={value}
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          className="secondary-button"
          onClick={exportEntries}
          disabled={loading || filtered.length === 0}
        >
          <Icon name="download" size={16} />
          Exportar para Excel (CSV)
        </button>
      </div>
      <div className="list-toolbar">
        <label className="list-search">
          <Icon name="search" size={17} />
          <input
            aria-label="Buscar lançamentos"
            placeholder="Buscar descrição..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <span className="result-count" role="status">
          {filtered.length} lançamentos
        </span>
      </div>
      {loading ? (
        <p className="text-sm text-slate-500">Carregando...</p>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-slate-500">
          Nenhum lançamento encontrado neste período.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-2">Tipo</th>
                <th className="px-4 py-2">Descrição</th>
                <th className="px-4 py-2">Valor</th>
                <th className="px-4 py-2">Vencimento</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2">Comprovante</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((entry) => (
                <tr key={entry._id} className="border-t border-slate-100">
                  <td className="px-4 py-2 capitalize text-slate-700">
                    {entry.type}
                  </td>
                  <td className="px-4 py-2 text-slate-900">
                    <strong>{entry.description}</strong><p className="text-xs text-slate-500">{[entry.category, entry.counterparty, entry.project, entry.paymentMethod].filter(Boolean).join(' · ')}</p>{entry.notes && <p className="text-xs text-slate-500">{entry.notes}</p>}
                  </td>
                  <td className="px-4 py-2 text-slate-700">
                    {currency.format(entry.amount)}
                  </td>
                  <td className="px-4 py-2 text-slate-600">
                    {formatDate(entry.dueDate)}
                    {!entry.paidDate && isOverdue(entry.dueDate) && (
                      <div>
                        <span className="overdue-badge">Vencido</span>
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2">
                    {entry.paidDate ? (
                      <span className="text-xs font-medium text-green-700">
                        Pago · {formatDate(entry.paidDate)}
                      </span>
                    ) : (
                      <button
                        disabled={pending === entry._id}
                        onClick={() => markPaid(entry)}
                        className="text-xs font-medium text-brand-600 hover:underline"
                      >
                        Marcar como pago
                      </button>
                    )}
                  </td>
                  <td className="px-4 py-2"><div className="flex gap-2">{entry.receiptName && <button disabled={pending === entry._id} onClick={() => void downloadReceipt(entry)} className="text-brand-600 hover:underline">Baixar</button>}{(!entry.receiptName || !entry.paidDate) && <label className="cursor-pointer text-brand-600 hover:underline">{entry.receiptName ? 'Trocar' : 'Anexar'}<input type="file" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" className="sr-only" onChange={e => { const file = e.target.files?.[0]; if (file) void attachReceipt(entry, file) }} /></label>}</div></td>
                  <td className="px-4 py-2 text-right">
                    <button
                      disabled={pending === entry._id}
                      onClick={() => remove(entry._id)}
                      className="text-red-600 hover:underline"
                    >
                      Excluir
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AppLayout>
  )
}
