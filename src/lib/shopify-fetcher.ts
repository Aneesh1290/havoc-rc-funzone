export interface FetchedShopifyProduct {
  shopifyUrl: string;
  title: string;
  handle: string;
  vendor: string;
  shortDescription: string;
  price: number;
  compareAtPrice: number | null;
  currency: string;
  imageUrl: string;
  images: string[];
  inStock: boolean;
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/p>|<\/div>|<\/li>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function truncateDescription(text: string, maxLen = 180): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen);
  const lastSpace = sliced.lastIndexOf(" ");
  return (lastSpace > 80 ? sliced.slice(0, lastSpace) : sliced).trim() + "…";
}

function normalizeShopifyProductUrl(rawUrl: string): { cleanUrl: string; origin: string; handle: string } {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed) {
    throw new Error("Please enter a valid Shopify product URL.");
  }
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withProto);
  } catch {
    throw new Error("Invalid URL format. Example: https://havochobby.com/products/product-name");
  }

  const match = parsed.pathname.match(/\/products\/([^/?#]+)/i);
  if (!match || !match[1]) {
    throw new Error("URL must be a Shopify product link containing /products/<handle>.");
  }

  const handle = match[1].replace(/\.json$/i, "").replace(/\.js$/i, "");
  const cleanUrl = `${parsed.origin}/products/${handle}`;
  return { cleanUrl, origin: parsed.origin, handle };
}

async function fetchWithTimeout(url: string, timeoutMs = 12000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        Accept: "application/json,text/html;q=0.9,*/*;q=0.8",
      },
      cache: "no-store",
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchShopifyProductDetails(rawUrl: string): Promise<FetchedShopifyProduct> {
  const { cleanUrl, origin, handle } = normalizeShopifyProductUrl(rawUrl);

  // 1. Try Shopify's public product endpoints: .json (full metadata) + .js (reliable availability flag)
  let productJson: any = null;
  let productJs: any = null;

  const [jsonRes, jsRes] = await Promise.allSettled([
    fetchWithTimeout(`${origin}/products/${handle}.json`),
    fetchWithTimeout(`${origin}/products/${handle}.js`),
  ]);

  if (jsonRes.status === "fulfilled" && jsonRes.value.ok) {
    try {
      const data = await jsonRes.value.json();
      productJson = data?.product || null;
    } catch {}
  }

  if (jsRes.status === "fulfilled" && jsRes.value.ok) {
    try {
      productJs = await jsRes.value.json();
    } catch {}
  }

  if (productJson || productJs) {
    const title = String(productJson?.title || productJs?.title || handle.replace(/-/g, " ")).trim();
    const vendor = String(productJson?.vendor || productJs?.vendor || "").trim();
    const rawBody = String(productJson?.body_html || productJs?.description || "");
    const shortDescription = truncateDescription(stripHtml(rawBody), 180);

    // Price handling: .json returns rupees/decimals string ("1299.00"), .js returns integer paise/cents (129900)
    let price = 0;
    let compareAtPrice: number | null = null;

    if (Array.isArray(productJson?.variants) && productJson.variants.length > 0) {
      const prices = productJson.variants
        .map((v: any) => Number(v?.price))
        .filter((n: number) => !isNaN(n) && n >= 0);
      if (prices.length > 0) {
        price = Math.min(...prices);
      }
      const firstVariant =
        productJson.variants.find((v: any) => Number(v?.price) === price) || productJson.variants[0];
      const cap = Number(firstVariant?.compare_at_price);
      if (!isNaN(cap) && cap > price) {
        compareAtPrice = cap;
      }
    } else if (productJs?.price !== undefined && productJs?.price !== null) {
      price = Number(productJs.price) / 100;
      const cap = Number(productJs.compare_at_price);
      if (!isNaN(cap) && cap > Number(productJs.price)) {
        compareAtPrice = cap / 100;
      }
    }

    // Stock status: prefer .js `available` (most accurate on Shopify storefronts), fall back to .json variants
    let inStock = true;
    if (typeof productJs?.available === "boolean") {
      inStock = productJs.available;
    } else if (Array.isArray(productJs?.variants) && productJs.variants.length > 0) {
      inStock = productJs.variants.some((v: any) => Boolean(v?.available));
    } else if (Array.isArray(productJson?.variants) && productJson.variants.length > 0) {
      inStock = productJson.variants.some((v: any) => {
        if (typeof v?.available === "boolean") return v.available;
        if (v?.inventory_policy === "continue") return true;
        if (v?.inventory_management === null) return true;
        if (typeof v?.inventory_quantity === "number") return v.inventory_quantity > 0;
        return true;
      });
    }

    // Images
    const images: string[] = [];
    if (Array.isArray(productJson?.images)) {
      for (const img of productJson.images) {
        const src = typeof img === "string" ? img : img?.src;
        if (src) images.push(src.startsWith("//") ? `https:${src}` : src);
      }
    }
    if (images.length === 0 && Array.isArray(productJs?.images)) {
      for (const src of productJs.images) {
        if (typeof src === "string" && src) {
          images.push(src.startsWith("//") ? `https:${src}` : src);
        }
      }
    }
    if (images.length === 0 && productJs?.featured_image) {
      const src = String(productJs.featured_image);
      images.push(src.startsWith("//") ? `https:${src}` : src);
    }

    return {
      shopifyUrl: cleanUrl,
      title,
      handle,
      vendor,
      shortDescription,
      price,
      compareAtPrice,
      currency: "INR",
      imageUrl: images[0] || "",
      images,
      inStock,
    };
  }

  // 2. Fallback: parse HTML OpenGraph meta tags
  const htmlRes = await fetchWithTimeout(cleanUrl);
  if (!htmlRes.ok) {
    throw new Error(`Could not fetch Shopify product (HTTP ${htmlRes.status}). Check that the URL is public and valid.`);
  }
  const html = await htmlRes.text();

  const getMeta = (prop: string): string => {
    const r1 = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, "i");
    const r2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, "i");
    const m = html.match(r1) || html.match(r2);
    return m ? stripHtml(m[1]) : "";
  };

  const title = getMeta("og:title") || handle.replace(/-/g, " ");
  const shortDescription = truncateDescription(getMeta("og:description") || getMeta("description"), 180);
  const rawImg = getMeta("og:image:secure_url") || getMeta("og:image");
  const imageUrl = rawImg.startsWith("//") ? `https:${rawImg}` : rawImg;
  const priceMeta = getMeta("og:price:amount") || getMeta("product:price:amount");
  const price = Number(priceMeta) || 0;
  const availability = (getMeta("og:availability") || getMeta("product:availability") || "").toLowerCase();
  const inStock = !availability.includes("out");

  return {
    shopifyUrl: cleanUrl,
    title,
    handle,
    vendor: "",
    shortDescription,
    price,
    compareAtPrice: null,
    currency: getMeta("og:price:currency") || "INR",
    imageUrl,
    images: imageUrl ? [imageUrl] : [],
    inStock,
  };
}

export async function syncAllShopProductsInternal(): Promise<{
  synced: number;
  failed: number;
  total: number;
}> {
  const { getShopProducts, updateShopProduct } = await import("./db");
  const products = getShopProducts(false);
  if (products.length === 0) {
    return { synced: 0, failed: 0, total: 0 };
  }

  let synced = 0;
  let failed = 0;

  for (const p of products) {
    try {
      const fetched = await fetchShopifyProductDetails(p.shopify_url);
      updateShopProduct(p.id, {
        title: fetched.title,
        handle: fetched.handle,
        vendor: fetched.vendor,
        short_description: fetched.shortDescription,
        price: fetched.price,
        compare_at_price: fetched.compareAtPrice,
        currency: fetched.currency,
        image_url: fetched.imageUrl || p.image_url,
        images_json: JSON.stringify(
          fetched.images.length > 0 ? fetched.images : JSON.parse(p.images_json || "[]")
        ),
        in_stock: fetched.inStock ? 1 : 0,
        last_synced_at: new Date().toISOString(),
      });
      synced += 1;
    } catch {
      failed += 1;
    }
  }

  return { synced, failed, total: products.length };
}
