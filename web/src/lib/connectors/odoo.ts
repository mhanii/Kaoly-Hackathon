// Server-only Odoo 20.0 JSON-2 API connector.
// Strict safety invariants:
//   - Only runs after human approval AND verified proposal signature.
//   - Explicit allowlist of (model, method): NEVER confirms, sends, invoices, cancels, or deletes.
//   - Idempotent: same proposal twice returns the exact same Odoo record without duplicating.
//   - Hard 8 s total timeout budget; if Odoo is down, returns "unavailable" (never pretends).
//   - Never sends email addresses or phone numbers to Odoo.
import type { Agency, Proposal } from "../types.ts";
import { canonical, sha, verifyProposal } from "../sign.ts";
import type { OdooApprovalProof, OdooSyncResult } from "./odoo-types.ts";

export const ODOO_TIMEOUT_MS = 8_000;

export type OdooConfig = {
  url: string;
  db?: string;
  apiKey: string;
  timeoutMs?: number;
};

export type OdooCustomerInput = {
  name: string;
  ref?: string;
  city?: string;
  agency?: Agency;
};

export type OdooSyncInput = {
  proposal: Proposal;
  approval: OdooApprovalProof;
  customer: OdooCustomerInput;
};

/** Hard allowlist of Odoo JSON-2 calls. Confirm, send, invoice, post, cancel and unlink are impossible. */
const ALLOWED_METHODS: Readonly<Record<string, ReadonlySet<string>>> = {
  "res.partner": new Set(["search_read", "create", "message_post"]),
  "sale.order": new Set(["search_read", "create", "message_post"]),
  "mail.activity": new Set(["search_read", "create"]),
  "mail.activity.type": new Set(["search_read"]),
  "ir.model": new Set(["search_read"]),
};

const IN_FLIGHT = new Map<string, Promise<OdooSyncResult>>();

export function readOdooConfig(env: NodeJS.ProcessEnv = process.env): OdooConfig | null {
  const url = env.ODOO_URL?.trim().replace(/\/+$/, "");
  const apiKey = env.ODOO_API_KEY?.trim();
  if (!url || !apiKey) return null;
  let parsed: URL;
  try { parsed = new URL(url); } catch { return null; }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  const db = env.ODOO_DB?.trim() || undefined;
  const rawTimeout = Number(env.ODOO_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout > 0 ? Math.min(rawTimeout, ODOO_TIMEOUT_MS) : ODOO_TIMEOUT_MS;
  return { url, apiKey, ...(db ? { db } : {}), timeoutMs };
}

export class OdooError extends Error {
  kind: "unavailable" | "error";
  status?: number;
  constructor(kind: "unavailable" | "error", message: string, status?: number) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

function stripContactInfo(s: string): string {
  // Defensive belt-and-suspenders filter so synthetic/note text never forwards emails or phone numbers.
  return s
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email removed]")
    .replace(/(?:\+33|0)\s?[1-9](?:[\s.-]?\d{2}){4}/g, "[phone removed]");
}

function makeDeadline(timeoutMs: number) {
  const end = Date.now() + Math.min(Math.max(timeoutMs, 1), ODOO_TIMEOUT_MS);
  return () => {
    const left = end - Date.now();
    if (left <= 0) throw new OdooError("unavailable", "Odoo timed out after 8 seconds.");
    return left;
  };
}

async function json2<T>(
  cfg: OdooConfig,
  remainingMs: () => number,
  model: string,
  method: string,
  params: Record<string, unknown>,
  fetchImpl: typeof fetch,
): Promise<T> {
  const allowed = ALLOWED_METHODS[model];
  if (!allowed || !allowed.has(method)) {
    throw new OdooError("error", `Blocked disallowed Odoo method ${model}.${method}.`);
  }
  const budget = remainingMs();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), budget);
  try {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      authorization: `bearer ${cfg.apiKey}`,
      "user-agent": "Kaoly-Odoo-Connector/1.0",
    };
    if (cfg.db) headers["x-odoo-database"] = cfg.db;
    const res = await fetchImpl(`${cfg.url}/json/2/${model}/${method}`, {
      method: "POST",
      headers,
      body: JSON.stringify(params),
      signal: controller.signal,
      redirect: "error",
    });
    if (!res.ok) {
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        throw new OdooError("unavailable", `Odoo is temporarily unavailable (HTTP ${res.status}).`, res.status);
      }
      throw new OdooError("error", `Odoo rejected ${model}.${method} (HTTP ${res.status}).`, res.status);
    }
    return (await res.json()) as T;
  } catch (e) {
    if (e instanceof OdooError) throw e;
    if (e instanceof Error && e.name === "AbortError") {
      throw new OdooError("unavailable", "Odoo timed out after 8 seconds.");
    }
    throw new OdooError("unavailable", "Odoo could not be reached.");
  } finally {
    clearTimeout(timer);
  }
}

