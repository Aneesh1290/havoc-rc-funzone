"use client";

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';

// Need to unwrap the params promise for Next.js 15+ in Client Components
import { use } from 'react';
import { 
  fetchTicketsAction, 
  fetchBookedQuantitiesAction, 
  fetchVipPerksAction, 
  fetchTakenSimulatorSlotsAction,
  fetchBlockedSlotsAction,
  fetchTimeSlotsAction,
  fetchSimPodiumSlotsAction,
  fetchSiteSettingAction,
  fetchOpenedSpecificDatesAction
} from '@/app/actions/tickets';
import { fetchAddonsAction } from '@/app/actions/addons';
import type { TicketRow, VipPerkRow, BlockedSlotRow, TimeSlotRow, AddonRow } from '@/lib/db';
import type { SimPodiumSlot } from '@/lib/simulator-db';
import { useCart } from '@/context/CartContext';
import { Info, Check, X, Sparkles, ChevronRight, Ban, Plus, Banknote } from 'lucide-react';
import TicketGuidelinesSection from '@/components/tickets/TicketGuidelinesSection';
import { matchesBookingDate } from '@/lib/slot-time-utils';

export default function BookingProductPage({ params }: { params: Promise<{ month: string }> }) {
  const unwrappedParams = use(params);
  // Parse month from URL, e.g., "october-2026" -> "October 2026"
  const title = unwrappedParams.month.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

  const { addItem } = useCart();

  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [ticketQuantities, setTicketQuantities] = useState<Record<number, number>>({});
  const [simSelectionsByTicket, setSimSelectionsByTicket] = useState<Record<number, { simName: string; slotLabel: string }[]>>({});
  const [openParticipantsByTicket, setOpenParticipantsByTicket] = useState<Record<string, boolean>>({});
  const [expandedBenefitsByTicket, setExpandedBenefitsByTicket] = useState<Record<number, boolean>>({});
  const [addedBannerCount, setAddedBannerCount] = useState<number | null>(null);
  const [dbTickets, setDbTickets] = useState<TicketRow[]>([]);
  const [availableAddons, setAvailableAddons] = useState<AddonRow[]>([]);
  const [selectedAddons, setSelectedAddons] = useState<Record<number, { selected: boolean; quantity: number }>>({});
  const [bookedQuantities, setBookedQuantities] = useState<{ticket_id: number, total_booked: number}[]>([]);
  const [simulators, setSimulators] = useState<VipPerkRow[]>([]);
  const [blockedSlots, setBlockedSlots] = useState<BlockedSlotRow[]>([]);
  const [dbTimeSlots, setDbTimeSlots] = useState<TimeSlotRow[]>([]);
  const [dbSimSlots, setDbSimSlots] = useState<SimPodiumSlot[]>([]);
  const [isMondayOpen, setIsMondayOpen] = useState(false);
  const [openedSpecificDates, setOpenedSpecificDates] = useState<string[]>([]);
  const [exclusionNotice, setExclusionNotice] = useState("*Excavator Activity is not included in the package. It can be purchased separately as an add-on.");

  const [isGuideModalOpen, setIsGuideModalOpen] = useState(false);
  const [isCashWalkIn, setIsCashWalkIn] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const token = sp.get('desk_cash');
      if (token) {
        setIsCashWalkIn(true);
        try {
          sessionStorage.setItem('havoc_desk_cash_token', token);
        } catch {}
      } else {
        const stored = sessionStorage.getItem('havoc_desk_cash_token');
        if (stored) setIsCashWalkIn(true);
      }
    }
  }, []);


  const TICKET_BENEFITS: Record<string, {
    title: string;
    tagline: string;
    price: string;
    badge: string;
    badgeColor: string;
    accessType: "observation" | "play" | "vip";
    benefits: string[];
    restrictions?: string[];
  }> = {
    VISITOR: {
      title: "Visitor Pass",
      tagline: "Companion & Observation entry for 1 hour.",
      price: "₹300 + GST",
      badge: "Companion Only",
      badgeColor: "bg-gray-100 text-gray-700 border-gray-200",
      accessType: "observation",
      benefits: [
        "1 Hour arena entry to observe the activities and accompany participants",
        "Access to lounge and observation gallery areas"
      ],
      restrictions: [
        "Participation in any RC activity is strictly prohibited"
      ]
    },
    PARTICIPANT: {
      title: "Participant Pass",
      tagline: "Full play access to 15 RC activities for 1 hour.",
      price: "₹1,000 + GST",
      badge: "Full RC Access",
      badgeColor: "bg-blue-50 text-blue-700 border-blue-200",
      accessType: "play",
      benefits: [
        "1 Hour unlimited play access across 15 RC activities",
        "Includes RC Race & Drift tracks, Train World, and more"
      ]
    },
    VIP_VISITOR: {
      title: "VIP Visitor Pass",
      tagline: "Entry + 3 curated premium simulator & railway experiences.",
      price: "₹500 + GST",
      badge: "Premium Experience",
      badgeColor: "bg-purple-50 text-purple-700 border-purple-200",
      accessType: "vip",
      benefits: [
        "1 Hour access with selected premium experiences:",
        "✈ RC Flight Simulator session",
        "🚆 HO & N Scale Miniature Railway activities",
        "🚗 Car Race Sim Beginner rig access"
      ]
    },
    VIP_PARTICIPANT: {
      title: "VIP Participant Pass",
      tagline: "15 RC activities + Upgraded Hobby Grade Cars + Havoc Sim Podium session.",
      price: "₹1,500 + GST",
      badge: "All-Inclusive + Sim Podium",
      badgeColor: "bg-orange-50 text-[#ff5a1f] border-orange-200",
      accessType: "vip",
      benefits: [
        "Full access to 15 RC activities for 2 hours",
        "Upgraded hobby-grade RC Cars for Drift, Off-Road, Mini-Z tracks & FPV RC cars",
        "BONUS: Free session on any 1 simulator in the Havoc Sim Podium (Airbus, Boeing, GT, F1, etc.)"
      ]
    }
  };

  useEffect(() => {
    fetchTicketsAction().then(data => {
      setDbTickets(data.filter(t => t.active === 1 && !t.is_addon));
    });
    fetchAddonsAction(true).then(data => {
      setAvailableAddons(data || []);
    });
    fetchVipPerksAction(true).then(data => {
      setSimulators(data);
    });
    fetchBlockedSlotsAction().then(data => {
      setBlockedSlots(data || []);
    });
    fetchTimeSlotsAction(true).then(data => {
      setDbTimeSlots(data || []);
    });
    fetchSimPodiumSlotsAction().then(data => {
      setDbSimSlots(data || []);
    });
    fetchSiteSettingAction('monday_open', '0').then(val => {
      setIsMondayOpen(val === '1' || val.toLowerCase() === 'true');
    });
    fetchOpenedSpecificDatesAction().then(dates => {
      setOpenedSpecificDates(dates || []);
    });
    fetchSiteSettingAction('addon_exclusion_notice', '*Excavator Activity is not included in the package. It can be purchased separately as an add-on.').then(notice => {
      if (notice) setExclusionNotice(notice);
    });
  }, []);

  useEffect(() => {
    if (date && time) {
      fetchBookedQuantitiesAction(date, time).then(data => {
        setBookedQuantities(data);
      });
    } else {
      setBookedQuantities([]);
    }
  }, [date, time]);

  // Always use 30-minute simulator slots as the base unit (e.g. 11AM-11:30AM)
  const BASE_30MIN_SIM_SLOTS = [
    { label: "11AM-11:30AM", startHour: 11.0 },
    { label: "11:30AM-12PM", startHour: 11.5 },
    { label: "12PM-12:30PM", startHour: 12.0 },
    { label: "12:30PM-1PM", startHour: 12.5 },
    { label: "1PM-1:30PM", startHour: 13.0 },
    { label: "1:30PM-2PM", startHour: 13.5 },
    { label: "2PM-2:30PM", startHour: 14.0 },
    { label: "2:30PM-3PM", startHour: 14.5 },
    { label: "3PM-3:30PM", startHour: 15.0 },
    { label: "3:30PM-4PM", startHour: 15.5 },
    { label: "4PM-4:30PM", startHour: 16.0 },
    { label: "4:30PM-5PM", startHour: 16.5 },
    { label: "5PM-5:30PM", startHour: 17.0 },
    { label: "5:30PM-6PM", startHour: 17.5 },
    { label: "6PM-6:30PM", startHour: 18.0 },
    { label: "6:30PM-7PM", startHour: 18.5 },
    { label: "7PM-7:30PM", startHour: 19.0 },
    { label: "7:30PM-8PM", startHour: 19.5 },
    { label: "8PM-8:30PM", startHour: 20.0 },
    { label: "8:30PM-9PM", startHour: 20.5 },
    { label: "9PM-9:30PM", startHour: 21.0 },
    { label: "9:30PM-10PM", startHour: 21.5 }
  ];

  // Helper to get pass end hour (e.g. "11AM-12PM" or "8PM - 9PM" ends at 12:00 -> 12.0 or 21:00 -> 21.0)
  const getPassEndHour = (passSlot: string): number => {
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
  };

  const ticketHasSimPerk = (ticket: TicketRow) =>
    Boolean(ticket.has_simulator_perk || ticket.name.toUpperCase().includes("VIP_PARTICIPANT"));

  const getTicketPerkDuration = (ticket: TicketRow) => ticket.perk_duration_mins || 30;

  const getTicketRequiredSlots = (ticket: TicketRow) => {
    const dur = getTicketPerkDuration(ticket);
    return dur >= 60 ? Math.floor(dur / 30) : 1;
  };

  const getTicketMaxCap = (ticket: TicketRow) => {
    const booked = bookedQuantities.find(b => b.ticket_id === ticket.id)?.total_booked || 0;
    return Math.max(0, ticket.capacity - booked);
  };

  const isTicketBlocked = (ticket: TicketRow) =>
    Boolean(
      date &&
        time &&
        blockedSlots.some(
          b =>
            matchesBookingDate(b.booking_date, date) &&
            (b.time_slot === time || b.time_slot === 'ALL_DAY') &&
            (!b.ticket_id || b.ticket_id === ticket.id)
        )
    );

  const selectedTicketsList = dbTickets
    .map(ticket => ({
      ticket,
      quantity: ticketQuantities[ticket.id] || 0,
    }))
    .filter(entry => entry.quantity > 0);

  const totalTicketCount = selectedTicketsList.reduce((sum, entry) => sum + entry.quantity, 0);
  const anySelectedHasSimPerk = selectedTicketsList.some(entry => ticketHasSimPerk(entry.ticket));

  const passEndHour = getPassEndHour(time);
  
  // Combine all operational 30-min base slots (11AM to 11PM) with any dynamically loaded slots from Havoc Sim Podium database
  const activeSimSlots: { label: string; startHour: number }[] = useMemo(() => {
    const combinedMap = new Map<string, { label: string; startHour: number }>();
    // 1. Ensure all standard 30-min slots from 11AM onwards (including 12PM-2PM) are always available
    BASE_30MIN_SIM_SLOTS.forEach((s: { label: string; startHour: number }) => combinedMap.set(s.label, s));
    // 2. Add or overlay any custom active slots loaded from Sim Podium database (cutoff at 10 PM)
    dbSimSlots.forEach((s) => {
      if (s.label && s.startHour < 22) {
        combinedMap.set(s.label, { label: s.label, startHour: s.startHour });
      }
    });
    return Array.from(combinedMap.values()).sort((a, b) => a.startHour - b.startHour);
  }, [dbSimSlots]);

  // Show 30-min simulator slots starting from or after the Funzone pass end hour.
  // If the pass is late evening (e.g. 8PM-9PM or 9PM-10PM), gracefully show the available evening simulator slots so visitors can still select their perk.
  const filteredSimSlots = time 
    ? activeSimSlots.filter(s => s.startHour >= passEndHour)
    : [];
  const availableSimSlots = filteredSimSlots.length > 0 
    ? filteredSimSlots 
    : (time ? activeSimSlots.slice(-4) : activeSimSlots);

  const toggleParticipantCard = (ticketId: number, index: number) => {
    const key = `${ticketId}-${index}`;
    setOpenParticipantsByTicket(prev => {
      const current = prev[key] !== undefined ? prev[key] : index === 0;
      return {
        ...prev,
        [key]: !current,
      };
    });
  };

  const setTicketQty = (ticket: TicketRow, nextQty: number) => {
    const maxCap = getTicketMaxCap(ticket);
    const clamped = Math.max(0, Math.min(nextQty, maxCap));
    setAddedBannerCount(null);
    setTicketQuantities(prev => {
      const next = { ...prev };
      if (clamped === 0) delete next[ticket.id];
      else next[ticket.id] = clamped;
      return next;
    });
    if (ticketHasSimPerk(ticket)) {
      const needed = clamped * getTicketRequiredSlots(ticket);
      setSimSelectionsByTicket(prev => {
        const next = { ...prev };
        if (needed === 0) {
          delete next[ticket.id];
          return next;
        }
        const arr = [...(prev[ticket.id] || [])];
        while (arr.length < needed) arr.push({ simName: "", slotLabel: "" });
        next[ticket.id] = arr.slice(0, needed);
        return next;
      });
      if (clamped > 0) {
        setOpenParticipantsByTicket(prev => ({
          ...prev,
          [`${ticket.id}-0`]: prev[`${ticket.id}-0`] !== undefined ? prev[`${ticket.id}-0`] : true,
        }));
      }
    }
  };

  const allSimNamesKey = Object.values(simSelectionsByTicket)
    .flat()
    .map(s => s.simName)
    .filter(Boolean)
    .sort()
    .join(',');

  // Store taken/booked slots from PostgreSQL database: Record<simulatorName, string[]>
  const [takenSimSlots, setTakenSimSlots] = useState<Record<string, string[]>>({});
  const [loadingSimSlots, setLoadingSimSlots] = useState(false);

  // Fetch taken slots from PostgreSQL whenever selected simulators or date change
  useEffect(() => {
    if (!anySelectedHasSimPerk || !date || !allSimNamesKey) return;

    let isMounted = true;
    const fetchSlotsForSelected = async () => {
      setLoadingSimSlots(true);
      const uniqueSimNames = Array.from(new Set(allSimNamesKey.split(',').filter(Boolean)));
      const takenMap: Record<string, string[]> = {};

      const results = await Promise.all(
        uniqueSimNames.map(async (simName) => {
          try {
            const taken = await fetchTakenSimulatorSlotsAction(simName, date);
            return { simName, taken };
          } catch (e) {
            console.error(`Failed to fetch taken slots for ${simName}:`, e);
            return { simName, taken: [] as string[] };
          }
        })
      );

      for (const res of results) {
        takenMap[res.simName] = res.taken;
      }

      if (isMounted) {
        setTakenSimSlots(takenMap);
        setLoadingSimSlots(false);
      }
    };

    fetchSlotsForSelected();

    return () => {
      isMounted = false;
    };
  }, [anySelectedHasSimPerk, date, allSimNamesKey]);

  // When Funzone visit time changes, clear any previously chosen simulator slot that is no longer valid
  useEffect(() => {
    if (!anySelectedHasSimPerk) return;
    setSimSelectionsByTicket(prev => {
      let changed = false;
      const next: Record<number, { simName: string; slotLabel: string }[]> = {};
      for (const [tidStr, arr] of Object.entries(prev)) {
        const tid = Number(tidStr);
        next[tid] = arr.map(item => {
          if (item.slotLabel && !availableSimSlots.some(s => s.label === item.slotLabel)) {
            changed = true;
            return { ...item, slotLabel: "" };
          }
          return item;
        });
      }
      return changed ? next : prev;
    });
  }, [time, anySelectedHasSimPerk, availableSimSlots.length]);

  const addonsTotalPrice = availableAddons.reduce((sum, addon) => {
    const sel = selectedAddons[addon.id];
    if (!sel?.selected) return sum;
    return sum + addon.price * Math.min(sel.quantity || totalTicketCount, totalTicketCount);
  }, 0);

  const ticketsTotalPrice = selectedTicketsList.reduce((sum, entry) => sum + entry.ticket.price * entry.quantity, 0);
  const totalPrice = ticketsTotalPrice + addonsTotalPrice;

  // Check simulator slot completeness & conflicts per ticket
  const allSimsSelected = selectedTicketsList.every(({ ticket, quantity: qty }) => {
    if (!ticketHasSimPerk(ticket)) return true;
    const reqSlots = getTicketRequiredSlots(ticket);
    const totalNeeded = qty * reqSlots;
    const sels = simSelectionsByTicket[ticket.id] || [];
    if (sels.length !== totalNeeded || totalNeeded === 0) return false;
    if (!sels.every(s => Boolean(s.simName && s.slotLabel))) return false;
    const hasConflict = Array.from({ length: qty }, (_, pIdx) => {
      const pSlots = sels
        .slice(pIdx * reqSlots, (pIdx + 1) * reqSlots)
        .map(s => s.slotLabel)
        .filter(Boolean);
      return new Set(pSlots).size < pSlots.length;
    }).some(Boolean);
    return !hasConflict;
  });

  // Ensure none of the chosen tickets are blocked or over capacity
  const hasBlockedOrOverCapSelection = selectedTicketsList.some(
    ({ ticket, quantity: qty }) => isTicketBlocked(ticket) || qty > getTicketMaxCap(ticket)
  );

  const canSubmit = Boolean(date && time && totalTicketCount > 0 && !hasBlockedOrOverCapSelection && allSimsSelected);

  // Clamp ticket quantities when date/time changes reduce available capacity
  useEffect(() => {
    setTicketQuantities(prev => {
      let changed = false;
      const next: Record<number, number> = {};
      for (const [tidStr, qty] of Object.entries(prev)) {
        const tid = Number(tidStr);
        const ticket = dbTickets.find(t => t.id === tid);
        if (!ticket) continue;
        const maxCap = getTicketMaxCap(ticket);
        const clamped = Math.min(qty, maxCap);
        if (clamped !== qty) changed = true;
        if (clamped > 0) next[tid] = clamped;
      }
      return changed ? next : prev;
    });
  }, [bookedQuantities, dbTickets]);

  // Ensure add-on quantity never exceeds total selected ticket count
  useEffect(() => {
    setSelectedAddons(prev => {
      let changed = false;
      const next: Record<number, { selected: boolean; quantity: number }> = {};
      for (const [idStr, val] of Object.entries(prev)) {
        const id = Number(idStr);
        if (totalTicketCount === 0) {
          changed = true;
        } else if (val.quantity > totalTicketCount) {
          next[id] = { ...val, quantity: totalTicketCount };
          changed = true;
        } else {
          next[id] = val;
        }
      }
      return changed ? next : prev;
    });
  }, [totalTicketCount]);

  // Generate dynamic dates for the selected month and year
  const [monthStr, yearStr] = unwrappedParams.month.split('-');
  const monthNames = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  const monthIndex = monthNames.indexOf(monthStr.toLowerCase());
  const year = parseInt(yearStr);
  const daysInMonth = monthIndex >= 0 ? new Date(year, monthIndex + 1, 0).getDate() : 30;
  const shortMonth = monthStr.charAt(0).toUpperCase() + monthStr.slice(1, 3).toLowerCase();
  
  // To check for past dates
  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();
  const currentDay = now.getDate();

  const isCurrentMonth = year === currentYear && monthIndex === currentMonth;
  const isPastMonth = year < currentYear || (year === currentYear && monthIndex < currentMonth);

  const availableDates = Array.from({ length: daysInMonth }, (_, i) => {
    const dayNum = i + 1;
    const dayStr = dayNum.toString().padStart(2, '0');
    const val = `${shortMonth} ${dayStr}`;
    
    // Day of week check (0 = Sunday, 1 = Monday, ..., 6 = Saturday)
    const thisDateObj = new Date(year, monthIndex, dayNum);
    const isMonday = thisDateObj.getDay() === 1;

    let isPast = false;
    if (isPastMonth) {
      isPast = true;
    } else if (isCurrentMonth && dayNum < currentDay) {
      isPast = true;
    }

    // Check if this date has been specifically opened by admin (e.g. single Monday holiday)
    const isExplicitlyOpened = openedSpecificDates.includes(val);

    // Check if the date is manually blocked globally by admin (ALL_DAY on this date, or ALL_DAY on ALL dates)
    const isDayBlockedByAdmin = blockedSlots.some(b => 
      matchesBookingDate(b.booking_date, val) && 
      b.time_slot === 'ALL_DAY' &&
      !b.ticket_id
    );
    // Closed on Monday unless all Mondays are enabled OR this specific date is explicitly opened
    const isClosedMonday = isMonday && !isMondayOpen && !isExplicitlyOpened;
    const isBlocked = isClosedMonday || isDayBlockedByAdmin;
    
    return {
      value: val,
      display: `${title.split(' ')[0]} ${dayStr}`,
      isPast,
      isBlocked,
      isClosedMonday,
      isMonday,
      isExplicitlyOpened
    };
  }).filter(d => !d.isPast); // Completely hide past dates from the dropdown options once the day is done

  return (
    <div className="min-h-[calc(100vh-80px)] bg-[#f8f9fa] text-[#0d1b2a] py-12">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        {/* Breadcrumb */}
        <div className="text-sm font-bold text-gray-500 mb-12 flex gap-3 items-center">
          <Link href="/" className="hover:text-[#ff5a1f] transition-colors">Home</Link>
          <span className="text-gray-300">›</span>
          <Link href="/tickets" className="hover:text-[#ff5a1f] transition-colors">All Products</Link>
          <span className="text-gray-300">›</span>
          <span className="text-gray-900">{title}</span>
        </div>

        {/* Counter Cash Walk-In Active Banner */}
        {isCashWalkIn && (
          <div className="mb-8 p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 flex items-center justify-between gap-3 shadow-xs animate-in fade-in">
            <div className="flex items-center gap-3">
              <span className="p-2.5 rounded-xl bg-amber-500 text-white shrink-0 shadow-xs">
                <Banknote className="w-5 h-5" />
              </span>
              <div>
                <span className="font-bold text-sm text-amber-950">Counter Cash Walk-In Active</span>
                <p className="text-xs text-amber-900 mt-0.5">
                  Select your desired passes, date, and slot below. Your order will be set to Pay with Cash at the Counter upon checkout.
                </p>
              </div>
            </div>
            <span className="hidden sm:inline-block px-3 py-1 rounded-full text-xs font-black uppercase tracking-wider bg-amber-200/80 text-amber-900 border border-amber-300">
              Cash Mode
            </span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-16 lg:gap-24">
          {/* Left: Product Image & Notes */}
          <div className="flex flex-col gap-8">
            <div className="w-full aspect-square flex flex-col items-center justify-center relative bg-white rounded-3xl p-8 shadow-sm border border-gray-100">
              <picture>
                <source srcSet="/ticket1.webp" type="image/webp" />
                <img 
                  src="/ticket1.png" 
                  alt="RC Adventure Ticket" 
                  fetchPriority="high"
                  decoding="async"
                  className="w-full h-full object-contain drop-shadow-xl hover:scale-105 transition-transform duration-500" 
                />
              </picture>
            </div>
          </div>

          {/* Right: Booking Form */}
          <div className="space-y-6 pt-2">
            <h1 className="text-4xl font-black font-heading tracking-wide mb-2 text-[#0d1b2a]">{title}</h1>
            <div className="text-2xl font-bold text-[#ff5a1f] mb-10 flex items-center gap-2 flex-wrap">
              <span>₹{totalPrice.toFixed(2)}</span>
              {totalTicketCount > 0 && (
                <span className="text-sm text-gray-500 font-semibold tracking-normal">
                  ({totalTicketCount} {totalTicketCount === 1 ? 'pass' : 'passes'} selected)
                </span>
              )}
            </div>

            {/* Select Date */}
            <div className="space-y-2">
              <label className="block text-sm font-bold text-gray-700">Select Date *</label>
              <div className="relative">
                <select 
                  className="w-full bg-white text-gray-900 font-bold p-3.5 pr-10 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/20 focus:border-[#ff5a1f] appearance-none transition-all shadow-sm disabled:bg-gray-100"
                  value={date}
                  onChange={(e) => {
                    setDate(e.target.value);
                    setTime(""); // Reset time when date changes
                  }}
                >
                  <option value="" disabled>Select</option>
                  {availableDates.map(d => {
                    const isDisabled = d.isPast || d.isBlocked;
                    return (
                      <option 
                        key={d.value} 
                        value={d.value} 
                        disabled={isDisabled} 
                        className={isDisabled ? "text-gray-400 bg-gray-50" : ""}
                      >
                        {d.display} {d.isExplicitlyOpened && d.isMonday ? "(Special Open - Monday)" : d.isClosedMonday ? "(Closed - Every Monday)" : d.isBlocked ? "(Unavailable / Closed)" : ""}
                      </option>
                    );
                  })}
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-4 text-gray-400">
                  <svg className="h-4 w-4 fill-current" viewBox="0 0 20 20"><path d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" /></svg>
                </div>
              </div>
            </div>

            {/* Select Time Slot */}
            <div className="space-y-2">
              <label className="block text-sm font-bold text-gray-700">Select Time Slot *</label>
              <div className="relative">
                <select 
                  className="w-full bg-white text-gray-900 font-bold p-3.5 pr-10 rounded-xl border border-gray-200 focus:outline-none focus:ring-2 focus:ring-[#ff5a1f]/20 focus:border-[#ff5a1f] appearance-none transition-all shadow-sm disabled:bg-gray-100"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  disabled={!date}
                >
                  <option value="" disabled>Select Time Slot</option>
                  {(dbTimeSlots.length > 0 
                    ? [...dbTimeSlots].sort((a, b) => a.start_hour - b.start_hour).map(s => ({ label: s.label, startHour: s.start_hour }))
                    : [
                        { label: "11AM-12PM", startHour: 11 },
                        { label: "12PM-1PM", startHour: 12 },
                        { label: "1PM-2PM", startHour: 13 },
                        { label: "2PM-3PM", startHour: 14 },
                        { label: "3PM-4PM", startHour: 15 },
                        { label: "4PM-5PM", startHour: 16 },
                        { label: "5PM-6PM", startHour: 17 },
                        { label: "6PM-7PM", startHour: 18 },
                        { label: "7PM-8PM", startHour: 19 },
                      ]
                  )
                  .filter(slot => {
                    // If today is selected, hide slots that have already passed
                    const isTodaySelected = isCurrentMonth && date === `${shortMonth} ${currentDay.toString().padStart(2, '0')}`;
                    if (isTodaySelected) {
                      const currentHour = now.getHours();
                      const currentMinute = now.getMinutes();
                      if (currentHour > slot.startHour) return false;
                      if (currentHour === slot.startHour && currentMinute >= 30) return false;
                    }
                    return true;
                  })
                  .map(slot => {
                    // Check if slot is blocked globally by admin
                    const isBlockedSlot = blockedSlots.some(b => 
                      matchesBookingDate(b.booking_date, date) && 
                      (b.time_slot === slot.label || b.time_slot === 'ALL_DAY') &&
                      !b.ticket_id
                    );
                    
                    return (
                      <option 
                        key={slot.label} 
                        value={slot.label} 
                        disabled={isBlockedSlot} 
                        className={isBlockedSlot ? "text-gray-400 bg-gray-50" : ""}
                      >
                        {slot.label} {isBlockedSlot ? "(Unavailable)" : ""}
                      </option>
                    );
                  })}
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-4 text-gray-400">
                  <svg className="h-4 w-4 fill-current" viewBox="0 0 20 20"><path d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z" /></svg>
                </div>
              </div>
            </div>

            {/* Ticket Types (Direct Multi-Select Cards) */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="block text-sm font-bold text-gray-700">Select Passes *</label>
                <button
                  type="button"
                  onClick={() => setIsGuideModalOpen(true)}
                  className="text-xs font-bold text-[#ff5a1f] hover:text-[#e04812] flex items-center gap-1.5 transition-colors group"
                >
                  <Info className="w-3.5 h-3.5" />
                  <span className="underline decoration-[#ff5a1f]/40 group-hover:decoration-[#e04812]">Compare Pass Types</span>
                </button>
              </div>

              <div className="space-y-3">
                {dbTickets.map(ticket => {
                  const qty = ticketQuantities[ticket.id] || 0;
                  const maxCap = getTicketMaxCap(ticket);
                  const blocked = isTicketBlocked(ticket);
                  const hasPerk = ticketHasSimPerk(ticket);
                  const perkDuration = getTicketPerkDuration(ticket);
                  const reqSlots = getTicketRequiredSlots(ticket);
                  const isTwoHours =
                    ticket.name.toUpperCase().replace(/\s+/g, "_").includes("VIP_PARTICIPANT") ||
                    ticket.name.toUpperCase() === "VIP" ||
                    ticket.name.toUpperCase().includes("2_HOUR") ||
                    ticket.name.toUpperCase().includes("2 HOUR");
                  const isSelected = qty > 0;
                  const isDetailsOpen = Boolean(expandedBenefitsByTicket[ticket.id]);
                  const preset = TICKET_BENEFITS[ticket.name.toUpperCase()];
                  const rawBenefits = ticket.benefits
                    ? ticket.benefits.split("\n").map(s => s.trim()).filter(Boolean)
                    : (preset?.benefits || []);
                  const filteredBenefits = rawBenefits.filter(b => !b.toLowerCase().includes("excavator activity is not included"));
                  const isParticipantType = ticket.name.toUpperCase().includes("PARTICIPANT");
                  const simSelections = simSelectionsByTicket[ticket.id] || [];
                  const ticketSimsComplete = !hasPerk || qty === 0 || (
                    simSelections.length === qty * reqSlots &&
                    simSelections.every(s => Boolean(s.simName && s.slotLabel)) &&
                    !Array.from({ length: qty }, (_, pIdx) => {
                      const pSlots = simSelections.slice(pIdx * reqSlots, (pIdx + 1) * reqSlots).map(s => s.slotLabel).filter(Boolean);
                      return new Set(pSlots).size < pSlots.length;
                    }).some(Boolean)
                  );
                  const disabledAdd = !date || !time || blocked || maxCap === 0;

                  return (
                    <div
                      key={ticket.id}
                      className={`rounded-2xl border-2 transition-all bg-white ${
                        isSelected
                          ? "border-[#ff5a1f] shadow-md shadow-[#ff5a1f]/10"
                          : "border-gray-200 hover:border-gray-300 shadow-sm"
                      }`}
                    >
                      <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1 flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-sm sm:text-base font-black text-gray-900 uppercase tracking-tight">
                              {ticket.name.replace(/_/g, " ")}
                            </h3>
                            <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                              hasPerk
                                ? "bg-orange-50 text-[#ff5a1f] border-orange-200"
                                : (preset?.badgeColor || "bg-gray-100 text-gray-700 border-gray-200")
                            }`}>
                              {hasPerk ? `Includes ${perkDuration}-Min Sim` : (preset?.badge || "Standard Pass")}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-base font-black text-[#ff5a1f]">₹{ticket.price}</span>
                            <span className="text-[11px] font-semibold text-gray-500">
                              {isTwoHours ? "per person for 2 hours" : "per person per hour"}
                            </span>
                          </div>
                          {(ticket.description || preset?.tagline) && (
                            <p className="text-xs text-gray-500 leading-snug">
                              {ticket.description || preset?.tagline}
                            </p>
                          )}
                          <div className="flex items-center gap-3 pt-0.5 flex-wrap">
                            {filteredBenefits.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setExpandedBenefitsByTicket(prev => ({ ...prev, [ticket.id]: !prev[ticket.id] }))}
                                className="text-[11px] font-bold text-[#ff5a1f] hover:underline"
                              >
                                {isDetailsOpen ? "Hide details ▲" : "What's included ▼"}
                              </button>
                            )}
                            {date && time && blocked && (
                              <span className="text-[11px] font-bold text-red-500">Unavailable for this slot</span>
                            )}
                            {date && time && !blocked && maxCap === 0 && (
                              <span className="text-[11px] font-bold text-red-500">Sold out for this slot</span>
                            )}
                            {date && time && !blocked && maxCap > 0 && maxCap <= 5 && (
                              <span className="text-[11px] font-bold text-[#ff5a1f]">Only {maxCap} left</span>
                            )}
                          </div>
                        </div>

                        <div className="shrink-0">
                          {qty === 0 ? (
                            <button
                              type="button"
                              disabled={disabledAdd}
                              onClick={() => setTicketQty(ticket, 1)}
                              className={`px-5 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider border-2 transition-all flex items-center gap-1.5 ${
                                disabledAdd
                                  ? "border-gray-200 bg-gray-50 text-gray-300 cursor-not-allowed"
                                  : "border-[#ff5a1f] text-[#ff5a1f] hover:bg-[#ff5a1f] hover:text-white shadow-xs"
                              }`}
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Add
                            </button>
                          ) : (
                            <div className="flex border-2 border-[#ff5a1f] w-28 rounded-xl overflow-hidden bg-white shadow-xs">
                              <button
                                type="button"
                                className="w-9 h-10 flex items-center justify-center font-black text-[#ff5a1f] hover:bg-orange-50 transition-colors"
                                onClick={() => setTicketQty(ticket, qty - 1)}
                              >-</button>
                              <div className="flex-1 h-10 flex items-center justify-center text-sm font-black text-gray-900 border-l border-r border-orange-200">
                                {qty}
                              </div>
                              <button
                                type="button"
                                disabled={qty >= maxCap}
                                className={`w-9 h-10 flex items-center justify-center font-black transition-colors ${
                                  qty >= maxCap
                                    ? "text-gray-300 cursor-not-allowed bg-gray-50"
                                    : "text-[#ff5a1f] hover:bg-orange-50"
                                }`}
                                onClick={() => setTicketQty(ticket, qty + 1)}
                              >+</button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Expandable Benefits */}
                      {isDetailsOpen && (
                        <div className="px-4 pb-4 pt-2 border-t border-gray-100 space-y-1.5 text-xs text-gray-700 animate-in fade-in duration-150">
                          <ul className="space-y-1.5">
                            {filteredBenefits.map((line, idx) => {
                              const showExcl = isParticipantType && idx === 0 && Boolean(exclusionNotice);
                              return (
                                <li key={idx} className="space-y-0.5">
                                  <div className="flex items-start gap-2">
                                    <Check className="w-3.5 h-3.5 text-green-600 shrink-0 mt-0.5" />
                                    <span>{line}</span>
                                  </div>
                                  {showExcl && (
                                    <p className="text-[11px] font-semibold text-[#d00000] ml-5 leading-snug">
                                      {exclusionNotice}
                                    </p>
                                  )}
                                </li>
                              );
                            })}
                            {preset?.restrictions?.map((r, idx) => (
                              <li key={idx} className="flex items-start gap-2 text-amber-700 font-medium bg-amber-50 p-2 rounded-lg border border-amber-200/60 mt-1">
                                <span className="shrink-0 font-bold">⚠️</span>
                                <span>{r}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {/* Inline VIP Simulator Perk Selection for this ticket */}
                      {hasPerk && qty > 0 && (
                        <div className="px-4 pb-4 pt-3 border-t border-orange-100 bg-orange-50/20 space-y-4 rounded-b-2xl">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="w-6 h-6 rounded-full bg-[#ff5a1f]/15 text-[#ff5a1f] flex items-center justify-center font-bold text-xs">★</span>
                              <div>
                                <h4 className="text-xs font-black text-gray-900">
                                  VIP Perk: {ticket.perk_title || `${perkDuration}-Min Havoc Sim Podium Session`}
                                </h4>
                                <p className="text-[11px] text-gray-500">
                                  Mandatory simulator selection for {qty} {qty === 1 ? "participant" : "participants"}.
                                </p>
                              </div>
                            </div>
                            {!ticketSimsComplete ? (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-red-50 text-red-600 border border-red-200 animate-pulse w-fit">
                                ● Selection Pending
                              </span>
                            ) : (
                              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-green-50 text-green-700 border border-green-200 w-fit">
                                ✓ Slots Confirmed
                              </span>
                            )}
                          </div>

                          <div className="space-y-3">
                            {Array.from({ length: qty }, (_, participantIndex) => {
                              const participantNumber = participantIndex + 1;
                              const participantSlots = Array.from({ length: reqSlots }, (__, sIdx) => {
                                const globalIndex = participantIndex * reqSlots + sIdx;
                                return {
                                  globalIndex,
                                  sessionIndex: sIdx,
                                  selection: simSelections[globalIndex] || { simName: "", slotLabel: "" }
                                };
                              });
                              const isParticipantComplete = participantSlots.every(ps => Boolean(ps.selection.simName && ps.selection.slotLabel));
                              const openKey = `${ticket.id}-${participantIndex}`;
                              const isOpen = openParticipantsByTicket[openKey] !== undefined ? Boolean(openParticipantsByTicket[openKey]) : participantIndex === 0;

                              return (
                                <div
                                  key={participantIndex}
                                  className={`rounded-xl border transition-all bg-white ${
                                    isOpen
                                      ? "border-orange-200 p-3.5 space-y-4 shadow-xs"
                                      : isParticipantComplete
                                        ? "border-green-200 p-3"
                                        : "border-gray-200 p-3"
                                  }`}
                                >
                                  <div
                                    onClick={() => toggleParticipantCard(ticket.id, participantIndex)}
                                    className="flex items-center justify-between cursor-pointer select-none"
                                  >
                                    <div className="flex items-center gap-2">
                                      <span className="w-6 h-6 rounded-full bg-[#0d1b2a] text-white flex items-center justify-center text-[11px] font-bold">
                                        {participantNumber}
                                      </span>
                                      <div>
                                        <span className="text-xs font-black text-gray-900">
                                          Participant {participantNumber} {qty > 1 ? `of ${qty}` : ""}
                                        </span>
                                        {!isOpen && (
                                          <p className="text-[10px] text-gray-500 font-medium">
                                            {isParticipantComplete
                                              ? participantSlots.map(ps => `${ps.selection.simName} (${ps.selection.slotLabel})`).join(", ")
                                              : "Tap to select simulator & slot"}
                                          </p>
                                        )}
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      {isParticipantComplete ? (
                                        <span className="text-[10px] font-bold bg-green-50 text-green-700 border border-green-200 px-2 py-0.5 rounded-full">✓ Confirmed</span>
                                      ) : (
                                        <span className="text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-300 px-2 py-0.5 rounded-full">Pending</span>
                                      )}
                                      <svg className={`w-3.5 h-3.5 text-gray-500 transition-transform ${isOpen ? "rotate-180" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M19 9l-7 7-7-7" />
                                      </svg>
                                    </div>
                                  </div>

                                  {isOpen && (
                                    <div className="space-y-4 pt-3 border-t border-gray-100">
                                      {participantSlots.map(({ globalIndex, sessionIndex, selection }) => (
                                        <div key={globalIndex} className="space-y-3">
                                          {reqSlots > 1 && (
                                            <div className="flex items-center justify-between text-[11px] font-bold">
                                              <span className="uppercase tracking-wider text-gray-700">Session {sessionIndex + 1} (30 Mins)</span>
                                              <span className="text-[#ff5a1f]">{selection.simName ? `${selection.simName} • ${selection.slotLabel || "Slot Pending"}` : "Pending"}</span>
                                            </div>
                                          )}

                                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-52 overflow-y-auto pr-1">
                                            {simulators.filter((sim) => {
                                              const rawAllowed = (ticket as any)?.allowed_simulators;
                                              if (!rawAllowed || typeof rawAllowed !== "string" || !rawAllowed.trim()) return true;
                                              try {
                                                const parsed = JSON.parse(rawAllowed);
                                                if (Array.isArray(parsed)) {
                                                  return parsed.map((n: any) => String(n).trim().toLowerCase()).includes(sim.name.trim().toLowerCase());
                                                }
                                              } catch {}
                                              return true;
                                            }).map((sim) => {
                                              const isSimSel = selection.simName === sim.name;
                                              return (
                                                <div
                                                  key={sim.id}
                                                  onClick={() => {
                                                    setSimSelectionsByTicket(prev => {
                                                      const arr = [...(prev[ticket.id] || [])];
                                                      while (arr.length <= globalIndex) arr.push({ simName: "", slotLabel: "" });
                                                      arr[globalIndex] = { ...arr[globalIndex], simName: sim.name };
                                                      return { ...prev, [ticket.id]: arr };
                                                    });
                                                  }}
                                                  className={`cursor-pointer rounded-xl overflow-hidden border-2 transition-all p-1.5 flex flex-col justify-between group ${
                                                    isSimSel
                                                      ? "border-[#ff5a1f] bg-orange-50/40 ring-2 ring-[#ff5a1f]/10"
                                                      : "border-gray-200 bg-white hover:border-gray-300"
                                                  }`}
                                                >
                                                  <div className="w-full aspect-[4/3] rounded-lg overflow-hidden bg-gray-100 relative mb-1.5">
                                                    <img src={sim.image} alt={sim.name} className="w-full h-full object-cover" />
                                                    <span className="absolute top-1 left-1 text-[8px] font-bold uppercase px-1.5 py-0.5 rounded bg-black/60 text-white">{sim.category}</span>
                                                    {isSimSel && (
                                                      <div className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#ff5a1f] text-white flex items-center justify-center font-black text-[10px]">✓</div>
                                                    )}
                                                  </div>
                                                  <h5 className="text-[11px] font-bold text-gray-900 line-clamp-1">{sim.name}</h5>
                                                </div>
                                              );
                                            })}
                                          </div>

                                          {!time ? (
                                            <div className="p-2.5 rounded-lg bg-gray-50 border border-gray-200 text-center text-[11px] text-gray-500 font-medium">
                                              Select your visit time slot above first.
                                            </div>
                                          ) : (
                                            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-1 bg-gray-50/60 rounded-lg border border-gray-200/80">
                                              {availableSimSlots.map((slot) => {
                                                const isSlotSel = selection.slotLabel === slot.label;
                                                const isSlotTakenBySameParticipant = participantSlots.some(
                                                  ps => ps.globalIndex !== globalIndex && ps.selection.slotLabel === slot.label
                                                );
                                                const isTakenByAnother = Object.entries(simSelectionsByTicket).some(([tidStr, arr]) =>
                                                  arr.some((s, idx) =>
                                                    !(Number(tidStr) === ticket.id && idx === globalIndex) &&
                                                    s.simName === selection.simName &&
                                                    selection.simName &&
                                                    s.slotLabel === slot.label
                                                  )
                                                );
                                                const takenForThisSim = takenSimSlots[selection.simName] || [];
                                                const isTakenInDb = takenForThisSim.includes(slot.label);
                                                const isSlotDisabled = isSlotTakenBySameParticipant || isTakenByAnother || isTakenInDb;

                                                return (
                                                  <button
                                                    key={slot.label}
                                                    type="button"
                                                    disabled={isSlotDisabled}
                                                    onClick={() => {
                                                      setSimSelectionsByTicket(prev => {
                                                        const arr = [...(prev[ticket.id] || [])];
                                                        while (arr.length <= globalIndex) arr.push({ simName: "", slotLabel: "" });
                                                        arr[globalIndex] = { ...arr[globalIndex], slotLabel: slot.label };
                                                        return { ...prev, [ticket.id]: arr };
                                                      });
                                                    }}
                                                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-all border ${
                                                      isSlotSel
                                                        ? "bg-[#ff5a1f] text-white border-[#ff5a1f] shadow-xs"
                                                        : isTakenInDb
                                                          ? "bg-red-50 text-red-400 border-red-200 cursor-not-allowed opacity-60 line-through"
                                                          : isSlotTakenBySameParticipant
                                                            ? "bg-amber-50 text-amber-500 border-amber-200 cursor-not-allowed opacity-60 line-through"
                                                            : isTakenByAnother
                                                              ? "bg-gray-100 text-gray-400 border-gray-200 cursor-not-allowed opacity-50 line-through"
                                                              : "bg-white text-gray-700 border-gray-200 hover:border-gray-300"
                                                    }`}
                                                  >
                                                    {slot.label}
                                                  </button>
                                                );
                                              })}
                                            </div>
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
                      )}
                    </div>
                  );
                })}
              </div>

              {!date || !time ? (
                <p className="text-xs text-gray-500 font-medium">
                  Select a date and time slot above to start adding passes.
                </p>
              ) : null}
            </div>

            {/* Dynamic Add-Ons Section (e.g. Excavator Activities) */}
            {Boolean(totalTicketCount > 0 && date && time && availableAddons.length > 0) && (
              <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-br from-amber-50/70 via-orange-50/40 to-white border border-amber-200/90 shadow-sm space-y-3.5 animate-in fade-in slide-in-from-top-2 duration-300">
                <div className="flex items-center justify-between border-b border-amber-100 pb-2.5">
                  <div className="flex items-center gap-2">
                    <span className="w-7 h-7 rounded-lg bg-[#ff5a1f]/15 text-[#ff5a1f] flex items-center justify-center text-base">
                      🚜
                    </span>
                    <div>
                      <h3 className="text-xs sm:text-sm font-black text-gray-900 flex items-center gap-1.5">
                        Interested in Excavator Activities?
                      </h3>
                      <p className="text-[11px] text-gray-500">
                        Add extra activities and machinery experiences to your visit!
                      </p>
                    </div>
                  </div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-[#ff5a1f] bg-orange-100/80 px-2.5 py-1 rounded-full border border-orange-200">
                    Add-on Available
                  </span>
                </div>

                <div className="bg-amber-100/60 border border-amber-200/80 rounded-xl px-3 py-2 text-[11px] text-amber-900 font-medium flex items-center gap-2">
                  <span className="text-xs shrink-0">ℹ️</span>
                  <span><strong>Please note:</strong> This is an add-on activity. An entry pass of any type (Visitor, Participant, VIP Visitor, or VIP Participant) is mandatory for arena entry.</span>
                </div>

                <div className="space-y-3 pt-1">
                  {availableAddons.map((addon) => {
                    const isSelected = !!selectedAddons[addon.id]?.selected;
                    const addonQty = selectedAddons[addon.id]?.quantity || totalTicketCount;

                    return (
                      <div
                        key={addon.id}
                        onClick={() => {
                          setSelectedAddons(prev => ({
                            ...prev,
                            [addon.id]: {
                              selected: !isSelected,
                              quantity: Math.min(prev[addon.id]?.quantity || totalTicketCount, totalTicketCount)
                            }
                          }));
                        }}
                        className={`p-3.5 sm:p-4 rounded-xl border transition-all duration-200 cursor-pointer ${
                          isSelected
                            ? "bg-orange-50/90 border-[#ff5a1f] shadow-md shadow-orange-500/10 ring-1 ring-[#ff5a1f]"
                            : "bg-white border-gray-200 hover:border-orange-300 shadow-sm"
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => {}}
                            className="mt-1 w-4 h-4 rounded border-gray-300 text-[#ff5a1f] focus:ring-[#ff5a1f] cursor-pointer accent-[#ff5a1f]"
                          />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <span className="font-bold text-sm text-gray-900">
                                {addon.name}
                              </span>
                              <span className="text-xs font-black text-[#ff5a1f] bg-orange-100/90 px-2.5 py-0.5 rounded-full">
                                +₹{addon.price} per person
                              </span>
                            </div>

                            {addon.tagline && (
                              <p className="text-xs text-gray-600 font-medium mt-0.5 leading-snug">
                                {addon.tagline}
                              </p>
                            )}
                            {addon.description && (
                              <p className="text-[11px] text-gray-500 mt-1 leading-relaxed">
                                {addon.description}
                              </p>
                            )}
                          </div>
                        </div>

                        {isSelected && (
                          <div
                            className="mt-3 pt-2.5 border-t border-orange-200/70 flex items-center justify-between animate-in fade-in duration-150"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-gray-700">Add-on Quantity:</span>
                              <span className="text-[10px] font-semibold text-gray-400">
                                (Max {totalTicketCount} {totalTicketCount === 1 ? "pass" : "passes"})
                              </span>
                            </div>
                            <div className="flex border border-orange-300 w-28 rounded-lg overflow-hidden bg-white shadow-sm">
                              <button
                                type="button"
                                className="w-8 h-8 flex items-center justify-center font-bold text-gray-600 hover:text-[#ff5a1f] hover:bg-orange-50 transition-colors"
                                onClick={() => {
                                  setSelectedAddons(prev => ({
                                    ...prev,
                                    [addon.id]: {
                                      selected: true,
                                      quantity: Math.max(1, addonQty - 1)
                                    }
                                  }));
                                }}
                              >-</button>
                              <div className="flex-1 h-8 flex items-center justify-center text-xs font-black text-gray-900 border-l border-r border-orange-200">
                                {addonQty}
                              </div>
                              <button
                                type="button"
                                disabled={addonQty >= totalTicketCount}
                                className={`w-8 h-8 flex items-center justify-center font-bold transition-colors ${
                                  addonQty >= totalTicketCount
                                    ? "text-gray-300 cursor-not-allowed bg-gray-50"
                                    : "text-gray-600 hover:text-[#ff5a1f] hover:bg-orange-50"
                                }`}
                                onClick={() => {
                                  if (addonQty < totalTicketCount) {
                                    setSelectedAddons(prev => ({
                                      ...prev,
                                      [addon.id]: {
                                        selected: true,
                                        quantity: Math.min(addonQty + 1, totalTicketCount)
                                      }
                                    }));
                                  }
                                }}
                              >+</button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="pt-4 space-y-3">
              {addedBannerCount !== null && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-3 animate-in fade-in">
                  <span className="text-xs font-bold text-emerald-800">
                    ✓ Added {addedBannerCount} {addedBannerCount === 1 ? "item" : "items"} to your cart!
                  </span>
                  <Link
                    href="/cart"
                    className="text-xs font-black text-emerald-700 hover:text-emerald-900 underline whitespace-nowrap"
                  >
                    View Cart →
                  </Link>
                </div>
              )}

              <button
                onClick={() => {
                  if (!canSubmit) return;
                  let addedTotal = 0;

                  // 1. Add each selected ticket type to cart
                  selectedTicketsList.forEach(({ ticket, quantity: qty }) => {
                    const hasPerk = ticketHasSimPerk(ticket);
                    const reqSlots = getTicketRequiredSlots(ticket);
                    const sels = simSelectionsByTicket[ticket.id] || [];

                    const combinedSimNames = sels.length === 1
                      ? sels[0].simName
                      : sels.map((s, i) => {
                          const pNum = Math.floor(i / reqSlots) + 1;
                          return qty > 1 ? `#${i + 1} (P${pNum}): ${s.simName}` : `#${i + 1}: ${s.simName}`;
                        }).join(" | ");

                    const combinedSimSlots = sels.length === 1
                      ? sels[0].slotLabel
                      : sels.map((s, i) => {
                          const pNum = Math.floor(i / reqSlots) + 1;
                          return qty > 1
                            ? `#${i + 1} (P${pNum} - ${s.simName}): ${s.slotLabel}`
                            : `#${i + 1} (${s.simName}): ${s.slotLabel}`;
                        }).join(" • ");

                    addItem({
                      id: Math.random().toString(36).substring(7),
                      type: ticket.name,
                      date,
                      timeSlot: time,
                      quantity: qty,
                      price: ticket.price,
                      ticketId: ticket.id,
                      simulatorName: hasPerk ? combinedSimNames : undefined,
                      simulatorSlot: hasPerk ? combinedSimSlots : undefined,
                    });
                    addedTotal += qty;
                  });

                  // 2. Add selected add-on(s) capped to total ticket count
                  availableAddons.forEach(addon => {
                    const sel = selectedAddons[addon.id];
                    if (sel?.selected && addon.ticket_id) {
                      const finalAddonQty = Math.min(sel.quantity || totalTicketCount, totalTicketCount);
                      addItem({
                        id: Math.random().toString(36).substring(7),
                        type: addon.name,
                        date,
                        timeSlot: time,
                        quantity: finalAddonQty,
                        price: addon.price,
                        ticketId: addon.ticket_id,
                      });
                      addedTotal += finalAddonQty;
                    }
                  });

                  setTicketQuantities({});
                  setSimSelectionsByTicket({});
                  setSelectedAddons({});
                  setAddedBannerCount(addedTotal);
                }}
                disabled={!canSubmit}
                className={`w-full font-bold py-4 rounded-xl transition-all shadow-md text-sm tracking-wider uppercase ${
                  !canSubmit
                    ? "bg-gray-200 text-gray-400 cursor-not-allowed shadow-none"
                    : "bg-[#ff5a1f] hover:bg-[#e04812] text-white shadow-lg shadow-[#ff5a1f]/20 hover:-translate-y-0.5"
                }`}
              >
                {totalTicketCount === 0
                  ? "Select Passes to Add"
                  : !allSimsSelected
                    ? "Select All Participant Slots"
                    : `Add ${totalTicketCount} ${totalTicketCount === 1 ? "Pass" : "Passes"} to Cart • ₹${totalPrice.toFixed(2)}`
                }
              </button>
            </div>

          </div>
        </div>

        {/* Important Guidelines Section (Dynamic & Editable by Admin) */}
        <TicketGuidelinesSection className="mt-8 bg-white rounded-3xl p-6 md:p-8 shadow-sm border border-gray-100" />
      </div>

      {/* Pass Types Comparison Modal */}
      {isGuideModalOpen && (
        <div 
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-in fade-in duration-200"
          onClick={() => setIsGuideModalOpen(false)}
        >
          <div 
            className="bg-white rounded-3xl max-w-4xl w-full p-6 sm:p-8 shadow-2xl border border-gray-100 max-h-[90vh] overflow-y-auto relative animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between border-b border-gray-100 pb-4 mb-6">
              <div>
                <span className="text-xs font-black uppercase tracking-widest text-[#ff5a1f] block mb-1">
                  Pass Comparison Guide
                </span>
                <h3 className="text-2xl sm:text-3xl font-heading font-black text-[#0d1b2a] tracking-tight">
                  Which Pass Should You Choose?
                </h3>
                <p className="text-xs sm:text-sm text-gray-500 mt-1">
                  Compare entry privileges, activity access, and VIP perks across all 4 pass categories.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsGuideModalOpen(false)}
                className="w-10 h-10 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-600 flex items-center justify-center shrink-0 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Pass Cards Grid (Dynamic from database passes + fallback to benefits) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6 mb-6">
              {dbTickets.map((t) => {
                const key = t.name.toUpperCase();
                const defaultInfo = TICKET_BENEFITS[key];
                const isCurrent = (ticketQuantities[t.id] || 0) > 0;
                const hasPerk = t.has_simulator_perk === 1;

                // Title & Tagline
                const title = defaultInfo?.title || t.name.replace(/_/g, " ");
                const tagline = t.description || defaultInfo?.tagline || `1-hour entry access with reserved arena capacity.`;
                const priceStr = `₹${t.price.toLocaleString("en-IN")} + GST`;

                // Badge
                const badge = hasPerk 
                  ? (t.perk_title || "VIP Sim Perk") 
                  : (defaultInfo?.badge || "Active Pass");
                const badgeColor = hasPerk 
                  ? "bg-orange-50 text-[#ff5a1f] border-orange-200" 
                  : (defaultInfo?.badgeColor || "bg-blue-50 text-blue-700 border-blue-200");

                // Benefits list
                let benefitsList: string[] = [];
                if (t.benefits && t.benefits.trim()) {
                  benefitsList = t.benefits.split("\n").map(s => s.trim()).filter(Boolean);
                } else if (defaultInfo?.benefits) {
                  benefitsList = defaultInfo.benefits;
                } else {
                  benefitsList = [
                    `1 Hour arena entry access`,
                    hasPerk ? `Includes ${t.perk_duration_mins || 30}-min simulator session at Havoc Sim Podium` : `Slot capacity: ${t.capacity} players`
                  ];
                }

                const restrictionsList = defaultInfo?.restrictions || [];

                return (
                  <div
                    key={t.id}
                    className={`rounded-2xl p-5 border-2 transition-all flex flex-col justify-between ${
                      isCurrent
                        ? "border-[#ff5a1f] bg-orange-50/20 shadow-md ring-2 ring-[#ff5a1f]/10"
                        : "border-gray-200 bg-white hover:border-gray-300"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <span className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${badgeColor}`}>
                          {badge}
                        </span>
                        <div className="text-right">
                          <span className="text-base font-black text-[#ff5a1f]">
                            {priceStr}
                          </span>
                          <span className="block text-[10px] sm:text-[11px] font-semibold text-gray-500 mt-0.5">
                            for 1 hour for one person
                          </span>
                        </div>
                      </div>

                      <h4 className="text-lg font-black font-heading text-[#0d1b2a] mb-1">
                        {title}
                      </h4>
                      <p className="text-xs text-gray-600 mb-4 leading-relaxed">
                        {tagline}
                      </p>

                      <div className="space-y-2 border-t border-gray-100 pt-3">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400 block">
                          Access &amp; Benefits:
                        </span>
                        <ul className="space-y-1.5 text-xs text-gray-700">
                          {(() => {
                            const isParticipantType = t.name.toUpperCase().includes("PARTICIPANT");
                            const filteredBenefits = benefitsList.filter(b => !b.toLowerCase().includes("excavator activity is not included"));
                            const rcAccessIndex = isParticipantType
                              ? filteredBenefits.findIndex(b => {
                                  const lower = b.toLowerCase();
                                  return lower.includes("15 rc") || lower.includes("rc activit") || lower.includes("full access");
                                })
                              : -1;
                            const targetNoticeIndex = rcAccessIndex !== -1 ? rcAccessIndex : (isParticipantType ? 0 : -1);

                            return filteredBenefits.map((b, idx) => {
                              const showExclusion = isParticipantType && idx === targetNoticeIndex && Boolean(exclusionNotice);
                              return (
                                <li key={idx} className="space-y-0.5">
                                  <div className="flex items-start gap-2">
                                    <Check className="w-3.5 h-3.5 text-green-600 shrink-0 mt-0.5" />
                                    <span className="leading-snug">{b}</span>
                                  </div>
                                  {showExclusion && (
                                    <p className="text-[11px] font-semibold text-[#d00000] ml-5 leading-snug">
                                      {exclusionNotice}
                                    </p>
                                  )}
                                </li>
                              );
                            });
                          })()}
                          {restrictionsList.map((r, idx) => (
                            <li key={idx} className="flex items-start gap-2 text-red-600 font-semibold bg-red-50 p-2 rounded-lg border border-red-200/50 mt-1">
                              <span className="shrink-0">🚫</span>
                              <span>{r}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div className="pt-5 mt-4 border-t border-gray-100">
                      <button
                        type="button"
                        onClick={() => {
                          if ((ticketQuantities[t.id] || 0) === 0) {
                            setTicketQty(t, 1);
                          }
                          setIsGuideModalOpen(false);
                        }}
                        className={`w-full py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider transition-all flex items-center justify-center gap-1.5 ${
                          isCurrent
                            ? "bg-green-600 text-white shadow-sm"
                            : "bg-[#0d1b2a] hover:bg-[#ff5a1f] text-white"
                        }`}
                      >
                        {isCurrent ? `✓ Added (${ticketQuantities[t.id]})` : `Add ${title}`}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Note & Close Footer */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-gray-100 text-xs text-gray-500">
              <p>All passes are valid for 1 hour duration. Entry only with pre-booked slot.</p>
              <button
                type="button"
                onClick={() => setIsGuideModalOpen(false)}
                className="w-full sm:w-auto px-6 py-2 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold transition-colors"
              >
                Close Guide
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
