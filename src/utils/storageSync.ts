import type { AppConfig, Ficha, Servico, TasksState } from '../types';
import { compressPhotoThumbnail, normalizeDateISO } from './petHelpers';

export const STORAGE_KEYS = {
  fichas: 'vg_fichas_v1',
  servicos: 'vg_servicos_v1',
  clientesObs: 'vg_clientes_obs_v1',
  tasks: 'vg_tasks_v1',
  seenIds: 'vg_seen_ids',
  dirty: 'vg_dirty',
  config: 'vg_config_v1',
  legacyCloudId: 'vg_cloud_id',
  legacyCloudKey: 'vg_cloud_key',
  deletedFichas: 'vg_fichas_deleted_v1',
  deletedServicos: 'vg_servicos_deleted_v1',
  obsUpdatedAt: 'vg_obs_updated_at_v1',
};

export const DEFAULT_TASKS: TasksState = {
  alta: [
    { id: 1, texto: 'Tapete lavável', feito: true },
    { id: 2, texto: 'Portãozinho', feito: true },
    { id: 3, texto: 'Ondansetrona', feito: false },
  ],
  media: [
    { id: 4, texto: 'Fonte de água', feito: false },
    { id: 5, texto: 'Seca xixi', feito: false },
    { id: 6, texto: 'Fralda lavável', feito: true },
    { id: 7, texto: 'Brinquedos', feito: false },
    { id: 8, texto: 'Petiscos naturais', feito: true },
    { id: 9, texto: 'Lencinho umedecido', feito: false },
  ],
  baixa: [
    { id: 10, texto: 'Banho a seco', feito: false },
    { id: 11, texto: 'Escova de pelo curto e longo', feito: false },
    { id: 12, texto: 'Caminhas', feito: true },
  ],
};

export const DEFAULT_APP_CONFIG: AppConfig = {
  cloudId: '',
  cloudKey: '',
  cloudKeyType: 'master',
  workerApiUrl: '',
  defaultDiaria: 65,
  defaultPetloveTaxa: 25,
  defaultTipoServico: 'particular',
  lockEnabled: false,
  passcodeHash: '',
};

const MAX_TOMBSTONES = 200;
const TOMBSTONE_TTL_MS = 90 * 24 * 60 * 60 * 1000;

