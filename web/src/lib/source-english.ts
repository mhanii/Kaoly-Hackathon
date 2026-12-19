// English projections of the export. Keep the source enums for business rules,
// and never translate identifiers, technician names, brands or company names.
import words from "../brevane/english.json" with { type: "json" };
import mail from "../brevane/dispute.json" with { type: "json" };
import type { PlanJob, ThreadEvent } from "./types.ts";

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
const lookup = (terms: Record<string, string>) =>
  new Map(Object.entries(terms).map(([key, value]) => [normalize(key), value]));
const terms = lookup(words.terms);
const calls = lookup(words.calls);
const requests = lookup(words.requests);
const longest = (terms: Record<string, string>) =>
  Object.entries(terms).sort(([a], [b]) => b.length - a.length);
const machines = longest(words.machines);
const parts = longest(words.parts);
const phrases = longest({ ...words.phrases, ...words.parts });
const date = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const day = (s: string) => date.format(new Date(s.slice(0, 10)));
const euros = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "EUR",
});
function amounts(s: string) {
  return s.replace(
    /(\d[\d\s]*[,.]\d{2}) € HT/g,
    (_, n: string) =>
      `${euros.format(Number(n.replace(/\s/g, "").replace(",", ".")))} excl. VAT`,
  );
}
export function term(s: string) {
  return terms.get(normalize(s)) ?? s;
}
export function part(s: string) {
  const key = normalize(s);
  const pair = parts.find(([prefix]) => key.startsWith(prefix));
  return pair ? pair[1] + s.slice(pair[0].length) : s;
}
export function material(s: string) {
  const key = normalize(s);
  const pair = machines.find(([prefix]) => key.startsWith(prefix));
  if (!pair) return term(s);
  const location = s.slice(pair[0].length).trim();
  return pair[1] + (location ? ` · ${term(location)}` : "");
}

