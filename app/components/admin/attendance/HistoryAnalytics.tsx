"use client";

import React, { useEffect, useState, useRef } from "react";
import { TrendingUp, ChevronDown, Lock, Edit2, Trash2 } from "lucide-react";
import Swal from "sweetalert2";
import RetroLogModal from "./RetroLogModal";
import { downloadAttendanceReport } from "./attendanceReportPdf";
import { formatMinutes, type AttendanceReport } from "@/lib/attendance-report";

function karachiMonthLabel(offsetMonths: number): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "numeric",
  }).formatToParts(new Date());
  let year = Number(parts.find((part) => part.type === "year")?.value);
  let month = Number(parts.find((part) => part.type === "month")?.value) + offsetMonths;
  while (month < 1) {
    month += 12;
    year -= 1;
  }
  while (month > 12) {
    month -= 12;
    year += 1;
  }
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

interface Employee {
  id: string;
  userId: string;
  name: string;
  department: string;
  designation: string;
  joinDate?: string | Date | null;
}

interface AttendanceLog {
  _id: string;
  date: string;
  checkIn: string | null;
  checkOut: string | null;
  status: "On Time" | "Late" | "Absent";
  workingHours?: number | string;
  formattedDuration?: string;
}

interface HistoryStats {
  totalDays: number;
  onTimeDays: number;
  lateDays: number;
  absentDays: number;
  totalHours: number;
  attendanceRate: number;
}

interface HistoryProps {
  employees: Employee[];
  selectedEmployeeId: string;
  onEmployeeChange: (id: string) => void;
  period: "this-month" | "last-month" | "all" | "custom";
  onPeriodChange: (p: "this-month" | "last-month" | "all" | "custom") => void;
  shiftStart?: string;
  shiftEnd?: string;
  canDelete?: boolean;
  showHourNotes?: boolean;
}

