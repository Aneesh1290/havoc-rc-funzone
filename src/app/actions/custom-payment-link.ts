"use server";

import crypto from "crypto";
import { checkSessionAction } from "@/app/login/actions";
import { hasUserPermission } from "@/lib/permissions";
import { 
  db,
  createDeskPaymentLink, 
  createOnlineCheckoutHold, 
  getNextOrderNumber,
  getSiteSetting,
  getAllDeskPaymentLinks,
  getDeskPaymentLinkByToken
} from "@/lib/db";
import { processIciciRefund } from "@/lib/icici";
import { sendPaymentLinkWhatsApp } from "@/lib/whatsapp";
import { sendPaymentLinkEmail } from "@/lib/email";
import { formatOrderNumber } from "@/lib/order-utils";

export interface CreateCustomPaymentLinkParams {
  amount: number;
  customerName: string;
  customerPhone?: string;
  countryCode?: string;
  customerEmail?: string;
  purpose?: string;
  notes?: string;
  sendWhatsApp?: boolean;
}

export async function createCustomPaymentLinkAction(params: CreateCustomPaymentLinkParams) {
  try {
    const session = await checkSessionAction();
    if (!session || (!hasUserPermission(session, "bookings:status") && !hasUserPermission(session, "bookings:payment") && !hasUserPermission(session, "bookings:reserve"))) {
      return { success: false, error: "Access denied: Status or payment permission required." };
    }

    const amount = Number(params.amount);
    if (isNaN(amount) || amount <= 0) {
      return { success: false, error: "Please enter a valid amount greater than ₹0." };
    }

    const cleanName = (params.customerName || "").trim() || "Customer";
    const cleanPhone = (params.customerPhone || "").trim();
    const countryCode = params.countryCode || "+91";
    const cleanEmail = (params.customerEmail || "").trim();
    const purpose = (params.purpose || "").trim() || "Custom Payment";
    const notes = (params.notes || "").trim();

    // 1. Generate secure desk payment token WITHOUT creating an order in bookings
    const token = crypto.randomBytes(16).toString("hex");
    const shortCode = `#PL_${token.slice(0, 6).toUpperCase()}`;

    createDeskPaymentLink({
      token,
      customer_name: cleanName,
      customer_phone: cleanPhone || "9999999999",
      country_code: countryCode,
      total_amount: amount,
      booking_ids: [],
    });

    // 2. Current IST / local date string
    const todayStr = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(new Date());

    // 3. Pre-create online hold record for ICICI callback verification
    const attemptSuffix = Date.now().toString().slice(-6);
    const tempTxnId = `TXN_RC_${attemptSuffix}`;

    const defaultTicket = db.prepare("SELECT id FROM tickets WHERE active = 1 ORDER BY id ASC LIMIT 1").get() as { id: number } | undefined;
    const ticketId = defaultTicket?.id || 1;

    createOnlineCheckoutHold({
      txn_id: tempTxnId,
      customer_name: cleanName,
      customer_email: cleanEmail,
      customer_phone: cleanPhone,
      amount: amount,
      items_json: JSON.stringify([{
        ticketId,
        ticket_id: ticketId,
        ticketName: purpose,
        date: todayStr,
        booking_date: todayStr,
        timeSlot: purpose,
        time_slot: purpose,
        quantity: 1,
        itemTotal: amount
      }]),
      whatsapp_consent: 1,
    });

    const formattedOrderCode = shortCode;
    const orderNumber = 0;
    const bookingId = 0;

    // 7. Base application URL
    const returnBase = process.env.ICICI_RETURN_BASE 
      || process.env.NEXT_PUBLIC_APP_URL 
      || (process.env.NODE_ENV === "production" ? "https://havocrcfunzone.in" : "https://havocrcfunzone.in");

    const paymentUrl = `${returnBase}/pay/${token}`;

    // 8. 1-Click WhatsApp link (wa.me)
    let waMeUrl: string | undefined;
    const digitsOnlyPhone = cleanPhone.replace(/\D/g, "");
    if (digitsOnlyPhone) {
      const countryDigits = countryCode.replace(/\D/g, "") || "91";
      const fullDigits = `${countryDigits}${digitsOnlyPhone}`;
      const brandName = getSiteSetting("desk_payment_brand_name", "Havoc RC Fun Zone");
      const waText = `Hi ${cleanName}! Here is your payment link for ₹${amount.toLocaleString("en-IN")} (${purpose}) from ${brandName}: ${paymentUrl}`;
      waMeUrl = `https://wa.me/${fullDigits}?text=${encodeURIComponent(waText)}`;
    }

    // 9. QR Code image url
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=260x260&margin=8&data=${encodeURIComponent(paymentUrl)}`;

    // 10. Attempt automatic WhatsApp dispatch if requested and phone provided
    let waAutoSent = false;
    let waError: string | undefined;
    if (params.sendWhatsApp && digitsOnlyPhone && digitsOnlyPhone.length >= 7) {
      try {
        const brandName = getSiteSetting("desk_payment_brand_name", "Havoc RC Fun Zone");
        const waRes = await sendPaymentLinkWhatsApp({
          customerName: cleanName,
          customerPhone: digitsOnlyPhone,
          countryCode: countryCode,
          totalAmount: amount,
          paymentUrl,
          brandName,
          bookingDate: todayStr,
          timeSlot: purpose,
          orderSummary: `Custom Payment of ₹${amount.toLocaleString("en-IN")} for ${purpose}`,
          orderId: formattedOrderCode
        });
        if (waRes.success) {
          waAutoSent = true;
        } else {
          waError = waRes.message;
        }
      } catch (err: any) {
        waError = err.message;
      }
    }

    // 10b. Attempt automatic Email dispatch if customerEmail is provided
    let emailSent = false;
    if (cleanEmail && cleanEmail.includes("@")) {
      try {
        const emailRes = await sendPaymentLinkEmail({
          toEmail: cleanEmail,
          customerName: cleanName,
          amount,
          purpose,
          paymentUrl,
          orderCode: formattedOrderCode,
        });
        emailSent = Boolean(emailRes?.success);
      } catch (emailErr) {
        console.error("[Custom Payment Link Email Error]", emailErr);
      }
    }

    return {
      success: true,
      token,
      paymentUrl,
      orderCode: formattedOrderCode,
      orderNumber,
      bookingId,
      totalAmount: amount,
      waMeUrl,
      qrUrl,
      waAutoSent,
      waError,
      emailSent
    };
  } catch (err: any) {
    console.error("[createCustomPaymentLinkAction Error]", err);
    return {
      success: false,
      error: err.message || "Failed to create custom payment link."
    };
  }
}

export async function fetchCustomPaymentLinksAction(limit: number = 100) {
  try {
    const session = await checkSessionAction();
    if (!session) {
      return { success: false, error: "Unauthorized", links: [] };
    }

    const returnBase = process.env.ICICI_RETURN_BASE 
      || process.env.NEXT_PUBLIC_APP_URL 
      || (process.env.NODE_ENV === "production" ? "https://havocrcfunzone.in" : "https://havocrcfunzone.in");

    const rawLinks = getAllDeskPaymentLinks(limit);
    const links = rawLinks.map(l => {
      const orderCode = l.order_number ? formatOrderNumber(l.order_number, l.order_prefix || 'PAYDUE') : `#PL_${l.token.slice(0, 6).toUpperCase()}`;
      const isRefunded = l.status === 'refunded' || (l.actual_payment_status && l.actual_payment_status.toLowerCase() === 'refunded');
      const isPaid = !isRefunded && (l.status === 'completed' || (l.actual_payment_status && l.actual_payment_status.toLowerCase() === 'paid'));
      const paymentUrl = `${returnBase}/pay/${l.token}`;

      // Clean phone for WhatsApp direct URL
      const cleanDigits = (l.customer_phone || '').replace(/\D/g, '');
      const countryDigits = (l.country_code || '+91').replace(/\D/g, '') || '91';
      let phoneParam = '';
      if (cleanDigits.length === 10) {
        phoneParam = `${countryDigits}${cleanDigits}`;
      } else if (cleanDigits.length > 10) {
        phoneParam = cleanDigits;
      }

      const waText = `Hi ${l.customer_name || 'there'}! Here is your payment link for ₹${Number(l.total_amount).toFixed(2)} (${l.purpose || 'Custom Payment'}) from Havoc RC Fun Zone:\n${paymentUrl}`;
      const waUrl = phoneParam ? `https://wa.me/${phoneParam}?text=${encodeURIComponent(waText)}` : `https://api.whatsapp.com/send?text=${encodeURIComponent(waText)}`;

      return {
        id: l.id,
        token: l.token,
        customer_name: l.customer_name,
        customer_phone: l.customer_phone,
        country_code: l.country_code,
        amount: Number(l.total_amount),
        status: isRefunded ? 'REFUNDED' : isPaid ? 'PAID' : (l.status === 'expired' ? 'EXPIRED' : 'PENDING'),
        created_at: l.created_at,
        paid_at: l.paid_at,
        payment_ref: l.payment_ref,
        order_code: orderCode,
        purpose: l.purpose,
        notes: l.notes,
        payment_url: paymentUrl,
        wa_url: waUrl
      };
    });

    return {
      success: true,
      links
    };
  } catch (err: any) {
    console.error('[fetchCustomPaymentLinksAction Error]', err);
    return {
      success: false,
      error: err.message || "Failed to load payment links",
      links: []
    };
  }
}

