import { parseDistrictBillingBreakdown } from "@/lib/order-utils";
import ExcelJS from "exceljs";
import { getSlotWristbandColor } from "./slotColors";
import { normalizeDateToYmd } from "./slot-time-utils";

export interface BookingExportItem {
  id: number;
  order_number: number;
  order_code?: string;
  booking_date: string;
  time_slot: string;
  quantity: number;
  customer_name?: string;
  customer_email?: string;
  customer_phone?: string;
  total_amount?: number;
  payment_status?: string;
  fulfillment_status?: string;
  ticket_name?: string;
  ticket_price?: number;
  slot_color?: string;
  slot_color_name?: string;
  created_at?: string;
  payment_ref?: string;
  transaction_id?: string;
  simulator_name?: string;
  simulator_slot?: string;
  organization_name?: string;
  organization_type?: string;
  expected_guests?: number;
  special_requests?: string;
  tags?: string;
  applied_coupon?: string;
  coupon_code?: string;
  coupon_discount_type?: string;
  coupon_discount_value?: number;
}

// Convert "11AM-12PM" or "3PM-4PM" into start minutes from midnight for chronological sorting
function getSlotStartMinutes(slot: string): number {
  if (!slot) return 9999;
  const match = slot.match(/^(\d+)(?::(\d+))?\s*(AM|PM)?/i);
  if (!match) return 9999;
  let h = parseInt(match[1], 10);
  const m = match[2] ? parseInt(match[2], 10) : 0;
  const ampm = match[3] ? match[3].toUpperCase() : "";
  if (ampm === "PM" && h !== 12) h += 12;
  if (ampm === "AM" && h === 12) h = 0;
  return h * 60 + m;
}

function cleanColourName(colorName?: string | null, colorHex?: string | null): string {
  if (colorName && colorName.trim()) {
    return colorName.replace(/band|wristband/gi, "").trim().toUpperCase();
  }
  const wristband = getSlotWristbandColor(undefined, colorHex, colorName);
  return (wristband?.name || "BAND").replace(/band|wristband/gi, "").trim().toUpperCase();
}

// Helper to determine text contrast (black or white) based on background hex
function getContrastTextColor(hexColor: string): string {
  const cleanHex = hexColor.replace("#", "").toUpperCase();
  let r = 0, g = 0, b = 0;
  if (cleanHex.length === 3) {
    r = parseInt(cleanHex[0] + cleanHex[0], 16);
    g = parseInt(cleanHex[1] + cleanHex[1], 16);
    b = parseInt(cleanHex[2] + cleanHex[2], 16);
  } else if (cleanHex.length >= 6) {
    r = parseInt(cleanHex.substring(0, 2), 16);
    g = parseInt(cleanHex.substring(2, 4), 16);
    b = parseInt(cleanHex.substring(4, 6), 16);
  }
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? "000000" : "FFFFFF";
}

function normalizeHex(hex?: string | null): string {
  if (!hex) return "06B6D4";
  const clean = hex.replace("#", "").trim();
  if (clean.length === 3) {
    return clean.split("").map(c => c + c).join("").toUpperCase();
  }
  return clean.toUpperCase();
}

const MONTH_NAME_TO_INDEX: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

const WEEKDAY_NAMES = [
  "SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"
];

const MONTH_FULL_NAMES = [
  "OCTOBER", "NOVEMBER", "DECEMBER", "JANUARY", "FEBRUARY", "MARCH",
  "APRIL", "MAY", "JUNE", "JULY", "AUGUST", "SEPTEMBER"
];

// Helper to reliably parse booking dates like "Oct 20", "October 20", "2026-10-20"
function parseBookingDate(dateStr: string, referenceYear?: number): Date | null {
  if (!dateStr || dateStr === "UNASSIGNED") return null;

  const clean = dateStr.trim();
  const yearToUse = referenceYear || new Date().getFullYear();

  // Pattern 1: "Oct 20" or "October 20" or "Oct 20, 2026"
  const wordMatch = clean.match(/^([A-Za-z]+)\s*(\d{1,2})(?:[,\s]+(\d{4}))?$/i);
  if (wordMatch) {
    const monthKey = wordMatch[1].toLowerCase().slice(0, 3);
    const day = parseInt(wordMatch[2], 10);
    const yr = wordMatch[3] ? parseInt(wordMatch[3], 10) : yearToUse;
    const mIdx = MONTH_NAME_TO_INDEX[monthKey];
    if (mIdx !== undefined && !isNaN(day) && day >= 1 && day <= 31) {
      return new Date(yr, mIdx, day);
    }
  }

  // Pattern 2: ISO "2026-10-20"
  const isoMatch = clean.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const yr = parseInt(isoMatch[1], 10);
    const mIdx = parseInt(isoMatch[2], 10) - 1;
    const day = parseInt(isoMatch[3], 10);
    return new Date(yr, mIdx, day);
  }

  // Pattern 3: Fallback standard date
  const parsed = new Date(clean);
  if (!isNaN(parsed.getTime())) {
    // If parsed year is suspiciously 2001 (e.g. from new Date("Oct 20")), replace with yearToUse
    if (parsed.getFullYear() < 2020) {
      return new Date(yearToUse, parsed.getMonth(), parsed.getDate());
    }
    return parsed;
  }

  return null;
}

// Format a date string (e.g. "Oct 20") into a full display banner "OCTOBER 20 (TUESDAY)"
function formatFullDateBanner(
  dateStr: string, 
  fallbackTitle?: string,
  referenceYear?: number
): { bannerTitle: string; sheetTabName: string; sortTimestamp: number } {
  if (!dateStr || dateStr === "UNASSIGNED") {
    return { bannerTitle: fallbackTitle || "ALL BOOKINGS", sheetTabName: "All Bookings", sortTimestamp: 0 };
  }

  const d = parseBookingDate(dateStr, referenceYear);

  if (d && !isNaN(d.getTime())) {
    const monthLong = d.toLocaleDateString("en-US", { month: "long" }).toUpperCase();
    const dayNum = d.getDate();
    const weekday = WEEKDAY_NAMES[d.getDay()]; // Direct 0-6 index lookup ensures 100% correct day
    const bannerTitle = `${monthLong} ${dayNum} (${weekday})`;
    const monthShort = d.toLocaleDateString("en-US", { month: "short" });
    const sheetTabName = `${monthShort} ${dayNum}`.slice(0, 31);
    return { bannerTitle, sheetTabName, sortTimestamp: d.getTime() };
  }

  const clean = dateStr.toUpperCase();
  return { bannerTitle: clean, sheetTabName: dateStr.slice(0, 31), sortTimestamp: 0 };
}

