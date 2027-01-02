"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ShoppingBag,
  Plus,
  RefreshCw,
  Trash2,
  Edit3,
  ExternalLink,
  ArrowUp,
  ArrowDown,
  GripVertical,
  Eye,
  EyeOff,
  Check,
  X,
  Loader2,
  Package,
  FolderPlus,
  ImageIcon,
  Upload,
} from "lucide-react";
import {
  fetchShopProductsAction,
  addShopProductFromUrlAction,
  syncShopProductAction,
  syncAllShopProductsAction,
  updateShopProductAction,
  deleteShopProductAction,
  reorderShopProductsAction,
  fetchShopCategoriesAction,
  createShopCategoryAction,
  updateShopCategoryAction,
  deleteShopCategoryAction,
  reorderShopCategoriesAction,
} from "@/app/actions/shop";
import type { ShopProductRow, ShopCategoryRow } from "@/lib/db";

export default function AdminShopPage() {
  const [products, setProducts] = useState<ShopProductRow[]>([]);
  const [categories, setCategories] = useState<ShopCategoryRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Category creation / editing
  const [newCatName, setNewCatName] = useState("");
  const [newCatImage, setNewCatImage] = useState("");
  const [isAddingCat, setIsAddingCat] = useState(false);

  const compressImageToDataUrl = (file: File, maxDim = 800): Promise<string> =>
    new Promise((resolve, reject) => {
      if (!file.type.startsWith("image/")) {
        reject(new Error("Please choose a valid image file."));
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        reject(new Error("Image must be smaller than 10 MB."));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Failed to read image file."));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error("Invalid image file."));
        img.onload = () => {
          let w = img.width;
          let h = img.height;
          if (w > maxDim || h > maxDim) {
            if (w >= h) {
              h = Math.round((h * maxDim) / w);
              w = maxDim;
            } else {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
          }
          const canvas = document.createElement("canvas");
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(String(reader.result));
            return;
          }
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL("image/webp", 0.82);
          resolve(dataUrl.startsWith("data:image/webp") ? dataUrl : canvas.toDataURL("image/jpeg", 0.82));
        };
        img.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    });

  const handleImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    onDone: (dataUrl: string) => void
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file);
      onDone(dataUrl);
    } catch (err: any) {
      showNotice("error", err?.message || "Failed to process image.");
    }
  };
  const [editingCat, setEditingCat] = useState<ShopCategoryRow | null>(null);
  const [editCatName, setEditCatName] = useState("");
  const [editCatImage, setEditCatImage] = useState("");
  const [editCatActive, setEditCatActive] = useState(true);

  // Product creation
  const [shopifyUrl, setShopifyUrl] = useState("");
  const [newProductCatId, setNewProductCatId] = useState<string>("");
  const [isAdding, setIsAdding] = useState(false);
  const [isSyncingAll, setIsSyncingAll] = useState(false);
  const [syncingId, setSyncingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [filterCatId, setFilterCatId] = useState<string>("all");

  // Edit product modal
  const [editing, setEditing] = useState<ShopProductRow | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editPrice, setEditPrice] = useState("");
  const [editComparePrice, setEditComparePrice] = useState("");
  const [editImage, setEditImage] = useState("");
  const [editCatId, setEditCatId] = useState<string>("");
  const [editInStock, setEditInStock] = useState(true);
  const [editIsActive, setEditIsActive] = useState(true);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const loadAll = async () => {
    setIsLoading(true);
    try {
      const [prods, cats] = await Promise.all([
        fetchShopProductsAction(false),
        fetchShopCategoriesAction(false),
      ]);
      setProducts(prods || []);
      setCategories(cats || []);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const showNotice = (type: "success" | "error", text: string) => {
    setNotice({ type, text });
    setTimeout(() => {
      setNotice((curr) => (curr?.text === text ? null : curr));
    }, 5000);
  };

  // --- Category handlers ---
  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim() || isAddingCat) return;
    setIsAddingCat(true);
    try {
      const res = await createShopCategoryAction({
        name: newCatName.trim(),
        image_url: newCatImage.trim() || undefined,
      });
      if (res.success && res.category) {
        setCategories((prev) => [...prev, res.category]);
        setNewCatName("");
        setNewCatImage("");
        showNotice("success", `Created category "${res.category.name}".`);
      } else {
        showNotice("error", res.error || "Could not create category.");
      }
    } finally {
      setIsAddingCat(false);
    }
  };

  const handleSaveCategoryEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCat) return;
    const res = await updateShopCategoryAction(editingCat.id, {
      name: editCatName.trim(),
      image_url: editCatImage.trim() || null,
      is_active: editCatActive ? 1 : 0,
    });
    if (res.success && res.category) {
      setCategories((prev) => prev.map((c) => (c.id === editingCat.id ? res.category : c)));
      setEditingCat(null);
      showNotice("success", `Updated category "${res.category.name}".`);
    } else {
      showNotice("error", res.error || "Failed to update category.");
    }
  };

  const handleDeleteCategory = async (cat: ShopCategoryRow) => {
    if (!confirm(`Delete category "${cat.name}"? Products inside it will stay unassigned.`)) return;
    const res = await deleteShopCategoryAction(cat.id);
    if (res.success) {
      setCategories((prev) => prev.filter((c) => c.id !== cat.id));
      setProducts((prev) => prev.map((p) => (p.category_id === cat.id ? { ...p, category_id: null } : p)));
      if (filterCatId === String(cat.id)) setFilterCatId("all");
      showNotice("success", `Deleted category "${cat.name}".`);
    } else {
      showNotice("error", res.error || "Failed to delete category.");
    }
  };

  const handleMoveCategory = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= categories.length) return;
    const next = [...categories];
    const [moved] = next.splice(index, 1);
    next.splice(targetIdx, 0, moved);
    setCategories(next.map((c, idx) => ({ ...c, sort_order: idx })));
    await reorderShopCategoriesAction(next.map((c) => c.id));
  };

  // --- Product handlers ---
  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shopifyUrl.trim() || isAdding) return;
    setIsAdding(true);
    setNotice(null);
    try {
      const catId = newProductCatId ? Number(newProductCatId) : null;
      const res = await addShopProductFromUrlAction(shopifyUrl.trim(), catId);
      if (res.success && res.product) {
        setShopifyUrl("");
        setProducts((prev) => [...prev, res.product!]);
        showNotice("success", `Imported "${res.product.title}" from Shopify!`);
      } else {
        showNotice("error", res.error || "Could not import product.");
      }
    } finally {
      setIsAdding(false);
    }
  };

  const handleQuickCategoryChange = async (product: ShopProductRow, catVal: string) => {
    const nextCatId = catVal ? Number(catVal) : null;
    const res = await updateShopProductAction(product.id, { category_id: nextCatId });
    if (res.success && res.product) {
      setProducts((prev) => prev.map((p) => (p.id === product.id ? res.product! : p)));
    } else {
      showNotice("error", res.error || "Failed to update category.");
    }
  };

  const handleSyncOne = async (product: ShopProductRow) => {
    if (syncingId === product.id) return;
    setSyncingId(product.id);
    try {
      const res = await syncShopProductAction(product.id);
      if (res.success && res.product) {
        setProducts((prev) => prev.map((p) => (p.id === product.id ? res.product! : p)));
        showNotice("success", `Synced "${res.product.title}".`);
      } else {
        showNotice("error", res.error || "Failed to sync product.");
      }
    } finally {
      setSyncingId(null);
    }
  };

  const handleSyncAll = async () => {
    if (isSyncingAll || products.length === 0) return;
    setIsSyncingAll(true);
    try {
      const res = await syncAllShopProductsAction();
      if (res.success) {
        await loadAll();
        showNotice(
          "success",
          `Synced ${res.synced} of ${res.total} products${res.failed ? ` (${res.failed} failed)` : ""}.`
        );
      } else {
        showNotice("error", res.error || "Sync all failed.");
      }
    } finally {
      setIsSyncingAll(false);
    }
  };

  const handleToggleActive = async (product: ShopProductRow) => {
    const nextActive = product.is_active ? 0 : 1;
    const res = await updateShopProductAction(product.id, { is_active: nextActive });
    if (res.success && res.product) {
      setProducts((prev) => prev.map((p) => (p.id === product.id ? res.product! : p)));
    } else {
      showNotice("error", res.error || "Failed to toggle visibility.");
    }
  };

  const handleToggleStock = async (product: ShopProductRow) => {
    const nextStock = product.in_stock ? 0 : 1;
    const res = await updateShopProductAction(product.id, { in_stock: nextStock });
    if (res.success && res.product) {
      setProducts((prev) => prev.map((p) => (p.id === product.id ? res.product! : p)));
    } else {
      showNotice("error", res.error || "Failed to toggle stock.");
    }
  };

  const handleDelete = async (product: ShopProductRow) => {
    if (!confirm(`Delete "${product.title}" from /shop?`)) return;
    setDeletingId(product.id);
    try {
      const res = await deleteShopProductAction(product.id);
      if (res.success) {
        setProducts((prev) => prev.filter((p) => p.id !== product.id));
        showNotice("success", `Removed "${product.title}".`);
      } else {
        showNotice("error", res.error || "Failed to delete product.");
      }
    } finally {
      setDeletingId(null);
    }
  };

  const persistOrder = async (nextList: ShopProductRow[]) => {
    setProducts(nextList.map((p, idx) => ({ ...p, sort_order: idx })));
    const res = await reorderShopProductsAction(nextList.map((p) => p.id));
    if (!res.success) {
      showNotice("error", res.error || "Failed to save new order.");
      loadAll();
    }
  };

  const handleMove = async (productId: number, direction: -1 | 1) => {
    const index = products.findIndex((p) => p.id === productId);
    const targetIdx = index + direction;
    if (index === -1 || targetIdx < 0 || targetIdx >= products.length) return;
    const next = [...products];
    const [moved] = next.splice(index, 1);
    next.splice(targetIdx, 0, moved);
    await persistOrder(next);
  };

  const handleDropOn = async (targetId: number) => {
    if (draggingId === null || draggingId === targetId) {
      setDraggingId(null);
      return;
    }
    const fromIdx = products.findIndex((p) => p.id === draggingId);
    const toIdx = products.findIndex((p) => p.id === targetId);
    setDraggingId(null);
    if (fromIdx === -1 || toIdx === -1) return;
    const next = [...products];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    await persistOrder(next);
  };

  const openEditModal = (product: ShopProductRow) => {
    setEditing(product);
    setEditTitle(product.title);
    setEditDesc(product.short_description || "");
    setEditPrice(String(product.price ?? 0));
    setEditComparePrice(product.compare_at_price ? String(product.compare_at_price) : "");
    setEditImage(product.image_url || "");
    setEditCatId(product.category_id ? String(product.category_id) : "");
    setEditInStock(Boolean(product.in_stock));
    setEditIsActive(Boolean(product.is_active));
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || isSavingEdit) return;
    setIsSavingEdit(true);
    try {
      const res = await updateShopProductAction(editing.id, {
        title: editTitle.trim(),
        short_description: editDesc.trim(),
        price: Number(editPrice) || 0,
        compare_at_price: editComparePrice.trim() ? Number(editComparePrice) : null,
        image_url: editImage.trim(),
        category_id: editCatId ? Number(editCatId) : null,
        in_stock: editInStock ? 1 : 0,
        is_active: editIsActive ? 1 : 0,
      });
      if (res.success && res.product) {
        setProducts((prev) => prev.map((p) => (p.id === editing.id ? res.product! : p)));
        setEditing(null);
        showNotice("success", `Saved changes to "${res.product.title}".`);
      } else {
        showNotice("error", res.error || "Failed to save changes.");
      }
    } finally {
      setIsSavingEdit(false);
    }
  };

  const visibleProducts = products.filter((p) => {
    if (filterCatId === "all") return true;
    if (filterCatId === "uncategorized") return !p.category_id;
    return String(p.category_id) === filterCatId;
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2.5">
            <ShoppingBag className="w-6 h-6 text-[#ff5a1f]" />
            Shop Products (/shop)
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            Create categories with cover images, import Shopify products into them, and drag or use arrows to sort order.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <Link
            href="/shop"
            target="_blank"
            className="px-4 py-2 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-sm font-bold text-gray-700 inline-flex items-center gap-1.5 shadow-xs"
          >
            <ExternalLink className="w-4 h-4" />
            View /shop
          </Link>
          <button
            type="button"
            onClick={handleSyncAll}
            disabled={isSyncingAll || products.length === 0}
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold inline-flex items-center gap-1.5 shadow-xs disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isSyncingAll ? "animate-spin" : ""}`} />
            {isSyncingAll ? "Syncing All..." : "Sync All from Shopify"}
          </button>
        </div>
      </div>

      {/* Notice */}
      {notice && (
        <div
          className={`px-4 py-3 rounded-xl text-sm font-bold border ${
            notice.type === "success"
              ? "bg-emerald-50 text-emerald-800 border-emerald-200"
              : "bg-red-50 text-red-700 border-red-200"
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Categories Manager */}
      <div className="bg-white rounded-2xl border border-gray-200 p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-black text-gray-900 flex items-center gap-2">
            <FolderPlus className="w-4 h-4 text-[#ff5a1f]" />
            Categories ({categories.length})
          </h2>
          <span className="text-xs text-gray-400">Create a category, add a cover image, then assign products</span>
        </div>

        <form onSubmit={handleAddCategory} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
          <input
            type="text"
            required
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            placeholder="Category name (e.g. RC Cars, Batteries, Parts)"
            className="sm:col-span-4 rounded-xl border border-gray-300 px-3.5 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/30 focus:border-[#ff5a1f]"
          />
          <div className="sm:col-span-6 flex items-center gap-2">
            {newCatImage && (
              <img
                src={newCatImage}
                alt="Preview"
                className="w-9 h-9 rounded-lg object-cover border border-gray-200 shrink-0"
              />
            )}
            <input
              type="text"
              value={newCatImage}
              onChange={(e) => setNewCatImage(e.target.value)}
              placeholder="Paste image URL or upload →"
              className="flex-1 min-w-0 rounded-xl border border-gray-300 px-3.5 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/30 focus:border-[#ff5a1f]"
            />
            <label className="px-3 py-2 rounded-xl border border-gray-300 bg-gray-50 hover:bg-gray-100 text-xs font-bold text-gray-700 inline-flex items-center gap-1.5 cursor-pointer shrink-0">
              <Upload className="w-3.5 h-3.5" />
              <span>Upload</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleImageUpload(e, setNewCatImage)}
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={isAddingCat || !newCatName.trim()}
            className="sm:col-span-2 px-4 py-2 rounded-xl bg-[#0d1b2a] hover:bg-[#ff5a1f] text-white text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {isAddingCat ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            Add
          </button>
        </form>

        {categories.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
            {categories.map((cat, idx) => {
              const count = products.filter((p) => p.category_id === cat.id).length;
              return (
                <div
                  key={cat.id}
                  className={`flex items-center gap-3 p-2.5 rounded-xl border transition-colors ${
                    cat.is_active ? "bg-gray-50/70 border-gray-200" : "bg-gray-100/70 border-gray-200 opacity-60"
                  }`}
                >
                  <div className="w-12 h-12 rounded-lg overflow-hidden bg-white border border-gray-200 shrink-0 flex items-center justify-center">
                    {cat.image_url ? (
                      <img src={cat.image_url} alt={cat.name} className="w-full h-full object-cover" />
                    ) : (
                      <ImageIcon className="w-5 h-5 text-gray-300" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-black text-gray-900 truncate">{cat.name}</div>
                    <div className="text-[11px] font-semibold text-gray-500">
                      {count} {count === 1 ? "product" : "products"} {!cat.is_active && "• Hidden"}
                    </div>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveCategory(idx, -1)}
                      className="p-1 rounded hover:bg-gray-200 text-gray-500 disabled:opacity-25 cursor-pointer"
                      title="Move up"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === categories.length - 1}
                      onClick={() => handleMoveCategory(idx, 1)}
                      className="p-1 rounded hover:bg-gray-200 text-gray-500 disabled:opacity-25 cursor-pointer"
                      title="Move down"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingCat(cat);
                        setEditCatName(cat.name);
                        setEditCatImage(cat.image_url || "");
                        setEditCatActive(Boolean(cat.is_active));
                      }}
                      className="p-1 rounded hover:bg-orange-100 text-gray-500 hover:text-[#ff5a1f] cursor-pointer"
                      title="Edit category"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteCategory(cat)}
                      className="p-1 rounded hover:bg-red-100 text-gray-500 hover:text-red-600 cursor-pointer"
                      title="Delete category"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Add from Shopify URL */}
      <form
        onSubmit={handleAddProduct}
        className="bg-white rounded-2xl border border-gray-200 p-5 shadow-xs space-y-3"
      >
        <label className="block text-sm font-bold text-gray-800">
          Add Product from Shopify Link
        </label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="url"
            required
            value={shopifyUrl}
            onChange={(e) => setShopifyUrl(e.target.value)}
            placeholder="https://havochobby.com/products/your-rc-product"
            className="flex-1 rounded-xl border border-gray-300 px-4 py-2.5 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/30 focus:border-[#ff5a1f]"
          />
          <select
            value={newProductCatId}
            onChange={(e) => setNewProductCatId(e.target.value)}
            className="sm:w-52 rounded-xl border border-gray-300 px-3 py-2.5 text-sm font-semibold text-gray-700 bg-white focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/30 focus:border-[#ff5a1f]"
          >
            <option value="">No Category</option>
            {categories.map((c) => (
              <option key={c.id} value={String(c.id)}>
                {c.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={isAdding || !shopifyUrl.trim()}
            className="px-5 py-2.5 rounded-xl bg-[#ff5a1f] hover:bg-[#e04812] text-white font-bold text-sm inline-flex items-center justify-center gap-2 shadow-sm disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {isAdding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
            {isAdding ? "Fetching..." : "Fetch & Add Product"}
          </button>
        </div>
        <p className="text-xs text-gray-400">
          Automatically fetches title, product images, short description, price, sale price, and In Stock / Out of Stock status. Existing products <strong className="text-emerald-600">auto-sync every 30 minutes</strong> in the background.
        </p>
      </form>

      {/* Products List */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-black text-gray-800 mr-1">
              Products ({visibleProducts.length})
            </span>
            <button
              type="button"
              onClick={() => setFilterCatId("all")}
              className={`px-2.5 py-1 rounded-full text-xs font-bold cursor-pointer ${
                filterCatId === "all" ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              }`}
            >
              All
            </button>
            {categories.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setFilterCatId(String(c.id))}
                className={`px-2.5 py-1 rounded-full text-xs font-bold cursor-pointer ${
                  filterCatId === String(c.id) ? "bg-[#ff5a1f] text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                }`}
              >
                {c.name}
              </button>
            ))}
            {products.some((p) => !p.category_id) && categories.length > 0 && (
              <button
                type="button"
                onClick={() => setFilterCatId("uncategorized")}
                className={`px-2.5 py-1 rounded-full text-xs font-bold cursor-pointer ${
                  filterCatId === "uncategorized" ? "bg-amber-600 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                }`}
              >
                Unassigned
              </button>
            )}
          </div>
          <span className="text-xs text-gray-400">
            Drag rows or click ↑ ↓ to sort
          </span>
        </div>

        {isLoading ? (
          <div className="p-12 text-center text-gray-400 text-sm">Loading shop products...</div>
        ) : visibleProducts.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Package className="w-10 h-10 text-gray-300 mx-auto" />
            <p className="text-sm font-bold text-gray-600">No products in this view</p>
            <p className="text-xs text-gray-400">Paste a Shopify product URL above to add one.</p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {visibleProducts.map((product) => {
              const globalIdx = products.findIndex((p) => p.id === product.id);
              return (
                <div
                  key={product.id}
                  draggable
                  onDragStart={() => setDraggingId(product.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => handleDropOn(product.id)}
                  className={`p-4 flex flex-col lg:flex-row lg:items-center gap-4 transition-colors ${
                    draggingId === product.id ? "bg-orange-50/70 opacity-75" : "hover:bg-gray-50/70"
                  } ${!product.is_active ? "opacity-60" : ""}`}
                >
                  {/* Drag handle & Order controls */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span className="cursor-grab text-gray-400 hover:text-gray-600" title="Drag to reorder">
                      <GripVertical className="w-5 h-5" />
                    </span>
                    <span className="w-6 text-center text-xs font-black text-gray-400">#{globalIdx + 1}</span>
                    <div className="flex flex-col gap-0.5">
                      <button
                        type="button"
                        disabled={globalIdx === 0}
                        onClick={() => handleMove(product.id, -1)}
                        className="p-0.5 rounded hover:bg-gray-200 text-gray-500 disabled:opacity-25 cursor-pointer"
                        title="Move up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={globalIdx === products.length - 1}
                        onClick={() => handleMove(product.id, 1)}
                        className="p-0.5 rounded hover:bg-gray-200 text-gray-500 disabled:opacity-25 cursor-pointer"
                        title="Move down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Image */}
                  <div className="w-20 h-20 rounded-xl overflow-hidden bg-gray-100 border border-gray-200 shrink-0 flex items-center justify-center">
                    {product.image_url ? (
                      <img src={product.image_url} alt={product.title} className="w-full h-full object-cover" />
                    ) : (
                      <Package className="w-7 h-7 text-gray-300" />
                    )}
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-sm font-black text-gray-900 truncate">{product.title}</h3>
                      <button
                        type="button"
                        onClick={() => handleToggleStock(product)}
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border cursor-pointer ${
                          product.in_stock
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                            : "bg-red-50 text-red-700 border-red-200"
                        }`}
                        title="Click to toggle stock status"
                      >
                        {product.in_stock ? "In Stock" : "Out of Stock"}
                      </button>
                      {!product.is_active && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-gray-100 text-gray-500 border border-gray-200">
                          Hidden
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-500 line-clamp-2">
                      {product.short_description || "No description fetched."}
                    </p>
                    <div className="flex items-center gap-3 text-xs flex-wrap pt-0.5">
                      <span className="font-black text-[#ff5a1f]">
                        ₹{Number(product.price || 0).toLocaleString("en-IN")}
                      </span>
                      {product.compare_at_price && product.compare_at_price > product.price && (
                        <span className="text-gray-400 line-through">
                          ₹{Number(product.compare_at_price).toLocaleString("en-IN")}
                        </span>
                      )}
                      {categories.length > 0 && (
                        <select
                          value={product.category_id ? String(product.category_id) : ""}
                          onChange={(e) => handleQuickCategoryChange(product, e.target.value)}
                          className="rounded-lg border border-gray-200 bg-gray-50 px-2 py-0.5 text-[11px] font-bold text-gray-700 cursor-pointer"
                        >
                          <option value="">No Category</option>
                          {categories.map((c) => (
                            <option key={c.id} value={String(c.id)}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      )}
                      <a
                        href={product.shopify_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-blue-600 hover:underline inline-flex items-center gap-1"
                      >
                        Shopify Link <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                    <button
                      type="button"
                      onClick={() => handleSyncOne(product)}
                      disabled={syncingId === product.id}
                      className="px-2.5 py-1.5 rounded-lg border border-gray-200 bg-white hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 text-xs font-bold text-gray-600 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      title="Re-sync from Shopify"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncingId === product.id ? "animate-spin" : ""}`} />
                      Sync
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleActive(product)}
                      className="p-2 rounded-lg border border-gray-200 bg-white hover:bg-gray-100 text-gray-600 cursor-pointer"
                      title={product.is_active ? "Hide from /shop" : "Show on /shop"}
                    >
                      {product.is_active ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(product)}
                      className="p-2 rounded-lg border border-gray-200 bg-white hover:bg-orange-50 hover:text-[#ff5a1f] hover:border-orange-200 text-gray-600 cursor-pointer"
                      title="Edit product details"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(product)}
                      disabled={deletingId === product.id}
                      className="p-2 rounded-lg border border-gray-200 bg-white hover:bg-red-50 hover:text-red-600 hover:border-red-200 text-gray-600 cursor-pointer disabled:opacity-50"
                      title="Delete product"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Edit Category Modal */}
      {editingCat && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setEditingCat(null)}
        >
          <form
            onSubmit={handleSaveCategoryEdit}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl w-full max-w-md p-6 shadow-2xl border border-gray-100 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h2 className="text-lg font-black text-gray-900">Edit Category</h2>
              <button type="button" onClick={() => setEditingCat(null)} className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">Category Name</label>
                <input
                  type="text"
                  required
                  value={editCatName}
                  onChange={(e) => setEditCatName(e.target.value)}
                  className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">Cover Image</label>
                <div className="flex items-center gap-2">
                  {editCatImage && (
                    <img
                      src={editCatImage}
                      alt="Preview"
                      className="w-9 h-9 rounded-lg object-cover border border-gray-200 shrink-0"
                    />
                  )}
                  <input
                    type="text"
                    value={editCatImage}
                    onChange={(e) => setEditCatImage(e.target.value)}
                    placeholder="Paste URL or upload →"
                    className="flex-1 min-w-0 rounded-xl border border-gray-300 px-3 py-2 text-sm"
                  />
                  <label className="px-3 py-2 rounded-xl border border-gray-300 bg-gray-50 hover:bg-gray-100 text-xs font-bold text-gray-700 inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleImageUpload(e, setEditCatImage)}
                    />
                  </label>
                </div>
              </div>
              <label className="inline-flex items-center gap-2 text-sm font-bold text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editCatActive}
                  onChange={(e) => setEditCatActive(e.target.checked)}
                  className="w-4 h-4 accent-[#ff5a1f]"
                />
                Visible on /shop
              </label>
            </div>
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
              <button type="button" onClick={() => setEditingCat(null)} className="px-4 py-2 rounded-xl border border-gray-200 text-sm font-bold text-gray-600 cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-5 py-2 rounded-xl bg-[#ff5a1f] hover:bg-[#e04812] text-white text-sm font-bold cursor-pointer">
                Save Category
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Product Modal */}
      {editing && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setEditing(null)}
        >
          <form
            onSubmit={handleSaveEdit}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl w-full max-w-lg p-6 shadow-2xl border border-gray-100 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h2 className="text-lg font-black text-gray-900">Edit Product</h2>
              <button type="button" onClick={() => setEditing(null)} className="p-1 text-gray-400 hover:text-gray-700 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">Category</label>
                <select
                  value={editCatId}
                  onChange={(e) => setEditCatId(e.target.value)}
                  className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm bg-white"
                >
                  <option value="">No Category</option>
                  {categories.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">Short Description</label>
                <textarea
                  rows={3}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-600 mb-1">Price (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editPrice}
                    onChange={(e) => setEditPrice(e.target.value)}
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-600 mb-1">Compare-at Price (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={editComparePrice}
                    onChange={(e) => setEditComparePrice(e.target.value)}
                    placeholder="Optional"
                    className="w-full rounded-xl border border-gray-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-600 mb-1">Image</label>
                <div className="flex items-center gap-2">
                  {editImage && (
                    <img
                      src={editImage}
                      alt="Preview"
                      className="w-9 h-9 rounded-lg object-cover border border-gray-200 shrink-0"
                    />
                  )}
                  <input
                    type="text"
                    value={editImage}
                    onChange={(e) => setEditImage(e.target.value)}
                    placeholder="Paste URL or upload →"
                    className="flex-1 min-w-0 rounded-xl border border-gray-300 px-3 py-2 text-sm"
                  />
                  <label className="px-3 py-2 rounded-xl border border-gray-300 bg-gray-50 hover:bg-gray-100 text-xs font-bold text-gray-700 inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleImageUpload(e, setEditImage)}
                    />
                  </label>
                </div>
              </div>

              <div className="flex items-center gap-6 pt-1">
                <label className="inline-flex items-center gap-2 text-sm font-bold text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editInStock}
                    onChange={(e) => setEditInStock(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600"
                  />
                  In Stock
                </label>
                <label className="inline-flex items-center gap-2 text-sm font-bold text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editIsActive}
                    onChange={(e) => setEditIsActive(e.target.checked)}
                    className="w-4 h-4 accent-[#ff5a1f]"
                  />
                  Visible on /shop
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="px-4 py-2 rounded-xl border border-gray-200 text-sm font-bold text-gray-600 hover:bg-gray-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="px-5 py-2 rounded-xl bg-[#ff5a1f] hover:bg-[#e04812] text-white text-sm font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {isSavingEdit ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
