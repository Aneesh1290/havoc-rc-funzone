"use client";

import { useState, useMemo, useEffect } from "react";
import Link from "next/link";
import {
  X,
  Plus,
  Trash2,
  Loader2,
  CheckCircle2,
  Banknote,
  CreditCard,
  Tag,
  Calendar,
  User,
  Phone,
  Mail,
  ExternalLink,
} from "lucide-react";
import { createAdminBookingAction, validateCouponAction } from "@/app/actions/tickets";
import type { TicketRow, TimeSlotRow } from "@/lib/db";

interface AdminNewBookingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  tickets: TicketRow[];
  timeSlots: TimeSlotRow[];
}

interface BookingLine {
  id: string;
  ticketId: number | "";
  date: string;
  timeSlot: string;
  quantity: number;
}

function getTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export default function AdminNewBookingModal({
  isOpen,
  onClose,
  onSuccess,
  tickets,
  timeSlots,
}: AdminNewBookingModalProps) {
  const activeTickets = useMemo(
    () => tickets.filter((t) => t.active === 1 || (t.active as any) === true),
    [tickets]
  );
  const activeSlots = useMemo(
    () => timeSlots.filter((s) => s.active === 1 || (s.active as any) === true),
    [timeSlots]
  );

  const defaultTicketId = activeTickets[0]?.id ?? "";
  const defaultSlotLabel = activeSlots[0]?.label ?? "11AM-12PM";

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [lines, setLines] = useState<BookingLine[]>([
    {
      id: "line-1",
      ticketId: defaultTicketId,
      date: getTodayIso(),
      timeSlot: defaultSlotLabel,
      quantity: 1,
    },
  ]);

  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<{
    code: string;
    discountType: string;
    value: number;
    discountAmount: number;
  } | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [isValidatingCoupon, setIsValidatingCoupon] = useState(false);

  const [paymentOption, setPaymentOption] = useState<"pay_at_desk" | "paid">("pay_at_desk");
  const [paymentRef, setPaymentRef] = useState("");
  const [sendNotifications, setSendNotifications] = useState(true);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdOrder, setCreatedOrder] = useState<{
    primaryId: number;
    orderCode: string;
    paymentStatus: string;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setLines((prev) =>
        prev.map((l) => ({
          ...l,
          ticketId: l.ticketId === "" ? defaultTicketId : l.ticketId,
          timeSlot: l.timeSlot || defaultSlotLabel,
        }))
      );
    }
  }, [isOpen, defaultTicketId, defaultSlotLabel]);

  if (!isOpen) return null;

  const lineSubtotals = lines.map((line) => {
    const t = activeTickets.find((tk) => tk.id === Number(line.ticketId));
    const unitPrice = Number(t?.price || 0);
    return unitPrice * Math.max(1, Number(line.quantity) || 1);
  });

  const subtotalBeforeDiscount = lineSubtotals.reduce((s, v) => s + v, 0);

  let discountAmount = 0;
  if (appliedCoupon) {
    if (appliedCoupon.discountType === "percentage") {
      discountAmount = Math.round(((subtotalBeforeDiscount * appliedCoupon.value) / 100) * 100) / 100;
    } else {
      discountAmount = Math.min(appliedCoupon.value, subtotalBeforeDiscount);
    }
  }

  const taxableSubtotal = Math.max(0, subtotalBeforeDiscount - discountAmount);
  const gstAmount = Math.round(taxableSubtotal * 0.18 * 100) / 100;
  const grandTotal = Math.round(taxableSubtotal + gstAmount);

  const handleAddLine = () => {
    setLines((prev) => [
      ...prev,
      {
        id: `line-${Date.now()}`,
        ticketId: defaultTicketId,
        date: prev[prev.length - 1]?.date || getTodayIso(),
        timeSlot: prev[prev.length - 1]?.timeSlot || defaultSlotLabel,
        quantity: 1,
      },
    ]);
  };

  const handleRemoveLine = (id: string) => {
    setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.id !== id) : prev));
  };

  const handleUpdateLine = (id: string, patch: Partial<BookingLine>) => {
    setLines((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const handleApplyCoupon = async () => {
    setCouponError(null);
    const code = couponInput.trim().toUpperCase();
    if (!code) return;
    setIsValidatingCoupon(true);
    try {
      const res = await validateCouponAction(code, subtotalBeforeDiscount);
      if (!res.valid) {
        setAppliedCoupon(null);
        setCouponError(res.error || "Invalid coupon code");
      } else {
        setAppliedCoupon({
          code: res.code!,
          discountType: res.discountType!,
          value: res.value!,
          discountAmount: res.discountAmount || 0,
        });
      }
    } catch (err: any) {
      setCouponError(err?.message || "Failed to validate coupon");
    } finally {
      setIsValidatingCoupon(false);
    }
  };

  const handleReset = () => {
    setCustomerName("");
    setCustomerPhone("");
    setCustomerEmail("");
    setLines([
      {
        id: `line-${Date.now()}`,
        ticketId: defaultTicketId,
        date: getTodayIso(),
        timeSlot: defaultSlotLabel,
        quantity: 1,
      },
    ]);
    setCouponInput("");
    setAppliedCoupon(null);
    setCouponError(null);
    setPaymentOption("pay_at_desk");
    setPaymentRef("");
    setSendNotifications(true);
    setErrorMsg(null);
    setCreatedOrder(null);
  };

  const handleClose = () => {
    handleReset();
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!customerName.trim()) {
      setErrorMsg("Please enter the customer's name.");
      return;
    }
    if (customerPhone.replace(/\D/g, "").length < 7) {
      setErrorMsg("Please enter a valid customer phone number.");
      return;
    }

    const ratio = subtotalBeforeDiscount > 0 ? taxableSubtotal / subtotalBeforeDiscount : 0;

    const bookingItems = lines.map((line, idx) => {
      const base = lineSubtotals[idx] || 0;
      const discountedBase = base * ratio;
      const itemTotalWithGst = Math.round(discountedBase * 1.18);
      return {
        ticketId: Number(line.ticketId),
        date: line.date,
        timeSlot: line.timeSlot,
        quantity: Math.max(1, Number(line.quantity) || 1),
        itemTotal: itemTotalWithGst,
      };
    });

    if (bookingItems.some((i) => !i.ticketId)) {
      setErrorMsg("Please select a pass for every line item.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await createAdminBookingAction({
        items: bookingItems,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerEmail: customerEmail.trim(),
        totalAmount: grandTotal,
        appliedCoupon: appliedCoupon?.code || null,
        paymentOption: grandTotal <= 0 ? "paid" : paymentOption,
        paymentRef: paymentOption === "paid" ? paymentRef.trim() : undefined,
        sendNotifications,
      });

      if (!res.success) {
        setErrorMsg(res.error || "Failed to create booking.");
        return;
      }

      setCreatedOrder({
        primaryId: res.primaryId!,
        orderCode: res.orderCode!,
        paymentStatus: res.paymentStatus!,
      });
      onSuccess();
    } catch (err: any) {
      setErrorMsg(err?.message || "Failed to create booking.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
      <div className="bg-white rounded-3xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 sm:p-7 shadow-2xl border border-gray-100 space-y-5 relative">
        <div className="absolute top-0 left-0 right-0 h-2 bg-gradient-to-r from-[#ff5a1f] via-amber-500 to-emerald-500 rounded-t-3xl" />

        {/* Header */}
        <div className="flex items-start justify-between border-b border-gray-100 pb-4 pt-1">
          <div>
            <h2 className="text-xl font-heading font-black text-gray-900">
              Create Admin Booking
            </h2>
            <p className="text-xs text-gray-500 mt-0.5">
              Book passes directly for a customer with Pay at Desk or mark as Paid.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {createdOrder ? (
          <div className="py-6 text-center space-y-4">
            <div className="w-14 h-14 mx-auto rounded-full bg-emerald-100 flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8 text-emerald-600" />
            </div>
            <div>
              <h3 className="text-lg font-black text-gray-900">Booking Created!</h3>
              <p className="text-sm text-gray-600 mt-1">
                Order <strong className="font-mono text-gray-900">{createdOrder.orderCode}</strong>{" "}
                • Status:{" "}
                <span
                  className={`inline-block px-2 py-0.5 rounded-full text-xs font-bold ${
                    createdOrder.paymentStatus === "Paid"
                      ? "bg-emerald-100 text-emerald-800"
                      : "bg-amber-100 text-amber-800"
                  }`}
                >
                  {createdOrder.paymentStatus}
                </span>
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Link
                href={`/admin/bookings/${createdOrder.primaryId}`}
                onClick={handleClose}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold bg-[#2563eb] hover:bg-[#1d4ed8] text-white shadow-sm"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>View Order</span>
              </Link>
              <button
                type="button"
                onClick={handleReset}
                className="px-5 py-2.5 rounded-xl text-xs font-bold bg-gray-100 hover:bg-gray-200 text-gray-800"
              >
                Create Another
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="px-5 py-2.5 rounded-xl text-xs font-bold border border-gray-200 text-gray-600 hover:bg-gray-50"
              >
                Close
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Customer Details */}
            <div className="space-y-3">
              <h3 className="text-xs font-black uppercase tracking-wider text-gray-500">
                Customer Details
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 mb-1 flex items-center gap-1">
                    <User className="w-3 h-3" /> Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Full name"
                    className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 mb-1 flex items-center gap-1">
                    <Phone className="w-3 h-3" /> Phone *
                  </label>
                  <input
                    type="tel"
                    required
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="10-digit mobile"
                    className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-gray-600 mb-1 flex items-center gap-1">
                    <Mail className="w-3 h-3" /> Email (optional)
                  </label>
                  <input
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="guest@example.com"
                    className="w-full px-3 py-2 text-sm border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                </div>
              </div>
            </div>

            {/* Line Items */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black uppercase tracking-wider text-gray-500">
                  Passes / Items
                </h3>
                <button
                  type="button"
                  onClick={handleAddLine}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#ff5a1f] hover:text-orange-700"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Another Pass
                </button>
              </div>

              <div className="space-y-2.5">
                {lines.map((line) => (
                  <div
                    key={line.id}
                    className="p-3 rounded-2xl border border-gray-200 bg-gray-50/70 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
                  >
                    <div className="sm:col-span-5">
                      <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                        Pass / Activity
                      </label>
                      <select
                        value={line.ticketId}
                        onChange={(e) =>
                          handleUpdateLine(line.id, { ticketId: Number(e.target.value) })
                        }
                        className="w-full px-2.5 py-2 text-xs font-semibold bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500"
                      >
                        {activeTickets.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name} — ₹{t.price} (+GST)
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1 flex items-center gap-1">
                        <Calendar className="w-3 h-3" /> Date
                      </label>
                      <input
                        type="date"
                        value={line.date}
                        onChange={(e) => handleUpdateLine(line.id, { date: e.target.value })}
                        className="w-full px-2.5 py-2 text-xs font-semibold bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                        Slot
                      </label>
                      <select
                        value={line.timeSlot}
                        onChange={(e) => handleUpdateLine(line.id, { timeSlot: e.target.value })}
                        className="w-full px-2 py-2 text-xs font-semibold bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500"
                      >
                        {activeSlots.map((s) => (
                          <option key={s.id} value={s.label}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-1">
                      <label className="block text-[10px] font-bold text-gray-500 uppercase mb-1">
                        Qty
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={line.quantity}
                        onChange={(e) =>
                          handleUpdateLine(line.id, {
                            quantity: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                        className="w-full px-2 py-2 text-xs font-bold text-center bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500"
                      />
                    </div>
                    <div className="sm:col-span-1 flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleRemoveLine(line.id)}
                        disabled={lines.length === 1}
                        className="p-2 rounded-xl text-red-500 hover:bg-red-50 disabled:opacity-30"
                        title="Remove item"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Coupon + Payment Method */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Coupon */}
              <div className="space-y-2">
                <label className="text-xs font-black uppercase tracking-wider text-gray-500 flex items-center gap-1">
                  <Tag className="w-3.5 h-3.5" /> Coupon Code (optional)
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    placeholder="e.g. HAVOC50"
                    className="flex-1 px-3 py-2 text-xs font-bold uppercase border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-orange-500"
                  />
                  <button
                    type="button"
                    onClick={handleApplyCoupon}
                    disabled={isValidatingCoupon || !couponInput.trim()}
                    className="px-4 py-2 text-xs font-bold rounded-xl bg-gray-900 hover:bg-gray-800 text-white disabled:opacity-50"
                  >
                    {isValidatingCoupon ? "..." : "Apply"}
                  </button>
                </div>
                {couponError && <p className="text-[11px] font-bold text-red-600">{couponError}</p>}
                {appliedCoupon && (
                  <div className="flex items-center justify-between text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 rounded-xl">
                    <span>
                      {appliedCoupon.code} applied (
                      {appliedCoupon.discountType === "percentage"
                        ? `${appliedCoupon.value}% off`
                        : `₹${appliedCoupon.value} off`}
                      )
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setAppliedCoupon(null);
                        setCouponInput("");
                      }}
                      className="text-emerald-900 hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>

              {/* Payment Option */}
              <div className="space-y-2">
                <label className="block text-xs font-black uppercase tracking-wider text-gray-500">
                  Payment Option
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label
                    onClick={() => setPaymentOption("pay_at_desk")}
                    className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer text-xs transition-all ${
                      paymentOption === "pay_at_desk"
                        ? "border-amber-500 bg-amber-50 font-bold text-amber-950 ring-1 ring-amber-400"
                        : "border-gray-200 bg-white text-gray-600"
                    }`}
                  >
                    <input
                      type="radio"
                      name="adminBookingPaymentOption"
                      checked={paymentOption === "pay_at_desk"}
                      onChange={() => setPaymentOption("pay_at_desk")}
                      className="text-amber-600"
                    />
                    <Banknote className="w-3.5 h-3.5 shrink-0" />
                    <span>Pay at Desk</span>
                  </label>
                  <label
                    onClick={() => setPaymentOption("paid")}
                    className={`flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer text-xs transition-all ${
                      paymentOption === "paid"
                        ? "border-emerald-600 bg-emerald-50 font-bold text-emerald-950 ring-1 ring-emerald-500"
                        : "border-gray-200 bg-white text-gray-600"
                    }`}
                  >
                    <input
                      type="radio"
                      name="adminBookingPaymentOption"
                      checked={paymentOption === "paid"}
                      onChange={() => setPaymentOption("paid")}
                      className="text-emerald-600"
                    />
                    <CreditCard className="w-3.5 h-3.5 shrink-0" />
                    <span>Paid Now</span>
                  </label>
                </div>
                {paymentOption === "paid" && grandTotal > 0 && (
                  <input
                    type="text"
                    value={paymentRef}
                    onChange={(e) => setPaymentRef(e.target.value)}
                    placeholder="Payment Ref / UPI / Cash (optional)"
                    className="w-full px-3 py-2 text-xs border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                )}
              </div>
            </div>

            {/* Totals Summary */}
            <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 space-y-1.5 text-xs">
              <div className="flex justify-between text-gray-600">
                <span>Subtotal</span>
                <span className="font-mono font-bold">₹{subtotalBeforeDiscount.toFixed(2)}</span>
              </div>
              {discountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Discount ({appliedCoupon?.code})</span>
                  <span className="font-mono font-bold">-₹{discountAmount.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between text-gray-600">
                <span>GST (18%)</span>
                <span className="font-mono font-bold">₹{gstAmount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-base font-black text-gray-900 pt-1.5 border-t border-gray-200">
                <span>Total</span>
                <span className="font-mono">₹{grandTotal.toFixed(2)}</span>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
              <input
                type="checkbox"
                checked={sendNotifications}
                onChange={(e) => setSendNotifications(e.target.checked)}
                className="rounded text-orange-600"
              />
              <span>Send booking confirmation via WhatsApp / Email (if provided)</span>
            </label>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700">
                {errorMsg}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold bg-[#ff5a1f] hover:bg-orange-600 text-white shadow-md disabled:opacity-60"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Creating...</span>
                  </>
                ) : grandTotal <= 0 ? (
                  <span>Create Free Booking (PAID)</span>
                ) : paymentOption === "pay_at_desk" ? (
                  <span>Create Booking (Pay at Desk)</span>
                ) : (
                  <span>Create Paid Booking</span>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