interface OrderData {
  orderNo: number;
  orderCode: string;
  name: string;
  phone: string;
  email: string;
  date: string;
  timeSlot: string;
  slotColor: string;
  slotColorName: string;
  payment_status: string;
  fulfillment_status: string;
  total_amount: number;
  payment_ref?: string;
  transaction_id?: string;
  simulator_name?: string;
  simulator_slot?: string;
  organization_name?: string;
  organization_type?: string;
  expected_guests?: number;
  special_requests?: string;
  tags?: string;
  applied_coupon?: string;
  coupon_code?: string;
  coupon_discount_type?: string;
  coupon_discount_value?: number;
  items: BookingExportItem[];
}

/**
 * Simplifies lengthy simulator titles into clean, concise names that fit without wrapping awkwardly.
 * e.g. "Flight Sim Pro (Airbus Edition)" -> "Flight Sim (Airbus)"
 *      "Play Station PS5 - Station One" -> "PS5 (Station 1)"
 *      "Race Sim Jr & Play Station PS5" -> "Race Sim Jr + PS5"
 */
function simplifySimulatorName(name: string): string {
  let s = name.trim();
  // Strip any embedded time slots e.g. (5PM-5:30PM), 5PM-5:30PM
  s = s.replace(/\(?\b\d{1,2}(?::\d{2})?\s*(?:AM|PM)\s*-\s*\d{1,2}(?::\d{2})?\s*(?:AM|PM)\)?/gi, "").trim();

  s = s.replace(/Flight Sim Pro\s*\((Airbus|Boeing)\s*Edition\)/gi, "Flight Sim ($1)");
  s = s.replace(/Flight Sim Pro/gi, "Flight Sim");
  s = s.replace(/Play\s*Station\s*PS5\s*-\s*Station\s*One/gi, "PS5 (Station 1)");
  s = s.replace(/Play\s*Station\s*PS5\s*-\s*Station\s*Two/gi, "PS5 (Station 2)");
  s = s.replace(/Play\s*Station\s*PS5\s*-\s*Station\s*(\d+)/gi, "PS5 (Station $1)");
  s = s.replace(/Play\s*Station\s*PS5/gi, "PS5");
  s = s.replace(/PlayStation\s*PS5/gi, "PS5");
  s = s.replace(/Race Sim Jr & Play\s*Station\s*PS5/gi, "Race Sim Jr + PS5");
  s = s.replace(/\s*\(\s*(Airbus|Boeing)\s*Edition\s*\)/gi, " ($1)");
  s = s.replace(/\s+Edition\b/gi, "");
  s = s.replace(/\s*&\s*/g, " + ");
  s = s.replace(/\s{2,}/g, " ").trim();
  return s;
}

/**
 * Calculates optimal row height taking into account ALL text columns
 * that might wrap or contain newlines (Simulator, Desk Ref / UTR, Gateway Txn, Email, Name),
 * ensuring NO text is ever cut off, clipped, or overlapping adjacent rows when viewed or printed!
 */
function calculateBookingRowHeight(
  order: OrderData,
  simPodiumDisplay: string,
  colWidths: { simPodium?: number; deskRef?: number; gatewayTxn?: number } = {},
  customDeskRef?: string
): number {
  const simWidth = colWidths.simPodium || 30;
  const deskWidth = colWidths.deskRef || 30;
  const txnWidth = colWidths.gatewayTxn || 24;

  let maxLines = 1;

  // 1. Simulator visual lines
  if (simPodiumDisplay && simPodiumDisplay.trim() !== "" && simPodiumDisplay !== "-") {
    const lines = simPodiumDisplay.split("\n");
    let count = 0;
    const effectiveWidth = Math.max(15, simWidth - 3);
    for (const line of lines) {
      count += Math.max(1, Math.ceil(line.trim().length / effectiveWidth));
    }
    maxLines = Math.max(maxLines, count);
  }

  // 2. Desk Ref / UTR visual lines (Column S)
  const deskRef = (customDeskRef !== undefined ? customDeskRef : (order.payment_ref || "")).trim();
  if (deskRef && deskRef !== "-") {
    const lines = deskRef.split(/\r?\n/);
    let count = 0;
    const effectiveWidth = Math.max(15, deskWidth - 3);
    for (const line of lines) {
      count += Math.max(1, Math.ceil(line.trim().length / effectiveWidth));
    }
    maxLines = Math.max(maxLines, count);
  }

  // 3. Gateway Txn ID visual lines (Column R)
  const txnId = (order.transaction_id || "").trim();
  if (txnId && txnId !== "-") {
    const lines = txnId.split(/\r?\n/);
    let count = 0;
    const effectiveWidth = Math.max(15, txnWidth - 3);
    for (const line of lines) {
      count += Math.max(1, Math.ceil(line.trim().length / effectiveWidth));
    }
    maxLines = Math.max(maxLines, count);
  }

  // 4. Name (Column D, width 22)
  const name = (order.name || "").trim();
  if (name.length > 20) {
    maxLines = Math.max(maxLines, Math.ceil(name.length / 20));
  }

  // 5. Email (Column F, width 26)
  const email = (order.email || "").trim();
  if (email.length > 24) {
    maxLines = Math.max(maxLines, Math.ceil(email.length / 24));
  }

  // 6. Order No / Coupon visual lines (Column C)
  if (order.applied_coupon || order.coupon_code) {
    maxLines = Math.max(maxLines, 2);
  }

  if (maxLines <= 1) return 22;
  // Generous vertical padding: 18pt per line + 8pt baseline breathing room
  return Math.max(26, maxLines * 18 + 8);
}

/**
 * Cleanly format simulator assignments for printing and export:
 * - Strips redundant time slots entirely (e.g. 5PM-5:30PM).
 * - Simplifies simulator names (Flight Sim (Airbus), Race Sim GT, PS5 Station 1).
 * - Groups multiple sessions by Participant (e.g. "P1: Flight Sim (Airbus) + Race Sim GT").
 * - Fits cleanly within 1-2 lines with zero bottom clipping.
 */
