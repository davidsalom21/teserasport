import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { euros, fecha } from '../lib/catalogo'
import Vincular from './Vincular'
import Corregir from './Corregir'
import Baja from './Baja'
import Resguardo from './Resguardo'
import BajaCurso from './BajaCurso'
import { grupoTexto } from '../lib/cursos'

const ESTADOS = {
  borrador: ['Sin enviar', 'gris'],
  enviada: ['Enviada', 'azul'],
  en_revision: ['En revisión', 'azul'],
  requiere_correccion: ['Hay que corregir algo', 'naranja'],
  aprobada: ['Aprobada: pasa a recoger tu pulsera', 'verde'],
  rechazada: ['Rechazada', 'rojo'],
  completada: ['Completada', 'verde'],
}
const TIPOS = { alta: 'Alta', baja: 'Baja', cambio: 'Cambio de abono', renovacion: 'Renovación', curso: 'Curso de natación', baja_curso: 'Baja de curso' }
const ABIERTAS = ['borrador', 'enviada', 'en_revision', 'requiere_correccion', 'aprobada']
const hoy = new Date().toISOString().slice(0, 10)

export default function MiCuenta({ user, catalogo, onNueva, onCambio, onFamiliar, onCurso }) {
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
  const recargar = () => setVersion(v => v + 1)

  useEffect(() => {
    (async () => {
      const { data: todas } = await supabase.from('personas').select('*')
        .or(`auth_user_id.eq.${user.id},gestionada_por.eq.${user.id}`).order('created_at')
      const p = (todas || []).find(x => x.auth_user_id === user.id) || null
      setPersona(p)
      setFamilia(p ? [p, ...todas.filter(x => x.id !== p.id)] : [])
      if (!p) return setSolicitudes([])
      const ids = todas.map(x => x.id)
      const { data } = await supabase.from('solicitudes')
        .select('*, productos(nombre, temporalidad), bonificaciones(nombre, codigo, documento_requerido), abono:abonos!solicitudes_abono_id_fkey(fin_periodo, productos(nombre, temporalidad)), grupo:grupos(nivel, dias, hora_inicio, hora_fin, temporalidad)')
        .in('persona_id', ids).order('created_at', { ascending: false })
      setSolicitudes(data || [])
      const { data: ab } = await supabase.from('abonos').select('*, productos(nombre, temporalidad)')
        .in('persona_id', ids).neq('estado', 'baja').order('fecha_inicio')
      setAbonos((ab || []).filter(a => !a.baja_efecto || a.baja_efecto >= hoy))
      const { data: ins } = await supabase.from('inscripciones').select('*, grupos(nivel, dias, hora_inicio, hora_fin, temporalidad)')
        .in('persona_id', ids).neq('estado', 'baja').order('fecha_inicio')
      setInscripciones(ins || [])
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
      <p className="entradilla">Todavía no tienes ningún abono. Te llevará unos cinco minutos.</p>
      <button className="boton" onClick={() => onNueva(persona)}>Empezar mi alta</button>
      <p className="nota">¿Vienes a apuntar a tus hijos? <button className="enlace" onClick={onFamiliar}>Añade un familiar</button></p>
    </div>
  )

  return (
    <div>
      <h1>Hola, {persona.nombre}</h1>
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
            <button className="boton secundario" onClick={() => onCurso(actual)}>Apuntar a un curso de natación</button>
          </div>
        </div>
      )}
      {susCursos.map(i => (
        <article key={i.id} className="tarjeta abono curso-card">
          <span className="sobretitulo">{i.fecha_inicio > hoy ? `Curso · empieza el ${fecha(i.fecha_inicio)}` : 'Curso de natación'}</span>
          <div className="fila"><strong>{i.grupos.nivel}</strong><span className="precio-peq">{euros(i.precio)}</span></div>
          <p className="detalle">{grupoTexto(i.grupos)}</p>
          <p className="detalle">{i.grupos.temporalidad === 'trimestral' ? `Pagado hasta el ${fecha(i.fin_periodo)} · se renueva cada trimestre` : `Hasta el ${fecha(i.fin_periodo)}`}
            {i.tarifa !== 'general' ? ` · tarifa ${i.tarifa === 'hermano' ? 'de hermano' : 'de abonado'}` : ''}</p>
          {i.estado === 'baja_solicitada'
            ? <span className="etiqueta naranja">Baja confirmada · último día {fecha(i.baja_efecto)}</span>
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
        return (
          <article key={a.id} className="tarjeta abono">
            <span className="sobretitulo">{futuro ? `Tu próximo abono · desde el ${fecha(a.fecha_inicio)}` : 'Tu abono'}</span>
            <div className="fila"><strong>{a.productos.nombre}</strong><span className="precio-peq">{euros(a.precio)}</span></div>
            <p className="detalle">{a.productos.temporalidad}{a.packs.length ? ` · ${a.packs.join(', ')}` : ''}</p>
            {a.estado === 'baja_solicitada'
              ? <span className="etiqueta naranja">Termina el {fecha(a.baja_efecto)} · no se renueva</span>
              : <p className="detalle">Pagado hasta el {fecha(a.fin_periodo)}{anual ? ' · termina con la temporada y no se renueva solo' : ' · se renueva solo'}</p>}
            {a.estado === 'activo' && !futuro && !anual && (enCurso
              ? <p className="nota">Tienes una petición en curso para este abono.</p>
              : <div className="acciones pequeno">
                  <button className="boton secundario" onClick={() => onCambio(a)}>Cambiar de abono</button>
                  <button className="boton secundario peligro" onClick={() => setBaja(a)}>Darme de baja</button>
                </div>)}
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
              {s.precio != null && <span className="precio-peq">{euros(s.precio)}</span>}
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
            {['baja', 'baja_curso'].includes(s.tipo) && <button className="enlace" onClick={() => setResguardo(s.id)}>Ver resguardo</button>}
          </article>
        )
      })}
      {(susAbonos.length > 0 || susSolicitudes.length > 0 || susCursos.length > 0) &&
        <div className="acciones">
          <button className="boton secundario" onClick={() => onNueva(actual)}>Nueva alta{actual.id !== persona.id ? ` para ${actual.nombre}` : ''}</button>
          <button className="boton secundario" onClick={() => onCurso(actual)}>Apuntar a un curso</button>
        </div>}
    </div>
  )
}
