# Site Stats OM — Saison 2026–2027

Tableau de bord complet de la saison **2026–2027 de l'Olympique de Marseille**, hébergé sur **GitHub Pages** et mis à jour automatiquement via **GitHub Actions** :

- **Résultats & Calendrier à venir** (Ligue 1, Europa League, Coupe de France, Amicaux) — source : [Le Phocéen](https://www.lephoceen.fr/agenda)
- **Classement Ligue 1** — source : [Le Phocéen](https://www.lephoceen.fr/classement/ligue-1)
- **Meilleurs buteurs & passeurs** (Toutes compétitions, Ligue 1, Europa League) — sources : [Transfermarkt](https://www.transfermarkt.fr) & [Le Phocéen](https://www.lephoceen.fr/effectif)
- **Valeurs marchandes de l'effectif & évolutions récentes** — source : [Transfermarkt](https://www.transfermarkt.fr)

## Structure du dépôt

- `index.html` — Page web interactive
- `data.js` / `data.json` — Données de la saison (mises à jour automatiquement)
- `scripts/update-data.mjs` — Script Node.js (sans dépendance externe) de mise à jour des données
- `.github/workflows/deploy.yml` — Workflow GitHub Actions (mise à jour planifiée toutes les 6 h + déploiement GitHub Pages)

## Mise à jour automatique

Le workflow GitHub Actions tourne automatiquement :
- à chaque `push` sur `main`
- toutes les 6 heures (`0 */6 * * *` UTC)
- les jeudis et dimanches soir après les matchs (`30 22 * * 0,4` UTC)
- manuellement à la demande depuis **Actions → Mise à jour OM & Déploiement GitHub Pages → Run workflow**
