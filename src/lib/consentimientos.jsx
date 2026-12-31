import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'

// Textos de los consentimientos. Si se cambia un texto, hay que subir VERSION:
// cada registro guarda la versión y el texto exacto que la persona aceptó.
export const VERSION = '2026-12'

export const INFO_DATOS = `Responsable: Ajuntament de Carcaixent. Finalidad: gestión de la piscina municipal (inscripciones, cobros, acceso y avisos del servicio). Legitimación: obligaciones legales y misión de interés público del Ajuntament (art. 6.1.c y 6.1.e RGPD) y, en lo que corresponda, el consentimiento de la persona interesada o de su representante legal (art. 6.1.a RGPD). Destinatarios: entidades públicas o privadas que intervienen en la tramitación y los casos previstos por la ley; no hay transferencias a otros países. Derechos: acceso, rectificación, supresión, oposición, limitación del tratamiento, portabilidad y retirada del consentimiento, dirigiéndose al Ajuntament de Carcaixent (Registro de Entrada, Plaça Major 1, 46740 Carcaixent, o dpd@carcaixent.es), indicando «Responsable de Protección de Datos» y con una copia del documento de identidad. También se puede reclamar ante la Autoridad de Control. Más información: https://www.carcaixent.es/es/pagina/aviso-legal-politica-privacidad`

export const TEXTOS = {
  inscripcion: 'He leído la información sobre protección de datos y acepto la inscripción y la normativa de uso de la Piscina Municipal de Carcaixent.',
  interoperabilidad: 'Autorizo la consulta de mis datos mediante interoperabilidad administrativa. Si no lo autorizo, me comprometo a aportar la documentación acreditativa correspondiente.',
  imagen: 'Autorizo la publicación de fotografías o vídeos de las actividades en los que aparezca (o aparezca la persona menor a mi cargo) de forma identificable, para la gestión, el control y la difusión de los servicios de la piscina.',
  comunicaciones: 'Quiero recibir comunicaciones informativas de la piscina (novedades, actividades y avisos generales) por correo electrónico.',
}
export const OPCIONALES = ['interoperabilidad', 'imagen', 'comunicaciones']
export const NOMBRES = { inscripcion: 'Inscripción y normativa', interoperabilidad: 'Consulta de datos (interoperabilidad)', imagen: 'Publicación de la imagen', comunicaciones: 'Comunicaciones informativas', autorizacion_gimnasio: 'Autorización del gimnasio (14 y 15 años)' }

// Autorización para 14 y 15 años (Normativa General 2021, art. 17.1: gimnasio desde los 14 años)
export function textoAutorizacion({ firmante, documento, relacion, menor, nacimiento }) {
  return `AUTORIZACIÓN PARA EL USO DEL GIMNASIO Y LA SALA CARDIOVASCULAR (14 Y 15 AÑOS)

${firmante || '________'}, con documento ${documento || '________'}, como ${relacion || 'madre, padre o tutor/a legal'} de ${menor || '________'}${nacimiento ? `, nacido/a el ${new Date(nacimiento + 'T12:00').toLocaleDateString('es-ES')}` : ''}, AUTORIZO a que utilice el gimnasio y la sala cardiovascular de la Piscina Municipal de Carcaixent.

Declaro que:
1. Conozco la normativa del gimnasio y de la sala cardiovascular y me comprometo a que la cumpla: ropa y calzado deportivo, uso de toalla, limpiar las máquinas después de usarlas, no entrar con bolsas y seguir las indicaciones del monitor de sala.
2. Que yo sepa, no tiene ninguna contraindicación médica para hacer ejercicio físico. Si la tuviera, lo comunicaré a la instalación y aportaré el informe médico con las actividades recomendadas.
3. Sé que el monitor de sala puede orientarle, pero no se encarga de él o ella de forma individual, y que el uso del gimnasio es responsabilidad suya y mía.
4. Esta autorización vale mientras tenga 14 o 15 años, salvo que la retire por escrito en recepción.`
}

// Último valor de cada permiso de una persona
export async function cargarConsentimientos(personaId) {
  const { data } = await supabase.from('consentimientos').select('*').eq('persona_id', personaId).order('created_at', { ascending: false })
  const ultimo = {}
  for (const c of data || []) if (!(c.tipo in ultimo)) ultimo[c.tipo] = c
  return { ultimo, historial: data || [] }
}

