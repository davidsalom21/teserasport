import { useEffect, useState } from 'react'
import { supabase, avisar } from '../lib/supabase'
import { euros, fecha, faseProxima } from '../lib/catalogo'
import Vincular from './Vincular'
import Corregir from './Corregir'
import Baja from './Baja'
import Resguardo from './Resguardo'
import BajaCurso from './BajaCurso'
import { grupoTexto, conDias } from '../lib/cursos'
import { Permisos } from '../lib/consentimientos'
import { edadEn } from '../lib/catalogo'

const ESTADOS = {
  borrador: ['Sin enviar', 'gris'],
  enviada: ['Enviada', 'azul'],
  en_revision: ['En revisión', 'azul'],
  requiere_correccion: ['Hay que corregir algo', 'naranja'],
  aprobada: ['Aprobada: pasa a recoger tu pulsera', 'verde'],
  rechazada: ['Rechazada', 'rojo'],
  completada: ['Completada', 'verde'],
  anulada: ['Anulada', 'gris'],
}
const TIPOS = { alta: 'Alta', baja: 'Baja', cambio: 'Cambio de abono', renovacion: 'Renovación', curso: 'Curso', baja_curso: 'Baja de curso' }
const ABIERTAS = ['borrador', 'enviada', 'en_revision', 'requiere_correccion', 'aprobada']
const hoy = new Date().toISOString().slice(0, 10)

