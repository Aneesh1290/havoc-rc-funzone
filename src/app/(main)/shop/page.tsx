"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ShoppingBag, Search, ExternalLink, Package, ArrowLeft, LayoutGrid, ChevronRight } from "lucide-react";
import { fetchShopProductsAction, fetchShopCategoriesAction } from "@/app/actions/shop";
import type { ShopProductRow, ShopCategoryRow } from "@/lib/db";

export default function ShopPage() {
  const [products, setProducts] = useState<ShopProductRow[]>([]);
  const [categories, setCategories] = useState<ShopCategoryRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [stockFilter, setStockFilter] = useState<"all" | "in_stock">("all");
  // null = show Categories overview first (when categories exist)
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | "all" | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const PRODUCTS_PER_PAGE = 4;

  useEffect(() => {
    setCurrentPage(1);
  }, [selectedCategoryId, stockFilter, searchQuery]);

  useEffect(() => {
    Promise.all([fetchShopProductsAction(true), fetchShopCategoriesAction(true)])
      .then(([prods, cats]) => {
        setProducts(prods || []);
        setCategories(cats || []);
      })
      .finally(() => setIsLoading(false));
  }, []);

  const showCategoriesOverview =
    !isLoading && categories.length > 0 && selectedCategoryId === null && !searchQuery.trim();

  const activeCategory =
    typeof selectedCategoryId === "number"
      ? categories.find((c) => c.id === selectedCategoryId) || null
      : null;

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (typeof selectedCategoryId === "number" && p.category_id !== selectedCategoryId) return false;
      if (stockFilter === "in_stock" && !p.in_stock) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        (p.short_description || "").toLowerCase().includes(q) ||
        (p.vendor || "").toLowerCase().includes(q)
      );
    });
  }, [products, searchQuery, stockFilter, selectedCategoryId]);

  const categoryBaseProducts = useMemo(() => {
    if (typeof selectedCategoryId === "number") {
      return products.filter((p) => p.category_id === selectedCategoryId);
    }
    return products;
  }, [products, selectedCategoryId]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / PRODUCTS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const pageStart = (safePage - 1) * PRODUCTS_PER_PAGE;
  const paginatedProducts = filteredProducts.slice(pageStart, pageStart + PRODUCTS_PER_PAGE);

  const goToPage = (page: number) => {
    const clamped = Math.max(1, Math.min(page, totalPages));
    setCurrentPage(clamped);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  return (
    <div className="min-h-[calc(100vh-80px)] bg-[#f8f9fa] text-[#0d1b2a] pt-4 sm:pt-5 pb-12">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {/* Hero Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="space-y-2">
            {showCategoriesOverview || categories.length === 0 ? (
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-500 hover:text-[#ff5a1f] transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Home
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setSelectedCategoryId(null);
                  setSearchQuery("");
                  setStockFilter("all");
                }}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[#ff5a1f] hover:text-[#e04812] transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Categories
              </button>
            )}

            <div className="flex items-start gap-3">
              <span className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-[#ff5a1f] text-white inline-flex items-center justify-center shadow-lg shadow-[#ff5a1f]/20 shrink-0 mt-0.5">
                <ShoppingBag className="w-5 h-5 sm:w-6 sm:h-6" />
              </span>
              <div className="space-y-1 min-w-0">
                <h1 className="text-2xl sm:text-4xl lg:text-5xl font-black font-heading tracking-tight text-[#0d1b2a] leading-tight">
                  {activeCategory
                    ? activeCategory.name
                    : selectedCategoryId === "all"
                    ? "All Products"
                    : "Havoc Hobby Shop"}
                </h1>
                <p className="text-sm sm:text-base text-gray-600 max-w-2xl">
                  {showCategoriesOverview
                    ? "Choose a category below to explore our curated RC cars, gear, and hobby essentials."
                    : "Click any product to order securely on Havoc Hobby."}
                </p>
              </div>
            </div>
          </div>

          {/* Search & Stock Filter */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full md:w-auto">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-gray-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search products..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-white border border-gray-200 text-sm font-medium text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/25 focus:border-[#ff5a1f] shadow-xs"
              />
            </div>

            {!showCategoriesOverview && (
              <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-gray-200 shadow-xs">
                <button
                  type="button"
                  onClick={() => setStockFilter("all")}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    stockFilter === "all"
                      ? "bg-[#0d1b2a] text-white shadow-xs"
                      : "text-gray-600 hover:bg-gray-100"
                  }`}
                >
                  All ({categoryBaseProducts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setStockFilter("in_stock")}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    stockFilter === "in_stock"
                      ? "bg-emerald-600 text-white shadow-xs"
                      : "text-gray-600 hover:bg-gray-100"
                  }`}
                >
                  In Stock ({categoryBaseProducts.filter((p) => p.in_stock).length})
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Loading Skeleton */}
        {isLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="bg-white rounded-3xl border border-gray-100 p-4 space-y-4 animate-pulse">
                <div className="aspect-[4/3] rounded-2xl bg-gray-100" />
                <div className="h-4 bg-gray-100 rounded w-3/4" />
                <div className="h-3 bg-gray-100 rounded w-1/2" />
              </div>
            ))}
          </div>
        ) : showCategoriesOverview ? (
          /* Premium Full-Bleed Categories Grid */
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-7">
            {categories.map((cat) => {
              const count = products.filter((p) => p.category_id === cat.id).length;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setSelectedCategoryId(cat.id);
                    setStockFilter("all");
                  }}
                  className="relative aspect-[4/3] w-full rounded-[28px] overflow-hidden text-left group cursor-pointer shadow-lg shadow-[#0d1b2a]/10 ring-1 ring-black/5 hover:ring-2 hover:ring-[#ff5a1f]/70 hover:shadow-2xl hover:shadow-[#ff5a1f]/15 hover:-translate-y-1.5 transition-all duration-500 bg-[#0d1b2a]"
                >
                  {cat.image_url ? (
                    <img
                      src={cat.image_url}
                      alt={cat.name}
                      className="absolute inset-0 w-full h-full object-cover group-hover:scale-110 transition-transform duration-700 ease-out"
                    />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#16263a] to-[#0d1b2a]">
                      <Package className="w-16 h-16 text-white/20" />
                    </div>
                  )}

                  {/* Rich cinematic gradient overlay */}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#09121d]/95 via-[#09121d]/30 to-[#09121d]/10 group-hover:from-[#09121d]/90 transition-colors duration-500" />
                  <div className="absolute inset-0 bg-gradient-to-tr from-[#ff5a1f]/15 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500" />

                  {/* Top frosted count pill */}
                  <div className="absolute top-4 left-4">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 backdrop-blur-md border border-white/20 text-[11px] font-black uppercase tracking-wider text-white shadow-sm">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#ff5a1f]" />
                      {count} {count === 1 ? "Item" : "Items"}
                    </span>
                  </div>

                  {/* Bottom title + action cue */}
                  <div className="absolute inset-x-0 bottom-0 p-6 flex items-end justify-between gap-4">
                    <div className="min-w-0">
                      <h2 className="text-2xl sm:text-3xl font-black font-heading tracking-tight text-white drop-shadow-sm truncate">
                        {cat.name}
                      </h2>
                      <p className="text-xs font-bold uppercase tracking-widest text-orange-300/90 mt-1 flex items-center gap-1">
                        Explore Collection
                      </p>
                    </div>
                    <span className="w-11 h-11 rounded-full bg-white/15 backdrop-blur-md border border-white/25 text-white group-hover:bg-[#ff5a1f] group-hover:border-[#ff5a1f] group-hover:scale-110 inline-flex items-center justify-center transition-all duration-300 shrink-0 shadow-lg">
                      <ChevronRight className="w-5 h-5" />
                    </span>
                  </div>
                </button>
              );
            })}

            {/* View All Products — matching dark showroom card */}
            <button
              type="button"
              onClick={() => {
                setSelectedCategoryId("all");
                setStockFilter("all");
              }}
              className="relative aspect-[4/3] w-full rounded-[28px] overflow-hidden text-left group cursor-pointer shadow-lg shadow-[#0d1b2a]/15 ring-1 ring-white/10 hover:ring-2 hover:ring-[#ff5a1f]/70 hover:shadow-2xl hover:shadow-[#ff5a1f]/20 hover:-translate-y-1.5 transition-all duration-500 bg-gradient-to-br from-[#13253a] via-[#0d1b2a] to-[#08101a]"
            >
              {/* Subtle orange radial accent glow */}
              <div className="absolute -top-12 -right-12 w-56 h-56 rounded-full bg-[#ff5a1f]/20 blur-3xl group-hover:bg-[#ff5a1f]/35 transition-colors duration-500" />
              <div className="absolute -bottom-16 -left-16 w-48 h-48 rounded-full bg-blue-500/10 blur-3xl" />

              {/* Centered icon emblem */}
              <div className="absolute inset-0 flex items-center justify-center pb-10">
                <div className="w-20 h-20 rounded-3xl bg-white/5 border border-white/10 backdrop-blur-sm flex items-center justify-center group-hover:scale-110 group-hover:border-[#ff5a1f]/40 group-hover:bg-[#ff5a1f]/10 transition-all duration-500 shadow-inner">
                  <LayoutGrid className="w-10 h-10 text-[#ff5a1f]" />
                </div>
              </div>

              {/* Top frosted count pill */}
              <div className="absolute top-4 left-4">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 backdrop-blur-md border border-white/15 text-[11px] font-black uppercase tracking-wider text-white">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  {products.length} {products.length === 1 ? "Total" : "Total"}
                </span>
              </div>

              {/* Bottom title + action cue */}
              <div className="absolute inset-x-0 bottom-0 p-6 flex items-end justify-between gap-4">
                <div>
                  <h2 className="text-2xl sm:text-3xl font-black font-heading tracking-tight text-white">
                    All Products
                  </h2>
                  <p className="text-xs font-bold uppercase tracking-widest text-gray-300 mt-1">
                    Browse Everything
                  </p>
                </div>
                <span className="w-11 h-11 rounded-full bg-white/10 backdrop-blur-md border border-white/20 text-white group-hover:bg-[#ff5a1f] group-hover:border-[#ff5a1f] group-hover:scale-110 inline-flex items-center justify-center transition-all duration-300 shrink-0 shadow-lg">
                  <ChevronRight className="w-5 h-5" />
                </span>
              </div>
            </button>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="bg-white rounded-3xl border border-gray-100 p-14 text-center space-y-3 shadow-xs">
            <Package className="w-12 h-12 text-gray-300 mx-auto" />
            <h2 className="text-lg font-black text-gray-800">
              {products.length === 0 ? "Shop is coming soon!" : "No items in this category yet"}
            </h2>
            <p className="text-sm text-gray-500 max-w-md mx-auto">
              {products.length === 0
                ? "We're curating awesome RC gear right now. Check back shortly!"
                : "Try searching or go back to browse other categories."}
            </p>
          </div>
        ) : (
          /* Product Grid (inside selected category or All Products / search) */
          <div className="space-y-8">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {paginatedProducts.map((product) => {
              const hasSale =
                product.compare_at_price !== null &&
                product.compare_at_price !== undefined &&
                product.compare_at_price > product.price &&
                product.price > 0;
              const discountPct = hasSale
                ? Math.round(((product.compare_at_price! - product.price) / product.compare_at_price!) * 100)
                : 0;

              return (
                <div
                  key={product.id}
                  className="bg-white rounded-3xl border border-gray-100 overflow-hidden shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all duration-300 flex flex-col group"
                >
                  {/* Image */}
                  <div className="relative aspect-square bg-gray-50 overflow-hidden">
                    {product.image_url ? (
                      <img
                        src={product.image_url}
                        alt={product.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <Package className="w-12 h-12 text-gray-300" />
                      </div>
                    )}

                    {/* Stock Badge */}
                    <span
                      className={`absolute top-3 left-3 px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider shadow-xs border ${
                        product.in_stock
                          ? "bg-emerald-50/95 text-emerald-700 border-emerald-200 backdrop-blur-xs"
                          : "bg-red-50/95 text-red-700 border-red-200 backdrop-blur-xs"
                      }`}
                    >
                      {product.in_stock ? "In Stock" : "Out of Stock"}
                    </span>

                    {/* Sale Badge */}
                    {hasSale && discountPct > 0 && (
                      <span className="absolute top-3 right-3 px-2 py-1 rounded-full text-[10px] font-black uppercase bg-[#ff5a1f] text-white shadow-sm">
                        -{discountPct}%
                      </span>
                    )}
                  </div>

                  {/* Content */}
                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div className="space-y-1.5">
                      {product.vendor && (
                        <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">
                          {product.vendor}
                        </p>
                      )}
                      <h2 className="text-base font-black text-[#0d1b2a] line-clamp-2 leading-snug group-hover:text-[#ff5a1f] transition-colors">
                        {product.title}
                      </h2>
                      {product.short_description && (
                        <p className="text-xs text-gray-500 line-clamp-3 leading-relaxed">
                          {product.short_description}
                        </p>
                      )}
                    </div>

                    <div className="space-y-3 pt-2 border-t border-gray-100">
                      <div className="flex items-baseline gap-2">
                        <span className="text-xl font-black text-[#0d1b2a]">
                          ₹{Number(product.price || 0).toLocaleString("en-IN")}
                        </span>
                        {hasSale && (
                          <span className="text-xs font-bold text-gray-400 line-through">
                            ₹{Number(product.compare_at_price).toLocaleString("en-IN")}
                          </span>
                        )}
                      </div>

                      <a
                        href={product.shopify_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`w-full py-2.5 px-4 rounded-xl text-xs font-black uppercase tracking-wider inline-flex items-center justify-center gap-2 transition-all ${
                          product.in_stock
                            ? "bg-[#ff5a1f] hover:bg-[#e04812] text-white shadow-md shadow-[#ff5a1f]/20"
                            : "bg-gray-100 hover:bg-gray-200 text-gray-600"
                        }`}
                      >
                        <span>{product.in_stock ? "Buy Now" : "View Product"}</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-gray-200/80">
              <p className="text-xs font-semibold text-gray-500">
                Showing {pageStart + 1}–{Math.min(pageStart + PRODUCTS_PER_PAGE, filteredProducts.length)} of {filteredProducts.length} products
              </p>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage === 1}
                  onClick={() => goToPage(safePage - 1)}
                  className="px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-xs font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  ← Prev
                </button>
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                  <button
                    key={pageNum}
                    type="button"
                    onClick={() => goToPage(pageNum)}
                    className={`w-9 h-9 rounded-xl text-xs font-black transition-all cursor-pointer ${
                      pageNum === safePage
                        ? "bg-[#ff5a1f] text-white shadow-md shadow-[#ff5a1f]/20"
                        : "bg-white border border-gray-200 text-gray-700 hover:bg-gray-50"
                    }`}
                  >
                    {pageNum}
                  </button>
                ))}
                <button
                  type="button"
                  disabled={safePage === totalPages}
                  onClick={() => goToPage(safePage + 1)}
                  className="px-3.5 py-2 rounded-xl border border-gray-200 bg-white text-xs font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  Next →
                </button>
              </div>
            </div>
          )}
          </div>
        )}
      </div>
    </div>
  );
}