export async function guardarConsentimientos(personaId, valores, { solicitudId = null, via = 'online' } = {}) {
  const filas = Object.entries(valores).map(([tipo, valor]) => ({ persona_id: personaId, tipo, valor: !!valor, version: VERSION,
    texto: TEXTOS[tipo], solicitud_id: solicitudId, via }))
  if (!filas.length) return
  const { error } = await supabase.from('consentimientos').insert(filas)
  if (error) throw new Error(error.message)
}

export async function guardarAutorizacion(personaId, a, { solicitudId = null, via = 'online' } = {}) {
  const { error } = await supabase.from('consentimientos').insert({ persona_id: personaId, tipo: 'autorizacion_gimnasio', valor: true,
    version: VERSION, texto: textoAutorizacion(a), firmante_nombre: a.firmante, firmante_documento: a.documento?.toUpperCase(),
    firmante_relacion: a.relacion, firma: a.firma, solicitud_id: solicitudId, via })
  if (error) throw new Error(error.message)
}

// Las tres casillas opcionales, como en la tableta de recepción
export function CasillasOpcionales({ valores, setValores, enNombreDe = null }) {
  return (
    <div className="consentimientos">
      {enNombreDe && <p className="nota">Las marcas en nombre de {enNombreDe}.</p>}
      {OPCIONALES.map(k => (
        <label key={k} className="casilla">
          <input type="checkbox" checked={!!valores[k]} onChange={e => setValores({ ...valores, [k]: e.target.checked })} />
          <span>{TEXTOS[k]}</span>
        </label>
      ))}
    </div>
  )
}

// Firma con el dedo, el ratón o el lápiz. Devuelve un PNG (data URL) o null si está en blanco.
export function Firma({ onCambio }) {
  const ref = useRef(null)
  const [vacia, setVacia] = useState(true)
  useEffect(() => {
    const c = ref.current
    const ajustar = () => {
      const r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1
      c.width = r.width * dpr; c.height = r.height * dpr
      const ctx = c.getContext('2d'); ctx.scale(dpr, dpr); ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0d3b45'
    }
    ajustar()
    let dibujando = false
    const punto = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] }
    const ctx = () => c.getContext('2d')
    const abajo = e => { e.preventDefault(); c.setPointerCapture(e.pointerId); dibujando = true; const [x, y] = punto(e); ctx().beginPath(); ctx().moveTo(x, y) }
    const mover = e => { if (!dibujando) return; e.preventDefault(); const [x, y] = punto(e); ctx().lineTo(x, y); ctx().stroke() }
    const arriba = () => { if (!dibujando) return; dibujando = false; setVacia(false); onCambio(c.toDataURL('image/png')) }
    c.addEventListener('pointerdown', abajo); c.addEventListener('pointermove', mover)
    c.addEventListener('pointerup', arriba); c.addEventListener('pointercancel', arriba)
    return () => { c.removeEventListener('pointerdown', abajo); c.removeEventListener('pointermove', mover); c.removeEventListener('pointerup', arriba); c.removeEventListener('pointercancel', arriba) }
  }, [])
  function borrar() {
    const c = ref.current; c.getContext('2d').clearRect(0, 0, c.width, c.height); setVacia(true); onCambio(null)
  }
  return (
    <div className="firma">
      <canvas ref={ref} className="firma-lienzo" />
      <div className="firma-pie"><small>{vacia ? 'Firma aquí con el dedo o el ratón' : 'Firma recogida'}</small>
        {!vacia && <button type="button" className="enlace" onClick={borrar}>Borrar y volver a firmar</button>}</div>
    </div>
  )
}

// Formulario de la autorización: datos de quien firma, texto completo, casilla y firma
export function Autorizacion({ valor, setValor, menor, nacimiento }) {
  const a = valor
  const set = (k, v) => setValor({ ...a, [k]: v })
  return (
    <div className="tarjeta autorizacion">
      <h2>Autorización para el gimnasio</h2>
      <p className="detalle">Con 14 y 15 años se puede usar el gimnasio con la autorización firmada de la madre, el padre o el tutor.</p>
      <div className="dos-campos">
        <label>Nombre y apellidos de quien firma<input value={a.firmante} onChange={e => set('firmante', e.target.value)} /></label>
        <label>DNI o NIE<input value={a.documento} onChange={e => set('documento', e.target.value)} /></label>
        <label>Es su<select value={a.relacion} onChange={e => set('relacion', e.target.value)}>
          <option value="madre">Madre</option><option value="padre">Padre</option><option value="tutor/a legal">Tutor/a legal</option></select></label>
      </div>
      <pre className="texto-legal">{textoAutorizacion({ ...a, menor, nacimiento })}</pre>
      <label className="casilla">
        <input type="checkbox" checked={a.acepto} onChange={e => set('acepto', e.target.checked)} />
        <span>He leído la autorización y la firmo.</span>
      </label>
      <Firma onCambio={f => set('firma', f)} />
    </div>
  )
}
export const autorizacionCompleta = a => !!(a.acepto && a.firma && a.firmante?.trim() && a.documento?.trim())
export const autorizacionVacia = (datos = {}) => ({
  firmante: [datos.resp_nombre, datos.resp_apellidos].filter(Boolean).join(' '), documento: datos.resp_documento || '', relacion: 'madre', acepto: false, firma: null,
})