function formatSimPodiumForExport(order: OrderData): string {
  const candidateNames: string[] = [];
  if (order.simulator_name && order.simulator_name.trim()) {
    candidateNames.push(order.simulator_name.trim());
  }
  if (order.items && order.items.length > 0) {
    for (const item of order.items) {
      if (item.simulator_name && item.simulator_name.trim()) {
        const trimmed = item.simulator_name.trim();
        if (!candidateNames.includes(trimmed)) {
          candidateNames.push(trimmed);
        }
      }
    }
  }

  if (candidateNames.length === 0) {
    return "-";
  }

  interface SimSession {
    sessionNum: number;
    participant?: string;
    name: string;
  }

  const sessions: SimSession[] = [];
  let autoSessionIdx = 1;

  for (const raw of candidateNames) {
    const parts = raw.split("|").map(p => p.trim()).filter(Boolean);
    for (const part of parts) {
      // Check for participant tag: e.g. "(P1)", "(P2)", "P1", "P2"
      const pMatch = part.match(/\(P(\d+)\)/i) || part.match(/\bP(\d+)\b/i);
      const participant = pMatch ? `P${pMatch[1]}` : undefined;

      // Extract session number if present: e.g. "#1" or "#2"
      const sMatch = part.match(/#(\d+)/);
      const sessionNum = sMatch ? parseInt(sMatch[1], 10) : autoSessionIdx++;

      // Strip "#1 (P1): " or "#1: " prefixes
      const cleanName = part.replace(/^#\s*\d+(?:\s*\([^)]*\))?\s*:\s*/i, "").trim();
      const simplified = simplifySimulatorName(cleanName);

      if (simplified && simplified !== "-") {
        sessions.push({
          sessionNum,
          participant,
          name: simplified
        });
      }
    }
  }

  if (sessions.length === 0) {
    return "-";
  }

  // Check if multiple participants exist
  const distinctParticipants = Array.from(new Set(sessions.map(s => s.participant).filter(Boolean))) as string[];

  if (distinctParticipants.length > 1) {
    // Multiple participants: Group sessions by participant
    distinctParticipants.sort((a, b) => {
      const numA = parseInt(a.replace(/\D/g, ""), 10) || 0;
      const numB = parseInt(b.replace(/\D/g, ""), 10) || 0;
      return numA - numB;
    });

    const lines: string[] = [];
    for (const p of distinctParticipants) {
      const pSessions = sessions.filter(s => s.participant === p);
      const simNames = pSessions.map(s => s.name);
      lines.push(`${p}: ${simNames.join(" + ")}`);
    }

    const untagged = sessions.filter(s => !s.participant);
    if (untagged.length > 0) {
      lines.push(untagged.map(s => s.name).join(" + "));
    }

    return lines.join("\n");
  }

  // Single participant or untagged sessions: combine with " + "
  const allNames = sessions.map(s => s.name);
  if (distinctParticipants.length === 1 && sessions.length > 2) {
    return `${distinctParticipants[0]}: ${allNames.join(" + ")}`;
  }

  return allNames.join(" + ");
}

/**
 * Renders a complete Havoc-formatted day report into a specific Worksheet
 */
function renderDaySheet(
  worksheet: ExcelJS.Worksheet,
  bannerTitle: string,
  ordersForDay: OrderData[],
  slotMetaMap: Map<string, { slotIndex: number; colorHex: string; colorName: string }>
) {
  const thinBorder: Partial<ExcelJS.Borders> = {
    top: { style: "thin", color: { argb: "FF000000" } },
    left: { style: "thin", color: { argb: "FF000000" } },
    bottom: { style: "thin", color: { argb: "FF000000" } },
    right: { style: "thin", color: { argb: "FF000000" } }
  };

  const mediumBorder: Partial<ExcelJS.Borders> = {
    top: { style: "medium", color: { argb: "FF000000" } },
    left: { style: "medium", color: { argb: "FF000000" } },
    bottom: { style: "medium", color: { argb: "FF000000" } },
    right: { style: "medium", color: { argb: "FF000000" } }
  };

  const doubleBottomBorder: Partial<ExcelJS.Borders> = {
    top: { style: "thin", color: { argb: "FF000000" } },
    left: { style: "thin", color: { argb: "FF000000" } },
    bottom: { style: "double", color: { argb: "FF000000" } },
    right: { style: "thin", color: { argb: "FF000000" } }
  };

  // Configure Print Page Setup: Landscape mode & Fit to page so all columns print without cutting off
  worksheet.pageSetup = {
    paperSize: 9, // A4
    orientation: "landscape",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: ordersForDay.length <= 35 ? 1 : 0,
    margins: {
      left: 0.3,
      right: 0.3,
      top: 0.4,
      bottom: 0.4,
      header: 0.2,
      footer: 0.2
    },
    horizontalCentered: true,
    showGridLines: true
  };

  // Configure Column Widths (A to S -> 19 columns matching client's complete structure)
  worksheet.columns = [
    { key: "totalSl", width: 9 },         // A: TOTAL SL
    { key: "sn", width: 6 },              // B: SN
    { key: "orderNo", width: 18 },        // C: ORDER NO (Pink header)
    { key: "name", width: 22 },           // D: NAME (Pink header)
    { key: "phone", width: 15 },          // E: PHONE NO
    { key: "email", width: 26 },          // F: E-MAIL ID
    { key: "date", width: 13 },           // G: DATE
    { key: "timeSlot", width: 14 },       // H: TIME/SLOT
    { key: "slotColour", width: 18 },     // I: SLOT NO / COLOUR
    { key: "v", width: 5.5 },             // J: V (Visitor)
    { key: "p", width: 5.5 },             // K: P (Participant)
    { key: "vv", width: 5.5 },            // L: VV (VIP Visitor)
    { key: "vp", width: 5.5 },            // M: VP (VIP Participant)
    { key: "simPodium", width: 30 },      // N: TYPE OF SIM PODIUM (Widened to 30 for clear printing)
    { key: "amtReceived", width: 16 },    // O: AMOUNT RECEIVED
    { key: "amtDue", width: 15 },         // P: AMOUNT DUE
    { key: "status", width: 13 },         // Q: STATUS
    { key: "gatewayTxnId", width: 24 },   // R: GATEWAY TXN ID (Widened for clean single-line display)
    { key: "deskRef", width: 30 }         // S: DESK REF / UTR (Widened to 30 so UPI / Card / Cash refs fit cleanly without line breaks)
  ];

  // Helper to render the 2-row table header with:
  // - NUMBER OF TICKETS spanning J:M with sub-headers V, P, VV, VP
  // - Other columns spanning rows 1 and 2
  // - Colors: A & B (Dark Green), C & D (Pink/Dusty Rose), E to S (Dark Green)
  const renderTableHeader = (ws: ExcelJS.Worksheet) => {
    const r1 = ws.addRow([
      "TOTAL SL",
      "SN",
      "ORDER NO",
      "NAME",
      "PHONE NO",
      "E-MAIL ID",
      "DATE",
      "TIME/SLOT",
      "SLOT NO / COLOUR",
      "NUMBER OF TICKETS", "", "", "", // cols 10, 11, 12, 13 (J, K, L, M)
      "TYPE OF SIM PODIUM",
      "AMOUNT RECEIVED",
      "AMOUNT DUE",
      "STATUS",
      "GATEWAY TXN ID",
      "DESK REF / UTR"
    ]);
    r1.height = 24;
    const r1Num = r1.number;

    const r2 = ws.addRow([
      "", "", "", "", "", "", "", "", "",
      "V", "P", "VV", "VP",
      "", "", "", "", "", ""
    ]);
    r2.height = 22;
    const r2Num = r2.number;

    // Merge J:M on row 1 for "NUMBER OF TICKETS"
    ws.mergeCells(`J${r1Num}:M${r1Num}`);

    // Vertical merges for standalone header columns
    const standaloneCols = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "N", "O", "P", "Q", "R", "S"];
    standaloneCols.forEach(col => {
      ws.mergeCells(`${col}${r1Num}:${col}${r2Num}`);
    });

    for (let r = r1Num; r <= r2Num; r++) {
      const row = ws.getRow(r);
      for (let c = 1; c <= 19; c++) {
        const cell = row.getCell(c);
        cell.border = thinBorder;
        cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };

        if (c === 3 || c === 4) {
          // Columns C & D: ORDER NO and NAME (Pink background, black text)
          cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF000000" } };
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFDDA7A5" } // Dusty rose pink
          };
        } else {
          // Dark forest green background, white text
          cell.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FFFFFFFF" } };
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FF1E5E3A" } // Dark green
          };
        }
      }
    }
  };

  // Group orders by Date first, then within each Date group by Time Slot
  const dateToSlotsMap = new Map<string, Map<string, OrderData[]>>();

  for (const order of ordersForDay) {
    const dKey = order.date || "UNASSIGNED";
    if (!dateToSlotsMap.has(dKey)) {
      dateToSlotsMap.set(dKey, new Map<string, OrderData[]>());
    }
    const slotMap = dateToSlotsMap.get(dKey)!;
    const slotKey = order.timeSlot || "UNASSIGNED";
    if (!slotMap.has(slotKey)) {
      slotMap.set(slotKey, []);
    }
    slotMap.get(slotKey)!.push(order);
  }

  // Sort dates chronologically
  const sortedDates = Array.from(dateToSlotsMap.keys()).sort((a, b) => {
    const timeA = parseBookingDate(a)?.getTime() || 0;
    const timeB = parseBookingDate(b)?.getTime() || 0;
    return timeA - timeB;
  });

  // Format Top Banner (Row 1): Light sage green (#D5E8D4), spanning A1:S1, center-aligned banner text
  // Must mention "Havoc Rc Fun Zone - All Booking" on every page
  let row1BannerText = "Havoc Rc Fun Zone - All Booking";
  const parsedFirstDate = sortedDates.length === 1 ? parseBookingDate(sortedDates[0]) : null;
  if (parsedFirstDate && !isNaN(parsedFirstDate.getTime())) {
    const monthShort = parsedFirstDate.toLocaleDateString("en-US", { month: "short" });
    const dayNum = parsedFirstDate.getDate();
    const weekdayShort = parsedFirstDate.toLocaleDateString("en-US", { weekday: "short" });
    row1BannerText = `Havoc Rc Fun Zone - All Booking (${monthShort} ${dayNum}, ${weekdayShort})`;
  }

  const titleRow = worksheet.addRow([row1BannerText]);
  titleRow.height = 28;
  worksheet.mergeCells("A1:S1");
  const titleCell = worksheet.getCell("A1");
  titleCell.font = { name: "Calibri", size: 12, bold: true, color: { argb: "FF000000" } };
  titleCell.alignment = { horizontal: "center", vertical: "middle" };
  for (let col = 1; col <= 19; col++) {
    const cCell = worksheet.getRow(1).getCell(col);
    cCell.border = thinBorder;
    cCell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFD5E8D4" } // Sage green banner
    };
  }

  // If there's only 1 date (e.g. single day tab like "Oct 31 (Sat)"), render the table header right below title
  if (sortedDates.length === 1) {
    renderTableHeader(worksheet);
  }

  let totalSlCounter = 1;
  let grandTotalV = 0;
  let grandTotalP = 0;
  let grandTotalVV = 0;
  let grandTotalVP = 0;
  let grandTotalTickets = 0;
  let grandTotalAmountReceived = 0;
  let grandTotalAmountDue = 0;

  let isFirstSection = true;

  // Populate Data Rows: Date by Date, and within each Date Slot by Slot
  sortedDates.forEach((dateKey, dateIdx) => {
    const slotGroups = dateToSlotsMap.get(dateKey)!;

    // Track per-day totals
    let dayV = 0;
    let dayP = 0;
    let dayVV = 0;
    let dayVP = 0;
    let dayAmountReceived = 0;
    let dayAmountDue = 0;

    // Sort slots chronologically within this date
    const sortedSlotKeys = Array.from(slotGroups.keys()).sort((a, b) => {
      return getSlotStartMinutes(a) - getSlotStartMinutes(b);
    });

    // If multiple dates are present (like in "All Bookings"), add a clear Date Section Divider Header
    if (sortedDates.length > 1) {
      if (!isFirstSection) {
        const dateGapRow = worksheet.addRow([]);
        dateGapRow.height = 16;
      }

      const { bannerTitle: dateBanner } = formatFullDateBanner(dateKey);
      const sectionRow = worksheet.addRow([`DATE: ${dateBanner}`]);
      sectionRow.height = 24;
      const sectionRowNum = sectionRow.number;
      worksheet.mergeCells(`A${sectionRowNum}:S${sectionRowNum}`);
      
      const sCell = worksheet.getCell(`A${sectionRowNum}`);
      sCell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FF0D1B2A" } };
      sCell.alignment = { horizontal: "center", vertical: "middle" };
      sCell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFE9ECEF" }
      };
      for (let c = 1; c <= 19; c++) {
        const cCell = worksheet.getRow(sectionRowNum).getCell(c);
        cCell.border = thinBorder;
        cCell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFE9ECEF" }
        };
      }

      // Render the Table Header for this specific date
      renderTableHeader(worksheet);
    }

    sortedSlotKeys.forEach((slotKey, slotIndex) => {
      // Add an empty gap row between different time slots (without borders)
      if (slotIndex > 0 || (sortedDates.length === 1 && !isFirstSection)) {
        const gapRow = worksheet.addRow([]);
        gapRow.height = 14;
      }
      isFirstSection = false;

      const ordersInSlot = slotGroups.get(slotKey)!;
      ordersInSlot.sort((a, b) => a.orderNo - b.orderNo);

      // Get slot meta, number, and color
      const meta = slotMetaMap.get(slotKey.trim().toUpperCase());
      const slotNum = meta ? meta.slotIndex : (slotIndex + 1);

      const firstOrder = ordersInSlot[0];
      const cName = meta?.colorName || cleanColourName(firstOrder?.slotColorName, firstOrder?.slotColor);
      const slotDisplayText = `SLOT-${slotNum}/ ${cName || "BAND"}`;

      // Color hex for this slot
      const slotHex = meta?.colorHex || normalizeHex(firstOrder?.slotColor) || "06B6D4";
      const contrastTextColor = getContrastTextColor(slotHex);

      ordersInSlot.forEach((order, snIdx) => {
        const sn = snIdx + 1;
        const currentSl = totalSlCounter++;

        // Count ticket types: V, P, VV, VP
        let vCount = 0;
        let pCount = 0;
        let vvCount = 0;
        let vpCount = 0;
        let calculatedBaseAmount = 0;

        const isOrgOrder = Boolean(order.organization_name || (order.tags && order.tags.includes("ORGANISATION")));

        for (const item of order.items) {
          const tName = (item.ticket_name || "").toUpperCase();
          const qty = item.quantity || 1;
          calculatedBaseAmount += (item.ticket_price || 0) * qty;

          // Pure organisation reservations should NEVER count as V, P, VV, or VP tickets!
          if (isOrgOrder || tName.includes("ORGANISATION") || tName.includes("RESERVATION")) {
            // pure reservation slot lock; no standard ticket count
            continue;
          }

          if (tName.includes("VIP_PARTICIPANT") || tName.includes("VIP PARTICIPANT")) {
            vpCount += qty;
          } else if (tName.includes("VIP_VISITOR") || tName.includes("VIP VISITOR")) {
            vvCount += qty;
          } else if (tName.includes("PARTICIPANT")) {
            pCount += qty;
          } else if (tName.includes("VISITOR")) {
            vCount += qty;
          } else {
            pCount += qty;
          }
        }

        // Accumulate Day & Grand Totals
        dayV += vCount;
        dayP += pCount;
        dayVV += vvCount;
        dayVP += vpCount;

        grandTotalV += vCount;
        grandTotalP += pCount;
        grandTotalVV += vvCount;
        grandTotalVP += vpCount;
        grandTotalTickets += (vCount + pCount + vvCount + vpCount);

        const isPaid = order.payment_status.toLowerCase() === "paid";
        const hasZeroTotal = order.total_amount === 0 && (
          isPaid || 
          Boolean(order.applied_coupon) || 
          (order.tags && (order.tags.includes("COUPON") || order.tags.includes("VIP_BAND") || order.tags.includes("100%")))
        );
        const totalAmt = hasZeroTotal ? 0 : (order.total_amount > 0 ? order.total_amount : Math.round(calculatedBaseAmount * 1.18));
        const received = isPaid ? totalAmt : 0;
        const due = isPaid ? 0 : totalAmt;

        dayAmountReceived += received;
        dayAmountDue += due;

        grandTotalAmountReceived += received;
        grandTotalAmountDue += due;

        const simPodiumDisplay = isOrgOrder
          ? `[RESERVATION: ${order.organization_type || "GROUP"}]${order.expected_guests ? ` Headcount: ${order.expected_guests}` : ""}${order.special_requests ? ` | ${order.special_requests}` : ""}`
          : formatSimPodiumForExport(order);
        // Format coupon tag display if a coupon was used
        const couponCode = order.applied_coupon || order.coupon_code || "";
        let couponLabel = "";
        if (couponCode) {
          const discountType = order.coupon_discount_type || "percentage";
          const discountVal = order.coupon_discount_value !== undefined ? Number(order.coupon_discount_value) : 100;
          const discountDesc = discountType === "flat" ? `₹${discountVal} OFF` : `${discountVal}% OFF`;
          couponLabel = `COUPON: ${couponCode} (${discountDesc})`;
        }

        // Clean desk ref to normalize line breaks and trim extraneous whitespace
        let cleanDeskRef = order.payment_ref ? order.payment_ref.trim().replace(/\r\n/g, "\n").replace(/\n{2,}/g, "\n") : "-";
        const districtSplit = parseDistrictBillingBreakdown({
          tags: order.tags,
          paymentRef: order.payment_ref,
          totalAmount: totalAmt,
        });
        if (districtSplit.isDistrict) {
          const districtLine = districtSplit.districtCode
            ? `DISTRICT ZOMATO: ${districtSplit.districtCode} (₹${districtSplit.originalDistrictAmount})`
            : `DISTRICT ZOMATO (₹${districtSplit.originalDistrictAmount})`;
          if (districtSplit.hasUpgradeOrExtra) {
            const directLine = districtSplit.directRef
              ? `Direct Upgrade: ${districtSplit.directRef} (₹${districtSplit.directExtraAmount})`
              : `Direct Upgrade (₹${districtSplit.directExtraAmount})`;
            cleanDeskRef = `${districtLine}\n${directLine}`;
          } else {
            cleanDeskRef = districtLine;
          }
        }
        if (couponLabel) {
          cleanDeskRef = cleanDeskRef === "-" ? couponLabel : `${cleanDeskRef}\n${couponLabel}`;
        }

        // Dynamic row height calculated across ALL visual columns (Simulator, Desk Ref / UTR, Gateway Txn, Email, Name)
        const rowHeight = calculateBookingRowHeight(order, simPodiumDisplay, { simPodium: 30, deskRef: 30, gatewayTxn: 24 }, cleanDeskRef);

        // Order code display: show only clean order code (coupon details are in DESK REF / UTR)
        const orderDisplayCode = order.orderCode;

        const dataRow = worksheet.addRow([
          currentSl,
          sn,
          orderDisplayCode,
          order.name,
          order.phone,
          order.email,
          order.date,
          order.timeSlot,
          slotDisplayText,
          vCount > 0 ? vCount : "",
          pCount > 0 ? pCount : "",
          vvCount > 0 ? vvCount : "",
          vpCount > 0 ? vpCount : "",
          simPodiumDisplay,
          received > 0 ? `₹ ${received.toLocaleString("en-IN", { minimumFractionDigits: 2 })}` : "₹ 0.00",
          due > 0 ? `₹ ${due.toLocaleString("en-IN", { minimumFractionDigits: 2 })}` : "₹ 0.00",
          order.fulfillment_status,
          order.transaction_id || "-",
          cleanDeskRef
        ]);
        dataRow.height = rowHeight;

        // Apply solid borders and alignment
        for (let c = 1; c <= 19; c++) {
          const cell = dataRow.getCell(c);
          cell.border = thinBorder;
          cell.font = { name: "Calibri", size: 10 };

          if (c === 14) {
            // Column 14: TYPE OF SIM PODIUM (wrapText enabled for clean print display)
            cell.alignment = { 
              horizontal: simPodiumDisplay === "-" ? "center" : "left", 
              vertical: "middle", 
              wrapText: true 
            };
          } else if (c === 3 || c === 4 || c === 6 || c === 18 || c === 19) {
            cell.alignment = { horizontal: "left", vertical: "middle", wrapText: true };
          } else if (c === 15 || c === 16) {
            cell.alignment = { horizontal: "right", vertical: "middle" };
          } else {
            cell.alignment = { horizontal: "center", vertical: "middle" };
          }
        }

        // Fill Column 9 (SLOT NO / COLOUR) with that specific slot's color
        const slotCell = dataRow.getCell(9);
        slotCell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: `FF${slotHex}` }
        };
        slotCell.font = {
          name: "Calibri",
          size: 10,
          bold: true,
          color: { argb: `FF${contrastTextColor}` }
        };
      });
    });

    // If multiple dates are present (like in "All Bookings"), output the TOTAL for this specific day right here
    if (sortedDates.length > 1) {
      const dayTickets = dayV + dayP + dayVV + dayVP;

      // Blank separator before Day Totals
      const preDayTotalGap = worksheet.addRow([]);
      preDayTotalGap.height = 8;

      const dayTotalRow = worksheet.addRow([
        "", "", "", "", "", "", "", "",
        "TOTAL",
        dayV > 0 ? dayV : "",
        dayP > 0 ? dayP : "",
        dayVV > 0 ? dayVV : "",
        dayVP > 0 ? dayVP : "",
        "",
        dayAmountReceived > 0 ? `₹ ${dayAmountReceived.toLocaleString("en-IN", { minimumFractionDigits: 2 })}` : "₹ 0.00",
        dayAmountDue > 0 ? `₹ ${dayAmountDue.toLocaleString("en-IN", { minimumFractionDigits: 2 })}` : "₹ 0.00",
        "", "", ""
      ]);
      dayTotalRow.height = 24;

      for (let c = 1; c <= 19; c++) {
        const cell = dayTotalRow.getCell(c);
        if ((c >= 9 && c <= 13) || c === 15 || c === 16) {
          cell.border = thinBorder;
          cell.font = { name: "Calibri", size: 10, bold: true };
          cell.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFF0F0F0" }
          };
          if (c === 15 || c === 16) {
            cell.alignment = { horizontal: "right", vertical: "middle" };
          } else {
            cell.alignment = { horizontal: "center", vertical: "middle" };
          }
        }
      }

      // ROW: Total Tickets for this day
      const dayOverallRow = worksheet.addRow([
        "", "", "", "", "", "", "", "",
        "TOTAL TICKETS",
        dayTickets,
        "", "", "", "", "", "", "", "", ""
      ]);
      dayOverallRow.height = 24;

      const dayOverallRowNum = dayOverallRow.number;
      worksheet.mergeCells(`J${dayOverallRowNum}:M${dayOverallRowNum}`);

      for (let c = 9; c <= 13; c++) {
        const cell = dayOverallRow.getCell(c);
        cell.border = doubleBottomBorder;
        cell.font = { name: "Calibri", size: 11, bold: true };
        cell.alignment = { horizontal: "center", vertical: "middle" };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: { argb: "FFEAEAEA" }
        };
      }
    }
  });

  // Blank separator before Sheet Totals
  const preTotalGap = worksheet.addRow([]);
  preTotalGap.height = 12;

  // ROW: Sheet Totals (TOTAL / GRAND TOTAL row)
  const totalRowLabel = sortedDates.length > 1 ? "GRAND TOTAL" : "TOTAL";
  const overallTicketLabel = sortedDates.length > 1 ? "GRAND TOTAL TICKETS" : "TOTAL TICKETS";

  const totalRow = worksheet.addRow([
    "", "", "", "", "", "", "", "",
    totalRowLabel,
    grandTotalV > 0 ? grandTotalV : "",
    grandTotalP > 0 ? grandTotalP : "",
    grandTotalVV > 0 ? grandTotalVV : "",
    grandTotalVP > 0 ? grandTotalVP : "",
    "",
    grandTotalAmountReceived > 0 ? `₹ ${grandTotalAmountReceived.toLocaleString("en-IN", { minimumFractionDigits: 2 })}` : "₹ 0.00",
    grandTotalAmountDue > 0 ? `₹ ${grandTotalAmountDue.toLocaleString("en-IN", { minimumFractionDigits: 2 })}` : "₹ 0.00",
    "", "", ""
  ]);
  totalRow.height = 24;

  for (let c = 1; c <= 19; c++) {
    const cell = totalRow.getCell(c);
    if ((c >= 9 && c <= 13) || c === 15 || c === 16) {
      cell.border = thinBorder;
      cell.font = { name: "Calibri", size: 10, bold: true };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFE0E0E0" }
      };
      if (c === 15 || c === 16) {
        cell.alignment = { horizontal: "right", vertical: "middle" };
      } else {
        cell.alignment = { horizontal: "center", vertical: "middle" };
      }
    }
  }

  // ROW: Overall Total Tickets
  const overallRow = worksheet.addRow([
    "", "", "", "", "", "", "", "",
    overallTicketLabel,
    grandTotalTickets,
    "", "", "", "", "", "", "", "", ""
  ]);
  overallRow.height = 24;

  const overallRowNum = overallRow.number;
  worksheet.mergeCells(`J${overallRowNum}:M${overallRowNum}`);

  for (let c = 9; c <= 13; c++) {
    const cell = overallRow.getCell(c);
    cell.border = doubleBottomBorder;
    cell.font = { name: "Calibri", size: 11, bold: true };
    cell.alignment = { horizontal: "center", vertical: "middle" };
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFD6D6D6" }
    };
  }
}

