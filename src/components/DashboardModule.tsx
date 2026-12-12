import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { LanguageCode, ModuleKey } from '../types';
import { apiRequest } from '../utils/apiClient';
import { formatCurrency } from '../utils/posCalculations';
import { t } from '../i18n';

interface DashboardData {
  metrics: {
    todaySales: number;
    todayOrders: number;
    totalSales: number;
    totalPurchase: number;
    totalProducts: number;
    totalCategories: number;
    totalCustomers: number;
    totalSuppliers: number;
    totalStock: number;
    totalExpenses: number;
    totalProfit: number;
    totalDue: number;
    todayTransactions: number;
  };
  lowStockProducts: Array<{ id: number; product_code: string; name: string; current_stock: number; min_stock: number; category_name: string }>;
  outOfStockProducts: Array<{ id: number; product_code: string; name: string; current_stock: number; min_stock: number; category_name: string }>;
  trendingProducts: Array<{ id: number; name: string; product_code: string; selling_price: number; current_stock: number; units_sold: number; revenue: number }>;
  recentSales: Array<{ id: number; invoice_no: string; sale_date: string; grand_total: number; payment_status: string; customer_name: string; cashier_name: string }>;
  recentTransactions: Array<{ id: number; tx_ref: string; tx_type: string; workflow_code: string; amount: number; party_name: string; tx_date: string; status: string }>;
  attendanceSummary: { total_staff: number; present_count: number; late_count: number; absent_count: number; leave_count: number };
  charts: {
    dailySalesChart: Array<{ label: string; sales: number; orders: number }>;
    monthlySalesChart: Array<{ label: string; sales: number }>;
    purchaseChart: Array<{ label: string; purchases: number }>;
    categorySales: Array<{ category: string; revenue: number; units: number }>;
  };
}

