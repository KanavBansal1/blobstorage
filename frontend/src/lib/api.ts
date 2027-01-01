export type User = {
  id: string
  email: string
  name: string
  quota_bytes: number
  used_bytes: number
  created_at: string
}

export type Folder = { id: string; name: string; parent_id: string | null; created_at: string }

export type FileItem = {
  id: string
  name: string
  size: number
  content_type: string
  folder_id: string | null
  created_at: string
  updated_at: string
  deleted_at: string | null
  thumbnail_url: string | null
}

export type Listing = {
  folder: Folder | null
  breadcrumbs: Folder[]
  folders: Folder[]
  files: FileItem[]
}

export type Share = {
  id: string
  token: string
  expires_at: string | null
  has_password: boolean
  download_count: number
  created_at: string
}

export type PublicShare = {
  name: string
  size: number
  content_type: string
  expires_at: string | null
  requires_password: boolean
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// The access token lives only in memory; the refresh token is an httpOnly cookie.
let accessToken: string | null = null
let onSignedOut: () => void = () => {}

export function setAccessToken(token: string | null) {
  accessToken = token
}
export function setSignedOutHandler(fn: () => void) {
  onSignedOut = fn
}

let refreshing: Promise<boolean> | null = null

export function refreshSession(): Promise<boolean> {
  refreshing ??= fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' })
    .then(async (r) => {
      if (!r.ok) return false
      const data = await r.json()
      accessToken = data.access_token
      return true
    })
    .catch(() => false)
    .finally(() => {
      refreshing = null
    })
  return refreshing
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const send = () => {
    const headers = new Headers(init.headers)
    if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`)
    let body = init.body
    if (init.json !== undefined) {
      headers.set('Content-Type', 'application/json')
      body = JSON.stringify(init.json)
    }
    return fetch(path, { ...init, headers, body, credentials: 'same-origin' })
  }

  let res = await send()
  if (res.status === 401 && accessToken && !path.startsWith('/api/auth/')) {
    if (await refreshSession()) res = await send()
    else onSignedOut()
  }
  if (!res.ok) {
    let message = res.statusText
    try {
      const data = await res.json()
      message =
        typeof data.detail === 'string'
          ? data.detail
          : Array.isArray(data.detail)
            ? data.detail.map((d: { msg: string }) => d.msg).join(', ')
            : message
    } catch {
      /* not json */
    }
    throw new ApiError(res.status, message || 'Something went wrong')
  }
  if (res.status === 204) return undefined as T
  return res.json() as Promise<T>
}
