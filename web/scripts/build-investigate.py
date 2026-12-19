#!/usr/bin/env python3
"""Build web/src/brevane/investigate.json from data/brevane.db.

Includes:
- All 421 'Facture LY-F... erreur' customer dispute emails (entry points Mxxxxxx)
- All 95 planned return visits (PLAN-2026-xxxx)
- Dual-SIRET Paris+Lyon mismatches, clean control invoices/planned jobs, and other flagged planned jobs

Zero raw emails or phone numbers are stored in the output JSON.
Run: python3 web/scripts/build-investigate.py
"""
import hashlib
import json
import os
import re
import sqlite3
import sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.dirname(HERE)
ROOT = os.path.dirname(WEB)
DB = os.environ.get("BREVANE_DB") or os.path.join(ROOT, "data", "brevane.db")
OUT = os.path.join(WEB, "src", "brevane", "investigate.json")

PHONE_RE = re.compile(r"(\+33|0)[1-9](?:[ .-]?\d{2}){4}")
EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")
INV_IN_SUBJ_RE = re.compile(r"(LY-F\d{4}-\d+|FA\d{4}-\d+)")
REF_RE = re.compile(r"\b([A-Z]{2,12}-(?:[A-Z]{2,10}-)?\d{2,8})\b")


def clean(val):
    if not val:
        return val
    return EMAIL_RE.sub("[e-mail masqué]", PHONE_RE.sub("[numéro masqué]", str(val))).strip()


def iso_day(val):
    if not val:
        return None
    s = str(val).strip()
    m = re.fullmatch(r"(\d{2})/(\d{2})/(\d{4})", s)
    if m:
        return f"{m.group(3)}-{m.group(2)}-{m.group(1)}"
    m = re.fullmatch(r"(\d{2})/(\d{2})/(\d{2})", s)
    if m:
        return f"20{m.group(3)}-{m.group(2)}-{m.group(1)}"
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}.*", s):
        return s[:10]
    return None


def num(val):
    return None if val is None else round(float(val), 2)


con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
con.row_factory = sqlite3.Row
q = lambda s, *a: [dict(r) for r in con.execute(s, a)]

# 1. Dual-SIRET links across Paris Sellsy and Lyon EBP
siret_pairs = q("""
    SELECT p.id_client AS idf_client, p.raison_sociale AS name, p.statut AS idf_status,
           l.Code AS lyon_client, l.Nom AS lyon_name, l.Actif AS lyon_active,
           replace(p.siret, ' ', '') AS clean_siret
    FROM clients_idf_sellsy p
    JOIN clients_lyon_ebp l ON replace(p.siret, ' ', '') = replace(l.Siret, ' ', '')
    WHERE p.siret IS NOT NULL AND p.siret != ''
""")

siret_links = []
linked_clients = defaultdict(set)
for sp in siret_pairs:
    s_hash = hashlib.sha256(sp["clean_siret"].encode("utf-8")).hexdigest()[:8]
    siret_links.append({
        "idfClient": sp["idf_client"],
        "lyonClient": sp["lyon_client"],
        "name": sp["name"],
        "idfStatus": sp["idf_status"],
        "lyonActive": sp["lyon_active"],
        "siretTag": f"SIRET-***{sp['clean_siret'][-4:]}",
        "siretHash": s_hash,
    })
    linked_clients[sp["idf_client"]].add(sp["lyon_client"])
    linked_clients[sp["lyon_client"]].add(sp["idf_client"])

# Lookup invoice owners so all 421 dispute emails link cleanly to clientRef
inv_client_ly = {r["numero"]: r for r in q("SELECT [N° pièce] AS numero, [Code client] AS client_ref, Date_iso, [Total HT] AS ht FROM factures_lyon_ebp")}
inv_client_idf = {r["numero"]: r for r in q("SELECT numero, client_ref, date_facture, montant_ht FROM factures_idf_sage")}
client_name_map = {}
for r in q("SELECT id_client, raison_sociale FROM clients_idf_sellsy"):
    client_name_map[r["id_client"]] = r["raison_sociale"]
for r in q("SELECT Code, Nom FROM clients_lyon_ebp"):
    client_name_map[r["Code"]] = r["Nom"]

all_plans = q("SELECT * FROM interventions_planifiees ORDER BY date_prevue, creneau_prevu, planif_id")
plan_by_id = {p["planif_id"]: p for p in all_plans}

