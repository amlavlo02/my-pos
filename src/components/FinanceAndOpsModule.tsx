import { useCallback, useEffect, useState } from 'react';
import { Check, Info, Plus, Trash2, X } from 'lucide-react';
import type { LocationRecord, PaymentMethod, Product } from '../types';
import { apiRequest } from '../utils/apiClient';
import { formatCurrency } from '../utils/posCalculations';

interface TxRow {
  id: number;
  tx_ref: string;
  tx_type: string;
  workflow_code: string;
  category: string;
  amount: number;
  payment_method: string;
  reference_no: string;
  party_name: string;
  from_location_name: string | null;
  to_location_name: string | null;
  status: string;
  description: string;
  tx_date: string;
  items: Array<{ id: number; product_name: string; quantity: number; unit_price: number }>;
}

interface ExpenseRow {
  id: number;
  expense_ref: string;
  category: string;
  amount: number;
  expense_date: string;
  payment_method: string;
  description: string;
}

interface DamageRow {
  id: number;
  damage_ref: string;
  product_name: string;
  location_name: string;
  quantity: number;
  damage_amount: number;
  reason: string;
  damage_date: string;
  staff_name: string | null;
  status: string;
}

interface PaymentRow {
  id: number;
  payment_ref: string;
  direction: string;
  party_type: string;
  method: string;
  amount: number;
  reference_no: string;
  payment_date: string;
  notes: string;
}

