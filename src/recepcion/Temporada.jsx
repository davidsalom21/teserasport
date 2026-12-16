import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { fecha } from '../lib/catalogo'

// Preparar y abrir la temporada siguiente (renovaciones de junio)
export default function Temporada({ catalogo }) {
  const actual = catalogo.temporada
  const sig = catalogo.proxima?.temporada
  const y = Number(actual.inicio.slice(0, 4)) + 1
  const [nueva, setNueva] = useState({ nombre: `${y}-${y + 1}`, inicio: `${y}-09-01`, fin: `${y + 1}-07-31` })
  const [fechas, setFechas] = useState(sig ? { renovacion_desde: sig.renovacion_desde || '', apertura_general: sig.apertura_general || '' } : null)
  const [porcentaje, setPorcentaje] = useState('')
  const [cuenta, setCuenta] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [msg, setMsg] = useState(null)

  useEffect(() => {
    if (!sig) return
    ;(async () => {
      const [g, r] = await Promise.all([
        supabase.from('grupos').select('id', { count: 'exact', head: true }).eq('temporada_id', sig.id),
        supabase.from('solicitudes').select('tipo, estado, grupos!inner(temporada_id)').eq('grupos.temporada_id', sig.id).neq('estado', 'rechazada'),
      ])
      const { data: ab } = await supabase.from('solicitudes').select('id, productos!inner(temporada_id)').eq('productos.temporada_id', sig.id).neq('estado', 'rechazada')
      setCuenta({ grupos: g.count ?? 0, cursos: (r.data || []).length, abonos: (ab || []).length })
    })()
  }, [sig?.id])

  async function hacer(fn, ok) {
    setOcupado(true); setMsg(null)
    const { data, error } = await fn()
    setOcupado(false)
    if (error) return setMsg({ error: error.message })
    if (ok) setMsg({ ok: typeof ok === 'function' ? ok(data) : ok })
    return data
  }
  const recargar = () => window.location.reload()

  if (!sig) return (
    <div>
      <h1>Temporada siguiente</h1>
      <p className="entradilla">Ahora estáis en la temporada <strong>{actual.nombre}</strong>. Para las renovaciones de junio,
        prepara la siguiente: se copian los cursos, los grupos, los abonos, los descuentos y los precios de esta temporada, y luego cambias lo que haga falta.
        No la verá nadie hasta que la publiques.</p>
      <div className="tarjeta formulario">
        <label>Nombre<input value={nueva.nombre} onChange={e => setNueva({ ...nueva, nombre: e.target.value })} /></label>
        <label>Empieza<input type="date" value={nueva.inicio} onChange={e => setNueva({ ...nueva, inicio: e.target.value })} /></label>
        <label>Acaba<input type="date" value={nueva.fin} onChange={e => setNueva({ ...nueva, fin: e.target.value })} /></label>
        {msg?.error && <p className="aviso error">{msg.error}</p>}
        <button className="boton" disabled={ocupado} onClick={async () => {
          const r = await hacer(() => supabase.rpc('preparar_temporada', { p_centro: catalogo.centro.id, p_nombre: nueva.nombre, p_inicio: nueva.inicio, p_fin: nueva.fin }))
          if (r) recargar()
        }}>{ocupado ? 'Preparando…' : `Preparar la temporada ${nueva.nombre}`}</button>
      </div>
    </div>
  )

  const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })
  const fase = !sig.publicada ? 'Sin publicar: solo la ve recepción'
    : !sig.renovacion_desde || hoy < sig.renovacion_desde ? `Publicada. Las renovaciones empiezan el ${fecha(sig.renovacion_desde)}`
    : !sig.apertura_general || hoy < sig.apertura_general ? 'Días de renovación: solo los alumnos actuales, en su mismo grupo'
    : 'Abierta a todo el mundo'

  return (
    <div>
      <h1>Temporada {sig.nombre}</h1>
      <p className="entradilla">Del {fecha(sig.inicio)} al {fecha(sig.fin)}. <strong>{fase}.</strong></p>
      {cuenta && <p className="nota">{cuenta.grupos} grupos · {cuenta.cursos} inscripciones a cursos · {cuenta.abonos} renovaciones de abono</p>}

      <section className="tarjeta formulario">
        <h2>Fechas</h2>
        <label>Empiezan las renovaciones
          <input type="date" value={fechas.renovacion_desde} onChange={e => setFechas({ ...fechas, renovacion_desde: e.target.value })} />
          <small>Desde este día se pueden renovar los abonos, y los alumnos de cursos pueden reservar plaza en su mismo grupo.</small>
        </label>
        <label>Se abren las plazas para todos
          <input type="date" value={fechas.apertura_general} onChange={e => setFechas({ ...fechas, apertura_general: e.target.value })} />
          <small>Desde este día se puede apuntar cualquiera, también los que cambian de nivel según el diploma.</small>
        </label>
        <div className="acciones">
          <button className="boton" disabled={ocupado} onClick={() => hacer(() => supabase.from('temporadas')
            .update({ renovacion_desde: fechas.renovacion_desde || null, apertura_general: fechas.apertura_general || null }).eq('id', sig.id).select('id').single(), 'Fechas guardadas').then(r => r && recargar())}>Guardar fechas</button>
          <button className={`boton ${sig.publicada ? 'secundario' : ''}`} disabled={ocupado} onClick={() => hacer(() => supabase.from('temporadas')
            .update({ publicada: !sig.publicada }).eq('id', sig.id).select('id').single()).then(r => r && recargar())}>
            {sig.publicada ? 'Despublicar' : 'Publicar'}</button>
        </div>
      </section>

      <section className="tarjeta formulario">
        <h2>Precios</h2>
        <p className="detalle">Se han copiado los precios de {actual.nombre}. Si la ordenanza los sube, puedes subirlos todos de golpe
          (abonos, packs y cursos), redondeando al céntimo.</p>
        <label>Subir un (%)<input type="number" step="0.1" value={porcentaje} onChange={e => setPorcentaje(e.target.value)} placeholder="Ej. 3" /></label>
        <button className="boton secundario" disabled={ocupado || !porcentaje} onClick={() => {
          if (!confirm(`¿Subir un ${porcentaje} % todos los precios de ${sig.nombre}?`)) return
          hacer(() => supabase.rpc('subir_precios_temporada', { p_temporada: sig.id, p_porcentaje: Number(porcentaje) }), n => `${n} precios actualizados`)
            .then(() => setPorcentaje(''))
        }}>Aplicar</button>
      </section>

      {msg?.error && <p className="aviso error">{msg.error}</p>}
      {msg?.ok && <p className="aviso ok">{msg.ok}</p>}
      <p className="nota">Los grupos de {sig.nombre} se editan en la pestaña Grupos. El 1 de septiembre la temporada pasa a ser la activa sola.</p>
    </div>
  )
}
