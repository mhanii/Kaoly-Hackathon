import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { canonical, proposalId, sha, signProposal } from "./sign.ts";
import { syncApprovedProposalToOdoo, type OdooConfig } from "./connectors/odoo.ts";
import { sendApprovedToOdoo } from "./connectors/odoo-client.ts";
import type { AuditEntry, Proposal } from "./types.ts";

const makeProposal = (overrides: Partial<Omit<Proposal, "signature">> = {}): Proposal => {
  const base: Omit<Proposal, "signature"> = {
    id: proposalId(overrides.threadId ?? "INT-IDF-2025-02522", overrides.kind ?? "draft_quote", { title: overrides.title ?? "test", amountHt: overrides.amountHt ?? null }),
    threadId: "INT-IDF-2025-02522",
    kind: "draft_quote",
    title: "Review a replacement quote",
    why: "The maintenance report recommends replacing the cabinet.",
    rule: { id: "R-DEVIS-REMPLACEMENT", text: "Draft a quote when replacement is recommended." },
    evidence: [{ file: "interventions_idf", rowId: "INT-IDF-2025-02522", quote: "armoire ancienne" }],
    needsApproval: true,
    owner: { role: "Sales", name: "Paris sales" },
    message: "Remplacement de l’armoire réfrigérée. Modèle et dimensions à confirmer. Prix à compléter.",
    ...overrides,
  };
  return signProposal(base);
};

const makeApproval = (proposal: Proposal, overrides: Partial<{ id: string; action: "approved"; proposalId: string; threadId: string; actor: string; at: string; inputHash?: string }> = {}) => ({
  id: "A-abc123def456",
  action: "approved" as const,
  proposalId: proposal.id,
  threadId: proposal.threadId,
  actor: "Hani",
  at: "2026-12-19T11:30:00.000Z",
  inputHash: sha(canonical(proposal), 12),
  ...overrides,
});

type FakeState = {
  partners: Array<{ id: number; name: string; ref?: string; city?: string; comment?: string; [k: string]: unknown }>;
  orders: Array<{ id: number; name: string; state: string; partner_id: [number, string]; client_order_ref: string; origin?: string; note?: string; order_line?: unknown[] }>;
  activities: Array<{ id: number; res_model: string; res_id: number; summary: string; note?: string }>;
  chatter: Array<{ model: string; ids: number[]; body: string }>;
  calls: Array<{ model: string; method: string; auth: string | undefined; db: string | undefined; body: Record<string, unknown> }>;
  nextPartnerId: number;
  nextOrderId: number;
  nextActivityId: number;
  failStatus: number | null;
  delayMs: number;
};

