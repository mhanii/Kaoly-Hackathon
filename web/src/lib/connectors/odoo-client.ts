"use client";
// Small client helper & state labels for the `product` UI.
// Never talks to Odoo directly; always goes through POST /api/odoo after human approval.
import type { AuditEntry, Proposal } from "../types.ts";
import type { OdooSyncResult, OdooSyncState } from "./odoo-types.ts";

export type { OdooSyncResult, OdooSyncState, OdooRecordKind, OdooApprovalProof } from "./odoo-types.ts";

export const ODOO_STATE_LABEL: Record<OdooSyncState, string> = {
  idle: "Ready for Odoo draft",
  sending: "Sending draft to Odoo…",
  created: "Draft created in Odoo",
  already_exists: "Already in Odoo",
  unavailable: "Odoo unavailable (approval kept)",
  blocked: "Blocked before Odoo",
  error: "Odoo error (approval kept)",
};

/**
 * Push a human-approved proposal to Odoo via POST /api/odoo.
 * Creates the customer if missing and either one DRAFT quotation (no price stays "Price to complete")
 * or one activity for non-quote cases, with the audit id in the chatter.
 * Never throws on network/timeout/Odoo downtime: always returns a typed state so the approval is kept.
 */
export async function sendApprovedToOdoo(
  proposal: Proposal,
  auditEntry: AuditEntry,
): Promise<OdooSyncResult> {
  if (auditEntry.action !== "approved" || !auditEntry.proposalId || auditEntry.proposalId !== proposal.id) {
    return {
      state: "blocked",
      proposalId: proposal.id,
      auditId: auditEntry.id,
      label: ODOO_STATE_LABEL.blocked,
      detail: "A human approval entry matching this proposal is required before writing to Odoo.",
    };
  }
  try {
    const res = await fetch("/api/odoo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        proposal,
        decision: "approve",
        auditEntry: {
          id: auditEntry.id,
          action: "approved",
          proposalId: auditEntry.proposalId,
          threadId: auditEntry.threadId,
          actor: auditEntry.actor,
          at: auditEntry.at,
          ...(auditEntry.inputHash ? { inputHash: auditEntry.inputHash } : {}),
        },
      }),
    });
    const body = (await res.json().catch(() => null)) as (OdooSyncResult & { error?: string }) | null;
    if (body && typeof body.state === "string" && typeof body.label === "string" && typeof body.detail === "string") {
      return body;
    }
    return {
      state: res.status === 503 || res.status === 504 ? "unavailable" : res.status >= 400 && res.status < 500 ? "blocked" : "error",
      proposalId: proposal.id,
      auditId: auditEntry.id,
      label: res.status === 503 || res.status === 504 ? ODOO_STATE_LABEL.unavailable : ODOO_STATE_LABEL.error,
      detail: body?.error ?? "Odoo did not confirm the draft. Your approval is kept in the audit log.",
    };
  } catch {
    return {
      state: "unavailable",
      proposalId: proposal.id,
      auditId: auditEntry.id,
      label: ODOO_STATE_LABEL.unavailable,
      detail: "Could not reach Odoo right now. Your approval is kept in the audit log.",
    };
  }
}