// Permisos de una persona: estado actual, firma de la autorización y cambios.
// En recepción (via 'recepcion') también se puede recoger la autorización con la firma en la tablet.
export function Permisos({ persona, via = 'online', edad = null }) {
  const [datos, setDatos] = useState(null)
  const [editando, setEditando] = useState(null)   // 'opcionales' | 'autorizacion'
  const [valores, setValores] = useState({})
  const [aut, setAut] = useState(null)
  const [msg, setMsg] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const cargar = () => cargarConsentimientos(persona.id).then(setDatos)
  useEffect(() => { cargar() }, [persona.id])
  if (!datos) return null
  const u = datos.ultimo
  const fechaHora = t => new Date(t).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })

  async function guardar() {
    setOcupado(true); setMsg(null)
    try {
      if (editando === 'opcionales') await guardarConsentimientos(persona.id, valores, { via })
      else await guardarAutorizacion(persona.id, aut, { via })
      setEditando(null); setMsg('Guardado.'); await cargar()
    } catch (e) { setMsg(e.message) }
    setOcupado(false)
  }
  const nombre = [persona.nombre, persona.apellido1, persona.apellido2].filter(Boolean).join(' ')
  const pideAut = edad != null && edad >= 14 && edad < 16

  return (
    <section className="tarjeta permisos">
      <h2>Permisos</h2>
      {['inscripcion', ...OPCIONALES].map(t => (
        <div key={t} className="fila"><span>{NOMBRES[t]}</span>
          <strong>{u[t] ? `${u[t].valor ? 'Sí' : 'No'} · ${fechaHora(u[t].created_at)}${u[t].via === 'recepcion' ? ' (recepción)' : ''}` : 'Sin respuesta'}</strong></div>
      ))}
      {(u.autorizacion_gimnasio || pideAut) && <div className="fila"><span>{NOMBRES.autorizacion_gimnasio}</span>
        <strong>{u.autorizacion_gimnasio?.valor ? `Firmada por ${u.autorizacion_gimnasio.firmante_nombre} (${u.autorizacion_gimnasio.firmante_relacion}) · ${fechaHora(u.autorizacion_gimnasio.created_at)}` : 'Falta'}</strong></div>}
      {u.autorizacion_gimnasio?.firma && <details><summary>Ver la autorización firmada</summary>
        <pre className="texto-legal">{u.autorizacion_gimnasio.texto}</pre>
        <img className="firma-img" src={u.autorizacion_gimnasio.firma} alt="Firma" /></details>}

      {editando === 'opcionales' && <>
        <CasillasOpcionales valores={valores} setValores={setValores} />
        <div className="acciones"><button className="boton pequeno" disabled={ocupado} onClick={guardar}>Guardar</button>
          <button className="enlace" onClick={() => setEditando(null)}>Cancelar</button></div>
      </>}
      {editando === 'autorizacion' && <>
        <Autorizacion valor={aut} setValor={setAut} menor={nombre} nacimiento={persona.fecha_nacimiento} />
        <div className="acciones"><button className="boton pequeno" disabled={ocupado || !autorizacionCompleta(aut)} onClick={guardar}>Guardar la autorización</button>
          <button className="enlace" onClick={() => setEditando(null)}>Cancelar</button></div>
      </>}
      {!editando && <div className="acciones">
        <button className="enlace" onClick={() => { setValores(Object.fromEntries(OPCIONALES.map(k => [k, !!u[k]?.valor]))); setEditando('opcionales') }}>Cambiar los permisos voluntarios</button>
        {pideAut && !u.autorizacion_gimnasio?.valor && <button className="enlace" onClick={() => { setAut(autorizacionVacia(persona)); setEditando('autorizacion') }}>
          {via === 'recepcion' ? 'Recoger la autorización del gimnasio (firma en la tablet)' : 'Firmar la autorización del gimnasio'}</button>}
      </div>}
      {msg && <p className="nota">{msg}</p>}
    </section>
  )
}
