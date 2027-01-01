import clsx from 'clsx'
import { AlertCircle, CheckCircle2, ChevronDown, X } from 'lucide-react'
import { useState } from 'react'
import { formatBytes } from '../lib/format'
import { cancelUpload, clearFinished, useUploads } from '../lib/uploads'

export function UploadPanel() {
  const tasks = useUploads()
  const [collapsed, setCollapsed] = useState(false)
  if (tasks.length === 0) return null

  const running = tasks.filter((t) => t.status === 'uploading' || t.status === 'queued')
  const title = running.length
    ? `Uploading ${running.length} file${running.length === 1 ? '' : 's'}`
    : 'Uploads finished'

  return (
    <div className="animate-pop fixed right-4 bottom-4 z-40 w-96 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-zinc-900/10">
      <div className="flex items-center gap-2 bg-zinc-900 px-4 py-3 text-white">
        <p className="flex-1 text-sm font-medium">{title}</p>
        <button
          onClick={() => setCollapsed((c) => !c)}
          className="rounded p-1 text-zinc-400 hover:text-white"
          aria-label="Collapse"
        >
          <ChevronDown className={clsx('size-4 transition', collapsed && 'rotate-180')} />
        </button>
        {running.length === 0 && (
          <button onClick={clearFinished} className="rounded p-1 text-zinc-400 hover:text-white" aria-label="Close">
            <X className="size-4" />
          </button>
        )}
      </div>
      {!collapsed && (
        <ul className="max-h-72 divide-y divide-zinc-100 overflow-y-auto">
          {tasks.map((t) => {
            const pct = t.size ? Math.round((t.loaded / t.size) * 100) : 0
            return (
              <li key={t.id} className="px-4 py-3">
                <div className="flex items-center gap-2">
                  <p className="min-w-0 flex-1 truncate text-sm">{t.name}</p>
                  {t.status === 'done' && <CheckCircle2 className="size-4 text-emerald-500" />}
                  {t.status === 'error' && <AlertCircle className="size-4 text-red-500" />}
                  {(t.status === 'uploading' || t.status === 'queued') && (
                    <button
                      onClick={() => cancelUpload(t.id)}
                      className="rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                      aria-label="Cancel upload"
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </div>
                {t.status === 'uploading' || t.status === 'queued' ? (
                  <>
                    <div className="mt-2 h-1 overflow-hidden rounded-full bg-zinc-100">
                      <div
                        className="h-full rounded-full bg-brand-500 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <p className="mt-1 text-xs text-zinc-500">
                      {t.status === 'queued'
                        ? 'Waiting…'
                        : `${formatBytes(t.loaded)} of ${formatBytes(t.size)} · ${pct}%`}
                    </p>
                  </>
                ) : (
                  <p
                    className={clsx(
                      'mt-0.5 text-xs',
                      t.status === 'error' ? 'text-red-600' : 'text-zinc-500',
                    )}
                  >
                    {t.status === 'done' && formatBytes(t.size)}
                    {t.status === 'error' && t.error}
                    {t.status === 'cancelled' && 'Cancelled'}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
