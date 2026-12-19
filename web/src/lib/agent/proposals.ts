// Deterministic cross-branch case analyzer and signed proposal builder.
// Every action passes through `rules.ts` (pricing, contract cover, warranty, cut-off) and `sign.ts` (HMAC).
import {
  addDays,
  eur,
  priceVisit,
  RULES,
  stockStatus,
  warranty,
  type CataloguePart,
  type ProposalDraft,
} from "../rules.ts";
import { proposalId, signProposal } from "../sign.ts";
import { defaults, invoiceOwner, type Settings } from "../settings.ts";
import type { Agency, Evidence, Proposal } from "../types.ts";
import {
  CASE_BY_ID,
  DATA,
  linkedClientRefs,
  PLAN_BY_ID,
  PRICE_BY_REF,
  type SliceContract,
  type SliceEquipment,
  type SliceInvoice,
  type SliceJobSheet,
  type SlicePlan,
  type SliceVisit,
} from "./data.ts";
import { getHumanAnswersForCase } from "./memory.ts";
import type { AgentClaim, AgentQuestion, AgentToolRow } from "./types.ts";

const CUTOFF_DAYS = 42; // Accounting cut-off rule: 6 weeks after visit date.
const REF_RE = /\b([A-Z]{2,12}-(?:[A-Z]{2,10}-)?\d{2,8})\b/g;

export type CaseAnalysis = {
  caseId: string;
  contradiction: boolean;
  headline: string;
  story: string;
  claims: AgentClaim[];
  proposals: Proposal[];
  question?: AgentQuestion;
};

function toCataloguePart(ref: string): CataloguePart | null {
  const p = PRICE_BY_REF.get(ref);
  if (!p) return null;
  const st = DATA.stock[ref];
  return {
    ref: p.ref,
    label: p.label,
    family: p.family,
    brand: p.brand,
    buyHt: p.buyHt,
    sellHt: p.sellHt,
    stock: {
      Gennevilliers: st?.Gennevilliers ?? 0,
      "Vénissieux": st?.["Vénissieux"] ?? 0,
    },
  };
}

function pickContract(refs: string[], equipmentId?: string | null): { contract: SliceContract | null; equipment: SliceEquipment | null } {
  const eq = equipmentId ? DATA.equipment.find((e) => e.equipement_id === equipmentId) ?? null : null;
  const cts = DATA.contracts.filter((c) => refs.includes(c.client_ref));
  if (!cts.length) return { contract: null, equipment: eq };
  const linked = eq?.contrat_id ? cts.find((c) => c.contrat_id === eq.contrat_id) : undefined;
  if (linked) return { contract: linked, equipment: eq };
  const sorted = [...cts].sort((a, b) => Number(b.statut === "actif") - Number(a.statut === "actif"));
  return { contract: sorted[0] ?? null, equipment: eq };
}

function extractParts(
  partsUsed: { ref: string; qty: number }[],
  text: string,
): { ref: string; label: string; qty: number; sellHt: number }[] {
  const map = new Map<string, { ref: string; label: string; qty: number; sellHt: number }>();
  for (const p of partsUsed) {
    const cat = PRICE_BY_REF.get(p.ref);
    if (!cat) continue;
    map.set(cat.ref, { ref: cat.ref, label: cat.label, qty: p.qty || 1, sellHt: cat.sellHt ?? 0 });
  }
  if (!map.size) {
    for (const m of text.matchAll(REF_RE)) {
      const cat = PRICE_BY_REF.get(m[1].toUpperCase());
      if (cat && !map.has(cat.ref)) {
        map.set(cat.ref, { ref: cat.ref, label: cat.label, qty: 1, sellHt: cat.sellHt ?? 0 });
      }
    }
  }
  return [...map.values()];
}

function signDraft(caseId: string, d: ProposalDraft, basis: unknown): Proposal {
  return signProposal({ id: proposalId(caseId, d.kind, { investigate: true, basis }), threadId: caseId, ...d });
}

