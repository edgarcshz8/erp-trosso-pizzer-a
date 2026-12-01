import React, { useState, useEffect } from 'react'
import Layout from '../../../components/Layout'
import Modal from '../../../components/Modal'
import Badge from '../../../components/Badge'
import api from '../../../lib/api'
import toast from 'react-hot-toast'
import { formatCLP, formatDateTime } from '../../../lib/format'
import LoadingSpinner from '../../../components/LoadingSpinner'
import { CheckCircleIcon, XCircleIcon, EyeIcon, ClockIcon } from '@heroicons/react/24/outline'

const STATUS_LABEL = { pending: 'Pendiente', accepted: 'Aceptado', rejected: 'Rechazado' }
const STATUS_VARIANT = { pending: 'warning', accepted: 'success', rejected: 'error' }

function OrderDetailModal({ order, onClose, onAccept, onReject }) {
  const items = Array.isArray(order.items) ? order.items : JSON.parse(order.items || '[]')
  const isPending = order.status === 'pending'

  return (
    <Modal open={true} onClose={onClose} title={`Pedido web #${order.id}`} size="lg"
      footer={
        <>
          <button onClick={onClose} className="btn-ghost">Cerrar</button>
          {isPending && (
            <>
              <button onClick={() => onReject(order.id)} className="btn-danger">Rechazar</button>
              <button onClick={() => onAccept(order.id)} className="btn-primary">Aceptar pedido</button>
            </>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-gray-50 rounded-xl p-3">
            <div className="text-xs text-gray-400 mb-0.5">Cliente</div>
            <div className="font-semibold text-sm text-gray-800">{order.customer_name}</div>
          </div>
          <div className="bg-gray-50 rounded-xl p-3">
            <div className="text-xs text-gray-400 mb-0.5">Dirección</div>
            <div className="font-semibold text-sm text-gray-800">{order.customer_address || '—'}</div>
          </div>
          <div className="bg-gray-50 rounded-xl p-3">
            <div className="text-xs text-gray-400 mb-0.5">Método de pago</div>
            <div className="font-semibold text-sm text-gray-800 capitalize">{order.payment_method || '—'}</div>
          </div>
          <div className="bg-gray-50 rounded-xl p-3">
            <div className="text-xs text-gray-400 mb-0.5">Recibido</div>
            <div className="font-semibold text-sm text-gray-800">{formatDateTime(order.received_at)}</div>
          </div>
        </div>

        <div>
          <div className="font-semibold text-sm text-gray-700 mb-2">Detalle del pedido</div>
          <div className="rounded-xl overflow-hidden border border-gray-200">
            <table className="w-full text-sm">
              <thead className="bg-gray-50">
                <tr>
                  <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500 uppercase">Producto</th>
                  <th className="px-3 py-2 text-center text-xs font-semibold text-gray-500 uppercase">Cant.</th>
                  <th className="px-3 py-2 text-right text-xs font-semibold text-gray-500 uppercase">Precio unit.</th>
                  <th className="px-3 py-2 text-right text-xs font-semibold text-gray-500 uppercase">Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item, i) => (
                  <tr key={i} className="border-t border-gray-100">
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-gray-800">
                        {item.product_name}{item.size_name ? ` (${item.size_name})` : ''}
                      </div>
                      {Array.isArray(item.extras) && item.extras.length > 0 && (
                        <div className="text-xs text-gray-400 mt-0.5">+ {item.extras.join(', ')}</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-center text-gray-700">{item.quantity}</td>
                    <td className="px-3 py-2.5 text-right text-gray-600">{formatCLP(item.unit_price)}</td>
                    <td className="px-3 py-2.5 text-right font-semibold">{formatCLP(item.unit_price * item.quantity)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-gray-50 rounded-xl p-3 space-y-1.5 text-sm">
          <div className="flex justify-between text-gray-500">
            <span>Subtotal productos</span>
            <span>{formatCLP(order.subtotal)}</span>
          </div>
          <div className="flex justify-between text-gray-500">
            <span>Costo de envío</span>
            <span>{formatCLP(order.delivery_cost)}</span>
          </div>
          <div className="flex justify-between font-bold text-gray-800 text-base border-t border-gray-200 pt-1.5 mt-1.5">
            <span>Total a pagar</span>
            <span className="text-brand-red">{formatCLP(order.total)}</span>
          </div>
        </div>

        {order.notes && (
          <div className="bg-blue-50 border border-blue-100 rounded-xl p-3 text-sm text-blue-700">
            <span className="font-semibold">Nota del cliente:</span> {order.notes}
          </div>
        )}
      </div>
    </Modal>
  )
}

export default function WebOrdersPage() {
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState('all')
  const [selected, setSelected] = useState(null)

  const load = async () => {
    setLoading(true)
    try {
      const params = statusFilter !== 'all' ? `?status=${statusFilter}` : ''
      const r = await api.get(`/web-orders${params}`)
      setOrders(r.data)
    } catch {}
    setLoading(false)
  }

  useEffect(() => { load() }, [statusFilter])

  const handleAccept = async (id) => {
    try {
      await api.patch(`/web-orders/${id}/accept`)
      toast.success('Pedido aceptado — venta creada')
      setSelected(null)
      load()
    } catch (err) {
      toast.error(err.response?.data?.message || 'Error al aceptar pedido')
    }
  }

  const handleReject = async (id) => {
    if (!confirm('¿Rechazar este pedido?')) return
    try {
      await api.patch(`/web-orders/${id}/reject`)
      toast.success('Pedido rechazado')
      setSelected(null)
      load()
    } catch (err) {
      toast.error(err.response?.data?.message || 'Error al rechazar pedido')
    }
  }

  const stats = {
    total: orders.length,
    pending: orders.filter(o => o.status === 'pending').length,
    accepted: orders.filter(o => o.status === 'accepted').length,
    rejected: orders.filter(o => o.status === 'rejected').length,
    revenue: orders.filter(o => o.status === 'accepted').reduce((s, o) => s + parseFloat(o.total), 0),
  }

  return (
    <Layout title="Pedidos desde la web">
      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="card p-3 text-center">
          <div className="text-xs text-gray-400">Pendientes</div>
          <div className="font-bold text-2xl text-amber-500">{stats.pending}</div>
        </div>
        <div className="card p-3 text-center">
          <div className="text-xs text-gray-400">Aceptados</div>
          <div className="font-bold text-2xl text-emerald-600">{stats.accepted}</div>
        </div>
        <div className="card p-3 text-center">
          <div className="text-xs text-gray-400">Rechazados</div>
          <div className="font-bold text-2xl text-red-500">{stats.rejected}</div>
        </div>
        <div className="card p-3 text-center">
          <div className="text-xs text-gray-400">Total facturado</div>
          <div className="font-bold text-lg text-brand-red">{formatCLP(stats.revenue)}</div>
        </div>
      </div>

      {/* Filter */}
      <div className="flex gap-2 mb-4">
        {['all','pending','accepted','rejected'].map(s => (
          <button key={s}
            onClick={() => setStatusFilter(s)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              statusFilter === s
                ? 'bg-brand-red text-white'
                : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}>
            {s === 'all' ? 'Todos' : STATUS_LABEL[s]}
          </button>
        ))}
      </div>

      {/* Table */}
      {loading ? <LoadingSpinner /> : (
        <div className="card overflow-hidden p-0">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">#</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Recibido</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Cliente</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Dirección</th>
                <th className="px-4 py-3 text-right text-xs font-semibold text-gray-500 uppercase">Total</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Pago</th>
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Estado</th>
                <th className="px-4 py-3"></th>
              </tr>
            </thead>
            <tbody>
              {orders.map(o => (
                <tr key={o.id} className="border-b border-gray-100 hover:bg-gray-50">
                  <td className="px-4 py-3 font-mono text-gray-500">#{o.id}</td>
                  <td className="px-4 py-3 text-gray-600">{formatDateTime(o.received_at)}</td>
                  <td className="px-4 py-3 font-medium text-gray-800">{o.customer_name}</td>
                  <td className="px-4 py-3 text-gray-500 max-w-[180px] truncate">{o.customer_address || '—'}</td>
                  <td className="px-4 py-3 text-right font-semibold text-brand-red">{formatCLP(o.total)}</td>
                  <td className="px-4 py-3 text-gray-500 capitalize">{o.payment_method || '—'}</td>
                  <td className="px-4 py-3">
                    <Badge variant={STATUS_VARIANT[o.status]}>{STATUS_LABEL[o.status]}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    <button onClick={() => setSelected(o)} className="text-xs text-brand-red hover:underline flex items-center gap-1">
                      <EyeIcon className="w-3.5 h-3.5" />Ver
                    </button>
                  </td>
                </tr>
              ))}
              {orders.length === 0 && (
                <tr><td colSpan={8} className="py-10 text-center text-gray-400">No hay pedidos{statusFilter !== 'all' ? ` con estado "${STATUS_LABEL[statusFilter]}"` : ''}</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <OrderDetailModal
          order={selected}
          onClose={() => setSelected(null)}
          onAccept={handleAccept}
          onReject={handleReject}
        />
      )}
    </Layout>
  )
}
