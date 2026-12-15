import { useEffect, useState } from 'react'
import { supabase, avisar } from '../lib/supabase'
import { euros, fecha } from '../lib/catalogo'

export default function Baja({ abono, persona, onHecho, onCancelar }) {
  const [calc, setCalc] = useState(null)
  const [error, setError] = useState(null)
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    supabase.rpc('calcular_baja', { p_abono: abono.id }).single()
      .then(({ data, error }) => error ? setError(error.message) : setCalc(data))
  }, [abono.id])

  async function confirmar() {
    setEnviando(true)
    const { data, error } = await supabase.from('solicitudes').insert({
      centro_id: abono.centro_id, persona_id: persona.id, tipo: 'baja', abono_id: abono.id, estado: 'enviada',
    }).select('id').single()
    setEnviando(false)
    if (error) return setError(error.message)
    avisar(data.id)
    onHecho(data.id)
  }

  return (
    <div>
      <button className="enlace" onClick={onCancelar}>← Volver</button>
      <h1>Darme de baja</h1>
      <div className="tarjeta resumen">
        <div className="fila"><span>Abono</span><strong>{abono.productos.nombre}</strong></div>
        <div className="fila"><span>Pago</span><strong>{abono.productos.temporalidad} · {euros(abono.precio)}</strong></div>
        <div className="fila"><span>Pagado hasta</span><strong>{fecha(abono.fin_periodo)}</strong></div>
      </div>

      {!calc && !error && <p className="cargando">Calculando…</p>}
      {error && <p className="aviso error">{error}</p>}

      {calc && (calc.en_margen ? (
        <div className="aviso naranja">
          <p><strong>El plazo para darte de baja este periodo acabó el día {calc.dia_limite}.</strong></p>
          <p>Puedes pedirla igualmente: recepción decidirá si aún la aplica a este periodo (terminarías el {fecha(calc.fecha_si_se_acepta)})
            o si se te cobra uno más (terminarías el {fecha(calc.fecha_efecto)}).</p>
        </div>
      ) : (
        <div className="aviso azul">
          <p>Si te das de baja ahora, <strong>tu último día será el {fecha(calc.fecha_efecto)}</strong> y no se te cobrará nada más.</p>
          {calc.fecha_efecto > abono.fin_periodo && <p>Has pedido la baja después del día {calc.dia_limite}: el periodo siguiente ya cuenta como renovado y se cobra.</p>}
        </div>
      ))}

      <details className="tarjeta">
        <summary><strong>¿Me devuelven lo que ya he pagado?</strong></summary>
        <p className="detalle">Solo en dos casos, según la ordenanza municipal:</p>
        <ul className="detalle">
          <li><strong>Causa médica:</strong> un informe que diga expresamente que se te prohíbe o desaconseja la actividad durante más tiempo del contratado.</li>
          <li><strong>Cambio de domicilio</strong> a más de 40 km, con el nuevo empadronamiento.</li>
        </ul>
        <p className="detalle">Se devuelven los meses (trimestral) o trimestres (anual) que no hayas usado, a partir de la fecha en que lo pidas;
          en el mensual, solo si no has usado ese mes. La devolución se pide con una instancia en el Registro General del Ayuntamiento, no desde aquí.</p>
      </details>

      <div className="acciones">
        <button className="boton peligro-lleno" disabled={!calc || enviando} onClick={confirmar}>{enviando ? 'Enviando…' : 'Confirmar baja'}</button>
        <button className="boton secundario" onClick={onCancelar}>No, me quedo</button>
      </div>
    </div>
  )
}
