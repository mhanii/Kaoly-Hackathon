"use client";
import { ChevronDown, LockKeyhole } from "lucide-react";
import { PEOPLE, TITLES, canUseTool, type Title } from "@/lib/access/titles";
import type { AgentToolName } from "@/lib/agent/types";

const sources = [
  ["get_plan", "Schedule"],
  ["get_visits", "Visits"],
  ["get_job_sheets", "Job sheets"],
  ["get_stock_and_vans", "Stock & vans"],
  ["get_invoices", "Invoices"],
  ["get_contract", "Contracts"],
  ["get_emails", "Inbox"],
  ["get_calls", "Calls"],
  ["get_prices", "Prices"],
  ["get_company_rules", "Rules"],
  ["get_customer_links", "CRM"],
] as const satisfies readonly (readonly [AgentToolName, string])[];

export function ActorPicker({
  id,
  disabled,
  change,
}: {
  id: string;
  disabled: boolean;
  change: (next: string) => void;
}) {
  return (
    <label className="i-actor">
      Acting as
      <select
        value={id}
        disabled={disabled}
        onChange={(e) => change(e.target.value)}
      >
        {!PEOPLE.some((person) => person.id === id) && (
          <option value={id}>Current reviewer</option>
        )}
        {PEOPLE.map((person) => (
          <option key={person.id} value={person.id}>
            {person.name} · {TITLES[person.title].label}
          </option>
        ))}
      </select>
      <ChevronDown size={15} />
    </label>
  );
}

export function Tools({ title }: { title: Title }) {
  return (
    <div className="i-tools" aria-label={`Tools for ${TITLES[title].label}`}>
      {sources.map(([key, name]) => {
        const locked = !canUseTool(title, key);
        return (
          <span key={key} data-locked={locked}>
            {locked && <LockKeyhole size={11} aria-label="Locked" />}
            {name}
          </span>
        );
      })}
    </div>
  );
}
