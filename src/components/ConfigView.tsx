import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileCode2,
  Lock,
  LogOut,
  Plus,
  Save,
  Server,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import firestoreRulesRaw from '../../firestore.rules?raw';
import workerJsRaw from '../../cloudflare/worker.js?raw';
import schemaSqlRaw from '../../cloudflare/schema.sql?raw';
import seedSqlRaw from '../../cloudflare/seed.sql?raw';
import wranglerTomlRaw from '../../cloudflare/wrangler.toml?raw';
import { OWNER_ADMIN_EMAIL, firebaseConfig } from '../firebase';
import type { AppConfig, ContractType, SyncStatus } from '../types';
import {
  repairLegacyFirestoreRecords,
  runFirebaseDiagnostic,
  type FirebaseDiagnosticReport,
} from '../utils/firestoreSync';
import { fmt } from '../utils/petHelpers';
import { generateStandaloneHtml } from '../utils/standaloneHtml';
import {
  getLocalStorageUsage,
  hashPasscode,
  loadClientesObsLocal,
  loadFichasLocal,
  loadServicosLocal,
} from '../utils/storageSync';

interface ConfigViewProps {
  config: AppConfig;
  activeWorkerUrl: string;
  syncStatus: SyncStatus;
  userEmail: string;
  userUid?: string;
  staffEmails: string[];
  fichasCount: number;
  servicosCount: number;
  onSaveConfig: (next: AppConfig) => void;
  onConnectCloudflareWorker: (url: string) => Promise<void>;
  onSaveStaffEmails: (emails: string[]) => Promise<void>;
  onMigrateBundledSeed: () => Promise<void>;
  onMigrateLocalToCloud: () => Promise<void>;
  onImportJsonBin: (urlOrBinId: string, apiKey: string, keyType: 'master' | 'access') => Promise<void>;
  onImportRawJson: (rawText: string) => Promise<void>;
  onExportJson: () => void;
  onRestoreJson: (file: File) => void;
  onClearLocalCache: () => void;
  onLogout: () => void;
  onToast: (msg: string) => void;
}

