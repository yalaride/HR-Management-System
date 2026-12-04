"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { AlertCircle, CheckCircle2, ChevronDown, Plus } from "lucide-react";
import LeaveHistoryTable, { LeaveRecord } from "@/app/components/employee/LeaveHistoryTable";
import { LeaveDetailsModal } from "@/app/components/admin/leaves/LeaveDetailsModal";
import ApplyLeaveModal from "@/app/components/employee/ApplyLeaveModal";
import { LeaveRequest } from "@/lib/types";
import { karachiToday, monthKey, monthUsage, shiftMonth } from "@/lib/monthly-leave";

// Standard SWR fetcher
const fetcher = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error || "Failed to fetch data");
  }
  return res.json();
};

function leaveTitle(type?: string): LeaveRequest["type"] {
  const upper = String(type || "").trim().toUpperCase();
  if (upper.includes("HALF")) return "Half day";
  if (upper.includes("EXTRA")) return "Extra paid leave";
  if (upper.includes("URGENT")) return "Urgent leave";
  if (upper.includes("FULL")) return "Full day";
  if (upper.includes("ANNUAL")) return "Annual Leave";
  if (upper.includes("SICK")) return "Sick Leave";
  if (upper.includes("CASUAL")) return "Casual Leave";
  if (upper.includes("UNPAID")) return "Unpaid Leave";
  return "Other Leave";
}

