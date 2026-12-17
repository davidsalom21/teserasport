import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { euros, fecha } from '../lib/catalogo'

export const DIAS_ES = { lunes: 'lunes', martes: 'martes', miercoles: 'miércoles', jueves: 'jueves', viernes: 'viernes', sabado: 'sábado', domingo: 'domingo' }
export const textoDias = d => (d || []).map(x => DIAS_ES[x] || x).join(', ').replace(/, ([^,]*)$/, ' y $1')
const hora = h => (h || '').slice(0, 5)

// Comprobación del IBAN en el navegador (la base de datos lo vuelve a comprobar)
export function ibanValido(v) {
  const s = (v || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()
  if (s.length < 15 || s.length > 34 || !/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(s)) return false
  if (s.startsWith('ES') && s.length !== 24) return false
  const r = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, c => String(c.charCodeAt(0) - 55))
  let resto = 0
  for (const d of r) resto = (resto * 10 + Number(d)) % 97
  return resto === 1
}
const formatoIban = v => v.replace(/[^A-Za-z0-9]/g, '').toUpperCase().replace(/(.{4})/g, '$1 ').trim()

const VACIO = { nombre: '', apellidos: '', fecha_nacimiento: '', dni: '', direccion: '', poblacion: '', codigo_postal: '',
  telefono: '', email: '', titular_nombre: '', titular_dni: '', banco: '', iban: '', autoriza: false, firma_nombre: '' }

