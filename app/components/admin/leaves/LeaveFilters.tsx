// components/LeaveFilters.tsx
import React from "react";
import { Filter } from "lucide-react";
import { FilterSelect } from "@/app/components/ui/FilterSelect";

type TabType = "All" | "Pending" | "Approved" | "Rejected";

interface LeaveFiltersProps {
  activeTab: TabType;
  setActiveTab: (tab: TabType) => void;
  count: number;
  loading: boolean;
  month: string;
  setMonth: (month: string) => void;
  monthOptions: { value: string; label: string }[];
}

export const LeaveFilters: React.FC<LeaveFiltersProps> = ({
  activeTab,
  setActiveTab,
  count,
  loading,
  month,
  setMonth,
  monthOptions,
}) => {
  const tabs: TabType[] = ["All", "Pending", "Approved", "Rejected"];

  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-6 py-4 border-b border-line-subtle bg-surface-main/50">
      <div className="flex flex-wrap gap-1.5">
        {tabs.map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all duration-150 cursor-pointer ${
              activeTab === tab
                ? "bg-brand-accent hover:bg-brand-hover text-white shadow-xs"
                : "text-content-secondary hover:text-content-main hover:bg-brand-subtle/60"
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <FilterSelect
          ariaLabel="Filter leaves by month"
          options={monthOptions}
          value={month}
          onChange={setMonth}
          className="min-w-40"
        />
        <div className="inline-flex items-center gap-1.5 text-content-secondary text-[11px] font-semibold">
          <Filter className="w-3.5 h-3.5 text-content-muted" />
          <span>Showing {loading ? "..." : count} leaves</span>
        </div>
      </div>
    </div>
  );
};