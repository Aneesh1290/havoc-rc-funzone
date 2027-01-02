"use server";

import crypto from "crypto";
import { revalidatePath } from "next/cache";
import {
  getBookingById,
  getBookingsByOrderNumber,
  getTimeSlots,
  getBlockedSlots,
  getSiteSetting,
  getBookedQuantities,
  getTickets,
  getVipPerks,
  updateBookingScheduleAndContact,
  updateBookingItemSimulator,
  createRescheduleLink,
  getRescheduleLinkByToken,
  markRescheduleLinkUsed,
} from "@/lib/db";
import {
  getSimPodiumSlots,
  releaseSimulatorSlots,
  lockSimulatorSlot,
  parseSimulatorSlotAssignments,
  invalidateTakenSlotsCache,
} from "@/lib/simulator-db";
import { checkSessionAction } from "@/app/login/actions";
import { hasUserPermission } from "@/lib/permissions";
import { formatOrderNumber } from "@/lib/order-utils";
import { matchesBookingDate } from "@/lib/slot-time-utils";
import { sendBookingConfirmationEmail } from "@/lib/email";
import { sendRescheduleLinkWhatsApp } from "@/lib/whatsapp";

function getBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.APP_BASE_URL ||
    "https://havocrcfunzone.in"
  ).replace(/\/$/, "");
}

function buildWhatsAppRescheduleUrl(phone: string, message: string): string {
  const digits = (phone || "").replace(/\D/g, "");
  const cleanPhone = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
}

export async function createAndSendRescheduleLinkAction(
  bookingId: number,
  overrides?: { phone?: string; email?: string }
) {
  try {
    const session = await checkSessionAction();
    if (
      !session ||
      (!hasUserPermission(session, "bookings:status") &&
        !hasUserPermission(session, "bookings:payment") &&
        !hasUserPermission(session, "bookings:checkin"))
    ) {
      return { success: false as const, error: "Access denied: Staff permission required." };
    }

    const booking = getBookingById(bookingId) as any;
    if (!booking) {
      return { success: false as const, error: "Booking not found." };
    }
    const statusLower = String(booking.fulfillment_status || "").toLowerCase();
    if (statusLower === "canceled" || statusLower === "cancelled") {
      return { success: false as const, error: "Cannot send a reschedule link for a canceled order." };
    }

    const orderNumber = booking.order_number || booking.id;
    const token = crypto.randomBytes(18).toString("hex");
    const link = createRescheduleLink({
      token,
      orderNumber,
      bookingId: booking.id,
      createdBy: session.username || "staff",
      expiryHours: 48,
    });

    const orderCode = formatOrderNumber(
      orderNumber,
      booking.order_prefix || "PAID",
      booking.payment_status
    );
    const rescheduleUrl = `${getBaseUrl()}/reschedule/${token}`;

    const waMessage =
      `Hi ${booking.customer_name || "Guest"},\n\n` +
      `You can reschedule your Havoc RC Fun Zone booking (${orderCode}) using the link below:\n` +
      `${rescheduleUrl}\n\n` +
      `This link is valid for 48 hours and can be used once.\n\n` +
      `— Havoc RC Fun Zone`;

    const targetPhone = (overrides?.phone !== undefined ? overrides.phone : booking.customer_phone || "").trim();
    const targetEmail = (overrides?.email !== undefined ? overrides.email : booking.customer_email || "").trim();

    const waMeUrl = targetPhone
      ? buildWhatsAppRescheduleUrl(targetPhone, waMessage)
      : "";

    let emailSent = false;
    if (targetEmail) {
      try {
        await sendBookingConfirmationEmail({
          orderId: `${orderCode} (Reschedule Link)`,
          customerName: booking.customer_name || "Guest",
          customerEmail: targetEmail,
          customerPhone: targetPhone,
          totalAmount: 0,
          paymentStatus: booking.payment_status || "Paid",
          orderUrl: rescheduleUrl,
          items: [
            {
              ticketName: `Reschedule your visit here: ${rescheduleUrl}`,
              quantity: 1,
              date: booking.booking_date,
              timeSlot: booking.time_slot,
              itemTotal: 0,
            },
          ],
        });
        emailSent = true;
      } catch (err) {
        console.error("[Reschedule Link] Email send error:", err);
      }
    }

    let whatsappSent = false;
    let whatsappError: string | undefined;
    if (targetPhone) {
      const waRes = await sendRescheduleLinkWhatsApp({
        customerName: booking.customer_name || "Guest",
        customerPhone: targetPhone,
        orderCode,
        currentDate: booking.booking_date,
        currentTimeSlot: booking.time_slot,
        rescheduleUrl,
        expiryText: "48 hours",
      });
      whatsappSent = waRes.success;
      whatsappError = waRes.error;
    }

    return {
      success: true as const,
      token,
      rescheduleUrl,
      waMeUrl,
      emailSent,
      whatsappSent,
      whatsappError,
      expiresAt: link.expires_at,
      orderCode,
      customerName: booking.customer_name || "Guest",
      customerEmail: targetEmail,
      customerPhone: targetPhone,
    };
  } catch (err: any) {
    return { success: false as const, error: err?.message || "Failed to generate reschedule link." };
  }
}

