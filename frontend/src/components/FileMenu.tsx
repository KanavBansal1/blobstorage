import clsx from 'clsx'
import { MoreVertical } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { LucideIcon } from 'lucide-react'

export type MenuAction = {
  label: string
  icon: LucideIcon
  onSelect: () => void
  danger?: boolean
}

export function FileMenu({ actions, className }: { actions: MenuAction[]; className?: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} className={clsx('relative', className)} onClick={(e) => e.stopPropagation()}>
      <button
        onClick={() => setOpen((o) => !o)}
        className={clsx(
          'rounded-md p-1.5 text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900',
          open && 'bg-zinc-100 text-zinc-900',
        )}
        aria-label="More actions"
      >
        <MoreVertical className="size-4" />
      </button>
      {open && (
        <div className="animate-pop absolute top-full right-0 z-30 mt-1 w-48 rounded-xl bg-white p-1 shadow-lg ring-1 ring-zinc-900/10">
          {actions.map(({ label, icon: Icon, onSelect, danger }) => (
            <button
              key={label}
              onClick={() => {
                setOpen(false)
                onSelect()
              }}
              className={clsx(
                'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm',
                danger ? 'text-red-600 hover:bg-red-50' : 'text-zinc-700 hover:bg-zinc-100',
              )}
            >
              <Icon className="size-4" />
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
