const FIREBASE_PROJECT_ID = 'gen-lang-client-0514138499';
const OWNER_ADMIN_EMAIL = 'guga12384@gmail.com';
const GOOGLE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let cachedJwks = { keys: [], expiresAt: 0 };

function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function jsonResponse(request, data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(request),
    },
  });
}

function clip(val, max = 500) {
  return String(val ?? '').trim().slice(0, max);
}

function toNum(val, min = 0, max = 10000000) {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function toPositiveId(val, fallback = Date.now()) {
  const n = Math.floor(Number(val));
  if (!Number.isFinite(n) || n === 0) return Math.abs(Math.floor(fallback)) || Date.now();
  return Math.abs(n);
}

function sanitizeSafePhoto(foto) {
  const s = String(foto ?? '').trim();
  if (!s || s.startsWith('data:')) return '';
  if (s.startsWith('https://')) return s.slice(0, 500);
  return '';
}

function normalizeDateISO(val) {
  if (!val) return '';
  const s = String(val).trim();
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (m) {
    return `${m[1]}-${String(Number(m[2])).padStart(2, '0')}-${String(Number(m[3])).padStart(2, '0')}`;
  }
  m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})(?:[T\s].*)?$/);
  if (m) {
    const year = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${year}-${String(Number(m[2])).padStart(2, '0')}-${String(Number(m[1])).padStart(2, '0')}`;
  }
  return '';
}

function resolveCategoria(raw) {
  const s = String(
    raw?.categoriaServico ||
      raw?.servicoTipo ||
      (raw?.tipoServico === 'creche' || raw?.tipoServico === 'petsitter' ? raw.tipoServico : '') ||
      'hospedagem',
  )
    .toLowerCase()
    .trim();
  if (s.includes('creche')) return 'creche';
  if (s.includes('petsitter') || s.includes('pet sitter') || s.includes('pet-sitter')) return 'petsitter';
  return 'hospedagem';
}

function normalizeFichaForStorage(raw, opts = {}) {
  const clientCreate = Boolean(opts.clientCreate);
  const ent = normalizeDateISO(raw.dataEntrada) || clip(raw.dataEntrada, 24);
  const sai = normalizeDateISO(raw.dataSaida || ent) || ent;
  const id = toPositiveId(raw.id, Date.now() * 1000 + Math.floor(Math.random() * 900));
  const categoria = resolveCategoria(raw);
  const pets = Array.isArray(raw.pets) ? raw.pets.slice(0, 10) : [];
  const primaryName = clip(raw.petNome || pets[0]?.petNome || 'Pet', 120) || 'Pet';

  const normalized = {
    ...raw,
    id,
    num: clip(raw.num || '001', 24) || '001',
    dataCriacao: clip(raw.dataCriacao || new Date().toLocaleDateString('pt-BR'), 32),
    mesAno: clip(raw.mesAno, 16),
    source: clientCreate ? 'client_form' : raw.source === 'client_form' ? 'client_form' : 'portal',
    _importada: clientCreate ? true : Boolean(raw._importada),
    categoriaServico: categoria,
    tipoServico: clip(raw.tipoServico || 'particular', 32) || 'particular',
    comissaoPetlove: clientCreate ? 0 : toNum(raw.comissaoPetlove, 0, 100),
    petNome: primaryName,
    ownerNome: clientCreate ? clip(raw.ownerNome || 'Tutor', 160) : clip(raw.ownerNome, 160),
    ownerTel: clientCreate ? clip(raw.ownerTel || '000000', 40) : clip(raw.ownerTel, 40),
    ownerEmail: clip(raw.ownerEmail, 160),
    ownerEnd: clip(raw.ownerEnd, 300),
    emergNome: clip(raw.emergNome, 160),
    emergRel: clip(raw.emergRel, 80),
    emergTel: clip(raw.emergTel, 40),
    emergTel2: clip(raw.emergTel2, 40),
    dataEntrada: ent,
    horaEntrada: clip(raw.horaEntrada, 24),
    dataSaida: sai,
    horaSaida: clip(raw.horaSaida, 24),
    petCama: clip(raw.petCama, 120),
    numDias: toNum(raw.numDias, 0, 3660),
    valorDiaria: clientCreate ? 0 : toNum(raw.valorDiaria, 0, 100000),
    extraDiaria: clientCreate ? 0 : toNum(raw.extraDiaria, 0, 100000),
    total: clientCreate ? 0 : toNum(raw.total, 0, 10000000),
    obsHosp: clip(raw.obsHosp, 3000),
    foto: sanitizeSafePhoto(raw.foto),
    itensTrouxe: Array.isArray(raw.itensTrouxe)
      ? raw.itensTrouxe.slice(0, 40).map((it) => clip(it, 160)).filter(Boolean)
      : [],
    agendarLembrete: Boolean(raw.agendarLembrete),
    pagamentoRealizado: clientCreate ? false : Boolean(raw.pagamentoRealizado),
    pagamentoAdiantado: clientCreate ? false : Boolean(raw.pagamentoAdiantado),
    valorPago: clientCreate ? 0 : toNum(raw.valorPago, 0, 10000000),
    dataPagamento: clientCreate ? '' : normalizeDateISO(raw.dataPagamento) || clip(raw.dataPagamento, 24),
    formaPagamento: clientCreate ? '' : clip(raw.formaPagamento, 60),
    pagamentos: clientCreate ? [] : (Array.isArray(raw.pagamentos) ? raw.pagamentos.slice(0, 20) : []),
    status: clientCreate ? 'active' : clip(raw.status || 'active', 24) || 'active',
    autoCheckin: Boolean(raw.autoCheckin),
    dataCancelamento: clip(raw.dataCancelamento, 32),
    dataCheckout: clip(raw.dataCheckout, 32),
    pets,
    petsAdicionaisData: Array.isArray(raw.petsAdicionaisData) ? raw.petsAdicionaisData.slice(0, 10) : [],
    _syncUpdatedAt: Date.now(),
  };

  if (raw._isService !== undefined) normalized._isService = Boolean(raw._isService);
  if (raw._serviceId !== undefined && Number(raw._serviceId) !== 0) {
    normalized._serviceId = toPositiveId(raw._serviceId);
  } else {
    delete normalized._serviceId;
  }

  return normalized;
}

function normalizeServicoForStorage(raw) {
  const id = toPositiveId(raw.id, Date.now() * 1000 + Math.floor(Math.random() * 900));
  const tipo = raw.tipo === 'hospedagem' || raw.tipo === 'petsitter' ? raw.tipo : 'creche';
  const dataInicio = normalizeDateISO(raw.dataInicio) || clip(raw.dataInicio, 24);
  const dataFim = normalizeDateISO(raw.dataFim || dataInicio) || dataInicio;

  return {
    ...raw,
    id,
    tipo,
    petNome: clip(raw.petNome || 'Pet', 120) || 'Pet',
    dataInicio,
    dataFim,
    horaInicio: clip(raw.horaInicio, 24),
    horaFim: clip(raw.horaFim, 24),
    endereco: clip(raw.endereco, 300),
    valor: toNum(raw.valor, 0, 1000000),
    contato: clip(raw.contato, 80),
    obs: clip(raw.obs, 2000),
    foto: sanitizeSafePhoto(raw.foto),
    agendarLembrete: Boolean(raw.agendarLembrete),
    pagamentoRealizado: Boolean(raw.pagamentoRealizado),
    pagamentoAdiantado: Boolean(raw.pagamentoAdiantado),
    valorPago: toNum(raw.valorPago, 0, 1000000),
    dataPagamento: normalizeDateISO(raw.dataPagamento) || clip(raw.dataPagamento, 24),
    formaPagamento: clip(raw.formaPagamento, 60),
    pagamentos: Array.isArray(raw.pagamentos) ? raw.pagamentos.slice(0, 20) : [],
    _syncUpdatedAt: Date.now(),
  };
}

function base64UrlToUint8Array(b64url) {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4);
  const b64 = (b64url + pad).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const arr = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) arr[i] = raw.charCodeAt(i);
  return arr;
}

function decodeJwtPart(b64url) {
  const bytes = base64UrlToUint8Array(b64url);
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function getGoogleJwks(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedJwks.keys.length > 0 && now < cachedJwks.expiresAt) {
    return cachedJwks.keys;
  }
  const res = await fetch(GOOGLE_JWKS_URL);
  if (!res.ok) {
    throw new Error('Não foi possível obter as chaves públicas do Google.');
  }
  const cc = res.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/i);
  const ttlSec = maxAgeMatch ? Math.min(21600, Math.max(300, Number(maxAgeMatch[1]))) : 3600;
  const body = await res.json();
  const keys = Array.isArray(body?.keys) ? body.keys : [];
  cachedJwks = { keys, expiresAt: now + ttlSec * 1000 };
  return keys;
}

async function verifyFirebaseGoogleJwt(request) {
  const authHeader = request.headers.get('Authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    const err = new Error('Token Google ausente.');
    err.status = 401;
    err.code = 'UNAUTHORIZED';
    throw err;
  }

  const token = match[1].trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    const err = new Error('Token Google malformado.');
    err.status = 401;
    err.code = 'UNAUTHORIZED';
    throw err;
  }

  let header;
  let payload;
  try {
    header = decodeJwtPart(parts[0]);
    payload = decodeJwtPart(parts[1]);
  } catch {
    const err = new Error('Falha ao decodificar token Google.');
    err.status = 401;
    err.code = 'UNAUTHORIZED';
    throw err;
  }

  if (header.alg !== 'RS256' || !header.kid) {
    const err = new Error('Algoritmo de assinatura inválido.');
    err.status = 401;
    err.code = 'UNAUTHORIZED';
    throw err;
  }

  let keys = await getGoogleJwks(false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await getGoogleJwks(true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) {
    const err = new Error('Chave pública do token Google não encontrada.');
    err.status = 401;
    err.code = 'UNAUTHORIZED';
    throw err;
  }

  const cryptoKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );

  const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const signature = base64UrlToUint8Array(parts[2]);
  const validSig = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, signature, signingInput);
  if (!validSig) {
    const err = new Error('Assinatura do token Google inválida.');
    err.status = 401;
    err.code = 'UNAUTHORIZED';
    throw err;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    const err = new Error('Emissor do token inválido.');
    err.status = 401;
    err.code = 'UNAUTHORIZED';
    throw err;
  }
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    const err = new Error('Audiência do token inválida.');
    err.status = 401;
    err.code = 'UNAUTHORIZED';
    throw err;
  }
  if (!payload.exp || Number(payload.exp) <= nowSec) {
    const err = new Error('Sessão Google expirada. Faça login novamente.');
    err.status = 401;
    err.code = 'TOKEN_EXPIRED';
    throw err;
  }
  if (!payload.sub || typeof payload.email !== 'string' || payload.email_verified !== true) {
    const err = new Error('Conta Google precisa ter e-mail verificado.');
    err.status = 403;
    err.code = 'FORBIDDEN_EMAIL';
    throw err;
  }

  return {
    uid: String(payload.sub),
    email: payload.email.trim().toLowerCase(),
  };
}

async function requireAuthorizedStaff(request, env) {
  const user = await verifyFirebaseGoogleJwt(request);
  const isOwner = user.email === OWNER_ADMIN_EMAIL.toLowerCase();
  if (isOwner) {
    return { ...user, isOwner: true };
  }

  const row = await env.DB.prepare('SELECT email FROM staff_emails WHERE email = ? LIMIT 1')
    .bind(user.email)
    .first();

  if (!row) {
    const err = new Error(`A conta ${user.email} não está autorizada neste portal.`);
    err.status = 403;
    err.code = 'FORBIDDEN_EMAIL';
    err.email = user.email;
    throw err;
  }

  return { ...user, isOwner: false };
}

function buildFichaUpsertStmt(db, ficha) {
  const now = Date.now();
  return db
    .prepare(
      `INSERT INTO fichas (
        id, num, status, source, categoria_servico, tipo_servico,
        pet_nome, owner_nome, owner_tel, data_entrada, data_saida, mes_ano,
        num_dias, valor_diaria, total, pagamento_realizado, valor_pago,
        service_id, is_service, data_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        num = excluded.num,
        status = excluded.status,
        source = excluded.source,
        categoria_servico = excluded.categoria_servico,
        tipo_servico = excluded.tipo_servico,
        pet_nome = excluded.pet_nome,
        owner_nome = excluded.owner_nome,
        owner_tel = excluded.owner_tel,
        data_entrada = excluded.data_entrada,
        data_saida = excluded.data_saida,
        mes_ano = excluded.mes_ano,
        num_dias = excluded.num_dias,
        valor_diaria = excluded.valor_diaria,
        total = excluded.total,
        pagamento_realizado = excluded.pagamento_realizado,
        valor_pago = excluded.valor_pago,
        service_id = excluded.service_id,
        is_service = excluded.is_service,
        data_json = excluded.data_json,
        updated_at = excluded.updated_at`,
    )
    .bind(
      ficha.id,
      ficha.num,
      ficha.status,
      ficha.source,
      ficha.categoriaServico,
      ficha.tipoServico,
      ficha.petNome,
      ficha.ownerNome || '',
      ficha.ownerTel || '',
      ficha.dataEntrada || '',
      ficha.dataSaida || '',
      ficha.mesAno || '',
      ficha.numDias || 0,
      ficha.valorDiaria || 0,
      ficha.total || 0,
      ficha.pagamentoRealizado ? 1 : 0,
      ficha.valorPago || 0,
      ficha._serviceId ?? null,
      ficha._isService ? 1 : 0,
      JSON.stringify(ficha),
      now,
    );
}

function buildServicoUpsertStmt(db, srv) {
  const now = Date.now();
  return db
    .prepare(
      `INSERT INTO servicos (
        id, tipo, pet_nome, data_inicio, data_fim, valor,
        pagamento_realizado, valor_pago, data_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        tipo = excluded.tipo,
        pet_nome = excluded.pet_nome,
        data_inicio = excluded.data_inicio,
        data_fim = excluded.data_fim,
        valor = excluded.valor,
        pagamento_realizado = excluded.pagamento_realizado,
        valor_pago = excluded.valor_pago,
        data_json = excluded.data_json,
        updated_at = excluded.updated_at`,
    )
    .bind(
      srv.id,
      srv.tipo,
      srv.petNome,
      srv.dataInicio,
      srv.dataFim,
      srv.valor,
      srv.pagamentoRealizado ? 1 : 0,
      srv.valorPago || 0,
      JSON.stringify(srv),
      now,
    );
}

async function runBatched(db, stmts, chunkSize = 40) {
  for (let i = 0; i < stmts.length; i += chunkSize) {
    const slice = stmts.slice(i, i + chunkSize);
    if (slice.length > 0) {
      await db.batch(slice);
    }
  }
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    try {
      if (request.method === 'GET' && (path === '/' || path === '/api/health')) {
        return jsonResponse(request, {
          ok: true,
          service: 'larcasalpet-cloudflare-worker',
          hasDb: Boolean(env.DB),
          timestamp: new Date().toISOString(),
        });
      }

      if (!env.DB) {
        return jsonResponse(request, { error: 'Banco D1 (binding DB) não configurado neste Worker.' }, 500);
      }

      // 1. Public Client Intake Form Submission (No login required, strictly sanitized)
      if (request.method === 'POST' && path === '/api/public/ficha') {
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object') {
          return jsonResponse(request, { error: 'Payload inválido.' }, 400);
        }

        const ficha = normalizeFichaForStorage(body, { clientCreate: true });
        if (!ficha.petNome || !ficha.ownerNome || !ficha.ownerTel) {
          return jsonResponse(request, { error: 'Informe nome do pet, tutor e telefone.' }, 400);
        }

        // Prevent overwriting an existing ficha ID via public endpoint
        const existing = await env.DB.prepare('SELECT id FROM fichas WHERE id = ? LIMIT 1')
          .bind(ficha.id)
          .first();
        if (existing) {
          ficha.id = Date.now() * 1000 + Math.floor(Math.random() * 900);
        }

        await buildFichaUpsertStmt(env.DB, ficha).run();
        return jsonResponse(request, { ok: true, id: ficha.id, num: ficha.num }, 201);
      }

      // 2. All routes below require valid Firebase Google JWT + authorized email
      const authUser = await requireAuthorizedStaff(request, env);

      if (request.method === 'GET' && path === '/api/bootstrap') {
        const [fRes, sRes, oRes, tRes, cfgRes, stRes] = await Promise.all([
          env.DB.prepare('SELECT data_json FROM fichas ORDER BY id ASC').all(),
          env.DB.prepare('SELECT data_json FROM servicos ORDER BY id ASC').all(),
          env.DB.prepare('SELECT client_key, note FROM clientes_obs').all(),
          env.DB.prepare('SELECT id, priority, texto, feito FROM tasks ORDER BY id ASC').all(),
          env.DB.prepare("SELECT value_json FROM app_settings WHERE key = 'app' LIMIT 1").first(),
          env.DB.prepare('SELECT email FROM staff_emails ORDER BY email ASC').all(),
        ]);

        const fichas = (fRes.results || []).map((r) => JSON.parse(r.data_json));
        const servicos = (sRes.results || []).map((r) => JSON.parse(r.data_json));
        const clientesObs = {};
        for (const row of oRes.results || []) {
          clientesObs[row.client_key] = row.note || '';
        }

        let tasks = null;
        if ((tRes.results || []).length > 0) {
          tasks = { alta: [], media: [], baixa: [] };
          for (const row of tRes.results) {
            const p = row.priority === 'alta' || row.priority === 'baixa' ? row.priority : 'media';
            tasks[p].push({ id: Number(row.id), texto: row.texto, feito: Boolean(row.feito) });
          }
        }

        let settings = null;
        if (cfgRes?.value_json) {
          try {
            settings = JSON.parse(cfgRes.value_json);
          } catch {
            settings = null;
          }
        }

        const staffEmails = (stRes.results || []).map((r) => r.email);
        return jsonResponse(request, {
          ok: true,
          user: { email: authUser.email, isOwner: authUser.isOwner },
          fichas,
          servicos,
          clientesObs,
          tasks,
          settings,
          staffEmails,
        });
      }

      const fichaMatch = path.match(/^\/api\/fichas\/(\d+)$/);
      if (fichaMatch) {
        const id = Number(fichaMatch[1]);
        if (request.method === 'PUT') {
          const body = await request.json().catch(() => null);
          if (!body || typeof body !== 'object') {
            return jsonResponse(request, { error: 'Corpo inválido.' }, 400);
          }
          const ficha = normalizeFichaForStorage({ ...body, id }, { clientCreate: false });
          await buildFichaUpsertStmt(env.DB, ficha).run();
          return jsonResponse(request, { ok: true, ficha });
        }
        if (request.method === 'DELETE') {
          await env.DB.prepare('DELETE FROM fichas WHERE id = ?').bind(id).run();
          return jsonResponse(request, { ok: true });
        }
      }

      const srvMatch = path.match(/^\/api\/servicos\/(\d+)$/);
      if (srvMatch) {
        const id = Number(srvMatch[1]);
        if (request.method === 'PUT') {
          const body = await request.json().catch(() => null);
          if (!body || typeof body !== 'object') {
            return jsonResponse(request, { error: 'Corpo inválido.' }, 400);
          }
          const srv = normalizeServicoForStorage({ ...body, id });
          await buildServicoUpsertStmt(env.DB, srv).run();
          return jsonResponse(request, { ok: true, servico: srv });
        }
        if (request.method === 'DELETE') {
          await env.DB.batch([
            env.DB.prepare('DELETE FROM servicos WHERE id = ?').bind(id),
            env.DB.prepare('DELETE FROM fichas WHERE service_id = ?').bind(id),
          ]);
          return jsonResponse(request, { ok: true });
        }
      }

      if (request.method === 'PUT' && path === '/api/clientes-obs') {
        const body = await request.json().catch(() => null);
        const clientKey = clip(body?.clientKey, 300);
        if (!clientKey) {
          return jsonResponse(request, { error: 'clientKey obrigatório.' }, 400);
        }
        const note = clip(body?.note, 3000);
        await env.DB.prepare(
          `INSERT INTO clientes_obs (client_key, note, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(client_key) DO UPDATE SET note = excluded.note, updated_at = excluded.updated_at`,
        )
          .bind(clientKey, note, Date.now())
          .run();
        return jsonResponse(request, { ok: true });
      }

      if (request.method === 'PUT' && path === '/api/tasks') {
        const body = await request.json().catch(() => null);
        const tasks = body?.tasks;
        if (!tasks || typeof tasks !== 'object') {
          return jsonResponse(request, { error: 'Objeto tasks obrigatório.' }, 400);
        }
        const stmts = [env.DB.prepare('DELETE FROM tasks')];
        const now = Date.now();
        for (const prio of ['alta', 'media', 'baixa']) {
          for (const item of Array.isArray(tasks[prio]) ? tasks[prio] : []) {
            const tid = toPositiveId(item?.id);
            const texto = clip(item?.texto, 300);
            if (!texto) continue;
            stmts.push(
              env.DB.prepare(
                'INSERT OR REPLACE INTO tasks (id, priority, texto, feito, updated_at) VALUES (?, ?, ?, ?, ?)',
              ).bind(tid, prio, texto, item?.feito ? 1 : 0, now),
            );
          }
        }
        await runBatched(env.DB, stmts, 40);
        return jsonResponse(request, { ok: true });
      }

      if (request.method === 'PUT' && path === '/api/settings') {
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object') {
          return jsonResponse(request, { error: 'Configurações inválidas.' }, 400);
        }
        const cleanSettings = {
          defaultDiaria: toNum(body.defaultDiaria, 0, 100000),
          defaultPetloveTaxa: toNum(body.defaultPetloveTaxa, 0, 100),
          defaultTipoServico: body.defaultTipoServico === 'petlove' ? 'petlove' : 'particular',
          lockEnabled: Boolean(body.lockEnabled),
          passcodeHash: clip(body.passcodeHash, 128),
        };
        await env.DB.prepare(
          `INSERT INTO app_settings (key, value_json, updated_at) VALUES ('app', ?, ?)
           ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
        )
          .bind(JSON.stringify(cleanSettings), Date.now())
          .run();
        return jsonResponse(request, { ok: true, settings: cleanSettings });
      }

      if (request.method === 'PUT' && path === '/api/staff') {
        if (!authUser.isOwner) {
          return jsonResponse(
            request,
            { error: `Somente ${OWNER_ADMIN_EMAIL} pode alterar a equipe autorizada.` },
            403,
          );
        }
        const body = await request.json().catch(() => null);
        const rawList = Array.isArray(body?.emails) ? body.emails : [];
        const cleanEmails = Array.from(
          new Set(
            rawList
              .map((e) => clip(e, 160).toLowerCase())
              .filter((e) => e.includes('@') && e !== OWNER_ADMIN_EMAIL.toLowerCase()),
          ),
        ).slice(0, 20);

        const stmts = [env.DB.prepare('DELETE FROM staff_emails')];
        const now = Date.now();
        for (const email of cleanEmails) {
          stmts.push(
            env.DB.prepare('INSERT INTO staff_emails (email, added_by, created_at) VALUES (?, ?, ?)').bind(
              email,
              authUser.email,
              now,
            ),
          );
        }
        await runBatched(env.DB, stmts, 40);
        return jsonResponse(request, { ok: true, staffEmails: cleanEmails });
      }

      if (request.method === 'POST' && path === '/api/migrate') {
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== 'object') {
          return jsonResponse(request, { error: 'Payload de migração inválido.' }, 400);
        }
        const stmts = [];
        let fichasCount = 0;
        let servicosCount = 0;
        let obsCount = 0;
        let tasksCount = 0;

        for (const rawF of Array.isArray(body.fichas) ? body.fichas : []) {
          if (!rawF || typeof rawF !== 'object') continue;
          const f = normalizeFichaForStorage(rawF, { clientCreate: false });
          stmts.push(buildFichaUpsertStmt(env.DB, f));
          fichasCount++;
        }

        for (const rawS of Array.isArray(body.servicos) ? body.servicos : []) {
          if (!rawS || typeof rawS !== 'object') continue;
          const s = normalizeServicoForStorage(rawS);
          stmts.push(buildServicoUpsertStmt(env.DB, s));
          servicosCount++;
        }

        if (body.clientesObs && typeof body.clientesObs === 'object') {
          const now = Date.now();
          for (const [k, note] of Object.entries(body.clientesObs)) {
            const cleanKey = clip(k, 300);
            if (!cleanKey) continue;
            stmts.push(
              env.DB.prepare(
                `INSERT INTO clientes_obs (client_key, note, updated_at) VALUES (?, ?, ?)
                 ON CONFLICT(client_key) DO UPDATE SET note = excluded.note, updated_at = excluded.updated_at`,
              ).bind(cleanKey, clip(note, 3000), now),
            );
            obsCount++;
          }
        }

        if (body.tasks && typeof body.tasks === 'object') {
          const now = Date.now();
          for (const prio of ['alta', 'media', 'baixa']) {
            for (const item of Array.isArray(body.tasks[prio]) ? body.tasks[prio] : []) {
              const tid = toPositiveId(item?.id);
              const texto = clip(item?.texto, 300);
              if (!texto) continue;
              stmts.push(
                env.DB.prepare(
                  `INSERT INTO tasks (id, priority, texto, feito, updated_at) VALUES (?, ?, ?, ?, ?)
                   ON CONFLICT(id) DO UPDATE SET priority = excluded.priority, texto = excluded.texto, feito = excluded.feito, updated_at = excluded.updated_at`,
                ).bind(tid, prio, texto, item?.feito ? 1 : 0, now),
              );
              tasksCount++;
            }
          }
        }

        await runBatched(env.DB, stmts, 40);
        return jsonResponse(request, {
          ok: true,
          count: stmts.length,
          imported: { fichas: fichasCount, servicos: servicosCount, obs: obsCount, tasks: tasksCount },
        });
      }

      return jsonResponse(request, { error: 'Rota não encontrada.' }, 404);
    } catch (err) {
      const status = Number(err?.status) || 500;
      return jsonResponse(
        request,
        {
          error: err instanceof Error ? err.message : 'Erro interno no Worker.',
          code: err?.code || undefined,
          email: err?.email || undefined,
        },
        status,
      );
    }
  },
};
