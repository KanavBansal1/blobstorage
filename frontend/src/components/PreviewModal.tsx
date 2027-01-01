import { ChevronLeft, ChevronRight, Download, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import type { FileItem } from '../lib/api'
import { formatBytes, formatDate, kindOf } from '../lib/format'
import { FileIconBox } from './FileThumb'
import { Button, Spinner } from './ui'

export async function downloadFile(file: FileItem) {
  const { url } = await api<{ url: string }>(`/api/files/${file.id}/url?download=true`)
  const a = document.createElement('a')
  a.href = url
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
}

export function Viewer({ url, file }: { url: string; file: Pick<FileItem, 'name' | 'content_type'> }) {
  const [text, setText] = useState<string | null>(null)
  const kind = kindOf(file.content_type)

  useEffect(() => {
    if (kind !== 'text') return
    fetch(url)
      .then((r) => r.text())
      .then((t) => setText(t.slice(0, 200_000)))
      .catch(() => setText('Could not load this file.'))
  }, [url, kind])

  switch (kind) {
    case 'image':
      return <img src={url} alt={file.name} className="max-h-full max-w-full object-contain" />
    case 'video':
      return <video src={url} controls autoPlay className="max-h-full max-w-full rounded-lg" />
    case 'audio':
      return <audio src={url} controls autoPlay className="w-full max-w-lg" />
    case 'pdf':
      return <iframe src={url} title={file.name} className="h-full w-full rounded-lg bg-white" />
    case 'text':
      return text === null ? (
        <Spinner />
      ) : (
        <pre className="h-full w-full max-w-4xl overflow-auto rounded-lg bg-white p-5 text-left font-mono text-sm whitespace-pre-wrap text-zinc-800">
          {text}
        </pre>
      )
    default:
      return null
  }
}

export function PreviewModal({
  file,
  files,
  onClose,
  onChange,
}: {
  file: FileItem
  files: FileItem[]
  onClose: () => void
  onChange: (f: FileItem) => void
}) {
  const [url, setUrl] = useState<string | null>(null)
  const index = files.findIndex((f) => f.id === file.id)
  const prev = index > 0 ? files[index - 1] : null
  const next = index >= 0 && index < files.length - 1 ? files[index + 1] : null
  const previewable = kindOf(file.content_type) !== 'other'

  useEffect(() => {
    setUrl(null)
    if (!previewable) return
    api<{ url: string }>(`/api/files/${file.id}/url`).then((r) => setUrl(r.url))
  }, [file.id, previewable])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowLeft' && prev) onChange(prev)
      if (e.key === 'ArrowRight' && next) onChange(next)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, onChange, prev, next])

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-zinc-950/90 backdrop-blur">
      <header className="flex items-center gap-3 px-4 py-3 text-white">
        <FileIconBox file={file} className="size-8" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{file.name}</p>
          <p className="text-xs text-zinc-400">
            {formatBytes(file.size)} · {formatDate(file.created_at)}
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => downloadFile(file)}>
          <Download className="size-4" /> Download
        </Button>
        <button
          onClick={onClose}
          className="rounded-lg p-2 text-zinc-300 hover:bg-white/10 hover:text-white"
          aria-label="Close"
        >
          <X className="size-5" />
        </button>
      </header>

      <div
        className="relative flex min-h-0 flex-1 items-center justify-center px-16 pb-8"
        onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      >
        {!previewable ? (
          <div className="rounded-2xl bg-white p-10 text-center">
            <FileIconBox file={file} className="mx-auto size-20" />
            <p className="mt-4 font-medium">No preview for this file type</p>
            <Button className="mt-5" onClick={() => downloadFile(file)}>
              <Download className="size-4" /> Download
            </Button>
          </div>
        ) : url ? (
          <Viewer key={url} url={url} file={file} />
        ) : (
          <Spinner className="size-8 text-white" />
        )}

        {prev && (
          <button
            onClick={() => onChange(prev)}
            className="absolute left-3 rounded-full bg-white/10 p-2.5 text-white hover:bg-white/20"
            aria-label="Previous"
          >
            <ChevronLeft className="size-5" />
          </button>
        )}
        {next && (
          <button
            onClick={() => onChange(next)}
            className="absolute right-3 rounded-full bg-white/10 p-2.5 text-white hover:bg-white/20"
            aria-label="Next"
          >
            <ChevronRight className="size-5" />
          </button>
        )}
      </div>
    </div>
  )
}
