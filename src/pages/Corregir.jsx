import { useState } from 'react'
import { supabase, avisar } from '../lib/supabase'

// El usuario sube un justificante nuevo y la solicitud vuelve a recepción
export default function Corregir({ solicitud, user, persona, onHecho }) {
  const [archivo, setArchivo] = useState(null)
  const [enviando, setEnviando] = useState(false)
  const bono = solicitud.bonificaciones
  const pideArchivo = bono && bono.codigo !== 'menor_30'

  async function reenviar() {
    setEnviando(true)
    try {
      if (archivo) {
        const ext = (archivo.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '')
        const ruta = `${user.id}/${solicitud.id}/${bono.codigo}-${Date.now()}.${ext}`
        const { error: e1 } = await supabase.storage.from('justificantes').upload(ruta, archivo)
        if (e1) throw new Error('No se ha podido subir el archivo.')
        const { error: e2 } = await supabase.from('documentos').insert({
          centro_id: solicitud.centro_id, persona_id: persona.id, solicitud_id: solicitud.id, tipo: bono.codigo, storage_path: ruta,
        })
        if (e2) throw e2
      }
      const { error } = await supabase.from('solicitudes').update({ estado: 'enviada' }).eq('id', solicitud.id)
      if (error) throw error
      avisar(solicitud.id)
      onHecho()
    } catch (e) {
      alert(e.message)
      setEnviando(false)
    }
  }

  return (
    <div className="corregir">
      {pideArchivo && (
        <label className="boton secundario archivo">
          {archivo ? `📎 ${archivo.name}` : 'Subir el justificante de nuevo'}
          <input type="file" accept="image/*,application/pdf" hidden onChange={e => setArchivo(e.target.files[0] || null)} />
        </label>
      )}
      <button className="boton" disabled={enviando || (pideArchivo && !archivo)} onClick={reenviar}>
        {enviando ? 'Enviando…' : 'Reenviar a recepción'}
      </button>
    </div>
  )
}