export async function refundCustomPaymentLinkAction(params: {
  token: string;
  refundAmount?: number;
  reason?: string;
}) {
  try {
    const session = await checkSessionAction();
    if (!session || (!hasUserPermission(session, "bookings:payment") && !hasUserPermission(session, "bookings:status"))) {
      return { success: false, error: "Access denied: Payment permission required to issue refunds." };
    }

    const link = getDeskPaymentLinkByToken(params.token);
    if (!link) {
      return { success: false, error: "Payment link not found." };
    }

    if (link.status === ("refunded" as any)) {
      return { success: false, error: "This payment link has already been refunded." };
    }

    if (link.status !== "completed" || !link.payment_ref) {
      return { success: false, error: "Only completed (PAID) payment links with a gateway reference can be refunded." };
    }

    const amountToRefund = params.refundAmount !== undefined ? Number(params.refundAmount) : Number(link.total_amount);
    if (isNaN(amountToRefund) || amountToRefund <= 0 || amountToRefund > Number(link.total_amount)) {
      return { success: false, error: `Invalid refund amount. Must be between ₹1 and ₹${link.total_amount}.` };
    }

    // Look up original merchantTxnNo (TXN_RC_...) from payment_gateway_logs
    let originalTxnNo = link.payment_ref;
    try {
      const logRow = db.prepare(`
        SELECT merchant_txn_no FROM payment_gateway_logs
        WHERE gateway_txn_id = ? AND merchant_txn_no IS NOT NULL
        ORDER BY id DESC LIMIT 1
      `).get(link.payment_ref) as { merchant_txn_no?: string } | undefined;
      if (logRow?.merchant_txn_no) {
        originalTxnNo = logRow.merchant_txn_no;
      }
    } catch (_) {}

    const refundTxnNo = `REF_PL_${link.id}_${Date.now().toString().slice(-4)}`;
    const refundResult = await processIciciRefund({
      originalTxnNo: String(originalTxnNo),
      refundAmount: amountToRefund,
      refundTxnNo,
      reason: params.reason || "Staff issued refund for payment link"
    });

    if (!refundResult.success) {
      return {
        success: false,
        error: refundResult.description || "ICICI gateway rejected the refund request."
      };
    }

    db.prepare(`
      UPDATE desk_payment_links
      SET status = 'refunded', payment_ref = ?
      WHERE token = ?
    `).run(`${link.payment_ref} | REF:${refundResult.refundTxnId || refundTxnNo}`, params.token);

    return {
      success: true,
      refundTxnId: refundResult.refundTxnId || refundTxnNo,
      refundAmount: amountToRefund
    };
  } catch (err: any) {
    console.error("[refundCustomPaymentLinkAction Error]", err);
    return {
      success: false,
      error: err.message || "Failed to process refund."
    };
  }
}

