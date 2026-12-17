import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Calendar,
  ChevronRight,
  Cloud,
  Download,
  ExternalLink,
  FileText,
  Home,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  PawPrint,
  RefreshCw,
  Settings,
  ShieldAlert,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { CalendarView } from './components/CalendarView';
import { ClientIntakeForm } from './components/ClientIntakeForm';
import { ClientsView } from './components/ClientsView';
import { ConfigView } from './components/ConfigView';
import { DashboardView } from './components/DashboardView';
import { FichasView } from './components/FichasView';
import { HomeView } from './components/HomeView';
import { ImportView } from './components/ImportView';
import { Modals, type ModalState } from './components/Modals';
import { INITIAL_JSONBIN_SEED } from './data/initialJsonBinSeed';
import { OWNER_ADMIN_EMAIL, auth, logOut, signInWithGoogle, testConnection } from './firebase';
import type { AppConfig, Ficha, PagamentoItem, Servico, SyncStatus, TabId, TasksState } from './types';
import {
  CloudflareAuthError,
  checkCloudflareHealth,
  deleteFichaFromCloudflare,
  deleteServicoFromCloudflare,
  fetchCloudflareBootstrap,
  getEffectiveWorkerUrl,
  isD1DatabaseId,
  migrateBackupToCloudflare,
  normalizeWorkerUrl,
  saveAppSettingsToCloudflare,
  saveClientObsToCloudflare,
  saveFichaToCloudflare,
  saveServicoToCloudflare,
  saveStaffEmailsToCloudflare,
  saveTasksToCloudflare,
} from './utils/cloudflareSync';
import {
  deleteFichaFromFirestore,
  deleteServicoFromFirestore,
  fetchJsonBinOrWorkerPayload,
  migrateBackupToFirestore,
  normalizeLegacyBackupIds,
  parseJsonBackupInput,
  saveAppSettingsToFirestore,
  saveClientObsToFirestore,
  saveFichaToFirestore,
  saveServicoToFirestore,
  saveStaffEmailsToFirestore,
  subscribePortalFirestore,
  syncTasksToFirestore,
} from './utils/firestoreSync';
import { calcFicha, calcNights, getPaymentsList, getTodayISO, normalizeDateISO, summarizePayments } from './utils/petHelpers';
import {
  DEFAULT_TASKS,
  STORAGE_KEYS,
  diagnoseCloudError,
  hashPasscode,
  loadClientesObsLocal,
  loadConfigLocal,
  loadFichasLocal,
  loadServicosLocal,
  loadTasksLocal,
  parseFirestoreErrorInfo,
  saveConfigLocal,
  syncServicosIntoFichas,
} from './utils/storageSync';

function checkIsPublicClientForm(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const path = window.location.pathname.replace(/\/+$/, '');
  return params.get('ficha') === '1' || path.endsWith('/ficha');
}

