import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api'

interface Alerts {
  pendingOrders: { id: string; client: string; reason: string | null; notes: string; updatedAt: string }[]
  appointments: { id: string; date: string; startTime: string; technician: string; client: string | null; status: string }[]
}

const reasons: Record<string, string> = { material: 'Aguardando material', imprevisto: 'Imprevisto', retorno: 'Aguardando retorno', outro: 'Outra pendência' }

export function OperationsAlerts() {
  const [alerts, setAlerts] = useState<Alerts | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let active = true
    const load = () => api.get<Alerts>('/dashboard/alerts').then(({ data }) => { if (active) { setAlerts(data); setError(false) } }).catch(() => { if (active) setError(true) })
    void load()
    const timer = window.setInterval(() => { if (!document.hidden) void load() }, 60_000)
    return () => { active = false; window.clearInterval(timer) }
  }, [])

  if (!alerts && !error) return null
  return <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" aria-label="Avisos da operação">
    <div className="mb-4"><h3 className="text-lg font-semibold text-slate-900">Avisos da equipe</h3><p className="text-sm text-slate-500">Pendências em aberto e visitas de ontem, hoje e amanhã. Atualiza enquanto o painel está aberto.</p></div>
    {error && <p role="status" className="text-sm text-amber-700">Não foi possível atualizar os avisos agora.</p>}
    {alerts && alerts.pendingOrders.length === 0 && alerts.appointments.length === 0 && <p className="text-sm text-slate-500">Nenhuma pendência ou visita próxima.</p>}
    {alerts && <div className="grid gap-3 md:grid-cols-2">
      {alerts.pendingOrders.map(order => <Link key={order.id} to="/ordens-de-servico?status=pendencias" className="rounded-xl border border-amber-200 bg-amber-50 p-3 hover:border-amber-400"><strong className="block text-sm text-amber-900">OS {order.id.slice(-6).toUpperCase()} · {order.client}</strong><span className="mt-1 block text-xs text-amber-800">{reasons[order.reason || ''] || 'Pendência em aberto'}{order.notes ? ` · ${order.notes.slice(0, 90)}` : ''}</span></Link>)}
      {alerts.appointments.map(item => { const day = item.date.slice(0, 10); return <Link key={item.id} to={`/agenda?date=${day}`} className="rounded-xl border border-blue-200 bg-blue-50 p-3 hover:border-blue-400"><strong className="block text-sm text-blue-900">Visita {day.split('-').reverse().join('/')} às {item.startTime}</strong><span className="mt-1 block text-xs text-blue-800">{item.client ? `${item.client} · ` : ''}{item.technician}</span></Link> })}
    </div>}
  </section>
}
