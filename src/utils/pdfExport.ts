import { jsPDF } from 'jspdf';
import type { SaleItemRecord, SaleRecord } from '../types';
import { formatDateValue } from './posCalculations';

export function downloadInvoicePdf(params: {
  sale: SaleRecord;
  items: SaleItemRecord[];
  businessName: string;
  businessAddress: string;
  businessPhone: string;
  invoiceFooter: string;
  currencySymbol: string;
  dateFormat: string;
}) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const { sale, items, businessName, businessAddress, businessPhone, invoiceFooter, currencySymbol, dateFormat } = params;
  const cur = currencySymbol === '৳' ? 'BDT ' : `${currencySymbol} `;

  let y = 16;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(businessName || 'Alpha Retail & Distribution', 14, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  if (businessAddress) {
    doc.text(businessAddress, 14, y);
    y += 5;
  }
  if (businessPhone) {
    doc.text(`Tel: ${businessPhone}`, 14, y);
    y += 5;
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('SALES INVOICE', 196, 16, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Invoice: ${sale.invoice_no}`, 196, 22, { align: 'right' });
  doc.text(`Date: ${formatDateValue(sale.sale_date, dateFormat)}`, 196, 27, { align: 'right' });
  doc.text(`Status: ${sale.status.toUpperCase()} (${sale.payment_status.toUpperCase()})`, 196, 32, { align: 'right' });

  y = Math.max(y + 4, 38);
  doc.setDrawColor(200);
  doc.line(14, y, 196, y);
  y += 6;

  doc.setFont('helvetica', 'bold');
  doc.text('Bill To:', 14, y);
  doc.setFont('helvetica', 'normal');
  doc.text(`${sale.customer_name}${sale.customer_phone ? ` (${sale.customer_phone})` : ''}`, 30, y);
  doc.text(`Cashier: ${sale.cashier_name}`, 196, y, { align: 'right' });
  y += 8;

  // Table header
  doc.setFillColor(241, 245, 249);
  doc.rect(14, y - 4, 182, 7, 'F');
  doc.setFont('helvetica', 'bold');
  doc.text('Item', 16, y);
  doc.text('Qty', 112, y, { align: 'right' });
  doc.text('Price', 142, y, { align: 'right' });
  doc.text('Disc', 166, y, { align: 'right' });
  doc.text('Total', 194, y, { align: 'right' });
  y += 7;

  doc.setFont('helvetica', 'normal');
  for (const item of items) {
    if (y > 265) {
      doc.addPage();
      y = 20;
    }
    doc.text(item.product_name.slice(0, 46), 16, y);
    doc.text(String(item.quantity), 112, y, { align: 'right' });
    doc.text(item.unit_price.toFixed(2), 142, y, { align: 'right' });
    doc.text((item.line_discount || 0).toFixed(2), 166, y, { align: 'right' });
    doc.text(item.total_price.toFixed(2), 194, y, { align: 'right' });
    y += 6;
  }

  y += 4;
  doc.line(120, y, 196, y);
  y += 6;
  doc.text(`Subtotal:`, 140, y);
  doc.text(`${cur}${sale.subtotal.toFixed(2)}`, 194, y, { align: 'right' });
  y += 5;
  doc.text(`Discount:`, 140, y);
  doc.text(`-${cur}${sale.discount_amount.toFixed(2)}`, 194, y, { align: 'right' });
  y += 5;
  doc.text(`Tax / VAT (${sale.tax_rate}%):`, 140, y);
  doc.text(`${cur}${sale.tax_amount.toFixed(2)}`, 194, y, { align: 'right' });
  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`Grand Total:`, 140, y);
  doc.text(`${cur}${sale.grand_total.toFixed(2)}`, 194, y, { align: 'right' });
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Paid:`, 140, y);
  doc.text(`${cur}${sale.paid_amount.toFixed(2)}`, 194, y, { align: 'right' });
  y += 5;
  doc.text(`Due:`, 140, y);
  doc.text(`${cur}${sale.due_amount.toFixed(2)}`, 194, y, { align: 'right' });

  if (invoiceFooter) {
    y += 14;
    doc.setFontSize(8);
    doc.setTextColor(100);
    doc.text(invoiceFooter, 105, y, { align: 'center', maxWidth: 170 });
  }

  doc.save(`${sale.invoice_no}.pdf`);
}

export function downloadReportPdf(params: {
  title: string;
  businessName: string;
  dateRange: string;
  rows: Array<Record<string, unknown>>;
}) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`${params.businessName || 'Alpha POS'} — ${params.title}`, 14, 15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`Period: ${params.dateRange}   |   Generated: ${new Date().toLocaleString()}`, 14, 21);

  if (params.rows.length === 0) {
    doc.text('No records matched the selected filter criteria.', 14, 34);
    doc.save(`${params.title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.pdf`);
    return;
  }

  const cols = Object.keys(params.rows[0]).slice(0, 8);
  const colWidth = 268 / cols.length;
  let y = 30;

  doc.setFillColor(241, 245, 249);
  doc.rect(14, y - 4, 268, 7, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  cols.forEach((col, i) => {
    doc.text(col.replace(/_/g, ' ').toUpperCase().slice(0, 18), 15 + i * colWidth, y);
  });
  y += 7;

  doc.setFont('helvetica', 'normal');
  for (const row of params.rows) {
    if (y > 192) {
      doc.addPage();
      y = 20;
    }
    cols.forEach((col, i) => {
      const val = row[col] === null || row[col] === undefined ? '—' : String(row[col]);
      doc.text(val.slice(0, 22), 15 + i * colWidth, y);
    });
    y += 6;
  }

  doc.save(`${params.title.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.pdf`);
}
