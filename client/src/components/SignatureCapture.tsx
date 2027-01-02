import { useEffect, useRef, useState, type PointerEvent } from 'react'

export function SignatureCapture({ onClose, onSave }: { onClose: () => void; onSave: (file: File) => Promise<void> }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const drawing = useRef(false)
  const [hasInk, setHasInk] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function clear() {
    const context = canvas.current?.getContext('2d')
    if (!context || !canvas.current) return
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.current.width, canvas.current.height)
    context.strokeStyle = '#172554'
    context.lineWidth = 3
    context.lineCap = 'round'
    context.lineJoin = 'round'
    setHasInk(false)
  }

  useEffect(() => { clear() }, [])

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const element = canvas.current!
    const rect = element.getBoundingClientRect()
    return { x: (event.clientX - rect.left) * element.width / rect.width, y: (event.clientY - rect.top) * element.height / rect.height }
  }

  function start(event: PointerEvent<HTMLCanvasElement>) {
    if (busy) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drawing.current = true
    const pos = point(event)
    const context = canvas.current?.getContext('2d')
    context?.beginPath(); context?.moveTo(pos.x, pos.y)
    setHasInk(true)
  }

  function move(event: PointerEvent<HTMLCanvasElement>) {
    if (!drawing.current) return
    const pos = point(event)
    const context = canvas.current?.getContext('2d')
    context?.lineTo(pos.x, pos.y); context?.stroke()
  }

  async function save() {
    if (!canvas.current || !hasInk) return
    setBusy(true); setError('')
    try {
      const blob = await new Promise<Blob>((resolve, reject) => canvas.current!.toBlob(result => result ? resolve(result) : reject(new Error('Não foi possível gerar a assinatura.')), 'image/png'))
      await onSave(new File([blob], 'assinatura.png', { type: 'image/png' }))
      onClose()
    } catch { setError('Não foi possível salvar a assinatura. Tente novamente.') }
    finally { setBusy(false) }
  }

  return <div role="presentation" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4"><div role="dialog" aria-modal="true" aria-label="Assinatura do cliente" className="w-full max-w-2xl rounded-xl bg-white p-5 shadow-xl">
    <h3 className="text-lg font-semibold">Assinatura do cliente</h3>
    <p className="mt-1 text-sm text-slate-600">Peça ao cliente para assinar no quadro abaixo.</p>
    <canvas ref={canvas} width={600} height={220} onPointerDown={start} onPointerMove={move} onPointerUp={() => { drawing.current = false }} onPointerCancel={() => { drawing.current = false }} className="mt-4 w-full rounded-lg border border-slate-300 bg-white" style={{ touchAction: 'none' }} />
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    <div className="mt-4 flex flex-wrap justify-end gap-2"><button type="button" disabled={busy} onClick={clear} className="secondary-button">Limpar</button><button type="button" disabled={busy} onClick={onClose} className="secondary-button">Cancelar</button><button type="button" disabled={busy || !hasInk} onClick={() => void save()} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Salvando...' : 'Salvar assinatura'}</button></div>
  </div></div>
}
