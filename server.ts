import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BIN_ID_REGEX = /^[a-zA-Z0-9_-]{10,64}$/;
const JSONBIN_BASE = 'https://api.jsonbin.io/v3/b';

function describeJsonBinError(status: number, bodyText: string): string {
  if (status === 400) return 'Requisição inválida ao JSONBin. Verifique o formato do JSON ou o Bin ID.';
  if (status === 401) return 'Chave não autorizada (401). Confira a Master Key ou Access Key.';
  if (status === 403) return 'Acesso negado (403). A chave não tem permissão ou o limite gratuito (100 KB) foi atingido.';
  if (status === 404) return 'Cofre não encontrado (404). Verifique se o Bin ID está correto.';
  if (status === 413) return 'Os dados excederam o limite de tamanho permitido pelo JSONBin.';
  if (status === 429) return 'Muitas requisições seguidas (429). Aguarde alguns segundos e tente novamente.';
  const clean = bodyText.replace(/<[^>]+>/g, ' ').trim().slice(0, 120);
  return `Erro HTTP ${status} no JSONBin${clean ? `: ${clean}` : ''}`;
}

async function fetchJsonBinWithRetry(
  url: string,
  init: RequestInit,
  retries = 2,
  timeoutMs = 15000,
): Promise<globalThis.Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);
      if (response.status >= 500 && attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
        continue;
      }
      return response;
    } catch (err) {
      clearTimeout(timer);
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
  }
  throw lastError;
}

function extractAuthHeaders(req: Request): Record<string, string> | null {
  const masterKey = req.header('x-master-key')?.trim();
  const accessKey = req.header('x-access-key')?.trim();
  const envKey = process.env.JSONBIN_API_KEY?.trim();
  const keyType = req.header('x-key-type')?.trim();

  if (accessKey) {
    return { 'X-Access-Key': accessKey };
  }
  if (masterKey) {
    return keyType === 'access' ? { 'X-Access-Key': masterKey } : { 'X-Master-Key': masterKey };
  }
  if (envKey) {
    return { 'X-Master-Key': envKey };
  }
  return null;
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const envConfigured = Boolean(process.env.JSONBIN_BIN_ID?.trim() && process.env.JSONBIN_API_KEY?.trim());
    res.json({ ok: true, proxy: 'jsonbin', envConfigured });
  });

  app.get(['/api/jsonbin', '/api/jsonbin/:binId'], async (req: Request, res: Response) => {
    const binId = String(req.params.binId || '').trim() || process.env.JSONBIN_BIN_ID?.trim() || '';
    if (!BIN_ID_REGEX.test(binId)) {
      res.status(400).json({ error: 'Bin ID inválido. Use apenas letras, números, hífens ou sublinhados.' });
      return;
    }

    const authHeaders = extractAuthHeaders(req);
    if (!authHeaders) {
      res.status(400).json({ error: 'Informe a Master Key ou Access Key nas configurações antes de sincronizar.' });
      return;
    }

    try {
      const targetUrl = `${JSONBIN_BASE}/${encodeURIComponent(binId)}/latest`;
      const upstream = await fetchJsonBinWithRetry(targetUrl, {
        method: 'GET',
        headers: {
          ...authHeaders,
          Accept: 'application/json',
        },
      });

      const text = await upstream.text();
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: describeJsonBinError(upstream.status, text) });
        return;
      }

      const parsed = JSON.parse(text);
      const record = parsed && typeof parsed === 'object' && 'record' in parsed ? parsed.record : parsed;
      res.json({ ok: true, record, bytes: Buffer.byteLength(text, 'utf8') });
    } catch (err) {
      const message =
        err instanceof Error && err.name === 'AbortError'
          ? 'Tempo esgotado ao conectar com o JSONBin. Verifique sua internet.'
          : err instanceof Error
            ? `Falha de conexão com o JSONBin: ${err.message}`
            : 'Falha desconhecida ao conectar com o JSONBin.';
      res.status(502).json({ error: message });
    }
  });

  app.put(['/api/jsonbin', '/api/jsonbin/:binId'], async (req: Request, res: Response) => {
    const binId = String(req.params.binId || '').trim() || process.env.JSONBIN_BIN_ID?.trim() || '';
    if (!BIN_ID_REGEX.test(binId)) {
      res.status(400).json({ error: 'Bin ID inválido. Use apenas letras, números, hífens ou sublinhados.' });
      return;
    }

    const authHeaders = extractAuthHeaders(req);
    if (!authHeaders) {
      res.status(400).json({ error: 'Informe a Master Key ou Access Key nas configurações antes de enviar.' });
      return;
    }

    const body = req.body;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Corpo JSON inválido para gravação.' });
      return;
    }

    const serialized = JSON.stringify(body);
    const bytes = Buffer.byteLength(serialized, 'utf8');

    try {
      const targetUrl = `${JSONBIN_BASE}/${encodeURIComponent(binId)}`;
      const upstream = await fetchJsonBinWithRetry(targetUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders,
        },
        body: serialized,
      });

      const text = await upstream.text();
      if (!upstream.ok) {
        res.status(upstream.status).json({ error: describeJsonBinError(upstream.status, text), bytes });
        return;
      }

      res.json({ ok: true, bytes });
    } catch (err) {
      const message =
        err instanceof Error && err.name === 'AbortError'
          ? 'Tempo esgotado ao enviar dados para o JSONBin.'
          : err instanceof Error
            ? `Falha de conexão ao enviar: ${err.message}`
            : 'Falha desconhecida ao enviar para o JSONBin.';
      res.status(502).json({ error: message, bytes });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Lar Casal Pet server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
