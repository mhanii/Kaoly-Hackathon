"""Conservative evidence for repeat reminders. Output only invoice references.

Paris only: require an active, unambiguous account, an earlier paid bill with
a reminder and no evidence of any complaint. Unknowns stay in human review.
"""
from collections import Counter
import json
import os
import re
from pathlib import Path
import sqlite3

web = Path(__file__).resolve().parents[1]
db = Path(os.getenv("BREVANE_DB", web.parent / "data/brevane.db"))
conn = sqlite3.connect(db.resolve().as_uri() + "?mode=ro", uri=True)
q = conn.execute
accounts = dict(q("""
    SELECT id_client, raison_sociale FROM clients_idf_sellsy
    WHERE statut='actif' AND siret IS NOT NULL AND siret<>''
      AND siret NOT IN (SELECT Siret FROM clients_lyon_ebp WHERE Siret IS NOT NULL)
      AND siret IN (SELECT siret FROM clients_idf_sellsy GROUP BY siret HAVING count(*)=1)
"""))
names = Counter(accounts.values())
# Exclude any account mentioned in mail by name, reference or invoice, not
# just subjects containing the word "dispute". Never export email content.
mail = "\n".join(f"{s} {b}" for s,b in q("select objet,corps from courriels")).casefold()
history = dict(q("""
    SELECT client_ref, min(date_reglement) FROM factures_idf_sage
    WHERE nb_relances>0 AND date_reglement IS NOT NULL GROUP BY client_ref
"""))
pending = list(q("""
    SELECT numero, client_ref, date_facture FROM factures_idf_sage
    WHERE date_reglement IS NULL AND nb_relances=0 AND date_echeance<'2026-12-01'
      AND montant_ttc>0
"""))
refs = set(re.findall(r"\b[A-Z0-9]+(?:-[A-Z0-9]+)+\b", mail.upper()))
mentioned = {client for bill,client in q("SELECT numero,client_ref FROM factures_idf_sage") if bill in refs}
allowed = []
for bill, client, date in pending:
    if client not in accounts or client in mentioned or client in refs:
        continue
    if client not in history or not history[client] or history[client] >= date:
        continue
    name = accounts[client]
    if not name or names[name] != 1 or name.casefold() in mail:
        continue
    allowed.append(bill)
print("Repeat reminder candidates:", len(allowed))
(web / "src/brevane/repeat-reminders.json").write_text(json.dumps(sorted(allowed))+"\n")