/**
 * Generates and downloads an Excel report matching the exact Havoc presentation format:
 * - Each distinct booking date gets its own dedicated sheet tab (e.g. "Oct 18", "Oct 20", "Oct 21")
 * - If only one date is selected, that date's sheet is generated.
 * - If multiple dates are present, an additional "All Bookings" summary tab is also included.
 */
export async function generateBookingsExcelReport(
  bookings: BookingExportItem[],
  timeSlotsMetadata: { label: string; color?: string | null; color_name?: string | null; sort_order?: number }[] = [],
  reportTitle?: string
) {
  if (!bookings || bookings.length === 0) {
    throw new Error("No booking data available to export.");
  }

  // 1. Build a lookup for slot index/number, color hex, and color name
  const slotMetaMap = new Map<string, { slotIndex: number; colorHex: string; colorName: string }>();
  timeSlotsMetadata.forEach((ts, idx) => {
    const slotIdx = ts.sort_order !== undefined && ts.sort_order > 0 ? ts.sort_order : idx + 1;
    const cName = cleanColourName(ts.color_name, ts.color);
    const band = getSlotWristbandColor(ts.label, ts.color, ts.color_name);
    slotMetaMap.set(ts.label.trim().toUpperCase(), {
      slotIndex: slotIdx,
      colorHex: normalizeHex(band.hex),
      colorName: cName
    });
  });

  // Group items by order_number + date + time_slot
  // (An organisation booking or multi-slot order has multiple rows in DB, each representing a specific reserved slot)
  const ordersMap = new Map<string, OrderData>();

  // Infer accurate YYYY-MM-DD from each booking's own created_at BEFORE normalizeDateToYmd
  // (prevents "Oct 20" booked in Oct 2026 from becoming "2027-10-20" when exported in 2027)
  const inferBookingYmd = (rawDate?: string | null, createdAt?: string | null): string => {
    const raw = (rawDate || "").trim();
    if (!raw || raw === "UNASSIGNED") return "UNASSIGNED";
    if (/\b20\d{2}\b/.test(raw)) {
      return normalizeDateToYmd(raw) || raw;
    }
    let anchorYear = new Date().getFullYear();
    let anchorMonth = new Date().getMonth();
    if (createdAt) {
      const cd = new Date(createdAt);
      if (!isNaN(cd.getTime()) && cd.getFullYear() >= 2020) {
        anchorYear = cd.getFullYear();
        anchorMonth = cd.getMonth();
      }
    }
    const parsed = parseBookingDate(raw, anchorYear);
    if (!parsed) return normalizeDateToYmd(raw) || raw;
    let finalYear = anchorYear;
    if (anchorMonth >= 9 && parsed.getMonth() <= 2) {
      finalYear = anchorYear + 1;
    }
    const m = String(parsed.getMonth() + 1).padStart(2, "0");
    const d = String(parsed.getDate()).padStart(2, "0");
    return `${finalYear}-${m}-${d}`;
  };

  for (const b of bookings) {
    const orderNum = b.order_number || b.id;
    // Canonicalize booking date using booking's own created_at year so old Oct 2026 stays 2026-10-xx
    const canonicalDate = inferBookingYmd(b.booking_date, b.created_at);
    // Separate by slot so every reserved slot appears in its corresponding time slot in the Excel sheet
    const groupKey = `${orderNum}_${canonicalDate}_${b.time_slot || ""}`;
    if (!ordersMap.has(groupKey)) {
      ordersMap.set(groupKey, {
        orderNo: orderNum,
        orderCode: b.order_code || `#PAYDUE_FZ_${orderNum}`,
        name: b.customer_name || "Guest",
        phone: b.customer_phone || "",
        email: b.customer_email || "",
        date: canonicalDate,
        timeSlot: b.time_slot || "",
        slotColor: b.slot_color || "",
        slotColorName: b.slot_color_name || "",
        payment_status: b.payment_status || "Unpaid",
        fulfillment_status: b.fulfillment_status || "Unfulfilled",
        total_amount: Number(b.total_amount || 0),
        applied_coupon: b.applied_coupon || b.coupon_code || "",
        coupon_code: b.coupon_code || b.applied_coupon || "",
        coupon_discount_type: b.coupon_discount_type,
        coupon_discount_value: b.coupon_discount_value,
        payment_ref: b.payment_ref || "",
        transaction_id: b.transaction_id || "",
        simulator_name: b.simulator_name || "",
        simulator_slot: b.simulator_slot || "",
        organization_name: b.organization_name || "",
        organization_type: b.organization_type || "",
        expected_guests: Number(b.expected_guests || 0),
        special_requests: b.special_requests || "",
        tags: b.tags || "",
        items: []
      });
    } else {
      const existing = ordersMap.get(groupKey)!;
      if (b.organization_name && !existing.organization_name) {
        existing.organization_name = b.organization_name;
        existing.organization_type = b.organization_type;
        existing.expected_guests = Number(b.expected_guests || 0);
        existing.special_requests = b.special_requests;
      }
      if (b.tags && !existing.tags) {
        existing.tags = b.tags;
      }
      if (b.applied_coupon && !existing.applied_coupon) {
        existing.applied_coupon = b.applied_coupon;
      }
      if (b.coupon_code && !existing.coupon_code) {
        existing.coupon_code = b.coupon_code;
      }
      if (b.coupon_discount_type && !existing.coupon_discount_type) {
        existing.coupon_discount_type = b.coupon_discount_type;
      }
      if (b.coupon_discount_value !== undefined && existing.coupon_discount_value === undefined) {
        existing.coupon_discount_value = b.coupon_discount_value;
      }
      if (b.payment_ref && !existing.payment_ref) {
        existing.payment_ref = b.payment_ref;
      }
      if (b.transaction_id && !existing.transaction_id) {
        existing.transaction_id = b.transaction_id;
      }
      if (b.simulator_name) {
        if (!existing.simulator_name) {
          existing.simulator_name = b.simulator_name;
          existing.simulator_slot = b.simulator_slot;
        } else if (!existing.simulator_name.includes(b.simulator_name)) {
          existing.simulator_name = `${existing.simulator_name} | ${b.simulator_name}`;
        }
      }
    }
    ordersMap.get(groupKey)!.items.push(b);
  }

  const allOrders = Array.from(ordersMap.values());

  // Group orders by canonical YYYY-MM-DD using each order's own created_at to infer the year
  // (prevents "Oct 20" booked in Oct 2026 from becoming "2027-10-20" in Jan 2027)
  const inferOrderYmd = (order: OrderData): string => {
    const raw = (order.date || "").trim();
    if (!raw || raw === "UNASSIGNED") return "UNASSIGNED";
    if (/\b20\d{2}\b/.test(raw)) {
      return normalizeDateToYmd(raw) || raw;
    }
    let anchorYear = new Date().getFullYear();
    let anchorMonth = new Date().getMonth();
    const earliest = order.items
      .map((it) => (it.created_at ? new Date(it.created_at) : null))
      .filter((d): d is Date => Boolean(d && !isNaN(d.getTime()) && d.getFullYear() >= 2020))
      .sort((a, b) => a.getTime() - b.getTime())[0];
    if (earliest) {
      anchorYear = earliest.getFullYear();
      anchorMonth = earliest.getMonth();
    }
    const parsed = parseBookingDate(raw, anchorYear);
    if (!parsed) return normalizeDateToYmd(raw) || raw;
    let finalYear = anchorYear;
    if (anchorMonth >= 9 && parsed.getMonth() <= 2) {
      finalYear = anchorYear + 1;
    }
    const m = String(parsed.getMonth() + 1).padStart(2, "0");
    const d = String(parsed.getDate()).padStart(2, "0");
    return `${finalYear}-${m}-${d}`;
  };

  const dateGroups = new Map<string, OrderData[]>();
  for (const order of allOrders) {
    const dKey = inferOrderYmd(order);
    if (!dateGroups.has(dKey)) {
      dateGroups.set(dKey, []);
    }
    dateGroups.get(dKey)!.push(order);
  }

  // Extract explicit year directly from the canonical YYYY-MM-DD key
  const detectedYearByDate = new Map<string, number>();
  for (const dKey of dateGroups.keys()) {
    const ym = dKey.match(/^(\d{4})-/);
    detectedYearByDate.set(dKey, ym ? parseInt(ym[1], 10) : new Date().getFullYear());
  }

  // Reference timestamps for today and previous day (yesterday)
  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const startOfYesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1).getTime();

  // Sort distinct dates chronologically using accurate per-date timestamps
  const allSortedDates = Array.from(dateGroups.keys()).sort((a, b) => {
    const metaA = formatFullDateBanner(a, undefined, detectedYearByDate.get(a));
    const metaB = formatFullDateBanner(b, undefined, detectedYearByDate.get(b));
    return metaA.sortTimestamp - metaB.sortTimestamp;
  });

  // Separate dates into past dates and present/future dates
  const pastDates: string[] = [];
  const presentAndFutureDates: string[] = [];

  for (const dKey of allSortedDates) {
    const parsed = parseBookingDate(dKey, detectedYearByDate.get(dKey));
    if (!parsed) {
      // Keep unassigned or custom labels in present/future
      presentAndFutureDates.push(dKey);
      continue;
    }
    const dateMidnight = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()).getTime();
    if (dateMidnight < startOfToday) {
      pastDates.push(dKey);
    } else {
      presentAndFutureDates.push(dKey);
    }
  }

  // Include 2 consecutive past dates (e.g. T-2 and T-1, or the 2 most recent past dates with bookings)
  const startOfTwoDaysAgo = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 2).getTime();
  const calendarTwoPastDates = pastDates.filter(dKey => {
    const parsed = parseBookingDate(dKey, detectedYearByDate.get(dKey));
    if (!parsed) return false;
    const dateMidnight = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()).getTime();
    return dateMidnight >= startOfTwoDaysAgo && dateMidnight < startOfToday;
  });

  const selectedPastDates = calendarTwoPastDates.length >= 2
    ? calendarTwoPastDates
    : (pastDates.length >= 2 ? pastDates.slice(-2) : (calendarTwoPastDates.length > 0 ? calendarTwoPastDates : pastDates));

  // Ordered day tabs: 2 Consecutive Past Days -> Present Day (Today) -> Future Dates
  const targetDayDates = [...selectedPastDates, ...presentAndFutureDates];

  // If the user explicitly filtered for historical dates (all in past with no recent past/today/future),
  // fallback to allSortedDates so historical exports are preserved.
  const isHistoricalOnly = presentAndFutureDates.length === 0 && selectedPastDates.length === 0;
  const sortedDates = isHistoricalOnly ? allSortedDates : (targetDayDates.length > 0 ? targetDayDates : allSortedDates);

  // Create Excel Workbook
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Havoc RC Funzone";
  workbook.created = new Date();

  // 1. "All Bookings" master sheet contains ALL bookings (complete archive)
  const allSheet = workbook.addWorksheet("All Bookings", { 
    views: [{ showGridLines: true }],
    pageSetup: {
      paperSize: 9,
      orientation: "landscape",
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0
    }
  });
  renderDaySheet(allSheet, "ALL BOOKINGS REPORT", allOrders, slotMetaMap);

  // 2. Day tabs only show present date (today) and future dates (past dates omitted)
  const usedTabNames = new Set<string>(["All Bookings"]);

  for (const dateKey of sortedDates) {
    const { bannerTitle, sheetTabName } = formatFullDateBanner(dateKey, reportTitle, detectedYearByDate.get(dateKey));

    // Ensure tab name is unique and valid for Excel (max 31 chars, no invalid chars : \ / ? * [ ])
    let cleanTab = sheetTabName.replace(/[:\\/?*\[\]]/g, "_").slice(0, 31);
    let counter = 1;
    while (usedTabNames.has(cleanTab)) {
      cleanTab = `${sheetTabName.slice(0, 27)} (${counter++})`;
    }
    usedTabNames.add(cleanTab);

    const ordersForThisDay = dateGroups.get(dateKey) || [];
    const daySheet = workbook.addWorksheet(cleanTab, { 
      views: [{ showGridLines: true }],
      pageSetup: {
        paperSize: 9,
        orientation: "landscape",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: ordersForThisDay.length <= 35 ? 1 : 0
      }
    });
    renderDaySheet(daySheet, bannerTitle, ordersForThisDay, slotMetaMap);
  }

  // Generate buffer and trigger browser download
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  });

  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  const downloadFileName = sortedDates.length === 1 
    ? `Havoc_Funzone_Report_${sortedDates[0].replace(/\s+/g, "_")}.xlsx`
    : `Havoc_Funzone_Report_Multi_Day.xlsx`;
  anchor.download = downloadFileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.URL.revokeObjectURL(url);
}
