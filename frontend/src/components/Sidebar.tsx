import clsx from 'clsx'
import { Clock, FileText, HardDrive, Image, LogOut, Music, Trash2, Video } from 'lucide-react'
import { NavLink, useSearchParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { formatBytes } from '../lib/format'
import { Brand } from './Logo'

const main = [
  { to: '/', label: 'My files', icon: HardDrive, end: true },
  { to: '/recent', label: 'Recent', icon: Clock },
  { to: '/trash', label: 'Trash', icon: Trash2 },
]

const types = [
  { type: 'image', label: 'Images', icon: Image },
  { type: 'video', label: 'Videos', icon: Video },
  { type: 'audio', label: 'Audio', icon: Music },
  { type: 'document', label: 'Documents', icon: FileText },
]

const item = 'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition'

export function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { user, logout } = useAuth()
  const [params] = useSearchParams()
  const activeType = params.get('type')
  if (!user) return null
  const pct = Math.min(100, (user.used_bytes / user.quota_bytes) * 100)

  return (
    <aside className="flex h-full w-64 flex-col border-r border-zinc-200 bg-white">
      <div className="px-5 py-5">
        <Brand />
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3">
        <div className="space-y-0.5">
          {main.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={onNavigate}
              className={({ isActive }) =>
                clsx(
                  item,
                  isActive && !activeType
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900',
                )
              }
            >
              <Icon className="size-[18px]" />
              {label}
            </NavLink>
          ))}
        </div>

        <div>
          <p className="px-3 pb-2 text-xs font-semibold tracking-wide text-zinc-400 uppercase">
            Browse by type
          </p>
          <div className="space-y-0.5">
            {types.map(({ type, label, icon: Icon }) => (
              <NavLink
                key={type}
                to={`/?type=${type}`}
                onClick={onNavigate}
                className={clsx(
                  item,
                  activeType === type
                    ? 'bg-brand-50 text-brand-700'
                    : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900',
                )}
              >
                <Icon className="size-[18px]" />
                {label}
              </NavLink>
            ))}
          </div>
        </div>
      </nav>

      <div className="border-t border-zinc-100 p-4">
        <div className="rounded-xl bg-zinc-50 p-3.5">
          <div className="flex items-baseline justify-between text-xs">
            <span className="font-medium text-zinc-700">Storage</span>
            <span className="text-zinc-500">{pct.toFixed(0)}%</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-200">
            <div
              className={clsx(
                'h-full rounded-full transition-all',
                pct > 90 ? 'bg-red-500' : 'bg-gradient-to-r from-brand-500 to-violet-500',
              )}
              style={{ width: `${Math.max(pct, 1)}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-zinc-500">
            {formatBytes(user.used_bytes)} of {formatBytes(user.quota_bytes)} used
          </p>
        </div>

        <div className="mt-3 flex items-center gap-3 px-1">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-violet-500 text-sm font-semibold text-white">
            {user.name.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{user.name}</p>
            <p className="truncate text-xs text-zinc-500">{user.email}</p>
          </div>
          <button
            onClick={logout}
            title="Sign out"
            className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
    </aside>
  )
}
