#!/usr/bin/env python3
"""Build the small JSON slice the web app needs from data/brevane.db.

Only what the 190 planned jobs of 1-5 December 2026 need. No emails, no phone numbers,
no free-text call notes. Output: web/src/brevane/*.json.

Run from the repo root or from web/:  python3 web/scripts/build-data.py
"""
import json, os, re, sqlite3, sys
from collections import defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.dirname(HERE)
ROOT = os.path.dirname(WEB)
DB = os.environ.get("BREVANE_DB") or os.path.join(ROOT, "data", "brevane.db")
OUT = os.path.join(WEB, "src", "brevane")
CUTOFF = "2026-12-01"  # plan week starts here; history is everything before

con = sqlite3.connect(DB)
con.row_factory = sqlite3.Row
q = lambda s, *a: [dict(r) for r in con.execute(s, a)]

PHONE = re.compile(r"(\+33|0)[1-9](?:[ .-]?\d{2}){4}")
EMAIL = re.compile(r"[\w.+-]+@[\w-]+\.[\w.]+")


def clean(t):
    if not t:
        return t
    return EMAIL.sub("[e-mail masqué]", PHONE.sub("[numéro masqué]", t)).strip()


def eur(x):
    return f"{x:,.2f}".replace(",", " ").replace(".", ",") + " €"


def num(x):
    return None if x is None else round(float(x), 2)


# ---------- reference tables ----------
staff = {r["matricule"]: r for r in q("select matricule, prenom, nom, initiales, poste, site, niveau_technique from salaries")}
by_initials = defaultdict(list)
for r in staff.values():
    by_initials[r["initiales"]].append(r["matricule"])


def person(code):
    if not code:
        return None
    m = code if code in staff else (by_initials[code][0] if len(by_initials.get(code, [])) == 1 else None)
    if not m:
        return {"id": code, "name": code}
    s = staff[m]
    return {"id": m, "name": f"{s['prenom']} {s['nom']}"}


catalogue = {r["ref"]: r for r in q("select * from catalogue_pieces")}
stock = {r["ref"]: r for r in q("select * from stock_magasins")}
van = defaultdict(dict)
for r in q("select technicien, ref, quantite from stock_vehicules"):
    van[r["technicien"]][r["ref"]] = r["quantite"] or 0

parts_used = defaultdict(list)
for r in q("select * from pieces_utilisees"):
    parts_used[r["intervention_id"]].append(r)

# ---------- interventions, normalised ----------
I = {}
for r in q("select * from interventions_idf"):
    I[r["intervention_id"]] = dict(
        id=r["intervention_id"], file="interventions_idf", site="IDF", cl=r["client_ref"], eq=r["equipement_id"],
        typ=r["type"], req=r["date_demande"], start=r["debut_intervention"], st=r["statut"], res=r["resultat"],
        cr=r["compte_rendu"] or "", org=r["intervention_origine"], tech=r["technicien"], symptom=r["symptome_client"],
        minutes=r["duree_sur_site_min"], travel=r["trajet_min"], contract=r["contrat_id"])
LY_TYPE = {"DEP": "depannage", "RETOUR": "revisite", "PREV": "preventive", "CTRL FLUIDE": "controle_etancheite",
           "INSTAL": "installation", "VISITE": "visite_devis"}


def iso_day(value):
    if value and re.fullmatch(r"\d{2}/\d{2}/\d{4}", value):
        return "-".join(reversed(value.split("/")))
    return value


def ly_minutes(d):
    m = re.match(r"(\d+)h(\d+)", d or "")
    return int(m.group(1)) * 60 + int(m.group(2)) if m else None


for r in q("select * from interventions_lyon"):
    I[r["N° bon"]] = dict(
        id=r["N° bon"], file="interventions_lyon", site="LYON", cl=r["Code client"], eq=None, material=r["Matériel"],
        typ=LY_TYPE.get(r["Type"], (r["Type"] or "").lower()), req=r["Date demande_iso"], start=r["Date interv_iso"],
        st=(r["Etat"] or "").lower().replace(" ", "_"), res=(r["Résultat"] or "").replace(" ", "_") or None,
        cr=r["Observations"] or "", org=None, tech=r["Tech"], symptom=r["Panne signalée"], minutes=ly_minutes(r["Durée"]),
        travel=None, contract=None)
