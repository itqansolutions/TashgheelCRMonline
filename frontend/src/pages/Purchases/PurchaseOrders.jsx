import Modal from '../../components/Common/Modal';
import React, { useState, useEffect } from 'react';
import api from '../../services/api';
import toast from 'react-hot-toast';
import {
  FileText, Plus, Search, Trash2, Calendar, Building,
  CheckCircle2, XCircle, AlertCircle, Clock, ChevronRight, X,
  ShieldCheck, User, Filter, ArrowUpRight, DollarSign,
  Package, Edit3, Send, Truck, Printer, Eye, Award, ExternalLink, ClipboardList
} from 'lucide-react';
import PurchasesSubNav from '../../components/Purchases/PurchasesSubNav';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';

const PurchaseOrders = () => {
  const { isRTL } = useLanguage();
  const { user } = useAuth();
  const isManagerOrAdmin = user?.role === 'admin' || user?.role === 'manager';

  const [orders, setOrders] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [vendorFilter, setVendorFilter] = useState('all');
  const [warehouseFilter, setWarehouseFilter] = useState('all');

  // Modals & Drawers
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createRoute, setCreateRoute] = useState('pr'); // 'pr' | 'direct'
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [showDetailDrawer, setShowDetailDrawer] = useState(false);
  const [submittingAction, setSubmittingAction] = useState(false);

  // Receive Items Modal (Phase 5B.4)
  const [showReceiveModal, setShowReceiveModal] = useState(false);
  const [receivingOrder, setReceivingOrder] = useState(null);
  const [receiveWarehouseId, setReceiveWarehouseId] = useState('');
  const [receiveNotes, setReceiveNotes] = useState('');
  const [receiveItemsList, setReceiveItemsList] = useState([]);
  const [submittingReceive, setSubmittingReceive] = useState(false);

  // Cancel Modal
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelTargetId, setCancelTargetId] = useState(null);

  // Route 1 Form (From Approved Purchase Request)
  const [fromPrForm, setFromPrForm] = useState({
    purchase_request_id: '',
    vendor_id: '',
    warehouse_id: '',
    expected_delivery_date: '',
    notes: ''
  });
  const [approvedRequests, setApprovedRequests] = useState([]);
  const [selectedPrPreview, setSelectedPrPreview] = useState(null);

  // Route B Form (Direct PO)
  const emptyDirectForm = {
    vendor_id: '',
    warehouse_id: '',
    order_date: new Date().toISOString().split('T')[0],
    expected_delivery_date: new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
    payment_terms: (isRTL ? 'Cash on Delivery (نقدًا عند الاستلام)' : 'Cash on Delivery'),
    shipping_terms: (isRTL ? 'Delivered to Warehouse (تسليم مخزن العميل)' : 'Delivered to Warehouse'),
    shipping_cost: 0,
    notes: '',
    items: [
      { product_id: '', quantity: 1, unit_price: 0, discount_pct: 0, tax_pct: 14 }
    ]
  };
  const [directForm, setDirectForm] = useState(emptyDirectForm);

  // Fetch purchase orders
  const fetchOrders = async () => {
    setLoading(true);
    try {
      const params = {};
      if (statusFilter !== 'all') params.status = statusFilter;
      if (vendorFilter !== 'all') params.vendor_id = vendorFilter;
      if (warehouseFilter !== 'all') params.warehouse_id = warehouseFilter;
      if (searchTerm) params.search = searchTerm;

      const res = await api.get('/purchase-orders', { params });
      setOrders(res.data?.data || []);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load purchase orders');
    } finally {
      setLoading(false);
    }
  };

  // Fetch auxiliary data
  const fetchAuxData = async () => {
    try {
      const [wRes, vRes, pRes, prRes] = await Promise.all([
        api.get('/inventory/warehouses'),
        api.get('/vendors'),
        api.get('/products'),
        api.get('/purchase-requests', { params: { status: 'approved' } })
      ]);

      const whList = wRes.data?.data || [];
      setWarehouses(whList);
      setVendors(vRes.data?.data || []);
      setProducts(pRes.data?.data || []);
      setApprovedRequests(prRes.data?.data || []);

      if (whList.length > 0) {
        setFromPrForm(prev => ({ ...prev, warehouse_id: prev.warehouse_id || whList[0].id }));
        setDirectForm(prev => ({ ...prev, warehouse_id: prev.warehouse_id || whList[0].id }));
      }
    } catch (err) {
      console.warn('Failed to load auxiliary procurement data');
    }
  };

  useEffect(() => {
    fetchOrders();
  }, [statusFilter, vendorFilter, warehouseFilter]);

  useEffect(() => {
    fetchAuxData();
  }, []);

  // Filtered orders list by search
  const filteredOrders = orders.filter(po => {
    if (!searchTerm) return true;
    const term = searchTerm.toLowerCase();
    return (
      po.po_number?.toLowerCase().includes(term) ||
      po.vendor_name?.toLowerCase().includes(term) ||
      po.warehouse_name?.toLowerCase().includes(term) ||
      po.rfq_number?.toLowerCase().includes(term) ||
      po.notes?.toLowerCase().includes(term)
    );
  });

  // KPI Calculations
  const totalCommitment = orders
    .filter(po => po.status !== 'cancelled')
    .reduce((sum, po) => sum + parseFloat(po.total_amount || 0), 0);

  const draftCount = orders.filter(po => po.status === 'draft').length;
  const approvedCount = orders.filter(po => po.status === 'approved').length;
  const sentCount = orders.filter(po => po.status === 'sent_to_vendor').length;

  // View Details Drawer
  const handleOpenDetail = async (id) => {
    try {
      const res = await api.get(`/purchase-orders/${id}`);
      setSelectedOrder(res.data?.data || null);
      setShowDetailDrawer(true);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to load order details');
    }
  };

  // State Transitions
  const handleApprove = async (id) => {
    if (!isManagerOrAdmin) {
      toast.error('Only managers or administrators can approve purchase orders.');
      return;
    }
    setSubmittingAction(true);
    try {
      const res = await api.post(`/purchase-orders/${id}/approve`);
      toast.success(res.data?.message || 'Purchase Order Approved');
      fetchOrders();
      if (selectedOrder && selectedOrder.id === id) {
        handleOpenDetail(id);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Approval failed');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleSendToVendor = async (id) => {
    if (!isManagerOrAdmin) {
      toast.error('Only managers or administrators can send purchase orders to vendors.');
      return;
    }
    setSubmittingAction(true);
    try {
      const res = await api.post(`/purchase-orders/${id}/send`);
      toast.success(res.data?.message || 'Purchase Order Dispatched to Vendor');
      fetchOrders();
      if (selectedOrder && selectedOrder.id === id) {
        handleOpenDetail(id);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to send to vendor');
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleOpenCancelModal = (id) => {
    setCancelTargetId(id);
    setCancelReason('');
    setShowCancelModal(true);
  };

  const handleConfirmCancel = async () => {
    if (!cancelTargetId) return;
    setSubmittingAction(true);
    try {
      const res = await api.post(`/purchase-orders/${cancelTargetId}/cancel`, {
        reason: cancelReason
      });
      toast.success(res.data?.message || 'Purchase Order Cancelled');
      setShowCancelModal(false);
      fetchOrders();
      if (selectedOrder && selectedOrder.id === cancelTargetId) {
        handleOpenDetail(cancelTargetId);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Cancellation failed');
    } finally {
      setSubmittingAction(false);
    }
  };

  // Receive Items Handlers (Phase 5B.4)
  const round2 = (val) => Math.round((parseFloat(val || 0) + Number.EPSILON) * 100) / 100;

  const handleOpenReceiveModal = (order) => {
    setReceivingOrder(order);
    setReceiveWarehouseId(order.warehouse_id || (warehouses[0]?.id || ''));
    setReceiveNotes('');

    const items = (order.items || []).map(poi => {
      const ordered = parseFloat(poi.quantity || 0);
      const received = parseFloat(poi.received_quantity || 0);
      const remaining = Math.max(0, round2(ordered - received));
      return {
        item_id: poi.id,
        product_name: poi.product_name,
        product_sku: poi.sku || poi.product_sku,
        unit: poi.unit || poi.product_unit || 'piece',
        ordered,
        received,
        remaining,
        receive_now: remaining
      };
    });

    setReceiveItemsList(items);
    setShowReceiveModal(true);
  };

  const handleReceiveQtyChange = (itemId, val) => {
    setReceiveItemsList(prev => prev.map(item => {
      if (item.item_id === itemId) {
        return { ...item, receive_now: val };
      }
      return item;
    }));
  };

  const handleReceiveAllRemaining = () => {
    setReceiveItemsList(prev => prev.map(item => ({
      ...item,
      receive_now: item.remaining
    })));
  };

  const handleSubmitReceive = async (e) => {
    e.preventDefault();
    if (!receivingOrder || submittingReceive) return;

    if (!receiveWarehouseId) {
      toast.error((isRTL ? 'يرجى اختيار مخزن الاستلام.' : 'Please select the receiving warehouse.'));
      return;
    }

    const itemsToReceive = [];
    for (const item of receiveItemsList) {
      const qty = parseFloat(item.receive_now);
      if (isNaN(qty) || qty < 0) {
        toast.error((isRTL ? `كمية غير صالحة للصنف ${item.product_name}` : `Invalid quantity for item ${item.product_name}`));
        return;
      }
      if (qty > item.remaining) {
        toast.error((isRTL ? `لا يمكن استلام ${qty} وحدة من ${item.product_name}. المتبقي ${item.remaining} وحدة فقط.` : `Cannot receive ${qty} units of ${item.product_name}. Only ${item.remaining} units remain.`));
        return;
      }
      if (qty > 0) {
        itemsToReceive.push({
          item_id: item.item_id,
          quantity: qty
        });
      }
    }

    if (itemsToReceive.length === 0) {
      toast.error((isRTL ? 'يرجى تحديد كمية أكبر من صفر لصنف واحد على الأقل.' : 'Please enter a quantity greater than zero for at least one item.'));
      return;
    }

    setSubmittingReceive(true);
    try {
      const idempotencyKey = `rcv_${receivingOrder.id}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      const payload = {
        warehouse_id: parseInt(receiveWarehouseId),
        notes: receiveNotes,
        items: itemsToReceive,
        idempotency_key: idempotencyKey
      };

      const res = await api.post(`/purchase-orders/${receivingOrder.id}/receive`, payload, {
        headers: { 'Idempotency-Key': idempotencyKey }
      });
      toast.success(res.data?.message || (isRTL ? 'تم استلام البضاعة بنجاح.' : 'Goods received successfully.'));
      setShowReceiveModal(false);

      if (res.data?.data && selectedOrder && selectedOrder.id === receivingOrder.id) {
        setSelectedOrder(prev => ({ ...prev, ...res.data.data }));
      }

      await fetchOrders();
      if (selectedOrder && selectedOrder.id === receivingOrder.id) {
        await handleOpenDetail(receivingOrder.id);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || (isRTL ? 'فشل في استلام البضاعة.' : 'Failed to receive the goods.'));
    } finally {
      setSubmittingReceive(false);
    }
  };

  // Route 1: Approved Purchase Request Selection Change
  const handlePrSelect = (prId) => {
    const found = approvedRequests.find(pr => String(pr.id) === String(prId));
    if (found) {
      setFromPrForm(prev => ({
        ...prev,
        purchase_request_id: found.id,
        warehouse_id: found.warehouse_id || prev.warehouse_id || (warehouses[0]?.id || ''),
        expected_delivery_date: found.required_date ?
          new Date(found.required_date).toISOString().split('T')[0] : prev.expected_delivery_date
      }));
      setSelectedPrPreview(found);
    } else {
      setFromPrForm(prev => ({ ...prev, purchase_request_id: '' }));
      setSelectedPrPreview(null);
    }
  };

  // Submit Route 1 (From PR)
  const handleCreateFromPr = async (e) => {
    e.preventDefault();
    if (!fromPrForm.purchase_request_id) {
      toast.error('Please select an approved purchase request');
      return;
    }
    if (!fromPrForm.vendor_id) {
      toast.error('Please select a supplier / vendor');
      return;
    }
    if (!fromPrForm.warehouse_id) {
      toast.error('Please select a delivery warehouse');
      return;
    }

    setSubmittingAction(true);
    try {
      const res = await api.post('/purchase-orders', fromPrForm);
      toast.success(res.data?.message || 'Purchase order created successfully from Purchase Request');
      setShowCreateModal(false);
      setFromPrForm({
        purchase_request_id: '',
        vendor_id: '',
        warehouse_id: warehouses[0]?.id || '',
        expected_delivery_date: '',
        notes: ''
      });
      setSelectedPrPreview(null);
      fetchOrders();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create purchase order');
    } finally {
      setSubmittingAction(false);
    }
  };

  // Direct PO Line Items Operations
  const handleDirectItemChange = (index, field, value) => {
    const updated = [...directForm.items];
    updated[index][field] = value;
    setDirectForm({ ...directForm, items: updated });
  };

  const handleAddDirectItem = () => {
    setDirectForm({
      ...directForm,
      items: [
        ...directForm.items,
        { product_id: '', quantity: 1, unit_price: 0, discount_pct: 0, tax_pct: 14 }
      ]
    });
  };

  const handleRemoveDirectItem = (index) => {
    if (directForm.items.length <= 1) {
      toast.error('Direct Purchase Order must have at least one item');
      return;
    }
    const updated = directForm.items.filter((_, i) => i !== index);
    setDirectForm({ ...directForm, items: updated });
  };

  // Direct PO Math Computation
  const computeDirectTotals = () => {
    let subtotal = 0;
    let discountAmount = 0;
    let taxAmount = 0;

    directForm.items.forEach(item => {
      const qty = parseFloat(item.quantity) || 0;
      const price = parseFloat(item.unit_price) || 0;
      const discPct = parseFloat(item.discount_pct) || 0;
      const taxPct = parseFloat(item.tax_pct) || 0;

      const gross = qty * price;
      const disc = gross * (discPct / 100);
      const net = gross - disc;
      const tax = net * (taxPct / 100);

      subtotal += net;
      discountAmount += disc;
      taxAmount += tax;
    });

    const shipping = parseFloat(directForm.shipping_cost) || 0;
    const total = subtotal + taxAmount + shipping;

    return {
      subtotal: Math.round(subtotal * 100) / 100,
      discountAmount: Math.round(discountAmount * 100) / 100,
      taxAmount: Math.round(taxAmount * 100) / 100,
      shippingCost: Math.round(shipping * 100) / 100,
      totalAmount: Math.round(total * 100) / 100
    };
  };

  const directTotals = computeDirectTotals();

  // Submit Route B
  const handleCreateRouteB = async (e) => {
    e.preventDefault();
    if (!isManagerOrAdmin) {
      toast.error('Only managers or administrators can create direct purchase orders.');
      return;
    }
    if (!directForm.vendor_id) {
      toast.error('Please select a vendor');
      return;
    }
    if (!directForm.warehouse_id) {
      toast.error('Please select a warehouse');
      return;
    }
    for (let i = 0; i < directForm.items.length; i++) {
      const it = directForm.items[i];
      if (!it.product_id) {
        toast.error(`Please select a product for line ${i + 1}`);
        return;
      }
      if (parseFloat(it.quantity) <= 0) {
        toast.error(`Quantity must be greater than zero on line ${i + 1}`);
        return;
      }
    }

    setSubmittingAction(true);
    try {
      const res = await api.post('/purchase-orders', directForm);
      toast.success(res.data?.message || 'Direct Purchase Order created successfully');
      setShowCreateModal(false);
      setDirectForm(emptyDirectForm);
      fetchOrders();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create direct purchase order');
    } finally {
      setSubmittingAction(false);
    }
  };

  // Status Badge Helper
  const renderStatusBadge = (status) => {
    switch (status) {
      case 'draft':
        return (
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: '5px',
            padding: '4px 10px', borderRadius: '8px', fontSize: '12px', fontWeight: 700,
            background: '#fef3c7', color: '#b45309', border: '1px solid #fde68a'
          }}>
            <Clock size={13} /> {isRTL ? 'مسودة (Draft)' : 'Draft'}
          </span>
        );
      case 'approved':
        return (
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: '5px',
            padding: '4px 10px', borderRadius: '8px', fontSize: '12px', fontWeight: 700,
            background: '#e0f2fe', color: '#0369a1', border: '1px solid #bae6fd'
          }}>
            <CheckCircle2 size={13} /> {isRTL ? 'معتمد (Approved)' : 'Approved'}
          </span>
        );
      case 'sent_to_vendor':
        return (
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: '5px',
            padding: '4px 10px', borderRadius: '8px', fontSize: '12px', fontWeight: 700,
            background: '#dcfce7', color: '#15803d', border: '1px solid #bbf7d0'
          }}>
            <Send size={13} /> {isRTL ? 'مُرسل للمورد (Sent)' : 'Sent to vendor'}
          </span>
        );
      case 'partially_received':
        return (
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: '5px',
            padding: '4px 10px', borderRadius: '8px', fontSize: '12px', fontWeight: 700,
            background: '#fef3c7', color: '#b45309', border: '1px solid #fde68a'
          }}>
            <Package size={13} /> {isRTL ? 'مستلم جزئيًا (Partially Received)' : 'Partially Received'}
          </span>
        );
      case 'completed':
        return (
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: '5px',
            padding: '4px 10px', borderRadius: '8px', fontSize: '12px', fontWeight: 700,
            background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0'
          }}>
            <CheckCircle2 size={13} /> {isRTL ? 'مكتمل الاستلام (Completed)' : 'Completed'}
          </span>
        );
      case 'cancelled':
        return (
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: '5px',
            padding: '4px 10px', borderRadius: '8px', fontSize: '12px', fontWeight: 700,
            background: '#f1f5f9', color: '#64748b', border: '1px solid #e2e8f0'
          }}>
            <XCircle size={13} /> {isRTL ? 'مُلغى (Cancelled)' : 'Cancelled'}
          </span>
        );
      default:
        return (
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: '5px',
            padding: '4px 10px', borderRadius: '8px', fontSize: '12px', fontWeight: 700,
            background: '#f1f5f9', color: '#475569'
          }}>
            {status}
          </span>
        );
    }
  };

  return (
    <div style={{ padding: '0 0 40px 0', background: '#f8fafc', minHeight: '100vh', direction: 'ltr' }}>
      <PurchasesSubNav />

      <div style={{ maxWidth: '1440px', margin: '0 auto', padding: '0 24px' }}>
        {/* Header */}
        <div style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          flexWrap: 'wrap', gap: '16px', marginBottom: '24px'
        }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{
                background: 'linear-gradient(135deg, #0284c7, #0369a1)',
                color: 'white', padding: '10px', borderRadius: '12px', display: 'flex', alignItems: 'center'
              }}>
                <FileText size={22} />
              </div>
              <div>
                <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 800, color: '#0f172a' }}>
                  Purchase Orders
                </h1>
                <p style={{ margin: 0, fontSize: '13px', color: '#64748b', fontWeight: 500 }}>
                  {isRTL ? 'أوامر الشراء والالتزامات التعاقدية مع الموردين (Contractual Commitments)' : 'Purchase orders and contractual commitments with vendors'}
                </p>
              </div>
            </div>
          </div>

          <button
            onClick={() => {
              setFromPrForm(prev => ({
                ...prev,
                warehouse_id: prev.warehouse_id || warehouses[0]?.id || '',
                expected_delivery_date: prev.expected_delivery_date || new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0]
              }));
              setDirectForm(prev => ({
                ...prev,
                warehouse_id: prev.warehouse_id || warehouses[0]?.id || '',
                expected_delivery_date: prev.expected_delivery_date || new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0]
              }));
              setShowCreateModal(true);
            }}
            style={{
              display: 'flex', alignItems: 'center', gap: '8px',
              background: 'linear-gradient(135deg, #0ea5e9, #0284c7)',
              color: 'white', padding: '10px 20px', borderRadius: '10px',
              border: 'none', fontWeight: 700, fontSize: '14px', cursor: 'pointer',
              boxShadow: '0 4px 14px rgba(14, 165, 233, 0.35)', transition: 'all 0.2s'
            }}
          >
            <Plus size={18} /> New Purchase Order
          </button>
        </div>

        {/* KPI Summary Cards */}
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
          gap: '16px', marginBottom: '24px'
        }}>
          <div style={{
            background: 'white', padding: '18px', borderRadius: '14px',
            border: '1px solid #e2e8f0', boxShadow: '0 2px 8px rgba(0,0,0,0.03)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#64748b' }}>Total Orders</span>
              <FileText size={18} color="#0284c7" />
            </div>
            <div style={{ fontSize: '26px', fontWeight: 800, color: '#0f172a' }}>{orders.length}</div>
            <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '4px' }}>{isRTL ? 'إجمالي أوامر الشراء المسجلة' : 'Total registered purchase orders'}</div>
          </div>

          <div style={{
            background: 'white', padding: '18px', borderRadius: '14px',
            border: '1px solid #e2e8f0', boxShadow: '0 2px 8px rgba(0,0,0,0.03)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#64748b' }}>{isRTL ? 'Draft (مسودات)' : 'Draft'}</span>
              <Clock size={18} color="#f59e0b" />
            </div>
            <div style={{ fontSize: '26px', fontWeight: 800, color: '#b45309' }}>{draftCount}</div>
            <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '4px' }}>{isRTL ? 'بانتظار الاعتماد الإداري' : 'Awaiting management approval'}</div>
          </div>

          <div style={{
            background: 'white', padding: '18px', borderRadius: '14px',
            border: '1px solid #e2e8f0', boxShadow: '0 2px 8px rgba(0,0,0,0.03)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#64748b' }}>{isRTL ? 'Approved (معتمد)' : 'Approved'}</span>
              <CheckCircle2 size={18} color="#0284c7" />
            </div>
            <div style={{ fontSize: '26px', fontWeight: 800, color: '#0369a1' }}>{approvedCount}</div>
            <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '4px' }}>{isRTL ? 'جاهز للإرسال إلى المورد' : 'Ready to send to the vendor'}</div>
          </div>

          <div style={{
            background: 'white', padding: '18px', borderRadius: '14px',
            border: '1px solid #e2e8f0', boxShadow: '0 2px 8px rgba(0,0,0,0.03)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#64748b' }}>{isRTL ? 'Sent to Vendor (مرسل)' : 'Sent to Vendor'}</span>
              <Send size={18} color="#10b981" />
            </div>
            <div style={{ fontSize: '26px', fontWeight: 800, color: '#15803d' }}>{sentCount}</div>
            <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '4px' }}>{isRTL ? 'التزام رسمي بانتظار التوريد' : 'Formal commitment awaiting delivery'}</div>
          </div>

          <div style={{
            padding: '18px', borderRadius: '14px',
            border: '1px solid #e2e8f0', boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
            background: 'linear-gradient(135deg, #f8fafc, #f1f5f9)'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <span style={{ fontSize: '13px', fontWeight: 700, color: '#0369a1' }}>Total Commitment</span>
              <DollarSign size={18} color="#0369a1" />
            </div>
            <div style={{ fontSize: '24px', fontWeight: 800, color: '#0f172a' }}>
              {totalCommitment.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span style={{ fontSize: '14px', color: '#64748b' }}>EGP</span>
            </div>
            <div style={{ fontSize: '11px', color: '#64748b', marginTop: '4px' }}>{isRTL ? 'قيمة الالتزامات التعاقدية القائمة' : 'Value of outstanding contractual commitments'}</div>
          </div>
        </div>

        {/* Filter Bar */}
        <div style={{
          background: 'white', padding: '16px 20px', borderRadius: '14px',
          border: '1px solid #e2e8f0', marginBottom: '20px',
          display: 'flex', flexWrap: 'wrap', gap: '14px', alignItems: 'center', justifyContent: 'space-between'
        }}>
          {/* Status Tabs */}
          <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', paddingBottom: '4px' }}>
            {[
              { id: 'all', label: 'All Orders' },
              { id: 'draft', label: 'Draft' },
              { id: 'approved', label: 'Approved' },
              { id: 'sent_to_vendor', label: 'Sent to Vendor' },
              { id: 'cancelled', label: 'Cancelled' }
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setStatusFilter(tab.id)}
                style={{
                  padding: '7px 14px', borderRadius: '8px', fontSize: '13px', fontWeight: 700,
                  border: 'none', cursor: 'pointer', whiteSpace: 'nowrap', transition: 'all 0.15s',
                  background: statusFilter === tab.id ? '#0284c7' : '#f1f5f9',
                  color: statusFilter === tab.id ? 'white' : '#64748b'
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
            {/* Vendor Filter */}
            <select
              value={vendorFilter}
              onChange={(e) => setVendorFilter(e.target.value)}
              style={{
                padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1',
                fontSize: '13px', background: 'white', color: '#334155'
              }}
            >
              <option value="all">{isRTL ? 'All Vendors (كل الموردين)' : 'All Vendors'}</option>
              {vendors.map(v => (
                <option key={v.id} value={v.id}>{v.name}</option>
              ))}
            </select>

            {/* Warehouse Filter */}
            <select
              value={warehouseFilter}
              onChange={(e) => setWarehouseFilter(e.target.value)}
              style={{
                padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1',
                fontSize: '13px', background: 'white', color: '#334155'
              }}
            >
              <option value="all">{isRTL ? 'All Warehouses (المخازن)' : 'All Warehouses'}</option>
              {warehouses.map(w => (
                <option key={w.id} value={w.id}>{w.name}</option>
              ))}
            </select>

            {/* Search Box */}
            <div style={{ position: 'relative', minWidth: '220px' }}>
              <Search size={16} color="#94a3b8" style={{ position: 'absolute', left: '10px', top: '10px' }} />
              <input
                type="text"
                placeholder="Search PO#, Vendor, RFQ..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                style={{
                  width: '100%', padding: '8px 12px 8px 34px', borderRadius: '8px',
                  border: '1px solid #cbd5e1', fontSize: '13px', outline: 'none'
                }}
              />
            </div>
          </div>
        </div>

        {/* Orders Table */}
        <div style={{
          background: 'white', borderRadius: '14px', border: '1px solid #e2e8f0',
          overflow: 'hidden', boxShadow: '0 2px 8px rgba(0,0,0,0.02)'
        }}>
          {loading ? (
            <div style={{ padding: '60px', textAlign: 'center', color: '#64748b' }}>
              <Clock size={32} style={{ animation: 'spin 1.5s linear infinite', marginBottom: '12px' }} />
              <div>Loading Purchase Orders...</div>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div style={{ padding: '60px 20px', textAlign: 'center', color: '#94a3b8' }}>
              <FileText size={48} strokeWidth={1.5} style={{ margin: '0 auto 12px auto', opacity: 0.5 }} />
              <h3 style={{ margin: 0, color: '#475569', fontSize: '16px' }}>No Purchase Orders Found</h3>
              <p style={{ margin: '6px 0 16px 0', fontSize: '13px' }}>
                {isRTL ? 'لا توجد أوامر شراء مطابقة للمعايير المحددة. يمكنك إنشاء أمر شراء من عرض سعر معتمد أو أمر مباشر.' : 'No purchase orders match the selected criteria. You can create a purchase order from an approved quotation or a direct order.'}
              </p>
              <button
                onClick={() => setShowCreateModal(true)}
                style={{
                  display: 'inline-flex', alignItems: 'center', gap: '6px',
                  background: '#0284c7', color: 'white', padding: '8px 16px',
                  borderRadius: '8px', border: 'none', fontWeight: 600, fontSize: '13px', cursor: 'pointer'
                }}
              >
                <Plus size={16} /> New Purchase Order
              </button>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <div className="responsive-table-region" role="region" tabIndex={0}><table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontWeight: 700 }}>
                    <th style={{ padding: '14px 16px' }}>PO Number</th>
                    <th style={{ padding: '14px 16px' }}>Order Date</th>
                    <th style={{ padding: '14px 16px' }}>Source</th>
                    <th style={{ padding: '14px 16px' }}>Vendor</th>
                    <th style={{ padding: '14px 16px' }}>Warehouse</th>
                    <th style={{ padding: '14px 16px', textAlign: 'right' }}>Total (EGP)</th>
                    <th style={{ padding: '14px 16px', textAlign: 'center' }}>Items</th>
                    <th style={{ padding: '14px 16px', textAlign: 'center' }}>Status</th>
                    <th style={{ padding: '14px 16px', textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.map(po => (
                    <tr
                      key={po.id}
                      style={{
                        borderBottom: '1px solid #f1f5f9',
                        transition: 'background 0.15s'
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = '#f8fafc'}
                      onMouseLeave={(e) => e.currentTarget.style.background = 'white'}
                    >
                      <td style={{ padding: '14px 16px', fontWeight: 800, color: '#0284c7' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <FileText size={16} color="#0284c7" />
                          <span>{po.po_number}</span>
                        </div>
                      </td>

                      <td style={{ padding: '14px 16px', color: '#475569' }}>
                        <div>{new Date(po.order_date).toLocaleDateString()}</div>
                        {po.expected_delivery_date && (
                          <div style={{ fontSize: '11px', color: '#94a3b8' }}>
                            Exp: {new Date(po.expected_delivery_date).toLocaleDateString()}
                          </div>
                        )}
                      </td>

                      <td style={{ padding: '14px 16px' }}>
                        {po.po_source === 'awarded_quotation' ? (
                          <span style={{
                            display: 'inline-flex', alignItems: 'center', gap: '4px',
                            background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe',
                            padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 700
                          }}>
                            <Award size={12} /> Awarded Quotation
                            {po.rfq_number && ` (${po.rfq_number})`}
                          </span>
                        ) : (
                          <span style={{
                            display: 'inline-flex', alignItems: 'center', gap: '4px',
                            background: '#f8fafc', color: '#475569', border: '1px solid #e2e8f0',
                            padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 700
                          }}>
                            Direct PO
                          </span>
                        )}
                      </td>

                      <td style={{ padding: '14px 16px', fontWeight: 600, color: '#1e293b' }}>
                        <div>{po.vendor_name || 'N/A'}</div>
                        {po.vendor_phone && (
                          <div style={{ fontSize: '11px', color: '#94a3b8' }}>{po.vendor_phone}</div>
                        )}
                      </td>

                      <td style={{ padding: '14px 16px', color: '#475569' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                          <Building size={14} color="#94a3b8" />
                          <span>{po.warehouse_name || 'Default'}</span>
                        </div>
                      </td>

                      <td style={{ padding: '14px 16px', textAlign: 'right', fontWeight: 800, color: '#0f172a' }}>
                        {parseFloat(po.total_amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>

                      <td style={{ padding: '14px 16px', textAlign: 'center', color: '#475569' }}>
                        <span style={{
                          background: '#f1f5f9', padding: '3px 8px', borderRadius: '6px',
                          fontWeight: 700, fontSize: '12px'
                        }}>
                          {po.items_count} items
                        </span>
                        <div style={{ fontSize: '10px', color: '#94a3b8', marginTop: '2px' }}>
                          Rcvd: {parseFloat(po.total_received_qty || 0).toFixed(0)} / {parseFloat(po.total_ordered_qty || 0).toFixed(0)}
                        </div>
                      </td>

                      <td style={{ padding: '14px 16px', textAlign: 'center' }}>
                        {renderStatusBadge(po.status)}
                      </td>

                      <td style={{ padding: '14px 16px', textAlign: 'right' }}>
                        <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end', alignItems: 'center' }}>
                          <button
                            onClick={() => handleOpenDetail(po.id)}
                            title="View PO Details"
                            style={{
                              background: '#f1f5f9', color: '#0284c7', border: 'none',
                              padding: '6px 10px', borderRadius: '6px', cursor: 'pointer',
                              display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 600, fontSize: '12px'
                            }}
                          >
                            <Eye size={14} /> View
                          </button>

                          {po.status === 'draft' && isManagerOrAdmin && (
                            <button
                              onClick={() => handleApprove(po.id)}
                              disabled={submittingAction}
                              title="Approve Purchase Order"
                              style={{
                                background: '#e0f2fe', color: '#0369a1', border: '1px solid #bae6fd',
                                padding: '6px 10px', borderRadius: '6px', cursor: 'pointer',
                                display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 700, fontSize: '12px'
                              }}
                            >
                              <CheckCircle2 size={14} /> Approve
                            </button>
                          )}

                          {po.status === 'approved' && isManagerOrAdmin && (
                            <button
                              onClick={() => handleSendToVendor(po.id)}
                              disabled={submittingAction}
                              title="Send Purchase Order to Vendor"
                              style={{
                                background: '#dcfce7', color: '#15803d', border: '1px solid #bbf7d0',
                                padding: '6px 10px', borderRadius: '6px', cursor: 'pointer',
                                display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 700, fontSize: '12px'
                              }}
                            >
                              <Send size={14} /> Send
                            </button>
                          )}

                          {(po.status === 'draft' || po.status === 'approved') && (
                            <button
                              onClick={() => handleOpenCancelModal(po.id)}
                              title="Cancel Purchase Order"
                              style={{
                                background: '#fee2e2', color: '#b91c1c', border: '1px solid #fecaca',
                                padding: '6px 8px', borderRadius: '6px', cursor: 'pointer',
                                display: 'flex', alignItems: 'center'
                              }}
                            >
                              <XCircle size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            </div>
          )}
        </div>
      </div>

      {/* CREATE PO MODAL */}
      <Modal isOpen={showCreateModal} onClose={() => setShowCreateModal(false)} variant="form" title={isRTL ? "Create Purchase Order / إنشاء أمر شراء" : "Create Purchase Order"} footer={createRoute === 'pr' ? (<div className="procurement-editor-footer">
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    style={{
                      padding: '10px 18px', borderRadius: '8px', border: '1px solid #cbd5e1',
                      background: 'white', color: '#64748b', fontWeight: 600, cursor: 'pointer'
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit" form="po-create-0"
                    disabled={submittingAction || !fromPrForm.purchase_request_id || !fromPrForm.vendor_id}
                    style={{
                      padding: '10px 22px', borderRadius: '8px', border: 'none',
                      background: 'linear-gradient(135deg, #0ea5e9, #0284c7)',
                      color: 'white', fontWeight: 700, cursor: 'pointer',
                      boxShadow: '0 4px 12px rgba(14,165,233,0.3)'
                    }}
                  >
                    {submittingAction ? 'Creating...' : 'Generate Purchase Order from PR'}
                  </button>
                </div>) : (<div className="procurement-editor-footer">
                  <button
                    type="button"
                    onClick={() => setShowCreateModal(false)}
                    style={{
                      padding: '10px 18px', borderRadius: '8px', border: '1px solid #cbd5e1',
                      background: 'white', color: '#64748b', fontWeight: 600, cursor: 'pointer'
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit" form="po-create-1"
                    disabled={submittingAction}
                    style={{
                      padding: '10px 22px', borderRadius: '8px', border: 'none',
                      background: 'linear-gradient(135deg, #0ea5e9, #0284c7)',
                      color: 'white', fontWeight: 700, cursor: 'pointer',
                      boxShadow: '0 4px 12px rgba(14,165,233,0.3)'
                    }}
                  >
                    {submittingAction ? 'Creating...' : 'Create Direct PO (Draft)'}
                  </button>
                </div>)}>
<p style={{color:"#64748b",fontSize:13,marginBottom:20}}>Select route: generate directly from an approved purchase request or direct entry.</p>
<div className="procurement-editor po-create-editor">{/* Route Selection Tabs */}
            <div style={{
              display: 'flex', gap: '8px', marginBottom: '20px', padding: '4px',
              background: '#f8fafc', borderRadius: '10px', border: '1px solid #e2e8f0'
            }}>
              <button
                type="button"
                onClick={() => setCreateRoute('pr')}
                style={{
                  flex: 1, padding: '10px', borderRadius: '8px', fontSize: '13px', fontWeight: 700,
                  border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                  background: createRoute === 'pr' ? '#0284c7' : 'transparent',
                  color: createRoute === 'pr' ? 'white' : '#64748b'
                }}
              >
                <ClipboardList size={16} /> {isRTL ? 'Route 1: From Approved PR (تحويل من طلب شراء معتمد)' : 'Route 1: From Approved PR'}
              </button>

              <button
                type="button"
                onClick={() => setCreateRoute('direct')}
                disabled={!isManagerOrAdmin}
                style={{
                  flex: 1, padding: '10px', borderRadius: '8px', fontSize: '13px', fontWeight: 700,
                  border: 'none', cursor: isManagerOrAdmin ? 'pointer' : 'not-allowed',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
                  background: createRoute === 'direct' ? '#0284c7' : 'transparent',
                  color: createRoute === 'direct' ? 'white' : '#64748b',
                  opacity: isManagerOrAdmin ? 1 : 0.6
                }}
              >
                <FileText size={16} /> Route 2: Direct Purchase Order {!isManagerOrAdmin && '(Admin/Mgr only)'}
              </button>
            </div>

            {/* ROUTE 1 FORM (FROM PR) */}
            {createRoute === 'pr' && (
              <form id="po-create-0" onSubmit={handleCreateFromPr}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '16px', marginBottom: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                      {isRTL ? 'Select Approved Purchase Request * (طلبات الشراء المعتمدة)' : 'Select Approved Purchase Request *'}
                    </label>
                    <select
                      value={fromPrForm.purchase_request_id}
                      onChange={(e) => handlePrSelect(e.target.value)}
                      required
                      style={{
                        width: '100%', padding: '10px 12px', borderRadius: '8px',
                        border: '1px solid #cbd5e1', fontSize: '13px'
                      }}
                    >
                      <option value="">-- Choose an Approved Purchase Request --</option>
                      {approvedRequests.map(pr => (
                        <option key={pr.id} value={pr.id}>
                          {pr.request_number} — {pr.department || 'General'} ({pr.created_by_name || 'Requester'})
                        </option>
                      ))}
                    </select>
                    {approvedRequests.length === 0 && (
                      <div style={{ fontSize: '12px', color: '#b45309', marginTop: '6px' }}>
                        {isRTL ? '⚠️ لا توجد طلبات شراء معتمدة حالياً. يرجى اعتماد طلب شراء أولاً.' : '⚠️ There are no approved purchase requests right now. Please approve a purchase request first.'}
                      </div>
                    )}
                  </div>
                </div>

                {selectedPrPreview && (
                  <div style={{
                    background: '#f0f9ff', padding: '14px', borderRadius: '10px',
                    border: '1px solid #bae6fd', marginBottom: '16px'
                  }}>
                    <div style={{ fontWeight: 700, color: '#0369a1', fontSize: '13px', marginBottom: '6px' }}>
                      {isRTL ? 'Purchase Request Overview (ملخص طلب الشراء):' : 'Purchase Request Overview:'}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))', gap: '10px', fontSize: '12px', color: '#334155' }}>
                      <div><strong>PR Number:</strong> {selectedPrPreview.request_number}</div>
                      <div><strong>Department:</strong> {selectedPrPreview.department || 'General'}</div>
                      <div><strong>Purpose:</strong> {selectedPrPreview.purpose || selectedPrPreview.notes || 'N/A'}</div>
                      <div><strong>Required Date:</strong> {selectedPrPreview.required_date ? new Date(selectedPrPreview.required_date).toLocaleDateString() : 'Immediate'}</div>
                    </div>
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                      {isRTL ? 'Select Supplier / Vendor * (المورد)' : 'Select Supplier / Vendor *'}
                    </label>
                    <select
                      value={fromPrForm.vendor_id}
                      onChange={(e) => setFromPrForm({ ...fromPrForm, vendor_id: e.target.value })}
                      required
                      style={{
                        width: '100%', padding: '10px 12px', borderRadius: '8px',
                        border: '1px solid #cbd5e1', fontSize: '13px'
                      }}
                    >
                      <option value="">-- Choose a Vendor --</option>
                      {vendors.map(v => (
                        <option key={v.id} value={v.id}>{v.name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                      {isRTL ? 'Delivery Warehouse * (مخزن الاستلام)' : 'Delivery Warehouse *'}
                    </label>
                    <select
                      value={fromPrForm.warehouse_id}
                      onChange={(e) => setFromPrForm({ ...fromPrForm, warehouse_id: e.target.value })}
                      required
                      style={{
                        width: '100%', padding: '10px 12px', borderRadius: '8px',
                        border: '1px solid #cbd5e1', fontSize: '13px'
                      }}
                    >
                      {warehouses.map(w => (
                        <option key={w.id} value={w.id}>{w.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: '16px', marginBottom: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                      {isRTL ? 'Expected Delivery Date (تاريخ التوريد المتوقع)' : 'Expected Delivery Date'}
                    </label>
                    <input
                      type="date"
                      value={fromPrForm.expected_delivery_date}
                      onChange={(e) => setFromPrForm({ ...fromPrForm, expected_delivery_date: e.target.value })}
                      style={{
                        width: '100%', padding: '10px 12px', borderRadius: '8px',
                        border: '1px solid #cbd5e1', fontSize: '13px'
                      }}
                    />
                  </div>
                </div>

                <div style={{ marginBottom: '20px' }}>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                    {isRTL ? 'Notes & Special Instructions (ملاحظات أمر الشراء)' : 'Notes & Special Instructions'}
                  </label>
                  <textarea
                    rows={2}
                    value={fromPrForm.notes}
                    onChange={(e) => setFromPrForm({ ...fromPrForm, notes: e.target.value })}
                    placeholder="Enter any additional instructions for the vendor..."
                    style={{
                      width: '100%', padding: '10px 12px', borderRadius: '8px',
                      border: '1px solid #cbd5e1', fontSize: '13px'
                    }}
                  />
                </div>


              </form>
            )}

            {/* ROUTE B FORM (DIRECT PO) */}
            {createRoute === 'direct' && (
              <form id="po-create-1" onSubmit={handleCreateRouteB}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                      {isRTL ? 'Vendor * (المورد)' : 'Vendor *'}
                    </label>
                    <select
                      value={directForm.vendor_id}
                      onChange={(e) => setDirectForm({ ...directForm, vendor_id: e.target.value })}
                      required
                      style={{
                        width: '100%', padding: '10px 12px', borderRadius: '8px',
                        border: '1px solid #cbd5e1', fontSize: '13px'
                      }}
                    >
                      <option value="">-- Select Vendor --</option>
                      {vendors.map(v => (
                        <option key={v.id} value={v.id}>{v.name}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                      {isRTL ? 'Warehouse * (المخزن المستلم)' : 'Warehouse *'}
                    </label>
                    <select
                      value={directForm.warehouse_id}
                      onChange={(e) => setDirectForm({ ...directForm, warehouse_id: e.target.value })}
                      required
                      style={{
                        width: '100%', padding: '10px 12px', borderRadius: '8px',
                        border: '1px solid #cbd5e1', fontSize: '13px'
                      }}
                    >
                      {warehouses.map(w => (
                        <option key={w.id} value={w.id}>{w.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                      {isRTL ? 'Order Date * (تاريخ الأمر)' : 'Order Date *'}
                    </label>
                    <input
                      type="date"
                      value={directForm.order_date}
                      onChange={(e) => setDirectForm({ ...directForm, order_date: e.target.value })}
                      required
                      style={{
                        width: '100%', padding: '10px 12px', borderRadius: '8px',
                        border: '1px solid #cbd5e1', fontSize: '13px'
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                      {isRTL ? 'Expected Delivery Date (تاريخ التوريد المتوقع)' : 'Expected Delivery Date'}
                    </label>
                    <input
                      type="date"
                      value={directForm.expected_delivery_date}
                      onChange={(e) => setDirectForm({ ...directForm, expected_delivery_date: e.target.value })}
                      style={{
                        width: '100%', padding: '10px 12px', borderRadius: '8px',
                        border: '1px solid #cbd5e1', fontSize: '13px'
                      }}
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '14px', marginBottom: '16px' }}>
                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                      {isRTL ? 'Payment Terms (شروط الدفع)' : 'Payment Terms'}
                    </label>
                    <input
                      type="text"
                      value={directForm.payment_terms}
                      onChange={(e) => setDirectForm({ ...directForm, payment_terms: e.target.value })}
                      style={{
                        width: '100%', padding: '8px 12px', borderRadius: '8px',
                        border: '1px solid #cbd5e1', fontSize: '12px'
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                      {isRTL ? 'Shipping Terms (شروط الشحن)' : 'Shipping Terms'}
                    </label>
                    <input
                      type="text"
                      value={directForm.shipping_terms}
                      onChange={(e) => setDirectForm({ ...directForm, shipping_terms: e.target.value })}
                      style={{
                        width: '100%', padding: '8px 12px', borderRadius: '8px',
                        border: '1px solid #cbd5e1', fontSize: '12px'
                      }}
                    />
                  </div>

                  <div>
                    <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                      {isRTL ? 'Shipping Cost (مصاريف الشحن EGP)' : 'Shipping Cost (EGP)'}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={directForm.shipping_cost}
                      onChange={(e) => setDirectForm({ ...directForm, shipping_cost: e.target.value })}
                      style={{
                        width: '100%', padding: '8px 12px', borderRadius: '8px',
                        border: '1px solid #cbd5e1', fontSize: '12px'
                      }}
                    />
                  </div>
                </div>

                {/* Direct Items List */}
                <div style={{ marginBottom: '16px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <label style={{ fontSize: '13px', fontWeight: 700, color: '#0f172a' }}>
                      {isRTL ? 'Items & Pricing * (الأصناف والأسعار التعاقدية)' : 'Items & Pricing *'}
                    </label>
                    <button
                      type="button"
                      onClick={handleAddDirectItem}
                      style={{
                        background: '#eff6ff', color: '#0284c7', border: '1px solid #bae6fd',
                        padding: '4px 10px', borderRadius: '6px', fontSize: '12px', fontWeight: 700, cursor: 'pointer',
                        display: 'flex', alignItems: 'center', gap: '4px'
                      }}
                    >
                      <Plus size={14} /> Add Line Item
                    </button>
                  </div>

                  <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '8px' }}>
                    {directForm.items.map((it, idx) => (
                      <div key={idx} style={{
                        display: 'grid', gridTemplateColumns: '3fr 1fr 1.5fr 1fr 1fr 40px',
                        gap: '8px', alignItems: 'center', marginBottom: idx < directForm.items.length - 1 ? '8px' : 0
                      }}>
                        <label className="po-item-field"><span>{isRTL ? 'Product * / الصنف' : 'Product *'}</span><select
                          value={it.product_id}
                          onChange={(e) => handleDirectItemChange(idx, 'product_id', e.target.value)}
                          required
                          style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px' }}
                        >
                          <option value="">-- Select Product --</option>
                          {products.map(p => (
                            <option key={p.id} value={p.id}>{p.name} ({p.sku || p.unit || 'Item'})</option>
                          ))}
                        </select></label>

                        <label className="po-item-field"><span>{isRTL ? 'Quantity / الكمية' : 'Quantity'}</span><input
                          type="number"
                          step="0.001"
                          min="0.001"
                          placeholder="Qty"
                          value={it.quantity}
                          onChange={(e) => handleDirectItemChange(idx, 'quantity', e.target.value)}
                          required
                          style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px' }}
                        /></label>

                        <label className="po-item-field"><span>{isRTL ? 'Unit price / سعر الوحدة' : 'Unit price'}</span><input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="Unit Price"
                          value={it.unit_price}
                          onChange={(e) => handleDirectItemChange(idx, 'unit_price', e.target.value)}
                          required
                          style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px' }}
                        /></label>

                        <label className="po-item-field"><span>{isRTL ? 'Discount % / الخصم' : 'Discount %'}</span><input
                          type="number"
                          step="0.01"
                          min="0"
                          max="100"
                          placeholder="Disc %"
                          value={it.discount_pct}
                          onChange={(e) => handleDirectItemChange(idx, 'discount_pct', e.target.value)}
                          style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px' }}
                        /></label>

                        <label className="po-item-field"><span>{isRTL ? 'Tax % / الضريبة' : 'Tax %'}</span><input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="Tax %"
                          value={it.tax_pct}
                          onChange={(e) => handleDirectItemChange(idx, 'tax_pct', e.target.value)}
                          style={{ padding: '6px 8px', borderRadius: '6px', border: '1px solid #cbd5e1', fontSize: '12px' }}
                        /></label>

                        <label className="po-item-field"><span>{isRTL ? 'Remove / حذف' : 'Remove'}</span><button
                          type="button"
                          onClick={() => handleRemoveDirectItem(idx)}
                          style={{
                            background: '#fee2e2', border: 'none', color: '#b91c1c',
                            borderRadius: '6px', padding: '6px', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center'
                          }}
                        >
                          <Trash2 size={14} />
                        </button></label>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Direct Financial Summary */}
                <div style={{
                  background: '#f8fafc', padding: '12px 16px', borderRadius: '10px',
                  border: '1px solid #e2e8f0', marginBottom: '16px'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#64748b', marginBottom: '4px' }}>
                    <span>{isRTL ? 'Net Subtotal (الأساس الخاضع للضريبة):' : 'Net Subtotal:'}</span>
                    <span>{directTotals.subtotal.toFixed(2)} EGP</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#64748b', marginBottom: '4px' }}>
                    <span>{isRTL ? 'Total Discount (إجمالي الخصم):' : 'Total Discount:'}</span>
                    <span>- {directTotals.discountAmount.toFixed(2)} EGP</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#64748b', marginBottom: '4px' }}>
                    <span>{isRTL ? 'Total Tax (ضريبة القيمة المضافة):' : 'Total Tax (VAT):'}</span>
                    <span>+ {directTotals.taxAmount.toFixed(2)} EGP</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#64748b', marginBottom: '6px' }}>
                    <span>{isRTL ? 'Shipping (الشحن):' : 'Shipping:'}</span>
                    <span>+ {directTotals.shippingCost.toFixed(2)} EGP</span>
                  </div>
                  <div style={{
                    display: 'flex', justifyContent: 'space-between', fontSize: '15px', fontWeight: 800,
                    color: '#0f172a', borderTop: '1px solid #cbd5e1', paddingTop: '6px'
                  }}>
                    <span>{isRTL ? 'Grand Total (الإجمالي النهائي):' : 'Grand Total:'}</span>
                    <span style={{ color: '#0284c7' }}>{directTotals.totalAmount.toFixed(2)} EGP</span>
                  </div>
                </div>


              </form>
            )}</div>
</Modal>

      {/* DETAIL DRAWER */}
      {showDetailDrawer && selectedOrder && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(15, 23, 42, 0.5)', backdropFilter: 'blur(3px)',
          display: 'flex', justifyContent: 'flex-end', zIndex: 1100
        }}>
          <div style={{
            background: 'white', width: '100%', maxWidth: '750px', height: '100%',
            overflowY: 'auto', padding: '28px', display: 'flex', flexDirection: 'column',
            boxShadow: '-10px 0 25px -5px rgba(0,0,0,0.1)'
          }}>
            {/* Drawer Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <h2 style={{ margin: 0, fontSize: '22px', fontWeight: 800, color: '#0f172a' }}>
                    {selectedOrder.po_number}
                  </h2>
                  {renderStatusBadge(selectedOrder.status)}
                </div>
                <div style={{ fontSize: '13px', color: '#64748b', marginTop: '4px' }}>
                  Ordered on {new Date(selectedOrder.order_date).toLocaleDateString()}
                  {selectedOrder.approved_by_name && ` • Approved by ${selectedOrder.approved_by_name}`}
                </div>
              </div>

              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <button
                  onClick={() => window.print()}
                  title="Print Purchase Order"
                  style={{
                    background: '#f8fafc', border: '1px solid #cbd5e1', padding: '8px 12px',
                    borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px',
                    fontSize: '13px', fontWeight: 600, color: '#334155'
                  }}
                >
                  <Printer size={15} /> Print
                </button>
                <button
                  onClick={() => setShowDetailDrawer(false)}
                  style={{ background: '#f1f5f9', border: 'none', padding: '6px', borderRadius: '8px', cursor: 'pointer' }}
                >
                  <X size={20} color="#64748b" />
                </button>
              </div>
            </div>

            {/* Vendor & Warehouse Info Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px', marginBottom: '20px' }}>
              <div style={{ background: '#f8fafc', padding: '14px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: '4px' }}>
                  {isRTL ? 'Vendor / المورد' : 'Vendor'}
                </div>
                <div style={{ fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
                  {selectedOrder.vendor_name}
                </div>
                <div style={{ fontSize: '12px', color: '#475569', marginTop: '4px' }}>
                  {selectedOrder.vendor_phone && <div>📞 {selectedOrder.vendor_phone}</div>}
                  {selectedOrder.vendor_email && <div>✉️ {selectedOrder.vendor_email}</div>}
                  {selectedOrder.vendor_tax_no && <div>Tax ID: {selectedOrder.vendor_tax_no}</div>}
                </div>
              </div>

              <div style={{ background: '#f8fafc', padding: '14px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: '4px' }}>
                  {isRTL ? 'Delivery Warehouse / مخزن الاستلام' : 'Delivery Warehouse'}
                </div>
                <div style={{ fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
                  {selectedOrder.warehouse_name}
                </div>
                <div style={{ fontSize: '12px', color: '#475569', marginTop: '4px' }}>
                  <div>Exp Delivery: {selectedOrder.expected_delivery_date ? new Date(selectedOrder.expected_delivery_date).toLocaleDateString() : 'Immediate'}</div>
                  <div>Source: {selectedOrder.po_source === 'awarded_quotation' ? `Quotation ${selectedOrder.quotation_number || ''}` : 'Direct PO'}</div>
                </div>
              </div>
            </div>

            {/* Commercial Terms */}
            <div style={{ background: '#f8fafc', padding: '12px 14px', borderRadius: '10px', border: '1px solid #e2e8f0', marginBottom: '20px', fontSize: '12px' }}>
              <div style={{ fontWeight: 700, color: '#334155', marginBottom: '4px' }}>{isRTL ? 'Commercial Terms (الشروط التجارية):' : 'Commercial Terms:'}</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', color: '#475569' }}>
                <div><strong>Payment Terms:</strong> {selectedOrder.payment_terms || 'Standard Terms'}</div>
                <div><strong>Shipping Terms:</strong> {selectedOrder.shipping_terms || 'Standard Delivery'}</div>
              </div>
              {selectedOrder.notes && (
                <div style={{ marginTop: '6px', color: '#64748b' }}>
                  <strong>Notes:</strong> {selectedOrder.notes}
                </div>
              )}
            </div>

            {/* Items Table */}
            <div style={{ marginBottom: '20px', flex: 1 }}>
              <div style={{ fontWeight: 800, fontSize: '14px', color: '#0f172a', marginBottom: '8px' }}>
                Contractual Items ({selectedOrder.items?.length || 0})
              </div>
              <div className="responsive-table-region" role="region" tabIndex={0}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                <thead>
                  <tr style={{ background: '#f1f5f9', color: '#475569', textAlign: 'left' }}>
                    <th style={{ padding: '8px 10px' }}>Product</th>
                    <th style={{ padding: '8px 10px', textAlign: 'center' }}>Ordered</th>
                    <th style={{ padding: '8px 10px', textAlign: 'center' }}>Received</th>
                    <th style={{ padding: '8px 10px', textAlign: 'right' }}>Price</th>
                    <th style={{ padding: '8px 10px', textAlign: 'right' }}>Tax</th>
                    <th style={{ padding: '8px 10px', textAlign: 'right' }}>Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  {selectedOrder.items?.map((it, idx) => (
                    <tr key={idx} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '10px', fontWeight: 600, color: '#1e293b' }}>
                        <div>{it.product_name}</div>
                        {it.sku && <div style={{ fontSize: '10px', color: '#94a3b8' }}>SKU: {it.sku}</div>}
                      </td>
                      <td style={{ padding: '10px', textAlign: 'center', fontWeight: 700 }}>
                        {parseFloat(it.quantity).toFixed(2)} {it.unit || ''}
                      </td>
                      <td style={{ padding: '10px', textAlign: 'center' }}>
                        <span style={{
                          background: parseFloat(it.received_quantity || 0) >= parseFloat(it.quantity) ? '#ecfdf5' : parseFloat(it.received_quantity || 0) > 0 ? '#fef3c7' : '#f1f5f9',
                          color: parseFloat(it.received_quantity || 0) >= parseFloat(it.quantity) ? '#047857' : parseFloat(it.received_quantity || 0) > 0 ? '#b45309' : '#64748b',
                          padding: '3px 8px', borderRadius: '6px', fontWeight: 800, fontSize: '11px'
                        }}>
                          {parseFloat(it.received_quantity || 0).toFixed(2)} / {parseFloat(it.quantity).toFixed(2)}
                        </span>
                      </td>
                      <td style={{ padding: '10px', textAlign: 'right' }}>
                        {parseFloat(it.unit_price).toFixed(2)}
                        {parseFloat(it.discount_pct || 0) > 0 && (
                          <div style={{ fontSize: '10px', color: '#b45309' }}>-{it.discount_pct}%</div>
                        )}
                      </td>
                      <td style={{ padding: '10px', textAlign: 'right', color: '#64748b' }}>
                        {it.tax_pct}%
                      </td>
                      <td style={{ padding: '10px', textAlign: 'right', fontWeight: 700, color: '#0f172a' }}>
                        {parseFloat(it.subtotal).toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            </div>

            {/* Financial Summary */}
            <div style={{
              background: '#f8fafc', padding: '16px', borderRadius: '12px',
              border: '1px solid #e2e8f0', marginBottom: '20px'
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: '#64748b', marginBottom: '4px' }}>
                <span>Net Subtotal:</span>
                <span>{parseFloat(selectedOrder.subtotal || 0).toFixed(2)} EGP</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: '#64748b', marginBottom: '4px' }}>
                <span>Discount:</span>
                <span>- {parseFloat(selectedOrder.discount_amount || 0).toFixed(2)} EGP</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: '#64748b', marginBottom: '4px' }}>
                <span>VAT / Tax:</span>
                <span>+ {parseFloat(selectedOrder.tax_amount || 0).toFixed(2)} EGP</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', color: '#64748b', marginBottom: '6px' }}>
                <span>Shipping Cost:</span>
                <span>+ {parseFloat(selectedOrder.shipping_cost || 0).toFixed(2)} EGP</span>
              </div>
              <div style={{
                display: 'flex', justifyContent: 'space-between', fontSize: '16px', fontWeight: 800,
                color: '#0f172a', borderTop: '1px solid #cbd5e1', paddingTop: '8px'
              }}>
                <span>Total Commitment:</span>
                <span style={{ color: '#0284c7' }}>{parseFloat(selectedOrder.total_amount || 0).toFixed(2)} EGP</span>
              </div>
            </div>

            {/* Action Bar */}
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', paddingTop: '10px', borderTop: '1px solid #f1f5f9' }}>
              {selectedOrder.status === 'draft' && isManagerOrAdmin && (
                <button
                  onClick={() => handleApprove(selectedOrder.id)}
                  disabled={submittingAction}
                  style={{
                    background: '#0284c7', color: 'white', padding: '10px 18px',
                    borderRadius: '8px', border: 'none', fontWeight: 700, fontSize: '13px', cursor: 'pointer',
                    display: 'flex', alignItems: 'center', gap: '6px'
                  }}
                >
                  <CheckCircle2 size={16} /> Approve PO
                </button>
              )}

              {selectedOrder.status === 'approved' && isManagerOrAdmin && (
                <button
                  onClick={() => handleSendToVendor(selectedOrder.id)}
                  disabled={submittingAction}
                  style={{
                    background: '#15803d', color: 'white', padding: '10px 18px',
                    borderRadius: '8px', border: 'none', fontWeight: 700, fontSize: '13px', cursor: 'pointer',
                    display: 'flex', alignItems: 'center', gap: '6px'
                  }}
                >
                  <Send size={16} /> Send to Vendor
                </button>
              )}

              {(selectedOrder.status === 'sent_to_vendor' || selectedOrder.status === 'partially_received') && (
                <button
                  onClick={() => handleOpenReceiveModal(selectedOrder)}
                  style={{
                    background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                    color: 'white', padding: '10px 18px',
                    borderRadius: '8px', border: 'none', fontWeight: 800, fontSize: '13px', cursor: 'pointer',
                    display: 'flex', alignItems: 'center', gap: '6px',
                    boxShadow: '0 4px 12px rgba(16, 185, 129, 0.25)'
                  }}
                >
                  <Package size={16} /> {isRTL ? 'Receive Items / استلام بضاعة' : 'Receive Items'}
                </button>
              )}

              {selectedOrder.status === 'completed' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#16a34a', fontWeight: 700, fontSize: '13px', padding: '8px 12px', background: '#f0fdf4', borderRadius: '8px', border: '1px solid #bbf7d0' }}>
                  <CheckCircle2 size={16} /> {isRTL ? 'Fully Received (مكتمل الاستلام)' : 'Fully Received'}
                </div>
              )}

              {(selectedOrder.status === 'draft' || selectedOrder.status === 'approved') && (
                <button
                  onClick={() => handleOpenCancelModal(selectedOrder.id)}
                  style={{
                    background: '#fee2e2', color: '#b91c1c', padding: '10px 14px',
                    borderRadius: '8px', border: '1px solid #fecaca', fontWeight: 700, fontSize: '13px', cursor: 'pointer'
                  }}
                >
                  Cancel Order
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* RECEIVE ITEMS MODAL (Phase 5B.4) */}
      {showReceiveModal && receivingOrder && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.6)',
          backdropFilter: 'blur(4px)', display: 'flex', justifyContent: 'center',
          alignItems: 'center', zIndex: 1200, padding: '20px'
        }}>
          <div style={{
            background: 'white', width: '100%', maxWidth: '780px',
            borderRadius: '16px', overflow: 'hidden', maxHeight: '90vh', display: 'flex', flexDirection: 'column',
            boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)'
          }}>
            {/* Modal Header */}
            <div style={{ padding: '20px 24px', borderBottom: '1px solid #f1f5f9', background: '#f8fafc', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ fontSize: '18px', fontWeight: 800, color: '#0f172a', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Package size={20} color="#10b981" /> {isRTL ? 'Receive Items / استلام بضاعة' : 'Receive Items'}
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#64748b' }}>
                  Purchase Order: <strong>{receivingOrder.po_number}</strong> • Vendor: {receivingOrder.vendor_name}
                </p>
              </div>
              <button
                onClick={() => setShowReceiveModal(false)}
                style={{ background: '#f1f5f9', border: 'none', padding: '6px', borderRadius: '8px', cursor: 'pointer' }}
              >
                <X size={18} color="#64748b" />
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={handleSubmitReceive} style={{ display: 'flex', flexDirection: 'column', flex: 1, overflowY: 'auto' }}>
              <div style={{ padding: '24px', flex: 1 }}>
                {/* Destination Warehouse */}
                <div style={{ marginBottom: '20px' }}>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                    {isRTL ? 'Destination Warehouse / مخزن الاستلام *' : 'Destination Warehouse *'}
                  </label>
                  <select
                    value={receiveWarehouseId}
                    onChange={(e) => setReceiveWarehouseId(e.target.value)}
                    required
                    style={{
                      width: '100%', padding: '10px 14px', borderRadius: '8px',
                      border: '1px solid #cbd5e1', fontSize: '14px', background: 'white'
                    }}
                  >
                    <option value="">Select Destination Warehouse...</option>
                    {warehouses.map(w => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Items Receiving Table */}
                <div style={{ marginBottom: '20px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <div style={{ fontSize: '13px', fontWeight: 700, color: '#334155' }}>
                      {isRTL ? 'Items to Receive / الأصناف المراد استلامها:' : 'Items to Receive:'}
                    </div>
                    <button
                      type="button"
                      onClick={handleReceiveAllRemaining}
                      style={{
                        background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#16a34a',
                        padding: '4px 10px', borderRadius: '6px', fontSize: '11px', fontWeight: 700, cursor: 'pointer'
                      }}
                    >
                      {isRTL ? 'استلام كامل المتبقي (Receive All Remaining)' : 'Receive All Remaining'}
                    </button>
                  </div>

                  <div className="responsive-table-region" role="region" tabIndex={0}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', color: '#475569', borderBottom: '2px solid #e2e8f0' }}>
                        <th style={{ padding: '10px', textAlign: 'left' }}>{isRTL ? 'Product / الصنف' : 'Product'}</th>
                        <th style={{ padding: '10px', textAlign: 'center' }}>{isRTL ? 'Ordered / مطلوب' : 'Ordered'}</th>
                        <th style={{ padding: '10px', textAlign: 'center' }}>{isRTL ? 'Received / تم استلامه' : 'Received'}</th>
                        <th style={{ padding: '10px', textAlign: 'center' }}>{isRTL ? 'Remaining / متبقي' : 'Remaining'}</th>
                        <th style={{ padding: '10px', textAlign: 'center', width: '140px' }}>{isRTL ? 'Receive Now / استلام الآن *' : 'Receive Now *'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {receiveItemsList.map(item => (
                        <tr key={item.item_id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '12px 10px', fontWeight: 600, color: '#1e293b' }}>
                            <div>{item.product_name}</div>
                            {item.product_sku && <div style={{ fontSize: '10px', color: '#94a3b8' }}>SKU: {item.product_sku}</div>}
                          </td>
                          <td style={{ padding: '12px 10px', textAlign: 'center', color: '#475569' }}>
                            {item.ordered} {item.unit}
                          </td>
                          <td style={{ padding: '12px 10px', textAlign: 'center', color: '#64748b' }}>
                            {item.received} {item.unit}
                          </td>
                          <td style={{ padding: '12px 10px', textAlign: 'center', fontWeight: 800, color: item.remaining > 0 ? '#b45309' : '#15803d' }}>
                            {item.remaining} {item.unit}
                          </td>
                          <td style={{ padding: '12px 10px', textAlign: 'center' }}>
                            {item.remaining > 0 ? (
                              <input
                                type="number"
                                min="0"
                                max={item.remaining}
                                step="any"
                                value={item.receive_now}
                                onChange={(e) => handleReceiveQtyChange(item.item_id, e.target.value)}
                                style={{
                                  width: '100px', padding: '6px 8px', borderRadius: '6px',
                                  border: '1px solid #cbd5e1', textAlign: 'center', fontWeight: 700, fontSize: '13px'
                                }}
                              />
                            ) : (
                              <span style={{ fontSize: '11px', color: '#16a34a', fontWeight: 700 }}>
                                {isRTL ? 'مكتمل ✓' : 'Complete ✓'}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table></div>
                </div>

                {/* Notes */}
                <div>
                  <label style={{ display: 'block', fontSize: '13px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                    {isRTL ? 'Receiving Notes / ملاحظات الاستلام (اختياري)' : 'Receiving Notes (optional)'}
                  </label>
                  <textarea
                    value={receiveNotes}
                    onChange={(e) => setReceiveNotes(e.target.value)}
                    rows={2}
                    placeholder={isRTL ? "e.g. تم الاستلام بحالة جيدة مع رقم بوليصة الشحن..." : "e.g. Received in good condition with the shipping waybill number..."}
                    style={{
                      width: '100%', padding: '10px 14px', borderRadius: '8px',
                      border: '1px solid #cbd5e1', fontSize: '13px'
                    }}
                  />
                </div>
              </div>

              {/* Modal Footer */}
              <div style={{ padding: '16px 24px', background: '#f8fafc', borderTop: '1px solid #f1f5f9', display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
                <button
                  type="button"
                  onClick={() => setShowReceiveModal(false)}
                  style={{
                    background: 'white', border: '1px solid #cbd5e1', padding: '9px 16px',
                    borderRadius: '8px', fontSize: '13px', fontWeight: 700, color: '#475569', cursor: 'pointer'
                  }}
                >
                  {isRTL ? 'إلغاء (Cancel)' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={submittingReceive}
                  style={{
                    background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                    color: 'white', border: 'none', padding: '9px 20px',
                    borderRadius: '8px', fontSize: '13px', fontWeight: 800, cursor: 'pointer',
                    display: 'flex', alignItems: 'center', gap: '6px',
                    boxShadow: '0 4px 12px rgba(16, 185, 129, 0.25)'
                  }}
                >
                  <Package size={16} /> {submittingReceive ? (isRTL ? 'جاري الاستلام...' : 'Receiving...') : (isRTL ? 'تأكيد استلام البضاعة (Confirm)' : 'Confirm receipt')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CANCEL REASON MODAL */}
      {showCancelModal && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(4px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1200, padding: '20px'
        }}>
          <div style={{
            background: 'white', borderRadius: '14px', maxWidth: '440px', width: '100%',
            padding: '20px', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)'
          }}>
            <h3 style={{ margin: '0 0 10px 0', fontSize: '16px', fontWeight: 800, color: '#b91c1c' }}>
              {isRTL ? 'Cancel Purchase Order / إلغاء أمر الشراء' : 'Cancel Purchase Order'}
            </h3>
            <p style={{ margin: '0 0 14px 0', fontSize: '13px', color: '#64748b' }}>
              Please state the reason for cancelling this purchase order. This action cannot be reversed.
            </p>
            <textarea
              rows={3}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="e.g. Vendor out of stock, budget reallocation..."
              style={{
                width: '100%', padding: '8px 12px', borderRadius: '8px',
                border: '1px solid #cbd5e1', fontSize: '13px', marginBottom: '16px'
              }}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                onClick={() => setShowCancelModal(false)}
                style={{
                  padding: '8px 14px', borderRadius: '8px', border: '1px solid #cbd5e1',
                  background: 'white', color: '#64748b', fontSize: '13px', fontWeight: 600, cursor: 'pointer'
                }}
              >
                Go Back
              </button>
              <button
                type="button"
                onClick={handleConfirmCancel}
                disabled={submittingAction}
                style={{
                  padding: '8px 16px', borderRadius: '8px', border: 'none',
                  background: '#b91c1c', color: 'white', fontSize: '13px', fontWeight: 700, cursor: 'pointer'
                }}
              >
                {submittingAction ? 'Cancelling...' : 'Confirm Cancellation'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PurchaseOrders;
