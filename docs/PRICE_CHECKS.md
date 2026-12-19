# Vérifications manuelles des prix HT

Sources dans `data/kaoly/data/documents/` – `grille_tarifaire_2026.md` et
`conditions_contrats_2026.md` (formules et périmètre). Interventions et rattachements
issus de brevane.db. Les durées sont des exemples de démonstration, sans pièce ni astreinte.

| Dépannage | Calcul au tarif | Couverture | À facturer |
|---|---|---|---|
| PLAN-2026-0145, 1er décembre, Île-de-France | 75 min arrondies à 1,5 h. 79 + 1,5 × 92 = 217 € | Aucun contrat rattaché | 217 € |
| PLAN-2026-0170, 2 décembre, Île-de-France | 35 min, minimum 1 h. 79 + 92 = 171 € | Essentiel CT-IDF-0979 inclut les 79 € de déplacement | 92 € |
| PLAN-2026-0190, 2 décembre, Lyon | 75 min arrondies à 1,5 h. 69 + 1,5 × 86 = 198 € | Confort CT-LY-1236 inclut déplacement et main-d’œuvre | 0 € |

Rejouer avec le serveur local sur 3101 et `cd web && node scripts/demo.mjs`.
