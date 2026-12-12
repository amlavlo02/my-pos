import { useCallback, useEffect, useState } from 'react';
import { ArrowRightLeft, Check, Plus, SlidersHorizontal, X } from 'lucide-react';
import type { LocationRecord, Product } from '../types';
import { apiRequest } from '../utils/apiClient';
import { formatCurrency } from '../utils/posCalculations';

interface StockLedgerRow {
  id: number;
  product_id: number;
  product_name: string;
  product_code: string;
  location_name: string;
  tx_type: string;
  quantity_change: number;
  balance_after: number;
  reference_no: string;
  notes: string;
  username: string;
  created_at: string;
}

interface StockTransferRow {
  id: number;
  transfer_ref: string;
  from_location_name: string;
  to_location_name: string;
  product_name: string;
  product_code: string;
  quantity: number;
  transfer_date: string;
  workflow_type: string;
  status: string;
  notes: string;
  requested_by_name: string;
  approved_by_name: string | null;
  received_by_name: string | null;
}

export function InventoryModule({
  activeTabInitial,
  settings,
}: {
  activeTabInitial: 'inventory' | 'stock' | 'transfers';
  settings: Record<string, string>;
}) {
  const cur = settings.currency_symbol || '৳';
  const [tab, setTab] = useState<'inventory' | 'stock' | 'transfers'>(activeTabInitial);
  useEffect(() => {
    setTab(activeTabInitial);
  }, [activeTabInitial]);

  const [products, setProducts] = useState<Product[]>([]);
  const [locations, setLocations] = useState<LocationRecord[]>([]);
  const [ledger, setLedger] = useState<StockLedgerRow[]>([]);
  const [valuation, setValuation] = useState<{ total_units: number; total_cost_value: number; total_retail_value: number } | null>(null);
  const [transfers, setTransfers] = useState<StockTransferRow[]>([]);
  const [selectedProdFilter, setSelectedProdFilter] = useState<string>('');
  const [error, setError] = useState('');

  // Adjustment modal
  const [showAdjModal, setShowAdjModal] = useState(false);
  const [adjProdId, setAdjProdId] = useState<number>(0);
  const [adjLocId, setAdjLocId] = useState<number>(1);
  const [adjType, setAdjType] = useState<'STOCK_IN' | 'STOCK_OUT' | 'ADJUSTMENT'>('STOCK_IN');
  const [adjQty, setAdjQty] = useState('1');
  const [adjNotes, setAdjNotes] = useState('');

  // Transfer modal
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [trfFrom, setTrfFrom] = useState<number>(2);
  const [trfTo, setTrfTo] = useState<number>(1);
  const [trfProd, setTrfProd] = useState<number>(0);
  const [trfQty, setTrfQty] = useState('5');
  const [trfType, setTrfType] = useState<'TO-TI' | 'STANDARD'>('TO-TI');
  const [trfNotes, setTrfNotes] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [pRes, lRes, ledRes, trfRes] = await Promise.all([
        apiRequest<{ products: Product[] }>('/api/products'),
        apiRequest<{ locations: LocationRecord[] }>('/api/locations'),
        apiRequest<{ ledger: StockLedgerRow[]; valuation: { total_units: number; total_cost_value: number; total_retail_value: number } }>(
          `/api/inventory/ledger${selectedProdFilter ? `?productId=${selectedProdFilter}` : ''}`,
        ),
        apiRequest<{ transfers: StockTransferRow[] }>('/api/stock-transfers'),
      ]);
      setProducts(pRes.products);
      setLocations(lRes.locations);
      setLedger(ledRes.ledger);
      setValuation(ledRes.valuation);
      setTransfers(trfRes.transfers);
      if (pRes.products.length > 0) {
        setAdjProdId((prev) => prev || pRes.products[0].id);
        setTrfProd((prev) => prev || pRes.products[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load inventory data.');
    }
  }, [selectedProdFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/inventory/adjust', {
        method: 'POST',
        body: JSON.stringify({
          productId: adjProdId,
          locationId: adjLocId,
          txType: adjType,
          quantity: Number(adjQty),
          notes: adjNotes,
        }),
      });
      setShowAdjModal(false);
      setAdjNotes('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Adjustment failed.');
    }
  };

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/stock-transfers', {
        method: 'POST',
        body: JSON.stringify({
          fromLocationId: trfFrom,
          toLocationId: trfTo,
          productId: trfProd,
          quantity: Number(trfQty),
          workflowType: trfType,
          notes: trfNotes,
        }),
      });
      setShowTransferModal(false);
      setTrfNotes('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transfer creation failed.');
    }
  };

  const handleTransition = async (id: number, nextStatus: string) => {
    setError('');
    try {
      await apiRequest(`/api/stock-transfers/${id}/transition`, {
        method: 'POST',
        body: JSON.stringify({ nextStatus }),
      });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transfer transition failed.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('inventory')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${tab === 'inventory' ? 'bg-white text-slate-900' : 'text-slate-600'}`}
          >
            Inventory & Ledger
          </button>
          <button
            type="button"
            onClick={() => setTab('stock')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${tab === 'stock' ? 'bg-white text-slate-900' : 'text-slate-600'}`}
          >
            Branch / Location Stock
          </button>
          <button
            type="button"
            onClick={() => setTab('transfers')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${tab === 'transfers' ? 'bg-white text-slate-900' : 'text-slate-600'}`}
          >
            Stock Transfers (TO-TI)
          </button>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setShowAdjModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Stock In / Out / Adjust
          </button>
          <button
            type="button"
            onClick={() => setShowTransferModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New Stock Transfer
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="p-3 text-xs bg-red-50 border border-red-200 text-red-700 rounded-lg">
          {error}
        </div>
      )}

      {valuation && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Total Active Units on Hand</div>
            <div className="text-xl font-bold font-mono-num text-slate-900 mt-1">{valuation.total_units.toLocaleString()}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Stock Valuation (Cost)</div>
            <div className="text-xl font-bold font-mono-num text-slate-900 mt-1">{formatCurrency(valuation.total_cost_value, cur)}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs text-slate-500">Projected Retail Value</div>
            <div className="text-xl font-bold font-mono-num text-emerald-700 mt-1">{formatCurrency(valuation.total_retail_value, cur)}</div>
          </div>
        </div>
      )}

      {tab === 'inventory' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-slate-900">Product Stock Ledger & History</h3>
            <select
              aria-label="Filter ledger by product"
              value={selectedProdFilter}
              onChange={(e) => setSelectedProdFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="">All Products</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.product_code})</option>
              ))}
            </select>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-3 px-4 font-semibold">Timestamp</th>
                    <th className="py-3 px-4 font-semibold">Product</th>
                    <th className="py-3 px-4 font-semibold">Location</th>
                    <th className="py-3 px-4 font-semibold">Operation</th>
                    <th className="py-3 px-4 font-semibold text-right">Change</th>
                    <th className="py-3 px-4 font-semibold text-right">Balance</th>
                    <th className="py-3 px-4 font-semibold">Reference</th>
                    <th className="py-3 px-4 font-semibold">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {ledger.map((row) => (
                    <tr key={row.id}>
                      <td className="py-2.5 px-4 font-mono-num text-slate-500">{row.created_at}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{row.product_name}</td>
                      <td className="py-2.5 px-4 text-slate-600">{row.location_name || 'Main Showroom'}</td>
                      <td className="py-2.5 px-4 font-mono-num text-slate-700">{row.tx_type}</td>
                      <td className={`py-2.5 px-4 text-right font-mono-num font-semibold ${row.quantity_change >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                        {row.quantity_change >= 0 ? `+${row.quantity_change}` : row.quantity_change}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono-num">{row.balance_after}</td>
                      <td className="py-2.5 px-4 font-mono-num text-slate-600">{row.reference_no}</td>
                      <td className="py-2.5 px-4 text-slate-600">{row.notes}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'stock' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-3 px-4 font-semibold">Code</th>
                  <th className="py-3 px-4 font-semibold">Product</th>
                  <th className="py-3 px-4 font-semibold">Category</th>
                  {locations.map((loc) => (
                    <th key={loc.id} className="py-3 px-3 font-semibold text-right">{loc.code}</th>
                  ))}
                  <th className="py-3 px-4 font-semibold text-right">Min Alert</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2.5 px-4 font-mono-num">{p.product_code}</td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{p.name}</td>
                    <td className="py-2.5 px-4 text-slate-600">{p.category_name}</td>
                    {locations.map((loc) => {
                      const ls = p.locationStocks.find((x) => x.location_id === loc.id);
                      return (
                        <td key={loc.id} className="py-2.5 px-3 text-right font-mono-num">
                          {ls ? ls.quantity : 0}
                        </td>
                      );
                    })}
                    <td className="py-2.5 px-4 text-right font-mono-num text-slate-500">{p.min_stock}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'transfers' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-3 px-4 font-semibold">Reference</th>
                  <th className="py-3 px-4 font-semibold">Date</th>
                  <th className="py-3 px-4 font-semibold">Product</th>
                  <th className="py-3 px-4 font-semibold">Route</th>
                  <th className="py-3 px-4 font-semibold text-right">Qty</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Workflow Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transfers.map((trf) => (
                  <tr key={trf.id}>
                    <td className="py-3 px-4 font-mono-num font-semibold text-slate-900">{trf.transfer_ref}</td>
                    <td className="py-3 px-4 font-mono-num text-slate-600">{trf.transfer_date}</td>
                    <td className="py-3 px-4 text-slate-900">{trf.product_name}</td>
                    <td className="py-3 px-4 text-slate-600">
                      {trf.from_location_name} <ArrowRightLeft className="w-3 h-3 inline mx-1" /> {trf.to_location_name}
                    </td>
                    <td className="py-3 px-4 text-right font-mono-num font-semibold">{trf.quantity}</td>
                    <td className="py-3 px-4 font-mono-num font-medium text-slate-800">{trf.status}</td>
                    <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                      {trf.status === 'TO_REQUESTED' && (
                        <button
                          type="button"
                          onClick={() => void handleTransition(trf.id, 'TO_APPROVED')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-900 text-white rounded text-xs"
                        >
                          <Check className="w-3 h-3" />
                          Approve TO
                        </button>
                      )}
                      {trf.status === 'TO_APPROVED' && (
                        <button
                          type="button"
                          onClick={() => void handleTransition(trf.id, 'TI_IN_TRANSIT')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-600 text-white rounded text-xs"
                        >
                          Dispatch TI
                        </button>
                      )}
                      {trf.status === 'TI_IN_TRANSIT' && (
                        <button
                          type="button"
                          onClick={() => void handleTransition(trf.id, 'TI_RECEIVED')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-700 text-white rounded text-xs"
                        >
                          Confirm Receive
                        </button>
                      )}
                      {trf.status !== 'TI_RECEIVED' && trf.status !== 'CANCELLED' && (
                        <button
                          type="button"
                          onClick={() => void handleTransition(trf.id, 'CANCELLED')}
                          className="inline-flex items-center gap-1 px-2 py-1 border border-red-200 text-red-700 rounded text-xs"
                        >
                          <X className="w-3 h-3" />
                          Cancel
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

      {showAdjModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={handleAdjust} className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-3 text-xs">
            <h3 className="text-base font-bold text-slate-900">Stock In / Stock Out / Adjustment</h3>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Product</label>
              <select value={adjProdId} onChange={(e) => setAdjProdId(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} (Stock: {p.current_stock})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Location</label>
              <select value={adjLocId} onChange={(e) => setAdjLocId(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Operation</label>
                <select value={adjType} onChange={(e) => setAdjType(e.target.value as 'STOCK_IN' | 'STOCK_OUT' | 'ADJUSTMENT')} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                  <option value="STOCK_IN">Stock In (+)</option>
                  <option value="STOCK_OUT">Stock Out (-)</option>
                  <option value="ADJUSTMENT">Reconciliation (+/-)</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Quantity</label>
                <input type="number" required value={adjQty} onChange={(e) => setAdjQty(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num" />
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Reason / Note</label>
              <input type="text" required value={adjNotes} onChange={(e) => setAdjNotes(e.target.value)} placeholder="Audit count / opening balance" className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAdjModal(false)} className="px-4 py-2 border border-slate-300 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 font-semibold bg-emerald-700 text-white rounded-lg">Apply Adjustment</button>
            </div>
          </form>
        </div>
      )}

      {showTransferModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={handleCreateTransfer} className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-3 text-xs">
            <h3 className="text-base font-bold text-slate-900">New Stock Transfer Order</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Source Location</label>
                <select value={trfFrom} onChange={(e) => setTrfFrom(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Destination Location</label>
                <select value={trfTo} onChange={(e) => setTrfTo(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Product</label>
              <select value={trfProd} onChange={(e) => setTrfProd(Number(e.target.value))} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.product_code})</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Quantity</label>
                <input type="number" min={1} required value={trfQty} onChange={(e) => setTrfQty(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num" />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Workflow</label>
                <select value={trfType} onChange={(e) => setTrfType(e.target.value as 'TO-TI' | 'STANDARD')} className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white">
                  <option value="TO-TI">TO-TI (Transfer Order/Invoice)</option>
                  <option value="STANDARD">Standard Transfer</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Notes</label>
              <input type="text" value={trfNotes} onChange={(e) => setTrfNotes(e.target.value)} className="w-full px-3 py-2 border border-slate-300 rounded-lg" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowTransferModal(false)} className="px-4 py-2 border border-slate-300 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 font-semibold bg-emerald-700 text-white rounded-lg">Submit Transfer Request</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