export async function hashPasscode(passcode: string): Promise<string> {
  const data = new TextEncoder().encode(`lar-casal-pet:${passcode}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function loadConfigLocal(): AppConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.config);
    const parsed = raw ? (JSON.parse(raw) as Partial<AppConfig>) : {};
    const legacyId = localStorage.getItem(STORAGE_KEYS.legacyCloudId) || '';
    const legacyKey = localStorage.getItem(STORAGE_KEYS.legacyCloudKey) || '';
    return {
      ...DEFAULT_APP_CONFIG,
      ...parsed,
      cloudId: parsed.cloudId ?? legacyId,
      cloudKey: parsed.cloudKey ?? legacyKey,
      workerApiUrl: parsed.workerApiUrl ?? '',
    };
  } catch {
    return { ...DEFAULT_APP_CONFIG };
  }
}

export function saveConfigLocal(cfg: AppConfig): void {
  localStorage.setItem(STORAGE_KEYS.config, JSON.stringify(cfg));
  localStorage.setItem(STORAGE_KEYS.legacyCloudId, cfg.cloudId);
  localStorage.setItem(STORAGE_KEYS.legacyCloudKey, cfg.cloudKey);
}

/**
 * Persists JSON to localStorage and recovers automatically from QuotaExceededError
 * by trimming large inline photo data URLs from older/archived entries first so records never drop.
 */
export function saveJsonWithQuotaRecovery(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    if (!Array.isArray(value)) return false;

    if (key === STORAGE_KEYS.fichas) {
      const stripArchived = (value as Ficha[]).map((f) =>
        (f.status === 'completed' || f.status === 'cancelled') && f.foto && String(f.foto).startsWith('data:')
          ? { ...f, foto: '' }
          : f,
      );
      try {
        localStorage.setItem(key, JSON.stringify(stripArchived));
        return true;
      } catch {
        const stripNonStaying = stripArchived.map((f) =>
          f.status !== 'hospedado' && f.foto && String(f.foto).startsWith('data:') ? { ...f, foto: '' } : f,
        );
        try {
          localStorage.setItem(key, JSON.stringify(stripNonStaying));
          return true;
        } catch {
          const stripAll = stripNonStaying.map((f) =>
            f.foto && String(f.foto).startsWith('data:') ? { ...f, foto: '' } : f,
          );
          try {
            localStorage.setItem(key, JSON.stringify(stripAll));
            return true;
          } catch {
            return false;
          }
        }
      }
    }

    if (key === STORAGE_KEYS.servicos) {
      const stripAll = (value as Servico[]).map((s) =>
        s.foto && String(s.foto).startsWith('data:') ? { ...s, foto: '' } : s,
      );
      try {
        localStorage.setItem(key, JSON.stringify(stripAll));
        return true;
      } catch {
        return false;
      }
    }

    return false;
  }
}

export function loadDeletedMap(storageKey: string): Record<string, number> {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const cutoff = Date.now() - TOMBSTONE_TTL_MS;
    const cleaned: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const ts = Number(v || 0);
      if (ts > cutoff) cleaned[k] = ts;
    }
    return cleaned;
  } catch {
    return {};
  }
}

export function saveDeletedMap(storageKey: string, map: Record<string, number>): void {
  const entries = Object.entries(map)
    .filter(([, ts]) => Number(ts) > 0)
    .sort((a, b) => Number(b[1]) - Number(a[1]))
    .slice(0, MAX_TOMBSTONES);
  try {
    localStorage.setItem(storageKey, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // ignore tombstone write failure if storage is tight
  }
}

export function trackDeletedIds(
  storageKey: string,
  prev: Array<{ id: number }>,
  next: Array<{ id: number }>,
  now = Date.now(),
): void {
  const nextIds = new Set(next.map((x) => String(x.id)));
  const removed = prev.filter((x) => x.id > 0 && !nextIds.has(String(x.id)));
  if (removed.length === 0) return;
  const map = loadDeletedMap(storageKey);
  for (const r of removed) {
    map[String(r.id)] = now;
  }
  saveDeletedMap(storageKey, map);
}

export function stampUpdatedRecords<T extends { id: number; _syncUpdatedAt?: number }>(
  prev: T[],
  next: T[],
  now = Date.now(),
): T[] {
  const prevById = new Map<string, string>();
  for (const item of prev) {
    prevById.set(String(item.id), JSON.stringify({ ...item, _syncUpdatedAt: undefined }));
  }
  return next.map((item) => {
    const sig = JSON.stringify({ ...item, _syncUpdatedAt: undefined });
    const oldSig = prevById.get(String(item.id));
    if (!oldSig || oldSig !== sig) {
      return { ...item, _syncUpdatedAt: now };
    }
    return item;
  });
}

export function getObsUpdatedAt(): number {
  return Number(localStorage.getItem(STORAGE_KEYS.obsUpdatedAt) || 0);
}

export function setObsUpdatedAt(ts: number): void {
  try {
    localStorage.setItem(STORAGE_KEYS.obsUpdatedAt, String(ts));
  } catch {
    // ignore
  }
}

export function loadTasksLocal(): TasksState {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.tasks);
    if (!raw) {
      localStorage.setItem(STORAGE_KEYS.tasks, JSON.stringify(DEFAULT_TASKS));
      return DEFAULT_TASKS;
    }
    const parsed = JSON.parse(raw) as Partial<TasksState>;
    return {
      alta: Array.isArray(parsed.alta) ? parsed.alta : [],
      media: Array.isArray(parsed.media) ? parsed.media : [],
      baixa: Array.isArray(parsed.baixa) ? parsed.baixa : [],
    };
  } catch {
    return DEFAULT_TASKS;
  }
}

export function loadClientesObsLocal(): Record<string, string> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.clientesObs);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function loadServicosLocal(): Servico[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.servicos);
    const list = raw ? (JSON.parse(raw) as Servico[]) : [];
    return list.map((s) => ({
      ...s,
      dataInicio: normalizeDateISO(s.dataInicio) || s.dataInicio,
      dataFim: normalizeDateISO(s.dataFim) || s.dataFim,
      dataPagamento: normalizeDateISO(s.dataPagamento) || s.dataPagamento,
    }));
  } catch {
    return [];
  }
}

/**
 * Loads fichas and applies safe auto check-in only (no silent auto-payment marking).
 */
export function loadFichasLocal(): Ficha[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.fichas);
    if (!raw) return [];
    const data = JSON.parse(raw) as Ficha[];
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);
    let changed = false;

    const normalized = data.map((f) => {
      const entIso = normalizeDateISO(f.dataEntrada);
      const saiIso = normalizeDateISO(f.dataSaida || f.dataEntrada);
      const item: Ficha = {
        ...f,
        dataEntrada: entIso || f.dataEntrada,
        dataSaida: saiIso || f.dataSaida,
        status: f.status || 'active',
        petsAdicionaisData: f.petsAdicionaisData || [],
      };
      if (item.status === 'active' && entIso) {
        const entrada = new Date(`${entIso}T00:00:00`);
        const saida = new Date(`${saiIso || entIso}T23:59:59`);
        if (!Number.isNaN(entrada.getTime()) && !Number.isNaN(saida.getTime()) && hoje >= entrada && hoje <= saida) {
          item.status = 'hospedado';
          item.autoCheckin = true;
          if (!item.horaEntrada) {
            item.horaEntrada = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
          }
          changed = true;
        }
      }
      return item;
    });

    if (changed) {
      saveJsonWithQuotaRecovery(STORAGE_KEYS.fichas, normalized);
    }
    return normalized;
  } catch {
    return [];
  }
}

export function syncServicosIntoFichas(servicos: Servico[], fichas: Ficha[]): { fichas: Ficha[]; changed: boolean } {
  let changed = false;
  const nextFichas = [...fichas];

  for (const srv of servicos) {
    const inicio = normalizeDateISO(srv.dataInicio) || srv.dataInicio;
    const fim = normalizeDateISO(srv.dataFim || srv.dataInicio) || inicio;
    const idx = nextFichas.findIndex((f) => f._serviceId === srv.id);
    const dt = inicio ? new Date(`${inicio}T12:00:00`) : new Date();
    const mesAno = `${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`;

    if (idx < 0) {
      nextFichas.push({
        id: Date.now() + Math.floor(Math.random() * 10000),
        num: String(nextFichas.filter((f) => f.status !== 'cancelled' && f.status !== 'completed').length + 1).padStart(
          3,
          '0',
        ),
        dataCriacao: new Date().toLocaleDateString('pt-BR'),
        mesAno,
        _isService: true,
        _serviceId: srv.id,
        _syncUpdatedAt: srv._syncUpdatedAt || Date.now(),
        categoriaServico: srv.tipo,
        tipoServico: srv.tipo,
        petNome: srv.petNome,
        petsAdicionaisData: [],
        dataEntrada: inicio,
        horaEntrada: srv.horaInicio || '',
        dataSaida: fim,
        horaSaida: srv.horaFim || '',
        valorDiaria: srv.valor,
        total: srv.valor,
        numDias: 1,
        obsHosp: srv.obs || '',
        foto: srv.foto || '',
        itensTrouxe: [],
        agendarLembrete: Boolean(srv.agendarLembrete),
        pagamentoRealizado: Boolean(srv.pagamentoRealizado),
        pagamentoAdiantado: Boolean(srv.pagamentoAdiantado),
        valorPago: Number(srv.valorPago || 0),
        dataPagamento: normalizeDateISO(srv.dataPagamento) || srv.dataPagamento || '',
        formaPagamento: srv.formaPagamento || '',
        status: 'active',
        ownerNome: srv.contato ? 'Cliente Serviço' : '',
        ownerTel: srv.contato || '',
        ownerEnd: srv.endereco || '',
      });
      changed = true;
    } else {
      const cur = nextFichas[idx];
      if (
        cur.petNome !== srv.petNome ||
        cur.dataEntrada !== inicio ||
        cur.dataSaida !== fim ||
        cur.valorDiaria !== srv.valor ||
        cur.pagamentoRealizado !== Boolean(srv.pagamentoRealizado) ||
        cur.valorPago !== Number(srv.valorPago || 0) ||
        cur.obsHosp !== (srv.obs || '') ||
        (srv.foto && srv.foto !== cur.foto)
      ) {
        nextFichas[idx] = {
          ...cur,
          petNome: srv.petNome,
          dataEntrada: inicio,
          dataSaida: fim,
          horaEntrada: srv.horaInicio || cur.horaEntrada,
          horaSaida: srv.horaFim || cur.horaSaida,
          valorDiaria: srv.valor,
          total: srv.valor,
          obsHosp: srv.obs || '',
          categoriaServico: srv.tipo,
          tipoServico: srv.tipo,
          foto: srv.foto || cur.foto || '',
          agendarLembrete: Boolean(srv.agendarLembrete),
          pagamentoRealizado: Boolean(srv.pagamentoRealizado),
          pagamentoAdiantado: Boolean(srv.pagamentoAdiantado),
          valorPago: Number(srv.valorPago || 0),
          dataPagamento: normalizeDateISO(srv.dataPagamento) || srv.dataPagamento || '',
          formaPagamento: srv.formaPagamento || '',
          mesAno,
        };
        changed = true;
      }
    }
  }

  return { fichas: nextFichas, changed };
}

export function getLocalStorageUsage(): { bytes: number; mb: number; level: 'ok' | 'warning' | 'danger' } {
  const keys = [
    STORAGE_KEYS.fichas,
    STORAGE_KEYS.servicos,
    STORAGE_KEYS.clientesObs,
    STORAGE_KEYS.tasks,
    STORAGE_KEYS.config,
  ];
  const parts = keys.map((k) => localStorage.getItem(k) || '');
  const bytes = new Blob(parts).size;
  const mb = bytes / (1024 * 1024);
  const level = mb > 4.0 ? 'danger' : mb > 2.5 ? 'warning' : 'ok';
  return { bytes, mb, level };
}

export function parseFirestoreErrorInfo(err: unknown): {
  rawError: string;
  operationType?: string;
  path?: string | null;
  email?: string | null;
  emailVerified?: boolean | null;
  isPermissionDenied: boolean;
} | null {
  const msg = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (!msg.trim().startsWith('{')) return null;
  try {
    const parsed = JSON.parse(msg) as {
      error?: unknown;
      operationType?: unknown;
      path?: unknown;
      authInfo?: { email?: unknown; emailVerified?: unknown };
    };
    if (typeof parsed.error !== 'string') return null;
    const isPermissionDenied = parsed.error.toLowerCase().includes('permission');
    return {
      rawError: parsed.error,
      operationType: typeof parsed.operationType === 'string' ? parsed.operationType : undefined,
      path: typeof parsed.path === 'string' || parsed.path === null ? parsed.path : undefined,
      email: typeof parsed.authInfo?.email === 'string' ? parsed.authInfo.email : undefined,
      emailVerified: typeof parsed.authInfo?.emailVerified === 'boolean' ? parsed.authInfo.emailVerified : undefined,
      isPermissionDenied,
    };
  } catch {
    return null;
  }
}

export function diagnoseCloudError(err: unknown): string {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return 'Sem conexão com a internet no aparelho. Verifique o Wi-Fi ou dados móveis.';
  }
  const fsInfo = parseFirestoreErrorInfo(err);
  if (fsInfo) {
    if (fsInfo.isPermissionDenied) {
      const target = fsInfo.path ? ` (${fsInfo.path})` : '';
      return `Permissão negada no servidor ao tentar ${fsInfo.operationType || 'gravar'}${target}. Verifique as regras publicadas no banco ou execute o Diagnóstico e Reparo na aba Config.`;
    }
    return fsInfo.rawError;
  }
  if (err instanceof Error) {
    if (err.name === 'AbortError') {
      return 'Tempo esgotado (rede lenta). Tente novamente.';
    }
    if (/failed to fetch|networkerror|load failed/i.test(err.message)) {
      return 'Conexão bloqueada pelo navegador ou rede (CORS / bloqueador de anúncios / DNS). Use o proxy integrado ou tente outra rede.';
    }
    return err.message;
  }
  return 'Erro desconhecido ao sincronizar.';
}

interface FetchLikeResponse {
  ok: boolean;
  status: number;
  headers: { get: (name: string) => string | null };
  text: () => Promise<string>;
  json: () => Promise<any>;
}

function xhrRequest(url: string, init: RequestInit, timeoutMs: number): Promise<FetchLikeResponse> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open((init.method || 'GET').toUpperCase(), url, true);
    xhr.timeout = timeoutMs;
    if (init.credentials === 'include') {
      xhr.withCredentials = true;
    }
    const headers = init.headers as Record<string, string> | undefined;
    if (headers) {
      for (const [k, v] of Object.entries(headers)) {
        if (v !== undefined) xhr.setRequestHeader(k, v);
      }
    }
    xhr.onload = () => {
      const responseText = xhr.responseText || '';
      const contentType = xhr.getResponseHeader('content-type') || '';
      resolve({
        ok: xhr.status >= 200 && xhr.status < 300,
        status: xhr.status,
        headers: {
          get: (name: string) => xhr.getResponseHeader(name),
        },
        text: async () => responseText,
        json: async () => {
          if (!responseText && !contentType.includes('application/json')) return {};
          return JSON.parse(responseText || '{}');
        },
      });
    };
    xhr.onerror = () => reject(new Error('NetworkError via XHR'));
    xhr.ontimeout = () => {
      const err = new Error('Tempo esgotado');
      err.name = 'AbortError';
      reject(err);
    };
    xhr.send(typeof init.body === 'string' ? init.body : null);
  });
}

async function fetchWithTimeoutAndRetry(
  url: string,
  init: RequestInit,
  retries = 2,
  timeoutMs = 15000,
): Promise<FetchLikeResponse> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, { ...init, cache: 'no-store', signal: controller.signal });
      clearTimeout(timer);
      if (res.status >= 500 && attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
      return res;
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      // Fallback to XMLHttpRequest on mobile WebViews / Safari where fetch fails CORS or cache subtly
      if (typeof XMLHttpRequest !== 'undefined') {
        try {
          const xhrRes = await xhrRequest(url, init, timeoutMs);
          if (xhrRes.status >= 500 && attempt < retries) {
            await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
            continue;
          }
          return xhrRes;
        } catch (xhrErr) {
          lastErr = xhrErr;
        }
      }
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
  }
  throw lastErr;
}

export interface MergeableRecord {
  id: number;
  foto?: string;
  _syncUpdatedAt?: number;
}

export function mergeRecordLists<T extends MergeableRecord>(
  localList: T[],
  remoteList: T[],
  mergedDeleted: Record<string, number>,
  isLocalDirty: boolean,
): T[] {
  const map = new Map<string, T>();

  const consider = (item: T, fromLocal: boolean) => {
    const key = String(item.id);
    const removedAt = Number(mergedDeleted[key] || 0);
    const updatedAt = Number(item._syncUpdatedAt || 0);
    // Only apply tombstone when it strictly supersedes the record's update timestamp
    // (or when record has no update timestamp AND was not locally modified while dirty).
    if (removedAt > 0 && removedAt > updatedAt && !(fromLocal && isLocalDirty && updatedAt === 0)) {
      return;
    }

    const existing = map.get(key);
    if (!existing) {
      map.set(key, item);
      return;
    }

    const existingUpdated = Number(existing._syncUpdatedAt || 0);
    const winner = updatedAt > existingUpdated ? item : existingUpdated > updatedAt ? existing : fromLocal && isLocalDirty ? item : existing;
    const localFoto = fromLocal ? item.foto || '' : existing.foto || '';
    const otherFoto = fromLocal ? existing.foto || '' : item.foto || '';
    const bestFoto = localFoto.length > otherFoto.length ? localFoto : otherFoto || localFoto;

    map.set(key, bestFoto ? { ...winner, foto: bestFoto } : winner);
  };

  for (const r of remoteList) consider(r, false);
  for (const l of localList) consider(l, true);

  return Array.from(map.values());
}

export function mergeTombstones(
  a: Record<string, number>,
  b: Record<string, number>,
): Record<string, number> {
  const out: Record<string, number> = {};
  const cutoff = Date.now() - TOMBSTONE_TTL_MS;
  for (const src of [a, b]) {
    for (const [k, v] of Object.entries(src || {})) {
      const ts = Number(v || 0);
      if (ts > cutoff && ts > (out[k] || 0)) {
        out[k] = ts;
      }
    }
  }
  const trimmed = Object.entries(out)
    .sort((x, y) => y[1] - x[1])
    .slice(0, MAX_TOMBSTONES);
  return Object.fromEntries(trimmed);
}

export function mergeCloudPayloads(params: {
  localFichas: Ficha[];
  localServicos: Servico[];
  localClientesObs: Record<string, string>;
  localClientesObsUpdatedAt: number;
  localDeletedFichas: Record<string, number>;
  localDeletedServicos: Record<string, number>;
  localTasks?: TasksState;
  isLocalDirty: boolean;
  remoteRecord: unknown;
}): {
  fichas: Ficha[];
  servicos: Servico[];
  clientesObs: Record<string, string>;
  clientesObsUpdatedAt: number;
  deletedFichas: Record<string, number>;
  deletedServicos: Record<string, number>;
  tasks?: TasksState;
} {
  const {
    localFichas,
    localServicos,
    localClientesObs,
    localClientesObsUpdatedAt,
    localDeletedFichas,
    localDeletedServicos,
    localTasks,
    isLocalDirty,
    remoteRecord,
  } = params;

  let remoteFichas: Ficha[] = [];
  let remoteServicos: Servico[] = [];
  let remoteObs: Record<string, string> = {};
  let remoteObsUpdatedAt = 0;
  let remoteDeletedFichas: Record<string, number> = {};
  let remoteDeletedServicos: Record<string, number> = {};
  let remoteTasks: TasksState | undefined;

  if (Array.isArray(remoteRecord)) {
    remoteFichas = remoteRecord as Ficha[];
  } else if (remoteRecord && typeof remoteRecord === 'object') {
    const rec = remoteRecord as Record<string, unknown>;
    // Support Cloudflare Worker `{ ok: true, data: { ... } }` envelope if unwrapped raw
    const inner = rec.data && typeof rec.data === 'object' && !Array.isArray(rec.data)
      ? (rec.data as Record<string, unknown>)
      : rec;
    remoteFichas = Array.isArray(inner.fichas) ? (inner.fichas as Ficha[]) : [];
    remoteServicos = Array.isArray(inner.servicos) ? (inner.servicos as Servico[]) : [];
    remoteObs =
      inner.clientesObs && typeof inner.clientesObs === 'object'
        ? (inner.clientesObs as Record<string, string>)
        : {};
    remoteObsUpdatedAt = Number(inner.clientesObsUpdatedAt || 0);
    remoteDeletedFichas =
      inner.deletedFichas && typeof inner.deletedFichas === 'object'
        ? (inner.deletedFichas as Record<string, number>)
        : {};
    remoteDeletedServicos =
      inner.deletedServicos && typeof inner.deletedServicos === 'object'
        ? (inner.deletedServicos as Record<string, number>)
        : {};
    if (inner.tasks && typeof inner.tasks === 'object') {
      const t = inner.tasks as Partial<TasksState>;
      remoteTasks = {
        alta: Array.isArray(t.alta) ? t.alta : [],
        media: Array.isArray(t.media) ? t.media : [],
        baixa: Array.isArray(t.baixa) ? t.baixa : [],
      };
    }
  }

  const deletedFichas = mergeTombstones(localDeletedFichas, remoteDeletedFichas);
  const deletedServicos = mergeTombstones(localDeletedServicos, remoteDeletedServicos);

  const mergedServicos = mergeRecordLists(localServicos, remoteServicos, deletedServicos, isLocalDirty).map((s) => ({
    ...s,
    dataInicio: normalizeDateISO(s.dataInicio) || s.dataInicio,
    dataFim: normalizeDateISO(s.dataFim) || s.dataFim,
  }));

  let mergedFichas: Ficha[] = mergeRecordLists(localFichas, remoteFichas, deletedFichas, isLocalDirty).map((f) => ({
    ...f,
    dataEntrada: normalizeDateISO(f.dataEntrada) || f.dataEntrada,
    dataSaida: normalizeDateISO(f.dataSaida || f.dataEntrada) || f.dataSaida,
  }));

  const synced = syncServicosIntoFichas(mergedServicos, mergedFichas);
  mergedFichas = synced.fichas;

  const useLocalObs =
    isLocalDirty && localClientesObsUpdatedAt >= remoteObsUpdatedAt && Object.keys(localClientesObs).length > 0;
  const clientesObs = useLocalObs
    ? { ...remoteObs, ...localClientesObs }
    : { ...localClientesObs, ...remoteObs };
  const clientesObsUpdatedAt = Math.max(localClientesObsUpdatedAt, remoteObsUpdatedAt);

  return {
    fichas: mergedFichas,
    servicos: mergedServicos,
    clientesObs,
    clientesObsUpdatedAt,
    deletedFichas,
    deletedServicos,
    tasks: remoteTasks ?? localTasks,
  };
}

export interface CloudPullResult {
  fichas: Ficha[];
  servicos: Servico[];
  clientesObs: Record<string, string>;
  tasks?: TasksState;
  bytes?: number;
}

export async function checkServerProxyEnv(): Promise<boolean> {
  try {
    const res = await fetch('/api/health', { cache: 'no-store' });
    if (!res.ok) return false;
    const data = (await res.json()) as { envConfigured?: boolean };
    return Boolean(data.envConfigured);
  } catch {
    return false;
  }
}

async function fetchRawCloudRecord(
  cfg: AppConfig,
  useEnvFallback: boolean,
): Promise<{ rawRecord: unknown; bytes?: number }> {
  const binId = cfg.cloudId.trim();
  const key = cfg.cloudKey.trim();
  const workerBase = (cfg.workerApiUrl || '').trim().replace(/\/+$/, '');

  // 0. Optional Cloudflare Worker /api/sync endpoint
  if (workerBase) {
    try {
      const wRes = await fetchWithTimeoutAndRetry(`${workerBase}/api/sync`, {
        method: 'GET',
        credentials: 'include',
      });
      if (wRes.ok) {
        const wJson = await wRes.json();
        const rec = wJson && typeof wJson === 'object' && 'data' in wJson ? wJson.data : wJson;
        return { rawRecord: rec };
      }
    } catch {
      if (!binId || !key) {
        throw new Error('Falha ao conectar no Worker configurado (/api/sync).');
      }
    }
  }

  // 1. Built-in Express / Worker /api/jsonbin proxy
  let proxyAttempted = false;
  try {
    const proxyUrl = useEnvFallback ? '/api/jsonbin' : `/api/jsonbin/${encodeURIComponent(binId)}`;
    const proxyHeaders: Record<string, string> = useEnvFallback
      ? {}
      : { 'X-Master-Key': key, 'X-Key-Type': cfg.cloudKeyType };
    const proxyRes = await fetchWithTimeoutAndRetry(proxyUrl, {
      method: 'GET',
      headers: proxyHeaders,
    });
    const contentType = proxyRes.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      proxyAttempted = true;
      const data = await proxyRes.json();
      if (!proxyRes.ok) {
        throw new Error(data.error || `Erro HTTP ${proxyRes.status}`);
      }
      return { rawRecord: data.record, bytes: data.bytes };
    }
  } catch (proxyErr) {
    if (proxyAttempted) {
      throw proxyErr;
    }
  }

  // 2. Direct JSONBin fallback (for static environments)
  const headerName = cfg.cloudKeyType === 'access' ? 'X-Access-Key' : 'X-Master-Key';
  const directRes = await fetchWithTimeoutAndRetry(`https://api.jsonbin.io/v3/b/${encodeURIComponent(binId)}/latest`, {
    method: 'GET',
    mode: 'cors',
    headers: {
      [headerName]: key,
    },
  });
  if (!directRes.ok) {
    const txt = await directRes.text().catch(() => '');
    throw new Error(`Erro HTTP ${directRes.status}${txt ? `: ${txt.slice(0, 90)}` : ''}`);
  }
  const json = await directRes.json();
  const rawRecord = json && typeof json === 'object' && 'record' in json ? json.record : json;
  return { rawRecord };
}

