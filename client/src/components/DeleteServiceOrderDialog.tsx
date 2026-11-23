import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api } from '../lib/api'
import type { ServiceOrder } from '../lib/types'
import './service-orders.css'

interface Props {
  order: ServiceOrder
  clientName: string
  onClose: () => void
  onCancelled: (order: ServiceOrder) => void
}

export function DeleteServiceOrderDialog({ order, clientName, onClose, onCancelled }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const inFlight = useRef(false)
  const [reason, setReason] = useState('')
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
    return () => { if (element?.open) element.close() }
  }, [])

  async function cancelOrder(event: FormEvent) {
    event.preventDefault()
    const cancellationReason = reason.trim()
    if (!cancellationReason) { setError('Informe o motivo do cancelamento.'); return }
    if (inFlight.current) return
    inFlight.current = true
    setWorking(true)
    setError('')
    try {
      const { data } = await api.patch<ServiceOrder>(`/service-orders/${order._id}`, { status: 'cancelada', cancellationReason })
      onCancelled(data)
    } catch (err: unknown) {
      setError((err as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Não foi possível cancelar a OS. Tente novamente.')
    } finally { setWorking(false); inFlight.current = false }
  }

  function close() {
    if (inFlight.current) return
    dialog.current?.close()
    onClose()
  }

  return <dialog ref={dialog} className="os-delete-dialog" aria-labelledby="os-delete-title" aria-describedby="os-delete-description" onCancel={event => { event.preventDefault(); close() }}>
    <h2 id="os-delete-title">Cancelar ordem de serviço</h2>
    <p id="os-delete-description" className="os-delete-person">{clientName} · OS {order._id.slice(-6).toUpperCase()}</p>
    <form onSubmit={cancelOrder}>
      <p className="os-delete-copy">A O.S. não será apagada. Ela continuará disponível no histórico, com os vínculos e informações preservados.</p>
      <label className="form-field">
        <span>Motivo do cancelamento *</span>
        <textarea autoFocus required rows={4} maxLength={2000} value={reason} disabled={working} onChange={event => setReason(event.target.value)} placeholder="Descreva por que esta ordem de serviço está sendo cancelada…" />
        <small>{reason.trim().length}/2000 caracteres. Este motivo ficará registrado no histórico da O.S.</small>
      </label>
      {error && <p className="os-error" role="alert">{error}</p>}
      <div className="os-delete-actions">
        <button type="button" className="secondary-button" disabled={working} onClick={close}>Voltar</button>
        <button type="submit" className="os-danger-button" disabled={!reason.trim() || working}>{working ? 'Cancelando…' : 'Confirmar cancelamento'}</button>
      </div>
    </form>
  </dialog>
}
