import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { elegirProducto, precioFinal, edadEn, euros, bonosPosibles, necesitaArchivo } from '../lib/catalogo'
import PasoAbono from './PasoAbono'
import PasoDatos, { DATOS_VACIOS, erroresDatos } from './PasoDatos'
import PasoDescuento from './PasoDescuento'
import PasoRevisar from './PasoRevisar'
import { enviarAlta } from './enviar'

const PASOS = ['Abono', 'Tus datos', 'Descuento', 'Revisar']

export default function Alta({ catalogo, user, onTerminar }) {
  const [paso, setPaso] = useState(0)
  const [sel, setSel] = useState({
    temporalidad: 'mensual', modalidad: 'general', todoIncluido: false,
    piscina: true, gimnasio: false, balneario: false, packs: [],
  })
  const [datos, setDatos] = useState({ ...DATOS_VACIOS, email: user.email })
  const [personaId, setPersonaId] = useState(null)
  const [bonoId, setBonoId] = useState(null)
  const [archivo, setArchivo] = useState(null)
  const [rgpd, setRgpd] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState(null)
  const [hecho, setHecho] = useState(false)

  // Si ya tiene ficha, se rellena sola
  useEffect(() => {
    supabase.from('personas').select('*').eq('auth_user_id', user.id).maybeSingle().then(({ data }) => {
      if (!data) return
      setPersonaId(data.id)
      setDatos(d => Object.fromEntries(Object.keys(d).map(k => [k, data[k] ?? d[k]])))
    })
  }, [user.id])

  const { productos, bonificaciones, servicios } = catalogo
  const producto = elegirProducto(productos, sel)
  const edad = edadEn(datos.fecha_nacimiento)
  const posibles = bonosPosibles(producto, bonificaciones, edad)
  const bono = posibles.find(b => b.id === bonoId) || null
  const precio = precioFinal(producto, bono, productos)
  const erroresPaso1 = useMemo(() => erroresDatos(datos, sel, servicios), [datos, sel, servicios])

  // Si cambia el abono y el descuento deja de valer, se quita
  useEffect(() => { if (bonoId && !bono) setBonoId(null) }, [bonoId, bono])

  const puedeSeguir = [
    !!producto && (sel.packs.length === 0 || sel.packs.length === producto.num_packs || producto.tipo === 'todo_incluido'),
    erroresPaso1.length === 0,
    !necesitaArchivo(bono) || !!archivo,
    rgpd && !enviando,
  ][paso]

  async function siguiente() {
    setError(null)
    if (paso < PASOS.length - 1) { setPaso(paso + 1); window.scrollTo(0, 0); return }
    setEnviando(true)
    try {
      await enviarAlta({ catalogo, user, personaId, datos, producto, sel, bono, archivo })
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
      <h1>Solicitud enviada</h1>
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

      {paso === 0 && <PasoAbono sel={sel} setSel={setSel} catalogo={catalogo} producto={producto} />}
      {paso === 1 && <PasoDatos datos={datos} setDatos={setDatos} edad={edad} errores={erroresPaso1} />}
      {paso === 2 && <PasoDescuento posibles={posibles} bonoId={bonoId} setBonoId={setBonoId}
        producto={producto} productos={productos} archivo={archivo} setArchivo={setArchivo} />}
      {paso === 3 && <PasoRevisar producto={producto} sel={sel} bono={bono} precio={precio} datos={datos}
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