export async function pullFromCloud(
  cfg: AppConfig,
  existingFichas: Ficha[],
  allowServerEnv = false,
): Promise<CloudPullResult> {
  const binId = cfg.cloudId.trim();
  const key = cfg.cloudKey.trim();
  const workerBase = (cfg.workerApiUrl || '').trim();
  const useEnvFallback = (!binId || !key) && allowServerEnv;

  if ((!binId || !key) && !useEnvFallback && !workerBase) {
    throw new Error('Informe o Bin ID e a Chave na aba Config antes de baixar.');
  }

  const { rawRecord, bytes } = await fetchRawCloudRecord(cfg, useEnvFallback);

  if (!rawRecord || typeof rawRecord !== 'object') {
    throw new Error('Cofre vazio ou formato inválido recebido da nuvem.');
  }

  const isLocalDirty = localStorage.getItem(STORAGE_KEYS.dirty) === '1';
  const merged = mergeCloudPayloads({
    localFichas: existingFichas,
    localServicos: loadServicosLocal(),
    localClientesObs: loadClientesObsLocal(),
    localClientesObsUpdatedAt: getObsUpdatedAt(),
    localDeletedFichas: loadDeletedMap(STORAGE_KEYS.deletedFichas),
    localDeletedServicos: loadDeletedMap(STORAGE_KEYS.deletedServicos),
    localTasks: loadTasksLocal(),
    isLocalDirty,
    remoteRecord: rawRecord,
  });

  saveDeletedMap(STORAGE_KEYS.deletedFichas, merged.deletedFichas);
  saveDeletedMap(STORAGE_KEYS.deletedServicos, merged.deletedServicos);
  setObsUpdatedAt(merged.clientesObsUpdatedAt);
  localStorage.setItem(STORAGE_KEYS.seenIds, JSON.stringify(merged.fichas.map((x) => String(x.id))));
  if (!isLocalDirty) {
    localStorage.removeItem(STORAGE_KEYS.dirty);
  }

  return {
    fichas: merged.fichas,
    servicos: merged.servicos,
    clientesObs: merged.clientesObs,
    tasks: merged.tasks,
    bytes: bytes ?? new Blob([JSON.stringify(rawRecord)]).size,
  };
}

