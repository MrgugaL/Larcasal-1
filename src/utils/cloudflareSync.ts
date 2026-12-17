import type { User } from 'firebase/auth';
import type { AppConfig, ContractType, Ficha, Servico, TasksState } from '../types';
import { hydrateFichaFromFirestore, loadLocalPhotosMap, saveLocalPhoto } from './firestoreSync';
import { normalizeDateISO } from './petHelpers';
import { DEFAULT_APP_CONFIG, DEFAULT_TASKS, loadConfigLocal } from './storageSync';

export class CloudflareAuthError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isD1DatabaseId(raw?: string | null): boolean {
  const s = String(raw ?? '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
  return UUID_PATTERN.test(s);
}

export function normalizeWorkerUrl(raw?: string | null): string {
  const s = String(raw ?? '').trim().replace(/\/+$/, '');
  if (!s || isD1DatabaseId(s)) return '';
  if (/^https?:\/\//i.test(s)) return s;
  return `https://${s}`;
}

export function getEffectiveWorkerUrl(cfg?: Partial<AppConfig>): string {
  if (typeof window !== 'undefined') {
    const param = new URLSearchParams(window.location.search).get('worker');
    if (param && param.trim()) return normalizeWorkerUrl(param);
  }
  const fromCfg = normalizeWorkerUrl(cfg?.workerApiUrl);
  if (fromCfg) return fromCfg;
  const fromLocal = normalizeWorkerUrl(loadConfigLocal().workerApiUrl);
  if (fromLocal) return fromLocal;
  const fromEnv = normalizeWorkerUrl(import.meta.env.VITE_CLOUDFLARE_WORKER_URL as string | undefined);
  return fromEnv;
}

async function workerFetch<T>(
  workerUrl: string,
  path: string,
  init: RequestInit,
  user?: User | null,
): Promise<T> {
  const base = normalizeWorkerUrl(workerUrl);
  if (!base) {
    throw new Error('URL do Cloudflare Worker não configurada.');
  }

  const doRequest = async (forceRefreshToken: boolean) => {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...((init.headers as Record<string, string>) || {}),
    };
    if (user) {
      const token = await user.getIdToken(forceRefreshToken);
      headers.Authorization = `Bearer ${token}`;
    }
    return fetch(`${base}${path}`, {
      ...init,
      headers,
      cache: 'no-store',
    });
  };

  let res = await doRequest(false);
  if (res.status === 401 && user) {
    res = await doRequest(true);
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const msg = typeof data.error === 'string' ? data.error : `Erro HTTP ${res.status} no Worker Cloudflare.`;
    const code = typeof data.code === 'string' ? data.code : undefined;
    if (res.status === 401 || res.status === 403) {
      throw new CloudflareAuthError(msg, res.status, code);
    }
    throw new Error(msg);
  }

  return data as T;
}

export async function checkCloudflareHealth(workerUrl: string): Promise<{
  ok: boolean;
  hasDb: boolean;
  service?: string;
  error?: string;
}> {
  try {
    const res = await workerFetch<{ ok?: boolean; hasDb?: boolean; service?: string }>(
      workerUrl,
      '/api/health',
      { method: 'GET' },
      null,
    );
    return {
      ok: Boolean(res.ok),
      hasDb: Boolean(res.hasDb),
      service: res.service,
      error: res.hasDb ? undefined : 'Worker respondeu, mas o banco D1 (binding DB) não está conectado.',
    };
  } catch (err) {
    return {
      ok: false,
      hasDb: false,
      error: err instanceof Error ? err.message : 'Falha ao conectar no Cloudflare Worker.',
    };
  }
}

export interface CloudflareBootstrapData {
  fichas: Ficha[];
  servicos: Servico[];
  clientesObs: Record<string, string>;
  tasks: TasksState;
  settings: Partial<AppConfig> | null;
  staffEmails: string[];
  isOwner: boolean;
}

export async function fetchCloudflareBootstrap(workerUrl: string, user: User): Promise<CloudflareBootstrapData> {
  const res = await workerFetch<{
    ok: boolean;
    user?: { email?: string; isOwner?: boolean };
    fichas?: Record<string, unknown>[];
    servicos?: Servico[];
    clientesObs?: Record<string, string>;
    tasks?: TasksState | null;
    settings?: Partial<AppConfig> | null;
    staffEmails?: string[];
  }>(workerUrl, '/api/bootstrap', { method: 'GET' }, user);

  const localPhotos = loadLocalPhotosMap();
  const fichas = (Array.isArray(res.fichas) ? res.fichas : [])
    .map((raw) => hydrateFichaFromFirestore(raw, localPhotos))
    .sort((a, b) => a.id - b.id);

  const servicos = (Array.isArray(res.servicos) ? res.servicos : [])
    .map((s) => ({
      ...s,
      id: Number(s.id),
      dataInicio: normalizeDateISO(s.dataInicio) || s.dataInicio,
      dataFim: normalizeDateISO(s.dataFim) || s.dataFim,
      dataPagamento: normalizeDateISO(s.dataPagamento) || s.dataPagamento,
      foto: s.foto || localPhotos[`srv:${s.id}`] || '',
    }))
    .sort((a, b) => a.id - b.id);

  const tasks: TasksState = res.tasks
    ? {
        alta: Array.isArray(res.tasks.alta) ? res.tasks.alta : [],
        media: Array.isArray(res.tasks.media) ? res.tasks.media : [],
        baixa: Array.isArray(res.tasks.baixa) ? res.tasks.baixa : [],
      }
    : DEFAULT_TASKS;

  const settings: Partial<AppConfig> | null = res.settings
    ? {
        defaultDiaria: res.settings.defaultDiaria ?? DEFAULT_APP_CONFIG.defaultDiaria,
        defaultPetloveTaxa: res.settings.defaultPetloveTaxa ?? DEFAULT_APP_CONFIG.defaultPetloveTaxa,
        defaultTipoServico: (res.settings.defaultTipoServico === 'petlove' ? 'petlove' : 'particular') as ContractType,
        lockEnabled: Boolean(res.settings.lockEnabled),
        passcodeHash: res.settings.passcodeHash || '',
      }
    : null;

  return {
    fichas,
    servicos,
    clientesObs: res.clientesObs && typeof res.clientesObs === 'object' ? res.clientesObs : {},
    tasks,
    settings,
    staffEmails: Array.isArray(res.staffEmails) ? res.staffEmails : [],
    isOwner: Boolean(res.user?.isOwner),
  };
}

export async function saveFichaToCloudflare(workerUrl: string, user: User, ficha: Ficha): Promise<void> {
  if (ficha.foto && ficha.foto.startsWith('data:image/')) {
    saveLocalPhoto('ficha', ficha.id, ficha.foto);
  }
  await workerFetch(
    workerUrl,
    `/api/fichas/${encodeURIComponent(String(ficha.id))}`,
    {
      method: 'PUT',
      body: JSON.stringify(ficha),
    },
    user,
  );
}

export async function deleteFichaFromCloudflare(workerUrl: string, user: User, fichaId: number): Promise<void> {
  await workerFetch(
    workerUrl,
    `/api/fichas/${encodeURIComponent(String(fichaId))}`,
    { method: 'DELETE' },
    user,
  );
}

export async function saveServicoToCloudflare(workerUrl: string, user: User, srv: Servico): Promise<void> {
  if (srv.foto && srv.foto.startsWith('data:image/')) {
    saveLocalPhoto('srv', srv.id, srv.foto);
  }
  await workerFetch(
    workerUrl,
    `/api/servicos/${encodeURIComponent(String(srv.id))}`,
    {
      method: 'PUT',
      body: JSON.stringify(srv),
    },
    user,
  );
}

export async function deleteServicoFromCloudflare(workerUrl: string, user: User, srvId: number): Promise<void> {
  await workerFetch(
    workerUrl,
    `/api/servicos/${encodeURIComponent(String(srvId))}`,
    { method: 'DELETE' },
    user,
  );
}

export async function saveClientObsToCloudflare(
  workerUrl: string,
  user: User,
  clientKey: string,
  note: string,
): Promise<void> {
  await workerFetch(
    workerUrl,
    '/api/clientes-obs',
    {
      method: 'PUT',
      body: JSON.stringify({ clientKey, note }),
    },
    user,
  );
}

export async function saveTasksToCloudflare(workerUrl: string, user: User, tasks: TasksState): Promise<void> {
  await workerFetch(
    workerUrl,
    '/api/tasks',
    {
      method: 'PUT',
      body: JSON.stringify({ tasks }),
    },
    user,
  );
}

export async function saveAppSettingsToCloudflare(workerUrl: string, user: User, cfg: AppConfig): Promise<void> {
  await workerFetch(
    workerUrl,
    '/api/settings',
    {
      method: 'PUT',
      body: JSON.stringify({
        defaultDiaria: cfg.defaultDiaria,
        defaultPetloveTaxa: cfg.defaultPetloveTaxa ?? 0,
        defaultTipoServico: cfg.defaultTipoServico,
        lockEnabled: cfg.lockEnabled,
        passcodeHash: cfg.passcodeHash,
      }),
    },
    user,
  );
}

export async function saveStaffEmailsToCloudflare(
  workerUrl: string,
  user: User,
  emails: string[],
): Promise<string[]> {
  const res = await workerFetch<{ ok: boolean; staffEmails?: string[] }>(
    workerUrl,
    '/api/staff',
    {
      method: 'PUT',
      body: JSON.stringify({ emails }),
    },
    user,
  );
  return Array.isArray(res.staffEmails) ? res.staffEmails : emails;
}

export async function migrateBackupToCloudflare(
  workerUrl: string,
  user: User,
  payload: {
    fichas: Ficha[];
    servicos: Servico[];
    clientesObs: Record<string, string>;
    tasks?: TasksState;
  },
): Promise<{ count: number }> {
  for (const f of payload.fichas || []) {
    if (f.id && f.foto && f.foto.startsWith('data:image/')) {
      saveLocalPhoto('ficha', f.id, f.foto);
    }
  }
  for (const s of payload.servicos || []) {
    if (s.id && s.foto && s.foto.startsWith('data:image/')) {
      saveLocalPhoto('srv', s.id, s.foto);
    }
  }
  const res = await workerFetch<{ ok: boolean; count?: number }>(
    workerUrl,
    '/api/migrate',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    user,
  );
  return { count: Number(res.count || 0) };
}

export async function submitClientFichaToCloudflare(workerUrl: string, ficha: Ficha): Promise<string> {
  const res = await workerFetch<{ ok: boolean; id?: number | string }>(
    workerUrl,
    '/api/public/ficha',
    {
      method: 'POST',
      body: JSON.stringify(ficha),
    },
    null,
  );
  return String(res.id ?? ficha.id);
}
