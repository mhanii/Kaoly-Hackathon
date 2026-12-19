#!/usr/bin/env python3
"""Builds web/.private/known.json (git-ignored) from data/brevane.db: names, emails, phones, sirets, addresses.
Used by src/lib/privacy to pseudonymise known entities and to block messaging of Brevane contacts."""
import json, os, re, sqlite3, sys
root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
db = os.environ.get("BREVANE_DB") or os.path.join(root, "data", "brevane.db")
if not os.path.exists(db):
    db = "/home/hani/Kaoly-Hackathon/data/brevane.db"
c = sqlite3.connect(db)
q = lambda s: [r for r in c.execute(s)]
clients, persons, firsts, emails, phones, sirets, streets = set(), set(), set(), set(), set(), set(), set()
for nm, grp, adr, cp, ville, siret, contact, tel, mail in q("select raison_sociale,enseigne_groupe,adresse,code_postal,ville,siret,contact_principal,telephone,email from clients_idf_sellsy"):
    if nm: clients.add(nm)
    if contact: persons.add(contact)
    if tel: phones.add(tel)
    if mail: emails.add(mail)
    if siret: sirets.add(siret)
    if adr: streets.add(adr)
for nm, adr, tel, siret in q('select Nom,[Adresse 1],[Tél],Siret from clients_lyon_ebp'):
    if nm: clients.add(nm)
    if tel: phones.add(tel)
    if siret: sirets.add(siret)
    if adr: streets.add(adr)
for p, n, m in q("select prenom,nom,email from salaries"):
    if p and n: persons.add(f"{p} {n}")
    if m: emails.add(m)
for (n,) in q("select numero_appelant from appels_aircall"):
    if n: phones.add(n)
for de, a in q("select de,a from courriels"):
    for x in (de, a):
        if x and "@" in x: emails.add(x.strip())
for p in list(persons):
    parts = p.split()
    if len(parts) >= 2 and len(parts[0]) >= 3: firsts.add(parts[0])
# Bare surnames: skip any surname that is also an everyday word (seen lowercase 3+ times in the free text).
import collections
words = collections.Counter()
for (txt,) in q("select coalesce(corps,'')||' '||coalesce(objet,'') from courriels"): words.update(re.findall(r"[a-zà-ÿ'-]{4,}", txt))
for (txt,) in q("select coalesce(texte,'') from teams"): words.update(re.findall(r"[a-zà-ÿ'-]{4,}", txt))
for (txt,) in q("select coalesce(compte_rendu,'')||' '||coalesce(rapport,'') from interventions_idf"): words.update(re.findall(r"[a-zà-ÿ'-]{4,}", txt))
surnames = set()
for p in persons:
    parts = p.split()
    if len(parts) >= 2:
        sn = " ".join(parts[1:])
        if len(sn) >= 4 and words[sn.lower()] < 3: surnames.add(sn)
digits = lambda s: re.sub(r"\D", "", s)
norm_phone = lambda s: ("0" + digits(s)[-9:]) if len(digits(s)) >= 9 else digits(s)
out = {
    "clients": sorted(clients), "persons": sorted(persons), "firstNames": sorted(firsts), "surnames": sorted(surnames),
    "streets": sorted(streets),
    "blockedEmails": sorted({e.lower().strip() for e in emails}),
    "blockedPhones": sorted({norm_phone(p) for p in phones if len(digits(p)) >= 9}),
    "sirets": sorted({digits(s) for s in sirets if len(digits(s)) == 14}),
}
os.makedirs(os.path.join(root, "web", ".private"), exist_ok=True)
with open(os.path.join(root, "web", ".private", "known.json"), "w") as f:
    json.dump(out, f, ensure_ascii=False)
print({k: len(v) for k, v in out.items()})