function createdId(raw: unknown): number {
  if (typeof raw === "number" && Number.isInteger(raw) && raw > 0) return raw;
  if (Array.isArray(raw) && typeof raw[0] === "number" && Number.isInteger(raw[0]) && raw[0] > 0) return raw[0];
  throw new OdooError("error", "Odoo returned an unexpected record id.");
}

function agencyTag(agency?: Agency): string | undefined {
  if (!agency) return undefined;
  return agency === "Vénissieux" ? "Lyon (Vénissieux)" : "Paris (Gennevilliers)";
}

async function ensurePartner(
  cfg: OdooConfig,
  rem: () => number,
  customer: OdooCustomerInput,
  fetchImpl: typeof fetch,
): Promise<{ id: number; created: boolean }> {
  const cleanName = stripContactInfo(customer.name).trim();
  const cleanRef = customer.ref?.trim() || undefined;
  if (cleanRef) {
    const byRef = await json2<Array<{ id: number; name: string }>>(
      cfg, rem, "res.partner", "search_read",
      { domain: [["ref", "=", cleanRef]], fields: ["id", "name"], limit: 1 },
      fetchImpl,
    );
    if (byRef.length > 0) return { id: byRef[0].id, created: false };
  }
  const byName = await json2<Array<{ id: number; name: string }>>(
    cfg, rem, "res.partner", "search_read",
    { domain: [["name", "=", cleanName]], fields: ["id", "name"], limit: 1 },
    fetchImpl,
  );
  if (byName.length > 0) return { id: byName[0].id, created: false };

  const vals: Record<string, unknown> = {
    name: cleanName,
    is_company: true,
    customer_rank: 1,
  };
  if (cleanRef) vals.ref = cleanRef;
  if (customer.city?.trim()) vals.city = stripContactInfo(customer.city.trim());
  const branch = agencyTag(customer.agency);
  if (branch) vals.comment = `Brévane branch: ${branch}. Synthetic demo record — no email or phone stored.`;

  const res = await json2<unknown>(cfg, rem, "res.partner", "create", { vals_list: [vals] }, fetchImpl);
  return { id: createdId(res), created: true };
}

function buildPlainChatterBody(proposal: Proposal, approval: OdooApprovalProof, pricePending: boolean): string {
  const lines = [
    "Kaoly approved draft",
    `Audit ID: ${approval.id}`,
    `Proposal ID: ${proposal.id}`,
    `Case: ${proposal.threadId}`,
    `Rule: ${proposal.rule.id}`,
    `Approved by: ${stripContactInfo(approval.actor)} (${approval.at})`,
    `Reason: ${stripContactInfo(proposal.why)}`,
  ];
  if (pricePending) {
    lines.push("Price to complete — leave confirmation and sending to sales.");
  }
  if (proposal.message) {
    lines.push(`Prepared message (not sent): ${stripContactInfo(proposal.message)}`);
  }
  lines.push("Draft only. Never confirmed, sent, or invoiced automatically.");
  return lines.join("\n");
}