cases = []
seen_case_ids = set()
client_refs = set()
target_invoice_ids = set()
target_visit_ids = set()
target_tech_slots = set()
dispute_email_ids = set()


def add_client(ref):
    if not ref:
        return
    client_refs.add(ref)
    for other in linked_clients.get(ref, ()):
        client_refs.add(other)


# 2a. All 95 planned return visits
for p in all_plans:
    if p["type"] == "revisite":
        cid = p["planif_id"]
        seen_case_ids.add(cid)
        add_client(p["client_ref"])
        if p["intervention_origine"]:
            target_visit_ids.add(p["intervention_origine"])
        target_tech_slots.add((p["technicien"], p["date_prevue"], p["creneau_prevu"]))
        cases.append({
            "id": cid,
            "category": "planned_return",
            "clientRef": p["client_ref"],
            "clientName": p["client_nom"] or client_name_map.get(p["client_ref"], p["client_ref"]),
            "agency": p["agence"],
            "date": p["date_prevue"],
            "title": f"Return visit {p['piece_attendue'] or ''} ({p['statut'].replace('_', ' ')})".strip(),
            "priority": p["priorite"],
        })

# 2b. All 421 'Facture LY-F... erreur' customer dispute emails
dispute_rows = q("""
    SELECT id, thread, boite, date, objet, corps
    FROM courriels
    WHERE objet LIKE 'Facture LY-F%erreur'
    ORDER BY date DESC, id DESC
""")
for r in dispute_rows:
    m = INV_IN_SUBJ_RE.search(r["objet"] or "")
    inv_id = m.group(1) if m else None
    inv_row = inv_client_ly.get(inv_id) if inv_id else None
    if not inv_row:
        continue
    cref = inv_row["client_ref"]
    cname = client_name_map.get(cref, cref)
    eid = r["id"]
    dispute_email_ids.add(eid)
    target_invoice_ids.add(inv_id)
    add_client(cref)
    if eid not in seen_case_ids:
        seen_case_ids.add(eid)
        cases.append({
            "id": eid,
            "category": "email_dispute",
            "clientRef": cref,
            "clientName": cname,
            "agency": "Vénissieux",
            "date": (r["date"] or "")[:10],
            "title": clean(r["objet"]) or f"Disputed invoice {inv_id}",
            "invoiceId": inv_id,
        })

# Also ensure direct invoice lookup IDs used in eval & clean controls exist in cases
direct_invoices = [
    "LY-F2026-03811", "LY-F2026-04055", "LY-F2026-04030", "LY-F2026-03554",
    "LY-F2026-03546", "LY-F2026-03908", "LY-F2026-03756", "FA2026-012585",
]
for inv_id in direct_invoices:
    if inv_id in seen_case_ids:
        continue
    if inv_id in inv_client_ly:
        r = inv_client_ly[inv_id]
        cref = r["client_ref"]
        seen_case_ids.add(inv_id)
        target_invoice_ids.add(inv_id)
        add_client(cref)
        cases.append({
            "id": inv_id,
            "category": "clean_control" if inv_id == "LY-F2026-03756" else "contested_invoice",
            "clientRef": cref,
            "clientName": client_name_map.get(cref, cref),
            "agency": "Vénissieux",
            "date": (r["Date_iso"] or "")[:10],
            "title": f"Lyon invoice {inv_id} ({round(float(r['ht']), 2)} € HT)",
            "invoiceId": inv_id,
        })
    elif inv_id in inv_client_idf:
        r = inv_client_idf[inv_id]
        cref = r["client_ref"]
        seen_case_ids.add(inv_id)
        target_invoice_ids.add(inv_id)
        add_client(cref)
        cases.append({
            "id": inv_id,
            "category": "clean_control" if inv_id == "FA2026-012585" else "contested_invoice",
            "clientRef": cref,
            "clientName": client_name_map.get(cref, cref),
            "agency": "Gennevilliers",
            "date": (r["date_facture"] or "")[:10],
            "title": f"Paris invoice {inv_id} ({round(float(r['montant_ht']), 2)} € HT)",
            "invoiceId": inv_id,
        })

