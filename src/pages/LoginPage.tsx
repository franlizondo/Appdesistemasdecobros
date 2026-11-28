import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router'
import { useAuth } from '../context/AuthContext'
import { Button } from '../components/ui'
import { readJSON } from '../lib/storage'

export default function LoginPage() {
  const { session, signIn, loading } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const barName = readJSON<{ bar_name?: string }>('bar.settings', {}).bar_name

  if (!loading && session) return <Navigate to="/" replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const err = await signIn(email, password)
    setBusy(false)
    if (err) setError(err)
  }

  return (
    <div className="flex min-h-dvh items-center justify-center px-5 py-10">
      <form onSubmit={submit} className="card w-full max-w-md p-7 shadow-2xl sm:p-9">
        <img src="/icon.svg" alt="" className="h-16 w-16 rounded-2xl" />
        <h1 className="mt-5 text-3xl font-bold">{barName || 'Bar Gestión'}</h1>
        <p className="mt-1 text-ink-2">Ingresá con tu email y contraseña.</p>
        <label className="mt-7 block">
          <span className="label">Email</span>
          <input className="input" type="email" inputMode="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nombre@ejemplo.com" />
        </label>
        <label className="mt-4 block">
          <span className="label">Contraseña</span>
          <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="mt-4 rounded-xl bg-danger-soft px-4 py-3 font-medium text-danger">{error}</p>}
        <Button type="submit" size="xl" className="mt-7 w-full" loading={busy}>Ingresar</Button>
        <p className="mt-5 text-center text-sm text-ink-3">¿No tenés usuario? Pedíselo al dueño del bar.</p>
      </form>
    </div>
  )
}
