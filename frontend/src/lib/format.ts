import {
  File as FileIcon,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Presentation,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let i = 0
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024
    i++
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[i]}`
}

export function formatDate(iso: string): string {
  const d = new Date(iso)
  const today = new Date()
  if (d.toDateString() === today.toDateString()) {
    return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  }
  return d.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric',
  })
}

export type Kind = 'image' | 'video' | 'audio' | 'pdf' | 'text' | 'other'

export function kindOf(contentType: string): Kind {
  if (contentType.startsWith('image/')) return 'image'
  if (contentType.startsWith('video/')) return 'video'
  if (contentType.startsWith('audio/')) return 'audio'
  if (contentType === 'application/pdf') return 'pdf'
  if (contentType.startsWith('text/') || contentType === 'application/json') return 'text'
  return 'other'
}

type Look = { icon: LucideIcon; tint: string }

export function lookOf(contentType: string, name: string): Look {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  if (contentType.startsWith('image/')) return { icon: FileImage, tint: 'text-pink-500 bg-pink-50' }
  if (contentType.startsWith('video/')) return { icon: FileVideo, tint: 'text-violet-500 bg-violet-50' }
  if (contentType.startsWith('audio/')) return { icon: FileAudio, tint: 'text-amber-500 bg-amber-50' }
  if (contentType === 'application/pdf') return { icon: FileText, tint: 'text-red-500 bg-red-50' }
  if (['xls', 'xlsx', 'csv', 'ods'].includes(ext))
    return { icon: FileSpreadsheet, tint: 'text-emerald-600 bg-emerald-50' }
  if (['ppt', 'pptx', 'key', 'odp'].includes(ext))
    return { icon: Presentation, tint: 'text-orange-500 bg-orange-50' }
  if (['doc', 'docx', 'txt', 'md', 'rtf', 'odt'].includes(ext))
    return { icon: FileText, tint: 'text-blue-500 bg-blue-50' }
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(ext))
    return { icon: FileArchive, tint: 'text-yellow-600 bg-yellow-50' }
  if (['js', 'ts', 'tsx', 'py', 'json', 'html', 'css', 'go', 'rs', 'java'].includes(ext))
    return { icon: FileCode, tint: 'text-sky-600 bg-sky-50' }
  return { icon: FileIcon, tint: 'text-zinc-500 bg-zinc-100' }
}