// Some paper sheets end mid-word. Translate only complete fragments and
// mark the cut, rather than filling in the outcome of a repair.
export function report(s: string) {
  let rest = normalize(s),
    out = "";
  while (rest) {
    const literal = rest.match(
      /^(?:[a-z]+-[a-z]+-\d+|[\s\d.,:;()+/>°—-]+|min\b|kg\b)/,
    )?.[0];
    if (literal) {
      out += literal.includes("-")
        ? literal.toUpperCase()
        : literal.replace(/(\d),(\d)/g, "$1.$2");
      rest = rest.slice(literal.length);
      continue;
    }
    const pair = phrases.find(([prefix]) => rest.startsWith(prefix));
    if (!pair) return (out.trim() || "Incomplete note") + "…";
    out += pair[1];
    rest = rest.slice(pair[0].length);
  }
  return out.replaceAll(" : ", ": ");
}
export function title(s: string) {
  return amounts(s)
    .replace(
      "Dernière relance avant mise en demeure",
      "Final reminder before formal notice",
    )
    .replace("2e relance — facture", "Second reminder — invoice")
    .replace("Relance facture", "Reminder for invoice")
    .replace("Facture ", "Invoice ")
    .replace(" — erreur", " — incorrect charge")
    .replace("Re: Panne ", "Re: Fault ")
    .replace("Re: panne ", "Re: Fault ")
    .replace(/^Devis /, "Quote ")
    .replace(/^Projet /, "Project ")
    .replace("(planifiee)", "(scheduled)")
    .replace("(en attente piece)", "(waiting for part)")
    .replace("Scheduled depannage", "Scheduled repair")
    .replace("Scheduled preventive", "Scheduled maintenance");
}
export function email(body: string) {
  const key = normalize(body);
  if (key.startsWith("encore une facture")) return mail.body;
  if (key.includes("nous regardons avec")) return mail.priorReply.body;
  if (key.includes("je ne comprends pas"))
    return "Hello, I don’t understand this invoice. Our contract covers labour.";
  const plan = body.match(/sous contrat (Essentiel|Confort|Premium)/);
  if (plan)
    return `Hello, we have a ${term(plan[1])} contract. Travel and labour are included. Please send us a credit note.`;
  const reminder = amounts(body).match(
    /facture (\S+) du (\d+)\/(\d+)\/(\d+) d'un montant de (€[\d,.]+ excl. VAT)/,
  );
  if (reminder)
    return `Hello,\nOur records show that invoice ${reminder[1]} dated ${day(`${reminder[4]}-${reminder[3]}-${reminder[2]}`)} for ${reminder[5]} remains unpaid. Please arrange payment.\nBrévane Accounting`;
  const quote = amounts(body).match(/notre proposition (.+)\.\n/);
  if (quote)
    return `Hello,\nPlease find our proposal ${quote[1]} attached. Let me know if you have any questions.\n${body.trim().split("\n").at(-1)}`;
  if (key.includes("besoin d'un chiffrage"))
    return `Hello, could you please send a price for ${key.includes("reparation lourde") ? "a major repair" : "a maintenance contract"} as soon as possible?`;
  if (key.includes("remplacement equipement"))
    return "Hello, we’d like a quote to replace equipment. Can you visit?";
  if (key.includes("extension / ajout"))
    return "Following our conversation, please send a proposal for an extension / additional equipment.";
  for (const [request, en] of requests)
    if (key.includes(request)) {
      const urgent = key.includes("au plus vite")
        ? " Please visit as soon as possible."
        : key.includes("urgent")
          ? " This is urgent."
          : "";
      return `${en}${urgent}\n${body.trim().split("\n").at(-1)}`;
    }
  return "Translation unavailable.";
}
export function dispatch(s: string) {
  return s
    .replace(
      /^Pièce (\S+) reçue, retour planifié avec client \(origine /,
      "Part $1 received. Return scheduled with customer (original job ",
    )
    .replace("Visite préventive contractuelle", "Contract maintenance").replace(" - Confort)"," - Comfort)").replace(" - Essentiel)"," - Essential)")
    .replace(
      "Technicien en route ou sur site (export 01/12 09:30).",
      "Technician travelling or on site (1 Dec 2026 export at 09:30).",
    )
    .replace(
      "Appel SAV pris en charge ; créneau confirmé avec le responsable de salle.",
      "Service call answered. Slot confirmed with the floor manager.",
    )
    .replace(
      "Dépannage urgent chambre froide / vitrine ; client demande confirmation heure d'arrivée.",
      "Urgent cold room / display repair. Customer requests confirmation of arrival time.",
    )
    .replace(
      /^En attente livraison pièce (\S+) \(retour suite à /,
      "Awaiting part $1 (return after ",
    )
    .replace(
      /^Pièce (\S+) en rupture magasin (.+) ; rappeler client dès réception\./,
      "Part $1 out of stock in $2. Call customer on arrival.",
    );
}
export function jobEnglish(j: PlanJob): PlanJob {
  return {
    ...j,
    ...(j.equipment
      ? { equipment: { ...j.equipment, label: term(j.equipment.label) } }
      : {}),
    ...(j.part ? { part: { ...j.part, label: part(j.part.label) } } : {}),
    checks: j.checks.map((c) => ({
      ...c,
      title: term(c.title),
      detail:
        c.kind === "double_booked"
          ? `${j.technician.name} has ${c.detail.match(/ a (\d+) interventions/)?.[1] ?? "multiple"} visits on ${day(j.date)}, ${j.slot}.`
          : amounts(part(c.detail))
              .replace(
                / posé le (\d+) novembre par /,
                " fitted on $1 Nov 2026 by ",
              )
              .replace("panne résolue", "fault resolved")
              .replace("facturé", "billed")
              .replace(
                "À confirmer avec le client avant d'annuler.",
                "Confirm with the customer before cancelling.",
              )
              .replace(" en stock à ", " in stock at ")
              .replace(
                "Le retour peut être planifié.",
                "Schedule the return visit.",
              )
              .replace(" : 0 à ", ": 0 at ")
              .replace("0 dans le véhicule", "0 in the van"),
      evidence: c.evidence.map((e) => ({
        ...e,
        quote:
          e.file.startsWith("interventions_") && !e.file.includes("planifiees")
            ? report(e.quote)
            : amounts(e.quote)
                .replace("Facturé", "Billed")
                .replace("quantite", "Quantity")
                .replace("stock_venissieux", "Vénissieux stock")
                .replace("stock_gennevilliers", "Gennevilliers stock"),
      })),
    })),
  };
}
export function eventEnglish(e: ThreadEvent): ThreadEvent {
  function text(s: string) {
    switch (e.kind) {
      case "visit":
      case "return":
        return report(s);
      case "call":
        return !s
          ? ""
          : (calls.get(normalize(s)) ?? "Translation unavailable.");
      case "planned":
        return dispatch(s);
      case "part":
        return s
          .replace("Réf.", "Ref.")
          .replace("quantité", "quantity")
          .replace("origine : commande fournisseur", "source: supplier order")
          .replace("origine : magasin", "source: warehouse");
      case "payment":
        return `Paid on ${day(e.at)}`;
      default:
        return amounts(term(s));
    }
  }
  const heading =
    e.kind === "planned"
      ? `Scheduled for ${day(e.at)}, ${e.title.split(", ").at(-1)?.replace(" à ", "–")}`
      : e.kind === "part"
        ? `Part fitted: ${part(e.title.split(" : ")[1])}`
        : e.kind === "visit" || e.kind === "return"
          ? e.title.split(" : ").map(term).join(": ")
          : title(term(e.title));
  return {
    ...e,
    title: heading,
    ...(e.detail ? { detail: text(e.detail) } : {}),
    ...(e.evidence
      ? { evidence: { ...e.evidence, quote: text(e.evidence.quote) } }
      : {}),
  };
}