export async function fetchRescheduleLinkDetailsAction(token: string) {
  try {
    const cleanToken = (token || "").trim();
    if (!cleanToken) {
      return { success: false as const, reason: "invalid" as const, error: "Invalid reschedule link." };
    }

    const link = getRescheduleLinkByToken(cleanToken);
    if (!link) {
      return { success: false as const, reason: "invalid" as const, error: "Reschedule link not found." };
    }

    if (link.status === "used") {
      return {
        success: false as const,
        reason: "used" as const,
        error: "This reschedule link has already been used.",
        usedAt: link.used_at,
      };
    }

    if (new Date(link.expires_at).getTime() < Date.now()) {
      return {
        success: false as const,
        reason: "expired" as const,
        error: "This reschedule link has expired. Please contact Havoc RC Fun Zone for a new link.",
      };
    }

    const rows = getBookingsByOrderNumber(link.order_number) as any[];
    if (!rows || rows.length === 0) {
      return { success: false as const, reason: "invalid" as const, error: "Associated booking not found." };
    }

    const primary = rows[0];
    const orderCode = formatOrderNumber(
      link.order_number,
      primary.order_prefix || "PAID",
      primary.payment_status
    );

    const allTickets = getTickets();
    const allSimulators = getVipPerks(true);
    const timeSlots = getTimeSlots(true).sort((a, b) => a.start_hour - b.start_hour);
    const blockedSlots = getBlockedSlots();
    const mondayOpenRaw = getSiteSetting("monday_open", "0");
    const mondayOpen = mondayOpenRaw === "1" || mondayOpenRaw.toLowerCase() === "true";
    let openedSpecificDates: string[] = [];
    try {
      const parsed = JSON.parse(getSiteSetting("opened_specific_dates", "[]"));
      if (Array.isArray(parsed)) openedSpecificDates = parsed.map(String);
    } catch {}

    // Simulator 30-min slots capped strictly at 10 PM
    const simSlotsRaw = await getSimPodiumSlots().catch(() => []);
    const simSlots = simSlotsRaw
      .filter((s) => s.label && s.startHour < 22)
      .map((s) => ({ label: s.label, startHour: s.startHour }));

    return {
      success: true as const,
      orderCode,
      customerName: primary.customer_name || "Guest",
      currentDate: primary.booking_date,
      currentTimeSlot: primary.time_slot,
      expiresAt: link.expires_at,
      items: rows.map((r) => {
        const ticket = allTickets.find((t) => t.id === r.ticket_id);
        const ticketNameUpper = String(r.ticket_name || ticket?.name || "").toUpperCase();
        const hasSimPerk = Boolean(
          ticket?.has_simulator_perk === 1 ||
            ticketNameUpper.includes("VIP_PARTICIPANT") ||
            r.simulator_name ||
            r.simulator_slot
        );
        const perkDurationMins =
          ticket?.perk_duration_mins || (ticketNameUpper.includes("VIP_PARTICIPANT") ? 60 : 30);
        const requiredSlotsPerTicket = perkDurationMins >= 60 ? Math.floor(perkDurationMins / 30) : 1;

        let allowedSimNames: string[] | null = null;
        const rawAllowed = (ticket as any)?.allowed_simulators;
        if (rawAllowed && typeof rawAllowed === "string" && rawAllowed.trim()) {
          try {
            const parsed = JSON.parse(rawAllowed);
            if (Array.isArray(parsed)) {
              allowedSimNames = parsed.map((n: any) => String(n).trim());
            }
          } catch {}
        }

        return {
          id: r.id,
          ticketName: String(r.ticket_name || "Pass").replace(/_/g, " "),
          quantity: Number(r.quantity || 1),
          capacity: Number(ticket?.capacity || 0),
          isAddon: Boolean(ticket?.is_addon),
          date: r.booking_date,
          timeSlot: r.time_slot,
          ticketId: r.ticket_id,
          hasSimPerk,
          perkDurationMins,
          requiredSlotsPerTicket,
          simulatorName: r.simulator_name || null,
          simulatorSlot: r.simulator_slot || null,
          allowedSimNames,
        };
      }),
      simulators: allSimulators.map((s) => ({
        id: s.id,
        name: s.name,
        category: s.category || "",
        image: s.image || "",
      })),
      simSlots,
      timeSlots: timeSlots.map((s) => ({ label: s.label, startHour: s.start_hour })),
      blockedSlots: blockedSlots.map((b) => ({
        bookingDate: b.booking_date,
        timeSlot: b.time_slot,
        ticketId: b.ticket_id ?? null,
      })),
      mondayOpen,
      openedSpecificDates,
    };
  } catch (err: any) {
    return {
      success: false as const,
      reason: "invalid" as const,
      error: err?.message || "Failed to load reschedule details.",
    };
  }
}

