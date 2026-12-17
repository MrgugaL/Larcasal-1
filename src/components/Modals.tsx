import React, { useState } from 'react';
import {
  AlertCircle,
  Calendar,
  Camera,
  Check,
  Copy,
  CreditCard,
  Footprints,
  Minus,
  Package,
  PawPrint,
  Plus,
  Printer,
  RotateCcw,
  ShieldAlert,
  Stethoscope,
  Trash2,
  User,
  Utensils,
  X,
} from 'lucide-react';
import type {
  AdditionalPet,
  AppConfig,
  ContractType,
  Ficha,
  PagamentoItem,
  PetData,
  ServiceCategory,
  Servico,
} from '../types';
import {
  type CustomChecklistItem,
  ITENS_CACHORRO,
  ITENS_GATO,
  PAYMENT_METHODS,
  buildPrintHTML,
  calcFicha,
  calcNights,
  clientGroupingKey,
  fmt,
  fmtDateBR,
  getFichaCategory,
  getFichaFinanceMonthKey,
  getPaymentsList,
  getPetlovePayoutDateISO,
  getPetsDisplayName,
  getPetsList,
  getServiceMeta,
  getTodayISO,
  isServiceActiveOnDate,
  isStayingOnDate,
  parseChecklistEntries,
  resizeImageFile,
  serializeChecklistEntries,
  summarizePayments,
} from '../utils/petHelpers';

export type ModalState =
  | { kind: 'none' }
  | { kind: 'ficha-view'; fichaId: number }
  | { kind: 'ficha-edit'; draft: Ficha; isNew: boolean }
  | { kind: 'service-edit'; service: Servico; isNew: boolean }
  | { kind: 'client-dossier'; clientKey: string }
  | { kind: 'day-details'; dateStr: string };

interface ModalsProps {
  modal: ModalState;
  fichas: Ficha[];
  servicos: Servico[];
  clientesObs: Record<string, string>;
  config: AppConfig;
  onClose: () => void;
  onSetModal: (next: ModalState) => void;
  onSaveFicha: (draft: Ficha, isNew: boolean) => void;
  onDeleteFicha: (id: number) => void;
  onUpdateFichaStatus: (id: number, action: 'checkin' | 'checkout' | 'cancel' | 'reactivate' | 'pay') => void;
  onSaveService: (srv: Servico, convertToHospedagem: boolean) => void;
  onDeleteService: (id: number) => void;
  onSaveClientObs: (key: string, note: string) => void;
  onToast: (msg: string) => void;
}

type FichaModalTab = 'pets' | 'tutor' | 'rotina' | 'itens' | 'estadia';

function printHtmlSafely(html: string, onToast: (msg: string) => void) {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.srcdoc = html;
  document.body.appendChild(iframe);
  iframe.onload = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch {
      onToast('Não foi possível abrir a janela de impressão.');
    }
    setTimeout(() => {
      iframe.remove();
    }, 1500);
  };
}

