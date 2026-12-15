import jsPDF from 'jspdf';
import { PDFDocument } from 'pdf-lib';
import autoTable, { RowInput } from 'jspdf-autotable';
import { format } from 'date-fns';
import { MemoireDB, clientKey, fmt, getMemoireYear, getPaid, numberToFrench, rate } from './memoires';

const GREEN: [number, number, number] = [37, 106, 84];
const LIME: [number, number, number] = [161, 201, 54];
const GREY: [number, number, number] = [100, 116, 139];

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img.naturalHeight ? img : null);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function safeDate(d: string | null | undefined): string {
  if (!d) return '-';
  const date = new Date(d);
  return isNaN(date.getTime()) ? '-' : format(date, 'dd/MM/yyyy');
}

export interface DecompteGroup {
  key: string;
  client: string;
  memoires: MemoireDB[];
  total: number;
  paid: number;
}

export function groupByClient(memoires: MemoireDB[], paidMap: Record<string, number>): DecompteGroup[] {
  const map = new Map<string, DecompteGroup>();
  for (const m of memoires) {
    const key = clientKey(m.client);
    if (!map.has(key)) map.set(key, { key, client: m.client.trim(), memoires: [], total: 0, paid: 0 });
    const g = map.get(key)!;
    g.memoires.push(m);
    g.total += Number(m.total_prime);
    g.paid += getPaid(m, paidMap);
  }
  const groups = [...map.values()].sort((a, b) => a.client.localeCompare(b.client, 'fr'));
  for (const g of groups) {
    g.memoires.sort((a, b) => getMemoireYear(a) - getMemoireYear(b) || a.date_memoire.localeCompare(b.date_memoire));
  }
  return groups;
}

