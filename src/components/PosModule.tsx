import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  CreditCard,
  Minus,
  PauseCircle,
  PlayCircle,
  Plus,
  ScanBarcode,
  Search,
  Trash2,
  UserPlus,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  Category,
  Customer,
  LanguageCode,
  PaymentMethod,
  Product,
  ProductVariation,
  SaleItemRecord,
  SaleRecord,
} from '../types';
import { apiRequest } from '../utils/apiClient';
import { calculateEarnedPoints, calculateRedeemValue, calculateSaleTotals, formatCurrency } from '../utils/posCalculations';
import { t } from '../i18n';
import { CameraScannerModal } from './CameraScannerModal';
import { InvoiceModal } from './InvoiceModal';

interface CartItem {
  key: string;
  productId: number;
  variationId: number | null;
  name: string;
  code: string;
  unitPrice: number;
  quantity: number;
  lineDiscount: number;
  availableStock: number;
}

interface HeldSale {
  id: number;
  hold_ref: string;
  customer_id: number;
  customer_name: string;
  items_json: string;
  discount_type: 'fixed' | 'percent';
  discount_value: number;
  notes: string;
  created_at: string;
}

function playBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 1040;
    gain.gain.value = 0.06;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.08);
  } catch {
    // Ignore audio context blocks
  }
}

