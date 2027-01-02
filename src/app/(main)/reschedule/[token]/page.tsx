"use client";

import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Calendar, Clock, CheckCircle2, AlertCircle, Loader2, ArrowLeft, Gamepad2 } from "lucide-react";
import {
  fetchRescheduleLinkDetailsAction,
  submitCustomerRescheduleAction,
} from "@/app/actions/reschedule";
import { fetchTakenSimulatorSlotsAction, fetchBookedQuantitiesAction } from "@/app/actions/tickets";
import { matchesBookingDate } from "@/lib/slot-time-utils";
import { parseSimPerkDisplay } from "@/components/SimPerkBadgeList";

interface SlotOption {
  label: string;
  startHour: number;
}

interface BlockedOption {
  bookingDate: string;
  timeSlot: string;
  ticketId: number | null;
}

interface SimOption {
  id: number;
  name: string;
  category: string;
  image: string;
}

interface ItemOption {
  id: number;
  ticketName: string;
  quantity: number;
  capacity?: number;
  isAddon?: boolean;
  date: string;
  timeSlot: string;
  ticketId: number;
  hasSimPerk: boolean;
  perkDurationMins: number;
  requiredSlotsPerTicket: number;
  simulatorName: string | null;
  simulatorSlot: string | null;
  allowedSimNames: string[] | null;
}