function findAlreadyDone(
  plan: SlicePlan,
  refs: string[],
): { originId: string; completed: { id: string; file: string; date: string; siteMin: number | null; tech: string | null; text: string; parts: { ref: string; qty: number }[] } } | null {
  if (plan.type !== "revisite" || !plan.piece_attendue || !plan.intervention_origine) return null;
  const partRef = plan.piece_attendue;
  const originVisit = DATA.visits.find((v) => v.id === plan.intervention_origine);
  const originSheet = DATA.jobSheets.find((j) => j.id === plan.intervention_origine);
  const originStart = (originVisit?.startedAt ?? originSheet?.visitDate ?? "").slice(0, 10);
  if (!originStart) return null;

  // Check Paris visits
  for (const v of DATA.visits) {
    if (!refs.includes(v.clientRef) || v.id === plan.intervention_origine) continue;
    const vDate = (v.startedAt ?? "").slice(0, 10);
    if (!vDate || vDate < originStart || vDate >= DATA.meta.cutoff) continue;
    if (v.status !== "terminee" || v.result !== "resolu" || v.type !== "revisite") continue;
    if (v.originId && v.originId !== plan.intervention_origine) continue;
    if (plan.equipement_id && v.equipmentId && v.equipmentId !== plan.equipement_id) continue;
    if (v.partsUsed.some((p) => p.ref === partRef) || v.report.toUpperCase().includes(partRef)) {
      return {
        originId: plan.intervention_origine,
        completed: { id: v.id, file: "interventions_idf", date: vDate, siteMin: v.siteMin, tech: v.tech, text: v.report, parts: v.partsUsed },
      };
    }
  }
  // Check Lyon job sheets
  for (const j of DATA.jobSheets) {
    if (!refs.includes(j.clientRef) || j.id === plan.intervention_origine) continue;
    if (!j.visitDate || j.visitDate < originStart || j.visitDate >= DATA.meta.cutoff) continue;
    if ((j.status ?? "").toLowerCase() !== "terminee" || j.result !== "resolu" || j.type !== "RETOUR") continue;
    if (j.partsUsed.some((p) => p.ref === partRef) || j.observations.toUpperCase().includes(partRef)) {
      return {
        originId: plan.intervention_origine,
        completed: { id: j.id, file: "interventions_lyon", date: j.visitDate, siteMin: j.siteMin, tech: j.techInitials, text: j.observations, parts: j.partsUsed },
      };
    }
  }
  return null;
}

function makeEvidence(rowId: string, returnedRows: Map<string, AgentToolRow>, fallbackFile: string, fallbackQuote: string): Evidence {
  const r = returnedRows.get(rowId);
  return {
    file: r?.file ?? fallbackFile,
    rowId,
    ...(r?.date ? { date: r.date } : {}),
    quote: r?.quote ?? r?.label ?? fallbackQuote,
  };
}

function claim(id: string, text: string, rowIds: string[], returnedRows: Map<string, AgentToolRow>): AgentClaim {
  const validIds = rowIds.filter((rid) => returnedRows.has(rid));
  return {
    id,
    text,
    rowIds: validIds,
    evidence: validIds.map((rid) => makeEvidence(rid, returnedRows, "brevane.db", text)),
  };
}

