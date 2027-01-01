import { useSyncExternalStore } from 'react'
import { api } from './api'
import type { FileItem } from './api'

export type UploadTask = {
  id: string
  name: string
  size: number
  loaded: number
  status: 'queued' | 'uploading' | 'done' | 'error' | 'cancelled'
  error?: string
}

type InitResponse = {
  file_id: string
  mode: 'single' | 'multipart'
  url: string | null
  part_size: number | null
  parts: { part_number: number; url: string }[]
}

const FILE_CONCURRENCY = 3
const PART_CONCURRENCY = 4

let tasks: UploadTask[] = []
const listeners = new Set<() => void>()
const aborters = new Map<string, Set<XMLHttpRequest>>()
const pending: { task: UploadTask; file: File; folderId: string | null }[] = []
let active = 0
let onFinished: (f: FileItem) => void = () => {}

function emit() {
  tasks = [...tasks]
  listeners.forEach((l) => l())
}

function patch(id: string, changes: Partial<UploadTask>) {
  tasks = tasks.map((t) => (t.id === id ? { ...t, ...changes } : t))
  listeners.forEach((l) => l())
}

export function useUploads() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => tasks,
  )
}

export function setUploadFinishedHandler(fn: (f: FileItem) => void) {
  onFinished = fn
}

export function clearFinished() {
  tasks = tasks.filter((t) => t.status === 'queued' || t.status === 'uploading')
  emit()
}

export function cancelUpload(id: string) {
  aborters.get(id)?.forEach((x) => x.abort())
  const i = pending.findIndex((p) => p.task.id === id)
  if (i >= 0) pending.splice(i, 1)
  patch(id, { status: 'cancelled' })
}

export function enqueueUploads(files: File[], folderId: string | null) {
  for (const file of files) {
    const task: UploadTask = {
      id: crypto.randomUUID(),
      name: file.name,
      size: file.size,
      loaded: 0,
      status: 'queued',
    }
    tasks = [task, ...tasks]
    pending.push({ task, file, folderId })
  }
  emit()
  pump()
}

function pump() {
  while (active < FILE_CONCURRENCY && pending.length) {
    const next = pending.shift()!
    active++
    run(next.task, next.file, next.folderId).finally(() => {
      active--
      pump()
    })
  }
}

function put(
  taskId: string,
  url: string,
  body: Blob,
  contentType: string | null,
  onProgress: (loaded: number) => void,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    const set = aborters.get(taskId) ?? new Set()
    set.add(xhr)
    aborters.set(taskId, set)
    xhr.open('PUT', url)
    if (contentType) xhr.setRequestHeader('Content-Type', contentType)
    xhr.upload.onprogress = (e) => onProgress(e.loaded)
    xhr.onload = () => {
      set.delete(xhr)
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.getResponseHeader('ETag') ?? '')
      else reject(new Error(`Storage rejected the upload (${xhr.status})`))
    }
    xhr.onerror = () => {
      set.delete(xhr)
      reject(new Error('Network error'))
    }
    xhr.onabort = () => {
      set.delete(xhr)
      reject(new DOMException('cancelled', 'AbortError'))
    }
    xhr.send(body)
  })
}

async function run(task: UploadTask, file: File, folderId: string | null) {
  if (tasks.find((t) => t.id === task.id)?.status === 'cancelled') return
  patch(task.id, { status: 'uploading' })
  const contentType = file.type || 'application/octet-stream'
  let init: InitResponse | null = null
  try {
    init = await api<InitResponse>('/api/uploads', {
      method: 'POST',
      json: { name: file.name, size: file.size, content_type: contentType, folder_id: folderId },
    })
    const parts: { part_number: number; etag: string }[] = []

    if (init.mode === 'single') {
      await put(task.id, init.url!, file, contentType, (loaded) => patch(task.id, { loaded }))
    } else {
      const partSize = init.part_size!
      const progress = new Map<number, number>()
      const queue = [...init.parts]
      const worker = async () => {
        while (queue.length) {
          const p = queue.shift()!
          const start = (p.part_number - 1) * partSize
          const blob = file.slice(start, start + partSize)
          const etag = await put(task.id, p.url, blob, null, (loaded) => {
            progress.set(p.part_number, loaded)
            let sum = 0
            progress.forEach((v) => (sum += v))
            patch(task.id, { loaded: sum })
          })
          parts.push({ part_number: p.part_number, etag })
        }
      }
      await Promise.all(Array.from({ length: PART_CONCURRENCY }, worker))
    }

    const done = await api<FileItem>(`/api/uploads/${init.file_id}/complete`, {
      method: 'POST',
      json: { parts },
    })
    patch(task.id, { status: 'done', loaded: file.size })
    onFinished(done)
  } catch (err) {
    const cancelled = err instanceof DOMException && err.name === 'AbortError'
    if (init) api(`/api/uploads/${init.file_id}`, { method: 'DELETE' }).catch(() => {})
    if (!cancelled) {
      patch(task.id, { status: 'error', error: err instanceof Error ? err.message : 'Upload failed' })
    }
  } finally {
    aborters.delete(task.id)
  }
}