by_client = defaultdict(list)
for i in I.values():
    by_client[i["cl"]].append(i)

invoices = defaultdict(list)
for r in q("select numero, date_facture, intervention_id, montant_ht, date_reglement, nature from factures_idf_sage where intervention_id is not null"):
    invoices[r["intervention_id"]].append(dict(id=r["numero"], file="factures_idf_sage", date=r["date_facture"], ht=r["montant_ht"], paid=r["date_reglement"]))
for r in q("select [N° pièce] n, Date_iso d, [Réf. bon] b, [Total HT] ht, [Réglée le_iso] p from factures_lyon_ebp where [Réf. bon] is not null"):
    invoices[r["b"]].append(dict(id=r["n"], file="factures_lyon_ebp", date=(r["d"] or "")[:10], ht=r["ht"], paid=(r["p"] or "")[:10] or None))
quotes = defaultdict(list)
for r in q("select * from devis where intervention_liee is not null"):
    quotes[r["intervention_liee"]].append(r)

contracts = defaultdict(list)
for r in q("select * from contrats_maintenance"):
    contracts[r["client_ref"]].append(r)
equipment = {}

plan = q("select * from interventions_planifiees order by date_prevue, creneau_prevu, planif_id")
eq_ids = [p["equipement_id"] for p in plan if p["equipement_id"]]
for r in q(f"select * from parc_equipements where equipement_id in ({','.join('?' * len(eq_ids))})", *eq_ids):
    equipment[r["equipement_id"]] = r

clients = {}
for r in q("select id_client, raison_sociale, ville, statut from clients_idf_sellsy"):
    clients[r["id_client"]] = dict(name=r["raison_sociale"], city=r["ville"], active=(r["statut"] or "").lower() != "inactif", status=r["statut"])
for r in q("select Code, Nom, Ville, Actif from clients_lyon_ebp"):
    clients[r["Code"]] = dict(name=r["Nom"], city=r["Ville"], active=r["Actif"] == "Oui", status=r["Actif"])


def active_contract(client, eq):
    """Contract linked to the equipment first, then any contract of the client. Active = statut actif."""
    cs = contracts.get(client, [])
    linked = eq and equipment.get(eq, {}).get("contrat_id")
    pick = [c for c in cs if c["contrat_id"] == linked] or sorted(cs, key=lambda c: (c["statut"] == "actif", c["date_debut"] or ""))[-1:]
    if not pick:
        return None
    c = pick[0]
    return dict(id=c["contrat_id"], plan=c["formule"], active=c["statut"] == "actif", status=c["statut"],
                start=c["date_debut"], end=c["date_fin"], annualHt=c["prix_annuel_ht"], equipmentCount=c["nb_equipements"])


def ev_quote(i):
    return (i["cr"] or i["symptom"] or "").strip()[:220]


# ---------- checks ----------
def already_done(p):
    """Same part fitted, fault resolved, on a later finished visit of the same customer (same equipment in IDF;
    Lyon has no equipment id), after the origin visit and before 1 December."""
    o = I.get(p["intervention_origine"])
    if not o or not p["piece_attendue"]:
        return None
    ref = p["piece_attendue"]
    for j in sorted(by_client[p["client_ref"]], key=lambda j: j["start"] or ""):
        if j["id"] == o["id"] or not j["start"] or not (o["start"] <= j["start"] < CUTOFF):
            continue
        if j["st"] != "terminee" or j["res"] != "resolu" or j["typ"] != "revisite":
            continue
        if j["org"] not in (None, o["id"]):
            continue
        if o["site"] == "IDF" and j["eq"] != p["equipement_id"]:
            continue
        if any(x["ref_piece"] == ref for x in parts_used[j["id"]]) or ref in j["cr"].upper():
            return o, j
    return None


