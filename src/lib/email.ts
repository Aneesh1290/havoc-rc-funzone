import nodemailer from "nodemailer";
import { getSlotWristbandColor } from "./slotColors";
import { parseSimPerkDisplay } from "@/components/SimPerkBadgeList";

export interface EmailOrderItem {
  ticketName: string;
  quantity: number;
  date: string;
  timeSlot: string;
  itemTotal: number;
  simulatorName?: string;
  simulatorSlot?: string;
}

export interface BookingConfirmationEmailParams {
  orderId: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  ticketName?: string;
  quantity?: number;
  date?: string;
  timeSlot?: string;
  totalAmount: number;
  simulatorName?: string;
  simulatorSlot?: string;
  paymentStatus?: string;
  items?: EmailOrderItem[];
  isRescheduled?: boolean;
  source?: string;
  paymentRef?: string;
  appliedCoupon?: string;
  remark?: string;
  orderUrl?: string;
}

function escapeHtml(input?: string | null): string {
  return String(input || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatPassName(name?: string | null): string {
  const clean = String(name || "RC Fun Zone Pass").replace(/_/g, " ").trim();
  if (clean.toUpperCase() === "VIP PARTICIPANT") return "VIP Participant";
  if (clean.toUpperCase() === "VIP VISITOR") return "VIP Visitor";
  if (clean.toUpperCase() === "PARTICIPANT") return "Participant";
  if (clean.toUpperCase() === "VISITOR") return "Visitor";
  return clean;
}

/**
 * Creates and configures the Nodemailer Gmail SMTP transporter
 */
function getEmailTransporter() {
  const host = process.env.SMTP_HOST || "smtp.gmail.com";
  const port = parseInt(process.env.SMTP_PORT || "465", 10);
  const secure = process.env.SMTP_SECURE === "true" || port === 465;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!user || !pass) {
    return null;
  }

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: {
      user,
      pass,
    },
  });
}

/**
 * Sends a premium booking confirmation email for Havoc RC Fun Zone
 */
