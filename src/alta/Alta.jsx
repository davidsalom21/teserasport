import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { autorizacionVacia, autorizacionCompleta } from '../lib/consentimientos'
import { elegirProducto, precioFinal, edadEn, euros, bonosPosibles, necesitaArchivo, importeInicial, admiteDosPlazos } from '../lib/catalogo'
import PasoAbono from './PasoAbono'
import PasoDatos, { DATOS_VACIOS, erroresDatos } from './PasoDatos'
import PasoDescuento from './PasoDescuento'
import PasoRevisar from './PasoRevisar'
import { enviarAlta } from './enviar'


// para: ficha a la que va el alta (titular o familiar ya creado); familiar: alta de un familiar nuevo
// renovar: abono de esta temporada que se renueva para la siguiente (catálogo de la temporada nueva)
export default function Alta({ catalogo: catalogoActual, user, onTerminar, cambio = null, para = null, familiar = false, renovar = null }) {
  const catalogo = renovar ? { ...catalogoActual, ...catalogoActual.proxima } : catalogoActual
  const previo = cambio || renovar
  // En un cambio de abono los datos personales ya están: se salta ese paso
  const PASOS = previo ? ['Abono', 'Descuento', 'Revisar'] : ['Abono', familiar || para?.gestionada_por ? 'Sus datos' : 'Tus datos', 'Descuento', 'Revisar']
  const pasoReal = i => previo && i >= 1 ? i + 1 : i
  const [paso, setPaso] = useState(0)
  const [sel, setSel] = useState(() => {
    const base = { temporalidad: 'mensual', modalidad: 'general', todoIncluido: false, piscina: true, gimnasio: false, balneario: false, packs: [] }
    const actual = previo && catalogoActual.productos.find(p => p.id === previo.producto_id)
    if (!actual) return base
    return { ...base, temporalidad: actual.temporalidad, modalidad: actual.modalidad, todoIncluido: actual.tipo === 'todo_incluido',
      piscina: actual.usos_libres.includes('piscina'), gimnasio: actual.usos_libres.includes('gimnasio'),
      balneario: actual.usos_libres.includes('balneario'), packs: previo.packs }
  })
  const [datos, setDatos] = useState({ ...DATOS_VACIOS, email: familiar ? '' : user.email })
  const [relacion, setRelacion] = useState('hijo/a')
  const [personaId, setPersonaId] = useState(null)
  const [bonoId, setBonoId] = useState(renovar ? catalogo.bonificaciones.find(b => b.origen_id === renovar.bonificacion_id)?.id ?? null : cambio?.bonificacion_id ?? null)
  const [archivo, setArchivo] = useState(null)
  const [rgpd, setRgpd] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState(null)
  const [hecho, setHecho] = useState(false)
  const [dosPlazos, setDosPlazos] = useState(false)
  const [opcionales, setOpcionales] = useState({ interoperabilidad: false, imagen: false, comunicaciones: false })
  const [autorizacion, setAutorizacion] = useState(null)

  // Rellena los datos: de la ficha elegida, o del titular si es un familiar nuevo
  useEffect(() => {
    const rellenar = data => setDatos(d => Object.fromEntries(Object.keys(d).map(k => [k, data[k] ?? d[k]])))
    if (cambio) { setPersonaId(cambio.persona_id); return }
    if (renovar) {   // la ficha no se toca, pero hace falta la edad para los descuentos
      setPersonaId(renovar.persona_id)
      supabase.from('personas').select('*').eq('id', renovar.persona_id).single().then(({ data }) => data && rellenar(data))
      return
    }
    if (para) { setPersonaId(para.id); rellenar(para); return }
    supabase.from('personas').select('*').eq('auth_user_id', user.id).maybeSingle().then(({ data: t }) => {
      if (!t) return
      if (!familiar) { setPersonaId(t.id); rellenar(t); return }
      // Familiar nuevo: misma casa y contacto; el titular es la persona responsable
      rellenar({ telefono: t.telefono, email: t.email, via: t.via, numero: t.numero, piso: t.piso, puerta: t.puerta,
        codigo_postal: t.codigo_postal, municipio: t.municipio, apellido1: t.apellido1,
        resp_nombre: t.nombre, resp_apellidos: [t.apellido1, t.apellido2].filter(Boolean).join(' '),
        resp_documento: t.documento, resp_telefono: t.telefono, resp_email: t.email })
    })
  }, [user.id])

  const { productos, bonificaciones, servicios } = catalogo
  const producto = elegirProducto(productos, sel)
  const edad = edadEn(datos.fecha_nacimiento)
  const posibles = bonosPosibles(producto, bonificaciones, edad)
  const bono = posibles.find(b => b.id === bonoId) || null
  const precio = precioFinal(producto, bono, productos)
  // Lo que se paga al empezar: alta a mitad de mes o de trimestre, o primer plazo del anual
  const hoyStr = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })
  const inicio = hoyStr > catalogo.temporada.inicio ? hoyStr : catalogo.temporada.inicio
  const tipoSol = cambio ? 'cambio' : renovar ? 'renovacion' : 'alta'
  const puedeDosPlazos = !cambio && !!producto && admiteDosPlazos(producto.temporalidad, inicio, catalogo.temporada.inicio)
  const inicial = importeInicial(precio, producto?.temporalidad, tipoSol, inicio, puedeDosPlazos && dosPlazos)
  // Gimnasio con 14 o 15 años: hace falta la autorización firmada de madre, padre o tutor
  const edadInicio = edadEn(datos.fecha_nacimiento, new Date(inicio + 'T12:00'))
  const conGimnasio = !!producto && (producto.tipo === 'todo_incluido' || producto.usos_libres?.includes('gimnasio'))
  const necesitaAutorizacion = conGimnasio && edadInicio != null && edadInicio >= 14 && edadInicio < 16
  useEffect(() => { if (necesitaAutorizacion && !autorizacion) setAutorizacion(autorizacionVacia(datos)) }, [necesitaAutorizacion])
  const erroresPaso1 = useMemo(() => erroresDatos(datos, sel, servicios), [datos, sel, servicios])

  // Si cambia el abono y el descuento deja de valer, se quita
  useEffect(() => { if (bonoId && !bono) setBonoId(null) }, [bonoId, bono])

  const [efecto, setEfecto] = useState(null)
  useEffect(() => {
    if (cambio) supabase.rpc('calcular_baja', { p_abono: cambio.id }).single().then(({ data }) => setEfecto(data))
  }, [cambio?.id])
  const mismo = cambio && producto && producto.id === cambio.producto_id &&
    [...sel.packs].sort().join() === [...cambio.packs].sort().join() && (bonoId || null) === (cambio.bonificacion_id || null)

  const puedeSeguir = [
    !!producto && (sel.packs.length === 0 || sel.packs.length === producto.num_packs || producto.tipo === 'todo_incluido'),
    erroresPaso1.length === 0,
    !necesitaArchivo(bono) || !!archivo,
    rgpd && !enviando && !mismo && (!necesitaAutorizacion || autorizacionCompleta(autorizacion || {})),
  ][pasoReal(paso)]

  async function siguiente() {
    setError(null)
    if (paso < PASOS.length - 1) { setPaso(paso + 1); window.scrollTo(0, 0); return }
    setEnviando(true)
    try {
      await enviarAlta({ catalogo, user, personaId, datos, producto, sel, bono, archivo, cambio, renovar, familiar, relacion, dosPlazos: puedeDosPlazos && dosPlazos,
        opcionales, autorizacion: necesitaAutorizacion ? autorizacion : null })
      setHecho(true)
    } catch (e) {
      setError(e.message)
    } finally {
      setEnviando(false)
    }
  }

  if (hecho) return (
    <div className="vacio">
      <div className="sello">✓</div>
      <h1>{cambio ? 'Cambio enviado' : renovar ? 'Renovación enviada' : 'Solicitud enviada'}</h1>
      <p className="entradilla">Recepción la revisará. Te avisaremos por correo cuando puedas pasar a recoger tu pulsera con el DNI.</p>
      <p className="nota">Te acabamos de enviar un correo de confirmación. Si no lo ves, revisa la carpeta de spam o «No deseado» y márcalo como «No es spam» para recibir bien los siguientes avisos.</p>
      <button className="boton" onClick={onTerminar}>Ver mis solicitudes</button>
    </div>
  )

  return (
    <div className="alta">
      <ol className="pasos">
        {PASOS.map((p, i) => <li key={p} className={i === paso ? 'actual' : i < paso ? 'hecho' : ''}>{p}</li>)}
      </ol>

      {cambio && paso === 0 && <p className="aviso azul">Ahora tienes <strong>{cambio.productos.nombre}</strong> ({cambio.productos.temporalidad}).
        Elige cómo quieres que sea a partir del próximo periodo.</p>}
      {renovar && paso === 0 && <p className="aviso azul">Renovación para la temporada <strong>{catalogo.temporada.nombre}</strong>.
        Te hemos puesto el abono que tienes ahora ({renovar.productos.nombre}, {renovar.productos.temporalidad}); puedes cambiarlo.
        Empieza el {new Date(catalogo.temporada.inicio + 'T12:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })}.</p>}
      {paso === 0 && <PasoAbono sel={sel} setSel={setSel} catalogo={catalogo} producto={producto} />}
      {pasoReal(paso) === 1 && familiar && (
        <label className="tarjeta">¿Quién es?
          <select value={relacion} onChange={e => setRelacion(e.target.value)}>
            <option value="hijo/a">Hijo o hija</option><option value="pareja">Pareja</option><option value="otro">Otro familiar</option>
          </select>
          <small>Lo gestionarás desde tu cuenta. Para el descuento familiar tenéis que estar empadronados en el mismo domicilio.</small>
        </label>
      )}
      {pasoReal(paso) === 1 && <PasoDatos datos={datos} setDatos={setDatos} edad={edad} errores={erroresPaso1} familiar={familiar || !!para?.gestionada_por} />}
      {pasoReal(paso) === 2 && <PasoDescuento posibles={posibles} bonoId={bonoId} setBonoId={setBonoId}
        producto={producto} productos={productos} archivo={archivo} setArchivo={setArchivo} />}
      {pasoReal(paso) === 3 && <PasoRevisar renovacion={renovar ? catalogo.temporada : null} cambio={cambio} efecto={efecto} mismo={mismo} producto={producto} sel={sel} bono={bono} precio={precio} datos={datos}
        inicial={inicial} puedeDosPlazos={puedeDosPlazos} dosPlazos={dosPlazos} setDosPlazos={setDosPlazos}
        opcionales={opcionales} setOpcionales={setOpcionales} enNombreDe={familiar || para?.gestionada_por ? datos.nombre : null}
        autorizacion={necesitaAutorizacion ? autorizacion : null} setAutorizacion={setAutorizacion}
        archivo={archivo} rgpd={rgpd} setRgpd={setRgpd} centro={catalogo.centro} />}

      {error && <p className="aviso error">{error}</p>}

      <div className="barra">
        <div>
          <span className="barra-etiqueta">{producto ? producto.nombre : 'Elige un abono'}</span>
          <strong className="barra-precio">{euros(precio)}</strong>
        </div>
        <div className="barra-botones">
          {paso > 0 && <button className="boton secundario" onClick={() => setPaso(paso - 1)}>Atrás</button>}
          {paso === 0 && <button className="boton secundario" onClick={onTerminar}>Cancelar</button>}
          <button className="boton" disabled={!puedeSeguir} onClick={siguiente}>
            {paso < PASOS.length - 1 ? 'Siguiente' : enviando ? 'Enviando…' : 'Enviar'}
          </button>
        </div>
      </div>
    </div>
  )
}
