import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { SignatureCapture } from '../components/SignatureCapture'

interface Proposal {
  company: string
  number: string
  client: string
  items: { description: string; qty: number; unitPrice: number }[]
  total: number
  subtotal: number
  discountPercent: number
  paymentTerms?: string
  notes?: string
  expiresAt: string
}

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

export function PublicBudgetApprovalPage() {
  const { token } = useParams()
  const [proposal, setProposal] = useState<Proposal | null>(null)
  const [error, setError] = useState('')
  const [decision, setDecision] = useState('')
  const [pending, setPending] = useState(false)
  const [signing, setSigning] = useState(false)

  useEffect(() => {
    if (!token) return
    const controller = new AbortController()
    fetch(`/api/public/budgets/${token}`, { signal: controller.signal, credentials: 'omit' })
      .then(async response => {
        const body = await response.json()
        if (!response.ok) throw new Error(body.error || 'Não foi possível abrir a proposta.')
        setProposal(body)
      })
      .catch(err => { if (!controller.signal.aborted) setError(err.message || 'Não foi possível abrir a proposta.') })
    return () => controller.abort()
  }, [token])

  async function answer(value: 'aprovado' | 'recusado', signatureData?: string) {
    if (!token || pending) return false
    setPending(true); setError('')
    try {
      const response = await fetch(`/api/public/budgets/${token}/decision`, {
        method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision: value, signatureData }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Não foi possível registrar sua resposta.')
      setDecision(value)
      return true
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível registrar sua resposta.')
      return false
    } finally { setPending(false) }
  }

  async function signAndApprove(file: File) {
    const signatureData = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = reject; reader.readAsDataURL(file) })
    if (!await answer('aprovado', signatureData)) throw new Error('Não foi possível registrar a assinatura.')
  }

  return <main className="min-h-screen bg-slate-50 px-4 py-12 text-slate-900">
    <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
      <p className="text-sm font-bold tracking-wide text-blue-700">criaOS · PROPOSTA</p>
      {!proposal && !error && <p role="status" className="mt-6">Carregando orçamento...</p>}
      {proposal && <>
        <h1 className="mt-4 text-3xl font-bold">Orçamento de serviço</h1><p className="mt-1 text-xs text-slate-500">{proposal.number}</p>
        <p className="mt-2 text-slate-600">{proposal.company} preparou esta proposta para {proposal.client}.</p>
        <div className="mt-8 space-y-3">
          {proposal.items.map((item, index) => <div key={index} className="flex justify-between gap-4 border-b border-slate-100 pb-3 text-sm">
            <span>{item.description}<span className="block text-slate-500">{item.qty} × {currency.format(item.unitPrice)}</span></span>
            <strong>{currency.format(Math.round(item.qty * item.unitPrice * 100) / 100)}</strong>
          </div>)}
        </div>
        <div className="mt-6 space-y-1 border-t pt-3 text-sm"><p className="flex justify-between"><span>Subtotal</span><span>{currency.format(proposal.subtotal)}</span></p>{proposal.discountPercent > 0 && <p className="flex justify-between"><span>Desconto ({proposal.discountPercent}%)</span><span>-{currency.format(proposal.subtotal - proposal.total)}</span></p>}<p className="flex justify-between text-lg font-bold"><span>Total</span><span>{currency.format(proposal.total)}</span></p></div>
        {proposal.paymentTerms && <p className="mt-4 text-sm"><strong>Pagamento:</strong> {proposal.paymentTerms}</p>}
        {proposal.notes && <p className="mt-2 text-sm"><strong>Observações:</strong> {proposal.notes}</p>}
        <p className="mt-3 text-xs text-slate-500">Link válido até {new Date(proposal.expiresAt).toLocaleDateString('pt-BR')}.</p>
        {decision ? <p role="status" className="mt-8 rounded-xl bg-green-50 p-4 font-medium text-green-800">Resposta registrada: {decision === 'aprovado' ? 'aprovado' : 'recusado'}. A empresa poderá acompanhar sua decisão no CriaOS.</p> : <div className="mt-8 flex flex-wrap gap-3">
          <button type="button" disabled={pending} onClick={() => setSigning(true)} className="rounded-lg bg-blue-700 px-5 py-3 font-semibold text-white disabled:opacity-60">Assinar e aprovar</button>
          <button type="button" disabled={pending} onClick={() => void answer('aprovado')} className="rounded-lg border border-slate-300 px-5 py-3 font-semibold disabled:opacity-60">Aprovar sem assinatura</button>
          <button type="button" disabled={pending} onClick={() => void answer('recusado')} className="rounded-lg border border-slate-300 px-5 py-3 font-semibold disabled:opacity-60">Recusar</button>
        </div>}
      </>}
      {error && <p role="alert" className="mt-6 rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}
      <p className="mt-8 text-xs text-slate-500">Confira os itens e valores antes de responder. Em caso de dúvida, fale com a empresa responsável.</p>
      <Link to="/login" className="mt-4 inline-block text-sm text-blue-700">Acessar CriaOS</Link>
    </div>
    {signing && <SignatureCapture onClose={() => setSigning(false)} onSave={signAndApprove} />}
  </main>
}
