import type { Ficha, PagamentoItem, PetData, ServiceCategory, Servico } from '../types';

export const ITENS_CACHORRO = [
  'Pote de água',
  'Pote comida',
  'Ração',
  'Caminha (se tiver)',
  'Tapete de xixi',
  'Coleira',
  'Remédios (se tiver)',
  'Toalha de banho',
  'Escova (em caso de pelo longo)',
  'Brinquedos',
  'Peça de roupa usada pelo responsável',
];

export const ITENS_GATO = [
  'Pote de água',
  'Pote comida',
  'Ração',
  'Caminha (se tiver)',
  'Caixa de areia',
  'Areia',
  'Caixa de transporte (se tiver)',
  'Remédios (se tiver)',
  'Escova (em caso de pelo longo)',
  'Brinquedos',
  'Peça de roupa usada pelo responsável',
];

export const ITENS_GERAIS: string[] = [];

export const ALL_STANDARD_ITEMS: string[] = Array.from(new Set([...ITENS_CACHORRO, ...ITENS_GATO]));

const ITEM_ALIASES: Record<string, string> = {
  'pote de agua': 'Pote de água',
  'pote de água': 'Pote de água',
  'pote comida': 'Pote comida',
  'pote de comida': 'Pote comida',
  racao: 'Ração',
  'ração': 'Ração',
  caminha: 'Caminha (se tiver)',
  'caminha (se tiver)': 'Caminha (se tiver)',
  'tapete de xixi': 'Tapete de xixi',
  coleira: 'Coleira',
  remedios: 'Remédios (se tiver)',
  'remédios': 'Remédios (se tiver)',
  'remedios (se tiver)': 'Remédios (se tiver)',
  'remédios (se tiver)': 'Remédios (se tiver)',
  'toalha de banho': 'Toalha de banho',
  escova: 'Escova (em caso de pelo longo)',
  'escova (em caso de pelo longo)': 'Escova (em caso de pelo longo)',
  brinquedos: 'Brinquedos',
  'peca de roupa usada': 'Peça de roupa usada pelo responsável',
  'peça de roupa usada': 'Peça de roupa usada pelo responsável',
  'peca de roupa usada pelo responsavel': 'Peça de roupa usada pelo responsável',
  'peça de roupa usada pelo responsável': 'Peça de roupa usada pelo responsável',
  'peça de roupa usada pelo responsável (para ele/ela sentir seu cheiro)': 'Peça de roupa usada pelo responsável',
  'peca de roupa usada pelo responsavel (para ele/ela sentir seu cheiro)': 'Peça de roupa usada pelo responsável',
  'caixa de areia': 'Caixa de areia',
  areia: 'Areia',
  'areia de gato': 'Areia',
  'caixa de transporte': 'Caixa de transporte (se tiver)',
  'caixa de transporte (se tiver)': 'Caixa de transporte (se tiver)',
};

const CANONICAL_SORTED = [...ALL_STANDARD_ITEMS].sort((a, b) => b.length - a.length);

export interface CustomChecklistItem {
  id: number;
  nome: string;
  qty: string;
}

export interface ParsedChecklistState {
  standardQty: Record<string, string>;
  customItems: CustomChecklistItem[];
}

function cleanRemainderQty(raw: string): string {
  const trimmed = raw.trim().replace(/^[-·×x]\s*/i, '').trim();
  const paren = trimmed.match(/^\((.*)\)$/);
  if (paren) return paren[1].trim();
  return trimmed;
}

export function parseChecklistEntries(rawItems?: string[]): ParsedChecklistState {
  const standardQty: Record<string, string> = {};
  const customItems: CustomChecklistItem[] = [];
  let seq = 1;

  for (const rawEntry of rawItems || []) {
    const entry = String(rawEntry || '').trim();
    if (!entry) continue;

    // 1. Check canonical full names first (handles names containing parentheses like "(se tiver)")
    const lower = entry.toLowerCase();
    const directCanonical = CANONICAL_SORTED.find(
      (canon) =>
        lower === canon.toLowerCase() ||
        lower.startsWith(`${canon.toLowerCase()} (`) ||
        lower.startsWith(`${canon.toLowerCase()} ·`) ||
        lower.startsWith(`${canon.toLowerCase()} ×`),
    );

    if (directCanonical) {
      const rest = entry.slice(directCanonical.length);
      const qty = cleanRemainderQty(rest) || '1';
      standardQty[directCanonical] = qty;
      continue;
    }

    // 2. Check known legacy aliases (exact or with trailing "(qty)")
    const exactAlias = ITEM_ALIASES[lower];
    if (exactAlias) {
      standardQty[exactAlias] = '1';
      continue;
    }

    const trailingMatch = entry.match(/^(.*?)\s*\(([^()]+)\)$/);
    if (trailingMatch) {
      const base = trailingMatch[1].trim();
      const qty = trailingMatch[2].trim();
      const aliasTarget = ITEM_ALIASES[base.toLowerCase()];
      if (aliasTarget) {
        standardQty[aliasTarget] = qty || '1';
        continue;
      }
      customItems.push({ id: seq++, nome: base, qty: qty || '1' });
      continue;
    }

    customItems.push({ id: seq++, nome: entry, qty: '1' });
  }

  return { standardQty, customItems };
}