# 2c. Dual-SIRET accounts
dual_picks = [
    ("PLAN-2026-0184", "411LY2306", "Vénissieux", "2026-12-05", "P1"),
    ("CLI-30067", "CLI-30067", "Gennevilliers", "2026-12-01", None),
    ("411LY0170", "411LY0170", "Vénissieux", "2026-12-01", None),
    ("411LY0202", "411LY0202", "Vénissieux", "2026-12-01", None),
    ("411LY0156", "411LY0156", "Vénissieux", "2026-12-01", None),
    ("411LY2092", "411LY2092", "Vénissieux", "2026-12-01", None),
    ("411LY0138", "411LY0138", "Vénissieux", "2026-12-01", None),
    ("411LY0708", "411LY0708", "Vénissieux", "2026-12-01", None),
]
for cid, cref, agency, dstr, prio in dual_picks:
    if cid in seen_case_ids:
        continue
    seen_case_ids.add(cid)
    add_client(cref)
    p = plan_by_id.get(cid)
    if p:
        target_tech_slots.add((p["technicien"], p["date_prevue"], p["creneau_prevu"]))
    link = next((x for x in siret_links if x["idfClient"] == cref or x["lyonClient"] == cref), None)
    cname = link["name"] if link else (p["client_nom"] if p else cref)
    item = {
        "id": cid,
        "category": "dual_siret",
        "clientRef": cref,
        "clientName": cname,
        "agency": agency,
        "date": dstr,
        "title": f"Dual-branch SIRET link ({link['idfClient']} <-> {link['lyonClient']})" if link else f"Account check {cid}",
    }
    if prio:
        item["priority"] = prio
    cases.append(item)

# 2d. Other flagged + clean control planned jobs
for pid, cat in [
    ("PLAN-2026-0147", "other_planned"), ("PLAN-2026-0148", "other_planned"),
    ("PLAN-2026-0149", "other_planned"), ("PLAN-2026-0151", "other_planned"),
    ("PLAN-2026-0154", "other_planned"), ("PLAN-2026-0159", "other_planned"),
    ("PLAN-2026-0125", "other_planned"), ("PLAN-2026-0130", "other_planned"),
    ("PLAN-2026-0145", "clean_control"), ("PLAN-2026-0150", "clean_control"),
    ("PLAN-2026-0152", "clean_control"), ("PLAN-2026-0157", "clean_control"),
    ("PLAN-2026-0180", "clean_control"), ("PLAN-2026-0190", "clean_control"),
]:
    p = plan_by_id.get(pid)
    if not p or pid in seen_case_ids:
        continue
    seen_case_ids.add(pid)
    add_client(p["client_ref"])
    target_tech_slots.add((p["technicien"], p["date_prevue"], p["creneau_prevu"]))
    cases.append({
        "id": pid,
        "category": cat,
        "clientRef": p["client_ref"],
        "clientName": p["client_nom"] or p["client_ref"],
        "agency": p["agence"],
        "date": p["date_prevue"],
        "title": f"Scheduled {p['type']} ({p['creneau_prevu']})",
        "priority": p["priorite"],
    })

# 3. Extract matching slice records (history since 2025-01-01 for all sliced clients)
clients_list = sorted(client_refs)
placeholders = ",".join("?" * len(clients_list))

plans_out = []
for p in all_plans:
    if (
        p["planif_id"] in seen_case_ids
        or p["client_ref"] in client_refs
        or (p["technicien"], p["date_prevue"], p["creneau_prevu"]) in target_tech_slots
    ):
        plans_out.append({
            "planif_id": p["planif_id"],
            "date_prevue": p["date_prevue"],
            "creneau_prevu": p["creneau_prevu"],
            "agence": p["agence"],
            "client_ref": p["client_ref"],
            "client_nom": p["client_nom"],
            "equipement_id": p["equipement_id"],
            "type": p["type"],
            "priorite": p["priorite"],
            "technicien": p["technicien"],
            "statut": p["statut"],
            "piece_attendue": p["piece_attendue"],
            "intervention_origine": p["intervention_origine"],
            "notes_dispatch": clean(p["notes_dispatch"]),
        })

parts_used = defaultdict(list)

visits_raw = q(
    f"""SELECT intervention_id, date_demande, canal, client_ref, equipement_id, type, priorite,
               symptome_client, technicien, debut_intervention, trajet_min, duree_sur_site_min,
               statut, resultat, code_panne, compte_rendu, rapport, contrat_id, intervention_origine
        FROM interventions_idf
        WHERE (client_ref IN ({placeholders}) AND debut_intervention >= '2025-01-01')
           OR intervention_id IN ({",".join("?" * len(target_visit_ids)) or "''"})""",
    *(clients_list + sorted(target_visit_ids)),
)

