export type Branche = 'Automobile' | 'MRH' | 'MRP' | 'MRE' | 'MRA' | 'Santé' | 'Vie' | 'Incendie' | 'Ristourne';

export interface MemoireLine {
  id: string;
  branche: Branche;
  numeroContrat: string;
  detailsContrat: string;
  client: string;
  primeTTC: number;
  echeance: string;
  immatriculation?: string;
}

export interface MemoireDB {
  id: string;
  client: string;
  date_memoire: string;
  total_prime: number;
  statut: string;
  date_paiement: string | null;
  details?: MemoireLine[] | null;
  pdf_url?: string;
  titre?: string;
  created_at?: string;
}

/** Horodatage de création : `created_at` si la colonne existe, sinon la date de la mémoire. */
export function createdTime(m: Pick<MemoireDB, 'created_at' | 'date_memoire'>): number {
  const t = Date.parse(m.created_at || m.date_memoire);
  return isNaN(t) ? 0 : t;
}

/** Tri du plus récent au plus ancien. */
export const byNewest = (a: MemoireDB, b: MemoireDB) => createdTime(b) - createdTime(a);

export interface Paiement {
  id: string;
  memoire_id: string;
  montant: number;
  date_paiement: string;
  note?: string | null;
  created_at?: string;
}

/**
 * Année d'une mémoire : la dernière année (19xx / 20xx) trouvée dans le titre,
 * ex. "MEMOIRE DE REGLEMENT MR LAMOUCHI ELYESS 2026" -> 2026.
 * À défaut, l'année de la date de la mémoire.
 */
export function getMemoireYear(m: Pick<MemoireDB, 'titre' | 'date_memoire'>): number {
  const matches = (m.titre || '').match(/(?<!\d)(?:19|20)\d{2}(?!\d)/g);
  if (matches && matches.length > 0) return parseInt(matches[matches.length - 1], 10);
  const d = new Date(m.date_memoire);
  return isNaN(d.getTime()) ? new Date().getFullYear() : d.getFullYear();
}

/** Clé de regroupement d'un client (insensible à la casse et aux espaces multiples). */
export function clientKey(client: string): string {
  return (client || '').trim().replace(/\s+/g, ' ').toUpperCase();
}

/** Montant versé : une mémoire « Payée » est considérée réglée en totalité. */
export function getPaid(m: MemoireDB, paidMap: Record<string, number>): number {
  const total = Number(m.total_prime);
  if (m.statut === 'Payée') return Math.max(total, paidMap[m.id] || 0);
  return paidMap[m.id] || 0;
}

/** Taux de réalisation (versé / total) en %, borné entre 0 et 100. */
export function rate(paid: number, total: number): number {
  if (total <= 0) return paid > 0 ? 100 : 0;
  return Math.max(0, Math.min(100, (paid / total) * 100));
}

export function fmt(n: number): string {
  return new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })
    .format(n)
    .replace(/ | /g, ' ');
}

export function initials(name: string): string {
  const parts = name
    .replace(/^(MR|MME|MLLE|M\.|STE|SOCIETE|SOCIÉTÉ)\s+/i, '')
    .split(/\s+/)
    .filter(Boolean);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || '')).toUpperCase() || '?';
}

export function numberToFrench(num: number): string {
  const units = ['', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf'];
  const teens = ['dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept', 'dix-huit', 'dix-neuf'];
  const tens = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt'];

  if (Math.abs(num) < 0.0005) return 'Zéro dinar';

  const isNegative = num < 0;
  num = Math.abs(num);

  function below100(n: number): string {
    if (n < 10) return units[n];
    if (n < 20) return teens[n - 10];
    const ten = Math.floor(n / 10);
    const unit = n % 10;
    if (ten === 7 || ten === 9) {
      return tens[ten] + (ten === 7 && unit === 1 ? ' et ' : '-') + teens[unit];
    }
    if (unit === 0) return tens[ten] + (ten === 8 ? 's' : '');
    if (unit === 1 && ten !== 8) return tens[ten] + ' et un';
    return tens[ten] + '-' + units[unit];
  }

  function below1000(n: number): string {
    if (n === 0) return '';
    const hundred = Math.floor(n / 100);
    const rest = n % 100;
    let result = '';
    if (hundred > 0) {
      result = hundred > 1 ? units[hundred] + ' cent' + (rest === 0 ? 's' : '') : 'cent';
    }
    if (rest) result += (result ? ' ' : '') + below100(rest);
    return result;
  }

  function integerToWords(n: number): string {
    if (n === 0) return 'zéro';
    const parts: string[] = [];
    const billions = Math.floor(n / 1_000_000_000);
    const millions = Math.floor((n % 1_000_000_000) / 1_000_000);
    const thousands = Math.floor((n % 1_000_000) / 1000);
    const rest = n % 1000;
    if (billions) parts.push(below1000(billions) + (billions > 1 ? ' milliards' : ' milliard'));
    if (millions) parts.push(below1000(millions) + (millions > 1 ? ' millions' : ' million'));
    if (thousands) parts.push(thousands === 1 ? 'mille' : below1000(thousands).replace(/cents$/, 'cent') + ' mille');
    if (rest) parts.push(below1000(rest));
    return parts.join(' ');
  }

  const integerPart = Math.floor(num);
  let decimalPart = Math.round((num - integerPart) * 1000);
  let intPart = integerPart;
  if (decimalPart === 1000) { intPart += 1; decimalPart = 0; }

  const de = intPart >= 1_000_000 && intPart % 1_000_000 === 0 ? ' de' : '';
  let result = integerToWords(intPart) + de + (intPart > 1 ? ' dinars' : ' dinar');
  if (decimalPart > 0) result += ' et ' + integerToWords(decimalPart) + (decimalPart > 1 ? ' millimes' : ' millime');
  if (isNegative) result = 'moins ' + result;
  return result.charAt(0).toUpperCase() + result.slice(1);
}
