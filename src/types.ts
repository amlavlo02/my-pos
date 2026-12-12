export type LanguageCode = 'en' | 'bn';

export interface AuthUser {
  id: number;
  username: string;
  email: string;
  fullName: string;
  roleId: number;
  roleName: string;
  permissions: string[];
}

export interface ProductVariation {
  id?: number;
  product_id?: number;
  variation_type: string;
  variation_value: string;
  barcode: string;
  purchase_price: number;
  selling_price: number;
  stock: number;
  status?: string;
}

export interface LocationStock {
  product_id: number;
  location_id: number;
  quantity: number;
  location_name: string;
  location_code: string;
}

export interface Product {
  id: number;
  product_code: string;
  barcode: string;
  name: string;
  name_bn: string;
  category_id: number;
  category_name: string;
  subcategory_id: number | null;
  subcategory_name: string | null;
  unit_id: number;
  unit_name: string;
  unit_short: string;
  purchase_price: number;
  selling_price: number;
  min_stock: number;
  current_stock: number;
  has_variations: number;
  image_url: string;
  description: string;
  status: 'active' | 'inactive';
  variations: ProductVariation[];
  locationStocks: LocationStock[];
}

export interface Category {
  id: number;
  name: string;
  name_bn: string;
  description: string;
  image_url: string;
  status: 'active' | 'inactive';
  product_count?: number;
  total_sales_amount?: number;
}

export interface Subcategory {
  id: number;
  category_id: number;
  name: string;
  status: string;
}

export interface Unit {
  id: number;
  name: string;
  short_name: string;
  base_unit: string;
  multiplier: number;
  status: 'active' | 'inactive';
}

export interface LocationRecord {
  id: number;
  name: string;
  code: string;
  type: string;
  address: string;
  phone: string;
  status: string;
}

export interface Customer {
  id: number;
  customer_code: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  customer_type: 'walk-in' | 'retail' | 'wholesale' | 'corporate' | 'vip';
  opening_balance: number;
  current_due: number;
  credit_limit: number;
  reward_points: number;
  is_walk_in: number;
}

export interface Supplier {
  id: number;
  supplier_code: string;
  name: string;
  contact_person: string;
  phone: string;
  email: string;
  address: string;
  opening_balance: number;
  current_due: number;
}

export interface SaleRecord {
  id: number;
  invoice_no: string;
  customer_id: number;
  customer_name: string;
  customer_phone?: string;
  customer_address?: string;
  customer_code?: string;
  cashier_id: number;
  cashier_name: string;
  location_id: number;
  location_name: string;
  sale_date: string;
  subtotal: number;
  discount_amount: number;
  discount_type: 'fixed' | 'percent';
  tax_rate: number;
  tax_amount: number;
  grand_total: number;
  paid_amount: number;
  due_amount: number;
  change_amount: number;
  payment_status: 'paid' | 'partial' | 'due' | 'refunded';
  status: 'completed' | 'returned' | 'partial_return' | 'cancelled';
  points_earned: number;
  points_redeemed: number;
  notes: string;
  created_at: string;
}

export interface SaleItemRecord {
  id: number;
  sale_id: number;
  product_id: number;
  variation_id: number | null;
  product_name: string;
  product_code?: string;
  barcode?: string;
  variation_value?: string | null;
  quantity: number;
  unit_price: number;
  cost_price: number;
  line_discount: number;
  total_price: number;
  returned_qty: number;
}

export interface PurchaseRecord {
  id: number;
  invoice_no: string;
  supplier_id: number;
  supplier_name: string;
  supplier_code?: string;
  user_id: number;
  user_name: string;
  location_id: number;
  location_name: string;
  purchase_date: string;
  subtotal: number;
  discount_amount: number;
  grand_total: number;
  paid_amount: number;
  due_amount: number;
  payment_status: string;
  status: string;
  notes: string;
}

export interface PaymentMethod {
  id: number;
  name: string;
  type: 'cash' | 'card' | 'bank' | 'mfs';
  account_label: string;
  is_active: number;
}

export type ModuleKey =
  | 'dashboard'
  | 'pos'
  | 'sales'
  | 'products'
  | 'categories'
  | 'units'
  | 'inventory'
  | 'purchases'
  | 'suppliers'
  | 'customers'
  | 'stock'
  | 'stock_transfers'
  | 'transactions'
  | 'staff'
  | 'attendance'
  | 'expenses'
  | 'damages'
  | 'payments'
  | 'reports'
  | 'sms'
  | 'rewards'
  | 'users'
  | 'settings'
  | 'backup';
