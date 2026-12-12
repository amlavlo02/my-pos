import { Download, Printer, X } from 'lucide-react';
import type { SaleItemRecord, SaleRecord } from '../types';
import { formatCurrency, formatDateValue } from '../utils/posCalculations';
import { downloadInvoicePdf } from '../utils/pdfExport';
import { BarcodeGraphic } from './BarcodeGraphic';

interface InvoiceModalProps {
  sale: SaleRecord;
  items: SaleItemRecord[];
  payments: Array<{ id: number; payment_ref: string; method: string; amount: number; reference_no: string }>;
  settings: Record<string, string>;
  onClose: () => void;
}

export function InvoiceModal({ sale, items, payments, settings, onClose }: InvoiceModalProps) {
  const cur = settings.currency_symbol || '৳';
  const dateFmt = settings.date_format || 'DD/MM/YYYY';
  const bizName = settings.business_name || 'Alpha Retail & Distribution';
  const bizAddress = settings.business_address || '';
  const bizPhone = settings.business_phone || '';
  const footer = settings.invoice_footer || '';

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full overflow-hidden my-4">
        <div className="no-print flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <h3 className="text-base font-semibold text-slate-900">Invoice · {sale.invoice_no}</h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                downloadInvoicePdf({
                  sale,
                  items,
                  businessName: bizName,
                  businessAddress: bizAddress,
                  businessPhone: bizPhone,
                  invoiceFooter: footer,
                  currencySymbol: cur,
                  dateFormat: dateFmt,
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-800 rounded-lg hover:bg-slate-100 whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Download PDF
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Invoice
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close invoice"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-5 text-sm text-slate-800">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              {settings.business_logo && (
                <img
                  src={settings.business_logo}
                  alt={bizName}
                  referrerPolicy="no-referrer"
                  className="h-10 object-contain mb-2"
                />
              )}
              <h2 className="text-xl font-bold text-slate-900">{bizName}</h2>
              {bizAddress && <p className="text-xs text-slate-600 mt-0.5">{bizAddress}</p>}
              {bizPhone && <p className="text-xs text-slate-600">Tel: {bizPhone}</p>}
            </div>
            <div className="sm:text-right space-y-1">
              <div className="text-xs font-semibold text-slate-500">SALES INVOICE</div>
              <div className="font-mono-num text-sm font-bold text-slate-900">{sale.invoice_no}</div>
              <div className="text-xs text-slate-600">Date: {formatDateValue(sale.sale_date, dateFmt)}</div>
              <div className="text-xs text-slate-600">
                Status: <span className="font-semibold uppercase">{sale.status}</span> ·{' '}
                <span className="font-semibold uppercase">{sale.payment_status}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs bg-slate-50 p-3.5 rounded-lg border border-slate-200">
            <div>
              <div className="font-semibold text-slate-500">BILL TO</div>
              <div className="text-sm font-semibold text-slate-900 mt-0.5">{sale.customer_name}</div>
              {sale.customer_phone && <div className="text-slate-600">{sale.customer_phone}</div>}
              {sale.customer_address && <div className="text-slate-600">{sale.customer_address}</div>}
            </div>
            <div className="sm:text-right">
              <div className="font-semibold text-slate-500">OUTLET & CASHIER</div>
              <div className="text-slate-900 font-medium mt-0.5">{sale.location_name || 'Main Showroom'}</div>
              <div className="text-slate-600">Cashier: {sale.cashier_name}</div>
              {sale.points_earned > 0 && (
                <div className="text-emerald-700 font-medium mt-0.5">+{sale.points_earned} reward points earned</div>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500">
                  <th className="py-2 font-semibold">Item</th>
                  <th className="py-2 font-semibold text-right">Qty</th>
                  <th className="py-2 font-semibold text-right">Unit Price</th>
                  <th className="py-2 font-semibold text-right">Disc</th>
                  <th className="py-2 font-semibold text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => (
                  <tr key={item.id}>
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-slate-900">{item.product_name}</div>
                      {item.returned_qty > 0 && (
                        <div className="text-xs text-amber-700">Returned: {item.returned_qty}</div>
                      )}
                    </td>
                    <td className="py-2.5 text-right font-mono-num">{item.quantity}</td>
                    <td className="py-2.5 text-right font-mono-num">{formatCurrency(item.unit_price, cur)}</td>
                    <td className="py-2.5 text-right font-mono-num">{formatCurrency(item.line_discount || 0, cur)}</td>
                    <td className="py-2.5 text-right font-mono-num font-medium">{formatCurrency(item.total_price, cur)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex flex-col sm:flex-row justify-between gap-6 border-t border-slate-200 pt-4">
            <div className="space-y-2">
              {payments.length > 0 && (
                <div className="text-xs space-y-1">
                  <div className="font-semibold text-slate-500">PAYMENT BREAKDOWN</div>
                  {payments.map((p) => (
                    <div key={p.id} className="text-slate-700 font-mono-num">
                      {p.method}: {formatCurrency(p.amount, cur)}
                      {p.reference_no ? ` (${p.reference_no})` : ''}
                    </div>
                  ))}
                </div>
              )}
              <BarcodeGraphic code={sale.invoice_no} height={34} />
            </div>

            <div className="w-full sm:w-64 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono-num">{formatCurrency(sale.subtotal, cur)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Discount</span>
                <span className="font-mono-num">-{formatCurrency(sale.discount_amount, cur)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Tax / VAT ({sale.tax_rate}%)</span>
                <span className="font-mono-num">{formatCurrency(sale.tax_amount, cur)}</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-slate-900 border-t border-slate-200 pt-2">
                <span>Grand Total</span>
                <span className="font-mono-num">{formatCurrency(sale.grand_total, cur)}</span>
              </div>
              <div className="flex justify-between text-emerald-700 font-medium">
                <span>Paid Amount</span>
                <span className="font-mono-num">{formatCurrency(sale.paid_amount, cur)}</span>
              </div>
              {sale.change_amount > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Change Returned</span>
                  <span className="font-mono-num">{formatCurrency(sale.change_amount, cur)}</span>
                </div>
              )}
              {sale.due_amount > 0 && (
                <div className="flex justify-between text-red-700 font-semibold">
                  <span>Balance Due</span>
                  <span className="font-mono-num">{formatCurrency(sale.due_amount, cur)}</span>
                </div>
              )}
            </div>
          </div>

          {footer && (
            <div className="text-center text-xs text-slate-500 border-t border-slate-200 pt-3">{footer}</div>
          )}
        </div>
      </div>
    </div>
  );
}
