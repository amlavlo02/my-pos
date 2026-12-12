import type { LanguageCode, ModuleKey } from './types';

export const MODULE_LABELS: Record<ModuleKey, { en: string; bn: string }> = {
  dashboard: { en: 'Dashboard', bn: 'ড্যাশবোর্ড' },
  pos: { en: 'POS / New Sale', bn: 'পিওএস / নতুন বিক্রয়' },
  sales: { en: 'Sales Management', bn: 'বিক্রয় ব্যবস্থাপনা' },
  products: { en: 'Product Management', bn: 'পণ্য ব্যবস্থাপনা' },
  categories: { en: 'Category Management', bn: 'ক্যাটাগরি ব্যবস্থাপনা' },
  units: { en: 'Dynamic Units', bn: 'ইউনিট ব্যবস্থাপনা' },
  inventory: { en: 'Inventory Management', bn: 'ইনভেন্টরি ব্যবস্থাপনা' },
  purchases: { en: 'Purchase Management', bn: 'ক্রয় ব্যবস্থাপনা' },
  suppliers: { en: 'Supplier Management', bn: 'সরবরাহকারী ব্যবস্থাপনা' },
  customers: { en: 'Customer Management', bn: 'ক্রেতা ব্যবস্থাপনা' },
  stock: { en: 'Stock Management', bn: 'স্টক ব্যবস্থাপনা' },
  stock_transfers: { en: 'Stock Transfer', bn: 'স্টক ট্রান্সফার' },
  transactions: { en: 'Transactions (DO-DI / TO-TI)', bn: 'লেনদেন (DO-DI / TO-TI)' },
  staff: { en: 'Staff Management', bn: 'কর্মী ব্যবস্থাপনা' },
  attendance: { en: 'Staff Attendance', bn: 'কর্মী উপস্থিতি' },
  expenses: { en: 'Expense Management', bn: 'ব্যয় ব্যবস্থাপনা' },
  damages: { en: 'Damage Management', bn: 'ক্ষয়ক্ষতি ব্যবস্থাপনা' },
  payments: { en: 'Payment Management', bn: 'পেমেন্ট ব্যবস্থাপনা' },
  reports: { en: 'Reports', bn: 'রিপোর্টস' },
  sms: { en: 'SMS Management', bn: 'এসএমএস ব্যবস্থাপনা' },
  rewards: { en: 'Reward Points', bn: 'রিওয়ার্ড পয়েন্ট' },
  users: { en: 'User & Role Control', bn: 'ইউজার ও রোল নিয়ন্ত্রণ' },
  settings: { en: 'Settings', bn: 'সেটিংস' },
  backup: { en: 'Backup & Restore', bn: 'ব্যাকআপ ও রিস্টোর' },
};

const TEXT_MAP: Record<string, { en: string; bn: string }> = {
  todaySales: { en: "Today's Sales", bn: 'আজকের বিক্রয়' },
  totalSales: { en: 'Total Sales', bn: 'মোট বিক্রয়' },
  totalPurchase: { en: 'Total Purchase', bn: 'মোট ক্রয়' },
  totalProducts: { en: 'Total Products', bn: 'মোট পণ্য' },
  totalCategories: { en: 'Total Categories', bn: 'মোট ক্যাটাগরি' },
  totalCustomers: { en: 'Total Customers', bn: 'মোট ক্রেতা' },
  totalSuppliers: { en: 'Total Suppliers', bn: 'মোট সরবরাহকারী' },
  totalStock: { en: 'Total Stock Units', bn: 'মোট স্টক' },
  totalExpenses: { en: 'Total Expenses', bn: 'মোট ব্যয়' },
  totalProfit: { en: 'Net Profit', bn: 'নিট লাভ' },
  totalDue: { en: 'Customer Due', bn: 'বকেয়া পাওনা' },
  todayTransactions: { en: "Today's Transactions", bn: 'আজকের লেনদেন' },
  completeSale: { en: 'Complete Sale', bn: 'বিক্রয় সম্পন্ন করুন' },
  holdSale: { en: 'Hold Sale', bn: 'হোল্ড করুন' },
  resumeHeld: { en: 'Held Sales', bn: 'হোল্ড বিক্রয়' },
  cancelSale: { en: 'Clear Cart', bn: 'কার্ট খালি করুন' },
  scanBarcode: { en: 'Scan Barcode / Code', bn: 'বারকোড স্ক্যান করুন' },
  cameraScan: { en: 'Camera Scan', bn: 'ক্যামেরা স্ক্যান' },
  searchProducts: { en: 'Search products by name, code, or barcode...', bn: 'নাম, কোড বা বারকোড দিয়ে পণ্য খুঁজুন...' },
  signOut: { en: 'Sign Out', bn: 'লগ আউট' },
  openPos: { en: 'Open POS', bn: 'পিওএস চালু করুন' },
};

export function t(key: string, lang: LanguageCode): string {
  return TEXT_MAP[key]?.[lang] ?? key;
}

export function getModuleLabel(key: ModuleKey, lang: LanguageCode): string {
  return MODULE_LABELS[key]?.[lang] ?? key;
}
