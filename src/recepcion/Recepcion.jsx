import { useEffect, useState, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { euros } from '../lib/catalogo'
import Ficha from './Ficha'
import Abonados from './Abonados'

const FILTROS = [
  { id: 'pendientes', nombre: 'Pendientes', estados: ['enviada', 'en_revision'] },
  { id: 'correccion', nombre: 'Esperando corrección', estados: ['requiere_correccion'] },
  { id: 'aprobadas', nombre: 'Para recoger pulsera', estados: ['aprobada'] },
  { id: 'cerradas', nombre: 'Cerradas', estados: ['completada', 'rechazada'] },
]

export const SELECT_SOLICITUD =
  '*, personas(*), productos(*), bonificaciones(*), documentos(*), abono:abonos!solicitudes_abono_id_fkey(*, productos(*))'
const TIPO = { alta: 'Alta', baja: 'Baja', cambio: 'Cambio', renovacion: 'Renovación' }

export default function Recepcion({ catalogo, user }) {
  const [seccion, setSeccion] = useState('solicitudes')
  return (
    <div>
      <div className="pestanas estrecho">
        <button className={seccion === 'solicitudes' ? 'activa' : ''} onClick={() => setSeccion('solicitudes')}>Solicitudes</button>
        <button className={seccion === 'abonados' ? 'activa' : ''} onClick={() => setSeccion('abonados')}>Abonados</button>
      </div>
      {seccion === 'solicitudes' ? <Solicitudes catalogo={catalogo} user={user} /> : <Abonados catalogo={catalogo} />}
    </div>
  )
}

function Solicitudes({ catalogo, user }) {
  const [filtro, setFiltro] = useState('pendientes')
  const [lista, setLista] = useState(null)
  const [cuentas, setCuentas] = useState({})
  const [abierta, setAbierta] = useState(null)
  const [buscar, setBuscar] = useState('')

  const cargar = useCallback(async () => {
    const { data, error } = await supabase.from('solicitudes').select(SELECT_SOLICITUD)
      .eq('centro_id', catalogo.centro.id).neq('estado', 'borrador').order('created_at', { ascending: true })
    if (error) return alert(error.message)
    const c = {}
    for (const f of FILTROS) c[f.id] = data.filter(s => f.estados.includes(s.estado)).length
    setCuentas(c)
    setLista(data)
  }, [catalogo.centro.id])

  useEffect(() => { cargar() }, [cargar])

  const estados = FILTROS.find(f => f.id === filtro).estados
  const q = buscar.trim().toLowerCase()
  const visibles = (lista || []).filter(s => estados.includes(s.estado)).filter(s => !q ||
    `${s.personas.nombre} ${s.personas.apellido1} ${s.personas.apellido2 || ''} ${s.personas.documento || ''}`.toLowerCase().includes(q))

  if (abierta) return (
    <Ficha id={abierta} user={user} onVolver={() => { setAbierta(null); cargar() }} />
  )

  return (
    <div>
      <h1>Solicitudes</h1>
      <div className="filtros">
        {FILTROS.map(f => (
          <button key={f.id} className={filtro === f.id ? 'activo' : ''} onClick={() => setFiltro(f.id)}>
            {f.nombre}{cuentas[f.id] ? <span className="contador">{cuentas[f.id]}</span> : null}
          </button>
        ))}
      </div>
      <input className="buscador" placeholder="Buscar por nombre o DNI" value={buscar} onChange={e => setBuscar(e.target.value)} />

      {!lista && <p className="cargando">Cargando…</p>}
      {lista && !visibles.length && <p className="nota">No hay solicitudes aquí.</p>}

      <div className="tabla">
        {visibles.map(s => {
          const docPendiente = s.documentos.some(d => d.estado === 'pendiente')
          return (
            <button key={s.id} className="tabla-fila" onClick={() => setAbierta(s.id)}>
              <span className="col-nombre">
                <strong>{s.personas.nombre} {s.personas.apellido1}</strong>
                <small>{s.personas.documento} · {new Date(s.created_at).toLocaleDateString('es-ES')}</small>
              </span>
              <span className="col-producto">
                <span className={`tipo ${s.tipo}`}>{TIPO[s.tipo]}</span>{' '}
                {s.tipo === 'baja' ? s.abono?.productos.nombre : s.productos?.nombre}
                <small>{s.tipo === 'baja'
                  ? `Último día ${new Date(s.fecha_efecto + 'T12:00').toLocaleDateString('es-ES')}${s.fuera_plazo ? ' · FUERA DE PLAZO' : ''}`
                  : `${s.productos?.temporalidad}${s.packs.length ? ` · ${s.packs.join(', ')}` : ''}`}</small>
              </span>
              <span className="col-extra">
                {s.bonificaciones && <span className="etiqueta naranja">{s.bonificaciones.nombre}</span>}
                {docPendiente && <span className="etiqueta azul">Justificante</span>}
              </span>
              <strong className="col-precio">{s.precio != null ? euros(s.precio) : ''}</strong>
            </button>
          )
        })}
      </div>
    </div>
  )
}
