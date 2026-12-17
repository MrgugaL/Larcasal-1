import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type CollectionReference,
  type DocumentReference,
  type Unsubscribe,
} from 'firebase/firestore';
import { OperationType, auth, db, firebaseConfig, handleFirestoreError } from '../firebase';
import type { AppConfig, Ficha, PagamentoItem, PetData, Servico, TaskPriority, TasksState } from '../types';
import { getPetsList, normalizeDateISO } from './petHelpers';
import { DEFAULT_APP_CONFIG, DEFAULT_TASKS } from './storageSync';

const LOCAL_PHOTOS_KEY = 'vg_pet_photos_v1';

function clip(val: unknown, max: number): string {
  return String(val ?? '').trim().slice(0, max);
}

function num(val: unknown, min = 0, max = 10000000): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function extractFirestoreTimestamp(val: unknown): Timestamp | null {
  if (val instanceof Timestamp) return val;
  if (val && typeof val === 'object') {
    const obj = val as { seconds?: unknown; nanoseconds?: unknown; toDate?: unknown };
    if (
      typeof obj.seconds === 'number' &&
      Number.isFinite(obj.seconds) &&
      typeof obj.nanoseconds === 'number' &&
      Number.isFinite(obj.nanoseconds) &&
      typeof obj.toDate === 'function'
    ) {
      return new Timestamp(obj.seconds, obj.nanoseconds);
    }
  }
  return null;
}

async function readDocServerFirst(ref: DocumentReference) {
  try {
    return await getDocFromServer(ref);
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
    if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('network')) {
      return getDoc(ref);
    }
    throw err;
  }
}

async function readCollectionServerFirst(colRef: CollectionReference) {
  try {
    return await getDocsFromServer(colRef);
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
    if (msg.includes('offline') || msg.includes('unavailable') || msg.includes('network')) {
      return getDocs(colRef);
    }
    throw err;
  }
}

export function clientKeyToDocId(clientKey: string): string {
  let hash = 2166136261;
  for (let i = 0; i < clientKey.length; i++) {
    hash ^= clientKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  const slug = clientKey
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  return `ck_${slug || 'client'}_${hex}`;
}

export function loadLocalPhotosMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(LOCAL_PHOTOS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function saveLocalPhoto(kind: 'ficha' | 'srv', id: number, photo?: string): void {
  if (!id) return;
  try {
    const map = loadLocalPhotosMap();
    const key = `${kind}:${id}`;
    if (photo && photo.startsWith('data:image/')) {
      map[key] = photo;
    } else if (!photo) {
      delete map[key];
    }
    localStorage.setItem(LOCAL_PHOTOS_KEY, JSON.stringify(map));
  } catch {
    // Ignore localStorage quota error when saving optional device-local photo
  }
}

export function getLocalPhoto(kind: 'ficha' | 'srv', id: number): string {
  const map = loadLocalPhotosMap();
  return map[`${kind}:${id}`] || '';
}

function sanitizeSafeCloudPhoto(foto?: string): string {
  const s = String(foto ?? '').trim();
  if (!s || s.startsWith('data:')) return '';
  if (s.startsWith('https://')) return s.slice(0, 500);
  return '';
}

function buildCompactPetsArray(f: Partial<Ficha>): PetData[] {
  const list = getPetsList(f);
  const petStringLimits: Array<[keyof Omit<PetData, 'petNome'>, number]> = [
    ['petEspecie', 60],
    ['petRaca', 80],
    ['petSexo', 24],
    ['petIdade', 40],
    ['petPeso', 40],
    ['petPorte', 40],
    ['petCastrado', 24],
    ['petPelagem', 80],
    ['necessidades', 120],
    ['ansioso', 60],
    ['ansiosoObs', 600],
    ['ficouLonge', 60],
    ['ficouLongeObs', 600],
    ['petObs', 1500],
    ['passeia', 60],
    ['passeioQtdDia', 60],
    ['passeioDuracao', 60],
    ['horaPasseio', 24],
    ['passeioColeira', 60],
    ['racaoTipo', 160],
    ['racaoQtd', 60],
    ['racaoRef', 40],
    ['hora1', 24],
    ['hora2', 24],
    ['hora3', 24],
    ['horasAlim', 160],
    ['petisco', 60],
    ['alimentoProib', 400],
    ['alimentoObs', 1000],
    ['petAlergia', 800],
    ['petMed', 800],
    ['vetNome', 120],
    ['vetTel', 40],
    ['petVacinas', 80],
    ['petParasita', 80],
  ];

  return list.slice(0, 10).map((p) => {
    const compact: PetData = {
      petNome: clip(p.petNome || 'Pet', 120) || 'Pet',
    };
    for (const [key, maxLen] of petStringLimits) {
      const val = clip(p[key], maxLen);
      if (val) compact[key] = val;
    }
    return compact;
  });
}

function sanitizePaymentsArray(raw: unknown): PagamentoItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 20)
    .filter((item) => item && typeof item === 'object')
    .map((item, idx) => {
      const p = item as Record<string, unknown>;
      const pagador = clip(p.pagador, 120);
      const obs = clip(p.obs, 200);
      return {
        id: clip(p.id || `pg-${idx + 1}`, 64) || `pg-${idx + 1}`,
        valor: num(p.valor, 0, 10000000),
        forma: clip(p.forma || 'Pix', 60) || 'Pix',
        data: normalizeDateISO(clip(p.data, 24)) || clip(p.data, 24),
        ...(pagador ? { pagador } : {}),
        ...(obs ? { obs } : {}),
      };
    });
}

export function hydrateFichaFromFirestore(raw: Record<string, unknown>, localPhotos: Record<string, string>): Ficha {
  const f = { ...raw } as unknown as Ficha & { source?: string };
  const pets = Array.isArray(f.pets) ? f.pets : [];
  const p1 = pets[0];
  const ent = normalizeDateISO(f.dataEntrada) || f.dataEntrada || '';
  const sai = normalizeDateISO(f.dataSaida || ent) || ent;
  const localPhoto = localPhotos[`ficha:${f.id}`] || '';
  const pagamentos = sanitizePaymentsArray(f.pagamentos);

  const resolvedPets = pets.length > 0 ? pets : f.petNome ? [{ petNome: String(f.petNome) }] : [];

  return {
    ...f,
    ...(p1 ? p1 : {}),
    id: Number(f.id),
    dataEntrada: ent,
    dataSaida: sai,
    status: f.status || 'active',
    foto: f.foto || localPhoto,
    extraDiaria: Number(f.extraDiaria) || 0,
    agendarLembrete: Boolean(f.agendarLembrete),
    autoCheckin: Boolean(f.autoCheckin),
    itensTrouxe: Array.isArray(f.itensTrouxe) ? f.itensTrouxe : [],
    pagamentos,
    pets: resolvedPets,
    petsAdicionaisData:
      Array.isArray(f.petsAdicionaisData) && f.petsAdicionaisData.length > 0
        ? f.petsAdicionaisData
        : pets.slice(1).map((p) => ({
            nome: p.petNome || '',
            especie: p.petEspecie || '',
            raca: p.petRaca || '',
            sexo: p.petSexo || '',
            idade: p.petIdade || '',
            peso: p.petPeso || '',
            porte: p.petPorte || '',
            castrado: p.petCastrado || '',
          })),
  };
}

