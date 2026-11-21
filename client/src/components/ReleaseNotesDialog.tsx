import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'
import './release-notes.css'

const RELEASE = '2026-11-operacao'

export function ReleaseNotesDialog({ userId }: { userId?: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)
  const storageKey = userId ? `criaos:release:${RELEASE}:${userId}` : ''

  useEffect(() => {
    if (!storageKey) return
    try {
      if (!window.localStorage.getItem(storageKey)) setOpen(true)
    } catch {
      setOpen(true)
    }
  }, [storageKey])

  useEffect(() => {
    const element = dialog.current
    if (open) element?.showModal()
    else element?.close()
    return () => element?.close()
  }, [open])

  function close() {
    try { window.localStorage.setItem(storageKey, 'seen') } catch {}
    setOpen(false)
  }

  if (!open) return null
  return <dialog ref={dialog} className="release-notes-dialog" aria-labelledby="release-notes-title" onCancel={event => { event.preventDefault(); close() }}>
    <div className="release-notes-icon"><Icon name="spark" size={22} /></div>
    <p className="release-notes-eyebrow">ATUALIZAÇÃO DO CRIAOS</p>
    <h2 id="release-notes-title">Sua operação ganhou mais clareza.</h2>
    <p className="release-notes-intro">Reunimos os pontos que pedem atenção para deixar o dia a dia mais simples de acompanhar.</p>
    <div className="release-notes-list">
      <article><span><Icon name="tool" size={17} /></span><div><strong>Painel de atenção</strong><p>Veja pendências, agenda do dia, rotas ativas e OS sem responsável logo no início.</p></div></article>
      <article><span><Icon name="pin" size={17} /></span><div><strong>Rota mais estável</strong><p>A próxima versão do app Android retoma uma rota confirmada quando o sistema precisar liberar memória.</p></div></article>
      <article><span><Icon name="users" size={17} /></span><div><strong>Informação para cada perfil</strong><p>Admin e financeiro veem OS sem responsável; técnicos veem somente sua operação.</p></div></article>
    </div>
    <button type="button" className="primary-button release-notes-close" onClick={close}>Entendi, continuar <Icon name="arrow" size={16} /></button>
  </dialog>
}