function BarChartCard({
  title,
  data,
  valueKey,
  color,
  currencySymbol,
}: {
  title: string;
  data: Array<Record<string, unknown>>;
  valueKey: string;
  color: string;
  currencySymbol: string;
}) {
  const maxVal = Math.max(1, ...data.map((d) => Number(d[valueKey] || 0)));
  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <span className="text-xs text-slate-500">{data.length} periods</span>
      </div>
      {data.length === 0 ? (
        <div className="h-36 flex items-center justify-center text-xs text-slate-500">No recorded transactions yet.</div>
      ) : (
        <div className="h-40 flex items-end gap-2 pt-4">
          {data.map((d, i) => {
            const val = Number(d[valueKey] || 0);
            const pct = Math.max(6, Math.round((val / maxVal) * 100));
            const label = String(d.label || d.category || '');
            const shortLabel = /^\d{4}-\d{2}-\d{2}$/.test(label) ? label.slice(5) : label;
            const tipVal = d.rawValue !== undefined ? Number(d.rawValue) : val;
            return (
              <div key={i} className="flex-1 min-w-0 flex flex-col items-center gap-1.5 group">
                <div className="w-full h-28 flex items-end justify-center">
                  <div
                    title={`${label}: ${formatCurrency(tipVal, currencySymbol)}`}
                    style={{ height: `${pct}%`, backgroundColor: color }}
                    className="w-full max-w-[34px] rounded-t transition-opacity group-hover:opacity-85"
                  />
                </div>
                <span className="text-[10px] text-slate-500 truncate w-full text-center font-mono-num">
                  {shortLabel}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function DashboardModule({
  lang,
  currencySymbol,
  onNavigate,
}: {
  lang: LanguageCode;
  currencySymbol: string;
  onNavigate: (module: ModuleKey) => void;
}) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest<DashboardData>('/api/dashboard');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
  }, []);

  if (loading && !data) {
    return (
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white border border-red-200 rounded-xl p-5 flex items-center justify-between">
        <p className="text-sm text-red-700">{error}</p>
        <button type="button" onClick={() => void loadDashboard()} className="px-3 py-1.5 text-xs font-medium bg-slate-900 text-white rounded-lg">
          Retry
        </button>
      </div>
    );
  }

  if (!data) return null;
  const m = data.metrics;

  const kpiCards = [
    { label: t('todaySales', lang), value: formatCurrency(m.todaySales, currencySymbol), sub: `${m.todayOrders} invoices today`, accent: 'text-emerald-700' },
    { label: t('totalSales', lang), value: formatCurrency(m.totalSales, currencySymbol), sub: 'Cumulative net sales', accent: 'text-slate-900' },
    { label: t('totalPurchase', lang), value: formatCurrency(m.totalPurchase, currencySymbol), sub: `${m.totalSuppliers} suppliers`, accent: 'text-slate-900' },
    { label: t('totalProfit', lang), value: formatCurrency(m.totalProfit, currencySymbol), sub: 'Gross margin less expenses', accent: m.totalProfit >= 0 ? 'text-emerald-700' : 'text-red-700' },
    { label: t('totalDue', lang), value: formatCurrency(m.totalDue, currencySymbol), sub: `${m.totalCustomers} registered customers`, accent: 'text-amber-700' },
    { label: t('totalExpenses', lang), value: formatCurrency(m.totalExpenses, currencySymbol), sub: `${m.todayTransactions} transactions today`, accent: 'text-slate-900' },
    { label: t('totalProducts', lang), value: String(m.totalProducts), sub: `${m.totalCategories} active categories`, accent: 'text-slate-900' },
    { label: t('totalStock', lang), value: m.totalStock.toLocaleString(), sub: `${data.lowStockProducts.length} low · ${data.outOfStockProducts.length} out`, accent: 'text-slate-900' },
  ];

  const profitLossBars = [
    { label: 'Sales', value: m.totalSales, rawValue: m.totalSales },
    { label: 'Purchases', value: m.totalPurchase, rawValue: m.totalPurchase },
    { label: 'Expenses', value: m.totalExpenses, rawValue: m.totalExpenses },
    { label: 'Net Profit', value: Math.max(0, m.totalProfit), rawValue: m.totalProfit },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Real-Time Business Overview</h2>
          <p className="text-xs text-slate-500">Live operational metrics calculated directly from database ledgers</p>
        </div>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded-lg hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map((k, idx) => (
          <div key={idx} className="bg-white border border-slate-200 rounded-xl p-4 space-y-1">
            <div className="text-xs font-medium text-slate-500">{k.label}</div>
            <div className={`text-xl font-bold font-mono-num ${k.accent}`}>{k.value}</div>
            <div className="text-xs text-slate-500">{k.sub}</div>
          </div>
        ))}
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <BarChartCard title="Daily Sales Trend" data={data.charts.dailySalesChart} valueKey="sales" color="#059669" currencySymbol={currencySymbol} />
        <BarChartCard title="Monthly Sales Revenue" data={data.charts.monthlySalesChart} valueKey="sales" color="#0f172a" currencySymbol={currencySymbol} />
        <BarChartCard title="Purchase Intake Trend" data={data.charts.purchaseChart} valueKey="purchases" color="#0284c7" currencySymbol={currencySymbol} />
        <BarChartCard title="Profit & Cost Summary" data={profitLossBars} valueKey="value" color="#d97706" currencySymbol={currencySymbol} />
      </div>

      {/* Category Sales + Trending Products + Staff Attendance */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Category-wise Sales</h3>
          <div className="space-y-2.5">
            {data.charts.categorySales.map((c, i) => (
              <div key={i} className="flex items-center justify-between text-xs border-b border-slate-100 pb-2 last:border-0">
                <div>
                  <div className="font-medium text-slate-800">{c.category}</div>
                  <div className="text-slate-500 font-mono-num">{c.units} units sold</div>
                </div>
                <div className="font-mono-num font-semibold text-slate-900">{formatCurrency(c.revenue, currencySymbol)}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-slate-900">Top Selling & Trending Products</h3>
          <div className="space-y-2.5">
            {data.trendingProducts.map((p) => (
              <div key={p.id} className="flex items-center justify-between text-xs border-b border-slate-100 pb-2 last:border-0">
                <div className="min-w-0 pr-2">
                  <div className="font-medium text-slate-800 truncate">{p.name}</div>
                  <div className="text-slate-500 font-mono-num">{p.product_code} · Stock {p.current_stock}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono-num font-semibold text-emerald-700">{p.units_sold} sold</div>
                  <div className="font-mono-num text-slate-500">{formatCurrency(p.revenue, currencySymbol)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Staff Attendance Today</h3>
            <button type="button" onClick={() => onNavigate('attendance')} className="text-xs text-emerald-700 font-medium hover:underline">
              Manage
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
              <div className="text-slate-500">Active Staff</div>
              <div className="text-lg font-bold font-mono-num text-slate-900">{data.attendanceSummary?.total_staff ?? 0}</div>
            </div>
            <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-200">
              <div className="text-emerald-700">Present</div>
              <div className="text-lg font-bold font-mono-num text-emerald-800">{data.attendanceSummary?.present_count ?? 0}</div>
            </div>
            <div className="p-3 bg-amber-50 rounded-lg border border-amber-200">
              <div className="text-amber-700">Late</div>
              <div className="text-lg font-bold font-mono-num text-amber-800">{data.attendanceSummary?.late_count ?? 0}</div>
            </div>
            <div className="p-3 bg-red-50 rounded-lg border border-red-200">
              <div className="text-red-700">Absent / Leave</div>
              <div className="text-lg font-bold font-mono-num text-red-800">
                {(data.attendanceSummary?.absent_count ?? 0) + (data.attendanceSummary?.leave_count ?? 0)}
              </div>
            </div>
          </div>
          <div className="text-xs text-slate-500 pt-1">
            Quick view of Today&apos;s Transactions: <span className="font-mono-num font-semibold text-slate-800">{m.todayTransactions}</span>
          </div>
        </div>
      </div>

      {/* Low Stock & Out of Stock Alerts + Recent Sales & Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Low Stock & Out of Stock Alerts</h3>
            <button type="button" onClick={() => onNavigate('inventory')} className="text-xs text-emerald-700 font-medium hover:underline">
              Open Inventory
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 font-semibold">Product</th>
                  <th className="py-2 font-semibold text-right">Stock</th>
                  <th className="py-2 font-semibold text-right">Min</th>
                  <th className="py-2 font-semibold text-right">Alert</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...data.outOfStockProducts, ...data.lowStockProducts].slice(0, 8).map((p) => (
                  <tr key={p.id}>
                    <td className="py-2 pr-2 font-medium text-slate-800">{p.name}</td>
                    <td className="py-2 text-right font-mono-num">{p.current_stock}</td>
                    <td className="py-2 text-right font-mono-num text-slate-500">{p.min_stock}</td>
                    <td className={`py-2 text-right font-semibold ${p.current_stock <= 0 ? 'text-red-700' : 'text-amber-700'}`}>
                      {p.current_stock <= 0 ? 'Out of Stock' : 'Low Stock'}
                    </td>
                  </tr>
                ))}
                {data.outOfStockProducts.length + data.lowStockProducts.length === 0 && (
                  <tr>
                    <td colSpan={4} className="py-4 text-center text-slate-500">All products are adequately stocked.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Recent Sales & Transactions</h3>
            <button type="button" onClick={() => onNavigate('sales')} className="text-xs text-emerald-700 font-medium hover:underline">
              View All Sales
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 font-semibold">Invoice / Ref</th>
                  <th className="py-2 font-semibold">Party</th>
                  <th className="py-2 font-semibold">Status</th>
                  <th className="py-2 font-semibold text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recentSales.slice(0, 5).map((s) => (
                  <tr key={s.id}>
                    <td className="py-2 pr-2 font-mono-num font-medium text-slate-900">{s.invoice_no}</td>
                    <td className="py-2 pr-2 text-slate-700">{s.customer_name}</td>
                    <td className="py-2 pr-2 text-slate-600 capitalize">{s.payment_status}</td>
                    <td className="py-2 text-right font-mono-num font-semibold text-slate-900">{formatCurrency(s.grand_total, currencySymbol)}</td>
                  </tr>
                ))}
                {data.recentTransactions.slice(0, 3).map((tx) => (
                  <tr key={`tx-${tx.id}`} className="bg-slate-50/50">
                    <td className="py-2 pr-2 font-mono-num text-slate-700">{tx.tx_ref}</td>
                    <td className="py-2 pr-2 text-slate-600">{tx.tx_type} · {tx.party_name || 'Internal'}</td>
                    <td className="py-2 pr-2 text-slate-600">{tx.workflow_code || tx.status}</td>
                    <td className="py-2 text-right font-mono-num text-slate-800">{formatCurrency(tx.amount, currencySymbol)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
