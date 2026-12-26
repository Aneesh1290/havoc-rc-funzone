/**
 * Generates the permanent order code format:
 * - #PAID_FZ_33 (for direct Online Payment Gateway orders)
 * - #PAYDUE_FZ_33 (for Pay at Desk orders, permanently preserved even if later paid)
 */
export function formatOrderNumber(
  id: number, 
  prefixOrDate?: string | null, 
  paymentStatus?: string | null
): string {
  const p1 = String(prefixOrDate || '').trim().toUpperCase();
  if (p1 === 'PAID') return `#PAID_FZ_${id}`;
  if (p1 === 'PAYDUE') return `#PAYDUE_FZ_${id}`;

  const p2 = String(paymentStatus || '').trim().toUpperCase();
  if (p2 === 'PAID_GATEWAY' || p2 === 'PAID_ONLINE') return `#PAID_FZ_${id}`;

  return `#PAYDUE_FZ_${id}`;
}

export function formatDateTime(dateStr?: string | null): string {
  if (!dateStr) return "Just now";
  const d = new Date(dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T') + 'Z');
  if (isNaN(d.getTime())) return dateStr;

  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  });
}

export interface DistrictBillingBreakdown {
  isDistrict: boolean;
  districtCode: string | null;
  directRef: string | null;
  upgradeDelta: number;
  originalDistrictAmount: number;
  directExtraAmount: number;
  hasUpgradeOrExtra: boolean;
}

/**
 * Separates the original District Zomato order amount from any subsequent
 * direct upgrades/downgrades collected at Havoc RC Fun Zone.
 */
export function parseDistrictBillingBreakdown(params: {
  tags?: string | null;
  paymentRef?: string | null;
  totalAmount: number;
}): DistrictBillingBreakdown {
  const tags = String(params.tags || "");
  const ref = String(params.paymentRef || "");
  const total = Math.max(0, Number(params.totalAmount) || 0);

  const isDistrict =
    tags.toLowerCase().includes("[district") ||
    ref.toUpperCase().includes("DISTRICT");

  if (!isDistrict) {
    return {
      isDistrict: false,
      districtCode: null,
      directRef: null,
      upgradeDelta: 0,
      originalDistrictAmount: 0,
      directExtraAmount: 0,
      hasUpgradeOrExtra: false,
    };
  }

  const codeMatch = ref.match(/DISTRICT(?:\s+ZOMATO)?:\s*([A-Z0-9_-]+)/i);
  const districtCode = codeMatch ? codeMatch[1].toUpperCase() : null;

  const directRefParts = ref
    .split("|")
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && !p.toUpperCase().startsWith("DISTRICT"));
  const directRef = directRefParts.length > 0 ? directRefParts.join(" | ") : null;

  let upgradeDelta = 0;
  const upRegex = /\[(?:Split & )?Upgraded[^\]]*?\+₹([\d,]+(?:\.\d+)?)/gi;
  let m: RegExpExecArray | null;
  while ((m = upRegex.exec(tags)) !== null) {
    upgradeDelta += parseFloat(m[1].replace(/,/g, "")) || 0;
  }

  const downRegex = /\[(?:Split & )?Downgraded[^\]]*?-₹([\d,]+(?:\.\d+)?)/gi;
  while ((m = downRegex.exec(tags)) !== null) {
    upgradeDelta -= parseFloat(m[1].replace(/,/g, "")) || 0;
  }

  const netExtra = Math.max(0, Math.round(upgradeDelta * 100) / 100);
  const originalDistrictAmount = Math.max(0, Math.round((total - netExtra) * 100) / 100);

  return {
    isDistrict: true,
    districtCode,
    directRef,
    upgradeDelta: Math.round(upgradeDelta * 100) / 100,
    originalDistrictAmount,
    directExtraAmount: netExtra,
    hasUpgradeOrExtra: netExtra > 0,
  };
}