ly_raw = q(
    f"""SELECT [N° bon] AS bon, [Date demande_iso] AS req, Canal, [Code client] AS client_ref,
               Client, Matériel, Type, Prio, [Panne signalée] AS symptom, Tech,
               [Date interv_iso] AS interv_date, Durée, Etat, Résultat, Observations, [Saisi le_iso] AS saisi_le
        FROM interventions_lyon
        WHERE ([Code client] IN ({placeholders}) AND [Date interv_iso] >= '2025-01-01')
           OR [N° bon] IN ({",".join("?" * len(target_visit_ids)) or "''"})""",
    *(clients_list + sorted(target_visit_ids)),
)

all_v_ids = [r["intervention_id"] for r in visits_raw] + [r["bon"] for r in ly_raw]
if all_v_ids:
    for i in range(0, len(all_v_ids), 500):
        chunk = all_v_ids[i:i + 500]
        v_ph = ",".join("?" * len(chunk))
        for pr in q(f"SELECT intervention_id, ref_piece, quantite, origine FROM pieces_utilisees WHERE intervention_id IN ({v_ph})", *chunk):
            parts_used[pr["intervention_id"]].append({
                "ref": pr["ref_piece"],
                "qty": int(pr["quantite"] or 1),
                "origine": pr["origine"],
            })

visits_out = [{
    "id": r["intervention_id"],
    "clientRef": r["client_ref"],
    "equipmentId": r["equipement_id"],
    "type": r["type"],
    "priority": r["priorite"],
    "requestedAt": r["date_demande"],
    "startedAt": r["debut_intervention"],
    "tech": r["technicien"],
    "travelMin": r["trajet_min"],
    "siteMin": r["duree_sur_site_min"],
    "status": r["statut"],
    "result": r["resultat"],
    "report": clean(r["compte_rendu"]) or "",
    "reportSource": r["rapport"],
    "contractId": r["contrat_id"],
    "originId": r["intervention_origine"],
    "partsUsed": parts_used.get(r["intervention_id"], []),
} for r in visits_raw]


def parse_ly_min(d):
    if not d:
        return None
    m = re.match(r"(\d+)h(\d+)", str(d))
    if m:
        return int(m.group(1)) * 60 + int(m.group(2))
    if str(d).isdigit():
        return int(d)
    return None


job_sheets_out = [{
    "id": r["bon"],
    "clientRef": r["client_ref"],
    "material": clean(r["Matériel"]),
    "type": r["Type"],
    "priority": r["Prio"],
    "requestedAt": r["req"],
    "visitDate": (r["interv_date"] or "")[:10],
    "typedAt": (r["saisi_le"] or "")[:10],
    "techInitials": r["Tech"],
    "durationRaw": r["Durée"],
    "siteMin": parse_ly_min(r["Durée"]),
    "status": r["Etat"],
    "result": r["Résultat"],
    "observations": clean(r["Observations"]) or "",
    "partsUsed": parts_used.get(r["bon"], []),
} for r in ly_raw]

idf_inv = q(
    f"""SELECT numero, date_facture, client_ref, nature, intervention_id, contrat_id,
               montant_ht, montant_ttc, date_echeance, date_reglement, nb_relances
        FROM factures_idf_sage
        WHERE (client_ref IN ({placeholders}) AND date_facture >= '2025-01-01')
           OR numero IN ({",".join("?" * len(target_invoice_ids)) or "''"})""",
    *(clients_list + sorted(target_invoice_ids)),
)
ly_inv = q(
    f"""SELECT [N° pièce] AS numero, Date_iso AS date_facture, [Code client] AS client_ref,
               Nature AS nature, [Réf. bon] AS bon, [Total HT] AS ht, [Total TTC] AS ttc,
               [Echéance_iso] AS echeance, [Réglée le_iso] AS reglee, Relances
        FROM factures_lyon_ebp
        WHERE ([Code client] IN ({placeholders}) AND Date_iso >= '2025-01-01')
           OR [N° pièce] IN ({",".join("?" * len(target_invoice_ids)) or "''"})""",
    *(clients_list + sorted(target_invoice_ids)),
)