function buildHtmlActivityNote(proposal: Proposal, approval: OdooApprovalProof): string {
  const lines = [
    `<b>Kaoly approved draft</b>`,
    `Audit ID: <code>${escapeHtml(approval.id)}</code>`,
    `Proposal ID: <code>${escapeHtml(proposal.id)}</code>`,
    `Case: <code>${escapeHtml(proposal.threadId)}</code>`,
    `Rule: <code>${escapeHtml(proposal.rule.id)}</code>`,
    `Approved by: ${escapeHtml(stripContactInfo(approval.actor))} (${escapeHtml(approval.at)})`,
    `Reason: ${escapeHtml(stripContactInfo(proposal.why))}`,
  ];
  if (proposal.message) {
    lines.push(`Prepared message (not sent): ${escapeHtml(stripContactInfo(proposal.message))}`);
  }
  lines.push(`<i>Draft only. Never confirmed, sent, or invoiced automatically.</i>`);
  return lines.join("<br/>");
}

function buildQuotationLines(proposal: Proposal): { commands: Array<[number, number, Record<string, unknown>]>; pricePending: boolean } {
  if (proposal.lines && proposal.lines.length > 0) {
    const hasPrice = proposal.lines.some((l) => l.unitHt > 0 || l.totalHt > 0);
    return {
      pricePending: !hasPrice,
      commands: proposal.lines.map((l) => [0, 0, {
        name: stripContactInfo(l.label) + (hasPrice ? "" : " — Price to complete"),
        product_uom_qty: l.qty > 0 ? l.qty : 1,
        price_unit: l.unitHt,
      }]),
    };
  }
  if (proposal.amountHt !== undefined && proposal.amountHt > 0) {
    return {
      pricePending: false,
      commands: [[0, 0, {
        name: stripContactInfo(proposal.title),
        product_uom_qty: 1,
        price_unit: proposal.amountHt,
      }]],
    };
  }
  return {
    pricePending: true,
    commands: [[0, 0, {
      name: `${stripContactInfo(proposal.message ?? proposal.title)} — Prix à compléter (price to complete)`,
      product_uom_qty: 1,
      price_unit: 0,
    }]],
  };
}

function activitySummary(proposal: Proposal): string {
  const cleanTitle = stripContactInfo(proposal.title).replace(/\s+/g, " ").trim().slice(0, 80);
  return `[${proposal.id}] ${cleanTitle}`;
}

async function resolveActivityContext(
  cfg: OdooConfig,
  rem: () => number,
  fetchImpl: typeof fetch,
): Promise<{ resModelId: number; activityTypeId: number }> {
  const models = await json2<Array<{ id: number }>>(
    cfg, rem, "ir.model", "search_read",
    { domain: [["model", "=", "res.partner"]], fields: ["id"], limit: 1 },
    fetchImpl,
  );
  if (models.length === 0) throw new OdooError("error", "Could not resolve Odoo model res.partner.");

  const types = await json2<Array<{ id: number; name: string; category?: string }>>(
    cfg, rem, "mail.activity.type", "search_read",
    { domain: [["res_model", "in", [false, "res.partner"]]], fields: ["id", "name", "category"], limit: 20 },
    fetchImpl,
  );
  const picked =
    types.find((t) => /to[\s-]?do|faire/i.test(t.name)) ??
    types.find((t) => t.category === "default") ??
    types[0];
  if (!picked) throw new OdooError("error", "Could not resolve an Odoo activity type.");
  return { resModelId: models[0].id, activityTypeId: picked.id };
}