/** Construit le PDF du décompte détaillé des mémoires sélectionnées (un ou plusieurs clients). */
export async function buildDecomptePDF(
  memoires: MemoireDB[],
  paidMap: Record<string, number>,
  includeDetails: boolean
): Promise<jsPDF> {
  const doc = new jsPDF('portrait', 'mm', 'a4');
  const pageW = doc.internal.pageSize.getWidth();
  const right = pageW - 14;

  const groups = groupByClient(memoires, paidMap);
  const grandTotal = groups.reduce((a, g) => a + g.total, 0);
  const grandPaid = groups.reduce((a, g) => a + g.paid, 0);
  const grandSolde = grandTotal - grandPaid;
  const years = [...new Set(memoires.map(getMemoireYear))].sort();

  // ---- En-tête ----
  const logo = await loadImage('/logo.png');
  if (logo) doc.addImage(logo, 'PNG', 14, 10, 34, 21);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...GREEN);
  doc.text('Agence SHIRI FARES HAMZA', right, 14, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(...GREY);
  doc.text('LE LEADER DES ASSUREURS', right, 19, { align: 'right' });
  doc.text('TEL 72486210', right, 24, { align: 'right' });
  doc.text('MATEUR', right, 29, { align: 'right' });

  doc.setDrawColor(...LIME);
  doc.setLineWidth(0.8);
  doc.line(14, 35, right, 35);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(...GREEN);
  doc.text('DÉCOMPTE DÉTAILLÉ DES MÉMOIRES DE RÈGLEMENT', pageW / 2, 45, { align: 'center' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(60, 60, 60);
  doc.text(`Édité le : ${format(new Date(), 'dd/MM/yyyy à HH:mm')}`, 14, 54);
  doc.text(`Exercice(s) : ${years.join(', ')}`, 14, 59);
  doc.text(`${memoires.length} mémoire(s)  ·  ${groups.length} client(s)`, right, 54, { align: 'right' });
  doc.text(`Taux de réalisation global : ${rate(grandPaid, grandTotal).toFixed(1)} %`, right, 59, { align: 'right' });

  // ---- Tableau détaillé ----
  const body: RowInput[] = [];
  let index = 0;
  for (const g of groups) {
    body.push([{
      content: `CLIENT : ${g.client.toUpperCase()}   (${g.memoires.length} mémoire${g.memoires.length > 1 ? 's' : ''})`,
      colSpan: 8,
      styles: { fillColor: [236, 245, 214], textColor: GREEN, fontStyle: 'bold', fontSize: 9.5 },
    }]);

    for (const m of g.memoires) {
      index++;
      const total = Number(m.total_prime);
      const paid = getPaid(m, paidMap);
      body.push([
        String(index),
        m.titre || 'MÉMOIRE DE RÈGLEMENT',
        String(getMemoireYear(m)),
        safeDate(m.date_memoire),
        { content: fmt(total), styles: { halign: 'right', fontStyle: 'bold' } },
        { content: fmt(paid), styles: { halign: 'right', textColor: [21, 128, 61] } },
        { content: fmt(total - paid), styles: { halign: 'right', textColor: total - paid > 0.0005 ? [185, 28, 28] : [60, 60, 60] } },
        { content: `${rate(paid, total).toFixed(0)} %`, styles: { halign: 'center' } },
      ]);

      if (includeDetails && Array.isArray(m.details) && m.details.length > 0) {
        for (const l of m.details) {
          const parts = [
            l.branche,
            `N° ${l.numeroContrat}`,
            l.client,
            l.immatriculation ? `Immat. ${l.immatriculation}` : '',
            l.detailsContrat || '',
            l.echeance ? `Éch. ${safeDate(l.echeance)}` : '',
          ].filter(Boolean);
          body.push([
            '',
            { content: `-  ${parts.join('  ·  ')}`, colSpan: 3, styles: { fontSize: 7.5, textColor: [90, 90, 90], fontStyle: 'italic' } },
            { content: fmt(Number(l.primeTTC)), styles: { halign: 'right', fontSize: 7.5, textColor: [90, 90, 90] } },
            { content: '', colSpan: 3 },
          ]);
        }
      }
    }

    body.push([
      { content: `Sous-total ${g.client}`, colSpan: 4, styles: { halign: 'right', fontStyle: 'bold' } },
      { content: fmt(g.total), styles: { halign: 'right', fontStyle: 'bold' } },
      { content: fmt(g.paid), styles: { halign: 'right', fontStyle: 'bold', textColor: [21, 128, 61] } },
      { content: fmt(g.total - g.paid), styles: { halign: 'right', fontStyle: 'bold', textColor: [185, 28, 28] } },
      { content: `${rate(g.paid, g.total).toFixed(0)} %`, styles: { halign: 'center', fontStyle: 'bold' } },
    ].map((c) => ({ ...c, styles: { ...c.styles, fillColor: [248, 250, 252] } })) as RowInput);
  }

  autoTable(doc, {
    startY: 65,
    head: [['N°', 'Mémoire', 'Année', 'Date', 'Total (DT)', 'Versé (DT)', 'Solde (DT)', 'Taux']],
    body,
    theme: 'grid',
    headStyles: { fillColor: GREEN, textColor: 255, fontSize: 8.5, halign: 'center' },
    styles: { fontSize: 8.5, cellPadding: 2, lineColor: [226, 232, 240], lineWidth: 0.2, overflow: 'linebreak' },
    columnStyles: {
      0: { cellWidth: 9, halign: 'center' },
      2: { cellWidth: 13, halign: 'center' },
      3: { cellWidth: 20, halign: 'center' },
      4: { cellWidth: 25 },
      5: { cellWidth: 25 },
      6: { cellWidth: 25 },
      7: { cellWidth: 14 },
    },
    margin: { left: 14, right: 14, bottom: 18 },
  });

  let y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  // ---- Récapitulatif par client (si plusieurs clients) ----
  if (groups.length > 1) {
    if (y > 240) { doc.addPage(); y = 20; }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...GREEN);
    doc.text('Récapitulatif par client', 14, y);
    autoTable(doc, {
      startY: y + 3,
      head: [['Client', 'Nb', 'Total (DT)', 'Versé (DT)', 'Solde (DT)', 'Taux']],
      body: groups.map((g) => [
        g.client,
        String(g.memoires.length),
        fmt(g.total),
        fmt(g.paid),
        fmt(g.total - g.paid),
        `${rate(g.paid, g.total).toFixed(1)} %`,
      ]),
      foot: [['TOTAL', String(memoires.length), fmt(grandTotal), fmt(grandPaid), fmt(grandSolde), `${rate(grandPaid, grandTotal).toFixed(1)} %`]],
      theme: 'striped',
      headStyles: { fillColor: GREEN, textColor: 255, fontSize: 8.5 },
      footStyles: { fillColor: [236, 245, 214], textColor: GREEN, fontStyle: 'bold' },
      styles: { fontSize: 8.5, cellPadding: 2 },
      columnStyles: {
        1: { halign: 'center', cellWidth: 12 },
        2: { halign: 'right', cellWidth: 28 },
        3: { halign: 'right', cellWidth: 28 },
        4: { halign: 'right', cellWidth: 28 },
        5: { halign: 'center', cellWidth: 18 },
      },
      margin: { left: 14, right: 14, bottom: 18 },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  }

  // ---- Bloc des totaux ----
  if (y > 225) { doc.addPage(); y = 20; }
  const boxW = 92;
  const boxX = right - boxW;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(...GREEN);
  doc.setLineWidth(0.4);
  doc.roundedRect(boxX, y, boxW, 34, 2, 2, 'FD');
  const rows: [string, string, [number, number, number]][] = [
    ['Total général', `${fmt(grandTotal)} DT`, GREEN],
    ['Total versé', `${fmt(grandPaid)} DT`, [21, 128, 61]],
    ['Solde restant', `${fmt(grandSolde)} DT`, [185, 28, 28]],
    ['Taux de réalisation', `${rate(grandPaid, grandTotal).toFixed(1)} %`, GREEN],
  ];
  rows.forEach(([label, value, color], i) => {
    const ly = y + 8 + i * 7.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(60, 60, 60);
    doc.text(label, boxX + 4, ly);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...color);
    doc.text(value, right - 4, ly, { align: 'right' });
  });

  // Barre de réalisation
  const barW = boxX - 14 - 8;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...GREEN);
  doc.text('Réalisation', 14, y + 8);
  doc.setFillColor(226, 232, 240);
  doc.roundedRect(14, y + 11, barW, 4, 2, 2, 'F');
  const pct = rate(grandPaid, grandTotal) / 100;
  if (pct > 0) {
    doc.setFillColor(...LIME);
    doc.roundedRect(14, y + 11, Math.max(4, barW * pct), 4, 2, 2, 'F');
  }

  y += 44;
  if (y > 255) { doc.addPage(); y = 20; }
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(10);
  doc.setTextColor(30, 30, 30);
  doc.text('Arrêté le présent décompte à la somme de :', 14, y);
  doc.setFont('helvetica', 'bold');
  const words = doc.splitTextToSize(numberToFrench(grandTotal), right - 14);
  doc.text(words, 14, y + 6);
  y += 6 + words.length * 5;
  if (grandSolde > 0.0005 && grandPaid > 0.0005) {
    doc.setFont('helvetica', 'italic');
    const soldeWords = doc.splitTextToSize(`dont un solde restant dû de : ${numberToFrench(grandSolde)}`, right - 14);
    doc.text(soldeWords, 14, y + 2);
    y += 2 + soldeWords.length * 5;
  }

  if (y + 25 > 280) { doc.addPage(); y = 20; }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(...GREEN);
  doc.text('Cachet et signature', right - 40, y + 12, { align: 'center' });

  // ---- Pied de page ----
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    const h = doc.internal.pageSize.getHeight();
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.3);
    doc.line(14, h - 12, right, h - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(...GREY);
    doc.text('Agence SHIRI FARES HAMZA — Décompte des mémoires de règlement', 14, h - 7);
    doc.text(`Page ${i} / ${pages}`, right, h - 7, { align: 'right' });
  }

  return doc;
}

