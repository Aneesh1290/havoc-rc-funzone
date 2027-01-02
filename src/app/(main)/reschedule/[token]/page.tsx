"use client";

import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Calendar, Clock, CheckCircle2, AlertCircle, Loader2, ArrowLeft } from "lucide-react";
import {
  fetchRescheduleLinkDetailsAction,
  submitCustomerRescheduleAction,
} from "@/app/actions/reschedule";
import { matchesBookingDate } from "@/lib/slot-time-utils";

interface SlotOption {
  label: string;
  startHour: number;
}

interface BlockedOption {
  bookingDate: string;
  timeSlot: string;
  ticketId: number | null;
}

export default function CustomerReschedulePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [details, setDetails] = useState<{
    orderCode: string;
    customerName: string;
    currentDate: string;
    currentTimeSlot: string;
    expiresAt: string;
    items: { id: number; ticketName: string; quantity: number; date: string; timeSlot: string; ticketId: number }[];
    timeSlots: SlotOption[];
    blockedSlots: BlockedOption[];
    mondayOpen: boolean;
    openedSpecificDates: string[];
  } | null>(null);

  const [newDate, setNewDate] = useState("");
  const [newTimeSlot, setNewTimeSlot] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{ orderCode: string; newDate: string; newTimeSlot: string } | null>(null);

  useEffect(() => {
    fetchRescheduleLinkDetailsAction(token)
      .then((res) => {
        if (res.success) {
          setDetails(res);
        } else {
          setLoadError(res.error || "Invalid or expired link.");
        }
      })
      .finally(() => setIsLoading(false));
  }, [token]);

  const todayIso = useMemo(() => {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }, []);

  const ticketIds = useMemo(
    () => new Set((details?.items || []).map((i) => Number(i.ticketId))),
    [details]
  );

  const isDateBlocked = (isoDate: string) => {
    if (!details || !isoDate) return false;
    const d = new Date(`${isoDate}T00:00:00`);
    const isMonday = d.getDay() === 1;
    const shortM = d.toLocaleString("en-US", { month: "short" });
    const dayStr = String(d.getDate()).padStart(2, "0");
    const label = `${shortM} ${dayStr}`;
    const explicitlyOpened = details.openedSpecificDates.includes(label) || details.openedSpecificDates.includes(isoDate);
    if (isMonday && !details.mondayOpen && !explicitlyOpened) return true;
    return details.blockedSlots.some(
      (b) =>
        matchesBookingDate(b.bookingDate, isoDate) &&
        b.timeSlot === "ALL_DAY" &&
        (!b.ticketId || ticketIds.has(Number(b.ticketId)))
    );
  };

  const availableTimeSlots = useMemo(() => {
    if (!details) return [];
    const now = new Date();
    const isToday = newDate === todayIso;
    return details.timeSlots.map((slot) => {
      const blocked = details.blockedSlots.some(
        (b) =>
          matchesBookingDate(b.bookingDate, newDate) &&
          (b.timeSlot === slot.label || b.timeSlot === "ALL_DAY") &&
          (!b.ticketId || ticketIds.has(Number(b.ticketId)))
      );
      const passed =
        isToday &&
        (now.getHours() > slot.startHour ||
          (now.getHours() === slot.startHour && now.getMinutes() >= 30));
      return { ...slot, disabled: blocked || passed, reason: blocked ? "Unavailable" : passed ? "Passed" : "" };
    });
  }, [details, newDate, todayIso, ticketIds]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDate || !newTimeSlot || isSubmitting) return;
    setSubmitError(null);
    if (isDateBlocked(newDate)) {
      setSubmitError("That date is closed or unavailable. Please choose another date.");
      return;
    }
    setIsSubmitting(true);
    try {
      const res = await submitCustomerRescheduleAction({ token, newDate, newTimeSlot });
      if (res.success) {
        setConfirmed({ orderCode: res.orderCode, newDate: res.newDate, newTimeSlot: res.newTimeSlot });
      } else {
        setSubmitError(res.error || "Could not reschedule booking.");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-80px)] bg-[#f8f9fa] py-10 px-4 flex items-start justify-center">
      <div className="w-full max-w-xl bg-white rounded-3xl border border-gray-100 shadow-xl p-6 sm:p-8 space-y-6">
        {isLoading ? (
          <div className="py-12 text-center space-y-3 text-gray-500">
            <Loader2 className="w-8 h-8 animate-spin mx-auto text-[#ff5a1f]" />
            <p className="text-sm font-semibold">Loading your booking details…</p>
          </div>
        ) : loadError || !details ? (
          <div className="py-10 text-center space-y-4">
            <AlertCircle className="w-12 h-12 text-red-500 mx-auto" />
            <h1 className="text-xl font-black text-[#0d1b2a]">Reschedule Link Unavailable</h1>
            <p className="text-sm text-gray-600">{loadError || "Invalid reschedule link."}</p>
            <Link
              href="/"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#0d1b2a] text-white text-sm font-bold hover:bg-[#ff5a1f] transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Home
            </Link>
          </div>
        ) : confirmed ? (
          <div className="py-8 text-center space-y-4">
            <CheckCircle2 className="w-14 h-14 text-emerald-500 mx-auto" />
            <h1 className="text-2xl font-black text-[#0d1b2a]">Booking Rescheduled!</h1>
            <p className="text-sm text-gray-600">
              Your order <strong>{confirmed.orderCode}</strong> has been updated to:
            </p>
            <div className="inline-flex flex-col sm:flex-row items-center gap-3 px-5 py-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-bold text-sm">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="w-4 h-4" /> {confirmed.newDate}
              </span>
              <span className="hidden sm:inline text-emerald-300">•</span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-4 h-4" /> {confirmed.newTimeSlot}
              </span>
            </div>
            <p className="text-xs text-gray-500">
              A confirmation email has been sent if an email address is on file. We look forward to seeing you!
            </p>
            <div className="pt-2">
              <Link
                href="/"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#ff5a1f] hover:bg-[#e04812] text-white text-sm font-bold transition-colors"
              >
                Done
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="space-y-1">
              <span className="text-xs font-black uppercase tracking-widest text-[#ff5a1f]">
                Self-Service Reschedule
              </span>
              <h1 className="text-2xl sm:text-3xl font-black text-[#0d1b2a]">
                Reschedule Your Visit
              </h1>
              <p className="text-sm text-gray-600">
                Hi <strong>{details.customerName}</strong>, choose a new date and time slot for order{" "}
                <strong className="font-mono">{details.orderCode}</strong>.
              </p>
            </div>

            {/* Current Booking Summary */}
            <div className="p-4 rounded-2xl bg-gray-50 border border-gray-200 space-y-2 text-xs">
              <div className="font-black uppercase tracking-wider text-gray-500">Current Booking</div>
              <div className="flex flex-wrap gap-3 text-sm font-bold text-[#0d1b2a]">
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-[#ff5a1f]" /> {details.currentDate}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-[#ff5a1f]" /> {details.currentTimeSlot}
                </span>
              </div>
              <div className="text-gray-600 pt-1 border-t border-gray-200/80">
                {details.items.map((it) => `${it.quantity}× ${it.ticketName}`).join(", ")}
              </div>
            </div>

            {/* New Date */}
            <div className="space-y-1.5">
              <label className="block text-sm font-bold text-gray-800">Select New Date *</label>
              <input
                type="date"
                required
                min={todayIso}
                value={newDate}
                onChange={(e) => {
                  setNewDate(e.target.value);
                  setNewTimeSlot("");
                  setSubmitError(null);
                }}
                className="w-full rounded-xl border border-gray-300 px-4 py-3 text-sm font-bold text-gray-900 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/30 focus:border-[#ff5a1f]"
              />
              {newDate && isDateBlocked(newDate) && (
                <p className="text-xs font-bold text-red-600">
                  This date is closed or unavailable. Please pick another day.
                </p>
              )}
            </div>

            {/* New Time Slot */}
            <div className="space-y-2">
              <label className="block text-sm font-bold text-gray-800">Select New Time Slot *</label>
              {!newDate || isDateBlocked(newDate) ? (
                <p className="text-xs text-gray-500 p-3 rounded-xl bg-gray-50 border border-gray-200">
                  Choose an available date above to view open time slots.
                </p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {availableTimeSlots.map((slot) => (
                    <button
                      key={slot.label}
                      type="button"
                      disabled={slot.disabled}
                      onClick={() => setNewTimeSlot(slot.label)}
                      className={`px-3 py-2.5 rounded-xl text-xs font-bold border transition-all ${
                        newTimeSlot === slot.label
                          ? "bg-[#ff5a1f] text-white border-[#ff5a1f] shadow-md shadow-[#ff5a1f]/20"
                          : slot.disabled
                          ? "bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed line-through"
                          : "bg-white text-gray-800 border-gray-200 hover:border-[#ff5a1f] cursor-pointer"
                      }`}
                    >
                      {slot.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {submitError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700">
                {submitError}
              </div>
            )}

            <button
              type="submit"
              disabled={!newDate || !newTimeSlot || isDateBlocked(newDate) || isSubmitting}
              className="w-full py-3.5 rounded-xl bg-[#ff5a1f] hover:bg-[#e04812] text-white font-bold text-sm uppercase tracking-wider shadow-lg shadow-[#ff5a1f]/20 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2"
            >
              {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {isSubmitting ? "Updating Booking…" : "Confirm New Slot"}
            </button>

            <p className="text-[11px] text-center text-gray-400">
              This link can be used once and expires on{" "}
              {new Date(details.expiresAt).toLocaleString("en-IN", {
                dateStyle: "medium",
                timeStyle: "short",
              })}
              .
            </p>
          </form>
        )}
      </div>
    </div>
  );
}
