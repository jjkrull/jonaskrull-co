/**
 * Angaben für Impressum (§ 5 DDG) und Datenschutzerklärung.
 *
 * Die Anschrift muss ladungsfähig sein (kein Postfach, nicht „auf Anfrage“).
 * Solange hier `null` steht, zeigen beide Seiten einen sichtbaren Platzhalter
 * und der Build warnt: so geht die Seite nicht live.
 */
export interface Legal {
  /** Wer die Seite betreibt, wie im Geschäftsverkehr genannt */
  name: string;
  /** Straße und Hausnummer, PLZ und Ort */
  street: string | null;
  city: string | null;
  /** Für die „unmittelbare Kommunikation“ neben der E-Mail (optional) */
  phone: string | null;
  /** Umsatzsteuer-Identifikationsnummer, falls vorhanden */
  vatId: string | null;
  /** Aufsichtsbehörde für Beschwerden (Datenschutz), nach Sitz */
  authority: { name: string; address: string; url: string };
  /** Stand der Datenschutzerklärung */
  privacyUpdated: string;
}

export const legal: Legal = {
  name: 'Jonas Krull',
  street: null,
  city: null,
  phone: null,
  vatId: null,
  authority: {
    name: 'Der Hessische Beauftragte für Datenschutz und Informationsfreiheit',
    address: 'Gustav-Stresemann-Ring 1, 65189 Wiesbaden',
    url: 'https://datenschutz.hessen.de',
  },
  privacyUpdated: '2026-12-10',
};

export const legalComplete = Boolean(legal.street && legal.city);
if (!legalComplete) {
  console.warn('[legal] Anschrift fehlt in src/config/legal.config.ts: Impressum und Datenschutz zeigen einen Platzhalter.');
}