export default function App() {
  const [isClientFormRoute] = useState<boolean>(checkIsPublicClientForm);

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [cloudLoading, setCloudLoading] = useState(false);

  const [config, setConfig] = useState<AppConfig>(() => loadConfigLocal());
  const [fichas, setFichas] = useState<Ficha[]>([]);
  const [servicos, setServicos] = useState<Servico[]>([]);
  const [clientesObs, setClientesObs] = useState<Record<string, string>>({});
  const [tasks, setTasks] = useState<TasksState>(DEFAULT_TASKS);
  const [staffEmails, setStaffEmails] = useState<string[]>([]);

  const [activeTab, setActiveTab] = useState<TabId>('home');
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [recentClientFicha, setRecentClientFicha] = useState<{ id: number; petNome: string; ownerNome: string } | null>(null);
  const [modal, setModal] = useState<ModalState>({ kind: 'none' });
  const [toast, setToast] = useState<string | null>(null);
  const [cloudWriteError, setCloudWriteError] = useState<{
    title: string;
    detail: string;
    isPermission: boolean;
  } | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const [unlocked, setUnlocked] = useState<boolean>(() => {
    const cfg = loadConfigLocal();
    if (!cfg.lockEnabled || !cfg.passcodeHash) return true;
    return sessionStorage.getItem('lar_casal_pet_unlocked') === 'true';
  });
  const [passInput, setPassInput] = useState('');
  const [passError, setPassError] = useState(false);

  const activeWorkerUrl = getEffectiveWorkerUrl(config);
  const isCloudflareMode = Boolean(activeWorkerUrl);

  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    state: 'idle',
    message: activeWorkerUrl ? 'Conectando ao Cloudflare D1...' : 'Conectando ao Firebase...',
  });

  const toastTimerRef = useRef<number | null>(null);
  const existingFichaIdsRef = useRef<Set<number>>(new Set());
  const prevFichaIdsRef = useRef<Set<number>>(new Set());
  const existingServicoIdsRef = useRef<Set<number>>(new Set());
  const existingObsKeysRef = useRef<Set<string>>(new Set());
  const existingTaskIdsRef = useRef<Set<number>>(new Set());
  const appSettingsExistsRef = useRef<boolean>(false);
  const staffSettingsExistsRef = useRef<boolean>(false);
  const firstCloudflareFetchRef = useRef<boolean>(true);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  const reportCloudWriteError = useCallback(
    (prefix: string, err: unknown) => {
      const parsed = parseFirestoreErrorInfo(err);
      const friendly = diagnoseCloudError(err);
      if (parsed?.isPermissionDenied) {
        setCloudWriteError({
          title: prefix,
          detail: friendly,
          isPermission: true,
        });
      }
      showToast(`${prefix}: ${friendly}`);
    },
    [showToast],
  );

  useEffect(() => {
    if (isClientFormRoute) {
      document.title = 'Lar Casal Pet — Ficha do Pet';
      return;
    }
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      setPermissionDenied(false);
      setAuthError(null);
      firstCloudflareFetchRef.current = true;
    });
    return () => unsub();
  }, [isClientFormRoute]);

  const refreshCloudflarePortal = useCallback(
    async (manual = false) => {
      if (!activeWorkerUrl || !user) return;
      if (manual) {
        setSyncStatus((prev) => ({
          ...prev,
          state: 'syncing',
          message: 'Sincronizando com Cloudflare D1...',
        }));
      }
      try {
        const data = await fetchCloudflareBootstrap(activeWorkerUrl, user);
        const ids = new Set(data.fichas.map((f) => f.id));
        if (!firstCloudflareFetchRef.current) {
          const newClient = data.fichas.find(
            (f) => !prevFichaIdsRef.current.has(f.id) && f.source === 'client_form',
          );
          if (newClient) {
            setRecentClientFicha({
              id: newClient.id,
              petNome: newClient.petNome || 'Pet',
              ownerNome: newClient.ownerNome || 'Tutor',
            });
            showToast(`Nova ficha recebida do cliente: ${newClient.petNome || 'Pet'}!`);
          }
        }
        firstCloudflareFetchRef.current = false;
        prevFichaIdsRef.current = new Set(ids);
        existingFichaIdsRef.current = ids;
        existingServicoIdsRef.current = new Set(data.servicos.map((s) => s.id));
        existingObsKeysRef.current = new Set(Object.keys(data.clientesObs));
        const taskIds = new Set<number>();
        (['alta', 'media', 'baixa'] as const).forEach((p) => {
          (data.tasks[p] || []).forEach((t) => taskIds.add(t.id));
        });
        existingTaskIdsRef.current = taskIds;

        setFichas(data.fichas);
        setServicos(data.servicos);
        setClientesObs(data.clientesObs);
        setTasks(data.tasks);
        setStaffEmails(data.staffEmails);
        if (data.settings) {
          setConfig((prev) => {
            const merged: AppConfig = { ...prev, ...data.settings };
            saveConfigLocal(merged);
            return merged;
          });
          if (
            data.settings.lockEnabled &&
            data.settings.passcodeHash &&
            sessionStorage.getItem('lar_casal_pet_unlocked') !== 'true'
          ) {
            setUnlocked(false);
          }
        }

        setPermissionDenied(false);
        setCloudLoading(false);
        setSyncStatus({
          state: 'ok',
          message: 'Cloudflare Worker + D1 ativo.',
          lastSyncedAt: new Date().toLocaleTimeString('pt-BR'),
          thumbsCount: data.fichas.filter((f) => Boolean(f.foto)).length,
        });
        if (manual) {
          showToast('Sincronização com Cloudflare D1 confirmada!');
        }
      } catch (err) {
        setCloudLoading(false);
        if (err instanceof CloudflareAuthError && err.status === 403) {
          setPermissionDenied(true);
          setSyncStatus({
            state: 'error',
            message: 'Conta Google sem permissão neste Worker.',
          });
          return;
        }
        const msg = err instanceof Error ? err.message : 'Falha ao consultar Worker Cloudflare.';
        setSyncStatus({
          state: 'error',
          message: `Erro Cloudflare: ${msg}`,
        });
        if (manual) {
          showToast(`Erro ao sincronizar: ${msg}`);
        }
      }
    },
    [activeWorkerUrl, user, showToast],
  );

  useEffect(() => {
    if (isClientFormRoute || !user) return;

    if (activeWorkerUrl) {
      firstCloudflareFetchRef.current = true;
      setCloudLoading(true);
      setPermissionDenied(false);
      setSyncStatus({ state: 'syncing', message: 'Conectando ao Cloudflare Worker + D1...' });
      void refreshCloudflarePortal(false);

      const timer = window.setInterval(() => {
        if (!document.hidden) {
          void refreshCloudflarePortal(false);
        }
      }, 20000);
      const onFocusOrVis = () => {
        if (!document.hidden) {
          void refreshCloudflarePortal(false);
        }
      };
      window.addEventListener('focus', onFocusOrVis);
      document.addEventListener('visibilitychange', onFocusOrVis);

      return () => {
        window.clearInterval(timer);
        window.removeEventListener('focus', onFocusOrVis);
        document.removeEventListener('visibilitychange', onFocusOrVis);
      };
    }

    setCloudLoading(true);
    setPermissionDenied(false);
    setSyncStatus({ state: 'syncing', message: 'Sincronizando em tempo real com Firebase...' });

    const unsub = subscribePortalFirestore({
      onFichas: (cloudFichas, ids, isFirst) => {
        if (!isFirst) {
          const newClient = cloudFichas.find(
            (f) => !prevFichaIdsRef.current.has(f.id) && f.source === 'client_form',
          );
          if (newClient) {
            setRecentClientFicha({
              id: newClient.id,
              petNome: newClient.petNome || 'Pet',
              ownerNome: newClient.ownerNome || 'Tutor',
            });
            showToast(`Nova ficha recebida do cliente: ${newClient.petNome || 'Pet'}!`);
          }
        }
        prevFichaIdsRef.current = new Set(ids);
        existingFichaIdsRef.current = ids;
        setFichas(cloudFichas);
        setCloudLoading(false);
        setSyncStatus({
          state: 'ok',
          message: 'Nuvem Firebase ativa em tempo real.',
          lastSyncedAt: new Date().toLocaleTimeString('pt-BR'),
          thumbsCount: cloudFichas.filter((f) => Boolean(f.foto)).length,
        });
      },
      onServicos: (cloudServicos, ids) => {
        existingServicoIdsRef.current = ids;
        setServicos(cloudServicos);
      },
      onClientesObs: (obs, keys) => {
        existingObsKeysRef.current = keys;
        setClientesObs(obs);
      },
      onTasks: (cloudTasks, ids) => {
        existingTaskIdsRef.current = ids;
        setTasks(cloudTasks);
      },
      onAppSettings: (cfg, exists) => {
        appSettingsExistsRef.current = exists;
        if (cfg) {
          setConfig((prev) => {
            const merged: AppConfig = { ...prev, ...cfg };
            saveConfigLocal(merged);
            return merged;
          });
          if (cfg.lockEnabled && cfg.passcodeHash && sessionStorage.getItem('lar_casal_pet_unlocked') !== 'true') {
            setUnlocked(false);
          }
        }
      },
      onStaffSettings: (emails, exists) => {
        staffSettingsExistsRef.current = exists;
        setStaffEmails(emails);
      },
      onPermissionDenied: () => {
        setPermissionDenied(true);
        setCloudLoading(false);
        setSyncStatus({
          state: 'error',
          message: 'Conta Google sem permissão para acessar este banco.',
        });
      },
      onError: (msg) => {
        setCloudLoading(false);
        setSyncStatus({
          state: 'error',
          message: `Erro de conexão: ${msg}`,
        });
      },
    });

    return () => {
      unsub();
    };
  }, [isClientFormRoute, user, activeWorkerUrl, refreshCloudflarePortal, showToast]);

  const handleGoogleLogin = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível concluir o login.';
      setAuthError(msg);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    await logOut();
    sessionStorage.removeItem('lar_casal_pet_unlocked');
    setFichas([]);
    setServicos([]);
    setClientesObs({});
    setStaffEmails([]);
  };

  const handleSaveFicha = async (draft: Ficha, isNew: boolean) => {
    const nextNum = String(
      fichas.filter((f) => f.status !== 'cancelled' && f.status !== 'completed').length + 1,
    ).padStart(3, '0');
    const uniqueId = isNew || draft.id <= 0 ? Date.now() * 1000 + Math.floor(Math.random() * 900) : draft.id;
    const saved: Ficha = {
      ...draft,
      id: uniqueId,
      num: isNew ? nextNum : draft.num,
      source: draft.source || 'portal',
    };

    try {
      setSyncStatus((prev) => ({ ...prev, state: 'syncing', message: 'Salvando ficha na nuvem...' }));
      if (isCloudflareMode && user) {
        await saveFichaToCloudflare(activeWorkerUrl, user, saved);
        existingFichaIdsRef.current.add(saved.id);
        setFichas((prev) => {
          const exists = prev.some((f) => f.id === saved.id);
          return exists ? prev.map((f) => (f.id === saved.id ? saved : f)) : [...prev, saved];
        });
        setSyncStatus((prev) => ({
          ...prev,
          state: 'ok',
          message: 'Cloudflare Worker + D1 ativo.',
          lastSyncedAt: new Date().toLocaleTimeString('pt-BR'),
        }));
      } else {
        await saveFichaToFirestore(saved, existingFichaIdsRef.current.has(saved.id), user?.uid);
      }
      setCloudWriteError(null);
      setModal({ kind: 'ficha-view', fichaId: saved.id });
      showToast('Ficha salva na nuvem!');
    } catch (err) {
      reportCloudWriteError('Erro ao salvar ficha', err);
    }
  };

  const handleDeleteFicha = async (id: number) => {
    const target = fichas.find((f) => f.id === id);
    try {
      if (isCloudflareMode && user) {
        await deleteFichaFromCloudflare(activeWorkerUrl, user, id);
        if (target?._serviceId && existingServicoIdsRef.current.has(target._serviceId)) {
          await deleteServicoFromCloudflare(activeWorkerUrl, user, target._serviceId);
          existingServicoIdsRef.current.delete(target._serviceId);
          setServicos((prev) => prev.filter((s) => s.id !== target._serviceId));
        }
        existingFichaIdsRef.current.delete(id);
        setFichas((prev) => prev.filter((f) => f.id !== id));
      } else {
        await deleteFichaFromFirestore(id);
        if (target?._serviceId && existingServicoIdsRef.current.has(target._serviceId)) {
          await deleteServicoFromFirestore(target._serviceId);
        }
      }
      setCloudWriteError(null);
      setModal({ kind: 'none' });
      showToast('Ficha excluída da nuvem.');
    } catch (err) {
      reportCloudWriteError('Erro ao excluir ficha', err);
    }
  };

  const handleUpdateFichaStatus = async (id: number, action: 'checkin' | 'checkout' | 'cancel' | 'reactivate' | 'pay') => {
    const target = fichas.find((f) => f.id === id);
    if (!target) return;

    const nowTime = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const nowDateBR = new Date().toLocaleDateString('pt-BR');

    let updated: Ficha;
    if (action === 'checkin') {
      updated = { ...target, status: 'hospedado', autoCheckin: false, horaEntrada: target.horaEntrada || nowTime };
    } else if (action === 'checkout') {
      updated = { ...target, status: 'completed', dataCheckout: nowDateBR, horaSaida: target.horaSaida || nowTime };
    } else if (action === 'cancel') {
      updated = { ...target, status: 'cancelled', dataCancelamento: nowDateBR };
    } else if (action === 'reactivate') {
      updated = { ...target, status: 'active', dataCancelamento: '', dataCheckout: '' };
    } else {
      const c = calcFicha(target);
      const summary = summarizePayments(c.liquido, target);
      const existingList = getPaymentsList(target);
      const payDate = target.dataPagamento || getTodayISO();
      const payForma = target.formaPagamento || summary.formasResumo || 'Pix';
      let nextPagamentos: PagamentoItem[];
      if (existingList.length > 0 && summary.saldoRestante > 0.01) {
        nextPagamentos = [
          ...existingList,
          {
            id: `pg-${Date.now()}`,
            valor: Number(summary.saldoRestante.toFixed(2)),
            forma: payForma,
            data: payDate,
            pagador: target.ownerNome || '',
            obs: 'Quitação',
          },
        ];
      } else if (existingList.length > 0) {
        nextPagamentos = existingList;
      } else {
        nextPagamentos = [
          {
            id: 'pg-1',
            valor: Number(c.liquido.toFixed(2)),
            forma: payForma,
            data: payDate,
            pagador: target.ownerNome || '',
          },
        ];
      }
      const nextPaidTotal = nextPagamentos.reduce((acc, p) => acc + (Number(p.valor) || 0), 0);
      updated = {
        ...target,
        pagamentoRealizado: true,
        pagamentoAdiantado: false,
        valorPago: Number(Math.max(c.liquido, nextPaidTotal).toFixed(2)),
        dataPagamento: payDate,
        formaPagamento: payForma,
        pagamentos: nextPagamentos,
      };
    }

    try {
      if (isCloudflareMode && user) {
        await saveFichaToCloudflare(activeWorkerUrl, user, updated);
        setFichas((prev) => prev.map((f) => (f.id === updated.id ? updated : f)));
        if (action === 'pay' && target._serviceId) {
          const linkedSrv = servicos.find((s) => s.id === target._serviceId);
          if (linkedSrv) {
            const updatedSrv: Servico = {
              ...linkedSrv,
              pagamentoRealizado: true,
              pagamentoAdiantado: false,
              valorPago: updated.valorPago,
              dataPagamento: updated.dataPagamento,
              formaPagamento: updated.formaPagamento,
              pagamentos: updated.pagamentos,
            };
            await saveServicoToCloudflare(activeWorkerUrl, user, updatedSrv);
            setServicos((prev) => prev.map((s) => (s.id === updatedSrv.id ? updatedSrv : s)));
          }
        }
      } else {
        await saveFichaToFirestore(updated, true, user?.uid);
        if (action === 'pay' && target._serviceId) {
          const linkedSrv = servicos.find((s) => s.id === target._serviceId);
          if (linkedSrv) {
            await saveServicoToFirestore(
              {
                ...linkedSrv,
                pagamentoRealizado: true,
                pagamentoAdiantado: false,
                valorPago: updated.valorPago,
                dataPagamento: updated.dataPagamento,
                formaPagamento: updated.formaPagamento,
                pagamentos: updated.pagamentos,
              },
              true,
              user?.uid,
            );
          }
        }
      }
      const msgMap = {
        checkin: 'Check-in realizado!',
        checkout: 'Checkout finalizado!',
        cancel: 'Estadia cancelada.',
        reactivate: 'Estadia reativada!',
        pay: 'Pagamento confirmado!',
      };
      setCloudWriteError(null);
      showToast(msgMap[action]);
    } catch (err) {
      reportCloudWriteError('Erro ao atualizar ficha', err);
    }
  };

  const handleSaveService = async (srv: Servico, convertToHospedagem: boolean) => {
    const normSrv: Servico = {
      ...srv,
      dataInicio: normalizeDateISO(srv.dataInicio) || srv.dataInicio,
      dataFim: normalizeDateISO(srv.dataFim || srv.dataInicio) || srv.dataInicio,
      dataPagamento: normalizeDateISO(srv.dataPagamento) || srv.dataPagamento,
    };

    try {
      if (convertToHospedagem) {
        const nights = Math.max(1, calcNights(normSrv.dataInicio, normSrv.dataFim || normSrv.dataInicio));
        const dt = new Date(`${normSrv.dataInicio}T12:00:00`);
        const mesAno = `${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`;
        const novaFicha: Ficha = {
          id: Date.now() * 1000 + Math.floor(Math.random() * 900),
          num: String(fichas.filter((f) => f.status !== 'cancelled' && f.status !== 'completed').length + 1).padStart(
            3,
            '0',
          ),
          dataCriacao: new Date().toLocaleDateString('pt-BR'),
          mesAno,
          source: 'portal',
          categoriaServico: 'hospedagem',
          tipoServico: 'particular',
          comissaoPetlove: 0,
          petNome: normSrv.petNome,
          ownerNome: normSrv.contato ? 'Cliente Calendário' : '',
          ownerTel: normSrv.contato || '',
          ownerEnd: normSrv.endereco || '',
          dataEntrada: normSrv.dataInicio,
          horaEntrada: normSrv.horaInicio || '',
          dataSaida: normSrv.dataFim || normSrv.dataInicio,
          horaSaida: normSrv.horaFim || '',
          numDias: nights,
          valorDiaria: normSrv.valor,
          total: normSrv.valor * nights,
          obsHosp: normSrv.obs || '',
          foto: normSrv.foto || '',
          itensTrouxe: [],
          agendarLembrete: Boolean(normSrv.agendarLembrete),
          pagamentoRealizado: Boolean(normSrv.pagamentoRealizado),
          pagamentoAdiantado: Boolean(normSrv.pagamentoAdiantado),
          valorPago: Number(normSrv.valorPago || 0),
          dataPagamento: normSrv.dataPagamento || '',
          formaPagamento: normSrv.formaPagamento || '',
          pagamentos: getPaymentsList(normSrv),
          status: 'active',
          petsAdicionaisData: [],
        };

        if (isCloudflareMode && user) {
          await saveFichaToCloudflare(activeWorkerUrl, user, novaFicha);
          if (existingServicoIdsRef.current.has(normSrv.id)) {
            await deleteServicoFromCloudflare(activeWorkerUrl, user, normSrv.id);
          }
          await refreshCloudflarePortal(false);
        } else {
          await saveFichaToFirestore(novaFicha, false, user?.uid);
          if (existingServicoIdsRef.current.has(normSrv.id)) {
            await deleteServicoFromFirestore(normSrv.id);
          }
          const oldShadows = fichas.filter((f) => f._serviceId === normSrv.id);
          for (const sh of oldShadows) {
            await deleteFichaFromFirestore(sh.id);
          }
        }
        setModal({ kind: 'none' });
        showToast('Hospedagem salva nas Fichas!');
        return;
      }

      const existingShadow = fichas.find((f) => f._serviceId === normSrv.id);
      const dt = normSrv.dataInicio ? new Date(`${normSrv.dataInicio}T12:00:00`) : new Date();
      const mesAno = `${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`;
      const shadowId =
        existingShadow?.id || Date.now() * 1000 + Math.floor(Math.random() * 900) + 1;
      const shadowFicha: Ficha = {
        ...(existingShadow || {}),
        id: shadowId,
        num:
          existingShadow?.num ||
          String(fichas.filter((f) => f.status !== 'cancelled' && f.status !== 'completed').length + 1).padStart(
            3,
            '0',
          ),
        dataCriacao: existingShadow?.dataCriacao || new Date().toLocaleDateString('pt-BR'),
        mesAno,
        source: 'portal',
        _isService: true,
        _serviceId: normSrv.id,
        categoriaServico: normSrv.tipo,
        tipoServico: normSrv.tipo,
        comissaoPetlove: 0,
        petNome: normSrv.petNome,
        petsAdicionaisData: [],
        dataEntrada: normSrv.dataInicio,
        horaEntrada: normSrv.horaInicio || '',
        dataSaida: normSrv.dataFim || normSrv.dataInicio,
        horaSaida: normSrv.horaFim || '',
        valorDiaria: normSrv.valor,
        total: normSrv.valor,
        numDias: 1,
        obsHosp: normSrv.obs || '',
        foto: normSrv.foto || '',
        itensTrouxe: [],
        agendarLembrete: Boolean(normSrv.agendarLembrete),
        pagamentoRealizado: Boolean(normSrv.pagamentoRealizado),
        pagamentoAdiantado: Boolean(normSrv.pagamentoAdiantado),
        valorPago: Number(normSrv.valorPago || 0),
        dataPagamento: normSrv.dataPagamento || '',
        formaPagamento: normSrv.formaPagamento || '',
        pagamentos: getPaymentsList(normSrv),
        status: existingShadow?.status || 'active',
        ownerNome: existingShadow?.ownerNome || (normSrv.contato ? 'Cliente Serviço' : ''),
        ownerTel: normSrv.contato || '',
        ownerEnd: normSrv.endereco || '',
      };

      if (isCloudflareMode && user) {
        await saveServicoToCloudflare(activeWorkerUrl, user, normSrv);
        await saveFichaToCloudflare(activeWorkerUrl, user, shadowFicha);
        await refreshCloudflarePortal(false);
      } else {
        const srvExists = existingServicoIdsRef.current.has(normSrv.id);
        await saveServicoToFirestore(normSrv, srvExists, user?.uid);
        await saveFichaToFirestore(
          shadowFicha,
          Boolean(existingShadow && existingFichaIdsRef.current.has(existingShadow.id)),
          user?.uid,
        );
      }

      setCloudWriteError(null);
      setModal({ kind: 'none' });
      showToast('Serviço salvo na nuvem!');
    } catch (err) {
      reportCloudWriteError('Erro ao salvar serviço', err);
    }
  };

  const handleDeleteService = async (id: number) => {
    try {
      if (isCloudflareMode && user) {
        await deleteServicoFromCloudflare(activeWorkerUrl, user, id);
        existingServicoIdsRef.current.delete(id);
        setServicos((prev) => prev.filter((s) => s.id !== id));
        setFichas((prev) => prev.filter((f) => f._serviceId !== id));
      } else {
        await deleteServicoFromFirestore(id);
        const linkedFichas = fichas.filter((f) => f._serviceId === id);
        for (const f of linkedFichas) {
          await deleteFichaFromFirestore(f.id);
        }
      }
      setModal({ kind: 'none' });
      showToast('Serviço removido da nuvem.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao remover serviço.';
      showToast(`Erro ao remover: ${msg}`);
    }
  };

  const handleSaveClientObs = async (key: string, note: string) => {
    try {
      const trimmed = note.trim();
      if (isCloudflareMode && user) {
        await saveClientObsToCloudflare(activeWorkerUrl, user, key, trimmed);
        setClientesObs((prev) => ({ ...prev, [key]: trimmed }));
      } else {
        await saveClientObsToFirestore(key, trimmed, existingObsKeysRef.current.has(key), user?.uid);
      }
      showToast('Anotação salva na nuvem!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao salvar anotação.';
      showToast(`Erro ao salvar anotação: ${msg}`);
    }
  };

  const handleUpdateTasks = async (nextTasks: TasksState) => {
    const prev = tasks;
    setTasks(nextTasks);
    try {
      if (isCloudflareMode && user) {
        await saveTasksToCloudflare(activeWorkerUrl, user, nextTasks);
      } else {
        await syncTasksToFirestore(prev, nextTasks, existingTaskIdsRef.current, user?.uid);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao salvar tarefas.';
      showToast(`Erro ao sincronizar tarefas: ${msg}`);
    }
  };

  const handleConfirmImport = async (d: Record<string, unknown>) => {
    const now = new Date();
    const dataEntrada = normalizeDateISO(String(d.dataEntrada || '')) || String(d.dataEntrada || '');
    const dataSaida = normalizeDateISO(String(d.dataSaida || dataEntrada)) || dataEntrada;
    const nights = Math.max(1, calcNights(dataEntrada, dataSaida));
    const dt = dataEntrada ? new Date(`${dataEntrada}T12:00:00`) : now;
    const mesAno = `${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`;
    const firstPet = Array.isArray(d.pets) && d.pets.length > 0 ? (d.pets[0] as Record<string, unknown>) : d;

    const novaFicha: Ficha = {
      id: Date.now() * 1000 + Math.floor(Math.random() * 900),
      num: String(fichas.filter((f) => f.status !== 'cancelled' && f.status !== 'completed').length + 1).padStart(
        3,
        '0',
      ),
      dataCriacao: now.toLocaleDateString('pt-BR'),
      mesAno,
      _importada: true,
      source: 'portal',
      categoriaServico: 'hospedagem',
      tipoServico: config.defaultTipoServico,
      comissaoPetlove: config.defaultTipoServico === 'petlove' ? config.defaultPetloveTaxa || 0 : 0,
      petNome: String(d.petNome || firstPet.petNome || ''),
      petEspecie: String(d.petEspecie || firstPet.petEspecie || ''),
      petRaca: String(d.petRaca || firstPet.petRaca || ''),
      petSexo: String(d.petSexo || firstPet.petSexo || ''),
      petIdade: String(d.petIdade || firstPet.petIdade || ''),
      petPeso: String(d.petPeso || firstPet.petPeso || ''),
      petPorte: String(d.petPorte || firstPet.petPorte || ''),
      petCastrado: String(d.petCastrado || firstPet.petCastrado || ''),
      petPelagem: String(d.petPelagem || firstPet.petPelagem || ''),
      necessidades: String(d.necessidades || firstPet.necessidades || ''),
      ansioso: String(d.ansioso || firstPet.ansioso || ''),
      ansiosoObs: String(d.ansiosoObs || firstPet.ansiosoObs || ''),
      ficouLonge: String(d.ficouLonge || firstPet.ficouLonge || ''),
      ficouLongeObs: String(d.ficouLongeObs || firstPet.ficouLongeObs || ''),
      petObs: String(d.petObs || firstPet.petObs || ''),
      passeia: String(d.passeia || firstPet.passeia || ''),
      passeioQtdDia: String(d.passeioQtdDia || firstPet.passeioQtdDia || ''),
      passeioDuracao: String(d.passeioDuracao || firstPet.passeioDuracao || ''),
      horaPasseio: String(d.horaPasseio || firstPet.horaPasseio || ''),
      passeioColeira: String(d.passeioColeira || firstPet.passeioColeira || ''),
      racaoTipo: String(d.racaoTipo || firstPet.racaoTipo || ''),
      racaoQtd: String(d.racaoQtd || firstPet.racaoQtd || ''),
      racaoRef: String(d.racaoRef || firstPet.racaoRef || ''),
      hora1: String(d.hora1 || firstPet.hora1 || ''),
      hora2: String(d.hora2 || firstPet.hora2 || ''),
      hora3: String(d.hora3 || firstPet.hora3 || ''),
      horasAlim: String(d.horasAlim || firstPet.horasAlim || ''),
      petisco: String(d.petisco || firstPet.petisco || ''),
      alimentoProib: String(d.alimentoProib || firstPet.alimentoProib || ''),
      alimentoObs: String(d.alimentoObs || firstPet.alimentoObs || ''),
      petAlergia: String(d.petAlergia || firstPet.petAlergia || 'Sem alergias'),
      petMed: String(d.petMed || firstPet.petMed || 'Sem medicamentos'),
      vetNome: String(d.vetNome || firstPet.vetNome || ''),
      vetTel: String(d.vetTel || firstPet.vetTel || ''),
      petVacinas: String(d.petVacinas || firstPet.petVacinas || ''),
      petParasita: String(d.petParasita || firstPet.petParasita || ''),
      ownerNome: String(d.ownerNome || ''),
      ownerTel: String(d.ownerTel || ''),
      ownerEmail: String(d.ownerEmail || ''),
      ownerEnd: String(d.ownerEnd || ''),
      emergNome: String(d.emergNome || ''),
      emergRel: String(d.emergRel || ''),
      emergTel: String(d.emergTel || ''),
      emergTel2: String(d.emergTel2 || ''),
      dataEntrada,
      horaEntrada: String(d.horaEntrada || ''),
      dataSaida,
      horaSaida: String(d.horaSaida || ''),
      petCama: String(d.petCama || ''),
      numDias: nights,
      valorDiaria: config.defaultDiaria,
      total: nights * config.defaultDiaria,
      obsHosp: String(d.obsHosp || ''),
      foto: String(d.foto || ''),
      itensTrouxe: Array.isArray(d.itensTrouxe) ? (d.itensTrouxe as string[]) : [],
      agendarLembrete: false,
      status: 'active',
      pets: Array.isArray(d.pets) ? (d.pets as Ficha['pets']) : undefined,
      petsAdicionaisData: Array.isArray(d.pets)
        ? []
        : Array.isArray(d.petsAdicionaisData)
          ? (d.petsAdicionaisData as Ficha['petsAdicionaisData'])
          : [],
    };

    try {
      if (isCloudflareMode && user) {
        await saveFichaToCloudflare(activeWorkerUrl, user, novaFicha);
        await refreshCloudflarePortal(false);
      } else {
        await saveFichaToFirestore(novaFicha, false, user?.uid);
      }
      setCloudWriteError(null);
      showToast('Ficha importada para a nuvem!');
      setActiveTab('db');
    } catch (err) {
      reportCloudWriteError('Erro ao importar ficha', err);
    }
  };

  const handleSaveConfig = async (next: AppConfig) => {
    saveConfigLocal(next);
    setConfig(next);
    const nextWorker = getEffectiveWorkerUrl(next);
    try {
      if (nextWorker && user) {
        await saveAppSettingsToCloudflare(nextWorker, user, next);
      } else {
        await saveAppSettingsToFirestore(next, appSettingsExistsRef.current, user?.uid);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao salvar configuração.';
      showToast(`Erro na nuvem: ${msg}`);
    }
  };

  const handleConnectCloudflareWorker = async (rawUrl: string) => {
    if (isD1DatabaseId(rawUrl)) {
      throw new Error(
        'Esse código é o Database ID do banco D1 (lar-casal-pet-db), que já está no wrangler.toml. Aqui cole a URL .workers.dev do Worker após rodar "npx wrangler deploy".',
      );
    }
    const cleanUrl = normalizeWorkerUrl(rawUrl);
    if (!cleanUrl) {
      const next: AppConfig = { ...config, workerApiUrl: '' };
      saveConfigLocal(next);
      setConfig(next);
      showToast('Modo Firebase restaurado neste navegador.');
      return;
    }

    const health = await checkCloudflareHealth(cleanUrl);
    if (!health.ok || !health.hasDb) {
      throw new Error(health.error || 'O Worker Cloudflare não respondeu corretamente.');
    }

    if (user) {
      await fetchCloudflareBootstrap(cleanUrl, user);
    }

    const next: AppConfig = { ...config, workerApiUrl: cleanUrl };
    saveConfigLocal(next);
    setConfig(next);
    showToast('Cloudflare Worker + D1 conectado com Google!');
  };

  const handleSaveStaffEmails = async (emails: string[]) => {
    try {
      if (isCloudflareMode && user) {
        const updated = await saveStaffEmailsToCloudflare(activeWorkerUrl, user, emails);
        setStaffEmails(updated);
      } else {
        await saveStaffEmailsToFirestore(emails, staffSettingsExistsRef.current, user?.uid);
      }
      showToast('Equipe autorizada atualizada!');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao atualizar equipe.';
      showToast(`Erro: ${msg}`);
    }
  };

  const pushBackupPayloadToActiveCloud = async (parsed: ReturnType<typeof parseJsonBackupInput>) => {
    const normalized = normalizeLegacyBackupIds({
      fichas: parsed.fichas,
      servicos: parsed.servicos,
    });
    const synced = syncServicosIntoFichas(normalized.servicos, normalized.fichas);

    if (isCloudflareMode && user) {
      const res = await migrateBackupToCloudflare(activeWorkerUrl, user, {
        fichas: synced.fichas,
        servicos: normalized.servicos,
        clientesObs: parsed.clientesObs,
        tasks: parsed.tasks ?? tasks,
      });
      await refreshCloudflarePortal(false);
      return {
        count: res.count,
        fichasCount: synced.fichas.length,
        servicosCount: normalized.servicos.length,
      };
    }

    const res = await migrateBackupToFirestore({
      fichas: synced.fichas,
      servicos: normalized.servicos,
      clientesObs: parsed.clientesObs,
      tasks: parsed.tasks ?? tasks,
      existingFichaIds: existingFichaIdsRef.current,
      existingServicoIds: existingServicoIdsRef.current,
      existingObsKeys: existingObsKeysRef.current,
      existingTaskIds: existingTaskIdsRef.current,
      uid: user?.uid,
    });
    return {
      count: res.count,
      fichasCount: synced.fichas.length,
      servicosCount: normalized.servicos.length,
    };
  };

  const handleMigrateBundledSeed = async () => {
    const res = await pushBackupPayloadToActiveCloud({
      fichas: INITIAL_JSONBIN_SEED.fichas,
      servicos: INITIAL_JSONBIN_SEED.servicos,
      clientesObs: INITIAL_JSONBIN_SEED.clientesObs,
      tasks: INITIAL_JSONBIN_SEED.tasks,
    });
    const dest = isCloudflareMode ? 'Cloudflare D1' : 'nuvem';
    showToast(
      `Base inicial migrada para ${dest}: ${res.fichasCount} fichas e ${res.servicosCount} serviços!`,
    );
  };

  const handleMigrateLocalToCloud = async () => {
    const localFichas = loadFichasLocal();
    const localServicos = loadServicosLocal();
    const localObs = loadClientesObsLocal();
    const localTasks = loadTasksLocal();
    const res = await pushBackupPayloadToActiveCloud({
      fichas: localFichas,
      servicos: localServicos,
      clientesObs: localObs,
      tasks: localTasks,
    });
    showToast(`${res.count} registro(s) migrado(s) para ${isCloudflareMode ? 'Cloudflare D1' : 'Firebase'}!`);
  };

  const handleImportFromJsonBin = async (urlOrBinId: string, apiKey: string, keyType: 'master' | 'access') => {
    const parsed = await fetchJsonBinOrWorkerPayload({ urlOrBinId, apiKey, keyType });
    const res = await pushBackupPayloadToActiveCloud(parsed);
    showToast(
      `Importado para ${isCloudflareMode ? 'Cloudflare D1' : 'Firebase'}: ${res.fichasCount} ficha(s) e ${res.servicosCount} serviço(s)!`,
    );
  };

  const handleImportRawJson = async (rawText: string) => {
    const parsed = parseJsonBackupInput(rawText);
    const res = await pushBackupPayloadToActiveCloud(parsed);
    showToast(
      `JSON enviado ao ${isCloudflareMode ? 'Cloudflare D1' : 'Firebase'}: ${res.fichasCount} ficha(s) e ${res.servicosCount} serviço(s)!`,
    );
  };

  const handleExportJson = () => {
    const payload = { fichas, servicos, clientesObs, tasks };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `larcasapet-backup-${getTodayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Backup JSON exportado!');
  };

  const handleRestoreJson = (file: File) => {
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const parsed = parseJsonBackupInput(String(ev.target?.result || ''));
        const res = await pushBackupPayloadToActiveCloud(parsed);
        showToast(
          `Backup restaurado na nuvem (${res.fichasCount} fichas, ${res.servicosCount} serviços)!`,
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Arquivo JSON inválido ou erro ao enviar para nuvem.';
        showToast(msg);
      }
    };
    reader.readAsText(file);
  };

  const handleClearLocalCache = () => {
    localStorage.removeItem(STORAGE_KEYS.fichas);
    localStorage.removeItem(STORAGE_KEYS.servicos);
    localStorage.removeItem(STORAGE_KEYS.clientesObs);
    localStorage.removeItem('vg_pet_photos_v1');
    setConfirmClearOpen(false);
    showToast('Cache local do navegador limpo.');
  };

  const handleUnlock = async () => {
    const hash = await hashPasscode(passInput);
    if (hash === config.passcodeHash) {
      sessionStorage.setItem('lar_casal_pet_unlocked', 'true');
      setUnlocked(true);
      setPassError(false);
      setPassInput('');
    } else {
      setPassError(true);
    }
  };

  const handleCheckCloud = async () => {
    if (isCloudflareMode) {
      await refreshCloudflarePortal(true);
      return;
    }
    setSyncStatus((prev) => ({ ...prev, state: 'syncing', message: 'Verificando conexão Firebase...' }));
    await testConnection();
    setSyncStatus({
      state: 'ok',
      message: 'Nuvem Firebase ativa em tempo real.',
      lastSyncedAt: new Date().toLocaleTimeString('pt-BR'),
      thumbsCount: fichas.filter((f) => Boolean(f.foto)).length,
    });
    showToast('Sincronização em tempo real ativa no Firebase!');
  };

  const openCreateFicha = () => {
    const now = new Date();
    const today = getTodayISO();
    const blank: Ficha = {
      id: -Date.now(),
      num: 'NOVA',
      dataCriacao: now.toLocaleDateString('pt-BR'),
      mesAno: `${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`,
      source: 'portal',
      categoriaServico: 'hospedagem',
      tipoServico: config.defaultTipoServico,
      comissaoPetlove: config.defaultTipoServico === 'petlove' ? config.defaultPetloveTaxa || 0 : 0,
      petNome: '',
      ownerNome: '',
      ownerTel: '',
      dataEntrada: today,
      dataSaida: today,
      numDias: 1,
      valorDiaria: config.defaultDiaria,
      total: config.defaultDiaria,
      itensTrouxe: [],
      status: 'active',
      petsAdicionaisData: [],
    };
    setModal({ kind: 'ficha-edit', draft: blank, isNew: true });
  };

  if (isClientFormRoute) {
    return <ClientIntakeForm />;
  }

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F3ED] p-5">
        <div className="w-full max-w-sm rounded-2xl border border-[#E6DFD5] bg-white p-8 text-center shadow-lg">
          <PawPrint className="mx-auto mb-3 h-8 w-8 animate-pulse text-[#D36F44]" />
          <h1 className="font-display text-3xl font-bold text-[#3D2618]">Lar Casal Pet</h1>
          <p className="mt-2 text-sm text-[#7A6052]">Conectando ao banco na nuvem...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F3ED] p-5">
        <div className="w-full max-w-md rounded-2xl border border-[#E6DFD5] bg-white p-6 text-center shadow-lg sm:p-8">
          <div className="mx-auto mb-4 flex items-center justify-center rounded-2xl border border-[#E6DFD5] bg-[#FDFBF8] p-3">
            <img
              src="/assets/aistudio/Design_sem_nome__4__3da4e45e.png"
              alt="Lar Casal Pet"
              referrerPolicy="no-referrer"
              className="max-h-40 w-auto object-contain"
            />
          </div>
          <h1 className="font-display text-3xl font-bold text-[#3D2618]">Lar Casal Pet</h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#7A6052]">
            Entre com sua conta Google autorizada para acessar suas fichas, agenda e financeiro{' '}
            {isCloudflareMode ? 'no Cloudflare D1' : 'na nuvem'}.
          </p>

          <button
            type="button"
            disabled={authBusy}
            onClick={() => void handleGoogleLogin()}
            className="mt-5 inline-flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl bg-[#3D2618] px-5 py-3 text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            <Cloud className="h-4 w-4 text-[#D36F44]" />
            {authBusy ? 'Abrindo login Google...' : 'Entrar com Google'}
          </button>

          {authError && (
            <p className="mt-3 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]">
              {authError}
            </p>
          )}

          <div className="mt-5 border-t border-[#E6DFD5] pt-4">
            <a
              href={activeWorkerUrl ? `?ficha=1&worker=${encodeURIComponent(activeWorkerUrl)}` : '?ficha=1'}
              className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-4 py-2 text-xs font-semibold text-[#3D2618] hover:border-[#D36F44]"
            >
              <ExternalLink className="h-3.5 w-3.5 text-[#D36F44]" />
              Abrir Ficha Online para Cliente
            </a>
          </div>
        </div>
      </div>
    );
  }

  if (permissionDenied) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F3ED] p-5">
        <div className="w-full max-w-md rounded-2xl border border-[#FECACA] bg-white p-8 text-center shadow-lg">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FEF2F2] text-[#C0392B]">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h1 className="font-display text-2xl font-bold text-[#3D2618]">Acesso não autorizado</h1>
          <p className="mt-2 text-sm text-[#7A6052]">
            A conta <strong className="text-[#3D2618]">{user.email}</strong> ainda não está liberada neste portal.
            Entre com <strong>{OWNER_ADMIN_EMAIL}</strong> ou peça ao administrador para adicionar este Gmail em Config.
          </p>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="mt-5 inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#3D2618] px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
          >
            <LogOut className="h-4 w-4" />
            Trocar conta Google
          </button>
        </div>
      </div>
    );
  }

  if (!unlocked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F8F3ED] p-5">
        <div className="w-full max-w-sm rounded-2xl border border-[#E6DFD5] bg-white p-8 text-center shadow-lg">
          <Lock className="mx-auto mb-3 h-8 w-8 text-[#D36F44]" />
          <h1 className="font-display text-3xl font-bold text-[#3D2618]">Lar Casal Pet</h1>
          <p className="mt-1 text-sm text-[#7A6052]">Digite sua senha para acessar o sistema</p>
          <input
            type="password"
            value={passInput}
            onChange={(e) => {
              setPassInput(e.target.value);
              setPassError(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleUnlock();
            }}
            placeholder="Digite a senha"
            className="mt-5 min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-4 text-sm text-[#3D2618] outline-none focus:border-[#D36F44]"
          />
          <button
            type="button"
            onClick={() => void handleUnlock()}
            className="mt-3 min-h-[46px] w-full rounded-xl bg-[#D36F44] text-sm font-semibold text-white hover:opacity-90"
          >
            Entrar
          </button>
          {passError && <p className="mt-3 text-xs font-semibold text-[#C0392B]">Senha incorreta. Tente novamente.</p>}
        </div>
      </div>
    );
  }

  const activeBadgeCount = fichas.filter((f) => f.status !== 'cancelled' && f.status !== 'completed').length;

  const navItems: Array<{ id: TabId; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: 'Início', icon: <Home className="h-4 w-4" /> },
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'cal', label: 'Agenda', icon: <Calendar className="h-4 w-4" /> },
    { id: 'db', label: `Fichas (${activeBadgeCount})`, icon: <FileText className="h-4 w-4" /> },
    { id: 'clients', label: 'Clientes', icon: <Users className="h-4 w-4" /> },
    { id: 'import', label: 'Importar', icon: <Download className="h-4 w-4" /> },
    { id: 'config', label: 'Config', icon: <Settings className="h-4 w-4" /> },
  ];

  const mobilePrimaryTabs: Array<{ id: TabId; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: 'Início', icon: <Home className="h-5 w-5" /> },
    { id: 'db', label: `Fichas (${activeBadgeCount})`, icon: <FileText className="h-5 w-5" /> },
    { id: 'cal', label: 'Agenda', icon: <Calendar className="h-5 w-5" /> },
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="h-5 w-5" /> },
  ];

  const mobileDrawerTabs: Array<{ id: TabId; label: string; desc: string; icon: React.ReactNode }> = [
    { id: 'clients', label: 'Clientes', desc: 'Histórico por tutor e anotações', icon: <Users className="h-5 w-5" /> },
    { id: 'import', label: 'Importar Ficha', desc: 'Colar código IMPORT:: do formulário', icon: <Download className="h-5 w-5" /> },
    { id: 'config', label: 'Configurações', desc: 'Diária, taxa Pet Love, nuvem e equipe', icon: <Settings className="h-5 w-5" /> },
  ];

  const isDrawerTabActive = activeTab === 'clients' || activeTab === 'import' || activeTab === 'config';

  const selectTab = (tab: TabId) => {
    setActiveTab(tab);
    setMoreMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#F8F3ED] pb-24 md:pb-8">
      <header className="sticky top-0 z-30 border-b border-[#E6DFD5] bg-[#3D2618] text-white">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-3 sm:px-4 md:gap-6">
          <button
            type="button"
            onClick={() => selectTab('home')}
            className="shrink-0 whitespace-nowrap font-display text-lg font-bold tracking-tight text-white sm:text-xl"
          >
            Lar Casal Pet
          </button>

          <nav className="hidden items-center gap-5 md:flex">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`min-h-[40px] shrink-0 whitespace-nowrap border-b-2 px-1 text-sm font-medium transition-colors ${
                  activeTab === item.id
                    ? 'border-[#D36F44] text-white'
                    : 'border-transparent text-white/70 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <button
            type="button"
            onClick={() => void handleCheckCloud()}
            disabled={syncStatus.state === 'syncing' || cloudLoading}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#D36F44] px-3 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60 sm:min-h-[40px] sm:px-3.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncStatus.state === 'syncing' || cloudLoading ? 'animate-spin' : ''}`} />
            <span>
              {syncStatus.state === 'syncing' || cloudLoading
                ? 'Conectando'
                : isCloudflareMode
                  ? 'Cloudflare D1'
                  : 'Nuvem Ativa'}
            </span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-3 py-4 sm:px-4 sm:py-6">
        {cloudWriteError && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B] shadow-xs">
            <div className="min-w-0 flex-1">
              <div className="font-bold">{cloudWriteError.title}</div>
              <div className="mt-0.5 text-xs leading-relaxed">{cloudWriteError.detail}</div>
            </div>
            <div className="flex items-center gap-2">
              {cloudWriteError.isPermission && (
                <button
                  type="button"
                  onClick={() => {
                    setModal({ kind: 'none' });
                    setActiveTab('config');
                    setCloudWriteError(null);
                  }}
                  className="min-h-[38px] rounded-xl bg-[#991B1B] px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90"
                >
                  Abrir Diagnóstico Firebase
                </button>
              )}
              <button
                type="button"
                onClick={() => setCloudWriteError(null)}
                aria-label="Fechar alerta"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#FECACA] bg-white text-[#991B1B] hover:bg-[#FEE2E2]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
        {recentClientFicha && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#D36F44]/50 bg-[#FFF8F3] px-4 py-3 text-sm text-[#3D2618] shadow-xs">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#D36F44] text-white">
                <Sparkles className="h-4 w-4" />
              </span>
              <div>
                <div className="font-bold">Nova ficha recebida do cliente!</div>
                <div className="text-xs text-[#7A6052]">
                  Pet: <strong className="text-[#3D2618]">{recentClientFicha.petNome}</strong> · Tutor:{' '}
                  {recentClientFicha.ownerNome}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setModal({ kind: 'ficha-view', fichaId: recentClientFicha.id });
                  setRecentClientFicha(null);
                }}
                className="min-h-[38px] rounded-xl bg-[#3D2618] px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90"
              >
                Abrir Ficha
              </button>
              <button
                type="button"
                onClick={() => setRecentClientFicha(null)}
                aria-label="Fechar aviso"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#E6DFD5] bg-white text-[#7A6052] hover:text-[#3D2618]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
        {activeTab === 'home' && (
          <HomeView
            fichas={fichas}
            servicos={servicos}
            tasks={tasks}
            config={config}
            onNavigate={setActiveTab}
            onOpenFicha={(fichaId) => setModal({ kind: 'ficha-view', fichaId })}
            onCreateFicha={openCreateFicha}
            onToast={showToast}
          />
        )}

        {activeTab === 'dashboard' && (
          <DashboardView
            fichas={fichas}
            tasks={tasks}
            config={config}
            onUpdateTasks={(next) => void handleUpdateTasks(next)}
          />
        )}

        {activeTab === 'cal' && (
          <CalendarView
            fichas={fichas}
            servicos={servicos}
            config={config}
            onOpenFicha={(fichaId) => setModal({ kind: 'ficha-view', fichaId })}
            onOpenService={(serviceId, defaultDate) => {
              const found = serviceId ? servicos.find((s) => s.id === serviceId) : null;
              const draft: Servico = found
                ? { ...found }
                : {
                    id: Date.now() * 1000 + Math.floor(Math.random() * 900),
                    tipo: 'creche',
                    petNome: '',
                    dataInicio: defaultDate || getTodayISO(),
                    dataFim: defaultDate || getTodayISO(),
                    valor: 0,
                  };
              setModal({ kind: 'service-edit', service: draft, isNew: !found });
            }}
            onOpenDayDetails={(dateStr) => setModal({ kind: 'day-details', dateStr })}
          />
        )}

        {activeTab === 'db' && (
          <FichasView
            fichas={fichas}
            config={config}
            onOpenFicha={(fichaId) => setModal({ kind: 'ficha-view', fichaId })}
            onCreateFicha={openCreateFicha}
            onMarkPaid={(id) => void handleUpdateFichaStatus(id, 'pay')}
          />
        )}

        {activeTab === 'clients' && (
          <ClientsView
            fichas={fichas}
            config={config}
            onOpenClient={(clientKey) => setModal({ kind: 'client-dossier', clientKey })}
          />
        )}

        {activeTab === 'import' && (
          <ImportView onConfirmImport={(d) => void handleConfirmImport(d)} onToast={showToast} />
        )}

        {activeTab === 'config' && (
          <ConfigView
            config={config}
            activeWorkerUrl={activeWorkerUrl}
            syncStatus={syncStatus}
            userEmail={user.email || ''}
            userUid={user.uid}
            staffEmails={staffEmails}
            fichasCount={fichas.length}
            servicosCount={servicos.length}
            onSaveConfig={(next) => void handleSaveConfig(next)}
            onConnectCloudflareWorker={handleConnectCloudflareWorker}
            onSaveStaffEmails={handleSaveStaffEmails}
            onMigrateBundledSeed={handleMigrateBundledSeed}
            onMigrateLocalToCloud={handleMigrateLocalToCloud}
            onImportJsonBin={handleImportFromJsonBin}
            onImportRawJson={handleImportRawJson}
            onExportJson={handleExportJson}
            onRestoreJson={handleRestoreJson}
            onClearLocalCache={() => setConfirmClearOpen(true)}
            onLogout={() => void handleLogout()}
            onToast={showToast}
          />
        )}
      </main>

      <nav className="fixed bottom-0 left-0 right-0 z-30 grid grid-cols-5 border-t border-[#E6DFD5] bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden">
        {mobilePrimaryTabs.map((item) => {
          const active = activeTab === item.id && !moreMenuOpen;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectTab(item.id)}
              className={`flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 text-[11px] font-semibold transition-colors ${
                active ? 'text-[#D36F44]' : 'text-[#7A6052]'
              }`}
            >
              {item.icon}
              <span className="truncate max-w-full">{item.id === 'db' ? `Fichas (${activeBadgeCount})` : item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreMenuOpen((prev) => !prev)}
          className={`flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 text-[11px] font-semibold transition-colors ${
            moreMenuOpen || isDrawerTabActive ? 'text-[#D36F44]' : 'text-[#7A6052]'
          }`}
        >
          <Menu className="h-5 w-5" />
          <span>Mais</span>
        </button>
      </nav>

      {moreMenuOpen && (
        <div
          className="fixed inset-0 z-40 flex items-end bg-[#3D2618]/50 backdrop-blur-[1px] md:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMoreMenuOpen(false);
          }}
        >
          <div className="w-full rounded-t-3xl border-t border-[#E6DFD5] bg-white px-4 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl">
            <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-[#E6DFD5]" />
            <div className="mb-3 flex items-center justify-between px-1">
              <span className="font-display text-lg font-bold text-[#3D2618]">Mais Opções</span>
              <button
                type="button"
                onClick={() => setMoreMenuOpen(false)}
                aria-label="Fechar menu"
                className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#E6DFD5] text-[#3D2618]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2">
              {mobileDrawerTabs.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectTab(item.id)}
                    className={`flex min-h-[54px] w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition-colors ${
                      active
                        ? 'border-[#D36F44] bg-[#FFF8F3] text-[#D36F44]'
                        : 'border-[#E6DFD5] bg-[#F8F3ED] text-[#3D2618]'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-[#D36F44] shadow-2xs">
                        {item.icon}
                      </span>
                      <div>
                        <div className="text-sm font-bold">{item.label}</div>
                        <div className="text-xs text-[#7A6052]">{item.desc}</div>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-[#7A6052]" />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <Modals
        modal={modal}
        fichas={fichas}
        servicos={servicos}
        clientesObs={clientesObs}
        config={config}
        onClose={() => setModal({ kind: 'none' })}
        onSetModal={setModal}
        onSaveFicha={(draft, isNew) => void handleSaveFicha(draft, isNew)}
        onDeleteFicha={(id) => void handleDeleteFicha(id)}
        onUpdateFichaStatus={(id, action) => void handleUpdateFichaStatus(id, action)}
        onSaveService={(srv, conv) => void handleSaveService(srv, conv)}
        onDeleteService={(id) => void handleDeleteService(id)}
        onSaveClientObs={(k, note) => void handleSaveClientObs(k, note)}
        onToast={showToast}
      />

      {confirmClearOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#3D2618]/60 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmClearOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E6DFD5] bg-white p-6 shadow-xl">
            <h2 className="font-display text-2xl font-bold text-[#3D2618]">Limpar cache local?</h2>
            <p className="mt-2 text-sm text-[#7A6052]">
              Os dados na nuvem permanecem salvos. Esta ação apaga apenas o cache e fotos armazenados localmente neste navegador.
            </p>
            <div className="mt-5 flex gap-3">
              <button
                type="button"
                onClick={handleClearLocalCache}
                className="min-h-[44px] flex-1 rounded-xl bg-[#C0392B] text-sm font-semibold text-white"
              >
                Limpar cache local
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="min-h-[44px] flex-1 rounded-xl border border-[#E6DFD5] text-sm font-semibold text-[#3D2618]"
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-16 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-[#3D2618] px-5 py-3 text-sm font-semibold text-white shadow-lg md:bottom-6">
          {toast}
        </div>
      )}
    </div>
  );
}