invoices_out = []
for r in idf_inv:
    invoices_out.append({
        "id": r["numero"],
        "file": "factures_idf_sage",
        "branch": "Gennevilliers",
        "date": r["date_facture"],
        "clientRef": r["client_ref"],
        "nature": r["nature"],
        "visitId": r["intervention_id"],
        "contractId": r["contrat_id"],
        "totalHt": num(r["montant_ht"]),
        "totalTtc": num(r["montant_ttc"]),
        "dueDate": r["date_echeance"],
        "paidDate": r["date_reglement"],
        "reminders": int(r["nb_relances"]) if r["nb_relances"] is not None else None,
    })
for r in ly_inv:
    invoices_out.append({
        "id": r["numero"],
        "file": "factures_lyon_ebp",
        "branch": "Vénissieux",
        "date": (r["date_facture"] or "")[:10],
        "clientRef": r["client_ref"],
        "nature": r["nature"],
        "visitId": r["bon"],
        "contractId": None,
        "totalHt": num(r["ht"]),
        "totalTtc": num(r["ttc"]),
        "dueDate": (r["echeance"] or "")[:10],
        "paidDate": (r["reglee"] or "")[:10] or None,
        "reminders": int(r["Relances"]) if str(r["Relances"] or "").isdigit() else None,
    })

contracts_out = q(f"SELECT * FROM contrats_maintenance WHERE client_ref IN ({placeholders})", *clients_list)
equipment_raw = q(
    f"""SELECT equipement_id, client_ref, agence, type, marque, modele, date_mise_en_service,
               vendu_par_brevane, fluide, charge_kg, contrat_id, dernier_controle_etancheite, localisation
        FROM parc_equipements WHERE client_ref IN ({placeholders})""",
    *clients_list,
)
equipment_out = [{
    **r,
    "date_mise_en_service": iso_day(r["date_mise_en_service"]),
} for r in equipment_raw]

calls_raw = q(
    f"""SELECT date_heure, file, client_ref, attente_s, decroche, duree_s, agent, motif, note
        FROM appels_aircall
        WHERE client_ref IN ({placeholders}) AND date_heure >= '2026-11-01'
        ORDER BY date_heure DESC""",
    *clients_list,
)
calls_out = [{
    "id": r["date_heure"],  # Matches appels_aircall.date_heure in brevane.db
    "at": r["date_heure"],
    "queue": r["file"],
    "clientRef": r["client_ref"],
    "waitSec": int(r["attente_s"] or 0),
    "answered": r["decroche"] == "oui",
    "durationSec": int(r["duree_s"] or 0),
    "agent": r["agent"],
    "reason": r["motif"],
    "note": clean(r["note"]),
} for r in calls_raw]

# Emails: all 421 dispute emails + recent client-matched emails since 2026-10-01
emails_out = []
seen_emails = set()
for r in dispute_rows:
    if r["id"] not in dispute_email_ids:
        continue
    m = INV_IN_SUBJ_RE.search(r["objet"] or "")
    inv_id = m.group(1) if m else ""
    seen_emails.add(r["id"])
    emails_out.append({
        "id": r["id"],
        "thread": r["thread"],
        "mailbox": r["boite"].split("@")[0] if r["boite"] else None,
        "date": r["date"],
        "subject": clean(r["objet"]),
        "body": clean(r["corps"])[:600],
        "matchedRef": inv_id,
    })

name_patterns = [
    (c["clientRef"], re.compile(r"(?<!\w)" + re.escape(c["clientName"]) + r"(?!\s+(?:Bis|II|Nord|Sud|Gare|Centre)\b)(?!\w)"))
    for c in cases
    if c["category"] != "email_dispute" and len(c["clientName"]) >= 8
]
email_terms = sorted(target_invoice_ids | set(clients_list))
for r in q("SELECT id, thread, boite, date, objet, corps FROM courriels WHERE date >= '2026-10-01'"):
    if r["id"] in seen_emails:
        continue
    hay = f"{r['objet'] or ''} {r['corps'] or ''}"
    matched_ref = next((t for t in email_terms if t in hay), None)
    if not matched_ref:
        matched_ref = next((ref for ref, pat in name_patterns if pat.search(hay)), None)
    if not matched_ref:
        continue
    seen_emails.add(r["id"])
    emails_out.append({
        "id": r["id"],
        "thread": r["thread"],
        "mailbox": r["boite"].split("@")[0] if r["boite"] else None,
        "date": r["date"],
        "subject": clean(r["objet"]),
        "body": clean(r["corps"])[:600],
        "matchedRef": matched_ref,
    })

