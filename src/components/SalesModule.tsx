import { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, Plus, RotateCcw, Search, XCircle } from 'lucide-react';
import type { ModuleKey, SaleItemRecord, SaleRecord } from '../types';
import { apiRequest } from '../utils/apiClient';
import { formatCurrency, formatDateValue } from '../utils/posCalculations';
import { InvoiceModal } from './InvoiceModal';

export function SalesModule({
  settings,
  onNavigate,
}: {
  settings: Record<string, string>;
  onNavigate: (mod: ModuleKey) => void;
}) {
  const cur = settings.currency_symbol || '৳';
  const dateFmt = settings.date_format || 'DD/MM/YYYY';

  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  const [error, setError] = useState('');

  const [selectedInvoice, setSelectedInvoice] = useState<{
    sale: SaleRecord;
    items: SaleItemRecord[];
    payments: Array<{ id: number; payment_ref: string; method: string; amount: number; reference_no: string }>;
  } | null>(null);

  const [returnTarget, setReturnTarget] = useState<{
    sale: SaleRecord;
    items: SaleItemRecord[];
  } | null>(null);
  const [returnQtys, setReturnQtys] = useState<Record<number, number>>({});
  const [refundMethod, setRefundMethod] = useState('Cash');
  const [returnNote, setReturnNote] = useState('');

  const loadSales = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ sales: SaleRecord[] }>('/api/sales');
      setSales(res.sales);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load sales.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSales();
  }, [loadSales]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sales.filter((s) => {
      if (statusFilter !== 'all' && s.payment_status !== statusFilter && s.status !== statusFilter) return false;
      if (dateFilter && s.sale_date !== dateFilter) return false;
      if (!q) return true;
      return (
        s.invoice_no.toLowerCase().includes(q) ||
        s.customer_name.toLowerCase().includes(q) ||
        s.cashier_name.toLowerCase().includes(q)
      );
    });
  }, [sales, search, statusFilter, dateFilter]);

  const openInvoice = async (id: number) => {
    try {
      const res = await apiRequest<{
        sale: SaleRecord;
        items: SaleItemRecord[];
        payments: Array<{ id: number; payment_ref: string; method: string; amount: number; reference_no: string }>;
      }>(`/api/sales/${id}`);
      setSelectedInvoice(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load invoice details.');
    }
  };

  const openReturnModal = async (id: number) => {
    try {
      const res = await apiRequest<{ sale: SaleRecord; items: SaleItemRecord[] }>(`/api/sales/${id}`);
      setReturnTarget(res);
      const init: Record<number, number> = {};
      for (const it of res.items) init[it.id] = 0;
      setReturnQtys(init);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load sale items.');
    }
  };

  const submitReturn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returnTarget) return;
    const payloadItems = Object.entries(returnQtys)
      .filter(([, qty]) => qty > 0)
      .map(([saleItemId, returnQty]) => ({ saleItemId: Number(saleItemId), returnQty }));

    if (payloadItems.length === 0) {
      setError('Enter a return quantity for at least one item.');
      return;
    }

    try {
      await apiRequest(`/api/sales/${returnTarget.sale.id}/return`, {
        method: 'POST',
        body: JSON.stringify({ items: payloadItems, refundMethod, notes: returnNote }),
      });
      setReturnTarget(null);
      setReturnNote('');
      await loadSales();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sales return failed.');
    }
  };

  const cancelSale = async (sale: SaleRecord) => {
    try {
      await apiRequest(`/api/sales/${sale.id}/cancel`, { method: 'POST' });
      await loadSales();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancellation failed.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Sales History & Invoices</h2>
          <p className="text-xs text-slate-500">Manage completed invoices, returns, refunds, and cancellations</p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('pos')}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          New Sale (POS)
        </button>
      </div>

      {error && (
        <div role="alert" className="p-3 text-xs bg-red-50 border border-red-200 text-red-700 rounded-lg">
          {error}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by invoice #, customer, or cashier..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <select
          aria-label="Filter by payment status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
        >
          <option value="all">All Statuses</option>
          <option value="paid">Paid</option>
          <option value="partial">Partial</option>
          <option value="due">Due</option>
          <option value="returned">Returned</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <input
          type="date"
          aria-label="Filter by date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
        />
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-3 px-4 font-semibold">Invoice No</th>
                <th className="py-3 px-4 font-semibold">Date</th>
                <th className="py-3 px-4 font-semibold">Customer</th>
                <th className="py-3 px-4 font-semibold">Cashier</th>
                <th className="py-3 px-4 font-semibold text-right">Total</th>
                <th className="py-3 px-4 font-semibold text-right">Paid</th>
                <th className="py-3 px-4 font-semibold text-right">Due</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">Loading sales records...</td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">No sales found.</td>
                </tr>
              ) : (
                filtered.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono-num font-semibold text-slate-900">{s.invoice_no}</td>
                    <td className="py-3 px-4 font-mono-num text-slate-600">{formatDateValue(s.sale_date, dateFmt)}</td>
                    <td className="py-3 px-4 text-slate-800">{s.customer_name}</td>
                    <td className="py-3 px-4 text-slate-600">{s.cashier_name}</td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold">{formatCurrency(s.grand_total, cur)}</td>
                    <td className="py-3 px-4 text-right font-mono-num text-emerald-700">{formatCurrency(s.paid_amount, cur)}</td>
                    <td className="py-3 px-4 text-right font-mono-num text-amber-700">{formatCurrency(s.due_amount, cur)}</td>
                    <td className="py-3 px-4">
                      <span className="font-medium capitalize text-slate-700">
                        {s.status} · {s.payment_status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void openInvoice(s.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-slate-300 rounded hover:bg-slate-100"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Invoice
                      </button>
                      {s.status !== 'cancelled' && s.status !== 'returned' && (
                        <>
                          <button
                            type="button"
                            onClick={() => void openReturnModal(s.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-amber-300 text-amber-800 rounded hover:bg-amber-50"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Return
                          </button>
                          <button
                            type="button"
                            onClick={() => void cancelSale(s)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs border border-red-200 text-red-700 rounded hover:bg-red-50"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Cancel
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedInvoice && (
        <InvoiceModal
          sale={selectedInvoice.sale}
          items={selectedInvoice.items}
          payments={selectedInvoice.payments}
          settings={settings}
          onClose={() => setSelectedInvoice(null)}
        />
      )}

      {returnTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={submitReturn} className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-5 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">
              Sales Return & Refund · {returnTarget.sale.invoice_no}
            </h3>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {returnTarget.items.map((it) => {
                const maxRet = it.quantity - it.returned_qty;
                return (
                  <div key={it.id} className="flex items-center justify-between gap-3 p-2.5 border border-slate-200 rounded-lg text-xs">
                    <div>
                      <div className="font-medium text-slate-900">{it.product_name}</div>
                      <div className="text-slate-500 font-mono-num">
                        Sold: {it.quantity} · Already Returned: {it.returned_qty} · Price: {formatCurrency(it.unit_price, cur)}
                      </div>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={maxRet}
                      disabled={maxRet <= 0}
                      value={returnQtys[it.id] || 0}
                      onChange={(e) => setReturnQtys((prev) => ({ ...prev, [it.id]: Math.min(maxRet, Math.max(0, Number(e.target.value))) }))}
                      className="w-20 px-2 py-1 border border-slate-300 rounded font-mono-num text-right"
                    />
                  </div>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label htmlFor="refund-method" className="block font-medium text-slate-700 mb-1">Refund Method</label>
                <select
                  id="refund-method"
                  value={refundMethod}
                  onChange={(e) => setRefundMethod(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="Cash">Cash</option>
                  <option value="bKash">bKash</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                </select>
              </div>
              <div>
                <label htmlFor="refund-note" className="block font-medium text-slate-700 mb-1">Return Reason</label>
                <input
                  id="refund-note"
                  type="text"
                  value={returnNote}
                  onChange={(e) => setReturnNote(e.target.value)}
                  placeholder="Damaged / Customer request"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReturnTarget(null)} className="px-4 py-2 text-xs border border-slate-300 rounded-lg">
                Close
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold bg-amber-600 text-white rounded-lg hover:bg-amber-700">
                Process Return & Restock
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