slots = defaultdict(list)
for p in plan:
    slots[(p["technicien"], p["date_prevue"], p["creneau_prevu"])].append(p["planif_id"])

FR_DAYS = {"2026-12-01": "mardi 1er", "2026-12-02": "mercredi 2", "2026-12-03": "jeudi 3", "2026-12-04": "vendredi 4", "2026-12-05": "samedi 5"}


def fr_date(d):
    y, m, dd = d[:10].split("-")
    months = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]
    return f"{int(dd)} {months[int(m) - 1]}"


def part_label(ref):
    c = catalogue.get(ref)
    return c["libelle"] if c else ref


jobs, threads = [], {}
counts = defaultdict(int)
for p in plan:
    jid = p["planif_id"]
    agency = p["agence"]
    loc_col = "stock_gennevilliers" if agency == "Gennevilliers" else "stock_venissieux"
    oth_col = "stock_venissieux" if agency == "Gennevilliers" else "stock_gennevilliers"
    eq = equipment.get(p["equipement_id"])
    cli = clients.get(p["client_ref"], {})
    contract = active_contract(p["client_ref"], p["equipement_id"])
    tech = person(p["technicien"])
    checks = []
    done = already_done(p) if p["type"] == "revisite" else None
    if done:
        o, j = done
        inv = invoices.get(j["id"], [])
        ev = [dict(file=o["file"], rowId=o["id"], date=(o["start"] or "")[:10], quote=ev_quote(o)),
              dict(file=j["file"], rowId=j["id"], date=(j["start"] or "")[:10], quote=ev_quote(j))]
        ev += [dict(file=b["file"], rowId=b["id"], date=b["date"], quote=f"Facturé {eur(b['ht'])} HT") for b in inv]
        detail = (f"{part_label(p['piece_attendue'])} posé le {fr_date(j['start'])} par {person(j['tech'])['name']}, panne résolue"
                  + (f", facturé {eur(inv[0]['ht'])} HT" if inv else "") + ". À confirmer avec le client avant d'annuler.")
        checks.append(dict(kind="already_done", severity="block", title="Retour déjà fait", detail=detail, evidence=ev))
    same_slot = slots[(p["technicien"], p["date_prevue"], p["creneau_prevu"])]
    if len(same_slot) > 1:
        others = [x for x in same_slot if x != jid]
        checks.append(dict(kind="double_booked", severity="warn", title="Technicien déjà pris sur ce créneau",
                           detail=f"{tech['name']} a {len(same_slot)} interventions le {FR_DAYS[p['date_prevue']]} de {p['creneau_prevu'].replace('-', ' à ')}.",
                           evidence=[dict(file="interventions_planifiees", rowId=x, date=p["date_prevue"], quote=p["creneau_prevu"]) for x in others]))
    ref = p["piece_attendue"]
    if ref and p["statut"] == "en_attente_piece" and not done:
        s = stock.get(ref, {})
        loc, oth = s.get(loc_col) or 0, s.get(oth_col) or 0
        inv_van = van[p["technicien"]].get(ref, 0)
        if loc > 0:
            checks.append(dict(kind="part_on_shelf", severity="warn", title="La pièce attendue est déjà au magasin",
                               detail=f"{part_label(ref)} : {int(loc)} en stock à {agency}. Le retour peut être planifié.",
                               evidence=[dict(file="stock_magasins", rowId=ref, quote=f"{loc_col} = {int(loc)}")]))
        elif inv_van <= 0:
            where = f" ({int(oth)} à l'autre agence)" if oth > 0 else ""
            checks.append(dict(kind="part_missing", severity="block" if oth <= 0 else "warn", title="Pièce introuvable en stock",
                               detail=f"{part_label(ref)} : 0 à {agency}, 0 dans le véhicule{where}.",
                               evidence=[dict(file="stock_magasins", rowId=ref, quote=f"{loc_col} = {int(loc)}, {oth_col} = {int(oth)}"),
                                         dict(file="stock_vehicules", rowId=f"{p['technicien']}/{ref}", quote=f"quantite = {int(inv_van)}")]))
    m = re.search(r"\((CT-[A-Z]+-\d+)", p["notes_dispatch"] or "")
    if contract and not contract["active"] and (p["type"] == "preventive" or m):
        checks.append(dict(kind="contract_expired", severity="warn", title="Contrat plus actif",
                           detail=f"Contrat {contract['plan']} {contract['status']}"
                                  + (f" depuis le {fr_date(contract['end'])}" if contract.get("end") else "") + ". Visite à confirmer ou à facturer.",
                           evidence=[dict(file="contrats_maintenance", rowId=contract["id"], date=contract.get("end") or "", quote=contract["status"])]))
    for ch in checks:
        counts[ch["kind"]] += 1
    job = dict(
        id=jid, date=p["date_prevue"], slot=p["creneau_prevu"], agency=agency,
        client=dict(ref=p["client_ref"], name=p["client_nom"] or cli.get("name") or p["client_ref"], city=cli.get("city")),
        equipment=dict(id=eq["equipement_id"], label=eq["type"], brand=eq["marque"]) if eq else None,
        technician=tech, kind=p["type"], priority=p["priorite"], status=p["statut"],
        part=dict(ref=ref, label=part_label(ref)) if ref else None,
        contract=dict(id=contract["id"], plan=contract["plan"], active=contract["active"]) if contract else None,
        checks=checks)
    jobs.append({k: v for k, v in job.items() if v is not None})

    # ---------- thread: history of this customer and equipment, last 90 days before the plan ----------
    events = []
    o = I.get(p["intervention_origine"]) if p["intervention_origine"] else None
    since = "2026-09-01"
    hist = [i for i in by_client[p["client_ref"]] if (i["req"] or i["start"] or "") >= since and (i["start"] or i["req"] or "") < CUTOFF]
    if agency == "Gennevilliers" and p["equipement_id"]:
        hist = [i for i in hist if i["eq"] == p["equipement_id"] or (o and i["id"] == o["id"])]
    hist = sorted(hist, key=lambda i: i["start"] or i["req"] or "")[-8:]
    typ_label = {"depannage": "Dépannage", "revisite": "Retour", "preventive": "Visite préventive", "controle_etancheite": "Contrôle d'étanchéité",
                 "installation": "Installation", "visite_devis": "Visite avant devis"}
    res_label = {"resolu": "résolu", "piece_a_commander": "pièce à commander", "non_resolu": "non résolu", "devis_a_faire": "devis à faire"}
    for i in hist:
        if i["req"] and i["typ"] != "revisite":
            events.append(dict(id=f"{i['id']}:call", at=i["req"], kind="call", title="Demande du client", detail=clean(i["symptom"]) or None,
                               evidence=dict(file=i["file"], rowId=i["id"], date=i["req"][:10], quote=clean(i["symptom"] or "")[:200])))
        if i["start"]:
            kind = "return" if i["typ"] == "revisite" else "visit"
            events.append(dict(id=f"{i['id']}:visit", at=i["start"], kind=kind,
                               title=f"{typ_label.get(i['typ'], i['typ'])} : {res_label.get(i['res'] or '', i['st'] or '')}",
                               detail=clean(i["cr"]) or None, actor=(person(i["tech"]) or {}).get("name"),
                               evidence=dict(file=i["file"], rowId=i["id"], date=i["start"][:10], quote=clean(i["cr"])[:200])))
        for x in parts_used[i["id"]]:
            c = catalogue.get(x["ref_piece"], {})
            events.append(dict(id=f"{i['id']}:part:{x['ref_piece']}", at=i["start"] or i["req"], kind="part",
                               title=f"Pièce posée : {c.get('libelle', x['ref_piece'])}", detail=f"Réf. {x['ref_piece']}, quantité {int(x['quantite'] or 1)}, origine : {x['origine'].replace("_", " ")}",
                               evidence=dict(file="pieces_utilisees", rowId=f"{i['id']}/{x['ref_piece']}", quote=f"{x['ref_piece']} x{int(x['quantite'] or 1)}")))
        for d in quotes.get(i["id"], []):
            events.append(dict(id=f"{d['devis_id']}:quote", at=d["date_envoi"] or d["date_demande"], kind="quote",
                               title=f"Devis : {d['objet']}", detail=f"Statut : {d['statut'].replace('_', ' ')}",
                               evidence=dict(file="devis", rowId=d["devis_id"], date=d["date_demande"], quote=f"{d['objet']}")))
        for b in invoices.get(i["id"], []):
            events.append(dict(id=f"{b['id']}:invoice", at=b["date"], kind="invoice", title=f"Facture {b['id']}", amountHt=num(b["ht"]),
                               evidence=dict(file=b["file"], rowId=b["id"], date=b["date"], quote=f"{eur(b['ht'])} HT")))
            if b["paid"]:
                events.append(dict(id=f"{b['id']}:payment", at=b["paid"], kind="payment", title="Facture réglée",
                                   evidence=dict(file=b["file"], rowId=b["id"], date=b["paid"], quote=f"Réglée le {b['paid']}")))
    start = p["creneau_prevu"].split("-")[0]
    events.append(dict(id=f"{jid}:planned", at=f"{p['date_prevue']} {start}", kind="planned",
                       title=f"Prévu le {FR_DAYS[p['date_prevue']]} décembre, {p['creneau_prevu'].replace('-', ' à ')}",
                       detail=clean(p["notes_dispatch"]), actor=tech["name"],
                       evidence=dict(file="interventions_planifiees", rowId=jid, date=p["date_prevue"], quote=clean(p["notes_dispatch"] or ""))))
    events = [{k: v for k, v in e.items() if v is not None} for e in sorted(events, key=lambda e: e["at"])]
    # extra context the rules need (prices, contract dates, equipment age, stock)
    ctx = dict(
        contract=contract,
        equipment=dict(id=eq["equipement_id"], type=eq["type"], brand=eq["marque"], model=eq["modele"],
                       commissioned=iso_day(eq["date_mise_en_service"]), soldByBrevane=eq["vendu_par_brevane"] == "oui",
                       contractId=eq["contrat_id"]) if eq else None,
        clientActive=cli.get("active", True),
        originId=p["intervention_origine"],
    )
    threads[jid] = dict(events=events, ctx=ctx)

