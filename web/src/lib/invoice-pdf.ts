import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import type { Proposal } from "./types";
import queue from "@/brevane/queue.json";
import { CASE_BY_ID, DATA } from "./agent/data";

const money = new Intl.NumberFormat("fr-FR", {
  style: "currency",
  currency: "EUR",
}).format;
const ink = rgb(0.11, 0.11, 0.1),
  muted = rgb(0.32, 0.32, 0.32),
  orange = rgb(0.97, 0.42, 0.14);
const pale = rgb(1, 0.94, 0.89),
  grey = rgb(0.88, 0.88, 0.86);

/** Draw only the approved rule output. No LLM text, name lookup from a
 * message, guessed VAT rate or new legal invoice number. */
export async function invoicePdf(p: Proposal, at: string) {
  const doc = await PDFDocument.create();
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const chars = new Set(normal.getCharacterSet());
  const clean = (s: string) =>
    Array.from(s.replace(/\s/g, " "), (c) =>
      chars.has(c.codePointAt(0)!) ? c : "?",
    ).join("");
  const width = (s: string, font: PDFFont, size: number) =>
    font.widthOfTextAtSize(clean(s), size);
  const linesOf = (s: string, max: number, font: PDFFont, size: number) => {
    const out: string[] = [];
    let line = "";
    for (const word of clean(s).split(" ")) {
      if (line && width(line + " " + word, font, size) > max) {
        out.push(line);
        line = "";
      }
      for (const ch of (line ? " " : "") + word) {
        if (width(line + ch, font, size) > max) {
          out.push(line);
          line = "";
        }
        line += ch;
      }
    }
    return [...out, line];
  };
  doc.setTitle("Projet de facture · Brévane");
  doc.setAuthor("Brévane · démonstration");
  const q = queue.find((r) => r.id === p.threadId && r.group === "billing");
  const c = CASE_BY_ID.get(p.threadId);
  const evidence = new Set(p.evidence.map((e) => e.rowId));
  const original =
    DATA.invoices.find((i) => i.id === p.threadId) ??
    DATA.invoices.find(
      (i) => evidence.has(i.id) && i.clientRef === c?.clientRef,
    );
  const contract = DATA.contracts.find(
    (ct) => evidence.has(ct.contrat_id) && ct.client_ref === c?.clientRef,
  );
  const credit =
    p.kind === "block_invoice" &&
    !!p.lines?.length &&
    p.lines.every((l) => l.label.startsWith("Credit "));
  const reference = credit ? p.threadId : (original?.id ?? p.threadId);
  const plan = q?.plan ?? contract?.formule;
  const originalHt = q?.charged ?? original?.totalHt;
  const customer = q?.client ?? c?.clientName ?? p.threadId;
  const date = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris",
  }).format(new Date(at));
  const add = () => doc.addPage([595, 842]);
  let page = add();
  const text = (
    s: string,
    x: number,
    y: number,
    size = 11,
    font = normal,
    color = ink,
    right = false,
  ) =>
    page.drawText(clean(s), {
      x: right ? x - width(s, font, size) : x,
      y,
      size,
      font,
      color,
    });
  const rule = (y: number) =>
    page.drawLine({
      start: { x: 44, y },
      end: { x: 551, y },
      thickness: 1,
      color: grey,
    });
  let y = 0;
  const header = () => {
    page.drawRectangle({ x: 44, y: 773, width: 13, height: 13, color: orange });
    text("Brévane", 66, 772, 19, bold);
    text("PROJET / brouillon", 551, 774, 13, bold, ink, true);
    text(
      "Société exemple · 1 rue de la Démonstration, Lyon",
      44,
      751,
      10,
      normal,
      muted,
    );
    rule(727);
    text(
      credit
        ? "Projet d’avoir"
        : p.kind === "block_invoice"
          ? "Facture rectificative"
          : "Projet de facture",
      44,
      682,
      28,
      bold,
    );
    text(date, 551, 685, 12, normal, muted, true);
    text("Référence : " + reference, 44, 656, 12, normal, muted);
    y = 612;
    for (const line of linesOf(customer, 507, bold, 16)) {
      text(line, 44, y, 16, bold);
      y -= 20;
    }
    if (plan) {
      text(
        ["Contrat", plan, q?.contract ?? contract?.contrat_id]
          .filter(Boolean)
          .join(" · "),
        44,
        y,
        11,
        normal,
        muted,
      );
      y -= 20;
    }
    if (credit && plan === "Premium") {
      text(
        "Déplacements, main-d’œuvre et pièces inclus dans le contrat.",
        44,
        y,
        11,
        normal,
        muted,
      );
      y -= 20;
    }
    if (!credit && originalHt != null && p.kind === "block_invoice") {
      text(
        "Montant initial HT : " + money(originalHt),
        44,
        y,
        11,
        normal,
        muted,
      );
      y -= 20;
    }
    y -= 28;
    text("DÉSIGNATION", 44, y, 10, bold, muted);
    text("QTÉ", 369, y, 10, bold, muted, true);
    text("P.U. HT", 457, y, 10, bold, muted, true);
    text("TOTAL HT", 551, y, 10, bold, muted, true);
    y -= 12;
    rule(y);
    y -= 24;
  };
  header();
  const rows: NonNullable<Proposal["lines"]> = p.lines?.length
    ? p.lines
    : [
        {
          label: "Déplacement",
          qty: 1,
          unitHt: 0,
          totalHt: 0,
          coveredBy: "Inclus dans le contrat",
        },
        {
          label: "Main-d’œuvre",
          qty: 1,
          unitHt: q?.labour ?? 0,
          totalHt: q?.labour ?? 0,
          ...(q?.labour === 0 ? { coveredBy: "Incluse dans le contrat" } : {}),
        },
        {
          label: "Pièces",
          qty: 1,
          unitHt: Math.round((p.amountHt! - (q?.labour ?? 0)) * 100) / 100,
          totalHt: Math.round((p.amountHt! - (q?.labour ?? 0)) * 100) / 100,
          ...(plan === "Premium"
            ? { coveredBy: "Incluses dans le contrat Premium" }
            : {}),
        },
      ];
  for (const row of rows) {
    const label = linesOf(
      row.label
        .replace(/^Credit /, "Avoir · ")
        .replace("overcharge", "trop-perçu"),
      267,
      bold,
      11,
    );
    const note = row.coveredBy ? linesOf(row.coveredBy, 277, normal, 10) : [];
    if (y - (label.length + note.length) * 15 < 110) {
      page = add();
      header();
    }
    text(
      p.lines?.length ? String(row.qty).replace(".", ",") : "—",
      369,
      y,
      11,
      normal,
      ink,
      true,
    );
    text(
      !p.lines?.length || (row.coveredBy && !row.unitHt)
        ? "—"
        : money(row.unitHt),
      457,
      y,
      11,
      normal,
      muted,
      true,
    );
    text(money(row.totalHt), 551, y, 11, bold, ink, true);
    for (const s of label) {
      text(s, 44, y, 11, bold);
      y -= 15;
    }
    for (const s of note) {
      text(s, 44, y, 10, normal, muted);
      y -= 15;
    }
    y -= 4;
    rule(y);
    y -= 24;
  }
  if (y < 194) {
    page = add();
    header();
  }
  y -= 14;
  page.drawRectangle({ x: 44, y: y - 31, width: 507, height: 57, color: pale });
  text(
    credit ? "Total à créditer HT" : "Total du projet HT",
    60,
    y - 8,
    15,
    bold,
  );
  text(money(p.amountHt!), 535, y - 9, 21, bold, ink, true);
  text(
    "TVA et montant TTC à confirmer avant émission.",
    44,
    y - 58,
    10,
    normal,
    muted,
  );
  doc.getPages().forEach((p, i) => {
    page = p;
    rule(75);
    text(
      "Document de démonstration · Ne vaut pas facture · Aucun paiement demandé",
      44,
      52,
      10,
      normal,
      muted,
    );
    text(`${i + 1} / ${doc.getPageCount()}`, 551, 52, 10, bold, muted, true);
  });
  return doc.save();
}
