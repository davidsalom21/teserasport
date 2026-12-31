import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

// Conexión con AquaCurs: avisos que llegan de los monitores y de coordinación, y estado de los envíos
const TIPO = { baja: 'Aviso de baja', baja_duda: 'Baja? (revisar)', cambio_grupo: 'Cambio de grupo' }
const DIA = { dl: 'lunes', dm: 'martes', dx: 'miércoles', dj: 'jueves', dv: 'viernes', ds: 'sábado' }
const dias = d => Array.isArray(d) && d.length ? ` (solo ${d.map(x => DIA[x] || x).join(' y ')})` : ''
const cuando = t => t ? new Date(t).toLocaleString('es-ES', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''

export default function AquaCurs({ catalogo, onCambio }) {
  const [centro, setCentro] = useState(null)
  const [avisos, setAvisos] = useState(null)
  const [cola, setCola] = useState([])
  const [verCerrados, setVerCerrados] = useState(false)
  const [ocupado, setOcupado] = useState(null)
  const [msg, setMsg] = useState(null)

  async function cargar() {
    const [c, a, q] = await Promise.all([
      supabase.from('centros').select('id, aquacurs_conexion, aquacurs_sync_at, aquacurs_avisos_at').eq('id', catalogo.centro.id).single(),
      supabase.from('avisos_aquacurs').select('*, personas(nombre, apellido1), inscripciones(fecha_inicio, grupos(codigo, nivel))')
        .eq('centro_id', catalogo.centro.id).order('created_at', { ascending: false }).limit(200),
      supabase.from('aquacurs_pendientes').select('persona_id, at, intentos, error, personas(nombre, apellido1)')
        .eq('centro_id', catalogo.centro.id).order('at'),
    ])
    if (c.error || a.error || q.error) return setMsg({ error: (c.error || a.error || q.error).message })
    setCentro(c.data); setAvisos(a.data); setCola(q.data)
    onCambio?.(a.data.filter(x => !x.resuelto_at).length)
  }
  useEffect(() => { cargar() }, [])

  async function accion(id, fn, args, ok) {
    setOcupado(id); setMsg(null)
    const { error } = await supabase.rpc(fn, args)
    setOcupado(null)
    if (error) return setMsg({ error: error.message })
    if (ok) setMsg({ ok })
    cargar()
  }

  async function interruptor() {
    const encender = !centro.aquacurs_conexion
    if (!confirm(encender
      ? 'Al encender, TeseraSport manda a AquaCurs todos sus alumnos de cursos de esta temporada y, desde entonces, cada alta, cambio y baja. Hazlo solo cuando TeseraSport sustituya a DeporVision y la importación de DeporVision en AquaCurs deje de usarse. ¿Encender?'
      : '¿Apagar la conexión? AquaCurs dejará de recibir altas y bajas, y aquí no llegarán avisos.')) return
    setOcupado('conexion'); setMsg(null)
    const { data, error } = await supabase.rpc('conexion_aquacurs', { p_centro: catalogo.centro.id, p_activa: encender })
    setOcupado(null)
    if (error) return setMsg({ error: error.message })
    setMsg({ ok: encender ? `Conexión encendida. ${data} alumnos en cola para AquaCurs (se mandan en menos de 15 minutos).` : 'Conexión apagada.' })
    cargar()
  }

  if (!avisos) return <p className="cargando">{msg?.error || 'Cargando…'}</p>
  const abiertos = avisos.filter(a => !a.resuelto_at)
  const cerrados = avisos.filter(a => a.resuelto_at)
  const errores = cola.filter(q => q.error)

  return (
    <div className="aquacurs">
      <div className="ficha-cabecera">
        <h1>AquaCurs</h1>
        <span className={`etiqueta ${centro.aquacurs_conexion ? 'verde' : 'gris'}`}>{centro.aquacurs_conexion ? 'Conexión encendida' : 'Conexión apagada'}</span>
      </div>
      <p className="detalle">
        {centro.aquacurs_conexion
          ? 'Las altas, cambios y bajas de cursos pasan solas a AquaCurs cada 15 minutos, y aquí llegan los avisos de los monitores y los cambios de grupo de coordinación.'
          : 'Ahora solo se leen de AquaCurs las plazas ocupadas y el nivel recomendado. Las altas y bajas no pasan a AquaCurs mientras DeporVision siga siendo el programa de la piscina.'}
        {centro.aquacurs_sync_at && ` Última sincronización: ${cuando(centro.aquacurs_sync_at)}.`}
      </p>
      <button className="boton secundario pequeno" disabled={ocupado === 'conexion'} onClick={interruptor}>
        {centro.aquacurs_conexion ? 'Apagar la conexión' : 'Encender la conexión'}</button>

      {msg?.error && <p className="aviso error">{msg.error}</p>}
      {msg?.ok && <p className="aviso azul">{msg.ok}</p>}

      <CargaInicial conexion={centro.aquacurs_conexion} onHecho={cargar} />

      {centro.aquacurs_conexion && (cola.length > 0 || errores.length > 0) && (
        <section className="tarjeta">
          <h2>Pendiente de enviar a AquaCurs</h2>
          <p className="nota">{cola.length - errores.length} esperando el próximo envío.</p>
          {errores.map(q => <p key={q.persona_id} className="aviso naranja">
            <strong>{q.personas?.nombre} {q.personas?.apellido1}</strong>: {q.error}{q.intentos >= 5 ? ' (no se vuelve a intentar: avisa a quien mantiene la app)' : ''}</p>)}
        </section>
      )}

      <h2>Avisos por revisar{abiertos.length ? ` (${abiertos.length})` : ''}</h2>
      {!abiertos.length && <p className="nota">No hay avisos pendientes.</p>}
      <div className="tabla">
        {abiertos.map(a => <Aviso key={a.id} a={a} ocupado={ocupado === a.id} accion={accion} />)}
      </div>

      {cerrados.length > 0 && <>
        <button className="enlace" onClick={() => setVerCerrados(v => !v)}>{verCerrados ? 'Ocultar' : 'Ver'} los últimos avisos cerrados ({cerrados.length})</button>
        {verCerrados && <div className="tabla">
          {cerrados.slice(0, 50).map(a => (
            <div key={a.id} className="tabla-fila estatica apagada">
              <span className="col-nombre"><strong>{a.personas ? `${a.personas.nombre} ${a.personas.apellido1}` : a.nombre}</strong><small>{TIPO[a.tipo]} · {cuando(a.created_at)}</small></span>
              <span className="col-producto">{a.resolucion}<small>{cuando(a.resuelto_at)}</small></span>
            </div>
          ))}
        </div>}
      </>}
    </div>
  )
}

function Aviso({ a, ocupado, accion }) {
  const d = a.detalle || {}
  const nombre = a.personas ? `${a.personas.nombre} ${a.personas.apellido1}` : a.nombre
  const grupo = a.inscripciones?.grupos
  // Normativa 24.9: los cambios de curso se hacen durante el primer mes del servicio
  const ini = a.inscripciones?.fecha_inicio
  const tarde = a.tipo === 'cambio_grupo' && ini && (() => { const l = new Date(ini + 'T12:00'); l.setMonth(l.getMonth() + 1); return new Date(d.at || a.created_at) > l })()
  return (
    <div className="tabla-fila estatica aviso-aquacurs">
      <span className="col-nombre">
        <strong>{nombre}</strong>
        <small>{TIPO[a.tipo]} · {cuando(a.tipo === 'cambio_grupo' ? d.at : d.at || a.created_at)}</small>
      </span>
      <span className="col-producto">
        {a.tipo === 'cambio_grupo'
          ? <>De <strong>{d.de_codi || '—'}</strong>{dias(d.de_dies)} a <strong>{d.a_codi || '—'}</strong>{dias(d.a_dies)}<small>Hecho en AquaCurs por {d.per || 'coordinación'}</small>
            {tarde && <small className="error-texto">Fuera del primer mes del curso (normativa 24.9): confirma con coordinación que está supervisado.</small>}</>
          : <>{grupo ? `${grupo.nivel} · ${grupo.codigo}` : d.codi}<small>{d.per || 'Un monitor'}: {a.tipo === 'baja_duda' ? 'no lo reconoce o hace tiempo que no viene; ¿sigue apuntado?' : d.motiu || 'avisa de que se ha dado de baja'}</small></>}
        {!a.persona_id && <span className="etiqueta naranja">No está enlazado con nadie de TeseraSport</span>}
      </span>
      <span className="col-extra acciones-aviso">
        {a.tipo === 'cambio_grupo' && a.inscripcion_id &&
          <button className="boton pequeno" disabled={ocupado} onClick={() => accion(a.id, 'aplicar_cambio_aquacurs', { p_aviso: a.id }, `Cambio aplicado: ${nombre} pasa a ${d.a_codi}.`)}>Aplicar en TeseraSport</button>}
        {a.tipo !== 'cambio_grupo' && a.inscripcion_id &&
          <button className="boton pequeno" disabled={ocupado} onClick={() => accion(a.id, 'baja_desde_aviso_aquacurs', { p_aviso: a.id }, `Baja abierta: está en Solicitudes para confirmar la fecha.`)}>Abrir la baja del curso</button>}
        <button className="boton secundario pequeno" disabled={ocupado}
          onClick={() => (a.tipo !== 'cambio_grupo' || confirm(`¿No aplicar el cambio? En AquaCurs ${nombre} volverá a su grupo de TeseraSport.`)) && accion(a.id, 'resolver_aviso_aquacurs', { p_aviso: a.id, p_resolucion: a.tipo === 'cambio_grupo' ? 'No se aplica' : 'Sigue apuntado' },
            a.tipo === 'cambio_grupo' ? 'Cerrado. AquaCurs volverá a tener su grupo de TeseraSport en el próximo envío.' : 'Cerrado. Díselo a coordinación para que quite el aviso en AquaCurs.')}>
          {a.tipo === 'cambio_grupo' ? 'No aplicar' : 'Sigue apuntado'}</button>
      </span>
    </div>
  )
}

// Carga inicial: los alumnos que hoy están en AquaCurs pasan a TeseraSport (fichas sin cuenta + cursos)
function CargaInicial({ conexion, onHecho }) {
  const [abierta, setAbierta] = useState(false)
  const [res, setRes] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState(null)

  async function llamar(aplicar) {
    if (aplicar && !confirm(`Se crearán ${res.fichas_nuevas} fichas y ${res.inscripciones_nuevas} cursos, y se encenderá la conexión con AquaCurs. Hazlo el día que TeseraSport sustituya a DeporVision. ¿Seguir?`)) return
    setOcupado(true); setError(null)
    const { data, error } = await supabase.functions.invoke('carga-aquacurs', { body: { aplicar } })
    setOcupado(false)
    if (error || data?.error) {
      let m = data?.error || error.message
      try { m = (await error.context.json()).error || m } catch { /* sin detalle */ }
      return setError(m)
    }
    setRes(data)
    if (aplicar) onHecho()
  }

  if (!abierta) return (
    <p className="nota"><button className="enlace" onClick={() => setAbierta(true)}>Carga inicial de alumnos desde AquaCurs</button>
      {' '}(se hace una vez, el día del cambio)</p>
  )
  const sinGrupo = res ? Object.entries(res.grupos_no_encontrados || {}) : []
  return (
    <section className="tarjeta">
      <h2>Carga inicial desde AquaCurs</h2>
      <p className="detalle">Pasa a TeseraSport los alumnos que hoy están en AquaCurs, con sus cursos. Se crean como fichas sin cuenta;
        los hermanos con el mismo correo van en la misma familia. Cuando la familia se registra con ese correo, los ve en su cuenta.
        Los que ya estaban en TeseraSport no se repiten.</p>
      {!res?.aplicado && <button className="boton secundario" disabled={ocupado} onClick={() => llamar(false)}>{ocupado && !res ? 'Leyendo AquaCurs…' : res ? 'Volver a leer' : 'Ver qué se cargaría (no cambia nada)'}</button>}
      {error && <p className="aviso error">{error}</p>}
      {res && <>
        <div className="resumen">
          <div className="fila"><span>Alumnos en AquaCurs (sin contar los que ya son de TeseraSport)</span><strong>{res.alumnos}</strong></div>
          <div className="fila"><span>Fichas nuevas</span><strong>{res.fichas_nuevas}</strong></div>
          <div className="fila"><span>Ya estaban en TeseraSport (se enlazan)</span><strong>{res.ya_estaban}</strong></div>
          <div className="fila"><span>Cursos nuevos</span><strong>{res.inscripciones_nuevas}</strong></div>
          {res.aplicado && <div className="fila"><span>Familias nuevas</span><strong>{res.familias_nuevas}</strong></div>}
          <div className="fila"><span>Nombres que conviene revisar</span><strong>{res.nombres_a_revisar}</strong></div>
          {res.sin_fecha > 0 && <div className="fila"><span>Sin fecha de nacimiento</span><strong>{res.sin_fecha}</strong></div>}
        </div>
        {res.nombres_a_revisar > 0 && <details>
          <summary>Nombres a revisar: AquaCurs guarda el nombre junto y aquí se separa en nombre y apellidos</summary>
          <div className="tabla">{res.muestra_nombres.map(x => (
            <div key={x.codusu} className="tabla-fila estatica"><span className="col-nombre"><strong>{x.nom}</strong><small>Código {x.codusu}</small></span>
              <span className="col-producto">Nombre: {x.nombre} · Apellidos: {[x.apellido1, x.apellido2].filter(Boolean).join(' ')}</span></div>))}</div>
          <p className="nota">Se cargan así y salen marcados en la ficha para corregirlos.</p>
        </details>}
        {sinGrupo.length > 0 && <p className="aviso naranja">Grupos de AquaCurs que no existen en TeseraSport (esos cursos no se cargan): {sinGrupo.map(([k, v]) => `${k} (${v})`).join(', ')}.</p>}
        {res.errores?.length > 0 && <div className="aviso naranja"><p><strong>{res.errores.length} avisos</strong></p>
          {res.errores.slice(0, 30).map((e, i) => <p key={i}>{e.nom}{e.grupo ? ` · ${e.grupo}` : ''}: {e.error}</p>)}</div>}
        {res.aplicado
          ? <p className="aviso azul">Carga hecha y conexión encendida.{res.sincronizacion?.envio ? ` Enviados a AquaCurs: ${res.sincronizacion.envio.enviados}.` : ' AquaCurs lo recibirá en menos de 15 minutos.'}</p>
          : !conexion
            ? <button className="boton" disabled={ocupado || !res.fichas_nuevas && !res.inscripciones_nuevas} onClick={() => llamar(true)}>{ocupado ? 'Cargando…' : 'Cargar y encender la conexión'}</button>
            : <button className="boton" disabled={ocupado || !res.fichas_nuevas && !res.inscripciones_nuevas} onClick={() => llamar(true)}>{ocupado ? 'Cargando…' : 'Cargar los que faltan'}</button>}
      </>}
      <button className="enlace" onClick={() => setAbierta(false)}>Cerrar</button>
    </section>
  )
}
