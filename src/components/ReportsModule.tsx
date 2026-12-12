import { useCallback, useEffect, useState } from 'react';
import { Download, Printer, Search } from 'lucide-react';
import { apiRequest } from '../utils/apiClient';
import { downloadReportPdf } from '../utils/pdfExport';

const REPORT_CATALOG: Array<{ group: string; items: Array<{ key: string; label: string }> }> = [
  {
    group: 'Sales Reports',
    items: [
      { key: 'daily_sales', label: 'Daily Sales Report' },
      { key: 'monthly_sales', label: 'Monthly Sales Report' },
      { key: 'product_sales', label: 'Product Sales Report' },
      { key: 'category_sales', label: 'Category Sales Report' },
      { key: 'customer_sales', label: 'Customer Sales Report' },
      { key: 'cashier_sales', label: 'Cashier Sales Report' },
      { key: 'trending_products', label: 'Trending Products Report' },
      { key: 'sales_return', label: 'Sales Return Report' },
      { key: 'discount', label: 'Discount Report' },
    ],
  },
  {
    group: 'Purchase Reports',
    items: [
      { key: 'purchase', label: 'Purchase Report' },
      { key: 'supplier_purchase', label: 'Supplier Purchase Report' },
      { key: 'purchase_return', label: 'Purchase Return Report' },
      { key: 'purchase_due', label: 'Purchase Due Report' },
    ],
  },
  {
    group: 'Inventory Reports',
    items: [
      { key: 'stock', label: 'Stock Report' },
      { key: 'stock_history', label: 'Stock History' },
      { key: 'stock_transfer', label: 'Stock Transfer Report' },
      { key: 'stock_alert', label: 'Stock Alert Report' },
      { key: 'damage', label: 'Damage Report' },
      { key: 'product_movement', label: 'Product Movement Report' },
    ],
  },
  {
    group: 'Financial Reports',
    items: [
      { key: 'profit_loss', label: 'Profit / Loss Report' },
      { key: 'expense', label: 'Expense Report' },
      { key: 'payment', label: 'Payment Report' },
      { key: 'customer_due', label: 'Customer Due Report' },
      { key: 'supplier_due', label: 'Supplier Due Report' },
      { key: 'transaction', label: 'Transaction Report' },
    ],
  },
  {
    group: 'Staff Reports',
    items: [
      { key: 'staff_attendance', label: 'Staff Attendance Report' },
      { key: 'staff_activity', label: 'Staff Activity Report' },
    ],
  },
];

export function ReportsModule({ settings }: { settings: Record<string, string> }) {
  const [reportType, setReportType] = useState('daily_sales');
  const [fromDate, setFromDate] = useState('2020-01-01');
  const [toDate, setToDate] = useState('2030-12-31');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(false);

  const activeTitle =
    REPORT_CATALOG.flatMap((g) => g.items).find((i) => i.key === reportType)?.label || 'Business Report';

  const fetchReport = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        type: reportType,
        from: fromDate,
        to: toDate,
        search,
      });
      const res = await apiRequest<{ rows: Array<Record<string, unknown>> }>(`/api/reports?${qs.toString()}`);
      setRows(res.rows);
    } finally {
      setLoading(false);
    }
  }, [reportType, fromDate, toDate, search]);

  useEffect(() => {
    void fetchReport();
  }, [fetchReport]);

  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
      {/* Left Report Menu */}
      <div className="no-print lg:col-span-3 bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        {REPORT_CATALOG.map((group) => (
          <div key={group.group} className="space-y-1">
            <div className="text-xs font-bold text-slate-500 px-2">{group.group}</div>
            {group.items.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setReportType(item.key)}
                className={`w-full text-left px-2.5 py-1.5 text-xs rounded-lg transition-colors ${
                  reportType === item.key
                    ? 'bg-emerald-700 text-white font-semibold'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        ))}
      </div>

      {/* Right Report Viewer */}
      <div className="lg:col-span-9 space-y-4">
        <div className="no-print bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">{activeTitle}</h2>
            <p className="text-xs text-slate-500">{rows.length} record(s) from database</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input type="date" aria-label="From date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded-lg" />
            <input type="date" aria-label="To date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded-lg" />
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter..." className="pl-8 pr-2.5 py-1.5 border border-slate-300 rounded-lg w-36" />
            </div>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={() =>
                downloadReportPdf({
                  title: activeTitle,
                  businessName: settings.business_name || 'Alpha POS',
                  dateRange: `${fromDate} to ${toDate}`,
                  rows,
                })
              }
              className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-700 text-white rounded-lg hover:bg-emerald-800"
            >
              <Download className="w-3.5 h-3.5" />
              Export PDF
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  {columns.map((col) => (
                    <th key={col} className="py-3 px-4 font-semibold capitalize whitespace-nowrap">
                      {col.replace(/_/g, ' ')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr><td colSpan={Math.max(1, columns.length)} className="py-8 text-center text-slate-500">Generating report...</td></tr>
                ) : rows.length === 0 ? (
                  <tr><td colSpan={Math.max(1, columns.length)} className="py-8 text-center text-slate-500">No records matched your selected dates or filter.</td></tr>
                ) : (
                  rows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50">
                      {columns.map((col) => {
                        const val = row[col];
                        const isNum = typeof val === 'number';
                        return (
                          <td key={col} className={`py-2.5 px-4 whitespace-nowrap ${isNum ? 'font-mono-num' : 'text-slate-700'}`}>
                            {val === null || val === undefined ? '—' : isNum ? Number(val).toLocaleString() : String(val)}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
