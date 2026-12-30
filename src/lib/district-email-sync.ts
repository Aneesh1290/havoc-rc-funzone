import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import {
  db,
  addBatchBooking,
  checkIfDistrictSlotClosed,
  createDistrictWaitingBooking,
  getTickets,
  getTimeSlots,
  getSiteSetting,
  setSiteSetting,
  updateOrderGroupStatus,
  updateOrderGroupTags,
} from "./db";
import {
  isLikelyDistrictEmail,
  parseDistrictBookingEmail,
} from "./district-email-parser";
import { sendBookingConfirmationEmail } from "./email";
import {
  sendBookingConfirmationWhatsApp,
  notifyAdminsBookingWhatsApp,
} from "./whatsapp";

export interface DistrictSyncResult {
  success: boolean;
  configured: boolean;
  error?: string;
  scanned: number;
  imported: number;
  queuedWaiting: number;
  skippedDuplicate: number;
  failed: number;
  importedOrders: Array<{
    bookingCode: string;
    orderCode: string;
    customerName: string;
    totalAmount: number;
  }>;
  errors: string[];
}

function logSyncAttempt(entry: {
  messageId?: string | null;
  bookingCode?: string | null;
  orderNumber?: number | null;
  subject?: string | null;
  status: "imported" | "waiting" | "duplicate" | "failed";
  rawError?: string | null;
}) {
  try {
    db.prepare(`
      INSERT INTO district_email_sync_log (message_id, booking_code, order_number, subject, status, raw_error, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      entry.messageId || null,
      entry.bookingCode || null,
      entry.orderNumber || null,
      entry.subject || null,
      entry.status,
      entry.rawError || null,
      new Date().toISOString()
    );
  } catch (e) {
    console.error("[District Sync] Failed to write log entry:", e);
  }
}

function isBookingCodeAlreadyImported(bookingCode: string, messageId?: string | null): boolean {
  if (messageId) {
    const byMsg = db
      .prepare("SELECT id FROM district_email_sync_log WHERE message_id = ? AND status IN ('imported', 'duplicate') LIMIT 1")
      .get(messageId);
    if (byMsg) return true;
  }

  if (bookingCode) {
    const byLog = db
      .prepare("SELECT id FROM district_email_sync_log WHERE booking_code = ? AND status IN ('imported', 'waiting') LIMIT 1")
      .get(bookingCode);
    if (byLog) return true;

    const byWaiting = db
      .prepare("SELECT id FROM district_waiting_bookings WHERE booking_code = ? LIMIT 1")
      .get(bookingCode);
    if (byWaiting) return true;

    const byRef = db
      .prepare("SELECT id FROM bookings WHERE payment_ref LIKE ? LIMIT 1")
      .get(`%${bookingCode}%`);
    if (byRef) return true;
  }

  return false;
}

export async function syncDistrictBookingEmails(options?: {
  lookbackDays?: number;
}): Promise<DistrictSyncResult> {
  const host = (process.env.DISTRICT_IMAP_HOST || "").trim();
  const port = Number(process.env.DISTRICT_IMAP_PORT || 993);
  const user = (process.env.DISTRICT_IMAP_USER || "").trim();
  const pass = (process.env.DISTRICT_IMAP_PASS || "").trim();

  if (!host || !user || !pass) {
    return {
      success: false,
      configured: false,
      error:
        "District IMAP credentials are not configured. Set DISTRICT_IMAP_HOST, DISTRICT_IMAP_USER, and DISTRICT_IMAP_PASS in Render environment variables.",
      scanned: 0,
      imported: 0,
      queuedWaiting: 0,
      skippedDuplicate: 0,
      failed: 0,
      importedOrders: [],
      errors: [],
    };
  }

  const lookbackDays = Math.max(1, Math.min(90, options?.lookbackDays ?? 14));
  const sinceDate = new Date(Date.now() - lookbackDays * 24 * 60 * 60 * 1000);

  const client = new ImapFlow({
    host,
    port,
    secure: port === 993,
    auth: { user, pass },
    logger: false,
  });

  const result: DistrictSyncResult = {
    success: true,
    configured: true,
    scanned: 0,
    imported: 0,
    queuedWaiting: 0,
    skippedDuplicate: 0,
    failed: 0,
    importedOrders: [],
    errors: [],
  };

  try {
    await client.connect();
    const lock = await client.getMailboxLock("INBOX");

    try {
      const tickets = getTickets();
      const timeSlots = getTimeSlots(false);
      const fallbackTicket = tickets.find((t) => t.active === 1) || tickets[0];

      const lastUidRaw = Number(getSiteSetting("district_imap_last_uid", "0") || 0);
      const lastUid = Number.isFinite(lastUidRaw) && lastUidRaw > 0 ? lastUidRaw : 0;

      // After the initial scan, only query UIDs strictly greater than lastUid (near-zero bandwidth!)
      const searchCriteria = lastUid > 0 ? { uid: `${lastUid + 1}:*` } : { since: sinceDate };
      const rawUids = await client.search(searchCriteria, { uid: true });
      const uids = (rawUids || []).filter((u) => u > lastUid).sort((a, b) => a - b);
      if (uids.length === 0) {
        return result;
      }

      let maxProcessedUid = lastUid;

      for (const uid of uids) {
        if (uid > maxProcessedUid) maxProcessedUid = uid;
        result.scanned += 1;
        let subject = "";
        let messageId: string | null = null;

        try {
          // 1. Fetch tiny envelope headers first (~200 bytes) before downloading the full body
          const headerMsg = await client.fetchOne(uid, { envelope: true }, { uid: true });
          if (!headerMsg) continue;

          const env = headerMsg.envelope;
          const envSubject = env?.subject || "";
          const envFrom = (env?.from || [])
            .map((a) => `${a.name || ""} <${a.address || ""}>`)
            .join(" ");
          const envMsgId = env?.messageId || null;
          subject = envSubject;
          messageId = envMsgId;

          // Skip emails we already processed
          if (envMsgId && isBookingCodeAlreadyImported("", envMsgId)) {
            result.skippedDuplicate += 1;
            continue;
          }

          // Skip emails whose headers clearly aren't District (direct or forwarded "You have a new purchase")
          const looksLikeDistrictHeader =
            envFrom.toLowerCase().includes("district.in") ||
            envSubject.toLowerCase().includes("new purchase");
          if (!looksLikeDistrictHeader) {
            continue;
          }

          // 2. Only download the full email body ONCE for matching unseen District emails
          const msg = await client.fetchOne(uid, { source: true }, { uid: true });
          if (!msg || !msg.source) continue;

          const parsed = await simpleParser(msg.source);
          subject = parsed.subject || envSubject;
          messageId = parsed.messageId || envMsgId || null;
          const fromText = parsed.from?.text || envFrom;
          const bodyText = parsed.text || "";
          const bodyHtml = typeof parsed.html === "string" ? parsed.html : "";

          if (!isLikelyDistrictEmail(subject, fromText, `${bodyText}\n${bodyHtml}`)) {
            continue;
          }

          if (isBookingCodeAlreadyImported("", messageId)) {
            result.skippedDuplicate += 1;
            continue;
          }

          const booking = parseDistrictBookingEmail({
            html: bodyHtml,
            text: bodyText,
            emailDate: parsed.date || new Date(),
            tickets,
            timeSlots,
          });

          if (!booking || booking.items.length === 0) {
            result.failed += 1;
            const errMsg = `Could not parse booking items from email: "${subject}"`;
            result.errors.push(errMsg);
            logSyncAttempt({ messageId, subject, status: "failed", rawError: errMsg });
            continue;
          }

          // Extra safety net: if every parsed item is clearly a Sim Podium rig and none match an RC Fun Zone ticket, skip silently
          const isSimRigName = (name: string) => {
            const n = (name || "").toLowerCase();
            return (
              n.includes("race sim") ||
              n.includes("flight sim") ||
              n.includes("rc flying") ||
              n.includes("playstation") ||
              n.includes("ps5")
            );
          };
          if (booking.items.every((it) => !it.ticketId && isSimRigName(it.rawName))) {
            continue;
          }

          if (isBookingCodeAlreadyImported(booking.bookingCode, messageId)) {
            result.skippedDuplicate += 1;
            logSyncAttempt({
              messageId,
              bookingCode: booking.bookingCode,
              subject,
              status: "duplicate",
            });
            continue;
          }

          const batchItems = booking.items.map((item) => {
            const ticketId = item.ticketId || fallbackTicket?.id;
            if (!ticketId) {
              throw new Error(`No matching ticket found for District item "${item.rawName}"`);
            }
            return {
              ticketId,
              ticketName: item.matchedTicketName || item.rawName,
              date: booking.eventDate,
              timeSlot: booking.timeSlot,
              quantity: item.quantity,
              itemTotal: item.amount,
            };
          });

          // If the requested date or slot is closed/blocked, create the order directly with WAITING LIST tag
          // and leave time_slot unassigned (same flow as Sim Podium) until admin assigns a real slot & approves.
          const closureCheck = checkIfDistrictSlotClosed(
            booking.eventDate,
            booking.timeSlot,
            batchItems.map((b) => b.ticketId)
          );

          const effectiveBatchItems = closureCheck.closed
            ? batchItems.map((b) => ({ ...b, timeSlot: "Waiting List (Unassigned)" }))
            : batchItems;

          const created = addBatchBooking(
            effectiveBatchItems,
            booking.customerName,
            booking.customerEmail,
            booking.customerPhone,
            null,
            "Paid"
          );

          if (!created) {
            throw new Error("addBatchBooking returned null");
          }

          const paymentRef = `DISTRICT ZOMATO: ${booking.bookingCode}`;
          updateOrderGroupStatus(created.orderNumber, "Paid", undefined, paymentRef);

          const unmatchedNotes = booking.items
            .filter((it) => !it.ticketId)
            .map((it) => `${it.quantity}x ${it.rawName}`);
          const tagParts = ["[District Zomato]"];
          if (closureCheck.closed) {
            tagParts.push("[WAITING LIST]");
            tagParts.push(`[Original District Slot: ${booking.eventDate} ${booking.timeSlot}]`);
            if (closureCheck.reason) {
              tagParts.push(`[Closed: ${closureCheck.reason}]`);
            }
          }
          if (unmatchedNotes.length > 0) {
            tagParts.push(`[Verify item: ${unmatchedNotes.join(", ")}]`);
          }
          updateOrderGroupTags(created.orderNumber, tagParts.join(" "));

          const orderCode = `#PAID_FZ_${created.orderNumber}`;
          logSyncAttempt({
            messageId,
            bookingCode: booking.bookingCode,
            orderNumber: created.orderNumber,
            subject,
            status: closureCheck.closed ? "waiting" : "imported",
            rawError: closureCheck.closed ? closureCheck.reason : null,
          });

          if (closureCheck.closed) {
            result.queuedWaiting += 1;
            result.importedOrders.push({
              bookingCode: booking.bookingCode,
              orderCode,
              customerName: `${booking.customerName} [WAITING LIST]`,
              totalAmount: booking.totalAmount,
            });
            continue;
          }

          // Send same confirmation Email & WhatsApp alerts as normal website bookings
          const notifyItems = batchItems.map((bi) => {
            const tObj = tickets.find((t) => t.id === bi.ticketId);
            return {
              ticketName: tObj?.name || "RC Fun Zone Pass",
              quantity: bi.quantity,
              date: bi.date,
              timeSlot: bi.timeSlot,
              itemTotal: bi.itemTotal,
            };
          });

          if (booking.customerEmail) {
            sendBookingConfirmationEmail({
              orderId: orderCode,
              customerName: booking.customerName,
              customerEmail: booking.customerEmail,
              customerPhone: booking.customerPhone,
              totalAmount: booking.totalAmount,
              paymentStatus: "Paid",
              source: "District Zomato",
              paymentRef,
              orderUrl: `https://havocrcfunzone.in/admin/bookings/${created.primaryId}`,
              items: notifyItems,
            }).catch((err) =>
              console.error("[District Sync] Async confirmation email error:", err)
            );
          }

          if (booking.customerPhone) {
            sendBookingConfirmationWhatsApp({
              orderId: orderCode,
              customerName: booking.customerName,
              customerPhone: booking.customerPhone,
              totalAmount: booking.totalAmount,
              paymentStatus: "Paid",
              items: notifyItems,
            }).catch((err) =>
              console.error("[District Sync] Async confirmation WhatsApp error:", err)
            );

            notifyAdminsBookingWhatsApp({
              orderId: orderCode,
              customerName: booking.customerName,
              customerPhone: booking.customerPhone,
              totalAmount: booking.totalAmount,
              paymentStatus: "Paid",
              items: notifyItems,
            }).catch((err) =>
              console.error("[District Sync] Async admin WhatsApp alert error:", err)
            );
          }

          result.imported += 1;
          result.importedOrders.push({
            bookingCode: booking.bookingCode,
            orderCode,
            customerName: booking.customerName,
            totalAmount: booking.totalAmount,
          });
        } catch (msgErr: any) {
          result.failed += 1;
          const errMsg = msgErr?.message || "Unknown error parsing District email";
          result.errors.push(errMsg);
          logSyncAttempt({ messageId, subject, status: "failed", rawError: errMsg });
        }
      }

      if (maxProcessedUid > lastUid) {
        setSiteSetting("district_imap_last_uid", String(maxProcessedUid));
      }
    } finally {
      lock.release();
    }
  } catch (err: any) {
    result.success = false;
    result.error = err?.message || "Failed to connect to District IMAP mailbox.";
  } finally {
    try {
      await client.logout();
    } catch {}
  }

  return result;
}
