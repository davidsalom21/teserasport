import { euros, TEMPORALIDADES, MODALIDADES } from '../lib/catalogo'
import { TEXTOS, INFO_DATOS, CasillasOpcionales, Autorizacion } from '../lib/consentimientos'

export default function PasoRevisar({ producto, sel, bono, precio, datos, archivo, rgpd, setRgpd, centro, cambio, efecto, mismo, renovacion = null,
  inicial = null, puedeDosPlazos = false, dosPlazos = false, setDosPlazos = () => {},
  opcionales = {}, setOpcionales = () => {}, enNombreDe = null, autorizacion = null, setAutorizacion = () => {} }) {
  const temp = TEMPORALIDADES.find(t => t.id === producto.temporalidad)?.nombre
  const moda = MODALIDADES.find(m => m.id === producto.modalidad)?.nombre

  return (
    <section>
      <h1>Revisa y envía</h1>

      <div className="tarjeta resumen">
        <Fila k="Abono" v={producto.nombre} />
        <Fila k="Pago" v={temp} />
        {producto.tipo !== 'pack' && producto.tipo !== 'todo_incluido' && <Fila k="Horario" v={moda} />}
        {sel.packs.length > 0 && producto.tipo !== 'todo_incluido' && <Fila k="Actividades" v={sel.packs.join(', ')} />}
        <Fila k="Descuento" v={bono ? `${bono.nombre} (−${Number(bono.porcentaje)} %)` : 'Ninguno'} />
        {archivo && <Fila k="Justificante" v={archivo.name} />}
        <div className={`fila ${inicial?.nota ? '' : 'total'}`}><span>Total {temp?.toLowerCase()}</span><strong>{euros(precio)}</strong></div>
        {inicial?.nota && <>
          <div className="fila total"><span>A pagar ahora</span><strong>{euros(inicial.importe)}</strong></div>
          <p className="nota">{inicial.nota}.</p>
        </>}
        {puedeDosPlazos && (
          <label className="casilla">
            <input type="checkbox" checked={dosPlazos} onChange={e => setDosPlazos(e.target.checked)} />
            <span>Pagar en dos plazos: la mitad al empezar y la otra mitad antes del 30 de noviembre.</span>
          </label>
        )}
      </div>

      <div className="tarjeta resumen">
        {cambio && <Fila k="Antes" v={`${cambio.productos.nombre} (${cambio.productos.temporalidad})`} />}
        <Fila k="Nombre" v={`${datos.nombre} ${datos.apellido1} ${datos.apellido2}`.trim()} />
        <Fila k="Documento" v={datos.documento.toUpperCase()} />
        <Fila k="Teléfono" v={datos.telefono} />
        <Fila k="Correo" v={datos.email} />
      </div>

      {renovacion && <p className="aviso azul">Es tu abono para la temporada {renovacion.nombre}: empieza el
        <strong> {new Date(renovacion.inicio + 'T12:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })}</strong>.
        Cuando recepción lo apruebe, tendrás unos días para pasar a pagarlo.</p>}
      {cambio ? <>
        {mismo && <p className="aviso naranja">Es igual que el abono que ya tienes. Cambia algo para poder enviarlo.</p>}
        {efecto && <p className="aviso azul">
          Sigues con {cambio.productos.nombre} hasta el <strong>{new Date(efecto.fecha_efecto + 'T12:00').toLocaleDateString('es-ES')}</strong>
          {' '}y el nuevo abono empieza al día siguiente.
          {efecto.en_margen && ' Lo pides después del día límite: recepción decidirá si se aplica ya en este periodo.'}
        </p>}
        <p className="nota">Recepción lo revisará{archivo ? ', junto con el justificante,' : ''} y te avisaremos por correo.</p>
      </> : <>
      <h2>Qué pasa ahora</h2>
      <ol className="siguientes">
        <li>Recepción revisa tu solicitud{archivo ? ' y el justificante' : ''}.</li>
        <li>Te avisamos cuando esté aprobada.</li>
        <li>Pasas por recepción con el DNI: pagas con tarjeta o domiciliación y te dan la pulsera.</li>
      </ol>
      <p className="nota">Cuando se apruebe tendrás unos días para pasar a pagar. Para darte de baja hay que avisar como muy tarde el día 24 del último mes.</p>
      </>}

      {autorizacion && <Autorizacion valor={autorizacion} setValor={setAutorizacion}
        menor={`${datos.nombre} ${datos.apellido1} ${datos.apellido2 || ''}`.trim()} nacimiento={datos.fecha_nacimiento} />}

      <h2>Permisos</h2>
      <details className="info-datos"><summary>Información sobre protección de datos</summary><p className="nota">{INFO_DATOS}</p></details>
      <label className="casilla">
        <input type="checkbox" checked={rgpd} onChange={e => setRgpd(e.target.checked)} />
        <span><strong>{TEXTOS.inscripcion}</strong> (obligatorio)</span>
      </label>
      <CasillasOpcionales valores={opcionales} setValores={setOpcionales} enNombreDe={enNombreDe} />
      <p className="nota">Las tres últimas son voluntarias y las puedes cambiar cuando quieras desde Mi cuenta.</p>
    </section>
  )
}

const Fila = ({ k, v }) => <div className="fila"><span>{k}</span><strong>{v}</strong></div>
