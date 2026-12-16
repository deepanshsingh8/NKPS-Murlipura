"use client"

import { useEffect, useSyncExternalStore } from "react"

import { Button } from "@nkps/shared/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@nkps/shared/components/ui/dialog"
import { HoldButton } from "@nkps/shared/components/ui/hold-button"

export interface ConfirmRequest {
  title: string
  /** What will actually happen. Line breaks are kept. */
  description?: string
  /** The verb on the button: "Delete event". Defaults to "Confirm". */
  confirmLabel?: string
  /**
   * Require press-and-hold. On by default, because most callers are deleting
   * something. Turn it off for a step that can be undone.
   */
  hold?: boolean
}

type State = { request: ConfirmRequest | null; open: boolean }

const CLOSED: State = { request: null, open: false }
let state: State = CLOSED
let settle: ((ok: boolean) => void) | null = null
const listeners = new Set<() => void>()

function emit(next: State) {
  state = next
  listeners.forEach((l) => l())
}

function answer(ok: boolean) {
  const done = settle
  settle = null
  // Keep the request so the text does not vanish during the exit animation.
  emit({ ...state, open: false })
  done?.(ok)
}

/**
 * `confirm()`, as a dialog that belongs to the app.
 *
 *   if (!(await confirmAction({ title: "Delete event?", … }))) return
 *
 * Needs <ConfirmActionHost /> in the root layout. Without one it falls back
 * to the browser's own prompt, so a destructive action is never unguarded.
 */
export function confirmAction(request: ConfirmRequest): Promise<boolean> {
  if (listeners.size === 0) {
    return Promise.resolve(
      window.confirm([request.title, request.description].filter(Boolean).join("\n\n"))
    )
  }
  settle?.(false)
  return new Promise((resolve) => {
    settle = resolve
    emit({ request, open: true })
  })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function ConfirmActionHost() {
  const { request, open } = useSyncExternalStore(
    subscribe,
    () => state,
    () => CLOSED
  )

  // Often opened on top of another dialog that does not know about this one,
  // and Escape would close both.
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.preventDefault()
      e.stopImmediatePropagation()
      answer(false)
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [open])

  const label = request?.confirmLabel ?? "Confirm"
  const hold = request?.hold ?? true

  return (
    <Dialog open={open} onOpenChange={(next) => !next && answer(false)}>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{request?.title}</DialogTitle>
          {request?.description && (
            <DialogDescription className="whitespace-pre-line">
              {request.description}
            </DialogDescription>
          )}
        </DialogHeader>
        <DialogFooter className="sm:items-center">
          {hold && (
            <p className="text-center text-xs text-gray-500 sm:mr-auto sm:text-left dark:text-gray-400">
              Press and hold to confirm
            </p>
          )}
          <Button variant="outline" className="h-11 sm:h-8" onClick={() => answer(false)}>
            Cancel
          </Button>
          {hold ? (
            <HoldButton onConfirm={() => answer(true)}>{label}</HoldButton>
          ) : (
            <Button className="h-11 sm:h-8" onClick={() => answer(true)}>
              {label}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