export function serializeChecklistEntries(
  standardQty: Record<string, string>,
  customItems: CustomChecklistItem[],
): string[] {
  const result: string[] = [];
  for (const itemName of ALL_STANDARD_ITEMS) {
    const q = standardQty[itemName];
    if (q !== undefined) {
      const cleanQ = q.trim();
      result.push(cleanQ && cleanQ !== '1' ? `${itemName} (${cleanQ})` : itemName);
    }
  }
  for (const custom of customItems) {
    const nome = custom.nome.trim();
    if (!nome) continue;
    const cleanQ = custom.qty.trim();
    result.push(cleanQ && cleanQ !== '1' ? `${nome} (${cleanQ})` : nome);
  }
  return result;
}

export const PAYMENT_METHODS = [
  'Pix',
  'Dinheiro',
  'Cartão de crédito',
  'Cartão de débito',
  'Transferência',
  'Outro',
];

export function escapeHtml(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => {
    const map: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return map[c] || c;
  });
}

export function fmt(v: number | undefined | null): string {
  const num = Number(v) || 0;
  return 'R$ ' + num.toFixed(2).replace('.', ',');
}

export function normalizeDateISO(raw?: string): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const isoMatch = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }
  const brMatch = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (brMatch) {
    const yyyy = brMatch[3].length === 2 ? `20${brMatch[3]}` : brMatch[3].padStart(4, '0');
    return `${yyyy}-${brMatch[2].padStart(2, '0')}-${brMatch[1].padStart(2, '0')}`;
  }
  return '';
}

