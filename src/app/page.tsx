"use client";

import { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  FileText, Save, List, CircleCheck as CheckCircle, Trash2, CirclePlus as PlusCircle, Calculator, Wallet, History, X,
  ChartPie as PieChart, TrendingUp, TrendingDown, ChevronLeft, ChevronDown, Search, Printer, Download, CalendarDays,
  Users, Layers, RefreshCw, CircleAlert as AlertCircle, Clock, Target, ListChecks, ChevronsUpDown, Receipt,
} from 'lucide-react';
import { format } from 'date-fns';
import {
  Branche, MemoireDB, byNewest, createdTime, MemoireLine, Paiement, clientKey, fmt, getMemoireYear, getPaid, initials, numberToFrench, rate,
} from '@/lib/memoires';
import { buildDecomptePDF, groupByClient, mergeWithMemoirePDFs } from '@/lib/decompte';

/* ============================================================
   Petits composants visuels
   ============================================================ */

function useCountUp(value: number, duration = 900) {
  const [display, setDisplay] = useState(0);
  const current = useRef(0);
  useEffect(() => {
    const from = current.current;
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      current.current = from + (value - from) * eased;
      setDisplay(current.current);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return display;
}

function AnimatedNumber({ value, decimals = 3, suffix = '' }: { value: number; decimals?: number; suffix?: string }) {
  const v = useCountUp(value);
  const text = decimals === 3 ? fmt(v) : v.toFixed(decimals);
  return <>{text}{suffix}</>;
}

function rateTone(r: number) {
  if (r >= 99.95) return { bar: 'bg-emerald-500', text: 'text-emerald-700', ring: '#10b981' };
  if (r >= 50) return { bar: 'bg-lime-500', text: 'text-lime-700', ring: '#84cc16' };
  if (r > 0) return { bar: 'bg-amber-500', text: 'text-amber-700', ring: '#f59e0b' };
  return { bar: 'bg-rose-500', text: 'text-rose-700', ring: '#f43f5e' };
}

function ProgressBar({ value, height = 'h-2', showLabel = false }: { value: number; height?: string; showLabel?: boolean }) {
  const tone = rateTone(value);
  return (
    <div className="flex items-center gap-2 w-full">
      <div className={`flex-1 ${height} rounded-full bg-slate-200/80 overflow-hidden`}>
        <div className={`${height} ${tone.bar} rounded-full bar-grow relative overflow-hidden`} style={{ width: `${value}%` }}>
          <span className="absolute inset-0 shimmer" />
        </div>
      </div>
      {showLabel && <span className={`text-xs font-bold tabular-nums w-12 text-right ${tone.text}`}>{value.toFixed(1)}%</span>}
    </div>
  );
}

function RateRing({ value, size = 120, stroke = 12, label = 'Réalisation' }: { value: number; size?: number; stroke?: number; label?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const tone = rateTone(value);
  const shown = useCountUp(value);
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e2e8f0" strokeWidth={stroke} />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke={tone.ring} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)}
          className="ring-draw" style={{ ['--c' as string]: c, transition: 'stroke-dashoffset .8s cubic-bezier(.2,.8,.2,1)' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={`font-extrabold tabular-nums ${size >= 140 ? 'text-3xl' : 'text-xl'} text-slate-800`}>{shown.toFixed(1)}%</span>
        <span className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">{label}</span>
      </div>
    </div>
  );
}

function Checkbox({ checked, indeterminate = false, onChange, title }: { checked: boolean; indeterminate?: boolean; onChange: () => void; title?: string }) {
  return (
    <input
      type="checkbox"
      title={title}
      className="pro-check"
      checked={checked}
      ref={(el) => { if (el) el.indeterminate = indeterminate && !checked; }}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
    />
  );
}

function StatusBadge({ statut }: { statut: string }) {
  if (statut === 'Payée')
    return <span className="badge bg-emerald-50 text-emerald-700 ring-emerald-600/20"><CheckCircle size={12} />Payée</span>;
  if (statut === 'Partiellement payée')
    return <span className="badge bg-amber-50 text-amber-700 ring-amber-600/20"><Clock size={12} />Partielle</span>;
  return <span className="badge bg-rose-50 text-rose-700 ring-rose-600/20"><AlertCircle size={12} />Non payée</span>;
}

function KpiCard({ icon: Icon, label, value, suffix = ' DT', decimals = 3, accent, delay = 0 }: {
  icon: React.ComponentType<{ size?: number; className?: string }>; label: string; value: number; suffix?: string; decimals?: number; accent: string; delay?: number;
}) {
  return (
    <div className="kpi-card animate-rise" style={{ animationDelay: `${delay}ms` }}>
      <div className={`kpi-icon ${accent}`}><Icon size={20} /></div>
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
        <p className="text-xl font-extrabold text-slate-800 tabular-nums truncate">
          <AnimatedNumber value={value} decimals={decimals} suffix={suffix} />
        </p>
      </div>
    </div>
  );
}

function Donut({ segments, size = 200, strokeWidth = 26, centerValue, centerLabel }: {
  segments: { value: number; color: string; label: string; onClick?: () => void; active?: boolean }[];
  size?: number; strokeWidth?: number; centerValue: string; centerLabel: string;
}) {
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const totalSeg = segments.reduce((a, s) => a + s.value, 0) || 1;
  const gap = segments.filter((s) => s.value > 0).length > 1 ? 4 : 0;
  const offsets = segments.map((_, i) =>
    segments.slice(0, i).reduce((a, s) => a + (s.value / totalSeg) * circumference, 0)
  );
  return (
    <div className="flex flex-col items-center">
      <div className="relative" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90">
          <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#f1f5f9" strokeWidth={strokeWidth} />
          {segments.map((seg, i) => {
            const len = (seg.value / totalSeg) * circumference;
            const el = seg.value > 0 ? (
              <circle
                key={i} cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={seg.color} strokeWidth={strokeWidth}
                strokeDasharray={`${Math.max(0, len - gap)} ${circumference - Math.max(0, len - gap)}`}
                strokeDashoffset={-offsets[i]}
                className={`${seg.onClick ? 'cursor-pointer' : ''} donut-seg`}
                style={{ opacity: seg.active === false ? 0.35 : 1 }}
                onClick={seg.onClick}
              >
                <title>{`${seg.label} : ${seg.value}`}</title>
              </circle>
            ) : null;
            return el;
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-4xl font-extrabold tracking-tight text-slate-800">{centerValue}</span>
          <span className="text-xs text-slate-500 mt-1 font-medium">{centerLabel}</span>
        </div>
      </div>
      <div className="flex flex-wrap justify-center gap-2 mt-5">
        {segments.map((s, i) => (
          <button
            key={i} onClick={s.onClick}
            className={`flex items-center gap-2 text-sm rounded-full px-3 py-1.5 border transition-all ${s.active ? 'border-slate-300 bg-slate-100' : 'border-transparent hover:bg-slate-100'} ${s.onClick ? 'cursor-pointer' : 'cursor-default'}`}
          >
            <span className="w-3 h-3 rounded-full" style={{ background: s.color }} />
            <span className="text-slate-600">{s.label}</span>
            <span className="font-bold text-slate-800">{s.value}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/* ============================================================
   Page
   ============================================================ */

type Tab = 'create' | 'view' | 'stats';
type StatutFilter = 'all' | 'Payée' | 'Partiellement payée' | 'Non payée';

export default function Home() {
  const [activeTab, setActiveTab] = useState<Tab>('view');
  const [memoireTitre, setMemoireTitre] = useState('');

  // Form State
  const [branche, setBranche] = useState<Branche>('Automobile');
  const [numeroContrat, setNumeroContrat] = useState('');
  const [detailsContrat, setDetailsContrat] = useState('');
  const [client, setClient] = useState('');
  const [primeTTC, setPrimeTTC] = useState('');
  const [echeance, setEcheance] = useState('');
  const [immatriculation, setImmatriculation] = useState('');
  const [lines, setLines] = useState<MemoireLine[]>([]);

  // Données
  const [memoires, setMemoires] = useState<MemoireDB[]>([]);
  const [paidMap, setPaidMap] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  // Filtres & sélection (liste)
  const [yearFilter, setYearFilter] = useState<'all' | number>('all');
  const [clientFilter, setClientFilter] = useState<string>('all');
  const [statutFilter, setStatutFilter] = useState<StatutFilter>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  // Décompte
  const [decompteOpen, setDecompteOpen] = useState(false);
  const [includeDetails, setIncludeDetails] = useState(true);
  const [printing, setPrinting] = useState(false);
  const [attachPdfs, setAttachPdfs] = useState(true);

  // Paiement partiel
  const [partialModal, setPartialModal] = useState<{ memoireId: string; client: string; total: number; paid: number } | null>(null);
  const [partialMontant, setPartialMontant] = useState('');
  const [partialDate, setPartialDate] = useState(new Date().toISOString().split('T')[0]);
  const [partialNote, setPartialNote] = useState('');
  const [savingPartial, setSavingPartial] = useState(false);

  // Historique
  const [historyModal, setHistoryModal] = useState<{ memoireId: string; client: string } | null>(null);
  const [historyPaiements, setHistoryPaiements] = useState<Paiement[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyDeletingId, setHistoryDeletingId] = useState<string | null>(null);

  // Statistiques
  const [statsYear, setStatsYear] = useState<'all' | number>('all');
  const [statsDrilldown, setStatsDrilldown] = useState<'none' | 'Payée' | 'Partiellement payée' | 'Non payée'>('none');
  const [showAllClients, setShowAllClients] = useState(false);

  const branches: Branche[] = ['Automobile', 'MRH', 'MRP', 'MRE', 'MRA', 'Santé', 'Vie', 'Incendie', 'Ristourne'];

  const showToast = (message: string, type: 'success' | 'error') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  /* ---------------- Création ---------------- */

  const handleAddLine = (e: React.FormEvent) => {
    e.preventDefault();
    if (!client || !primeTTC || !echeance || !numeroContrat) {
      showToast('Veuillez remplir les champs obligatoires', 'error');
      return;
    }
    if (branche === 'Automobile' && !immatriculation) {
      showToast("L'immatriculation est obligatoire pour l'Automobile", 'error');
      return;
    }
    let finalPrime = parseFloat(primeTTC);
    finalPrime = branche === 'Ristourne' ? -Math.abs(finalPrime) : Math.abs(finalPrime);

    setLines([...lines, {
      id: crypto.randomUUID(), branche, numeroContrat, detailsContrat, client, primeTTC: finalPrime, echeance,
      immatriculation: branche === 'Automobile' ? immatriculation : undefined,
    }]);
    setBranche('Automobile'); setNumeroContrat(''); setDetailsContrat(''); setClient(''); setPrimeTTC(''); setEcheance(''); setImmatriculation('');
  };

  const removeLine = (id: string) => setLines(lines.filter((l) => l.id !== id));
  const totalPrimes = lines.reduce((acc, curr) => acc + curr.primeTTC, 0);

  const generatePDF = async () => {
    if (lines.length === 0) return;
    setLoading(true);
    try {
      const doc = new jsPDF('landscape');
      const logo = new Image();
      logo.src = '/logo.png';
      await new Promise((resolve) => { logo.onload = resolve; logo.onerror = resolve; });
      if (logo.complete && logo.naturalHeight !== 0) doc.addImage(logo, 'PNG', 15, 10, 40, 25);

      doc.setFontSize(11); doc.setFont('helvetica', 'bold'); doc.setTextColor(37, 106, 84);
      doc.text('Agence SHIRI FARES HAMZA', 280, 15, { align: 'right' });
      doc.setFontSize(10); doc.setFont('helvetica', 'normal'); doc.setTextColor(100, 100, 100);
      doc.text('LE LEADER DES ASSUREURS', 280, 21, { align: 'right' });
      doc.text('TEL 72486210', 280, 27, { align: 'right' });
      doc.text('MATEUR', 280, 33, { align: 'right' });

      doc.setFontSize(18); doc.setTextColor(37, 106, 84); doc.setFont('helvetica', 'bold');
      const finalTitle = memoireTitre.trim() !== '' ? memoireTitre.toUpperCase() : 'MÉMOIRE DE RÈGLEMENT';
      doc.text(finalTitle, 148, 50, { align: 'center' });

      doc.setFontSize(12); doc.setTextColor(0, 0, 0);
      doc.text(`Date : ${format(new Date(), 'dd/MM/yyyy')}`, 15, 60);
      doc.text(`Client Principal : ${lines[0].client}`, 15, 68);

      autoTable(doc, {
        startY: 75,
        head: [['Branche', 'N° Contrat', 'Client', 'Détails', 'Échéance', 'Immatriculation', 'Prime TTC (DT)']],
        body: lines.map((line) => [
          line.branche, line.numeroContrat, line.client, line.detailsContrat || '-',
          format(new Date(line.echeance), 'dd/MM/yyyy'), line.immatriculation || '-', line.primeTTC.toFixed(3),
        ]),
        theme: 'grid',
        headStyles: { fillColor: [37, 106, 84], textColor: 255 },
        styles: { fontSize: 11, cellPadding: 4 },
        columnStyles: { 6: { halign: 'right' } },
      });

      const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 15;
      doc.setFontSize(14); doc.setFont('helvetica', 'bold');
      doc.text(`Total des primes : ${totalPrimes.toFixed(3)} DT`, 280, finalY, { align: 'right' });
      doc.setFontSize(11); doc.setFont('helvetica', 'italic');
      doc.text('Arrêté la présente mémoire à la somme de :', 15, finalY);
      doc.text(numberToFrench(totalPrimes), 15, finalY + 7);

      const fileName = `Memoire_${lines[0].client.replace(/[^a-zA-Z0-9]/g, '_')}_${format(new Date(), 'yyyyMMdd_HHmmss')}.pdf`;
      doc.save(fileName);

      const { error: uploadError } = await supabase.storage.from('memoires_pdf')
        .upload(fileName, doc.output('arraybuffer'), { contentType: 'application/pdf', upsert: false });
      if (uploadError) throw new Error(`Erreur Supabase Storage : ${uploadError.message || "Impossible d'enregistrer le fichier"}`);

      const { data: publicUrlData } = supabase.storage.from('memoires_pdf').getPublicUrl(fileName);

      const memoireToSave = {
        client: lines[0].client,
        titre: finalTitle,
        date_memoire: new Date().toISOString().split('T')[0],
        total_prime: totalPrimes,
        statut: 'Non payée',
        date_paiement: null,
        pdf_url: publicUrlData.publicUrl,
        details: lines, // lignes conservées pour le décompte détaillé
      };

      let { error } = await supabase.from('memoires').insert([memoireToSave]);
      if (error && /details/i.test(error.message)) {
        // La colonne `details` n'existe pas encore : on enregistre sans les lignes.
        const { details: _omit, ...withoutDetails } = memoireToSave;
        void _omit;
        ({ error } = await supabase.from('memoires').insert([withoutDetails]));
      }
      if (error) throw error;

      showToast('Mémoire générée et enregistrée avec succès', 'success');
      setLines([]);
      setMemoireTitre('');
    } catch (error: unknown) {
      showToast("Erreur lors de l'enregistrement : " + (error as Error)?.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  /* ---------------- Chargement ---------------- */

  const fetchMemoires = async () => {
    setFetching(true);
    try {
      const { data, error } = await supabase.from('memoires').select('*').order('date_memoire', { ascending: false });
      if (error) throw error;
      setMemoires(((data || []) as MemoireDB[]).sort(byNewest));

      const { data: allPaiements, error: pErr } = await supabase.from('paiements').select('memoire_id, montant');
      if (!pErr && allPaiements) {
        const map: Record<string, number> = {};
        for (const p of allPaiements) map[p.memoire_id] = (map[p.memoire_id] || 0) + Number(p.montant);
        setPaidMap(map);
      } else {
        setPaidMap({});
      }
    } catch (error: unknown) {
      showToast('Erreur chargement : ' + (error as Error)?.message, 'error');
    } finally {
      setFetching(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'view' || activeTab === 'stats') fetchMemoires();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  /* ---------------- Paiements ---------------- */

  const openPartialModal = (m: MemoireDB) => {
    setPartialModal({ memoireId: m.id, client: m.client, total: Number(m.total_prime), paid: paidMap[m.id] || 0 });
    setPartialMontant('');
    setPartialDate(new Date().toISOString().split('T')[0]);
    setPartialNote('');
  };
  const closePartialModal = () => { setPartialModal(null); setPartialMontant(''); setPartialNote(''); };

  const savePartialPayment = async () => {
    if (!partialModal) return;
    const montant = parseFloat(partialMontant);
    if (isNaN(montant) || montant <= 0) return showToast('Veuillez saisir un montant valide', 'error');
    if (!partialDate) return showToast('Veuillez saisir une date de paiement', 'error');
    const remaining = partialModal.total - partialModal.paid;
    if (montant > remaining + 0.001) return showToast(`Le montant dépasse le solde restant (${fmt(remaining)} DT)`, 'error');

    setSavingPartial(true);
    try {
      const { error } = await supabase.from('paiements').insert([{
        memoire_id: partialModal.memoireId, montant, date_paiement: partialDate, note: partialNote.trim() || null,
      }]);
      if (error) throw error;

      const newPaid = partialModal.paid + montant;
      const isFullyPaid = newPaid >= partialModal.total - 0.001;
      const update = isFullyPaid
        ? { statut: 'Payée', date_paiement: partialDate }
        : { statut: 'Partiellement payée', date_paiement: null };
      await supabase.from('memoires').update(update).eq('id', partialModal.memoireId);
      setMemoires((prev) => prev.map((m) => (m.id === partialModal.memoireId ? { ...m, ...update } : m)));
      setPaidMap((prev) => ({ ...prev, [partialModal.memoireId]: newPaid }));
      showToast(isFullyPaid ? 'Mémoire entièrement liquidée' : 'Paiement partiel enregistré', 'success');
      closePartialModal();
    } catch (error: unknown) {
      showToast('Erreur enregistrement paiement : ' + (error as Error)?.message, 'error');
    } finally {
      setSavingPartial(false);
    }
  };

  const openHistoryModal = async (m: MemoireDB) => {
    setHistoryModal({ memoireId: m.id, client: m.client });
    setHistoryPaiements([]);
    setHistoryLoading(true);
    try {
      const { data, error } = await supabase.from('paiements').select('*').eq('memoire_id', m.id).order('date_paiement', { ascending: false });
      if (error) throw error;
      setHistoryPaiements((data || []) as Paiement[]);
    } catch (error: unknown) {
      showToast('Erreur chargement historique : ' + (error as Error)?.message, 'error');
    } finally {
      setHistoryLoading(false);
    }
  };
  const closeHistoryModal = () => { setHistoryModal(null); setHistoryPaiements([]); setHistoryDeletingId(null); };

  const deletePaiement = async (paiementId: string, memoireId: string) => {
    setHistoryDeletingId(paiementId);
    try {
      const { error } = await supabase.from('paiements').delete().eq('id', paiementId);
      if (error) throw error;
      setHistoryPaiements((prev) => prev.filter((p) => p.id !== paiementId));
      const removed = historyPaiements.find((p) => p.id === paiementId);
      if (removed) {
        const newPaid = (paidMap[memoireId] || 0) - Number(removed.montant);
        setPaidMap((prev) => ({ ...prev, [memoireId]: Math.max(0, newPaid) }));
        const statut = newPaid <= 0.001 ? 'Non payée' : 'Partiellement payée';
        await supabase.from('memoires').update({ statut, date_paiement: null }).eq('id', memoireId);
        setMemoires((prev) => prev.map((m) => (m.id === memoireId ? { ...m, statut, date_paiement: null } : m)));
      }
      showToast('Paiement supprimé', 'success');
    } catch (error: unknown) {
      showToast('Erreur suppression : ' + (error as Error)?.message, 'error');
    } finally {
      setHistoryDeletingId(null);
    }
  };

  /* ---------------- Classement par année & client ---------------- */

  const years = useMemo(() => {
    const counts = new Map<number, number>();
    for (const m of memoires) counts.set(getMemoireYear(m), (counts.get(getMemoireYear(m)) || 0) + 1);
    return [...counts.entries()].sort((a, b) => b[0] - a[0]);
  }, [memoires]);

  const memoiresOfYear = useMemo(
    () => (yearFilter === 'all' ? memoires : memoires.filter((m) => getMemoireYear(m) === yearFilter)),
    [memoires, yearFilter]
  );

  const clientOptions = useMemo(() => {
    const map = new Map<string, { name: string; count: number }>();
    for (const m of memoiresOfYear) {
      const k = clientKey(m.client);
      const e = map.get(k);
      if (e) e.count++; else map.set(k, { name: m.client.trim(), count: 1 });
    }
    return [...map.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name, 'fr'));
  }, [memoiresOfYear]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return memoiresOfYear.filter((m) => {
      if (clientFilter !== 'all' && clientKey(m.client) !== clientFilter) return false;
      if (statutFilter !== 'all') {
        const s = m.statut === 'Payée' || m.statut === 'Partiellement payée' ? m.statut : 'Non payée';
        if (s !== statutFilter) return false;
      }
      if (q && !(`${m.titre || ''} ${m.client}`.toLowerCase().includes(q))) return false;
      return true;
    });
  }, [memoiresOfYear, clientFilter, statutFilter, search]);

  type ClientGroup = { key: string; name: string; items: MemoireDB[]; total: number; paid: number };
  type YearGroup = { year: number; clients: ClientGroup[]; items: MemoireDB[]; total: number; paid: number };

  const grouped = useMemo<YearGroup[]>(() => {
    const byYear = new Map<number, Map<string, ClientGroup>>();
    for (const m of filtered) {
      const y = getMemoireYear(m);
      if (!byYear.has(y)) byYear.set(y, new Map());
      const cmap = byYear.get(y)!;
      const k = clientKey(m.client);
      if (!cmap.has(k)) cmap.set(k, { key: `${y}|${k}`, name: m.client.trim(), items: [], total: 0, paid: 0 });
      const g = cmap.get(k)!;
      g.items.push(m);
      g.total += Number(m.total_prime);
      g.paid += getPaid(m, paidMap);
    }
    return [...byYear.entries()].sort((a, b) => b[0] - a[0]).map(([year, cmap]) => {
      const clients = [...cmap.values()];
      clients.forEach((c) => c.items.sort(byNewest));
      // Clients classés selon leur mémoire la plus récente
      clients.sort((a, b) => createdTime(b.items[0]) - createdTime(a.items[0]));
      return {
        year, clients,
        items: clients.flatMap((c) => c.items),
        total: clients.reduce((a, c) => a + c.total, 0),
        paid: clients.reduce((a, c) => a + c.paid, 0),
      };
    });
  }, [filtered, paidMap]);

  const filteredTotals = useMemo(() => {
    const total = filtered.reduce((a, m) => a + Number(m.total_prime), 0);
    const paid = filtered.reduce((a, m) => a + getPaid(m, paidMap), 0);
    return { total, paid, solde: total - paid, count: filtered.length };
  }, [filtered, paidMap]);

  const selectedMemoires = useMemo(() => memoires.filter((m) => selected.has(m.id)), [memoires, selected]);
  const selTotals = useMemo(() => {
    const total = selectedMemoires.reduce((a, m) => a + Number(m.total_prime), 0);
    const paid = selectedMemoires.reduce((a, m) => a + getPaid(m, paidMap), 0);
    const clients = new Set(selectedMemoires.map((m) => clientKey(m.client))).size;
    return { total, paid, solde: total - paid, clients };
  }, [selectedMemoires, paidMap]);

  const toggleOne = (id: string) =>
    setSelected((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const toggleMany = (items: MemoireDB[]) =>
    setSelected((prev) => {
      const n = new Set(prev);
      const all = items.every((m) => n.has(m.id));
      items.forEach((m) => (all ? n.delete(m.id) : n.add(m.id)));
      return n;
    });

  const selState = (items: MemoireDB[]) => {
    const c = items.filter((m) => selected.has(m.id)).length;
    return { checked: c > 0 && c === items.length, indeterminate: c > 0 && c < items.length };
  };

  const toggleCollapse = (key: string) =>
    setCollapsed((prev) => { const n = new Set(prev); if (n.has(key)) n.delete(key); else n.add(key); return n; });

  const allGroupKeys = grouped.flatMap((y) => y.clients.map((c) => c.key));
  const allCollapsed = allGroupKeys.length > 0 && allGroupKeys.every((k) => collapsed.has(k));

  const printDecompte = async (mode: 'print' | 'download') => {
    if (selectedMemoires.length === 0) return;
    const win = mode === 'print' ? window.open('', '_blank') : null;
    setPrinting(true);
    try {
      const doc = await buildDecomptePDF(selectedMemoires, paidMap, includeDetails);
      const fileName = `Decompte_${format(new Date(), 'yyyyMMdd_HHmmss')}.pdf`;

      if (!attachPdfs) {
        if (mode === 'download') {
          doc.save(fileName);
        } else {
          doc.autoPrint();
          const url = String(doc.output('bloburl'));
          if (win) win.location.href = url; else window.open(url, '_blank');
        }
        showToast('Décompte généré', 'success');
        return;
      }

      // Décompte + PDF d'origine des mémoires défalquées, en un seul fichier
      const { bytes, missing, attached } = await mergeWithMemoirePDFs(doc, selectedMemoires, paidMap, mode === 'print');
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
      if (mode === 'download') {
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      } else if (win) {
        win.location.href = url;
      } else {
        window.open(url, '_blank');
      }

      if (missing.length > 0) {
        const names = missing.slice(0, 3).map((m) => m.titre || m.client).join(', ');
        showToast(
          `Décompte généré avec ${attached} PDF joint(s). ${missing.length} PDF introuvable(s) : ${names}${missing.length > 3 ? '…' : ''}`,
          'error'
        );
      } else {
        showToast(`Décompte généré avec ${attached} PDF de mémoire(s) joint(s)`, 'success');
      }
    } catch (error: unknown) {
      win?.close();
      showToast('Erreur génération du décompte : ' + (error as Error)?.message, 'error');
    } finally {
      setPrinting(false);
    }
  };

  /* ---------------- Statistiques ---------------- */

  const stats = useMemo(() => {
    const list = statsYear === 'all' ? memoires : memoires.filter((m) => getMemoireYear(m) === statsYear);
    const norm = (s: string) => (s === 'Payée' || s === 'Partiellement payée' ? s : 'Non payée');
    const total = list.reduce((a, m) => a + Number(m.total_prime), 0);
    const paid = list.reduce((a, m) => a + getPaid(m, paidMap), 0);
    const counts = {
      'Payée': list.filter((m) => norm(m.statut) === 'Payée').length,
      'Partiellement payée': list.filter((m) => norm(m.statut) === 'Partiellement payée').length,
      'Non payée': list.filter((m) => norm(m.statut) === 'Non payée').length,
    };
    const perYear = years.map(([y]) => {
      const items = memoires.filter((m) => getMemoireYear(m) === y);
      const t = items.reduce((a, m) => a + Number(m.total_prime), 0);
      const p = items.reduce((a, m) => a + getPaid(m, paidMap), 0);
      return { year: y, count: items.length, total: t, paid: p };
    });
    const perClient = groupByClient(list, paidMap).sort((a, b) => b.total - a.total);
    const drill = statsDrilldown === 'none' ? [] : list.filter((m) => norm(m.statut) === statsDrilldown).sort(byNewest);
    return { list, total, paid, counts, perYear, perClient, drill };
  }, [memoires, paidMap, statsYear, years, statsDrilldown]);

  /* ============================================================
     Rendu
     ============================================================ */

  const tabs: { id: Tab; label: string; icon: React.ComponentType<{ size?: number }> }[] = [
    { id: 'create', label: 'Créer', icon: PlusCircle },
    { id: 'view', label: 'Mémoires', icon: List },
    { id: 'stats', label: 'Statistiques', icon: PieChart },
  ];

  const YearPills = ({ value, onChange }: { value: 'all' | number; onChange: (v: 'all' | number) => void }) => (
    <div className="flex flex-wrap gap-2">
      <button onClick={() => onChange('all')} className={`year-pill ${value === 'all' ? 'year-pill-active' : ''}`}>
        <Layers size={14} /> Toutes <span className="year-count">{memoires.length}</span>
      </button>
      {years.map(([y, c]) => (
        <button key={y} onClick={() => onChange(y)} className={`year-pill ${value === y ? 'year-pill-active' : ''}`}>
          <CalendarDays size={14} /> {y} <span className="year-count">{c}</span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col items-center app-bg">
      {/* Toast */}
      {toast && (
        <div className={`fixed top-5 right-5 z-[70] px-5 py-3 rounded-xl shadow-2xl text-white animate-toast flex items-center gap-3 ${toast.type === 'success' ? 'bg-emerald-600' : 'bg-rose-600'}`}>
          {toast.type === 'success' ? <CheckCircle size={20} /> : <AlertCircle size={20} />}
          <span className="font-medium">{toast.message}</span>
        </div>
      )}

      {/* En-tête */}
      <header className="w-full app-header sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 md:px-8 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="bg-white rounded-xl p-1.5 shadow-md hidden sm:block">
              <img src="/logo.png" alt="Logo" className="h-9 object-contain" onError={(e) => { e.currentTarget.parentElement!.style.display = 'none'; }} />
            </div>
            <div>
              <h1 className="text-lg md:text-xl font-extrabold text-white flex items-center gap-2 tracking-tight">
                <Calculator className="text-lime-300 h-6 w-6" />
                Mémoires de Règlement
              </h1>
              <p className="text-[11px] text-emerald-100/80 font-medium hidden md:block">Agence SHIRI FARES HAMZA · Mateur</p>
            </div>
          </div>
          <nav className="flex gap-1 bg-white/10 p-1 rounded-xl backdrop-blur">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => { setActiveTab(t.id); if (t.id === 'stats') setStatsDrilldown('none'); }}
                className={`nav-btn ${activeTab === t.id ? 'nav-btn-active' : ''}`}
              >
                <t.icon size={17} />
                <span className="hidden sm:inline">{t.label}</span>
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="flex-1 w-full max-w-7xl p-4 md:p-8 pb-36">
        {/* ======================= CRÉER ======================= */}
        {activeTab === 'create' && (
          <div className="space-y-6 animate-fade-in">
            <div className="card p-6">
              <h2 className="section-title mb-6"><FileText className="text-lime-600" size={22} />Nouvelle ligne de mémoire</h2>
              <form onSubmit={handleAddLine} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
                <div>
                  <label className="field-label">Branche <span className="text-rose-500">*</span></label>
                  <select
                    className="input-field cursor-pointer" value={branche} required
                    onChange={(e) => {
                      const val = e.target.value as Branche;
                      setBranche(val);
                      if (val === 'Ristourne' && primeTTC && parseFloat(primeTTC) > 0) setPrimeTTC('-' + primeTTC);
                      else if (val !== 'Ristourne' && primeTTC && parseFloat(primeTTC) < 0) setPrimeTTC(Math.abs(parseFloat(primeTTC)).toString());
                    }}
                  >
                    {branches.map((b) => <option key={b} value={b}>{b}</option>)}
                  </select>
                </div>
                <div>
                  <label className="field-label">N° Contrat <span className="text-rose-500">*</span></label>
                  <input type="text" className="input-field uppercase" placeholder="Numéro du contrat" value={numeroContrat} onChange={(e) => setNumeroContrat(e.target.value)} required />
                </div>
                <div>
                  <label className="field-label">Client <span className="text-rose-500">*</span></label>
                  <input type="text" className="input-field" placeholder="Nom du client" value={client} onChange={(e) => setClient(e.target.value)} required />
                </div>
                <div>
                  <label className="field-label">Détails <span className="text-slate-400 font-normal">(optionnel)</span></label>
                  <input type="text" className="input-field" placeholder="Détails du contrat" value={detailsContrat} onChange={(e) => setDetailsContrat(e.target.value)} />
                </div>
                <div>
                  <label className="field-label">Prime TTC (DT) <span className="text-rose-500">*</span></label>
                  <input
                    type="number" step="0.001" min={branche !== 'Ristourne' ? '0' : undefined} max={branche === 'Ristourne' ? '0' : undefined}
                    className="input-field" placeholder="0.000" value={primeTTC} onChange={(e) => setPrimeTTC(e.target.value)} required
                  />
                </div>
                <div>
                  <label className="field-label">Échéance <span className="text-rose-500">*</span></label>
                  <input type="date" className="input-field cursor-pointer" value={echeance} onChange={(e) => setEcheance(e.target.value)} required />
                </div>
                <div>
                  <label className={`field-label ${branche !== 'Automobile' ? 'text-slate-400' : ''}`}>
                    Immatriculation {branche === 'Automobile' && <span className="text-rose-500">*</span>}
                  </label>
                  <input
                    type="text" className="input-field disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed uppercase"
                    placeholder="Ex: 123 TUN 4567" value={immatriculation} onChange={(e) => setImmatriculation(e.target.value)}
                    disabled={branche !== 'Automobile'} required={branche === 'Automobile'}
                  />
                </div>
                <div>
                  <button type="submit" className="btn-primary w-full h-[42px]"><PlusCircle size={18} />Ajouter la ligne</button>
                </div>
              </form>
            </div>

            <div className="card overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100 flex justify-between items-center">
                <h3 className="font-bold text-slate-800 text-lg flex items-center gap-2"><ListChecks size={20} className="text-lime-600" />Lignes à inclure <span className="text-sm font-medium text-slate-400">({lines.length})</span></h3>
                <span className="bg-lime-100 text-emerald-800 px-3 py-1 rounded-full text-sm font-bold tabular-nums">Total : {fmt(totalPrimes)} DT</span>
              </div>
              <div className="overflow-x-auto">
                <table className="pro-table">
                  <thead>
                    <tr>
                      <th>Branche</th><th>N° Contrat</th><th>Client</th><th>Détails</th><th className="text-right">Prime TTC</th><th>Échéance</th><th>Immatriculation</th><th className="text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lines.length === 0 ? (
                      <tr><td colSpan={8} className="py-10 text-center text-slate-400 italic">Aucune ligne saisie. Remplissez le formulaire ci-dessus pour commencer.</td></tr>
                    ) : lines.map((line) => (
                      <tr key={line.id} className="animate-fade-in">
                        <td><span className="chip">{line.branche}</span></td>
                        <td className="font-mono text-xs">{line.numeroContrat}</td>
                        <td>{line.client}</td>
                        <td className="text-slate-500">{line.detailsContrat || '-'}</td>
                        <td className={`text-right font-bold tabular-nums ${line.primeTTC < 0 ? 'text-rose-600' : 'text-emerald-800'}`}>{fmt(line.primeTTC)}</td>
                        <td>{format(new Date(line.echeance), 'dd/MM/yyyy')}</td>
                        <td>{line.immatriculation || '-'}</td>
                        <td className="text-center">
                          <button onClick={() => removeLine(line.id)} className="icon-btn text-rose-500 hover:bg-rose-50" title="Supprimer la ligne"><Trash2 size={17} /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {lines.length > 0 && (
                <div className="p-5 bg-slate-50/70 border-t border-slate-100 flex flex-col sm:flex-row items-end justify-between gap-4">
                  <div className="w-full sm:w-1/2">
                    <label className="field-label">Titre de la mémoire <span className="text-slate-400 font-normal">(incluez l&apos;année, ex. … 2026)</span></label>
                    <input type="text" className="input-field font-semibold" placeholder="Ex: MÉMOIRE DE RÈGLEMENT MR X 2026" value={memoireTitre} onChange={(e) => setMemoireTitre(e.target.value)} />
                  </div>
                  <button onClick={generatePDF} disabled={loading} className="btn-secondary py-3 px-6 text-base whitespace-nowrap">
                    {loading ? <RefreshCw size={20} className="animate-spin" /> : <FileText size={20} />}
                    {loading ? 'Génération en cours…' : 'Générer la mémoire'}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ======================= LISTE ======================= */}
        {activeTab === 'view' && (
          <div className="space-y-6 animate-fade-in">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="section-title"><Receipt className="text-lime-600" size={24} />Mémoires de règlement</h2>
                <p className="text-sm text-slate-500 mt-1">Classées par année (tirée du titre) puis par client principal. Cochez des mémoires pour établir un décompte.</p>
              </div>
              <button onClick={fetchMemoires} className="btn-ghost self-start" disabled={fetching}>
                <RefreshCw size={16} className={fetching ? 'animate-spin' : ''} />Actualiser
              </button>
            </div>

            <YearPills value={yearFilter} onChange={(v) => { setYearFilter(v); setClientFilter('all'); }} />

            {/* Barre de filtres */}
            <div className="card p-3 flex flex-col lg:flex-row gap-3">
              <div className="relative flex-1">
                <Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input className="input-field pl-10" placeholder="Rechercher un titre ou un client…" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <div className="relative lg:w-72">
                <Users size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <select className="input-field pl-10 cursor-pointer" value={clientFilter} onChange={(e) => setClientFilter(e.target.value)}>
                  <option value="all">Tous les clients ({clientOptions.length})</option>
                  {clientOptions.map(([k, v]) => <option key={k} value={k}>{v.name} ({v.count})</option>)}
                </select>
              </div>
              <select className="input-field lg:w-52 cursor-pointer" value={statutFilter} onChange={(e) => setStatutFilter(e.target.value as StatutFilter)}>
                <option value="all">Tous les statuts</option>
                <option value="Non payée">Non payées</option>
                <option value="Partiellement payée">Partiellement payées</option>
                <option value="Payée">Payées</option>
              </select>
              <div className="flex gap-2">
                <button className="btn-ghost whitespace-nowrap" onClick={() => toggleMany(filtered)} disabled={filtered.length === 0}>
                  <ListChecks size={16} />{selState(filtered).checked ? 'Désélectionner' : 'Tout cocher'}
                </button>
                <button className="btn-ghost" title={allCollapsed ? 'Tout déplier' : 'Tout replier'}
                  onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(allGroupKeys))}>
                  <ChevronsUpDown size={16} />
                </button>
              </div>
            </div>

            {/* KPI du filtre courant */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
              <KpiCard icon={FileText} label="Mémoires" value={filteredTotals.count} decimals={0} suffix="" accent="bg-sky-100 text-sky-700" />
              <KpiCard icon={Calculator} label="Montant total" value={filteredTotals.total} accent="bg-emerald-100 text-emerald-800" delay={60} />
              <KpiCard icon={TrendingUp} label="Encaissé" value={filteredTotals.paid} accent="bg-lime-100 text-lime-700" delay={120} />
              <KpiCard icon={TrendingDown} label="Reste à encaisser" value={filteredTotals.solde} accent="bg-rose-100 text-rose-700" delay={180} />
              <div className="kpi-card col-span-2 lg:col-span-1 animate-rise justify-center" style={{ animationDelay: '240ms' }}>
                <RateRing value={rate(filteredTotals.paid, filteredTotals.total)} size={84} stroke={9} label="Taux" />
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Taux de réalisation</p>
                  <p className="text-xs text-slate-500">encaissé / émis</p>
                </div>
              </div>
            </div>

            {/* Groupes */}
            {fetching && memoires.length === 0 ? (
              <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="card h-20 skeleton" />)}</div>
            ) : grouped.length === 0 ? (
              <div className="card p-12 text-center text-slate-400 italic">Aucune mémoire ne correspond aux filtres.</div>
            ) : grouped.map((yg, yi) => {
              const ys = selState(yg.items);
              const yr = rate(yg.paid, yg.total);
              return (
                <section key={yg.year} className="space-y-3 animate-rise" style={{ animationDelay: `${yi * 80}ms` }}>
                  <div className="year-header">
                    <Checkbox checked={ys.checked} indeterminate={ys.indeterminate} onChange={() => toggleMany(yg.items)} title={`Sélectionner toute l'année ${yg.year}`} />
                    <div className="flex items-center gap-3">
                      <span className="year-badge">{yg.year}</span>
                      <div>
                        <p className="font-bold text-slate-800">Exercice {yg.year}</p>
                        <p className="text-xs text-slate-500">{yg.items.length} mémoire(s) · {yg.clients.length} client(s)</p>
                      </div>
                    </div>
                    <div className="hidden md:flex items-center gap-6 ml-auto text-sm tabular-nums">
                      <div className="text-right"><p className="text-[10px] uppercase text-slate-400 font-semibold">Total</p><p className="font-bold text-slate-800">{fmt(yg.total)}</p></div>
                      <div className="text-right"><p className="text-[10px] uppercase text-slate-400 font-semibold">Encaissé</p><p className="font-bold text-emerald-700">{fmt(yg.paid)}</p></div>
                      <div className="text-right"><p className="text-[10px] uppercase text-slate-400 font-semibold">Solde</p><p className="font-bold text-rose-600">{fmt(yg.total - yg.paid)}</p></div>
                      <div className="w-40"><ProgressBar value={yr} showLabel /></div>
                    </div>
                  </div>

                  <div className="space-y-3 md:pl-6">
                    {yg.clients.map((cg) => {
                      const cs = selState(cg.items);
                      const cr = rate(cg.paid, cg.total);
                      const open = !collapsed.has(cg.key);
                      return (
                        <div key={cg.key} className={`card overflow-hidden transition-all ${cs.checked || cs.indeterminate ? 'ring-2 ring-lime-400/70' : ''}`}>
                          <div className="client-header" onClick={() => toggleCollapse(cg.key)}>
                            <Checkbox checked={cs.checked} indeterminate={cs.indeterminate} onChange={() => toggleMany(cg.items)} title="Sélectionner toutes les mémoires de ce client" />
                            <div className="avatar">{initials(cg.name)}</div>
                            <div className="min-w-0 flex-1">
                              <p className="font-bold text-slate-800 truncate" title={cg.name}>{cg.name}</p>
                              <p className="text-xs text-slate-500">{cg.items.length} mémoire(s)</p>
                            </div>
                            <div className="hidden sm:flex items-center gap-5 text-sm tabular-nums">
                              <div className="text-right"><p className="text-[10px] uppercase text-slate-400 font-semibold">Total</p><p className="font-bold text-slate-800">{fmt(cg.total)}</p></div>
                              <div className="text-right"><p className="text-[10px] uppercase text-slate-400 font-semibold">Solde</p><p className="font-bold text-rose-600">{fmt(cg.total - cg.paid)}</p></div>
                              <div className="w-36"><ProgressBar value={cr} showLabel /></div>
                            </div>
                            <ChevronDown size={20} className={`text-slate-400 transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
                          </div>

                          <div className={`collapse-grid ${open ? 'collapse-open' : ''}`}>
                            <div className="overflow-hidden">
                              <div className="overflow-x-auto border-t border-slate-100">
                                <table className="pro-table">
                                  <thead>
                                    <tr>
                                      <th className="w-10"></th><th>Titre</th><th>Date</th><th className="text-right">Total (DT)</th><th className="text-right">Versé (DT)</th><th className="text-right">Solde (DT)</th><th className="w-36">Réalisation</th><th>Statut</th><th className="text-center">Actions</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {cg.items.map((m) => {
                                      const paid = getPaid(m, paidMap);
                                      const total = Number(m.total_prime);
                                      const isSel = selected.has(m.id);
                                      return (
                                        <tr key={m.id} className={`cursor-pointer ${isSel ? 'row-selected' : ''}`} onClick={() => toggleOne(m.id)}>
                                          <td><Checkbox checked={isSel} onChange={() => toggleOne(m.id)} /></td>
                                          <td className="font-semibold text-slate-700 min-w-[260px]" title={m.titre || 'MÉMOIRE DE RÈGLEMENT'}>
                                            <span className="block whitespace-normal break-words leading-snug">{m.titre || 'MÉMOIRE DE RÈGLEMENT'}</span>
                                            {Array.isArray(m.details) && m.details.length > 0 && <span className="text-[11px] text-slate-400 font-normal">{m.details.length} ligne(s) de contrat</span>}
                                          </td>
                                          <td className="whitespace-nowrap">{format(new Date(m.date_memoire), 'dd/MM/yyyy')}</td>
                                          <td className="text-right font-bold tabular-nums text-slate-800">{fmt(total)}</td>
                                          <td className="text-right tabular-nums text-emerald-700 font-medium">{fmt(paid)}</td>
                                          <td className="text-right tabular-nums text-rose-600 font-bold">{fmt(total - paid)}</td>
                                          <td><ProgressBar value={rate(paid, total)} showLabel height="h-1.5" /></td>
                                          <td><StatusBadge statut={m.statut} /></td>
                                          <td onClick={(e) => e.stopPropagation()}>
                                            <div className="flex justify-center gap-1.5">
                                              {m.pdf_url && (
                                                <a href={m.pdf_url} target="_blank" rel="noopener noreferrer" className="act-btn bg-slate-100 text-slate-700 hover:bg-slate-200" title="Voir le PDF"><FileText size={15} />PDF</a>
                                              )}
                                              {m.statut !== 'Payée' && (
                                                <button onClick={() => openPartialModal(m)} className="act-btn bg-lime-500 text-white hover:bg-lime-600" title="Liquider"><Wallet size={15} />Liquider</button>
                                              )}
                                              <button onClick={() => openHistoryModal(m)} className="act-btn bg-sky-50 text-sky-700 hover:bg-sky-100" title="Historique des paiements"><History size={15} /></button>
                                            </div>
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}

        {/* ======================= STATISTIQUES ======================= */}
        {activeTab === 'stats' && (
          <div className="space-y-6 animate-fade-in">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <h2 className="section-title"><PieChart className="text-lime-600" size={24} />Tableau de bord & taux de réalisation</h2>
              <YearPills value={statsYear} onChange={(v) => { setStatsYear(v); setStatsDrilldown('none'); }} />
            </div>

            {fetching && memoires.length === 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">{[0, 1, 2, 3].map((i) => <div key={i} className="card h-24 skeleton" />)}</div>
            ) : stats.list.length === 0 ? (
              <div className="card p-12 text-center text-slate-400 italic">Aucune mémoire enregistrée pour calculer les statistiques.</div>
            ) : (
              <>
                {/* Héros */}
                <div className="hero-card animate-rise">
                  <div className="flex flex-col lg:flex-row items-center gap-8">
                    <div className="bg-white/95 rounded-full p-2 shadow-xl">
                      <RateRing value={rate(stats.paid, stats.total)} size={170} stroke={16} label="Réalisé" />
                    </div>
                    <div className="flex-1 w-full">
                      <p className="text-emerald-100 text-sm font-semibold uppercase tracking-wider">
                        Taux de réalisation {statsYear === 'all' ? 'global' : `· exercice ${statsYear}`}
                      </p>
                      <p className="text-white text-3xl md:text-4xl font-extrabold mt-1 tabular-nums">
                        <AnimatedNumber value={stats.paid} /> <span className="text-lg font-semibold text-emerald-100">DT encaissés</span>
                      </p>
                      <p className="text-emerald-100/90 mt-1 tabular-nums">sur {fmt(stats.total)} DT émis · reste {fmt(stats.total - stats.paid)} DT</p>
                      <div className="mt-5 h-3 rounded-full bg-white/20 overflow-hidden">
                        <div className="h-3 rounded-full bg-lime-300 bar-grow relative overflow-hidden" style={{ width: `${rate(stats.paid, stats.total)}%` }}>
                          <span className="absolute inset-0 shimmer" />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <KpiCard icon={FileText} label="Mémoires" value={stats.list.length} decimals={0} suffix="" accent="bg-sky-100 text-sky-700" />
                  <KpiCard icon={Users} label="Clients" value={stats.perClient.length} decimals={0} suffix="" accent="bg-violet-100 text-violet-700" delay={60} />
                  <KpiCard icon={Target} label="Montant moyen" value={stats.total / Math.max(1, stats.list.length)} accent="bg-emerald-100 text-emerald-800" delay={120} />
                  <KpiCard icon={CheckCircle} label="Soldées" value={stats.list.length ? (stats.counts['Payée'] / stats.list.length) * 100 : 0} decimals={1} suffix=" %" accent="bg-lime-100 text-lime-700" delay={180} />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
                  {/* Statut */}
                  <div className="card p-6 lg:col-span-2 animate-rise">
                    <h3 className="card-title">Répartition par statut</h3>
                    <p className="text-xs text-slate-400 mb-5">Cliquez sur une portion pour afficher la liste</p>
                    <Donut
                      centerValue={`${stats.list.length}`} centerLabel="mémoires"
                      segments={(['Payée', 'Partiellement payée', 'Non payée'] as const).map((s) => ({
                        value: stats.counts[s],
                        color: s === 'Payée' ? '#10b981' : s === 'Partiellement payée' ? '#f59e0b' : '#f43f5e',
                        label: s === 'Payée' ? 'Payées' : s === 'Partiellement payée' ? 'Partielles' : 'Non payées',
                        active: statsDrilldown === 'none' ? undefined : statsDrilldown === s,
                        onClick: () => setStatsDrilldown(statsDrilldown === s ? 'none' : s),
                      }))}
                    />
                  </div>

                  {/* Par année */}
                  <div className="card p-6 lg:col-span-3 animate-rise" style={{ animationDelay: '80ms' }}>
                    <h3 className="card-title">Taux de réalisation par année</h3>
                    <p className="text-xs text-slate-400 mb-5">Année extraite du titre de chaque mémoire</p>
                    <div className="space-y-4">
                      {stats.perYear.map((y) => {
                        const r = rate(y.paid, y.total);
                        return (
                          <button key={y.year} onClick={() => setStatsYear(statsYear === y.year ? 'all' : y.year)}
                            className={`w-full text-left rounded-xl p-3 transition-all hover:bg-slate-50 ${statsYear === y.year ? 'bg-lime-50 ring-1 ring-lime-300' : ''}`}>
                            <div className="flex items-center justify-between mb-2">
                              <div className="flex items-center gap-2">
                                <span className="year-badge !text-sm !px-2 !py-0.5">{y.year}</span>
                                <span className="text-xs text-slate-500">{y.count} mémoire(s)</span>
                              </div>
                              <span className="text-xs tabular-nums text-slate-600"><b className="text-emerald-700">{fmt(y.paid)}</b> / {fmt(y.total)} DT</span>
                            </div>
                            <ProgressBar value={r} height="h-2.5" showLabel />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Liste drill-down */}
                {statsDrilldown !== 'none' && (
                  <div className="card overflow-hidden animate-rise">
                    <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                      <h3 className="font-bold text-slate-800 flex items-center gap-2"><StatusBadge statut={statsDrilldown} />{stats.drill.length} mémoire(s)</h3>
                      <button onClick={() => setStatsDrilldown('none')} className="btn-ghost"><ChevronLeft size={16} />Fermer</button>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="pro-table">
                        <thead><tr><th>Année</th><th>Titre</th><th>Client</th><th>Date</th><th className="text-right">Total</th><th className="text-right">Versé</th><th className="text-right">Solde</th></tr></thead>
                        <tbody>
                          {stats.drill.map((m) => {
                            const p = getPaid(m, paidMap);
                            return (
                              <tr key={m.id}>
                                <td><span className="chip">{getMemoireYear(m)}</span></td>
                                <td className="font-medium">{m.titre || 'MÉMOIRE DE RÈGLEMENT'}</td>
                                <td>{m.client}</td>
                                <td>{format(new Date(m.date_memoire), 'dd/MM/yyyy')}</td>
                                <td className="text-right font-bold tabular-nums">{fmt(Number(m.total_prime))}</td>
                                <td className="text-right text-emerald-700 tabular-nums">{fmt(p)}</td>
                                <td className="text-right text-rose-600 font-bold tabular-nums">{fmt(Number(m.total_prime) - p)}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Par client */}
                <div className="card overflow-hidden animate-rise" style={{ animationDelay: '120ms' }}>
                  <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                    <div>
                      <h3 className="card-title">Taux de réalisation par client</h3>
                      <p className="text-xs text-slate-400">Classés par montant émis</p>
                    </div>
                    {stats.perClient.length > 10 && (
                      <button onClick={() => setShowAllClients(!showAllClients)} className="btn-ghost">
                        {showAllClients ? 'Top 10' : `Voir les ${stats.perClient.length}`}
                      </button>
                    )}
                  </div>
                  <div className="overflow-x-auto">
                    <table className="pro-table">
                      <thead><tr><th>#</th><th>Client</th><th className="text-center">Nb</th><th className="text-right">Émis (DT)</th><th className="text-right">Encaissé (DT)</th><th className="text-right">Solde (DT)</th><th className="w-56">Réalisation</th></tr></thead>
                      <tbody>
                        {(showAllClients ? stats.perClient : stats.perClient.slice(0, 10)).map((g, i) => (
                          <tr key={g.key}>
                            <td className="text-slate-400 font-semibold">{i + 1}</td>
                            <td><div className="flex items-center gap-2"><span className="avatar !w-8 !h-8 !text-[11px]">{initials(g.client)}</span><span className="font-semibold text-slate-700">{g.client}</span></div></td>
                            <td className="text-center">{g.memoires.length}</td>
                            <td className="text-right font-bold tabular-nums">{fmt(g.total)}</td>
                            <td className="text-right text-emerald-700 tabular-nums">{fmt(g.paid)}</td>
                            <td className="text-right text-rose-600 font-bold tabular-nums">{fmt(g.total - g.paid)}</td>
                            <td><ProgressBar value={rate(g.paid, g.total)} showLabel /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </main>

      {/* ======================= BARRE DE SÉLECTION ======================= */}
      <div className={`selection-bar ${activeTab === 'view' && selected.size > 0 ? 'selection-bar-open' : ''}`}>
        <div className="flex items-center gap-3">
          <div className="sel-count">{selected.size}</div>
          <div>
            <p className="font-bold text-white leading-tight">mémoire(s) sélectionnée(s)</p>
            <p className="text-xs text-emerald-100/80">{selTotals.clients} client(s)</p>
          </div>
        </div>
        <div className="hidden md:flex items-center gap-6 tabular-nums">
          <div><p className="sel-label">Total</p><p className="sel-value"><AnimatedNumber value={selTotals.total} /> DT</p></div>
          <div><p className="sel-label">Encaissé</p><p className="sel-value text-lime-300"><AnimatedNumber value={selTotals.paid} /></p></div>
          <div><p className="sel-label">Solde</p><p className="sel-value text-rose-300"><AnimatedNumber value={selTotals.solde} /></p></div>
          <div><p className="sel-label">Taux</p><p className="sel-value">{rate(selTotals.paid, selTotals.total).toFixed(1)} %</p></div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setSelected(new Set())} className="px-3 py-2 rounded-lg text-sm font-medium text-white/80 hover:bg-white/10 transition-colors">Effacer</button>
          <button onClick={() => setDecompteOpen(true)} className="btn-lime"><Printer size={18} />Décompte</button>
        </div>
      </div>

      {/* ======================= MODALE DÉCOMPTE ======================= */}
      {decompteOpen && (() => {
        const groups = groupByClient(selectedMemoires, paidMap);
        return (
          <div className="modal-backdrop" onClick={() => setDecompteOpen(false)}>
            <div className="modal-panel max-w-4xl" onClick={(e) => e.stopPropagation()}>
              <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-emerald-50 to-lime-50">
                <div>
                  <h3 className="text-lg font-extrabold text-slate-800 flex items-center gap-2"><Receipt className="text-emerald-700" size={22} />Décompte détaillé</h3>
                  <p className="text-xs text-slate-500">{selectedMemoires.length} mémoire(s) · {groups.length} client(s)</p>
                </div>
                <button onClick={() => setDecompteOpen(false)} className="icon-btn text-slate-500 hover:bg-white"><X size={20} /></button>
              </div>

              <div className="p-6 overflow-y-auto max-h-[60vh] space-y-4">
                {groups.length === 0 && <p className="text-center text-slate-400 italic py-8">Aucune mémoire sélectionnée.</p>}
                {groups.map((g) => (
                  <div key={g.key} className="rounded-xl border border-slate-200 overflow-hidden">
                    <div className="flex items-center gap-3 px-4 py-2.5 bg-slate-50">
                      <span className="avatar !w-8 !h-8 !text-[11px]">{initials(g.client)}</span>
                      <span className="font-bold text-slate-800 flex-1">{g.client}</span>
                      <span className="text-xs w-32"><ProgressBar value={rate(g.paid, g.total)} showLabel height="h-1.5" /></span>
                    </div>
                    <table className="w-full text-sm">
                      <tbody>
                        {g.memoires.map((m) => {
                          const p = getPaid(m, paidMap);
                          return (
                            <tr key={m.id} className="border-t border-slate-100">
                              <td className="px-4 py-2"><span className="chip">{getMemoireYear(m)}</span></td>
                              <td className="px-2 py-2 text-slate-700">{m.titre || 'MÉMOIRE DE RÈGLEMENT'}</td>
                              <td className="px-2 py-2 text-right tabular-nums font-semibold">{fmt(Number(m.total_prime))}</td>
                              <td className="px-2 py-2 text-right tabular-nums text-rose-600">{fmt(Number(m.total_prime) - p)}</td>
                              <td className="px-3 py-2 text-right">
                                <button onClick={() => toggleOne(m.id)} className="icon-btn text-slate-400 hover:text-rose-600 hover:bg-rose-50" title="Retirer du décompte"><X size={15} /></button>
                              </td>
                            </tr>
                          );
                        })}
                        <tr className="border-t border-slate-200 bg-slate-50/60 font-bold">
                          <td className="px-4 py-2" colSpan={2}>Sous-total</td>
                          <td className="px-2 py-2 text-right tabular-nums">{fmt(g.total)}</td>
                          <td className="px-2 py-2 text-right tabular-nums text-rose-600">{fmt(g.total - g.paid)}</td>
                          <td />
                        </tr>
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>

              <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/70 space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm tabular-nums">
                  <div className="mini-stat"><span>Total</span><b className="text-slate-800">{fmt(selTotals.total)} DT</b></div>
                  <div className="mini-stat"><span>Encaissé</span><b className="text-emerald-700">{fmt(selTotals.paid)} DT</b></div>
                  <div className="mini-stat"><span>Solde</span><b className="text-rose-600">{fmt(selTotals.solde)} DT</b></div>
                  <div className="mini-stat"><span>Taux</span><b className="text-slate-800">{rate(selTotals.paid, selTotals.total).toFixed(1)} %</b></div>
                </div>
                <p className="text-xs italic text-slate-500">Arrêté à la somme de : <b className="not-italic text-slate-700">{numberToFrench(selTotals.total)}</b></p>
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
                  <div className="flex flex-col gap-2">
                    <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer select-none">
                      <input type="checkbox" className="pro-check" checked={includeDetails} onChange={(e) => setIncludeDetails(e.target.checked)} />
                      Inclure le détail des contrats (si disponible)
                    </label>
                    <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer select-none">
                      <input type="checkbox" className="pro-check" checked={attachPdfs} onChange={(e) => setAttachPdfs(e.target.checked)} />
                      Joindre les PDF des mémoires défalquées
                      <span className="text-xs text-slate-400">
                        ({selectedMemoires.filter((m) => m.pdf_url).length}/{selectedMemoires.length} disponibles)
                      </span>
                    </label>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => printDecompte('download')} disabled={printing || groups.length === 0} className="btn-ghost"><Download size={17} />Télécharger PDF</button>
                    <button onClick={() => printDecompte('print')} disabled={printing || groups.length === 0} className="btn-secondary">
                      {printing ? <RefreshCw size={17} className="animate-spin" /> : <Printer size={17} />}Imprimer
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ======================= MODALE PAIEMENT PARTIEL ======================= */}
      {partialModal && (
        <div className="modal-backdrop" onClick={closePartialModal}>
          <div className="modal-panel max-w-md p-6" onClick={(e) => e.stopPropagation()}>
            <button onClick={closePartialModal} className="absolute top-3 right-3 icon-btn text-slate-500 hover:bg-slate-100"><X size={20} /></button>
            <h3 className="text-lg font-bold text-slate-800 mb-1 flex items-center gap-2"><Wallet className="text-lime-600" size={20} />Liquidation</h3>
            <p className="text-sm text-slate-500 mb-4">Client : <span className="font-semibold text-slate-800">{partialModal.client}</span></p>

            <div className="bg-slate-50 rounded-xl p-4 mb-4 text-sm space-y-1.5 tabular-nums">
              <div className="flex justify-between"><span className="text-slate-500">Total mémoire</span><span className="font-bold text-slate-800">{fmt(partialModal.total)} DT</span></div>
              <div className="flex justify-between"><span className="text-slate-500">Déjà versé</span><span className="font-bold text-emerald-700">{fmt(partialModal.paid)} DT</span></div>
              <div className="flex justify-between border-t border-slate-200 pt-1.5"><span className="text-slate-500">Solde restant</span><span className="font-bold text-rose-600">{fmt(partialModal.total - partialModal.paid)} DT</span></div>
              <div className="pt-2"><ProgressBar value={rate(partialModal.paid, partialModal.total)} showLabel /></div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="field-label">Montant à liquider (DT) <span className="text-rose-500">*</span></label>
                <div className="flex gap-2">
                  <input type="number" step="0.001" min="0.001" max={(partialModal.total - partialModal.paid).toFixed(3)} className="input-field" placeholder="0.000"
                    value={partialMontant} onChange={(e) => setPartialMontant(e.target.value)} autoFocus />
                  <button type="button" className="btn-ghost whitespace-nowrap" onClick={() => setPartialMontant((partialModal.total - partialModal.paid).toFixed(3))}>Tout</button>
                </div>
              </div>
              <div>
                <label className="field-label">Date de paiement <span className="text-rose-500">*</span></label>
                <input type="date" className="input-field cursor-pointer" value={partialDate} onChange={(e) => setPartialDate(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Note <span className="text-slate-400 font-normal">(optionnel)</span></label>
                <input type="text" className="input-field" placeholder="Ex: Chèque n°12345" value={partialNote} onChange={(e) => setPartialNote(e.target.value)} />
              </div>
            </div>

            <div className="flex gap-3 mt-6">
              <button onClick={closePartialModal} className="flex-1 btn-ghost justify-center">Annuler</button>
              <button onClick={savePartialPayment} disabled={savingPartial} className="flex-1 btn-primary"><Save size={18} />{savingPartial ? 'Enregistrement…' : 'Enregistrer'}</button>
            </div>
          </div>
        </div>
      )}

      {/* ======================= MODALE HISTORIQUE ======================= */}
      {historyModal && (
        <div className="modal-backdrop" onClick={closeHistoryModal}>
          <div className="modal-panel max-w-lg p-6 max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <button onClick={closeHistoryModal} className="absolute top-3 right-3 icon-btn text-slate-500 hover:bg-slate-100"><X size={20} /></button>
            <h3 className="text-lg font-bold text-slate-800 mb-1 flex items-center gap-2"><History className="text-lime-600" size={20} />Historique des paiements</h3>
            <p className="text-sm text-slate-500 mb-4">Client : <span className="font-semibold text-slate-800">{historyModal.client}</span></p>

            {historyLoading ? (
              <div className="space-y-2">{[0, 1].map((i) => <div key={i} className="h-10 rounded-lg skeleton" />)}</div>
            ) : historyPaiements.length === 0 ? (
              <div className="py-8 text-center text-slate-400 italic">Aucun paiement enregistré pour cette mémoire.</div>
            ) : (
              <>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="pro-table">
                    <thead><tr><th>Date</th><th className="text-right">Montant (DT)</th><th>Note</th><th className="text-center">Action</th></tr></thead>
                    <tbody>
                      {historyPaiements.map((p) => (
                        <tr key={p.id}>
                          <td>{format(new Date(p.date_paiement), 'dd/MM/yyyy')}</td>
                          <td className="text-right font-bold text-emerald-700 tabular-nums">{fmt(Number(p.montant))}</td>
                          <td className="text-slate-500">{p.note || '-'}</td>
                          <td className="text-center">
                            <button onClick={() => deletePaiement(p.id, historyModal.memoireId)} disabled={historyDeletingId === p.id}
                              className="icon-btn text-rose-500 hover:bg-rose-50 disabled:opacity-50" title="Supprimer ce paiement"><Trash2 size={16} /></button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="mt-4 flex justify-between bg-slate-50 rounded-xl p-3 text-sm">
                  <span className="text-slate-500">Total versé</span>
                  <span className="font-bold text-emerald-700 tabular-nums">{fmt(historyPaiements.reduce((acc, p) => acc + Number(p.montant), 0))} DT</span>
                </div>
              </>
            )}
            <div className="flex justify-end mt-6"><button onClick={closeHistoryModal} className="btn-ghost">Fermer</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
