# jonaskrull.co

Portfolio von Jonas Krull (Lichtdesign, technische Produktion). Astro 7 auf Basis
des Themes [Astro Orbit](https://github.com/hansmartensdev/Astro-Orbit) (MIT, siehe
`LICENSE`), statisch gebaut und über GitHub Pages ausgeliefert.

Die zentrale Doku (Entscheidungen, Hosting, DNS, Gotchas) liegt im Wissens-Repo
`jjkrull/kosmos` unter `docs/website-jonaskrull.md`.

## Inhalte pflegen

- **CMS:** `https://jonaskrull.co/admin/` (Sveltia CMS, Konfiguration in
  `public/admin/config.yml`). Anmelden mit „Mit Token anmelden“ und einem
  fein granulierten GitHub-Token: nur dieses Repo, Berechtigung *Contents: Read and
  write*. Jede Speicherung ist ein Commit auf `main`; die Action baut und
  veröffentlicht danach (2–3 Minuten).
- **Projekte:** `src/content/work/*.md`, Bilder in `src/assets/work/<projekt>/`.
- **Startseite und Über mich:** `src/content/site/home.json`, `about.json`.
- **Übrige Texte** (Kontakt, Abschluss, Footer): `src/config/theme.config.ts`.
- **Impressum/Datenschutz:** Angaben in `src/config/legal.config.ts`, Texte in
  `src/pages/impressum.astro` und `src/pages/datenschutz.astro`. Ändert sich, was die
  Seite lädt oder speichert, die Datenschutzerklärung im selben Schritt anpassen.

## Die Bühne (Hero und Licht)

`src/scripts/stage/`:

| Datei | Aufgabe |
| --- | --- |
| `rig.ts` | Hero-Szene: Traverse mit Moving Heads über dem Publikum, Verfolger-Fleck |
| `follow-spot.ts` | Moving Head unter der Navigation und sein Kegel über der Seite |
| `light.ts` | feste Lichtwerte (aus dem Reglerpanel der Vorschau übernommen) |
| `scroll-brake.ts` | dämpft das Mausrad an den Effektstellen (Zonen meldet `reel/morph.ts`) |
| `scene.ts` | Renderer, Loop, Dunst, Traverse |

Den Weg des Lichts durch die Seite (Fall in die Überschrift, Rahmen, Projekte)
steuert `src/scripts/reel/morph.ts` zusammen mit `handoff.ts`.

## Bauen

Auf k63 ohne lokales Node über Docker:

```sh
./run.sh "npx -y pnpm@10.28.2 install --frozen-lockfile"
./run.sh "npx -y pnpm@10.28.2 run check"
./run.sh "DEPLOY_TARGET=static SITE_URL=https://jonaskrull.co npx -y pnpm@10.28.2 run build"
```

Mit Node 22 und pnpm direkt: `pnpm install`, `pnpm dev`, `pnpm build`.
`?force3d=1` an der URL überspringt die GPU-Prüfung (Screenshots mit Software-WebGL).
