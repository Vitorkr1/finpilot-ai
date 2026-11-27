import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../context/AuthContext'
import { AppLayout } from '../components/AppLayout'
import { Icon } from '../components/Icon'
import { api } from '../lib/api'
import type { StockItem } from '../lib/types'

const emptyForm = { name: '', sku: '', quantity: '', minQuantity: '', unit: 'un', unitPrice: '' }
const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

export function StockPage() {
  const { user } = useAuth()
  const management = user?.role === 'admin' || user?.role === 'financeiro'
  const [pending, setPending] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [lowOnly, setLowOnly] = useState(false)
  const [items, setItems] = useState<StockItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  async function loadItems() {
    setLoading(true)
    try {
      const { data } = await api.get<StockItem[]>('/stock-items')
      setItems(data)
    } catch {
      setError('Não foi possível carregar o estoque.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadItems()
  }, [])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setError(null)
    try {
      const payload = {
        ...form,
        quantity: Number(form.quantity || 0),
        minQuantity: Number(form.minQuantity || 0),
        unitPrice: form.unitPrice === '' ? null : Number(form.unitPrice),
      }
      if (editingId) await api.patch(`/stock-items/${editingId}`, payload)
      else await api.post('/stock-items', payload)
      setForm(emptyForm); setEditingId(null)
      await loadItems()
    } catch {
      setError('Não foi possível salvar o item de estoque. Confira o preço e os demais dados.')
    } finally {
      setSubmitting(false)
    }
  }

  async function remove(id: string) {
    if (!confirm('Excluir este item?')) return
    setPending(id); setError(null)
    try { await api.delete(`/stock-items/${id}`); await loadItems() }
    catch (err: unknown) { setError((err as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Não foi possível excluir o item.') }
    finally { setPending(null) }
  }

  function edit(item: StockItem) {
    setEditingId(item._id)
    setForm({ name: item.name, sku: item.sku || '', quantity: String(item.quantity), minQuantity: String(item.minQuantity), unit: item.unit, unitPrice: item.unitPrice == null ? '' : String(item.unitPrice) })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const lowCount = items.filter((i) => i.quantity <= i.minQuantity).length
  const filtered = items.filter(
    (i) =>
      `${i.name} ${i.sku || ''}`.toLowerCase().includes(query.toLowerCase()) &&
      (!lowOnly || i.quantity <= i.minQuantity),
  )

  return (
    <AppLayout>
      <h2 className="mb-4 text-xl font-semibold text-slate-900">Estoque</h2>
      <p className="mb-4 text-sm text-slate-500">
        Recurso Pro. A baixa de materiais usados numa ordem de serviço
        decrementa a quantidade aqui automaticamente.
      </p>

      {management && <form
        onSubmit={handleSubmit}
        className="mb-8 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-3 lg:grid-cols-6"
      >
        <label className="form-field">
          <span>Nome</span>
          <input
            aria-label="Nome"
            placeholder="Nome"
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="form-field">
          <span>SKU</span>
          <input
            aria-label="SKU"
            placeholder="SKU"
            value={form.sku}
            onChange={(e) => setForm({ ...form, sku: e.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="form-field">
          <span>Quantidade</span>
          <input
            aria-label="Quantidade"
            type="number"
            min={0}
            placeholder="Quantidade"
            value={form.quantity}
            onChange={(e) => setForm({ ...form, quantity: e.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="form-field">
          <span>Qtd. mínima</span>
          <input
            aria-label="Qtd. mínima"
            type="number"
            min={0}
            placeholder="Qtd. mínima"
            value={form.minQuantity}
            onChange={(e) => setForm({ ...form, minQuantity: e.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="form-field">
          <span>Unidade</span>
          <input
            aria-label="Unidade"
            placeholder="Unidade"
            value={form.unit}
            onChange={(e) => setForm({ ...form, unit: e.target.value })}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </label>
        <label className="form-field"><span>Preço unitário (opcional)</span><input aria-label="Preço unitário" type="number" min="0" step="0.01" placeholder="R$ 0,00" value={form.unitPrice} onChange={(e) => setForm({ ...form, unitPrice: e.target.value })} /></label>
        {error && <p className="sm:col-span-3 lg:col-span-6 text-sm text-red-600">{error}</p>}
        <button
          type="submit"
          disabled={submitting}
          className="rounded-lg bg-brand-500 px-3 py-2 text-sm font-medium text-white hover:bg-brand-600 disabled:opacity-60"
        >
          {submitting ? 'Salvando...' : editingId ? 'Salvar alterações' : 'Adicionar item'}
        </button>
        {editingId && <button type="button" className="secondary-button" onClick={() => { setEditingId(null); setForm(emptyForm) }}>Cancelar edição</button>}
      </form>}
      {error && <p role="alert" className="mb-4 text-sm text-red-600">{error}</p>}

      <div className="list-toolbar">
        <label className="list-search">
          <Icon name="search" size={17} />
          <input
            aria-label="Buscar estoque"
            placeholder="Buscar produto ou SKU"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="filter-tabs">
          <button aria-pressed={!lowOnly} onClick={() => setLowOnly(false)}>
            Todos ({items.length})
          </button>
          <button aria-pressed={lowOnly} onClick={() => setLowOnly(true)}>
            Repor estoque ({lowCount})
          </button>
        </div>
      </div>
      {loading ? (
        <p className="text-sm text-slate-500">Carregando...</p>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-slate-500">
          Nenhum item encontrado. Cadastre um produto ou ajuste os filtros.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-500">
              <tr>
                <th className="px-4 py-2">Nome</th>
                <th className="px-4 py-2">SKU</th>
                <th className="px-4 py-2">Quantidade</th>
                <th className="px-4 py-2">Preço unitário</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => (
                <tr key={item._id} className="border-t border-slate-100">
                  <td className="px-4 py-2 font-medium text-slate-900">
                    {item.name}
                  </td>
                  <td className="px-4 py-2 text-slate-600">
                    {item.sku || '-'}
                  </td>
                  <td
                    className={`px-4 py-2 ${item.quantity <= item.minQuantity ? 'font-semibold text-red-600' : 'text-slate-700'}`}
                  >
                    {item.quantity} {item.unit}
                    {item.quantity <= item.minQuantity && (
                      <div>
                        <span className="overdue-badge">
                          Reposição necessária · mínimo {item.minQuantity}
                        </span>
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2">{item.unitPrice == null ? 'Não informado' : currency.format(item.unitPrice)}</td>
                  <td className="px-4 py-2 text-right">
                    {management && <button type="button" disabled={pending === item._id} onClick={() => edit(item)} className="mr-3 text-brand-600 hover:underline">Editar</button>}
                    {management && <button
                      disabled={pending === item._id}
                      onClick={() => remove(item._id)}
                      className="text-red-600 hover:underline"
                    >
                      Excluir
                    </button>}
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
