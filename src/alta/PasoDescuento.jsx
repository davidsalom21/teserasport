import { euros, precioFinal, necesitaArchivo } from '../lib/catalogo'

export default function PasoDescuento({ posibles, bonoId, setBonoId, producto, productos, archivo, setArchivo }) {
  const bono = posibles.find(b => b.id === bonoId)

  if (!posibles.length) return (
    <section>
      <h1>Descuentos</h1>
      <p className="entradilla">
        {producto?.modalidad !== 'general'
          ? 'Las tarifas matinal, de fin de semana y familiar ya tienen su precio especial y no se combinan con otros descuentos.'
          : 'Con lo que has elegido no hay descuentos disponibles.'}
      </p>
    </section>
  )

  return (
    <section>
      <h1>¿Tienes derecho a algún descuento?</h1>
      <p className="entradilla">Solo se puede aplicar uno. Se calcula sobre la parte de piscina del abono.</p>

      <div className="lista-radio">
        <label className={!bonoId ? 'activa' : ''}>
          <input type="radio" name="bono" checked={!bonoId} onChange={() => { setBonoId(null); setArchivo(null) }} />
          <span><strong>Sin descuento</strong><small>{euros(producto.precio)}</small></span>
        </label>
        {posibles.map(b => (
          <label key={b.id} className={bonoId === b.id ? 'activa' : ''}>
            <input type="radio" name="bono" checked={bonoId === b.id} onChange={() => { setBonoId(b.id); setArchivo(null) }} />
            <span>
              <strong>{b.nombre} <em>−{Number(b.porcentaje)} %</em></strong>
              <small>{euros(precioFinal(producto, b, productos))} · {b.documento_requerido}</small>
            </span>
          </label>
        ))}
      </div>

      {bono && necesitaArchivo(bono) && (
        <div className="tarjeta subida">
          <h2>Sube el justificante</h2>
          <p className="nota">{bono.documento_requerido}. Foto o PDF, máximo 5 MB.
            {bono.renovar_documento && ' Tendrás que volver a subirlo en cada renovación.'}</p>
          <label className="boton secundario archivo">
            {archivo ? 'Cambiar archivo' : 'Elegir archivo o hacer foto'}
            <input type="file" accept="image/*,application/pdf" hidden
              onChange={e => {
                const f = e.target.files[0]
                if (f && f.size > 5 * 1024 * 1024) { alert('El archivo pasa de 5 MB.'); return }
                setArchivo(f || null)
              }} />
          </label>
          {archivo && <p className="detalle">📎 {archivo.name}</p>}
          <p className="nota">Recepción lo revisa y lo borra cuando lo ha validado.</p>
        </div>
      )}
      {bono && !necesitaArchivo(bono) && (
        <p className="aviso azul">No hace falta subir nada: lo comprobarán con tu DNI al recoger la pulsera.</p>
      )}
    </section>
  )
}
