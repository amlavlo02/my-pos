import { useCallback, useEffect, useMemo, useState } from 'react';
import { Edit2, Layers, Plus, Printer, Search, Trash2, Upload } from 'lucide-react';
import type { Category, Product, ProductVariation, Subcategory, Unit } from '../types';
import { apiRequest } from '../utils/apiClient';
import { formatCurrency } from '../utils/posCalculations';
import { BarcodeGraphic } from './BarcodeGraphic';

export function CatalogModule({
  activeTabInitial,
  settings,
}: {
  activeTabInitial: 'products' | 'categories' | 'units';
  settings: Record<string, string>;
}) {
  const cur = settings.currency_symbol || '৳';
  const [tab, setTab] = useState<'products' | 'categories' | 'units'>(activeTabInitial);
  useEffect(() => {
    setTab(activeTabInitial);
  }, [activeTabInitial]);

  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [subcategories, setSubcategories] = useState<Subcategory[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkAdj, setBulkAdj] = useState('0');
  const [error, setError] = useState('');

  // Product Form Modal
  const [editingProduct, setEditingProduct] = useState<Partial<Product> | null>(null);
  const [prodVariations, setProdVariations] = useState<ProductVariation[]>([]);
  const [barcodePrintProduct, setBarcodePrintProduct] = useState<Product | null>(null);

  // Category Form Modal
  const [editingCategory, setEditingCategory] = useState<Partial<Category> & { subcategoryName?: string } | null>(null);
  const [viewCatProducts, setViewCatProducts] = useState<Category | null>(null);

  // Unit Form Modal
  const [editingUnit, setEditingUnit] = useState<Partial<Unit> | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [pRes, cRes, uRes] = await Promise.all([
        apiRequest<{ products: Product[] }>('/api/products'),
        apiRequest<{ categories: Category[]; subcategories: Subcategory[] }>('/api/categories'),
        apiRequest<{ units: Unit[] }>('/api/units'),
      ]);
      setProducts(pRes.products);
      setCategories(cRes.categories);
      setSubcategories(cRes.subcategories);
      setUnits(uRes.units);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load catalog.');
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const uploadImageFile = async (file: File): Promise<string> => {
    const reader = new FileReader();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('Failed to read image file'));
      reader.readAsDataURL(file);
    });
    const res = await apiRequest<{ url: string }>('/api/upload-image', {
      method: 'POST',
      body: JSON.stringify({ dataUrl }),
    });
    return res.url;
  };

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.product_code.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.category_name.toLowerCase().includes(q),
    );
  }, [products, search]);

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    setError('');
    try {
      const payload = {
        productCode: editingProduct.product_code,
        barcode: editingProduct.barcode,
        name: editingProduct.name,
        nameBn: editingProduct.name_bn,
        categoryId: editingProduct.category_id || categories[0]?.id,
        subcategoryId: editingProduct.subcategory_id || null,
        unitId: editingProduct.unit_id || units[0]?.id,
        purchasePrice: Number(editingProduct.purchase_price || 0),
        sellingPrice: Number(editingProduct.selling_price || 0),
        minStock: Number(editingProduct.min_stock ?? 5),
        currentStock: Number(editingProduct.current_stock ?? 0),
        imageUrl: editingProduct.image_url || '',
        description: editingProduct.description || '',
        status: editingProduct.status || 'active',
        variations: prodVariations.map((v) => ({
          id: v.id,
          variationType: v.variation_type,
          variationValue: v.variation_value,
          barcode: v.barcode,
          purchasePrice: v.purchase_price,
          sellingPrice: v.selling_price,
          stock: v.stock,
        })),
      };
      if (editingProduct.id) {
        await apiRequest(`/api/products/${editingProduct.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiRequest('/api/products', { method: 'POST', body: JSON.stringify(payload) });
      }
      setEditingProduct(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save product.');
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCategory) return;
    try {
      const payload = {
        name: editingCategory.name,
        nameBn: editingCategory.name_bn,
        description: editingCategory.description,
        imageUrl: editingCategory.image_url,
        status: editingCategory.status || 'active',
        subcategoryName: editingCategory.subcategoryName,
      };
      if (editingCategory.id) {
        await apiRequest(`/api/categories/${editingCategory.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiRequest('/api/categories', { method: 'POST', body: JSON.stringify(payload) });
      }
      setEditingCategory(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save category.');
    }
  };

  const handleSaveUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUnit) return;
    try {
      const payload = {
        name: editingUnit.name,
        shortName: editingUnit.short_name,
        baseUnit: editingUnit.base_unit,
        multiplier: Number(editingUnit.multiplier || 1),
        status: editingUnit.status || 'active',
      };
      if (editingUnit.id) {
        await apiRequest(`/api/units/${editingUnit.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiRequest('/api/units', { method: 'POST', body: JSON.stringify(payload) });
      }
      setEditingUnit(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save unit.');
    }
  };

  const handleBulkAction = async (status?: 'active' | 'inactive') => {
    if (selectedIds.length === 0) return;
    try {
      await apiRequest('/api/products/bulk-update', {
        method: 'POST',
        body: JSON.stringify({
          productIds: selectedIds,
          status,
          priceAdjustmentPercent: Number(bulkAdj || 0),
        }),
      });
      setSelectedIds([]);
      setBulkAdj('0');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk update failed.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setTab('products')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${tab === 'products' ? 'bg-white text-slate-900' : 'text-slate-600'}`}
          >
            Products & Variations ({products.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('categories')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${tab === 'categories' ? 'bg-white text-slate-900' : 'text-slate-600'}`}
          >
            Categories ({categories.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('units')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md ${tab === 'units' ? 'bg-white text-slate-900' : 'text-slate-600'}`}
          >
            Dynamic Units ({units.length})
          </button>
        </div>

        {tab === 'products' && (
          <button
            type="button"
            onClick={() => {
              setEditingProduct({
                product_code: `PRD-${Date.now().toString().slice(-4)}`,
                barcode: `89411${Date.now().toString().slice(-8)}`,
                category_id: categories[0]?.id,
                unit_id: units[0]?.id,
                purchase_price: 0,
                selling_price: 0,
                min_stock: 5,
                current_stock: 0,
                status: 'active',
              });
              setProdVariations([]);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Product
          </button>
        )}
        {tab === 'categories' && (
          <button
            type="button"
            onClick={() => setEditingCategory({ name: '', name_bn: '', description: '', status: 'active' })}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Category
          </button>
        )}
        {tab === 'units' && (
          <button
            type="button"
            onClick={() => setEditingUnit({ name: '', short_name: '', base_unit: 'Piece', multiplier: 1, status: 'active' })}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Unit
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="p-3 text-xs bg-red-50 border border-red-200 text-red-700 rounded-lg">
          {error}
        </div>
      )}

      {tab === 'products' && (
        <div className="space-y-3">
          <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search products by name, code, barcode, or category..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            {selectedIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-slate-700">{selectedIds.length} selected:</span>
                <input
                  type="number"
                  value={bulkAdj}
                  onChange={(e) => setBulkAdj(e.target.value)}
                  placeholder="Price % e.g. 5"
                  aria-label="Bulk price percentage adjustment"
                  className="w-24 px-2 py-1.5 border border-slate-300 rounded font-mono-num"
                />
                <button
                  type="button"
                  onClick={() => void handleBulkAction()}
                  className="px-2.5 py-1.5 bg-slate-900 text-white rounded font-medium"
                >
                  Apply Price %
                </button>
                <button
                  type="button"
                  onClick={() => void handleBulkAction('active')}
                  className="px-2.5 py-1.5 border border-emerald-300 text-emerald-800 rounded"
                >
                  Activate
                </button>
                <button
                  type="button"
                  onClick={() => void handleBulkAction('inactive')}
                  className="px-2.5 py-1.5 border border-amber-300 text-amber-800 rounded"
                >
                  Deactivate
                </button>
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-3 px-3">
                      <input
                        type="checkbox"
                        aria-label="Select all products"
                        checked={filteredProducts.length > 0 && selectedIds.length === filteredProducts.length}
                        onChange={(e) =>
                          setSelectedIds(e.target.checked ? filteredProducts.map((p) => p.id) : [])
                        }
                      />
                    </th>
                    <th className="py-3 px-3 font-semibold">Product</th>
                    <th className="py-3 px-3 font-semibold">Code / Barcode</th>
                    <th className="py-3 px-3 font-semibold">Category / Unit</th>
                    <th className="py-3 px-3 font-semibold text-right">Purchase</th>
                    <th className="py-3 px-3 font-semibold text-right">Selling</th>
                    <th className="py-3 px-3 font-semibold text-right">Stock</th>
                    <th className="py-3 px-3 font-semibold">Status</th>
                    <th className="py-3 px-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredProducts.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3">
                        <input
                          type="checkbox"
                          aria-label={`Select ${p.name}`}
                          checked={selectedIds.includes(p.id)}
                          onChange={(e) =>
                            setSelectedIds((prev) =>
                              e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id),
                            )
                          }
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2.5">
                          {p.image_url ? (
                            <img
                              src={p.image_url}
                              alt={p.name}
                              referrerPolicy="no-referrer"
                              className="w-9 h-9 rounded object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-[10px] font-mono-num text-slate-500 shrink-0">
                              SKU
                            </div>
                          )}
                          <div>
                            <div className="font-semibold text-slate-900">{p.name}</div>
                            {p.variations.length > 0 && (
                              <div className="text-[11px] text-slate-500">{p.variations.length} variations</div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono-num">
                        <div className="text-slate-900">{p.product_code}</div>
                        <div className="text-[11px] text-slate-500">{p.barcode}</div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="text-slate-800">{p.category_name}</div>
                        <div className="text-[11px] text-slate-500">{p.unit_name} ({p.unit_short})</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num">{formatCurrency(p.purchase_price, cur)}</td>
                      <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-emerald-700">{formatCurrency(p.selling_price, cur)}</td>
                      <td className={`py-2.5 px-3 text-right font-mono-num font-semibold ${p.current_stock <= 0 ? 'text-red-700' : p.current_stock <= p.min_stock ? 'text-amber-700' : 'text-slate-900'}`}>
                        {p.current_stock} {p.unit_short}
                      </td>
                      <td className="py-2.5 px-3 capitalize text-slate-700">{p.status}</td>
                      <td className="py-2.5 px-3 text-right space-x-1 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setBarcodePrintProduct(p)}
                          aria-label={`Print barcode for ${p.name}`}
                          className="inline-flex items-center gap-1 px-2 py-1 border border-slate-300 rounded hover:bg-slate-100"
                        >
                          <Printer className="w-3 h-3" />
                          Barcode
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingProduct(p);
                            setProdVariations(p.variations || []);
                          }}
                          aria-label={`Edit ${p.name}`}
                          className="inline-flex items-center gap-1 px-2 py-1 border border-slate-300 rounded hover:bg-slate-100"
                        >
                          <Edit2 className="w-3 h-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/products/${p.id}`, { method: 'DELETE' });
                            await loadAll();
                          }}
                          aria-label={`Delete ${p.name}`}
                          className="inline-flex items-center gap-1 px-2 py-1 border border-red-200 text-red-700 rounded hover:bg-red-50"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'categories' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {categories.map((cat) => (
            <div key={cat.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
              <div className="h-32 bg-slate-100 overflow-hidden">
                {cat.image_url ? (
                  <img src={cat.image_url} alt={cat.name} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-slate-400">
                    <Layers className="w-8 h-8" />
                  </div>
                )}
              </div>
              <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-slate-900">{cat.name}</h3>
                    <span className="text-xs capitalize text-slate-500">{cat.status}</span>
                  </div>
                  {cat.name_bn && <div className="text-xs text-slate-500">{cat.name_bn}</div>}
                  <p className="text-xs text-slate-600 mt-1">{cat.description || 'No description'}</p>
                </div>
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                  <span className="font-mono-num text-slate-700">
                    {cat.product_count ?? 0} products · {formatCurrency(cat.total_sales_amount ?? 0, cur)} sales
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => setViewCatProducts(cat)}
                      className="px-2 py-1 border border-slate-300 rounded hover:bg-slate-50"
                    >
                      Products
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingCategory(cat)}
                      className="px-2 py-1 border border-slate-300 rounded hover:bg-slate-50"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiRequest(`/api/categories/${cat.id}`, { method: 'DELETE' });
                          await loadAll();
                        } catch (err) {
                          setError(err instanceof Error ? err.message : 'Cannot delete category.');
                        }
                      }}
                      className="px-2 py-1 border border-red-200 text-red-700 rounded hover:bg-red-50"
                    >
                      Del
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'units' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-3 px-4 font-semibold">Unit Name</th>
                <th className="py-3 px-4 font-semibold">Short</th>
                <th className="py-3 px-4 font-semibold">Base Unit</th>
                <th className="py-3 px-4 font-semibold text-right">Multiplier</th>
                <th className="py-3 px-4 font-semibold">Status</th>
                <th className="py-3 px-4 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {units.map((u) => (
                <tr key={u.id}>
                  <td className="py-3 px-4 font-semibold text-slate-900">{u.name}</td>
                  <td className="py-3 px-4 font-mono-num">{u.short_name}</td>
                  <td className="py-3 px-4 text-slate-600">{u.base_unit}</td>
                  <td className="py-3 px-4 text-right font-mono-num">{u.multiplier}</td>
                  <td className="py-3 px-4 capitalize">{u.status}</td>
                  <td className="py-3 px-4 text-right space-x-2">
                    <button
                      type="button"
                      onClick={() => setEditingUnit(u)}
                      className="px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-50"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/units/${u.id}`, {
                          method: 'PUT',
                          body: JSON.stringify({ status: u.status === 'active' ? 'inactive' : 'active' }),
                        });
                        await loadAll();
                      }}
                      className="px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-50"
                    >
                      {u.status === 'active' ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Product Modal */}
      {editingProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <form onSubmit={handleSaveProduct} className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full p-6 space-y-4 my-6">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-base font-bold text-slate-900">
                {editingProduct.id ? 'Edit Product' : 'Add New Product'}
              </h3>
              <button type="button" onClick={() => setEditingProduct(null)} className="text-xs text-slate-500">Close</button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Product Name *</label>
                <input
                  type="text"
                  required
                  value={editingProduct.name || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Bangla Name</label>
                <input
                  type="text"
                  value={editingProduct.name_bn || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, name_bn: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Product Code *</label>
                <input
                  type="text"
                  required
                  value={editingProduct.product_code || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, product_code: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Barcode *</label>
                <input
                  type="text"
                  required
                  value={editingProduct.barcode || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, barcode: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Category *</label>
                <select
                  value={editingProduct.category_id || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, category_id: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Unit *</label>
                <select
                  value={editingProduct.unit_id || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, unit_id: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  {units.filter((u) => u.status === 'active').map((u) => (
                    <option key={u.id} value={u.id}>{u.name} ({u.short_name})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Subcategory</label>
                <select
                  value={editingProduct.subcategory_id || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, subcategory_id: e.target.value ? Number(e.target.value) : null })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">None</option>
                  {subcategories
                    .filter((s) => s.category_id === (editingProduct.category_id || categories[0]?.id))
                    .map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Status</label>
                <select
                  value={editingProduct.status || 'active'}
                  onChange={(e) => setEditingProduct({ ...editingProduct, status: e.target.value as 'active' | 'inactive' })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Purchase Price ({cur})</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={editingProduct.purchase_price ?? 0}
                  onChange={(e) => setEditingProduct({ ...editingProduct, purchase_price: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Selling Price ({cur})</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={editingProduct.selling_price ?? 0}
                  onChange={(e) => setEditingProduct({ ...editingProduct, selling_price: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Minimum Stock Alert</label>
                <input
                  type="number"
                  min={0}
                  value={editingProduct.min_stock ?? 5}
                  onChange={(e) => setEditingProduct({ ...editingProduct, min_stock: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
              {!editingProduct.id && (
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Opening Stock</label>
                  <input
                    type="number"
                    min={0}
                    value={editingProduct.current_stock ?? 0}
                    onChange={(e) => setEditingProduct({ ...editingProduct, current_stock: Number(e.target.value) })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                  />
                </div>
              )}
            </div>

            <div className="text-xs space-y-1">
              <label className="block font-medium text-slate-700">Product Image Upload</label>
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 rounded-lg cursor-pointer hover:bg-slate-50">
                  <Upload className="w-3.5 h-3.5" />
                  Upload File
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const url = await uploadImageFile(file);
                      setEditingProduct({ ...editingProduct, image_url: url });
                    }}
                  />
                </label>
                {editingProduct.image_url && <span className="text-emerald-700 truncate max-w-xs">{editingProduct.image_url}</span>}
              </div>
            </div>

            <div className="text-xs">
              <label className="block font-medium text-slate-700 mb-1">Description</label>
              <textarea
                rows={2}
                value={editingProduct.description || ''}
                onChange={(e) => setEditingProduct({ ...editingProduct, description: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>

            {/* Product Variations */}
            <div className="border-t border-slate-200 pt-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-800">Product Variations (Size, Color, Weight, Packaging)</span>
                <button
                  type="button"
                  onClick={() =>
                    setProdVariations((prev) => [
                      ...prev,
                      {
                        variation_type: 'Size',
                        variation_value: '',
                        barcode: `${editingProduct.barcode || 'VAR'}-${prev.length + 1}`,
                        purchase_price: Number(editingProduct.purchase_price || 0),
                        selling_price: Number(editingProduct.selling_price || 0),
                        stock: 0,
                      },
                    ])
                  }
                  className="text-emerald-700 font-semibold hover:underline"
                >
                  + Add Variation
                </button>
              </div>
              {prodVariations.map((v, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                  <input
                    placeholder="Type (Size)"
                    value={v.variation_type}
                    onChange={(e) => setProdVariations((p) => p.map((r, i) => (i === idx ? { ...r, variation_type: e.target.value } : r)))}
                    className="col-span-2 px-2 py-1 border border-slate-300 rounded"
                  />
                  <input
                    placeholder="Value (500ml)"
                    value={v.variation_value}
                    onChange={(e) => setProdVariations((p) => p.map((r, i) => (i === idx ? { ...r, variation_value: e.target.value } : r)))}
                    className="col-span-3 px-2 py-1 border border-slate-300 rounded"
                  />
                  <input
                    placeholder="Barcode"
                    value={v.barcode}
                    onChange={(e) => setProdVariations((p) => p.map((r, i) => (i === idx ? { ...r, barcode: e.target.value } : r)))}
                    className="col-span-3 px-2 py-1 border border-slate-300 rounded font-mono-num"
                  />
                  <input
                    type="number"
                    placeholder="Price"
                    value={v.selling_price}
                    onChange={(e) => setProdVariations((p) => p.map((r, i) => (i === idx ? { ...r, selling_price: Number(e.target.value) } : r)))}
                    className="col-span-2 px-2 py-1 border border-slate-300 rounded font-mono-num"
                  />
                  <input
                    type="number"
                    placeholder="Stock"
                    value={v.stock}
                    onChange={(e) => setProdVariations((p) => p.map((r, i) => (i === idx ? { ...r, stock: Number(e.target.value) } : r)))}
                    className="col-span-1 px-2 py-1 border border-slate-300 rounded font-mono-num"
                  />
                  <button
                    type="button"
                    onClick={() => setProdVariations((p) => p.filter((_, i) => i !== idx))}
                    className="col-span-1 text-red-600 text-center"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingProduct(null)} className="px-4 py-2 text-xs border border-slate-300 rounded-lg">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800">
                Save Product
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Printable Barcode Modal */}
      {barcodePrintProduct && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-4">
            <div className="no-print flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">Barcode Label · {barcodePrintProduct.name}</h3>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="px-3 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg"
                >
                  Print Labels
                </button>
                <button type="button" onClick={() => setBarcodePrintProduct(null)} className="text-xs text-slate-600">
                  Close
                </button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="border border-dashed border-slate-300 p-3 rounded text-center space-y-1">
                  <div className="text-xs font-bold text-slate-900 truncate">{barcodePrintProduct.name}</div>
                  <div className="text-xs font-mono-num font-semibold text-emerald-700">
                    {formatCurrency(barcodePrintProduct.selling_price, cur)}
                  </div>
                  <BarcodeGraphic code={barcodePrintProduct.barcode} height={32} />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Category Modal */}
      {editingCategory && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={handleSaveCategory} className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-3 text-xs">
            <h3 className="text-base font-bold text-slate-900">{editingCategory.id ? 'Edit Category' : 'Add Category'}</h3>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Category Name *</label>
              <input
                type="text"
                required
                value={editingCategory.name || ''}
                onChange={(e) => setEditingCategory({ ...editingCategory, name: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Bangla Name</label>
              <input
                type="text"
                value={editingCategory.name_bn || ''}
                onChange={(e) => setEditingCategory({ ...editingCategory, name_bn: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Add Subcategory (optional)</label>
              <input
                type="text"
                value={editingCategory.subcategoryName || ''}
                onChange={(e) => setEditingCategory({ ...editingCategory, subcategoryName: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Description</label>
              <textarea
                rows={2}
                value={editingCategory.description || ''}
                onChange={(e) => setEditingCategory({ ...editingCategory, description: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Status</label>
              <select
                value={editingCategory.status || 'active'}
                onChange={(e) => setEditingCategory({ ...editingCategory, status: e.target.value as 'active' | 'inactive' })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingCategory(null)} className="px-4 py-2 border border-slate-300 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 font-semibold bg-emerald-700 text-white rounded-lg">Save Category</button>
            </div>
          </form>
        </div>
      )}

      {/* Category Products Drawer */}
      {viewCatProducts && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h3 className="text-sm font-bold text-slate-900">Products in {viewCatProducts.name}</h3>
              <button type="button" onClick={() => setViewCatProducts(null)} className="text-xs text-slate-500">Close</button>
            </div>
            <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
              {products.filter((p) => p.category_id === viewCatProducts.id).map((p) => (
                <div key={p.id} className="flex justify-between p-2.5 border border-slate-200 rounded-lg">
                  <span className="font-medium text-slate-900">{p.name}</span>
                  <span className="font-mono-num text-slate-600">{p.current_stock} {p.unit_short} · {formatCurrency(p.selling_price, cur)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Unit Modal */}
      {editingUnit && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <form onSubmit={handleSaveUnit} className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 space-y-3 text-xs">
            <h3 className="text-base font-bold text-slate-900">{editingUnit.id ? 'Edit Unit' : 'Add Dynamic Unit'}</h3>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Unit Name *</label>
              <input
                type="text"
                required
                value={editingUnit.name || ''}
                onChange={(e) => setEditingUnit({ ...editingUnit, name: e.target.value })}
                placeholder="e.g. Carton, Dozen, Kg"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Short Name *</label>
                <input
                  type="text"
                  required
                  value={editingUnit.short_name || ''}
                  onChange={(e) => setEditingUnit({ ...editingUnit, short_name: e.target.value })}
                  placeholder="Ctn"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Multiplier</label>
                <input
                  type="number"
                  step="0.01"
                  value={editingUnit.multiplier ?? 1}
                  onChange={(e) => setEditingUnit({ ...editingUnit, multiplier: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono-num"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Base Unit</label>
              <input
                type="text"
                value={editingUnit.base_unit || ''}
                onChange={(e) => setEditingUnit({ ...editingUnit, base_unit: e.target.value })}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingUnit(null)} className="px-4 py-2 border border-slate-300 rounded-lg">Cancel</button>
              <button type="submit" className="px-4 py-2 font-semibold bg-emerald-700 text-white rounded-lg">Save Unit</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
