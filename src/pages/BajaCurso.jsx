import { useEffect, useState } from 'react'
import { supabase, avisar } from '../lib/supabase'
import { euros, fecha } from '../lib/catalogo'
import { grupoTexto } from '../lib/cursos'

export default function BajaCurso({ inscripcion, nombre, onHecho, onCancelar }) {
  const [calc, setCalc] = useState(null)
  const [error, setError] = useState(null)
  const [enviando, setEnviando] = useState(false)
  const i = inscripcion
  const sinEmpezar = calc && calc.fecha_efecto < i.fecha_inicio

  useEffect(() => {
    supabase.rpc('calcular_baja_curso', { p_inscripcion: i.id }).single()
      .then(({ data, error }) => error ? setError(error.message) : setCalc(data))
  }, [i.id])

  async function confirmar() {
    setEnviando(true)
    const { data, error } = await supabase.from('solicitudes').insert({
      centro_id: i.centro_id, persona_id: i.persona_id, tipo: 'baja_curso', inscripcion_id: i.id, estado: 'enviada',
    }).select('id').single()
    setEnviando(false)
    if (error) return setError(error.message)
    avisar(data.id)
    onHecho(data.id)
  }

  return (
    <div>
      <button className="enlace" onClick={onCancelar}>← Volver</button>
      <h1>Baja del curso{nombre ? ` de ${nombre}` : ''}</h1>
      <div className="tarjeta resumen">
        <div className="fila"><span>Grupo</span><strong>{i.grupos.nivel}</strong></div>
        <div className="fila"><span>Horario</span><strong>{grupoTexto(i.grupos)}</strong></div>
        <div className="fila"><span>Precio</span><strong>{euros(i.precio)} · {i.grupos.temporalidad}</strong></div>
        <div className="fila"><span>{i.fecha_inicio > new Date().toISOString().slice(0, 10) ? 'Empieza el' : 'Pagado hasta'}</span>
          <strong>{fecha(i.fecha_inicio > new Date().toISOString().slice(0, 10) ? i.fecha_inicio : i.fin_periodo)}</strong></div>
      </div>

      {!calc && !error && <p className="cargando">Calculando…</p>}
      {error && <p className="aviso error">{error}</p>}

      {calc && (sinEmpezar ? (
        <div className="aviso azul"><p>El curso todavía no ha empezado: si confirmas, se anula la inscripción y la plaza queda libre.</p></div>
      ) : calc.en_margen ? (
        <div className="aviso naranja">
          <p><strong>El plazo para la baja de este trimestre acabó el día {calc.dia_limite}.</strong></p>
          <p>Puedes pedirla igualmente: recepción decidirá si termina el {fecha(calc.fecha_si_se_acepta)} o si se cobra un trimestre más
            (terminaría el {fecha(calc.fecha_efecto)}).</p>
        </div>
      ) : (
        <div className="aviso azul">
          <p>Si confirmas, <strong>el último día de clase será el {fecha(calc.fecha_efecto)}</strong> y no se cobrará el trimestre siguiente.</p>
          <p className="detalle">La baja hay que pedirla antes del día {calc.dia_limite} del último mes del trimestre.</p>
        </div>
      ))}

      <div className="acciones">
        <button className="boton peligro-lleno" disabled={!calc || enviando} onClick={confirmar}>{enviando ? 'Enviando…' : 'Confirmar baja'}</button>
        <button className="boton secundario" onClick={onCancelar}>No, sigue en el curso</button>
      </div>
    </div>
  )
}