function verifyApproval(input: OdooSyncInput): OdooSyncResult | null {
  const { proposal, approval } = input;
  if (!verifyProposal(proposal)) {
    return {
      state: "blocked",
      proposalId: proposal?.id,
      auditId: approval?.id,
      label: "Blocked before Odoo",
      detail: "Invalid or tampered proposal signature. Nothing was written to Odoo.",
    };
  }
  if (
    approval.action !== "approved" ||
    approval.proposalId !== proposal.id ||
    approval.threadId !== proposal.threadId
  ) {
    return {
      state: "blocked",
      proposalId: proposal.id,
      auditId: approval?.id,
      label: "Blocked before Odoo",
      detail: "Only a human-approved proposal matching this audit entry may be sent to Odoo.",
    };
  }
  if (approval.inputHash && approval.inputHash !== sha(canonical(proposal), 12)) {
    return {
      state: "blocked",
      proposalId: proposal.id,
      auditId: approval.id,
      label: "Blocked before Odoo",
      detail: "Approval hash does not match this proposal. Nothing was written to Odoo.",
    };
  }
  return null;
}

async function runSync(
  input: OdooSyncInput,
  cfg: OdooConfig,
  fetchImpl: typeof fetch,
): Promise<OdooSyncResult> {
  const { proposal, approval, customer } = input;
  const rem = makeDeadline(cfg.timeoutMs ?? ODOO_TIMEOUT_MS);
  const isQuote = proposal.kind === "draft_quote";

  if (isQuote) {
    // Idempotency check BEFORE creating a partner or quotation.
    const existing = await json2<Array<{ id: number; name: string; state: string; partner_id: [number, string] | number }>>(
      cfg, rem, "sale.order", "search_read",
      {
        domain: [["client_order_ref", "=", proposal.id]],
        fields: ["id", "name", "state", "partner_id"],
        limit: 1,
      },
      fetchImpl,
    );
    if (existing.length > 0) {
      const rec = existing[0];
      const partnerId = Array.isArray(rec.partner_id) ? rec.partner_id[0] : rec.partner_id;
      const { pricePending } = buildQuotationLines(proposal);
      return {
        state: "already_exists",
        recordKind: "quotation",
        recordId: rec.id,
        recordName: rec.name,
        partnerId,
        partnerCreated: false,
        odooStatus: "draft",
        auditId: approval.id,
        proposalId: proposal.id,
        pricePending,
        label: "Already in Odoo",
        detail: `Draft quotation ${rec.name} already exists for this proposal.`,
      };
    }

    const partner = await ensurePartner(cfg, rem, customer, fetchImpl);
    const { commands, pricePending } = buildQuotationLines(proposal);
    const note = pricePending
      ? `Price to complete (prix à compléter). Audit ID: ${approval.id}. Proposal: ${proposal.id}.`
      : `Draft created by Kaoly after human approval. Audit ID: ${approval.id}. Proposal: ${proposal.id}.`;

    const orderRes = await json2<unknown>(
      cfg, rem, "sale.order", "create",
      {
        vals_list: [{
          partner_id: partner.id,
          client_order_ref: proposal.id,
          origin: proposal.threadId,
          note,
          order_line: commands,
        }],
      },
      fetchImpl,
    );
    const orderId = createdId(orderRes);
    const rows = await json2<Array<{ id: number; name: string; state: string }>>(
      cfg, rem, "sale.order", "search_read",
      { domain: [["id", "=", orderId]], fields: ["id", "name", "state"], limit: 1 },
      fetchImpl,
    );
    const orderName = rows[0]?.name ?? `SO-${orderId}`;

    await json2<unknown>(
      cfg, rem, "sale.order", "message_post",
      {
        ids: [orderId],
        body: buildPlainChatterBody(proposal, approval, pricePending),
        message_type: "comment",
        subtype_xmlid: "mail.mt_note",
      },
      fetchImpl,
    );

    return {
      state: "created",
      recordKind: "quotation",
      recordId: orderId,
      recordName: orderName,
      partnerId: partner.id,
      partnerCreated: partner.created,
      odooStatus: "draft",
      auditId: approval.id,
      proposalId: proposal.id,
      pricePending,
      label: pricePending ? "Draft created (price to complete)" : "Draft quotation created in Odoo",
      detail: `Draft quotation ${orderName} created with audit ID ${approval.id}. Not confirmed or sent.`,
    };
  }

  // Non-quote cases: create one activity on the customer (never confirm/send/invoice).
  const partner = await ensurePartner(cfg, rem, customer, fetchImpl);
  const summary = activitySummary(proposal);
  const existingAct = await json2<Array<{ id: number; summary: string }>>(
    cfg, rem, "mail.activity", "search_read",
    {
      domain: [
        ["res_model", "=", "res.partner"],
        ["res_id", "=", partner.id],
        ["summary", "=", summary],
      ],
      fields: ["id", "summary"],
      limit: 1,
    },
    fetchImpl,
  );
  if (existingAct.length > 0) {
    return {
      state: "already_exists",
      recordKind: "activity",
      recordId: existingAct[0].id,
      recordName: summary,
      partnerId: partner.id,
      partnerCreated: false,
      odooStatus: "activity",
      auditId: approval.id,
      proposalId: proposal.id,
      label: "Already in Odoo",
      detail: `Activity already exists in Odoo for this proposal.`,
    };
  }

  const { resModelId, activityTypeId } = await resolveActivityContext(cfg, rem, fetchImpl);
  const noteHtml = buildHtmlActivityNote(proposal, approval);
  const chatterText = buildPlainChatterBody(proposal, approval, false);
  const actRes = await json2<unknown>(
    cfg, rem, "mail.activity", "create",
    {
      vals_list: [{
        res_model_id: resModelId,
        res_id: partner.id,
        activity_type_id: activityTypeId,
        summary,
        note: noteHtml,
      }],
    },
    fetchImpl,
  );
  const actId = createdId(actRes);

  await json2<unknown>(
    cfg, rem, "res.partner", "message_post",
    {
      ids: [partner.id],
      body: chatterText,
      message_type: "comment",
      subtype_xmlid: "mail.mt_note",
    },
    fetchImpl,
  );

  return {
    state: "created",
    recordKind: "activity",
    recordId: actId,
    recordName: summary,
    partnerId: partner.id,
    partnerCreated: partner.created,
    odooStatus: "activity",
    auditId: approval.id,
    proposalId: proposal.id,
    label: "Activity created in Odoo",
    detail: `Activity logged on the customer with audit ID ${approval.id}. Nothing was sent or invoiced.`,
  };
}