export function PosModule({
  lang,
  settings,
  onSaleCompleted,
}: {
  lang: LanguageCode;
  settings: Record<string, string>;
  onSaleCompleted?: () => void;
}) {
  const cur = settings.currency_symbol || '৳';
  const defaultTax = Number(settings.default_tax_rate ?? 5);

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [heldSales, setHeldSales] = useState<HeldSale[]>([]);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<number | 'all'>('all');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCustomerId, setSelectedCustomerId] = useState<number>(1);
  const [discountType, setDiscountType] = useState<'fixed' | 'percent'>('fixed');
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [taxRate, setTaxRate] = useState<number>(defaultTax);
  const [pointsToRedeem, setPointsToRedeem] = useState<number>(0);
  const [activeHeldId, setActiveHeldId] = useState<number | null>(null);
  const [notes, setNotes] = useState('');

  // Multi-payment rows
  const [payments, setPayments] = useState<Array<{ method: string; amount: string; reference: string }>>([
    { method: 'Cash', amount: '', reference: '' },
  ]);

  const [soundEnabled, setSoundEnabled] = useState(true);
  const [scanNotice, setScanNotice] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [showCameraModal, setShowCameraModal] = useState(false);
  const [showHeldModal, setShowHeldModal] = useState(false);
  const [showNewCustomerModal, setShowNewCustomerModal] = useState(false);
  const [variationPromptProduct, setVariationPromptProduct] = useState<Product | null>(null);
  const [completedInvoice, setCompletedInvoice] = useState<{
    sale: SaleRecord;
    items: SaleItemRecord[];
    payments: Array<{ id: number; payment_ref: string; method: string; amount: number; reference_no: string }>;
  } | null>(null);

  // New customer quick registration state
  const [newCustName, setNewCustName] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustType, setNewCustType] = useState<'retail' | 'wholesale' | 'vip'>('retail');

  const barcodeInputRef = useRef<HTMLInputElement | null>(null);

  const loadPosData = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, cRes, custRes, pmRes, heldRes] = await Promise.all([
        apiRequest<{ products: Product[] }>('/api/products'),
        apiRequest<{ categories: Category[] }>('/api/categories'),
        apiRequest<{ customers: Customer[] }>('/api/customers'),
        apiRequest<{ methods: PaymentMethod[] }>('/api/payment-methods'),
        apiRequest<{ heldSales: HeldSale[] }>('/api/held-sales'),
      ]);
      setProducts(pRes.products.filter((p) => p.status === 'active'));
      setCategories(cRes.categories.filter((c) => c.status === 'active'));
      setCustomers(custRes.customers);
      setPaymentMethods(pmRes.methods.filter((m) => m.is_active === 1));
      setHeldSales(heldRes.heldSales);
      if (custRes.customers.length > 0) {
        const walkIn = custRes.customers.find((c) => c.is_walk_in === 1) || custRes.customers[0];
        setSelectedCustomerId((prev) => (custRes.customers.some((c) => c.id === prev) ? prev : walkIn.id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load POS catalog.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPosData();
  }, [loadPosData]);

  const addProductToCart = useCallback(
    (product: Product, variation?: ProductVariation | null) => {
      const vid = variation?.id ?? null;
      const avail = variation ? variation.stock : product.current_stock;
      const price = variation ? variation.selling_price : product.selling_price;
      const code = variation ? variation.barcode : product.product_code;
      const itemName = variation ? `${product.name} (${variation.variation_value})` : product.name;
      const key = `${product.id}:${vid ?? 'base'}`;

      if (avail <= 0) {
        setError(`"${itemName}" is currently out of stock.`);
        return;
      }

      setError('');
      setCart((prev) => {
        const existing = prev.find((i) => i.key === key);
        if (existing) {
          if (existing.quantity + 1 > avail) {
            setError(`Cannot exceed available stock (${avail}) for ${itemName}.`);
            return prev;
          }
          return prev.map((i) => (i.key === key ? { ...i, quantity: i.quantity + 1 } : i));
        }
        return [
          ...prev,
          {
            key,
            productId: product.id,
            variationId: vid,
            name: itemName,
            code,
            unitPrice: price,
            quantity: 1,
            lineDiscount: 0,
            availableStock: avail,
          },
        ];
      });
    },
    [],
  );

  const handleBarcodeLookup = useCallback(
    (rawCode: string) => {
      const code = rawCode.trim().toLowerCase();
      if (!code) return;

      // Exact variation barcode match first
      for (const p of products) {
        for (const v of p.variations || []) {
          if (v.barcode.toLowerCase() === code) {
            addProductToCart(p, v);
            if (soundEnabled) playBeep();
            setScanNotice(`Scanned: ${p.name} (${v.variation_value})`);
            setTimeout(() => setScanNotice(''), 2500);
            return;
          }
        }
      }

      // Product barcode or product_code match
      const match = products.find(
        (p) => p.barcode.toLowerCase() === code || p.product_code.toLowerCase() === code,
      );
      if (match) {
        if (match.variations && match.variations.length > 0) {
          setVariationPromptProduct(match);
        } else {
          addProductToCart(match, null);
        }
        if (soundEnabled) playBeep();
        setScanNotice(`Scanned: ${match.name}`);
        setTimeout(() => setScanNotice(''), 2500);
        return;
      }

      setError(`No product found matching barcode or code "${rawCode}".`);
    },
    [products, addProductToCart, soundEnabled],
  );

  // Global USB / Bluetooth HID Keyboard-Wedge Scanner Listener
  useEffect(() => {
    let buffer = '';
    let lastKeyTime = 0;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      // Let dedicated barcode input handle itself; ignore when typing in regular inputs/textareas/modals
      if (target === barcodeInputRef.current) return;
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || showCameraModal || showNewCustomerModal) {
        return;
      }

      const now = Date.now();
      if (now - lastKeyTime > 80) {
        buffer = '';
      }
      lastKeyTime = now;

      if (e.key === 'Enter' && buffer.length >= 4) {
        e.preventDefault();
        const scanned = buffer;
        buffer = '';
        handleBarcodeLookup(scanned);
        return;
      }
      if (e.key.length === 1) {
        buffer += e.key;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleBarcodeLookup, showCameraModal, showNewCustomerModal]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || customers[0],
    [customers, selectedCustomerId],
  );

  const redeemEval = useMemo(() => {
    if (!selectedCustomer || selectedCustomer.is_walk_in) {
      return { validPoints: 0, discountValue: 0 };
    }
    const valPerPt = Number(settings.reward_redeem_value || 1);
    const gross = cart.reduce((s, i) => s + i.unitPrice * i.quantity - i.lineDiscount, 0);
    return calculateRedeemValue({
      pointsToRedeem,
      availablePoints: selectedCustomer.reward_points,
      valuePerPoint: valPerPt,
      maxRedeemableAmount: Math.max(0, gross),
    });
  }, [selectedCustomer, settings.reward_redeem_value, cart, pointsToRedeem]);

  const parsedPayments = useMemo(
    () =>
      payments.map((p) => ({
        method: p.method,
        amount: Number(p.amount || 0),
        reference: p.reference,
      })),
    [payments],
  );

  const totals = useMemo(() => {
    if (cart.length === 0) {
      return {
        subtotal: 0,
        itemDiscountTotal: 0,
        orderDiscount: 0,
        taxableAmount: 0,
        taxAmount: 0,
        grandTotal: 0,
        paidAmount: 0,
        dueAmount: 0,
        changeAmount: 0,
        paymentStatus: 'paid' as const,
      };
    }
    return calculateSaleTotals({
      items: cart.map((c) => ({
        productId: c.productId,
        variationId: c.variationId,
        unitPrice: c.unitPrice,
        quantity: c.quantity,
        lineDiscount: c.lineDiscount,
        availableStock: c.availableStock,
      })),
      discountType,
      discountValue,
      taxRatePercent: taxRate,
      payments: parsedPayments,
      pointsRedeemedAmount: redeemEval.discountValue,
    });
  }, [cart, discountType, discountValue, taxRate, parsedPayments, redeemEval.discountValue]);

  const earnedPointsPreview = useMemo(() => {
    if (!selectedCustomer) return 0;
    return calculateEarnedPoints({
      grandTotal: totals.grandTotal,
      earnPerAmount: Number(settings.reward_earn_amount || 100),
      pointsPerUnit: Number(settings.reward_earn_points || 1),
      isWalkIn: Boolean(selectedCustomer.is_walk_in),
    });
  }, [selectedCustomer, totals.grandTotal, settings]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (selectedCategory !== 'all' && p.category_id !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.name_bn.toLowerCase().includes(q) ||
        p.product_code.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        (p.variations || []).some((v) => v.barcode.toLowerCase().includes(q))
      );
    });
  }, [products, selectedCategory, searchQuery]);

  const handleQuickFillFullPayment = () => {
    setPayments([{ method: payments[0]?.method || 'Cash', amount: totals.grandTotal.toFixed(2), reference: '' }]);
  };

  const handleCompleteSale = async () => {
    if (cart.length === 0) {
      setError('Add at least one item to the cart before completing a sale.');
      return;
    }
    if (selectedCustomer?.is_walk_in && totals.dueAmount > 0) {
      setError('Walk-in Customer cannot have an unpaid due balance. Collect full payment or select a registered customer.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const res = await apiRequest<{ saleId: number; invoiceNo: string }>('/api/sales', {
        method: 'POST',
        body: JSON.stringify({
          customerId: selectedCustomerId,
          locationId: 1,
          items: cart.map((c) => ({
            productId: c.productId,
            variationId: c.variationId,
            quantity: c.quantity,
            unitPrice: c.unitPrice,
            lineDiscount: c.lineDiscount,
          })),
          discountType,
          discountValue,
          taxRate,
          pointsToRedeem: redeemEval.validPoints,
          payments: parsedPayments.filter((p) => p.amount > 0),
          heldSaleId: activeHeldId,
          notes,
        }),
      });

      const detail = await apiRequest<{
        sale: SaleRecord;
        items: SaleItemRecord[];
        payments: Array<{ id: number; payment_ref: string; method: string; amount: number; reference_no: string }>;
      }>(`/api/sales/${res.saleId}`);

      setCompletedInvoice(detail);
      setCart([]);
      setDiscountValue(0);
      setPointsToRedeem(0);
      setActiveHeldId(null);
      setNotes('');
      setPayments([{ method: 'Cash', amount: '', reference: '' }]);
      await loadPosData();
      onSaleCompleted?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleHoldSale = async () => {
    if (cart.length === 0) return;
    try {
      await apiRequest('/api/held-sales', {
        method: 'POST',
        body: JSON.stringify({
          customerId: selectedCustomerId,
          items: cart,
          discountType,
          discountValue,
          notes,
        }),
      });
      setCart([]);
      setDiscountValue(0);
      setNotes('');
      setScanNotice('Sale held for later checkout.');
      setTimeout(() => setScanNotice(''), 2500);
      await loadPosData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to hold sale.');
    }
  };

  const handleResumeHeld = (held: HeldSale) => {
    try {
      const parsed = JSON.parse(held.items_json) as CartItem[];
      setCart(parsed);
      setSelectedCustomerId(held.customer_id);
      setDiscountType(held.discount_type || 'fixed');
      setDiscountValue(held.discount_value || 0);
      setNotes(held.notes || '');
      setActiveHeldId(held.id);
      setShowHeldModal(false);
    } catch {
      setError('Could not restore held sale items.');
    }
  };

  const handleCreateQuickCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustName.trim()) return;
    try {
      const res = await apiRequest<{ id: number; customer: Customer }>('/api/customers', {
        method: 'POST',
        body: JSON.stringify({
          name: newCustName.trim(),
          phone: newCustPhone.trim(),
          customerType: newCustType,
        }),
      });
      setCustomers((prev) => [res.customer, ...prev]);
      setSelectedCustomerId(res.id);
      setNewCustName('');
      setNewCustPhone('');
      setShowNewCustomerModal(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to register customer.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Top Barcode & Action Strip */}
      <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center gap-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleBarcodeLookup(barcodeInput);
            setBarcodeInput('');
          }}
          className="flex-1 min-w-[230px] flex items-center gap-2"
        >
          <div className="relative flex-1">
            <ScanBarcode className="w-4 h-4 text-emerald-700 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              ref={barcodeInputRef}
              type="text"
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              aria-label={t('scanBarcode', lang)}
              placeholder={`${t('scanBarcode', lang)} (USB / Enter)...`}
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 font-mono-num"
            />
          </div>
          <button
            type="submit"
            className="px-3.5 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            Scan
          </button>
        </form>

        <button
          type="button"
          onClick={() => setShowCameraModal(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-lg hover:bg-emerald-100 whitespace-nowrap shrink-0"
        >
          <Camera className="w-4 h-4" />
          {t('cameraScan', lang)}
        </button>

        <button
          type="button"
          onClick={() => setShowHeldModal(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <PlayCircle className="w-4 h-4 text-amber-600" />
          {t('resumeHeld', lang)} ({heldSales.length})
        </button>

        <button
          type="button"
          onClick={() => setSoundEnabled((s) => !s)}
          aria-label={soundEnabled ? 'Mute scanner beep' : 'Enable scanner beep'}
          className="p-2 border border-slate-300 rounded-lg text-slate-600 hover:bg-slate-50"
        >
          {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
        </button>
      </div>

      {scanNotice && (
        <div className="px-4 py-2 text-xs font-medium bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-lg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{scanNotice}</span>
        </div>
      )}

      {error && (
        <div role="alert" className="px-4 py-2.5 text-xs font-medium bg-red-50 border border-red-200 text-red-700 rounded-lg">
          {error}
        </div>
      )}

      {/* Split POS Grid: Left Catalog / Right Billing Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Catalog */}
        <div className="lg:col-span-7 xl:col-span-8 bg-white border border-slate-200 rounded-xl p-4 space-y-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('searchProducts', lang)}
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          {/* Category Filter Tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                selectedCategory === 'all' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              All Categories
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                  selectedCategory === cat.id ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {lang === 'bn' && cat.name_bn ? cat.name_bn : cat.name}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="h-44 bg-slate-100 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">No products match your search or category filter.</div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {filteredProducts.map((p) => {
                const out = p.current_stock <= 0;
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={out}
                    onClick={() => {
                      if (p.variations && p.variations.length > 0) {
                        setVariationPromptProduct(p);
                      } else {
                        addProductToCart(p, null);
                      }
                    }}
                    className={`text-left border border-slate-200 rounded-lg overflow-hidden transition-colors flex flex-col ${
                      out ? 'opacity-50 cursor-not-allowed bg-slate-50' : 'bg-white hover:border-emerald-600'
                    }`}
                  >
                    <div className="h-28 w-full bg-slate-100 flex items-center justify-center overflow-hidden">
                      {p.image_url ? (
                        <img
                          src={p.image_url}
                          alt={p.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="text-xs font-mono-num text-slate-500 px-2 text-center">{p.product_code}</div>
                      )}
                    </div>
                    <div className="p-2.5 flex-1 flex flex-col justify-between gap-1.5">
                      <div>
                        <div className="text-xs font-semibold text-slate-900 line-clamp-2">
                          {lang === 'bn' && p.name_bn ? p.name_bn : p.name}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
                          {p.product_code} · Stock: {p.current_stock} {p.unit_short}
                        </div>
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-sm font-bold text-emerald-700 font-mono-num">
                          {formatCurrency(p.selling_price, cur)}
                        </span>
                        {p.has_variations ? (
                          <span className="text-[10px] font-medium text-slate-600">Variants</span>
                        ) : null}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Billing / Cart Panel */}
        <div className="lg:col-span-5 xl:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-4">
          {/* Customer Selection */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="pos-customer" className="text-xs font-semibold text-slate-700">
                Customer
              </label>
              <button
                type="button"
                onClick={() => setShowNewCustomerModal(true)}
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
              >
                <UserPlus className="w-3.5 h-3.5" />
                New Customer
              </button>
            </div>
            <select
              id="pos-customer"
              value={selectedCustomerId}
              onChange={(e) => {
                setSelectedCustomerId(Number(e.target.value));
                setPointsToRedeem(0);
              }}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.phone ? `(${c.phone})` : ''} {c.current_due > 0 ? `- Due ${cur}${c.current_due}` : ''}
                </option>
              ))}
            </select>
            {selectedCustomer && !selectedCustomer.is_walk_in && (
              <div className="text-[11px] text-slate-600 flex items-center justify-between">
                <span>Type: {selectedCustomer.customer_type}</span>
                <span className="font-mono-num text-emerald-700">
                  Available Points: {selectedCustomer.reward_points}
                </span>
              </div>
            )}
          </div>

          {/* Cart Items */}
          <div className="border-t border-b border-slate-200 py-3 space-y-2.5 max-h-72 overflow-y-auto">
            {cart.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Cart is empty. Click a product or scan a barcode to begin billing.
              </div>
            ) : (
              cart.map((item) => (
                <div key={item.key} className="flex items-center justify-between gap-2 text-xs pb-2 border-b border-slate-100 last:border-0">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-900 truncate">{item.name}</div>
                    <div className="text-slate-500 font-mono-num">
                      {formatCurrency(item.unitPrice, cur)} × {item.quantity} ={' '}
                      <span className="font-semibold text-slate-800">
                        {formatCurrency(item.unitPrice * item.quantity - item.lineDiscount, cur)}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      aria-label={`Decrease quantity of ${item.name}`}
                      onClick={() =>
                        setCart((prev) =>
                          prev
                            .map((i) => (i.key === item.key ? { ...i, quantity: i.quantity - 1 } : i))
                            .filter((i) => i.quantity > 0),
                        )
                      }
                      className="p-1.5 border border-slate-300 rounded hover:bg-slate-100"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-7 text-center font-mono-num font-semibold">{item.quantity}</span>
                    <button
                      type="button"
                      aria-label={`Increase quantity of ${item.name}`}
                      onClick={() =>
                        setCart((prev) =>
                          prev.map((i) =>
                            i.key === item.key
                              ? { ...i, quantity: Math.min(i.availableStock, i.quantity + 1) }
                              : i,
                          ),
                        )
                      }
                      className="p-1.5 border border-slate-300 rounded hover:bg-slate-100"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${item.name}`}
                      onClick={() => setCart((prev) => prev.filter((i) => i.key !== item.key))}
                      className="p-1.5 text-red-600 hover:bg-red-50 rounded ml-0.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Discount, Tax, Reward Points */}
          <div className="grid grid-cols-2 gap-2.5 text-xs">
            <div>
              <label htmlFor="pos-discount" className="block font-medium text-slate-600 mb-1">
                Discount
              </label>
              <div className="flex">
                <input
                  id="pos-discount"
                  type="number"
                  min={0}
                  step="0.01"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(Math.max(0, Number(e.target.value)))}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded-l-lg font-mono-num"
                />
                <select
                  aria-label="Discount type"
                  value={discountType}
                  onChange={(e) => setDiscountType(e.target.value === 'percent' ? 'percent' : 'fixed')}
                  className="px-2 py-1.5 border border-l-0 border-slate-300 rounded-r-lg bg-slate-50"
                >
                  <option value="fixed">{cur}</option>
                  <option value="percent">%</option>
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="pos-tax" className="block font-medium text-slate-600 mb-1">
                Tax / VAT (%)
              </label>
              <input
                id="pos-tax"
                type="number"
                min={0}
                step="0.5"
                value={taxRate}
                onChange={(e) => setTaxRate(Math.max(0, Number(e.target.value)))}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono-num"
              />
            </div>
          </div>

          {selectedCustomer && !selectedCustomer.is_walk_in && selectedCustomer.reward_points > 0 && (
            <div className="flex items-center justify-between gap-2 text-xs bg-emerald-50 border border-emerald-200 p-2.5 rounded-lg">
              <label htmlFor="pos-redeem" className="font-medium text-emerald-900">
                Redeem Points (max {selectedCustomer.reward_points})
              </label>
              <input
                id="pos-redeem"
                type="number"
                min={0}
                max={selectedCustomer.reward_points}
                value={pointsToRedeem}
                onChange={(e) => setPointsToRedeem(Math.max(0, Math.floor(Number(e.target.value))))}
                className="w-24 px-2 py-1 border border-emerald-300 rounded bg-white font-mono-num text-right"
              />
            </div>
          )}

          {/* Totals Summary */}
          <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span className="font-mono-num">{formatCurrency(totals.subtotal, cur)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Discount</span>
              <span className="font-mono-num">-{formatCurrency(totals.orderDiscount + totals.itemDiscountTotal, cur)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Tax / VAT ({taxRate}%)</span>
              <span className="font-mono-num">{formatCurrency(totals.taxAmount, cur)}</span>
            </div>
            <div className="flex justify-between text-base font-bold text-slate-900 border-t border-slate-200 pt-1.5">
              <span>Grand Total</span>
              <span className="font-mono-num">{formatCurrency(totals.grandTotal, cur)}</span>
            </div>
            {earnedPointsPreview > 0 && (
              <div className="text-[11px] text-emerald-700 text-right">Earns +{earnedPointsPreview} points</div>
            )}
          </div>

          {/* Multi-Payment Lines */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5" />
                Payment Allocation
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleQuickFillFullPayment}
                  className="text-emerald-700 font-medium hover:underline"
                >
                  Exact Amount
                </button>
                <button
                  type="button"
                  onClick={() => setPayments((p) => [...p, { method: paymentMethods[0]?.name || 'Cash', amount: '', reference: '' }])}
                  className="text-slate-700 font-medium hover:underline"
                >
                  + Split Pay
                </button>
              </div>
            </div>

            {payments.map((pay, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                <select
                  aria-label={`Payment method ${idx + 1}`}
                  value={pay.method}
                  onChange={(e) =>
                    setPayments((prev) => prev.map((r, i) => (i === idx ? { ...r, method: e.target.value } : r)))
                  }
                  className="col-span-5 px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                >
                  {paymentMethods.map((m) => (
                    <option key={m.id} value={m.name}>
                      {m.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  aria-label={`Payment amount ${idx + 1}`}
                  placeholder="0.00"
                  value={pay.amount}
                  onChange={(e) =>
                    setPayments((prev) => prev.map((r, i) => (i === idx ? { ...r, amount: e.target.value } : r)))
                  }
                  className="col-span-4 px-2 py-1.5 text-xs border border-slate-300 rounded-lg font-mono-num"
                />
                <input
                  type="text"
                  aria-label={`Payment reference ${idx + 1}`}
                  placeholder="Ref"
                  value={pay.reference}
                  onChange={(e) =>
                    setPayments((prev) => prev.map((r, i) => (i === idx ? { ...r, reference: e.target.value } : r)))
                  }
                  className="col-span-3 px-2 py-1.5 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            ))}

            <div className="flex justify-between text-xs pt-1">
              <span className="text-slate-600">
                Paid: <strong className="font-mono-num text-emerald-700">{formatCurrency(totals.paidAmount, cur)}</strong>
              </span>
              {totals.changeAmount > 0 ? (
                <span className="text-slate-700">
                  Change: <strong className="font-mono-num">{formatCurrency(totals.changeAmount, cur)}</strong>
                </span>
              ) : (
                <span className={totals.dueAmount > 0 ? 'text-amber-700 font-semibold' : 'text-slate-600'}>
                  Due: <strong className="font-mono-num">{formatCurrency(totals.dueAmount, cur)}</strong>
                </span>
              )}
            </div>
          </div>

          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Sale note (optional)"
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
          />

          {/* Action Buttons */}
          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={submitting || cart.length === 0}
              onClick={() => void handleCompleteSale()}
              className="w-full py-2.5 px-4 text-sm font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-50"
            >
              {submitting ? 'Processing Sale...' : t('completeSale', lang)}
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={cart.length === 0}
                onClick={() => void handleHoldSale()}
                className="inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-medium bg-amber-50 border border-amber-200 text-amber-800 rounded-lg hover:bg-amber-100 disabled:opacity-50"
              >
                <PauseCircle className="w-3.5 h-3.5" />
                {t('holdSale', lang)}
              </button>
              <button
                type="button"
                disabled={cart.length === 0}
                onClick={() => {
                  setCart([]);
                  setDiscountValue(0);
                  setPointsToRedeem(0);
                  setActiveHeldId(null);
                  setPayments([{ method: 'Cash', amount: '', reference: '' }]);
                }}
                className="py-2 px-3 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-50"
              >
                {t('cancelSale', lang)}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Modals */}
      {showCameraModal && (
        <CameraScannerModal onDetected={handleBarcodeLookup} onClose={() => setShowCameraModal(false)} />
      )}

      {variationPromptProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Select Variation · {variationPromptProduct.name}</h3>
              <button
                type="button"
                onClick={() => setVariationPromptProduct(null)}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Close
              </button>
            </div>
            <div className="space-y-2">
              {variationPromptProduct.variations.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  disabled={v.stock <= 0}
                  onClick={() => {
                    addProductToCart(variationPromptProduct, v);
                    setVariationPromptProduct(null);
                  }}
                  className="w-full flex items-center justify-between p-3 border border-slate-200 rounded-lg hover:border-emerald-600 disabled:opacity-50 text-left"
                >
                  <div>
                    <div className="text-sm font-medium text-slate-900">
                      {v.variation_type}: {v.variation_value}
                    </div>
                    <div className="text-xs text-slate-500 font-mono-num">
                      {v.barcode} · Stock: {v.stock}
                    </div>
                  </div>
                  <span className="text-sm font-bold text-emerald-700 font-mono-num">
                    {formatCurrency(v.selling_price, cur)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {showHeldModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-semibold text-slate-900">Held Sales Queue</h3>
              <button type="button" onClick={() => setShowHeldModal(false)} className="text-xs text-slate-600 hover:text-slate-900">
                Close
              </button>
            </div>
            {heldSales.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">No held sales waiting.</p>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {heldSales.map((h) => (
                  <div key={h.id} className="flex items-center justify-between p-3 border border-slate-200 rounded-lg">
                    <div>
                      <div className="text-xs font-mono-num font-semibold text-slate-900">{h.hold_ref}</div>
                      <div className="text-xs text-slate-600">{h.customer_name} · {h.created_at}</div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleResumeHeld(h)}
                        className="px-3 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800"
                      >
                        Resume
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/held-sales/${h.id}`, { method: 'DELETE' });
                          await loadPosData();
                        }}
                        className="px-2.5 py-1.5 text-xs border border-red-200 text-red-700 rounded-lg hover:bg-red-50"
                      >
                        Discard
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {showNewCustomerModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={handleCreateQuickCustomer} className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">Quick Customer Registration</h3>
            <div>
              <label htmlFor="quick-cust-name" className="block text-xs font-medium text-slate-700 mb-1">
                Customer Name
              </label>
              <input
                id="quick-cust-name"
                type="text"
                required
                value={newCustName}
                onChange={(e) => setNewCustName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="quick-cust-phone" className="block text-xs font-medium text-slate-700 mb-1">
                Phone Number
              </label>
              <input
                id="quick-cust-phone"
                type="text"
                value={newCustPhone}
                onChange={(e) => setNewCustPhone(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label htmlFor="quick-cust-type" className="block text-xs font-medium text-slate-700 mb-1">
                Customer Type
              </label>
              <select
                id="quick-cust-type"
                value={newCustType}
                onChange={(e) => setNewCustType(e.target.value as 'retail' | 'wholesale' | 'vip')}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="retail">Retail</option>
                <option value="wholesale">Wholesale</option>
                <option value="vip">VIP</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowNewCustomerModal(false)}
                className="px-4 py-2 text-xs font-medium border border-slate-300 rounded-lg"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg">
                Save & Select
              </button>
            </div>
          </form>
        </div>
      )}

      {completedInvoice && (
        <InvoiceModal
          sale={completedInvoice.sale}
          items={completedInvoice.items}
          payments={completedInvoice.payments}
          settings={settings}
          onClose={() => setCompletedInvoice(null)}
        />
      )}
    </div>
  );
}