function monthLabel(month: string): string {
  return new Date(`${month}-01T00:00:00.000Z`).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export default function EmployeeLeavesPage() {
  const runningMonth = monthKey(karachiToday());
  const [selectedMonth, setSelectedMonth] = useState(runningMonth);
  const [isMonthOpen, setIsMonthOpen] = useState(false);
  const monthRef = useRef<HTMLDivElement>(null);
  const [isApplyModalOpen, setIsApplyModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [selectedLeave, setSelectedLeave] = useState<LeaveRequest | null>(null);

  const {
    data,
    error: loadError,
    isLoading: loading,
    mutate: refreshLeaves,
  } = useSWR("/api/employee/leaves-request", fetcher, { revalidateOnFocus: true });

  const history = useMemo<LeaveRecord[]>(() => {
    if (Array.isArray(data)) return data;
    return Array.isArray(data?.leaves) ? data.leaves : [];
  }, [data]);

  const monthOptions = useMemo(() => {
    const months = new Set<string>();
    for (let delta = -11; delta <= 1; delta += 1) months.add(shiftMonth(runningMonth, delta));
    for (const leave of history) {
      if (leave.startDate) months.add(leave.startDate.slice(0, 7));
      if (leave.endDate) months.add(leave.endDate.slice(0, 7));
    }
    return [...months].filter((month) => /^\d{4}-\d{2}$/.test(month)).sort((a, b) => b.localeCompare(a));
  }, [history, runningMonth]);

  const selectedUsage = useMemo(() => {
    return monthUsage(
      history.map((leave) => ({
        type: leave.type,
        status: leave.status,
        startDate: leave.startDate,
        endDate: leave.endDate,
      })),
      selectedMonth
    );
  }, [history, selectedMonth]);

  const selectedQuota = {
    label: monthLabel(selectedMonth),
    fullUsed: selectedUsage.full,
    fullRemaining: Math.max(0, 2 - selectedUsage.full),
    halfUsed: selectedUsage.half,
    halfRemaining: Math.max(0, 1 - selectedUsage.half),
  };

  const visibleHistory = useMemo(() => {
    const start = `${selectedMonth}-01`;
    const end = `${selectedMonth}-31`;
    return history.filter((leave) => leave.startDate <= end && leave.endDate >= start);
  }, [history, selectedMonth]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (monthRef.current && !monthRef.current.contains(event.target as Node)) {
        setIsMonthOpen(false);
      }
    }
    if (isMonthOpen) document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isMonthOpen]);

  const canRequestLeave = !loading && !Array.isArray(data) && data?.canRequestLeave !== false;
  const displayMessage =
    message ||
    (loadError
      ? { type: "error" as const, text: loadError.message || "Failed to load leave records" }
      : !loading && !canRequestLeave
        ? {
            type: "error" as const,
            text: "Leave requests are available only for Permanent or Contract employees.",
          }
        : null);

  const handleRowClick = (record: LeaveRecord) => {
    const mappedType = leaveTitle(record.type);
    const upper = String(record.type || "").toUpperCase();
    const monthly = upper.includes("FULL") || upper.includes("HALF") || upper.includes("URGENT") || upper.includes("EXTRA");
    const quota = selectedQuota;

    const mappedStatus: LeaveRequest["status"] =
      record.status?.toUpperCase() === "APPROVED"
        ? "Approved"
        : record.status?.toUpperCase() === "REJECTED"
          ? "Rejected"
          : "Pending";

    const mapped: LeaveRequest = {
      id: record.id,
      employeeName: "Your Request",
      designation: "Employee",
      department: "Internal",
      type: mappedType,
      startDate: record.startDate,
      endDate: record.endDate,
      days: record.days,
      reason: record.reason,
      status: mappedStatus,
      ...(monthly && quota
        ? {
            monthLabel: quota.label,
            fullUsed: quota.fullUsed,
            fullRemaining: quota.fullRemaining,
            halfUsed: quota.halfUsed,
            halfRemaining: quota.halfRemaining,
          }
        : {}),
    };
    setSelectedLeave(mapped);
  };

  const handleApplyLeave = async (formData: {
    type: "FULL" | "HALF";
    startDate: string;
    endDate: string;
    reason: string;
  }) => {
    try {
      setSubmitting(true);
      setMessage(null);

      const res = await fetch("/api/employee/leaves-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formData),
      });

      const responseData = await res.json();
      if (!res.ok) throw new Error(responseData.error || "Failed to submit leave request");

      setMessage({
        type: "success",
        text: `Leave request submitted successfully! ${responseData.newRequest?.days || ""} days requested.`,
      });

      await refreshLeaves();
      setIsApplyModalOpen(false);
    } catch (err) {
      setMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Failed to submit leave request",
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-6 border-b border-line-subtle">
        <div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-content-main tracking-tight">
            My Leave Dashboard
          </h1>
          <p className="mt-1 text-xs text-content-secondary leading-relaxed">
            This month includes 2 full days and 1 half day. A request already counts as used, so the remaining number drops straight away.
          </p>
        </div>
        <button
          onClick={() => {
            if (canRequestLeave) setIsApplyModalOpen(true);
          }}
          disabled={submitting || !canRequestLeave}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-brand-accent text-white rounded-xl text-xs font-bold hover:bg-brand-hover disabled:opacity-50 disabled:cursor-not-allowed transition duration-150 cursor-pointer shadow-xs"
        >
          <Plus className="w-4 h-4" />
          {canRequestLeave ? "Apply for Leave" : "Leave Not Available"}
        </button>
      </div>

      {/* Alerts */}
      {displayMessage && (
        <div
          className={`p-4 rounded-xl text-xs font-semibold flex items-center gap-2.5 ${
            displayMessage.type === "success"
              ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
              : "bg-rose-50 text-rose-800 border border-rose-200"
          }`}
        >
          {displayMessage.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          )}
          <span>{displayMessage.text}</span>
        </div>
      )}

      {/* Leave Balance Cards (Including Grand Total Card) */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="bg-surface-card border border-line-subtle rounded-2xl p-5 shadow-xs animate-pulse">
              <div className="h-3 w-24 rounded bg-surface-main" />
              <div className="mt-5 space-y-3">
                <div className="h-3 rounded bg-surface-main" />
                <div className="h-3 rounded bg-surface-main" />
              </div>
            </div>
          ))}
        </div>
      ) : data?.quota?.currentMonth ? (
        <div className="relative z-20 rounded-2xl border border-line-subtle bg-white shadow-xs">
          <div className="flex items-center justify-between gap-3 border-b border-line-subtle bg-slate-50/70 px-5 py-4">
            <div ref={monthRef} className="relative">
              <p className="text-[10px] font-bold uppercase tracking-widest text-content-muted">
                {selectedMonth === runningMonth ? "This month" : "Selected month"}
              </p>
              <button
                type="button"
                onClick={() => setIsMonthOpen((open) => !open)}
                className="mt-1 inline-flex items-center gap-2 text-lg font-extrabold text-content-main cursor-pointer"
              >
                {selectedQuota.label}
                <ChevronDown className={`w-4 h-4 text-content-muted transition-transform ${isMonthOpen ? "rotate-180" : ""}`} />
              </button>
              {isMonthOpen && (
                <div className="dropdown-panel absolute left-0 z-50 mt-1.5 max-h-60 w-52 overflow-y-auto">
                  {monthOptions.map((month) => (
                    <button
                      key={month}
                      type="button"
                      onClick={() => {
                        setSelectedMonth(month);
                        setIsMonthOpen(false);
                      }}
                      className={`dropdown-option ${month === selectedMonth ? "dropdown-option-active" : ""}`}
                    >
                      {monthLabel(month)}
                      {month === runningMonth ? " · Now" : ""}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <span className="rounded-full bg-white px-3 py-1 text-[10px] font-bold text-content-secondary border border-line-subtle">
              Does not carry forward
            </span>
          </div>
          <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
            <div className="rounded-2xl border border-indigo-100 bg-indigo-50/50 p-4">
              <p className="text-[10px] font-bold uppercase tracking-widest text-indigo-700">Full days</p>
              <p className="mt-2 text-3xl font-black text-content-main">
                {selectedQuota.fullRemaining}
                <span className="ml-1 text-sm font-semibold text-content-muted">left of 2</span>
              </p>
              <div className="mt-3 flex gap-1.5">
                {[0, 1].map((slot) => (
                  <span
                    key={slot}
                    className={`h-2 flex-1 rounded-full ${
                      slot < selectedQuota.fullUsed ? "bg-indigo-500" : "bg-indigo-100"
                    }`}
                  />
                ))}
              </div>
              <p className="mt-2 text-xs font-semibold text-content-secondary">
                Used {selectedQuota.fullUsed}
              </p>
            </div>
            <div className="rounded-2xl border border-sky-100 bg-sky-50/60 p-4">
              <p className="text-[10px] font-bold uppercase tracking-widest text-sky-700">Half day</p>
              <p className="mt-2 text-3xl font-black text-content-main">
                {selectedQuota.halfRemaining}
                <span className="ml-1 text-sm font-semibold text-content-muted">left of 1</span>
              </p>
              <div className="mt-3 h-2 rounded-full bg-sky-100">
                <div
                  className="h-2 rounded-full bg-sky-500"
                  style={{ width: selectedQuota.halfUsed ? "100%" : "0%" }}
                />
              </div>
              <p className="mt-2 text-xs font-semibold text-content-secondary">
                Used {selectedQuota.halfUsed}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {/* Leave History Section */}
      <div
        onClick={(e) => {
          const row = (e.target as HTMLElement).closest("tbody tr") as HTMLTableRowElement | null;
          if (row) {
            const index = row.sectionRowIndex;
            if (index !== -1 && visibleHistory[index]) {
              handleRowClick(visibleHistory[index]);
            }
          }
        }}
        className="overflow-x-auto rounded-2xl bg-surface-card border border-line-subtle shadow-xs"
      >
        {visibleHistory.length > 0 ? (
          <LeaveHistoryTable
            history={visibleHistory}
            description={`Leave requests in ${selectedQuota.label}.`}
          />
        ) : (
          <div className="text-center py-12 text-content-muted">
            <p className="text-xs font-medium">No leave records for {selectedQuota.label}.</p>
          </div>
        )}
      </div>

      <ApplyLeaveModal
        isOpen={isApplyModalOpen}
        onClose={() => setIsApplyModalOpen(false)}
        onSubmit={handleApplyLeave}
        canRequestLeave={canRequestLeave}
      />

      {selectedLeave && (
        <LeaveDetailsModal
          leave={selectedLeave}
          onClose={() => setSelectedLeave(null)}
        />
      )}
    </div>
  );
}