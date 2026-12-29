import crypto from "crypto";
import type { TicketRow, TimeSlotRow } from "./db";

export interface ParsedDistrictItem {
  rawName: string;
  quantity: number;
  amount: number;
  ticketId?: number;
  matchedTicketName?: string;
}

export interface ParsedDistrictBooking {
  bookingCode: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  eventDate: string; // YYYY-MM-DD
  timeSlot: string;  // e.g. 5PM-6PM
  totalAmount: number;
  items: ParsedDistrictItem[];
}

const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)));
}

/**
 * Converts HTML email body into clean newline-separated lines while keeping
 * table cell boundaries detectable.
 */
function htmlToLines(html: string): string[] {
  const cleaned = html
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<head[\s\S]*?<\/head>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(tr|p|div|li|h1|h2|h3|h4|h5|h6|table)>/gi, "\n")
    .replace(/<\/(td|th)>/gi, " | ")
    .replace(/<[^>]+>/g, " ");

  return decodeHtmlEntities(cleaned)
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]+/g, " ").replace(/(\s*\|\s*)+/g, " | ").replace(/^\s*\|\s*|\s*\|\s*$/g, "").trim())
    .filter((line) => line.length > 0);
}

function parseAmount(raw: string): number {
  const cleaned = raw.replace(/rs\.?|inr|₹|,/gi, "").trim();
  const num = parseFloat(cleaned);
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : 0;
}

function parseHourLabelToNumber(label: string): number | null {
  const match = label.trim().toUpperCase().match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)$/);
  if (!match) return null;
  let hour = Number(match[1]);
  const mins = match[2] ? Number(match[2]) : 0;
  const meridiem = match[3];
  if (meridiem === "PM" && hour < 12) hour += 12;
  if (meridiem === "AM" && hour === 12) hour = 0;
  return hour + mins / 60;
}

function formatHourAsSlotLabel(startHour: number): string {
  const formatSingle = (h: number) => {
    const normalized = ((Math.floor(h) % 24) + 24) % 24;
    const period = normalized >= 12 ? "PM" : "AM";
    const hr12 = normalized % 12 === 0 ? 12 : normalized % 12;
    return `${hr12}${period}`;
  };
  return `${formatSingle(startHour)}-${formatSingle(startHour + 1)}`;
}

function resolveTimeSlot(rawTime: string, timeSlots: TimeSlotRow[]): string {
  const clean = rawTime.trim().toUpperCase().replace(/\s+/g, "");
  const startHour = parseHourLabelToNumber(clean);

  if (startHour !== null) {
    // Prefer an exact start_hour match from active DB time slots
    const exactMatch = timeSlots.find(
      (s) => Math.abs(Number(s.start_hour) - startHour) < 0.05
    );
    if (exactMatch?.label) return exactMatch.label;

    // Fallback to matching slot label prefix (e.g. "5PM-" in "5PM-6PM")
    const prefixMatch = timeSlots.find((s) =>
      s.label.toUpperCase().replace(/\s+/g, "").startsWith(`${clean}-`)
    );
    if (prefixMatch?.label) return prefixMatch.label;

    return formatHourAsSlotLabel(startHour);
  }

  return "12PM-1PM";
}

