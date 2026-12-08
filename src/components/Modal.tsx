import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import './modals.css'

interface ModalProps {
  title: string
  mark: ReactNode
  busy: boolean
  onClose: () => void
  children: ReactNode
}

export function Modal({ title, mark, busy, onClose, children }: ModalProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const beganOnBackdrop = useRef(false)
  const titleId = useId()

  useLayoutEffect(() => {
    const element = dialog.current
    if (!element) return
    const previousFocus = document.activeElement
    const previousOverflow = document.documentElement.style.overflow
    element.showModal()
    element.querySelector<HTMLElement>('[data-initial-focus]')?.focus({ preventScroll: true })
    document.documentElement.style.overflow = 'hidden'
    return () => {
      element.close()
      document.documentElement.style.overflow = previousOverflow
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true })
      }
    }
  }, [])

  return (
    <dialog
      ref={dialog}
      className="ledger-modal"
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose() }}
      onPointerDown={(event) => { beganOnBackdrop.current = event.target === event.currentTarget }}
      onPointerUp={(event) => {
        if (!busy && beganOnBackdrop.current && event.target === event.currentTarget) onClose()
        beganOnBackdrop.current = false
      }}
    >
      <header className="lm-header">
        <span className="lm-mark">{mark}</span>
        <h2 id={titleId}>{title}</h2>
        <button className="lm-close" type="button" aria-label="关闭弹窗" onClick={onClose} disabled={busy}>
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      {children}
    </dialog>
  )
}

export function useModalAction() {
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(action: () => Promise<void> | void) {
    if (locked.current) return
    locked.current = true
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (cause) {
      setError(cause instanceof Error && /[\u3400-\u9fff]/u.test(cause.message)
        ? cause.message : '操作失败，请重试。')
    } finally {
      locked.current = false
      setBusy(false)
    }
  }
  return { busy, error, setError, run }
}