/** Converts "HH:MM" 24-hour time string to 12-hour AM/PM format */
function formatTo12Hour(timeStr: string): string {
  if (!timeStr) return "";
  const [h, m] = timeStr.split(":").map(Number);
  if (isNaN(h) || isNaN(m)) return timeStr;
  const period = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 || 12;
  return `${String(hour12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
}

function karachiToday(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function formatDisplayDate(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function toKarachiDate(value?: string | Date | null): string {
  if (!value) return "";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function formatToLocalTimeInput(dateString: string | null | undefined, defaultTime: string): string {
  if (!dateString) return defaultTime;
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return defaultTime;
  
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Karachi",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
  const parts = formatter.formatToParts(date);
  const hh = parts.find(p => p.type === "hour")?.value || "00";
  const mm = parts.find(p => p.type === "minute")?.value || "00";
  return `${hh}:${mm}`;
}

export default function HistoryAnalytics({
  employees,
  selectedEmployeeId,
  onEmployeeChange,
  period,
  onPeriodChange,
  shiftStart = "12:00",
  shiftEnd = "20:00",
  canDelete = false,
  showHourNotes = false,
}: HistoryProps) {
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [report, setReport] = useState<AttendanceReport | null>(null);
  const [employeeProfile, setEmployeeProfile] = useState({ name: "", designation: "", department: "", joinDate: "" });
  const [isLocked, setIsLocked] = useState<boolean>(false);
  const [stats, setStats] = useState<HistoryStats>({
    totalDays: 0,
    onTimeDays: 0,
    lateDays: 0,
    absentDays: 0,
    totalHours: 0,
    attendanceRate: 0,
  });
  const [isLoading, setIsLoading] = useState(false);
  const [hasLastMonth, setHasLastMonth] = useState(false);
  const [refreshCounter, setRefreshCounter] = useState(0);
  const loadedKey = useRef("");
  const [rangeFrom, setRangeFrom] = useState("");
  const [rangeTo, setRangeTo] = useState("");
  const [deletingKey, setDeletingKey] = useState<string | null>(null);

  // Modular Retro Modal Controls
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  const [dialogForm, setDialogForm] = useState({
    date: "",
    checkIn: "09:00",
    checkOut: "17:00",
    status: "On Time" as "On Time" | "Late" | "Absent" | "Work from home",
    allowWorkFromHome: false,
  });

  const [isEmpOpen, setIsEmpOpen] = useState(false);
  const empRef = useRef<HTMLDivElement>(null);

  const selectedEmp = employees.find((e) => e.userId === selectedEmployeeId);
  const today = karachiToday();
  const joinDate = toKarachiDate(selectedEmp?.joinDate) || employeeProfile.joinDate;

  useEffect(() => {
    if (period !== "custom" || !joinDate) return;
    if (rangeFrom && rangeFrom < joinDate) setRangeFrom(joinDate);
  }, [joinDate, period, rangeFrom]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (empRef.current && !empRef.current.contains(event.target as Node)) {
        setIsEmpOpen(false);
      }
    }
    if (isEmpOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isEmpOpen]);

  useEffect(() => {
    if (!selectedEmployeeId) return;
    let isMounted = true;

    async function fetchHistory() {
      // Defer state update to a microtask, ensuring no synchronous state updates inside useEffect trigger cascading renders
      await Promise.resolve();
      if (!isMounted) return;

      const requestKey = `${selectedEmployeeId}:${period}:${rangeFrom}:${rangeTo}`;
      if (loadedKey.current !== requestKey) setIsLoading(true);
      try {
        const params = new URLSearchParams({ userId: selectedEmployeeId, period });
        if (period === "custom") {
          if (!rangeFrom || !rangeTo) return;
          params.set("from", rangeFrom);
          params.set("to", rangeTo);
        }
        const res = await fetch(`/api/admin/employee-attendance?${params.toString()}`);
        if (res.ok && isMounted) {
          const data = await res.json();
          setLogs(data.logs || []);
          setHasLastMonth(Boolean(data.hasLastMonth));
          setReport(data.report || null);
          setEmployeeProfile({
            name: data.employee?.name || "",
            designation: data.employee?.designation || "",
            department: data.employee?.department || "",
            joinDate: data.employee?.joinDate || "",
          });
          setStats(data.stats || {});
          setIsLocked(!!data.isLocked);
          loadedKey.current = requestKey;
        }
      } catch (err) {
        console.error("Failed loading history statistics:", err);
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    fetchHistory();

    return () => {
      isMounted = false;
    };
  }, [selectedEmployeeId, period, refreshCounter, rangeFrom, rangeTo]);

  useEffect(() => {
    if (!hasLastMonth && period === "last-month") onPeriodChange("this-month");
  }, [hasLastMonth, period, onPeriodChange]);

  const handleOpenEditModal = (date: string, log?: AttendanceLog, workFromHome = false) => {
    const hasCheckIn = Boolean(log?.checkIn);
    setEditingLogId(log?._id || date);
    setDialogForm({
      date,
      checkIn: formatToLocalTimeInput(log?.checkIn, shiftStart),
      checkOut: formatToLocalTimeInput(log?.checkOut, shiftEnd),
      status: workFromHome && !hasCheckIn ? "Work from home" : log?.status === "Late" ? "Late" : "On Time",
      allowWorkFromHome: !hasCheckIn,
    });
    setIsModalOpen(true);
  };

  const handleSaveRetroLog = async (payload: {
    userId: string;
    date: string;
    checkIn: string | null;
    checkOut: string | null;
    status: "On Time" | "Late" | "Absent" | "Work from home";
    clearWorkFromHome?: boolean;
  }) => {
    if (payload.status === "Work from home" || payload.clearWorkFromHome) {
      const homeRes = await fetch("/api/admin/employee-attendance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: payload.userId,
          date: payload.date,
          workFromHome: payload.status === "Work from home",
        }),
      });
      if (!homeRes.ok) {
        const errorMsg = await homeRes.json().catch(() => ({}));
        throw new Error(errorMsg?.error || "Work from home could not be saved.");
      }
      if (payload.status === "Work from home") {
        setRefreshCounter((prev) => prev + 1);
        return;
      }
    }
    const res = await fetch("/api/admin/employee-attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const errorMsg = await res.json();
      throw new Error(errorMsg?.error || "Execution failed.");
    }
    setRefreshCounter((prev) => prev + 1);
  };

  const adjustAbsence = async (date: string, cover: boolean) => {
    const result = await Swal.fire({
      title: cover ? "Use monthly leave?" : "Remove leave adjustment?",
      html: cover
        ? `<b>${date}</b> will use 8 hours of unused monthly leave. It will not stay as a deduction.`
        : `<b>${date}</b> will count as absent again.`,
      icon: "question",
      showCancelButton: true,
      confirmButtonText: cover ? "Use leave" : "Remove",
      cancelButtonText: "Cancel",
      reverseButtons: true,
      buttonsStyling: false,
      customClass: {
        popup: "bg-white border border-line-subtle rounded-2xl shadow-xl p-6 font-sans text-center",
        title: "text-base font-bold text-content-main",
        htmlContainer: "text-xs text-content-secondary mt-2 leading-relaxed",
        actions: "flex gap-2 justify-center mt-5 w-full",
        confirmButton:
          "px-4 py-2.5 bg-brand-accent hover:bg-brand-hover text-white text-xs font-bold rounded-xl transition shadow-sm cursor-pointer",
        cancelButton:
          "px-4 py-2.5 bg-surface-main hover:bg-line-subtle text-content-secondary text-xs font-semibold rounded-xl transition cursor-pointer",
      },
    });
    if (!result.isConfirmed) return;
    const res = await fetch("/api/admin/employee-attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: selectedEmployeeId, date, coverAbsence: cover }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      await Swal.fire({
        icon: "error",
        title: "Could not adjust this day",
        text: payload?.error || "The monthly leave could not be applied.",
      });
      return;
    }
    setRefreshCounter((prev) => prev + 1);
  };

  const deleteAttendance = async (
    body: { userId: string; date: string },
    confirm: { title: string; html: string },
    key: string
  ) => {
    const result = await Swal.fire({
      title: confirm.title,
      html: confirm.html,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Yes, delete",
      cancelButtonText: "Cancel",
      reverseButtons: true,
      buttonsStyling: false,
      customClass: {
        popup: "bg-white border border-line-subtle rounded-2xl shadow-xl p-6 font-sans text-center",
        title: "text-base font-bold text-content-main",
        htmlContainer: "text-xs text-content-secondary mt-2 leading-relaxed",
        actions: "flex gap-2 justify-center mt-5 w-full",
        confirmButton:
          "px-4 py-2.5 bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold rounded-xl transition shadow-sm cursor-pointer",
        cancelButton:
          "px-4 py-2.5 bg-surface-main hover:bg-line-subtle text-content-secondary text-xs font-semibold rounded-xl transition cursor-pointer",
      },
    });
    if (!result.isConfirmed) return;

    setDeletingKey(key);
    try {
      const res = await fetch("/api/admin/employee-attendance", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string;
        deleted?: number;
        skippedLocked?: number;
      };
      if (!res.ok) throw new Error(payload.error || "Could not delete attendance.");
      setRefreshCounter((prev) => prev + 1);
      const kept = payload.skippedLocked
        ? ` ${payload.skippedLocked} locked record${payload.skippedLocked === 1 ? "" : "s"} kept.`
        : "";
      Swal.fire({
        toast: true,
        position: "top-end",
        icon: "success",
        title: `Deleted ${payload.deleted || 0} record${payload.deleted === 1 ? "" : "s"}.${kept}`,
        showConfirmButton: false,
        timer: 3000,
        timerProgressBar: true,
      });
    } catch (err) {
      Swal.fire({
        icon: "error",
        title: "Delete failed",
        text: err instanceof Error ? err.message : "Could not delete attendance.",
      });
    } finally {
      setDeletingKey(null);
    }
  };

  const employeeName = employeeProfile.name || selectedEmp?.name || "this employee";

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      {/* Configuration Controls & Aggregate Cards */}
      <div className="xl:col-span-4 space-y-6">
        <div className="bg-white border border-line-subtle rounded-2xl p-5 shadow-3xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-brand-accent" />
              <span className="text-[10px] font-extrabold uppercase tracking-widest text-content-main">
                Historical Lookup Parameters
              </span>
            </div>
          </div>

          {/* Select Target employee */}
          <div className="space-y-1.5 relative" ref={empRef}>
            <label className="text-[10px] font-extrabold uppercase tracking-widest text-content-muted">
              Select Employee
            </label>
            
            <button
              type="button"
              onClick={() => setIsEmpOpen(!isEmpOpen)}
              className="w-full px-3.5 py-2.5 bg-surface-card border border-line-subtle rounded-xl text-xs text-content-main transition-all duration-200 shadow-sm outline-none hover:border-brand-accent/50 focus:ring-2 focus:ring-brand-accent/20 focus:border-brand-accent flex items-center justify-between text-left cursor-pointer relative font-semibold"
            >
              <span>
                {selectedEmp
                  ? `${selectedEmp.name}${selectedEmp.designation ? ` (${selectedEmp.designation})` : ""}`
                  : "Select an Employee..."}
              </span>
              <ChevronDown 
                className={`w-3.5 h-3.5 text-content-muted transition-transform duration-200 ${
                  isEmpOpen ? "rotate-180" : ""
                }`} 
              />
            </button>

            {isEmpOpen && (
              <div className="dropdown-panel absolute left-0 right-0 mt-1.5 max-h-56 overflow-y-auto animate-in fade-in slide-in-from-top-1 duration-150 z-50">
                {employees.map((e) => (
                  <button
                    key={e.userId}
                    type="button"
                    onClick={() => {
                      onEmployeeChange(e.userId);
                      setIsEmpOpen(false);
                    }}
                    className={`dropdown-option w-full text-left text-xs cursor-pointer ${
                      selectedEmployeeId === e.userId ? "dropdown-option-active" : ""
                    }`}
                  >
                    {e.name}{e.designation ? ` (${e.designation})` : ""}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Select period ranges */}
          <div className="space-y-1.5">
            <label className="text-[10px] font-extrabold uppercase tracking-widest text-content-muted">Time Period</label>
            <div className="flex flex-col gap-2">
              {hasLastMonth && (
                <button
                  onClick={() => onPeriodChange("last-month")}
                  className={`w-full py-2.5 text-xs font-bold rounded-xl border transition cursor-pointer ${
                    period === "last-month"
                      ? "bg-brand-subtle text-brand-accent border-brand-accent"
                      : "bg-white text-content-secondary border-line-subtle hover:bg-slate-50"
                  }`}
                >
                  Last Month ({karachiMonthLabel(-1)})
                </button>
              )}
              <button
                onClick={() => onPeriodChange("this-month")}
                className={`w-full py-2.5 text-xs font-bold rounded-xl border transition cursor-pointer ${
                  period === "this-month"
                    ? "bg-brand-subtle text-brand-accent border-brand-accent"
                    : "bg-white text-content-secondary border-line-subtle hover:bg-slate-50"
                }`}
              >
                This Month ({karachiMonthLabel(0)})
              </button>
              <button
                onClick={() => onPeriodChange("all")}
                className={`w-full py-2.5 text-xs font-bold rounded-xl border transition cursor-pointer ${
                  period === "all"
                    ? "bg-brand-subtle text-brand-accent border-brand-accent"
                    : "bg-white text-content-secondary border-line-subtle hover:bg-slate-50"
                }`}
              >
                All Partitioned Records
              </button>
              <button
                type="button"
                onClick={() => {
                  const start = joinDate || today;
                  setRangeFrom(start);
                  setRangeTo(today);
                  onPeriodChange("custom");
                }}
                className={`w-full py-2.5 text-xs font-bold rounded-xl border transition cursor-pointer ${
                  period === "custom"
                    ? "bg-brand-subtle text-brand-accent border-brand-accent"
                    : "bg-white text-content-secondary border-line-subtle hover:bg-slate-50"
                }`}
              >
                Custom range
              </button>
              {period === "custom" && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <label className="space-y-1">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-content-muted">From</span>
                    <input
                      type="date"
                      value={rangeFrom}
                      min={joinDate || undefined}
                      max={rangeTo || today}
                      onChange={(event) => {
                        const next = event.target.value;
                        if (!next) return;
                        if (joinDate && next < joinDate) return;
                        setRangeFrom(next);
                        if (rangeTo && next > rangeTo) setRangeTo(next);
                      }}
                      className="w-full rounded-xl border border-line-subtle bg-white px-2 py-2 text-xs font-semibold text-content-main"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-content-muted">To</span>
                    <input
                      type="date"
                      value={rangeTo}
                      min={rangeFrom || joinDate || undefined}
                      max={today}
                      onChange={(event) => {
                        const next = event.target.value;
                        if (!next || next > today) return;
                        if (rangeFrom && next < rangeFrom) return;
                        setRangeTo(next);
                      }}
                      className="w-full rounded-xl border border-line-subtle bg-white px-2 py-2 text-xs font-semibold text-content-main"
                    />
                  </label>
                  <p className="col-span-2 text-[10px] leading-relaxed text-content-secondary">
                    {joinDate
                      ? `From starts on the joining date, ${joinDate}. Earlier dates stay closed.`
                      : "From can start on any past working day."}
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Profile details block */}
          {selectedEmp && (
            <div className="p-4 bg-slate-50 border border-slate-100 rounded-xl text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] text-content-muted font-bold uppercase tracking-wider block">Staff Profile</span>
                {isLocked && (
                  <span className="flex items-center gap-1 text-rose-600 font-bold text-[10px] uppercase">
                    <Lock className="w-3 h-3" /> Locked
                  </span>
                )}
              </div>
              <div className="font-extrabold text-content-main">{selectedEmp.name}</div>
              <div className="text-[10px] text-content-secondary">Designation: {selectedEmp.designation}</div>
              <div className="text-[10px] text-content-secondary">Department: {selectedEmp.department}</div>
              {joinDate ? <div className="text-[10px] text-content-secondary">Joined: {joinDate}</div> : null}
            </div>
          )}
        </div>

        {/* Aggregate Stats Dashboard */}
        <div className="bg-white border border-line-subtle rounded-2xl p-5 shadow-3xs space-y-4">
          <div className="text-[10px] font-extrabold uppercase tracking-widest text-content-muted">
            Aggregated Analytics
          </div>

          {isLoading ? (
            <div className="py-6 text-center text-xs text-content-secondary animate-pulse">Recalculating stats...</div>
          ) : (
            <>
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-full border-4 border-brand-accent flex items-center justify-center font-black text-lg text-brand-accent bg-brand-subtle">
                  {stats.attendanceRate || 0}%
                </div>
                <div>
                  <div className="text-xs font-black text-content-main">Attendance Rate</div>
                  <p className="text-[10px] text-content-secondary mt-0.5 leading-relaxed">
                    Based on {stats.totalDays || 0} tracked schedule timesheet dates.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-4 text-center">
                <div className="bg-slate-50 p-2 border border-slate-100 rounded-xl">
                  <div className="text-[9px] font-extrabold text-emerald-800 uppercase">Attended</div>
                  <div className="text-base font-black text-emerald-600 mt-0.5">{report?.summary.attendedHours ?? stats.totalHours ?? 0} hrs</div>
                </div>
                <div className="bg-slate-50 p-2 border border-slate-100 rounded-xl">
                  <div className="text-[9px] font-extrabold text-sky-800 uppercase">Holiday</div>
                  <div className="text-base font-black text-sky-600 mt-0.5">{report?.summary.holidayHours ?? 0} hrs</div>
                </div>
                <div className="bg-slate-50 p-2 border border-slate-100 rounded-xl">
                  <div className="text-[9px] font-extrabold text-violet-800 uppercase">Leave</div>
                  <div className="text-base font-black text-violet-600 mt-0.5">{report?.summary.leaveHours ?? 0} hrs</div>
                </div>
                <div className="bg-slate-50 p-2 border border-slate-100 rounded-xl">
                  <div className="text-[9px] font-extrabold text-indigo-800 uppercase">Extra</div>
                  <div className="text-base font-black text-indigo-600 mt-0.5">{report?.summary.extraHours ?? 0} hrs</div>
                </div>
                <div className="bg-slate-50 p-2 border border-slate-100 rounded-xl">
                  <div className="text-[9px] font-extrabold text-rose-800 uppercase">Short</div>
                  <div className="text-base font-black text-rose-600 mt-0.5">{formatMinutes(Math.round((report?.summary.shortHours ?? 0) * 60))}</div>
                </div>
                <div className="bg-slate-50 p-2 border border-slate-100 rounded-xl">
                  <div className="text-[9px] font-extrabold text-indigo-800 uppercase">Total payable</div>
                  <div className="text-base font-black text-indigo-600 mt-0.5">{report?.summary.totalHours ?? stats.totalHours ?? 0} hrs</div>
                </div>
              </div>
              <p className="text-[10px] text-content-secondary leading-relaxed">
                {showHourNotes
                  ? report?.summary.coverNote || "A day over 8 hours keeps the extra. Those hours fill short days first, then the 20-hour monthly leave is used."
                  : "Monday to Saturday. A full day is 8 hours."}
              </p>
            </>
          )}
        </div>
      </div>

      {/* RIGHT COLUMN: DETAIL WORKLOG LIST */}
      <div className="xl:col-span-8">
        <div className="bg-white border border-line-subtle rounded-2xl shadow-xs overflow-hidden">
          <div className="px-6 py-4 border-b border-line-subtle bg-slate-50/60 flex items-center justify-between gap-3">
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-content-muted">
              Historical Worklogs Ledger
            </span>
            <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!report || report.days.length === 0}
              onClick={() => {
                if (!report) return;
                void downloadAttendanceReport({
                  employeeName: employeeProfile.name || selectedEmp?.name || "Employee",
                  designation: employeeProfile.designation || selectedEmp?.designation || "",
                  department: employeeProfile.department || selectedEmp?.department || "",
                  periodLabel:
                    period === "custom"
                      ? `${formatDisplayDate(report.from)} to ${formatDisplayDate(report.to)}`
                      : period === "last-month"
                        ? `Last Month (${karachiMonthLabel(-1)})`
                        : period === "all"
                          ? "This Year"
                          : `This Month (${karachiMonthLabel(0)})`,
                  report,
                });
              }}
              className="rounded-lg bg-brand-accent px-3 py-1.5 text-[10px] font-bold text-white disabled:opacity-50"
            >
              Download PDF
            </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/20 border-b border-line-subtle text-[10px] font-extrabold uppercase tracking-widest text-content-muted">
                  <th className="px-6 py-4">Punch Date</th>
                  <th className="px-6 py-4">Check-In</th>
                  <th className="px-6 py-4">Check-Out</th>
                  <th className="px-6 py-4">Worked</th>
                  <th className="px-6 py-4">Extra</th>
                  <th className="px-6 py-4">Short</th>
                  <th className="px-6 py-4">Paid</th>
                  <th className="px-6 py-4 text-center">Status</th>
                  <th className="px-6 py-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {isLoading ? (
                  <tr>
                    <td colSpan={9} className="px-6 py-12 text-center text-content-secondary animate-pulse">
                      Retrieving partitioned logs database...
                    </td>
                  </tr>
                ) : (report?.days.length || 0) === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-6 py-12 text-center text-content-secondary">
                      No matching historical logs found for the selected date range.
                    </td>
                  </tr>
                ) : (
                  report?.days.map((row) => {
                    const log = logs.find((item) => item.date === row.date);
                    let badgeStyle = "bg-slate-50 text-slate-700 border-slate-200";
                    if (row.arrival === "On Time") badgeStyle = "bg-emerald-50 text-emerald-700 border-emerald-100";
                    if (row.arrival === "Late") badgeStyle = "bg-amber-50 text-amber-700 border-amber-100";
                    if (row.arrival === "Absent" || row.arrival === "Unpaid leave") badgeStyle = "bg-rose-50 text-rose-700 border-rose-100";
                    if (row.arrival === "Holiday" || row.arrival === "Paid leave") badgeStyle = "bg-sky-50 text-sky-700 border-sky-100";
                    if (row.arrival === "Work from home") badgeStyle = "bg-emerald-50 text-emerald-700 border-emerald-100";

                    const adjusted =
                      row.leaveAdjusted || row.detail.startsWith("Adjusted with monthly leave");
                    return (
                      <tr key={row.date} className="hover:bg-slate-50/50 transition">
                        <td className="px-6 py-4 font-black text-content-main">{row.date}</td>
                        <td className="px-6 py-4 font-mono font-semibold">{row.checkIn}</td>
                        <td className="px-6 py-4 font-mono font-semibold">{row.checkOut}</td>
                        <td className="px-6 py-4 font-mono font-bold text-slate-500">{row.worked}</td>
                        <td className="px-6 py-4 font-mono font-bold text-indigo-700">{row.extra}</td>
                        <td className="px-6 py-4 font-mono font-extrabold text-rose-600">{row.short}</td>
                        <td className="px-6 py-4 font-mono font-bold text-sky-700">{row.paid}</td>
                        <td className="px-6 py-4 text-center">
                          <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-[10px] font-bold tracking-wide uppercase border ${badgeStyle}`}>
                            {row.arrival}
                          </span>
                          {showHourNotes ? (
                            <div className="mt-1 text-[10px] text-content-secondary">{row.detail}</div>
                          ) : null}
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            {!isLocked && adjusted ? (
                              <button
                                type="button"
                                onClick={() => void adjustAbsence(row.date, false)}
                                className="px-2 py-1 text-[10px] font-bold rounded-lg border cursor-pointer border-violet-200 bg-violet-50 text-violet-700"
                              >
                                Undo leave
                              </button>
                            ) : null}
                            {!isLocked && row.arrival === "Absent" && (row.fullDaysRemaining ?? 0) > 0 ? (
                              <button
                                type="button"
                                onClick={() => void adjustAbsence(row.date, true)}
                                className="px-2 py-1 text-[10px] font-bold rounded-lg border cursor-pointer border-line-subtle bg-white text-content-main"
                              >
                                Use leave
                              </button>
                            ) : null}
                            {!isLocked && row.arrival !== "Holiday" && row.arrival !== "Paid leave" ? (
                              <button
                                type="button"
                                onClick={() => handleOpenEditModal(row.date, log, Boolean(row.workFromHome))}
                                className="p-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg cursor-pointer inline-flex items-center justify-center"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            ) : null}
                            {canDelete ? (
                              <button
                                type="button"
                                disabled={deletingKey !== null}
                                onClick={() =>
                                  void deleteAttendance(
                                    { userId: selectedEmployeeId, date: row.date },
                                    {
                                      title: "Delete this day?",
                                      html: `<b>${row.date}</b> will be removed from <b>${employeeName}</b>'s attendance history and will not count as short hours. This cannot be undone.`,
                                    },
                                    row.date
                                  )
                                }
                                className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-lg cursor-pointer inline-flex items-center justify-center disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Modularized Retro Modal Integration */}
      <RetroLogModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        userId={selectedEmployeeId}
        isLocked={isLocked}
        editingLogId={editingLogId}
        initialData={dialogForm}
        onSave={handleSaveRetroLog}
      />
    </div>
  );
}