export async function sendBookingConfirmationEmail(
  params: BookingConfirmationEmailParams
): Promise<{ success: boolean; error?: string }> {
  try {
    const transporter = getEmailTransporter();
    if (!transporter) {
      console.warn("Nodemailer SMTP not configured (missing SMTP_USER or SMTP_PASS). Skipping email dispatch.");
      return { success: false, error: "SMTP not configured" };
    }

    if (!params.customerEmail || !params.customerEmail.includes("@")) {
      return { success: false, error: "Invalid customer email" };
    }

    const fromEmail = process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER;
    const fromName = process.env.SMTP_FROM_NAME || "Havoc RC Fun Zone";
    const fromAddress = `"${fromName}" <${fromEmail}>`;

    const isPaid = (params.paymentStatus || "").toUpperCase() === "PAID";
    const paymentLabel = isPaid ? "Paid Online" : "Pay at Desk (Cash / UPI / Card)";
    const paymentBadgeColor = isPaid ? "#10B981" : "#F59E0B";

    // Determine order items (support multi-item cart as well as legacy single item)
    const orderItems: EmailOrderItem[] = (params.items && params.items.length > 0)
      ? params.items
      : [{
          ticketName: params.ticketName || 'RC Fun Zone Pass',
          quantity: params.quantity || 1,
          date: params.date || '',
          timeSlot: params.timeSlot || '',
          itemTotal: params.totalAmount,
          simulatorName: params.simulatorName,
          simulatorSlot: params.simulatorSlot
        }];

    // Build items summary HTML table
    const itemsTableRows = orderItems.map((item, idx) => `
      <tr style="${idx > 0 ? 'border-top: 1px solid #E2E8F0;' : ''}">
        <td style="padding: 10px 0;">
          <div style="font-weight: 700; color: #0F172A; font-size: 14px;">${item.ticketName}</div>
          <div style="font-size: 12px; color: #64748B; margin-top: 2px;">
            Visit: <strong style="color: #FF5500;">${item.date}</strong> &nbsp;•&nbsp; Slot: <strong style="color: #0F172A;">${item.timeSlot}</strong>
          </div>
          ${item.simulatorName && item.simulatorSlot ? `
            <div style="font-size: 11px; color: #EA580C; font-weight: 600; margin-top: 3px;">
              🏎️ Attached Sim: ${item.simulatorName} (${item.simulatorSlot})
            </div>
          ` : ''}
        </td>
        <td style="padding: 10px 0; text-align: right; vertical-align: top;">
          <div style="font-weight: 700; color: #0F172A; font-size: 14px;">×${item.quantity}</div>
          <div style="font-size: 12px; font-weight: 600; color: #64748B; margin-top: 2px;">₹${item.itemTotal}</div>
        </td>
      </tr>
    `).join('');

    // Format simulator perk block systematically if present across items
    const allSimBlocks: string[] = [];
    for (const item of orderItems) {
      if (item.simulatorName && item.simulatorSlot) {
        const simSlots = parseSimPerkDisplay(item.simulatorName, item.simulatorSlot);
        if (simSlots.length > 0) {
          allSimBlocks.push(`
            <div style="margin-top: 16px; padding: 14px; background: #FFF7ED; border: 1px solid #FED7AA; border-radius: 12px;">
              <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; border-bottom: 1px solid #FFEDD5; padding-bottom: 6px;">
                <div style="display: flex; align-items: center;">
                  <span style="font-size: 15px; margin-right: 8px;">🏎️</span>
                  <strong style="color: #9A3412; font-size: 12px; text-transform: uppercase; letter-spacing: 0.5px;">Sim Podium Perk (${item.ticketName})</strong>
                </div>
                <span style="font-size: 11px; font-weight: 700; color: #EA580C; background: #FFEDD5; padding: 2px 8px; border-radius: 9999px;">
                  ${simSlots.length} ${simSlots.length > 1 ? 'Sessions' : 'Session'}
                </span>
              </div>
              <table style="width: 100%; border-collapse: separate; border-spacing: 0 4px; font-size: 12px;">
                ${simSlots.map((s) => `
                  <tr>
                    <td style="background: #FFFFFF; padding: 6px 10px; border-radius: 6px 0 0 6px; border: 1px solid #FFEDD5; border-right: none; color: #1E293B; font-weight: 700;">
                      <span style="display: inline-block; background: #0F172A; color: #FFFFFF; font-size: 10px; font-weight: 800; padding: 1px 5px; border-radius: 4px; margin-right: 6px;">
                        ${s.participantNum ? `P${s.participantNum}` : `#${s.sessionNum}`}
                      </span>
                      ${s.simulatorName}
                    </td>
                    <td style="background: #FFFFFF; padding: 6px 10px; border-radius: 0 6px 6px 0; border: 1px solid #FFEDD5; border-left: none; text-align: right;">
                      <span style="background: #FFF7ED; color: #EA580C; border: 1px solid #FED7AA; font-weight: 800; font-size: 11px; padding: 2px 6px; border-radius: 4px; display: inline-block;">
                        ${s.slotLabel}
                      </span>
                    </td>
                  </tr>
                `).join('')}
              </table>
            </div>
          `);
        }
      }
    }
    const simBlockHtml = allSimBlocks.join('');

    const htmlContent = `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <title>Booking Confirmation - ${params.orderId}</title>
    </head>
    <body style="margin: 0; padding: 24px; background-color: #F8FAFC; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1E293B;">
      <div style="max-width: 600px; margin: 0 auto; background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 20px; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.05);">
        
        <!-- Header -->
        <div style="background: linear-gradient(135deg, #0F172A 0%, #1E293B 100%); padding: 32px 24px; text-align: center; color: #FFFFFF;">
          <h1 style="margin: 0; font-size: 24px; letter-spacing: 1px; font-weight: 800; text-transform: uppercase;">
            HAVOC <span style="color: #FF5500;">RC FUN ZONE</span>
          </h1>
          <p style="margin: 8px 0 0 0; font-size: 14px; color: #94A3B8;">
            ${params.isRescheduled ? "Updated Booking Confirmation (Rescheduled)" : "Official Booking Confirmation"}
          </p>
        </div>

        <!-- Body -->
        <div style="padding: 32px 24px;">
          <div style="text-align: center; margin-bottom: 24px;">
            <div style="display: inline-block; padding: 6px 14px; background: #F1F5F9; border-radius: 9999px; font-size: 12px; font-weight: 700; color: #475569; margin-bottom: 12px;">
              ORDER ID: <span style="color: #FF5500;">${params.orderId}</span>
            </div>
            ${params.isRescheduled ? `
              <div style="margin-bottom: 12px;">
                <span style="display: inline-block; padding: 4px 12px; background: #FAF5FF; border: 1px solid #E9D5FF; border-radius: 8px; font-size: 12px; font-weight: 800; color: #7E22CE; text-transform: uppercase;">
                  📅 Schedule Updated / Rescheduled
                </span>
              </div>
            ` : ''}
            <h2 style="margin: 0; font-size: 20px; color: #0F172A; font-weight: 700;">
              ${params.isRescheduled ? `Your Booking Has Been Rescheduled, ${params.customerName}! 📅` : `You're All Set, ${params.customerName}! 🎉`}
            </h2>
            <p style="margin: 6px 0 0 0; font-size: 14px; color: #64748B;">
              ${params.isRescheduled
                ? "Your visit date and time slot have been successfully updated. Below are your updated details:"
                : "We have received your booking. Below are your visit and arena pass details:"}
            </p>
          </div>

          <!-- Ticket Summary Card -->
          <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 16px; padding: 20px; margin-bottom: 20px;">
            <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
              ${itemsTableRows}
              <tr style="border-top: 1px solid #E2E8F0;">
                <td style="padding: 8px 0; color: #64748B;">Payment Status:</td>
                <td style="padding: 8px 0; text-align: right;">
                  <span style="font-weight: 700; color: ${paymentBadgeColor};">${paymentLabel}</span>
                </td>
              </tr>
              <tr style="border-top: 1px dashed #CBD5E1;">
                <td style="padding: 12px 0 0 0; font-weight: 700; font-size: 15px; color: #0F172A;">Total Amount:</td>
                <td style="padding: 12px 0 0 0; text-align: right; font-weight: 800; font-size: 18px; color: #0F172A;">₹${params.totalAmount}</td>
              </tr>
            </table>
          </div>

          <!-- Simulator Perk Section if selected -->
          ${simBlockHtml}

          <!-- Important Rules / Arrival Instructions -->
          <div style="margin-top: 24px; padding: 16px; background: #F1F5F9; border-radius: 12px; font-size: 12px; color: #475569; line-height: 1.6;">
            <strong style="color: #0F172A; display: block; margin-bottom: 6px;">Important Instructions:</strong>
            <ul style="margin: 0; padding-left: 18px;">
              <li>Please arrive at the arena reception 10–15 minutes before your slot time.</li>
              <li>Show this email or your Order ID (<strong>${params.orderId}</strong>) at the reception desk to collect your arena wristbands.</li>
              <li>Gripper socks or comfortable closed footwear are recommended for all track zones.</li>
            </ul>
          </div>
        </div>

        <!-- Footer -->
        <div style="background: #F8FAFC; border-top: 1px solid #E2E8F0; padding: 20px 24px; text-align: center; font-size: 12px; color: #94A3B8;">
          <p style="margin: 0 0 6px 0;">Need help or have questions? Contact us:</p>
          <p style="margin: 0; font-weight: 600; color: #64748B;">
            📞 <a href="tel:+918951336255" style="color: #64748B; text-decoration: none;">+91 89513 36255</a> &nbsp;|&nbsp; ✉️ <a href="mailto:havocrcfunzone@gmail.com" style="color: #64748B; text-decoration: none;">havocrcfunzone@gmail.com</a>
          </p>
          <p style="margin: 12px 0 0 0; font-size: 11px; color: #CBD5E1;">
            © ${new Date().getFullYear()} Havoc RC Fun Zone & Havoc Sim Podium. All rights reserved.
          </p>
        </div>

      </div>
    </body>
    </html>
    `;

    const adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL || "havochobbysim@gmail.com";

    // 1. Send confirmation to the customer
    const info = await transporter.sendMail({
      from: fromAddress,
      to: params.customerEmail,
      subject: params.isRescheduled
        ? `Booking Rescheduled: ${params.orderId} - Havoc RC Fun Zone`
        : `Booking Confirmed: ${params.orderId} - Havoc RC Fun Zone`,
      html: htmlContent,
    });

    console.log("Customer confirmation email sent successfully to", params.customerEmail, "messageId:", info.messageId);

    // 2. Send formatted Admin Alert card to adminEmail
    try {
      const itemsCount = orderItems.reduce((acc, i) => acc + (i.quantity || 1), 0);
      const formattedTotal = Number(params.totalAmount).toFixed(2);
      const rawStatus = (params.paymentStatus || (params.totalAmount <= 0 ? "Paid" : "Unpaid")).trim();
      const statusLower = rawStatus.toLowerCase();
      const statusBadgeBg =
        statusLower === "paid"
          ? "#dcfce7"
          : statusLower === "partially paid"
          ? "#ffedd5"
          : "#fef3c7";
      const statusBadgeText =
        statusLower === "paid"
          ? "#166534"
          : statusLower === "partially paid"
          ? "#9a3412"
          : "#92400e";
      const statusBadgeBorder =
        statusLower === "paid"
          ? "#86efac"
          : statusLower === "partially paid"
          ? "#fdba74"
          : "#fcd34d";

      const isDistrictSource =
        (params.source || "").toLowerCase().includes("district") ||
        (params.paymentRef || "").toUpperCase().includes("DISTRICT");
      const sourceLabel = params.source || (isDistrictSource ? "District Zomato" : "Website");
      const adminDashboardUrl =
        params.orderUrl || "https://havocrcfunzone.in/admin/bookings";

      const formatSimLinesPlain = (simName?: string, simSlot?: string): string[] => {
        if (!simName && !simSlot) return [];
        const parsed = parseSimPerkDisplay(simName, simSlot);
        if (parsed && parsed.length > 0) {
          return parsed.map((p, idx) => {
            const label = parsed.length > 1 ? `Session ${idx + 1}` : "Sim Perk";
            const slotPart = p.slotLabel ? ` — ${p.slotLabel}` : "";
            return `    • ${label}: ${p.simulatorName}${slotPart}`;
          });
        }
        return [`    • Sim Perk: ${simName || "TBD"}${simSlot ? ` — ${simSlot}` : ""}`];
      };

      const formatSimLinesHtml = (simName?: string, simSlot?: string): string => {
        if (!simName && !simSlot) return "";
        const parsed = parseSimPerkDisplay(simName, simSlot);
        const rows =
          parsed && parsed.length > 0
            ? parsed.map((p, idx) => {
                const label = parsed.length > 1 ? `Session ${idx + 1}` : "Sim Perk";
                const slotPart = p.slotLabel ? ` &mdash; <span style="white-space: nowrap;"><strong>${escapeHtml(p.slotLabel)}</strong></span>` : "";
                return `<div style="margin-top: 3px; font-size: 12px; color: #9a3412; line-height: 1.45;">🏎️ <span style="font-weight: 700;">${label}:</span> ${escapeHtml(p.simulatorName)}${slotPart}</div>`;
              })
            : [
                `<div style="margin-top: 3px; font-size: 12px; color: #9a3412; line-height: 1.45;">🏎️ <span style="font-weight: 700;">Sim Perk:</span> ${escapeHtml(simName || "TBD")}${simSlot ? ` &mdash; <span style="white-space: nowrap;"><strong>${escapeHtml(simSlot)}</strong></span>` : ""}</div>`,
              ];
        return `<div style="margin-top: 6px; padding: 6px 10px; background-color: #fff7ed; border-left: 3px solid #f97316; border-radius: 4px;">${rows.join("")}</div>`;
      };

      // Plain-text fallback
      const experiencesText = orderItems
        .map((i) => {
          const niceName = formatPassName(i.ticketName);
          let line = `- ${niceName} | ${i.date} • ${i.timeSlot} | Qty ${i.quantity} | ₹${Number(i.itemTotal).toFixed(2)}`;
          const simLines = formatSimLinesPlain(i.simulatorName, i.simulatorSlot);
          if (simLines.length > 0) line += `\n${simLines.join("\n")}`;
          return line;
        })
        .join("\n");

      const adminPlain = [
        params.isRescheduled ? "A booking has been rescheduled." : "A new order has been booked.",
        "",
        `Order ID: ${params.orderId}`,
        `Source: ${sourceLabel}`,
        `Payment Status: ${rawStatus.toUpperCase()}`,
        `Total Amount: ₹${formattedTotal}`,
        params.paymentRef ? `Payment Ref: ${params.paymentRef}` : null,
        params.appliedCoupon ? `Coupon: ${params.appliedCoupon}` : null,
        "",
        `Customer: ${params.customerName}`,
        params.customerPhone ? `Phone: ${params.customerPhone}` : null,
        `Email: ${params.customerEmail}`,
        params.remark ? `\nRemark: ${params.remark}` : null,
        "",
        `Experiences (${itemsCount}):`,
        experiencesText,
        "",
        `Open in Admin Dashboard: ${adminDashboardUrl}`,
      ]
        .filter((l) => l !== null)
        .join("\n");

      // Branded HTML table rows
      const experiencesHtml = orderItems
        .map((i, idx) => {
          const niceName = formatPassName(i.ticketName);
          const band = getSlotWristbandColor(i.timeSlot);
          const rowBorder = idx < orderItems.length - 1 ? "border-bottom: 1px solid #e2e8f0;" : "";
          const simHtml = formatSimLinesHtml(i.simulatorName, i.simulatorSlot);
          return `
            <tr>
              <td style="padding: 12px 12px; ${rowBorder} vertical-align: top;">
                <div style="font-weight: 700; color: #0f172a; font-size: 13px;">${escapeHtml(niceName)}</div>
                ${simHtml}
              </td>
              <td style="padding: 12px 10px; ${rowBorder} vertical-align: top; white-space: nowrap;">
                <div style="font-size: 13px; color: #0f172a; font-weight: 600;">${escapeHtml(i.date)}</div>
                <div style="font-size: 12px; color: #475569; margin-top: 2px; white-space: nowrap;">
                  <span style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background-color: ${band.hex}; border: 1px solid rgba(0,0,0,0.15); margin-right: 4px; vertical-align: middle;"></span>${escapeHtml(i.timeSlot)}
                </div>
              </td>
              <td style="padding: 12px 6px; ${rowBorder} vertical-align: top; text-align: center; font-size: 13px; font-weight: 700; color: #0f172a; white-space: nowrap;">
                ${i.quantity}
              </td>
              <td style="padding: 12px 12px; ${rowBorder} vertical-align: top; text-align: right; font-size: 13px; font-weight: 700; color: #0f172a; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; white-space: nowrap;">
                ₹${Number(i.itemTotal).toFixed(2)}
              </td>
            </tr>
          `;
        })
        .join("");

      const adminSubject = params.isRescheduled
        ? `[RESCHEDULED] ${params.orderId} - ${params.customerName} (${itemsCount} ${itemsCount > 1 ? "items" : "item"})`
        : `${isDistrictSource ? "[DISTRICT] " : ""}New Booking: ${params.orderId} - ${params.customerName} (${rawStatus.toUpperCase()} • ₹${formattedTotal})`;

      const adminHtml = `
        <div style="background-color: #f1f5f9; padding: 20px 12px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a;">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width: 680px; margin: 0 auto; background-color: #ffffff; border-radius: 14px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 2px 8px rgba(15,23,42,0.06);">
            <!-- Header -->
            <tr>
              <td style="background-color: #0f172a; padding: 18px 24px; border-bottom: 4px solid #ff5a1f;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                  <tr>
                    <td>
                      <div style="font-size: 11px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: ${params.isRescheduled ? "#fbbf24" : "#fb923c"};">
                        ${params.isRescheduled ? "Booking Rescheduled" : "New Booking Alert"} &bull; Havoc RC Fun Zone
                      </div>
                      <div style="font-size: 22px; font-weight: 900; color: #ffffff; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; margin-top: 4px;">
                        ${escapeHtml(params.orderId)}
                      </div>
                    </td>
                    <td style="text-align: right; vertical-align: middle;">
                      <span style="display: inline-block; padding: 5px 12px; border-radius: 999px; font-size: 11px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; background-color: ${statusBadgeBg}; color: ${statusBadgeText}; border: 1px solid ${statusBadgeBorder};">
                        ${escapeHtml(rawStatus)}
                      </span>
                      ${isDistrictSource ? `<div style="margin-top: 6px;"><span style="display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 10px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; background-color: #f3e8ff; color: #6b21a8; border: 1px solid #d8b4fe;">District Zomato</span></div>` : ""}
                    </td>
                  </tr>
                </table>
              </td>
            </tr>

            <!-- Customer & Payment Summary -->
            <tr>
              <td style="padding: 20px 24px 12px 24px;">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px;">
                  <tr>
                    <td style="padding: 14px 16px; width: 55%; vertical-align: top; border-right: 1px solid #e2e8f0;">
                      <div style="font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; margin-bottom: 6px;">Customer Details</div>
                      <div style="font-size: 15px; font-weight: 800; color: #0f172a;">${escapeHtml(params.customerName)}</div>
                      ${params.customerPhone ? `<div style="font-size: 13px; color: #334155; margin-top: 3px;">📞 <a href="tel:${escapeHtml(params.customerPhone)}" style="color: #0f172a; text-decoration: none; font-weight: 600;">${escapeHtml(params.customerPhone)}</a></div>` : ""}
                      ${params.customerEmail ? `<div style="font-size: 12px; color: #475569; margin-top: 3px;">✉️ <a href="mailto:${escapeHtml(params.customerEmail)}" style="color: #2563eb; text-decoration: none;">${escapeHtml(params.customerEmail)}</a></div>` : ""}
                    </td>
                    <td style="padding: 14px 16px; width: 45%; vertical-align: top;">
                      <div style="font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; margin-bottom: 6px;">Payment Summary</div>
                      <div style="font-size: 20px; font-weight: 900; color: #0f172a; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;">₹${formattedTotal}</div>
                      <div style="font-size: 12px; color: #475569; margin-top: 4px;">Source: <strong style="color: #0f172a;">${escapeHtml(sourceLabel)}</strong></div>
                      ${params.paymentRef ? `<div style="font-size: 11px; color: #475569; margin-top: 3px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;">Ref: ${escapeHtml(params.paymentRef)}</div>` : ""}
                      ${params.appliedCoupon ? `<div style="font-size: 11px; color: #6b21a8; margin-top: 3px; font-weight: 700;">🎟️ Coupon: ${escapeHtml(params.appliedCoupon)}</div>` : ""}
                    </td>
                  </tr>
                </table>

                ${params.remark ? `
                  <div style="margin-top: 12px; padding: 10px 14px; background-color: #fef3c7; border: 1px solid #f59e0b; border-radius: 8px; font-size: 12px; color: #78350f;">
                    <strong>⚠️ Remark:</strong> ${escapeHtml(params.remark)}
                  </div>
                ` : ""}
              </td>
            </tr>

            <!-- Booked Experiences Table -->
            <tr>
              <td style="padding: 8px 24px 18px 24px;">
                <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; margin-bottom: 8px;">
                  Booked Experiences (${itemsCount} ${itemsCount > 1 ? "passes" : "pass"})
                </div>
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border: 1px solid #e2e8f0; border-radius: 10px; border-collapse: separate; border-spacing: 0; overflow: hidden; table-layout: fixed;">
                  <thead>
                    <tr style="background-color: #f8fafc;">
                      <th align="left" width="54%" style="padding: 10px 12px; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; border-bottom: 1px solid #e2e8f0; white-space: nowrap;">Pass / Activity</th>
                      <th align="left" width="22%" style="padding: 10px 10px; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; border-bottom: 1px solid #e2e8f0; white-space: nowrap;">Date &amp; Slot</th>
                      <th align="center" width="8%" style="padding: 10px 6px; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; border-bottom: 1px solid #e2e8f0; white-space: nowrap;">Qty</th>
                      <th align="right" width="16%" style="padding: 10px 12px; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; border-bottom: 1px solid #e2e8f0; white-space: nowrap;">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${experiencesHtml}
                  </tbody>
                </table>
              </td>
            </tr>

            <!-- CTA Button -->
            <tr>
              <td style="padding: 4px 24px 22px 24px; text-align: center;">
                <a href="${escapeHtml(adminDashboardUrl)}" style="display: inline-block; background-color: #ff5a1f; color: #ffffff; text-decoration: none; font-size: 13px; font-weight: 800; padding: 11px 26px; border-radius: 999px;">
                  Open in Admin Dashboard &rarr;
                </a>
              </td>
            </tr>

            <!-- Footer -->
            <tr>
              <td style="background-color: #f8fafc; padding: 12px 24px; border-top: 1px solid #e2e8f0; text-align: center; font-size: 11px; color: #64748b;">
                Automated booking alert from Havoc RC Fun Zone &bull; Reply directly to contact the customer.
              </td>
            </tr>
          </table>
        </div>
      `;

      const adminInfo = await transporter.sendMail({
        from: fromAddress,
        to: adminEmail,
        replyTo: params.customerEmail,
        subject: adminSubject,
        text: adminPlain,
        html: adminHtml,
      });

      console.log("Havoc System admin booking alert sent successfully to", adminEmail, "messageId:", adminInfo.messageId);
    } catch (adminErr) {
      console.error("Error sending admin alert email to", adminEmail, adminErr);
    }

    return { success: true };
  } catch (err: any) {
    console.error("Error sending booking confirmation email via Nodemailer:", err);
    return { success: false, error: err.message || "Failed to send email" };
  }
}

export async function sendTestAdminBookingEmail(toEmail: string): Promise<{ success: boolean; error?: string }> {
  try {
    const transporter = getEmailTransporter();
    if (!transporter) {
      return { success: false, error: "SMTP not configured (missing SMTP_USER or SMTP_PASS)." };
    }

    const recipient = (toEmail || process.env.ADMIN_EMAIL || process.env.SMTP_USER || "").trim();
    if (!recipient || !recipient.includes("@")) {
      return { success: false, error: "Please enter a valid recipient email address." };
    }

    const fromAddress = process.env.SMTP_FROM || `"Havoc RC Fun Zone" <${process.env.SMTP_USER}>`;
    const sampleOrderId = "#PAID_FZ_TEST";
    const sampleTotal = "2950.00";
    const sampleUrl = "https://havocrcfunzone.in/admin/bookings";

    const adminPlain = [
      "[TEST] A new order has been booked.",
      "",
      `Order ID: ${sampleOrderId}`,
      "Source: District Zomato",
      "Payment Status: PAID",
      `Total Amount: ₹${sampleTotal}`,
      "Payment Ref: DISTRICT ZOMATO: TEST88",
      "",
      "Customer: Sample Guest",
      "Phone: 9876543210",
      `Email: ${recipient}`,
      "",
      "Remark: Test email preview from Admin Settings",
      "",
      "Experiences (2):",
      "- VIP Participant | Dec 27 • 5PM-6PM | Qty 1 | ₹2360.00",
      "    • Session 1: Race Sim GT — 6PM-6:30PM",
      "    • Session 2: Play Station PS5 - Station Two — 6:30PM-7PM",
      "- Visitor | Dec 27 • 5PM-6PM | Qty 1 | ₹590.00",
      "",
      `Open in Admin Dashboard: ${sampleUrl}`,
    ].join("\n");

    const band = getSlotWristbandColor("5PM-6PM");
    const adminHtml = `
      <div style="background-color: #f1f5f9; padding: 20px 12px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #0f172a;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width: 680px; margin: 0 auto; background-color: #ffffff; border-radius: 14px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 2px 8px rgba(15,23,42,0.06);">
          <tr>
            <td style="background-color: #0f172a; padding: 18px 24px; border-bottom: 4px solid #ff5a1f;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <div style="font-size: 11px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; color: #fb923c;">
                      New Booking Alert (Test Preview) &bull; Havoc RC Fun Zone
                    </div>
                    <div style="font-size: 22px; font-weight: 900; color: #ffffff; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; margin-top: 4px;">
                      ${sampleOrderId}
                    </div>
                  </td>
                  <td style="text-align: right; vertical-align: middle;">
                    <span style="display: inline-block; padding: 5px 12px; border-radius: 999px; font-size: 11px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; background-color: #dcfce7; color: #166534; border: 1px solid #86efac;">
                      PAID
                    </span>
                    <div style="margin-top: 6px;">
                      <span style="display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 10px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; background-color: #f3e8ff; color: #6b21a8; border: 1px solid #d8b4fe;">
                        District Zomato
                      </span>
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding: 20px 24px 12px 24px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px;">
                <tr>
                  <td style="padding: 14px 16px; width: 55%; vertical-align: top; border-right: 1px solid #e2e8f0;">
                    <div style="font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; margin-bottom: 6px;">Customer Details</div>
                    <div style="font-size: 15px; font-weight: 800; color: #0f172a;">Sample Guest</div>
                    <div style="font-size: 13px; color: #334155; margin-top: 3px;">📞 <a href="tel:9876543210" style="color: #0f172a; text-decoration: none; font-weight: 600;">9876543210</a></div>
                    <div style="font-size: 12px; color: #475569; margin-top: 3px;">✉️ <a href="mailto:${escapeHtml(recipient)}" style="color: #2563eb; text-decoration: none;">${escapeHtml(recipient)}</a></div>
                  </td>
                  <td style="padding: 14px 16px; width: 45%; vertical-align: top;">
                    <div style="font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; margin-bottom: 6px;">Payment Summary</div>
                    <div style="font-size: 20px; font-weight: 900; color: #0f172a; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;">₹${sampleTotal}</div>
                    <div style="font-size: 12px; color: #475569; margin-top: 4px;">Source: <strong style="color: #0f172a;">District Zomato</strong></div>
                    <div style="font-size: 11px; color: #475569; margin-top: 3px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;">Ref: DISTRICT ZOMATO: TEST88</div>
                  </td>
                </tr>
              </table>
              <div style="margin-top: 12px; padding: 10px 14px; background-color: #fef3c7; border: 1px solid #f59e0b; border-radius: 8px; font-size: 12px; color: #78350f;">
                <strong>⚠️ Remark:</strong> Test email preview sent from Admin Settings
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding: 8px 24px 18px 24px;">
              <div style="font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; margin-bottom: 8px;">
                Booked Experiences (2 passes)
              </div>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border: 1px solid #e2e8f0; border-radius: 10px; border-collapse: separate; border-spacing: 0; overflow: hidden; table-layout: fixed;">
                <thead>
                  <tr style="background-color: #f8fafc;">
                    <th align="left" width="54%" style="padding: 10px 12px; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; border-bottom: 1px solid #e2e8f0; white-space: nowrap;">Pass / Activity</th>
                    <th align="left" width="22%" style="padding: 10px 10px; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; border-bottom: 1px solid #e2e8f0; white-space: nowrap;">Date &amp; Slot</th>
                    <th align="center" width="8%" style="padding: 10px 6px; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; border-bottom: 1px solid #e2e8f0; white-space: nowrap;">Qty</th>
                    <th align="right" width="16%" style="padding: 10px 12px; font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; border-bottom: 1px solid #e2e8f0; white-space: nowrap;">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td style="padding: 12px 12px; border-bottom: 1px solid #e2e8f0; vertical-align: top;">
                      <div style="font-weight: 700; color: #0f172a; font-size: 13px;">VIP Participant</div>
                      <div style="margin-top: 6px; padding: 6px 10px; background-color: #fff7ed; border-left: 3px solid #f97316; border-radius: 4px;">
                        <div style="margin-top: 2px; font-size: 12px; color: #9a3412; line-height: 1.45;">🏎️ <span style="font-weight: 700;">Session 1:</span> Race Sim GT &mdash; <span style="white-space: nowrap;"><strong>6PM-6:30PM</strong></span></div>
                        <div style="margin-top: 3px; font-size: 12px; color: #9a3412; line-height: 1.45;">🏎️ <span style="font-weight: 700;">Session 2:</span> Play Station PS5 - Station Two &mdash; <span style="white-space: nowrap;"><strong>6:30PM-7PM</strong></span></div>
                      </div>
                    </td>
                    <td style="padding: 12px 10px; border-bottom: 1px solid #e2e8f0; vertical-align: top; white-space: nowrap;">
                      <div style="font-size: 13px; color: #0f172a; font-weight: 600;">Dec 27</div>
                      <div style="font-size: 12px; color: #475569; margin-top: 2px; white-space: nowrap;">
                        <span style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background-color: ${band.hex}; border: 1px solid rgba(0,0,0,0.15); margin-right: 4px; vertical-align: middle;"></span>5PM-6PM
                      </div>
                    </td>
                    <td style="padding: 12px 6px; border-bottom: 1px solid #e2e8f0; vertical-align: top; text-align: center; font-size: 13px; font-weight: 700; color: #0f172a; white-space: nowrap;">1</td>
                    <td style="padding: 12px 12px; border-bottom: 1px solid #e2e8f0; vertical-align: top; text-align: right; font-size: 13px; font-weight: 700; color: #0f172a; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; white-space: nowrap;">₹2360.00</td>
                  </tr>
                  <tr>
                    <td style="padding: 12px 12px; vertical-align: top;">
                      <div style="font-weight: 700; color: #0f172a; font-size: 13px;">Visitor</div>
                    </td>
                    <td style="padding: 12px 10px; vertical-align: top; white-space: nowrap;">
                      <div style="font-size: 13px; color: #0f172a; font-weight: 600;">Dec 27</div>
                      <div style="font-size: 12px; color: #475569; margin-top: 2px; white-space: nowrap;">
                        <span style="display: inline-block; width: 8px; height: 8px; border-radius: 50%; background-color: ${band.hex}; border: 1px solid rgba(0,0,0,0.15); margin-right: 4px; vertical-align: middle;"></span>5PM-6PM
                      </div>
                    </td>
                    <td style="padding: 12px 6px; vertical-align: top; text-align: center; font-size: 13px; font-weight: 700; color: #0f172a; white-space: nowrap;">1</td>
                    <td style="padding: 12px 12px; vertical-align: top; text-align: right; font-size: 13px; font-weight: 700; color: #0f172a; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; white-space: nowrap;">₹590.00</td>
                  </tr>
                </tbody>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding: 4px 24px 22px 24px; text-align: center;">
              <a href="${sampleUrl}" style="display: inline-block; background-color: #ff5a1f; color: #ffffff; text-decoration: none; font-size: 13px; font-weight: 800; padding: 11px 26px; border-radius: 999px;">
                Open in Admin Dashboard &rarr;
              </a>
            </td>
          </tr>
          <tr>
            <td style="background-color: #f8fafc; padding: 12px 24px; border-top: 1px solid #e2e8f0; text-align: center; font-size: 11px; color: #64748b;">
              Test preview from Havoc RC Fun Zone Settings &bull; No real booking was created.
            </td>
          </tr>
        </table>
      </div>
    `;

    await transporter.sendMail({
      from: fromAddress,
      to: recipient,
      subject: `[TEST] New Booking Alert: ${sampleOrderId} - Havoc RC Fun Zone`,
      text: adminPlain,
      html: adminHtml,
    });

    return { success: true };
  } catch (err: any) {
    return { success: false, error: err?.message || "Failed to send test email." };
  }
}

export async function sendOtpEmail(toEmail: string, otp: string, username: string): Promise<{ success: boolean; error?: string }> {
  try {
    const transporter = getEmailTransporter();
    if (!transporter) {
      return { success: false, error: "SMTP not configured" };
    }
    const fromName = process.env.SMTP_FROM_NAME || "Havoc RC Fun Zone";
    const fromEmail = process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER;

    await transporter.sendMail({
      from: `"${fromName}" <${fromEmail}>`,
      to: toEmail,
      subject: `Admin Password Reset OTP: ${otp} — Havoc RC Fun Zone`,
      html: `
        <div style="font-family: 'Inter', Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 28px; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 16px;">
          <h2 style="margin: 0 0 8px; color: #0d1b2a;">Admin Password Reset OTP</h2>
          <p style="margin: 0 0 18px; color: #4b5563; font-size: 14px;">
            A password reset was requested for admin account <strong>${username}</strong>.
          </p>
          <div style="background: #fff7ed; border: 2px dashed #ff5a1f; border-radius: 12px; padding: 18px; text-align: center; margin-bottom: 18px;">
            <span style="font-size: 32px; font-weight: 900; letter-spacing: 6px; color: #0d1b2a; font-family: monospace;">${otp}</span>
          </div>
          <p style="margin: 0; color: #6b7280; font-size: 12px;">
            This OTP is valid for 10 minutes. If you did not request this, please ignore this email.
          </p>
        </div>
      `,
    });
    return { success: true };
  } catch (err: any) {
    console.error("Error sending OTP email:", err);
    return { success: false, error: err.message || "Failed to send OTP email" };
  }
}

export async function sendPaymentLinkEmail(params: {
  toEmail: string;
  customerName: string;
  amount: number;
  purpose: string;
  paymentUrl: string;
  orderCode: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const transporter = getEmailTransporter();
    if (!transporter) {
      return { success: false, error: "SMTP not configured" };
    }
    const fromName = process.env.SMTP_FROM_NAME || "Havoc RC Fun Zone";
    const fromEmail = process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER;

    await transporter.sendMail({
      from: `"${fromName}" <${fromEmail}>`,
      to: params.toEmail,
      subject: `Payment Link for ₹${params.amount.toLocaleString("en-IN")} (${params.purpose}) — Havoc RC Fun Zone`,
      html: `
        <div style="font-family: 'Inter', Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 28px; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 16px;">
          <h2 style="margin: 0 0 8px; color: #0d1b2a;">Complete Your Payment</h2>
          <p style="margin: 0 0 16px; color: #4b5563; font-size: 14px;">
            Hi <strong>${params.customerName || "Customer"}</strong>, please use the secure link below to pay for <strong>${params.purpose}</strong> (${params.orderCode}).
          </p>
          <div style="background: #fff7ed; border: 1px solid #fed7aa; border-radius: 12px; padding: 16px; text-align: center; margin-bottom: 20px;">
            <div style="font-size: 12px; font-weight: 700; color: #9a3412; text-transform: uppercase;">Amount Payable</div>
            <div style="font-size: 32px; font-weight: 900; color: #0d1b2a; font-family: monospace;">₹${params.amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}</div>
          </div>
          <div style="text-align: center; margin-bottom: 20px;">
            <a href="${params.paymentUrl}" style="display: inline-block; background: #ff5a1f; color: #ffffff; font-weight: 700; font-size: 14px; padding: 14px 28px; border-radius: 9999px; text-decoration: none;">
              Pay Now Securely &rarr;
            </a>
          </div>
          <p style="margin: 0; color: #6b7280; font-size: 12px; word-break: break-all;">
            Or copy this link: <a href="${params.paymentUrl}" style="color: #ff5a1f;">${params.paymentUrl}</a>
          </p>
        </div>
      `,
    });
    return { success: true };
  } catch (err: any) {
    console.error("Error sending payment link email:", err);
    return { success: false, error: err.message || "Failed to send payment link email" };
  }
}
