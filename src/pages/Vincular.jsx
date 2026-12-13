import { useState } from 'react'
import { supabase } from '../lib/supabase'

// Para quien ya es abonado: une su cuenta nueva con la ficha que tiene en la piscina
export default function Vincular({ onHecho, onCancelar }) {
  const [documento, setDocumento] = useState('')
  const [codigo, setCodigo] = useState('')
  const [pideCodigo, setPideCodigo] = useState(false)
  const [error, setError] = useState(null)
  const [enviando, setEnviando] = useState(false)

  async function enviar(e) {
    e.preventDefault()
    setEnviando(true); setError(null)
    const { error } = await supabase.rpc('vincular_cuenta', { p_documento: documento, p_codigo: codigo || null })
    setEnviando(false)
    if (!error) return onHecho()
    if (/código/i.test(error.message)) setPideCodigo(true)
    setError(error.message)
  }

  return (
    <div>
      <h1>Ya soy abonado</h1>
      <p className="entradilla">Escribe tu DNI para unir esta cuenta a tu ficha de la piscina. Si el correo con el que has entrado es el mismo que tienes en recepción, no hace falta nada más.</p>
      <form className="tarjeta" onSubmit={enviar}>
        <label>DNI o NIE
          <input required value={documento} onChange={e => setDocumento(e.target.value.toUpperCase())} />
        </label>
        {pideCodigo && (
          <label>Código de vinculación
            <input value={codigo} onChange={e => setCodigo(e.target.value.toUpperCase())} placeholder="Te lo dan en recepción" />
            <small>Tu correo no coincide con el de tu ficha. Pide en recepción un código (vale 7 días).</small>
          </label>
        )}
        {error && <p className="aviso naranja">{error}</p>}
        <button className="boton" disabled={enviando}>{enviando ? 'Comprobando…' : 'Vincular mi ficha'}</button>
      </form>
      <button className="enlace" onClick={onCancelar}>← Volver</button>
    </div>
  )
}
