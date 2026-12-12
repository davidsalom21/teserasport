import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import { cargarCatalogo } from './lib/catalogo'
import Acceso from './pages/Acceso'
import MiCuenta from './pages/MiCuenta'
import Alta from './alta/Alta'

export default function App() {
  const [session, setSession] = useState(undefined)
  const [catalogo, setCatalogo] = useState(null)
  const [error, setError] = useState(null)
  const [vista, setVista] = useState('cuenta')

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    cargarCatalogo().then(setCatalogo).catch(e => setError(e.message))
    return () => data.subscription.unsubscribe()
  }, [])

  if (error) return <Marco><p className="aviso error">No se ha podido cargar el catálogo: {error}</p></Marco>
  if (session === undefined || !catalogo) return <Marco><p className="cargando">Cargando…</p></Marco>
  if (!session) return <Marco><Acceso centro={catalogo.centro} /></Marco>

  return (
    <Marco usuario={session.user} onSalir={() => supabase.auth.signOut()}>
      {vista === 'alta'
        ? <Alta catalogo={catalogo} user={session.user} onTerminar={() => setVista('cuenta')} />
        : <MiCuenta catalogo={catalogo} user={session.user} onNueva={() => setVista('alta')} />}
    </Marco>
  )
}

function Marco({ children, usuario, onSalir }) {
  return (
    <div className="app">
      <header className="cabecera">
        <div className="marca">
          <img src="/icon.svg" alt="" width="28" height="28" />
          <span>TeseraSport</span>
        </div>
        {usuario && <button className="enlace claro" onClick={onSalir}>Salir</button>}
      </header>
      <main className="contenido">{children}</main>
    </div>
  )
}
