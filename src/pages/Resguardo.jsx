import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { fecha } from '../lib/catalogo'

// Resguardo de baja: lo que antes se entregaba en papel en recepción
export default function Resguardo({ solicitudId, centro, onVolver }) {
  const [s, setS] = useState(null)
  useEffect(() => {
    supabase.from('solicitudes')
      .select('*, personas(nombre, apellido1, apellido2, documento), abono:abonos!solicitudes_abono_id_fkey(fin_periodo, productos(nombre, temporalidad)), grupo:grupos(nivel, codigo, temporalidad)')
      .eq('id', solicitudId).single().then(({ data }) => setS(data))
  }, [solicitudId])
  if (!s) return <p className="cargando">Cargando…</p>
  const p = s.personas
  const confirmada = s.estado === 'completada'

  return (
    <div>
      <div className="no-imprimir acciones">
        <button className="enlace" onClick={onVolver}>← Volver</button>
        <button className="boton secundario" onClick={() => window.print()}>Imprimir o guardar en PDF</button>
      </div>
      <div className="tarjeta resguardo">
        <p className="sobretitulo">{centro.nombre}</p>
        <h1>Resguardo de baja</h1>
        <p className="detalle">Referencia {s.id.slice(0, 8).toUpperCase()}</p>
        <div className="resumen">
          <div className="fila"><span>Titular</span><strong>{p.nombre} {p.apellido1} {p.apellido2 || ''}</strong></div>
          <div className="fila"><span>Documento</span><strong>{p.documento}</strong></div>
          <div className="fila"><span>Servicio</span><strong>{s.grupo ? `Curso ${s.grupo.nivel} · ${s.grupo.codigo} (${s.grupo.temporalidad})` : `${s.abono?.productos.nombre} (${s.abono?.productos.temporalidad})`}</strong></div>
          <div className="fila"><span>Fecha de la petición</span><strong>{new Date(s.created_at).toLocaleString('es-ES')}</strong></div>
          <div className="fila"><span>{s.grupo ? 'Último día de clase' : 'Último día de uso'}</span><strong>{fecha(s.fecha_efecto)}</strong></div>
          <div className="fila"><span>Estado</span><strong>{confirmada ? 'Confirmada por recepción' : s.estado === 'rechazada' ? 'Rechazada' : 'Pendiente de confirmar'}</strong></div>
        </div>
        <p className="nota">{confirmada
          ? 'La baja está tramitada: no se emitirán más recibos de este servicio después de la fecha indicada.'
          : 'Este documento acredita la fecha en que se pidió la baja.'}</p>
      </div>
    </div>
  )
}