# ---------- catalogue (parts the app may hear) and stock ----------
cat_out = [dict(ref=r["ref"], label=r["libelle"], family=r["famille"], brand=r["marque"], buyHt=num(r["prix_achat_ht"]), sellHt=num(r["prix_vente_ht"]),
                stock={"Gennevilliers": int(stock.get(r["ref"], {}).get("stock_gennevilliers") or 0),
                       "Vénissieux": int(stock.get(r["ref"], {}).get("stock_venissieux") or 0)})
           for r in catalogue.values()]
techs = sorted({p["technicien"] for p in plan})
vans = {t: {r: int(qn) for r, qn in van[t].items() if qn} for t in techs}

flagged = sum(1 for j in jobs if j["checks"])
summary = dict(total=len(jobs), flagged=flagged, byKind=dict(counts))
os.makedirs(OUT, exist_ok=True)


def dump(name, obj):
    with open(os.path.join(OUT, name), "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))


dump("plan.json", dict(jobs=jobs, summary=summary))
dump("threads.json", threads)
dump("catalogue.json", cat_out)
dump("vans.json", vans)

# privacy guard: the slice must not contain phone numbers or e-mails
blob = "".join(open(os.path.join(OUT, n), encoding="utf-8").read() for n in os.listdir(OUT) if n.endswith(".json"))
if PHONE.search(blob) or EMAIL.search(blob):
    sys.exit("phone number or e-mail found in the slice")
print(json.dumps(summary, ensure_ascii=False))
dbl = sum(1 for v in slots.values() if len(v) > 1)
print("double-booked slots", dbl)