function resolveEventDate(rawDatePart: string, referenceDate?: Date | null): string {
  const ref = referenceDate && !isNaN(referenceDate.getTime()) ? referenceDate : new Date();
  const refYear = ref.getFullYear();

  // Matches "December 25", "Dec 25, 2026", "25 December 2026"
  const m1 = rawDatePart.match(/([A-Za-z]+)\s+(\d{1,2})(?:,?\s*(\d{4}))?/);
  if (m1) {
    const month = MONTH_MAP[m1[1].toLowerCase()];
    const day = Number(m1[2]);
    const year = m1[3] ? Number(m1[3]) : refYear;
    if (month && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  const m2 = rawDatePart.match(/(\d{1,2})\s+([A-Za-z]+)(?:,?\s*(\d{4}))?/);
  if (m2) {
    const day = Number(m2[1]);
    const month = MONTH_MAP[m2[2].toLowerCase()];
    const year = m2[3] ? Number(m2[3]) : refYear;
    if (month && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  // Fallback to reference date YYYY-MM-DD
  return `${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, "0")}-${String(ref.getDate()).padStart(2, "0")}`;
}

export function matchDistrictTicket(rawName: string, tickets: TicketRow[]): TicketRow | undefined {
  const norm = rawName.toLowerCase().trim();
  const activeTickets = tickets.filter((t) => t.active === 1 || (t.active as any) === true);
  const pool = activeTickets.length > 0 ? activeTickets : tickets;

  // 1. Exact case-insensitive match
  const exact = pool.find((t) => t.name.toLowerCase().trim() === norm);
  if (exact) return exact;

  // 2. Specific RC Fun Zone mappings for District naming
  const hasVip = norm.includes("vip");
  const isSpectatorOrVisitor = norm.includes("spectator") || norm.includes("visitor") || norm.includes("entry pass");
  const isParticipant = norm.includes("participant");

  if (hasVip && isParticipant) {
    const found = pool.find((t) => t.name.toLowerCase().includes("vip") && t.name.toLowerCase().includes("participant"));
    if (found) return found;
  }
  if (hasVip && isSpectatorOrVisitor) {
    const found = pool.find((t) => t.name.toLowerCase().includes("vip") && t.name.toLowerCase().includes("visitor"));
    if (found) return found;
  }
  if (!hasVip && isParticipant) {
    const found = pool.find((t) => !t.name.toLowerCase().includes("vip") && t.name.toLowerCase().includes("participant"));
    if (found) return found;
  }
  if (!hasVip && isSpectatorOrVisitor) {
    const found = pool.find((t) => !t.name.toLowerCase().includes("vip") && t.name.toLowerCase().includes("visitor"));
    if (found) return found;
  }

  // 3. Substring match fallback
  const sub = pool.find((t) => {
    const tn = t.name.toLowerCase();
    return norm.includes(tn) || tn.includes(norm);
  });
  return sub;
}

export function extractDistrictEventName(bodyText: string): string {
  if (!bodyText) return "";
  // Decode minimal HTML breaks/tags so we can inspect just the "Event" line cleanly
  const normalized = bodyText
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(tr|p|div|li|h\d)>/gi, "\n")
    .replace(/<\/(td|th)>/gi, " | ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&nbsp;/gi, " ");

  const lines = normalized
    .split(/\r?\n/)
    .map((l) => l.replace(/[ \t]+/g, " ").replace(/(\s*\|\s*)+/g, " | ").replace(/^\s*\|\s*|\s*\|\s*$/g, "").trim())
    .filter(Boolean);

  for (let i = 0; i < lines.length; i++) {
    const mPipe = lines[i].match(/^Event\s*\|\s*(.+)$/i);
    if (mPipe && mPipe[1].trim()) return mPipe[1].trim();
    const mSpace = lines[i].match(/^Event\s+(.+)$/i);
    if (mSpace && mSpace[1].trim() && !mSpace[1].startsWith(":")) return mSpace[1].trim();
    if (lines[i].toLowerCase() === "event" && lines[i + 1]) {
      return lines[i + 1].trim();
    }
  }
  return "";
}

export function isLikelyDistrictEmail(subject: string, fromText: string, bodyText: string): boolean {
  const s = (subject || "").toLowerCase();
  const f = (fromText || "").toLowerCase();
  const b = (bodyText || "").toLowerCase();

  const isDistrictSender =
    f.includes("district.in") || b.includes("noreply@district.in") || b.includes("district.in");
  const isPurchaseMail =
    s.includes("new purchase") || b.includes("you have a new purchase") || b.includes("your purchases are below");

  if (!isDistrictSender || !isPurchaseMail) {
    return false;
  }

  // Primary check: inspect the exact "Event" row so venue addresses/footers mentioning Funzone never fool us
  const eventName = extractDistrictEventName(bodyText).toLowerCase();
  if (eventName) {
    if (
      eventName.includes("sim podium") ||
      eventName.includes("racing & flight") ||
      eventName.includes("flight simulator")
    ) {
      return false;
    }
    if (
      eventName.includes("funzone") ||
      eventName.includes("fun zone") ||
      eventName.includes("miniature world")
    ) {
      return true;
    }
    return false;
  }

  // Fallback if Event header row couldn't be extracted: unconditionally reject Sim Podium
  if (
    b.includes("havoc sim podium") ||
    b.includes("racing & flight simulators") ||
    b.includes("racing &amp; flight simulators")
  ) {
    return false;
  }

  return b.includes("funzone") || b.includes("fun zone") || b.includes("miniature world");
}

export function parseDistrictBookingEmail(params: {
  html?: string | null;
  text?: string | null;
  emailDate?: Date | null;
  tickets: TicketRow[];
  timeSlots: TimeSlotRow[];
}): ParsedDistrictBooking | null {
  const lines = params.html
    ? htmlToLines(params.html)
    : (params.text || "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

  if (lines.length === 0) return null;

  const fullText = lines.join("\n");

  const extractField = (label: string): string => {
    const rePipe = new RegExp(`^${label}\\s*\\|\\s*(.+)$`, "i");
    const reSpace = new RegExp(`^${label}\\s+(.+)$`, "i");
    for (let i = 0; i < lines.length; i++) {
      const m1 = lines[i].match(rePipe);
      if (m1 && m1[1].trim()) return m1[1].trim();
      const m2 = lines[i].match(reSpace);
      if (m2 && m2[1].trim() && !m2[1].toLowerCase().startsWith(":")) return m2[1].trim();
      if (lines[i].toLowerCase() === label.toLowerCase() && lines[i + 1]) {
        return lines[i + 1].trim();
      }
    }
    return "";
  };

  const customerName = extractField("Name");
  const emailRaw = extractField("Email");
  const phoneRaw = extractField("Phone");

  const emailMatch = emailRaw.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  const customerEmail = emailMatch ? emailMatch[0].trim() : "";

  const phoneDigits = phoneRaw.replace(/\D/g, "");
  const customerPhone = phoneDigits.length >= 10 ? phoneDigits.slice(-10) : phoneDigits;

  // Parse Date & Time from "December 25 | 5PM" (either same line or right after DATE header)
  let rawDateStr = "";
  let rawTimeStr = "";
  for (let i = 0; i < lines.length; i++) {
    const dateTimeMatch = lines[i].match(
      /(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\s+\d{1,2}(?:,?\s*\d{4})?\s*\|\s*(\d{1,2}(?::\d{2})?\s*(?:AM|PM))/i
    );
    if (dateTimeMatch) {
      rawDateStr = dateTimeMatch[0].split("|")[0].trim();
      rawTimeStr = dateTimeMatch[2].trim();
      break;
    }
  }

  const eventDate = resolveEventDate(rawDateStr, params.emailDate);
  const timeSlot = resolveTimeSlot(rawTimeStr, params.timeSlots);

  // Parse items table: ITEM | QUANTITY | AMOUNT
  const items: ParsedDistrictItem[] = [];
  let inItemsTable = false;
  let totalAmount = 0;

  for (const line of lines) {
    const upper = line.toUpperCase();
    if (upper.includes("ITEM") && upper.includes("QUANTITY") && upper.includes("AMOUNT")) {
      inItemsTable = true;
      continue;
    }
    if (inItemsTable) {
      if (upper.includes("TOTAL")) {
        const totalMatch = line.match(/(?:RS\.?|INR|₹)?\s*([\d,]+(?:\.\d{1,2})?)/i);
        if (totalMatch) {
          totalAmount = parseAmount(totalMatch[1]);
        }
        inItemsTable = false;
        continue;
      }

      // Row format: "Participant pass | 1 | 1180.00"
      const parts = line.split("|").map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 3) {
        const rawName = parts[0];
        const qty = Math.max(1, parseInt(parts[1], 10) || 1);
        const amount = parseAmount(parts[2]);
        const matched = matchDistrictTicket(rawName, params.tickets);
        items.push({
          rawName,
          quantity: qty,
          amount,
          ticketId: matched?.id,
          matchedTicketName: matched?.name,
        });
      }
    }
  }

  // Fallback: parse "1 × Participant pass" or "1 x Spectator Entry Pass" if table wasn't matched
  if (items.length === 0) {
    const itemRegex = /^(\d+)\s*[×xX]\s*(.+)$/;
    for (const line of lines) {
      const m = line.match(itemRegex);
      if (m) {
        const qty = Math.max(1, Number(m[1]) || 1);
        const rawName = m[2].trim();
        const matched = matchDistrictTicket(rawName, params.tickets);
        items.push({
          rawName,
          quantity: qty,
          amount: matched ? Math.round(Number(matched.price || 0) * qty * 1.18) : 0,
          ticketId: matched?.id,
          matchedTicketName: matched?.name,
        });
      }
    }
  }

  if (totalAmount <= 0) {
    const totalLineMatch = fullText.match(/TOTAL\s+AMOUNT\s*\|?\s*(?:RS\.?|INR|₹)?\s*([\d,]+(?:\.\d{1,2})?)/i);
    if (totalLineMatch) {
      totalAmount = parseAmount(totalLineMatch[1]);
    } else {
      totalAmount = items.reduce((s, it) => s + (it.amount || 0), 0);
    }
  }

  // Extract District Booking Code (e.g., "8TQQCJ" right before "ITEMS")
  let bookingCode = "";
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].toUpperCase() === "ITEMS") {
      // Look backwards up to 3 lines for an alphanumeric ticket code (5-12 chars, uppercase/digits)
      for (let j = i - 1; j >= Math.max(0, i - 4); j--) {
        const candidate = lines[j].replace(/\s+/g, "").toUpperCase();
        if (/^[A-Z0-9]{5,12}$/.test(candidate) && candidate !== "VENUE" && candidate !== "ITEMS") {
          bookingCode = candidate;
          break;
        }
      }
      if (bookingCode) break;
    }
  }

  // Deterministic fallback ID if booking code wasn't present
  if (!bookingCode) {
    const hash = crypto
      .createHash("sha256")
      .update(`${customerName}|${customerPhone}|${eventDate}|${timeSlot}|${totalAmount}`)
      .digest("hex")
      .slice(0, 8)
      .toUpperCase();
    bookingCode = `DIST_${hash}`;
  }

  if (!customerName && !customerPhone && items.length === 0) {
    return null;
  }

  return {
    bookingCode,
    customerName: customerName || "District Guest",
    customerEmail,
    customerPhone,
    eventDate,
    timeSlot,
    totalAmount,
    items,
  };
}