const CLOUD_SAFE_BYTES = 95000;

export async function pushToCloud(params: {
  cfg: AppConfig;
  fichas: Ficha[];
  servicos: Servico[];
  clientesObs: Record<string, string>;
  tasks: TasksState;
  allowServerEnv?: boolean;
}): Promise<{
  mergedFichas: Ficha[];
  mergedServicos: Servico[];
  mergedObs: Record<string, string>;
  newFromClients: number;
  bytes: number;
  thumbsCount: number;
}> {
  const { cfg, servicos, clientesObs, tasks, allowServerEnv = false } = params;
  const binId = cfg.cloudId.trim();
  const key = cfg.cloudKey.trim();
  const workerBase = (cfg.workerApiUrl || '').trim().replace(/\/+$/, '');
  const useEnvFallback = (!binId || !key) && allowServerEnv;

  if ((!binId || !key) && !useEnvFallback && !workerBase) {
    throw new Error('Informe o Bin ID e a Chave na aba Config antes de enviar.');
  }

  localStorage.setItem(STORAGE_KEYS.dirty, '1');

  let localFichas = [...params.fichas];
  let localServicos = [...servicos];
  let localObs = { ...clientesObs };
  let localObsUpdatedAt = getObsUpdatedAt();
  let deletedFichas = loadDeletedMap(STORAGE_KEYS.deletedFichas);
  let deletedServicos = loadDeletedMap(STORAGE_KEYS.deletedServicos);
  let newFromClients = 0;

  // Pre-pull latest cloud state so concurrent edits from desktop/tablet/mobile merge cleanly instead of overwriting
  try {
    const { rawRecord } = await fetchRawCloudRecord(cfg, useEnvFallback);
    if (rawRecord && typeof rawRecord === 'object') {
      const beforeIds = new Set(localFichas.map((f) => String(f.id)));
      const merged = mergeCloudPayloads({
        localFichas,
        localServicos,
        localClientesObs: localObs,
        localClientesObsUpdatedAt: localObsUpdatedAt,
        localDeletedFichas: deletedFichas,
        localDeletedServicos: deletedServicos,
        localTasks: tasks,
        isLocalDirty: true,
        remoteRecord: rawRecord,
      });
      localFichas = merged.fichas;
      localServicos = merged.servicos;
      localObs = merged.clientesObs;
      localObsUpdatedAt = merged.clientesObsUpdatedAt;
      deletedFichas = merged.deletedFichas;
      deletedServicos = merged.deletedServicos;
      newFromClients = localFichas.filter((f) => !beforeIds.has(String(f.id))).length;
    }
  } catch {
    // Proceed with push if pre-read fails; PUT will surface network errors cleanly
  }

  // Strip local high-res base64 data URLs from BOTH fichas and servicos before measuring baseline
  const leves: Ficha[] = localFichas.map((f) =>
    f.foto && String(f.foto).startsWith('data:') ? { ...f, foto: '' } : { ...f },
  );
  const levesServs: Servico[] = localServicos.map((s) =>
    s.foto && String(s.foto).startsWith('data:') ? { ...s, foto: '' } : { ...s },
  );

  const nowIso = new Date().toISOString();
  const buildPayload = (fs: Ficha[], sr: Servico[]) =>
    JSON.stringify({
      schemaVersion: 2,
      fichas: fs,
      servicos: sr,
      clientesObs: localObs,
      clientesObsUpdatedAt: localObsUpdatedAt,
      deletedFichas,
      deletedServicos,
      tasks,
      updatedAt: nowIso,
    });

  let serialized = buildPayload(leves, levesServs);
  let bytes = new Blob([serialized]).size;
  if (bytes > 98000) {
    throw new Error(
      `Os dados atingiram ${Math.round(bytes / 1024)} KB (limite gratuito JSONBin: 100 KB). Exporte um backup e remova fichas antigas canceladas.`,
    );
  }

  // Budget remaining headroom (< 95 KB) for ultra-compact thumbnails of active/hospedados pets & services
  let thumbsCount = 0;
  if (bytes < CLOUD_SAFE_BYTES - 1600) {
    const candidates = localFichas
      .map((f, idx) => ({ f, idx }))
      .filter(
        ({ f }) =>
          f.foto &&
          String(f.foto).startsWith('data:image/') &&
          (f.status === 'hospedado' || f.status === 'active'),
      )
      .sort((a, b) => {
        if (a.f.status === 'hospedado' && b.f.status !== 'hospedado') return -1;
        if (b.f.status === 'hospedado' && a.f.status !== 'hospedado') return 1;
        return (a.f.dataEntrada || '9999-99-99').localeCompare(b.f.dataEntrada || '9999-99-99');
      });

    for (const { f, idx } of candidates) {
      if (bytes >= CLOUD_SAFE_BYTES - 1200) break;
      const thumb = await compressPhotoThumbnail(f.foto || '', 72, 0.44);
      if (!thumb) continue;
      leves[idx] = { ...leves[idx], foto: thumb };
      const nextSerialized = buildPayload(leves, levesServs);
      const nextBytes = new Blob([nextSerialized]).size;
      if (nextBytes <= CLOUD_SAFE_BYTES) {
        serialized = nextSerialized;
        bytes = nextBytes;
        thumbsCount += 1;
      } else {
        leves[idx] = { ...leves[idx], foto: '' };
      }
    }

    for (let sIdx = 0; sIdx < localServicos.length; sIdx++) {
      if (bytes >= CLOUD_SAFE_BYTES - 1200) break;
      const s = localServicos[sIdx];
      if (!s.foto || !String(s.foto).startsWith('data:image/')) continue;
      const thumb = await compressPhotoThumbnail(s.foto, 72, 0.44);
      if (!thumb) continue;
      levesServs[sIdx] = { ...levesServs[sIdx], foto: thumb };
      const nextSerialized = buildPayload(leves, levesServs);
      const nextBytes = new Blob([nextSerialized]).size;
      if (nextBytes <= CLOUD_SAFE_BYTES) {
        serialized = nextSerialized;
        bytes = nextBytes;
      } else {
        levesServs[sIdx] = { ...levesServs[sIdx], foto: '' };
      }
    }
  }

  let pushed = false;
  if (workerBase) {
    try {
      const wRes = await fetchWithTimeoutAndRetry(`${workerBase}/api/sync`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: serialized,
      });
      if (wRes.ok) {
        pushed = true;
      }
    } catch {
      if (!binId || !key) {
        throw new Error('Falha ao enviar dados para o Worker (/api/sync).');
      }
    }
  }

  let proxyAttempted = false;
  if (!pushed) {
    try {
      const proxyUrl = useEnvFallback ? '/api/jsonbin' : `/api/jsonbin/${encodeURIComponent(binId)}`;
      const proxyHeaders: Record<string, string> = useEnvFallback
        ? { 'Content-Type': 'application/json' }
        : { 'Content-Type': 'application/json', 'X-Master-Key': key, 'X-Key-Type': cfg.cloudKeyType };
      const proxyRes = await fetchWithTimeoutAndRetry(proxyUrl, {
        method: 'PUT',
        headers: proxyHeaders,
        body: serialized,
      });
      const contentType = proxyRes.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        proxyAttempted = true;
        const data = await proxyRes.json();
        if (!proxyRes.ok) {
          throw new Error(data.error || `Erro HTTP ${proxyRes.status}`);
        }
        pushed = true;
      }
    } catch (proxyErr) {
      if (proxyAttempted) {
        throw proxyErr;
      }
    }
  }

  if (!pushed && !proxyAttempted) {
    const headerName = cfg.cloudKeyType === 'access' ? 'X-Access-Key' : 'X-Master-Key';
    const directRes = await fetchWithTimeoutAndRetry(`https://api.jsonbin.io/v3/b/${encodeURIComponent(binId)}`, {
      method: 'PUT',
      mode: 'cors',
      headers: {
        'Content-Type': 'application/json',
        [headerName]: key,
      },
      body: serialized,
    });
    if (!directRes.ok) {
      const txt = await directRes.text().catch(() => '');
      throw new Error(`Erro HTTP ${directRes.status}${txt ? `: ${txt.slice(0, 90)}` : ''}`);
    }
  }

  saveDeletedMap(STORAGE_KEYS.deletedFichas, deletedFichas);
  saveDeletedMap(STORAGE_KEYS.deletedServicos, deletedServicos);
  localStorage.setItem(STORAGE_KEYS.seenIds, JSON.stringify(localFichas.map((f) => String(f.id))));
  localStorage.removeItem(STORAGE_KEYS.dirty);

  return {
    mergedFichas: localFichas,
    mergedServicos: localServicos,
    mergedObs: localObs,
    newFromClients,
    bytes,
    thumbsCount,
  };
}
