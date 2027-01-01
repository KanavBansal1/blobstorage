import clsx from 'clsx'
import { Check, ChevronRight, Copy, Folder as FolderIcon, HardDrive, Link2, Lock, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { toast } from 'sonner'
import { api } from '../lib/api'
import type { FileItem, Folder, Share } from '../lib/api'
import { formatDate } from '../lib/format'
import { Button, Input, Label, Modal, Spinner } from './ui'

export function PromptDialog({
  open,
  title,
  label,
  initial = '',
  confirm,
  onClose,
  onSubmit,
}: {
  open: boolean
  title: string
  label: string
  initial?: string
  confirm: string
  onClose: () => void
  onSubmit: (value: string) => Promise<void>
}) {
  const [value, setValue] = useState(initial)
  const [busy, setBusy] = useState(false)
  useEffect(() => setValue(initial), [initial, open])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!value.trim()) return
    setBusy(true)
    try {
      await onSubmit(value.trim())
      onClose()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={title}>
      <form onSubmit={submit}>
        <Label htmlFor="prompt">{label}</Label>
        <Input
          id="prompt"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onFocus={(e) => {
            const dot = e.target.value.lastIndexOf('.')
            e.target.setSelectionRange(0, dot > 0 ? dot : e.target.value.length)
          }}
        />
        <div className="mt-5 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            {confirm}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirm,
  onClose,
  onConfirm,
}: {
  open: boolean
  title: string
  message: string
  confirm: string
  onClose: () => void
  onConfirm: () => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <p className="text-sm text-zinc-600">{message}</p>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant="danger"
          loading={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await onConfirm()
              onClose()
            } catch (err) {
              toast.error(err instanceof Error ? err.message : 'Something went wrong')
            } finally {
              setBusy(false)
            }
          }}
        >
          {confirm}
        </Button>
      </div>
    </Modal>
  )
}

export function MoveDialog({
  open,
  title,
  excludeId,
  onClose,
  onMove,
}: {
  open: boolean
  title: string
  excludeId?: string
  onClose: () => void
  onMove: (folderId: string | null) => Promise<void>
}) {
  const [folders, setFolders] = useState<Folder[] | null>(null)
  const [target, setTarget] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setTarget(null)
    api<Folder[]>('/api/folders').then(setFolders)
  }, [open])

  // Flatten the tree depth-first, leaving out the folder being moved and everything under it.
  const rows = useMemo(() => {
    if (!folders) return []
    const children = new Map<string | null, Folder[]>()
    folders.forEach((f) => children.set(f.parent_id, [...(children.get(f.parent_id) ?? []), f]))
    const out: { folder: Folder; depth: number }[] = []
    const walk = (parent: string | null, depth: number) => {
      for (const f of children.get(parent) ?? []) {
        if (f.id === excludeId) continue
        out.push({ folder: f, depth })
        walk(f.id, depth + 1)
      }
    }
    walk(null, 0)
    return out
  }, [folders, excludeId])

  const row = (id: string | null, name: string, depth: number, Icon = FolderIcon) => (
    <button
      key={id ?? 'root'}
      onClick={() => setTarget(id)}
      className={clsx(
        'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm',
        target === id ? 'bg-brand-50 text-brand-700' : 'hover:bg-zinc-100',
      )}
      style={{ paddingLeft: 12 + depth * 18 }}
    >
      <Icon className="size-4 shrink-0" />
      <span className="truncate">{name}</span>
      {target === id && <Check className="ml-auto size-4" />}
    </button>
  )

  return (
    <Modal open={open} onClose={onClose} title={title}>
      <div className="max-h-72 overflow-y-auto rounded-xl border border-zinc-200 p-1">
        {folders === null ? (
          <div className="flex justify-center p-6">
            <Spinner />
          </div>
        ) : (
          <>
            {row(null, 'My files', 0, HardDrive)}
            {rows.map(({ folder, depth }) => row(folder.id, folder.name, depth + 1))}
          </>
        )}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          loading={busy}
          onClick={async () => {
            setBusy(true)
            try {
              await onMove(target)
              onClose()
            } catch (err) {
              toast.error(err instanceof Error ? err.message : 'Could not move')
            } finally {
              setBusy(false)
            }
          }}
        >
          Move here <ChevronRight className="size-4" />
        </Button>
      </div>
    </Modal>
  )
}

