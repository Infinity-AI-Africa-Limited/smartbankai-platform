import React, { useId } from "react";
import { Search } from "lucide-react";
import type { ActivityViewState } from "@/hooks/useActivityViewState";
import type { ActivitySort } from "@shared/activity-navigation";

export function ActivityNavigation({
  view,
  onChange,
}: {
  view: ActivityViewState;
  onChange?: () => void;
}) {
  const id = useId();
  return (
    <div className="sb-activity-navigation">
      <label htmlFor={`${id}-keyword`}>
        <Search size={15} aria-hidden="true" /> Quick keyword search
        <input
          id={`${id}-keyword`}
          type="search"
          maxLength={100}
          value={view.keyword}
          placeholder={
            view.source === "samples"
              ? "Merchant or category"
              : "Beneficiary or status"
          }
          onChange={event => {
            view.setKeyword(event.target.value);
            onChange?.();
          }}
          aria-describedby={`${id}-help`}
        />
      </label>
      <label htmlFor={`${id}-sort`}>
        Sort transactions
        <select
          id={`${id}-sort`}
          aria-label="Sort transactions"
          value={view.sort}
          onChange={event => {
            view.setSort(event.target.value as ActivitySort);
            onChange?.();
          }}
          aria-describedby={`${id}-help`}
        >
          <option value="original">Original order</option>
          <option value="date-desc">Date: newest first</option>
          <option value="date-asc">Date: oldest first</option>
          <option value="amount-desc">Amount: highest first</option>
          <option value="amount-asc">Amount: lowest first</option>
        </select>
      </label>
      <p id={`${id}-help`}>
        Literal, read-only search within the applied filters. Amount sorts use
        absolute NGN principal, including credits; equal values keep their
        original order.
      </p>
    </div>
  );
}
