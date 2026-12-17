import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  ChevronDown,
  Clock,
  Filter,
  PawPrint,
  Percent,
  Plus,
  ShoppingCart,
  Trash2,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { AppConfig, Ficha, ServiceCategory, TaskPriority, TasksState } from '../types';
import {
  buildMonthlyStats,
  calcFicha,
  fmt,
  getFichaCategory,
  getFichaFinanceMonthKey,
  getPaymentsList,
  getPetsCount,
  getServiceMeta,
  isFichaInMonth,
  summarizePayments,
} from '../utils/petHelpers';

interface DashboardViewProps {
  fichas: Ficha[];
  tasks: TasksState;
  config: AppConfig;
  onUpdateTasks: (next: TasksState) => void;
}

type ChartMetric = 'liquido' | 'pendente' | 'guests';
type OrigemFilter = 'all' | 'particular' | 'petlove' | 'client_form';
type PagamentoFilter = 'all' | 'pago' | 'parcial' | 'pendente';

export const DashboardView: React.FC<DashboardViewProps> = ({ fichas, tasks, onUpdateTasks }) => {
  const [newTaskText, setNewTaskText] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('alta');
  const [metric, setMetric] = useState<ChartMetric>('liquido');
  const [selectedMes, setSelectedMes] = useState<string>('');

  const [mesFilter, setMesFilter] = useState('');
  const [categoriaFilter, setCategoriaFilter] = useState<'all' | ServiceCategory>('all');
  const [origemFilter, setOrigemFilter] = useState<OrigemFilter>('all');
  const [pagamentoFilter, setPagamentoFilter] = useState<PagamentoFilter>('all');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const handleAddTask = () => {
    const trimmed = newTaskText.trim();
    if (!trimmed) return;
    const next: TasksState = {
      ...tasks,
      [priority]: [...tasks[priority], { id: Date.now(), texto: trimmed, feito: false }],
    };
    onUpdateTasks(next);
    setNewTaskText('');
  };

  const handleToggle = (prio: TaskPriority, id: number) => {
    onUpdateTasks({
      ...tasks,
      [prio]: tasks[prio].map((t) => (t.id === id ? { ...t, feito: !t.feito } : t)),
    });
  };

  const handleDelete = (prio: TaskPriority, id: number) => {
    onUpdateTasks({
      ...tasks,
      [prio]: tasks[prio].filter((t) => t.id !== id),
    });
  };

  const availableMonths = useMemo(() => {
    const months = new Set<string>();
    for (const f of fichas) {
      const k = getFichaFinanceMonthKey(f);
      if (k !== 'Sem Data') months.add(k);
    }
    return Array.from(months).sort((a, b) => {
      const [ma, ya] = a.split('/');
      const [mb, yb] = b.split('/');
      return new Date(`${ya}-${ma}-01`).getTime() - new Date(`${yb}-${mb}-01`).getTime();
    });
  }, [fichas]);

  const activeFiltersCount = useMemo(() => {
    let n = 0;
    if (mesFilter) n += 1;
    if (categoriaFilter !== 'all') n += 1;
    if (origemFilter !== 'all') n += 1;
    if (pagamentoFilter !== 'all') n += 1;
    return n;
  }, [mesFilter, categoriaFilter, origemFilter, pagamentoFilter]);

  const filteredFichas = useMemo(() => {
    return fichas.filter((f) => {
      if (mesFilter && !isFichaInMonth(f, mesFilter)) return false;
      if (categoriaFilter !== 'all' && getFichaCategory(f) !== categoriaFilter) return false;
      if (origemFilter === 'particular' && f.tipoServico === 'petlove') return false;
      if (origemFilter === 'petlove' && f.tipoServico !== 'petlove') return false;
      if (origemFilter === 'client_form' && f.source !== 'client_form') return false;
      if (pagamentoFilter !== 'all') {
        const c = calcFicha(f);
        const pay = summarizePayments(c.liquido, f);
        if (pagamentoFilter === 'pago' && !pay.pagoIntegral) return false;
        if (pagamentoFilter === 'parcial' && (!pay.adiantado || pay.pagoIntegral)) return false;
        if (pagamentoFilter === 'pendente' && (pay.pagoIntegral || pay.adiantado)) return false;
      }
      return true;
    });
  }, [fichas, mesFilter, categoriaFilter, origemFilter, pagamentoFilter]);

  const monthlyStats = useMemo(() => buildMonthlyStats(filteredFichas), [filteredFichas]);

  const totals = useMemo(() => {
    const valid = filteredFichas.filter((f) => f.status !== 'cancelled');
    const cancelled = filteredFichas.filter((f) => f.status === 'cancelled');

    let totalBruto = 0;
    let totalComissao = 0;
    let totalLiquido = 0;
    let totalRecebido = 0;
    let totalPendente = 0;
    let pendingStays = 0;
    let particularTotal = 0;
    let petloveTotal = 0;
    let petloveBruto = 0;
    let petloveComissao = 0;
    let particularCount = 0;
    let petloveCount = 0;
    let totalGuests = 0;

    const categoryMap: Record<ServiceCategory, { count: number; liquido: number }> = {
      hospedagem: { count: 0, liquido: 0 },
      creche: { count: 0, liquido: 0 },
      petsitter: { count: 0, liquido: 0 },
    };

    const paymentMethodMap = new Map<string, { amount: number; count: number }>();

    for (const f of valid) {
      const c = calcFicha(f);
      const pay = summarizePayments(c.liquido, f);
      totalBruto += c.bruto;
      totalComissao += c.comissao;
      totalLiquido += c.liquido;
      totalRecebido += pay.valorPago;
      totalPendente += pay.saldoRestante;
      if (pay.saldoRestante > 0.01) pendingStays += 1;
      totalGuests += Math.max(1, getPetsCount(f));

      const cat = getFichaCategory(f);
      categoryMap[cat].count += 1;
      categoryMap[cat].liquido += c.liquido;

      if (c.isPL) {
        petloveTotal += c.liquido;
        petloveBruto += c.bruto;
        petloveComissao += c.comissao;
        petloveCount += 1;
      } else {
        particularTotal += c.liquido;
        particularCount += 1;
      }

      const items = getPaymentsList(f);
      if (items.length > 0) {
        for (const item of items) {
          const val = Number(item.valor) || 0;
          if (val <= 0) continue;
          const label = item.forma || 'Outro';
          const prev = paymentMethodMap.get(label) || { amount: 0, count: 0 };
          paymentMethodMap.set(label, { amount: prev.amount + val, count: prev.count + 1 });
        }
      } else if (pay.valorPago > 0) {
        const label = f.formaPagamento || 'Não informado';
        const prev = paymentMethodMap.get(label) || { amount: 0, count: 0 };
        paymentMethodMap.set(label, { amount: prev.amount + pay.valorPago, count: prev.count + 1 });
      }
    }

    const cancelledTotal = cancelled.reduce((sum, f) => sum + calcFicha(f).liquido, 0);
    const totalStays = particularCount + petloveCount;
    const particularShare = totalLiquido > 0 ? Math.round((particularTotal / totalLiquido) * 100) : 0;
    const petloveShare = totalLiquido > 0 ? 100 - particularShare : 0;
    const receivedPct = totalLiquido > 0 ? Math.round((totalRecebido / totalLiquido) * 100) : 0;

    const paymentMethods = Array.from(paymentMethodMap.entries())
      .map(([forma, data]) => ({ forma, amount: data.amount, count: data.count }))
      .sort((a, b) => b.amount - a.amount);

    const categories = (['hospedagem', 'creche', 'petsitter'] as ServiceCategory[]).map((cat) => ({
      cat,
      label: getServiceMeta(cat).label,
      color: getServiceMeta(cat).color,
      count: categoryMap[cat].count,
      liquido: categoryMap[cat].liquido,
    }));

    return {
      totalBruto,
      totalComissao,
      totalLiquido,
      totalRecebido,
      totalPendente,
      pendingStays,
      particularTotal,
      petloveTotal,
      petloveBruto,
      petloveComissao,
      particularCount,
      petloveCount,
      totalStays,
      totalGuests,
      cancelledCount: cancelled.length,
      cancelledTotal,
      particularShare,
      petloveShare,
      receivedPct,
      paymentMethods,
      categories,
    };
  }, [filteredFichas]);

  const activeBucket =
    monthlyStats.find((m) => m.mesAno === selectedMes) ||
    monthlyStats[monthlyStats.length - 1] ||
    null;

  const getMetricValue = (m: (typeof monthlyStats)[number]) => {
    if (metric === 'guests') return m.guests;
    if (metric === 'pendente') return m.pendente;
    return m.liquido;
  };

  const maxMetricVal = Math.max(...monthlyStats.map(getMetricValue), 1);

  const columns: Array<{ key: TaskPriority; label: string; accent: string; badgeBg: string }> = [
    { key: 'alta', label: 'Prioridade Máxima', accent: 'text-[#C0392B]', badgeBg: 'bg-[#FBE8E6] text-[#C0392B]' },
    { key: 'media', label: 'Prioridade Média', accent: 'text-[#9A6B16]', badgeBg: 'bg-[#FFF7E6] text-[#9A6B16]' },
    { key: 'baixa', label: 'Prioridade Mínima', accent: 'text-[#7A6052]', badgeBg: 'bg-[#EFEBE9] text-[#5D4037]' },
  ];

  const chartHeight = 176;
  const maxMethodAmount = Math.max(...totals.paymentMethods.map((m) => m.amount), 1);

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#3D2618] sm:text-3xl">Dashboard do Hotel</h1>
          <p className="text-xs text-[#7A6052]">
            Receita líquida real descontando comissões e excluindo estadias canceladas
          </p>
        </div>
      </div>

      <section className="boutique-card p-3.5 sm:p-4">
        <div className="flex items-center justify-between gap-2 md:hidden">
          <button
            type="button"
            onClick={() => setMobileFiltersOpen((prev) => !prev)}
            className="inline-flex min-h-[40px] flex-1 items-center justify-between gap-2 rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-3.5 py-1.5 text-xs font-semibold text-[#3D2618]"
          >
            <span className="inline-flex items-center gap-1.5">
              <Filter className="h-3.5 w-3.5 text-[#D36F44]" />
              Filtros do Dashboard
              {activeFiltersCount > 0 && (
                <span className="rounded-md bg-[#D36F44] px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {activeFiltersCount}
                </span>
              )}
            </span>
            <ChevronDown className={`h-4 w-4 transition-transform ${mobileFiltersOpen ? 'rotate-180' : ''}`} />
          </button>
          {activeFiltersCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setMesFilter('');
                setCategoriaFilter('all');
                setOrigemFilter('all');
                setPagamentoFilter('all');
              }}
              className="min-h-[40px] rounded-xl border border-[#E6DFD5] px-3 py-1.5 text-xs font-semibold text-[#3D2618]"
            >
              Limpar
            </button>
          )}
        </div>

        <div
          className={`${
            mobileFiltersOpen ? 'mt-3 grid' : 'hidden'
          } grid-cols-1 gap-2 sm:grid-cols-2 md:mt-0 md:grid md:grid-cols-4 md:gap-3`}
        >
          <select
            value={mesFilter}
            onChange={(e) => setMesFilter(e.target.value)}
            aria-label="Filtrar mês no dashboard"
            className="min-h-[40px] rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-3 py-1.5 text-xs font-semibold text-[#3D2618] outline-none focus:border-[#D36F44]"
          >
            <option value="">Todos os meses</option>
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                Mês: {m}
              </option>
            ))}
          </select>

          <select
            value={categoriaFilter}
            onChange={(e) => setCategoriaFilter(e.target.value as 'all' | ServiceCategory)}
            aria-label="Filtrar modalidade no dashboard"
            className="min-h-[40px] rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-3 py-1.5 text-xs font-semibold text-[#3D2618] outline-none focus:border-[#D36F44]"
          >
            <option value="all">Todas modalidades</option>
            <option value="hospedagem">Hospedagem</option>
            <option value="creche">Creche</option>
            <option value="petsitter">Petsitter</option>
          </select>

          <select
            value={origemFilter}
            onChange={(e) => setOrigemFilter(e.target.value as OrigemFilter)}
            aria-label="Filtrar origem no dashboard"
            className="min-h-[40px] rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-3 py-1.5 text-xs font-semibold text-[#3D2618] outline-none focus:border-[#D36F44]"
          >
            <option value="all">Todas origens</option>
            <option value="particular">Particular</option>
            <option value="petlove">Pet Love</option>
            <option value="client_form">Via Link Cliente</option>
          </select>

          <div className="flex gap-2">
            <select
              value={pagamentoFilter}
              onChange={(e) => setPagamentoFilter(e.target.value as PagamentoFilter)}
              aria-label="Filtrar pagamento no dashboard"
              className="min-h-[40px] flex-1 rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-3 py-1.5 text-xs font-semibold text-[#3D2618] outline-none focus:border-[#D36F44]"
            >
              <option value="all">Todos pagamentos</option>
              <option value="pago">Pagos integral</option>
              <option value="parcial">Adiantados / Parciais</option>
              <option value="pendente">Em aberto</option>
            </select>
            {activeFiltersCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMesFilter('');
                  setCategoriaFilter('all');
                  setOrigemFilter('all');
                  setPagamentoFilter('all');
                }}
                className="hidden min-h-[40px] rounded-xl border border-[#E6DFD5] px-3 py-1.5 text-xs font-semibold text-[#3D2618] hover:bg-[#F8F3ED] md:inline-flex md:items-center"
              >
                Limpar
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 tabular-nums">
        <div className="boutique-card border-[#D36F44]/40 bg-[#FFF8F3] p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wider text-[#D36F44]">
            <span>Lucro Líquido Real</span>
            <TrendingUp className="h-4 w-4 text-[#D36F44]" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-[#3D2618] sm:text-3xl">
            {fmt(totals.totalLiquido)}
          </div>
          <div className="mt-1 text-xs text-[#7A6052]">
            Bruto {fmt(totals.totalBruto)} · −{fmt(totals.totalComissao)} comissões
          </div>
        </div>

        <div className="boutique-card p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wider text-[#7A6052]">
            <span>Já Recebido</span>
            <CheckCircle2 className="h-4 w-4 text-[#1E7E48]" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-[#1E7E48] sm:text-3xl">
            {fmt(totals.totalRecebido)}
          </div>
          <div className="mt-1 text-xs text-[#7A6052]">{totals.receivedPct}% do lucro líquido</div>
        </div>

        <div className="boutique-card p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wider text-[#7A6052]">
            <span>A Receber (Pendente)</span>
            <Clock className="h-4 w-4 text-[#D36F44]" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-[#D36F44] sm:text-3xl">
            {fmt(totals.totalPendente)}
          </div>
          <div className="mt-1 text-xs text-[#7A6052]">
            {totals.pendingStays} estadia(s) em aberto
          </div>
        </div>

        <div className="boutique-card p-4">
          <div className="flex items-center justify-between gap-2 text-xs font-semibold uppercase tracking-wider text-[#7A6052]">
            <span>Hóspedes & Status</span>
            <PawPrint className="h-4 w-4 text-[#3D2618]" />
          </div>
          <div className="mt-2 font-display text-2xl font-bold text-[#3D2618] sm:text-3xl">
            {totals.totalGuests} pets
          </div>
          <div className="mt-1 text-xs text-[#7A6052]">
            {totals.totalStays} válidas · {totals.cancelledCount} cancelada(s) ({fmt(totals.cancelledTotal)})
          </div>
        </div>
      </section>

      <section className="boutique-card p-4 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-[#E6DFD5] pb-3.5">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EFEBE9] text-[#3D2618]">
              <BarChart3 className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-display text-xl font-bold text-[#3D2618]">
                Evolução Mensal Interativa
              </h2>
              <p className="text-xs text-[#7A6052]">
                Particular por check-in · Pet Love na quarta-feira de repasse (se cair após a virada, entra no próximo mês)
              </p>
            </div>
          </div>

          <div className="flex w-full flex-wrap gap-1 rounded-xl bg-[#F8F3ED] p-1 sm:w-auto">
            {(
              [
                { id: 'liquido', label: 'Líquido Real' },
                { id: 'pendente', label: 'A Receber' },
                { id: 'guests', label: 'Hóspedes' },
              ] as Array<{ id: ChartMetric; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setMetric(opt.id)}
                className={`min-h-[36px] flex-1 rounded-lg px-3 py-1 text-xs font-semibold transition-colors sm:flex-none ${
                  metric === opt.id ? 'bg-[#3D2618] text-white' : 'text-[#7A6052] hover:text-[#3D2618]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {monthlyStats.length === 0 ? (
          <p className="py-8 text-center text-sm text-[#7A6052]">
            Ainda não há dados de estadias para os filtros selecionados.
          </p>
        ) : (
          <div className="grid gap-5 lg:grid-cols-3 tabular-nums">
            <div className="min-w-0 lg:col-span-2">
              <div className="overflow-x-auto rounded-xl border border-[#E6DFD5] bg-[#F8F3ED]/60 p-3 sm:p-4">
                <div
                  className="flex min-w-[540px] items-end gap-2.5 pt-6"
                  style={{ height: `${chartHeight + 56}px` }}
                >
                  {monthlyStats.map((m) => {
                    const val = getMetricValue(m);
                    const ratio = val > 0 ? Math.max(0.06, val / maxMetricVal) : 0;
                    const barPx = Math.round(ratio * chartHeight);
                    const isActive = activeBucket?.mesAno === m.mesAno;

                    return (
                      <button
                        key={m.mesAno}
                        type="button"
                        onClick={() => setSelectedMes(m.mesAno)}
                        className={`group flex flex-1 flex-col items-center justify-end gap-1.5 rounded-lg px-1 py-1 transition-colors ${
                          isActive ? 'bg-white shadow-xs' : 'hover:bg-white/60'
                        }`}
                      >
                        <span
                          className={`whitespace-nowrap text-[10px] font-bold transition-opacity ${
                            isActive ? 'text-[#D36F44] opacity-100' : 'text-[#7A6052] opacity-85 group-hover:opacity-100'
                          }`}
                        >
                          {metric === 'guests' ? `${val}` : fmt(val)}
                        </span>

                        {metric === 'guests' ? (
                          <div
                            className={`w-full max-w-[44px] rounded-t-lg transition-all ${
                              isActive ? 'bg-[#D36F44]' : 'bg-[#3D2618] group-hover:bg-[#5D4037]'
                            }`}
                            style={{ height: `${Math.max(6, barPx)}px` }}
                          />
                        ) : (
                          (() => {
                            const partVal = metric === 'pendente' ? m.particularPendente : m.particularLiquido;
                            const plVal = metric === 'pendente' ? m.petlovePendente : m.petloveLiquido;
                            const partH = val > 0 ? Math.round((partVal / val) * barPx) : 0;
                            const plH = Math.max(0, barPx - partH);
                            return (
                              <div
                                className={`flex w-full max-w-[44px] flex-col justify-end overflow-hidden rounded-t-lg border transition-all ${
                                  isActive ? 'border-[#D36F44]' : 'border-transparent'
                                }`}
                                style={{ height: `${Math.max(6, barPx)}px` }}
                              >
                                {plH > 0 && <div className="w-full bg-[#D36F44]" style={{ height: `${plH}px` }} />}
                                {partH > 0 && <div className="w-full bg-[#3D2618]" style={{ height: `${partH}px` }} />}
                              </div>
                            );
                          })()
                        )}

                        <span
                          className={`text-[11px] font-semibold ${
                            isActive ? 'text-[#D36F44]' : 'text-[#3D2618]'
                          }`}
                        >
                          {m.mesAno}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {metric !== 'guests' && (
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-4 border-t border-[#E6DFD5] pt-2.5 text-xs text-[#7A6052]">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-xs bg-[#3D2618]" />
                      Particular
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-xs bg-[#D36F44]" />
                      Pet Love (Líquido)
                    </span>
                  </div>
                )}
              </div>
            </div>

            {activeBucket && (
              <div className="flex flex-col justify-between rounded-xl border border-[#D36F44]/40 bg-[#F8F3ED] p-4">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#D36F44]">
                    Detalhe do Mês
                  </div>
                  <div className="font-display text-2xl font-bold text-[#3D2618]">{activeBucket.mesAno}</div>

                  <div className="mt-3 space-y-2 border-y border-dashed border-[#E6DFD5] py-3 text-xs">
                    <div className="flex justify-between">
                      <span className="text-[#7A6052]">Receita Bruta</span>
                      <strong className="text-[#3D2618]">{fmt(activeBucket.bruto)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#7A6052]">Comissões descontadas</span>
                      <strong className="text-[#C0392B]">− {fmt(activeBucket.comissao)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="font-semibold text-[#3D2618]">Lucro Líquido Real</span>
                      <strong className="text-[#1E7E48]">{fmt(activeBucket.liquido)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#7A6052]">Já recebido</span>
                      <strong className="text-[#1E7E48]">{fmt(activeBucket.recebido)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#7A6052]">A receber</span>
                      <strong className="text-[#D36F44]">{fmt(activeBucket.pendente)}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#7A6052]">Hóspedes / Estadias</span>
                      <strong className="text-[#3D2618]">
                        {activeBucket.guests} pets · {activeBucket.staysCount} estadias
                      </strong>
                    </div>
                  </div>

                  <div className="mt-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between rounded-lg border border-[#E6DFD5] bg-white px-3 py-2">
                      <span className="font-semibold text-[#3D2618]">Particular ({activeBucket.particularCount})</span>
                      <strong className="text-[#3D2618]">{fmt(activeBucket.particularLiquido)}</strong>
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-[#D36F44]/30 bg-white px-3 py-2">
                      <span className="font-semibold text-[#D36F44]">Pet Love ({activeBucket.petloveCount})</span>
                      <strong className="text-[#D36F44]">{fmt(activeBucket.petloveLiquido)}</strong>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      <section className="boutique-card p-4 sm:p-6 tabular-nums">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DFD5] pb-3">
          <div>
            <h2 className="font-display text-xl font-bold text-[#3D2618]">
              Comparativo Particular × Pet Love (Líquido)
            </h2>
            <p className="text-xs text-[#7A6052]">
              Participação na receita líquida após descontar comissões Pet Love e cancelamentos
            </p>
          </div>
          <span className="text-xs font-bold text-[#3D2618]">
            {totals.particularShare}% Particular · {totals.petloveShare}% Pet Love
          </span>
        </div>

        <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-[#F8F3ED]">
          <div
            className="h-full bg-[#3D2618] transition-all"
            style={{ width: `${totals.particularShare}%` }}
          />
          <div
            className="h-full bg-[#D36F44] transition-all"
            style={{ width: `${totals.petloveShare}%` }}
          />
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#3D2618]">Particular</span>
              <span className="text-xs font-semibold text-[#7A6052]">{totals.particularCount} fichas</span>
            </div>
            <div className="mt-1.5 font-display text-2xl font-bold text-[#3D2618]">
              {fmt(totals.particularTotal)}
            </div>
            <div className="mt-1 text-xs text-[#7A6052]">100% líquido sem taxa</div>
          </div>

          <div className="rounded-xl border border-[#D36F44]/40 bg-[#F4DFD5]/45 p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#D36F44]">Pet Love (Líquido)</span>
              <span className="text-xs font-semibold text-[#7A6052]">{totals.petloveCount} fichas</span>
            </div>
            <div className="mt-1.5 font-display text-2xl font-bold text-[#D36F44]">
              {fmt(totals.petloveTotal)}
            </div>
            <div className="mt-1 flex items-center gap-1 text-xs text-[#7A6052]">
              <Percent className="h-3 w-3 text-[#C0392B]" />
              Bruto {fmt(totals.petloveBruto)} · −{fmt(totals.petloveComissao)} de comissão
            </div>
          </div>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2 tabular-nums">
        <div className="boutique-card p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2 border-b border-[#E6DFD5] pb-2.5">
            <PawPrint className="h-4 w-4 text-[#D36F44]" />
            <h2 className="font-display text-lg font-bold text-[#3D2618]">Receita Líquida por Modalidade</h2>
          </div>
          <div className="space-y-3">
            {totals.categories.map((item) => {
              const pct = totals.totalLiquido > 0 ? Math.round((item.liquido / totals.totalLiquido) * 100) : 0;
              return (
                <div key={item.cat} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#3D2618]">
                      {item.label} <span className="text-[#7A6052]">({item.count})</span>
                    </span>
                    <span className="font-bold text-[#3D2618]">
                      {fmt(item.liquido)} <span className="text-[#7A6052]">({pct}%)</span>
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F8F3ED]">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${Math.max(item.liquido > 0 ? 4 : 0, pct)}%`, backgroundColor: item.color }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="boutique-card p-4 sm:p-5">
          <div className="mb-3 flex items-center gap-2 border-b border-[#E6DFD5] pb-2.5">
            <Wallet className="h-4 w-4 text-[#1E7E48]" />
            <h2 className="font-display text-lg font-bold text-[#3D2618]">Entradas por Forma de Pagamento</h2>
          </div>
          {totals.paymentMethods.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#7A6052]">
              Nenhum pagamento registrado no filtro atual.
            </p>
          ) : (
            <div className="space-y-3">
              {totals.paymentMethods.map((pm) => {
                const widthPct = Math.max(6, Math.round((pm.amount / maxMethodAmount) * 100));
                return (
                  <div key={pm.forma} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#3D2618]">
                        {pm.forma} <span className="text-[#7A6052]">({pm.count}x)</span>
                      </span>
                      <span className="font-bold text-[#1E7E48]">{fmt(pm.amount)}</span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F8F3ED]">
                      <div
                        className="h-full rounded-full bg-[#1E7E48] transition-all"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <section className="boutique-card p-4 sm:p-6">
        <div className="mb-4 flex items-center gap-3 border-b border-[#E6DFD5] pb-3.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F4DFD5] text-[#D36F44]">
            <ShoppingCart className="h-5 w-5" />
          </span>
          <div>
            <h2 className="font-display text-xl font-bold text-[#3D2618]">
              Lista de Compras e Tarefas
            </h2>
            <p className="text-xs text-[#7A6052]">
              Sincronizada na nuvem junto com as fichas e serviços
            </p>
          </div>
        </div>

        <div className="mb-5 flex flex-col gap-2 rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] p-3 sm:flex-row sm:flex-wrap">
          <input
            type="text"
            value={newTaskText}
            onChange={(e) => setNewTaskText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleAddTask();
            }}
            placeholder="Ex: Ração, Brinquedo, Remédio..."
            className="min-h-[44px] flex-1 rounded-xl border border-[#E6DFD5] bg-white px-3.5 py-2 text-sm text-[#3D2618] outline-none focus:border-[#D36F44]"
          />
          <div className="flex gap-2">
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
              className="min-h-[44px] flex-1 rounded-xl border border-[#E6DFD5] bg-white px-3 py-2 text-sm font-medium text-[#3D2618] outline-none focus:border-[#D36F44] sm:flex-none"
            >
              <option value="alta">Prioridade Alta</option>
              <option value="media">Prioridade Média</option>
              <option value="baixa">Prioridade Baixa</option>
            </select>
            <button
              type="button"
              onClick={handleAddTask}
              className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#3D2618] px-4 py-2 text-sm font-semibold text-white transition-opacity hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
              Adicionar
            </button>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {columns.map((col) => {
            const pendingCount = tasks[col.key].filter((t) => !t.feito).length;
            return (
              <div key={col.key} className="rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] p-4">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className={`text-sm font-bold ${col.accent}`}>{col.label}</h3>
                  <span className={`rounded-md px-2 py-0.5 text-[11px] font-bold tabular-nums ${col.badgeBg}`}>
                    {pendingCount} pendente{pendingCount === 1 ? '' : 's'}
                  </span>
                </div>
                {tasks[col.key].length === 0 ? (
                  <p className="py-4 text-center text-xs text-[#7A6052]">Nenhum item</p>
                ) : (
                  <div className="space-y-2">
                    {tasks[col.key].map((item) => (
                      <div
                        key={item.id}
                        className={`flex min-h-[44px] items-center gap-2.5 rounded-lg border border-[#E6DFD5] bg-white px-3 py-2 transition-all hover:border-[#D36F44] ${
                          item.feito ? 'opacity-60' : ''
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={item.feito}
                          onChange={() => handleToggle(col.key, item.id)}
                          className="h-4 w-4 shrink-0 cursor-pointer accent-[#D36F44]"
                          aria-label={`Marcar ${item.texto}`}
                        />
                        <span
                          className={`flex-1 text-sm font-medium text-[#3D2618] ${
                            item.feito ? 'text-[#7A6052] line-through' : ''
                          }`}
                        >
                          {item.texto}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleDelete(col.key, item.id)}
                          className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg text-[#C0392B] hover:bg-[#FBE8E6]"
                          aria-label={`Remover ${item.texto}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
