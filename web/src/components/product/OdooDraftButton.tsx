"use client";
import { useState } from "react";
import { Check, CloudOff, ExternalLink, Loader2, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui";
import { sendApprovedToOdoo, type OdooSyncResult, type OdooSyncState } from "@/lib/connectors/odoo-client";
import type { AuditEntry, Proposal } from "@/lib/types";

const ELIGIBLE_KINDS = new Set<Proposal["kind"]>([
  "block_invoice",
  "draft_invoice",
  "draft_quote",
  "cancel_visit",
]);

export function OdooDraftButton({
  proposal,
  auditEntry,
}: {
  proposal: Proposal;
  auditEntry?: AuditEntry | null;
}) {
  const [state, setState] = useState<OdooSyncState>("idle");
  const [result, setResult] = useState<OdooSyncResult | null>(null);

  if (
    !auditEntry ||
    auditEntry.action !== "approved" ||
    !ELIGIBLE_KINDS.has(proposal.kind)
  ) {
    return null;
  }

  async function submit() {
    if (!auditEntry || state === "sending") return;
    setState("sending");
    const res = await sendApprovedToOdoo(proposal, auditEntry);
    setResult(res);
    setState(res.state);
  }

  const ref = result?.recordName || (result?.recordId ? `#${result.recordId}` : null);

  return (
    <span className="p-row" aria-live="polite" style={{ gap: 8, flexWrap: "wrap" }}>
      {state === "idle" && (
        <Button variant="secondary" onClick={submit}>
          <ExternalLink size={14} />
          Create draft in Odoo
        </Button>
      )}
      {state === "sending" && (
        <Button variant="secondary" disabled>
          <Loader2 size={14} className="animate-spin" />
          Creating draft in Odoo…
        </Button>
      )}
      {state === "created" && (
        <span className="p-row" style={{ gap: 6, fontSize: 13 }}>
          <Check size={14} />
          <strong>
            Draft created in Odoo{ref ? ` · ${ref}` : ""}
          </strong>
        </span>
      )}
      {state === "already_exists" && (
        <span className="p-row" style={{ gap: 6, fontSize: 13 }}>
          <Check size={14} />
          <span>
            Already in Odoo{ref ? ` · ${ref}` : ""}
          </span>
        </span>
      )}
      {state === "unavailable" && (
        <span className="p-row" style={{ gap: 6, fontSize: 13, color: "var(--muted)" }}>
          <CloudOff size={14} />
          <span>Odoo is not reachable · approval kept</span>
          <button type="button" className="p-link" onClick={submit}>
            <RotateCcw size={12} />
            Retry
          </button>
        </span>
      )}
      {(state === "blocked" || state === "error") && (
        <span className="p-row" style={{ gap: 6, fontSize: 13, color: "var(--muted)" }}>
          <CloudOff size={14} />
          <span>{result?.detail || "Could not create Odoo draft · approval kept"}</span>
          {state === "error" && (
            <button type="button" className="p-link" onClick={submit}>
              <RotateCcw size={12} />
              Retry
            </button>
          )}
        </span>
      )}
    </span>
  );
}
