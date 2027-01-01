import { Navigate, Route, Routes } from 'react-router-dom'
import type { ReactNode } from 'react'
import { Spinner } from './components/ui'
import { useAuth } from './lib/auth'
import { AuthPage } from './pages/AuthPage'
import { DrivePage } from './pages/DrivePage'
import { SharePage } from './pages/SharePage'

function Private({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading)
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner className="size-7" />
      </div>
    )
  return user ? children : <Navigate to="/login" replace />
}

function Public({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  if (loading) return null
  return user ? <Navigate to="/" replace /> : children
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Public><AuthPage mode="login" /></Public>} />
      <Route path="/register" element={<Public><AuthPage mode="register" /></Public>} />
      <Route path="/s/:token" element={<SharePage />} />
      <Route path="/" element={<Private><DrivePage view="browse" /></Private>} />
      <Route path="/folder/:folderId" element={<Private><DrivePage view="browse" /></Private>} />
      <Route path="/recent" element={<Private><DrivePage view="recent" /></Private>} />
      <Route path="/trash" element={<Private><DrivePage view="trash" /></Private>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