export async function deleteCustomPaymentLinkAction(token: string) {
  try {
    const session = await checkSessionAction();
    if (!session || (!hasUserPermission(session, "bookings:delete") && !hasUserPermission(session, "bookings:payment") && !hasUserPermission(session, "bookings:status"))) {
      return { success: false, error: "Access denied: Permission required to delete payment links." };
    }

    const link = getDeskPaymentLinkByToken(token);
    if (!link) {
      return { success: false, error: "Payment link not found." };
    }

    if (link.status === "completed" || link.status === "refunded") {
      return { success: false, error: "Paid or refunded payment links cannot be deleted." };
    }

    db.prepare("DELETE FROM desk_payment_links WHERE token = ?").run(token);
    return { success: true };
  } catch (err: any) {
    console.error("[deleteCustomPaymentLinkAction Error]", err);
    return { success: false, error: err.message || "Failed to delete payment link." };
  }
}

export async function deleteAllPendingPaymentLinksAction() {
  try {
    const session = await checkSessionAction();
    if (!session || (!hasUserPermission(session, "bookings:delete") && !hasUserPermission(session, "bookings:payment") && !hasUserPermission(session, "bookings:status"))) {
      return { success: false, error: "Access denied: Permission required to delete pending payment links." };
    }

    const info = db.prepare("DELETE FROM desk_payment_links WHERE status = 'pending'").run();
    return { success: true, deletedCount: info.changes || 0 };
  } catch (err: any) {
    console.error("[deleteAllPendingPaymentLinksAction Error]", err);
    return { success: false, error: err.message || "Failed to clear pending payment links." };
  }
}