export function buildFirestoreFichaPayload(
  ficha: Ficha,
  opts: {
    mode: 'portal-create' | 'portal-update' | 'client-create';
    uid?: string;
  },
): Record<string, unknown> {
  const ent = normalizeDateISO(ficha.dataEntrada) || clip(ficha.dataEntrada, 24);
  const sai = normalizeDateISO(ficha.dataSaida || ent) || ent;
  const compactPets = buildCompactPetsArray(ficha);
  const primaryName = clip(ficha.petNome || compactPets[0]?.petNome || 'Pet', 120) || 'Pet';

  const rawCat = String(
    ficha.categoriaServico ||
      (ficha as { servicoTipo?: string }).servicoTipo ||
      (ficha.tipoServico === 'creche' || ficha.tipoServico === 'petsitter' ? ficha.tipoServico : '') ||
      'hospedagem',
  )
    .toLowerCase()
    .trim();
  const resolvedCategoria = rawCat.includes('creche')
    ? 'creche'
    : rawCat.includes('petsitter') || rawCat.includes('pet sitter')
      ? 'petsitter'
      : 'hospedagem';

  const rawStatus = String(ficha.status ?? 'active').toLowerCase().trim();
  const resolvedStatus =
    opts.mode === 'client-create'
      ? 'active'
      : rawStatus === 'hospedado'
        ? 'hospedado'
        : rawStatus === 'completed' || rawStatus === 'finalizada' || rawStatus === 'finalizado' || rawStatus === 'concluida' || rawStatus === 'concluido'
          ? 'completed'
          : rawStatus === 'cancelled' || rawStatus === 'canceled' || rawStatus === 'cancelada' || rawStatus === 'cancelado'
            ? 'cancelled'
            : 'active';

  const pagamentos = opts.mode === 'client-create' ? [] : sanitizePaymentsArray(ficha.pagamentos);
  const itensTrouxe = Array.isArray(ficha.itensTrouxe)
    ? ficha.itensTrouxe.slice(0, 40).map((it) => clip(it, 160)).filter(Boolean)
    : [];
  const petsAdicionais = Array.isArray(ficha.petsAdicionaisData)
    ? ficha.petsAdicionaisData
        .slice(0, 10)
        .filter((ap) => Boolean(ap && typeof ap === 'object' && clip(ap.nome, 120).length > 0))
        .map((ap) => {
          const entry: Record<string, string> = { nome: clip(ap.nome, 120) };
          const extras: Array<[string, unknown, number]> = [
            ['especie', ap.especie, 60],
            ['raca', ap.raca, 80],
            ['sexo', ap.sexo, 24],
            ['idade', ap.idade, 40],
            ['peso', ap.peso, 40],
            ['porte', ap.porte, 40],
            ['castrado', ap.castrado, 24],
          ];
          for (const [k, raw, maxLen] of extras) {
            const v = clip(raw, maxLen);
            if (v) entry[k] = v;
          }
          return entry;
        })
    : [];

  const optionalStrings: Array<[string, unknown, number]> = [
    ['ownerEmail', ficha.ownerEmail, 160],
    ['ownerEnd', ficha.ownerEnd, 300],
    ['emergNome', ficha.emergNome, 160],
    ['emergRel', ficha.emergRel, 80],
    ['emergTel', ficha.emergTel, 40],
    ['emergTel2', ficha.emergTel2, 40],
    ['horaEntrada', ficha.horaEntrada, 24],
    ['horaSaida', ficha.horaSaida, 24],
    ['petCama', ficha.petCama, 120],
    ['obsHosp', ficha.obsHosp, 3000],
    ['dataCancelamento', ficha.dataCancelamento, 32],
    ['dataCheckout', ficha.dataCheckout, 32],
    ...(opts.mode === 'client-create'
      ? ([] as Array<[string, unknown, number]>)
      : ([
          ['dataPagamento', normalizeDateISO(ficha.dataPagamento) || clip(ficha.dataPagamento, 24), 24],
          ['formaPagamento', ficha.formaPagamento, 60],
        ] as Array<[string, unknown, number]>)),
  ];

  const extraDiariaVal = opts.mode === 'client-create' ? 0 : num(ficha.extraDiaria, 0, 100000);
  const safeFoto = sanitizeSafeCloudPhoto(ficha.foto);
  const hasDetailedPets =
    opts.mode === 'client-create'
      ? compactPets.length > 0
      : compactPets.length > 1 || (compactPets.length === 1 && Object.keys(compactPets[0]).length > 1);

  const base: Record<string, unknown> = {
    id: Math.max(1, Math.abs(Math.floor(Number(ficha.id) || Date.now()))),
    num: clip(ficha.num || '001', 24) || '001',
    dataCriacao: clip(ficha.dataCriacao || new Date().toLocaleDateString('pt-BR'), 32),
    mesAno: clip(ficha.mesAno, 16),
    source: opts.mode === 'client-create' ? 'client_form' : ficha.source === 'client_form' ? 'client_form' : 'portal',
    _importada: opts.mode === 'client-create' ? true : Boolean(ficha._importada),
    categoriaServico: resolvedCategoria,
    tipoServico: clip(ficha.tipoServico || 'particular', 32) || 'particular',
    comissaoPetlove: opts.mode === 'client-create' ? 0 : num(ficha.comissaoPetlove, 0, 100),
    petNome: primaryName,
    ownerNome: opts.mode === 'client-create' ? clip(ficha.ownerNome || 'Tutor', 160) : clip(ficha.ownerNome, 160),
    ownerTel: opts.mode === 'client-create' ? clip(ficha.ownerTel || '000000', 40) : clip(ficha.ownerTel, 40),
    dataEntrada: ent,
    dataSaida: sai,
    numDias: num(ficha.numDias, 0, 3660),
    valorDiaria: opts.mode === 'client-create' ? 0 : num(ficha.valorDiaria, 0, 100000),
    total: opts.mode === 'client-create' ? 0 : num(ficha.total, 0, 10000000),
    pagamentoRealizado: opts.mode === 'client-create' ? false : Boolean(ficha.pagamentoRealizado),
    pagamentoAdiantado: opts.mode === 'client-create' ? false : Boolean(ficha.pagamentoAdiantado),
    valorPago: opts.mode === 'client-create' ? 0 : num(ficha.valorPago, 0, 10000000),
    status: resolvedStatus,
    updatedAt: serverTimestamp(),
  };

  for (const [key, rawVal, maxLen] of optionalStrings) {
    const val = clip(rawVal, maxLen);
    if (val) base[key] = val;
  }
  if (extraDiariaVal > 0) base.extraDiaria = extraDiariaVal;
  if (safeFoto) base.foto = safeFoto;
  if (itensTrouxe.length > 0) base.itensTrouxe = itensTrouxe;
  if (ficha.agendarLembrete) base.agendarLembrete = true;
  if (ficha.autoCheckin) base.autoCheckin = true;
  if (pagamentos.length > 0) base.pagamentos = pagamentos;
  if (hasDetailedPets) base.pets = compactPets;
  if (petsAdicionais.length > 0) base.petsAdicionaisData = petsAdicionais;

  if (ficha._isService) base._isService = true;
  const parsedServiceId = Number(ficha._serviceId);
  if (ficha._serviceId !== undefined && Number.isFinite(parsedServiceId) && Math.abs(Math.floor(parsedServiceId)) >= 1) {
    base._serviceId = Math.abs(Math.floor(parsedServiceId));
  }

  if (opts.mode === 'portal-create' || opts.mode === 'client-create') {
    base.createdAt = serverTimestamp();
  }
  if (opts.mode !== 'client-create' && opts.uid) {
    if (opts.mode === 'portal-create') base.createdByUid = opts.uid;
    base.updatedByUid = opts.uid;
  }

  return base;
}

export function buildFirestoreServicoPayload(
  srv: Servico,
  mode: 'create' | 'update',
  uid?: string,
): Record<string, unknown> {
  const pagamentos = sanitizePaymentsArray(srv.pagamentos);
  const safeFoto = sanitizeSafeCloudPhoto(srv.foto);
  const payload: Record<string, unknown> = {
    id: Math.max(1, Math.abs(Math.floor(Number(srv.id) || Date.now()))),
    tipo: srv.tipo === 'hospedagem' || srv.tipo === 'petsitter' ? srv.tipo : 'creche',
    petNome: clip(srv.petNome || 'Pet', 120) || 'Pet',
    dataInicio: normalizeDateISO(srv.dataInicio) || clip(srv.dataInicio, 24),
    valor: num(srv.valor, 0, 1000000),
    pagamentoRealizado: Boolean(srv.pagamentoRealizado),
    pagamentoAdiantado: Boolean(srv.pagamentoAdiantado),
    valorPago: num(srv.valorPago, 0, 1000000),
    updatedAt: serverTimestamp(),
  };

  const optionalStrings: Array<[string, string]> = [
    ['dataFim', normalizeDateISO(srv.dataFim || srv.dataInicio) || clip(srv.dataFim || srv.dataInicio, 24)],
    ['horaInicio', clip(srv.horaInicio, 24)],
    ['horaFim', clip(srv.horaFim, 24)],
    ['endereco', clip(srv.endereco, 300)],
    ['contato', clip(srv.contato, 80)],
    ['obs', clip(srv.obs, 2000)],
    ['dataPagamento', normalizeDateISO(srv.dataPagamento) || clip(srv.dataPagamento, 24)],
    ['formaPagamento', clip(srv.formaPagamento, 60)],
  ];
  for (const [k, v] of optionalStrings) {
    if (v) payload[k] = v;
  }
  if (safeFoto) payload.foto = safeFoto;
  if (srv.agendarLembrete) payload.agendarLembrete = true;
  if (pagamentos.length > 0) payload.pagamentos = pagamentos;
  if (mode === 'create') payload.createdAt = serverTimestamp();
  if (uid) payload.updatedByUid = uid;
  return payload;
}