export const Modals: React.FC<ModalsProps> = ({
  modal,
  fichas,
  servicos,
  clientesObs,
  config,
  onClose,
  onSetModal,
  onSaveFicha,
  onDeleteFicha,
  onUpdateFichaStatus,
  onSaveService,
  onDeleteService,
  onSaveClientObs,
  onToast,
}) => {
  if (modal.kind === 'none') return null;

  const isWideModal =
    modal.kind === 'ficha-view' || modal.kind === 'ficha-edit' || modal.kind === 'client-dossier';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#3D2618]/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`flex h-[94dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-[#E6DFD5] bg-white shadow-2xl sm:h-auto sm:max-h-[92vh] sm:rounded-2xl ${
          isWideModal ? 'md:max-w-5xl lg:max-w-6xl' : 'sm:max-w-2xl'
        }`}
      >
        {modal.kind === 'ficha-view' && (
          <FichaViewContent
            ficha={fichas.find((f) => f.id === modal.fichaId)}
            onClose={onClose}
            onEdit={(f) => onSetModal({ kind: 'ficha-edit', draft: normalizeFichaForEdit(f), isNew: false })}
            onClone={(f) => onSetModal({ kind: 'ficha-edit', draft: cloneFichaDraft(f), isNew: true })}
            onEditService={(srvId) => {
              const s = servicos.find((x) => x.id === srvId);
              if (s) onSetModal({ kind: 'service-edit', service: { ...s }, isNew: false });
            }}
            onUpdateStatus={onUpdateFichaStatus}
            onDelete={onDeleteFicha}
            onToast={onToast}
          />
        )}

        {modal.kind === 'ficha-edit' && (
          <FichaEditContent
            initialDraft={modal.draft}
            isNew={modal.isNew}
            config={config}
            onCancel={() => {
              if (!modal.isNew && modal.draft.id > 0) {
                onSetModal({ kind: 'ficha-view', fichaId: modal.draft.id });
              } else {
                onClose();
              }
            }}
            onSave={onSaveFicha}
            onToast={onToast}
          />
        )}

        {modal.kind === 'service-edit' && (
          <ServiceEditContent
            initialService={modal.service}
            isNew={modal.isNew}
            onCancel={onClose}
            onSave={onSaveService}
            onClone={(srv) =>
              onSetModal({
                kind: 'service-edit',
                service: {
                  ...srv,
                  id: Date.now(),
                  dataInicio: '',
                  dataFim: '',
                  pagamentoRealizado: false,
                  pagamentoAdiantado: false,
                  valorPago: 0,
                  dataPagamento: '',
                  formaPagamento: '',
                  pagamentos: [],
                },
                isNew: true,
              })
            }
            onDelete={onDeleteService}
            onToast={onToast}
          />
        )}

        {modal.kind === 'client-dossier' && (
          <ClientDossierContent
            clientKey={modal.clientKey}
            fichas={fichas}
            servicos={servicos}
            initialNote={clientesObs[modal.clientKey] || ''}
            onClose={onClose}
            onOpenFicha={(fichaId) => onSetModal({ kind: 'ficha-view', fichaId })}
            onOpenService={(srv) => onSetModal({ kind: 'service-edit', service: { ...srv }, isNew: false })}
            onSaveNote={onSaveClientObs}
          />
        )}

        {modal.kind === 'day-details' && (
          <DayDetailsContent
            dateStr={modal.dateStr}
            fichas={fichas}
            servicos={servicos}
            onClose={onClose}
            onOpenFicha={(fichaId) => onSetModal({ kind: 'ficha-view', fichaId })}
            onOpenService={(srv) => onSetModal({ kind: 'service-edit', service: { ...srv }, isNew: false })}
            onAddService={(defaultDate) =>
              onSetModal({
                kind: 'service-edit',
                service: {
                  id: Date.now(),
                  tipo: 'creche',
                  petNome: '',
                  dataInicio: defaultDate,
                  dataFim: defaultDate,
                  valor: 0,
                },
                isNew: true,
              })
            }
          />
        )}
      </div>
    </div>
  );
};

function normalizeFichaForEdit(f: Ficha): Ficha {
  const normalized: Ficha = { ...f, petsAdicionaisData: f.petsAdicionaisData || [] };
  if (f.pets && f.pets.length > 0) {
    const p1 = f.pets[0];
    Object.assign(normalized, {
      ...p1,
      petsAdicionaisData: f.pets.slice(1).map((p) => ({
        nome: p.petNome || '',
        especie: p.petEspecie || '',
        raca: p.petRaca || '',
        sexo: p.petSexo || '',
        idade: p.petIdade || '',
        peso: p.petPeso || '',
        porte: p.petPorte || '',
        castrado: p.petCastrado || '',
      })),
    });
  }
  return normalized;
}

function cloneFichaDraft(original: Ficha): Ficha {
  const norm = normalizeFichaForEdit(original);
  const now = new Date();
  return {
    ...norm,
    id: -Date.now(),
    num: 'NOVA',
    dataCriacao: now.toLocaleDateString('pt-BR'),
    mesAno: `${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`,
    dataEntrada: '',
    horaEntrada: '',
    dataSaida: '',
    horaSaida: '',
    numDias: 1,
    total: 0,
    obsHosp: '',
    pagamentoRealizado: false,
    pagamentoAdiantado: false,
    valorPago: 0,
    dataPagamento: '',
    formaPagamento: '',
    pagamentos: [],
    agendarLembrete: false,
    status: 'active',
  };
}

const FieldItem: React.FC<{ label: string; value?: string | number | null; full?: boolean }> = ({
  label,
  value,
  full,
}) => (
  <div className={full ? 'min-w-0 sm:col-span-2' : 'min-w-0'}>
    <div className="text-[10px] font-bold uppercase tracking-wider text-[#7A6052]">{label}</div>
    <div className="mt-0.5 break-words [overflow-wrap:anywhere] text-sm font-medium text-[#3D2618]">
      {value ? String(value) : '—'}
    </div>
  </div>
);

const SectionHeader: React.FC<{ icon: React.ReactNode; title: string }> = ({ icon, title }) => (
  <div className="mb-3 flex items-center gap-2 border-b border-[#E6DFD5] pb-2">
    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#E6DFD5] bg-white text-[#D36F44]">
      {icon}
    </span>
    <h3 className="font-display text-lg font-bold text-[#3D2618]">{title}</h3>
  </div>
);

const FichaViewContent: React.FC<{
  ficha?: Ficha;
  onClose: () => void;
  onEdit: (f: Ficha) => void;
  onClone: (f: Ficha) => void;
  onEditService: (srvId: number) => void;
  onUpdateStatus: (id: number, action: 'checkin' | 'checkout' | 'cancel' | 'reactivate' | 'pay') => void;
  onDelete: (id: number) => void;
  onToast: (msg: string) => void;
}> = ({ ficha, onClose, onEdit, onClone, onEditService, onUpdateStatus, onDelete, onToast }) => {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [activeTab, setActiveTab] = useState<FichaModalTab>('pets');
  const [selectedPetIdx, setSelectedPetIdx] = useState(0);

  if (!ficha) return null;

  const c = calcFicha(ficha);
  const pay = summarizePayments(c.liquido, ficha);
  const pets = getPetsList(ficha);
  const safePetIdx = Math.min(selectedPetIdx, Math.max(0, pets.length - 1));
  const currentPet = pets[safePetIdx];
  const primaryPet = pets[0];
  const cat = getFichaCategory(ficha);
  const meta = getServiceMeta(cat);
  const petlovePayoutIso = c.isPL ? getPetlovePayoutDateISO(ficha) : '';
  const financeMonth = getFichaFinanceMonthKey(ficha);

  const viewTabs: Array<{ id: FichaModalTab; label: string }> = [
    { id: 'pets', label: pets.length > 1 ? `Pets (${pets.length})` : 'Pet' },
    { id: 'tutor', label: 'Tutor & Emergência' },
    { id: 'rotina', label: 'Rotina & Saúde' },
    { id: 'itens', label: `Itens (${ficha.itensTrouxe?.length || 0})` },
    { id: 'estadia', label: 'Estadia & Pgto' },
  ];

  return (
    <>
      <div className="boutique-cfg-header flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4">
        <div className="min-w-0">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
            Ficha #{ficha.num} · Emitida em {ficha.dataCriacao}
          </span>
          <h2 className="truncate font-display text-xl font-bold text-[#3D2618] sm:text-2xl">
            {getPetsDisplayName(ficha)}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-[42px] min-w-[42px] shrink-0 items-center justify-center rounded-xl text-[#7A6052] hover:bg-[#EFEBE9]"
          aria-label="Fechar"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
        {ficha.status === 'cancelled' && (
          <div className="flex items-center gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-xs font-bold text-[#991B1B]">
            <AlertCircle className="h-4 w-4 shrink-0" />
            Esta estadia foi cancelada{ficha.dataCancelamento ? ` em ${ficha.dataCancelamento}` : ''}.
          </div>
        )}
        {ficha.status === 'completed' && (
          <div className="flex items-center gap-2 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-xs font-bold text-[#065F46]">
            <Check className="h-4 w-4 shrink-0" />
            Estadia finalizada (Checkout concluído{ficha.dataCheckout ? ` em ${ficha.dataCheckout}` : ''}).
          </div>
        )}

        <div className="flex flex-wrap items-center gap-4 border-b border-[#E6DFD5] pb-4">
          <div className="flex h-[96px] w-[96px] shrink-0 items-center justify-center overflow-hidden rounded-2xl border-[3px] border-[#E6DFD5] bg-[#F4DFD5] font-display text-3xl font-bold text-[#3D2618] shadow-sm">
            {ficha.foto ? (
              <img
                src={ficha.foto}
                alt={getPetsDisplayName(ficha)}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              getPetsDisplayName(ficha).slice(0, 2).toUpperCase()
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="break-words font-display text-2xl font-bold leading-tight text-[#3D2618] sm:text-3xl">
              {getPetsDisplayName(ficha)}
            </h3>
            <p className="mt-1 break-words text-sm text-[#7A6052]">
              Tutor: <strong className="text-[#3D2618]">{ficha.ownerNome || 'Não informado'}</strong>
              {ficha.ownerTel ? ` · ${ficha.ownerTel}` : ''}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span
                className="rounded-lg border px-2.5 py-1"
                style={{ backgroundColor: meta.soft, borderColor: meta.color + '40', color: meta.color }}
              >
                {meta.label}
              </span>
              <span
                className={`rounded-lg border px-2.5 py-1 ${
                  c.isPL
                    ? 'border-[#D36F44]/40 bg-[#F4DFD5]/60 text-[#D36F44]'
                    : 'border-[#E6DFD5] bg-[#F8F3ED] text-[#3D2618]'
                }`}
              >
                {c.isPL ? 'Pet Love' : 'Particular'}
              </span>
              {ficha.status === 'hospedado' && (
                <span className="rounded-lg border border-[#F59E0B]/40 bg-[#FFF8E6] px-2.5 py-1 text-[#92400E]">
                  Hospedado agora
                </span>
              )}
              {ficha._importada && (
                <span className="rounded-lg border border-[#D36F44]/40 bg-[#F4DFD5]/60 px-2.5 py-1 text-[#D36F44]">
                  Importada do cliente
                </span>
              )}
            </div>
          </div>
          <div className="w-full text-left tabular-nums sm:w-auto sm:text-right">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#7A6052]">Valor Líquido</div>
            <div className="font-display text-2xl font-bold text-[#D36F44]">{fmt(c.liquido)}</div>
            {c.comissao > 0 && (
              <div className="text-[11px] text-[#7A6052]">
                Bruto {fmt(c.bruto)} · −{c.comissaoPct}% ({fmt(c.comissao)})
              </div>
            )}
            <div
              className={`text-[11px] font-bold ${
                pay.pagoIntegral ? 'text-[#1E7E48]' : pay.adiantado ? 'text-[#9A6B16]' : 'text-[#C0392B]'
              }`}
            >
              {pay.pagoIntegral
                ? 'PAGO'
                : pay.adiantado
                  ? `PARCIAL · FALTA ${fmt(pay.saldoRestante)}`
                  : 'A RECEBER'}
            </div>
          </div>
        </div>

        <div className="flex gap-1.5 overflow-x-auto rounded-xl bg-[#F8F3ED] p-1.5">
          {viewTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`min-h-[42px] shrink-0 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === t.id ? 'bg-[#3D2618] text-white shadow-xs' : 'text-[#7A6052] hover:text-[#3D2618]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {activeTab === 'pets' && (
          <div className="space-y-4">
            {pets.length > 1 && (
              <div className="flex flex-wrap gap-2">
                {pets.map((p, idx) => (
                  <button
                    key={`${p.petNome}-${idx}`}
                    type="button"
                    onClick={() => setSelectedPetIdx(idx)}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-bold transition-colors ${
                      safePetIdx === idx
                        ? 'border-[#D36F44] bg-[#F4DFD5] text-[#3D2618]'
                        : 'border-[#E6DFD5] bg-[#F8F3ED] text-[#7A6052] hover:border-[#3D2618]/40'
                    }`}
                  >
                    <PawPrint className="h-3.5 w-3.5 text-[#D36F44]" />
                    <span>
                      {idx === 0 ? 'Pet 1 (Principal)' : `Pet ${idx + 1}`}: {p.petNome || 'Sem nome'}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {currentPet ? (
              <div className="rounded-2xl border border-[#E6DFD5] bg-[#F8F3ED] p-4">
                <SectionHeader
                  icon={<PawPrint className="h-4 w-4" />}
                  title={
                    pets.length === 1
                      ? `Dados do Pet: ${currentPet.petNome || '—'}`
                      : `Pet ${safePetIdx + 1}${safePetIdx === 0 ? ' (Principal)' : ''}: ${currentPet.petNome || '—'}`
                  }
                />
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <FieldItem label="Espécie" value={currentPet.petEspecie} />
                  <FieldItem label="Raça" value={currentPet.petRaca} />
                  <FieldItem label="Sexo" value={currentPet.petSexo} />
                  <FieldItem label="Idade" value={currentPet.petIdade} />
                  <FieldItem label="Peso" value={currentPet.petPeso} />
                  <FieldItem label="Porte" value={currentPet.petPorte} />
                  <FieldItem label="Castrado" value={currentPet.petCastrado} />
                  <FieldItem label="Pelagem" value={currentPet.petPelagem} />
                </div>
              </div>
            ) : (
              <p className="rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] p-4 text-xs text-[#7A6052]">
                Nenhum pet cadastrado nesta ficha.
              </p>
            )}
          </div>
        )}

        {activeTab === 'tutor' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0 rounded-2xl border border-[#E6DFD5] bg-[#F8F3ED] p-4">
              <SectionHeader icon={<User className="h-4 w-4" />} title="Tutor Responsável" />
              <div className="grid gap-3 sm:grid-cols-2">
                <FieldItem label="Nome" value={ficha.ownerNome} full />
                <FieldItem label="WhatsApp" value={ficha.ownerTel} />
                <FieldItem label="E-mail" value={ficha.ownerEmail} />
                <FieldItem label="Endereço" value={ficha.ownerEnd} full />
              </div>
            </div>

            <div className="min-w-0 rounded-2xl border border-[#E6DFD5] bg-[#F8F3ED] p-4">
              <SectionHeader icon={<ShieldAlert className="h-4 w-4" />} title="Contato de Emergência" />
              <div className="grid gap-3 sm:grid-cols-2">
                <FieldItem label="Nome" value={ficha.emergNome} />
                <FieldItem label="Relação" value={ficha.emergRel} />
                <FieldItem label="Telefone 1" value={ficha.emergTel} />
                <FieldItem label="Telefone Alternativo" value={ficha.emergTel2} />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'rotina' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#E6DFD5] bg-[#F8F3ED] p-4">
              <SectionHeader icon={<Footprints className="h-4 w-4" />} title="Comportamento & Passeios" />
              <div className="grid gap-3 sm:grid-cols-2">
                <FieldItem label="Onde faz necessidades" value={primaryPet?.necessidades} />
                <FieldItem label="É ansioso?" value={primaryPet?.ansioso} />
                {primaryPet?.ansiosoObs && <FieldItem label="Sobre ansiedade" value={primaryPet.ansiosoObs} full />}
                <FieldItem label="Já ficou longe do tutor?" value={primaryPet?.ficouLonge} />
                <FieldItem label="Como se comportou" value={primaryPet?.ficouLongeObs} />
                <FieldItem label="Costuma passear?" value={primaryPet?.passeia} />
                <FieldItem label="Passeios por dia" value={primaryPet?.passeioQtdDia} />
                <FieldItem label="Duração do passeio" value={primaryPet?.passeioDuracao} />
                <FieldItem label="Horário do passeio" value={primaryPet?.horaPasseio} />
                <FieldItem label="Coleira / Peitoral" value={primaryPet?.passeioColeira} full />
                {primaryPet?.petObs && <FieldItem label="Observações gerais" value={primaryPet.petObs} full />}
              </div>
            </div>

            <div className="rounded-2xl border border-[#E6DFD5] bg-[#F8F3ED] p-4">
              <SectionHeader icon={<Utensils className="h-4 w-4" />} title="Alimentação" />
              <div className="grid gap-3 sm:grid-cols-3">
                <FieldItem label="Ração / Marca" value={primaryPet?.racaoTipo} />
                <FieldItem label="Qtd. por refeição" value={primaryPet?.racaoQtd} />
                <FieldItem label="Refeições por dia" value={primaryPet?.racaoRef} />
                <FieldItem
                  label="Horários"
                  value={primaryPet?.horasAlim || [primaryPet?.hora1, primaryPet?.hora2, primaryPet?.hora3].filter(Boolean).join(' · ')}
                />
                <FieldItem label="Petiscos" value={primaryPet?.petisco} />
                <FieldItem label="Alimentos proibidos" value={primaryPet?.alimentoProib} />
                {primaryPet?.alimentoObs && <FieldItem label="Observações alimentares" value={primaryPet.alimentoObs} full />}
              </div>
            </div>

            <div className="rounded-2xl border border-[#E6DFD5] bg-[#F8F3ED] p-4">
              <SectionHeader icon={<Stethoscope className="h-4 w-4" />} title="Saúde & Veterinário" />
              <div className="grid gap-3 sm:grid-cols-2">
                <FieldItem label="Alergias" value={primaryPet?.petAlergia} />
                <FieldItem label="Medicamentos" value={primaryPet?.petMed} />
                <FieldItem label="Veterinário" value={primaryPet?.vetNome} />
                <FieldItem label="Telefone do Vet" value={primaryPet?.vetTel} />
                <FieldItem label="Vacinas em dia" value={primaryPet?.petVacinas} />
                <FieldItem label="Antiparasitário" value={primaryPet?.petParasita} />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'itens' && (
          <div className="rounded-2xl border border-[#E6DFD5] bg-[#F8F3ED] p-4">
            <SectionHeader icon={<Package className="h-4 w-4" />} title="Itens Trazidos pelo Tutor" />
            {ficha.itensTrouxe && ficha.itensTrouxe.length > 0 ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {ficha.itensTrouxe.map((item, i) => (
                  <div
                    key={`${item}-${i}`}
                    className="flex items-center gap-2 rounded-lg border border-[#E6DFD5] bg-white px-3 py-2 text-xs font-semibold text-[#3D2618]"
                  >
                    <Check className="h-3.5 w-3.5 shrink-0 text-[#1E7E48]" />
                    <span className="break-words">{item}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs italic text-[#7A6052]">Nenhum item registrado para esta estadia.</p>
            )}
          </div>
        )}

        {activeTab === 'estadia' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#E6DFD5] bg-[#F8F3ED] p-4">
              <SectionHeader icon={<Calendar className="h-4 w-4" />} title="Detalhes da Estadia" />
              <div className="grid gap-3 sm:grid-cols-2 tabular-nums">
                <FieldItem label="Entrada" value={`${fmtDateBR(ficha.dataEntrada)} ${ficha.horaEntrada || ''}`.trim()} />
                <FieldItem label="Saída" value={`${fmtDateBR(ficha.dataSaida)} ${ficha.horaSaida || ''}`.trim()} />
                <FieldItem label="Contratação" value={c.isPL ? 'Pet Love' : 'Particular'} />
                {c.isPL && petlovePayoutIso && (
                  <FieldItem
                    label="Repasse Pet Love (Quarta-feira)"
                    value={`${fmtDateBR(petlovePayoutIso)} (Financeiro: ${financeMonth})`}
                  />
                )}
                <FieldItem label="Dormitório / Cama" value={ficha.petCama} />
                <FieldItem label="Lembrete WhatsApp" value={ficha.agendarLembrete ? 'Agendado para a véspera' : 'Não'} />
                {ficha.obsHosp && <FieldItem label="Observações da Estadia" value={ficha.obsHosp} full />}
              </div>
            </div>

            <div className="boutique-valores p-5 tabular-nums">
              <div className="space-y-2 border-b border-[#D36F44]/40 pb-3 text-sm text-[#3D2618]">
                <div className="flex items-center justify-between">
                  <span>
                    Diárias ({ficha.numDias} × {fmt(ficha.valorDiaria)}) · {c.isPL ? 'Pet Love' : 'Particular'}
                  </span>
                  <strong>{fmt((Number(ficha.numDias) || 0) * (Number(ficha.valorDiaria) || 0))}</strong>
                </div>
                {Number(ficha.extraDiaria) > 0 && (
                  <div className="flex items-center justify-between text-xs text-[#7A6052]">
                    <span>Adicional registrado</span>
                    <strong>{fmt(ficha.extraDiaria)}</strong>
                  </div>
                )}
                <div className="flex items-center justify-between text-xs text-[#7A6052]">
                  <span>Total Bruto</span>
                  <strong>{fmt(c.bruto)}</strong>
                </div>
                {c.comissao > 0 && (
                  <div className="flex items-center justify-between text-xs font-semibold text-[#C0392B]">
                    <span>Comissão Pet Love (−{c.comissaoPct}%)</span>
                    <strong>− {fmt(c.comissao)}</strong>
                  </div>
                )}
              </div>
              <div className="mt-3 flex items-center justify-between">
                <span className="font-display text-lg font-bold uppercase tracking-wide text-[#3D2618]">
                  Valor Líquido (A Ganhar)
                </span>
                <span className="font-display text-3xl font-bold text-[#D36F44]">{fmt(c.liquido)}</span>
              </div>
            </div>

            <div className="rounded-2xl border border-[#E6DFD5] bg-[#F8F3ED] p-4 tabular-nums">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DFD5] pb-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E6DFD5] bg-white text-[#D36F44]">
                    <CreditCard className="h-4 w-4" />
                  </span>
                  <h3 className="font-display text-lg font-bold text-[#3D2618]">Situação do Pagamento</h3>
                </div>
                <span
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                    pay.pagoIntegral
                      ? 'bg-[#ECFDF5] text-[#065F46]'
                      : pay.adiantado
                        ? 'bg-[#FFF8E6] text-[#92400E]'
                        : 'bg-[#FEF2F2] text-[#991B1B]'
                  }`}
                >
                  {pay.pagoIntegral
                    ? 'PAGAMENTO INTEGRAL'
                    : pay.adiantado
                      ? 'ADIANTAMENTO PARCIAL'
                      : 'PENDENTE'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <FieldItem label="Líquido Total" value={fmt(c.liquido)} />
                <FieldItem label="Recebido" value={fmt(pay.valorPago)} />
                <FieldItem label="Saldo Restante" value={fmt(pay.saldoRestante)} />
                <FieldItem label="Formas" value={pay.formasResumo || ficha.formaPagamento} />
                <FieldItem label="Última Data" value={ficha.dataPagamento ? fmtDateBR(ficha.dataPagamento) : '—'} />
              </div>

              {pay.list.length > 0 && (
                <div className="mt-4 space-y-2 border-t border-dashed border-[#E6DFD5] pt-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                    Parcelas / Recebimentos Registrados ({pay.list.length})
                  </div>
                  <div className="space-y-1.5">
                    {pay.list.map((p, idx) => (
                      <div
                        key={`${p.id}-${idx}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E6DFD5] bg-white px-3 py-2 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="text-[#1E7E48]">{fmt(p.valor)}</strong>
                          <span className="rounded bg-[#F8F3ED] px-2 py-0.5 font-semibold text-[#3D2618]">
                            {p.forma || 'Forma'}
                          </span>
                          {p.pagador && <span className="text-[#7A6052]">Pagador: {p.pagador}</span>}
                          {p.obs && <span className="italic text-[#7A6052]">({p.obs})</span>}
                        </div>
                        <span className="text-[#7A6052]">{p.data ? fmtDateBR(p.data) : '—'}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2 border-t border-[#E6DFD5] bg-[#F8F3ED] px-4 py-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-4 sm:pb-4">
        {ficha._isService && ficha._serviceId ? (
          <button
            type="button"
            onClick={() => onEditService(ficha._serviceId!)}
            className="min-h-[44px] flex-1 rounded-xl bg-[#3D2618] px-4 py-2 text-sm font-semibold text-white"
          >
            Editar no Calendário
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => onEdit(ficha)}
              className="min-h-[44px] rounded-xl bg-[#3D2618] px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
            >
              Editar / Remarcar
            </button>
            <button
              type="button"
              onClick={() => onClone(ficha)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#D36F44] px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
            >
              <Copy className="h-4 w-4" />
              Clonar
            </button>
            <button
              type="button"
              onClick={() => printHtmlSafely(buildPrintHTML(ficha), onToast)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#3D2618] bg-white px-4 py-2 text-sm font-semibold text-[#3D2618] hover:bg-[#EFEBE9]"
            >
              <Printer className="h-4 w-4" />
              Imprimir
            </button>

            {!ficha.pagamentoRealizado && ficha.status !== 'cancelled' && (
              <button
                type="button"
                onClick={() => onUpdateStatus(ficha.id, 'pay')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#1E7E48] px-4 py-2 text-sm font-semibold text-white"
              >
                <Check className="h-4 w-4" />
                Marcar Pago
              </button>
            )}

            {ficha.status === 'active' && (
              <button
                type="button"
                onClick={() => onUpdateStatus(ficha.id, 'checkin')}
                className="min-h-[44px] rounded-xl bg-[#C9963B] px-4 py-2 text-sm font-semibold text-white"
              >
                Check-in
              </button>
            )}
            {ficha.status === 'hospedado' && (
              <button
                type="button"
                onClick={() => onUpdateStatus(ficha.id, 'checkout')}
                className="min-h-[44px] rounded-xl bg-[#1E7E48] px-4 py-2 text-sm font-semibold text-white"
              >
                Finalizar Checkout
              </button>
            )}
            {ficha.status === 'cancelled' || ficha.status === 'completed' ? (
              <button
                type="button"
                onClick={() => onUpdateStatus(ficha.id, 'reactivate')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#1E7E48] px-4 py-2 text-sm font-semibold text-white"
              >
                <RotateCcw className="h-4 w-4" />
                Reativar
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onUpdateStatus(ficha.id, 'cancel')}
                className="min-h-[44px] rounded-xl border border-[#C0392B] bg-white px-4 py-2 text-sm font-semibold text-[#C0392B]"
              >
                Cancelar Estadia
              </button>
            )}
          </>
        )}

        {!confirmDelete ? (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#FBE8E6] px-4 py-2 text-sm font-semibold text-[#C0392B]"
          >
            <Trash2 className="h-4 w-4" />
            Excluir
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onDelete(ficha.id)}
            className="min-h-[44px] rounded-xl bg-[#C0392B] px-4 py-2 text-sm font-semibold text-white"
          >
            Confirmar Exclusão
          </button>
        )}
      </div>
    </>
  );
};

const EditSection: React.FC<{ title: string; icon: React.ReactNode; children: React.ReactNode }> = ({
  title,
  icon,
  children,
}) => (
  <div className="rounded-2xl border border-[#E6DFD5] bg-[#F8F3ED]/65 p-4">
    <div className="mb-3 flex items-center gap-2 border-b border-[#E6DFD5] pb-2">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#E6DFD5] bg-white text-[#D36F44]">
        {icon}
      </span>
      <h3 className="font-display text-lg font-bold text-[#3D2618]">{title}</h3>
    </div>
    {children}
  </div>
);

const LabeledInput: React.FC<{
  label: string;
  value?: string | number;
  onChange: (val: string) => void;
  type?: string;
  placeholder?: string;
  className?: string;
  step?: string;
  min?: string;
  max?: string;
}> = ({ label, value, onChange, type = 'text', placeholder, className = '', step, min, max }) => (
  <div className={`min-w-0 ${className}`}>
    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">{label}</label>
    <input
      type={type}
      step={step}
      min={min}
      max={max}
      placeholder={placeholder}
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value)}
      className="min-h-[42px] w-full rounded-xl border border-[#E6DFD5] bg-white px-3 text-sm text-[#3D2618] outline-none focus:border-[#D36F44]"
    />
  </div>
);

const SplitPaymentsEditor: React.FC<{
  totalLiquido: number;
  pagamentos: PagamentoItem[];
  defaultPayer?: string;
  pagamentoRealizado: boolean;
  pagamentoAdiantado: boolean;
  valorPago: number;
  dataPagamento: string;
  formaPagamento: string;
  extraCheckbox?: React.ReactNode;
  onChange: (next: {
    pagamentos: PagamentoItem[];
    pagamentoRealizado: boolean;
    pagamentoAdiantado: boolean;
    valorPago: number;
    dataPagamento: string;
    formaPagamento: string;
  }) => void;
}> = ({
  totalLiquido,
  pagamentos,
  defaultPayer,
  pagamentoRealizado,
  pagamentoAdiantado,
  valorPago,
  dataPagamento,
  formaPagamento,
  extraCheckbox,
  onChange,
}) => {
  const applyList = (nextList: PagamentoItem[], forceIntegral?: boolean) => {
    const sum = nextList.reduce((acc, p) => acc + (Number(p.valor) || 0), 0);
    const isFull =
      typeof forceIntegral === 'boolean'
        ? forceIntegral
        : totalLiquido > 0 && sum >= totalLiquido - 0.01;
    const isPart = !isFull && sum > 0.01;
    const formas = Array.from(new Set(nextList.map((p) => p.forma).filter(Boolean)));
    const lastDate =
      nextList
        .map((p) => p.data)
        .filter(Boolean)
        .slice(-1)[0] || '';
    onChange({
      pagamentos: nextList,
      valorPago: Number(sum.toFixed(2)),
      pagamentoRealizado: isFull,
      pagamentoAdiantado: isPart,
      dataPagamento: lastDate || (sum > 0 ? dataPagamento || getTodayISO() : ''),
      formaPagamento: formas.join(' + ') || formaPagamento || '',
    });
  };

  const sumList = pagamentos.reduce((acc, p) => acc + (Number(p.valor) || 0), 0);
  const currentPaid = pagamentos.length > 0 ? sumList : Number(valorPago) || 0;
  const remaining = Math.max(0, totalLiquido - currentPaid);

  const handleAddRow = (amountOverride?: number) => {
    const valToUse =
      typeof amountOverride === 'number'
        ? Number(amountOverride.toFixed(2))
        : Number(remaining.toFixed(2));
    const nextRow: PagamentoItem = {
      id: `pg-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      valor: valToUse,
      forma: 'Pix',
      data: getTodayISO(),
      pagador: defaultPayer || '',
      obs: '',
    };
    applyList([...pagamentos, nextRow]);
  };

  const handleUpdateRow = (idx: number, patch: Partial<PagamentoItem>) => {
    const next = pagamentos.map((row, i) => (i === idx ? { ...row, ...patch } : row));
    applyList(next);
  };

  const handleRemoveRow = (idx: number) => {
    const next = pagamentos.filter((_, i) => i !== idx);
    applyList(next);
  };

  return (
    <div className="space-y-3 rounded-xl border border-[#D36F44]/50 bg-white p-3.5 sm:col-span-2 sm:p-4 tabular-nums">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
        <span className="text-[#3D2618]">
          Recebido: <strong className="text-[#1E7E48]">{fmt(currentPaid)}</strong> · Líquido:{' '}
          <strong className="text-[#D36F44]">{fmt(totalLiquido)}</strong>
        </span>
        <span className={remaining > 0.01 ? 'text-[#C0392B]' : 'text-[#1E7E48]'}>
          {remaining > 0.01 ? `Falta: ${fmt(remaining)}` : 'Quitado!'}
        </span>
      </div>

      <div className="flex flex-wrap gap-3 text-xs sm:gap-4">
        <label className="flex items-center gap-2 font-semibold text-[#3D2618]">
          <input
            type="checkbox"
            checked={Boolean(pagamentoRealizado)}
            onChange={(e) => {
              const checked = e.target.checked;
              if (checked && pagamentos.length === 0 && totalLiquido > 0) {
                applyList(
                  [
                    {
                      id: `pg-${Date.now()}`,
                      valor: Number(totalLiquido.toFixed(2)),
                      forma: formaPagamento || 'Pix',
                      data: dataPagamento || getTodayISO(),
                      pagador: defaultPayer || '',
                    },
                  ],
                  true,
                );
              } else if (checked && remaining > 0.01) {
                applyList(
                  [
                    ...pagamentos,
                    {
                      id: `pg-${Date.now()}`,
                      valor: Number(remaining.toFixed(2)),
                      forma: 'Pix',
                      data: getTodayISO(),
                      pagador: defaultPayer || '',
                      obs: 'Quitação',
                    },
                  ],
                  true,
                );
              } else {
                onChange({
                  pagamentos,
                  pagamentoRealizado: checked,
                  pagamentoAdiantado: checked ? false : pagamentoAdiantado,
                  valorPago: checked && currentPaid <= 0 ? totalLiquido : currentPaid,
                  dataPagamento: checked ? dataPagamento || getTodayISO() : dataPagamento,
                  formaPagamento,
                });
              }
            }}
            className="h-4 w-4 accent-[#D36F44]"
          />
          Pagamento integral realizado
        </label>

        <label className="flex items-center gap-2 font-semibold text-[#3D2618]">
          <input
            type="checkbox"
            checked={Boolean(pagamentoAdiantado)}
            onChange={(e) =>
              onChange({
                pagamentos,
                pagamentoRealizado,
                pagamentoAdiantado: e.target.checked,
                valorPago: currentPaid,
                dataPagamento,
                formaPagamento,
              })
            }
            className="h-4 w-4 accent-[#D36F44]"
          />
          Sinal / Adiantamento parcial
        </label>

        {extraCheckbox}
      </div>

      <div className="space-y-2 border-t border-dashed border-[#E6DFD5] pt-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
            Parcelas / Pagamentos Divididos ({pagamentos.length})
          </span>
          <div className="flex flex-wrap gap-1.5">
            {remaining > 0.01 && (
              <button
                type="button"
                onClick={() => handleAddRow(remaining)}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-2.5 py-1 text-[11px] font-bold text-[#1E7E48] hover:bg-[#D1FAE5]"
              >
                <Check className="h-3.5 w-3.5" />
                Quitar {fmt(remaining)}
              </button>
            )}
            <button
              type="button"
              onClick={() => handleAddRow()}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#3D2618] px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              Adicionar pagamento
            </button>
          </div>
        </div>

        {pagamentos.length === 0 ? (
          <p className="rounded-lg bg-[#F8F3ED] px-3 py-2 text-xs text-[#7A6052]">
            Nenhum lançamento registrado ainda. Use <strong>+ Adicionar pagamento</strong> para registrar entradas em mais de uma forma ou pagador.
          </p>
        ) : (
          <div className="space-y-2">
            {pagamentos.map((pg, idx) => (
              <div
                key={`${pg.id}-${idx}`}
                className="grid grid-cols-2 gap-2 rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] p-2.5 sm:grid-cols-12"
              >
                <div className="sm:col-span-3">
                  <label className="mb-0.5 block text-[10px] font-bold uppercase text-[#7A6052]">Valor (R$)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={pg.valor || ''}
                    onChange={(e) => handleUpdateRow(idx, { valor: parseFloat(e.target.value) || 0 })}
                    className="min-h-[38px] w-full rounded-lg border border-[#E6DFD5] bg-white px-2.5 text-xs font-semibold text-[#3D2618]"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="mb-0.5 block text-[10px] font-bold uppercase text-[#7A6052]">Forma</label>
                  <select
                    value={pg.forma}
                    onChange={(e) => handleUpdateRow(idx, { forma: e.target.value })}
                    className="min-h-[38px] w-full rounded-lg border border-[#E6DFD5] bg-white px-2 text-xs font-medium text-[#3D2618]"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-0.5 block text-[10px] font-bold uppercase text-[#7A6052]">Data</label>
                  <input
                    type="date"
                    value={pg.data || ''}
                    onChange={(e) => handleUpdateRow(idx, { data: e.target.value })}
                    className="min-h-[38px] w-full rounded-lg border border-[#E6DFD5] bg-white px-2 text-xs text-[#3D2618]"
                  />
                </div>
                <div className="col-span-2 sm:col-span-3">
                  <label className="mb-0.5 block text-[10px] font-bold uppercase text-[#7A6052]">Pagador / Obs.</label>
                  <input
                    type="text"
                    placeholder="Ex: Tutor, Mãe..."
                    value={pg.pagador || ''}
                    onChange={(e) => handleUpdateRow(idx, { pagador: e.target.value })}
                    className="min-h-[38px] w-full rounded-lg border border-[#E6DFD5] bg-white px-2.5 text-xs text-[#3D2618]"
                  />
                </div>
                <div className="col-span-2 flex items-end justify-end sm:col-span-1">
                  <button
                    type="button"
                    onClick={() => handleRemoveRow(idx)}
                    aria-label="Remover pagamento"
                    className="flex h-[38px] w-full items-center justify-center rounded-lg bg-[#FBE8E6] text-[#C0392B] hover:opacity-85 sm:w-[38px]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

const FichaEditContent: React.FC<{
  initialDraft: Ficha;
  isNew: boolean;
  config: AppConfig;
  onCancel: () => void;
  onSave: (draft: Ficha, isNew: boolean) => void;
  onToast: (msg: string) => void;
}> = ({ initialDraft, isNew, config, onCancel, onSave, onToast }) => {
  const [draft, setDraft] = useState<Ficha>(() => {
    const tipo = initialDraft.tipoServico || config.defaultTipoServico || 'particular';
    const rawPct = Number(initialDraft.comissaoPetlove);
    const defaultPct =
      rawPct > 0
        ? rawPct
        : isNew && tipo === 'petlove'
          ? Number(config.defaultPetloveTaxa) || 25
          : 0;
    return {
      ...initialDraft,
      valorDiaria: initialDraft.valorDiaria || config.defaultDiaria,
      comissaoPetlove: defaultPct,
      pagamentos: getPaymentsList(initialDraft),
    };
  });

  const [activeTab, setActiveTab] = useState<FichaModalTab>('pets');
  const [selectedPetIdx, setSelectedPetIdx] = useState(0);

  const [standardQty, setStandardQty] = useState<Record<string, string>>(
    () => parseChecklistEntries(initialDraft.itensTrouxe).standardQty,
  );
  const [customItems, setCustomItems] = useState<CustomChecklistItem[]>(
    () => parseChecklistEntries(initialDraft.itensTrouxe).customItems,
  );

  const setField = <K extends keyof Ficha>(key: K, value: Ficha[K]) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const handleDatesChange = (entrada: string, saida: string) => {
    const end = saida || entrada;
    const nights = Math.max(1, calcNights(entrada, end));
    setDraft((prev) => ({
      ...prev,
      dataEntrada: entrada,
      dataSaida: end,
      numDias: nights,
    }));
  };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const resized = await resizeImageFile(file, 260);
      setField('foto', resized);
      onToast('Foto carregada!');
    } catch {
      onToast('Erro ao carregar imagem.');
    }
  };

  const toggleStandardItem = (itemName: string, checked: boolean) => {
    setStandardQty((prev) => {
      const next = { ...prev };
      if (!checked) {
        delete next[itemName];
      } else {
        next[itemName] = next[itemName] || '1';
      }
      return next;
    });
  };

  const setStandardItemQty = (itemName: string, rawVal: string) => {
    setStandardQty((prev) => ({ ...prev, [itemName]: rawVal }));
  };

  const stepStandardItem = (itemName: string, delta: number) => {
    setStandardQty((prev) => {
      const curRaw = prev[itemName];
      const curNum = curRaw === undefined ? 0 : parseInt(curRaw, 10) || 1;
      const nextNum = Math.max(0, curNum + delta);
      const next = { ...prev };
      if (nextNum <= 0) {
        delete next[itemName];
      } else {
        next[itemName] = String(nextNum);
      }
      return next;
    });
  };

  const handleAddCustomItem = () => {
    setCustomItems((prev) => [...prev, { id: Date.now() + Math.floor(Math.random() * 1000), nome: '', qty: '1' }]);
  };

  const handleUpdateCustomItem = (id: number, patch: Partial<CustomChecklistItem>) => {
    setCustomItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const handleStepCustomItem = (id: number, delta: number) => {
    setCustomItems((prev) =>
      prev.map((it) => {
        if (it.id !== id) return it;
        const curNum = parseInt(it.qty, 10) || 1;
        return { ...it, qty: String(Math.max(1, curNum + delta)) };
      }),
    );
  };

  const handleRemoveCustomItem = (id: number) => {
    setCustomItems((prev) => prev.filter((it) => it.id !== id));
  };

  const additionalPets = draft.petsAdicionaisData || [];
  const totalPetsCount = 1 + additionalPets.length;
  const safePetIdx = Math.min(selectedPetIdx, totalPetsCount - 1);

  const updateAdditionalPet = (idx: number, patch: Partial<AdditionalPet>) => {
    setDraft((prev) => {
      const next = [...(prev.petsAdicionaisData || [])];
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, petsAdicionaisData: next };
    });
  };

  const handleAddPet = () => {
    const nextIdx = 1 + additionalPets.length;
    setField('petsAdicionaisData', [...additionalPets, { nome: '' }]);
    setSelectedPetIdx(nextIdx);
  };

  const handleRemoveAdditionalPet = (idx: number) => {
    setField(
      'petsAdicionaisData',
      additionalPets.filter((_, i) => i !== idx),
    );
    setSelectedPetIdx((cur) => Math.max(0, cur - 1));
  };

  const handleSubmit = () => {
    if (!draft.dataEntrada) {
      onToast('Preencha a Data de Entrada.');
      setActiveTab('estadia');
      return;
    }
    const finalSaida = draft.dataSaida || draft.dataEntrada;
    if (finalSaida < draft.dataEntrada) {
      onToast('A Data de Saída não pode ser anterior à Entrada.');
      setActiveTab('estadia');
      return;
    }

    const cleanItens = serializeChecklistEntries(standardQty, customItems);
    const nights = Math.max(1, calcNights(draft.dataEntrada, finalSaida));
    const comissaoPct = Math.min(100, Math.max(0, Number(draft.comissaoPetlove) || 0));
    const calc = calcFicha({ ...draft, numDias: nights, comissaoPetlove: comissaoPct });
    const paySummary = summarizePayments(calc.liquido, draft);

    const dt = new Date(`${draft.dataEntrada}T12:00:00`);
    const mesAno = `${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`;
    const horasAlimMerged = [draft.hora1, draft.hora2, draft.hora3].filter(Boolean).join(' | ') || draft.horasAlim || '';

    const petPrimary: PetData = {
      petNome: draft.petNome || '',
      petEspecie: draft.petEspecie || '',
      petRaca: draft.petRaca || '',
      petSexo: draft.petSexo || '',
      petIdade: draft.petIdade || '',
      petPeso: draft.petPeso || '',
      petPorte: draft.petPorte || '',
      petCastrado: draft.petCastrado || '',
      petPelagem: draft.petPelagem || '',
      necessidades: draft.necessidades || '',
      ansioso: draft.ansioso || '',
      ansiosoObs: draft.ansiosoObs || '',
      ficouLonge: draft.ficouLonge || '',
      ficouLongeObs: draft.ficouLongeObs || '',
      petObs: draft.petObs || '',
      passeia: draft.passeia || '',
      passeioQtdDia: draft.passeioQtdDia || '',
      passeioDuracao: draft.passeioDuracao || '',
      horaPasseio: draft.horaPasseio || '',
      passeioColeira: draft.passeioColeira || '',
      racaoTipo: draft.racaoTipo || '',
      racaoQtd: draft.racaoQtd || '',
      racaoRef: draft.racaoRef || '',
      hora1: draft.hora1 || '',
      hora2: draft.hora2 || '',
      hora3: draft.hora3 || '',
      horasAlim: horasAlimMerged,
      petisco: draft.petisco || '',
      alimentoProib: draft.alimentoProib || '',
      alimentoObs: draft.alimentoObs || '',
      petAlergia: draft.petAlergia || '',
      petMed: draft.petMed || '',
      vetNome: draft.vetNome || '',
      vetTel: draft.vetTel || '',
      petVacinas: draft.petVacinas || '',
      petParasita: draft.petParasita || '',
    };

    const additionalAsPets: PetData[] = (draft.petsAdicionaisData || [])
      .filter((ap) => ap.nome.trim() !== '')
      .map((ap) => ({
        petNome: ap.nome.trim(),
        petEspecie: ap.especie || '',
        petRaca: ap.raca || '',
        petSexo: ap.sexo || '',
        petIdade: ap.idade || '',
        petPeso: ap.peso || '',
        petPorte: ap.porte || '',
        petCastrado: ap.castrado || '',
      }));

    const lastPayDate =
      paySummary.list
        .map((p) => p.data)
        .filter(Boolean)
        .slice(-1)[0] || '';

    const finalFicha: Ficha = {
      ...draft,
      comissaoPetlove: comissaoPct,
      horasAlim: horasAlimMerged,
      dataSaida: finalSaida,
      numDias: nights,
      mesAno,
      itensTrouxe: cleanItens,
      pets: [petPrimary, ...additionalAsPets],
      total: calc.bruto,
      pagamentos: paySummary.list,
      valorPago: paySummary.valorPago,
      pagamentoRealizado: paySummary.pagoIntegral,
      pagamentoAdiantado: paySummary.adiantado,
      dataPagamento:
        paySummary.pagoIntegral || paySummary.adiantado
          ? lastPayDate || draft.dataPagamento || getTodayISO()
          : '',
      formaPagamento: paySummary.valorPago > 0 ? paySummary.formasResumo : '',
      status: draft.status === 'cancelled' || draft.status === 'completed' ? 'active' : draft.status,
    };

    onSave(finalFicha, isNew);
  };

  const calc = calcFicha(draft);
  const paySummary = summarizePayments(calc.liquido, draft);
  const checkedItemsCount = Object.keys(standardQty).length + customItems.filter((c) => c.nome.trim()).length;

  const editTabs: Array<{ id: FichaModalTab; label: string }> = [
    { id: 'pets', label: `Pets (${totalPetsCount})` },
    { id: 'tutor', label: 'Tutor & Emergência' },
    { id: 'rotina', label: 'Rotina & Saúde' },
    { id: 'itens', label: `Itens Trazidos (${checkedItemsCount})` },
    { id: 'estadia', label: 'Estadia & Pgto' },
  ];

  const renderItemGroup = (groupTitle: string, items: string[]) => (
    <div>
      <div className="mb-2 text-xs font-bold uppercase tracking-wider text-[#D36F44]">{groupTitle}</div>
      <div className="grid gap-2 sm:grid-cols-2">
        {items.map((itemName) => {
          const checked = standardQty[itemName] !== undefined;
          const qtyVal = standardQty[itemName] ?? '';
          return (
            <div
              key={`${groupTitle}-${itemName}`}
              className={`flex min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3 py-2 transition-colors ${
                checked ? 'border-[#D36F44] bg-[#F4DFD5]/35' : 'border-[#E6DFD5] bg-white'
              }`}
            >
              <label className="flex flex-1 cursor-pointer items-center gap-2 text-xs font-medium text-[#3D2618]">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => toggleStandardItem(itemName, e.target.checked)}
                  className="h-4 w-4 shrink-0 accent-[#D36F44]"
                />
                <span>{itemName}</span>
              </label>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => stepStandardItem(itemName, -1)}
                  aria-label={`Diminuir quantidade de ${itemName}`}
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E6DFD5] bg-[#F8F3ED] text-[#3D2618] hover:border-[#D36F44]"
                >
                  <Minus className="h-3 w-3" />
                </button>
                <input
                  type="text"
                  placeholder="0"
                  value={qtyVal}
                  onChange={(e) => setStandardItemQty(itemName, e.target.value)}
                  className="h-7 w-12 rounded-lg border border-[#E6DFD5] bg-white px-1 text-center text-xs font-semibold text-[#3D2618] outline-none focus:border-[#D36F44]"
                />
                <button
                  type="button"
                  onClick={() => stepStandardItem(itemName, 1)}
                  aria-label={`Aumentar quantidade de ${itemName}`}
                  className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#E6DFD5] bg-[#F8F3ED] text-[#3D2618] hover:border-[#D36F44]"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <>
      <div className="boutique-cfg-header flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4">
        <h2 className="truncate font-display text-xl font-bold text-[#3D2618] sm:text-2xl">
          {isNew ? 'Nova Ficha Completa' : `Editar Ficha — ${getPetsDisplayName(draft)}`}
        </h2>
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[42px] min-w-[42px] shrink-0 rounded-xl text-[#7A6052] hover:bg-[#EFEBE9]"
        >
          <X className="mx-auto h-5 w-5" />
        </button>
      </div>

      <div className="border-b border-[#E6DFD5] bg-[#F8F3ED] px-4 py-2 sm:px-6 sm:py-2.5">
        <div className="flex gap-1.5 overflow-x-auto">
          {editTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`min-h-[42px] shrink-0 whitespace-nowrap rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === t.id
                  ? 'bg-[#3D2618] text-white shadow-xs'
                  : 'bg-white/70 text-[#7A6052] hover:text-[#3D2618]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
        {activeTab === 'pets' && (
          <>
            <div className="flex flex-wrap items-center gap-4 rounded-2xl border-2 border-dashed border-[#E6DFD5] bg-[#F8F3ED] p-4">
              <label className="flex cursor-pointer items-center gap-4">
                <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-2 border-[#E6DFD5] bg-[#F4DFD5]">
                  {draft.foto ? (
                    <img src={draft.foto} alt="Preview" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                  ) : (
                    <Camera className="h-6 w-6 text-[#D36F44]" />
                  )}
                </div>
                <div>
                  <div className="text-sm font-bold text-[#3D2618]">Foto do Pet (salva no aparelho)</div>
                  <div className="text-xs text-[#7A6052]">Clique aqui para {draft.foto ? 'trocar a foto' : 'adicionar foto'}</div>
                </div>
                <input type="file" accept="image/*" onChange={handlePhotoChange} className="hidden" />
              </label>
              {draft.foto && (
                <button
                  type="button"
                  onClick={() => setField('foto', '')}
                  className="ml-auto min-h-[38px] rounded-xl bg-[#FBE8E6] px-3 py-1.5 text-xs font-semibold text-[#C0392B]"
                >
                  Remover Foto
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E6DFD5] bg-[#F8F3ED] p-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedPetIdx(0)}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-bold transition-colors ${
                    safePetIdx === 0
                      ? 'border-[#D36F44] bg-[#F4DFD5] text-[#3D2618]'
                      : 'border-[#E6DFD5] bg-white text-[#7A6052] hover:border-[#3D2618]/40'
                  }`}
                >
                  <PawPrint className="h-3.5 w-3.5 text-[#D36F44]" />
                  <span>Pet 1 (Principal){draft.petNome ? `: ${draft.petNome}` : ''}</span>
                </button>

                {additionalPets.map((ap, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setSelectedPetIdx(idx + 1)}
                    className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-bold transition-colors ${
                      safePetIdx === idx + 1
                        ? 'border-[#D36F44] bg-[#F4DFD5] text-[#3D2618]'
                        : 'border-[#E6DFD5] bg-white text-[#7A6052] hover:border-[#3D2618]/40'
                    }`}
                  >
                    <PawPrint className="h-3.5 w-3.5 text-[#D36F44]" />
                    <span>Pet {idx + 2}{ap.nome ? `: ${ap.nome}` : ''}</span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleAddPet}
                className="inline-flex min-h-[38px] items-center gap-1 rounded-xl bg-[#D36F44] px-3.5 py-1.5 text-xs font-semibold text-white hover:opacity-90"
              >
                <Plus className="h-3.5 w-3.5" />
                Adicionar Pet
              </button>
            </div>

            {safePetIdx === 0 ? (
              <EditSection title="Pet 1 (Principal)" icon={<PawPrint className="h-4 w-4" />}>
                <div className="grid gap-3 sm:grid-cols-3">
                  <LabeledInput label="Nome do Pet" value={draft.petNome} onChange={(v) => setField('petNome', v)} className="sm:col-span-2" />
                  <LabeledInput label="Espécie" value={draft.petEspecie} onChange={(v) => setField('petEspecie', v)} placeholder="Cachorro, Gato..." />
                  <LabeledInput label="Raça" value={draft.petRaca} onChange={(v) => setField('petRaca', v)} />
                  <LabeledInput label="Sexo" value={draft.petSexo} onChange={(v) => setField('petSexo', v)} placeholder="Macho / Fêmea" />
                  <LabeledInput label="Idade" value={draft.petIdade} onChange={(v) => setField('petIdade', v)} />
                  <LabeledInput label="Peso" value={draft.petPeso} onChange={(v) => setField('petPeso', v)} placeholder="Ex: 8 kg" />
                  <LabeledInput label="Porte" value={draft.petPorte} onChange={(v) => setField('petPorte', v)} placeholder="Pequeno / Médio / Grande" />
                  <LabeledInput label="Castrado?" value={draft.petCastrado} onChange={(v) => setField('petCastrado', v)} placeholder="Sim / Não" />
                  <LabeledInput label="Pelagem / Cor" value={draft.petPelagem} onChange={(v) => setField('petPelagem', v)} className="sm:col-span-3" />
                </div>
              </EditSection>
            ) : (
              (() => {
                const addIdx = safePetIdx - 1;
                const ap = additionalPets[addIdx];
                if (!ap) return null;
                return (
                  <div className="rounded-2xl border border-[#E6DFD5] bg-[#F8F3ED]/65 p-4">
                    <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#E6DFD5] pb-2">
                      <div className="flex items-center gap-2">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#E6DFD5] bg-white text-[#D36F44]">
                          <PawPrint className="h-4 w-4" />
                        </span>
                        <h3 className="font-display text-lg font-bold text-[#3D2618]">
                          Pet {safePetIdx + 1} (Mesma Ficha)
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveAdditionalPet(addIdx)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#FBE8E6] px-3 py-1 text-xs font-semibold text-[#C0392B]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remover Pet
                      </button>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <LabeledInput label="Nome do Pet" value={ap.nome} onChange={(v) => updateAdditionalPet(addIdx, { nome: v })} className="sm:col-span-2" />
                      <LabeledInput label="Espécie" value={ap.especie} onChange={(v) => updateAdditionalPet(addIdx, { especie: v })} placeholder="Cachorro, Gato..." />
                      <LabeledInput label="Raça" value={ap.raca} onChange={(v) => updateAdditionalPet(addIdx, { raca: v })} />
                      <LabeledInput label="Sexo" value={ap.sexo} onChange={(v) => updateAdditionalPet(addIdx, { sexo: v })} placeholder="Macho / Fêmea" />
                      <LabeledInput label="Idade" value={ap.idade} onChange={(v) => updateAdditionalPet(addIdx, { idade: v })} />
                      <LabeledInput label="Peso" value={ap.peso} onChange={(v) => updateAdditionalPet(addIdx, { peso: v })} placeholder="Ex: 5 kg" />
                      <LabeledInput label="Porte" value={ap.porte} onChange={(v) => updateAdditionalPet(addIdx, { porte: v })} placeholder="Pequeno / Médio / Grande" />
                      <LabeledInput label="Castrado?" value={ap.castrado} onChange={(v) => updateAdditionalPet(addIdx, { castrado: v })} placeholder="Sim / Não" />
                    </div>
                  </div>
                );
              })()
            )}
          </>
        )}

        {activeTab === 'tutor' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <EditSection title="Tutor" icon={<User className="h-4 w-4" />}>
              <div className="space-y-3">
                <LabeledInput label="Nome Completo" value={draft.ownerNome} onChange={(v) => setField('ownerNome', v)} />
                <LabeledInput label="WhatsApp / Telefone" value={draft.ownerTel} onChange={(v) => setField('ownerTel', v)} />
                <LabeledInput label="E-mail" value={draft.ownerEmail} onChange={(v) => setField('ownerEmail', v)} />
                <LabeledInput label="Endereço" value={draft.ownerEnd} onChange={(v) => setField('ownerEnd', v)} />
              </div>
            </EditSection>

            <EditSection title="Contato de Emergência" icon={<ShieldAlert className="h-4 w-4" />}>
              <div className="space-y-3">
                <LabeledInput label="Nome" value={draft.emergNome} onChange={(v) => setField('emergNome', v)} />
                <LabeledInput label="Relação (Parentesco / Amigo)" value={draft.emergRel} onChange={(v) => setField('emergRel', v)} />
                <LabeledInput label="Telefone 1" value={draft.emergTel} onChange={(v) => setField('emergTel', v)} />
                <LabeledInput label="Telefone Alternativo" value={draft.emergTel2} onChange={(v) => setField('emergTel2', v)} />
              </div>
            </EditSection>
          </div>
        )}

        {activeTab === 'rotina' && (
          <div className="space-y-4">
            <EditSection title="Comportamento & Passeios" icon={<Footprints className="h-4 w-4" />}>
              <div className="grid gap-3 sm:grid-cols-2">
                <LabeledInput label="Onde faz necessidades" value={draft.necessidades} onChange={(v) => setField('necessidades', v)} />
                <LabeledInput label="É ansioso?" value={draft.ansioso} onChange={(v) => setField('ansioso', v)} placeholder="Sim / Não" />
                <LabeledInput label="Detalhes sobre ansiedade" value={draft.ansiosoObs} onChange={(v) => setField('ansiosoObs', v)} className="sm:col-span-2" />
                <LabeledInput label="Já ficou longe do tutor?" value={draft.ficouLonge} onChange={(v) => setField('ficouLonge', v)} />
                <LabeledInput label="Como se comportou" value={draft.ficouLongeObs} onChange={(v) => setField('ficouLongeObs', v)} />
                <LabeledInput label="Costuma passear?" value={draft.passeia} onChange={(v) => setField('passeia', v)} />
                <LabeledInput label="Passeios por dia" value={draft.passeioQtdDia} onChange={(v) => setField('passeioQtdDia', v)} />
                <LabeledInput label="Duração do passeio" value={draft.passeioDuracao} onChange={(v) => setField('passeioDuracao', v)} />
                <LabeledInput label="Horário preferido" value={draft.horaPasseio} onChange={(v) => setField('horaPasseio', v)} />
                <LabeledInput label="Coleira / Peitoral" value={draft.passeioColeira} onChange={(v) => setField('passeioColeira', v)} className="sm:col-span-2" />
                <LabeledInput label="Outras observações comportamentais" value={draft.petObs} onChange={(v) => setField('petObs', v)} className="sm:col-span-2" />
              </div>
            </EditSection>

            <EditSection title="Alimentação" icon={<Utensils className="h-4 w-4" />}>
              <div className="grid gap-3 sm:grid-cols-3">
                <LabeledInput label="Tipo / Marca da Ração" value={draft.racaoTipo} onChange={(v) => setField('racaoTipo', v)} />
                <LabeledInput label="Qtd. por Refeição" value={draft.racaoQtd} onChange={(v) => setField('racaoQtd', v)} />
                <LabeledInput label="Refeições por Dia" value={draft.racaoRef} onChange={(v) => setField('racaoRef', v)} />
                <LabeledInput label="Horário 1" value={draft.hora1} onChange={(v) => setField('hora1', v)} placeholder="08:00" />
                <LabeledInput label="Horário 2" value={draft.hora2} onChange={(v) => setField('hora2', v)} placeholder="13:00" />
                <LabeledInput label="Horário 3" value={draft.hora3} onChange={(v) => setField('hora3', v)} placeholder="19:00" />
                <LabeledInput label="Pode dar petisco?" value={draft.petisco} onChange={(v) => setField('petisco', v)} />
                <LabeledInput label="Alimentos proibidos" value={draft.alimentoProib} onChange={(v) => setField('alimentoProib', v)} className="sm:col-span-2" />
                <LabeledInput label="Adicionais / Observações alimentares" value={draft.alimentoObs} onChange={(v) => setField('alimentoObs', v)} className="sm:col-span-3" />
              </div>
            </EditSection>

            <EditSection title="Saúde & Veterinário" icon={<Stethoscope className="h-4 w-4" />}>
              <div className="grid gap-3 sm:grid-cols-2">
                <LabeledInput label="Alergias" value={draft.petAlergia} onChange={(v) => setField('petAlergia', v)} />
                <LabeledInput label="Medicamentos / Posologia" value={draft.petMed} onChange={(v) => setField('petMed', v)} />
                <LabeledInput label="Veterinário Responsável" value={draft.vetNome} onChange={(v) => setField('vetNome', v)} />
                <LabeledInput label="Telefone do Veterinário" value={draft.vetTel} onChange={(v) => setField('vetTel', v)} />
                <LabeledInput label="Vacinas" value={draft.petVacinas} onChange={(v) => setField('petVacinas', v)} />
                <LabeledInput label="Antipulgas / Vermífugo" value={draft.petParasita} onChange={(v) => setField('petParasita', v)} />
              </div>
            </EditSection>
          </div>
        )}

        {activeTab === 'itens' && (
          <EditSection title="Itens Trazidos" icon={<Package className="h-4 w-4" />}>
            <div className="space-y-5">
              {renderItemGroup('Itens que seu cachorro precisa', ITENS_CACHORRO)}
              {renderItemGroup('Itens que seu gato precisa', ITENS_GATO)}

              <div className="border-t border-dashed border-[#E6DFD5] pt-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#D36F44]">
                    Outros Itens / Adicionais
                  </span>
                  <button
                    type="button"
                    onClick={handleAddCustomItem}
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-xl bg-[#3D2618] px-3 py-1 text-xs font-semibold text-white hover:opacity-90"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Adicionar outro item
                  </button>
                </div>

                {customItems.length === 0 ? (
                  <p className="text-xs italic text-[#7A6052]">
                    Clique em "+ Adicionar outro item" caso o tutor traga mais algum item extra.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {customItems.map((ci) => (
                      <div
                        key={ci.id}
                        className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E6DFD5] bg-white p-2.5"
                      >
                        <input
                          type="text"
                          placeholder="Nome do item (ex: Tapete gelado, Guia extra...)"
                          value={ci.nome}
                          onChange={(e) => handleUpdateCustomItem(ci.id, { nome: e.target.value })}
                          className="min-h-[38px] min-w-[180px] flex-1 rounded-lg border border-[#E6DFD5] bg-[#F8F3ED] px-3 text-xs font-medium text-[#3D2618] outline-none focus:border-[#D36F44]"
                        />
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleStepCustomItem(ci.id, -1)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E6DFD5] bg-[#F8F3ED] text-[#3D2618]"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <input
                            type="text"
                            placeholder="Qtd"
                            value={ci.qty}
                            onChange={(e) => handleUpdateCustomItem(ci.id, { qty: e.target.value })}
                            className="h-8 w-14 rounded-lg border border-[#E6DFD5] bg-white px-1 text-center text-xs font-semibold text-[#3D2618] outline-none focus:border-[#D36F44]"
                          />
                          <button
                            type="button"
                            onClick={() => handleStepCustomItem(ci.id, 1)}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E6DFD5] bg-[#F8F3ED] text-[#3D2618]"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveCustomItem(ci.id)}
                          aria-label="Remover item"
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FBE8E6] text-[#C0392B]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </EditSection>
        )}

        {activeTab === 'estadia' && (
          <EditSection title="Estadia, Contratação & Pagamento" icon={<Calendar className="h-4 w-4" />}>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">Modalidade</label>
                <select
                  value={draft.categoriaServico || 'hospedagem'}
                  onChange={(e) => setField('categoriaServico', e.target.value as ServiceCategory)}
                  className="min-h-[42px] w-full rounded-xl border border-[#E6DFD5] bg-white px-3 text-sm"
                >
                  <option value="hospedagem">Hospedagem</option>
                  <option value="creche">Creche</option>
                  <option value="petsitter">Petsitter</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                  Origem / Contratação
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        tipoServico: 'particular' as ContractType,
                        comissaoPetlove: 0,
                      }))
                    }
                    className={`min-h-[42px] rounded-xl border px-3 text-xs font-bold transition-colors ${
                      draft.tipoServico !== 'petlove'
                        ? 'border-[#D36F44] bg-[#F4DFD5] text-[#3D2618]'
                        : 'border-[#E6DFD5] bg-white text-[#7A6052]'
                    }`}
                  >
                    Particular
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        tipoServico: 'petlove' as ContractType,
                        comissaoPetlove:
                          Number(prev.comissaoPetlove) > 0
                            ? prev.comissaoPetlove
                            : Number(config.defaultPetloveTaxa) || 25,
                      }))
                    }
                    className={`min-h-[42px] rounded-xl border px-3 text-xs font-bold transition-colors ${
                      draft.tipoServico === 'petlove'
                        ? 'border-[#D36F44] bg-[#F4DFD5] text-[#3D2618]'
                        : 'border-[#E6DFD5] bg-white text-[#7A6052]'
                    }`}
                  >
                    Pet Love
                  </button>
                </div>
              </div>

              <LabeledInput
                label="Data Entrada"
                type="date"
                value={draft.dataEntrada}
                onChange={(v) => handleDatesChange(v, draft.dataSaida || '')}
              />
              <LabeledInput
                label="Data Saída"
                type="date"
                value={draft.dataSaida}
                onChange={(v) => handleDatesChange(draft.dataEntrada || '', v)}
              />
              <LabeledInput label="Hora Entrada" type="time" value={draft.horaEntrada} onChange={(v) => setField('horaEntrada', v)} />
              <LabeledInput label="Hora Saída" type="time" value={draft.horaSaida} onChange={(v) => setField('horaSaida', v)} />
              <LabeledInput
                label="Valor Diária (R$)"
                type="number"
                min="0"
                step="0.01"
                value={draft.valorDiaria || 0}
                onChange={(v) => setField('valorDiaria', parseFloat(v) || 0)}
              />
              <LabeledInput
                label="Extra Diária (R$)"
                type="number"
                min="0"
                step="0.01"
                value={draft.extraDiaria || ''}
                onChange={(v) => setField('extraDiaria', parseFloat(v) || 0)}
              />
              <LabeledInput
                label="Comissão / Taxa (%)"
                type="number"
                min="0"
                max="100"
                step="0.5"
                value={draft.comissaoPetlove ?? 0}
                onChange={(v) => setField('comissaoPetlove', Math.min(100, Math.max(0, parseFloat(v) || 0)))}
              />
              <LabeledInput
                label="Dormitório / Cama"
                value={draft.petCama}
                onChange={(v) => setField('petCama', v)}
                placeholder="Onde dorme..."
              />

              <div className="rounded-xl border border-[#E6DFD5] bg-[#FFF8F3] px-4 py-3 text-xs sm:col-span-2 tabular-nums">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[#7A6052]">
                    Bruto ({draft.numDias} diária{draft.numDias > 1 ? 's' : ''}):{' '}
                    <strong className="text-[#3D2618]">{fmt(calc.bruto)}</strong>
                    {calc.comissao > 0 && (
                      <>
                        {' '}
                        · Taxa (−{calc.comissaoPct}%):{' '}
                        <strong className="text-[#C0392B]">−{fmt(calc.comissao)}</strong>
                      </>
                    )}
                  </span>
                  <span className="font-bold text-[#1E7E48]">
                    Líquido a Ganhar: <strong className="text-sm text-[#D36F44]">{fmt(calc.liquido)}</strong>
                  </span>
                </div>
                {draft.tipoServico === 'petlove' && getPetlovePayoutDateISO(draft) && (
                  <div className="mt-1.5 border-t border-dashed border-[#D36F44]/30 pt-1.5 text-[11px] font-medium text-[#D36F44]">
                    Repasse Pet Love previsto (quarta-feira): {fmtDateBR(getPetlovePayoutDateISO(draft))} · entra no mês{' '}
                    <strong>{getFichaFinanceMonthKey(draft)}</strong>
                  </div>
                )}
              </div>

              <SplitPaymentsEditor
                totalLiquido={calc.liquido}
                pagamentos={paySummary.list}
                defaultPayer={draft.ownerNome}
                pagamentoRealizado={Boolean(draft.pagamentoRealizado)}
                pagamentoAdiantado={Boolean(draft.pagamentoAdiantado)}
                valorPago={Number(draft.valorPago) || 0}
                dataPagamento={draft.dataPagamento || ''}
                formaPagamento={draft.formaPagamento || ''}
                extraCheckbox={
                  <label className="flex items-center gap-2 font-semibold text-[#3D2618]">
                    <input
                      type="checkbox"
                      checked={Boolean(draft.agendarLembrete)}
                      onChange={(e) => setField('agendarLembrete', e.target.checked)}
                      className="h-4 w-4 accent-[#D36F44]"
                    />
                    Lembrete WhatsApp na véspera
                  </label>
                }
                onChange={(next) =>
                  setDraft((prev) => ({
                    ...prev,
                    pagamentos: next.pagamentos,
                    pagamentoRealizado: next.pagamentoRealizado,
                    pagamentoAdiantado: next.pagamentoAdiantado,
                    valorPago: next.valorPago,
                    dataPagamento: next.dataPagamento,
                    formaPagamento: next.formaPagamento,
                  }))
                }
              />

              <LabeledInput
                label="Observações da Estadia"
                value={draft.obsHosp}
                onChange={(v) => setField('obsHosp', v)}
                className="sm:col-span-2"
              />
            </div>
          </EditSection>
        )}
      </div>

      <div className="flex flex-wrap gap-2.5 border-t border-[#E6DFD5] bg-[#F8F3ED] px-4 py-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-4 sm:pb-4">
        <button
          type="button"
          onClick={handleSubmit}
          className="min-h-[44px] flex-1 rounded-xl bg-[#3D2618] px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
        >
          Salvar Ficha
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[44px] flex-1 rounded-xl border border-[#3D2618] bg-white px-4 py-2 text-sm font-semibold text-[#3D2618]"
        >
          Cancelar
        </button>
      </div>
    </>
  );
};

const ServiceEditContent: React.FC<{
  initialService: Servico;
  isNew: boolean;
  onCancel: () => void;
  onSave: (srv: Servico, convertToHospedagem: boolean) => void;
  onClone: (srv: Servico) => void;
  onDelete: (id: number) => void;
  onToast: (msg: string) => void;
}> = ({ initialService, isNew, onCancel, onSave, onClone, onDelete, onToast }) => {
  const [srv, setSrv] = useState<Servico>(() => ({
    ...initialService,
    pagamentos: getPaymentsList(initialService),
  }));
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const resized = await resizeImageFile(file, 260);
      setSrv((prev) => ({ ...prev, foto: resized }));
      onToast('Foto carregada!');
    } catch {
      onToast('Erro ao carregar imagem.');
    }
  };

  const handleSubmit = () => {
    if (!srv.dataInicio) {
      onToast('Preencha a data de início.');
      return;
    }
    const end = srv.dataFim || srv.dataInicio;
    if (end < srv.dataInicio) {
      onToast('A data de fim não pode ser anterior ao início.');
      return;
    }
    const val = Number(srv.valor) || 0;
    const paySummary = summarizePayments(val, srv);
    const lastPayDate =
      paySummary.list
        .map((p) => p.data)
        .filter(Boolean)
        .slice(-1)[0] || '';
    const updated: Servico = {
      ...srv,
      petNome: srv.petNome.trim() || 'Sem Nome',
      dataFim: end,
      valor: val,
      pagamentos: paySummary.list,
      valorPago: paySummary.valorPago,
      pagamentoRealizado: paySummary.pagoIntegral,
      pagamentoAdiantado: paySummary.adiantado,
      dataPagamento: paySummary.valorPago > 0 ? lastPayDate || srv.dataPagamento || getTodayISO() : '',
      formaPagamento: paySummary.valorPago > 0 ? paySummary.formasResumo : '',
    };
    onSave(updated, srv.tipo === 'hospedagem');
  };

  const srvVal = Number(srv.valor) || 0;
  const srvPaySummary = summarizePayments(srvVal, srv);

  return (
    <>
      <div className="boutique-cfg-header flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4">
        <h2 className="font-display text-xl font-bold text-[#3D2618] sm:text-2xl">
          {isNew ? 'Novo Serviço' : 'Editar Serviço'}
        </h2>
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[42px] min-w-[42px] rounded-xl text-[#7A6052] hover:bg-[#EFEBE9]"
        >
          <X className="mx-auto h-5 w-5" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-4 rounded-2xl border-2 border-dashed border-[#E6DFD5] bg-[#F8F3ED] p-3.5">
          <label className="flex cursor-pointer items-center gap-3.5">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#E6DFD5] bg-[#F4DFD5]">
              {srv.foto ? (
                <img src={srv.foto} alt={srv.petNome} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
              ) : (
                <Camera className="h-5 w-5 text-[#D36F44]" />
              )}
            </div>
            <div>
              <div className="text-xs font-bold text-[#3D2618]">Foto do Pet (opcional)</div>
              <div className="text-[11px] text-[#7A6052]">Clique para {srv.foto ? 'trocar' : 'adicionar'}</div>
            </div>
            <input type="file" accept="image/*" onChange={handlePhotoChange} className="hidden" />
          </label>
          {srv.foto && (
            <button
              type="button"
              onClick={() => setSrv({ ...srv, foto: '' })}
              className="ml-auto rounded-lg bg-[#FBE8E6] px-2.5 py-1 text-xs font-semibold text-[#C0392B]"
            >
              Remover
            </button>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold uppercase text-[#7A6052]">Tipo de Serviço</label>
            <select
              value={srv.tipo}
              onChange={(e) => setSrv({ ...srv, tipo: e.target.value as ServiceCategory })}
              className="min-h-[44px] w-full rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-3 text-sm"
            >
              <option value="creche">Creche (Durante o dia)</option>
              <option value="petsitter">Petsitter (Na casa do cliente)</option>
              <option value="hospedagem">Hospedagem (Converter para Ficha)</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold uppercase text-[#7A6052]">Nome do Pet / Cliente</label>
            <input
              className="min-h-[44px] w-full rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-3 text-sm"
              value={srv.petNome}
              onChange={(e) => setSrv({ ...srv, petNome: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-[#7A6052]">Data Início</label>
            <input
              type="date"
              className="min-h-[44px] w-full rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-3 text-sm"
              value={srv.dataInicio}
              onChange={(e) => setSrv({ ...srv, dataInicio: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-[#7A6052]">Data Fim</label>
            <input
              type="date"
              className="min-h-[44px] w-full rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-3 text-sm"
              value={srv.dataFim || ''}
              onChange={(e) => setSrv({ ...srv, dataFim: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-[#7A6052]">Horário Início</label>
            <input
              type="time"
              className="min-h-[44px] w-full rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-3 text-sm"
              value={srv.horaInicio || ''}
              onChange={(e) => setSrv({ ...srv, horaInicio: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-[#7A6052]">Horário Fim</label>
            <input
              type="time"
              className="min-h-[44px] w-full rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-3 text-sm"
              value={srv.horaFim || ''}
              onChange={(e) => setSrv({ ...srv, horaFim: e.target.value })}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-[#7A6052]">Valor Combinado (R$)</label>
            <input
              type="number"
              step="0.01"
              className="min-h-[44px] w-full rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-3 text-sm"
              value={srv.valor || ''}
              onChange={(e) => setSrv({ ...srv, valor: parseFloat(e.target.value) || 0 })}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold uppercase text-[#7A6052]">Contato / WhatsApp</label>
            <input
              className="min-h-[44px] w-full rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-3 text-sm"
              value={srv.contato || ''}
              onChange={(e) => setSrv({ ...srv, contato: e.target.value })}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold uppercase text-[#7A6052]">Endereço</label>
            <input
              className="min-h-[44px] w-full rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-3 text-sm"
              value={srv.endereco || ''}
              onChange={(e) => setSrv({ ...srv, endereco: e.target.value })}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-semibold uppercase text-[#7A6052]">Observações</label>
            <input
              className="min-h-[44px] w-full rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] px-3 text-sm"
              value={srv.obs || ''}
              onChange={(e) => setSrv({ ...srv, obs: e.target.value })}
            />
          </div>

          <SplitPaymentsEditor
            totalLiquido={srvVal}
            pagamentos={srvPaySummary.list}
            defaultPayer={srv.petNome}
            pagamentoRealizado={Boolean(srv.pagamentoRealizado)}
            pagamentoAdiantado={Boolean(srv.pagamentoAdiantado)}
            valorPago={Number(srv.valorPago) || 0}
            dataPagamento={srv.dataPagamento || ''}
            formaPagamento={srv.formaPagamento || ''}
            extraCheckbox={
              <label className="flex items-center gap-2 font-semibold text-[#3D2618]">
                <input
                  type="checkbox"
                  checked={Boolean(srv.agendarLembrete)}
                  onChange={(e) => setSrv({ ...srv, agendarLembrete: e.target.checked })}
                  className="h-4 w-4 accent-[#D36F44]"
                />
                Lembrete WhatsApp véspera
              </label>
            }
            onChange={(next) =>
              setSrv((prev) => ({
                ...prev,
                pagamentos: next.pagamentos,
                pagamentoRealizado: next.pagamentoRealizado,
                pagamentoAdiantado: next.pagamentoAdiantado,
                valorPago: next.valorPago,
                dataPagamento: next.dataPagamento,
                formaPagamento: next.formaPagamento,
              }))
            }
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-t border-[#E6DFD5] bg-[#F8F3ED] px-4 py-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-4 sm:pb-4">
        <button
          type="button"
          onClick={handleSubmit}
          className="min-h-[44px] flex-1 rounded-xl bg-[#3D2618] px-4 py-2 text-sm font-semibold text-white"
        >
          Salvar
        </button>
        {!isNew && (
          <>
            <button
              type="button"
              onClick={() => onClone(srv)}
              className="min-h-[44px] rounded-xl bg-[#D36F44] px-4 py-2 text-sm font-semibold text-white"
            >
              Clonar
            </button>
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="min-h-[44px] rounded-xl bg-[#FBE8E6] px-4 py-2 text-sm font-semibold text-[#C0392B]"
              >
                Excluir
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onDelete(srv.id)}
                className="min-h-[44px] rounded-xl bg-[#C0392B] px-4 py-2 text-sm font-semibold text-white"
              >
                Confirmar Exclusão
              </button>
            )}
          </>
        )}
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[44px] rounded-xl border border-[#3D2618] bg-white px-4 py-2 text-sm font-semibold text-[#3D2618]"
        >
          Cancelar
        </button>
      </div>
    </>
  );
};

const ClientDossierContent: React.FC<{
  clientKey: string;
  fichas: Ficha[];
  servicos: Servico[];
  initialNote: string;
  onClose: () => void;
  onOpenFicha: (id: number) => void;
  onOpenService: (srv: Servico) => void;
  onSaveNote: (key: string, note: string) => void;
}> = ({ clientKey, fichas, servicos, initialNote, onClose, onOpenFicha, onOpenService, onSaveNote }) => {
  const [note, setNote] = useState(initialNote);

  const clientFichas = fichas
    .filter((f) => clientGroupingKey(f) === clientKey)
    .sort((a, b) => (b.dataEntrada || '').localeCompare(a.dataEntrada || ''));

  if (clientFichas.length === 0) return null;
  const latest = clientFichas[0];
  const allPets = Array.from(
    new Set(
      clientFichas.flatMap((f) => getPetsList(f).map((p) => p.petNome).filter(Boolean)),
    ),
  );
  const serviceTypes = Array.from(new Set(clientFichas.map((f) => getServiceMeta(getFichaCategory(f)).label)));
  const totalGasto = clientFichas
    .filter((f) => f.status !== 'cancelled')
    .reduce((sum, f) => sum + calcFicha(f).liquido, 0);

  const matchingServices = servicos.filter((s) =>
    clientFichas.some((f) => f._serviceId === s.id),
  );

  return (
    <>
      <div className="boutique-cfg-header flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4">
        <h2 className="font-display text-xl font-bold text-[#3D2618] sm:text-2xl">Dossiê do Cliente</h2>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[42px] min-w-[42px] rounded-xl text-[#7A6052] hover:bg-[#EFEBE9]"
        >
          <X className="mx-auto h-5 w-5" />
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-4 sm:p-6">
        <div className="flex flex-wrap items-center gap-5 border-b border-[#E6DFD5] pb-5">
          <div className="flex h-[118px] w-[118px] shrink-0 items-center justify-center overflow-hidden rounded-2xl border-[3px] border-[#E6DFD5] bg-[#F4DFD5] font-display text-4xl font-bold text-[#3D2618] shadow-sm">
            {latest.foto ? (
              <img
                src={latest.foto}
                alt={getPetsDisplayName(latest)}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              getPetsDisplayName(latest).slice(0, 2).toUpperCase()
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-display text-3xl font-bold leading-tight text-[#3D2618]">
              {allPets.join(', ') || getPetsDisplayName(latest)}
            </div>
            <div className="mt-1 text-sm text-[#7A6052]">
              Tutor: <strong className="text-[#3D2618]">{latest.ownerNome || 'Sem Nome'}</strong> ·{' '}
              {latest.ownerTel || 'Sem telefone'}
            </div>
            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs font-semibold tabular-nums">
              <span className="rounded-lg border border-[#E6DFD5] bg-[#F8F3ED] px-2.5 py-1 text-[#3D2618]">
                {clientFichas.length} {clientFichas.length === 1 ? 'registro' : 'registros'}
              </span>
              <span className="rounded-lg border border-[#D36F44]/40 bg-[#F4DFD5]/60 px-2.5 py-1 text-[#D36F44]">
                Total: {fmt(totalGasto)}
              </span>
              {serviceTypes.map((st) => (
                <span key={st} className="rounded-lg border border-[#E6DFD5] bg-white px-2.5 py-1 text-[#7A6052]">
                  {st}
                </span>
              ))}
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-[#E6DFD5] bg-[#F8F3ED] p-4">
          <label className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-[#7A6052]">
            Anotações Internas
          </label>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Preferências do tutor, cuidados especiais, histórico comportamental..."
            className="mb-2.5 min-h-[84px] w-full rounded-xl border border-[#E6DFD5] bg-white p-3 text-sm outline-none focus:border-[#D36F44]"
          />
          <button
            type="button"
            onClick={() => onSaveNote(clientKey, note)}
            className="min-h-[40px] rounded-xl bg-[#3D2618] px-4 py-1.5 text-xs font-semibold text-white hover:opacity-90"
          >
            Salvar Anotação
          </button>
        </div>

        {matchingServices.length > 0 && (
          <div>
            <h3 className="mb-2 font-display text-lg font-bold text-[#3D2618]">Serviços no Calendário</h3>
            <div className="space-y-2">
              {matchingServices.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onOpenService(s)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] p-3 text-left hover:border-[#D36F44]"
                >
                  <div>
                    <div className="text-sm font-semibold text-[#3D2618]">
                      {s.petNome} · {getServiceMeta(s.tipo).label}
                    </div>
                    <div className="text-xs text-[#7A6052]">
                      {fmtDateBR(s.dataInicio)}
                      {s.dataFim && s.dataFim !== s.dataInicio ? ` → ${fmtDateBR(s.dataFim)}` : ''}
                    </div>
                  </div>
                  <span className="text-xs font-bold text-[#D36F44] tabular-nums">{fmt(s.valor)}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <h3 className="mb-2 font-display text-lg font-bold text-[#3D2618]">
            Histórico de Estadias ({clientFichas.length})
          </h3>
          <div className="space-y-2.5">
            {clientFichas.map((f) => {
              const c = calcFicha(f);
              const pay = summarizePayments(c.liquido, f);
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onOpenFicha(f.id)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] p-3.5 text-left transition-colors hover:border-[#D36F44]"
                >
                  <div>
                    <div className="font-semibold text-[#3D2618]">{getPetsDisplayName(f)}</div>
                    <div className="text-xs text-[#7A6052]">
                      {getServiceMeta(getFichaCategory(f)).label} · {fmtDateBR(f.dataEntrada)} → {fmtDateBR(f.dataSaida)} ({f.numDias}{' '}
                      diárias) · {c.isPL ? 'Pet Love' : 'Particular'}
                    </div>
                  </div>
                  <div className="text-right text-xs font-bold tabular-nums">
                    <div className="text-[#D36F44]">{f.status === 'cancelled' ? 'Cancelada' : fmt(c.liquido)}</div>
                    {f.status !== 'cancelled' && (
                      <div className={pay.pagoIntegral ? 'text-[#1E7E48]' : pay.adiantado ? 'text-[#9A6B16]' : 'text-[#C0392B]'}>
                        {pay.pagoIntegral ? 'Pago' : pay.adiantado ? 'Parcial' : 'Pendente'}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="border-t border-[#E6DFD5] bg-[#F8F3ED] px-4 py-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-4 sm:pb-4">
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] w-full rounded-xl border border-[#3D2618] bg-white text-sm font-semibold text-[#3D2618]"
        >
          Fechar
        </button>
      </div>
    </>
  );
};

const DayDetailsContent: React.FC<{
  dateStr: string;
  fichas: Ficha[];
  servicos: Servico[];
  onClose: () => void;
  onOpenFicha: (id: number) => void;
  onOpenService: (srv: Servico) => void;
  onAddService: (defaultDate: string) => void;
}> = ({ dateStr, fichas, servicos, onClose, onOpenFicha, onOpenService, onAddService }) => {
  const date = new Date(`${dateStr}T12:00:00`);
  const serviceIdSet = new Set(servicos.map((s) => s.id));
  const dayFichas = fichas.filter(
    (f) =>
      f.status !== 'cancelled' &&
      (!f._isService || !f._serviceId || !serviceIdSet.has(f._serviceId)) &&
      isStayingOnDate(f, date),
  );
  const dayServs = servicos.filter((s) => isServiceActiveOnDate(s, date));

  return (
    <>
      <div className="boutique-cfg-header flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4">
        <h2 className="font-display text-xl font-bold text-[#3D2618] sm:text-2xl">
          Agenda de {date.toLocaleDateString('pt-BR')}
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[42px] min-w-[42px] rounded-xl text-[#7A6052] hover:bg-[#EFEBE9]"
        >
          <X className="mx-auto h-5 w-5" />
        </button>
      </div>

      <div className="flex-1 space-y-2.5 overflow-y-auto p-4 sm:p-6">
        {dayFichas.length === 0 && dayServs.length === 0 ? (
          <p className="py-6 text-center text-sm text-[#7A6052]">Nenhum agendamento neste dia.</p>
        ) : (
          <>
            {dayFichas.map((f) => (
              <button
                key={`f-${f.id}`}
                type="button"
                onClick={() => onOpenFicha(f.id)}
                className="flex w-full items-center justify-between rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] p-3.5 text-left hover:border-[#D36F44]"
              >
                <div>
                  <div className="font-semibold text-[#3D2618]">{getPetsDisplayName(f)}</div>
                  <div className="text-xs text-[#7A6052]">
                    {getServiceMeta(getFichaCategory(f)).label} · Tutor: {f.ownerNome || '—'}
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#D36F44]">Ver ficha</span>
              </button>
            ))}
            {dayServs.map((s) => (
              <button
                key={`s-${s.id}`}
                type="button"
                onClick={() => onOpenService(s)}
                className="flex w-full items-center justify-between rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] p-3.5 text-left hover:border-[#D36F44]"
              >
                <div>
                  <div className="font-semibold text-[#3D2618]">{s.petNome}</div>
                  <div className="text-xs text-[#7A6052]">{getServiceMeta(s.tipo).label}</div>
                </div>
                <span className="text-xs font-semibold text-[#D36F44]">Editar</span>
              </button>
            ))}
          </>
        )}
      </div>

      <div className="flex flex-wrap gap-2.5 border-t border-[#E6DFD5] bg-[#F8F3ED] px-4 py-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-4 sm:pb-4">
        <button
          type="button"
          onClick={() => onAddService(dateStr)}
          className="min-h-[44px] flex-1 rounded-xl bg-[#D36F44] px-4 text-sm font-semibold text-white hover:opacity-90"
        >
          + Novo Serviço neste dia
        </button>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[44px] flex-1 rounded-xl border border-[#3D2618] bg-white px-4 text-sm font-semibold text-[#3D2618]"
        >
          Fechar
        </button>
      </div>
    </>
  );
};
