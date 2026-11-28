import { lazy, Suspense, type ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { AuthProvider, useAuth } from './context/AuthContext'
import { AppProvider, useApp } from './context/AppContext'
import { ToastProvider } from './context/ToastContext'
import { Layout } from './components/Layout'
import { OutboxRunner } from './components/OutboxRunner'
import { Loading } from './components/ui'
import { supabaseConfigured } from './lib/supabase'
import LoginPage from './pages/LoginPage'
import SetupPage from './pages/SetupPage'
import OpenOrdersPage from './pages/OpenOrdersPage'
import OrderEditorPage from './pages/OrderEditorPage'
import OrderDetailPage from './pages/OrderDetailPage'
import KitchenPage from './pages/KitchenPage'
import CashClosePage from './pages/CashClosePage'
import SettingsPage from './pages/SettingsPage'

const MenuPage = lazy(() => import('./pages/MenuPage'))
const SuppliesPage = lazy(() => import('./pages/SuppliesPage'))
const ExpensesPage = lazy(() => import('./pages/ExpensesPage'))
const DashboardPage = lazy(() => import('./pages/DashboardPage'))
const HistoryPage = lazy(() => import('./pages/HistoryPage'))
const PublicOrderPage = lazy(() => import('./pages/PublicOrderPage'))
const PublicOrderStatusPage = lazy(() => import('./pages/PublicOrderPage').then((m) => ({ default: m.PublicOrderStatusPage })))

function Protected({ children, owner = false, bare = false }: { children: ReactNode; owner?: boolean; bare?: boolean }) {
  const { session, profile, loading, isOwner, profileError, signOut } = useAuth()
  if (loading) return <Loading text="Abriendo…" />
  if (!session) return <Navigate to="/login" replace />
  if (!profile) {
    return (
      <div className="mx-auto max-w-md p-8 text-center">
        <p className="text-lg font-semibold">No se pudo cargar tu usuario</p>
        <p className="mt-2 text-ink-2">{profileError ?? 'Revisá la conexión.'}</p>
        <button className="mt-6 text-accent underline" onClick={() => void signOut()}>Salir</button>
      </div>
    )
  }
  if (!profile.active) {
    return (
      <div className="mx-auto max-w-md p-8 text-center">
        <p className="text-lg font-semibold">Tu usuario está desactivado</p>
        <p className="mt-2 text-ink-2">Hablá con el dueño del bar.</p>
        <button className="mt-6 text-accent underline" onClick={() => void signOut()}>Salir</button>
      </div>
    )
  }
  if (owner && !isOwner) return <Navigate to="/caja" replace />
  const content = <Suspense fallback={<Loading />}>{children}</Suspense>
  return bare ? content : <Layout>{content}</Layout>
}

function Home() {
  const { isOwner, session, loading } = useAuth()
  const { device } = useApp()
  if (loading) return <Loading />
  if (!session) return <Navigate to="/login" replace />
  if (device.mode === 'cocina') return <Navigate to="/cocina" replace />
  return <Navigate to={isOwner ? '/panel' : '/caja'} replace />
}

function KitchenRoute() {
  const { device } = useApp()
  return (
    <Protected bare={device.mode === 'cocina'}>
      <KitchenPage fullscreen={device.mode === 'cocina'} />
    </Protected>
  )
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/pedir" element={<Suspense fallback={<Loading />}><PublicOrderPage /></Suspense>} />
      <Route path="/pedir/:id" element={<Suspense fallback={<Loading />}><PublicOrderStatusPage /></Suspense>} />
      <Route path="/caja" element={<Protected><OpenOrdersPage /></Protected>} />
      <Route path="/caja/nuevo" element={<Protected><OrderEditorPage /></Protected>} />
      <Route path="/caja/pedido/:id" element={<Protected><OrderDetailPage /></Protected>} />
      <Route path="/caja/pedido/:id/agregar" element={<Protected><OrderEditorPage /></Protected>} />
      <Route path="/cocina" element={<KitchenRoute />} />
      <Route path="/cierre" element={<Protected><CashClosePage /></Protected>} />
      <Route path="/ajustes" element={<Protected><SettingsPage /></Protected>} />
      <Route path="/panel" element={<Protected owner><DashboardPage /></Protected>} />
      <Route path="/menu" element={<Protected owner><MenuPage /></Protected>} />
      <Route path="/insumos" element={<Protected owner><SuppliesPage /></Protected>} />
      <Route path="/gastos" element={<Protected owner><ExpensesPage /></Protected>} />
      <Route path="/historial" element={<Protected owner><HistoryPage /></Protected>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default function App() {
  if (!supabaseConfigured) return <SetupPage />
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <AppProvider>
            <OutboxRunner />
            <AppRoutes />
          </AppProvider>
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  )
}