catalogue_all = q("SELECT * FROM catalogue_pieces")
prices_out = [{
    "ref": r["ref"],
    "label": r["libelle"].strip(),
    "family": r["famille"],
    "brand": r["marque"],
    "buyHt": num(r["prix_achat_ht"]),
    "sellHt": num(r["prix_vente_ht"]),
} for r in catalogue_all]

stock_raw = q("SELECT * FROM stock_magasins")
stock_out = {
    r["ref"]: {
        "Gennevilliers": int(r["stock_gennevilliers"] or 0),
        "Vénissieux": int(r["stock_venissieux"] or 0),
        "threshold": int(r["seuil_reappro"] or 0),
    }
    for r in stock_raw
}

plan_techs = sorted({p["technicien"] for p in plans_out if p["technicien"]})
vans_out = defaultdict(dict)
if plan_techs:
    t_ph = ",".join("?" * len(plan_techs))
    for r in q(f"SELECT technicien, ref, quantite FROM stock_vehicules WHERE technicien IN ({t_ph}) AND quantite > 0", *plan_techs):
        vans_out[r["technicien"]][r["ref"]] = int(r["quantite"])

staff_out = [{
    "id": r["matricule"],
    "name": f"{r['prenom']} {r['nom']}",
    "initials": r["initiales"],
    "role": r["poste"],
    "site": r["site"],
    "level": r["niveau_technique"],
} for r in q("SELECT matricule, prenom, nom, initiales, poste, site, niveau_technique FROM salaries")]

clients_meta = {}
for r in q(f"SELECT id_client, raison_sociale, adresse, code_postal, ville, contact_principal, statut FROM clients_idf_sellsy WHERE id_client IN ({placeholders})", *clients_list):
    clients_meta[r["id_client"]] = {
        "name": r["raison_sociale"],
        "address": ", ".join(x for x in [r["adresse"], " ".join(x for x in [r["code_postal"], r["ville"]] if x)] if x),
        "city": r["ville"],
        "contact": r["contact_principal"] or "Direction",
        "active": r["statut"] == "actif",
        "status": r["statut"],
        "source": "clients_idf_sellsy",
    }
for r in q(f"SELECT Code, Nom, [Adresse 1] AS adr, CP, Ville, Actif FROM clients_lyon_ebp WHERE Code IN ({placeholders})", *clients_list):
    clients_meta[r["Code"]] = {
        "name": r["Nom"],
        "address": ", ".join(x for x in [r["adr"], " ".join(x for x in [r["CP"], r["Ville"]] if x)] if x),
        "city": r["Ville"],
        "contact": "Direction",
        "active": r["Actif"] == "Oui",
        "status": r["Actif"],
        "source": "clients_lyon_ebp",
    }

payload = {
    "meta": {
        "cutoff": "2026-12-01",
        "caseCount": len(cases),
        "returnsCount": sum(1 for c in cases if c["category"] == "planned_return"),
        "disputesCount": sum(1 for c in cases if c["category"] == "email_dispute"),
    },
    "cases": cases,
    "plans": plans_out,
    "visits": visits_out,
    "jobSheets": job_sheets_out,
    "invoices": invoices_out,
    "contracts": contracts_out,
    "equipment": equipment_out,
    "calls": calls_out,
    "emails": emails_out,
    "stock": stock_out,
    "vans": dict(vans_out),
    "prices": prices_out,
    "staff": staff_out,
    "siretLinks": siret_links,
    "clients": clients_meta,
}

blob = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
if PHONE_RE.search(blob) or EMAIL_RE.search(blob):
    m = PHONE_RE.search(blob) or EMAIL_RE.search(blob)
    sys.exit(f"PRIVACY VIOLATION: matched {m.group(0)} in output slice")

os.makedirs(os.path.dirname(OUT), exist_ok=True)
with open(OUT, "w", encoding="utf-8") as f:
    f.write(blob)

print(json.dumps({
    "out": OUT,
    "bytes": len(blob),
    "cases": len(cases),
    "disputes": payload["meta"]["disputesCount"],
    "returns": payload["meta"]["returnsCount"],
    "jobSheets": len(job_sheets_out),
    "invoices": len(invoices_out),
    "emails": len(emails_out),
}, indent=2))