export function analyzeCaseDeterministic(
  caseId: string,
  returnedRows: Map<string, AgentToolRow>,
  lang: "en" | "fr" = "en",
  settings: Settings = defaults,
): CaseAnalysis {
  const c = CASE_BY_ID.get(caseId);
  if (!c) {
    return {
      caseId,
      contradiction: false,
      headline: "Unknown case",
      story: `Case ${caseId} is not in the investigation slice.`,
      claims: [],
      proposals: [],
    };
  }

  const refs = linkedClientRefs(c.clientRef);
  const plan = PLAN_BY_ID.get(caseId);
  const answers = getHumanAnswersForCase(caseId);
  const answerMap = new Map(answers.map((a) => [a.questionId, a.answer]));
  const proposals: Proposal[] = [];
  const claims: AgentClaim[] = [];
  const storyParts: string[] = [];
  let question: AgentQuestion | undefined;

  const branchName = c.agency === "Vénissieux" ? "Lyon" : "Paris";
  const ownerDispatch = { role: "Dispatch", name: `${branchName} dispatch` };
  const billingOwnerFor = (amount: number, isDispute: boolean) =>
    invoiceOwner(settings, amount, c.agency === "Vénissieux" && isDispute, branchName);
  const ownerBilling = billingOwnerFor(0, false);
  const ownerService = { role: "Customer care", name: `${branchName} service` };
  const ownerParts = { role: "Warehouse", name: c.agency };

  // 1. Dual-SIRET link check (Paris Sellsy vs Lyon EBP)
  const siretLink = DATA.siretLinks.find((s) => refs.includes(s.idfClient) || refs.includes(s.lyonClient));
  const siretMismatch = siretLink ? siretLink.idfStatus !== (siretLink.lyonActive === "Oui" ? "actif" : "inactif") : false;
  if (siretLink && (c.category === "dual_siret" || siretMismatch)) {
    const siretRowId = `SIRET-${siretLink.siretHash}`;
    if (siretMismatch) {
      storyParts.push(
        lang === "fr"
          ? `Contradiction SIRET (${siretLink.siretTag}) : Paris Sellsy (${siretLink.idfClient}) indique « ${siretLink.idfStatus} » alors que Lyon EBP (${siretLink.lyonClient}) indique Actif = « ${siretLink.lyonActive} ».`
          : `SIRET conflict (${siretLink.siretTag}): Paris Sellsy (${siretLink.idfClient}) marks the account "${siretLink.idfStatus}", whereas Lyon EBP (${siretLink.lyonClient}) marks Actif="${siretLink.lyonActive}".`,
      );
      claims.push(claim("c-siret-mismatch", storyParts[storyParts.length - 1], [siretRowId, siretLink.idfClient, siretLink.lyonClient], returnedRows));
      const qid = `${caseId}:siret:${siretLink.siretHash}`;
      const existingAns = answerMap.get(qid);
      if (!existingAns) {
        question = {
          id: qid,
          prompt: `Which status is true for ${siretLink.name} (${siretLink.siretTag}): active in Paris (${siretLink.idfClient}) or inactive in Lyon (${siretLink.lyonClient})?`,
          options: ["Active across both branches", "Closed / inactive — stop visits"],
          impact: "Unifies Sellsy & EBP status and unlocks billing/dispatch.",
        };
      } else {
        storyParts.push(`Human confirmed SIRET status: "${existingAns}".`);
      }
    } else if (c.category === "dual_siret") {
      const unpaidLy = DATA.invoices.filter((i) => i.clientRef === siretLink.lyonClient && !i.paidDate);
      const { contract } = pickContract(refs, plan?.equipement_id);
      storyParts.push(
        `Shared SIRET (${siretLink.siretTag}) splits ${siretLink.name} across Paris Sellsy (${siretLink.idfClient}) and Lyon EBP (${siretLink.lyonClient})` +
        (contract ? ` with contract ${contract.contrat_id} (${contract.formule}, ${contract.statut})` : "") +
        (unpaidLy.length ? ` and ${unpaidLy.length} unpaid Lyon invoice(s).` : "."),
      );
      claims.push(claim("c-siret-link", storyParts[storyParts.length - 1], [siretRowId, ...(contract ? [contract.contrat_id] : []), ...unpaidLy.slice(0, 2).map((u) => u.id)], returnedRows));
      if (unpaidLy.length) {
        proposals.push(signDraft(caseId, {
          kind: "customer_message",
          title: `Reconcile ${siretLink.idfClient} / ${siretLink.lyonClient} & follow up ${unpaidLy.length} unpaid invoice(s)`,
          why: `Account split across Sellsy and EBP with ${unpaidLy.length} open balance(s). Confirm billing contact before reminder.`,
          rule: { id: "R-SIRET-LINK", text: "Unify Paris Sellsy and Lyon EBP records sharing one SIRET before sending reminders." },
          evidence: [makeEvidence(siretRowId, returnedRows, "clients_idf_sellsy+clients_lyon_ebp", siretLink.name)],
          needsApproval: true,
          owner: ownerBilling,
          message: `Bonjour, suite à la vérification de votre dossier ${siretLink.name}, merci de nous confirmer votre contact facturation pour les ${unpaidLy.length} facture(s) en attente.`,
        }, { siret: siretLink.siretHash, unpaid: unpaidLy.map((u) => u.id) }));
      }
    }
  }

  // 2. Contested Lyon invoice case
  const invTarget: SliceInvoice | undefined = DATA.invoices.find((i) => i.id === caseId);
  if (invTarget) {
    const email = DATA.emails.find((e) => e.matchedRef === invTarget.id || (e.subject ?? "").includes(invTarget.id));
    const sheet: SliceJobSheet | undefined = invTarget.visitId ? DATA.jobSheets.find((j) => j.id === invTarget.visitId) : undefined;
    const visit: SliceVisit | undefined = invTarget.visitId ? DATA.visits.find((v) => v.id === invTarget.visitId) : undefined;
    const { contract } = pickContract(refs, null);
    const kind = sheet?.type === "RETOUR" || visit?.type === "revisite" ? "revisite" : "depannage";
    const minutes = sheet?.siteMin ?? visit?.siteMin ?? 60;
    const parts = sheet
      ? extractParts(sheet.partsUsed, sheet.observations)
      : visit
        ? extractParts(visit.partsUsed, visit.report)
        : [];
    const expected = priceVisit({
      agency: invTarget.branch,
      kind,
      contract: contract ? { plan: contract.formule, active: contract.statut === "actif" } : null,
      minutes,
      parts,
      clientAbsent: Boolean(sheet?.observations.toLowerCase().includes("absent")),
    });
    const charged = invTarget.totalHt ?? 0;
    const overcharge = Math.round((charged - expected.totalHt) * 100) / 100;
    const rowEvidence: Evidence[] = [
      makeEvidence(invTarget.id, returnedRows, invTarget.file, `${eur(charged)} HT`),
      ...(sheet ? [makeEvidence(sheet.id, returnedRows, "interventions_lyon", sheet.observations)] : []),
      ...(contract ? [makeEvidence(contract.contrat_id, returnedRows, "contrats_maintenance", `${contract.formule} (${contract.statut})`)] : []),
      ...(email ? [makeEvidence(email.id, returnedRows, "courriels", email.body)] : []),
    ];

    if (overcharge > 0.01) {
      storyParts.push(
        `Lyon EBP billed ${eur(charged)} HT on ${invTarget.id}` +
        (sheet ? ` for ${sheet.type} visit ${sheet.id} (${sheet.visitDate})` : "") +
        `, contradicting active contract ${contract?.contrat_id ?? "terms"} (${contract?.formule ?? "none"}). Under 2026 rules, due amount is ${eur(expected.totalHt)} HT (overcharge: ${eur(overcharge)} HT).` +
        (email && contract?.formule === "Essentiel" && email.body.toLowerCase().includes("main d'oeuvre")
          ? " Note: the client email wrongly claims Essentiel covers labour in general, though return-visit labour is indeed waived."
          : ""),
      );
      claims.push(claim("c-overcharge", storyParts[storyParts.length - 1], [invTarget.id, ...(sheet ? [sheet.id] : []), ...(contract ? [contract.contrat_id] : []), ...(email ? [email.id] : [])], returnedRows));
      proposals.push(signDraft(caseId, {
        kind: "block_invoice",
        title: `Correct ${invTarget.id}: ${eur(expected.totalHt)} HT instead of ${eur(charged)} HT`,
        why: `Overcharged ${eur(overcharge)} HT. ${[...new Set(expected.covered)].join(". ") || "Check contract terms."}`,
        rule: RULES.invoice_block,
        evidence: rowEvidence,
        needsApproval: true,
        owner: billingOwnerFor(expected.totalHt, true),
        lines: expected.lines,
        amountHt: expected.totalHt,
      }, { inv: invTarget.id, expected: expected.totalHt }));

      proposals.push(signDraft(caseId, {
        kind: "customer_message",
        title: `Reply to dispute on ${invTarget.id}`,
        why: email ? `Customer contested ${invTarget.id} in ${email.id}.` : `Confirm adjusted balance ${eur(expected.totalHt)} HT.`,
        rule: RULES.invoice_block,
        evidence: rowEvidence,
        needsApproval: true,
        owner: ownerService,
        message: `Bonjour, après vérification de votre dossier${contract ? ` (contrat ${contract.formule} ${contract.contrat_id})` : ""} et du bon ${sheet?.id ?? ""}, le montant dû pour la facture ${invTarget.id} est de ${eur(expected.totalHt)} HT au lieu de ${eur(charged)} HT.${contract?.formule === "Essentiel" ? " Pour précision, la formule Essentiel couvre le déplacement (et la main-d'œuvre sur un retour), hors main-d'œuvre sur visite initiale." : ""} Nous préparons la régularisation. Bien cordialement, Brévane.`,
      }, { reply: invTarget.id, expected: expected.totalHt }));
    } else {
      storyParts.push(`Invoice ${invTarget.id} (${eur(charged)} HT) matches 2026 rules (${eur(expected.totalHt)} HT due).`);
      claims.push(claim("c-invoice-ok", storyParts[0], [invTarget.id, ...(contract ? [contract.contrat_id] : [])], returnedRows));
    }

    // Ambiguous technician initials check on Lyon sheet
    if (sheet?.techInitials) {
      const sameInit = DATA.staff.filter((s) => s.initials.toUpperCase() === sheet.techInitials!.toUpperCase());
      const lyonTechs = sameInit.filter((s) => s.site === "Vénissieux" && s.role.toLowerCase().includes("technicien"));
      if (lyonTechs.length > 1) {
        const qid = `${caseId}:initials:${sheet.techInitials}`;
        const ans = answerMap.get(qid);
        if (!ans) {
          question = {
            id: qid,
            prompt: `Lyon sheet ${sheet.id} is signed "${sheet.techInitials}", which matches ${lyonTechs.length} technicians (${lyonTechs.map((t) => `${t.id} ${t.name}`).join(" vs ")}). Who performed the visit?`,
            options: lyonTechs.map((t) => `${t.id} ${t.name} (${t.role})`),
            impact: "Records the exact technician ID in the audit log.",
          };
        }
      }
    }
  }

  // 3. Planned job analysis (covers all 95 returns + other_planned + clean_control)
  if (plan) {
    const already = findAlreadyDone(plan, refs);
    const { contract, equipment } = pickContract(refs, plan.equipement_id);
    const clashes = DATA.plans.filter(
      (p) => p.planif_id !== plan.planif_id && p.technicien === plan.technicien && p.date_prevue === plan.date_prevue && p.creneau_prevu === plan.creneau_prevu,
    );

    if (already) {
      const comp = already.completed;
      const existingInv = DATA.invoices.find((i) => i.visitId === comp.id);
      const missedCalls = DATA.calls.filter((ca) => refs.includes(ca.clientRef) && !ca.answered && ca.at >= comp.date);
      const partObj = plan.piece_attendue ? PRICE_BY_REF.get(plan.piece_attendue) : undefined;
      const catPart = plan.piece_attendue ? toCataloguePart(plan.piece_attendue) : null;

      storyParts.push(
        `Contradiction detected for ${plan.planif_id}: ${c.clientName} (${c.clientRef}) has a P1/return visit scheduled on ${plan.date_prevue} for ${plan.piece_attendue ?? "part"}, ` +
        `yet ${comp.file === "interventions_lyon" ? "Lyon paper sheet" : "Paris report"} ${comp.id} proves the job was already completed and resolved on ${comp.date}` +
        (comp.file === "interventions_lyon" ? ` (typed late on ${(DATA.jobSheets.find((j) => j.id === comp.id)?.typedAt) || "?"})` : "") +
        `. ` +
        (existingInv
          ? `Already invoiced on ${existingInv.id} (${eur(existingInv.totalHt ?? 0)} HT).`
          : `There is no invoice yet in the export for ${comp.id} (6-week accounting cut-off: ${addDays(comp.date, CUTOFF_DAYS)}).`) +
        (missedCalls.length ? ` Customer also placed an unanswered call on ${missedCalls[0].at} (${missedCalls[0].waitSec} s wait, ${missedCalls[0].id}).` : ""),
      );

      claims.push(claim(
        "c-already-done",
        `Origin ${already.originId} led to completed visit ${comp.id} on ${comp.date}, making ${plan.planif_id} a duplicate return.`,
        [plan.planif_id, already.originId, comp.id],
        returnedRows,
      ));

      if (existingInv) {
        claims.push(claim(
          "c-invoiced",
          `Visit ${comp.id} was already invoiced on ${existingInv.id} for ${eur(existingInv.totalHt ?? 0)} HT.`,
          [comp.id, existingInv.id],
          returnedRows,
        ));
      } else {
        claims.push(claim(
          "c-no-invoice-yet",
          `No invoice yet in the export for ${comp.id}; 6-week billing deadline is ${addDays(comp.date, CUTOFF_DAYS)}.`,
          [comp.id, "RULE-CUTOFF-6WEEKS", ...(partObj ? [partObj.ref] : []), ...(contract ? [contract.contrat_id] : [])],
          returnedRows,
        ));
      }

      if (missedCalls.length) {
        claims.push(claim(
          "c-missed-call",
          `Customer called on ${missedCalls[0].at} (${missedCalls[0].reason ?? "follow-up"}) and went unanswered after ${missedCalls[0].waitSec} s (${missedCalls[0].id}).`,
          [missedCalls[0].id],
          returnedRows,
        ));
      }

      // Proposal 1: Confirm with customer and cancel duplicate visit
      const evDone: Evidence[] = [
        makeEvidence(already.originId, returnedRows, comp.file, "Origin visit"),
        makeEvidence(comp.id, returnedRows, comp.file, comp.text),
        ...(existingInv ? [makeEvidence(existingInv.id, returnedRows, existingInv.file, `${eur(existingInv.totalHt ?? 0)} HT`)] : []),
      ];
      proposals.push(signDraft(caseId, {
        kind: "cancel_visit",
        title: `Confirm & cancel duplicate return ${plan.planif_id}`,
        why: `${partObj?.label ?? plan.piece_attendue ?? "Part"} was already fitted on ${comp.date} (${comp.id}). Confirm with customer before cancelling.`,
        rule: RULES.already_done,
        evidence: evDone,
        needsApproval: true,
        owner: ownerDispatch,
      }, { cancel: plan.planif_id, done: comp.id }));

      // Proposal 2: Draft invoice ONLY if no invoice yet in the export
      if (!existingInv) {
        const pricedParts = extractParts(comp.parts, comp.text);
        if (!pricedParts.length && partObj) {
          pricedParts.push({ ref: partObj.ref, label: partObj.label, qty: 1, sellHt: partObj.sellHt ?? 0 });
        }
        const price = priceVisit({
          agency: plan.agence,
          kind: "revisite",
          contract: contract ? { plan: contract.formule, active: contract.statut === "actif" } : null,
          minutes: comp.siteMin ?? 45,
          parts: pricedParts,
        });
        const deadline = addDays(comp.date, CUTOFF_DAYS);
        const invEv: Evidence[] = [
          makeEvidence(comp.id, returnedRows, comp.file, comp.text),
          ...(contract ? [makeEvidence(contract.contrat_id, returnedRows, "contrats_maintenance", `${contract.formule} (${contract.statut})`)] : []),
          ...(partObj ? [makeEvidence(partObj.ref, returnedRows, "catalogue_pieces", `${partObj.label}: ${eur(partObj.sellHt ?? 0)} HT`)] : []),
        ];
        proposals.push(signDraft(caseId, {
          kind: "draft_invoice",
          title: `Draft invoice for ${comp.id}: ${eur(price.totalHt)} HT (cutoff ${deadline})`,
          why: `No invoice yet in the export for ${comp.id}. ` +
            (contract?.statut === "actif"
              ? `Contract ${contract.contrat_id} (${contract.formule}): return travel & return labour are not billed; parts follow ${contract.formule}.`
              : `No active contract: return travel is waived, labour & parts billed per 2026 rate card.`) +
            ` Must be invoiced before ${deadline} (6-week rule).`,
          rule: contract ? RULES.invoice_block : RULES.invoice,
          evidence: invEv,
          needsApproval: true,
          owner: billingOwnerFor(price.totalHt, false),
          lines: price.lines,
          amountHt: price.totalHt,
        }, { draftInv: comp.id, total: price.totalHt, deadline }));
      }

      // Proposal 3: Customer callback / confirmation message
      const msgWhy = missedCalls.length
        ? `Unanswered follow-up call ${missedCalls[0].id} (${missedCalls[0].at}, ${missedCalls[0].waitSec} s wait) and pending duplicate visit ${plan.planif_id}.`
        : `Confirm equipment works following ${comp.id} before cancelling ${plan.planif_id}.`;
      const msgText = missedCalls.length
        ? `Bonjour, ici Brévane. Nous avons bien vu votre appel du ${missedCalls[0].at.slice(0, 10)} resté sans réponse et vous prions de nous excuser. Nos dossiers montrent que la réparation (${partObj?.label ?? plan.piece_attendue ?? "intervention"}) a été effectuée le ${comp.date}. Pouvez-vous nous confirmer que tout fonctionne afin d'annuler le passage prévu le ${plan.date_prevue} ? Bien cordialement, Brévane.`
        : `Bonjour, ici Brévane. Notre technicien devait repasser le ${plan.date_prevue} pour ${partObj?.label ?? "votre appareil"}. Nos dossiers indiquent que la réparation a déjà été faite le ${comp.date}. Pouvez-vous nous confirmer que tout fonctionne pour annuler ce passage ? Merci !`;

      proposals.push(signDraft(caseId, {
        kind: "customer_message",
        title: missedCalls.length ? "Prepare apology callback & cancellation check" : "Confirm repair with customer",
        why: msgWhy,
        rule: RULES.already_done,
        evidence: [
          makeEvidence(comp.id, returnedRows, comp.file, comp.text),
          ...(missedCalls.length ? [makeEvidence(missedCalls[0].id, returnedRows, "appels_aircall", missedCalls[0].at)] : []),
        ],
        needsApproval: true,
        owner: ownerService,
        message: msgText,
      }, { msg: plan.planif_id, call: missedCalls[0]?.id ?? null }));

      // Optional manufacturer warranty check
      const commIso = equipment?.date_mise_en_service && /^\d{4}-\d{2}-\d{2}$/.test(equipment.date_mise_en_service)
        ? equipment.date_mise_en_service
        : null;
      if (catPart && equipment?.marque && commIso) {
        const w = warranty(catPart, equipment.marque, commIso, comp.date);
        if (w.eligible) {
          proposals.push(signDraft(caseId, {
            kind: "warranty_claim",
            title: `File ${equipment.marque} warranty claim: ${eur(w.amountHt)} HT`,
            why: `Part ${catPart.ref} replaced inside ${equipment.marque} warranty (until ${w.until}); claim before ${w.claimBy}.`,
            rule: RULES.warranty,
            evidence: [makeEvidence(equipment.equipement_id, returnedRows, "parc_equipements", `Commissioned ${equipment.date_mise_en_service}`)],
            needsApproval: true,
            owner: { role: "Purchasing", name: "Warranty desk" },
            amountHt: w.amountHt,
          }, { warranty: comp.id, part: catPart.ref }));
        }
      }

      // Ambiguous initials check on Lyon completed sheet
      if (comp.file === "interventions_lyon" && comp.tech) {
        const matchingTechs = DATA.staff.filter(
          (s) => s.initials.toUpperCase() === comp.tech!.toUpperCase() && s.site === "Vénissieux",
        );
        if (matchingTechs.length > 1) {
          const qid = `${caseId}:initials:${comp.tech}`;
          const existingAns = answerMap.get(qid);
          if (!existingAns) {
            question = {
              id: qid,
              prompt: `Lyon sheet ${comp.id} is signed "${comp.tech}", shared by ${matchingTechs.map((t) => `${t.id} ${t.name} (${t.role})`).join(" and ")}. Who performed the job?`,
              options: matchingTechs.map((t) => `${t.id} ${t.name} (${t.role})`),
              impact: "Resolves who installed the part and which van stock to decrement.",
            };
          } else {
            storyParts.push(`Human resolved initials "${comp.tech}": ${existingAns}.`);
          }
        }
      }
    } else {
      // Not already done — check double-booked, stock across agencies, expired contract
      if (clashes.length) {
        storyParts.push(
          `Double-booking: technician ${plan.technicien} is assigned to ${clashes.length + 1} visits in ${plan.date_prevue} ${plan.creneau_prevu} (${[plan.planif_id, ...clashes.map((x) => x.planif_id)].join(", ")}).`,
        );
        claims.push(claim("c-clash", storyParts[storyParts.length - 1], [plan.planif_id, ...clashes.map((x) => x.planif_id)], returnedRows));
        proposals.push(signDraft(caseId, {
          kind: "cancel_visit",
          title: `Resolve slot clash on ${plan.date_prevue} ${plan.creneau_prevu}`,
          why: `${plan.technicien} has ${clashes.length + 1} overlapping jobs in the same slot.`,
          rule: { id: "R-CRENEAU", text: "One technician cannot execute two visits in the same 2-hour slot." },
          evidence: clashes.map((x) => makeEvidence(x.planif_id, returnedRows, "interventions_planifiees", x.creneau_prevu)),
          needsApproval: true,
          owner: ownerDispatch,
        }, { clash: plan.planif_id, others: clashes.map((x) => x.planif_id) }));
      }

      if (plan.statut === "en_attente_piece" && plan.piece_attendue) {
        const cat = toCataloguePart(plan.piece_attendue);
        const vanQty = DATA.vans[plan.technicien]?.[plan.piece_attendue] ?? 0;
        if (cat) {
          const st = stockStatus(cat, plan.agence, vanQty);
          const otherAgency: Agency = plan.agence === "Gennevilliers" ? "Vénissieux" : "Gennevilliers";
          if (st === "local") {
            storyParts.push(
              `Stock contradiction: ${plan.planif_id} is stuck "en_attente_piece" for ${cat.ref}, but ${cat.stock[plan.agence]} unit(s) sit in the ${plan.agence} warehouse.`,
            );
            claims.push(claim("c-stock-local", storyParts[storyParts.length - 1], [plan.planif_id, cat.ref], returnedRows));
            proposals.push(signDraft(caseId, {
              kind: "order_part",
              title: `Reserve ${cat.label} from ${plan.agence} stock`,
              why: `${cat.stock[plan.agence]} unit(s) available locally; unblock ${plan.planif_id}.`,
              rule: RULES.part_on_shelf,
              evidence: [makeEvidence(cat.ref, returnedRows, "stock_magasins", `${plan.agence}=${cat.stock[plan.agence]}`)],
              needsApproval: false,
              owner: ownerParts,
            }, { local: plan.planif_id, part: cat.ref }));
          } else if (st === "other_agency") {
            storyParts.push(
              `Cross-branch stock opportunity: ${plan.planif_id} is waiting in ${plan.agence} (0 in stock), while ${otherAgency} holds ${cat.stock[otherAgency]} unit(s) of ${cat.ref}.`,
            );
            claims.push(claim("c-stock-other", storyParts[storyParts.length - 1], [plan.planif_id, cat.ref], returnedRows));
            proposals.push(signDraft(caseId, {
              kind: "order_part",
              title: `Transfer ${cat.ref} from ${otherAgency} (${cat.stock[otherAgency]} in stock)`,
              why: `0 in ${plan.agence}, ${cat.stock[otherAgency]} available in ${otherAgency} warehouse.`,
              rule: RULES.part_missing,
              evidence: [makeEvidence(cat.ref, returnedRows, "stock_magasins", `${otherAgency}=${cat.stock[otherAgency]}`)],
              needsApproval: true,
              owner: ownerParts,
            }, { transfer: plan.planif_id, part: cat.ref }));
          } else if (st === "none") {
            storyParts.push(`Part ${cat.ref} is out of stock in both Paris and Lyon warehouses and in van ${plan.technicien}; supplier order required.`);
            claims.push(claim("c-stock-none", storyParts[storyParts.length - 1], [plan.planif_id, cat.ref], returnedRows));
            proposals.push(signDraft(caseId, {
              kind: "order_part",
              title: `Order ${cat.label} (${cat.ref})`,
              why: `0 in Gennevilliers, 0 in Vénissieux, 0 in van ${plan.technicien}.`,
              rule: RULES.part_missing,
              evidence: [makeEvidence(cat.ref, returnedRows, "stock_magasins", "0/0")],
              needsApproval: true,
              owner: ownerParts,
            }, { order: plan.planif_id, part: cat.ref }));
          }
        }
      }

      if (contract && !contract.statut.includes("actif") && (plan.type === "preventive" || plan.notes_dispatch?.includes(contract.contrat_id))) {
        storyParts.push(`Contract ${contract.contrat_id} (${contract.formule}) is "${contract.statut}", yet preventive/contract job ${plan.planif_id} is scheduled.`);
        claims.push(claim("c-contract-expired", storyParts[storyParts.length - 1], [plan.planif_id, contract.contrat_id], returnedRows));
        proposals.push(signDraft(caseId, {
          kind: "customer_message",
          title: `Confirm renewal of ${contract.contrat_id} before visit`,
          why: `Contract is ${contract.statut}. Confirm renewal or out-of-contract billing before ${plan.date_prevue}.`,
          rule: RULES.contract_expired,
          evidence: [makeEvidence(contract.contrat_id, returnedRows, "contrats_maintenance", contract.statut)],
          needsApproval: true,
          owner: ownerService,
          message: `Bonjour, votre contrat de maintenance ${contract.contrat_id} (${contract.formule}) n'est plus actif. Souhaitez-vous le renouveler avant notre passage du ${plan.date_prevue} ?`,
        }, { expired: plan.planif_id, ct: contract.contrat_id }));
      }
    }
  }

  const contradiction = proposals.length > 0 || claims.some((cl) => cl.id === "c-siret-mismatch") || Boolean(question);
  if (!contradiction && plan) {
    const cleanText = `Verified across planning, field reports, contracts, stock, and billing: ${plan.planif_id} (${c.clientName}) shows no cross-branch contradiction.`;
    storyParts.push(cleanText);
    claims.push(claim("c-clean", cleanText, [plan.planif_id], returnedRows));
  }

  const headline = !contradiction
    ? `Clean — no contradiction on ${caseId}`
    : proposals.length
      ? `${proposals.length} signed action(s) prepared for ${c.clientName}`
      : `Contradiction flagged for ${c.clientName}`;

  return {
    caseId,
    contradiction,
    headline,
    story: storyParts.join(" "),
    claims: claims.filter((cl) => cl.rowIds.length > 0),
    proposals,
    ...(question ? { question } : {}),
  };
}
