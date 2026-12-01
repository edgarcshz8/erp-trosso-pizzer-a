import React, { useState, useEffect } from 'react'
import Layout from '../../../components/Layout'
import api from '../../../lib/api'
import toast from 'react-hot-toast'
import LoadingSpinner from '../../../components/LoadingSpinner'

export default function SettingsPage() {
  const [settings, setSettings] = useState({
    business_name: '',
    voucher_text: '',
    half_half_rule: 'expensive',
    pizza_slice_pct: '25',
    pizza_slice_price: '',
    business_day_end: '04:00',
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [apiKey, setApiKey] = useState(null)
  const [loadingKey, setLoadingKey] = useState(false)
  const [keyVisible, setKeyVisible] = useState(false)

  useEffect(() => {
    api.get('/settings').then(r => {
      setSettings(prev => ({ ...prev, ...r.data }))
    }).catch(() => {}).finally(() => setLoading(false))
    api.get('/web-orders/api-key').then(r => setApiKey(r.data.api_key)).catch(() => {})
  }, [])

  const handleRegenerateKey = async () => {
    if (!confirm('¿Regenerar API key? El desarrollador web deberá actualizar la clave en su integración.')) return
    setLoadingKey(true)
    try {
      const r = await api.post('/web-orders/api-key/regenerate')
      setApiKey(r.data.api_key)
      setKeyVisible(true)
      toast.success('API key regenerada')
    } catch {
      toast.error('Error al regenerar API key')
    } finally {
      setLoadingKey(false)
    }
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      await api.put('/settings', settings)
      toast.success('Configuración guardada')
    } catch (err) {
      toast.error('Error al guardar')
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <Layout title="Configuración"><LoadingSpinner /></Layout>

  return (
    <Layout title="Configuración">
      <div className="max-w-xl">
        <div className="card space-y-5">
          <div>
            <h3 className="font-semibold text-gray-800 mb-4">Datos del negocio</h3>
            <div className="space-y-3">
              <div>
                <label className="label">Nombre del negocio</label>
                <input className="input" value={settings.business_name || ''} onChange={e => setSettings(s => ({ ...s, business_name: e.target.value }))} />
              </div>
              <div>
                <label className="label">Texto del voucher</label>
                <textarea className="input min-h-[80px]" value={settings.voucher_text || ''} onChange={e => setSettings(s => ({ ...s, voucher_text: e.target.value }))} placeholder="Mensaje en el comprobante..." />
              </div>
            </div>
          </div>

          <div className="border-t border-gray-100 pt-4">
            <h3 className="font-semibold text-gray-800 mb-4">Opciones de pizza</h3>
            <div>
              <label className="label">Regla precio mitad/mitad</label>
              <select className="input" value={settings.half_half_rule || 'expensive'} onChange={e => setSettings(s => ({ ...s, half_half_rule: e.target.value }))}>
                <option value="expensive">Precio más caro</option>
                <option value="average">Promedio de ambas</option>
              </select>
              <p className="text-xs text-gray-400 mt-1">Define cómo se calcula el precio de la pizza mitad y mitad.</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">% de stock que descuenta un trozo</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="1"
                    max="100"
                    className="input"
                    value={settings.pizza_slice_pct || '25'}
                    onChange={e => setSettings(s => ({ ...s, pizza_slice_pct: e.target.value }))}
                  />
                  <span className="text-sm text-gray-500 whitespace-nowrap">% del total</span>
                </div>
                <p className="text-xs text-gray-400 mt-1">Ej: 25 = descuenta ¼ de los ingredientes.</p>
              </div>
              <div>
                <label className="label">Precio por defecto del trozo</label>
                <input
                  type="number"
                  min="0"
                  className="input"
                  value={settings.pizza_slice_price || ''}
                  onChange={e => setSettings(s => ({ ...s, pizza_slice_price: e.target.value }))}
                  placeholder="Ej: 2000"
                />
                <p className="text-xs text-gray-400 mt-1">Se usa cuando el producto no tiene un tamaño "Trozo".</p>
              </div>
            </div>
          </div>

          <div className="border-t border-gray-100 pt-4">
            <h3 className="font-semibold text-gray-800 mb-4">Horario</h3>
            <div>
              <label className="label">Fin del día laboral</label>
              <input type="time" className="input" value={settings.business_day_end || '04:00'} onChange={e => setSettings(s => ({ ...s, business_day_end: e.target.value }))} />
              <p className="text-xs text-gray-400 mt-1">Hora a partir de la cual se considera un nuevo día (ej: 04:00 para ventas nocturnas).</p>
            </div>
          </div>

          <div className="border-t border-gray-100 pt-4">
            <h3 className="font-semibold text-gray-800 mb-1">Integración con página web</h3>
            <p className="text-xs text-gray-400 mb-3">
              Comparte esta clave con el desarrollador de la página web. Debe enviarla en el header <code className="bg-gray-100 px-1 rounded">X-Api-Key</code> al hacer POST a <code className="bg-gray-100 px-1 rounded">/api/web-orders</code>.
            </p>
            <div className="flex items-center gap-2">
              <input
                readOnly
                className="input font-mono text-sm flex-1"
                type={keyVisible ? 'text' : 'password'}
                value={apiKey || ''}
                placeholder="Sin clave generada"
              />
              <button
                type="button"
                onClick={() => setKeyVisible(v => !v)}
                className="btn-ghost text-xs px-3 py-2 whitespace-nowrap"
              >
                {keyVisible ? 'Ocultar' : 'Mostrar'}
              </button>
              <button
                type="button"
                onClick={() => { navigator.clipboard.writeText(apiKey || ''); toast.success('Clave copiada') }}
                disabled={!apiKey}
                className="btn-ghost text-xs px-3 py-2 whitespace-nowrap"
              >
                Copiar
              </button>
              <button
                type="button"
                onClick={handleRegenerateKey}
                disabled={loadingKey}
                className="btn-ghost text-xs px-3 py-2 whitespace-nowrap text-amber-600 hover:bg-amber-50"
              >
                {loadingKey ? '...' : 'Regenerar'}
              </button>
            </div>
          </div>

          <div className="pt-4">
            <button onClick={handleSave} disabled={saving} className="btn-primary">
              {saving ? 'Guardando...' : 'Guardar configuración'}
            </button>
          </div>
        </div>
      </div>
    </Layout>
  )
}
