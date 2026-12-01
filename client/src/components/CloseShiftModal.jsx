import React, { useState, useEffect, useRef } from 'react'
import Modal from './Modal'
import api from '../lib/api'
import toast from 'react-hot-toast'
import { formatCLP } from '../lib/format'
import { ExclamationTriangleIcon, CheckCircleIcon } from '@heroicons/react/24/outline'

export default function CloseShiftModal({ shift, open, onClose, onSave }) {
  const [form, setForm] = useState({ counted_cash: '', counted_transfer: '', counted_card: '', counted_junaeb: '', notes: '' })
  const [detail, setDetail] = useState(null)
  const [products, setProducts] = useState([])
  const [productCounts, setProductCounts] = useState({})
  const [loading, setLoading] = useState(false)
  const [submitError, setSubmitError] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const inputRefs = useRef({})

  useEffect(() => {
    if (open && shift) {
      api.get(`/shifts/${shift.id}`).then(r => setDetail(r.data)).catch(() => {})
      api.get('/products?active=true').then(r => setProducts(r.data)).catch(() => {})
    }
  }, [open, shift?.id])

  const requiredMethods = [
    { key: 'counted_cash',     label: 'Efectivo' },
    { key: 'counted_transfer', label: 'Transferencia' },
    { key: 'counted_card',     label: 'Tarjeta' },
    { key: 'counted_junaeb',   label: 'Junaeb' },
  ]

  const handleSubmit = async () => {
    // Front-end required validation
    const errors = {}
    let firstErrorKey = null
    for (const m of requiredMethods) {
      if (form[m.key] === '') {
        errors[m.key] = `El monto de ${m.label} es obligatorio. Ingresa 0 si no hubo ventas por ese medio.`
        if (!firstErrorKey) firstErrorKey = m.key
      }
    }
    for (const p of products) {
      const key = `product_${p.id}`
      if ((productCounts[p.id] ?? '') === '') {
        errors[key] = `Ingresa la cantidad de "${p.name}" (puede ser 0).`
        if (!firstErrorKey) firstErrorKey = key
      }
    }
    if (firstErrorKey) {
      setFieldErrors(errors)
      inputRefs.current[firstErrorKey]?.focus()
      return
    }

    setLoading(true)
    setSubmitError(null)
    setFieldErrors({})
    try {
      const product_counts = Object.entries(productCounts)
        .filter(([, qty]) => qty !== '' && parseFloat(qty) >= 0)
        .map(([product_id, qty]) => {
          const p = products.find(p => p.id === parseInt(product_id))
          return { product_id: parseInt(product_id), product_name: p?.name || '', counted_qty: parseFloat(qty) }
        })
        .filter(item => item.counted_qty > 0)

      await api.post(`/shifts/${shift.id}/close`, { ...form, product_counts })
      toast.success('Turno cerrado')
      onSave()
    } catch (err) {
      if (!err.response) {
        setSubmitError({
          message: 'No pudimos conectarnos. Revisa tu internet e inténtalo de nuevo. Tus datos del arqueo no se perdieron.',
          retryable: true,
        })
        return
      }
      const status = err.response.status
      const data = err.response.data || {}
      if (status === 401 || status === 403) {
        setSubmitError({ message: 'Tu sesión expiró. Inicia sesión de nuevo para cerrar el turno.', retryable: false })
        return
      }
      if (data.code === 'VALIDATION_ERROR' && data.field) {
        setFieldErrors({ [data.field]: data.message })
        setSubmitError({ message: data.message, retryable: false })
        return
      }
      if (data.code === 'SHIFT_ALREADY_CLOSED') {
        setSubmitError({ message: data.message, retryable: false })
        return
      }
      const errorId = data.error_id ? ` (código: ${data.error_id})` : ''
      setSubmitError({
        message: data.message || `Ocurrió un error inesperado al cerrar el turno${errorId}. Inténtalo de nuevo o contacta a soporte.`,
        retryable: true,
      })
    } finally {
      setLoading(false)
    }
  }

  const totals = detail?.totals || {}
  const methods = [
    { key: 'counted_cash',     label: 'Efectivo',      expected: totals.expected_cash || 0 },
    { key: 'counted_transfer', label: 'Transferencia', expected: totals.by_method?.transferencia || 0 },
    { key: 'counted_card',     label: 'Tarjeta',       expected: totals.by_method?.tarjeta || 0 },
    { key: 'counted_junaeb',   label: 'Junaeb',        expected: totals.by_method?.junaeb || 0 },
  ]

  // Group products by category
  const productsByCategory = products.reduce((acc, p) => {
    const cat = p.category_name || 'Sin categoría'
    if (!acc[cat]) acc[cat] = []
    acc[cat].push(p)
    return acc
  }, {})

  return (
    <Modal open={open} onClose={onClose} title="Cerrar turno — Arqueo de caja" size="lg"
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">Cancelar</button>
          <button onClick={handleSubmit} disabled={loading} className="btn-danger">
            {loading ? 'Cerrando...' : 'Cerrar turno'}
          </button>
        </>
      }>
      <div className="space-y-4">
        {/* Inline submit error */}
        {submitError && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 flex gap-2">
            <ExclamationTriangleIcon className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-sm text-red-700">{submitError.message}</p>
              {submitError.retryable && (
                <button
                  onClick={handleSubmit}
                  disabled={loading}
                  className="mt-2 text-xs font-medium text-red-700 underline hover:no-underline"
                >
                  Reintentar
                </button>
              )}
            </div>
          </div>
        )}

        {/* Cash count */}
        <div>
          <div className="font-semibold text-sm text-gray-700 mb-3">Conteo físico de caja</div>
          <div className="space-y-3">
            {methods.map(m => {
              const counted = parseFloat(form[m.key] || 0)
              const diff = form[m.key] !== '' ? counted - parseFloat(m.expected) : null
              const fieldErr = fieldErrors[m.key]
              return (
                <div key={m.key}>
                  <div className="flex items-center justify-between mb-1">
                    <label className="label mb-0">{m.label}</label>
                    {detail && (
                      <span className="text-xs text-gray-400">
                        Esperado: <span className="font-medium text-gray-600">{formatCLP(m.expected)}</span>
                      </span>
                    )}
                  </div>
                  <input
                    ref={el => { inputRefs.current[m.key] = el }}
                    type="number"
                    className={`input ${fieldErr ? 'border-red-400 focus:ring-red-300' : ''}`}
                    value={form[m.key]}
                    onChange={e => { setForm(f => ({ ...f, [m.key]: e.target.value })); setFieldErrors(fe => ({ ...fe, [m.key]: undefined })) }}
                    min="0"
                    placeholder="0"
                  />
                  {fieldErr && (
                    <p className="text-xs mt-1 text-red-600 flex items-center gap-1">
                      <ExclamationTriangleIcon className="w-3.5 h-3.5" />{fieldErr}
                    </p>
                  )}
                  {!fieldErr && diff !== null && (
                    <div className={`text-xs mt-1 font-medium flex items-center gap-1 ${diff === 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                      {diff === 0
                        ? <><CheckCircleIcon className="w-3.5 h-3.5" /> Cuadra</>
                        : <><ExclamationTriangleIcon className="w-3.5 h-3.5" /> Diferencia: {diff > 0 ? '+' : ''}{formatCLP(diff)}</>
                      }
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {/* Product inventory count */}
        {products.length > 0 && (
          <div className="border-t border-gray-100 pt-4">
            <div className="font-semibold text-sm text-gray-700 mb-1">Conteo de inventario de productos</div>
            <p className="text-xs text-gray-400 mb-3">Ingresa la cantidad física disponible de cada producto. Usa 0 si no hay stock.</p>
            <div className="space-y-4 max-h-64 overflow-y-auto pr-1">
              {Object.entries(productsByCategory).map(([cat, prods]) => (
                <div key={cat}>
                  <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">{cat}</div>
                  <div className="space-y-2">
                    {prods.map(p => {
                      const prodKey = `product_${p.id}`
                      const prodErr = fieldErrors[prodKey]
                      return (
                        <div key={p.id} className="flex items-start gap-3">
                          <span className="text-sm text-gray-700 flex-1 truncate pt-2">{p.name}</span>
                          <div className="shrink-0">
                            <input
                              ref={el => { inputRefs.current[prodKey] = el }}
                              type="number"
                              min="0"
                              step="1"
                              placeholder="0"
                              className={`input w-24 text-center ${prodErr ? 'border-red-400 focus:ring-red-300' : ''}`}
                              value={productCounts[p.id] ?? ''}
                              onChange={e => { setProductCounts(prev => ({ ...prev, [p.id]: e.target.value })); setFieldErrors(fe => ({ ...fe, [prodKey]: undefined })) }}
                            />
                            {prodErr && (
                              <p className="text-xs mt-1 text-red-600 flex items-center gap-1">
                                <ExclamationTriangleIcon className="w-3.5 h-3.5 shrink-0" />Requerido
                              </p>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Notes */}
        <div className="border-t border-gray-100 pt-4">
          <label className="label">Notas del turno</label>
          <textarea
            className="input min-h-[72px]"
            value={form.notes}
            onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
            placeholder="Observaciones del turno..."
          />
        </div>
      </div>
    </Modal>
  )
}