export async function syncApprovedProposalToOdoo(
  input: OdooSyncInput,
  options?: { config?: OdooConfig | null; fetchImpl?: typeof fetch },
): Promise<OdooSyncResult> {
  const blocked = verifyApproval(input);
  if (blocked) return blocked;

  const cfg = options?.config !== undefined ? options.config : readOdooConfig();
  if (!cfg) {
    return {
      state: "unavailable",
      proposalId: input.proposal.id,
      auditId: input.approval.id,
      label: "Odoo unavailable (approval kept)",
      detail: "Odoo is not configured on this server. Your approval is kept in the audit log.",
    };
  }

  const key = `${cfg.url}|${cfg.db ?? ""}|${input.proposal.id}`;
  const pending = IN_FLIGHT.get(key);
  if (pending) return pending;

  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  const work = runSync(input, cfg, fetchImpl)
    .catch((e): OdooSyncResult => {
      if (e instanceof OdooError) {
        return {
          state: e.kind,
          proposalId: input.proposal.id,
          auditId: input.approval.id,
          label: e.kind === "unavailable" ? "Odoo unavailable (approval kept)" : "Odoo error (approval kept)",
          detail: `${e.message} Your approval is kept in the audit log.`,
        };
      }
      return {
        state: "unavailable",
        proposalId: input.proposal.id,
        auditId: input.approval.id,
        label: "Odoo unavailable (approval kept)",
        detail: "Could not reach Odoo. Your approval is kept in the audit log.",
      };
    })
    .finally(() => {
      IN_FLIGHT.delete(key);
    });

  IN_FLIGHT.set(key, work);
  return work;
}
