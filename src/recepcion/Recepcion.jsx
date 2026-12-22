import { useEffect, useState, useCallback } from 'react'
import { supabase } from '../lib/supabase'
import { euros } from '../lib/catalogo'
import Ficha from './Ficha'
import Abonados from './Abonados'
import Grupos from './Grupos'
import Temporada from './Temporada'
import Especiales from '../especiales/Especiales'
import AquaCurs from './AquaCurs'
import Actividades from './Actividades'
import Caja from './Caja'
import { grupoTexto, conDias } from '../lib/cursos'

const FILTROS = [
  { id: 'pendientes', nombre: 'Pendientes', estados: ['enviada', 'en_revision'] },
  { id: 'correccion', nombre: 'Esperando corrección', estados: ['requiere_correccion'] },
  { id: 'aprobadas', nombre: 'Para recoger pulsera', estados: ['aprobada'] },
  { id: 'cerradas', nombre: 'Cerradas', estados: ['completada', 'rechazada', 'anulada'] },
]

export const SELECT_SOLICITUD =
  '*, personas(*), productos(*), bonificaciones(*), documentos(*), abono:abonos!solicitudes_abono_id_fkey(*, productos(*)), grupo:grupos(*), inscripcion:inscripciones!solicitudes_inscripcion_id_fkey(*)'
const TIPO = { alta: 'Alta', baja: 'Baja', cambio: 'Cambio', renovacion: 'Renovación', curso: 'Curso', baja_curso: 'Baja de curso' }

export default function Recepcion({ catalogo, user }) {
  const [seccion, setSeccion] = useState('solicitudes')
  const [avisos, setAvisos] = useState(0)
  useEffect(() => {
    supabase.from('avisos_aquacurs').select('id', { count: 'exact', head: true }).eq('centro_id', catalogo.centro.id).is('resuelto_at', null)
      .then(({ count }) => setAvisos(count || 0))
  }, [catalogo.centro.id])
  return (
    <div>
      <div className="pestanas estrecho recepcion-tabs no-imprimir">
        <button className={seccion === 'solicitudes' ? 'activa' : ''} onClick={() => setSeccion('solicitudes')}>Solicitudes</button>
        <button className={seccion === 'caja' ? 'activa' : ''} onClick={() => setSeccion('caja')}>Caja</button>
        <button className={seccion === 'abonados' ? 'activa' : ''} onClick={() => setSeccion('abonados')}>Abonados</button>
        <button className={seccion === 'actividades' ? 'activa' : ''} onClick={() => setSeccion('actividades')}>Actividades</button>
        <button className={seccion === 'grupos' ? 'activa' : ''} onClick={() => setSeccion('grupos')}>Grupos</button>
        <button className={seccion === 'colegios' ? 'activa' : ''} onClick={() => setSeccion('colegios')}>Colegios</button>
        <button className={seccion === 'temporada' ? 'activa' : ''} onClick={() => setSeccion('temporada')}>Temporada</button>
        <button className={seccion === 'aquacurs' ? 'activa' : ''} onClick={() => setSeccion('aquacurs')}>AquaCurs{avisos ? <span className="contador">{avisos}</span> : null}</button>
      </div>
      {seccion === 'solicitudes' ? <Solicitudes catalogo={catalogo} user={user} />
        : seccion === 'abonados' ? <Abonados catalogo={catalogo} /> : seccion === 'temporada' ? <Temporada catalogo={catalogo} /> : seccion === 'colegios' ? <Especiales catalogo={catalogo} /> : seccion === 'actividades' ? <Actividades catalogo={catalogo} /> : seccion === 'caja' ? <Caja catalogo={catalogo} /> : seccion === 'aquacurs' ? <AquaCurs catalogo={catalogo} onCambio={setAvisos} /> : <Grupos catalogo={catalogo} />}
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
          const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })
          const docPendiente = s.documentos.some(d => d.estado === 'pendiente')
          return (
            <button key={s.id} className="tabla-fila" onClick={() => setAbierta(s.id)}>
              <span className="col-nombre">
                <strong>{s.personas.nombre} {s.personas.apellido1}</strong>
                <small>{s.personas.documento} · {new Date(s.created_at).toLocaleDateString('es-ES')}</small>
              </span>
              <span className="col-producto">
                <span className={`tipo ${s.tipo}`}>{TIPO[s.tipo]}</span>{' '}
                {s.tipo === 'baja' ? s.abono?.productos.nombre : ['curso', 'baja_curso'].includes(s.tipo) ? `${s.grupo?.nivel} · ${s.grupo?.codigo}` : s.productos?.nombre}
                <small>{s.tipo === 'curso' ? `${grupoTexto(conDias(s.grupo, s.dias))} · desde ${new Date(s.inicio_curso + 'T12:00').toLocaleDateString('es-ES')}` : ['baja', 'baja_curso'].includes(s.tipo)
                  ? `Último día ${new Date(s.fecha_efecto + 'T12:00').toLocaleDateString('es-ES')}${s.fuera_plazo ? ' · FUERA DE PLAZO' : ''}`
                  : `${s.productos?.temporalidad}${s.packs.length ? ` · ${s.packs.join(', ')}` : ''}`}</small>
              </span>
              <span className="col-extra">
                {s.bonificaciones && <span className="etiqueta naranja">{s.bonificaciones.nombre}</span>}
                {docPendiente && <span className="etiqueta azul">Justificante</span>}
                {s.estado === 'aprobada' && s.reserva_hasta &&
                  <span className={`etiqueta ${s.reserva_hasta <= hoy ? 'naranja' : 'verde'}`}>
                    {s.reserva_hasta < hoy ? 'Caduca esta noche' : s.reserva_hasta === hoy ? 'Último día para pagar' : `Reservada hasta ${new Date(s.reserva_hasta + 'T12:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'numeric' })}`}
                  </span>}
                {s.caducada && <span className="etiqueta rojo">Sin pagar a tiempo</span>}
              </span>
              <strong className="col-precio">{s.precio != null ? euros(s.precio) : ''}</strong>
            </button>
          )
        })}
      </div>
    </div>
  )
}
