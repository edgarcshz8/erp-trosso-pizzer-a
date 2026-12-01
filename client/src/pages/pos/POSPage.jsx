import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import api from '../../lib/api'
import { useShift } from '../../context/ShiftContext'
import { useAuth } from '../../context/AuthContext'
import ProductGrid from './ProductGrid'
import CartPanel from './CartPanel'
import PaymentModal from './PaymentModal'
import HalfHalfModal from './HalfHalfModal'
import ExtrasModal from './ExtrasModal'
import DeliveryModal from './DeliveryModal'
import Modal from '../../components/Modal'
import toast from 'react-hot-toast'
import { formatCLP } from '../../lib/format'
import { TruckIcon, Bars3Icon, XMarkIcon, ArrowRightOnRectangleIcon, GlobeAltIcon } from '@heroicons/react/24/outline'
import CloseShiftModal from '../../components/CloseShiftModal'

const MAX_ORDERS = 5

function WebOrderCard({ order, onAccept, onReject }) {
  const items = Array.isArray(order.items) ? order.items : JSON.parse(order.items || '[]')
  return (
    <div className="border-2 border-amber-200 bg-amber-50 rounded-xl p-3 space-y-2">
      <div className="flex justify-between items-start gap-2">
        <div>
          <div className="font-semibold text-sm text-gray-900">{order.customer_name}</div>
          {order.customer_address && <div className="text-xs text-gray-500">{order.customer_address}</div>}
          <div className="text-xs text-gray-400 mt-0.5">
            {order.fulfillment_type === 'pickup' ? 'Retiro local' : 'Delivery'}
            {order.payment_method ? ` · ${order.payment_method}` : ''}
          </div>
        </div>
        <div className="font-bold text-brand-red text-base shrink-0">
          ${parseFloat(order.total).toLocaleString('es-CL')}
        </div>
      </div>
      <div className="space-y-0.5">
        {items.map((item, i) => (
          <div key={i} className="text-xs text-gray-700">
            <span className="font-medium">{item.quantity}× {item.product_name}</span>
            {item.size_name && <span className="text-gray-400"> ({item.size_name})</span>}
            {Array.isArray(item.extras) && item.extras.length > 0 && (
              <span className="text-gray-400"> + {item.extras.join(', ')}</span>
            )}
          </div>
        ))}
      </div>
      {order.notes && <div className="text-xs italic text-blue-600">{order.notes}</div>}
      <div className="flex gap-2 pt-1">
        <button
          onClick={() => onAccept(order.id)}
          className="w-full py-1.5 text-xs font-semibold rounded-lg bg-brand-red text-white hover:opacity-90 transition-opacity"
        >
          Aceptar pedido
        </button>
      </div>
    </div>
  )
}

function WebActiveOrderCard({ order, onMarkDone }) {
  const items = Array.isArray(order.items) ? order.items : JSON.parse(order.items || '[]')
  const isDone = order.prep_status === 'done'
  return (
    <div className={`border-2 rounded-xl p-3 space-y-2 ${isDone ? 'border-emerald-200 bg-emerald-50' : 'border-blue-200 bg-blue-50'}`}>
      <div className="flex justify-between items-start gap-2">
        <div>
          <div className="font-semibold text-sm text-gray-900">{order.customer_name}</div>
          {order.customer_address && <div className="text-xs text-gray-500">{order.customer_address}</div>}
          <div className="text-xs text-gray-400 mt-0.5">
            {order.fulfillment_type === 'pickup' ? 'Retiro local' : 'Delivery'}
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="font-bold text-brand-red text-base">${parseFloat(order.total).toLocaleString('es-CL')}</div>
          {isDone && <div className="text-xs text-emerald-600 font-semibold mt-0.5">✓ Terminada</div>}
        </div>
      </div>
      <div className="space-y-0.5">
        {items.map((item, i) => (
          <div key={i} className="text-xs text-gray-700">
            <span className="font-medium">{item.quantity}× {item.product_name}</span>
            {item.size_name && <span className="text-gray-400"> ({item.size_name})</span>}
          </div>
        ))}
      </div>
      {order.notes && <div className="text-xs italic text-blue-600">{order.notes}</div>}
      {!isDone && (
        <button
          onClick={() => onMarkDone(order.id)}
          className="w-full py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
        >
          ✓ Marcar como terminada
        </button>
      )}
    </div>
  )
}