// Hoja de inscripción para colegios y entidades: se abre con un enlace, sin crear cuenta
export default function HojaEspecial({ token }) {
  const [g, setG] = useState(undefined)
  const [d, setD] = useState(VACIO)
  const [rgpd, setRgpd] = useState(false)
  const [error, setError] = useState(null)
  const [enviando, setEnviando] = useState(false)
  const [ref, setRef] = useState(null)

  useEffect(() => {
    supabase.rpc('grupo_especial_publico', { p_token: token }).then(({ data, error }) => setG(error ? null : data))
  }, [token])

  if (g === undefined) return <p className="cargando">Cargando…</p>
  if (!g) return <div className="vacio"><h1>Enlace no válido</h1><p className="entradilla">Revisa que el enlace esté completo o pídelo de nuevo al centro educativo.</p></div>

  const cobra = g.paga === 'familia' && Number(g.precio_alumno) > 0
  const set = k => e => setD(x => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const campo = (k, etiqueta, props = {}) => <label className={props.ancho ? 'ancho' : ''}>{etiqueta}
    <input value={d[k]} onChange={set(k)} {...Object.fromEntries(Object.entries(props).filter(([p]) => p !== 'ancho'))} /></label>

  const ibanMal = cobra && d.iban.replace(/\s/g, '').length >= 15 && !ibanValido(d.iban)
  const faltan = [
    (!d.nombre.trim() || !d.apellidos.trim()) && 'nombre y apellidos',
    g.pedir_dni && !d.fecha_nacimiento && 'fecha de nacimiento',
    !d.telefono.trim() && 'teléfono',
    cobra && (!d.titular_nombre.trim() || d.titular_dni.trim().length < 8) && 'titular de la cuenta y su DNI',
    cobra && !ibanValido(d.iban) && 'un IBAN correcto',
    (!d.autoriza || d.firma_nombre.trim().length < 3) && 'aceptar la autorización y firmar con tu nombre',
    !rgpd && 'aceptar la protección de datos',
  ].filter(Boolean)

  async function enviar() {
    setEnviando(true); setError(null)
    const { data, error } = await supabase.rpc('inscribir_especial', { p_token: token, d: { ...d, fecha_nacimiento: d.fecha_nacimiento || null } })
    setEnviando(false)
    if (error) return setError(error.message)
    setRef(data)
    window.scrollTo(0, 0)
  }

  const Cabecera = () => (
    <div className="tarjeta resumen">
      <div className="fila"><span>Actividad</span><strong>{g.actividad}</strong></div>
      {(g.fecha_inicio || g.fecha_fin) && <div className="fila"><span>Fechas</span><strong>{g.fecha_inicio ? fecha(g.fecha_inicio) : ''}{g.fecha_fin ? ` – ${fecha(g.fecha_fin)}` : ''}</strong></div>}
      {(g.dias?.length > 0 || g.hora_inicio) && <div className="fila"><span>Horario</span><strong>{textoDias(g.dias)}{g.hora_inicio ? ` · ${hora(g.hora_inicio)}${g.hora_fin ? `–${hora(g.hora_fin)}` : ''}` : ''}</strong></div>}
      {Number(g.precio_alumno) > 0 && <div className="fila total"><span>{g.paga === 'familia' ? 'Precio' : 'Precio (lo paga el centro)'}</span>
        <strong>{euros(g.precio_alumno)}{g.paga === 'familia' && g.fecha_cobro ? ` · se cobra el ${fecha(g.fecha_cobro)}` : ''}</strong></div>}
    </div>
  )

  if (ref) return (
    <div className="vacio">
      <div className="sello">✓</div>
      <h1>Inscripción recibida</h1>
      <p className="entradilla">{d.nombre} queda inscrito/a en {g.actividad} con {g.entidad}. Referencia <strong>{ref}</strong>.</p>
      <Cabecera />
      <div className="acciones">
        <button className="boton" onClick={() => window.print()}>Guardar o imprimir el justificante</button>
        <button className="boton secundario" onClick={() => { setD(x => ({ ...VACIO, direccion: x.direccion, poblacion: x.poblacion, codigo_postal: x.codigo_postal, telefono: x.telefono, email: x.email, titular_nombre: x.titular_nombre, titular_dni: x.titular_dni, banco: x.banco, iban: x.iban })); setRef(null); setRgpd(false) }}>Inscribir a otro hijo o hija</button>
      </div>
    </div>
  )

  return (
    <div className="alta">
      <span className="sobretitulo">{g.centro}</span>
      <h1>{g.actividad} · {g.entidad}</h1>
      {g.descripcion && <p className="entradilla">{g.descripcion}</p>}
      <Cabecera />

      {!g.abierto || g.completo
        ? <p className="aviso naranja">{g.completo ? 'El grupo está completo.' : 'Las inscripciones de este grupo están cerradas.'} Si tienes dudas, pregunta en el centro educativo.</p>
        : <>
          <section>
            <h2>1. Datos del alumno o alumna</h2>
            <div className="rejilla">
              {campo('nombre', 'Nombre *', { autoComplete: 'off' })}
              {campo('apellidos', 'Apellidos *', { autoComplete: 'off' })}
              {campo('fecha_nacimiento', `Fecha de nacimiento${g.pedir_dni ? ' *' : ''}`, { type: 'date' })}
              {g.pedir_dni && campo('dni', 'DNI (si tiene)')}
              {campo('direccion', 'Dirección', { ancho: true })}
              {campo('poblacion', 'Población')}
              {campo('codigo_postal', 'Código postal', { inputMode: 'numeric' })}
              {campo('telefono', 'Teléfono de contacto *', { type: 'tel' })}
              {campo('email', 'Correo electrónico', { type: 'email' })}
            </div>
          </section>

          {cobra && <section>
            <h2>2. Datos bancarios</h2>
            <p className="detalle">La cuenta de la madre, el padre o la persona tutora donde se cargará el importe.</p>
            <div className="rejilla">
              {campo('titular_nombre', 'Titular de la cuenta *')}
              {campo('titular_dni', 'DNI del titular *')}
              {campo('banco', 'Banco')}
              <label>IBAN *
                <input value={d.iban} onChange={e => setD(x => ({ ...x, iban: formatoIban(e.target.value) }))} placeholder="ES00 0000 0000 0000 0000 0000" inputMode="text" autoComplete="off" />
                {ibanMal && <small className="error-texto">Este IBAN no es correcto: revisa los números.</small>}
              </label>
            </div>
          </section>}

          <section>
            <h2>{cobra ? '3' : '2'}. Autorización</h2>
            <p className="aviso azul">{g.texto_autorizacion || (cobra
              ? `Declaro que los datos bancarios de esta hoja corresponden a una cuenta de la que soy titular y autorizo a ${g.centro} a cargar en ella ${euros(g.precio_alumno)}${g.fecha_cobro ? ` el ${fecha(g.fecha_cobro)}` : ''} por la actividad ${g.actividad}.`
              : `Autorizo a mi hijo o hija a participar en la actividad ${g.actividad} organizada con ${g.entidad} en ${g.centro}.`)}</p>
            <label className="casilla"><input type="checkbox" checked={d.autoriza} onChange={set('autoriza')} /><span>Lo acepto</span></label>
            {campo('firma_nombre', 'Nombre y apellidos de quien firma *')}
            <label className="casilla"><input type="checkbox" checked={rgpd} onChange={e => setRgpd(e.target.checked)} />
              <span>Acepto que {g.centro} trate estos datos para gestionar la actividad. Los datos bancarios se borran al terminar.</span></label>
          </section>

          {error && <p className="aviso error">{error}</p>}
          {faltan.length > 0 && <p className="nota">Falta: {faltan.join(', ')}.</p>}
          <div className="acciones">
            <button className="boton" disabled={faltan.length > 0 || enviando} onClick={enviar}>{enviando ? 'Enviando…' : 'Enviar la inscripción'}</button>
          </div>
        </>}
    </div>
  )
}
