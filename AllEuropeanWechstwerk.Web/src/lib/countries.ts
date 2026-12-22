// ERA uses ISO 3166 alpha-3 country codes; Nominatim and Intl.DisplayNames want alpha-2.
const ALPHA3_TO_ALPHA2: Record<string, string> = {
  ALB: 'AL', AND: 'AD', AUT: 'AT', BEL: 'BE', BGR: 'BG', BIH: 'BA', BLR: 'BY', CHE: 'CH', CYP: 'CY', CZE: 'CZ',
  DEU: 'DE', DNK: 'DK', ESP: 'ES', EST: 'EE', FIN: 'FI', FRA: 'FR', GBR: 'GB', GRC: 'GR', HRV: 'HR', HUN: 'HU',
  IRL: 'IE', ISL: 'IS', ITA: 'IT', LIE: 'LI', LTU: 'LT', LUX: 'LU', LVA: 'LV', MDA: 'MD', MKD: 'MK', MLT: 'MT',
  MNE: 'ME', NLD: 'NL', NOR: 'NO', POL: 'PL', PRT: 'PT', ROU: 'RO', RUS: 'RU', SRB: 'RS', SVK: 'SK', SVN: 'SI',
  SWE: 'SE', TUR: 'TR', UKR: 'UA', XKX: 'XK',
};

export const toIso2 = (alpha3: string) => ALPHA3_TO_ALPHA2[alpha3.toUpperCase()] ?? alpha3;

let names: Intl.DisplayNames | null | undefined;

export function countryName(alpha3: string): string {
  const iso2 = ALPHA3_TO_ALPHA2[alpha3.toUpperCase()];
  if (names === undefined) {
    try {
      names = new Intl.DisplayNames(['en'], { type: 'region' });
    } catch {
      names = null;
    }
  }
  const name = iso2 && names ? names.of(iso2) : undefined;
  return name && name !== iso2 ? `${name} [${alpha3}]` : alpha3;
}
