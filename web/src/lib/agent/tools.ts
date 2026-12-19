import { term } from "../source-english.ts";
// Read-only investigation tools over the Brévane data slice and company rules.
// Enforces strict per-case clientRef scoping so prompt injections cannot exfiltrate other clients.
import { z } from "zod";
import { canUseTool, toolRefusalMessage, toolsForTitle } from "../access/titles.ts";
import { addDays, RATES, WARRANTY_CLAIM_DAYS, WARRANTY_LABOUR_HT, WARRANTY_MONTHS } from "../rules.ts";
import type { Agency } from "../types.ts";
import {
  CASE_BY_ID,
  DATA,
  EMAIL_BY_ID,
  INVOICE_BY_ID,
  linkedClientRefs,
  PLAN_BY_ID,
  PRICE_BY_REF,
  STAFF_BY_ID,
} from "./data.ts";
import { getHumanAnswersForCase } from "./memory.ts";
import type { ChatToolDef } from "./model.ts";
import type { AgentRole, AgentSystem, AgentToolName, AgentToolRow, Title } from "./types.ts";

export function eurEn(n: number): string {
  return `€${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;
}

const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function enDate(iso: string | null | undefined): string {
  if (!iso) return "?";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!m) return iso;
  return `${Number(m[3])} ${EN_MONTHS[Number(m[2]) - 1] ?? m[2]} ${m[1]}`;
}

export function translateSourceText(raw: string | null | undefined): string {
  if (!raw) return "";
  let s = raw.trim();
  const pairs: [RegExp, string][] = [
    [/Facture\s+([A-Z0-9-]+)\s*[—–-]\s*erreur/gi, "Invoice $1 — error"],
    [/Encore une facture de déplacement alors qu['’]on a un contrat\.?\s*Merci de corriger\.?/gi, "Again a travel invoice even though we have a contract. Please fix this."],
    [/Bonjour,?\s*nous sommes sous contrat (\w+),?\s*le déplacement et la main d['’]?oeuvre sont inclus\.?\s*Merci de nous envoyer un avoir\.?/gi, "Hello, we are under a $1 contract; travel and labour are included. Please send us a credit note."],
    [/PROBLEME D['’]UTILISATION\s*\(PORTE MAL FERMEE\s*\/\s*SURCHARGE\)\.?\s*EXPLICATIONS AU CLIENT\.?/gi, "User misuse issue (door poorly closed / overload). Explained to the customer."],
    [/Probl[eè]me d['’]utilisation\s*\(porte mal ferm[eé]e\s*\/\s*surcharge\)\.?\s*Explications au client\.?/gi, "User misuse issue (door poorly closed / overload). Explained to the customer."],
    [/Pi[eè]ce\s+([A-Z0-9-]+)\s+re[çc]ue,\s*retour planifi[eé]\s+avec client/gi, "Part $1 received; return visit scheduled with customer"],
    [/\borigine\s+([A-Z0-9-]+)/gi, "origin $1"],
    [/pas la pi[eè]ce\s*\(([A-Z0-9-]+)\)\s*dans le kit,\s*[aà] commander\.?/gi, "Part ($1) not in van kit, must be ordered."],
    [/Pi[eè]ce [aà] commander,?\s*revisite [aà] planifier\.?/gi, "Part to order, return visit to schedule."],
    [/ne refroidit plus/gi, "no longer cooling"],
    [/ne fait plus de gla[çc]ons\s*:\s*nettoyage condenseur\s*\+\s*r[eé]glage\.?\s*Fonctionne\.?/gi, "no longer making ice: condenser cleaning + adjustment. Working."],
    [/GLA[ÇC]ONS MAL FORM[ÉE]S\s*\/\s*EAU\.?\s*BESOIN [ÉE]LECTROVANNE D['’]ARRIV[ÉE]E D['’]EAU\s+([A-Z0-9-]+),?\s*NON DISPO\.?\s*MISE EN S[ÉE]CURIT[ÉE],?\s*REVISITE\.?/gi, "Ice poorly formed / water issue. Water inlet solenoid valve $1 needed, out of stock. Put in safety mode, return visit required."],
    [/[ée]lectrovanne d['’]arriv[ée]e d['’]eau remplac[eé]\s+r[eé]f\s+([A-Z0-9-]+),?\s*remise en route,?\s*contr[oô]le OK/gi, "Water inlet solenoid valve replaced (ref $1), restarted, check OK."],
    [/joint de porte magn[eé]tique remplac[eé]\s+r[eé]f\s+([A-Z0-9-]+),?\s*remise en route,?\s*contr[oô]le OK/gi, "Magnetic door seal replaced (ref $1), restarted, check OK."],
    [/compresseur(?:\s+herm[eé]tique)?\s+remplac[eé]\s+r[eé]f\s+([A-Z0-9-]+),?\s*remise en route,?\s*contr[oô]le OK/gi, "Compressor replaced (ref $1), restarted, check OK."],
    [/o[ùu] en est la pi[eè]ce\s*\??/gi, "Where is my part?"],
    [/suivi_intervention/gi, "job_follow_up"],
    [/revisite/gi, "return visit"],
    [/depannage/gi, "repair call"],
    [/remplac[eé]\s+r[eé]f/gi, "replaced ref"],
    [/Contr[oô]le d['’][eé]tanch[eé]it[eé]/gi, "Leak check"],
    [/Visite pr[eé]ventive/gi, "Preventive visit"],
    [/Appel SAV pris en charge/gi, "Support call handled"],
    [/client absent/gi, "customer absent"],
    [/Fonctionne\.?/gi, "Working."],
    [/remise en route/gi, "restarted"],
    [/contr[oô]le OK/gi, "check OK"],
  ];
  const before = s;
  for (const [re, rep] of pairs) s = s.replace(re, rep);
  return s !== before ? `${s} [Translated from the source]` : s;
}

export type ToolExecOutput = {
  tool: AgentToolName;
  system: AgentSystem;
  branch: Agency | "Shared";
  rows: AgentToolRow[];
  found: string;
};

export const ToolArgsSchema = z.object({
  why: z.string().max(240).optional(),
  caseId: z.string().max(64).optional(),
  clientRef: z.string().max(64).optional(),
  visitId: z.string().max(64).optional(),
  invoiceId: z.string().max(64).optional(),
  equipmentId: z.string().max(64).optional(),
  partRef: z.string().max(64).optional(),
  technicianId: z.string().max(64).optional(),
  initials: z.string().max(16).optional(),
  agency: z.enum(["Gennevilliers", "Vénissieux"]).optional(),
  topic: z.enum(["all", "billing", "contract", "return", "warranty", "cutoff"]).optional(),
  since: z.string().max(32).optional(),
});

export type ToolArgs = z.infer<typeof ToolArgsSchema>;

export type ToolSpec = {
  name: AgentToolName;
  system: AgentSystem;
  description: string;
  parameters: Record<string, unknown>;
};

export const TOOL_SPECS: ToolSpec[] = [
  {
    name: "get_plan",
    system: "planning",
    description: "Read scheduled jobs (Dec 1-5) and detect technician slot clashes.",
    parameters: {
      type: "object",
      properties: {
        why: { type: "string", description: "One short line explaining why you call this tool." },
        caseId: { type: "string" },
        clientRef: { type: "string" },
        technicianId: { type: "string" },
      },
      required: ["why"],
    },
  },
  {
    name: "get_visits",
    system: "paris_field",
    description: "Read Paris/IDF field app interventions (interventions_idf).",
    parameters: {
      type: "object",
      properties: {
        why: { type: "string", description: "One short line explaining why you call this tool." },
        clientRef: { type: "string" },
        visitId: { type: "string" },
        since: { type: "string", description: "ISO date YYYY-MM-DD, default 2025-01-01" },
      },
      required: ["why"],
    },
  },
  {
    name: "get_job_sheets",
    system: "lyon_sheets",
    description: "Read Lyon paper job sheets typed into Excel (interventions_lyon + pieces_utilisees).",
    parameters: {
      type: "object",
      properties: {
        why: { type: "string", description: "One short line explaining why you call this tool." },
        clientRef: { type: "string" },
        visitId: { type: "string" },
        since: { type: "string", description: "ISO date YYYY-MM-DD, default 2025-01-01" },
      },
      required: ["why"],
    },
  },
  {
    name: "search_client_jobs",
    system: "lyon_sheets",
    description: "Search ALL historical Paris visits and Lyon job sheets for the client since a date (default 2025-01-01).",
    parameters: {
      type: "object",
      properties: {
        why: { type: "string", description: "One short line explaining why you call this tool." },
        clientRef: { type: "string" },
        since: { type: "string", description: "ISO date YYYY-MM-DD, default 2025-01-01" },
      },
      required: ["why", "clientRef"],
    },
  },
  {
    name: "get_invoices",
    system: "finance",
    description: "Read Sage 100 (Paris) and EBP (Lyon) invoices by invoiceId, visitId, or clientRef.",
    parameters: {
      type: "object",
      properties: {
        why: { type: "string", description: "One short line explaining why you call this tool." },
        clientRef: { type: "string" },
        invoiceId: { type: "string" },
        visitId: { type: "string" },
      },
      required: ["why"],
    },
  },
  {
    name: "search_client_invoices",
    system: "finance",
    description: "Search ALL service and contract invoices for the client across Sage & EBP since a date (e.g. 2025-01-01) to spot recurring billing issues.",
    parameters: {
      type: "object",
      properties: {
        why: { type: "string", description: "One short line explaining why you call this tool." },
        clientRef: { type: "string" },
        since: { type: "string", description: "ISO date YYYY-MM-DD, default 2025-01-01" },
      },
      required: ["why", "clientRef"],
    },
  },
  {
    name: "get_contract",
    system: "contracts",
    description: "Read maintenance contracts (Essentiel/Confort/Premium) and equipment park (parc_equipements).",
    parameters: {
      type: "object",
      properties: {
        why: { type: "string", description: "One short line explaining why you call this tool." },
        clientRef: { type: "string" },
        equipmentId: { type: "string" },
      },
      required: ["why", "clientRef"],
    },
  },
  {
    name: "get_calls",
    system: "aircall",
    description: "Read Aircall phone logs including missed/unanswered customer follow-ups.",
    parameters: {
      type: "object",
      properties: {
        why: { type: "string", description: "One short line explaining why you call this tool." },
        clientRef: { type: "string" },
        since: { type: "string" },
      },
      required: ["why", "clientRef"],
    },
  },
  {
    name: "get_emails",
    system: "emails",
    description: "Read shared mailbox emails (disputes, credit note requests, SAV threads) for the active case.",
    parameters: {
      type: "object",
      properties: {
        why: { type: "string", description: "One short line explaining why you call this tool." },
        clientRef: { type: "string" },
        invoiceId: { type: "string" },
      },
      required: ["why"],
    },
  },
  {
    name: "get_stock_and_vans",
    system: "stock",
    description: "Check Paris/Lyon warehouse stock and technician van stock for a part ref.",
    parameters: {
      type: "object",
      properties: {
        why: { type: "string", description: "One short line explaining why you call this tool." },
        partRef: { type: "string" },
        technicianId: { type: "string" },
      },
      required: ["why", "partRef"],
    },
  },
  {
    name: "get_prices",
    system: "catalogue",
    description: "Check part buy/sell prices in catalogue_pieces and 2026 rate cards.",
    parameters: {
      type: "object",
      properties: {
        why: { type: "string", description: "One short line explaining why you call this tool." },
        partRef: { type: "string" },
        agency: { type: "string", enum: ["Gennevilliers", "Vénissieux"] },
      },
      required: ["why"],
    },
  },
  {
    name: "get_company_rules",
    system: "rules",
    description: "Read official company documents: 2026 maintenance contract terms (conditions_contrats_2026.md), dispatch procedures (procedure_depannage_2019.md), and warranties (garanties_fabricants.md).",
    parameters: {
      type: "object",
      properties: {
        why: { type: "string", description: "One short line explaining why you call this tool." },
        topic: { type: "string", enum: ["all", "billing", "contract", "return", "warranty", "cutoff"] },
      },
      required: ["why"],
    },
  },
  {
    name: "get_customer_links",
    system: "crm",
    description: "Cross-check Sellsy (Paris) vs EBP (Lyon) via SIRET, disambiguate 3-letter staff initials, and read stored human answers.",
    parameters: {
      type: "object",
      properties: {
        why: { type: "string", description: "One short line explaining why you call this tool." },
        clientRef: { type: "string" },
        initials: { type: "string" },
      },
      required: ["why"],
    },
  },
];

export const TOOLS_BY_ROLE: Record<AgentRole, AgentToolName[]> = {
  investigator: TOOL_SPECS.map((t) => t.name),
  reminder: ["search_client_invoices", "get_invoices", "get_emails", "get_contract", "get_company_rules", "get_customer_links"],
  renewal: ["get_contract", "search_client_invoices", "get_emails", "get_company_rules", "get_customer_links"],
};

export const TOOLS_BY_TITLE: Record<Title, AgentToolName[]> = {
  technician: [...toolsForTitle("technician")],
  dispatcher: [...toolsForTitle("dispatcher")],
  accountant: [...toolsForTitle("accountant")],
  director: [...toolsForTitle("director")],
};

export function toChatToolDefs(allowed: AgentToolName[]): ChatToolDef[] {
  const set = new Set(allowed);
  return TOOL_SPECS.filter((t) => set.has(t.name)).map((t) => ({
    name: t.name,
    description: t.description,
    parameters: t.parameters,
  }));
}

export function resolveCaseEntry(caseId: string): {
  clientRef: string | null;
  invoiceId?: string;
  emailId?: string;
  agency?: Agency;
} {
  const summary = CASE_BY_ID.get(caseId);
  if (summary) {
    return {
      clientRef: summary.clientRef,
      invoiceId: summary.invoiceId ?? (INVOICE_BY_ID.has(caseId) ? caseId : undefined),
      emailId: EMAIL_BY_ID.has(caseId) ? caseId : undefined,
      agency: summary.agency,
    };
  }
  const email = EMAIL_BY_ID.get(caseId);
  if (email) {
    const inv = INVOICE_BY_ID.get(email.matchedRef);
    return {
      clientRef: inv?.clientRef ?? (email.matchedRef.startsWith("411LY") || email.matchedRef.startsWith("CLI-") ? email.matchedRef : null),
      invoiceId: inv?.id,
      emailId: email.id,
      agency: inv?.branch ?? "Vénissieux",
    };
  }
  const inv = INVOICE_BY_ID.get(caseId);
  if (inv) return { clientRef: inv.clientRef, invoiceId: inv.id, agency: inv.branch };
  const plan = PLAN_BY_ID.get(caseId);
  if (plan) return { clientRef: plan.client_ref, agency: plan.agence };
  return { clientRef: null };
}

function allowedScopeRefs(contextCaseId?: string): Set<string> | null {
  if (!contextCaseId) return null;
  const entry = resolveCaseEntry(contextCaseId);
  if (!entry.clientRef) return new Set();
  return new Set(linkedClientRefs(entry.clientRef));
}

function resolveScopedRefs(args: ToolArgs, contextCaseId?: string): { refs: string[]; blocked: boolean } {
  const scope = allowedScopeRefs(contextCaseId);
  if (args.clientRef) {
    const requested = linkedClientRefs(args.clientRef);
    if (scope && !requested.some((r) => scope.has(r))) {
      return { refs: [], blocked: true };
    }
    return { refs: scope ? requested.filter((r) => scope.has(r)) : requested, blocked: false };
  }
  if (scope) return { refs: [...scope], blocked: false };
  if (args.caseId) {
    const entry = resolveCaseEntry(args.caseId);
    if (entry.clientRef) return { refs: linkedClientRefs(entry.clientRef), blocked: false };
  }
  return { refs: [], blocked: false };
}

export function executeTool(tool: AgentToolName, rawArgs: ToolArgs, contextCaseId?: string, title?: Title): ToolExecOutput {
  if (title && !canUseTool(title, tool)) {
    const sys = TOOL_SPECS.find((t) => t.name === tool)?.system ?? "crm";
    return {
      tool,
      system: sys,
      branch: "Shared",
      rows: [],
      found: toolRefusalMessage(tool),
    };
  }
  const args = ToolArgsSchema.parse(rawArgs);
  const { refs, blocked } = resolveScopedRefs(args, contextCaseId);
  const scope = allowedScopeRefs(contextCaseId);

  if (blocked) {
    const sys = TOOL_SPECS.find((t) => t.name === tool)?.system ?? "crm";
    return {
      tool,
      system: sys,
      branch: "Shared",
      rows: [],
      found: "Scope blocked: tool can only inspect records belonging to the active case customer.",
    };
  }

  switch (tool) {
    case "get_plan": {
      const targetId = args.caseId ?? contextCaseId;
      const targetPlan = targetId ? PLAN_BY_ID.get(targetId) : undefined;
      const matches = DATA.plans.filter((p) => {
        if (scope && !scope.has(p.client_ref) && !(targetPlan && p.technicien === targetPlan.technicien && p.date_prevue === targetPlan.date_prevue && p.creneau_prevu === targetPlan.creneau_prevu)) {
          return false;
        }
        if (targetId && p.planif_id === targetId) return true;
        if (refs.length && refs.includes(p.client_ref) && !args.caseId) return true;
        if (args.technicianId && p.technicien === args.technicianId && (!scope || scope.has(p.client_ref))) return true;
        if (targetPlan && p.technicien === targetPlan.technicien && p.date_prevue === targetPlan.date_prevue && p.creneau_prevu === targetPlan.creneau_prevu) return true;
        return false;
      });
      const rows: AgentToolRow[] = matches.map((p) => {
        const tech = STAFF_BY_ID.get(p.technicien);
        return {
          rowId: p.planif_id,
          file: "interventions_planifiees",
          branch: p.agence,
          date: p.date_prevue,
          label: `${enDate(p.date_prevue)} ${p.creneau_prevu} · ${p.type === "revisite" ? "return visit" : p.type === "depannage" ? "repair call" : p.type} (${p.priorite}, ${p.statut === "planifiee" ? "scheduled" : p.statut}) · tech ${p.technicien}${tech ? ` (${tech.name})` : ""}`,
          quote: p.notes_dispatch ? translateSourceText(p.notes_dispatch) : undefined,
          fields: {
            clientRef: p.client_ref,
            equipmentId: p.equipement_id,
            partRef: p.piece_attendue,
            originVisit: p.intervention_origine,
            techId: p.technicien,
            slot: p.creneau_prevu,
            status: p.statut && term(p.statut),
          },
        };
      });
      const clashCount = targetPlan
        ? matches.filter((m) => m.planif_id !== targetPlan.planif_id && m.technicien === targetPlan.technicien && m.date_prevue === targetPlan.date_prevue && m.creneau_prevu === targetPlan.creneau_prevu).length
        : 0;
      const found = rows.length === 0
        ? "No matching planned visits in Dec 1-5 schedule."
        : `${rows.length} planned row(s)${clashCount > 0 ? ` (${clashCount} slot clash detected!)` : ""}.`;
      return { tool, system: "planning", branch: targetPlan?.agence ?? "Shared", rows, found };
    }

    case "get_visits": {
      const since = args.since ?? "2025-01-01";
      const matches = DATA.visits.filter((v) =>
        (!scope || scope.has(v.clientRef)) &&
        ((refs.includes(v.clientRef) && (v.startedAt ?? v.requestedAt ?? "") >= since) || (args.visitId && v.id === args.visitId)),
      );
      const rows: AgentToolRow[] = matches.slice(-20).map((v) => ({
        rowId: v.id,
        file: "interventions_idf",
        branch: "Gennevilliers",
        date: (v.startedAt ?? v.requestedAt ?? "").slice(0, 10),
        label: `${v.type === "revisite" ? "return visit" : "repair call"} · ${v.result === "resolu" ? "resolved" : v.result === "piece_a_commander" ? "part to order" : (v.result ?? v.status ?? "unknown")} · ${v.siteMin ?? "?"} min · tech ${v.tech ?? "?"}`,
        quote: translateSourceText(v.report),
        fields: {
          clientRef: v.clientRef,
          equipmentId: v.equipmentId,
          result: v.result && term(v.result),
          siteMin: v.siteMin,
          contractId: v.contractId,
          originId: v.originId,
          partsUsed: v.partsUsed.map((p) => `${p.ref}x${p.qty}`).join(",") || null,
        },
      }));
      return {
        tool,
        system: "paris_field",
        branch: "Gennevilliers",
        rows,
        found: rows.length ? `${rows.length} Paris field-app report(s).` : "No Paris field-app visits found.",
      };
    }

    case "get_job_sheets": {
      const since = args.since ?? "2025-01-01";
      const matches = DATA.jobSheets.filter((j) =>
        (!scope || scope.has(j.clientRef)) &&
        ((args.visitId && j.id === args.visitId) || (refs.includes(j.clientRef) && j.visitDate >= since)),
      );
      const rows: AgentToolRow[] = matches.slice(-25).map((j) => ({
        rowId: j.id,
        file: "interventions_lyon",
        branch: "Vénissieux",
        date: j.visitDate,
        label: `${j.type ?? "?"} · ${j.result === "resolu" ? "resolved" : (j.result ?? j.status ?? "?")} · ${j.durationRaw ?? "?"} (${j.siteMin ?? "?"} min) · tech ${j.techInitials ?? "?"} · typed ${enDate(j.typedAt)}`,
        quote: translateSourceText(j.observations),
        fields: {
          clientRef: j.clientRef,
          material: j.material,
          type: j.type && term(j.type),
          techInitials: j.techInitials,
          siteMin: j.siteMin,
          typedAt: j.typedAt,
          result: j.result && term(j.result),
          partsUsed: j.partsUsed.map((p) => `${p.ref}x${p.qty}`).join(",") || null,
        },
      }));
      return {
        tool,
        system: "lyon_sheets",
        branch: "Vénissieux",
        rows,
        found: rows.length ? `${rows.length} Lyon paper job sheet(s) found.` : "No Lyon job sheets found.",
      };
    }

    case "search_client_jobs": {
      const since = args.since ?? "2025-01-01";
      const idfMatches = DATA.visits.filter((v) => refs.includes(v.clientRef) && (v.startedAt ?? v.requestedAt ?? "") >= since);
      const lyMatches = DATA.jobSheets.filter((j) => refs.includes(j.clientRef) && j.visitDate >= since);
      const rows: AgentToolRow[] = [
        ...idfMatches.map((v) => ({
          rowId: v.id,
          file: "interventions_idf",
          branch: "Gennevilliers" as const,
          date: (v.startedAt ?? v.requestedAt ?? "").slice(0, 10),
          label: `${v.type === "revisite" ? "return visit" : "repair call"} · ${v.result === "resolu" ? "resolved" : v.result === "piece_a_commander" ? "part to order" : (v.result ?? v.status ?? "?")} · ${v.siteMin ?? "?"} min · eq ${v.equipmentId ?? "?"}`,
          quote: translateSourceText(v.report),
          fields: {
            clientRef: v.clientRef,
            equipmentId: v.equipmentId,
            type: v.type && term(v.type),
            siteMin: v.siteMin,
            partsUsed: v.partsUsed.map((p) => `${p.ref}x${p.qty}`).join(",") || null,
          },
        })),
        ...lyMatches.map((j) => ({
          rowId: j.id,
          file: "interventions_lyon",
          branch: "Vénissieux" as const,
          date: j.visitDate,
          label: `${j.type ?? "?"} · ${j.result === "resolu" ? "resolved" : (j.result ?? j.status ?? "?")} · ${j.durationRaw ?? "?"} (${j.siteMin ?? "?"} min) · mat ${j.material ?? "?"}`,
          quote: translateSourceText(j.observations),
          fields: {
            clientRef: j.clientRef,
            material: j.material,
            type: j.type && term(j.type),
            techInitials: j.techInitials,
            siteMin: j.siteMin,
            partsUsed: j.partsUsed.map((p) => `${p.ref}x${p.qty}`).join(",") || null,
          },
        })),
      ].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")).slice(0, 30);
      return {
        tool,
        system: lyMatches.length ? "lyon_sheets" : "paris_field",
        branch: lyMatches.length && !idfMatches.length ? "Vénissieux" : idfMatches.length && !lyMatches.length ? "Gennevilliers" : "Shared",
        rows,
        found: `Found ${rows.length} historical job(s) since ${since} (${idfMatches.length} Paris, ${lyMatches.length} Lyon).`,
      };
    }

    case "get_invoices":
    case "search_client_invoices": {
      const since = args.since ?? "2025-01-01";
      const matches = DATA.invoices.filter((inv) => {
        if (scope && !scope.has(inv.clientRef)) return false;
        if (refs.length && refs.includes(inv.clientRef)) return inv.date >= since || inv.id === args.invoiceId || inv.visitId === args.visitId;
        if (args.invoiceId && inv.id === args.invoiceId) return true;
        if (args.visitId && inv.visitId === args.visitId) return true;
        return false;
      }).sort((a, b) => {
        if (args.invoiceId) {
          if (a.id === args.invoiceId) return -1;
          if (b.id === args.invoiceId) return 1;
        }
        return b.date.localeCompare(a.date);
      });

      const rows: AgentToolRow[] = matches.slice(0, 30).map((inv) => ({
        rowId: inv.id,
        file: inv.file,
        branch: inv.branch,
        date: inv.date,
        label: `${(inv.nature ?? "INTERVENTION").toUpperCase() === "CONTRAT" ? "CONTRACT" : "SERVICE"} · ${inv.totalHt !== null ? eurEn(inv.totalHt) + " excl. VAT" : "?"} (${inv.totalTtc !== null ? eurEn(inv.totalTtc) + " incl. VAT" : "?"}) · ${inv.paidDate ? `PAID ${enDate(inv.paidDate)}` : "UNPAID"} · due ${enDate(inv.dueDate)} · reminders=${inv.reminders ?? 0}`,
        quote: inv.visitId ? `Linked visit ${inv.visitId}` : "Annual contract invoice",
        fields: {
          clientRef: inv.clientRef,
          nature: inv.nature && term(inv.nature),
          visitId: inv.visitId,
          contractId: inv.contractId,
          totalHt: inv.totalHt,
          totalTtc: inv.totalTtc,
          dueDate: inv.dueDate,
          paidDate: inv.paidDate,
          reminders: inv.reminders,
        },
      }));
      const branch: Agency | "Shared" = matches.length && matches.every((m) => m.branch === matches[0].branch) ? matches[0].branch : "Shared";
      const serviceInvs = matches.filter((m) => (m.nature ?? "").toUpperCase() !== "CONTRAT");
      const unpaidList = serviceInvs.filter((m) => !m.paidDate).map((m) => m.id);
      const paidList = serviceInvs.filter((m) => !!m.paidDate).map((m) => m.id);
      const found = rows.length === 0
        ? (args.visitId ? `No invoice yet in the export for ${args.visitId}.` : "No matching invoices in the export.")
        : `${rows.length} invoice(s) found: ${serviceInvs.length} service invoice(s) (${unpaidList.length} unpaid: ${unpaidList.join(", ") || "none"}; ${paidList.length} paid: ${paidList.join(", ") || "none"}). Inspect job sheets for all service invoices.`;
      return { tool, system: "finance", branch, rows, found };
    }

    case "get_contract": {
      const cts = DATA.contracts.filter((c) => refs.includes(c.client_ref));
      const eqs = DATA.equipment.filter((e) =>
        (!scope || scope.has(e.client_ref)) &&
        ((args.equipmentId && e.equipement_id === args.equipmentId) || (refs.includes(e.client_ref) && !args.equipmentId)),
      );
      const rows: AgentToolRow[] = [
        ...cts.map((c) => ({
          rowId: c.contrat_id,
          file: "contrats_maintenance",
          branch: "Shared" as const,
          date: c.date_debut ?? undefined,
          label: `Contract ${c.formule} (${c.statut === "actif" ? "active" : c.statut}) · ${c.prix_annuel_ht !== null ? eurEn(c.prix_annuel_ht) + " excl. VAT/yr" : ""} · ${c.nb_equipements ?? "?"} machines · ${c.reconduction === "expresse" ? "express renewal" : (c.reconduction ?? "")}`,
          quote: `Start ${enDate(c.date_debut)}, end ${c.date_fin ? enDate(c.date_fin) : "ongoing"}, renewed ${c.dernier_renouvellement ? enDate(c.dernier_renouvellement) : "never"}`,
          fields: {
            clientRef: c.client_ref,
            plan: c.formule,
            status: c.statut && term(c.statut),
            active: c.statut === "actif",
            dateStart: c.date_debut,
            dateEnd: c.date_fin,
            nbEquipments: c.nb_equipements,
          },
        })),
        ...eqs.slice(0, 15).map((e) => ({
          rowId: e.equipement_id,
          file: "parc_equipements",
          branch: e.agence,
          date: e.date_mise_en_service ?? undefined,
          label: `${e.type} · ${e.marque} ${e.modele ?? ""} · loc: ${e.localisation ?? "?"} · contract ${e.contrat_id ?? "none"}`,
          quote: `Commissioned ${enDate(e.date_mise_en_service)} · contract ${e.contrat_id ?? "none"}`,
          fields: {
            clientRef: e.client_ref,
            brand: e.marque,
            type: e.type,
            commissioned: e.date_mise_en_service,
            contractId: e.contrat_id,
            location: e.localisation,
          },
        })),
      ];
      return {
        tool,
        system: "contracts",
        branch: "Shared",
        rows,
        found: `${cts.length} contract(s) and ${eqs.length} machine(s) in parc_equipements.`,
      };
    }

    case "get_calls": {
      const since = args.since ?? "2026-11-01";
      const matches = DATA.calls.filter((c) => refs.includes(c.clientRef) && c.at >= since);
      const rows: AgentToolRow[] = matches.map((c) => ({
        rowId: c.at, // Exact appels_aircall.date_heure in brevane.db
        file: "appels_aircall",
        branch: c.queue?.includes("Lyon") ? "Vénissieux" : "Shared",
        date: c.at.slice(0, 10),
        label: `${enDate(c.at)} ${c.at.slice(11, 16)} · ${c.queue ?? "SAV"} · ${c.answered ? `answered (${c.durationSec}s)` : `UNANSWERED after ${c.waitSec}s`} · ${translateSourceText(c.reason) || ""}`,
        quote: c.note ? translateSourceText(c.note) : (c.answered ? "Answered" : `Unanswered call after ${c.waitSec} s (${translateSourceText(c.reason) || "follow-up"})`),
        fields: {
          clientRef: c.clientRef,
          at: c.at,
          answered: c.answered,
          waitSec: c.waitSec,
          reason: c.reason,
        },
      }));
      const missed = matches.filter((c) => !c.answered).length;
      return {
        tool,
        system: "aircall",
        branch: "Shared",
        rows,
        found: rows.length ? `${rows.length} recent call(s) (${missed} unanswered).` : "No recent calls since Nov 1.",
      };
    }

    case "get_emails": {
      const entry = contextCaseId ? resolveCaseEntry(contextCaseId) : null;
      const invId = args.invoiceId ?? entry?.invoiceId;
      const invSet = new Set(
        DATA.invoices.filter((i) => (!scope || scope.has(i.clientRef)) && refs.includes(i.clientRef)).map((i) => i.id),
      );
      if (invId && (!scope || !INVOICE_BY_ID.has(invId) || scope.has(INVOICE_BY_ID.get(invId)!.clientRef))) {
        invSet.add(invId);
      }
      const matches = DATA.emails.filter((e) =>
        (entry?.emailId && e.id === entry.emailId) ||
        invSet.has(e.matchedRef) ||
        refs.includes(e.matchedRef),
      );
      const rows: AgentToolRow[] = matches.map((e) => ({
        rowId: e.id,
        file: "courriels",
        branch: "Shared",
        date: e.date.slice(0, 10),
        label: `[${e.mailbox ?? "mail"}] ${translateSourceText(e.subject) || "(no subject)"}`,
        quote: translateSourceText(e.body),
        fields: {
          mailbox: e.mailbox,
          date: e.date,
          matchedRef: e.matchedRef,
        },
      }));
      return {
        tool,
        system: "emails",
        branch: "Shared",
        rows,
        found: rows.length ? `${rows.length} email(s) found in shared mailboxes.` : "No matching emails in shared mailboxes.",
      };
    }

    case "get_stock_and_vans": {
      const ref = args.partRef?.toUpperCase();
      const s = ref ? DATA.stock[ref] : undefined;
      const rows: AgentToolRow[] = [];
      if (ref && s) {
        rows.push({
          rowId: ref,
          file: "stock_magasins",
          branch: "Shared",
          label: `Warehouse stock ${ref}: Paris (Gennevilliers) = ${s.Gennevilliers}, Lyon (Vénissieux) = ${s["Vénissieux"]}`,
          quote: `Gennevilliers=${s.Gennevilliers}, Vénissieux=${s["Vénissieux"]}, threshold=${s.threshold}`,
          fields: {
            Gennevilliers: s.Gennevilliers,
            "Vénissieux": s["Vénissieux"],
            threshold: s.threshold,
          },
        });
      }
      if (ref && args.technicianId) {
        const vanQty = DATA.vans[args.technicianId]?.[ref] ?? 0;
        rows.push({
          rowId: ref,
          file: "stock_vehicules",
          branch: "Shared",
          label: `Van stock for ${args.technicianId}: ${vanQty} unit(s) of ${ref}`,
          quote: `quantity=${vanQty}`,
          fields: { technicianId: args.technicianId, partRef: ref, vanQty },
        });
      }
      return {
        tool,
        system: "stock",
        branch: "Shared",
        rows,
        found: rows.length ? `Checked warehouse${args.technicianId ? " & van" : ""} stock for ${ref}.` : `No stock record found for ${ref ?? "missing ref"}.`,
      };
    }

    case "get_prices": {
      const rows: AgentToolRow[] = [];
      if (args.partRef) {
        const p = PRICE_BY_REF.get(args.partRef.toUpperCase());
        if (p) {
          rows.push({
            rowId: p.ref,
            file: "catalogue_pieces",
            branch: "Shared",
            label: `${p.label} (${p.family}, ${p.brand ?? "Universal"}): buy ${p.buyHt !== null ? eurEn(p.buyHt) : "?"} excl. VAT, sell ${p.sellHt !== null ? eurEn(p.sellHt) : "?"} excl. VAT`,
            quote: `sellHt=${p.sellHt} EUR excl. VAT, buyHt=${p.buyHt} EUR excl. VAT`,
            fields: { ref: p.ref, label: p.label, family: p.family, brand: p.brand, buyHt: p.buyHt, sellHt: p.sellHt },
          });
        }
      }
      const agencies: Agency[] = args.agency ? [args.agency] : ["Gennevilliers", "Vénissieux"];
      rows.push({
        rowId: "grille_tarifaire_2026.md",
        file: "grille_tarifaire_2026",
        branch: agencies.length === 1 ? agencies[0] : "Shared",
        label: agencies.map((ag) => `${ag === "Gennevilliers" ? "Paris (Île-de-France)" : "Lyon"}: travel ${eurEn(RATES[ag].travel)} excl. VAT, labour ${eurEn(RATES[ag].hour)} excl. VAT/h (1h min, 0.5h steps)`).join(" | "),
        quote: "IDF travel €79.00 excl. VAT, labour €92.00 excl. VAT/h; Lyon travel €69.00 excl. VAT, labour €86.00 excl. VAT/h",
        fields: { idfTravel: RATES.Gennevilliers.travel, idfHour: RATES.Gennevilliers.hour, lyTravel: RATES["Vénissieux"].travel, lyHour: RATES["Vénissieux"].hour },
      });
      return { tool, system: "catalogue", branch: args.agency ?? "Shared", rows, found: `Loaded ${rows.length} price/rate row(s).` };
    }

    case "get_company_rules": {
      const rows: AgentToolRow[] = [
        {
          rowId: "conditions_contrats_2026.md",
          file: "conditions_contrats_2026",
          branch: "Shared",
          label: "Plans: Essentiel (travel included; labour & parts billed), Confort (travel & labour included; parts billed), Premium (travel, labour & parts included on covered equipment). Return visits (revisite/RETOUR): return travel is never billed; return labour is billed only to out-of-contract customers; parts follow the plan. Customer absent: out-of-contract pays travel, contract pays nothing. Accounting cut-off: a report unbilled 6 weeks (42 days) after the visit is never invoiced (e.g. 23 Nov 2026 -> " + enDate(addDays("2026-11-23", 42)) + ").",
          quote: "Essentiel=travel; Confort=travel+labour; Premium=travel+labour+parts. Return travel=0; return labour billed only out-of-contract. 6-week (42d) billing cut-off.",
        },
        {
          rowId: "procedure_depannage_2019.md",
          file: "procedure_depannage_2019",
          branch: "Shared",
          label: "Duplicate return visit: if same part was already fitted and resolved, confirm with client before cancelling.",
          quote: "Always confirm with client before cancelling a planned return.",
        },
        {
          rowId: "garanties_fabricants.md",
          file: "garanties_fabricants",
          branch: "Shared",
          label: `Manufacturer warranty: ${Object.entries(WARRANTY_MONTHS).map(([b, m]) => `${b} ${m}m`).join(", ")}; consumables excluded; claim within ${WARRANTY_CLAIM_DAYS} days for buy price + ${eurEn(WARRANTY_LABOUR_HT)} excl. VAT.`,
          quote: `Claim deadline = +${WARRANTY_CLAIM_DAYS} days; labour allowance = ${eurEn(WARRANTY_LABOUR_HT)} excl. VAT.`,
        },
      ];
      return { tool, system: "rules", branch: "Shared", rows, found: "Loaded official company rules (contracts, cut-off, dispatch, warranties)." };
    }

    case "get_customer_links": {
      const rows: AgentToolRow[] = [];
      for (const link of DATA.siretLinks) {
        if (refs.includes(link.idfClient) || refs.includes(link.lyonClient)) {
          const targetId = refs.includes(link.idfClient) ? link.idfClient : link.lyonClient;
          rows.push({
            rowId: targetId,
            file: "clients_idf_sellsy+clients_lyon_ebp",
            branch: "Shared",
            label: `Same SIRET (${link.siretTag}) links Paris ${link.idfClient} (${link.idfStatus}) <-> Lyon ${link.lyonClient} (active=${link.lyonActive === "Oui" ? "Yes" : link.lyonActive})`,
            quote: `${link.name}: Paris=${link.idfStatus}, Lyon=${link.lyonActive}`,
            fields: {
              idfClient: link.idfClient,
              lyonClient: link.lyonClient,
              idfStatus: term(link.idfStatus),
              lyonActive: term(link.lyonActive),
            },
          });
        }
      }
      for (const ref of refs) {
        const meta = DATA.clients[ref];
        if (meta) {
          rows.push({
            rowId: ref,
            file: meta.source,
            branch: meta.source === "clients_idf_sellsy" ? "Gennevilliers" : "Vénissieux",
            label: `${meta.name} (${meta.city ?? "?"}) · active: ${meta.active ? "Yes" : "No"}`,
            quote: `${meta.source}: active=${meta.active}`,
            fields: { active: meta.active, status: meta.status, source: meta.source },
          });
        }
      }
      if (args.initials) {
        const init = args.initials.toUpperCase();
        for (const s of DATA.staff.filter((x) => x.initials.toUpperCase() === init)) {
          rows.push({
            rowId: s.id,
            file: "salaries",
            branch: s.site,
            label: `Initials ${s.initials} -> ${s.id} ${s.name} (${s.site} · ${s.role})`,
            quote: `${s.id} ${s.name} (${s.site})`,
            fields: { id: s.id, initials: s.initials, site: s.site, role: s.role },
          });
        }
      }
      if (contextCaseId) {
        for (const ans of getHumanAnswersForCase(contextCaseId)) {
          // Stored human memory attached as note; never masqueraded as a DB rowId.
          rows.push({
            rowId: contextCaseId,
            file: "human_memory",
            branch: "Shared",
            date: ans.when.slice(0, 10),
            label: `Human answer (${ans.who} at ${ans.when}): Q="${ans.question}" -> A="${ans.answer}"`,
            quote: ans.answer,
            fields: { questionId: ans.questionId, who: ans.who, when: ans.when, answer: ans.answer },
          });
        }
      }
      return {
        tool,
        system: "crm",
        branch: "Shared",
        rows,
        found: rows.length ? `Found ${rows.length} CRM/staff/memory link(s).` : "No cross-branch CRM or initial collisions.",
      };
    }
  }
}
