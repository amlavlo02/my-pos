import { useCallback, useEffect, useState } from 'react';
import { Banknote, Eye, Plus, RotateCcw } from 'lucide-react';
import type { Customer, Product, PurchaseRecord, Supplier } from '../types';
import { apiRequest } from '../utils/apiClient';
import { formatCurrency } from '../utils/posCalculations';

export function ProcurementModule({
  activeTabInitial,
  settings,
}: {
  activeTabInitial: 'purchases' | 'suppliers' | 'customers';
  settings: Record<string, string>;
}) {
  const cur = settings.currency_symbol || '৳';
  const [tab, setTab] = useState<'purchases' | 'suppliers' | 'customers'>(activeTabInitial);
  useEffect(() => {
    setTab(activeTabInitial);
  }, [activeTabInitial]);

  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [error, setError] = useState('');

  // New Purchase Modal
  const [showNewPurchase, setShowNewPurchase] = useState(false);
  const [purSupplierId, setPurSupplierId] = useState<number>(0);
  const [purItems, setPurItems] = useState<Array<{ productId: number; quantity: number; unitCost: number }>>([]);
  const [purDiscount, setPurDiscount] = useState('0');
  const [purPaid, setPurPaid] = useState('0');
  const [purMethod, setPurMethod] = useState('Bank Transfer');
  const [purNotes, setPurNotes] = useState('');

  // Purchase Detail / Return Modal
  const [purDetail, setPurDetail] = useState<{
    purchase: PurchaseRecord;
    items: Array<{ id: number; product_name: string; quantity: number; returned_qty: number; unit_cost: number; total_cost: number }>;
  } | null>(null);
  const [purRetQtys, setPurRetQtys] = useState<Record<number, number>>({});

  // Supplier Modal & Ledger
  const [editingSupplier, setEditingSupplier] = useState<Partial<Supplier> | null>(null);
  const [supplierLedger, setSupplierLedger] = useState<{ supplier: Supplier; purchases: PurchaseRecord[]; payments: Array<{ id: number; payment_ref: string; amount: number; method: string; payment_date: string }> } | null>(null);
  const [paySupTarget, setPaySupTarget] = useState<Supplier | null>(null);
  const [paySupAmt, setPaySupAmt] = useState('');

  // Customer Modal & Ledger
  const [editingCustomer, setEditingCustomer] = useState<Partial<Customer> | null>(null);
  const [customerLedger, setCustomerLedger] = useState<{ customer: Customer; sales: Array<{ id: number; invoice_no: string; sale_date: string; grand_total: number; due_amount: number }>; payments: Array<{ id: number; payment_ref: string; amount: number; method: string; payment_date: string }> } | null>(null);
  const [collectCustTarget, setCollectCustTarget] = useState<Customer | null>(null);
  const [collectCustAmt, setCollectCustAmt] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [purRes, supRes, custRes, prodRes] = await Promise.all([
        apiRequest<{ purchases: PurchaseRecord[] }>('/api/purchases'),
        apiRequest<{ suppliers: Supplier[] }>('/api/suppliers'),
        apiRequest<{ customers: Customer[] }>('/api/customers'),
        apiRequest<{ products: Product[] }>('/api/products'),
      ]);
      setPurchases(purRes.purchases);
      setSuppliers(supRes.suppliers);
      setCustomers(custRes.customers);
      setProducts(prodRes.products);
      if (supRes.suppliers.length > 0) setPurSupplierId((p) => p || supRes.suppliers[0].id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load procurement data.');
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreatePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (purItems.length === 0) {
      setError('Add at least one item to the purchase order.');
      return;
    }
    try {
      await apiRequest('/api/purchases', {
        method: 'POST',
        body: JSON.stringify({
          supplierId: purSupplierId,
          locationId: 1,
          items: purItems,
          discountAmount: Number(purDiscount || 0),
          paidAmount: Number(purPaid || 0),
          paymentMethod: purMethod,
          notes: purNotes,
        }),
      });
      setShowNewPurchase(false);
      setPurItems([]);
      setPurNotes('');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Purchase failed.');
    }
  };

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSupplier) return;
    try {
      const payload = {
        name: editingSupplier.name,
        contactPerson: editingSupplier.contact_person,
        phone: editingSupplier.phone,
        email: editingSupplier.email,
        address: editingSupplier.address,
        openingBalance: editingSupplier.opening_balance,
      };
      if (editingSupplier.id) {
        await apiRequest(`/api/suppliers/${editingSupplier.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiRequest('/api/suppliers', { method: 'POST', body: JSON.stringify(payload) });
      }
      setEditingSupplier(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save supplier.');
    }
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCustomer) return;
    try {
      const payload = {
        name: editingCustomer.name,
        phone: editingCustomer.phone,
        email: editingCustomer.email,
        address: editingCustomer.address,
        customerType: editingCustomer.customer_type || 'retail',
        openingBalance: editingCustomer.opening_balance,
        creditLimit: editingCustomer.credit_limit,
      };
      if (editingCustomer.id) {
        await apiRequest(`/api/customers/${editingCustomer.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiRequest('/api/customers', { method: 'POST', body: JSON.stringify(payload) });
      }
      setEditingCustomer(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save customer.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('purchases')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${tab === 'purchases' ? 'bg-white text-slate-900' : 'text-slate-600'}`}
          >
            Purchases ({purchases.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('suppliers')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${tab === 'suppliers' ? 'bg-white text-slate-900' : 'text-slate-600'}`}
          >
            Suppliers ({suppliers.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('customers')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${tab === 'customers' ? 'bg-white text-slate-900' : 'text-slate-600'}`}
          >
            Customers ({customers.length})
          </button>
        </div>

        {tab === 'purchases' && (
          <button
            type="button"
            onClick={() => {
              setShowNewPurchase(true);
              if (products[0]) {
                setPurItems([{ productId: products[0].id, quantity: 10, unitCost: products[0].purchase_price }]);
              }
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New Purchase
          </button>
        )}
        {tab === 'suppliers' && (
          <button
            type="button"
            onClick={() => setEditingSupplier({ name: '', contact_person: '', phone: '', email: '', address: '', opening_balance: 0 })}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Supplier
          </button>
        )}
        {tab === 'customers' && (
          <button
            type="button"
            onClick={() => setEditingCustomer({ name: '', phone: '', email: '', address: '', customer_type: 'retail', opening_balance: 0, credit_limit: 10000 })}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Customer
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="p-3 text-xs bg-red-50 border border-red-200 text-red-700 rounded-lg">
          {error}
        </div>
      )}

      {tab === 'purchases' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-3 px-4 font-semibold">Invoice</th>
                  <th className="py-3 px-4 font-semibold">Date</th>
                  <th className="py-3 px-4 font-semibold">Supplier</th>
                  <th className="py-3 px-4 font-semibold text-right">Total</th>
                  <th className="py-3 px-4 font-semibold text-right">Paid</th>
                  <th className="py-3 px-4 font-semibold text-right">Due</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {purchases.map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 px-4 font-mono-num font-semibold text-slate-900">{p.invoice_no}</td>
                    <td className="py-3 px-4 font-mono-num text-slate-600">{p.purchase_date}</td>
                    <td className="py-3 px-4 text-slate-800">{p.supplier_name}</td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold">{formatCurrency(p.grand_total, cur)}</td>
                    <td className="py-3 px-4 text-right font-mono-num text-emerald-700">{formatCurrency(p.paid_amount, cur)}</td>
                    <td className="py-3 px-4 text-right font-mono-num text-amber-700">{formatCurrency(p.due_amount, cur)}</td>
                    <td className="py-3 px-4 capitalize">{p.status} · {p.payment_status}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await apiRequest<{
                            purchase: PurchaseRecord;
                            items: Array<{ id: number; product_name: string; quantity: number; returned_qty: number; unit_cost: number; total_cost: number }>;
                          }>(`/api/purchases/${p.id}`);
                          setPurDetail(res);
                          const init: Record<number, number> = {};
                          res.items.forEach((it) => { init[it.id] = 0; });
                          setPurRetQtys(init);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-50"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Details / Return
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'suppliers' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-3 px-4 font-semibold">Code</th>
                  <th className="py-3 px-4 font-semibold">Supplier Name</th>
                  <th className="py-3 px-4 font-semibold">Contact</th>
                  <th className="py-3 px-4 font-semibold">Phone</th>
                  <th className="py-3 px-4 font-semibold text-right">Current Due</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {suppliers.map((s) => (
                  <tr key={s.id}>
                    <td className="py-3 px-4 font-mono-num">{s.supplier_code}</td>
                    <td className="py-3 px-4 font-semibold text-slate-900">{s.name}</td>
                    <td className="py-3 px-4 text-slate-600">{s.contact_person}</td>
                    <td className="py-3 px-4 font-mono-num text-slate-600">{s.phone}</td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold text-amber-700">{formatCurrency(s.current_due, cur)}</td>
                    <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await apiRequest<{ supplier: Supplier; purchases: PurchaseRecord[]; payments: Array<{ id: number; payment_ref: string; amount: number; method: string; payment_date: string }> }>(`/api/suppliers/${s.id}/ledger`);
                          setSupplierLedger(res);
                        }}
                        className="px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-50"
                      >
                        Ledger
                      </button>
                      {s.current_due > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setPaySupTarget(s);
                            setPaySupAmt(String(s.current_due));
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-700 text-white rounded"
                        >
                          <Banknote className="w-3 h-3" />
                          Pay Due
                        </button>
                      )}
                      <button type="button" onClick={() => setEditingSupplier(s)} className="px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-50">
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'customers' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-3 px-4 font-semibold">Code</th>
                  <th className="py-3 px-4 font-semibold">Customer</th>
                  <th className="py-3 px-4 font-semibold">Type</th>
                  <th className="py-3 px-4 font-semibold">Phone</th>
                  <th className="py-3 px-4 font-semibold text-right">Points</th>
                  <th className="py-3 px-4 font-semibold text-right">Current Due</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customers.map((c) => (
                  <tr key={c.id}>
                    <td className="py-3 px-4 font-mono-num">{c.customer_code}</td>
                    <td className="py-3 px-4 font-semibold text-slate-900">{c.name}</td>
                    <td className="py-3 px-4 capitalize text-slate-600">{c.customer_type}</td>
                    <td className="py-3 px-4 font-mono-num text-slate-600">{c.phone || '—'}</td>
                    <td className="py-3 px-4 text-right font-mono-num text-emerald-700">{c.reward_points}</td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold text-amber-700">{formatCurrency(c.current_due, cur)}</td>
                    <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await apiRequest<{ customer: Customer; sales: Array<{ id: number; invoice_no: string; sale_date: string; grand_total: number; due_amount: number }>; payments: Array<{ id: number; payment_ref: string; amount: number; method: string; payment_date: string }> }>(`/api/customers/${c.id}/ledger`);
                          setCustomerLedger(res);
                        }}
                        className="px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-50"
                      >
                        Ledger
                      </button>
                      {c.current_due > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setCollectCustTarget(c);
                            setCollectCustAmt(String(c.current_due));
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-700 text-white rounded"
                        >
                          <Banknote className="w-3 h-3" />
                          Collect Due
                        </button>
                      )}
                      {!c.is_walk_in && (
                        <button type="button" onClick={() => setEditingCustomer(c)} className="px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-50">
                          Edit
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* New Purchase Modal */}
      {showNewPurchase && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={handleCreatePurchase} className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-5 space-y-4 text-xs my-6">
            <h3 className="text-base font-bold text-slate-900">New Confirmed Purchase</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Supplier *</label>
                <select value={purSupplierId} onChange={(e) => setPurSupplierId(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Payment Method</label>
                <select value={purMethod} onChange={(e) => setPurMethod(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Cash">Cash</option>
                  <option value="bKash">bKash</option>
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <span className="font-semibold text-slate-800">Purchase Items</span>
                <button
                  type="button"
                  onClick={() =>
                    products[0] &&
                    setPurItems((p) => [...p, { productId: products[0].id, quantity: 5, unitCost: products[0].purchase_price }])
                  }
                  className="text-emerald-700 font-semibold hover:underline"
                >
                  + Add Line
                </button>
              </div>
              {purItems.map((it, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <select
                    value={it.productId}
                    onChange={(e) => {
                      const pid = Number(e.target.value);
                      const prod = products.find((p) => p.id === pid);
                      setPurItems((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, productId: pid, unitCost: prod ? prod.purchase_price : r.unitCost } : r)),
                      );
                    }}
                    className="col-span-6 px-2 py-1.5 border border-slate-300 rounded bg-white"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={it.quantity}
                    onChange={(e) => setPurItems((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: Number(e.target.value) } : r)))}
                    className="col-span-2 px-2 py-1.5 border border-slate-300 rounded font-mono-num"
                  />
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={it.unitCost}
                    onChange={(e) => setPurItems((prev) => prev.map((r, i) => (i === idx ? { ...r, unitCost: Number(e.target.value) } : r)))}
                    className="col-span-3 px-2 py-1.5 border border-slate-300 rounded font-mono-num"
                  />
                  <button type="button" onClick={() => setPurItems((p) => p.filter((_, i) => i !== idx))} className="col-span-1 text-red-600">×</button>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Purchase Discount ({cur})</label>
                <input type="number" min={0} value={purDiscount} onChange={(e) => setPurDiscount(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num" />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Paid Amount ({cur})</label>
                <input type="number" min={0} value={purPaid} onChange={(e) => setPurPaid(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num" />
              </div>
            </div>
            <input type="text" value={purNotes} onChange={(e) => setPurNotes(e.target.value)} placeholder="Purchase note" className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowNewPurchase(false)} className="px-4 py-2 border border-slate-300 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 font-semibold bg-emerald-700 text-white rounded-lg">Confirm Purchase & Add Stock</button>
            </div>
          </form>
        </div>
      )}

      {/* Purchase Detail & Return Modal */}
      {purDetail && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-5 space-y-4 text-xs">
            <div className="flex justify-between items-center border-b border-slate-200 pb-2">
              <h3 className="text-sm font-bold text-slate-900">Purchase {purDetail.purchase.invoice_no} · {purDetail.purchase.supplier_name}</h3>
              <button type="button" onClick={() => setPurDetail(null)} className="text-slate-500">Close</button>
            </div>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {purDetail.items.map((it) => {
                const maxRet = it.quantity - it.returned_qty;
                return (
                  <div key={it.id} className="flex items-center justify-between p-2.5 border border-slate-200 rounded-lg">
                    <div>
                      <div className="font-semibold text-slate-900">{it.product_name}</div>
                      <div className="text-slate-500 font-mono-num">Qty {it.quantity} · Returned {it.returned_qty} · Cost {formatCurrency(it.unit_cost, cur)}</div>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={maxRet}
                      disabled={maxRet <= 0}
                      value={purRetQtys[it.id] || 0}
                      onChange={(e) => setPurRetQtys((p) => ({ ...p, [it.id]: Math.min(maxRet, Math.max(0, Number(e.target.value))) }))}
                      className="w-20 px-2 py-1 border border-slate-300 rounded font-mono-num text-right"
                    />
                  </div>
                );
              })}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={async () => {
                  const items = Object.entries(purRetQtys)
                    .filter(([, q]) => q > 0)
                    .map(([purchaseItemId, returnQty]) => ({ purchaseItemId: Number(purchaseItemId), returnQty }));
                  if (items.length === 0) return;
                  await apiRequest(`/api/purchases/${purDetail.purchase.id}/return`, {
                    method: 'POST',
                    body: JSON.stringify({ items }),
                  });
                  setPurDetail(null);
                  await loadAll();
                }}
                className="inline-flex items-center gap-1 px-4 py-2 font-semibold bg-amber-600 text-white rounded-lg"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Return Selected Items
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Supplier Edit, Ledger & Pay Due Modals */}
      {editingSupplier && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={handleSaveSupplier} className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-3 text-xs">
            <h3 className="text-base font-bold text-slate-900">{editingSupplier.id ? 'Edit Supplier' : 'Add Supplier'}</h3>
            <input required placeholder="Supplier Name *" value={editingSupplier.name || ''} onChange={(e) => setEditingSupplier({ ...editingSupplier, name: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            <input placeholder="Contact Person" value={editingSupplier.contact_person || ''} onChange={(e) => setEditingSupplier({ ...editingSupplier, contact_person: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            <input placeholder="Phone" value={editingSupplier.phone || ''} onChange={(e) => setEditingSupplier({ ...editingSupplier, phone: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            <input placeholder="Email" value={editingSupplier.email || ''} onChange={(e) => setEditingSupplier({ ...editingSupplier, email: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            <input placeholder="Address" value={editingSupplier.address || ''} onChange={(e) => setEditingSupplier({ ...editingSupplier, address: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            {!editingSupplier.id && (
              <input type="number" placeholder="Opening Balance" value={editingSupplier.opening_balance ?? 0} onChange={(e) => setEditingSupplier({ ...editingSupplier, opening_balance: Number(e.target.value) })} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num" />
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingSupplier(null)} className="px-4 py-2 border border-slate-300 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 font-semibold bg-emerald-700 text-white rounded-lg">Save Supplier</button>
            </div>
          </form>
        </div>
      )}

      {supplierLedger && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center border-b border-slate-200 pb-2">
              <h3 className="text-sm font-bold text-slate-900">Supplier Ledger · {supplierLedger.supplier.name}</h3>
              <button type="button" onClick={() => setSupplierLedger(null)} className="text-slate-500">Close</button>
            </div>
            <div>Current Due: <strong className="font-mono-num text-amber-700">{formatCurrency(supplierLedger.supplier.current_due, cur)}</strong></div>
            <div className="max-h-60 overflow-y-auto space-y-1.5">
              {supplierLedger.purchases.map((p) => (
                <div key={p.id} className="flex justify-between p-2 bg-slate-50 rounded">
                  <span className="font-mono-num">{p.invoice_no} ({p.purchase_date})</span>
                  <span className="font-mono-num">{formatCurrency(p.grand_total, cur)} · Due {formatCurrency(p.due_amount, cur)}</span>
                </div>
              ))}
              {supplierLedger.payments.map((pay) => (
                <div key={pay.id} className="flex justify-between p-2 bg-emerald-50 rounded">
                  <span className="font-mono-num">{pay.payment_ref} ({pay.method})</span>
                  <span className="font-mono-num text-emerald-700">Paid {formatCurrency(pay.amount, cur)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {paySupTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiRequest(`/api/suppliers/${paySupTarget.id}/pay`, {
                method: 'POST',
                body: JSON.stringify({ amount: Number(paySupAmt), method: 'Bank Transfer' }),
              });
              setPaySupTarget(null);
              await loadAll();
            }}
            className="bg-white border border-slate-200 rounded-xl max-w-sm w-full p-5 space-y-3 text-xs"
          >
            <h3 className="text-sm font-bold text-slate-900">Pay Supplier Due · {paySupTarget.name}</h3>
            <input type="number" step="0.01" max={paySupTarget.current_due} min={1} required value={paySupAmt} onChange={(e) => setPaySupAmt(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPaySupTarget(null)} className="px-4 py-2 border border-slate-300 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 font-semibold bg-emerald-700 text-white rounded-lg">Record Payment</button>
            </div>
          </form>
        </div>
      )}

      {/* Customer Edit, Ledger & Collect Due Modals */}
      {editingCustomer && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={handleSaveCustomer} className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-3 text-xs">
            <h3 className="text-base font-bold text-slate-900">{editingCustomer.id ? 'Edit Customer' : 'Add Customer'}</h3>
            <input required placeholder="Customer Name *" value={editingCustomer.name || ''} onChange={(e) => setEditingCustomer({ ...editingCustomer, name: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            <input placeholder="Phone" value={editingCustomer.phone || ''} onChange={(e) => setEditingCustomer({ ...editingCustomer, phone: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            <input placeholder="Email" value={editingCustomer.email || ''} onChange={(e) => setEditingCustomer({ ...editingCustomer, email: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            <input placeholder="Address" value={editingCustomer.address || ''} onChange={(e) => setEditingCustomer({ ...editingCustomer, address: e.target.value })} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            <div className="grid grid-cols-2 gap-3">
              <select value={editingCustomer.customer_type || 'retail'} onChange={(e) => setEditingCustomer({ ...editingCustomer, customer_type: e.target.value as Customer['customer_type'] })} className="px-3 py-2 border border-slate-300 rounded-lg bg-white">
                <option value="retail">Retail</option>
                <option value="wholesale">Wholesale</option>
                <option value="corporate">Corporate</option>
                <option value="vip">VIP</option>
              </select>
              <input type="number" placeholder="Credit Limit" value={editingCustomer.credit_limit ?? 0} onChange={(e) => setEditingCustomer({ ...editingCustomer, credit_limit: Number(e.target.value) })} className="px-3 py-2 border border-slate-300 rounded-lg font-mono-num" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingCustomer(null)} className="px-4 py-2 border border-slate-300 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 font-semibold bg-emerald-700 text-white rounded-lg">Save Customer</button>
            </div>
          </form>
        </div>
      )}

      {customerLedger && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-5 space-y-3 text-xs">
            <div className="flex justify-between items-center border-b border-slate-200 pb-2">
              <h3 className="text-sm font-bold text-slate-900">Customer Ledger · {customerLedger.customer.name}</h3>
              <button type="button" onClick={() => setCustomerLedger(null)} className="text-slate-500">Close</button>
            </div>
            <div className="flex justify-between">
              <span>Due: <strong className="font-mono-num text-amber-700">{formatCurrency(customerLedger.customer.current_due, cur)}</strong></span>
              <span>Reward Points: <strong className="font-mono-num text-emerald-700">{customerLedger.customer.reward_points}</strong></span>
            </div>
            <div className="max-h-60 overflow-y-auto space-y-1.5">
              {customerLedger.sales.map((s) => (
                <div key={s.id} className="flex justify-between p-2 bg-slate-50 rounded">
                  <span className="font-mono-num">{s.invoice_no} ({s.sale_date})</span>
                  <span className="font-mono-num">{formatCurrency(s.grand_total, cur)} · Due {formatCurrency(s.due_amount, cur)}</span>
                </div>
              ))}
              {customerLedger.payments.map((pay) => (
                <div key={pay.id} className="flex justify-between p-2 bg-emerald-50 rounded">
                  <span className="font-mono-num">{pay.payment_ref} ({pay.method})</span>
                  <span className="font-mono-num text-emerald-700">Paid {formatCurrency(pay.amount, cur)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {collectCustTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiRequest(`/api/customers/${collectCustTarget.id}/collect-due`, {
                method: 'POST',
                body: JSON.stringify({ amount: Number(collectCustAmt), method: 'Cash' }),
              });
              setCollectCustTarget(null);
              await loadAll();
            }}
            className="bg-white border border-slate-200 rounded-xl max-w-sm w-full p-5 space-y-3 text-xs"
          >
            <h3 className="text-sm font-bold text-slate-900">Collect Customer Due · {collectCustTarget.name}</h3>
            <input type="number" step="0.01" max={collectCustTarget.current_due} min={1} required value={collectCustAmt} onChange={(e) => setCollectCustAmt(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCollectCustTarget(null)} className="px-4 py-2 border border-slate-300 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 font-semibold bg-emerald-700 text-white rounded-lg">Collect Payment</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
