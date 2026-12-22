import { useEffect, useState } from 'react'
import { supabase } from './lib/supabase'
import { cargarCatalogo } from './lib/catalogo'
import Acceso from './pages/Acceso'
import MiCuenta from './pages/MiCuenta'
import Alta from './alta/Alta'
import Recepcion from './recepcion/Recepcion'
import Cursos from './cursos/Cursos'
import HojaEspecial from './especiales/HojaEspecial'
import Reservas from './pages/Reservas'

export default function App() {
  const [session, setSession] = useState(undefined)
  const [catalogo, setCatalogo] = useState(null)
  const [error, setError] = useState(null)
  const [vista, setVista] = useState('cuenta')
  const [rol, setRol] = useState(null)
  const [cambio, setCambio] = useState(null)
  const [para, setPara] = useState(null)
  const [renovar, setRenovar] = useState(null)
  const [origenGrupo, setOrigenGrupo] = useState(null)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    cargarCatalogo().then(setCatalogo).catch(e => setError(e.message))
    return () => data.subscription.unsubscribe()
  }, [])

  // ¿Trabaja en el centro? Entonces ve también el panel de recepción
  useEffect(() => {
    if (!session || !catalogo) return setRol(null)
    supabase.from('personal_centro').select('rol').eq('user_id', session.user.id).eq('centro_id', catalogo.centro.id)
      .maybeSingle().then(({ data }) => {
        setRol(data?.rol ?? null)
        if (data) setVista(v => v === 'cuenta' ? 'recepcion' : v)
      })
  }, [session?.user.id, catalogo])

  // Hoja de un grupo especial (colegios): se abre con un enlace y no necesita cuenta
  const enlace = window.location.pathname.match(/^\/i\/([A-Za-z0-9]+)/)
  if (enlace) return <Marco><HojaEspecial token={enlace[1]} /></Marco>
  if (error) return <Marco><p className="aviso error">No se ha podido cargar el catálogo: {error}</p></Marco>
  if (session === undefined || !catalogo) return <Marco><p className="cargando">Cargando…</p></Marco>
  if (!session) return <Marco><Acceso centro={catalogo.centro} /></Marco>

  return (
    <Marco usuario={session.user} onSalir={() => supabase.auth.signOut()} ancho={vista === 'recepcion'}
      menu={rol && <nav className="menu">
        <button className={vista === 'recepcion' ? 'activo' : ''} onClick={() => setVista('recepcion')}>Recepción</button>
        <button className={vista !== 'recepcion' ? 'activo' : ''} onClick={() => setVista('cuenta')}>Mi cuenta</button>
      </nav>}>
      {vista === 'recepcion' && rol
        ? <Recepcion catalogo={catalogo} user={session.user} />
        : vista === 'reservas'
          ? <Reservas catalogo={catalogo} onVolver={() => setVista('cuenta')} />
        : vista === 'curso'
          ? <Cursos key={origenGrupo || 'nuevo'} catalogo={catalogo} persona={para} origenGrupo={origenGrupo} onTerminar={() => setVista('cuenta')} />
        : ['alta', 'cambio', 'familiar', 'renovar'].includes(vista)
          ? <Alta key={vista} catalogo={catalogo} user={session.user} cambio={vista === 'cambio' ? cambio : null} renovar={vista === 'renovar' ? renovar : null}
              para={vista === 'alta' ? para : null} familiar={vista === 'familiar'}
              onTerminar={() => setVista('cuenta')} />
          : <MiCuenta catalogo={catalogo} user={session.user}
              onNueva={p => { setPara(p); setVista('alta') }}
              onFamiliar={() => setVista('familiar')}
              onCurso={(p, origen = null) => { setPara(p); setOrigenGrupo(origen); setVista('curso') }}
              onRenovar={a => { setRenovar(a); setVista('renovar') }}
              onReservas={() => setVista('reservas')}
              onCambio={a => { setCambio(a); setVista('cambio') }} />}
    </Marco>
  )
}

function Marco({ children, usuario, onSalir, menu, ancho }) {
  return (
    <div className="app">
      <header className="cabecera">
        <div className="marca">
          <img src="/icon.svg" alt="" width="28" height="28" />
          <span>TeseraSport</span>
        </div>
        {menu}
        {usuario && <button className="enlace claro" onClick={onSalir}>Salir</button>}
      </header>
      <main className={`contenido ${ancho ? 'ancho' : ''}`}>{children}</main>
    </div>
  )
}