export async function submitClientFichaToFirestore(ficha: Ficha): Promise<string> {
  const docId = String(Math.max(1, Math.floor(Number(ficha.id) || Date.now())));
  const path = `fichas/${docId}`;
  const payload = buildFirestoreFichaPayload(ficha, { mode: 'client-create' });
  try {
    await setDoc(doc(db, 'fichas', docId), payload);
    return docId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

function buildFichaUpdateFields(
  existingData: Record<string, unknown>,
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const updateFields: Record<string, unknown> = { ...payload };
  delete updateFields.createdAt;
  delete updateFields.createdByUid;

  if (
    'createdByUid' in existingData &&
    (typeof existingData.createdByUid !== 'string' || existingData.createdByUid.length > 128)
  ) {
    updateFields.createdByUid = deleteField();
  }
  for (const existingKey of Object.keys(existingData)) {
    if (!FICHA_ALLOWED_KEYS.has(existingKey)) {
      updateFields[existingKey] = deleteField();
      continue;
    }
    if (existingKey !== 'createdAt' && existingKey !== 'createdByUid' && !(existingKey in payload)) {
      updateFields[existingKey] = deleteField();
    }
  }
  return updateFields;
}

function buildServicoUpdateFields(
  existingData: Record<string, unknown>,
  payload: Record<string, unknown>,
): Record<string, unknown> {
  const updateFields: Record<string, unknown> = { ...payload };
  delete updateFields.createdAt;
  for (const existingKey of Object.keys(existingData)) {
    if (!SERVICO_ALLOWED_KEYS.has(existingKey)) {
      updateFields[existingKey] = deleteField();
      continue;
    }
    if (existingKey !== 'createdAt' && !(existingKey in payload)) {
      updateFields[existingKey] = deleteField();
    }
  }
  return updateFields;
}

function isPermissionDeniedError(err: unknown): boolean {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  const msg = err instanceof Error ? err.message : String(err);
  return code.toLowerCase().includes('permission') || msg.toLowerCase().includes('permission');
}

export async function saveFichaToFirestore(ficha: Ficha, existsInCloud: boolean, uid?: string): Promise<void> {
  const effectiveUid = uid || auth.currentUser?.uid || undefined;
  const docId = String(Math.abs(Math.floor(Number(ficha.id) || Date.now())));
  const path = `fichas/${docId}`;
  if (ficha.foto && ficha.foto.startsWith('data:image/')) {
    saveLocalPhoto('ficha', ficha.id, ficha.foto);
  }
  const ref = doc(db, 'fichas', docId);
  let opType: OperationType = existsInCloud ? OperationType.UPDATE : OperationType.CREATE;
  let debugMeta: Record<string, unknown> = { docId, existsInCloud };
  try {
    const snap = await readDocServerFirst(ref);
    if (snap.exists()) {
      opType = OperationType.UPDATE;
      const existingData = snap.data() as Record<string, unknown>;
      const payload = buildFirestoreFichaPayload(ficha, { mode: 'portal-update', uid: effectiveUid });
      if (typeof existingData.id === 'number' && Number.isFinite(existingData.id) && existingData.id >= 1) {
        payload.id = existingData.id;
      }
      const existingCreatedAt = extractFirestoreTimestamp(existingData.createdAt);
      payload.createdAt = existingCreatedAt ?? serverTimestamp();
      if (typeof existingData.createdByUid === 'string' && existingData.createdByUid.length <= 128) {
        payload.createdByUid = existingData.createdByUid;
      }
      const localSchemaErrors = validateFichaPayloadForRules(payload);
      if (localSchemaErrors.length > 0) {
        throw new Error(`Validação prévia da ficha falhou: ${localSchemaErrors.join('; ')}`);
      }
      const serverIssues = inspectServerDocumentForLegacyIssues('fichas', existingData);
      const extraLegacyKeys = Object.keys(existingData).filter((k) => !FICHA_ALLOWED_KEYS.has(k));
      const canUseTargetedUpdate = Boolean(existingCreatedAt);
      debugMeta = {
        docId,
        existedOnServer: true,
        writeMethod: canUseTargetedUpdate ? 'updateDoc' : 'setDoc',
        serverIssues,
        extraLegacyKeys,
        existingId: existingData.id,
        incomingId: payload.id,
        hasExistingCreatedAt: Boolean(existingCreatedAt),
        existingCreatedAtRawType: typeof existingData.createdAt,
        hasExistingCreatedByUid: typeof existingData.createdByUid === 'string',
        payloadKeysCount: Object.keys(payload).length,
      };
      if (canUseTargetedUpdate) {
        const updateFields = buildFichaUpdateFields(existingData, payload);
        try {
          await updateDoc(ref, updateFields);
        } catch (updateErr) {
          if (isPermissionDeniedError(updateErr)) {
            debugMeta.fallbackAttempt = 'setDoc-preserving-createdAt';
            await setDoc(ref, payload);
          } else {
            throw updateErr;
          }
        }
      } else {
        await setDoc(ref, payload);
      }
    } else {
      opType = OperationType.CREATE;
      const payload = buildFirestoreFichaPayload(ficha, { mode: 'portal-create', uid: effectiveUid });
      const localSchemaErrors = validateFichaPayloadForRules(payload);
      if (localSchemaErrors.length > 0) {
        throw new Error(`Validação prévia da ficha falhou: ${localSchemaErrors.join('; ')}`);
      }
      debugMeta = { docId, existedOnServer: false, writeMethod: 'setDoc', incomingId: payload.id };
      await setDoc(ref, payload);
    }
  } catch (err) {
    console.warn('[saveFichaToFirestore] diagnostic:', debugMeta);
    handleFirestoreError(err, opType, path);
  }
}

export async function deleteFichaFromFirestore(fichaId: number): Promise<void> {
  const docId = String(fichaId);
  try {
    await deleteDoc(doc(db, 'fichas', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `fichas/${docId}`);
  }
}

export async function saveServicoToFirestore(srv: Servico, existsInCloud: boolean, uid?: string): Promise<void> {
  const effectiveUid = uid || auth.currentUser?.uid || undefined;
  const docId = String(Math.abs(Math.floor(Number(srv.id) || Date.now())));
  if (srv.foto && srv.foto.startsWith('data:image/')) {
    saveLocalPhoto('srv', srv.id, srv.foto);
  }
  const ref = doc(db, 'servicos', docId);
  let opType: OperationType = existsInCloud ? OperationType.UPDATE : OperationType.CREATE;
  try {
    const snap = await readDocServerFirst(ref);
    if (snap.exists()) {
      opType = OperationType.UPDATE;
      const existingData = snap.data() as Record<string, unknown>;
      const payload = buildFirestoreServicoPayload(srv, 'update', effectiveUid);
      if (typeof existingData.id === 'number' && Number.isFinite(existingData.id) && existingData.id >= 1) {
        payload.id = existingData.id;
      }
      const existingCreatedAt = extractFirestoreTimestamp(existingData.createdAt);
      payload.createdAt = existingCreatedAt ?? serverTimestamp();
      const localErrors = validateServicoPayloadForRules(payload);
      if (localErrors.length > 0) {
        throw new Error(`Validação prévia do serviço falhou: ${localErrors.join('; ')}`);
      }
      if (existingCreatedAt) {
        const updateFields = buildServicoUpdateFields(existingData, payload);
        try {
          await updateDoc(ref, updateFields);
        } catch (updateErr) {
          if (isPermissionDeniedError(updateErr)) {
            await setDoc(ref, payload);
          } else {
            throw updateErr;
          }
        }
      } else {
        await setDoc(ref, payload);
      }
    } else {
      opType = OperationType.CREATE;
      const payload = buildFirestoreServicoPayload(srv, 'create', effectiveUid);
      const localErrors = validateServicoPayloadForRules(payload);
      if (localErrors.length > 0) {
        throw new Error(`Validação prévia do serviço falhou: ${localErrors.join('; ')}`);
      }
      await setDoc(ref, payload);
    }
  } catch (err) {
    handleFirestoreError(err, opType, `servicos/${docId}`);
  }
}

export async function deleteServicoFromFirestore(servicoId: number): Promise<void> {
  const docId = String(servicoId);
  try {
    await deleteDoc(doc(db, 'servicos', docId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `servicos/${docId}`);
  }
}

export async function saveClientObsToFirestore(
  clientKey: string,
  note: string,
  existsInCloud: boolean,
  uid?: string,
): Promise<void> {
  const docId = clientKeyToDocId(clientKey);
  const ref = doc(db, 'clientesObs', docId);
  let opType: OperationType = existsInCloud ? OperationType.UPDATE : OperationType.CREATE;
  try {
    const snap = await readDocServerFirst(ref);
    if (snap.exists()) {
      opType = OperationType.UPDATE;
      const existingData = snap.data() as Record<string, unknown>;
      const existingCreatedAt = extractFirestoreTimestamp(existingData.createdAt);
      await setDoc(ref, {
        clientKey: clip(clientKey, 300),
        note: clip(note, 3000),
        ...(uid ? { updatedByUid: uid } : {}),
        createdAt: existingCreatedAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      opType = OperationType.CREATE;
      await setDoc(ref, {
        clientKey: clip(clientKey, 300),
        note: clip(note, 3000),
        ...(uid ? { updatedByUid: uid } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, opType, `clientesObs/${docId}`);
  }
}

export async function syncTasksToFirestore(
  prevTasks: TasksState,
  nextTasks: TasksState,
  existingIds: Set<number>,
  uid?: string,
): Promise<void> {
  const flatten = (state: TasksState) => {
    const map = new Map<number, { priority: TaskPriority; texto: string; feito: boolean }>();
    (['alta', 'media', 'baixa'] as const).forEach((p) => {
      for (const t of state[p] || []) {
        map.set(t.id, { priority: p, texto: t.texto, feito: t.feito });
      }
    });
    return map;
  };

  const prevMap = flatten(prevTasks);
  const nextMap = flatten(nextTasks);
  const batch = writeBatch(db);
  let ops = 0;

  for (const [id] of prevMap) {
    if (!nextMap.has(id)) {
      batch.delete(doc(db, 'tasks', String(id)));
      ops++;
    }
  }

  for (const [id, item] of nextMap) {
    const old = prevMap.get(id);
    if (!old || old.priority !== item.priority || old.texto !== item.texto || old.feito !== item.feito) {
      const ref = doc(db, 'tasks', String(id));
      let existingCreatedAt: Timestamp | null = null;
      let existingNumericId = id;
      if (existingIds.has(id)) {
        try {
          const snap = await readDocServerFirst(ref);
          if (snap.exists()) {
            const d = snap.data() as Record<string, unknown>;
            existingCreatedAt = extractFirestoreTimestamp(d.createdAt);
            if (typeof d.id === 'number' && Number.isFinite(d.id) && d.id >= 1) {
              existingNumericId = d.id;
            }
          }
        } catch {
          // Proceed with serverTimestamp fallback
        }
      }
      batch.set(ref, {
        id: existingNumericId,
        priority: item.priority,
        texto: clip(item.texto, 300) || 'Tarefa',
        feito: Boolean(item.feito),
        ...(uid ? { updatedByUid: uid } : {}),
        createdAt: existingCreatedAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      ops++;
    }
  }

  if (ops === 0) return;
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'tasks');
  }
}

export async function saveAppSettingsToFirestore(
  cfg: AppConfig,
  existsInCloud: boolean,
  uid?: string,
): Promise<void> {
  const ref = doc(db, 'settings', 'app');
  let opType: OperationType = existsInCloud ? OperationType.UPDATE : OperationType.CREATE;
  try {
    const snap = await readDocServerFirst(ref);
    opType = snap.exists() ? OperationType.UPDATE : OperationType.CREATE;
    const existingData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    const existingCreatedAt = extractFirestoreTimestamp(existingData?.createdAt);
    await setDoc(ref, {
      defaultDiaria: num(cfg.defaultDiaria, 0, 100000),
      defaultPetloveTaxa: num(cfg.defaultPetloveTaxa, 0, 100),
      defaultTipoServico: cfg.defaultTipoServico === 'petlove' ? 'petlove' : 'particular',
      lockEnabled: Boolean(cfg.lockEnabled),
      passcodeHash: clip(cfg.passcodeHash, 128),
      ...(uid ? { updatedByUid: uid } : {}),
      createdAt: existingCreatedAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, opType, 'settings/app');
  }
}

export async function saveStaffEmailsToFirestore(
  emails: string[],
  existsInCloud: boolean,
  uid?: string,
): Promise<void> {
  const normalized = Array.from(
    new Set(
      emails
        .map((e) => clip(e, 160).toLowerCase())
        .filter((e) => e.includes('@')),
    ),
  ).slice(0, 10);

  const ref = doc(db, 'settings', 'staff');
  let opType: OperationType = existsInCloud ? OperationType.UPDATE : OperationType.CREATE;
  try {
    const snap = await readDocServerFirst(ref);
    opType = snap.exists() ? OperationType.UPDATE : OperationType.CREATE;
    const existingData = snap.exists() ? (snap.data() as Record<string, unknown>) : null;
    const existingCreatedAt = extractFirestoreTimestamp(existingData?.createdAt);
    await setDoc(ref, {
      emails: normalized,
      ...(uid ? { updatedByUid: uid } : {}),
      createdAt: existingCreatedAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, opType, 'settings/staff');
  }
}

export function normalizeLegacyBackupIds(params: {
  fichas: Ficha[];
  servicos: Servico[];
}): { fichas: Ficha[]; servicos: Servico[] } {
  const servicos = (params.servicos || [])
    .filter((s) => s && Number(s.id) !== 0)
    .map((s) => ({
      ...s,
      id: Math.abs(Math.floor(Number(s.id))),
    }));

  const fichas = (params.fichas || [])
    .filter((f) => f && Number(f.id) !== 0)
    .map((f) => ({
      ...f,
      id: Math.abs(Math.floor(Number(f.id))),
      ...(f._serviceId !== undefined && Number(f._serviceId) !== 0
        ? { _serviceId: Math.abs(Math.floor(Number(f._serviceId))) }
        : {}),
    }));

  return { fichas, servicos };
}

export function parseJsonBackupInput(rawInput: unknown): {
  fichas: Ficha[];
  servicos: Servico[];
  clientesObs: Record<string, string>;
  tasks?: TasksState;
} {
  let parsed: unknown = rawInput;
  if (typeof rawInput === 'string') {
    const trimmed = rawInput.trim();
    if (!trimmed) throw new Error('Cole o conteúdo JSON antes de importar.');
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      try {
        parsed = JSON.parse(`${trimmed}\n}`);
      } catch {
        parsed = JSON.parse(`${trimmed}\n}}`);
      }
    }
  }

  if (Array.isArray(parsed)) {
    return { fichas: parsed as Ficha[], servicos: [], clientesObs: {} };
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Formato JSON inválido.');
  }

  let root = parsed as Record<string, unknown>;
  if (root.record && typeof root.record === 'object') {
    root = root.record as Record<string, unknown>;
  }
  if (root.data && typeof root.data === 'object' && !Array.isArray(root.data)) {
    root = root.data as Record<string, unknown>;
  }

  const fichas = Array.isArray(root.fichas) ? (root.fichas as Ficha[]) : [];
  const servicos = Array.isArray(root.servicos) ? (root.servicos as Servico[]) : [];
  const clientesObs =
    root.clientesObs && typeof root.clientesObs === 'object' && !Array.isArray(root.clientesObs)
      ? (root.clientesObs as Record<string, string>)
      : {};
  const tasks =
    root.tasks && typeof root.tasks === 'object'
      ? {
          alta: Array.isArray((root.tasks as Partial<TasksState>).alta)
            ? ((root.tasks as Partial<TasksState>).alta ?? [])
            : [],
          media: Array.isArray((root.tasks as Partial<TasksState>).media)
            ? ((root.tasks as Partial<TasksState>).media ?? [])
            : [],
          baixa: Array.isArray((root.tasks as Partial<TasksState>).baixa)
            ? ((root.tasks as Partial<TasksState>).baixa ?? [])
            : [],
        }
      : undefined;

  if (fichas.length === 0 && servicos.length === 0 && Object.keys(clientesObs).length === 0) {
    throw new Error('Nenhuma ficha ou serviço encontrado nesse JSON.');
  }

  return { fichas, servicos, clientesObs, tasks };
}

export async function fetchJsonBinOrWorkerPayload(params: {
  urlOrBinId: string;
  apiKey?: string;
  keyType?: 'master' | 'access';
}): Promise<ReturnType<typeof parseJsonBackupInput>> {
  const input = params.urlOrBinId.trim();
  const key = (params.apiKey || '').trim();
  const keyType = params.keyType === 'access' ? 'access' : 'master';

  if (!input) {
    throw new Error('Informe o link do JSONBin, o Bin ID ou a URL do Worker.');
  }

  const jsonBinMatch =
    input.match(/api\.jsonbin\.io\/v\d+\/b\/([a-zA-Z0-9_-]{10,64})/i) ||
    (/^([a-zA-Z0-9_-]{10,64})$/.test(input) ? [input, input] : null);

  if (jsonBinMatch) {
    const binId = jsonBinMatch[1];

    // 1. Try local Express proxy first if an API key was entered (useful in dev/Node mode)
    if (key) {
      try {
        const proxyRes = await fetch(`/api/jsonbin/${encodeURIComponent(binId)}`, {
          method: 'GET',
          headers: { 'X-Master-Key': key, 'X-Key-Type': keyType },
        });
        const ct = proxyRes.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          const body = (await proxyRes.json()) as { record?: unknown; error?: string };
          if (proxyRes.ok && body.record !== undefined) {
            return parseJsonBackupInput(body.record);
          }
          if (!proxyRes.ok && proxyRes.status !== 404) {
            throw new Error(body.error || `Erro HTTP ${proxyRes.status} ao consultar JSONBin.`);
          }
        }
      } catch (err) {
        if (err instanceof Error && /401|403|404|autorizada|Cofre|Formato/i.test(err.message)) {
          throw err;
        }
      }
    }

    // 2. Direct fetch to JSONBin (works for public bins OR CORS-enabled bins with key)
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (key) {
      headers[keyType === 'access' ? 'X-Access-Key' : 'X-Master-Key'] = key;
    }

    const directRes = await fetch(`https://api.jsonbin.io/v3/b/${encodeURIComponent(binId)}/latest`, {
      method: 'GET',
      headers,
    });
    if (!directRes.ok) {
      if (directRes.status === 401 || directRes.status === 403) {
        throw new Error(
          'Este cofre JSONBin exige chave de acesso (401/403). Informe sua X-Master-Key ou X-Access-Key, ou cole o JSON diretamente na caixa abaixo.',
        );
      }
      throw new Error(`Erro HTTP ${directRes.status} ao acessar o JSONBin.`);
    }
    const json = await directRes.json();
    return parseJsonBackupInput(json);
  }

  // 3. Custom Cloudflare Worker / JSON endpoint
  let targetUrl = input;
  if (!/^https?:\/\//i.test(targetUrl)) {
    targetUrl = `https://${targetUrl}`;
  }
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (key) {
    headers[keyType === 'access' ? 'X-Access-Key' : 'X-Master-Key'] = key;
  }

  const res = await fetch(targetUrl, { method: 'GET', headers });
  if (!res.ok) {
    throw new Error(`Erro HTTP ${res.status} ao consultar a URL informada.`);
  }
  const text = await res.text();
  return parseJsonBackupInput(text);
}

export async function migrateBackupToFirestore(params: {
  fichas: Ficha[];
  servicos: Servico[];
  clientesObs: Record<string, string>;
  tasks: TasksState;
  existingFichaIds: Set<number>;
  existingServicoIds: Set<number>;
  existingObsKeys: Set<string>;
  existingTaskIds: Set<number>;
  uid?: string;
}): Promise<{ count: number }> {
  const normalized = normalizeLegacyBackupIds({ fichas: params.fichas, servicos: params.servicos });

  // Always inspect actual Firestore documents first so docs beyond limit(500) or missing createdAt never break batch writes
  const serverMeta = new Map<
    string,
    { exists: boolean; id?: number; createdAt?: Timestamp; createdByUid?: string }
  >();
  try {
    const [fSnap, sSnap, oSnap, tSnap] = await Promise.all([
      readCollectionServerFirst(collection(db, 'fichas')),
      readCollectionServerFirst(collection(db, 'servicos')),
      readCollectionServerFirst(collection(db, 'clientesObs')),
      readCollectionServerFirst(collection(db, 'tasks')),
    ]);
    for (const [colName, snap] of [
      ['fichas', fSnap],
      ['servicos', sSnap],
      ['clientesObs', oSnap],
      ['tasks', tSnap],
    ] as const) {
      for (const d of snap.docs) {
        const data = d.data() as Record<string, unknown>;
        serverMeta.set(`${colName}/${d.id}`, {
          exists: true,
          id: typeof data.id === 'number' && Number.isFinite(data.id) && data.id >= 1 ? data.id : undefined,
          createdAt: extractFirestoreTimestamp(data.createdAt) ?? undefined,
          createdByUid: typeof data.createdByUid === 'string' && data.createdByUid.length <= 128 ? data.createdByUid : undefined,
        });
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'migration');
  }

  const opMap = new Map<string, { path: string; ref: ReturnType<typeof doc>; data: Record<string, unknown> }>();

  for (const f of normalized.fichas) {
    if (!f.id || f.id <= 0) continue;
    if (f.foto && f.foto.startsWith('data:image/')) {
      saveLocalPhoto('ficha', f.id, f.foto);
    }
    const path = `fichas/${f.id}`;
    const meta = serverMeta.get(path);
    const payload = buildFirestoreFichaPayload(f, { mode: 'portal-create', uid: params.uid });
    if (meta?.exists && meta.id) {
      payload.id = meta.id;
    }
    if (meta?.exists && meta.createdAt) {
      payload.createdAt = meta.createdAt;
    }
    if (meta?.exists) {
      if (meta.createdByUid) {
        payload.createdByUid = meta.createdByUid;
      } else {
        delete payload.createdByUid;
      }
    }
    opMap.set(path, {
      path,
      ref: doc(db, 'fichas', String(f.id)),
      data: payload,
    });
  }

  for (const s of normalized.servicos) {
    if (!s.id || s.id <= 0) continue;
    if (s.foto && s.foto.startsWith('data:image/')) {
      saveLocalPhoto('srv', s.id, s.foto);
    }
    const path = `servicos/${s.id}`;
    const meta = serverMeta.get(path);
    const payload = buildFirestoreServicoPayload(s, 'create', params.uid);
    if (meta?.exists && meta.id) {
      payload.id = meta.id;
    }
    if (meta?.exists && meta.createdAt) {
      payload.createdAt = meta.createdAt;
    }
    opMap.set(path, {
      path,
      ref: doc(db, 'servicos', String(s.id)),
      data: payload,
    });
  }

  for (const [k, note] of Object.entries(params.clientesObs || {})) {
    if (!k.trim()) continue;
    const docId = clientKeyToDocId(k);
    const path = `clientesObs/${docId}`;
    const meta = serverMeta.get(path);
    opMap.set(path, {
      path,
      ref: doc(db, 'clientesObs', docId),
      data: {
        clientKey: clip(k, 300),
        note: clip(note, 3000),
        ...(params.uid ? { updatedByUid: params.uid } : {}),
        createdAt: meta?.exists && meta.createdAt ? meta.createdAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  (['alta', 'media', 'baixa'] as const).forEach((priority) => {
    for (const t of params.tasks?.[priority] || []) {
      const cleanTaskId = Math.abs(Math.floor(Number(t.id) || 0));
      if (!cleanTaskId || !t.texto?.trim()) continue;
      const path = `tasks/${cleanTaskId}`;
      const meta = serverMeta.get(path);
      opMap.set(path, {
        path,
        ref: doc(db, 'tasks', String(cleanTaskId)),
        data: {
          id: cleanTaskId,
          priority,
          texto: clip(t.texto, 300),
          feito: Boolean(t.feito),
          ...(params.uid ? { updatedByUid: params.uid } : {}),
          createdAt: meta?.exists && meta.createdAt ? meta.createdAt : serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
      });
    }
  });

  const ops = Array.from(opMap.values());
  const CHUNK_SIZE = 100;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const slice = ops.slice(i, i + CHUNK_SIZE);
    try {
      const batch = writeBatch(db);
      for (const op of slice) {
        batch.set(op.ref, op.data);
      }
      await batch.commit();
    } catch {
      // Pinpoint individual document if a chunk fails so user knows exact doc & reason
      for (const op of slice) {
        try {
          await setDoc(op.ref, op.data);
        } catch (docErr) {
          handleFirestoreError(docErr, OperationType.WRITE, op.path);
        }
      }
    }
  }
  return { count: ops.length };
}

export interface PortalSnapshotCallbacks {
  onFichas: (fichas: Ficha[], ids: Set<number>, isFirst: boolean) => void;
  onServicos: (servicos: Servico[], ids: Set<number>) => void;
  onClientesObs: (obs: Record<string, string>, keys: Set<string>) => void;
  onTasks: (tasks: TasksState, ids: Set<number>, hasDocs: boolean) => void;
  onAppSettings: (cfg: Partial<AppConfig> | null, exists: boolean) => void;
  onStaffSettings: (emails: string[], exists: boolean) => void;
  onPermissionDenied: () => void;
  onError: (msg: string) => void;
}

export function subscribePortalFirestore(cb: PortalSnapshotCallbacks): Unsubscribe {
  const unsubs: Unsubscribe[] = [];
  let firstFichas = true;

  const handleSnapErr = (err: unknown, op: OperationType, path: string) => {
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (rawMsg.toLowerCase().includes('permission')) {
      cb.onPermissionDenied();
      return;
    }
    cb.onError(rawMsg);
    try {
      handleFirestoreError(err, op, path);
    } catch {
      // Logged via handleFirestoreError
    }
  };

  const mainFichasMap = new Map<number, Ficha>();
  const clientFichasMap = new Map<number, Ficha>();

  const emitMergedFichas = () => {
    const merged = new Map<number, Ficha>(mainFichasMap);
    for (const [id, f] of clientFichasMap) {
      merged.set(id, f);
    }
    const list = Array.from(merged.values()).sort((a, b) => a.id - b.id);
    const ids = new Set<number>(list.map((x) => x.id));
    cb.onFichas(list, ids, firstFichas);
    firstFichas = false;
  };

  unsubs.push(
    onSnapshot(
      query(collection(db, 'fichas'), limit(1000)),
      (snap) => {
        const photos = loadLocalPhotosMap();
        mainFichasMap.clear();
        for (const d of snap.docs) {
          const item = hydrateFichaFromFirestore(d.data() as Record<string, unknown>, photos);
          mainFichasMap.set(item.id, item);
        }
        emitMergedFichas();
      },
      (err) => handleSnapErr(err, OperationType.LIST, 'fichas'),
    ),
  );

  // Dedicated realtime listener for public client_form submissions so they never get crowded out past limit
  unsubs.push(
    onSnapshot(
      query(collection(db, 'fichas'), where('source', '==', 'client_form'), limit(100)),
      (snap) => {
        const photos = loadLocalPhotosMap();
        clientFichasMap.clear();
        for (const d of snap.docs) {
          const item = hydrateFichaFromFirestore(d.data() as Record<string, unknown>, photos);
          clientFichasMap.set(item.id, item);
        }
        emitMergedFichas();
      },
      (err) => handleSnapErr(err, OperationType.LIST, 'fichas'),
    ),
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'servicos'), limit(500)),
      (snap) => {
        const photos = loadLocalPhotosMap();
        const ids = new Set<number>();
        const list = snap.docs.map((d) => {
          const raw = d.data() as Servico;
          ids.add(Number(raw.id));
          return {
            ...raw,
            id: Number(raw.id),
            dataInicio: normalizeDateISO(raw.dataInicio) || raw.dataInicio,
            dataFim: normalizeDateISO(raw.dataFim) || raw.dataFim,
            dataPagamento: normalizeDateISO(raw.dataPagamento) || raw.dataPagamento,
            pagamentos: sanitizePaymentsArray(raw.pagamentos),
            foto: raw.foto || photos[`srv:${raw.id}`] || '',
          };
        });
        list.sort((a, b) => a.id - b.id);
        cb.onServicos(list, ids);
      },
      (err) => handleSnapErr(err, OperationType.LIST, 'servicos'),
    ),
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'clientesObs'), limit(500)),
      (snap) => {
        const out: Record<string, string> = {};
        const keys = new Set<string>();
        for (const d of snap.docs) {
          const data = d.data() as { clientKey?: string; note?: string };
          if (data.clientKey) {
            out[data.clientKey] = data.note || '';
            keys.add(data.clientKey);
          }
        }
        cb.onClientesObs(out, keys);
      },
      (err) => handleSnapErr(err, OperationType.LIST, 'clientesObs'),
    ),
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'tasks'), limit(300)),
      (snap) => {
        const ids = new Set<number>();
        if (snap.empty) {
          cb.onTasks(DEFAULT_TASKS, ids, false);
          return;
        }
        const grouped: TasksState = { alta: [], media: [], baixa: [] };
        for (const d of snap.docs) {
          const t = d.data() as { id: number; priority: TaskPriority; texto: string; feito: boolean };
          ids.add(Number(t.id));
          if (grouped[t.priority]) {
            grouped[t.priority].push({ id: Number(t.id), texto: t.texto, feito: Boolean(t.feito) });
          }
        }
        (['alta', 'media', 'baixa'] as const).forEach((p) => {
          grouped[p].sort((a, b) => a.id - b.id);
        });
        cb.onTasks(grouped, ids, true);
      },
      (err) => handleSnapErr(err, OperationType.LIST, 'tasks'),
    ),
  );

  unsubs.push(
    onSnapshot(
      doc(db, 'settings', 'app'),
      (snap) => {
        if (!snap.exists()) {
          cb.onAppSettings(null, false);
          return;
        }
        const d = snap.data() as Partial<AppConfig>;
        cb.onAppSettings(
          {
            defaultDiaria: d.defaultDiaria ?? DEFAULT_APP_CONFIG.defaultDiaria,
            defaultPetloveTaxa: d.defaultPetloveTaxa ?? DEFAULT_APP_CONFIG.defaultPetloveTaxa,
            defaultTipoServico: d.defaultTipoServico === 'petlove' ? 'petlove' : 'particular',
            lockEnabled: Boolean(d.lockEnabled),
            passcodeHash: d.passcodeHash || '',
          },
          true,
        );
      },
      (err) => handleSnapErr(err, OperationType.GET, 'settings/app'),
    ),
  );

  unsubs.push(
    onSnapshot(
      doc(db, 'settings', 'staff'),
      (snap) => {
        if (!snap.exists()) {
          cb.onStaffSettings([], false);
          return;
        }
        const d = snap.data() as { emails?: string[] };
        cb.onStaffSettings(Array.isArray(d.emails) ? d.emails : [], true);
      },
      (err) => handleSnapErr(err, OperationType.GET, 'settings/staff'),
    ),
  );

  return () => {
    unsubs.forEach((u) => u());
  };
}

export const FICHA_REQUIRED_KEYS = [
  'id', 'num', 'dataCriacao', 'mesAno', 'source', '_importada',
  'categoriaServico', 'tipoServico', 'comissaoPetlove', 'petNome',
  'ownerNome', 'ownerTel', 'dataEntrada', 'dataSaida', 'numDias',
  'valorDiaria', 'total', 'pagamentoRealizado', 'pagamentoAdiantado',
  'valorPago', 'status', 'createdAt', 'updatedAt',
] as const;

export const FICHA_ALLOWED_KEYS = new Set<string>([
  ...FICHA_REQUIRED_KEYS,
  '_isService', '_serviceId', 'ownerEmail', 'ownerEnd',
  'emergNome', 'emergRel', 'emergTel', 'emergTel2',
  'horaEntrada', 'horaSaida', 'petCama', 'extraDiaria', 'obsHosp', 'foto',
  'itensTrouxe', 'agendarLembrete', 'dataPagamento', 'formaPagamento',
  'pagamentos', 'autoCheckin', 'dataCancelamento', 'dataCheckout',
  'pets', 'petsAdicionaisData', 'createdByUid', 'updatedByUid',
]);

export const SERVICO_REQUIRED_KEYS = [
  'id', 'tipo', 'petNome', 'dataInicio', 'valor',
  'pagamentoRealizado', 'pagamentoAdiantado', 'valorPago',
  'createdAt', 'updatedAt',
] as const;

export const SERVICO_ALLOWED_KEYS = new Set<string>([
  ...SERVICO_REQUIRED_KEYS,
  'dataFim', 'horaInicio', 'horaFim', 'endereco', 'contato', 'obs', 'foto',
  'agendarLembrete', 'dataPagamento', 'formaPagamento', 'pagamentos', 'updatedByUid',
]);

export function validateFichaPayloadForRules(data: Record<string, unknown>): string[] {
  const errors: string[] = [];
  for (const req of FICHA_REQUIRED_KEYS) {
    if (data[req] === undefined || data[req] === null) {
      errors.push(`campo obrigatório ausente: ${req}`);
    }
  }
  for (const k of Object.keys(data)) {
    if (!FICHA_ALLOWED_KEYS.has(k)) {
      errors.push(`chave não permitida nas regras: ${k}`);
    }
  }
  if (typeof data.id !== 'number' || !Number.isFinite(data.id) || data.id < 1) {
    errors.push('id deve ser número >= 1');
  }
  if (typeof data.num !== 'string' || data.num.length > 24) errors.push('num inválido');
  if (typeof data.dataCriacao !== 'string' || data.dataCriacao.length > 32) errors.push('dataCriacao inválida');
  if (typeof data.mesAno !== 'string' || data.mesAno.length > 16) errors.push('mesAno inválido');
  if (data.source !== 'portal' && data.source !== 'client_form') errors.push('source inválido');
  if (typeof data._importada !== 'boolean') errors.push('_importada inválido');
  if (data.categoriaServico !== 'hospedagem' && data.categoriaServico !== 'creche' && data.categoriaServico !== 'petsitter') {
    errors.push('categoriaServico inválido');
  }
  if (typeof data.tipoServico !== 'string' || data.tipoServico.length > 32) errors.push('tipoServico inválido');
  if (typeof data.petNome !== 'string' || data.petNome.length > 120) errors.push('petNome inválido');
  if (typeof data.ownerNome !== 'string' || data.ownerNome.length > 160) errors.push('ownerNome inválido');
  if (typeof data.ownerTel !== 'string' || data.ownerTel.length > 40) errors.push('ownerTel inválido');
  if (typeof data.foto === 'string' && (data.foto.length > 500 || (data.foto.length > 0 && !data.foto.startsWith('https://')))) {
    errors.push('foto inválida (aceita apenas URL https:// até 500 chars)');
  }
  const optionalStringMax: Array<[string, number]> = [
    ['ownerEmail', 160],
    ['ownerEnd', 300],
    ['emergNome', 160],
    ['emergRel', 80],
    ['emergTel', 40],
    ['emergTel2', 40],
    ['horaEntrada', 24],
    ['horaSaida', 24],
    ['petCama', 120],
    ['obsHosp', 3000],
    ['dataPagamento', 24],
    ['formaPagamento', 60],
    ['dataCancelamento', 32],
    ['dataCheckout', 32],
    ['createdByUid', 128],
    ['updatedByUid', 128],
  ];
  for (const [key, maxLen] of optionalStringMax) {
    if (data[key] !== undefined && (typeof data[key] !== 'string' || data[key].length > maxLen)) {
      errors.push(`${key} inválido`);
    }
  }
  if (data.status !== 'active' && data.status !== 'hospedado' && data.status !== 'completed' && data.status !== 'cancelled') {
    errors.push('status inválido');
  }
  if (Array.isArray(data.pagamentos)) {
    if (data.pagamentos.length > 20) errors.push('pagamentos excede 20 itens');
    if (data.pagamentos.length > 0) {
      const p0 = data.pagamentos[0] as Record<string, unknown>;
      if (!p0 || typeof p0.valor !== 'number' || typeof p0.forma !== 'string' || typeof p0.data !== 'string') {
        errors.push('pagamentos[0] inválido');
      }
    }
  }
  if (Array.isArray(data.pets) && data.pets.length > 0) {
    const pet0 = data.pets[0] as Record<string, unknown>;
    if (!pet0 || typeof pet0.petNome !== 'string' || pet0.petNome.length > 120) {
      errors.push('pets[0].petNome inválido');
    }
  }
  if (Array.isArray(data.petsAdicionaisData) && data.petsAdicionaisData.length > 0) {
    const ap0 = data.petsAdicionaisData[0] as Record<string, unknown>;
    if (!ap0 || typeof ap0.nome !== 'string' || ap0.nome.length > 120) {
      errors.push('petsAdicionaisData[0].nome inválido');
    }
  }
  return errors;
}

export function validateServicoPayloadForRules(data: Record<string, unknown>): string[] {
  const errors: string[] = [];
  for (const req of SERVICO_REQUIRED_KEYS) {
    if (data[req] === undefined || data[req] === null) {
      errors.push(`campo obrigatório ausente: ${req}`);
    }
  }
  for (const k of Object.keys(data)) {
    if (!SERVICO_ALLOWED_KEYS.has(k)) {
      errors.push(`chave não permitida nas regras: ${k}`);
    }
  }
  if (typeof data.id !== 'number' || !Number.isFinite(data.id) || data.id < 1) {
    errors.push('id deve ser número >= 1');
  }
  if (data.tipo !== 'hospedagem' && data.tipo !== 'creche' && data.tipo !== 'petsitter') {
    errors.push('tipo inválido');
  }
  if (typeof data.foto === 'string' && (data.foto.length > 500 || (data.foto.length > 0 && !data.foto.startsWith('https://')))) {
    errors.push('foto inválida (aceita apenas URL https:// até 500 chars)');
  }
  return errors;
}

function inspectServerDocumentForLegacyIssues(
  kind: 'fichas' | 'servicos',
  data: Record<string, unknown>,
): string[] {
  const reasons: string[] = [];
  const required = kind === 'fichas' ? FICHA_REQUIRED_KEYS : SERVICO_REQUIRED_KEYS;
  const allowed = kind === 'fichas' ? FICHA_ALLOWED_KEYS : SERVICO_ALLOWED_KEYS;

  if (!extractFirestoreTimestamp(data.createdAt)) {
    reasons.push('createdAt ausente ou não é timestamp');
  }
  if (typeof data.id !== 'number' || !Number.isFinite(data.id) || data.id < 1) {
    reasons.push('id numérico ausente ou < 1');
  }
  const missingReq = required.filter((k) => data[k] === undefined || data[k] === null);
  if (missingReq.length > 0) {
    reasons.push(`campos obrigatórios ausentes (${missingReq.slice(0, 4).join(', ')})`);
  }
  const extraKeys = Object.keys(data).filter((k) => !allowed.has(k));
  if (extraKeys.length > 0) {
    reasons.push(`chaves extras legadas (${extraKeys.slice(0, 4).join(', ')})`);
  }
  if (typeof data.foto === 'string' && data.foto.length > 0 && !data.foto.startsWith('https://')) {
    reasons.push(data.foto.startsWith('data:') ? 'foto em base64 inline' : 'foto sem URL https://');
  }
  if (kind === 'fichas') {
    if (typeof data.mesAno === 'string' && data.mesAno.length > 16) {
      reasons.push('mesAno acima de 16 caracteres');
    }
    if ('_isService' in data && typeof data._isService !== 'boolean') {
      reasons.push('_isService com tipo inválido');
    }
    if ('_serviceId' in data && (typeof data._serviceId !== 'number' || !Number.isFinite(data._serviceId))) {
      reasons.push('_serviceId com tipo inválido');
    }
    if ('createdByUid' in data && (typeof data.createdByUid !== 'string' || data.createdByUid.length > 128)) {
      reasons.push('createdByUid inválido');
    }
  }
  return reasons;
}

export interface DiagnosticCheckItem {
  id: string;
  label: string;
  status: 'ok' | 'warn' | 'error';
  detail: string;
}

export interface FirebaseDiagnosticReport {
  ranAt: string;
  projectId: string;
  databaseId: string;
  userEmail: string;
  emailVerified: boolean;
  uid: string;
  checks: DiagnosticCheckItem[];
  legacyIssues: Array<{
    collection: 'fichas' | 'servicos';
    docId: string;
    name: string;
    reasons: string[];
  }>;
  rulesOutOfSyncSuspected: boolean;
}

function formatFirebaseErrDetail(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code
      : '';
  const msg = err instanceof Error ? err.message : String(err);
  return code && !msg.includes(code) ? `[${code}] ${msg}` : msg;
}

export async function runFirebaseDiagnostic(uid?: string): Promise<FirebaseDiagnosticReport> {
  const currentUser = auth.currentUser;
  const userEmail = currentUser?.email || '';
  const emailVerified = Boolean(currentUser?.emailVerified);
  const resolvedUid = currentUser?.uid || uid || '';
  let tokenEmail = userEmail;
  let tokenEmailVerified = emailVerified;
  if (currentUser) {
    try {
      const tokenRes = await currentUser.getIdTokenResult();
      if (typeof tokenRes.claims.email === 'string') tokenEmail = tokenRes.claims.email;
      if (typeof tokenRes.claims.email_verified === 'boolean') {
        tokenEmailVerified = tokenRes.claims.email_verified;
      }
    } catch {
      // Keep local auth fields if token refresh fails
    }
  }
  const checks: DiagnosticCheckItem[] = [];
  const legacyIssues: FirebaseDiagnosticReport['legacyIssues'] = [];
  let rulesOutOfSyncSuspected = false;

  // 1. Auth verification
  if (!currentUser || !emailVerified || !userEmail) {
    checks.push({
      id: 'auth',
      label: 'Etapa 1 · Autenticação Google verificada',
      status: 'error',
      detail: 'Sessão ausente ou e-mail não verificado pelo Google.',
    });
  } else {
    checks.push({
      id: 'auth',
      label: 'Etapa 1 · Autenticação Google verificada',
      status: tokenEmailVerified ? 'ok' : 'warn',
      detail: `${tokenEmail} · token verificado=${String(tokenEmailVerified)} · UID ${resolvedUid.slice(0, 10)}...`,
    });
  }

  // 2. Named DB connection read test
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    checks.push({
      id: 'connection',
      label: 'Etapa 2 · Leitura no banco nomeado',
      status: 'ok',
      detail: `Banco ${firebaseConfig.firestoreDatabaseId} respondeu no servidor.`,
    });
  } catch (err) {
    const detail = formatFirebaseErrDetail(err);
    if (detail.toLowerCase().includes('permission')) rulesOutOfSyncSuspected = true;
    checks.push({
      id: 'connection',
      label: 'Etapa 2 · Leitura no banco nomeado',
      status: 'error',
      detail,
    });
  }

  // 3. Server schema audit across fichas & servicos
  let scannedFichas = 0;
  let scannedServicos = 0;
  try {
    const [fSnap, sSnap] = await Promise.all([
      getDocsFromServer(query(collection(db, 'fichas'), limit(500))),
      getDocsFromServer(query(collection(db, 'servicos'), limit(500))),
    ]);
    scannedFichas = fSnap.size;
    scannedServicos = sSnap.size;

    for (const d of fSnap.docs) {
      const data = d.data() as Record<string, unknown>;
      const reasons = inspectServerDocumentForLegacyIssues('fichas', data);
      if (reasons.length > 0) {
        legacyIssues.push({
          collection: 'fichas',
          docId: d.id,
          name: String(data.petNome || d.id),
          reasons,
        });
      }
    }
    for (const d of sSnap.docs) {
      const data = d.data() as Record<string, unknown>;
      const reasons = inspectServerDocumentForLegacyIssues('servicos', data);
      if (reasons.length > 0) {
        legacyIssues.push({
          collection: 'servicos',
          docId: d.id,
          name: String(data.petNome || d.id),
          reasons,
        });
      }
    }

    checks.push({
      id: 'audit',
      label: 'Etapa 3 · Auditoria de esquema no servidor',
      status: legacyIssues.length > 0 ? 'warn' : 'ok',
      detail:
        legacyIssues.length > 0
          ? `${scannedFichas} ficha(s) e ${scannedServicos} serviço(s) analisados · ${legacyIssues.length} com pendência de normalização.`
          : `${scannedFichas} ficha(s) e ${scannedServicos} serviço(s) analisados · todos compatíveis com o esquema atual.`,
    });
  } catch (err) {
    checks.push({
      id: 'audit',
      label: 'Etapa 3 · Auditoria de esquema no servidor',
      status: 'error',
      detail: formatFirebaseErrDetail(err),
    });
  }

  // 4-7. Granular per-step write probes on temporary document
  const probeId = 999999999998;
  const probeRef = doc(db, 'fichas', String(probeId));
  const oldProbeRef = doc(db, 'fichas', '999999999999');

  const baseProbeFicha: Ficha = {
    id: probeId,
    num: 'TST',
    dataCriacao: new Date().toLocaleDateString('pt-BR'),
    mesAno: '12/2026',
    source: 'portal',
    _importada: false,
    categoriaServico: 'hospedagem',
    tipoServico: 'particular',
    comissaoPetlove: 0,
    petNome: 'Sonda Diagnostico',
    ownerNome: 'Teste Sistema',
    ownerTel: '0000000000',
    dataEntrada: '2026-12-17',
    dataSaida: '2026-12-18',
    numDias: 1,
    valorDiaria: 65,
    extraDiaria: 0,
    total: 65,
    obsHosp: '',
    foto: '',
    itensTrouxe: [],
    agendarLembrete: false,
    pagamentoRealizado: false,
    pagamentoAdiantado: false,
    valorPago: 0,
    dataPagamento: '',
    formaPagamento: '',
    pagamentos: [{ id: 'pg-probe', valor: 10, forma: 'Pix', data: '2026-12-17', pagador: 'Teste' }],
    status: 'active',
  };

  let createdOk = false;
  let createdAtTs: Timestamp | null = null;

  const isoProbeRef = doc(db, 'fichas', '999999999994');
  const makeMinimalFichaDoc = (docId: number, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    id: docId,
    num: 'TST',
    dataCriacao: new Date().toLocaleDateString('pt-BR'),
    mesAno: '12/2026',
    source: 'portal',
    _importada: false,
    categoriaServico: 'hospedagem',
    tipoServico: 'particular',
    comissaoPetlove: 0,
    petNome: 'Sonda Campo',
    ownerNome: 'Teste Sistema',
    ownerTel: '0000000000',
    dataEntrada: '2026-12-17',
    dataSaida: '2026-12-18',
    numDias: 1,
    valorDiaria: 65,
    total: 65,
    pagamentoRealizado: false,
    pagamentoAdiantado: false,
    valorPago: 0,
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...extra,
  });

  const probeMinimalGroup = async (label: string, extra: Record<string, unknown>): Promise<{ ok: boolean; text: string }> => {
    const isoId = 999999999994;
    try {
      await setDoc(isoProbeRef, makeMinimalFichaDoc(isoId, extra));
      try {
        await deleteDoc(isoProbeRef);
      } catch {
        // Ignore cleanup error
      }
      return { ok: true, text: `${label}: OK` };
    } catch (subErr) {
      return { ok: false, text: `${label}: ${formatFirebaseErrDetail(subErr)}` };
    }
  };

  const runFieldByFieldProbes = async (includeCoreAndUid: boolean): Promise<{ results: string[]; anyFailed: boolean }> => {
    const results: string[] = [];
    let anyFailed = false;

    const record = (res: { ok: boolean; text: string }) => {
      if (!res.ok) anyFailed = true;
      results.push(res.text);
    };

    if (includeCoreAndUid) {
      record(await probeMinimalGroup('create(ficha minima)', {}));
      if (resolvedUid) {
        record(await probeMinimalGroup('+uid', { createdByUid: resolvedUid, updatedByUid: resolvedUid }));
      }
    }

    const stringEntries: Array<[string, string]> = [
      ['ownerEmail', 'teste@larcasal.pet'],
      ['ownerEnd', 'Rua Teste 1'],
      ['emergNome', 'Contato'],
      ['emergRel', 'Irma'],
      ['emergTel', '11999999999'],
      ['emergTel2', '11888888888'],
      ['horaEntrada', '10:00'],
      ['horaSaida', '18:00'],
      ['petCama', 'Cama 1'],
      ['obsHosp', 'Observacao teste'],
      ['dataPagamento', '2026-12-17'],
      ['formaPagamento', 'Pix'],
      ['dataCancelamento', ''],
      ['dataCheckout', '2026-12-18'],
    ];
    const stringGroup = await probeMinimalGroup('+strings', Object.fromEntries(stringEntries));
    record(stringGroup);
    if (!stringGroup.ok) {
      for (const [k, v] of stringEntries) {
        record(await probeMinimalGroup(`+${k}`, { [k]: v }));
      }
    }

    record(await probeMinimalGroup('+foto("")', { foto: '' }));
    record(await probeMinimalGroup('+foto(https)', { foto: 'https://example.com/pet.jpg' }));

    const flagEntries: Array<[string, unknown]> = [
      ['extraDiaria', 10],
      ['agendarLembrete', true],
      ['autoCheckin', true],
      ['_isService', true],
      ['_serviceId', 123],
    ];
    const flagsGroup = await probeMinimalGroup('+flags', Object.fromEntries(flagEntries));
    record(flagsGroup);
    if (!flagsGroup.ok) {
      for (const [k, v] of flagEntries) {
        record(await probeMinimalGroup(`+${k}`, { [k]: v }));
      }
    }

    record(await probeMinimalGroup('+itensTrouxe', { itensTrouxe: ['Ração'] }));
    record(await probeMinimalGroup('+pets', { pets: [{ petNome: 'Sonda Pet', petEspecie: 'Cachorro' }] }));
    record(await probeMinimalGroup('+petsAdicionais', { petsAdicionaisData: [{ nome: 'Sonda Pet 2', especie: 'Gato' }] }));
    record(
      await probeMinimalGroup('+pagamentos', {
        pagamentos: [{ id: 'pg-probe', valor: 10, forma: 'Pix', data: '2026-12-17', pagador: 'Teste' }],
      }),
    );

    if (includeCoreAndUid) {
      try {
        await setDoc(isoProbeRef, makeMinimalFichaDoc(999999999994));
        await updateDoc(isoProbeRef, { status: 'completed', updatedAt: serverTimestamp() });
        await deleteDoc(isoProbeRef);
        results.push('update(minima): OK');
      } catch (updErr) {
        anyFailed = true;
        results.push(`update(minima): ${formatFirebaseErrDetail(updErr)}`);
        try {
          await deleteDoc(isoProbeRef);
        } catch {
          // Ignore cleanup error
        }
      }
    }

    return { results, anyFailed };
  };

  try {
    // Clean any leftover probe documents before starting so Sonda A always tests a pure CREATE
    for (const staleRef of [probeRef, oldProbeRef, isoProbeRef]) {
      try {
        const staleSnap = await getDocFromServer(staleRef);
        if (staleSnap.exists()) await deleteDoc(staleRef);
      } catch {
        // Ignore stale cleanup check
      }
    }

    // Etapa 4: Sonda A (Create)
    try {
      const createPayload = buildFirestoreFichaPayload(baseProbeFicha, {
        mode: 'portal-create',
        uid: resolvedUid || undefined,
      });
      const localErrors = validateFichaPayloadForRules(createPayload);
      if (localErrors.length > 0) {
        throw new Error(`Validação local falhou: ${localErrors.join('; ')}`);
      }
      await setDoc(probeRef, createPayload);
      createdOk = true;
      checks.push({
        id: 'probe-create',
        label: 'Etapa 4 · Sonda A: Criar ficha (create)',
        status: 'ok',
        detail: `Documento fichas/${probeId} criado com sucesso (${Object.keys(createPayload).length} campos enxutos).`,
      });
    } catch (err) {
      const detail = formatFirebaseErrDetail(err);
      if (detail.toLowerCase().includes('permission')) rulesOutOfSyncSuspected = true;
      checks.push({
        id: 'probe-create',
        label: 'Etapa 4 · Sonda A: Criar ficha (create)',
        status: 'error',
        detail: `${detail} (token: ${tokenEmail || 'sem-email'}, verificado=${String(tokenEmailVerified)})`,
      });

      // Pinpoint isolation sub-probes when Sonda A fails
      const isoResults: string[] = [];

      // A1: single-doc get on fichas/999999999998 (tests isValidId + isStaff)
      try {
        await getDocFromServer(probeRef);
        isoResults.push('get(ficha): OK');
      } catch (subErr) {
        isoResults.push(`get(ficha): ${formatFirebaseErrDetail(subErr)}`);
      }

      // A2: minimal create on tasks/999999999998 (tests serverTimestamp + isStaff without ficha schema)
      const taskProbeRef = doc(db, 'tasks', String(probeId));
      try {
        await setDoc(taskProbeRef, {
          id: probeId,
          priority: 'baixa',
          texto: 'Sonda diagnostico',
          feito: false,
          ...(resolvedUid ? { updatedByUid: resolvedUid } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        isoResults.push('create(task): OK');
        try {
          await deleteDoc(taskProbeRef);
        } catch {
          // Ignore cleanup error
        }
      } catch (subErr) {
        isoResults.push(`create(task): ${formatFirebaseErrDetail(subErr)}`);
      }

      const fieldProbe = await runFieldByFieldProbes(true);
      isoResults.push(...fieldProbe.results);

      checks.push({
        id: 'probe-isolation',
        label: 'Etapa 4b · Teste campo a campo (isolamento)',
        status: 'warn',
        detail: isoResults.join(' | '),
      });
    }

    // Etapa 4b: Verify all optional groups individually even when Sonda A succeeds with lean payload
    if (createdOk) {
      const fieldProbe = await runFieldByFieldProbes(false);
      if (fieldProbe.anyFailed) rulesOutOfSyncSuspected = true;
      checks.push({
        id: 'probe-field-matrix',
        label: 'Etapa 4b · Teste campo a campo (grupos opcionais)',
        status: fieldProbe.anyFailed ? 'warn' : 'ok',
        detail: fieldProbe.results.join(' | '),
      });
    }

    // Etapa 5: Sonda B (Server Read)
    if (createdOk) {
      try {
        const serverSnap = await getDocFromServer(probeRef);
        const serverData = serverSnap.exists() ? (serverSnap.data() as Record<string, unknown>) : null;
        createdAtTs = serverData ? extractFirestoreTimestamp(serverData.createdAt) : null;
        checks.push({
          id: 'probe-get',
          label: 'Etapa 5 · Sonda B: Ler carimbo do servidor (get)',
          status: serverData && createdAtTs ? 'ok' : 'warn',
          detail:
            serverData && createdAtTs
              ? `createdAt Timestamp(${createdAtTs.seconds}, ${createdAtTs.nanoseconds}) lido do servidor.`
              : `Documento lido, mas createdAt veio como ${serverData ? typeof serverData.createdAt : 'inexistente'}.`,
        });
      } catch (err) {
        checks.push({
          id: 'probe-get',
          label: 'Etapa 5 · Sonda B: Ler carimbo do servidor (get)',
          status: 'error',
          detail: formatFirebaseErrDetail(err),
        });
      }

      // Etapa 6: Sonda C (Targeted updateDoc - Checkout simulation without rewriting createdAt)
      try {
        const checkoutPayload = buildFirestoreFichaPayload(
          {
            ...baseProbeFicha,
            status: 'completed',
            dataCheckout: new Date().toLocaleDateString('pt-BR'),
            horaSaida: '12:00',
          },
          { mode: 'portal-update', uid: resolvedUid || undefined },
        );
        const updateFields = buildFichaUpdateFields({}, checkoutPayload);
        await updateDoc(probeRef, updateFields);
        checks.push({
          id: 'probe-update-doc',
          label: 'Etapa 6 · Sonda C: Atualizar Checkout (updateDoc)',
          status: 'ok',
          detail: 'Atualização direcionada (sem reenviar createdAt) aceita pelas regras do servidor.',
        });
      } catch (err) {
        const detail = formatFirebaseErrDetail(err);
        if (detail.toLowerCase().includes('permission')) rulesOutOfSyncSuspected = true;
        checks.push({
          id: 'probe-update-doc',
          label: 'Etapa 6 · Sonda C: Atualizar Checkout (updateDoc)',
          status: 'error',
          detail,
        });
      }

      // Etapa 7: Sonda D (Full setDoc preserving createdAt)
      try {
        const setUpdatePayload = buildFirestoreFichaPayload(
          { ...baseProbeFicha, status: 'completed', dataCheckout: new Date().toLocaleDateString('pt-BR') },
          { mode: 'portal-update', uid: resolvedUid || undefined },
        );
        setUpdatePayload.createdAt = createdAtTs ?? serverTimestamp();
        if (resolvedUid) setUpdatePayload.createdByUid = resolvedUid;
        await setDoc(probeRef, setUpdatePayload);
        checks.push({
          id: 'probe-set-doc',
          label: 'Etapa 7 · Sonda D: Reescrita completa (setDoc)',
          status: 'ok',
          detail: 'Reescrita completa preservando createdAt aceita pelas regras do servidor.',
        });
      } catch (err) {
        const detail = formatFirebaseErrDetail(err);
        checks.push({
          id: 'probe-set-doc',
          label: 'Etapa 7 · Sonda D: Reescrita completa (setDoc)',
          status: 'warn',
          detail: `Reescrita setDoc retornou: ${detail}`,
        });
      }
    }
  } finally {
    if (createdOk) {
      try {
        await deleteDoc(probeRef);
        checks.push({
          id: 'probe-delete',
          label: 'Etapa 8 · Limpeza da sonda (delete)',
          status: 'ok',
          detail: 'Documento temporário removido com sucesso.',
        });
      } catch (err) {
        checks.push({
          id: 'probe-delete',
          label: 'Etapa 8 · Limpeza da sonda (delete)',
          status: 'warn',
          detail: `Não foi possível remover fichas/${probeId}: ${formatFirebaseErrDetail(err)}`,
        });
      }
    }
  }

  return {
    ranAt: new Date().toLocaleTimeString('pt-BR'),
    projectId: firebaseConfig.projectId,
    databaseId: firebaseConfig.firestoreDatabaseId,
    userEmail,
    emailVerified,
    uid: resolvedUid,
    checks,
    legacyIssues,
    rulesOutOfSyncSuspected,
  };
}

export async function repairLegacyFirestoreRecords(uid?: string): Promise<{
  checkedFichas: number;
  repairedFichas: number;
  checkedServicos: number;
  repairedServicos: number;
  failed: Array<{ path: string; error: string }>;
}> {
  const effectiveUid = uid || auth.currentUser?.uid || undefined;
  const photos = loadLocalPhotosMap();
  const [fSnap, sSnap] = await Promise.all([
    getDocsFromServer(query(collection(db, 'fichas'), limit(500))),
    getDocsFromServer(query(collection(db, 'servicos'), limit(500))),
  ]);

  let repairedFichas = 0;
  let repairedServicos = 0;
  const failed: Array<{ path: string; error: string }> = [];

  for (const d of fSnap.docs) {
    const raw = d.data() as Record<string, unknown>;
    const issues = inspectServerDocumentForLegacyIssues('fichas', raw);
    if (issues.length === 0) continue;

    try {
      const hydrated = hydrateFichaFromFirestore(raw, photos);
      if (typeof raw.foto === 'string' && raw.foto.startsWith('data:image/')) {
        saveLocalPhoto('ficha', hydrated.id, raw.foto);
      }
      const payload = buildFirestoreFichaPayload(hydrated, { mode: 'portal-update', uid: effectiveUid });
      if (typeof raw.id === 'number' && Number.isFinite(raw.id) && raw.id >= 1) {
        payload.id = raw.id;
      }
      const existingCreatedAt = extractFirestoreTimestamp(raw.createdAt);
      payload.createdAt = existingCreatedAt ?? serverTimestamp();
      if (typeof raw.createdByUid === 'string' && raw.createdByUid.length <= 128) {
        payload.createdByUid = raw.createdByUid;
      }
      if (existingCreatedAt) {
        const updateFields = buildFichaUpdateFields(raw, payload);
        try {
          await updateDoc(doc(db, 'fichas', d.id), updateFields);
        } catch (updateErr) {
          if (isPermissionDeniedError(updateErr)) {
            await setDoc(doc(db, 'fichas', d.id), payload);
          } else {
            throw updateErr;
          }
        }
      } else {
        await setDoc(doc(db, 'fichas', d.id), payload);
      }
      repairedFichas++;
    } catch (err) {
      failed.push({
        path: `fichas/${d.id}`,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  for (const d of sSnap.docs) {
    const raw = d.data() as Record<string, unknown>;
    const issues = inspectServerDocumentForLegacyIssues('servicos', raw);
    if (issues.length === 0) continue;

    try {
      const srv = raw as unknown as Servico;
      if (typeof raw.foto === 'string' && raw.foto.startsWith('data:image/')) {
        saveLocalPhoto('srv', Number(srv.id), raw.foto);
      }
      const payload = buildFirestoreServicoPayload(srv, 'update', effectiveUid);
      if (typeof raw.id === 'number' && Number.isFinite(raw.id) && raw.id >= 1) {
        payload.id = raw.id;
      }
      const existingCreatedAt = extractFirestoreTimestamp(raw.createdAt);
      payload.createdAt = existingCreatedAt ?? serverTimestamp();
      if (existingCreatedAt) {
        const updateFields = buildServicoUpdateFields(raw, payload);
        try {
          await updateDoc(doc(db, 'servicos', d.id), updateFields);
        } catch (updateErr) {
          if (isPermissionDeniedError(updateErr)) {
            await setDoc(doc(db, 'servicos', d.id), payload);
          } else {
            throw updateErr;
          }
        }
      } else {
        await setDoc(doc(db, 'servicos', d.id), payload);
      }
      repairedServicos++;
    } catch (err) {
      failed.push({
        path: `servicos/${d.id}`,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return {
    checkedFichas: fSnap.size,
    repairedFichas,
    checkedServicos: sSnap.size,
    repairedServicos,
    failed,
  };
}
