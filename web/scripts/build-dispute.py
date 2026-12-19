"""The source email and linked service invoices, without contact details.
Only surface the additional invoices when the investigation actually finds them.
"""
import json
import os
from pathlib import Path
import sqlite3

root = Path(__file__).resolve().parents[1]
db = Path(os.getenv("BREVANE_DB", root.parent / "data/brevane.db"))
conn = sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True)
conn.row_factory = sqlite3.Row
email = dict(conn.execute(
    "SELECT id, date, objet AS subject, corps AS body FROM courriels WHERE id=?",
    ("M033418",),
).fetchone())
invoice = email["subject"].split()[1]
assert email["body"] == "Encore une facture de déplacement alors qu'on a un contrat. Merci de corriger."
email["body"] = "Again, we’ve been billed for travel even though we have a contract. Please correct the invoice."
email["subject"] = f"Invoice {invoice} — incorrect charge"
prior = list(conn.execute("""
    SELECT id, thread, date, corps FROM courriels
    WHERE thread = (SELECT thread FROM courriels WHERE id='M018670')
       OR objet LIKE '%LY-F2025-01279%'
    ORDER BY date
"""))
assert [row["id"] for row in prior] == ["M018670", "M018671"]
assert "Nous regardons avec l'agence de Lyon" in prior[1]["corps"]
email["priorReply"] = {
    "id": prior[1]["id"], "thread": prior[1]["thread"], "date": prior[1]["date"],
    "mailbox": "Accounting", "matchedRef": "LY-F2025-01279",
    "subject": "RE: Invoice LY-F2025-01279 — incorrect charge",
    "body": "Hello,\nWe’re looking into this with the Lyon branch and will get back to you.\nAccounting",
}
rows = conn.execute("""
    SELECT [N° pièce] AS id, substr(Date_iso,1,10) AS date,
           [Total HT] AS net, [Total TTC] AS gross,
           [Réf. bon] AS sheet, substr([Réglée le_iso],1,10) AS paid,
           substr(Echéance_iso,1,10) AS due, Relances AS reminders
    FROM factures_lyon_ebp
    WHERE [Code client] = (SELECT [Code client] FROM factures_lyon_ebp WHERE [N° pièce]=?)
      AND Nature='INTERVENTION' AND Date_iso >= '2025-05-01'
    ORDER BY [N° pièce]=? DESC, [Réglée le_iso] IS NOT NULL, Date_iso
""", (invoice, invoice))
email["invoices"] = [dict(row) for row in rows]
assert email["invoices"][0]["id"] == invoice
email["sheets"] = [dict(conn.execute("""
    SELECT [N° bon] AS id, substr([Date interv_iso],1,10) AS date,
           Type AS kind, Etat AS status,
           CASE WHEN lower(Observations) LIKE '%utilisation%'
                THEN substr(Observations,1,instr(lower(Observations),'utilisation')+10)
           END AS observation
    FROM interventions_lyon
    WHERE [N° bon]=? AND [Code client] = (
        SELECT [Code client] FROM factures_lyon_ebp WHERE [N° pièce]=?
    )
""", (row["sheet"], invoice)).fetchone()) for row in email["invoices"]]
email["coverage"] = dict(conn.execute("""
    SELECT c.contrat_id AS id, c.formule AS plan, c.date_debut AS start, c.statut AS status,
           count(*) AS machines, sum(e.contrat_id=c.contrat_id) AS covered
    FROM contrats_maintenance c JOIN parc_equipements e ON c.client_ref=e.client_ref
    WHERE c.client_ref=(SELECT [Code client] FROM factures_lyon_ebp WHERE [N° pièce]=?)
          AND c.statut='actif' AND c.date_fin IS NULL
    GROUP BY c.contrat_id
""", (invoice,)).fetchone())
(root / "src/brevane/dispute.json").write_text(
    json.dumps(email, ensure_ascii=False, indent=2) + "\n", encoding="utf8"
)