const EXPIRY = [
  { label: '1 hour', hours: 1 },
  { label: '1 day', hours: 24 },
  { label: '7 days', hours: 24 * 7 },
  { label: '30 days', hours: 24 * 30 },
  { label: 'Never', hours: null },
]

export function ShareDialog({ file, onClose }: { file: FileItem | null; onClose: () => void }) {
  const [shares, setShares] = useState<Share[] | null>(null)
  const [hours, setHours] = useState<number | null>(24)
  const [password, setPassword] = useState('')
  const [usePassword, setUsePassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)

  useEffect(() => {
    if (!file) return
    setShares(null)
    setPassword('')
    setUsePassword(false)
    api<Share[]>(`/api/files/${file.id}/shares`).then(setShares)
  }, [file])

  if (!file) return null
  const link = (s: Share) => `${window.location.origin}/s/${s.token}`

  const copy = async (s: Share) => {
    await navigator.clipboard.writeText(link(s))
    setCopied(s.id)
    setTimeout(() => setCopied(null), 1500)
  }

  const create = async () => {
    setBusy(true)
    try {
      const s = await api<Share>(`/api/files/${file.id}/shares`, {
        method: 'POST',
        json: { expires_in_hours: hours, password: usePassword && password ? password : null },
      })
      setShares((prev) => [s, ...(prev ?? [])])
      await copy(s)
      toast.success('Link created and copied')
      setPassword('')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not create link')
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (s: Share) => {
    await api(`/api/shares/${s.id}`, { method: 'DELETE' })
    setShares((prev) => prev?.filter((x) => x.id !== s.id) ?? null)
  }

  const expired = (s: Share) => s.expires_at !== null && new Date(s.expires_at) < new Date()

  return (
    <Modal open onClose={onClose} title={`Share “${file.name}”`}>
      <div className="space-y-4">
        <div>
          <Label>Link expires after</Label>
          <div className="grid grid-cols-5 gap-1 rounded-lg bg-zinc-100 p-1">
            {EXPIRY.map((e) => (
              <button
                key={e.label}
                onClick={() => setHours(e.hours)}
                className={clsx(
                  'rounded-md py-1.5 text-xs font-medium transition',
                  hours === e.hours ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-500 hover:text-zinc-800',
                )}
              >
                {e.label}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center gap-2 text-sm text-zinc-700">
          <input
            type="checkbox"
            checked={usePassword}
            onChange={(e) => setUsePassword(e.target.checked)}
            className="size-4 rounded accent-brand-600"
          />
          Protect with a password
        </label>
        {usePassword && (
          <Input
            type="text"
            placeholder="Password for this link"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        )}

        <Button onClick={create} loading={busy} className="w-full" disabled={usePassword && !password}>
          <Link2 className="size-4" /> Create link
        </Button>
      </div>

      <div className="mt-6">
        <p className="mb-2 text-xs font-semibold tracking-wide text-zinc-400 uppercase">Active links</p>
        {shares === null ? (
          <Spinner />
        ) : shares.length === 0 ? (
          <p className="text-sm text-zinc-500">No links yet.</p>
        ) : (
          <ul className="max-h-56 space-y-2 overflow-y-auto">
            {shares.map((s) => (
              <li key={s.id} className="flex items-center gap-2 rounded-lg border border-zinc-200 p-2.5">
                <div className="min-w-0 flex-1">
                  <p className={clsx('truncate font-mono text-xs', expired(s) ? 'text-zinc-400 line-through' : 'text-zinc-700')}>
                    {link(s)}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-500">
                    {s.has_password && <Lock className="size-3" />}
                    {s.expires_at
                      ? `${expired(s) ? 'Expired' : 'Expires'} ${formatDate(s.expires_at)}`
                      : 'Never expires'}
                    {' · '}
                    {s.download_count} download{s.download_count === 1 ? '' : 's'}
                  </p>
                </div>
                <button
                  onClick={() => copy(s)}
                  className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                  title="Copy link"
                >
                  {copied === s.id ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
                </button>
                <button
                  onClick={() => revoke(s)}
                  className="rounded-md p-1.5 text-zinc-500 hover:bg-red-50 hover:text-red-600"
                  title="Delete link"
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  )
}
