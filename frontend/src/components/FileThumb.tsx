import clsx from 'clsx'
import { Play } from 'lucide-react'
import type { FileItem } from '../lib/api'
import { lookOf } from '../lib/format'

export function FileIconBox({ file, className }: { file: FileItem; className?: string }) {
  const { icon: Icon, tint } = lookOf(file.content_type, file.name)
  return (
    <div className={clsx('flex items-center justify-center rounded-lg', tint, className)}>
      <Icon className="size-1/2" strokeWidth={1.5} />
    </div>
  )
}

export function FileThumb({ file }: { file: FileItem }) {
  const isVideo = file.content_type.startsWith('video/')
  if (file.thumbnail_url) {
    return (
      <div className="relative h-full w-full">
        <img
          src={file.thumbnail_url}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover"
        />
        {isVideo && (
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex size-10 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur">
              <Play className="ml-0.5 size-5 fill-current" />
            </span>
          </span>
        )}
      </div>
    )
  }
  return (
    <div className="flex h-full w-full items-center justify-center">
      <FileIconBox file={file} className="size-16" />
    </div>
  )
}