export async function submitCustomerRescheduleAction(params: {
  token: string;
  newDate: string;
  newTimeSlot: string;
  simulatorUpdates?: Array<{
    itemId: number;
    simulatorName: string;
    simulatorSlot: string;
  }>;
}) {
  try {
    const cleanToken = (params.token || "").trim();
    const newDate = (params.newDate || "").trim();
    const newTimeSlot = (params.newTimeSlot || "").trim();

    if (!cleanToken || !newDate || !newTimeSlot) {
      return { success: false as const, error: "Please select both a new date and time slot." };
    }

    const link = getRescheduleLinkByToken(cleanToken);
    if (!link) return { success: false as const, error: "Invalid reschedule link." };
    if (link.status === "used") {
      return { success: false as const, error: "This reschedule link has already been used." };
    }
    if (new Date(link.expires_at).getTime() < Date.now()) {
      return { success: false as const, error: "This reschedule link has expired." };
    }

    // Check blocked date/slot
    const blockedSlots = getBlockedSlots();
    const rows = getBookingsByOrderNumber(link.order_number) as any[];
    const ticketIds = new Set(rows.map((r) => Number(r.ticket_id)));

    const isBlocked = blockedSlots.some(
      (b) =>
        matchesBookingDate(b.booking_date, newDate) &&
        (b.time_slot === "ALL_DAY" || b.time_slot === newTimeSlot) &&
        (!b.ticket_id || ticketIds.has(Number(b.ticket_id)))
    );
    if (isBlocked) {
      return { success: false as const, error: "That date or time slot is currently unavailable. Please choose another." };
    }

    // Check capacity for each ticket type in this order
    const allTickets = getTickets();
    const booked = getBookedQuantities(newDate, newTimeSlot);
    const neededByTicket = new Map<number, number>();
    for (const r of rows) {
      const tid = Number(r.ticket_id);
      neededByTicket.set(tid, (neededByTicket.get(tid) || 0) + Number(r.quantity || 1));
    }
    for (const [tid, qtyNeeded] of neededByTicket.entries()) {
      const tObj = allTickets.find((t) => t.id === tid);
      if (!tObj || tObj.is_addon) continue;
      const bookedQty = booked.find((b) => b.ticket_id === tid)?.total_booked || 0;
      const available = Math.max(0, tObj.capacity - bookedQty);
      if (qtyNeeded > available) {
        return {
          success: false as const,
          error: `Only ${available} slot(s) left for ${tObj.name.replace(/_/g, " ")} at ${newTimeSlot}. Please pick another slot.`,
        };
      }
    }

    // 1. Update Fun Zone date & time slot
    updateBookingScheduleAndContact({
      orderNumber: link.order_number,
      scope: "order",
      newDate,
      newTimeSlot,
    });

    // 2. If customer chose new simulator slots, release old Sim Podium locks and book new ones
    const simUpdates = params.simulatorUpdates || [];
    const primary = rows[0];
    if (simUpdates.length > 0) {
      try {
        await releaseSimulatorSlots(String(link.order_number));
      } catch (err) {
        console.error("[Customer Reschedule] Release old sim slots error:", err);
      }

      for (const upd of simUpdates) {
        updateBookingItemSimulator({
          bookingItemId: upd.itemId,
          simulatorName: upd.simulatorName,
          simulatorSlot: upd.simulatorSlot,
        });

        const assignments = parseSimulatorSlotAssignments(upd.simulatorName, upd.simulatorSlot);
        for (let i = 0; i < assignments.length; i++) {
          const a = assignments[i];
          const sourceOrderId =
            assignments.length === 1 ? String(link.order_number) : `${link.order_number}_${i + 1}`;
          try {
            await lockSimulatorSlot({
              simulatorName: a.simulatorName,
              bookingDate: newDate,
              bookingTime: a.slotLabel,
              sourceOrderId,
              customerName: primary?.customer_name || "Guest",
              customerEmail: primary?.customer_email || "",
              customerPhone: primary?.customer_phone || "",
              status: "CONFIRMED",
            });
          } catch (err) {
            console.error("[Customer Reschedule] Lock new sim slot error:", err);
          }
        }
      }
      invalidateTakenSlotsCache();
    }

    markRescheduleLinkUsed(cleanToken);

    const orderCode = formatOrderNumber(
      link.order_number,
      primary?.order_prefix || "PAID",
      primary?.payment_status
    );

    // Send confirmation email with updated slot
    if (primary?.customer_email) {
      sendBookingConfirmationEmail({
        orderId: orderCode,
        customerName: primary.customer_name || "Guest",
        customerEmail: primary.customer_email,
        customerPhone: primary.customer_phone || "",
        totalAmount: rows.reduce((s, r) => s + Number(r.total_amount || 0), 0),
        paymentStatus: primary.payment_status || "Paid",
        orderUrl: `${getBaseUrl()}/admin/bookings/${link.booking_id}`,
        items: rows.map((r) => {
          const simUpd = simUpdates.find((u) => u.itemId === r.id);
          return {
            ticketName: String(r.ticket_name || "RC Fun Zone Pass").replace(/_/g, " "),
            quantity: Number(r.quantity || 1),
            date: newDate,
            timeSlot: newTimeSlot,
            itemTotal: Number(r.total_amount || 0),
            simulatorName: simUpd?.simulatorName || r.simulator_name || undefined,
            simulatorSlot: simUpd?.simulatorSlot || r.simulator_slot || undefined,
          };
        }),
      }).catch((err) => console.error("[Customer Reschedule] Confirmation email error:", err));
    }

    revalidatePath("/admin/bookings");
    revalidatePath(`/admin/bookings/${link.booking_id}`);

    return { success: true as const, orderCode, newDate, newTimeSlot };
  } catch (err: any) {
    return { success: false as const, error: err?.message || "Failed to reschedule booking." };
  }
}