export function fmtDateBR(iso?: string): string {
  if (!iso) return '—';
  const norm = normalizeDateISO(iso);
  if (!norm) return iso;
  const parts = norm.split('-');
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function getTodayISO(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function getTomorrowISO(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function calcNights(a?: string, b?: string): number {
  const na = normalizeDateISO(a);
  const nb = normalizeDateISO(b);
  if (!na || !nb) return 0;
  const d1 = new Date(`${na}T12:00:00`);
  const d2 = new Date(`${nb}T12:00:00`);
  if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime())) return 0;
  return Math.max(0, Math.round((d2.getTime() - d1.getTime()) / 86400000));
}

export function getPaymentsList(item: Partial<Ficha> | Partial<Servico> | null | undefined): PagamentoItem[] {
  if (!item) return [];
  const rawList = Array.isArray(item.pagamentos) ? item.pagamentos : [];
  if (rawList.length > 0) {
    return rawList
      .filter((p) => p && Number(p.valor) >= 0)
      .map((p, idx) => ({
        id: String(p.id || `pg-${idx + 1}`),
        valor: Math.max(0, Number(p.valor) || 0),
        forma: String(p.forma || 'Pix').trim() || 'Pix',
        data: normalizeDateISO(p.data) || String(p.data || '').trim(),
        pagador: String(p.pagador || '').trim(),
        obs: String(p.obs || '').trim(),
      }));
  }
  const legacyPaidVal = Math.max(0, Number(item.valorPago) || 0);
  if (legacyPaidVal > 0) {
    return [
      {
        id: 'pg-1',
        valor: legacyPaidVal,
        forma: String(item.formaPagamento || 'Pix').trim() || 'Pix',
        data: normalizeDateISO(item.dataPagamento) || String(item.dataPagamento || '').trim(),
        pagador: '',
        obs: '',
      },
    ];
  }
  return [];
}

export function summarizePayments(
  totalLiquido: number,
  item: Partial<Ficha> | Partial<Servico> | null | undefined,
): {
  list: PagamentoItem[];
  valorPago: number;
  saldoRestante: number;
  pagoIntegral: boolean;
  adiantado: boolean;
  formasResumo: string;
  pagadoresResumo: string;
} {
  const list = getPaymentsList(item);
  const sumFromList = list.reduce((acc, p) => acc + (Number(p.valor) || 0), 0);
  let valorPago = list.length > 0 ? sumFromList : Math.max(0, Number(item?.valorPago) || 0);
  if (item?.pagamentoRealizado && valorPago <= 0 && totalLiquido > 0) {
    valorPago = totalLiquido;
  }
  const pagoIntegral = Boolean(item?.pagamentoRealizado) || (totalLiquido > 0 && valorPago >= totalLiquido - 0.01);
  const effectivePaid = pagoIntegral
    ? Math.max(valorPago, totalLiquido)
    : Math.min(valorPago, Math.max(0, totalLiquido));
  const saldoRestante = pagoIntegral ? 0 : Math.max(0, totalLiquido - effectivePaid);
  const adiantado = Boolean(item?.pagamentoAdiantado) || (!pagoIntegral && effectivePaid > 0.01);
  const formas = Array.from(new Set(list.map((p) => p.forma).filter(Boolean)));
  const pagadores = Array.from(new Set(list.map((p) => p.pagador || '').filter(Boolean)));
  return {
    list,
    valorPago: effectivePaid,
    saldoRestante,
    pagoIntegral,
    adiantado,
    formasResumo: formas.join(' + ') || String(item?.formaPagamento || '').trim(),
    pagadoresResumo: pagadores.join(', '),
  };
}

/**
 * Computes gross total (days * daily rate + extra), deducts commission percentage when applicable,
 * and returns net revenue (liquido).
 */
export function calcFicha(f: Ficha) {
  const bruto = (Number(f.numDias) || 0) * (Number(f.valorDiaria) || 0) + (Number(f.extraDiaria) || 0);
  const isPL = f.tipoServico === 'petlove';
  const rawPct = Number(f.comissaoPetlove);
  const comissaoPct = Number.isFinite(rawPct) && rawPct > 0 ? Math.min(100, Math.max(0, rawPct)) : 0;
  const comissao = isPL || comissaoPct > 0 ? Math.max(0, bruto * (comissaoPct / 100)) : 0;
  const liquido = Math.max(0, bruto - comissao);
  return { bruto, comissao, comissaoPct, liquido, isPL };
}

export function getPetsList(f: (Partial<Ficha> & { petNome?: string }) | null | undefined): PetData[] {
  if (!f) return [];
  if (f.pets && Array.isArray(f.pets) && f.pets.length > 0) return f.pets;
  const pets: PetData[] = [];
  if (f.petNome) {
    pets.push({
      petNome: f.petNome || '',
      petEspecie: f.petEspecie || '',
      petRaca: f.petRaca || '',
      petSexo: f.petSexo || '',
      petIdade: f.petIdade || '',
      petPeso: f.petPeso || '',
      petPorte: f.petPorte || '',
      petCastrado: f.petCastrado || '',
      petPelagem: f.petPelagem || '',
      necessidades: f.necessidades || '',
      ansioso: f.ansioso || '',
      ansiosoObs: f.ansiosoObs || '',
      ficouLonge: f.ficouLonge || '',
      ficouLongeObs: f.ficouLongeObs || '',
      petObs: f.petObs || '',
      passeia: f.passeia || '',
      passeioQtdDia: f.passeioQtdDia || '',
      passeioDuracao: f.passeioDuracao || '',
      horaPasseio: f.horaPasseio || '',
      passeioColeira: f.passeioColeira || '',
      racaoTipo: f.racaoTipo || '',
      racaoQtd: f.racaoQtd || '',
      racaoRef: f.racaoRef || '',
      hora1: f.hora1 || '',
      hora2: f.hora2 || '',
      hora3: f.hora3 || '',
      horasAlim: f.horasAlim || [f.hora1, f.hora2, f.hora3].filter(Boolean).join(' | '),
      petisco: f.petisco || '',
      alimentoProib: f.alimentoProib || '',
      alimentoObs: f.alimentoObs || '',
      petAlergia: f.petAlergia || '',
      petMed: f.petMed || '',
      vetNome: f.vetNome || '',
      vetTel: f.vetTel || '',
      petVacinas: f.petVacinas || '',
      petParasita: f.petParasita || '',
    });
  }
  (f.petsAdicionaisData || []).forEach((p) => {
    pets.push({
      petNome: p.nome || '',
      petEspecie: p.especie || '',
      petRaca: p.raca || '',
      petSexo: p.sexo || '',
      petIdade: p.idade || '',
      petPeso: p.peso || '',
      petPorte: p.porte || '',
      petCastrado: p.castrado || '',
    });
  });
  return pets;
}

export function getPetsDisplayName(f: (Partial<Ficha> & { petNome?: string }) | null | undefined): string {
  const pets = getPetsList(f);
  if (pets.length === 0) return '—';
  if (pets.length === 1) return pets[0].petNome || '—';
  return `${pets[0].petNome || '—'} +${pets.length - 1}`;
}

export function getAllPetNames(f: (Partial<Ficha> & { petNome?: string }) | null | undefined): string {
  return (
    getPetsList(f)
      .map((p) => p.petNome)
      .filter(Boolean)
      .join(', ') || '—'
  );
}

export function getPetsCount(f: Partial<Ficha> | null | undefined): number {
  return getPetsList(f).length;
}

export function getServiceMeta(tipo: string) {
  if (tipo === 'hospedagem') return { label: 'Hospedagem', color: '#3D2618', soft: '#EFEBE9' };
  if (tipo === 'creche') return { label: 'Creche', color: '#D36F44', soft: '#F4DFD5' };
  return { label: 'Petsitter', color: '#8B6F5C', soft: '#F2EBE5' };
}

export function getFichaCategory(f?: Partial<Ficha> | null): ServiceCategory {
  const raw = (f?.categoriaServico || (f?._isService ? f?.tipoServico : '') || 'hospedagem')
    .toString()
    .toLowerCase()
    .trim();
  if (raw.includes('creche')) return 'creche';
  if (raw.includes('petsitter') || raw.includes('pet sitter') || raw.includes('pet-sitter')) return 'petsitter';
  return 'hospedagem';
}

export function isStayingOnDate(f: Ficha, date: Date): boolean {
  if (f.status === 'cancelled') return false;
  const ent = normalizeDateISO(f.dataEntrada);
  if (!ent) return false;
  const sai = normalizeDateISO(f.dataSaida) || ent;
  const start = new Date(`${ent}T00:00:00`);
  let end = new Date(`${sai}T23:59:59`);
  if (end < start) end = new Date(`${ent}T23:59:59`);
  const d = new Date(date);
  d.setHours(12, 0, 0, 0);
  return d >= start && d <= end;
}

/**
 * For Pet Love stays, payouts occur only on Wednesdays after check-out.
 * Returns the next Wednesday ISO date ('YYYY-MM-DD') strictly following dataSaida (or dataEntrada),
 * or '' for non-Pet Love bookings or missing dates.
 */
export function getPetlovePayoutDateISO(f: Partial<Ficha> | null | undefined): string {
  if (!f || f.tipoServico !== 'petlove') return '';
  const refIso = normalizeDateISO(f.dataSaida) || normalizeDateISO(f.dataEntrada);
  if (!refIso) return '';
  const d = new Date(`${refIso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  const daysUntilWed = (3 - d.getDay() + 7) % 7 || 7;
  d.setDate(d.getDate() + daysUntilWed);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function getFichaMonthKey(f: Partial<Ficha> | null | undefined): string {
  if (!f) return 'Sem Data';
  const entIso = normalizeDateISO(f.dataEntrada);
  if (entIso) {
    const [y, m] = entIso.split('-');
    if (y && m) return `${m}/${y}`;
  }
  const mesAno = String(f.mesAno || '').trim();
  if (/^\d{2}\/\d{4}$/.test(mesAno)) return mesAno;
  const brCriacao = String(f.dataCriacao || '').trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (brCriacao) {
    return `${brCriacao[2]}/${brCriacao[3]}`;
  }
  return 'Sem Data';
}

export function getFichaFinanceMonthKey(f: Partial<Ficha> | null | undefined): string {
  if (!f) return 'Sem Data';
  const payoutIso = getPetlovePayoutDateISO(f);
  if (payoutIso) {
    const [y, m] = payoutIso.split('-');
    if (y && m) return `${m}/${y}`;
  }
  return getFichaMonthKey(f);
}

export function isFichaInMonth(f: Ficha, mesAno: string): boolean {
  if (!mesAno) return true;
  return getFichaFinanceMonthKey(f) === mesAno;
}

export function isStayingNow(f: Ficha): boolean {
  if (f.status === 'cancelled' || f.status === 'completed') return false;
  if (f.status === 'hospedado') return true;
  const ent = normalizeDateISO(f.dataEntrada);
  if (!ent) return false;
  const sai = normalizeDateISO(f.dataSaida) || ent;
  const now = new Date();
  const start = new Date(`${ent}T00:00:00`);
  if (f.horaEntrada && f.horaEntrada.includes(':')) {
    const [h, m] = f.horaEntrada.split(':');
    start.setHours(parseInt(h, 10) || 0, parseInt(m, 10) || 0, 0, 0);
  }
  let end = new Date(`${sai}T23:59:59`);
  if (end < start) end = new Date(`${ent}T23:59:59`);
  if (f.horaSaida && f.horaSaida.includes(':')) {
    const [h, m] = f.horaSaida.split(':');
    end.setHours(parseInt(h, 10) || 23, parseInt(m, 10) || 59, 59, 0);
  }
  return now >= start && now <= end;
}

export function isServiceActiveOnDate(s: Servico, date: Date): boolean {
  const ini = normalizeDateISO(s.dataInicio);
  if (!ini) return false;
  const fim = normalizeDateISO(s.dataFim) || ini;
  const start = new Date(`${ini}T00:00:00`);
  let end = new Date(`${fim}T23:59:59`);
  if (end < start) end = new Date(`${ini}T23:59:59`);
  const d = new Date(date);
  d.setHours(12, 0, 0, 0);
  return d >= start && d <= end;
}

export function clientGroupingKey(f: Ficha): string {
  const owner = (f.ownerNome || 'Desconhecido').trim().toLowerCase();
  const tel = (f.ownerTel || '').replace(/\D/g, '');
  const pets = getPetsList(f)
    .map((p) => (p.petNome || '').trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join(',');
  return `${owner}|${tel}|pets:${pets || `ficha:${f.id}`}`;
}

export interface MonthlyBucket {
  mesAno: string;
  liquido: number;
  recebido: number;
  pendente: number;
  bruto: number;
  comissao: number;
  guests: number;
  staysCount: number;
  pendingCount: number;
  particularLiquido: number;
  petloveLiquido: number;
  particularPendente: number;
  petlovePendente: number;
  particularCount: number;
  petloveCount: number;
}

function emptyBucket(mesAno: string): MonthlyBucket {
  return {
    mesAno,
    liquido: 0,
    recebido: 0,
    pendente: 0,
    bruto: 0,
    comissao: 0,
    guests: 0,
    staysCount: 0,
    pendingCount: 0,
    particularLiquido: 0,
    petloveLiquido: 0,
    particularPendente: 0,
    petlovePendente: 0,
    particularCount: 0,
    petloveCount: 0,
  };
}

/**
 * Aggregates full stay totals (gross, commission, net, received, pending) by financial month
 * (entry month for Particular; Wednesday payout month for Pet Love),
 * excluding cancelled stays so monthly cards, chart columns, and detail panels always match.
 */
export function buildMonthlyStats(fichas: Ficha[]): MonthlyBucket[] {
  const map: Record<string, MonthlyBucket> = {};
  const active = fichas.filter((f) => f.status !== 'cancelled');

  for (const f of active) {
    const c = calcFicha(f);
    const paySummary = summarizePayments(c.liquido, f);
    const pendingVal = paySummary.saldoRestante;
    const receivedVal = paySummary.valorPago;
    const petsInFicha = Math.max(1, getPetsCount(f));
    const isPL = c.isPL;

    const key = getFichaFinanceMonthKey(f);
    const b = (map[key] ||= emptyBucket(key));
    b.liquido += c.liquido;
    b.recebido += receivedVal;
    b.pendente += pendingVal;
    b.bruto += c.bruto;
    b.comissao += c.comissao;
    b.guests += petsInFicha;
    b.staysCount += 1;
    if (pendingVal > 0.01) b.pendingCount += 1;
    if (isPL) {
      b.petloveLiquido += c.liquido;
      b.petlovePendente += pendingVal;
      b.petloveCount += 1;
    } else {
      b.particularLiquido += c.liquido;
      b.particularPendente += pendingVal;
      b.particularCount += 1;
    }
  }

  return Object.values(map).sort((a, b) => {
    if (a.mesAno === 'Sem Data') return 1;
    if (b.mesAno === 'Sem Data') return -1;
    const [ma, ya] = a.mesAno.split('/');
    const [mb, yb] = b.mesAno.split('/');
    if (!ya || !yb) return 0;
    return new Date(`${ya}-${ma}-01`).getTime() - new Date(`${yb}-${mb}-01`).getTime();
  });
}

function decodeBase64Utf8(b64: string): string {
  const normalized = b64.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '');
  const binStr = atob(normalized);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

export function parseImportPayload(rawInput: string): Record<string, unknown> {
  const raw = rawInput.trim();
  if (!raw) throw new Error('Cole o código ou selecione um arquivo.');

  let parsed: unknown = null;
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith('IMPORT::')) {
      const b64 = line.slice('IMPORT::'.length).trim();
      const decoded = decodeBase64Utf8(b64);
      parsed = JSON.parse(decoded);
      break;
    }
  }

  if (!parsed) {
    parsed = JSON.parse(raw);
  }

  if (Array.isArray(parsed)) {
    parsed = parsed[0];
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Conteúdo de ficha inválido.');
  }

  const obj = parsed as Record<string, unknown>;
  const hasPetsArray = Array.isArray(obj.pets) && obj.pets.length > 0;
  if (!obj.petNome && !hasPetsArray) {
    throw new Error('Ficha sem nome de pet identificado.');
  }

  return obj;
}

export function resizeImageFile(file: File, maxSize = 260): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        let w = img.width;
        let h = img.height;
        if (w > h && w > maxSize) {
          h = Math.round((h * maxSize) / w);
          w = maxSize;
        } else if (h > maxSize) {
          w = Math.round((w * maxSize) / h);
          h = maxSize;
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas indisponível'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.76));
      };
      img.onerror = () => reject(new Error('Erro ao carregar imagem'));
      img.src = String(ev.target?.result || '');
    };
    reader.onerror = () => reject(new Error('Erro ao ler arquivo'));
    reader.readAsDataURL(file);
  });
}

/**
 * Generates an ultra-compact thumbnail (typically ~1.2 KB - 2.2 KB) from an existing
 * data URL so active/hospedado pets can be synced across devices within JSONBin's 100 KB limit.
 */
export function compressPhotoThumbnail(dataUrl: string, maxSize = 72, quality = 0.45): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return Promise.resolve('');
  if (dataUrl.length <= 2400) return Promise.resolve(dataUrl);
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        let w = img.width || maxSize;
        let h = img.height || maxSize;
        if (w >= h && w > maxSize) {
          h = Math.max(1, Math.round((h * maxSize) / w));
          w = maxSize;
        } else if (h > maxSize) {
          w = Math.max(1, Math.round((w * maxSize) / h));
          h = maxSize;
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve('');
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const webp = canvas.toDataURL('image/webp', quality);
        const jpg = canvas.toDataURL('image/jpeg', quality);
        const best = webp.startsWith('data:image/webp') && webp.length < jpg.length ? webp : jpg;
        resolve(best.length <= 4500 ? best : canvas.toDataURL('image/jpeg', 0.32));
      } catch {
        resolve('');
      }
    };
    img.onerror = () => resolve('');
    img.src = dataUrl;
  });
}

export function buildWhatsAppReminderUrl(item: Partial<Ficha> & Partial<Servico>, isFicha: boolean): string | null {
  let tel = (item.ownerTel || item.contato || '').replace(/\D/g, '');
  if (!tel) return null;
  if (!tel.startsWith('55') && tel.length <= 11) tel = '55' + tel;
  const tipo = isFicha ? 'Hospedagem' : getServiceMeta(item.tipo || 'petsitter').label;
  const petNames = isFicha ? getAllPetNames(item as Ficha) : item.petNome || 'seu pet';
  const texto = `Olá ${item.ownerNome || 'tutor(a)'}! Passando para lembrar que amanhã é o check-in do(a) ${petNames} para ${tipo}. Não esqueça de trazer: Ração, medicamentos (se houver), caminha, brinquedos e a coleira. Qualquer dúvida estou à disposição! 🐾`;
  return `https://wa.me/${tel}?text=${encodeURIComponent(texto)}`;
}

export function buildDailyReportText(fichas: Ficha[], servicos: Servico[]): string {
  const now = new Date();
  const todayStr = getTodayISO();
  const activeFichas = fichas.filter((f) => f.status !== 'cancelled' && f.status !== 'completed' && !f._isService);
  const checkinsF = activeFichas
    .filter((f) => f.dataEntrada === todayStr)
    .map((f) => `- ${getAllPetNames(f)} (Tutor: ${f.ownerNome || '—'})`);
  const checkinsS = servicos
    .filter((s) => s.dataInicio === todayStr)
    .map((s) => `- ${s.petNome} (${getServiceMeta(s.tipo).label})`);
  const checkouts = activeFichas
    .filter((f) => f.dataSaida === todayStr)
    .map((f) => `- ${getAllPetNames(f)} (Sai às: ${f.horaSaida || 'N/D'})`);

  let msg = `📋 *RELATÓRIO DO DIA - ${now.toLocaleDateString('pt-BR')}*\n\n`;
  msg += `📥 *CHECK-INS (Entradas):*\n`;
  if (checkinsF.length === 0 && checkinsS.length === 0) {
    msg += `Nenhum para hoje.\n`;
  } else {
    if (checkinsF.length) msg += `Hospedagem:\n${checkinsF.join('\n')}\n`;
    if (checkinsS.length) msg += `Serviços:\n${checkinsS.join('\n')}\n`;
  }
  msg += `\n📤 *CHECK-OUTS (Saídas):*\n`;
  msg += checkouts.length === 0 ? `Nenhum para hoje.\n` : checkouts.join('\n');
  return msg;
}

export function buildPrintHTML(f: Ficha): string {
  const esc = escapeHtml;
  const val = (v: unknown) => (v ? String(v) : '—');
  const c = calcFicha(f);
  const tipo = c.isPL ? 'Pet Love' : 'Particular';
  const catLabel = getServiceMeta(getFichaCategory(f)).label;
  const safePhoto =
    f.foto && (f.foto.startsWith('data:image/') || f.foto.startsWith('https://'))
      ? `<img src="${esc(f.foto)}" style="width:100%;height:100%;object-fit:cover">`
      : `<span style="font-size:32px">🐾</span>`;
  const itensBlock =
    f.itensTrouxe && f.itensTrouxe.length
      ? `<div class="block"><div class="block-title">🎒 Itens Trazidos</div><div class="block-body" style="display:block;"><ul style="padding-left:16px;margin:0;font-size:11px;display:grid;grid-template-columns:1fr 1fr;gap:4px;">${f.itensTrouxe.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div></div>`
      : '';
  const petsHero = getPetsDisplayName(f);
  const petsList = getPetsList(f);
  const petsPrint = petsList
    .map((p, i) => {
      const title = petsList.length === 1 ? '🐶 Pet' : `🐶 Pet ${i + 1}${i === 0 ? ' (Principal)' : ''}`;
      const items: Array<[string, string | undefined]> = [
        ['Espécie', p.petEspecie],
        ['Raça', p.petRaca],
        ['Sexo', p.petSexo],
        ['Idade', p.petIdade],
        ['Peso', p.petPeso],
        ['Porte', p.petPorte],
        ['Castrado', p.petCastrado],
        ['Pelagem', p.petPelagem],
        ['Necessidades', p.necessidades],
        ['Ansioso', p.ansioso],
        ['Obs. ansiedade', p.ansiosoObs],
        ['Ficou longe do tutor', p.ficouLonge],
        ['Como se comportou', p.ficouLongeObs],
        ['Outras observações', p.petObs],
        ['Costuma passear', p.passeia],
        ['Passeios/dia', p.passeioQtdDia],
        ['Duração passeio', p.passeioDuracao],
        ['Horário passeio', p.horaPasseio],
        ['Coleira/peitoral', p.passeioColeira],
        ['Ração', p.racaoTipo],
        ['Qtd/refeição', p.racaoQtd],
        ['Refeições/dia', p.racaoRef],
        ['Horários alimentação', p.horasAlim || [p.hora1, p.hora2, p.hora3].filter(Boolean).join(' | ')],
        ['Petisco', p.petisco],
        ['Alimentos proibidos', p.alimentoProib],
        ['Adicionais', p.alimentoObs],
        ['Alergias', p.petAlergia],
        ['Medicamentos', p.petMed],
        ['Veterinário', p.vetNome],
        ['Tel. Vet', p.vetTel],
        ['Vacinas', p.petVacinas],
        ['Antiparasitário', p.petParasita],
      ];
      const filled = items.filter(([, v]) => Boolean(v));
      return `<div class="block"><div class="block-title">${esc(title)}: ${esc(p.petNome || 'Sem Nome')}</div><div class="block-body">${filled
        .map(([lbl, v]) => `<div class="item"><span class="lbl">${esc(lbl)}</span><span class="val">${esc(v)}</span></div>`)
        .join('')}</div></div>`;
    })
    .join('');

  const paySummary = summarizePayments(c.liquido, f);
  const balVal = paySummary.saldoRestante;
  const splitRows = paySummary.list.length
    ? `<div style="margin-top:6px;padding-top:6px;border-top:1px dashed #E6DFD5;">${paySummary.list
        .map(
          (pg) =>
            `<div style="display:flex;justify-content:space-between;font-size:10px;padding:2px 0;"><span>${esc(pg.forma)}${pg.pagador ? ` · Pagador: ${esc(pg.pagador)}` : ''}${pg.data ? ` · ${esc(fmtDateBR(pg.data))}` : ''}</span><strong>${fmt(pg.valor)}</strong></div>`,
        )
        .join('')}</div>`
    : '';

  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><title>Ficha ${esc(f.num)} — ${esc(petsHero)}</title>
<link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@600;700&family=DM+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
@page{size:A4;margin:14mm}*{margin:0;padding:0;box-sizing:border-box}
body{font-family:'DM Sans',Arial,sans-serif;color:#1E1E1E;font-size:11px;line-height:1.5;background:#fff}
.header{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #3D2618;padding-bottom:12px;margin-bottom:18px}
.brand{display:flex;align-items:center;gap:12px}.brand-name{font-family:'Cormorant Garamond',serif;font-size:26px;font-weight:700;color:#3D2618;line-height:1}
.brand-sub{font-size:9px;letter-spacing:3px;text-transform:uppercase;color:#7A7A7A;margin-top:2px}
.header-meta{text-align:right;font-size:10px;color:#7A7A7A}.header-meta .num{font-family:'Cormorant Garamond',serif;font-size:20px;color:#D36F44;font-weight:700}
.pet-hero{display:flex;gap:16px;align-items:center;padding:14px;background:#F7F4EF;border-radius:10px;margin-bottom:14px}
.pet-photo{width:90px;height:90px;border-radius:12px;background:#F5E4DC;display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0;border:2px solid #fff}
.pet-name{font-family:'Cormorant Garamond',serif;font-size:24px;font-weight:700;color:#3D2618;line-height:1.05}
.block{border:1px solid #E6DFD5;border-radius:8px;margin-bottom:10px;overflow:hidden;break-inside:avoid}
.block-title{background:#F7F4EF;color:#3D2618;font-family:'Cormorant Garamond',serif;font-size:13px;font-weight:700;padding:7px 14px;border-bottom:1px solid #E6DFD5}
.block-body{padding:11px 14px;display:grid;grid-template-columns:1fr 1fr;gap:8px 20px}
.item{display:flex;flex-direction:column;gap:1px}.item.full{grid-column:span 2}
.item .lbl{font-size:8px;font-weight:600;letter-spacing:1px;text-transform:uppercase;color:#7A7A7A}
.item .val{font-size:11px;font-weight:500;color:#1E1E1E;padding:3px 0;border-bottom:1px dashed #E6DFD5;min-height:18px;overflow-wrap:anywhere}
.totais{background:#F5E4DC;border:1.5px solid #D36F44;border-radius:8px;padding:14px 18px;margin-top:8px;break-inside:avoid}
.tot-linha{display:flex;justify-content:space-between;padding:4px 0;font-size:11px;border-bottom:1px dashed #D36F44}
.tot-final{display:flex;justify-content:space-between;align-items:center;padding-top:9px;margin-top:6px;border-top:2px solid #3D2618;font-family:'Cormorant Garamond',serif}
.tot-final .value{font-size:22px;font-weight:700;color:#D36F44}
.assinaturas{display:grid;grid-template-columns:1fr 1fr;gap:40px;margin-top:36px;break-inside:avoid}
.assinatura{text-align:center}.assinatura .linha{border-top:1px solid #1E1E1E;margin-bottom:5px;height:1px}
.assinatura .nome{font-size:9px;text-transform:uppercase;letter-spacing:1.5px;color:#7A7A7A;font-weight:600}
</style></head><body>
<div class="header"><div class="brand"><div><div class="brand-name">Lar Casal Pet</div><div class="brand-sub">Ficha de ${esc(catLabel)}</div></div></div><div class="header-meta"><div>Ficha Nº</div><div class="num">${esc(f.num)}</div><div>Emitida em ${esc(f.dataCriacao)}</div></div></div>
<div class="pet-hero"><div class="pet-photo">${safePhoto}</div><div><div class="pet-name">${esc(val(petsHero))}</div><div>Tutor: <strong>${esc(val(f.ownerNome))}</strong> · ${esc(val(f.ownerTel))}</div></div></div>
<div class="block"><div class="block-title">👤 Tutor</div><div class="block-body"><div class="item full"><span class="lbl">Nome</span><span class="val">${esc(val(f.ownerNome))}</span></div><div class="item"><span class="lbl">WhatsApp</span><span class="val">${esc(val(f.ownerTel))}</span></div><div class="item"><span class="lbl">E-mail</span><span class="val">${esc(val(f.ownerEmail))}</span></div><div class="item full"><span class="lbl">Endereço</span><span class="val">${esc(val(f.ownerEnd))}</span></div></div></div>
<div class="block"><div class="block-title">🚨 Emergência</div><div class="block-body"><div class="item"><span class="lbl">Nome</span><span class="val">${esc(val(f.emergNome))}</span></div><div class="item"><span class="lbl">Relação</span><span class="val">${esc(val(f.emergRel))}</span></div><div class="item"><span class="lbl">Telefone</span><span class="val">${esc(val(f.emergTel))}</span></div><div class="item"><span class="lbl">Alternativo</span><span class="val">${esc(val(f.emergTel2))}</span></div></div></div>
${petsPrint}
${itensBlock}
<div class="block"><div class="block-title">🏨 Estadia & Pagamento</div><div class="block-body"><div class="item"><span class="lbl">Entrada</span><span class="val">${esc(fmtDateBR(f.dataEntrada))} ${esc(f.horaEntrada || '')}</span></div><div class="item"><span class="lbl">Saída</span><span class="val">${esc(fmtDateBR(f.dataSaida))} ${esc(f.horaSaida || '')}</span></div><div class="item"><span class="lbl">Nº de diárias</span><span class="val">${esc(val(f.numDias))}</span></div><div class="item"><span class="lbl">Origem / Contratação</span><span class="val">${esc(tipo)}</span></div><div class="item"><span class="lbl">Situação Pagamento</span><span class="val">${paySummary.pagoIntegral ? 'Pago integralmente' : paySummary.adiantado ? `Pago ${fmt(paySummary.valorPago)} · Falta ${fmt(balVal)}` : balVal > 0 ? `Falta ${fmt(balVal)}` : 'Pendente'}</span></div><div class="item"><span class="lbl">Forma / Data</span><span class="val">${esc(paySummary.formasResumo || val(f.formaPagamento))} · ${esc(fmtDateBR(f.dataPagamento))}</span></div>${splitRows ? `<div class="item full"><span class="lbl">Lançamentos de Pagamento</span>${splitRows}</div>` : ''}${f.petCama ? `<div class="item full"><span class="lbl">Dormitório / Cama</span><span class="val">${esc(f.petCama)}</span></div>` : ''}<div class="item full"><span class="lbl">Observações</span><span class="val">${esc(val(f.obsHosp))}</span></div></div></div>
<div class="totais"><div class="tot-linha"><span>Diárias (${f.numDias || 0} × ${fmt(f.valorDiaria || 0)}${f.extraDiaria ? ` + Extra ${fmt(f.extraDiaria)}` : ''}) · ${esc(tipo)}</span><span><strong>${fmt(c.bruto)}</strong></span></div>${c.comissao > 0 ? `<div class="tot-linha"><span>Taxa / Comissão (${c.comissaoPct}%)</span><span>- ${fmt(c.comissao)}</span></div>` : ''}<div class="tot-final"><span>VALOR LÍQUIDO</span><span class="value">${fmt(c.liquido)}</span></div></div>
<div class="assinaturas"><div class="assinatura"><div class="linha"></div><div class="nome">Assinatura do Tutor</div></div><div class="assinatura"><div class="linha"></div><div class="nome">Lar Casal Pet</div></div></div>
</body></html>`;
}