function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const ConfigView: React.FC<ConfigViewProps> = ({
  config,
  activeWorkerUrl,
  syncStatus,
  userEmail,
  userUid,
  staffEmails,
  fichasCount,
  servicosCount,
  onSaveConfig,
  onConnectCloudflareWorker,
  onSaveStaffEmails,
  onMigrateBundledSeed,
  onMigrateLocalToCloud,
  onImportJsonBin,
  onImportRawJson,
  onExportJson,
  onRestoreJson,
  onClearLocalCache,
  onLogout,
  onToast,
}) => {
  const [defaultDiaria, setDefaultDiaria] = useState(String(config.defaultDiaria));
  const [defaultPetloveTaxa, setDefaultPetloveTaxa] = useState(String(config.defaultPetloveTaxa ?? 25));
  const [defaultTipoServico, setDefaultTipoServico] = useState<ContractType>(config.defaultTipoServico);
  const [lockEnabled, setLockEnabled] = useState(config.lockEnabled);
  const [newPasscode, setNewPasscode] = useState('');
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [savingStaff, setSavingStaff] = useState(false);
  const [migratingLocal, setMigratingLocal] = useState(false);
  const [migratingSeed, setMigratingSeed] = useState(false);
  const [workerUrlInput, setWorkerUrlInput] = useState(activeWorkerUrl);
  const [connectingWorker, setConnectingWorker] = useState(false);
  const [workerFeedback, setWorkerFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [jsonBinUrl, setJsonBinUrl] = useState('https://api.jsonbin.io/v3/b/6ad90c38ffd5d1605380856a');
  const [jsonBinKey, setJsonBinKey] = useState('');
  const [jsonBinKeyType, setJsonBinKeyType] = useState<'master' | 'access'>('master');
  const [importingJsonBin, setImportingJsonBin] = useState(false);
  const [rawJsonInput, setRawJsonInput] = useState('');
  const [importingRawJson, setImportingRawJson] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [runningDiag, setRunningDiag] = useState(false);
  const [diagReport, setDiagReport] = useState<FirebaseDiagnosticReport | null>(null);
  const [repairingDocs, setRepairingDocs] = useState(false);
  const [repairFeedback, setRepairFeedback] = useState<{
    kind: 'ok' | 'err';
    text: string;
    failed?: Array<{ path: string; error: string }>;
  } | null>(null);

  const backupInputRef = useRef<HTMLInputElement>(null);
  const storage = getLocalStorageUsage();

  useEffect(() => {
    setWorkerUrlInput(activeWorkerUrl);
  }, [activeWorkerUrl]);

  const localCounts = useMemo(() => {
    const f = loadFichasLocal().length;
    const s = loadServicosLocal().length;
    const o = Object.keys(loadClientesObsLocal()).length;
    return { fichas: f, servicos: s, obs: o, total: f + s + o };
  }, []);

  const isOwner = userEmail.trim().toLowerCase() === OWNER_ADMIN_EMAIL.toLowerCase();
  const isCloudflareActive = Boolean(activeWorkerUrl);
  const destinationLabel = isCloudflareActive ? 'Cloudflare D1' : 'Firebase';

  const clientFormUrl = useMemo(() => {
    if (typeof window === 'undefined') return '?ficha=1';
    const base = `${window.location.origin}/?ficha=1`;
    return activeWorkerUrl ? `${base}&worker=${encodeURIComponent(activeWorkerUrl)}` : base;
  }, [activeWorkerUrl]);

  const diariaNum = Math.max(0, parseFloat(defaultDiaria) || 65);
  const taxaNum = Math.min(100, Math.max(0, parseFloat(defaultPetloveTaxa) || 0));
  const previewBruto = diariaNum * 3;
  const previewTaxa = previewBruto * (taxaNum / 100);
  const previewLiquidoPL = Math.max(0, previewBruto - previewTaxa);

  const wranglerCommands = [
    '# wrangler.toml já configurado com lar-casal-pet-db (d42638da-2f08-4c76-98e9-c892ba24fbde)',
    'npx wrangler d1 execute lar-casal-pet-db --remote --file=schema.sql',
    'npx wrangler d1 execute lar-casal-pet-db --remote --file=seed.sql',
    'npx wrangler deploy',
  ].join('\n');

  const buildNextConfig = async (): Promise<AppConfig> => {
    const trimmedPass = newPasscode.trim();
    const passcodeHash = trimmedPass ? await hashPasscode(trimmedPass) : config.passcodeHash;
    return {
      ...config,
      defaultDiaria: diariaNum,
      defaultPetloveTaxa: taxaNum,
      defaultTipoServico,
      lockEnabled: lockEnabled && Boolean(passcodeHash),
      passcodeHash,
    };
  };

  const handleSave = async () => {
    if (lockEnabled && !newPasscode.trim() && !config.passcodeHash) {
      onToast('Defina uma senha antes de ativar o bloqueio.');
      return;
    }
    const next = await buildNextConfig();
    onSaveConfig(next);
    setNewPasscode('');
    onToast('Configurações salvas na nuvem!');
  };

  const handleCopyClientLink = async () => {
    try {
      await navigator.clipboard.writeText(clientFormUrl);
      onToast('Link da Ficha do Cliente copiado!');
    } catch {
      onToast('Não foi possível copiar automaticamente.');
    }
  };

  const handleCopyWhatsAppInvite = async () => {
    const text = `Olá! 🐾 Para agilizar o atendimento no *Lar Casal Pet*, preencha a fichinha do seu pet neste link:\n\n${clientFormUrl}\n\nAssim que enviar, ela já entra direto no nosso sistema!`;
    try {
      await navigator.clipboard.writeText(text);
      onToast('Convite para WhatsApp copiado!');
    } catch {
      onToast('Não foi possível copiar automaticamente.');
    }
  };

  const handleAddStaffEmail = async () => {
    const normalized = newStaffEmail.trim().toLowerCase();
    if (!normalized || !normalized.includes('@')) {
      onToast('Digite um e-mail Google válido.');
      return;
    }
    if (normalized === OWNER_ADMIN_EMAIL.toLowerCase()) {
      onToast('O e-mail principal já possui acesso total.');
      return;
    }
    if (staffEmails.includes(normalized)) {
      onToast('Este e-mail já está autorizado.');
      return;
    }
    setSavingStaff(true);
    try {
      await onSaveStaffEmails([...staffEmails, normalized]);
      setNewStaffEmail('');
    } finally {
      setSavingStaff(false);
    }
  };

  const handleRemoveStaffEmail = async (email: string) => {
    setSavingStaff(true);
    try {
      await onSaveStaffEmails(staffEmails.filter((e) => e !== email));
    } finally {
      setSavingStaff(false);
    }
  };

  const handleConnectWorker = async () => {
    setWorkerFeedback(null);
    setConnectingWorker(true);
    try {
      await onConnectCloudflareWorker(workerUrlInput);
      setWorkerFeedback({
        kind: 'ok',
        text: workerUrlInput.trim()
          ? 'Worker Cloudflare + D1 conectado e validado com sua conta Google!'
          : 'Modo Firebase restaurado neste navegador.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível validar o Worker Cloudflare.';
      setWorkerFeedback({ kind: 'err', text: msg });
      onToast(msg);
    } finally {
      setConnectingWorker(false);
    }
  };

  const handleDisconnectWorker = async () => {
    setWorkerFeedback(null);
    setConnectingWorker(true);
    try {
      await onConnectCloudflareWorker('');
      setWorkerUrlInput('');
      setWorkerFeedback({ kind: 'ok', text: 'Conectado novamente ao Firebase.' });
    } finally {
      setConnectingWorker(false);
    }
  };

  const handleDownloadClientFormHtml = async () => {
    try {
      const res = await fetch('/assets/aistudio/index_b13f0161.html', { cache: 'no-store' });
      if (!res.ok) throw new Error('Arquivo base não encontrado.');
      const rawHtml = await res.text();
      const safeWorker = (activeWorkerUrl || '').replace(/['"\\]/g, '');
      const html = rawHtml.replace(/__CLOUDFLARE_WORKER_URL__/g, safeWorker);
      downloadTextFile(
        `ficha-cliente-lar-casal-pet-${new Date().toISOString().slice(0, 10)}.html`,
        html,
        'text/html;charset=utf-8',
      );
      onToast(
        activeWorkerUrl
          ? 'Ficha do Cliente (.html) baixada já conectada ao seu Worker Cloudflare!'
          : 'Ficha do Cliente (.html) baixada!',
      );
    } catch {
      onToast('Não foi possível gerar o HTML da ficha do cliente.');
    }
  };

  const handleDownloadPortalHtml = async () => {
    const current = await buildNextConfig();
    const withWorker = { ...current, workerApiUrl: activeWorkerUrl };
    onSaveConfig(withWorker);
    const html = generateStandaloneHtml(withWorker);
    downloadTextFile(
      `lar-casal-pet-portal-${new Date().toISOString().slice(0, 10)}.html`,
      html,
      'text/html;charset=utf-8',
    );
    onToast(
      activeWorkerUrl
        ? 'Portal Único (.html) baixado já apontando para o Worker Cloudflare!'
        : 'Portal HTML único baixado!',
    );
  };

  const handleCopyWranglerCommands = async () => {
    try {
      await navigator.clipboard.writeText(wranglerCommands);
      onToast('Comandos Wrangler copiados!');
    } catch {
      onToast('Não foi possível copiar os comandos.');
    }
  };

  const handleRunMigrateBundledSeed = async () => {
    setImportFeedback(null);
    setMigratingSeed(true);
    try {
      await onMigrateBundledSeed();
      setImportFeedback({
        kind: 'ok',
        text: `Base pronta do JSONBin (51 fichas e 10 serviços) gravada no ${destinationLabel} com sucesso!`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao migrar a base pronta.';
      setImportFeedback({ kind: 'err', text: msg });
      onToast(msg);
    } finally {
      setMigratingSeed(false);
    }
  };

  const handleRunImportJsonBin = async () => {
    setImportFeedback(null);
    setImportingJsonBin(true);
    try {
      await onImportJsonBin(jsonBinUrl, jsonBinKey, jsonBinKeyType);
      setImportFeedback({
        kind: 'ok',
        text: `Dados importados e salvos no ${destinationLabel} com sucesso!`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao puxar dados do JSONBin.';
      setImportFeedback({ kind: 'err', text: msg });
      onToast(msg);
    } finally {
      setImportingJsonBin(false);
    }
  };

  const handleRunImportRawJson = async () => {
    setImportFeedback(null);
    setImportingRawJson(true);
    try {
      await onImportRawJson(rawJsonInput);
      setRawJsonInput('');
      setImportFeedback({
        kind: 'ok',
        text: `JSON importado e sincronizado no ${destinationLabel} com sucesso!`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'JSON inválido.';
      setImportFeedback({ kind: 'err', text: msg });
      onToast(msg);
    } finally {
      setImportingRawJson(false);
    }
  };

  const handleRunDiagnostic = async () => {
    setRunningDiag(true);
    setRepairFeedback(null);
    try {
      const report = await runFirebaseDiagnostic(userUid);
      setDiagReport(report);
      const hasErrors = report.checks.some((c) => c.status === 'error');
      onToast(hasErrors ? 'Diagnóstico encontrou pendências no Firebase.' : 'Diagnóstico Firebase concluído!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível executar o diagnóstico.';
      onToast(msg);
    } finally {
      setRunningDiag(false);
    }
  };

  const handleRepairLegacyRecords = async () => {
    setRepairingDocs(true);
    setRepairFeedback(null);
    try {
      const res = await repairLegacyFirestoreRecords(userUid);
      if (res.failed.length > 0) {
        setRepairFeedback({
          kind: 'err',
          text: `${res.repairedFichas} ficha(s) e ${res.repairedServicos} serviço(s) reparados, mas ${res.failed.length} documento(s) falharam.`,
          failed: res.failed,
        });
        onToast('Reparo concluído com algumas falhas.');
      } else if (res.repairedFichas === 0 && res.repairedServicos === 0) {
        setRepairFeedback({
          kind: 'ok',
          text: `${res.checkedFichas} ficha(s) e ${res.checkedServicos} serviço(s) verificados — todos já estavam normalizados.`,
        });
        onToast('Todos os registros já estão normalizados!');
      } else {
        setRepairFeedback({
          kind: 'ok',
          text: `Reparo concluído: ${res.repairedFichas} ficha(s) e ${res.repairedServicos} serviço(s) normalizados no servidor.`,
        });
        onToast('Registros legados reparados com sucesso!');
      }
      const refreshed = await runFirebaseDiagnostic(userUid);
      setDiagReport(refreshed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao reparar registros no servidor.';
      setRepairFeedback({ kind: 'err', text: msg });
      onToast(msg);
    } finally {
      setRepairingDocs(false);
    }
  };

  const handleCopyFirestoreRules = async () => {
    try {
      await navigator.clipboard.writeText(firestoreRulesRaw);
      onToast('Regras atualizadas (firestore.rules) copiadas!');
    } catch {
      onToast('Não foi possível copiar automaticamente.');
    }
  };

  const localPct = Math.min(100, Math.round((storage.mb / 5) * 100));

  return (
    <div className="space-y-5">
      <section className="boutique-card overflow-hidden">
        <div className="boutique-cfg-header flex flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E6DFD5] bg-white text-[#D36F44]">
              <Cloud className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold text-[#3D2618]">
                {isCloudflareActive ? 'Nuvem Cloudflare (Worker + D1)' : 'Banco na Nuvem (Cloudflare D1 / Firebase)'}
              </h2>
              <p className="text-xs text-[#7A6052]">
                {isCloudflareActive
                  ? 'Dados armazenados no banco D1 do Cloudflare com autorização Google.'
                  : 'Conecte seu Worker Cloudflare D1 abaixo ou use o Firebase enquanto publica no Cloudflare.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E6DFD5] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#3D2618] hover:border-[#C0392B] hover:text-[#C0392B]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sair ({userEmail})
          </button>
        </div>

        <div className="space-y-4 p-6">
          <div
            className={`rounded-xl border px-4 py-3 text-sm ${
              syncStatus.state === 'error'
                ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                : 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
            }`}
          >
            <div className="font-semibold">{syncStatus.message}</div>
            <div className="mt-1 text-xs opacity-85 tabular-nums">
              {fichasCount} ficha(s) · {servicosCount} serviço(s) na nuvem
              {syncStatus.lastSyncedAt ? ` · Atualizado às ${syncStatus.lastSyncedAt}` : ''}
            </div>
          </div>

          <div className="rounded-2xl border border-[#D36F44]/40 bg-[#FFF8F3] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#D36F44]">
                <Server className="h-4 w-4" />
                Conectar API Cloudflare (Worker + Banco D1)
              </div>
              {isCloudflareActive && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-[#ECFDF5] px-2.5 py-1 text-[11px] font-bold text-[#065F46]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Ativo no Cloudflare D1
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-[#7A6052]">
              Banco D1 vinculado: <code className="rounded bg-white px-1 font-semibold text-[#3D2618]">lar-casal-pet-db</code> (ID <code className="rounded bg-white px-1">d42638da-2f08-4c76-98e9-c892ba24fbde</code>). Após rodar <code className="rounded bg-white px-1">npx wrangler deploy</code>, cole aqui a URL <code className="rounded bg-white px-1">https://...workers.dev</code> do Worker.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <input
                type="url"
                value={workerUrlInput}
                onChange={(e) => setWorkerUrlInput(e.target.value)}
                placeholder="https://larcasalpet-api.seu-subdominio.workers.dev"
                className="min-h-[42px] flex-1 rounded-xl border border-[#E6DFD5] bg-white px-3.5 font-mono text-xs text-[#3D2618] outline-none focus:border-[#D36F44]"
              />
              <button
                type="button"
                disabled={connectingWorker}
                onClick={() => void handleConnectWorker()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#D36F44] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                <Cloud className="h-3.5 w-3.5" />
                {connectingWorker ? 'Validando...' : 'Conectar Worker Cloudflare'}
              </button>
              {isCloudflareActive && (
                <button
                  type="button"
                  disabled={connectingWorker}
                  onClick={() => void handleDisconnectWorker()}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#E6DFD5] bg-white px-3.5 py-2 text-xs font-semibold text-[#3D2618] hover:border-[#C0392B] hover:text-[#C0392B]"
                >
                  Voltar para Firebase
                </button>
              )}
            </div>
            {workerFeedback && (
              <div
                className={`mt-2.5 rounded-xl border px-3 py-2 text-xs font-medium ${
                  workerFeedback.kind === 'ok'
                    ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                    : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                }`}
              >
                {workerFeedback.text}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-[#E6DFD5] bg-[#F8F3ED] p-4">
            <div className="text-xs font-bold uppercase tracking-wider text-[#D36F44]">
              Link Público da Ficha do Cliente
            </div>
            <p className="mt-1 text-xs text-[#7A6052]">
              Envie este link para o tutor preencher os dados do pet. Ao enviar, a ficha aparece instantaneamente na aba{' '}
              <strong>Fichas</strong> do Portal.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <input
                type="text"
                readOnly
                value={clientFormUrl}
                onClick={(e) => e.currentTarget.select()}
                className="min-h-[42px] flex-1 rounded-xl border border-[#E6DFD5] bg-white px-3 font-mono text-xs text-[#3D2618] outline-none"
              />
              <button
                type="button"
                onClick={handleCopyClientLink}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#3D2618] px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
              >
                <Copy className="h-3.5 w-3.5" />
                Copiar Link
              </button>
              <button
                type="button"
                onClick={handleCopyWhatsAppInvite}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#1E7E48] px-4 py-2 text-xs font-semibold text-white hover:opacity-90"
              >
                <Copy className="h-3.5 w-3.5" />
                Convite WhatsApp
              </button>
              <a
                href={activeWorkerUrl ? `?ficha=1&worker=${encodeURIComponent(activeWorkerUrl)}` : '?ficha=1'}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#E6DFD5] bg-white px-3.5 py-2 text-xs font-semibold text-[#3D2618] hover:border-[#D36F44]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                Visualizar
              </a>
            </div>
          </div>
        </div>
      </section>

      <section className="boutique-card overflow-hidden">
        <div className="boutique-cfg-header flex flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E6DFD5] bg-white text-[#D36F44]">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold text-[#3D2618]">
                Diagnóstico &amp; Reparo Firebase
              </h2>
              <p className="text-xs text-[#7A6052] tabular-nums">
                Projeto {firebaseConfig.projectId} · Banco {firebaseConfig.firestoreDatabaseId}
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-4 p-6">
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={runningDiag}
              onClick={() => void handleRunDiagnostic()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#3D2618] px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Activity className="h-4 w-4" />
              {runningDiag ? 'Diagnosticando...' : 'Executar Diagnóstico'}
            </button>
            <button
              type="button"
              disabled={repairingDocs}
              onClick={() => void handleRepairLegacyRecords()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#D36F44] px-4 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Wrench className="h-4 w-4" />
              {repairingDocs ? 'Reparando registros...' : 'Reparar Fichas e Serviços'}
            </button>
            <button
              type="button"
              onClick={() => void handleCopyFirestoreRules()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-4 py-2 text-xs font-semibold text-[#3D2618] transition-colors hover:border-[#D36F44] whitespace-nowrap shrink-0"
            >
              <Copy className="h-4 w-4" />
              Copiar Regras (firestore.rules)
            </button>
          </div>

          <div className="text-xs leading-relaxed text-[#7A6052]">
            A sonda executa etapas separadas (<span className="font-mono text-[#3D2618]">create</span>, <span className="font-mono text-[#3D2618]">get</span>, <span className="font-mono text-[#3D2618]">updateDoc</span> e <span className="font-mono text-[#3D2618]">setDoc</span>) para confirmar exatamente onde o servidor respondeu e validar atualizações de checkout e pagamentos.
          </div>

          {diagReport && (
            <div className="overflow-hidden rounded-xl border border-[#E6DFD5] bg-[#F8F3ED]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DFD5] bg-white px-4 py-2.5 text-xs text-[#7A6052] tabular-nums">
                <span className="font-semibold text-[#3D2618]">Resultado da verificação por etapa</span>
                <span>
                  {diagReport.userEmail || 'Sem sessão'} · {diagReport.ranAt}
                </span>
              </div>
              <div className="divide-y divide-[#E6DFD5]">
                {diagReport.checks.map((item) => (
                  <div key={item.id} className="flex items-start justify-between gap-4 px-4 py-3 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-[#3D2618]">{item.label}</div>
                      <div className="mt-0.5 break-words leading-relaxed text-[#7A6052]">{item.detail}</div>
                    </div>
                    <div
                      className={`inline-flex shrink-0 items-center gap-1.5 font-semibold whitespace-nowrap ${
                        item.status === 'ok'
                          ? 'text-[#1E7E48]'
                          : item.status === 'warn'
                            ? 'text-[#B45309]'
                            : 'text-[#C0392B]'
                      }`}
                    >
                      {item.status === 'ok' && <CheckCircle2 className="h-4 w-4" />}
                      {item.status === 'warn' && <AlertTriangle className="h-4 w-4" />}
                      {item.status === 'error' && <XCircle className="h-4 w-4" />}
                      <span>
                        {item.status === 'ok' ? 'OK' : item.status === 'warn' ? 'Atenção' : 'Erro'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {diagReport && !diagReport.rulesOutOfSyncSuspected && diagReport.checks.some((c) => c.id === 'probe-update-doc' && c.status === 'ok') && (
            <div className="rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-xs leading-relaxed text-[#065F46]">
              <div className="flex items-center gap-1.5 font-bold">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Atualização direcionada de Checkout e edição validada com sucesso</span>
              </div>
              <p className="mt-1">
                As etapas de leitura, criação e atualização via <strong className="font-mono">updateDoc</strong> passaram no banco{' '}
                <strong className="font-mono">{diagReport.databaseId}</strong>. Se ainda houver fichas antigas pendentes na auditoria, clique em{' '}
                <strong>Reparar Fichas e Serviços</strong> acima.
              </p>
            </div>
          )}

          {diagReport?.rulesOutOfSyncSuspected && (
            <div className="space-y-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3.5 text-xs leading-relaxed text-[#991B1B]">
              <div className="flex items-center gap-1.5 font-bold">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Regras publicadas no banco estão dessincronizadas com o esquema de Fichas</span>
              </div>
              <p>
                A leitura (<strong className="font-mono">get</strong>) e a gravação em{' '}
                <strong className="font-mono">tasks</strong> passaram — isso confirma que sua conta Google tem acesso
                de administrador, mas as regras atualmente publicadas no banco{' '}
                <strong className="font-mono">{diagReport.databaseId}</strong> ainda não correspondem à versão atual do{' '}
                <strong className="font-mono">firestore.rules</strong> do sistema.
              </p>
              <ol className="list-decimal space-y-1 pl-4">
                <li>Clique em <strong>Copiar Regras (firestore.rules)</strong> abaixo.</li>
                <li>Abra o link direto das Regras do banco nomeado no Firebase Console.</li>
                <li>Selecione todo o texto existente (<strong className="font-mono">Ctrl+A</strong>), cole o novo (<strong className="font-mono">Ctrl+V</strong>) e clique em <strong>Publicar</strong>.</li>
              </ol>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleCopyFirestoreRules()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#991B1B] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copiar Regras Atualizadas
                </button>
                <a
                  href={`https://console.firebase.google.com/project/${diagReport.projectId}/firestore/databases/${diagReport.databaseId}/rules`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#FCA5A5] bg-white px-3 py-1.5 text-xs font-semibold text-[#991B1B] hover:bg-[#FEE2E2]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Abrir Regras do Banco no Firebase Console
                </a>
              </div>
            </div>
          )}

          {diagReport && diagReport.legacyIssues.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-[#FDE68A] bg-[#FFFBEB] text-xs text-[#92400E]">
              <div className="border-b border-[#FDE68A] px-4 py-2.5 font-bold tabular-nums">
                Registros que precisam de normalização ({diagReport.legacyIssues.length})
              </div>
              <div className="divide-y divide-[#FDE68A]/70">
                {diagReport.legacyIssues.slice(0, 12).map((issue) => (
                  <div key={`${issue.collection}/${issue.docId}`} className="px-4 py-2.5">
                    <div className="font-semibold text-[#3D2618]">
                      {issue.name} <span className="font-mono text-[11px] font-normal text-[#7A6052]">· {issue.collection}/{issue.docId}</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#92400E]">{issue.reasons.join(' · ')}</div>
                  </div>
                ))}
                {diagReport.legacyIssues.length > 12 && (
                  <div className="px-4 py-2 text-[11px] font-medium tabular-nums">
                    + {diagReport.legacyIssues.length - 12} outro(s) registro(s). Clique em &ldquo;Reparar Fichas e Serviços&rdquo; acima.
                  </div>
                )}
              </div>
            </div>
          )}

          {repairFeedback && (
            <div
              className={`rounded-xl border px-4 py-3 text-xs leading-relaxed ${
                repairFeedback.kind === 'ok'
                  ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                  : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
              }`}
            >
              <div className="font-semibold">{repairFeedback.text}</div>
              {repairFeedback.failed && repairFeedback.failed.length > 0 && (
                <ul className="mt-1.5 space-y-1 font-mono text-[11px]">
                  {repairFeedback.failed.slice(0, 8).map((f) => (
                    <li key={f.path}>
                      {f.path}: {f.error}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="boutique-card overflow-hidden">
        <div className="boutique-cfg-header flex items-center gap-3.5 px-6 py-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E6DFD5] bg-white text-[#D36F44]">
            <UserCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-[#3D2618]">Equipe Autorizada (Google)</h2>
            <p className="text-xs text-[#7A6052]">
              Apenas contas Google listadas aqui podem acessar e editar o Portal.
            </p>
          </div>
        </div>

        <div className="space-y-4 p-6">
          <div className="flex items-center justify-between rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-sm text-[#065F46]">
            <div className="flex items-center gap-2 font-semibold">
              <ShieldCheck className="h-4 w-4" />
              <span>{OWNER_ADMIN_EMAIL}</span>
            </div>
            <span className="text-xs font-bold uppercase">Administrador Principal</span>
          </div>

          {staffEmails.length > 0 && (
            <div className="space-y-2">
              {staffEmails.map((email) => (
                <div
                  key={email}
                  className="flex items-center justify-between rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-4 py-2.5 text-sm text-[#3D2618]"
                >
                  <span className="font-medium">{email}</span>
                  {isOwner && (
                    <button
                      type="button"
                      disabled={savingStaff}
                      onClick={() => void handleRemoveStaffEmail(email)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#FEE2E2] text-[#C0392B] hover:opacity-85 disabled:opacity-50"
                      aria-label={`Remover ${email}`}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {isOwner ? (
            <div className="flex flex-wrap gap-2">
              <input
                type="email"
                value={newStaffEmail}
                onChange={(e) => setNewStaffEmail(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleAddStaffEmail();
                }}
                placeholder="Ex: email.parceiro@gmail.com"
                className="min-h-[44px] flex-1 rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-3.5 text-sm text-[#3D2618] outline-none focus:border-[#D36F44]"
              />
              <button
                type="button"
                disabled={savingStaff}
                onClick={() => void handleAddStaffEmail()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#3D2618] px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                Autorizar Gmail
              </button>
            </div>
          ) : (
            <p className="text-xs text-[#7A6052]">
              Somente o administrador principal ({OWNER_ADMIN_EMAIL}) pode adicionar ou remover contas da equipe.
            </p>
          )}
        </div>
      </section>

      <section className="boutique-card overflow-hidden">
        <div className="boutique-cfg-header flex items-center gap-3.5 px-6 py-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E6DFD5] bg-white text-[#D36F44]">
            <FileCode2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-[#3D2618]">
              Arquivos Prontos para Cloudflare (Pages + Worker + D1)
            </h2>
            <p className="text-xs text-[#7A6052]">
              Baixe os arquivos do servidor Worker + banco SQL (com suas 51 fichas e 10 serviços) e os HTMLs já configurados.
            </p>
          </div>
        </div>

        <div className="space-y-4 p-6">
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => void handleDownloadClientFormHtml()}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#D36F44] px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90"
            >
              <FileCode2 className="h-4 w-4" />
              Baixar Ficha do Cliente (.html)
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPortalHtml()}
              className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#3D2618] bg-[#F8F3ED] px-5 py-2.5 text-sm font-semibold text-[#3D2618] hover:bg-[#EFEBE9]"
            >
              <FileCode2 className="h-4 w-4" />
              Baixar Portal Único (.html)
            </button>
          </div>

          <div className="rounded-2xl border border-[#E6DFD5] bg-[#F8F3ED] p-4 space-y-3">
            <div className="text-xs font-bold uppercase tracking-wider text-[#3D2618]">
              Pacote Cloudflare Worker + Banco D1 (com suas 51 fichas e 10 serviços)
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <button
                type="button"
                onClick={() => {
                  downloadTextFile('worker.js', workerJsRaw, 'application/javascript;charset=utf-8');
                  onToast('worker.js baixado!');
                }}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#E6DFD5] bg-white px-3 py-2 text-xs font-semibold text-[#3D2618] hover:border-[#D36F44]"
              >
                <Download className="h-3.5 w-3.5 text-[#D36F44]" />
                worker.js
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadTextFile('schema.sql', schemaSqlRaw, 'application/sql;charset=utf-8');
                  onToast('schema.sql baixado!');
                }}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#E6DFD5] bg-white px-3 py-2 text-xs font-semibold text-[#3D2618] hover:border-[#D36F44]"
              >
                <Download className="h-3.5 w-3.5 text-[#D36F44]" />
                schema.sql
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadTextFile('seed.sql', seedSqlRaw, 'application/sql;charset=utf-8');
                  onToast('seed.sql (51 fichas + 10 serviços) baixado!');
                }}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#E6DFD5] bg-white px-3 py-2 text-xs font-semibold text-[#3D2618] hover:border-[#D36F44]"
              >
                <Download className="h-3.5 w-3.5 text-[#D36F44]" />
                seed.sql (51+10)
              </button>
              <button
                type="button"
                onClick={() => {
                  downloadTextFile('wrangler.toml', wranglerTomlRaw, 'text/plain;charset=utf-8');
                  onToast('wrangler.toml baixado!');
                }}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#E6DFD5] bg-white px-3 py-2 text-xs font-semibold text-[#3D2618] hover:border-[#D36F44]"
              >
                <Download className="h-3.5 w-3.5 text-[#D36F44]" />
                wrangler.toml
              </button>
            </div>

            <div className="rounded-xl border border-[#E6DFD5] bg-white p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                  Comandos rápidos para publicar o Worker + D1
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyWranglerCommands()}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#3D2618] px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90"
                >
                  <Copy className="h-3 w-3" />
                  Copiar comandos
                </button>
              </div>
              <pre className="overflow-x-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-[#3D2618]">
                {wranglerCommands}
              </pre>
            </div>
          </div>

          <div className="rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-4 py-3 text-xs leading-relaxed text-[#7A6052]">
            <strong className="text-[#3D2618]">Autorização Google no Cloudflare Pages:</strong> Ao subir o portal no{' '}
            Cloudflare Pages, adicione seu domínio (ex:{' '}
            <code className="rounded bg-white px-1 py-0.5 text-[#3D2618]">seu-site.pages.dev</code>) em{' '}
            <strong>Firebase Console → Authentication → Settings → Authorized domains</strong> para o botão{' '}
            <strong>Entrar com Google</strong> funcionar em qualquer aparelho.
          </div>
        </div>
      </section>

      <section className="boutique-card overflow-hidden">
        <div className="boutique-cfg-header flex items-center gap-3.5 px-6 py-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E6DFD5] bg-white text-[#D36F44]">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-[#3D2618]">Valores Padrão & Segurança</h2>
            <p className="text-xs text-[#7A6052]">Diária padrão, origem da contratação e bloqueio extra por senha.</p>
          </div>
        </div>

        <div className="space-y-4 p-4 sm:p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#7A6052]">
                Diária Padrão
              </label>
              <div className="flex min-h-[44px] items-center overflow-hidden rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] focus-within:border-[#D36F44]">
                <span className="border-r border-[#E6DFD5] bg-[#EFEBE9] px-3 py-2.5 text-sm font-bold text-[#3D2618]">
                  R$
                </span>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={defaultDiaria}
                  onChange={(e) => setDefaultDiaria(e.target.value)}
                  className="w-full bg-transparent px-3.5 text-sm font-semibold text-[#3D2618] outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#7A6052]">
                Comissão Padrão Pet Love (%)
              </label>
              <div className="flex min-h-[44px] items-center overflow-hidden rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] focus-within:border-[#D36F44]">
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  value={defaultPetloveTaxa}
                  onChange={(e) => setDefaultPetloveTaxa(e.target.value)}
                  className="w-full bg-transparent px-3.5 text-sm font-semibold text-[#3D2618] outline-none"
                />
                <span className="border-l border-[#E6DFD5] bg-[#EFEBE9] px-3 py-2.5 text-sm font-bold text-[#3D2618]">
                  %
                </span>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#7A6052]">
              Origem Padrão para Novas Fichas
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setDefaultTipoServico('particular')}
                className={`rounded-xl border p-3.5 text-left transition-colors ${
                  defaultTipoServico === 'particular'
                    ? 'border-[#D36F44] bg-[#F4DFD5]/60'
                    : 'border-[#E6DFD5] bg-[#F8F3ED] hover:border-[#3D2618]/40'
                }`}
              >
                <div className="text-sm font-bold text-[#3D2618]">Particular</div>
                <div className="mt-0.5 text-xs text-[#7A6052]">Atendimento direto (sem taxa Pet Love)</div>
              </button>
              <button
                type="button"
                onClick={() => setDefaultTipoServico('petlove')}
                className={`rounded-xl border p-3.5 text-left transition-colors ${
                  defaultTipoServico === 'petlove'
                    ? 'border-[#D36F44] bg-[#F4DFD5]/60'
                    : 'border-[#E6DFD5] bg-[#F8F3ED] hover:border-[#3D2618]/40'
                }`}
              >
                <div className="text-sm font-bold text-[#3D2618]">Pet Love</div>
                <div className="mt-0.5 text-xs text-[#7A6052]">Aplica taxa padrão de {taxaNum}% no líquido</div>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-4 py-3 text-xs leading-relaxed text-[#3D2618] tabular-nums">
            <span className="font-semibold text-[#7A6052]">Simulação rápida (3 diárias):</span> Particular{' '}
            <strong className="text-[#1E7E48]">{fmt(previewBruto)}</strong> · Pet Love bruto{' '}
            <strong>{fmt(previewBruto)}</strong> − {taxaNum}% ({fmt(previewTaxa)}) ={' '}
            <strong className="text-[#D36F44]">Líquido {fmt(previewLiquidoPL)}</strong>.
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#7A6052]">
                Tela de Senha Extra ao Abrir
              </label>
              <select
                value={lockEnabled ? 'true' : 'false'}
                onChange={(e) => setLockEnabled(e.target.value === 'true')}
                className="min-h-[44px] w-full rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-3.5 text-sm font-semibold text-[#3D2618] outline-none focus:border-[#D36F44]"
              >
                <option value="false">Desativado</option>
                <option value="true">Ativado (exigir senha)</option>
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#7A6052]">
                {config.passcodeHash ? 'Alterar Senha (opcional)' : 'Definir Senha de Acesso'}
              </label>
              <input
                type="password"
                value={newPasscode}
                onChange={(e) => setNewPasscode(e.target.value)}
                placeholder={config.passcodeHash ? 'Deixe vazio para manter atual' : 'Digite uma senha'}
                className="min-h-[44px] w-full rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-3.5 text-sm text-[#3D2618] outline-none focus:border-[#D36F44]"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleSave()}
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#3D2618] px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90"
          >
            <Save className="h-4 w-4" />
            Salvar Valores e Segurança
          </button>
        </div>
      </section>

      <section className="boutique-card overflow-hidden">
        <div className="boutique-cfg-header flex items-center gap-3.5 px-6 py-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E6DFD5] bg-white text-[#D36F44]">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-2xl font-bold text-[#3D2618]">Migração & Backup JSON</h2>
            <p className="text-xs text-[#7A6052]">
              Migre suas 51 fichas e 10 serviços do JSONBin para o {destinationLabel} ou faça cópias em JSON.
            </p>
          </div>
        </div>

        <div className="space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#A7F3D0] bg-[#ECFDF5] p-4 text-[#065F46]">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider">
                Base Pronta do Seu JSONBin (6ad90c38ffd5d1605380856a)
              </div>
              <div className="mt-1 text-sm font-semibold">
                51 fichas e 10 serviços normalizados prontos para gravar com 1 clique no {destinationLabel}.
              </div>
            </div>
            <button
              type="button"
              disabled={migratingSeed}
              onClick={() => void handleRunMigrateBundledSeed()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#1E7E48] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              <Upload className="h-4 w-4" />
              {migratingSeed ? 'Migrando...' : `Migrar Base Pronta (51+10) para ${destinationLabel}`}
            </button>
          </div>

          <div className="space-y-3 rounded-2xl border border-[#D36F44]/35 bg-[#FFF8F3] p-4">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-[#D36F44]">
                Importar de outro cofre JSONBin / URL para o {destinationLabel}
              </div>
              <p className="mt-1 text-xs text-[#7A6052]">
                Informe o link de outro cofre JSONBin para enviar todas as fichas e serviços direto para o {destinationLabel}.
              </p>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-semibold uppercase text-[#7A6052]">
                  URL do JSONBin ou Bin ID
                </label>
                <input
                  type="text"
                  value={jsonBinUrl}
                  onChange={(e) => setJsonBinUrl(e.target.value)}
                  placeholder="https://api.jsonbin.io/v3/b/6ad90c38ffd5d1605380856a"
                  className="min-h-[42px] w-full rounded-xl border border-[#E6DFD5] bg-white px-3.5 font-mono text-xs text-[#3D2618] outline-none focus:border-[#D36F44]"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase text-[#7A6052]">
                  Chave JSONBin (opcional se o cofre for público)
                </label>
                <input
                  type="password"
                  value={jsonBinKey}
                  onChange={(e) => setJsonBinKey(e.target.value)}
                  placeholder="$2a$10$... (Master Key ou Access Key)"
                  className="min-h-[42px] w-full rounded-xl border border-[#E6DFD5] bg-white px-3.5 text-xs text-[#3D2618] outline-none focus:border-[#D36F44]"
                />
              </div>

              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <label className="mb-1 block text-[11px] font-semibold uppercase text-[#7A6052]">Tipo de Chave</label>
                  <select
                    value={jsonBinKeyType}
                    onChange={(e) => setJsonBinKeyType(e.target.value as 'master' | 'access')}
                    className="min-h-[42px] w-full rounded-xl border border-[#E6DFD5] bg-white px-3 text-xs font-semibold text-[#3D2618] outline-none focus:border-[#D36F44]"
                  >
                    <option value="master">X-Master-Key</option>
                    <option value="access">X-Access-Key</option>
                  </select>
                </div>
                <button
                  type="button"
                  disabled={importingJsonBin}
                  onClick={() => void handleRunImportJsonBin()}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#D36F44] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {importingJsonBin ? 'Importando...' : `Puxar para ${destinationLabel}`}
                </button>
              </div>
            </div>

            <div className="border-t border-[#E6DFD5] pt-3">
              <label className="mb-1 block text-[11px] font-semibold uppercase text-[#7A6052]">
                Ou cole o conteúdo JSON direto aqui
              </label>
              <textarea
                rows={4}
                value={rawJsonInput}
                onChange={(e) => setRawJsonInput(e.target.value)}
                placeholder='Cole aqui o JSON (ex: { "fichas": [...], "servicos": [...] })'
                className="w-full rounded-xl border border-[#E6DFD5] bg-white p-3 font-mono text-xs text-[#3D2618] outline-none focus:border-[#D36F44]"
              />
              <div className="mt-2 flex justify-end">
                <button
                  type="button"
                  disabled={importingRawJson || !rawJsonInput.trim()}
                  onClick={() => void handleRunImportRawJson()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#3D2618] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-45"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {importingRawJson ? 'Enviando...' : `Enviar JSON para ${destinationLabel}`}
                </button>
              </div>
            </div>

            {importFeedback && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
                  importFeedback.kind === 'ok'
                    ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]'
                    : 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                }`}
              >
                {importFeedback.text}
              </div>
            )}
          </div>

          {localCounts.total > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#D36F44]/40 bg-[#FFF8F3] px-4 py-3 text-sm text-[#3D2618]">
              <div>
                <div className="font-semibold">
                  Encontramos {localCounts.fichas} ficha(s), {localCounts.servicos} serviço(s) e {localCounts.obs}{' '}
                  anotação(ões) salvos neste navegador.
                </div>
                <div className="text-xs text-[#7A6052]">Clique ao lado para enviar tudo para o {destinationLabel}.</div>
              </div>
              <button
                type="button"
                disabled={migratingLocal}
                onClick={async () => {
                  setMigratingLocal(true);
                  try {
                    await onMigrateLocalToCloud();
                  } finally {
                    setMigratingLocal(false);
                  }
                }}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#D36F44] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                {migratingLocal ? 'Migrando...' : `Migrar para ${destinationLabel}`}
              </button>
            </div>
          )}

          <div
            className={`rounded-xl border px-4 py-3 text-sm tabular-nums ${
              storage.level === 'danger'
                ? 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]'
                : storage.level === 'warning'
                  ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]'
                  : 'border-[#E6DFD5] bg-[#F8F3ED] text-[#3D2618]'
            }`}
          >
            <div>
              Armazenamento local (fotos e cache): <strong>{storage.mb.toFixed(2)} MB</strong> de 5.00 MB
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/80">
              <div
                className="h-full rounded-full transition-all"
                style={{
                  width: `${localPct}%`,
                  backgroundColor: storage.level === 'danger' ? '#C0392B' : '#3D2618',
                }}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={onExportJson}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#3D2618] px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
            >
              <Download className="h-4 w-4" />
              Exportar JSON
            </button>
            <button
              type="button"
              onClick={() => backupInputRef.current?.click()}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[#3D2618] px-4 py-2 text-sm font-semibold text-[#3D2618] hover:bg-[#EFEBE9]"
            >
              <Upload className="h-4 w-4" />
              Restaurar JSON na Nuvem
            </button>
            <button
              type="button"
              onClick={onClearLocalCache}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#C0392B] px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
            >
              <Trash2 className="h-4 w-4" />
              Limpar Cache Local
            </button>
          </div>
          <input
            ref={backupInputRef}
            type="file"
            accept=".json"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onRestoreJson(file);
              e.target.value = '';
            }}
            className="hidden"
          />
        </div>
      </section>
    </div>
  );
};