export default function MiCuenta({ user, catalogo, onNueva, onCambio, onFamiliar, onCurso, onRenovar, onReservas }) {
  const fase = faseProxima(catalogo)
  const proxima = catalogo.proxima?.temporada
  const [persona, setPersona] = useState(null)      // titular de la cuenta
  const [familia, setFamilia] = useState([])         // titular + familiares
  const [elegida, setElegida] = useState(null)
  const [solicitudes, setSolicitudes] = useState(null)
  const [abonos, setAbonos] = useState([])
  const [inscripciones, setInscripciones] = useState([])
  const [vinculando, setVinculando] = useState(false)
  const [baja, setBaja] = useState(null)
  const [bajaCurso, setBajaCurso] = useState(null)
  const [resguardo, setResguardo] = useState(null)
  const [version, setVersion] = useState(0)
  const [gruposNuevos, setGruposNuevos] = useState([])
  const recargar = () => setVersion(v => v + 1)
  const [porReclamar, setPorReclamar] = useState(0)
  const [anulando, setAnulando] = useState(null)
  async function anular(s, pregunta) {
    if (!s || !confirm(pregunta)) return
    setAnulando(s.id)
    const { error } = await supabase.rpc('anular_solicitud', { p_solicitud: s.id })
    setAnulando(null)
    if (error) return alert(error.message)
    avisar(s.id)
    recargar()
  }
  // La baja confirmada de un abono o de un curso (la más reciente)
  const bajaDe = (campo, id, tipo) => (solicitudes || []).filter(s => s[campo] === id && s.tipo === tipo && s.estado === 'completada')
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0]

  useEffect(() => {
    (async () => {
      const { data: todas } = await supabase.from('personas').select('*')
        .or(`auth_user_id.eq.${user.id},gestionada_por.eq.${user.id}`).order('created_at')
      const p = (todas || []).find(x => x.auth_user_id === user.id) || null
      setPersona(p)
      setFamilia(p ? [p, ...todas.filter(x => x.id !== p.id)] : [])
      if (!p) return setSolicitudes([])
      supabase.rpc('hijos_por_reclamar').then(({ data }) => setPorReclamar(data || 0))
      const ids = todas.map(x => x.id)
      const { data } = await supabase.from('solicitudes')
        .select('*, productos(nombre, temporalidad, temporada_id), bonificaciones(nombre, codigo, documento_requerido), abono:abonos!solicitudes_abono_id_fkey(fin_periodo, productos(nombre, temporalidad)), grupo:grupos(nivel, dias, hora_inicio, hora_fin, temporalidad, temporada_id)')
        .in('persona_id', ids).order('created_at', { ascending: false })
      setSolicitudes((data || []).map(s => ({ ...s, grupo: conDias(s.grupo, s.dias) })))
      const { data: ab } = await supabase.from('abonos').select('*, productos(nombre, temporalidad, tipo, usos_libres)')
        .in('persona_id', ids).neq('estado', 'baja').order('fecha_inicio')
      setAbonos((ab || []).filter(a => !a.baja_efecto || a.baja_efecto >= hoy))
      const { data: ins } = await supabase.from('inscripciones').select('*, grupos(nivel, dias, hora_inicio, hora_fin, temporalidad, temporada_id)')
        .in('persona_id', ids).neq('estado', 'baja').order('fecha_inicio')
      setInscripciones((ins || []).map(i => ({ ...i, grupos: conDias(i.grupos, i.dias, i.temporalidad) })))
      if (fase && ins?.length) {   // grupos de la temporada siguiente que vienen de los suyos
        const { data: gn } = await supabase.from('grupos').select('id, origen_id').eq('temporada_id', proxima.id)
          .in('origen_id', ins.map(i => i.grupo_id))
        setGruposNuevos(gn || [])
      }
    })()
  }, [user.id, version])

  if (!solicitudes) return <p className="cargando">Cargando…</p>
  if (vinculando) return <Vincular onHecho={() => { setVinculando(false); recargar() }} onCancelar={() => setVinculando(false)} />
  if (baja) return <Baja abono={baja} persona={{ id: baja.persona_id }} onHecho={s => { setBaja(null); recargar(); setResguardo(s) }} onCancelar={() => setBaja(null)} />
  if (bajaCurso) return <BajaCurso inscripcion={bajaCurso} nombre={familia.find(f => f.id === bajaCurso.persona_id && f.id !== persona?.id)?.nombre}
    onHecho={s => { setBajaCurso(null); recargar(); setResguardo(s) }} onCancelar={() => setBajaCurso(null)} />
  if (resguardo) return <Resguardo solicitudId={resguardo} centro={catalogo.centro} onVolver={() => setResguardo(null)} />

  if (!persona) return (
    <div className="vacio">
      <h1>Bienvenido</h1>
      <p className="entradilla">¿Es la primera vez que te apuntas o ya eres abonado de la piscina?</p>
      <div className="dos-botones">
        <button className="boton" onClick={() => onNueva(null)}>Es la primera vez</button>
        <button className="boton secundario" onClick={() => setVinculando(true)}>Ya soy abonado</button>
      </div>
    </div>
  )

  const actual = familia.find(f => f.id === elegida) || persona
  const susAbonos = abonos.filter(a => a.persona_id === actual.id)
  const susSolicitudes = solicitudes.filter(x => x.persona_id === actual.id)
  const susCursos = inscripciones.filter(i => i.persona_id === actual.id)

  if (familia.length === 1 && !solicitudes.length && !abonos.length) return (
    <div className="vacio">
      <h1>Hola, {persona.nombre}</h1>
      {porReclamar > 0 && <HijosEncontrados n={porReclamar} onHecho={() => { setPorReclamar(0); recargar() }} />}
      <p className="entradilla">Todavía no tienes ningún abono. Te llevará unos cinco minutos.</p>
      <button className="boton" onClick={() => onNueva(persona)}>Empezar mi alta</button>
      <p className="nota">¿Vienes a apuntar a tus hijos? <button className="enlace" onClick={onFamiliar}>Añade un familiar</button></p>
    </div>
  )

  return (
    <div>
      <h1>Hola, {persona.nombre}</h1>
      {porReclamar > 0 && <HijosEncontrados n={porReclamar} onHecho={() => { setPorReclamar(0); recargar() }} />}
      {abonos.some(a => a.packs?.length || a.productos?.tipo === 'todo_incluido') && (
        <div className="aviso azul reservar-act">
          <p><strong>Actividades dirigidas.</strong> Reserva tu plaza en sala, box o spinning hasta con dos días de antelación.</p>
          <button className="boton" onClick={onReservas}>Reservar actividades</button>
        </div>
      )}
      <div className="familia">
        {familia.map(f => (
          <button key={f.id} className={f.id === actual.id ? 'activo' : ''} onClick={() => setElegida(f.id)}>
            {f.id === persona.id ? 'Yo' : f.nombre}
          </button>
        ))}
        <button className="anadir" onClick={onFamiliar}>+ Familiar</button>
      </div>
      {actual.id !== persona.id && <p className="nota">Gestionas a {actual.nombre} desde tu cuenta{actual.relacion ? ` (${actual.relacion})` : ''}.</p>}
      {!susAbonos.length && !susSolicitudes.length && !susCursos.length && (
        <div className="tarjeta vacio-peq">
          <p>{actual.id === persona.id ? 'Todavía no tienes ningún abono.' : `${actual.nombre} todavía no tiene ningún abono.`}</p>
          <div className="dos-botones">
            <button className="boton" onClick={() => onNueva(actual)}>Hacerse abonado</button>
            <button className="boton secundario" onClick={() => onCurso(actual)}>Apuntar a un curso o actividad</button>
          </div>
        </div>
      )}
      {susCursos.map(i => (
        <article key={i.id} className="tarjeta abono curso-card">
          {(() => {
            const nuevo = gruposNuevos.find(g => g.origen_id === i.grupo_id)
            if (!nuevo || i.grupos.temporada_id === proxima?.id) return null
            // Ya renovado: plaza en su grupo nuevo o en uno del nivel recomendado de la temporada siguiente
            const vale = (gid, nivel, temp) => gid === nuevo.id || (temp === proxima?.id && nivel && nivel === actual.nivel_recomendado)
            const yaEsta = inscripciones.some(x => x.persona_id === i.persona_id && vale(x.grupo_id, x.grupos?.nivel, x.grupos?.temporada_id))
              || solicitudes.some(s => s.persona_id === i.persona_id && s.grupo_id && vale(s.grupo_id, s.grupo?.nivel, s.grupo?.temporada_id) && !['rechazada', 'anulada'].includes(s.estado))
            const cambia = actual.nivel_recomendado && actual.nivel_recomendado !== i.grupos.nivel
            return yaEsta
              ? <p className="aviso ok">Plaza para {proxima.nombre} reservada.</p>
              : <div className="aviso azul renovar">
                  <p><strong>Renovación {proxima.nombre}.</strong> {cambia ? `El monitor recomienda pasar a ${actual.nivel_recomendado}. ` : ''}{fase === 'renovacion'
                    ? `Hasta el ${fecha(proxima.apertura_general)} tienes preferencia para reservar plaza en ${cambia ? 'un grupo de ese nivel o en este mismo grupo' : 'este mismo grupo'}. Después se abre para todos.`
                    : 'Ya se ha abierto para todos: reserva cuanto antes si quieres seguir en este grupo.'}</p>
                  <button className="boton" onClick={() => onCurso(actual, i.grupo_id)}>Reservar plaza para {proxima.nombre}</button>
                </div>
          })()}
          <span className="sobretitulo">{i.fecha_inicio > hoy ? `Curso · empieza el ${fecha(i.fecha_inicio)}` : 'Curso'}</span>
          <div className="fila"><strong>{i.grupos.nivel}</strong><span className="precio-peq">{euros(i.precio)}</span></div>
          <p className="detalle">{grupoTexto(i.grupos)}</p>
          <p className="detalle">{i.grupos.temporalidad === 'trimestral' ? `Pagado hasta el ${fecha(i.fin_periodo)} · se renueva cada trimestre` : `Hasta el ${fecha(i.fin_periodo)}`}
            {i.tarifa !== 'general' ? ` · tarifa ${i.tarifa === 'hermano' ? 'de hermano' : 'de abonado'}` : ''}</p>
          {i.dos_plazos && !i.segundo_plazo_pagado_at && <p className="aviso naranja">Segundo plazo pendiente: {euros(i.segundo_plazo)}, antes del 30 de noviembre en recepción.</p>}
          {i.estado === 'baja_solicitada'
            ? <>
                <span className="etiqueta naranja">Baja confirmada · último día {fecha(i.baja_efecto)}</span>
                {i.baja_efecto >= hoy && bajaDe('inscripcion_id', i.id, 'baja_curso') &&
                  <div className="acciones pequeno"><button className="boton secundario" disabled={!!anulando}
                    onClick={() => anular(bajaDe('inscripcion_id', i.id, 'baja_curso'), `¿Anular la baja? ${i.grupos.nivel} seguirá como hasta ahora.`)}>Anular la baja</button></div>}
              </>
            : solicitudes.some(s => s.inscripcion_id === i.id && ABIERTAS.includes(s.estado))
              ? <p className="nota">Tienes una petición de baja en curso.</p>
              : (i.grupos.temporalidad === 'trimestral' || i.fecha_inicio > hoy) &&
                <div className="acciones pequeno"><button className="boton secundario peligro" onClick={() => setBajaCurso(i)}>Darme de baja del curso</button></div>}
        </article>
      ))}
      {susAbonos.map(a => {
        const futuro = a.fecha_inicio > hoy
        const enCurso = solicitudes.some(s => s.abono_id === a.id && ABIERTAS.includes(s.estado))
        const anual = a.productos.temporalidad === 'anual'
        const renovado = abonos.some(x => x.persona_id === a.persona_id && x.temporada_id === proxima?.id)
          || solicitudes.some(s => s.persona_id === a.persona_id && s.productos?.temporada_id === proxima?.id && !['rechazada', 'anulada'].includes(s.estado))
        const puedeRenovar = fase && a.temporada_id === catalogo.temporada.id && !renovado
        return (
          <article key={a.id} className="tarjeta abono">
            <span className="sobretitulo">{futuro ? `Tu próximo abono · desde el ${fecha(a.fecha_inicio)}` : 'Tu abono'}</span>
            <div className="fila"><strong>{a.productos.nombre}</strong><span className="precio-peq">{euros(a.precio)}</span></div>
            <p className="detalle">{a.productos.temporalidad}{a.packs.length ? ` · ${a.packs.join(', ')}` : ''}</p>
            {a.estado === 'baja_solicitada'
              ? <>
                  <span className="etiqueta naranja">Termina el {fecha(a.baja_efecto)} · no se renueva</span>
                  {a.baja_efecto >= hoy && bajaDe('abono_id', a.id, 'baja') &&
                    <div className="acciones pequeno"><button className="boton secundario" disabled={!!anulando}
                      onClick={() => anular(bajaDe('abono_id', a.id, 'baja'), '¿Anular la baja? El abono seguirá renovándose como hasta ahora.')}>Anular la baja</button></div>}
                </>
              : <p className="detalle">Pagado hasta el {fecha(a.fin_periodo)}{anual ? ' · termina con la temporada y no se renueva solo' : ' · se renueva solo'}</p>}
              {a.dos_plazos && !a.segundo_plazo_pagado_at && <p className="aviso naranja">Segundo plazo pendiente: {euros(a.segundo_plazo)}, antes del 30 de noviembre en recepción.</p>}
            {a.estado === 'activo' && !futuro && !anual && (enCurso
              ? <p className="nota">Tienes una petición en curso para este abono.</p>
              : <div className="acciones pequeno">
                  <button className="boton secundario" onClick={() => onCambio(a)}>Cambiar de abono</button>
                  <button className="boton secundario peligro" onClick={() => setBaja(a)}>Darme de baja</button>
                </div>)}
            {puedeRenovar && <div className="aviso azul renovar">
              <p><strong>Renueva para {proxima.nombre}.</strong> Hazlo desde aquí y te ahorras la cola de septiembre.</p>
              <button className="boton" onClick={() => onRenovar(a)}>Renovar mi abono</button>
            </div>}
          </article>
        )
      })}

      {susSolicitudes.length > 0 && <h2>Solicitudes</h2>}
      {susSolicitudes.map(s => {
        const [texto, color] = ESTADOS[s.estado]
        const titulo = s.tipo === 'baja' ? s.abono?.productos?.nombre : ['curso', 'baja_curso'].includes(s.tipo) ? s.grupo?.nivel : s.productos?.nombre
        return (
          <article key={s.id} className="tarjeta solicitud">
            <span className="sobretitulo">{TIPOS[s.tipo]}</span>
            <div className="fila">
              <strong>{titulo}</strong>
              {s.precio != null && <span className="precio-peq">{euros(s.importe_inicial ?? s.precio)}</span>}
            </div>
            <p className="detalle">
              {['baja', 'baja_curso'].includes(s.tipo) ? `Último día ${fecha(s.fecha_efecto)}${s.fuera_plazo ? ' (fuera de plazo: lo decide recepción)' : ''}`
                : s.tipo === 'cambio' ? `Desde el día siguiente al ${fecha(s.fecha_efecto)}`
                : s.tipo === 'curso' ? `${s.grupo ? grupoTexto(s.grupo) : ''} · empieza el ${fecha(s.inicio_curso)}`
                : `${s.productos?.temporalidad}${s.packs.length ? ` · ${s.packs.join(', ')}` : ''}${s.bonificaciones ? ` · ${s.bonificaciones.nombre}` : ''}`}
            </p>
            <span className={`etiqueta ${color}`}>{s.caducada ? 'Anulada: no se pagó a tiempo' : s.tipo !== 'alta' && s.estado === 'completada' ? 'Confirmada' : texto}</span>
            {s.estado === 'requiere_correccion' && <>
              {s.motivo_correccion && <p className="aviso naranja">{s.motivo_correccion}</p>}
              <Corregir solicitud={s} user={user} persona={persona} onHecho={recargar} />
            </>}
            {s.estado === 'aprobada' && <p className="detalle">
              {s.tipo === 'curso' ? 'Pasa por recepción a pagar.' : 'Trae tu DNI. En recepción te cobran y te dan la pulsera.'}
            </p>}
            {s.estado === 'aprobada' && s.reserva_hasta &&
              <p className="aviso ok">Tienes la plaza reservada <strong>hasta el {fecha(s.reserva_hasta)}</strong>. Si no pasas antes, se anula y la plaza queda libre.</p>}
            {s.estado === 'rechazada' && s.motivo_correccion && <p className="aviso naranja">{s.motivo_correccion}</p>}
            {['baja', 'baja_curso'].includes(s.tipo) && s.estado !== 'anulada' && <button className="enlace" onClick={() => setResguardo(s.id)}>Ver resguardo</button>}
            {ABIERTAS.includes(s.estado) && <button className="enlace peligro" disabled={anulando === s.id}
              onClick={() => anular(s, ['baja', 'baja_curso'].includes(s.tipo) ? '¿Anular esta petición de baja? Todo seguirá como hasta ahora.'
                : s.tipo === 'curso' ? '¿Anular la inscripción? La plaza quedará libre para otra persona.' : '¿Anular esta solicitud?')}>
              {['baja', 'baja_curso'].includes(s.tipo) ? 'Anular la baja' : s.tipo === 'curso' ? 'Anular la inscripción' : 'Anular la solicitud'}</button>}
          </article>
        )
      })}
      {(susAbonos.length > 0 || susSolicitudes.length > 0 || susCursos.length > 0) &&
        <div className="acciones">
          <button className="boton secundario" onClick={() => onNueva(actual)}>Nueva alta{actual.id !== persona.id ? ` para ${actual.nombre}` : ''}</button>
          <button className="boton secundario" onClick={() => onCurso(actual)}>Apuntar a un curso</button>
        </div>}
      <Permisos key={actual.id} persona={actual} edad={susAbonos.some(a => a.productos?.tipo === 'todo_incluido' || a.productos?.usos_libres?.includes('gimnasio')) ? edadEn(actual.fecha_nacimiento) : null} />
    </div>
  )
}

// Alumnos de los cursos que ya estaban en la piscina antes de TeseraSport, con el correo de esta cuenta
function HijosEncontrados({ n, onHecho }) {
  const [ocupado, setOcupado] = useState(false)
  async function si() {
    setOcupado(true)
    const { error } = await supabase.rpc('reclamar_hijos')
    setOcupado(false)
    if (error) return alert(error.message)
    onHecho()
  }
  return (
    <div className="aviso azul reservar-act">
      <p><strong>{n === 1 ? 'Hemos encontrado a un alumno' : `Hemos encontrado a ${n} alumnos`} de los cursos de natación con tu correo.</strong> Añádelos a tu cuenta para ver sus cursos y gestionarlos desde aquí.</p>
      <button className="boton" disabled={ocupado} onClick={si}>{ocupado ? 'Añadiendo…' : 'Añadir a mi cuenta'}</button>
      <p className="nota">Si no son tuyos, no los añadas y avisa en recepción.</p>
    </div>
  )
}
