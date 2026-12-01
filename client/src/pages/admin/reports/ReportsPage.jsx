import React, { useState, useEffect } from 'react'
import Layout from '../../../components/Layout'
import api from '../../../lib/api'
import toast from 'react-hot-toast'
import { formatCLP, formatDateTime } from '../../../lib/format'
import {
  BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, Cell
} from 'recharts'
import LoadingSpinner from '../../../components/LoadingSpinner'
import Modal from '../../../components/Modal'
import Badge from '../../../components/Badge'

const TABS = ['Ventas', 'Ventas Web', 'Costos', 'Pérdidas y Ganancias']
const COLORS = ['#E30613', '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899']

function SalesReport({ dateFrom, dateTo }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true)
    const params = new URLSearchParams()
    if (dateFrom) params.append('date_from', dateFrom)
    if (dateTo) params.append('date_to', dateTo)
    api.get(`/reports/sales?${params}`).then(r => setData(r.data)).catch(() => {}).finally(() => setLoading(false))
  }, [dateFrom, dateTo])

  if (loading) return <LoadingSpinner />
  if (!data) return <div className="text-gray-400 text-center py-8">Error al cargar datos</div>

  const { summary, top_products, daily, top_extras } = data
  const dailyData = daily?.map(d => ({
    date: new Date(d.date).toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit' }),
    total: parseFloat(d.total),
    count: parseInt(d.count)
  })) || []

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {[
          { label: 'Total ventas', value: formatCLP(summary.total_revenue), color: 'text-brand-red' },
          { label: 'Transacciones', value: summary.sale_count, color: 'text-gray-800' },
          { label: 'Descuentos', value: formatCLP(summary.total_discount), color: 'text-amber-600' },
          { label: 'Ticket promedio', value: summary.sale_count > 0 ? formatCLP(summary.total_revenue / summary.sale_count) : '$0', color: 'text-blue-600' },
        ].map(k => (
          <div key={k.label} className="card">
            <div className="text-xs text-gray-400 uppercase tracking-wide mb-1">{k.label}</div>
            <div className={`text-2xl font-bold ${k.color}`}>{k.value}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {[
          { label: 'Venta al paso', value: summary.paso || 0, count: summary.paso_count || 0, color: 'text-blue-600', bg: 'bg-blue-50', border: 'border-blue-200' },
          { label: 'Venta delivery', value: summary.delivery || 0, count: summary.delivery_count || 0, color: 'text-amber-600', bg: 'bg-amber-50', border: 'border-amber-200' },
        ].map(ch => {
          const pct = summary.total_revenue > 0 ? (ch.value / summary.total_revenue * 100).toFixed(0) : 0
          return (
            <div key={ch.label} className={`card border-2 ${ch.border} ${ch.bg}`}>
              <div className="text-xs text-gray-500 uppercase tracking-wide mb-1">{ch.label}</div>
              <div className={`text-2xl font-bold ${ch.color}`}>{formatCLP(ch.value)}</div>
              <div className="text-xs text-gray-400 mt-1">{ch.count} transacciones · {pct}% del total</div>
            </div>
          )
        })}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="card">
          <div className="font-semibold text-sm text-gray-700 mb-4">Por método de pago</div>
          <div className="space-y-3">
            {[['Efectivo', summary.cash], ['Transferencia', summary.transfer], ['Tarjeta', summary.card], ['Junaeb', summary.junaeb]].map(([label, val]) => {
              const pct = summary.total_revenue > 0 ? (val / summary.total_revenue * 100).toFixed(0) : 0
              return (
                <div key={label}>
                  <div className="flex justify-between text-sm mb-1">
                    <span className="text-gray-600">{label}</span>
                    <span className="font-semibold">{formatCLP(val || 0)} ({pct}%)</span>
                  </div>
                  <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                    <div className="h-full bg-brand-red rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="card">
          <div className="font-semibold text-sm text-gray-700 mb-4">Top 8 productos</div>
          {top_products?.length > 0 ? (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={top_products.slice(0, 8)} layout="vertical">
                <XAxis type="number" tick={{ fontSize: 10 }} tickFormatter={v => `$${(v/1000).toFixed(0)}k`} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 10 }} width={90} />
                <Tooltip formatter={v => formatCLP(v)} />
                <Bar dataKey="revenue" fill="#E30613" radius={[0, 4, 4, 0]}>
                  {top_products.slice(0, 8).map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          ) : <div className="text-gray-300 text-sm text-center py-8">Sin datos</div>}
        </div>
      </div>

      {top_products?.length > 0 && (
        <div className="card overflow-hidden p-0">
          <div className="px-4 py-3 border-b border-gray-100 font-semibold text-sm text-gray-700">Venta por producto</div>
          <table className="w-full text-sm">
            <thead className="bg-gray-50"><tr>
              <th className="px-4 py-2 text-left text-xs font-semibold text-gray-400 uppercase">Producto</th>
              <th className="px-4 py-2 text-right text-xs font-semibold text-gray-400 uppercase">Cant.</th>
              <th className="px-4 py-2 text-right text-xs font-semibold text-gray-400 uppercase">Total</th>
            </tr></thead>
            <tbody>
              {top_products.map((p, i) => (
                <tr key={i} className="border-t border-gray-100 hover:bg-gray-50">
                  <td className="px-4 py-2.5 font-medium text-gray-800">{p.name}</td>
                  <td className="px-4 py-2.5 text-right text-gray-600">{parseInt(p.qty_sold)}</td>
                  <td className="px-4 py-2.5 text-right font-semibold text-brand-red">{formatCLP(p.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {top_extras?.length > 0 && (
        <div className="card overflow-hidden p-0">
          <div className="px-4 py-3 border-b border-gray-100 font-semibold text-sm text-gray-700">Extras vendidos</div>
          <table className="w-full text-sm">
            <thead className="bg-gray-50"><tr>
              <th className="px-4 py-2 text-left text-xs font-semibold text-gray-400 uppercase">Ingrediente extra</th>
              <th className="px-4 py-2 text-right text-xs font-semibold text-gray-400 uppercase">Cantidad</th>
              <th className="px-4 py-2 text-right text-xs font-semibold text-gray-400 uppercase">Total recaudado</th>
            </tr></thead>
            <tbody>
              {top_extras.map((e, i) => (
                <tr key={i} className="border-t border-gray-100 hover:bg-gray-50">
                  <td className="px-4 py-2.5 font-medium text-gray-800">{e.name}</td>
                  <td className="px-4 py-2.5 text-right text-gray-600">{parseInt(e.qty_sold)}</td>
                  <td className="px-4 py-2.5 text-right font-semibold text-brand-red">{formatCLP(e.revenue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {dailyData.length > 0 && (
        <div className="card">
          <div className="font-semibold text-sm text-gray-700 mb-4">Evolución diaria</div>
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={dailyData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} />
              <YAxis tickFormatter={v => `$${(v/1000).toFixed(0)}k`} tick={{ fontSize: 11 }} />
              <Tooltip formatter={v => formatCLP(v)} />
              <Line type="monotone" dataKey="total" stroke="#E30613" strokeWidth={2} dot={false} name="Total" />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  )
}

function CostsReport() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    api.get('/reports/costs').then(r => setData(r.data)).catch(() => {}).finally(() => setLoading(false))
  }, [])

  if (loading) return <LoadingSpinner />
  if (!data) return null

  return (
    <div className="space-y-6">
      <div className="card">
        <div className="font-semibold text-sm text-gray-700 mb-1">Valor total inventario</div>
        <div className="text-3xl font-bold text-brand-red">{formatCLP(data.total_inventory_value)}</div>
      </div>
      <div className="card overflow-hidden p-0">
        <div className="px-4 py-3 border-b border-gray-100 font-semibold text-sm text-gray-700">Margen por producto</div>
        <table className="w-full text-sm">
          <thead className="bg-gray-50"><tr>
            <th className="px-4 py-2 text-left text-xs font-semibold text-gray-400">Producto</th>
            <th className="px-4 py-2 text-right text-xs font-semibold text-gray-400">Precio</th>
            <th className="px-4 py-2 text-right text-xs font-semibold text-gray-400">Costo</th>
            <th className="px-4 py-2 text-right text-xs font-semibold text-gray-400">Margen</th>
            <th className="px-4 py-2 text-right text-xs font-semibold text-gray-400">%</th>
          </tr></thead>
          <tbody>
            {data.products?.map(p => (
              <tr key={p.id} className="border-b border-gray-100 hover:bg-gray-50">
                <td className="px-4 py-2 font-medium text-gray-800">{p.name}</td>
                <td className="px-4 py-2 text-right">{formatCLP(p.price)}</td>
                <td className="px-4 py-2 text-right text-gray-500">{formatCLP(p.total_cost)}</td>
                <td className={`px-4 py-2 text-right font-semibold ${parseFloat(p.margin) >= 0 ? 'text-emerald-600' : 'text-red-500'}`}>{formatCLP(p.margin)}</td>
                <td className={`px-4 py-2 text-right font-bold ${parseFloat(p.margin_pct) >= 50 ? 'text-emerald-600' : parseFloat(p.margin_pct) >= 30 ? 'text-amber-600' : 'text-red-500'}`}>{p.margin_pct}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function PLReport() {
  const now = new Date()
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [year, setYear] = useState(now.getFullYear())
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const months = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre']

  useEffect(() => {
    setLoading(true)
    api.get(`/reports/income-statement?month=${month}&year=${year}`).then(r => setData(r.data)).catch(() => {}).finally(() => setLoading(false))
  }, [month, year])

  return (
    <div>
      <div className="flex gap-3 mb-5">
        <select className="input w-36" value={month} onChange={e => setMonth(parseInt(e.target.value))}>
          {months.map((m, i) => <option key={i+1} value={i+1}>{m}</option>)}
        </select>
        <select className="input w-24" value={year} onChange={e => setYear(parseInt(e.target.value))}>
          {[2024, 2025, 2026, 2027, 2028, 2029, 2030].map(y => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>

      {loading ? <LoadingSpinner /> : data && (
        <div className="card max-w-md">
          <h3 className="font-bold text-gray-800 mb-4">Estado de Resultados — {months[data.period.month-1]} {data.period.year}</h3>
          <div className="space-y-2 text-sm">
            {[
              { label: 'Ingresos brutos', value: data.revenue, bold: false },
              { label: 'Descuentos', value: -data.discounts, bold: false, color: 'text-amber-600' },
              { label: 'Ingresos netos', value: data.net_revenue, bold: true, border: true },
              { label: 'Costo de ventas (COGS)', value: -data.cogs, bold: false, color: 'text-red-500' },
              { label: 'Utilidad bruta', value: data.gross_profit, bold: true, border: true, pct: data.gross_margin_pct },
              { label: 'Gastos operacionales', value: -data.expenses, bold: false, color: 'text-red-500' },
              { label: 'Utilidad neta', value: data.net_profit, bold: true, border: true, big: true, pct: data.net_margin_pct },
            ].map((row, i) => (
              <div key={i} className={`flex justify-between items-center py-1.5 ${row.border ? 'border-t border-gray-200 mt-1' : ''}`}>
                <span className={`${row.bold ? 'font-bold text-gray-800' : 'text-gray-500'}`}>{row.label}</span>
                <div className="text-right">
                  <span className={`font-${row.bold ? 'bold' : 'medium'} ${row.big ? 'text-xl' : ''} ${row.color || (row.value >= 0 ? 'text-gray-800' : 'text-red-500')}`}>
                    {formatCLP(Math.abs(row.value))} {row.value < 0 ? '(pérdida)' : ''}
                  </span>
                  {row.pct !== undefined && <div className="text-xs text-gray-400">{row.pct}% margen</div>}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}


const STATUS_LABEL = { pending: 'Pendiente', accepted: 'Aceptado', rejected: 'Rechazado' }
const STATUS_VARIANT = { pending: 'warning', accepted: 'success', rejected: 'error' }

function WebOrderDetailModal({ order, onClose, onAccept, onReject }) {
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
            <div className="text-xs text-gray-400 mb-0.5">Tipo de entrega</div>
            <div className="font-semibold text-sm text-gray-800">
              {order.fulfillment_type === 'pickup' ? '🏠 Retiro en el local' : '🛵 Delivery'}
            </div>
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
            <span>Subtotal productos</span><span>{formatCLP(order.subtotal)}</span>
          </div>
          <div className="flex justify-between text-gray-500">
            <span>Costo de envío</span><span>{formatCLP(order.delivery_cost)}</span>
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

function WebOrdersReport({ dateFrom, dateTo }) {
  const [orders, setOrders] = useState([])
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState('all')
  const [selected, setSelected] = useState(null)

  const load = async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (statusFilter !== 'all') params.append('status', statusFilter)
      if (dateFrom) params.append('date_from', dateFrom)
      if (dateTo) params.append('date_to', dateTo)
      const r = await api.get(`/web-orders?${params}`)
      setOrders(r.data)
    } catch {}
    setLoading(false)
  }

  useEffect(() => { load() }, [statusFilter, dateFrom, dateTo])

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
    pending: orders.filter(o => o.status === 'pending').length,
    accepted: orders.filter(o => o.status === 'accepted').length,
    rejected: orders.filter(o => o.status === 'rejected').length,
    revenue: orders.filter(o => o.status === 'accepted').reduce((s, o) => s + parseFloat(o.total), 0),
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="card p-3 text-center">
          <div className="text-xs text-gray-400 uppercase tracking-wide mb-1">Pendientes</div>
          <div className="font-bold text-2xl text-amber-500">{stats.pending}</div>
        </div>
        <div className="card p-3 text-center">
          <div className="text-xs text-gray-400 uppercase tracking-wide mb-1">Aceptados</div>
          <div className="font-bold text-2xl text-emerald-600">{stats.accepted}</div>
        </div>
        <div className="card p-3 text-center">
          <div className="text-xs text-gray-400 uppercase tracking-wide mb-1">Rechazados</div>
          <div className="font-bold text-2xl text-red-500">{stats.rejected}</div>
        </div>
        <div className="card p-3 text-center">
          <div className="text-xs text-gray-400 uppercase tracking-wide mb-1">Total facturado</div>
          <div className="font-bold text-lg text-brand-red">{formatCLP(stats.revenue)}</div>
        </div>
      </div>

      <div className="flex gap-2">
        {['all', 'pending', 'accepted', 'rejected'].map(s => (
          <button key={s}
            onClick={() => setStatusFilter(s)}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              statusFilter === s ? 'bg-brand-red text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
            }`}>
            {s === 'all' ? 'Todos' : STATUS_LABEL[s]}
          </button>
        ))}
      </div>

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
                <th className="px-4 py-3 text-left text-xs font-semibold text-gray-500 uppercase">Entrega</th>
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
                  <td className="px-4 py-3 text-gray-500 text-xs">{o.retiro === 'local' ? 'Retiro local' : 'Delivery'}</td>
                  <td className="px-4 py-3 text-gray-500 capitalize">{o.payment_method || '—'}</td>
                  <td className="px-4 py-3">
                    <Badge variant={STATUS_VARIANT[o.status]}>{STATUS_LABEL[o.status]}</Badge>
                  </td>
                  <td className="px-4 py-3">
                    <button onClick={() => setSelected(o)} className="text-xs text-brand-red hover:underline">
                      Ver detalle
                    </button>
                  </td>
                </tr>
              ))}
              {orders.length === 0 && (
                <tr><td colSpan={9} className="py-10 text-center text-gray-400">No hay pedidos en este período</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {selected && (
        <WebOrderDetailModal
          order={selected}
          onClose={() => setSelected(null)}
          onAccept={handleAccept}
          onReject={handleReject}
        />
      )}
    </div>
  )
}

export default function ReportsPage() {
  const [activeTab, setActiveTab] = useState('Ventas')
  const [dateFrom, setDateFrom] = useState(() => {
    const d = new Date(); d.setDate(d.getDate() - 30); return d.toISOString().split('T')[0]
  })
  const [dateTo, setDateTo] = useState(new Date().toISOString().split('T')[0])

  const handleExport = async () => {
    try {
      const r = await api.get(`/reports/export?date_from=${dateFrom}&date_to=${dateTo}`, { responseType: 'blob' })
      const url = URL.createObjectURL(r.data)
      const a = document.createElement('a')
      a.href = url
      a.download = `ventas_${dateFrom}.xlsx`
      a.click()
      URL.revokeObjectURL(url)
    } catch {
      alert('Error al exportar')
    }
  }

  return (
    <Layout title="Reportes">
      {/* Date range filter */}
      {(activeTab === 'Ventas' || activeTab === 'Ventas Web') && (
        <div className="flex flex-wrap gap-3 items-center mb-5">
          <div className="flex items-center gap-2">
            <span className="text-sm text-gray-500">Desde</span>
            <input type="date" className="input w-36" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-gray-500">hasta</span>
            <input type="date" className="input w-36" value={dateTo} onChange={e => setDateTo(e.target.value)} />
          </div>
          {activeTab === 'Ventas' && (
            <button onClick={handleExport} className="btn-secondary text-sm ml-auto">
              📥 Exportar Excel
            </button>
          )}
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 mb-6 border-b border-gray-200">
        {TABS.map(tab => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors -mb-px
              ${activeTab === tab ? 'border-brand-red text-brand-red' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
          >
            {tab}
          </button>
        ))}
      </div>

      {activeTab === 'Ventas' && <SalesReport dateFrom={dateFrom} dateTo={dateTo} />}
      {activeTab === 'Ventas Web' && <WebOrdersReport dateFrom={dateFrom} dateTo={dateTo} />}
      {activeTab === 'Costos' && <CostsReport />}
      {activeTab === 'Pérdidas y Ganancias' && <PLReport />}
    </Layout>
  )
}