function getPassEndHour(passSlot: string): number {
  if (!passSlot) return 0;
  const parts = passSlot.split("-");
  if (parts.length < 2) return 0;
  const end = parts[1].trim().toUpperCase();
  const isPM = end.includes("PM");
  const clean = end.replace(/AM|PM/g, "").trim();
  let h = parseInt(clean, 10);
  if (isNaN(h)) return 0;
  if (isPM && h !== 12) h += 12;
  if (!isPM && h === 12) h = 0;
  return h;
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
    items: ItemOption[];
    simulators: SimOption[];
    simSlots: SlotOption[];
    timeSlots: SlotOption[];
    blockedSlots: BlockedOption[];
    mondayOpen: boolean;
    openedSpecificDates: string[];
  } | null>(null);

  const [newDate, setNewDate] = useState("");
  const [newTimeSlot, setNewTimeSlot] = useState("");
  const [simSelections, setSimSelections] = useState<Record<number, { simName: string; slotLabel: string }[]>>({});
  const [takenSimSlots, setTakenSimSlots] = useState<Record<string, string[]>>({});
  const [slotFullMap, setSlotFullMap] = useState<Record<string, boolean>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<{ orderCode: string; newDate: string; newTimeSlot: string } | null>(null);

  useEffect(() => {
    fetchRescheduleLinkDetailsAction(token)
      .then((res) => {
        if (res.success) {
          setDetails(res);
          // Initialize simulator selection slots for every VIP / simulator-perk item
          const init: Record<number, { simName: string; slotLabel: string }[]> = {};
          res.items.forEach((item) => {
            if (!item.hasSimPerk) return;
            const allowed = item.allowedSimNames
              ? res.simulators.filter((s) =>
                  item.allowedSimNames!.map((n) => n.toLowerCase()).includes(s.name.toLowerCase())
                )
              : res.simulators;
            const defaultSim = allowed[0]?.name || "";
            const totalNeeded = Math.max(1, item.quantity) * Math.max(1, item.requiredSlotsPerTicket);
            init[item.id] = Array.from({ length: totalNeeded }, () => ({
              simName: defaultSim,
              slotLabel: "",
            }));
          });
          setSimSelections(init);
        } else {
          setLoadError(res.error || "Invalid or expired link.");
        }
      })
      .finally(() => setIsLoading(false));
  }, [token]);

  const simItems = useMemo(
    () => (details?.items || []).filter((i) => i.hasSimPerk),
    [details]
  );

  // Fetch live taken simulator slots from Sim Podium DB whenever date or chosen simulators change
  const selectedSimNamesKey = Object.values(simSelections)
    .flat()
    .map((s) => s.simName)
    .filter(Boolean)
    .sort()
    .join(",");

  useEffect(() => {
    if (!newDate || !selectedSimNamesKey) return;
    let active = true;
    const uniqueNames = Array.from(new Set(selectedSimNamesKey.split(",").filter(Boolean)));
    Promise.all(
      uniqueNames.map(async (simName) => {
        try {
          const taken = await fetchTakenSimulatorSlotsAction(simName, newDate);
          return { simName, taken };
        } catch {
          return { simName, taken: [] as string[] };
        }
      })
    ).then((results) => {
      if (!active) return;
      const map: Record<string, string[]> = {};
      results.forEach((r) => {
        map[r.simName] = r.taken;
      });
      setTakenSimSlots(map);
    });
    return () => {
      active = false;
    };
  }, [newDate, selectedSimNamesKey]);

  const todayIso = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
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
    const explicitlyOpened =
      details.openedSpecificDates.includes(label) || details.openedSpecificDates.includes(isoDate);
    if (isMonday && !details.mondayOpen && !explicitlyOpened) return true;
    return details.blockedSlots.some(
      (b) =>
        matchesBookingDate(b.bookingDate, isoDate) &&
        b.timeSlot === "ALL_DAY" &&
        (!b.ticketId || ticketIds.has(Number(b.ticketId)))
    );
  };

  // Check live Fun Zone slot capacity for every time slot when the customer picks a date
  useEffect(() => {
    if (!details || !newDate) {
      setSlotFullMap({});
      return;
    }
    let active = true;
    const neededByTicket = new Map<number, number>();
    const capByTicket = new Map<number, number>();
    for (const item of details.items) {
      if (item.isAddon || !item.capacity) continue;
      neededByTicket.set(item.ticketId, (neededByTicket.get(item.ticketId) || 0) + item.quantity);
      capByTicket.set(item.ticketId, item.capacity);
    }
    if (neededByTicket.size === 0) return;

    Promise.all(
      details.timeSlots.map(async (slot) => {
        try {
          const booked = await fetchBookedQuantitiesAction(newDate, slot.label);
          let isFull = false;
          for (const [tid, qtyNeeded] of neededByTicket.entries()) {
            const cap = capByTicket.get(tid) ?? 0;
            const bookedQty = booked.find((b) => b.ticket_id === tid)?.total_booked || 0;
            if (qtyNeeded > Math.max(0, cap - bookedQty)) {
              isFull = true;
              break;
            }
          }
          return [slot.label, isFull] as const;
        } catch {
          return [slot.label, false] as const;
        }
      })
    ).then((entries) => {
      if (!active) return;
      const map: Record<string, boolean> = {};
      for (const [label, full] of entries) map[label] = full;
      setSlotFullMap(map);
    });
    return () => {
      active = false;
    };
  }, [details, newDate]);

  const availableTimeSlots = useMemo(() => {
    if (!details) return [];
    const now = new Date();
    const isToday = newDate === todayIso;
    const isCurrentDateSelected =
      Boolean(newDate) &&
      (newDate === details.currentDate || matchesBookingDate(details.currentDate, newDate));
    const currentSlotNorm = (details.currentTimeSlot || "").replace(/\s+/g, "").toUpperCase();
    return details.timeSlots.map((slot) => {
      const isSameAsCurrent =
        isCurrentDateSelected &&
        slot.label.replace(/\s+/g, "").toUpperCase() === currentSlotNorm;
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
      const isFull = !isSameAsCurrent && Boolean(slotFullMap[slot.label]);
      return {
        ...slot,
        disabled: blocked || passed || isSameAsCurrent || isFull,
        isSameAsCurrent,
        isFull,
      };
    });
  }, [details, newDate, todayIso, ticketIds, slotFullMap]);

  const availableSimSlots = useMemo(() => {
    if (!details) return [];
    const capped = details.simSlots.filter((s) => s.startHour < 22);
    if (!newTimeSlot) return capped;
    const endHour = getPassEndHour(newTimeSlot);
    const after = capped.filter((s) => s.startHour >= endHour);
    return after.length > 0 ? after : capped.slice(-4);
  }, [details, newTimeSlot]);

  const allSimSlotsChosen = simItems.every((item) => {
    const sels = simSelections[item.id] || [];
    const needed = Math.max(1, item.quantity) * Math.max(1, item.requiredSlotsPerTicket);
    return sels.length === needed && sels.every((s) => Boolean(s.simName && s.slotLabel));
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDate || !newTimeSlot || !allSimSlotsChosen || isSubmitting) return;
    setSubmitError(null);
    if (isDateBlocked(newDate)) {
      setSubmitError("That date is closed or unavailable. Please choose another date.");
      return;
    }

    const simulatorUpdates = simItems.map((item) => {
      const sels = simSelections[item.id] || [];
      const reqSlots = Math.max(1, item.requiredSlotsPerTicket);
      const qty = Math.max(1, item.quantity);
      const simulatorName =
        sels.length === 1
          ? sels[0].simName
          : sels
              .map((s, i) => {
                const pNum = Math.floor(i / reqSlots) + 1;
                return qty > 1 ? `#${i + 1} (P${pNum}): ${s.simName}` : `#${i + 1}: ${s.simName}`;
              })
              .join(" | ");
      const simulatorSlot =
        sels.length === 1
          ? sels[0].slotLabel
          : sels
              .map((s, i) => {
                const pNum = Math.floor(i / reqSlots) + 1;
                return qty > 1
                  ? `#${i + 1} (P${pNum} - ${s.simName}): ${s.slotLabel}`
                  : `#${i + 1} (${s.simName}): ${s.slotLabel}`;
              })
              .join(" • ");
      return { itemId: item.id, simulatorName, simulatorSlot };
    });

    setIsSubmitting(true);
    try {
      const res = await submitCustomerRescheduleAction({
        token,
        newDate,
        newTimeSlot,
        simulatorUpdates,
      });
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
    <div className="min-h-[calc(100vh-80px)] bg-[#f8f9fa] py-8 px-4 flex items-start justify-center">
      <div className="w-full max-w-2xl bg-white rounded-3xl border border-gray-100 shadow-xl p-6 sm:p-8 space-y-6">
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
              Any simulator reservations have also been updated. See you at Havoc RC Fun Zone!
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
              <div className="pt-2 border-t border-gray-200/80 space-y-3">
                {details.items.map((it) => {
                  const parsedSims =
                    it.simulatorName || it.simulatorSlot
                      ? parseSimPerkDisplay(it.simulatorName || undefined, it.simulatorSlot || undefined)
                      : [];
                  return (
                    <div key={it.id} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-[#0d1b2a] uppercase tracking-tight">
                          {it.quantity}× {it.ticketName}
                        </span>
                        {parsedSims.length > 0 && (
                          <span className="text-[10px] font-bold text-gray-400">
                            {parsedSims.length} {parsedSims.length === 1 ? "sim slot" : "sim slots"}
                          </span>
                        )}
                      </div>
                      {parsedSims.length > 0 && (
                        <div className="space-y-1">
                          {parsedSims.map((ps, pIdx) => (
                            <div
                              key={pIdx}
                              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-gray-200/80"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {ps.participantNum && (
                                  <span className="px-1.5 py-0.5 rounded bg-[#0d1b2a] text-white text-[10px] font-black shrink-0">
                                    P{ps.participantNum}
                                  </span>
                                )}
                                <span className="text-[11px] font-bold text-gray-800 truncate">
                                  {ps.simulatorName}
                                </span>
                              </div>
                              {ps.slotLabel && (
                                <span className="px-2 py-0.5 rounded-full bg-orange-50 text-[#ff5a1f] border border-orange-200 text-[10px] font-black whitespace-nowrap shrink-0">
                                  {ps.slotLabel}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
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
                      onClick={() => {
                        setNewTimeSlot(slot.label);
                        // Clear previously picked sim slots when visit slot changes
                        setSimSelections((prev) => {
                          const next: Record<number, { simName: string; slotLabel: string }[]> = {};
                          for (const [k, arr] of Object.entries(prev)) {
                            next[Number(k)] = arr.map((s) => ({ ...s, slotLabel: "" }));
                          }
                          return next;
                        });
                      }}
                      className={`px-3 py-2.5 rounded-xl text-xs font-bold border transition-all ${
                        newTimeSlot === slot.label
                          ? "bg-[#ff5a1f] text-white border-[#ff5a1f] shadow-md shadow-[#ff5a1f]/20"
                          : slot.isSameAsCurrent
                          ? "bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed"
                          : slot.disabled
                          ? "bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed line-through"
                          : "bg-white text-gray-800 border-gray-200 hover:border-[#ff5a1f] cursor-pointer"
                      }`}
                    >
                      {slot.label}
                      {slot.isSameAsCurrent && (
                        <span className="block text-[9px] font-semibold text-gray-400 mt-0.5">
                          Current Slot
                        </span>
                      )}
                      {slot.isFull && (
                        <span className="block text-[9px] font-semibold text-red-400 mt-0.5">
                          Full
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Simulator Rig & Slot Picker (only when booking includes VIP simulator perk) */}
            {simItems.length > 0 && newDate && newTimeSlot && !isDateBlocked(newDate) && (
              <div className="p-4 sm:p-5 rounded-2xl bg-orange-50/40 border border-orange-200 space-y-4">
                <div className="flex items-center gap-2">
                  <Gamepad2 className="w-5 h-5 text-[#ff5a1f]" />
                  <div>
                    <h2 className="text-sm font-black text-[#0d1b2a]">Select New Simulator Slot(s)</h2>
                    <p className="text-[11px] text-gray-600">
                      Your previous simulator reservation will be released automatically once you confirm.
                    </p>
                  </div>
                </div>

                {simItems.map((item) => {
                  const allowedSims = item.allowedSimNames
                    ? details.simulators.filter((s) =>
                        item.allowedSimNames!.map((n) => n.toLowerCase()).includes(s.name.toLowerCase())
                      )
                    : details.simulators;
                  const sels = simSelections[item.id] || [];
                  const reqSlots = Math.max(1, item.requiredSlotsPerTicket);

                  return (
                    <div key={item.id} className="space-y-3">
                      <div className="text-xs font-black uppercase tracking-wider text-gray-700">
                        {item.ticketName} ({item.quantity} {item.quantity === 1 ? "person" : "people"})
                      </div>
                      {sels.map((sel, globalIdx) => {
                        const pNum = Math.floor(globalIdx / reqSlots) + 1;
                        const sNum = (globalIdx % reqSlots) + 1;
                        const takenForSim = takenSimSlots[sel.simName] || [];

                        return (
                          <div key={globalIdx} className="bg-white rounded-xl border border-orange-200/80 p-3.5 space-y-3">
                            <div className="text-xs font-bold text-[#0d1b2a]">
                              Participant {pNum} {reqSlots > 1 ? `• Session ${sNum} (30 mins)` : "• 30-min session"}
                            </div>

                            <select
                              value={sel.simName}
                              onChange={(e) => {
                                const newSim = e.target.value;
                                setSimSelections((prev) => {
                                  const arr = [...(prev[item.id] || [])];
                                  arr[globalIdx] = { simName: newSim, slotLabel: "" };
                                  return { ...prev, [item.id]: arr };
                                });
                              }}
                              className="w-full rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 text-xs font-bold text-gray-900"
                            >
                              {allowedSims.map((s) => (
                                <option key={s.id} value={s.name}>
                                  {s.name} {s.category ? `(${s.category})` : ""}
                                </option>
                              ))}
                            </select>

                            <div className="flex flex-wrap gap-1.5">
                              {availableSimSlots.map((slot) => {
                                const isSelected = sel.slotLabel === slot.label;
                                const isTakenDb = takenForSim.includes(slot.label);
                                const isTakenLocally = Object.entries(simSelections).some(([idStr, arr]) =>
                                  arr.some(
                                    (other, oIdx) =>
                                      !(Number(idStr) === item.id && oIdx === globalIdx) &&
                                      other.simName === sel.simName &&
                                      other.slotLabel === slot.label
                                  )
                                );
                                const isDisabled = isTakenDb || isTakenLocally;

                                return (
                                  <button
                                    key={slot.label}
                                    type="button"
                                    disabled={isDisabled}
                                    onClick={() => {
                                      setSimSelections((prev) => {
                                        const arr = [...(prev[item.id] || [])];
                                        arr[globalIdx] = { ...arr[globalIdx], slotLabel: slot.label };
                                        return { ...prev, [item.id]: arr };
                                      });
                                    }}
                                    className={`px-2.5 py-1.5 rounded-full text-[11px] font-bold border transition-all ${
                                      isSelected
                                        ? "bg-[#ff5a1f] text-white border-[#ff5a1f]"
                                        : isDisabled
                                        ? "bg-red-50 text-red-400 border-red-200 cursor-not-allowed line-through opacity-60"
                                        : "bg-white text-gray-700 border-gray-200 hover:border-[#ff5a1f] cursor-pointer"
                                    }`}
                                  >
                                    {slot.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            )}

            {submitError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-bold text-red-700">
                {submitError}
              </div>
            )}

            <button
              type="submit"
              disabled={!newDate || !newTimeSlot || !allSimSlotsChosen || isDateBlocked(newDate) || isSubmitting}
              className="w-full py-3.5 rounded-xl bg-[#ff5a1f] hover:bg-[#e04812] text-white font-bold text-sm uppercase tracking-wider shadow-lg shadow-[#ff5a1f]/20 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer flex items-center justify-center gap-2"
            >
              {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {isSubmitting
                ? "Updating Booking…"
                : !allSimSlotsChosen && simItems.length > 0 && newDate && newTimeSlot
                ? "Select Simulator Slot(s) First"
                : "Confirm New Slot"}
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
