import { useQuery } from '@tanstack/react-query'
import { Download, Eye, Lock } from 'lucide-react'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Brand } from '../components/Logo'
import { Viewer } from '../components/PreviewModal'
import { Button, Input, Spinner } from '../components/ui'
import { api } from '../lib/api'
import type { PublicShare } from '../lib/api'
import { formatBytes, formatDate, kindOf, lookOf } from '../lib/format'

export function SharePage() {
  const { token = '' } = useParams()
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const { data, isLoading, error: loadError } = useQuery({
    queryKey: ['share', token],
    queryFn: () => api<PublicShare>(`/api/public/shares/${token}`),
    retry: false,
  })

  const access = async (download: boolean) => {
    setError(null)
    setBusy(true)
    try {
      const { url } = await api<{ url: string }>(
        `/api/public/shares/${token}/access${download ? '?download=true' : ''}`,
        { method: 'POST', json: { password: password || null } },
      )
      if (download) window.location.href = url
      else setPreviewUrl(url)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }

  const previewable = data && kindOf(data.content_type) !== 'other'
  const look = data ? lookOf(data.content_type, data.name) : null

  return (
    <div className="flex min-h-full flex-col bg-gradient-to-b from-brand-50 to-zinc-50">
      <header className="px-6 py-5">
        <Link to="/">
          <Brand />
        </Link>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-8 pb-16 sm:pt-16">
        {isLoading ? (
          <Spinner className="size-7" />
        ) : loadError || !data || !look ? (
          <div className="w-full max-w-md rounded-2xl bg-white p-10 text-center shadow-xl ring-1 ring-zinc-900/5">
            <p className="text-lg font-semibold">Link not available</p>
            <p className="mt-2 text-sm text-zinc-500">It may have expired or been removed by its owner.</p>
          </div>
        ) : (
          <div className="animate-pop w-full max-w-3xl">
            <div className="rounded-2xl bg-white p-6 shadow-xl ring-1 ring-zinc-900/5 sm:p-8">
              <div className="flex items-center gap-4">
                <div className={`flex size-14 shrink-0 items-center justify-center rounded-xl ${look.tint}`}>
                  <look.icon className="size-7" strokeWidth={1.5} />
                </div>
                <div className="min-w-0">
                  <h1 className="truncate text-lg font-semibold">{data.name}</h1>
                  <p className="text-sm text-zinc-500">
                    {formatBytes(data.size)}
                    {data.expires_at && ` · Link expires ${formatDate(data.expires_at)}`}
                  </p>
                </div>
              </div>

              <form
                className="mt-6 space-y-3"
                onSubmit={(e: FormEvent) => {
                  e.preventDefault()
                  access(true)
                }}
              >
                {data.requires_password && (
                  <div className="relative">
                    <Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
                    <Input
                      type="password"
                      placeholder="Enter the password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="pl-9"
                      required
                    />
                  </div>
                )}
                {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
                <div className="flex gap-2">
                  <Button type="submit" loading={busy} className="flex-1">
                    <Download className="size-4" /> Download
                  </Button>
                  {previewable && !previewUrl && (
                    <Button type="button" variant="secondary" onClick={() => access(false)} disabled={busy}>
                      <Eye className="size-4" /> Preview
                    </Button>
                  )}
                </div>
              </form>
            </div>

            {previewUrl && (
              <div className="mt-6 flex h-[70vh] items-center justify-center overflow-hidden rounded-2xl bg-zinc-900 p-4">
                <Viewer url={previewUrl} file={data} />
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  )
}