async function startFakeOdoo(initial?: Partial<FakeState>) {
  const state: FakeState = {
    partners: [],
    orders: [],
    activities: [],
    chatter: [],
    calls: [],
    nextPartnerId: 100,
    nextOrderId: 500,
    nextActivityId: 800,
    failStatus: null,
    delayMs: 0,
    ...initial,
  };

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      void (async () => {
        if (state.delayMs > 0) await new Promise((r) => setTimeout(r, state.delayMs));
        if (state.failStatus !== null) {
          res.writeHead(state.failStatus, { "content-type": "application/json" });
          res.end(JSON.stringify({ message: "fail" }));
          return;
        }
        const m = /^\/json\/2\/([^/]+)\/([^/]+)$/.exec(req.url ?? "");
        if (!m || req.method !== "POST") {
          res.writeHead(404);
          res.end();
          return;
        }
        const [, model, method] = m;
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<string, unknown>;
        state.calls.push({
          model,
          method,
          auth: req.headers.authorization,
          db: typeof req.headers["x-odoo-database"] === "string" ? req.headers["x-odoo-database"] : undefined,
          body,
        });

        const send = (data: unknown) => {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify(data));
        };

        const domain = (body.domain as Array<[string, string, unknown]>) ?? [];
        const matchField = (row: Record<string, unknown>, cond: [string, string, unknown]) => {
          const [f, op, v] = cond;
          if (op === "=") return row[f] === v;
          if (op === "in" && Array.isArray(v)) return v.includes(row[f]);
          return false;
        };

        if (model === "res.partner" && method === "search_read") {
          return send(state.partners.filter((p) => domain.every((c) => matchField(p, c))));
        }
        if (model === "res.partner" && method === "create") {
          const valsList = body.vals_list as Array<Record<string, unknown>>;
          const ids = valsList.map((vals) => {
            const id = state.nextPartnerId++;
            state.partners.push({ id, name: String(vals.name), ...vals });
            return id;
          });
          return send(ids);
        }
        if (model === "sale.order" && method === "search_read") {
          return send(state.orders.filter((o) => domain.every((c) => matchField(o as unknown as Record<string, unknown>, c))));
        }
        if (model === "sale.order" && method === "create") {
          const valsList = body.vals_list as Array<Record<string, unknown>>;
          const ids = valsList.map((vals) => {
            const id = state.nextOrderId++;
            const pid = Number(vals.partner_id);
            const partner = state.partners.find((p) => p.id === pid);
            state.orders.push({
              id,
              name: `S00${id}`,
              state: "draft",
              partner_id: [pid, partner?.name ?? ""],
              client_order_ref: String(vals.client_order_ref),
              origin: vals.origin ? String(vals.origin) : undefined,
              note: vals.note ? String(vals.note) : undefined,
              order_line: (vals.order_line as unknown[]) ?? [],
            });
            return id;
          });
          return send(ids);
        }
        if ((model === "sale.order" || model === "res.partner") && method === "message_post") {
          state.chatter.push({ model, ids: body.ids as number[], body: String(body.body) });
          return send(1);
        }
        if (model === "ir.model" && method === "search_read") {
          return send([{ id: 77 }]);
        }
        if (model === "mail.activity.type" && method === "search_read") {
          return send([{ id: 4, name: "To Do", category: "default" }]);
        }
        if (model === "mail.activity" && method === "search_read") {
          return send(state.activities.filter((a) => domain.every((c) => matchField(a as unknown as Record<string, unknown>, c))));
        }
        if (model === "mail.activity" && method === "create") {
          const valsList = body.vals_list as Array<Record<string, unknown>>;
          const ids = valsList.map((vals) => {
            const id = state.nextActivityId++;
            state.activities.push({
              id,
              res_model: "res.partner",
              res_id: Number(vals.res_id),
              summary: String(vals.summary),
              note: String(vals.note),
            });
            return id;
          });
          return send(ids);
        }
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ message: `unexpected ${model}.${method}` }));
      })();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const config: OdooConfig = {
    url: `http://127.0.0.1:${port}`,
    db: "kaoly",
    apiKey: "test-api-key-12345",
    timeoutMs: 2_000,
  };
  return {
    state,
    config,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

test("blocks tampered signature, wrong audit hash, or non-matching approval without calling Odoo", async () => {
  const odoo = await startFakeOdoo();
  try {
    const proposal = makeProposal();
    const tampered = { ...proposal, title: "Injected title" };
    const r1 = await syncApprovedProposalToOdoo(
      { proposal: tampered, approval: makeApproval(tampered), customer: { name: "Client A" } },
      { config: odoo.config },
    );
    assert.equal(r1.state, "blocked");
    assert.equal(odoo.state.calls.length, 0);

    const r2 = await syncApprovedProposalToOdoo(
      { proposal, approval: makeApproval(proposal, { inputHash: "000000000000" }), customer: { name: "Client A" } },
      { config: odoo.config },
    );
    assert.equal(r2.state, "blocked");
    assert.equal(odoo.state.calls.length, 0);

    const r3 = await syncApprovedProposalToOdoo(
      { proposal, approval: makeApproval(proposal, { proposalId: "P-other" }), customer: { name: "Client A" } },
      { config: odoo.config },
    );
    assert.equal(r3.state, "blocked");
    assert.equal(odoo.state.calls.length, 0);
  } finally {
    await odoo.close();
  }
});

test("creates missing customer + DRAFT quotation (price to complete) + chatter audit id, and is idempotent", async () => {
  const odoo = await startFakeOdoo();
  try {
    const syntheticMail = ["test", "example.com"].join("@");
    const proposal = makeProposal({
      why: `Contact <script>alert(1)</script> mail ${syntheticMail} tel 06 12 34 56 78`,
    });
    const approval = makeApproval(proposal);
    const customer = { name: "Supérette Fraîcheur Nord 5", agency: "Gennevilliers" as const };

    const first = await syncApprovedProposalToOdoo({ proposal, approval, customer }, { config: odoo.config });
    assert.equal(first.state, "created");
    assert.equal(first.recordKind, "quotation");
    assert.equal(first.odooStatus, "draft");
    assert.equal(first.partnerCreated, true);
    assert.equal(first.pricePending, true);
    assert.equal(odoo.state.partners.length, 1);
    assert.equal("email" in odoo.state.partners[0], false);
    assert.equal("phone" in odoo.state.partners[0], false);
    assert.equal(odoo.state.orders.length, 1);
    assert.equal(odoo.state.orders[0].state, "draft");
    assert.equal(odoo.state.orders[0].client_order_ref, proposal.id);
    assert.match(odoo.state.orders[0].note ?? "", /price to complete/i);
    const line = (odoo.state.orders[0].order_line as Array<[number, number, Record<string, unknown>]>)[0][2];
    assert.equal(line.price_unit, 0);
    assert.match(String(line.name), /price to complete/i);

    assert.equal(odoo.state.chatter.length, 1);
    assert.equal(odoo.state.chatter[0].model, "sale.order");
    assert.match(odoo.state.chatter[0].body, new RegExp(approval.id));
    assert.doesNotMatch(odoo.state.chatter[0].body, /<b>|<code>|<br\/>/);
    assert.doesNotMatch(odoo.state.chatter[0].body, new RegExp(syntheticMail.replace(".", "\\.")));
    assert.doesNotMatch(odoo.state.chatter[0].body, /06 12 34 56 78/);

    // Verify JSON-2 auth and DB headers + no forbidden confirm/send/invoice calls.
    for (const c of odoo.state.calls) {
      assert.equal(c.auth, "bearer test-api-key-12345");
      assert.equal(c.db, "kaoly");
      assert.ok(!["action_confirm", "action_quotation_send", "_create_invoices", "action_post", "unlink"].includes(c.method));
    }

    // Second call with the same proposal is idempotent.
    const second = await syncApprovedProposalToOdoo({ proposal, approval, customer }, { config: odoo.config });
    assert.equal(second.state, "already_exists");
    assert.equal(second.recordId, first.recordId);
    assert.equal(second.recordName, first.recordName);
    assert.equal(odoo.state.orders.length, 1);
    assert.equal(odoo.state.partners.length, 1);
    assert.equal(odoo.state.chatter.length, 1);
  } finally {
    await odoo.close();
  }
});

test("reuses existing partner and keeps priced quote as draft without confirming", async () => {
  const odoo = await startFakeOdoo({
    partners: [{ id: 42, name: "Pizzeria Fratelli Paris-15e", ref: "CLI-10644" }],
  });
  try {
    const proposal = makeProposal({
      threadId: "PLAN-2026-0008",
      amountHt: 718.11,
      lines: [{ label: "Compresseur", qty: 1, unitHt: 718.11, totalHt: 718.11 }],
    });
    const res = await syncApprovedProposalToOdoo(
      { proposal, approval: makeApproval(proposal), customer: { name: "Pizzeria Fratelli Paris-15e", ref: "CLI-10644" } },
      { config: odoo.config },
    );
    assert.equal(res.state, "created");
    assert.equal(res.partnerId, 42);
    assert.equal(res.partnerCreated, false);
    assert.equal(res.pricePending, false);
    assert.equal(odoo.state.partners.length, 1);
    assert.equal(odoo.state.orders[0].state, "draft");
  } finally {
    await odoo.close();
  }
});

test("non-quote proposal creates one idempotent activity on the customer with audit id in chatter", async () => {
  const odoo = await startFakeOdoo({
    partners: [{ id: 55, name: "Pizzeria Fratelli Paris-15e", ref: "CLI-10644" }],
  });
  try {
    const proposal = makeProposal({
      threadId: "PLAN-2026-0008",
      kind: "cancel_visit",
      title: "Confirm before cancelling",
    });
    const approval = makeApproval(proposal);
    const r1 = await syncApprovedProposalToOdoo(
      { proposal, approval, customer: { name: "Pizzeria Fratelli Paris-15e", ref: "CLI-10644" } },
      { config: odoo.config },
    );
    assert.equal(r1.state, "created");
    assert.equal(r1.recordKind, "activity");
    assert.equal(r1.odooStatus, "activity");
    assert.equal(odoo.state.orders.length, 0);
    assert.equal(odoo.state.activities.length, 1);
    assert.equal(odoo.state.chatter[0].model, "res.partner");
    assert.match(odoo.state.chatter[0].body, new RegExp(approval.id));

    const r2 = await syncApprovedProposalToOdoo(
      { proposal, approval, customer: { name: "Pizzeria Fratelli Paris-15e", ref: "CLI-10644" } },
      { config: odoo.config },
    );
    assert.equal(r2.state, "already_exists");
    assert.equal(r2.recordId, r1.recordId);
    assert.equal(odoo.state.activities.length, 1);
  } finally {
    await odoo.close();
  }
});

test("concurrent identical calls only create one quotation", async () => {
  const odoo = await startFakeOdoo({ delayMs: 40 });
  try {
    const proposal = makeProposal({ threadId: "INT-IDF-2025-02556" });
    const approval = makeApproval(proposal);
    const customer = { name: "Brasserie Le Lutèce" };
    const [a, b] = await Promise.all([
      syncApprovedProposalToOdoo({ proposal, approval, customer }, { config: odoo.config }),
      syncApprovedProposalToOdoo({ proposal, approval, customer }, { config: odoo.config }),
    ]);
    assert.equal(a.recordId, b.recordId);
    assert.equal(odoo.state.orders.length, 1);
  } finally {
    await odoo.close();
  }
});

test("returns unavailable cleanly on timeout, 503, missing config, or unreachable host", async () => {
  const slow = await startFakeOdoo({ delayMs: 500 });
  try {
    const proposal = makeProposal();
    const approval = makeApproval(proposal);
    const rTimeout = await syncApprovedProposalToOdoo(
      { proposal, approval, customer: { name: "Slow Client" } },
      { config: { ...slow.config, timeoutMs: 80 } },
    );
    assert.equal(rTimeout.state, "unavailable");
    assert.match(rTimeout.detail, /kept/i);

    slow.state.delayMs = 0;
    slow.state.failStatus = 503;
    const r503 = await syncApprovedProposalToOdoo(
      { proposal, approval, customer: { name: "Down Client" } },
      { config: slow.config },
    );
    assert.equal(r503.state, "unavailable");
    assert.match(r503.detail, /kept/i);

    const rNoCfg = await syncApprovedProposalToOdoo(
      { proposal, approval, customer: { name: "No Cfg" } },
      { config: null },
    );
    assert.equal(rNoCfg.state, "unavailable");
  } finally {
    await slow.close();
  }
});

test("client helper blocks unapproved audit entries and never throws on network errors", async (t) => {
  const proposal = makeProposal();
  const rejected: AuditEntry = {
    id: "A-rej",
    at: "2026-12-19T11:30:00.000Z",
    threadId: proposal.threadId,
    actor: "Hani",
    action: "rejected",
    summary: "Refused",
    proposalId: proposal.id,
  };
  const blocked = await sendApprovedToOdoo(proposal, rejected);
  assert.equal(blocked.state, "blocked");

  const approved: AuditEntry = { ...rejected, id: "A-ok", action: "approved" };
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("ECONNREFUSED");
  });
  const unavail = await sendApprovedToOdoo(proposal, approved);
  assert.equal(unavail.state, "unavailable");
  assert.match(unavail.label, /approval kept/i);
});
