"use server";

import { revalidatePath } from "next/cache";
import {
  getShopProducts,
  getShopProductById,
  createShopProduct,
  updateShopProduct,
  deleteShopProduct,
  reorderShopProducts,
  getShopCategories,
  createShopCategory,
  updateShopCategory,
  deleteShopCategory,
  reorderShopCategories,
  type ShopProductRow,
  type ShopCategoryRow,
} from "@/lib/db";
import { fetchShopifyProductDetails, syncAllShopProductsInternal } from "@/lib/shopify-fetcher";
import { checkSessionAction } from "@/app/login/actions";

async function requireAdminSession() {
  const session = await checkSessionAction();
  if (!session) {
    throw new Error("Unauthorized: Please log in to manage shop products.");
  }
  return session;
}

export async function fetchShopProductsAction(activeOnly = false): Promise<ShopProductRow[]> {
  return getShopProducts(activeOnly);
}

export async function fetchShopCategoriesAction(activeOnly = false): Promise<ShopCategoryRow[]> {
  return getShopCategories(activeOnly);
}

export async function createShopCategoryAction(input: { name: string; image_url?: string }) {
  try {
    await requireAdminSession();
    if (!input.name?.trim()) {
      return { success: false as const, error: "Category name is required." };
    }
    const created = createShopCategory({
      name: input.name.trim(),
      image_url: input.image_url?.trim() || null,
      is_active: 1,
    });
    revalidatePath("/shop");
    revalidatePath("/admin/shop");
    return { success: true as const, category: created };
  } catch (err: any) {
    return { success: false as const, error: err?.message || "Failed to create category." };
  }
}

export async function updateShopCategoryAction(
  id: number,
  fields: { name?: string; image_url?: string | null; is_active?: number }
) {
  try {
    await requireAdminSession();
    const updated = updateShopCategory(id, fields);
    if (!updated) return { success: false as const, error: "Category not found." };
    revalidatePath("/shop");
    revalidatePath("/admin/shop");
    return { success: true as const, category: updated };
  } catch (err: any) {
    return { success: false as const, error: err?.message || "Failed to update category." };
  }
}

export async function deleteShopCategoryAction(id: number) {
  try {
    await requireAdminSession();
    const ok = deleteShopCategory(id);
    if (!ok) return { success: false as const, error: "Category not found." };
    revalidatePath("/shop");
    revalidatePath("/admin/shop");
    return { success: true as const };
  } catch (err: any) {
    return { success: false as const, error: err?.message || "Failed to delete category." };
  }
}

export async function reorderShopCategoriesAction(orderedIds: number[]) {
  try {
    await requireAdminSession();
    reorderShopCategories(orderedIds);
    revalidatePath("/shop");
    revalidatePath("/admin/shop");
    return { success: true as const };
  } catch (err: any) {
    return { success: false as const, error: err?.message || "Failed to reorder categories." };
  }
}

export async function addShopProductFromUrlAction(rawUrl: string, categoryId?: number | null) {
  try {
    await requireAdminSession();
    const fetched = await fetchShopifyProductDetails(rawUrl);

    const existing = getShopProducts(false).find(
      (p) => p.shopify_url.toLowerCase() === fetched.shopifyUrl.toLowerCase()
    );
    if (existing) {
      return {
        success: false,
        error: `This Shopify product is already added as "${existing.title}". Use Re-sync to refresh it.`,
      };
    }

    const created = createShopProduct({
      shopify_url: fetched.shopifyUrl,
      title: fetched.title,
      handle: fetched.handle,
      vendor: fetched.vendor,
      short_description: fetched.shortDescription,
      price: fetched.price,
      compare_at_price: fetched.compareAtPrice,
      currency: fetched.currency,
      image_url: fetched.imageUrl,
      images_json: JSON.stringify(fetched.images),
      in_stock: fetched.inStock ? 1 : 0,
      is_active: 1,
      category_id: categoryId ?? null,
    });

    revalidatePath("/shop");
    revalidatePath("/admin/shop");
    return { success: true, product: created };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to import product from Shopify URL." };
  }
}

export async function syncShopProductAction(id: number) {
  try {
    await requireAdminSession();
    const existing = getShopProductById(id);
    if (!existing) {
      return { success: false, error: "Product not found." };
    }

    const fetched = await fetchShopifyProductDetails(existing.shopify_url);
    const updated = updateShopProduct(id, {
      title: fetched.title,
      handle: fetched.handle,
      vendor: fetched.vendor,
      short_description: fetched.shortDescription,
      price: fetched.price,
      compare_at_price: fetched.compareAtPrice,
      currency: fetched.currency,
      image_url: fetched.imageUrl || existing.image_url,
      images_json: JSON.stringify(fetched.images.length > 0 ? fetched.images : JSON.parse(existing.images_json || "[]")),
      in_stock: fetched.inStock ? 1 : 0,
      last_synced_at: new Date().toISOString(),
    });

    revalidatePath("/shop");
    revalidatePath("/admin/shop");
    return { success: true, product: updated };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to sync product." };
  }
}

export async function syncAllShopProductsAction() {
  try {
    await requireAdminSession();
    const res = await syncAllShopProductsInternal();
    revalidatePath("/shop");
    revalidatePath("/admin/shop");
    return { success: true as const, ...res };
  } catch (err: any) {
    return { success: false as const, error: err?.message || "Failed to sync products." };
  }
}

export async function updateShopProductAction(
  id: number,
  fields: {
    title?: string;
    short_description?: string;
    price?: number;
    compare_at_price?: number | null;
    image_url?: string;
    in_stock?: number;
    is_active?: number;
    category_id?: number | null;
  }
) {
  try {
    await requireAdminSession();
    const updated = updateShopProduct(id, fields);
    if (!updated) {
      return { success: false, error: "Product not found." };
    }
    revalidatePath("/shop");
    revalidatePath("/admin/shop");
    return { success: true, product: updated };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to update product." };
  }
}

export async function deleteShopProductAction(id: number) {
  try {
    await requireAdminSession();
    const ok = deleteShopProduct(id);
    if (!ok) {
      return { success: false, error: "Product not found." };
    }
    revalidatePath("/shop");
    revalidatePath("/admin/shop");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to delete product." };
  }
}

export async function reorderShopProductsAction(orderedIds: number[]) {
  try {
    await requireAdminSession();
    if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
      return { success: false, error: "Invalid order list." };
    }
    reorderShopProducts(orderedIds);
    revalidatePath("/shop");
    revalidatePath("/admin/shop");
    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to reorder products." };
  }
}