export interface MergedDecompte {
  bytes: Uint8Array;
  /** Mémoires dont le PDF n'a pas pu être joint (pas de lien ou téléchargement impossible). */
  missing: MemoireDB[];
  attached: number;
}

/**
 * Ajoute, après le décompte, le PDF d'origine de chaque mémoire défalquée
 * (même ordre que dans le décompte : par client, puis par année et date).
 */
export async function mergeWithMemoirePDFs(
  decompte: jsPDF,
  memoires: MemoireDB[],
  paidMap: Record<string, number>,
  autoPrint = false
): Promise<MergedDecompte> {
  const merged = await PDFDocument.load(decompte.output('arraybuffer'));
  const ordered = groupByClient(memoires, paidMap).flatMap((g) => g.memoires);

  // Téléchargements en parallèle, fusion dans l'ordre.
  const sources = await Promise.all(
    ordered.map(async (m) => {
      if (!m.pdf_url) return null;
      try {
        const res = await fetch(m.pdf_url, { cache: 'no-store' });
        if (!res.ok) return null;
        return await PDFDocument.load(await res.arrayBuffer(), { ignoreEncryption: true });
      } catch {
        return null;
      }
    })
  );

  const missing: MemoireDB[] = [];
  let attached = 0;
  for (let i = 0; i < ordered.length; i++) {
    const src = sources[i];
    if (!src) { missing.push(ordered[i]); continue; }
    const pages = await merged.copyPages(src, src.getPageIndices());
    pages.forEach((p) => merged.addPage(p));
    attached++;
  }

  if (autoPrint) merged.addJavaScript('autoPrint', 'this.print({bUI: true, bSilent: false, bShrinkToFit: true});');
  return { bytes: await merged.save(), missing, attached };
}
