// Read-only investigation tools over the Brévane data slice and company rules.
import { z } from "zod";
import { addDays, eur, RATES, WARRANTY_CLAIM_DAYS, WARRANTY_LABOUR_HT, WARRANTY_MONTHS } from "../rules.ts";
import type { Agency } from "../types.ts";
import {
  CASE_BY_ID,
  DATA,
  linkedClientRefs,
  PLAN_BY_ID,
  PRICE_BY_REF,
  STAFF_BY_ID,
} from "./data.ts";
import { getHumanAnswersForCase } from "./memory.ts";
import type { AgentSystem, AgentToolName, AgentToolRow } from "./types.ts";

export type ToolExecOutput = {
  tool: AgentToolName;
  system: AgentSystem;
  branch: Agency | "Shared";
  rows: AgentToolRow[];
  found: string;
};

export const ToolArgsSchema = z.object({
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

export const TOOL_SPECS: { name: AgentToolName; system: AgentSystem; description: string; params: string }[] = [
  { name: "get_plan", system: "planning", description: "Read scheduled jobs (Dec 1-5) and detect technician slot clashes.", params: "{ caseId?, clientRef?, technicianId? }" },
  { name: "get_visits", system: "paris_field", description: "Read Paris/IDF field app interventions (interventions_idf).", params: "{ clientRef, since? }" },
  { name: "get_job_sheets", system: "lyon_sheets", description: "Read Lyon paper job sheets typed into Excel (interventions_lyon + pieces_utilisees).", params: "{ clientRef?, visitId?, since? }" },
  { name: "get_invoices", system: "finance", description: "Read Sage 100 (Paris) and EBP (Lyon) invoices; verify whether a visit was invoiced.", params: "{ clientRef?, invoiceId?, visitId? }" },
  { name: "get_contract", system: "contracts", description: "Read maintenance contracts (Essentiel/Confort/Premium) and equipment park (parc_equipements).", params: "{ clientRef, equipmentId? }" },
  { name: "get_calls", system: "aircall", description: "Read Aircall phone logs including missed/unanswered customer follow-ups.", params: "{ clientRef, since? }" },
  { name: "get_emails", system: "emails", description: "Read shared mailbox emails (disputes, credit note requests, SAV threads).", params: "{ clientRef?, invoiceId? }" },
  { name: "get_stock_and_vans", system: "stock", description: "Check Paris/Lyon warehouse stock and technician van stock for a part ref.", params: "{ partRef, technicianId? }" },
  { name: "get_prices", system: "catalogue", description: "Check part buy/sell prices in catalogue_pieces and 2026 rate cards.", params: "{ partRef?, agency? }" },
  { name: "get_company_rules", system: "rules", description: "Read official company rules: return-visit billing, contract cover, 6-week cut-off, warranty.", params: "{ topic? }" },
  { name: "get_customer_links", system: "crm", description: "Cross-check Sellsy (Paris) vs EBP (Lyon) via SIRET, disambiguate 3-letter staff initials, and read stored human answers.", params: "{ clientRef?, initials?, caseId? }" },
];

function resolveRefs(args: ToolArgs): string[] {
  if (args.clientRef) return linkedClientRefs(args.clientRef);
  if (args.caseId) {
    const c = CASE_BY_ID.get(args.caseId);
    if (c) return linkedClientRefs(c.clientRef);
  }
  return [];
}

export function executeTool(tool: AgentToolName, rawArgs: ToolArgs, contextCaseId?: string): ToolExecOutput {
  const args = ToolArgsSchema.parse(rawArgs);
  const refs = resolveRefs({ ...args, caseId: args.caseId ?? contextCaseId });

  switch (tool) {
    case "get_plan": {
      const targetPlan = args.caseId ? PLAN_BY_ID.get(args.caseId) : undefined;
      const matches = DATA.plans.filter((p) => {
        if (args.caseId && p.planif_id === args.caseId) return true;
        if (refs.length && refs.includes(p.client_ref) && !args.caseId) return true;
        if (args.technicianId && p.technicien === args.technicianId) return true;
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
          label: `${p.date_prevue} ${p.creneau_prevu} · ${p.type} (${p.priorite}, ${p.statut}) · tech ${p.technicien}${tech ? ` (${tech.name})` : ""}`,
          quote: p.notes_dispatch ?? undefined,
          fields: {
            clientRef: p.client_ref,
            equipmentId: p.equipement_id,
            partRef: p.piece_attendue,
            originVisit: p.intervention_origine,
            techId: p.technicien,
            slot: p.creneau_prevu,
            status: p.statut,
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
      const since = args.since ?? "2026-09-01";
      const matches = DATA.visits.filter((v) =>
        (refs.includes(v.clientRef) || (args.visitId && v.id === args.visitId)) &&
        ((v.startedAt ?? v.requestedAt ?? "") >= since || v.id === args.visitId),
      );
      const rows: AgentToolRow[] = matches.map((v) => ({
        rowId: v.id,
        file: "interventions_idf",
        branch: "Gennevilliers",
        date: (v.startedAt ?? v.requestedAt ?? "").slice(0, 10),
        label: `${v.type} · ${v.result ?? v.status ?? "unknown"} · ${v.siteMin ?? "?"} min · tech ${v.tech ?? "?"}`,
        quote: v.report,
        fields: {
          clientRef: v.clientRef,
          equipmentId: v.equipmentId,
          result: v.result,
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
      const since = args.since ?? "2026-09-01";
      const matches = DATA.jobSheets.filter((j) =>
        (args.visitId && j.id === args.visitId) ||
        (refs.includes(j.clientRef) && (j.visitDate >= since || j.id === args.visitId)),
      );
      const rows: AgentToolRow[] = matches.map((j) => ({
        rowId: j.id,
        file: "interventions_lyon",
        branch: "Vénissieux",
        date: j.visitDate,
        label: `${j.type ?? "?"} · ${j.result ?? j.status ?? "?"} · ${j.durationRaw ?? "?"} · tech ${j.techInitials ?? "?"} · typed ${j.typedAt || "?"}`,
        quote: j.observations,
        fields: {
          clientRef: j.clientRef,
          material: j.material,
          techInitials: j.techInitials,
          siteMin: j.siteMin,
          typedAt: j.typedAt,
          result: j.result,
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

    case "get_invoices": {
      const matches = DATA.invoices.filter((inv) => {
        if (args.invoiceId && inv.id === args.invoiceId) return true;
        if (args.visitId && inv.visitId === args.visitId) return true;
        if (refs.length && refs.includes(inv.clientRef) && !args.invoiceId && !args.visitId) return true;
        return false;
      });
      const rows: AgentToolRow[] = matches.map((inv) => ({
        rowId: inv.id,
        file: inv.file,
        branch: inv.branch,
        date: inv.date,
        label: `${inv.nature ?? "INVOICE"} · ${inv.totalHt !== null ? eur(inv.totalHt) + " HT" : "?"} · ${inv.paidDate ? `paid ${inv.paidDate}` : "UNPAID"}`,
        quote: inv.visitId ? `Linked visit ${inv.visitId}` : "No linked visit ref",
        fields: {
          clientRef: inv.clientRef,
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
      const found = rows.length === 0
        ? (args.visitId ? `No invoice yet in the export for ${args.visitId}.` : "No matching invoices in the export.")
        : `${rows.length} invoice(s) found (${rows.filter((r) => r.fields?.paidDate === null).length} unpaid).`;
      return { tool, system: "finance", branch, rows, found };
    }

    case "get_contract": {
      const cts = DATA.contracts.filter((c) => refs.includes(c.client_ref));
      const eqs = DATA.equipment.filter((e) =>
        (args.equipmentId && e.equipement_id === args.equipmentId) ||
        (refs.includes(e.client_ref) && !args.equipmentId),
      );
      const rows: AgentToolRow[] = [
        ...cts.map((c) => ({
          rowId: c.contrat_id,
          file: "contrats_maintenance",
          branch: "Shared" as const,
          date: c.date_debut ?? undefined,
          label: `Contract ${c.formule} (${c.statut}) · ${c.prix_annuel_ht !== null ? eur(c.prix_annuel_ht) + "/yr" : ""} · ${c.reconduction ?? ""}`,
          quote: `Start ${c.date_debut ?? "?"}, end ${c.date_fin ?? "ongoing"}, renewed ${c.dernier_renouvellement ?? "never"}`,
          fields: {
            clientRef: c.client_ref,
            plan: c.formule,
            status: c.statut,
            active: c.statut === "actif",
            dateEnd: c.date_fin,
          },
        })),
        ...eqs.slice(0, 10).map((e) => ({
          rowId: e.equipement_id,
          file: "parc_equipements",
          branch: e.agence,
          date: e.date_mise_en_service ?? undefined,
          label: `${e.type} · ${e.marque} ${e.modele ?? ""} · loc: ${e.localisation ?? "?"}`,
          quote: `Commissioned ${e.date_mise_en_service ?? "unknown"} · contract ${e.contrat_id ?? "none"}`,
          fields: {
            clientRef: e.client_ref,
            brand: e.marque,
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
        rowId: c.id,
        file: "appels_aircall",
        branch: c.queue?.includes("Lyon") ? "Vénissieux" : "Shared",
        date: c.at.slice(0, 10),
        label: `${c.at} · ${c.queue ?? "SAV"} · ${c.answered ? `answered (${c.durationSec}s)` : `UNANSWERED after ${c.waitSec}s`} · ${c.reason ?? ""}`,
        quote: c.note ?? (c.answered ? "Answered" : `Unanswered call after ${c.waitSec} s (${c.reason ?? "follow-up"})`),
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
      const invId = args.invoiceId;
      const matches = DATA.emails.filter((e) =>
        (invId && (e.matchedRef === invId || (e.subject ?? "").includes(invId) || e.body.includes(invId))) ||
        refs.includes(e.matchedRef),
      );
      const rows: AgentToolRow[] = matches.map((e) => ({
        rowId: e.id,
        file: "courriels",
        branch: "Shared",
        date: e.date.slice(0, 10),
        label: `[${e.mailbox ?? "mail"}] ${e.subject ?? "(no subject)"}`,
        quote: e.body,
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
          rowId: `${args.technicianId}/${ref}`,
          file: "stock_vehicules",
          branch: "Shared",
          label: `Van stock for ${args.technicianId}: ${vanQty} unit(s) of ${ref}`,
          quote: `quantite=${vanQty}`,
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
            label: `${p.label} (${p.family}, ${p.brand ?? "Universal"}): buy ${p.buyHt !== null ? eur(p.buyHt) : "?"} HT, sell ${p.sellHt !== null ? eur(p.sellHt) : "?"} HT`,
            quote: `sellHt=${p.sellHt} EUR, buyHt=${p.buyHt} EUR`,
            fields: { ref: p.ref, label: p.label, family: p.family, brand: p.brand, buyHt: p.buyHt, sellHt: p.sellHt },
          });
        }
      }
      const agencies: Agency[] = args.agency ? [args.agency] : ["Gennevilliers", "Vénissieux"];
      for (const ag of agencies) {
        const r = RATES[ag];
        rows.push({
          rowId: `RATE-2026-${ag === "Gennevilliers" ? "IDF" : "LY"}`,
          file: "grille_tarifaire_2026",
          branch: ag,
          label: `2026 Rate Card (${r.label}): travel ${eur(r.travel)} HT, labour ${eur(r.hour)} HT/h (1h min, 0.5h steps)`,
          quote: `travel=${r.travel}, hour=${r.hour}`,
          fields: { agency: ag, travelHt: r.travel, hourHt: r.hour },
        });
      }
      return { tool, system: "catalogue", branch: args.agency ?? "Shared", rows, found: `Loaded ${rows.length} price/rate row(s).` };
    }

    case "get_company_rules": {
      const rows: AgentToolRow[] = [
        {
          rowId: "RULE-RETURN-LABOUR",
          file: "conditions_contrats_2026",
          branch: "Shared",
          label: "Return visits: travel is NEVER billed again; return labour is ONLY billed to out-of-contract customers; parts follow plan (Essentiel/Confort bill parts, Premium includes parts).",
          quote: "Return travel=0, return labour=0 under any active contract, Essentiel covers travel only on initial visit.",
        },
        {
          rowId: "RULE-CONTRACT-COVER",
          file: "conditions_contrats_2026",
          branch: "Shared",
          label: "Contract tiers: Essentiel (travel covered; labour & parts billed), Confort (travel & labour covered; parts billed), Premium (travel, labour & parts covered).",
          quote: "Essentiel=travel; Confort=travel+labour; Premium=travel+labour+parts.",
        },
        {
          rowId: "RULE-CUTOFF-6WEEKS",
          file: "conditions_contrats_2026",
          branch: "Shared",
          label: "Accounting 6-week cut-off: a service report not invoiced within 6 weeks (42 days) of the visit is never invoiced.",
          quote: `6 weeks (42 days) from visit date (e.g. 2026-11-23 -> ${addDays("2026-11-23", 42)}).`,
        },
        {
          rowId: "RULE-ALREADY-DONE",
          file: "procedure_depannage_2019",
          branch: "Shared",
          label: "Duplicate return visit: if same part was already fitted and resolved, confirm with client before cancelling.",
          quote: "Always confirm with client before cancelling a planned return.",
        },
        {
          rowId: "RULE-WARRANTY-60D",
          file: "garanties_fabricants",
          branch: "Shared",
          label: `Manufacturer warranty: ${Object.entries(WARRANTY_MONTHS).map(([b, m]) => `${b} ${m}m`).join(", ")}; consumables excluded; claim within ${WARRANTY_CLAIM_DAYS} days for buy price + ${WARRANTY_LABOUR_HT} EUR HT.`,
          quote: `Claim deadline = +${WARRANTY_CLAIM_DAYS} days; labour allowance = ${WARRANTY_LABOUR_HT} EUR HT.`,
        },
      ];
      return { tool, system: "rules", branch: "Shared", rows, found: "Loaded 5 company policy & contract rules." };
    }

    case "get_customer_links": {
      const rows: AgentToolRow[] = [];
      for (const link of DATA.siretLinks) {
        if (!refs.length || refs.includes(link.idfClient) || refs.includes(link.lyonClient)) {
          rows.push({
            rowId: `SIRET-${link.siretHash}`,
            file: "clients_idf_sellsy+clients_lyon_ebp",
            branch: "Shared",
            label: `Same SIRET (${link.siretTag}) links Paris ${link.idfClient} (${link.idfStatus}) <-> Lyon ${link.lyonClient} (Actif=${link.lyonActive})`,
            quote: `${link.name}: Paris=${link.idfStatus}, Lyon=${link.lyonActive}`,
            fields: {
              idfClient: link.idfClient,
              lyonClient: link.lyonClient,
              idfStatus: link.idfStatus,
              lyonActive: link.lyonActive,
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
            label: `${meta.name} (${meta.city ?? "?"}) · status: ${meta.status}`,
            quote: `${meta.source}: active=${meta.active}`,
            fields: { active: meta.active, status: meta.status, source: meta.source },
          });
        }
      }
      if (args.initials) {
        const init = args.initials.toUpperCase();
        const staffMatches = DATA.staff.filter((s) => s.initials.toUpperCase() === init);
        for (const s of staffMatches) {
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
      const cid = args.caseId ?? contextCaseId;
      if (cid) {
        for (const ans of getHumanAnswersForCase(cid)) {
          rows.push({
            rowId: `HUMAN-${ans.questionId}`,
            file: "human_memory",
            branch: "Shared",
            date: ans.at.slice(0, 10),
            label: `Human resolution for ${ans.questionId}: "${ans.answer}"`,
            quote: ans.answer,
            fields: { questionId: ans.questionId, answer: ans.answer },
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
