import { randomBytes } from "node:crypto";
import type { Proposal } from "./types.ts";

// Short-lived receipts, alongside the in-memory judge rooms. Never serialize
// a proposal into a URL or keep a document capability in the browser journal.
type Receipt = {
  proposal: Proposal;
  at: string;
  until: number;
  room?: string;
  invoice?: string;
};
const shared = globalThis as typeof globalThis & {
  __approvedFiles?: Map<string, Receipt>;
};
const files = (shared.__approvedFiles ??= new Map());

function issue(item: Omit<Receipt, "until">) {
  const now = Date.now();
  for (const [key, file] of files) {
    if (file.until <= now || files.size >= 500) files.delete(key);
  }
  const token = randomBytes(24).toString("hex");
  files.set(token, { ...item, until: now + 2 * 3600_000 });
  return token;
}

function read(token: string) {
  if (!/^[a-f0-9]{48}$/.test(token)) return;
  const file = files.get(token);
  if (file && file.until > Date.now()) return file;
}

export function issueInvoice(proposal: Proposal, at: string) {
  if (
    (proposal.kind === "draft_invoice" || proposal.kind === "block_invoice") &&
    proposal.amountHt !== undefined &&
    Number.isFinite(proposal.amountHt) &&
    (proposal.lines?.length || proposal.rule.id === "R-CONTRAT-COUVERTURE")
  )
    return issue({ proposal, at });
}

export function getInvoice(token: string) {
  const file = read(token);
  if (file && ["draft_invoice", "block_invoice"].includes(file.proposal.kind))
    return file;
}

export function issueDelivery(
  proposal: Proposal,
  at: string,
  room: string,
  invoice?: string,
) {
  const file = invoice && getInvoice(invoice);
  if (
    proposal.kind !== "customer_message" ||
    (invoice && (!file || file.proposal.threadId !== proposal.threadId))
  )
    throw Error("Invalid attachment");
  return issue({ proposal, room, at, invoice });
}

export function getDelivery(token: string, room: string) {
  const file = read(token);
  if (file?.room === room && file.proposal.kind === "customer_message")
    return file;
}
