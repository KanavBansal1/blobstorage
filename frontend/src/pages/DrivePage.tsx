import { useQuery, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import {
  ArrowDownUp,
  ChevronRight,
  CloudUpload,
  Download,
  Folder as FolderIcon,
  FolderInput,
  FolderPlus,
  LayoutGrid,
  List,
  Menu,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { DragEvent } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { ConfirmDialog, MoveDialog, PromptDialog, ShareDialog } from '../components/Dialogs'
import { FileMenu } from '../components/FileMenu'
import type { MenuAction } from '../components/FileMenu'
import { FileIconBox, FileThumb } from '../components/FileThumb'
import { downloadFile, PreviewModal } from '../components/PreviewModal'
import { Sidebar } from '../components/Sidebar'
import { UploadPanel } from '../components/UploadPanel'
import { Button, Spinner } from '../components/ui'
import { api } from '../lib/api'
import type { FileItem, Folder, Listing } from '../lib/api'
import { useAuth } from '../lib/auth'
import { formatBytes, formatDate } from '../lib/format'
import { enqueueUploads, setUploadFinishedHandler } from '../lib/uploads'

type View = 'browse' | 'recent' | 'trash'
type Dialog =
  | { kind: 'new-folder' }
  | { kind: 'rename-file'; file: FileItem }
  | { kind: 'rename-folder'; folder: Folder }
  | { kind: 'move-file'; file: FileItem }
  | { kind: 'move-folder'; folder: Folder }
  | { kind: 'delete-folder'; folder: Folder }
  | { kind: 'delete-forever'; file: FileItem }
  | { kind: 'empty-trash' }
  | null

const TYPE_LABEL: Record<string, string> = {
  image: 'Images',
  video: 'Videos',
  audio: 'Audio',
  document: 'Documents',
  other: 'Other files',
}

export function DrivePage({ view }: { view: View }) {
  const { folderId = null } = useParams()
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { reloadUser } = useAuth()

  const q = params.get('q') ?? ''
  const type = params.get('type')
  const [search, setSearch] = useState(q)
  const [layout, setLayout] = useState<'grid' | 'list'>(
    () => (localStorage.getItem('layout') as 'grid' | 'list') ?? 'grid',
  )
  const [sort, setSort] = useState<'name' | 'date' | 'size'>('name')
  const [order, setOrder] = useState<'asc' | 'desc'>('asc')
  const [preview, setPreview] = useState<FileItem | null>(null)
  const [sharing, setSharing] = useState<FileItem | null>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [dragging, setDragging] = useState(false)
  const [newMenu, setNewMenu] = useState(false)
  const [navOpen, setNavOpen] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)

  useEffect(() => setSearch(q), [q])
  useEffect(() => localStorage.setItem('layout', layout), [layout])
  useEffect(() => setNavOpen(false), [location.pathname, location.search])

  const queryKey = ['files', view, folderId, q, type, sort, order]
  const { data, isLoading, error } = useQuery({
    queryKey,
    queryFn: () => {
      const sp = new URLSearchParams({ view, sort, order })
      if (folderId) sp.set('folder_id', folderId)
      if (q) sp.set('q', q)
      if (type) sp.set('type', type)
      return api<Listing>(`/api/files?${sp}`)
    },
  })

  const refresh = useCallback(() => {
    qc.invalidateQueries({ queryKey: ['files'] })
    reloadUser().catch(() => {})
  }, [qc, reloadUser])

  useEffect(() => {
    let timer: number | undefined
    setUploadFinishedHandler(() => {
      // Several uploads finishing together refresh the listing once.
      clearTimeout(timer)
      timer = window.setTimeout(refresh, 300)
    })
  }, [refresh])

  // Thumbnails are made in the background: look again shortly after new images arrive.
  const waitingForThumbs = data?.files.some(
    (f) =>
      !f.thumbnail_url &&
      /^(image|video)\//.test(f.content_type) &&
      f.content_type !== 'image/svg+xml' &&
      Date.now() - new Date(f.created_at).getTime() < 60_000,
  )
  useEffect(() => {
    if (!waitingForThumbs) return
    const t = setTimeout(() => qc.invalidateQueries({ queryKey: ['files'] }), 2500)
    return () => clearTimeout(t)
  }, [waitingForThumbs, data, qc])

  const canUpload = view === 'browse' && !q && !type
  const upload = (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return
    enqueueUploads(Array.from(files), canUpload ? folderId : null)
  }

  const onDragEnter = (e: DragEvent) => {
    if (view === 'trash' || !e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    dragDepth.current++
    setDragging(true)
  }
  const onDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1)
    if (dragDepth.current === 0) setDragging(false)
  }
  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    if (view !== 'trash') upload(e.dataTransfer.files)
  }

  const submitSearch = (value: string) => {
    const next = new URLSearchParams(params)
    if (value.trim()) next.set('q', value.trim())
    else next.delete('q')
    setParams(next)
  }

  const act = async (fn: () => Promise<unknown>, message?: string) => {
    try {
      await fn()
      if (message) toast.success(message)
      refresh()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Something went wrong')
    }
  }

  const fileActions = (f: FileItem): MenuAction[] =>
    view === 'trash'
      ? [
          {
            label: 'Restore',
            icon: RotateCcw,
            onSelect: () => act(() => api(`/api/files/${f.id}/restore`, { method: 'POST' }), 'Restored'),
          },
          {
            label: 'Delete forever',
            icon: Trash2,
            danger: true,
            onSelect: () => setDialog({ kind: 'delete-forever', file: f }),
          },
        ]
      : [
          { label: 'Download', icon: Download, onSelect: () => downloadFile(f) },
          { label: 'Share', icon: Share2, onSelect: () => setSharing(f) },
          { label: 'Rename', icon: Pencil, onSelect: () => setDialog({ kind: 'rename-file', file: f }) },
          { label: 'Move to…', icon: FolderInput, onSelect: () => setDialog({ kind: 'move-file', file: f }) },
          {
            label: 'Move to trash',
            icon: Trash2,
            danger: true,
            onSelect: () =>
              act(() => api(`/api/files/${f.id}`, { method: 'DELETE' }), 'Moved to trash'),
          },
        ]

  const folderActions = (f: Folder): MenuAction[] => [
    { label: 'Rename', icon: Pencil, onSelect: () => setDialog({ kind: 'rename-folder', folder: f }) },
    { label: 'Move to…', icon: FolderInput, onSelect: () => setDialog({ kind: 'move-folder', folder: f }) },
    {
      label: 'Delete',
      icon: Trash2,
      danger: true,
      onSelect: () => setDialog({ kind: 'delete-folder', folder: f }),
    },
  ]

  const title =
    view === 'trash'
      ? 'Trash'
      : view === 'recent'
        ? 'Recent'
        : q
          ? `Results for “${q}”`
          : type
            ? TYPE_LABEL[type]
            : (data?.folder?.name ?? 'My files')

  const folders = data?.folders ?? []
  const files = data?.files ?? []
  const empty = !isLoading && folders.length === 0 && files.length === 0

  return (
    <div
      className="flex h-full"
      onDragEnter={onDragEnter}
      onDragOver={(e) => e.preventDefault()}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div className="hidden lg:block">
        <Sidebar />
      </div>
      {navOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="animate-pop">
            <Sidebar />
          </div>
          <div className="flex-1 bg-zinc-950/40" onClick={() => setNavOpen(false)} />
        </div>
      )}

      <main className="flex min-w-0 flex-1 flex-col">
        {/* top bar */}
        <header className="flex items-center gap-3 border-b border-zinc-200 bg-white/80 px-4 py-3 backdrop-blur sm:px-6">
          <button
            onClick={() => setNavOpen(true)}
            className="rounded-lg p-2 text-zinc-600 hover:bg-zinc-100 lg:hidden"
            aria-label="Open menu"
          >
            <Menu className="size-5" />
          </button>
          <form
            className="relative max-w-xl flex-1"
            onSubmit={(e) => {
              e.preventDefault()
              submitSearch(search)
            }}
          >
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search your files"
              className="h-10 w-full rounded-xl border border-transparent bg-zinc-100 pr-9 pl-10 text-sm transition placeholder:text-zinc-500 focus:border-brand-500 focus:bg-white focus:ring-4 focus:ring-brand-100 focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch('')
                  submitSearch('')
                }}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-zinc-400 hover:text-zinc-700"
                aria-label="Clear search"
              >
                <X className="size-4" />
              </button>
            )}
          </form>

          <div className="relative ml-auto">
            {view !== 'trash' && (
              <Button onClick={() => setNewMenu((o) => !o)}>
                <Plus className="size-4" /> <span className="hidden sm:inline">New</span>
              </Button>
            )}
            {newMenu && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setNewMenu(false)} />
                <div className="animate-pop absolute top-full right-0 z-30 mt-2 w-52 rounded-xl bg-white p-1 shadow-lg ring-1 ring-zinc-900/10">
                  <button
                    onClick={() => {
                      setNewMenu(false)
                      fileInput.current?.click()
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-zinc-100"
                  >
                    <Upload className="size-4" /> Upload files
                  </button>
                  <button
                    disabled={!canUpload}
                    onClick={() => {
                      setNewMenu(false)
                      setDialog({ kind: 'new-folder' })
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-zinc-100 disabled:opacity-40"
                  >
                    <FolderPlus className="size-4" /> New folder
                  </button>
                </div>
              </>
            )}
            <input
              ref={fileInput}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                upload(e.target.files)
                e.target.value = ''
              }}
            />
          </div>
        </header>

        {/* title row */}
        <div className="flex flex-wrap items-center gap-3 px-4 pt-6 pb-4 sm:px-6">
          <div className="min-w-0 flex-1">
            {view === 'browse' && !q && !type && data && data.breadcrumbs.length > 0 ? (
              <nav className="flex items-center gap-1 text-sm text-zinc-500">
                <Link to="/" className="rounded px-1 hover:bg-zinc-100 hover:text-zinc-900">
                  My files
                </Link>
                {data.breadcrumbs.slice(0, -1).map((b) => (
                  <span key={b.id} className="flex items-center gap-1">
                    <ChevronRight className="size-3.5" />
                    <Link
                      to={`/folder/${b.id}`}
                      className="max-w-40 truncate rounded px-1 hover:bg-zinc-100 hover:text-zinc-900"
                    >
                      {b.name}
                    </Link>
                  </span>
                ))}
                <ChevronRight className="size-3.5" />
              </nav>
            ) : null}
            <h1 className="truncate text-2xl font-semibold tracking-tight">{title}</h1>
          </div>

          {view === 'trash' && files.length > 0 && (
            <Button variant="secondary" size="sm" onClick={() => setDialog({ kind: 'empty-trash' })}>
              <Trash2 className="size-4" /> Empty trash
            </Button>
          )}
          {view !== 'recent' && (
            <div className="flex items-center gap-1 rounded-lg border border-zinc-200 bg-white p-0.5 shadow-sm">
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value as typeof sort)}
                className="h-7 rounded-md bg-transparent px-2 text-sm text-zinc-700 focus:outline-none"
                aria-label="Sort by"
              >
                <option value="name">Name</option>
                <option value="date">Date added</option>
                <option value="size">Size</option>
              </select>
              <button
                onClick={() => setOrder((o) => (o === 'asc' ? 'desc' : 'asc'))}
                className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100"
                title={order === 'asc' ? 'Ascending' : 'Descending'}
              >
                <ArrowDownUp className={clsx('size-4 transition', order === 'desc' && 'rotate-180')} />
              </button>
            </div>
          )}
          <div className="flex rounded-lg border border-zinc-200 bg-white p-0.5 shadow-sm">
            {(['grid', 'list'] as const).map((l) => {
              const Icon = l === 'grid' ? LayoutGrid : List
              return (
                <button
                  key={l}
                  onClick={() => setLayout(l)}
                  className={clsx(
                    'rounded-md p-1.5',
                    layout === l ? 'bg-zinc-100 text-zinc-900' : 'text-zinc-400 hover:text-zinc-700',
                  )}
                  aria-label={`${l} view`}
                >
                  <Icon className="size-4" />
                </button>
              )
            })}
          </div>
        </div>

        {view === 'trash' && (
          <p className="mx-4 mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 sm:mx-6">
            Files in the trash are deleted for good after 30 days.
          </p>
        )}

        {/* content */}
        <div className="relative min-h-0 flex-1 overflow-y-auto px-4 pb-24 sm:px-6">
          {isLoading ? (
            <div className="flex justify-center py-24">
              <Spinner className="size-7" />
            </div>
          ) : error ? (
            <p className="py-24 text-center text-sm text-red-600">{(error as Error).message}</p>
          ) : empty ? (
            <EmptyState view={view} searching={Boolean(q || type)} onUpload={() => fileInput.current?.click()} />
          ) : layout === 'grid' ? (
            <div className="space-y-8">
              {folders.length > 0 && (
                <section>
                  <h2 className="mb-3 text-sm font-medium text-zinc-500">Folders</h2>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3">
                    {folders.map((f) => (
                      <div
                        key={f.id}
                        onClick={() => navigate(`/folder/${f.id}`)}
                        className="group flex cursor-pointer items-center gap-3 rounded-xl border border-zinc-200 bg-white px-3.5 py-3 shadow-sm transition hover:border-brand-200 hover:shadow-md"
                      >
                        <FolderIcon className="size-5 shrink-0 fill-brand-100 text-brand-500" />
                        <span className="min-w-0 flex-1 truncate text-sm font-medium">{f.name}</span>
                        <FileMenu actions={folderActions(f)} className="opacity-0 transition group-hover:opacity-100" />
                      </div>
                    ))}
                  </div>
                </section>
              )}
              {files.length > 0 && (
                <section>
                  {folders.length > 0 && <h2 className="mb-3 text-sm font-medium text-zinc-500">Files</h2>}
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-4">
                    {files.map((f) => (
                      <div
                        key={f.id}
                        onClick={() => view !== 'trash' && setPreview(f)}
                        className="group cursor-pointer overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md"
                      >
                        <div className="aspect-[4/3] overflow-hidden bg-zinc-50">
                          <FileThumb file={f} />
                        </div>
                        <div className="flex items-center gap-2 border-t border-zinc-100 px-3 py-2.5">
                          <FileIconBox file={f} className="size-6 shrink-0" />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium" title={f.name}>
                              {f.name}
                            </p>
                            <p className="text-xs text-zinc-500">
                              {formatBytes(f.size)} · {formatDate(view === 'trash' && f.deleted_at ? f.deleted_at : f.created_at)}
                            </p>
                          </div>
                          <FileMenu actions={fileActions(f)} />
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm">
              <div className="grid grid-cols-[1fr_7rem_7rem_2.5rem] gap-3 border-b border-zinc-100 bg-zinc-50 px-4 py-2.5 text-xs font-medium text-zinc-500 max-sm:grid-cols-[1fr_2.5rem]">
                <span>Name</span>
                <span className="max-sm:hidden">Size</span>
                <span className="max-sm:hidden">{view === 'trash' ? 'Deleted' : 'Added'}</span>
                <span />
              </div>
              {folders.map((f) => (
                <div
                  key={f.id}
                  onClick={() => navigate(`/folder/${f.id}`)}
                  className="grid cursor-pointer grid-cols-[1fr_7rem_7rem_2.5rem] items-center gap-3 border-b border-zinc-100 px-4 py-2 last:border-0 hover:bg-zinc-50 max-sm:grid-cols-[1fr_2.5rem]"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <FolderIcon className="size-5 shrink-0 fill-brand-100 text-brand-500" />
                    <span className="truncate text-sm font-medium">{f.name}</span>
                  </span>
                  <span className="text-sm text-zinc-400 max-sm:hidden">—</span>
                  <span className="text-sm text-zinc-500 max-sm:hidden">{formatDate(f.created_at)}</span>
                  <FileMenu actions={folderActions(f)} />
                </div>
              ))}
              {files.map((f) => (
                <div
                  key={f.id}
                  onClick={() => view !== 'trash' && setPreview(f)}
                  className="grid cursor-pointer grid-cols-[1fr_7rem_7rem_2.5rem] items-center gap-3 border-b border-zinc-100 px-4 py-2 last:border-0 hover:bg-zinc-50 max-sm:grid-cols-[1fr_2.5rem]"
                >
                  <span className="flex min-w-0 items-center gap-3">
                    {f.thumbnail_url ? (
                      <img src={f.thumbnail_url} alt="" className="size-8 shrink-0 rounded-md object-cover" />
                    ) : (
                      <FileIconBox file={f} className="size-8 shrink-0" />
                    )}
                    <span className="truncate text-sm font-medium">{f.name}</span>
                  </span>
                  <span className="text-sm text-zinc-500 max-sm:hidden">{formatBytes(f.size)}</span>
                  <span className="text-sm text-zinc-500 max-sm:hidden">
                    {formatDate(view === 'trash' && f.deleted_at ? f.deleted_at : f.created_at)}
                  </span>
                  <FileMenu actions={fileActions(f)} />
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-brand-600/10 p-6 backdrop-blur-[2px]">
          <div className="animate-pop flex flex-col items-center rounded-3xl border-2 border-dashed border-brand-500 bg-white/95 px-16 py-12 shadow-2xl">
            <CloudUpload className="size-12 text-brand-500" />
            <p className="mt-4 text-lg font-semibold">Drop files to upload</p>
            <p className="mt-1 text-sm text-zinc-500">
              to {canUpload ? (data?.folder?.name ?? 'My files') : 'My files'}
            </p>
          </div>
        </div>
      )}

      {preview && (
        <PreviewModal
          file={preview}
          files={files}
          onClose={() => setPreview(null)}
          onChange={setPreview}
        />
      )}
      <ShareDialog file={sharing} onClose={() => setSharing(null)} />
      <UploadPanel />

      <PromptDialog
        open={dialog?.kind === 'new-folder'}
        title="New folder"
        label="Folder name"
        initial="Untitled folder"
        confirm="Create"
        onClose={() => setDialog(null)}
        onSubmit={async (name) => {
          await api('/api/folders', { method: 'POST', json: { name, parent_id: folderId } })
          refresh()
        }}
      />
      <PromptDialog
        open={dialog?.kind === 'rename-file' || dialog?.kind === 'rename-folder'}
        title="Rename"
        label="New name"
        initial={
          dialog?.kind === 'rename-file'
            ? dialog.file.name
            : dialog?.kind === 'rename-folder'
              ? dialog.folder.name
              : ''
        }
        confirm="Rename"
        onClose={() => setDialog(null)}
        onSubmit={async (name) => {
          if (dialog?.kind === 'rename-file')
            await api(`/api/files/${dialog.file.id}`, { method: 'PATCH', json: { name } })
          if (dialog?.kind === 'rename-folder')
            await api(`/api/folders/${dialog.folder.id}`, { method: 'PATCH', json: { name } })
          refresh()
        }}
      />
      <MoveDialog
        open={dialog?.kind === 'move-file' || dialog?.kind === 'move-folder'}
        title={`Move “${dialog?.kind === 'move-file' ? dialog.file.name : dialog?.kind === 'move-folder' ? dialog.folder.name : ''}”`}
        excludeId={dialog?.kind === 'move-folder' ? dialog.folder.id : undefined}
        onClose={() => setDialog(null)}
        onMove={async (target) => {
          if (dialog?.kind === 'move-file')
            await api(`/api/files/${dialog.file.id}`, {
              method: 'PATCH',
              json: { move: true, folder_id: target },
            })
          if (dialog?.kind === 'move-folder')
            await api(`/api/folders/${dialog.folder.id}`, {
              method: 'PATCH',
              json: { move: true, parent_id: target },
            })
          toast.success('Moved')
          refresh()
        }}
      />
      <ConfirmDialog
        open={dialog?.kind === 'delete-folder'}
        title="Delete folder?"
        message={`“${dialog?.kind === 'delete-folder' ? dialog.folder.name : ''}” and its subfolders will be removed. Files inside go to the trash, where you can restore them for 30 days.`}
        confirm="Delete folder"
        onClose={() => setDialog(null)}
        onConfirm={async () => {
          if (dialog?.kind !== 'delete-folder') return
          await api(`/api/folders/${dialog.folder.id}`, { method: 'DELETE' })
          if (folderId === dialog.folder.id) navigate('/')
          refresh()
        }}
      />
      <ConfirmDialog
        open={dialog?.kind === 'delete-forever'}
        title="Delete forever?"
        message={`“${dialog?.kind === 'delete-forever' ? dialog.file.name : ''}” will be deleted for good. This can't be undone.`}
        confirm="Delete forever"
        onClose={() => setDialog(null)}
        onConfirm={async () => {
          if (dialog?.kind !== 'delete-forever') return
          await api(`/api/files/${dialog.file.id}/permanent`, { method: 'DELETE' })
          refresh()
        }}
      />
      <ConfirmDialog
        open={dialog?.kind === 'empty-trash'}
        title="Empty trash?"
        message="Every file in the trash will be deleted for good. This can't be undone."
        confirm="Empty trash"
        onClose={() => setDialog(null)}
        onConfirm={async () => {
          await api('/api/trash', { method: 'DELETE' })
          refresh()
        }}
      />
    </div>
  )
}

function EmptyState({
  view,
  searching,
  onUpload,
}: {
  view: View
  searching: boolean
  onUpload: () => void
}) {
  if (searching)
    return (
      <div className="py-24 text-center">
        <Search className="mx-auto size-10 text-zinc-300" />
        <p className="mt-4 font-medium">No files match</p>
        <p className="mt-1 text-sm text-zinc-500">Try a different name or file type.</p>
      </div>
    )
  if (view === 'trash')
    return (
      <div className="py-24 text-center">
        <Trash2 className="mx-auto size-10 text-zinc-300" />
        <p className="mt-4 font-medium">Trash is empty</p>
      </div>
    )
  return (
    <div className="flex justify-center py-16">
      <button
        onClick={onUpload}
        className="group flex w-full max-w-lg flex-col items-center rounded-3xl border-2 border-dashed border-zinc-300 bg-white px-8 py-16 transition hover:border-brand-400 hover:bg-brand-50/40"
      >
        <span className="flex size-16 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-violet-500 text-white shadow-lg shadow-brand-500/30 transition group-hover:scale-105">
          <CloudUpload className="size-8" />
        </span>
        <p className="mt-6 text-lg font-semibold">
          {view === 'recent' ? 'Nothing uploaded yet' : 'Drop files here'}
        </p>
        <p className="mt-1 text-sm text-zinc-500">or click to choose photos, videos and documents</p>
      </button>
    </div>
  )
}
