import React, { useState } from 'react';
import {
  Bell,
  Calendar,
  CheckCircle2,
  ClipboardCopy,
  Download,
  FilePlus2,
  FileText,
  Home as HomeIcon,
  LayoutDashboard,
  LogOut,
  MessageCircle,
  PawPrint,
  ShoppingCart,
} from 'lucide-react';
import type { AppConfig, Ficha, Servico, TabId, TasksState } from '../types';
import {
  buildDailyReportText,
  buildWhatsAppReminderUrl,
  calcFicha,
  fmt,
  fmtDateBR,
  getAllPetNames,
  getPetsDisplayName,
  getServiceMeta,
  getTodayISO,
  getTomorrowISO,
  isFichaInMonth,
  isStayingNow,
  normalizeDateISO,
  summarizePayments,
} from '../utils/petHelpers';

interface HomeViewProps {
  fichas: Ficha[];
  servicos: Servico[];
  tasks: TasksState;
  config: AppConfig;
  onNavigate: (tab: TabId) => void;
  onOpenFicha: (id: number) => void;
  onCreateFicha?: () => void;
  onToast: (msg: string) => void;
}

const BRAND_ILLUSTRATION_URL = '/assets/aistudio/Design_sem_nome__4__3da4e45e.png';

export const HomeView: React.FC<HomeViewProps> = ({
  fichas,
  servicos,
  tasks,
  onNavigate,
  onOpenFicha,
  onCreateFicha,
  onToast,
}) => {
  const [imgError, setImgError] = useState(false);

  const now = new Date();
  const h = now.getHours();
  const saudacao = h >= 5 && h < 12 ? 'Bom dia' : h >= 12 && h < 18 ? 'Boa tarde' : 'Boa noite';
  const dateLabel = now.toLocaleDateString('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
  });
  const timeLabel = now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

  const activeFichas = fichas.filter((f) => f.status !== 'cancelled' && f.status !== 'completed' && !f._isService);
  const staying = activeFichas.filter(isStayingNow);

  const todayNoon = new Date();
  todayNoon.setHours(12, 0, 0, 0);
  const upcoming = activeFichas
    .filter((f) => {
      const ent = normalizeDateISO(f.dataEntrada);
      if (!ent) return false;
      const d = new Date(`${ent}T12:00:00`);
      const diff = (d.getTime() - todayNoon.getTime()) / 86400000;
      return diff >= 0 && diff <= 7;
    })
    .sort((a, b) => (normalizeDateISO(a.dataEntrada) || '').localeCompare(normalizeDateISO(b.dataEntrada) || ''));

  const currentMesAno = `${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
  const receitaPendenteMes = fichas
    .filter((f) => f.status !== 'cancelled' && f.status !== 'completed' && isFichaInMonth(f, currentMesAno) && !f.pagamentoRealizado)
    .reduce((sum, f) => {
      const liq = calcFicha(f).liquido;
      return sum + summarizePayments(liq, f).saldoRestante;
    }, 0);

  const todayStr = getTodayISO();
  const tomorrowStr = getTomorrowISO();

  const checkoutsToday = activeFichas
    .filter((f) => normalizeDateISO(f.dataSaida) === todayStr)
    .sort((a, b) => (a.horaSaida || '23:59').localeCompare(b.horaSaida || '23:59'));

  const lembretes = [
    ...activeFichas
      .filter((f) => normalizeDateISO(f.dataEntrada) === tomorrowStr && f.agendarLembrete)
      .map((f) => ({ item: f, isFicha: true })),
    ...servicos
      .filter((s) => normalizeDateISO(s.dataInicio) === tomorrowStr && s.agendarLembrete)
      .map((s) => ({ item: s, isFicha: false })),
  ];

  const pendingAltaTasks = tasks.alta.filter((t) => !t.feito);

  const handleCopyReport = async () => {
    const text = buildDailyReportText(fichas, servicos);
    try {
      await navigator.clipboard.writeText(text);
      onToast('Relatório do dia copiado!');
    } catch {
      onToast('Não foi possível copiar automaticamente.');
    }
  };

  return (
    <div className="space-y-4 sm:space-y-5">
      <section className="boutique-card overflow-hidden bg-white">
        <div className="grid items-center gap-5 p-5 sm:p-7 md:grid-cols-[1fr_270px] lg:grid-cols-[1fr_320px]">
          <div className="flex flex-col justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[#D36F44]">
                <span>Lar Casal Pet</span>
                <span aria-hidden="true" className="text-[#7A6052]">·</span>
                <span className="text-[#7A6052]">Hospedagem, Creche &amp; Pet Sitter</span>
              </div>

              <h1 className="mt-2 font-display text-3xl font-bold tracking-tight text-[#3D2618] sm:text-4xl lg:text-[2.75rem] lg:leading-[1.08]">
                {saudacao}!
              </h1>

              <p className="mt-1.5 text-sm capitalize text-[#7A6052]">
                {dateLabel} <span aria-hidden="true">·</span> <span className="tabular-nums">{timeLabel}</span>
              </p>

              <p className="mt-3 border-t border-dashed border-[#E6DFD5] pt-3 text-xs leading-relaxed text-[#5D4037] sm:text-sm tabular-nums">
                <strong className="font-semibold text-[#3D2618]">{staying.length}</strong> hospedado(s) agora{' '}
                <span aria-hidden="true" className="mx-1 text-[#7A6052]">·</span>{' '}
                <strong className="font-semibold text-[#3D2618]">{checkoutsToday.length}</strong> saída(s) hoje{' '}
                <span aria-hidden="true" className="mx-1 text-[#7A6052]">·</span>{' '}
                <strong className="font-semibold text-[#D36F44]">{lembretes.length}</strong> lembrete(s) para amanhã
              </p>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              {onCreateFicha && (
                <button
                  type="button"
                  onClick={onCreateFicha}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#D36F44] px-5 py-2.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 sm:flex-initial sm:text-sm"
                >
                  <FilePlus2 className="h-4 w-4 shrink-0" />
                  Nova Ficha
                </button>
              )}
              <button
                type="button"
                onClick={handleCopyReport}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-[#3D2618]/25 bg-[#F8F3ED] px-4 py-2.5 text-xs font-semibold text-[#3D2618] transition-colors hover:border-[#D36F44] hover:bg-[#F4DFD5]/60 sm:flex-initial sm:text-sm"
              >
                <ClipboardCopy className="h-4 w-4 shrink-0 text-[#D36F44]" />
                Copiar Relatório do Dia
              </button>
            </div>
          </div>

          <div className="order-first flex items-center justify-center rounded-2xl border border-[#E6DFD5] bg-[#FDFBF8] p-3 md:order-last md:p-4">
            {!imgError ? (
              <img
                src={BRAND_ILLUSTRATION_URL}
                alt="Ilustração oficial do Lar Casal Pet com o casal, gato e cachorro"
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="max-h-[168px] w-auto object-contain sm:max-h-[196px] md:max-h-[210px]"
              />
            ) : (
              <div className="flex h-40 w-full flex-col items-center justify-center gap-2 text-[#D36F44]">
                <PawPrint className="h-12 w-12" />
                <span className="font-display text-lg font-bold text-[#3D2618]">Lar Casal Pet</span>
              </div>
            )}
          </div>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { tab: 'import' as TabId, label: 'Importar Ficha', icon: Download },
          { tab: 'cal' as TabId, label: 'Abrir Agenda', icon: Calendar },
          { tab: 'db' as TabId, label: 'Banco de Fichas', icon: FileText },
          { tab: 'dashboard' as TabId, label: 'Dashboard', icon: LayoutDashboard },
        ].map((action) => {
          const Icon = action.icon;
          return (
            <button
              key={action.tab}
              type="button"
              onClick={() => onNavigate(action.tab)}
              className="boutique-card group flex min-h-[88px] flex-col items-center justify-center gap-2 p-4 text-center transition-colors hover:border-[#D36F44] hover:bg-[#FDFBF8]"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F4DFD5] text-[#D36F44] transition-colors group-hover:bg-[#D36F44] group-hover:text-white">
                <Icon className="h-5 w-5" />
              </span>
              <span className="whitespace-nowrap text-xs font-semibold text-[#3D2618] sm:text-sm">{action.label}</span>
            </button>
          );
        })}
      </section>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4 tabular-nums">
        <div className="boutique-card p-4 text-center">
          <div className="font-display text-3xl font-bold text-[#D36F44]">
            {activeFichas.length + servicos.length}
          </div>
          <div className="mt-1 text-xs font-medium text-[#7A6052]">Total Ativas</div>
        </div>
        <div className="boutique-card p-4 text-center">
          <div className="font-display text-3xl font-bold text-[#3D2618]">{staying.length}</div>
          <div className="mt-1 text-xs font-medium text-[#7A6052]">Hospedados Agora</div>
        </div>
        <div className="boutique-card p-4 text-center">
          <div className="font-display text-3xl font-bold text-[#D36F44]">{upcoming.length}</div>
          <div className="mt-1 text-xs font-medium text-[#7A6052]">Check-ins (7 dias)</div>
        </div>
        <div className="boutique-card p-4 text-center">
          <div className="font-display text-2xl font-bold text-[#3D2618] sm:text-3xl">
            {fmt(receitaPendenteMes)}
          </div>
          <div className="mt-1 text-xs font-medium text-[#7A6052]">A Receber (Mês)</div>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="boutique-card p-5">
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#E6DFD5] pb-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F4DFD5] text-[#D36F44]">
                <ShoppingCart className="h-4 w-4" />
              </span>
              <h2 className="font-display text-xl font-bold text-[#3D2618]">
                Prioridades Máximas Pendentes
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="min-h-[36px] whitespace-nowrap text-xs font-semibold text-[#D36F44] hover:underline"
            >
              Ver todas →
            </button>
          </div>
          {pendingAltaTasks.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#7A6052]">
              Tudo em ordem. Nenhuma prioridade máxima pendente.
            </p>
          ) : (
            <ul className="divide-y divide-dashed divide-[#E6DFD5]">
              {pendingAltaTasks.map((t) => (
                <li
                  key={t.id}
                  className="flex items-center justify-between gap-2 py-2.5 text-sm font-medium text-[#3D2618]"
                >
                  <span>• {t.texto}</span>
                  <span className="shrink-0 text-xs font-semibold text-[#C0392B]">Alta</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="boutique-card p-5">
          <div className="mb-3 flex items-center gap-2.5 border-b border-[#E6DFD5] pb-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#ECFDF5] text-[#1E7E48]">
              <Bell className="h-4 w-4" />
            </span>
            <h2 className="font-display text-xl font-bold text-[#3D2618]">
              Lembretes de Véspera (WhatsApp)
            </h2>
          </div>
          {lembretes.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#7A6052]">
              Nenhum lembrete agendado para amanhã.
            </p>
          ) : (
            <div className="divide-y divide-[#E6DFD5]">
              {lembretes.map(({ item, isFicha }) => {
                const url = buildWhatsAppReminderUrl(item, isFicha);
                const title = isFicha ? getPetsDisplayName(item as Ficha) : (item as Servico).petNome;
                const tipoLabel = isFicha
                  ? 'Hospedagem'
                  : getServiceMeta((item as Servico).tipo).label;
                const tutor = (item as Ficha).ownerNome || (item as Servico).contato || '—';
                const photo = item.foto;
                return (
                  <div
                    key={`${isFicha ? 'f' : 's'}-${item.id}`}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E6DFD5] bg-[#F4DFD5] text-xs font-bold text-[#3D2618]">
                        {photo ? (
                          <img
                            src={photo}
                            alt={title}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          title.slice(0, 2).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-[#3D2618]">{title}</div>
                        <div className="text-xs text-[#7A6052]">
                          {tipoLabel} · Tutor: {tutor} · Amanhã
                        </div>
                      </div>
                    </div>
                    {url ? (
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#1E7E48] px-3.5 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-90"
                      >
                        <MessageCircle className="h-4 w-4" />
                        Enviar WhatsApp
                      </a>
                    ) : (
                      <span className="text-xs font-medium text-[#C0392B]">Sem telefone</span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <section className="boutique-card p-5">
        <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#E6DFD5] pb-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F4DFD5] text-[#D36F44]">
              <LogOut className="h-4 w-4" />
            </span>
            <h2 className="font-display text-xl font-bold text-[#3D2618]">
              Saídas de Hoje (Check-outs)
            </h2>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('cal')}
            className="min-h-[36px] whitespace-nowrap text-xs font-semibold text-[#D36F44] hover:underline"
          >
            Ver calendário →
          </button>
        </div>
        {checkoutsToday.length === 0 ? (
          <p className="py-6 text-center text-sm text-[#7A6052]">Nenhuma saída prevista para hoje.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {checkoutsToday.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => onOpenFicha(f.id)}
                className="flex w-full items-start gap-3.5 rounded-xl border border-[#E6DFD5] bg-[#FDFBF8] p-4 text-left transition-colors hover:border-[#D36F44]"
              >
                <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E6DFD5] bg-[#F4DFD5] text-sm font-bold text-[#3D2618]">
                  {f.foto ? (
                    <img
                      src={f.foto}
                      alt={getPetsDisplayName(f)}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    getPetsDisplayName(f).slice(0, 2).toUpperCase()
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#3D2618]">{getPetsDisplayName(f)}</span>
                    <span className="shrink-0 text-xs font-semibold text-[#D36F44] tabular-nums">
                      {f.horaSaida ? `Saída ${f.horaSaida}` : 'Sai hoje'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#7A6052]">
                    Tutor: {f.ownerNome || '—'} · {f.ownerTel || 'Sem WhatsApp'}
                  </p>
                  {f.itensTrouxe && f.itensTrouxe.length > 0 ? (
                    <p className="mt-2 text-xs text-[#3D2618]">
                      <span className="font-semibold text-[#7A6052]">Devolver: </span>
                      {f.itensTrouxe.join(' · ')}
                    </p>
                  ) : (
                    <p className="mt-2 text-xs italic text-[#7A6052]">Nenhum item registrado.</p>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="boutique-card p-5">
          <div className="mb-3 flex items-center gap-2.5 border-b border-[#E6DFD5] pb-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F4DFD5] text-[#D36F44]">
              <Calendar className="h-4 w-4" />
            </span>
            <h2 className="font-display text-xl font-bold text-[#3D2618]">
              Próximos Check-ins (7 dias)
            </h2>
          </div>
          {upcoming.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#7A6052]">
              Nenhum check-in agendado para os próximos 7 dias.
            </p>
          ) : (
            <div className="divide-y divide-[#E6DFD5]">
              {upcoming.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onOpenFicha(f.id)}
                  className="flex min-h-[58px] w-full items-center gap-3 py-2.5 text-left transition-colors hover:bg-[#F8F3ED]/60"
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E6DFD5] bg-[#F4DFD5] text-xs font-bold text-[#3D2618]">
                    {f.foto ? (
                      <img
                        src={f.foto}
                        alt={getPetsDisplayName(f)}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      getPetsDisplayName(f).slice(0, 2).toUpperCase()
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-[#3D2618]">{getAllPetNames(f)}</div>
                    <div className="text-xs text-[#7A6052]">
                      Tutor: {f.ownerNome || '—'} · {f.numDias} diária(s)
                    </div>
                  </div>
                  <div className="whitespace-nowrap text-xs font-semibold text-[#3D2618] tabular-nums">
                    {fmtDateBR(f.dataEntrada)}
                    {f.horaEntrada ? ` ${f.horaEntrada}` : ''}
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="boutique-card p-5">
          <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#E6DFD5] pb-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EFEBE9] text-[#3D2618]">
                <HomeIcon className="h-4 w-4" />
              </span>
              <h2 className="font-display text-xl font-bold text-[#3D2618]">Hospedados Agora</h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('db')}
              className="min-h-[36px] whitespace-nowrap text-xs font-semibold text-[#D36F44] hover:underline"
            >
              Ver fichas →
            </button>
          </div>
          {staying.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#7A6052]">Nenhum pet hospedado no momento.</p>
          ) : (
            <div className="divide-y divide-[#E6DFD5]">
              {staying.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onOpenFicha(f.id)}
                  className="flex min-h-[58px] w-full items-center gap-3 py-2.5 text-left transition-colors hover:bg-[#F8F3ED]/60"
                >
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E6DFD5] bg-[#F4DFD5] text-xs font-bold text-[#3D2618]">
                    {f.foto ? (
                      <img
                        src={f.foto}
                        alt={getPetsDisplayName(f)}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      getPetsDisplayName(f).slice(0, 2).toUpperCase()
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 font-semibold text-[#3D2618]">
                      <span>{getPetsDisplayName(f)}</span>
                      {f.pagamentoRealizado && <CheckCircle2 className="h-3.5 w-3.5 text-[#1E7E48]" />}
                    </div>
                    <div className="text-xs text-[#7A6052]">Tutor: {f.ownerNome || '—'}</div>
                  </div>
                  <div className="whitespace-nowrap text-xs font-semibold text-[#3D2618] tabular-nums">
                    {fmtDateBR(f.dataEntrada)} → {fmtDateBR(f.dataSaida)}
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
