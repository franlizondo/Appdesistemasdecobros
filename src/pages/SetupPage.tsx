export default function SetupPage() {
  return (
    <div className="mx-auto max-w-xl px-5 py-12">
      <img src="/icon.svg" alt="" className="h-16 w-16 rounded-2xl" />
      <h1 className="mt-6 text-3xl font-bold">Falta conectar la base de datos</h1>
      <p className="mt-3 text-lg text-ink-2">
        La app está publicada pero todavía no sabe cuál es tu proyecto de Supabase.
      </p>
      <ol className="mt-6 list-decimal space-y-3 pl-6 text-lg">
        <li>Entrá a Vercel → tu proyecto → <b>Settings</b> → <b>Environment Variables</b>.</li>
        <li>Agregá <code className="rounded bg-surface-2 px-1.5">VITE_SUPABASE_URL</code> con la URL del proyecto.</li>
        <li>Agregá <code className="rounded bg-surface-2 px-1.5">VITE_SUPABASE_PUBLISHABLE_KEY</code> con la clave pública (publishable o anon).</li>
        <li>Andá a <b>Deployments</b> → los tres puntitos del último → <b>Redeploy</b>.</li>
      </ol>
      <p className="mt-6 text-ink-3">La guía completa está en el archivo docs/GUIA-INSTALACION.md.</p>
    </div>
  )
}
