// Shared types for the Odoo connector. Safe to import from client and server components.
export type OdooSyncState =
  | "idle"
  | "sending"
  | "created"        // new draft quotation or activity created in Odoo
  | "already_exists" // idempotent hit: the exact same record already exists in Odoo
  | "unavailable"    // Odoo is down, timed out (>8 s), or not configured — approval is KEPT
  | "blocked"        // refused (not approved, tampered signature, unknown case)
  | "error";         // unexpected Odoo HTTP/API error — approval is KEPT

export type OdooRecordKind = "quotation" | "activity";

export type OdooSyncResult = {
  state: Exclude<OdooSyncState, "idle" | "sending">;
  recordKind?: OdooRecordKind;
  recordId?: number;
  recordName?: string;
  partnerId?: number;
  partnerCreated?: boolean;
  odooStatus?: "draft" | "activity";
  auditId?: string;
  proposalId?: string;
  pricePending?: boolean;
  label: string;
  detail: string;
};

export type OdooApprovalProof = {
  id: string;
  action: "approved";
  proposalId: string;
  threadId: string;
  actor: string;
  at: string;
  inputHash?: string;
};