function WebOrdersPanel({ pendingOrders, activeOrders, onAccept, onReject, onMarkDone, onClose, loading }) {
  return (
    <div className="flex flex-col h-full bg-white">
      <div className="p-4 border-b border-gray-100 flex-shrink-0">
        <div className="flex bg-gray-100 rounded-xl p-1">
          <button onClick={onClose} className="flex-1 py-2.5 text-sm font-semibold rounded-lg text-gray-500 hover:text-gray-700 transition-colors">Al paso</button>
          <button onClick={onClose} className="flex-1 py-2.5 text-sm font-semibold rounded-lg text-gray-500 hover:text-gray-700 transition-colors">Delivery</button>
          <button className="flex-1 py-2.5 text-sm font-semibold rounded-lg bg-white text-brand-red shadow-sm">Web</button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {loading && (
          <div className="flex justify-center items-center py-10">
            <div className="w-5 h-5 border-2 border-brand-red border-t-transparent rounded-full animate-spin" />
          </div>
        )}

        {!loading && pendingOrders.length === 0 && activeOrders.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full py-16 text-gray-400">
            <GlobeAltIcon className="w-10 h-10 mb-3 opacity-30" />
            <p className="text-sm">Sin pedidos web</p>
          </div>
        )}

        {pendingOrders.length > 0 && (
          <div>
            <p className="text-xs font-bold text-amber-600 uppercase tracking-wide mb-2">
              Nuevos pedidos ({pendingOrders.length})
            </p>
            <div className="space-y-3">
              {pendingOrders.map(o => (
                <WebOrderCard key={o.id} order={o} onAccept={onAccept} onReject={onReject} />
              ))}
            </div>
          </div>
        )}

        {activeOrders.filter(o => o.prep_status !== 'done').length > 0 && (
          <div>
            <p className="text-xs font-bold text-blue-600 uppercase tracking-wide mb-2">
              Preparando ({activeOrders.filter(o => o.prep_status !== 'done').length})
            </p>
            <div className="space-y-3">
              {activeOrders.filter(o => o.prep_status !== 'done').map(o => (
                <WebActiveOrderCard key={o.id} order={o} onMarkDone={onMarkDone} />
              ))}
            </div>
          </div>
        )}

        {activeOrders.filter(o => o.prep_status === 'done').length > 0 && (
          <div>
            <p className="text-xs font-bold text-emerald-600 uppercase tracking-wide mb-2">
              Terminadas
            </p>
            <div className="space-y-2">
              {activeOrders.filter(o => o.prep_status === 'done').map(o => (
                <WebActiveOrderCard key={o.id} order={o} onMarkDone={onMarkDone} />
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

const newOrder = () => ({
  cart: [],
  channel: 'paso',
  customerName: '',
  customerAddress: '',
  appliedPromo: null,
})

export default function POSPage() {
  const navigate = useNavigate()
  const { currentShift, refresh: refreshShift } = useShift()
  const { user, logout } = useAuth()

  const [products, setProducts] = useState([])
  const [categories, setCategories] = useState([])
  const [promotions, setPromotions] = useState([])

  const [orders, setOrders] = useState(() => Array.from({ length: MAX_ORDERS }, newOrder))
  const [activeOrderIdx, setActiveOrderIdx] = useState(0)

  const [searchQ, setSearchQ] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('Todas')

  const [showPayment, setShowPayment] = useState(false)
  const [showHalfHalf, setShowHalfHalf] = useState(false)
  const [showExtras, setShowExtras] = useState(false)
  const [showDelivery, setShowDelivery] = useState(false)
  const [showOpenShift, setShowOpenShift] = useState(false)
  const [showCartMobile, setShowCartMobile] = useState(false)
  const [closingShift, setClosingShift] = useState(null)

  const [settings, setSettings] = useState({})
  const [webOrdersCount, setWebOrdersCount] = useState(0)
  const [deliveryCount, setDeliveryCount] = useState(0)
  const [showWebPanel, setShowWebPanel] = useState(false)
  const showWebPanelRef = useRef(false)
  useEffect(() => { showWebPanelRef.current = showWebPanel }, [showWebPanel])
  const [webPendingOrders, setWebPendingOrders] = useState([])
  const [webActiveOrders, setWebActiveOrders] = useState([])
  const [loadingWebPanel, setLoadingWebPanel] = useState(false)
  const [prevCounts, setPrevCounts] = useState([])
  const [showCountReview, setShowCountReview] = useState(false)
  const [countObservations, setCountObservations] = useState({})
  const [pendingProduct, setPendingProduct] = useState(null)
  const [pendingCartItem, setPendingCartItem] = useState(null)
  const [showPizzaOption, setShowPizzaOption] = useState(false)
  const [openingAmount, setOpeningAmount] = useState('')
  const [payLoading, setPayLoading] = useState(false)
  const [openShiftLoading, setOpenShiftLoading] = useState(false)

  useEffect(() => {
    api.get('/products?active=true').then(r => setProducts(r.data)).catch(() => {})
    api.get('/categories').then(r => setCategories(r.data)).catch(() => {})
    api.get('/promotions?active_only=true').then(r => setPromotions(r.data)).catch(() => {})
    api.get('/settings').then(r => setSettings(r.data)).catch(() => {})
  }, [])

  const fetchWebOrdersCount = useCallback(() => {
    api.get('/web-orders/pending-count').then(r => setWebOrdersCount(r.data.count)).catch(() => {})
  }, [])

  const fetchDeliveryCount = useCallback(() => {
    api.get('/sales/delivery-count').then(r => setDeliveryCount(r.data.count)).catch(() => {})
  }, [])

  useEffect(() => {
    fetchWebOrdersCount()
    fetchDeliveryCount()
    const interval = setInterval(() => {
      fetchWebOrdersCount()
      fetchDeliveryCount()
    }, 30000)
    return () => clearInterval(interval)
  }, [fetchWebOrdersCount, fetchDeliveryCount])

  // SSE: update globe badge instantly when a new web order arrives
  useEffect(() => {
    const token = localStorage.getItem('token')
    if (!token) return
    const es = new EventSource(`/api/web-orders/events?token=${encodeURIComponent(token)}`)
    es.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data)
        if (data.type === 'new_order') {
          fetchWebOrdersCount()
          if (showWebPanelRef.current) loadWebPanel()
        }
      } catch {}
    }
    return () => es.close()
  }, [fetchWebOrdersCount])

  const loadWebPanel = async () => {
    setLoadingWebPanel(true)
    try {
      const shiftFilter = currentShift?.opened_at
        ? `&date_from=${encodeURIComponent(currentShift.opened_at)}`
        : ''
      const [pendingR, activeR, oldPreparingR] = await Promise.all([
        api.get('/web-orders?status=pending'),
        api.get(`/web-orders?status=accepted${shiftFilter}`),
        api.get('/web-orders?status=accepted&prep_status=preparing'),
      ])
      // Merge current-shift accepted + still-preparing from previous shifts (dedup by id)
      const currentIds = new Set(activeR.data.map(o => o.id))
      const merged = [
        ...activeR.data,
        ...oldPreparingR.data.filter(o => !currentIds.has(o.id)),
      ]
      setWebPendingOrders(pendingR.data)
      setWebActiveOrders(merged)
    } catch {}
    setLoadingWebPanel(false)
  }

  const handleOpenWebPanel = () => {
    setShowWebPanel(true)
    loadWebPanel()
  }

  const handleAcceptWebOrder = async (id) => {
    try {
      await api.patch(`/web-orders/${id}/accept`)
      toast.success('Pedido aceptado')
      loadWebPanel()
      fetchWebOrdersCount()
      fetchDeliveryCount()
    } catch (err) {
      toast.error(err.response?.data?.message || 'Error al aceptar pedido')
    }
  }

  const handleRejectWebOrder = async (id) => {
    if (!confirm('¿Rechazar este pedido?')) return
    try {
      await api.patch(`/web-orders/${id}/reject`)
      toast.success('Pedido rechazado')
      loadWebPanel()
      fetchWebOrdersCount()
    } catch (err) {
      toast.error(err.response?.data?.message || 'Error al rechazar pedido')
    }
  }

  const handleMarkOrderDone = async (id) => {
    try {
      await api.patch(`/web-orders/${id}/prep-status`, { prep_status: 'done' })
      setWebActiveOrders(prev => prev.map(o => o.id === id ? { ...o, prep_status: 'done' } : o))
      fetchDeliveryCount()
    } catch {
      toast.error('Error al actualizar estado')
    }
  }

  // Active order helpers
  const activeOrder = orders[activeOrderIdx]
  const { cart, channel, customerName, customerAddress, appliedPromo } = activeOrder

  const updateActiveOrder = (updates) => {
    setOrders(prev => prev.map((o, i) => i === activeOrderIdx ? { ...o, ...updates } : o))
  }

  const updateCart = (updater) => {
    setOrders(prev => prev.map((o, i) =>
      i === activeOrderIdx
        ? { ...o, cart: typeof updater === 'function' ? updater(o.cart) : updater }
        : o
    ))
  }

  const addWholeToCart = useCallback((product) => {
    const price = parseFloat(product.price)

    setOrders(prev => {
      const order = prev[activeOrderIdx]
      const idx = order.cart.findIndex(i =>
        i.product_id === product.id && !i.is_half_half && !(i.extras?.length)
      )
      const newCart = idx >= 0
        ? order.cart.map((item, i) => i === idx ? { ...item, quantity: item.quantity + 1 } : item)
        : [...order.cart, {
            product_id: product.id,
            name: product.name,
            unit_price: price,
            base_price: price,
            quantity: 1,
            discount: 0,
            is_half_half: false,
            category_name: product.category_name,
          }]
      return prev.map((o, i) => i === activeOrderIdx ? { ...o, cart: newCart } : o)
    })
  }, [activeOrderIdx])

  const addToCart = useCallback((product) => {
    if (product.is_pizza) {
      setPendingProduct(product)
      setShowPizzaOption(true)
      return
    }
    addWholeToCart(product)
  }, [addWholeToCart])

  const handleHalfHalfConfirm = ({ half1, half2 }) => {
    const p1 = parseFloat(half1.price)
    const p2 = parseFloat(half2.price)

    setPendingCartItem({
      product_id: pendingProduct.id,
      name: pendingProduct.name,
      unit_price: Math.max(p1, p2),
      base_price: Math.max(p1, p2),
      quantity: 1,
      discount: 0,
      is_half_half: true,
      half1_product_id: half1.id,
      half1_name: half1.name,
      half1_base_price: p1,
      half2_product_id: half2.id,
      half2_name: half2.name,
      half2_base_price: p2,
    })
    setShowHalfHalf(false)
    setShowExtras(true)
  }

  const handleExtrasConfirm = (extras) => {
    const extrasTotal = extras.reduce((s, e) => s + parseFloat(e.price) * e.quantity, 0)
    updateCart(prev => [...prev, {
      ...pendingCartItem,
      unit_price: pendingCartItem.unit_price + extrasTotal,
      extras,
      extras_total: extrasTotal,
    }])
    setShowExtras(false)
    setPendingCartItem(null)
    setPendingProduct(null)
  }

  const handleQtyChange = (idx, delta) => {
    updateCart(prev => {
      const newQty = prev[idx].quantity + delta
      if (newQty <= 0) return prev.filter((_, i) => i !== idx)
      return prev.map((item, i) => i === idx ? { ...item, quantity: newQty } : item)
    })
  }

  const handleRemove = (idx) => {
    updateCart(prev => prev.filter((_, i) => i !== idx))
  }

  const handlePay = () => {
    if (!currentShift && channel !== 'delivery') {
      setShowOpenShift(true)
      return
    }
    setShowPayment(true)
  }

  const handlePaymentConfirm = async ({ method, cashReceived, change }) => {
    if (cart.length === 0) return
    setPayLoading(true)

    try {
      const items = cartWithPromos.map(item => ({
        product_id: item.product_id,
        size_id: item.size_id || null,
        quantity: item.quantity,
        unit_price: item.unit_price,
        discount: item.discount || 0,
        is_half_half: item.is_half_half || false,
        half1_product_id: item.half1_product_id || null,
        half2_product_id: item.half2_product_id || null,
        notes: item.notes || null,
        extras: item.extras || [],
        is_slice: item.is_slice || false,
      }))

      await api.post('/sales', {
        items,
        channel,
        payment_method: channel === 'delivery' ? null : method,
        cash_received: cashReceived,
        customer_name: customerName || null,
        customer_address: customerAddress || null,
      })

      toast.success(`Pedido ${activeOrderIdx + 1} registrado`)
      setOrders(prev => prev.map((o, i) => i === activeOrderIdx ? newOrder() : o))
      setShowPayment(false)
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error al registrar venta')
    } finally {
      setPayLoading(false)
    }
  }

  const handlePreOpen = async () => {
    try {
      const r = await api.get('/shifts/last-counts')
      if (r.data.length > 0) {
        setPrevCounts(r.data)
        setCountObservations({})
        setShowCountReview(true)
        return
      }
    } catch {}
    setShowOpenShift(true)
  }

  const handleOpenShift = async (observations = {}) => {
    setOpenShiftLoading(true)
    try {
      const count_observations = Object.entries(observations)
        .filter(([, obs]) => obs.trim() !== '')
        .map(([id, observation]) => ({ id: parseInt(id), observation }))

      await api.post('/shifts/open', {
        opening_amount: parseFloat(openingAmount) || 0,
        count_observations,
      })
      await refreshShift()
      toast.success('Turno abierto correctamente')
      setShowOpenShift(false)
      setShowCountReview(false)
      setOpeningAmount('')
      setPrevCounts([])
      setCountObservations({})
    } catch (err) {
      toast.error(err.response?.data?.error || 'Error al abrir turno')
    } finally {
      setOpenShiftLoading(false)
    }
  }

  const cartWithPromos = useMemo(() => {
    return cart.map(item => {
      if (!appliedPromo) return { ...item, discount: 0, promo_name: null }

      const matches =
        appliedPromo.applies_to === 'all' ||
        (appliedPromo.applies_to === 'product' && parseInt(appliedPromo.product_id) === parseInt(item.product_id))

      if (!matches) return { ...item, discount: 0, promo_name: null }

      const unitPrice = item.unit_price
      const qty = item.quantity
      let discount = 0

      if (appliedPromo.type === 'percentage') {
        discount = Math.round(unitPrice * qty * parseFloat(appliedPromo.value) / 100)
      } else if (appliedPromo.type === 'discount') {
        discount = parseFloat(appliedPromo.value) * qty
      } else if (appliedPromo.type === '2x1') {
        discount = Math.floor(qty / 2) * unitPrice
      }

      return { ...item, discount, promo_name: appliedPromo.name }
    })
  }, [cart, appliedPromo])

  const total = cartWithPromos.reduce((s, i) => s + i.unit_price * i.quantity - (i.discount || 0), 0)

  const orderTabs = (
    <div className="flex gap-1 px-2 pt-2 bg-white border-b border-gray-100">
      {orders.map((order, i) => {
        const itemCount = order.cart.reduce((s, item) => s + item.quantity, 0)
        const isActive = i === activeOrderIdx
        return (
          <button
            key={i}
            onClick={() => setActiveOrderIdx(i)}
            className={`relative flex-1 py-2 text-xs font-bold rounded-t-xl transition-all active:scale-95
              ${isActive
                ? 'bg-brand-red text-white shadow-sm'
                : itemCount > 0
                  ? 'bg-red-50 text-brand-red'
                  : 'text-gray-400 hover:bg-gray-100'}`}
          >
            P{i + 1}
            {itemCount > 0 && (
              <span className={`absolute -top-1.5 -right-0.5 w-4 h-4 rounded-full text-[9px] font-bold flex items-center justify-center leading-none
                ${isActive ? 'bg-white text-brand-red' : 'bg-brand-red text-white'}`}>
                {itemCount > 9 ? '9+' : itemCount}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )

  const cartPanelProps = {
    items: cartWithPromos,
    channel,
    onChannelChange: (v) => updateActiveOrder({ channel: v }),
    onQtyChange: handleQtyChange,
    onRemove: handleRemove,
    onPay: handlePay,
    onClearCart: () => updateActiveOrder({ cart: [] }),
    customerName,
    onCustomerNameChange: (v) => updateActiveOrder({ customerName: v }),
    customerAddress,
    onCustomerAddressChange: (v) => updateActiveOrder({ customerAddress: v }),
    promotions,
    appliedPromo,
    onApplyPromo: (v) => updateActiveOrder({ appliedPromo: v }),
    onShowWebPanel: handleOpenWebPanel,
  }

  return (
    <div className="fixed inset-0 bg-gray-50 flex flex-col" style={{ top: 0, left: 0, right: 0, bottom: 0 }}>
      {/* POS Topbar */}
      <header className="h-16 bg-white border-b border-gray-200 flex items-center px-4 gap-2 flex-shrink-0 z-10">
        <button onClick={() => navigate('/dashboard')} className="p-3 hover:bg-gray-100 rounded-xl transition-colors">
          <Bars3Icon className="w-5 h-5 text-gray-500" />
        </button>
        <img src="/logo.jpg" alt="Trosso Colosso" className="w-9 h-9 rounded-xl object-cover" />
        <span className="font-bold text-gray-900 flex-1 text-base">Punto de Venta</span>

        {currentShift ? (
          <button
            onClick={() => setClosingShift(currentShift)}
            className="text-sm bg-emerald-100 text-emerald-700 px-3 py-2 rounded-xl font-medium hover:bg-red-100 hover:text-red-700 transition-colors"
            title="Cerrar turno"
          >
            Turno abierto
          </button>
        ) : (
          <button
            onClick={handlePreOpen}
            className="text-sm bg-amber-100 text-amber-700 px-3 py-2 rounded-xl font-medium hover:bg-amber-200"
          >
            Abrir turno
          </button>
        )}

        <button
          onClick={() => { setShowDelivery(true); fetchDeliveryCount() }}
          className="relative p-3 hover:bg-gray-100 rounded-xl transition-colors"
          title="Delivery"
        >
          <TruckIcon className="w-5 h-5 text-gray-500" />
          {deliveryCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 w-5 h-5 bg-brand-red text-white rounded-full text-xs flex items-center justify-center font-bold">
              {deliveryCount > 9 ? '9+' : deliveryCount}
            </span>
          )}
        </button>

        <button
          onClick={handleOpenWebPanel}
          className="relative p-3 hover:bg-gray-100 rounded-xl transition-colors"
          title="Pedidos desde la web"
        >
          <GlobeAltIcon className="w-5 h-5 text-gray-500" />
          {webOrdersCount > 0 && (
            <span className="absolute -top-0.5 -right-0.5 w-5 h-5 bg-brand-red text-white rounded-full text-xs flex items-center justify-center font-bold">
              {webOrdersCount > 9 ? '9+' : webOrdersCount}
            </span>
          )}
        </button>

        <button
          onClick={() => { logout(); navigate('/login') }}
          className="p-3 hover:bg-red-50 hover:text-red-600 text-gray-500 rounded-xl transition-colors"
          title="Cerrar sesión"
        >
          <ArrowRightOnRectangleIcon className="w-5 h-5" />
        </button>

        {/* Mobile cart toggle */}
        <button
          className="md:hidden relative p-3 hover:bg-gray-100 rounded-xl"
          onClick={() => setShowCartMobile(true)}
        >
          <span className="text-sm font-bold text-brand-red">{formatCLP(total)}</span>
          {cart.length > 0 && (
            <span className="absolute -top-1 -right-1 w-5 h-5 bg-brand-red text-white rounded-full text-xs flex items-center justify-center">
              {cart.reduce((s, i) => s + i.quantity, 0)}
            </span>
          )}
        </button>
      </header>

      {/* Main POS layout */}
      <div className="flex-1 flex overflow-hidden">
        {/* Product grid */}
        <div className="flex-1 overflow-hidden p-4">
          <ProductGrid
            products={products}
            categories={categories}
            selectedCategory={selectedCategory}
            onCategoryChange={setSelectedCategory}
            searchQ={searchQ}
            onSearch={setSearchQ}
            onAdd={addToCart}
          />
        </div>

        {/* Cart panel + order tabs — tablet y desktop */}
        <div className="hidden md:flex flex-col w-80 lg:w-96 flex-shrink-0 bg-white border-l border-gray-200">
          {!showWebPanel && orderTabs}
          <div className="flex-1 overflow-hidden">
            {showWebPanel
              ? <WebOrdersPanel
                  pendingOrders={webPendingOrders}
                  activeOrders={webActiveOrders}
                  onAccept={handleAcceptWebOrder}
                  onReject={handleRejectWebOrder}
                  onMarkDone={handleMarkOrderDone}
                  onClose={() => setShowWebPanel(false)}
                  loading={loadingWebPanel}
                />
              : <CartPanel {...cartPanelProps} />
            }
          </div>
        </div>
      </div>

      {/* Mobile cart bottom sheet */}
      {showCartMobile && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setShowCartMobile(false)} />
          <div className="absolute bottom-0 left-0 right-0 bg-white rounded-t-3xl max-h-[90vh] flex flex-col shadow-xl">
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
              <span className="font-bold">Carrito</span>
              <button onClick={() => setShowCartMobile(false)}>
                <XMarkIcon className="w-5 h-5 text-gray-400" />
              </button>
            </div>
            {!showWebPanel && orderTabs}
            <div className="flex-1 overflow-hidden">
              {showWebPanel
                ? <WebOrdersPanel
                    pendingOrders={webPendingOrders}
                    activeOrders={webActiveOrders}
                    onAccept={handleAcceptWebOrder}
                    onReject={handleRejectWebOrder}
                    onMarkDone={handleMarkOrderDone}
                    onClose={() => setShowWebPanel(false)}
                    loading={loadingWebPanel}
                  />
                : <CartPanel
                    {...cartPanelProps}
                    onPay={() => { setShowCartMobile(false); handlePay() }}
                  />
              }
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      <PaymentModal
        open={showPayment}
        onClose={() => setShowPayment(false)}
        total={total}
        onConfirm={handlePaymentConfirm}
        loading={payLoading}
      />

      <Modal
        open={showPizzaOption}
        onClose={() => { setShowPizzaOption(false); setPendingProduct(null) }}
        title={pendingProduct?.name || 'Pizza'}
        size="sm"
        footer={null}
      >
        <p className="text-sm text-gray-500 mb-4">¿Cómo la agregas?</p>
        {(() => {
          const trozoSize = pendingProduct?.sizes?.find(s => s.name.toLowerCase().includes('trozo'))
          const price = pendingProduct ? parseFloat(pendingProduct.price) : 0
          const slicePrice = trozoSize
            ? parseFloat(trozoSize.price)
            : parseFloat(settings.pizza_slice_price || 0)
          const btnClass = 'flex items-center gap-4 p-4 rounded-xl border-2 border-gray-200 hover:border-brand-red hover:bg-red-50 active:scale-95 transition-all text-left w-full'

          return (
            <div className="flex flex-col gap-3">
              <button
                onClick={() => {
                  setPendingCartItem({
                    product_id: pendingProduct.id,
                    name: pendingProduct.name,
                    unit_price: price,
                    base_price: price,
                    quantity: 1,
                    discount: 0,
                    is_half_half: false,
                    category_name: pendingProduct.category_name,
                  })
                  setShowPizzaOption(false)
                  setShowExtras(true)
                }}
                className={btnClass}
              >
                <span className="text-3xl flex-shrink-0">🍕</span>
                <div>
                  <div className="font-semibold text-sm text-gray-800">Pizza entera</div>
                  <div className="text-xs text-gray-400">{formatCLP(price)} · Un solo sabor</div>
                </div>
              </button>

              <button
                onClick={() => { setShowPizzaOption(false); setShowHalfHalf(true) }}
                className={btnClass}
              >
                <span className="text-3xl flex-shrink-0">🍕½</span>
                <div>
                  <div className="font-semibold text-sm text-gray-800">Mitad y mitad</div>
                  <div className="text-xs text-gray-400">Precio del sabor más caro · Dos sabores</div>
                </div>
              </button>

              <button
                onClick={() => {
                  setPendingCartItem({
                    product_id: pendingProduct.id,
                    name: `Trozo · ${pendingProduct.name}`,
                    unit_price: slicePrice,
                    base_price: slicePrice,
                    size_id: trozoSize ? trozoSize.id : null,
                    quantity: 1,
                    discount: 0,
                    is_half_half: false,
                    is_slice: true,
                    category_name: pendingProduct.category_name,
                  })
                  setShowPizzaOption(false)
                  setShowExtras(true)
                }}
                className={btnClass}
              >
                <span className="text-3xl flex-shrink-0">🍕</span>
                <div>
                  <div className="font-semibold text-sm text-gray-800">Trozo de pizza</div>
                  <div className="text-xs text-gray-400">{formatCLP(slicePrice)} · Porción individual</div>
                </div>
              </button>
            </div>
          )
        })()}
      </Modal>

      <HalfHalfModal
        open={showHalfHalf}
        onClose={() => { setShowHalfHalf(false); setPendingProduct(null) }}
        onConfirm={handleHalfHalfConfirm}
        currentProduct={pendingProduct}
      />

      <ExtrasModal
        open={showExtras}
        onClose={() => { setShowExtras(false); setPendingCartItem(null); setPendingProduct(null) }}
        onConfirm={handleExtrasConfirm}
        productName={pendingCartItem?.is_half_half
          ? `½ ${pendingCartItem.half1_name} + ½ ${pendingCartItem.half2_name}`
          : (pendingCartItem?.name || '')}
      />

      <DeliveryModal
        open={showDelivery}
        onClose={() => setShowDelivery(false)}
        onOrderPaid={fetchDeliveryCount}
      />

      {/* Count review modal — shown before opening shift if previous counts exist */}
      <Modal
        open={showCountReview}
        onClose={() => setShowCountReview(false)}
        title="Revisar conteo del turno anterior"
        size="lg"
        footer={
          <>
            <button onClick={() => setShowCountReview(false)} className="btn-ghost">Cancelar</button>
            <button
              onClick={() => handleOpenShift(countObservations)}
              disabled={openShiftLoading}
              className="btn-primary"
            >
              {openShiftLoading ? 'Abriendo...' : 'Abrir turno'}
            </button>
          </>
        }
      >
        <div className="mb-4">
          <label className="label">Fondo inicial de caja</label>
          <input
            type="number"
            value={openingAmount}
            onChange={e => setOpeningAmount(e.target.value)}
            className="input"
            placeholder="0"
            min="0"
          />
        </div>
        <div className="font-semibold text-sm text-gray-700 mb-1">Conteo del turno anterior</div>
        <p className="text-sm text-gray-500 mb-3">
          Agrega una observación si algo no cuadra con el inventario actual.
        </p>
        <div className="max-h-64 overflow-y-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-200 sticky top-0">
              <tr>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500 uppercase">Producto</th>
                <th className="px-3 py-2 text-center text-xs font-semibold text-gray-500 uppercase">Cant. registrada</th>
                <th className="px-3 py-2 text-left text-xs font-semibold text-gray-500 uppercase">Observación</th>
              </tr>
            </thead>
            <tbody>
              {prevCounts.map(c => (
                <tr key={c.id} className="border-b border-gray-100">
                  <td className="px-3 py-2 font-medium text-gray-800">{c.product_name}</td>
                  <td className="px-3 py-2 text-center text-gray-700">{parseFloat(c.counted_qty)}</td>
                  <td className="px-3 py-2">
                    <input
                      type="text"
                      className="input py-1 text-sm"
                      placeholder="Sin novedad..."
                      value={countObservations[c.id] || ''}
                      onChange={e => setCountObservations(prev => ({ ...prev, [c.id]: e.target.value }))}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Modal>

      <Modal
        open={showOpenShift}
        onClose={() => setShowOpenShift(false)}
        title="Abrir turno de caja"
        size="sm"
        footer={
          <>
            <button onClick={() => setShowOpenShift(false)} className="btn-ghost">Cancelar</button>
            <button onClick={() => handleOpenShift(countObservations)} disabled={openShiftLoading} className="btn-primary">
              {openShiftLoading ? 'Abriendo...' : 'Abrir turno'}
            </button>
          </>
        }
      >
        <div className="field">
          <label className="label">Fondo inicial de caja</label>
          <input
            type="number"
            value={openingAmount}
            onChange={e => setOpeningAmount(e.target.value)}
            className="input"
            placeholder="0"
            min="0"
          />
        </div>
        <p className="text-sm text-gray-400">El turno se abrirá con el monto indicado como fondo inicial.</p>
      </Modal>

      {closingShift && (
        <CloseShiftModal
          shift={closingShift}
          open={true}
          onClose={() => setClosingShift(null)}
          onSave={() => { setClosingShift(null); refreshShift() }}
        />
      )}
    </div>
  )
}