export function FinanceAndOpsModule({
  activeTabInitial,
  settings,
}: {
  activeTabInitial: 'transactions' | 'payments' | 'expenses' | 'damages';
  settings: Record<string, string>;
}) {
  const cur = settings.currency_symbol || '৳';
  const [tab, setTab] = useState<'transactions' | 'payments' | 'expenses' | 'damages'>(activeTabInitial);
  useEffect(() => {
    setTab(activeTabInitial);
  }, [activeTabInitial]);

  const [transactions, setTransactions] = useState<TxRow[]>([]);
  const [payments, setPayments] = useState<PaymentRow[]>([]);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [damages, setDamages] = useState<DamageRow[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [locations, setLocations] = useState<LocationRecord[]>([]);
  const [staff, setStaff] = useState<Array<{ id: number; name: string }>>([]);
  const [error, setError] = useState('');

  // Modals
  const [showTxModal, setShowTxModal] = useState(false);
  const [txType, setTxType] = useState('CASH_IN');
  const [txAmount, setTxAmount] = useState('0');
  const [txMethod, setTxMethod] = useState('Cash');
  const [txParty, setTxParty] = useState('');
  const [txDesc, setTxDesc] = useState('');
  const [txFromLoc, setTxFromLoc] = useState<number>(2);
  const [txToLoc, setTxToLoc] = useState<number>(1);
  const [txItems, setTxItems] = useState<Array<{ productId: number; quantity: number; unitPrice: number }>>([]);

  const [showExpModal, setShowExpModal] = useState(false);
  const [expCategory, setExpCategory] = useState('Utilities & Electricity');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(new Date().toISOString().slice(0, 10));
  const [expMethod, setExpMethod] = useState('Cash');
  const [expDesc, setExpDesc] = useState('');

  const [showDmgModal, setShowDmgModal] = useState(false);
  const [dmgProdId, setDmgProdId] = useState<number>(0);
  const [dmgQty, setDmgQty] = useState('1');
  const [dmgReason, setDmgReason] = useState('');
  const [dmgStaffId, setDmgStaffId] = useState<string>('');

  const [newPmName, setNewPmName] = useState('');
  const [newPmType, setNewPmType] = useState<'cash' | 'card' | 'bank' | 'mfs'>('mfs');
  const [newPmAcc, setNewPmAcc] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [txRes, payRes, pmRes, expRes, dmgRes, prodRes, locRes, stfRes] = await Promise.all([
        apiRequest<{ transactions: TxRow[] }>('/api/transactions'),
        apiRequest<{ payments: PaymentRow[] }>('/api/payments'),
        apiRequest<{ methods: PaymentMethod[] }>('/api/payment-methods'),
        apiRequest<{ expenses: ExpenseRow[] }>('/api/expenses'),
        apiRequest<{ damages: DamageRow[] }>('/api/damages'),
        apiRequest<{ products: Product[] }>('/api/products'),
        apiRequest<{ locations: LocationRecord[] }>('/api/locations'),
        apiRequest<{ staff: Array<{ id: number; name: string }> }>('/api/staff'),
      ]);
      setTransactions(txRes.transactions);
      setPayments(payRes.payments);
      setPaymentMethods(pmRes.methods);
      setExpenses(expRes.expenses);
      setDamages(dmgRes.damages);
      setProducts(prodRes.products);
      setLocations(locRes.locations);
      setStaff(stfRes.staff);
      if (prodRes.products[0]) {
        setDmgProdId((p) => p || prodRes.products[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load operations data.');
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateTx = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/transactions', {
        method: 'POST',
        body: JSON.stringify({
          txType,
          amount: Number(txAmount || 0),
          paymentMethod: txMethod,
          partyName: txParty,
          locationFromId: txType === 'DO_DI' || txType === 'TO_TI' ? txFromLoc : null,
          locationToId: txType === 'DO_DI' || txType === 'TO_TI' ? txToLoc : null,
          description: txDesc,
          items: txType === 'DO_DI' || txType === 'TO_TI' ? txItems : [],
        }),
      });
      setShowTxModal(false);
      setTxParty('');
      setTxDesc('');
      setTxItems([]);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transaction creation failed.');
    }
  };

  const handleTransitionTx = async (id: number, nextStage: string) => {
    setError('');
    try {
      await apiRequest(`/api/transactions/${id}/workflow`, {
        method: 'POST',
        body: JSON.stringify({ nextStage }),
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Workflow step failed.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button type="button" onClick={() => setTab('transactions')} className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${tab === 'transactions' ? 'bg-white text-slate-900' : 'text-slate-600'}`}>
            Transactions & DO-DI / TO-TI
          </button>
          <button type="button" onClick={() => setTab('payments')} className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${tab === 'payments' ? 'bg-white text-slate-900' : 'text-slate-600'}`}>
            Payments & Methods
          </button>
          <button type="button" onClick={() => setTab('expenses')} className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${tab === 'expenses' ? 'bg-white text-slate-900' : 'text-slate-600'}`}>
            Expenses ({expenses.length})
          </button>
          <button type="button" onClick={() => setTab('damages')} className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${tab === 'damages' ? 'bg-white text-slate-900' : 'text-slate-600'}`}>
            Damages ({damages.length})
          </button>
        </div>

        {tab === 'transactions' && (
          <button
            type="button"
            onClick={() => {
              setShowTxModal(true);
              if (products[0]) setTxItems([{ productId: products[0].id, quantity: 5, unitPrice: products[0].purchase_price }]);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New Transaction / DO-DI / TO-TI
          </button>
        )}
        {tab === 'expenses' && (
          <button type="button" onClick={() => setShowExpModal(true)} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg">
            <Plus className="w-3.5 h-3.5" />
            Add Expense
          </button>
        )}
        {tab === 'damages' && (
          <button type="button" onClick={() => setShowDmgModal(true)} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg">
            <Plus className="w-3.5 h-3.5" />
            Record Damage
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="p-3 text-xs bg-red-50 border border-red-200 text-red-700 rounded-lg">{error}</div>
      )}

      {tab === 'transactions' && (
        <div className="space-y-3">
          <div className="bg-slate-100 border border-slate-200 rounded-xl p-3.5 text-xs text-slate-700 flex items-start gap-2.5">
            <Info className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
            <div>
              <strong>DO-DI & TO-TI Workflow Note:</strong> Based on publicly documented PRAN-RFL Alpha POS distribution operations,{' '}
              <strong>DO-DI</strong> tracks <em>Delivery Order → Delivery Invoice</em> fulfillment from central depot to showroom, while{' '}
              <strong>TO-TI</strong> tracks <em>Transfer Order → Transfer Invoice</em> movement between branches. Custom corporate approval rules beyond these standard state transitions require organization confirmation in Settings.
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-3 px-4 font-semibold">Ref</th>
                    <th className="py-3 px-4 font-semibold">Date</th>
                    <th className="py-3 px-4 font-semibold">Type</th>
                    <th className="py-3 px-4 font-semibold">Party / Route</th>
                    <th className="py-3 px-4 font-semibold">Method</th>
                    <th className="py-3 px-4 font-semibold text-right">Amount</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                    <th className="py-3 px-4 font-semibold text-right">Workflow Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {transactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-2.5 px-4 font-mono-num font-semibold text-slate-900">{tx.tx_ref}</td>
                      <td className="py-2.5 px-4 font-mono-num text-slate-600">{tx.tx_date}</td>
                      <td className="py-2.5 px-4 font-mono-num text-slate-800">{tx.tx_type}</td>
                      <td className="py-2.5 px-4 text-slate-700">
                        {tx.party_name || `${tx.from_location_name || ''} -> ${tx.to_location_name || ''}`}
                        {tx.items?.length > 0 && (
                          <div className="text-[11px] text-slate-500">
                            {tx.items.map((i) => `${i.product_name} (×${i.quantity})`).join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600">{tx.payment_method}</td>
                      <td className="py-2.5 px-4 text-right font-mono-num font-semibold">{formatCurrency(tx.amount, cur)}</td>
                      <td className="py-2.5 px-4 font-mono-num text-slate-700">{tx.workflow_code || tx.status}</td>
                      <td className="py-2.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                        {tx.tx_type === 'DO_DI' && tx.workflow_code === 'DO_ISSUED' && (
                          <button type="button" onClick={() => void handleTransitionTx(tx.id, 'DI_DISPATCHED')} className="px-2.5 py-1 bg-amber-600 text-white rounded text-xs">
                            Dispatch DI
                          </button>
                        )}
                        {tx.tx_type === 'DO_DI' && tx.workflow_code === 'DI_DISPATCHED' && (
                          <button type="button" onClick={() => void handleTransitionTx(tx.id, 'DI_RECEIVED')} className="px-2.5 py-1 bg-emerald-700 text-white rounded text-xs">
                            Receive DI
                          </button>
                        )}
                        {tx.tx_type === 'TO_TI' && tx.workflow_code === 'TO_REQUESTED' && (
                          <button type="button" onClick={() => void handleTransitionTx(tx.id, 'TO_APPROVED')} className="px-2.5 py-1 bg-slate-900 text-white rounded text-xs">
                            Approve TO
                          </button>
                        )}
                        {tx.tx_type === 'TO_TI' && tx.workflow_code === 'TO_APPROVED' && (
                          <button type="button" onClick={() => void handleTransitionTx(tx.id, 'TI_IN_TRANSIT')} className="px-2.5 py-1 bg-amber-600 text-white rounded text-xs">
                            Dispatch TI
                          </button>
                        )}
                        {tx.tx_type === 'TO_TI' && tx.workflow_code === 'TI_IN_TRANSIT' && (
                          <button type="button" onClick={() => void handleTransitionTx(tx.id, 'TI_RECEIVED')} className="px-2.5 py-1 bg-emerald-700 text-white rounded text-xs">
                            Receive TI
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'payments' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 font-semibold text-sm text-slate-900">Payment History</div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-4 font-semibold">Ref</th>
                    <th className="py-2.5 px-4 font-semibold">Date</th>
                    <th className="py-2.5 px-4 font-semibold">Direction / Party</th>
                    <th className="py-2.5 px-4 font-semibold">Method</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 px-4 font-mono-num font-semibold">{p.payment_ref}</td>
                      <td className="py-2.5 px-4 font-mono-num text-slate-600">{p.payment_date}</td>
                      <td className="py-2.5 px-4 capitalize text-slate-700">{p.direction === 'in' ? 'Received' : 'Paid'} · {p.party_type}</td>
                      <td className="py-2.5 px-4 text-slate-700">{p.method}</td>
                      <td className={`py-2.5 px-4 text-right font-mono-num font-semibold ${p.direction === 'in' ? 'text-emerald-700' : 'text-red-700'}`}>
                        {p.direction === 'in' ? '+' : '-'}{formatCurrency(p.amount, cur)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-4 space-y-4 text-xs">
            <h3 className="text-sm font-semibold text-slate-900">Payment Methods Configuration</h3>
            <div className="space-y-2">
              {paymentMethods.map((m) => (
                <div key={m.id} className="flex items-center justify-between p-2.5 border border-slate-200 rounded-lg">
                  <div>
                    <div className="font-semibold text-slate-900">{m.name}</div>
                    <div className="text-slate-500">{m.type.toUpperCase()} · {m.account_label || 'Active'}</div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/payment-methods/${m.id}`, {
                        method: 'PUT',
                        body: JSON.stringify({ isActive: m.is_active ? false : true }),
                      });
                      await loadAll();
                    }}
                    className={`px-2.5 py-1 rounded border ${m.is_active ? 'border-emerald-300 text-emerald-800' : 'border-slate-300 text-slate-500'}`}
                  >
                    {m.is_active ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
              ))}
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiRequest('/api/payment-methods', {
                  method: 'POST',
                  body: JSON.stringify({ name: newPmName, type: newPmType, accountLabel: newPmAcc }),
                });
                setNewPmName('');
                setNewPmAcc('');
                await loadAll();
              }}
              className="pt-3 border-t border-slate-200 space-y-2"
            >
              <div className="font-semibold text-slate-800">Add Payment Method</div>
              <input required placeholder="Method Name (e.g. Rocket)" value={newPmName} onChange={(e) => setNewPmName(e.target.value)} className="w-full px-3 py-1.5 border border-slate-300 rounded-lg" />
              <div className="grid grid-cols-2 gap-2">
                <select value={newPmType} onChange={(e) => setNewPmType(e.target.value as 'cash' | 'card' | 'bank' | 'mfs')} className="px-2 py-1.5 border border-slate-300 rounded-lg bg-white">
                  <option value="mfs">MFS</option>
                  <option value="bank">Bank</option>
                  <option value="card">Card</option>
                  <option value="cash">Cash</option>
                </select>
                <input placeholder="Account Label" value={newPmAcc} onChange={(e) => setNewPmAcc(e.target.value)} className="px-2 py-1.5 border border-slate-300 rounded-lg" />
              </div>
              <button type="submit" className="w-full py-2 font-semibold bg-slate-900 text-white rounded-lg">Add Method</button>
            </form>
          </div>
        </div>
      )}

      {tab === 'expenses' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-3 px-4 font-semibold">Ref</th>
                  <th className="py-3 px-4 font-semibold">Date</th>
                  <th className="py-3 px-4 font-semibold">Category</th>
                  <th className="py-3 px-4 font-semibold">Method</th>
                  <th className="py-3 px-4 font-semibold">Description</th>
                  <th className="py-3 px-4 font-semibold text-right">Amount</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expenses.map((ex) => (
                  <tr key={ex.id}>
                    <td className="py-2.5 px-4 font-mono-num font-semibold">{ex.expense_ref}</td>
                    <td className="py-2.5 px-4 font-mono-num text-slate-600">{ex.expense_date}</td>
                    <td className="py-2.5 px-4 text-slate-900 font-medium">{ex.category}</td>
                    <td className="py-2.5 px-4 text-slate-600">{ex.payment_method}</td>
                    <td className="py-2.5 px-4 text-slate-600">{ex.description}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num font-semibold text-red-700">{formatCurrency(ex.amount, cur)}</td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/expenses/${ex.id}`, { method: 'DELETE' });
                          await loadAll();
                        }}
                        aria-label={`Delete expense ${ex.expense_ref}`}
                        className="p-1 text-red-600 hover:bg-red-50 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'damages' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-3 px-4 font-semibold">Ref</th>
                  <th className="py-3 px-4 font-semibold">Date</th>
                  <th className="py-3 px-4 font-semibold">Product</th>
                  <th className="py-3 px-4 font-semibold text-right">Qty</th>
                  <th className="py-3 px-4 font-semibold text-right">Loss Value</th>
                  <th className="py-3 px-4 font-semibold">Reason / Staff</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {damages.map((d) => (
                  <tr key={d.id}>
                    <td className="py-2.5 px-4 font-mono-num font-semibold">{d.damage_ref}</td>
                    <td className="py-2.5 px-4 font-mono-num text-slate-600">{d.damage_date}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{d.product_name}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num">{d.quantity}</td>
                    <td className="py-2.5 px-4 text-right font-mono-num text-red-700">{formatCurrency(d.damage_amount, cur)}</td>
                    <td className="py-2.5 px-4 text-slate-600">{d.reason}{d.staff_name ? ` (${d.staff_name})` : ''}</td>
                    <td className="py-2.5 px-4 capitalize font-medium">{d.status}</td>
                    <td className="py-2.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                      {d.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiRequest(`/api/damages/${d.id}/approve`, { method: 'POST' });
                                await loadAll();
                              } catch (err) {
                                setError(err instanceof Error ? err.message : 'Approval failed.');
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-700 text-white rounded text-xs"
                          >
                            <Check className="w-3 h-3" />
                            Approve & Deduct
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await apiRequest(`/api/damages/${d.id}/reject`, { method: 'POST' });
                              await loadAll();
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 border border-red-200 text-red-700 rounded text-xs"
                          >
                            <X className="w-3 h-3" />
                            Reject
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* New Transaction Modal */}
      {showTxModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={handleCreateTx} className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-5 space-y-3 text-xs">
            <h3 className="text-base font-bold text-slate-900">Record Transaction / DO-DI / TO-TI</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Transaction Type</label>
                <select value={txType} onChange={(e) => setTxType(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                  <option value="CASH_IN">Cash In</option>
                  <option value="CASH_OUT">Cash Out</option>
                  <option value="DEPOSIT">Bank Deposit</option>
                  <option value="WITHDRAWAL">Bank Withdrawal</option>
                  <option value="PAYMENT_RECEIVED">Payment Received</option>
                  <option value="PAYMENT_SENT">Payment Sent</option>
                  <option value="DO_DI">DO-DI (Delivery Order / Invoice)</option>
                  <option value="TO_TI">TO-TI (Transfer Order / Invoice)</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Payment Method</label>
                <select value={txMethod} onChange={(e) => setTxMethod(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                  <option value="Cash">Cash</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="bKash">bKash</option>
                  <option value="Internal Transfer">Internal Transfer</option>
                </select>
              </div>
            </div>

            {(txType === 'DO_DI' || txType === 'TO_TI') && (
              <div className="space-y-2 border-t border-b border-slate-200 py-2">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Source Location</label>
                    <select value={txFromLoc} onChange={(e) => setTxFromLoc(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                      {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-slate-700 mb-1">Destination Location</label>
                    <select value={txToLoc} onChange={(e) => setTxToLoc(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                      {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                    </select>
                  </div>
                </div>
                {txItems.map((it, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2">
                    <select
                      value={it.productId}
                      onChange={(e) => {
                        const pid = Number(e.target.value);
                        const prod = products.find((p) => p.id === pid);
                        setTxItems((prev) => prev.map((r, i) => (i === idx ? { ...r, productId: pid, unitPrice: prod?.purchase_price || 0 } : r)));
                      }}
                      className="col-span-7 px-2 py-1.5 border border-slate-300 rounded bg-white"
                    >
                      {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                    <input
                      type="number"
                      min={1}
                      value={it.quantity}
                      onChange={(e) => setTxItems((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: Number(e.target.value) } : r)))}
                      className="col-span-5 px-2 py-1.5 border border-slate-300 rounded font-mono-num"
                    />
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Amount ({cur})</label>
                <input type="number" min={0} step="0.01" value={txAmount} onChange={(e) => setTxAmount(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num" />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Party / Counterparty</label>
                <input type="text" value={txParty} onChange={(e) => setTxParty(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
              </div>
            </div>
            <input type="text" placeholder="Description" value={txDesc} onChange={(e) => setTxDesc(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowTxModal(false)} className="px-4 py-2 border border-slate-300 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 font-semibold bg-emerald-700 text-white rounded-lg">Save Transaction</button>
            </div>
          </form>
        </div>
      )}

      {/* Expense Modal */}
      {showExpModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiRequest('/api/expenses', {
                method: 'POST',
                body: JSON.stringify({ category: expCategory, amount: Number(expAmount), expenseDate: expDate, paymentMethod: expMethod, description: expDesc }),
              });
              setShowExpModal(false);
              setExpAmount('');
              setExpDesc('');
              await loadAll();
            }}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-3 text-xs"
          >
            <h3 className="text-base font-bold text-slate-900">Record Operating Expense</h3>
            <input required placeholder="Category" value={expCategory} onChange={(e) => setExpCategory(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            <div className="grid grid-cols-2 gap-3">
              <input type="number" required min={1} step="0.01" placeholder="Amount" value={expAmount} onChange={(e) => setExpAmount(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg font-mono-num" />
              <input type="date" required value={expDate} onChange={(e) => setExpDate(e.target.value)} className="px-3 py-2 border border-slate-300 rounded-lg" />
            </div>
            <select value={expMethod} onChange={(e) => setExpMethod(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
              <option value="Cash">Cash</option>
              <option value="Bank Transfer">Bank Transfer</option>
              <option value="bKash">bKash</option>
            </select>
            <input placeholder="Description" value={expDesc} onChange={(e) => setExpDesc(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowExpModal(false)} className="px-4 py-2 border border-slate-300 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 font-semibold bg-emerald-700 text-white rounded-lg">Save Expense</button>
            </div>
          </form>
        </div>
      )}

      {/* Damage Modal */}
      {showDmgModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiRequest('/api/damages', {
                method: 'POST',
                body: JSON.stringify({ productId: dmgProdId, quantity: Number(dmgQty), reason: dmgReason, staffId: dmgStaffId || null }),
              });
              setShowDmgModal(false);
              setDmgReason('');
              await loadAll();
            }}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-3 text-xs"
          >
            <h3 className="text-base font-bold text-slate-900">Record Damaged Product</h3>
            <select value={dmgProdId} onChange={(e) => setDmgProdId(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
              {products.map((p) => <option key={p.id} value={p.id}>{p.name} (Stock: {p.current_stock})</option>)}
            </select>
            <input type="number" min={1} required value={dmgQty} onChange={(e) => setDmgQty(e.target.value)} placeholder="Damaged Qty" className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num" />
            <input required value={dmgReason} onChange={(e) => setDmgReason(e.target.value)} placeholder="Damage reason" className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            <select value={dmgStaffId} onChange={(e) => setDmgStaffId(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
              <option value="">Reported by Staff (Optional)</option>
              {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowDmgModal(false)} className="px-4 py-2 border border-slate-300 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 font-semibold bg-emerald-700 text-white rounded-lg">Submit Damage Entry</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
