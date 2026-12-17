import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, PawPrint, Plus, Send, Trash2 } from 'lucide-react';
import type { Ficha, PetData, ServiceCategory } from '../types';
import { getEffectiveWorkerUrl, submitClientFichaToCloudflare } from '../utils/cloudflareSync';
import { submitClientFichaToFirestore } from '../utils/firestoreSync';
import { calcNights, getTodayISO, normalizeDateISO } from '../utils/petHelpers';

interface PetDraft {
  petNome: string;
  petEspecie: string;
  petRaca: string;
  petSexo: string;
  petIdadeVal: string;
  petIdadeUnit: string;
  petPesoVal: string;
  petPesoUnit: string;
  petPorte: string;
  petCastrado: string;
  petPelagem: string;
  necessidades: string;
  ansioso: string;
  ansiosoObs: string;
  ficouLonge: string;
  ficouLongeObs: string;
  petObs: string;
  passeia: string;
  passeioQtdDia: string;
  passeioDuracao: string;
  horaPasseio: string;
  passeioColeira: string;
  racaoTipo: string;
  racaoQtdVal: string;
  racaoQtdUnit: string;
  racaoRef: string;
  hora1: string;
  hora2: string;
  hora3: string;
  hora4: string;
  alimentoProib: string;
  petisco: string;
  alimentoObs: string;
  hasAlergia: boolean;
  petAlergia: string;
  hasMed: boolean;
  petMed: string;
  vetNome: string;
  vetTel: string;
  petVacinas: string;
}

const emptyPetDraft = (): PetDraft => ({
  petNome: '',
  petEspecie: '',
  petRaca: '',
  petSexo: '',
  petIdadeVal: '',
  petIdadeUnit: 'Anos',
  petPesoVal: '',
  petPesoUnit: 'kg',
  petPorte: '',
  petCastrado: '',
  petPelagem: '',
  necessidades: '',
  ansioso: '',
  ansiosoObs: '',
  ficouLonge: '',
  ficouLongeObs: '',
  petObs: '',
  passeia: '',
  passeioQtdDia: '',
  passeioDuracao: '',
  horaPasseio: '',
  passeioColeira: '',
  racaoTipo: '',
  racaoQtdVal: '',
  racaoQtdUnit: 'g',
  racaoRef: '',
  hora1: '',
  hora2: '',
  hora3: '',
  hora4: '',
  alimentoProib: '',
  petisco: '',
  alimentoObs: '',
  hasAlergia: false,
  petAlergia: '',
  hasMed: false,
  petMed: '',
  vetNome: '',
  vetTel: '',
  petVacinas: '',
});

const DRAFT_STORAGE_KEY = 'larcasalpet_client_form_draft_v1';
const EJS_PUBLIC_KEY = 'z4lK4ChAHM8G9CuIp';
const EJS_SERVICE_ID = 'service_tbjlhje';
const EJS_TEMPLATE_ID = 'template_ficha_pet';

function formatPhoneMask(raw: string): string {
  const v = raw.replace(/\D/g, '').slice(0, 11);
  if (v.length <= 2) return v;
  if (v.length <= 6) return `(${v.slice(0, 2)}) ${v.slice(2)}`;
  if (v.length <= 10) return `(${v.slice(0, 2)}) ${v.slice(2, 6)}-${v.slice(6)}`;
  return `(${v.slice(0, 2)}) ${v.slice(2, 7)}-${v.slice(7)}`;
}

function encodeB64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export const ClientIntakeForm: React.FC = () => {
  const [step, setStep] = useState(0);
  const [servicoTipo, setServicoTipo] = useState<ServiceCategory | ''>('');
  const [pets, setPets] = useState<PetDraft[]>(() => [emptyPetDraft()]);

  const [ownerNome, setOwnerNome] = useState('');
  const [ownerTel, setOwnerTel] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerEnd, setOwnerEnd] = useState('');
  const [emergNome, setEmergNome] = useState('');
  const [emergRel, setEmergRel] = useState('');
  const [emergTel, setEmergTel] = useState('');
  const [obsHosp, setObsHosp] = useState('');

  // Creche
  const [crecData, setCrecData] = useState('');
  const [crecHoraEntrada, setCrecHoraEntrada] = useState('');
  const [crecHoraSaida, setCrecHoraSaida] = useState('');
  const [crecAlim, setCrecAlim] = useState('');
  const [crecOutros, setCrecOutros] = useState('');
  const [crecEnergia, setCrecEnergia] = useState('');

  // Hospedagem
  const [hospEntrada, setHospEntrada] = useState('');
  const [hospHoraEntrada, setHospHoraEntrada] = useState('');
  const [hospSaida, setHospSaida] = useState('');
  const [hospHoraSaida, setHospHoraSaida] = useState('');
  const [hospPeriodoEntrada, setHospPeriodoEntrada] = useState('');
  const [hospPeriodoSaida, setHospPeriodoSaida] = useState('');
  const [hospCama, setHospCama] = useState('');
  const [hospSozinho, setHospSozinho] = useState('');

  // Petsitter
  const [petInicio, setPetInicio] = useState('');
  const [petFim, setPetFim] = useState('');
  const [petEndereco, setPetEndereco] = useState('');
  const [petChave, setPetChave] = useState('');
  const [petTempoSozinho, setPetTempoSozinho] = useState('');
  const [petAreas, setPetAreas] = useState('');
  const [petItensLocal, setPetItensLocal] = useState('');
  const [petContatoProximo, setPetContatoProximo] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submittedCode, setSubmittedCode] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!saved) return;
      const parsed = JSON.parse(saved) as Record<string, unknown>;
      if (parsed && Array.isArray(parsed.pets) && parsed.pets.length > 0) {
        if (parsed.servicoTipo === 'creche' || parsed.servicoTipo === 'hospedagem' || parsed.servicoTipo === 'petsitter') {
          setServicoTipo(parsed.servicoTipo);
        }
        setPets(parsed.pets as PetDraft[]);
        if (typeof parsed.ownerNome === 'string') setOwnerNome(parsed.ownerNome);
        if (typeof parsed.ownerTel === 'string') setOwnerTel(parsed.ownerTel);
        if (typeof parsed.ownerEmail === 'string') setOwnerEmail(parsed.ownerEmail);
        if (typeof parsed.ownerEnd === 'string') setOwnerEnd(parsed.ownerEnd);
        if (typeof parsed.emergNome === 'string') setEmergNome(parsed.emergNome);
        if (typeof parsed.emergRel === 'string') setEmergRel(parsed.emergRel);
        if (typeof parsed.emergTel === 'string') setEmergTel(parsed.emergTel);
        if (typeof parsed.obsHosp === 'string') setObsHosp(parsed.obsHosp);
      }
    } catch {
      // ignore corrupted local draft
    }
  }, []);

  useEffect(() => {
    if (submittedCode) return;
    try {
      localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({
          servicoTipo,
          pets,
          ownerNome,
          ownerTel,
          ownerEmail,
          ownerEnd,
          emergNome,
          emergRel,
          emergTel,
          obsHosp,
        }),
      );
    } catch {
      // ignore
    }
  }, [servicoTipo, pets, ownerNome, ownerTel, ownerEmail, ownerEnd, emergNome, emergRel, emergTel, obsHosp, submittedCode]);

  const showToast = (msg: string) => {
    setErrorMsg(msg);
    window.setTimeout(() => setErrorMsg((cur) => (cur === msg ? null : cur)), 4200);
  };

  const updatePet = (idx: number, patch: Partial<PetDraft>) => {
    setPets((prev) => prev.map((p, i) => (i === idx ? { ...p, ...patch } : p)));
  };

  const progressPct = useMemo(() => {
    const checks = [
      Boolean(servicoTipo),
      Boolean(pets[0]?.petNome.trim()),
      Boolean(pets[0]?.petEspecie),
      Boolean(ownerNome.trim()),
      Boolean(ownerTel.trim()),
      Boolean(emergNome.trim()),
      Boolean(emergTel.trim()),
    ];
    return Math.round((checks.filter(Boolean).length / checks.length) * 100);
  }, [servicoTipo, pets, ownerNome, ownerTel, emergNome, emergTel]);

  const validateCurrentStep = (targetStep: number): boolean => {
    if (targetStep === 0 && !servicoTipo) {
      showToast('Selecione um serviço acima para continuar.');
      return false;
    }
    if (targetStep === 1) {
      for (let i = 0; i < pets.length; i++) {
        const p = pets[i];
        if (!p.petNome.trim() || !p.petEspecie || !p.petSexo || !p.petIdadeVal.trim() || !p.petPorte || !p.petCastrado) {
          showToast(`Preencha todos os campos obrigatórios do Pet ${i + 1}.`);
          return false;
        }
        if (!p.necessidades || !p.ansioso || !p.ficouLonge || !p.passeia) {
          showToast(`Responda o comportamento e passeio do Pet ${i + 1}.`);
          return false;
        }
      }
    }
    if (targetStep === 2) {
      for (let i = 0; i < pets.length; i++) {
        const p = pets[i];
        if (!p.racaoTipo.trim() || !p.racaoQtdVal.trim() || !p.racaoRef) {
          showToast(`Preencha os dados obrigatórios de alimentação do Pet ${i + 1}.`);
          return false;
        }
      }
    }
    if (targetStep === 3) {
      if (!ownerNome.trim() || ownerTel.replace(/\D/g, '').length < 8 || !emergNome.trim() || emergTel.replace(/\D/g, '').length < 8) {
        showToast('Preencha seu nome, WhatsApp e contato de emergência.');
        return false;
      }
      if (servicoTipo === 'hospedagem' && (!hospEntrada || !hospSaida)) {
        showToast('Informe as datas de entrada e saída da hospedagem.');
        return false;
      }
      if (servicoTipo === 'creche' && (!crecData || !crecHoraEntrada || !crecHoraSaida)) {
        showToast('Informe a data e os horários da creche.');
        return false;
      }
      if (servicoTipo === 'petsitter' && (!petInicio || !petFim || !petEndereco.trim())) {
        showToast('Informe o período e o endereço do serviço de Petsitter.');
        return false;
      }
    }
    return true;
  };

  const handleNext = () => {
    if (!validateCurrentStep(step)) return;
    setStep((s) => Math.min(3, s + 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePrev = () => {
    setStep((s) => Math.max(0, s - 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const selectPeriod = (kind: 'entrada' | 'saida', period: string) => {
    const tmap: Record<string, string> = { manha: '09:00', tarde: '14:00', noite: '19:00' };
    if (kind === 'entrada') {
      setHospPeriodoEntrada(period);
      if (!hospHoraEntrada) setHospHoraEntrada(tmap[period] || '');
    } else {
      setHospPeriodoSaida(period);
      if (!hospHoraSaida) setHospHoraSaida(tmap[period] || '');
    }
  };

  const handleSubmit = async () => {
    if (!validateCurrentStep(3) || !servicoTipo) return;
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const convertedPets: PetData[] = pets.map((p) => {
        const horasArr = [p.hora1, p.hora2, p.hora3, p.hora4].filter(Boolean);
        return {
          petNome: p.petNome.trim(),
          petEspecie: p.petEspecie,
          petRaca: p.petRaca.trim(),
          petSexo: p.petSexo,
          petIdade: p.petIdadeVal ? `${p.petIdadeVal} ${p.petIdadeUnit}` : '',
          petPeso: p.petPesoVal ? `${p.petPesoVal} ${p.petPesoUnit}` : '',
          petPorte: p.petPorte,
          petCastrado: p.petCastrado,
          petPelagem: p.petPelagem.trim(),
          necessidades: p.necessidades,
          ansioso: p.ansioso,
          ansiosoObs: p.ansiosoObs.trim(),
          ficouLonge: p.ficouLonge,
          ficouLongeObs: p.ficouLongeObs.trim(),
          petObs: p.petObs.trim(),
          passeia: p.passeia,
          passeioQtdDia: p.passeioQtdDia,
          passeioDuracao: p.passeioDuracao,
          horaPasseio: p.horaPasseio,
          passeioColeira: p.passeioColeira,
          racaoTipo: p.racaoTipo.trim(),
          racaoQtd: p.racaoQtdVal ? `${p.racaoQtdVal} ${p.racaoQtdUnit}` : '',
          racaoRef: p.racaoRef,
          hora1: p.hora1,
          hora2: p.hora2,
          hora3: p.hora3,
          horasAlim: p.racaoRef === 'À vontade' ? 'À vontade' : horasArr.join(' | '),
          petisco: p.petisco,
          alimentoProib: p.alimentoProib.trim(),
          alimentoObs: p.alimentoObs.trim(),
          petAlergia: p.hasAlergia ? p.petAlergia.trim() || 'Sim' : 'Sem alergias',
          petMed: p.hasMed ? p.petMed.trim() || 'Sim' : 'Sem medicamentos',
          vetNome: p.vetNome.trim(),
          vetTel: p.vetTel.trim(),
          petVacinas: p.petVacinas,
        };
      });

      const todayIso = getTodayISO();
      const rawEntrada =
        servicoTipo === 'hospedagem' ? hospEntrada : servicoTipo === 'creche' ? crecData : petInicio;
      const rawSaida =
        servicoTipo === 'hospedagem' ? hospSaida : servicoTipo === 'creche' ? crecData : petFim;
      const dataEntrada = normalizeDateISO(rawEntrada) || todayIso;
      const dataSaida = normalizeDateISO(rawSaida || dataEntrada) || dataEntrada;
      const horaEntrada =
        servicoTipo === 'hospedagem' ? hospHoraEntrada : servicoTipo === 'creche' ? crecHoraEntrada : '';
      const horaSaida =
        servicoTipo === 'hospedagem' ? hospHoraSaida : servicoTipo === 'creche' ? crecHoraSaida : '';

      const nights =
        servicoTipo === 'hospedagem'
          ? Math.max(1, calcNights(dataEntrada, dataSaida))
          : servicoTipo === 'petsitter'
            ? Math.max(1, calcNights(dataEntrada, dataSaida))
            : 1;

      const dt = dataEntrada ? new Date(`${dataEntrada}T12:00:00`) : new Date();
      const mesAno = `${String(dt.getMonth() + 1).padStart(2, '0')}/${dt.getFullYear()}`;
      const uniqueId = Date.now() * 1000 + Math.floor(Math.random() * 900);
      const code = `WEB-${String(uniqueId).slice(-4)}`;

      const extraDetails: string[] = [];
      if (servicoTipo === 'creche') {
        if (crecAlim) extraDetails.push(`Refeição na creche: ${crecAlim}`);
        if (crecOutros) extraDetails.push(`Com outros cães: ${crecOutros}`);
        if (crecEnergia) extraDetails.push(`Energia: ${crecEnergia}`);
      } else if (servicoTipo === 'hospedagem') {
        if (hospPeriodoEntrada) extraDetails.push(`Período entrada: ${hospPeriodoEntrada}`);
        if (hospPeriodoSaida) extraDetails.push(`Período saída: ${hospPeriodoSaida}`);
        if (hospSozinho) extraDetails.push(`Chora/late sozinho: ${hospSozinho}`);
      } else if (servicoTipo === 'petsitter') {
        if (petEndereco) extraDetails.push(`Endereço do serviço: ${petEndereco}`);
        if (petChave) extraDetails.push(`Chave: ${petChave}`);
        if (petTempoSozinho) extraDetails.push(`Tempo sozinho: ${petTempoSozinho}`);
        if (petAreas) extraDetails.push(`Áreas de acesso: ${petAreas}`);
        if (petItensLocal) extraDetails.push(`Local dos itens: ${petItensLocal}`);
        if (petContatoProximo) extraDetails.push(`Contato próximo: ${petContatoProximo}`);
      }
      if (obsHosp.trim()) extraDetails.push(obsHosp.trim());

      const fichaDoc: Ficha = {
        ...convertedPets[0],
        id: uniqueId,
        num: code,
        dataCriacao: new Date().toLocaleDateString('pt-BR'),
        mesAno,
        _importada: true,
        source: 'client_form',
        categoriaServico: servicoTipo,
        tipoServico: 'particular',
        comissaoPetlove: 0,
        ownerNome: ownerNome.trim(),
        ownerTel: ownerTel.trim(),
        ownerEmail: ownerEmail.trim(),
        ownerEnd: servicoTipo === 'petsitter' && petEndereco.trim() ? petEndereco.trim() : ownerEnd.trim(),
        emergNome: emergNome.trim(),
        emergRel: emergRel.trim(),
        emergTel: emergTel.trim(),
        dataEntrada,
        horaEntrada,
        dataSaida,
        horaSaida,
        petCama: hospCama,
        numDias: nights,
        valorDiaria: 0,
        extraDiaria: 0,
        total: 0,
        obsHosp: extraDetails.join(' | '),
        foto: '',
        itensTrouxe: [],
        agendarLembrete: false,
        pagamentoRealizado: false,
        pagamentoAdiantado: false,
        valorPago: 0,
        dataPagamento: '',
        formaPagamento: '',
        pagamentos: [],
        status: 'active',
        pets: convertedPets,
        petsAdicionaisData: convertedPets.slice(1).map((p) => ({
          nome: p.petNome,
          especie: p.petEspecie,
          raca: p.petRaca,
          sexo: p.petSexo,
          idade: p.petIdade,
          peso: p.petPeso,
          porte: p.petPorte,
          castrado: p.petCastrado,
        })),
      };

      const workerUrl = getEffectiveWorkerUrl();
      let sentOk = false;
      let lastErr: unknown;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          if (workerUrl) {
            await submitClientFichaToCloudflare(workerUrl, fichaDoc);
          } else {
            await submitClientFichaToFirestore(fichaDoc);
          }
          sentOk = true;
          break;
        } catch (err) {
          lastErr = err;
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 700));
          }
        }
      }
      if (!sentOk) {
        throw lastErr instanceof Error ? lastErr : new Error('Falha ao gravar no sistema.');
      }

      // Best-effort email notification via EmailJS REST API
      const summaryLines = [
        `LAR CASAL PET — FICHA (${servicoTipo.toUpperCase()}) [${code}]`,
        `Pets: ${convertedPets.map((p) => p.petNome).join(', ')}`,
        `Tutor: ${ownerNome} (${ownerTel})`,
        `Emergência: ${emergNome} (${emergTel})`,
        `Período: ${dataEntrada} até ${dataSaida}`,
        `Obs: ${extraDetails.join(' | ') || '—'}`,
      ].join('\n');

      void fetch('https://api.emailjs.com/api/v1.0/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service_id: EJS_SERVICE_ID,
          template_id: EJS_TEMPLATE_ID,
          user_id: EJS_PUBLIC_KEY,
          template_params: {
            para_email: 'guga12384@gmail.com',
            to_email: 'guga12384@gmail.com',
            assunto: `Lar Casal Pet — Ficha (${servicoTipo}) — ${convertedPets.map((p) => p.petNome).join(', ')}`,
            from_name: ownerNome,
            nome_tutor: ownerNome,
            tutor_tel: ownerTel,
            pet_nome: convertedPets.map((p) => p.petNome).join(', '),
            tipo_servico: servicoTipo,
            ficha_completa: `${summaryLines}\n\nIMPORT::${encodeB64(JSON.stringify(fichaDoc))}`,
          },
        }),
      }).catch(() => undefined);

      localStorage.removeItem(DRAFT_STORAGE_KEY);
      setSubmittedCode(code);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro ao enviar ficha.';
      showToast(`Não foi possível enviar agora (${msg}). Tente novamente.`);
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedCode) {
    return (
      <div className="min-h-screen bg-[#F7F4EF] px-4 py-12 text-[#3D2618]">
        <div className="mx-auto max-w-md rounded-2xl border border-[#E6DFD5] bg-white p-8 text-center shadow-sm">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#ECFDF5] text-[#1E7E48]">
            <CheckCircle2 className="h-9 w-9" />
          </div>
          <h1 className="font-display text-3xl font-bold text-[#3D2618]">Ficha enviada!</h1>
          <p className="mt-2 text-sm leading-relaxed text-[#7A6052]">
            As informações dos pets já foram enviadas direto para o sistema do <strong>Lar Casal Pet</strong> (código{' '}
            <span className="font-mono font-bold text-[#D36F44]">{submittedCode}</span>). Em breve entraremos em contato
            para confirmar todos os detalhes!
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-6 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#D36F44] px-5 py-3 text-sm font-semibold text-white hover:opacity-90"
          >
            <Plus className="h-4 w-4" />
            Preencher nova ficha
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F4EF] pb-16 text-[#3D2618]">
      <header className="sticky top-0 z-30 border-b border-[#E6DFD5] bg-white">
        <div className="mx-auto flex h-14 max-w-2xl items-center justify-between px-4">
          <div className="flex items-center gap-2 font-display text-xl font-bold text-[#3D2618]">
            <PawPrint className="h-5 w-5 text-[#D36F44]" />
            <span>Lar Casal Pet</span>
          </div>
          <span className="text-xs font-semibold text-[#7A6052]">Passo {step + 1} de 4</span>
        </div>
        <div className="h-1 bg-[#F7F4EF]">
          <div className="h-full bg-[#D36F44] transition-all duration-300" style={{ width: `${progressPct}%` }} />
        </div>
      </header>

      <div className="border-b border-[#E6DFD5] bg-white px-4 py-7 text-center">
        <h1 className="font-display text-3xl font-bold text-[#3D2618] sm:text-4xl">Ficha do Pet</h1>
        <p className="mt-1 text-xs font-semibold uppercase tracking-[0.2em] text-[#D36F44]">
          Hospedagem · Creche · Petsitter
        </p>
        <p className="mx-auto mt-2.5 max-w-md text-sm text-[#7A6052]">
          Preencha as informações abaixo para garantirmos todo o carinho e cuidado que seu pet merece.
        </p>
      </div>

      <div className="mx-auto mt-5 flex max-w-2xl justify-between px-4">
        {['Serviço', 'Pet & Rotina', 'Alimentação', 'Finalizar'].map((lbl, idx) => {
          const active = step === idx;
          const done = step > idx;
          return (
            <div key={lbl} className="flex flex-1 flex-col items-center text-center">
              <div
                className={`flex h-7 w-7 items-center justify-center rounded-full border-2 text-xs font-bold ${
                  active || done
                    ? 'border-[#D36F44] bg-[#D36F44] text-white'
                    : 'border-[#E6DFD5] bg-white text-[#7A6052]'
                }`}
              >
                {idx + 1}
              </div>
              <span
                className={`mt-1 text-[10px] font-bold uppercase tracking-wider ${
                  active || done ? 'text-[#D36F44]' : 'text-[#7A6052]'
                }`}
              >
                {lbl}
              </span>
            </div>
          );
        })}
      </div>

      <main className="mx-auto mt-5 max-w-2xl space-y-4 px-4">
        {step === 0 && (
          <section className="rounded-2xl border border-[#E6DFD5] bg-white p-6 shadow-xs">
            <h2 className="font-display text-2xl font-bold text-[#3D2618]">Qual serviço você precisa?</h2>
            <p className="mt-1 text-xs text-[#7A6052]">Selecione para personalizar o formulário</p>
            <div className="mt-4 grid gap-3">
              {[
                { id: 'creche' as const, title: 'Creche', desc: 'Cuidado durante o dia, com volta para casa no mesmo dia.' },
                { id: 'hospedagem' as const, title: 'Hospedagem', desc: 'O pet dorme e passa os dias conosco.' },
                { id: 'petsitter' as const, title: 'Petsitter', desc: 'Vamos até a sua casa cuidar do pet na rotina dele.' },
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setServicoTipo(s.id)}
                  className={`rounded-2xl border-2 p-5 text-left transition-all ${
                    servicoTipo === s.id
                      ? 'border-[#D36F44] bg-[#F5E4DC]/65 shadow-xs'
                      : 'border-[#E6DFD5] bg-[#F7F4EF]/50 hover:border-[#D36F44]/60'
                  }`}
                >
                  <div className="font-display text-2xl font-bold text-[#3D2618]">{s.title}</div>
                  <div className="mt-1 text-sm text-[#7A6052]">{s.desc}</div>
                </button>
              ))}
            </div>
          </section>
        )}

        {step === 1 && (
          <section className="space-y-4">
            {pets.map((p, idx) => (
              <div key={idx} className="rounded-2xl border border-[#E6DFD5] bg-white p-6 shadow-xs">
                <div className="mb-4 flex items-center justify-between border-b border-[#E6DFD5] pb-3">
                  <h2 className="font-display text-2xl font-bold text-[#3D2618]">
                    Pet {idx + 1} {p.petNome ? `— ${p.petNome}` : ''}
                  </h2>
                  {pets.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setPets((prev) => prev.filter((_, i) => i !== idx))}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#FEE2E2] px-3 py-1.5 text-xs font-bold text-[#DC2626]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remover
                    </button>
                  )}
                </div>

                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Nome do Pet *
                    </label>
                    <input
                      type="text"
                      value={p.petNome}
                      onChange={(e) => updatePet(idx, { petNome: e.target.value })}
                      placeholder="Como chama seu pet?"
                      className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Espécie *
                    </label>
                    <select
                      value={p.petEspecie}
                      onChange={(e) => updatePet(idx, { petEspecie: e.target.value })}
                      className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                    >
                      <option value="">Selecionar</option>
                      <option>Cachorro</option>
                      <option>Gato</option>
                      <option>Outro</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">Raça</label>
                    <input
                      type="text"
                      value={p.petRaca}
                      onChange={(e) => updatePet(idx, { petRaca: e.target.value })}
                      placeholder="Ex: Golden Retriever"
                      className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Sexo *
                    </label>
                    <select
                      value={p.petSexo}
                      onChange={(e) => updatePet(idx, { petSexo: e.target.value })}
                      className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                    >
                      <option value="">—</option>
                      <option>Macho</option>
                      <option>Fêmea</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Idade *
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        min="0"
                        value={p.petIdadeVal}
                        onChange={(e) => updatePet(idx, { petIdadeVal: e.target.value })}
                        placeholder="Ex: 3"
                        className="min-h-[46px] flex-1 rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                      />
                      <select
                        value={p.petIdadeUnit}
                        onChange={(e) => updatePet(idx, { petIdadeUnit: e.target.value })}
                        className="min-h-[46px] w-24 rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-2 text-sm outline-none focus:border-[#D36F44]"
                      >
                        <option>Anos</option>
                        <option>Meses</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Peso aprox.
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="number"
                        min="0"
                        step="0.1"
                        value={p.petPesoVal}
                        onChange={(e) => updatePet(idx, { petPesoVal: e.target.value })}
                        placeholder="Ex: 8"
                        className="min-h-[46px] flex-1 rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                      />
                      <select
                        value={p.petPesoUnit}
                        onChange={(e) => updatePet(idx, { petPesoUnit: e.target.value })}
                        className="min-h-[46px] w-20 rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-2 text-sm outline-none focus:border-[#D36F44]"
                      >
                        <option>kg</option>
                        <option>g</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Porte *
                    </label>
                    <select
                      value={p.petPorte}
                      onChange={(e) => updatePet(idx, { petPorte: e.target.value })}
                      className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                    >
                      <option value="">—</option>
                      <option>Pequeno</option>
                      <option>Médio</option>
                      <option>Grande</option>
                      <option>Gigante</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Castrado(a)? *
                    </label>
                    <select
                      value={p.petCastrado}
                      onChange={(e) => updatePet(idx, { petCastrado: e.target.value })}
                      className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                    >
                      <option value="">—</option>
                      <option>Sim</option>
                      <option>Não</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Pelagem
                    </label>
                    <input
                      type="text"
                      value={p.petPelagem}
                      onChange={(e) => updatePet(idx, { petPelagem: e.target.value })}
                      placeholder="Ex: curta, longa, média"
                      className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                    />
                  </div>
                </div>

                <div className="mt-5 space-y-4 border-t border-[#E6DFD5] pt-5">
                  <h3 className="font-display text-xl font-bold text-[#3D2618]">Comportamento & Passeio</h3>

                  <div>
                    <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Onde faz as necessidades? *
                    </label>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {['Tapete higiênico', 'Prefere sair na rua', 'Ambos', 'Caixa de areia'].map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => updatePet(idx, { necessidades: opt })}
                          className={`min-h-[44px] rounded-xl border px-3 text-left text-sm font-medium ${
                            p.necessidades === opt
                              ? 'border-[#D36F44] bg-[#F5E4DC] text-[#3D2618]'
                              : 'border-[#E6DFD5] bg-[#F7F4EF] text-[#3D2618]'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      É ansioso(a)? *
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {['Não', 'Um pouco', 'Sim, bastante'].map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => updatePet(idx, { ansioso: opt })}
                          className={`min-h-[44px] rounded-xl border px-2 text-center text-sm font-medium ${
                            p.ansioso === opt
                              ? 'border-[#D36F44] bg-[#F5E4DC] text-[#3D2618]'
                              : 'border-[#E6DFD5] bg-[#F7F4EF] text-[#3D2618]'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={p.ansiosoObs}
                      onChange={(e) => updatePet(idx, { ansiosoObs: e.target.value })}
                      placeholder="Como demonstra? (late, chora, destrói…)"
                      className="mt-2 min-h-[44px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Já ficou longe do tutor? *
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {['Nunca ficou', 'Sim, poucas vezes', 'Sim, com frequência'].map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => updatePet(idx, { ficouLonge: opt })}
                          className={`min-h-[44px] rounded-xl border px-2 text-center text-xs font-medium sm:text-sm ${
                            p.ficouLonge === opt
                              ? 'border-[#D36F44] bg-[#F5E4DC] text-[#3D2618]'
                              : 'border-[#E6DFD5] bg-[#F7F4EF] text-[#3D2618]'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                    <input
                      type="text"
                      value={p.ficouLongeObs}
                      onChange={(e) => updatePet(idx, { ficouLongeObs: e.target.value })}
                      placeholder="Como se comportou? Onde ficou?"
                      className="mt-2 min-h-[44px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Costuma passear? *
                    </label>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {['Sim, todos os dias', 'Sim, algumas vezes por semana', 'Raramente', 'Não passeia'].map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => updatePet(idx, { passeia: opt })}
                          className={`min-h-[44px] rounded-xl border px-3 text-left text-sm font-medium ${
                            p.passeia === opt
                              ? 'border-[#D36F44] bg-[#F5E4DC] text-[#3D2618]'
                              : 'border-[#E6DFD5] bg-[#F7F4EF] text-[#3D2618]'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>

                  {p.passeia && p.passeia !== 'Não passeia' && (
                    <div className="grid gap-3 rounded-xl border border-[#E6DFD5] bg-[#F7F4EF]/60 p-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                          Passeios por dia
                        </label>
                        <select
                          value={p.passeioQtdDia}
                          onChange={(e) => updatePet(idx, { passeioQtdDia: e.target.value })}
                          className="min-h-[44px] w-full rounded-xl border border-[#E6DFD5] bg-white px-3 text-sm"
                        >
                          <option value="">—</option>
                          <option>1x ao dia</option>
                          <option>2x ao dia</option>
                          <option>3x ou mais</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                          Duração média
                        </label>
                        <select
                          value={p.passeioDuracao}
                          onChange={(e) => updatePet(idx, { passeioDuracao: e.target.value })}
                          className="min-h-[44px] w-full rounded-xl border border-[#E6DFD5] bg-white px-3 text-sm"
                        >
                          <option value="">—</option>
                          <option>10 min</option>
                          <option>20 min</option>
                          <option>30 min</option>
                          <option>1 hora ou mais</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                          Horário preferido
                        </label>
                        <input
                          type="time"
                          value={p.horaPasseio}
                          onChange={(e) => updatePet(idx, { horaPasseio: e.target.value })}
                          className="min-h-[44px] w-full rounded-xl border border-[#E6DFD5] bg-white px-3 text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                          Coleira ou peitoral
                        </label>
                        <select
                          value={p.passeioColeira}
                          onChange={(e) => updatePet(idx, { passeioColeira: e.target.value })}
                          className="min-h-[44px] w-full rounded-xl border border-[#E6DFD5] bg-white px-3 text-sm"
                        >
                          <option value="">—</option>
                          <option>Coleira</option>
                          <option>Peitoral</option>
                          <option>Ambos</option>
                        </select>
                      </div>
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Outras observações de comportamento
                    </label>
                    <textarea
                      value={p.petObs}
                      onChange={(e) => updatePet(idx, { petObs: e.target.value })}
                      placeholder="Com outros animais, medos, hábitos de sono…"
                      className="min-h-[78px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] p-3 text-sm outline-none focus:border-[#D36F44]"
                    />
                  </div>
                </div>
              </div>
            ))}

            <button
              type="button"
              onClick={() => setPets((prev) => [...prev, emptyPetDraft()])}
              className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#D36F44] bg-[#F5E4DC]/70 text-sm font-bold text-[#D36F44] hover:bg-[#D36F44] hover:text-white"
            >
              <Plus className="h-4 w-4" />
              Adicionar Outro Pet
            </button>
          </section>
        )}

        {step === 2 && (
          <section className="space-y-4">
            {pets.map((p, idx) => {
              const showMeals = servicoTipo !== 'petsitter' && p.racaoRef && p.racaoRef !== 'À vontade';
              return (
                <div key={idx} className="rounded-2xl border border-[#E6DFD5] bg-white p-6 shadow-xs">
                  <h2 className="mb-4 border-b border-[#E6DFD5] pb-3 font-display text-2xl font-bold text-[#3D2618]">
                    Alimentação & Saúde: {p.petNome || `Pet ${idx + 1}`}
                  </h2>

                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                        Tipo de ração *
                      </label>
                      <input
                        type="text"
                        value={p.racaoTipo}
                        onChange={(e) => updatePet(idx, { racaoTipo: e.target.value })}
                        placeholder="Ex: Royal Canin, Premier…"
                        className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                        Qtd. por refeição *
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="number"
                          min="0"
                          value={p.racaoQtdVal}
                          onChange={(e) => updatePet(idx, { racaoQtdVal: e.target.value })}
                          placeholder="Ex: 100"
                          className="min-h-[46px] flex-1 rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                        />
                        <select
                          value={p.racaoQtdUnit}
                          onChange={(e) => updatePet(idx, { racaoQtdUnit: e.target.value })}
                          className="min-h-[46px] w-24 rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-2 text-sm outline-none focus:border-[#D36F44]"
                        >
                          <option>g</option>
                          <option>xícara</option>
                          <option>sachê</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                        Refeições por dia *
                      </label>
                      <select
                        value={p.racaoRef}
                        onChange={(e) => updatePet(idx, { racaoRef: e.target.value })}
                        className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                      >
                        <option value="">—</option>
                        <option>1x</option>
                        <option>2x</option>
                        <option>3x</option>
                        <option>4x ou mais</option>
                        <option>À vontade</option>
                      </select>
                    </div>

                    {showMeals && (
                      <>
                        <div>
                          <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                            Horário 1ª refeição
                          </label>
                          <input
                            type="time"
                            value={p.hora1}
                            onChange={(e) => updatePet(idx, { hora1: e.target.value })}
                            className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3 text-sm"
                          />
                        </div>
                        {(p.racaoRef === '2x' || p.racaoRef === '3x' || p.racaoRef === '4x ou mais') && (
                          <div>
                            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                              Horário 2ª refeição
                            </label>
                            <input
                              type="time"
                              value={p.hora2}
                              onChange={(e) => updatePet(idx, { hora2: e.target.value })}
                              className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3 text-sm"
                            />
                          </div>
                        )}
                        {(p.racaoRef === '3x' || p.racaoRef === '4x ou mais') && (
                          <div>
                            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                              Horário 3ª refeição
                            </label>
                            <input
                              type="time"
                              value={p.hora3}
                              onChange={(e) => updatePet(idx, { hora3: e.target.value })}
                              className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3 text-sm"
                            />
                          </div>
                        )}
                        {p.racaoRef === '4x ou mais' && (
                          <div>
                            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                              Horário 4ª refeição
                            </label>
                            <input
                              type="time"
                              value={p.hora4}
                              onChange={(e) => updatePet(idx, { hora4: e.target.value })}
                              className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3 text-sm"
                            />
                          </div>
                        )}
                      </>
                    )}

                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                        Alimentos proibidos
                      </label>
                      <input
                        type="text"
                        value={p.alimentoProib}
                        onChange={(e) => updatePet(idx, { alimentoProib: e.target.value })}
                        placeholder="Ex: frango, lactose…"
                        className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                      />
                    </div>
                  </div>

                  <div className="mt-4">
                    <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Aceita petisco?
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {['Sim', 'Com moderação', 'Não'].map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => updatePet(idx, { petisco: opt })}
                          className={`min-h-[44px] rounded-xl border px-2 text-center text-sm font-medium ${
                            p.petisco === opt
                              ? 'border-[#D36F44] bg-[#F5E4DC] text-[#3D2618]'
                              : 'border-[#E6DFD5] bg-[#F7F4EF] text-[#3D2618]'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="mt-4">
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Adicionais / suplementos / observações
                    </label>
                    <textarea
                      value={p.alimentoObs}
                      onChange={(e) => updatePet(idx, { alimentoObs: e.target.value })}
                      placeholder="Suplementos, ração úmida, como costuma comer…"
                      className="min-h-[74px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] p-3 text-sm outline-none focus:border-[#D36F44]"
                    />
                  </div>

                  <div className="mt-5 space-y-4 border-t border-[#E6DFD5] pt-5">
                    <h3 className="font-display text-xl font-bold text-[#3D2618]">Saúde & Veterinário</h3>

                    <label className="flex cursor-pointer items-center gap-2.5 text-sm font-semibold text-[#3D2618]">
                      <input
                        type="checkbox"
                        checked={p.hasAlergia}
                        onChange={(e) => updatePet(idx, { hasAlergia: e.target.checked })}
                        className="h-4 w-4 accent-[#D36F44]"
                      />
                      Possui alergias?
                    </label>
                    {p.hasAlergia && (
                      <textarea
                        value={p.petAlergia}
                        onChange={(e) => updatePet(idx, { petAlergia: e.target.value })}
                        placeholder="Descreva alimentos, medicamentos ou substâncias…"
                        className="min-h-[70px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] p-3 text-sm outline-none focus:border-[#D36F44]"
                      />
                    )}

                    <label className="flex cursor-pointer items-center gap-2.5 text-sm font-semibold text-[#3D2618]">
                      <input
                        type="checkbox"
                        checked={p.hasMed}
                        onChange={(e) => updatePet(idx, { hasMed: e.target.checked })}
                        className="h-4 w-4 accent-[#D36F44]"
                      />
                      Em uso de medicamentos?
                    </label>
                    {p.hasMed && (
                      <textarea
                        value={p.petMed}
                        onChange={(e) => updatePet(idx, { petMed: e.target.value })}
                        placeholder="Nome, dose e horário de administração…"
                        className="min-h-[70px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] p-3 text-sm outline-none focus:border-[#D36F44]"
                      />
                    )}

                    <div className="grid gap-3.5 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                          Nome do Vet.
                        </label>
                        <input
                          type="text"
                          value={p.vetNome}
                          onChange={(e) => updatePet(idx, { vetNome: e.target.value })}
                          placeholder="Nome"
                          className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                          Tel. Vet.
                        </label>
                        <input
                          type="tel"
                          value={p.vetTel}
                          onChange={(e) => updatePet(idx, { vetTel: formatPhoneMask(e.target.value) })}
                          placeholder="(xx) 9xxxx-xxxx"
                          className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                          Vacinas em dia?
                        </label>
                        <select
                          value={p.petVacinas}
                          onChange={(e) => updatePet(idx, { petVacinas: e.target.value })}
                          className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                        >
                          <option value="">—</option>
                          <option>Sim, todas</option>
                          <option>Parcialmente</option>
                          <option>Não</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {step === 3 && (
          <section className="space-y-4">
            <div className="rounded-2xl border border-[#E6DFD5] bg-white p-6 shadow-xs">
              <h2 className="mb-4 border-b border-[#E6DFD5] pb-3 font-display text-2xl font-bold text-[#3D2618]">
                Seus Dados & Emergência
              </h2>
              <div className="grid gap-3.5 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                    Seu Nome Completo *
                  </label>
                  <input
                    type="text"
                    value={ownerNome}
                    onChange={(e) => setOwnerNome(e.target.value)}
                    placeholder="Seu nome"
                    className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                    WhatsApp *
                  </label>
                  <input
                    type="tel"
                    value={ownerTel}
                    onChange={(e) => setOwnerTel(formatPhoneMask(e.target.value))}
                    placeholder="(xx) 9xxxx-xxxx"
                    className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                    E-mail
                  </label>
                  <input
                    type="email"
                    value={ownerEmail}
                    onChange={(e) => setOwnerEmail(e.target.value)}
                    placeholder="seu@email.com"
                    className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                    Endereço do Tutor
                  </label>
                  <input
                    type="text"
                    value={ownerEnd}
                    onChange={(e) => setOwnerEnd(e.target.value)}
                    placeholder="Rua, nº, bairro, cidade"
                    className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                  />
                </div>
                <div className="sm:col-span-2 mt-2 border-t border-[#E6DFD5] pt-4">
                  <h3 className="font-display text-lg font-bold text-[#3D2618]">Contato de Emergência</h3>
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                    Nome *
                  </label>
                  <input
                    type="text"
                    value={emergNome}
                    onChange={(e) => setEmergNome(e.target.value)}
                    placeholder="Nome de quem contatar"
                    className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                    Relação
                  </label>
                  <input
                    type="text"
                    value={emergRel}
                    onChange={(e) => setEmergRel(e.target.value)}
                    placeholder="Ex: cônjuge, familiar"
                    className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                    Telefone *
                  </label>
                  <input
                    type="tel"
                    value={emergTel}
                    onChange={(e) => setEmergTel(formatPhoneMask(e.target.value))}
                    placeholder="(xx) 9xxxx-xxxx"
                    className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm outline-none focus:border-[#D36F44]"
                  />
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-[#E6DFD5] bg-white p-6 shadow-xs">
              <h2 className="mb-4 border-b border-[#E6DFD5] pb-3 font-display text-2xl font-bold text-[#3D2618]">
                {servicoTipo === 'creche'
                  ? 'Dia da Creche'
                  : servicoTipo === 'hospedagem'
                    ? 'Período da Hospedagem'
                    : 'Período e Endereço (Petsitter)'}
              </h2>

              {servicoTipo === 'creche' && (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                        Dia da Creche *
                      </label>
                      <input
                        type="date"
                        value={crecData}
                        onChange={(e) => setCrecData(e.target.value)}
                        className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                        Horário Entrada *
                      </label>
                      <input
                        type="time"
                        value={crecHoraEntrada}
                        onChange={(e) => setCrecHoraEntrada(e.target.value)}
                        className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                        Horário Saída *
                      </label>
                      <input
                        type="time"
                        value={crecHoraSaida}
                        onChange={(e) => setCrecHoraSaida(e.target.value)}
                        className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      O pet almoça/janta na creche?
                    </label>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {['Sim, sirvam a refeição', 'Não, virá alimentado'].map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setCrecAlim(opt)}
                          className={`min-h-[44px] rounded-xl border px-3 text-left text-sm ${
                            crecAlim === opt ? 'border-[#D36F44] bg-[#F5E4DC]' : 'border-[#E6DFD5] bg-[#F7F4EF]'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Como se dá com outros cães?
                    </label>
                    <select
                      value={crecOutros}
                      onChange={(e) => setCrecOutros(e.target.value)}
                      className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm"
                    >
                      <option value="">—</option>
                      <option>Muito bem, brinca com todos</option>
                      <option>Ignora ou é tímido</option>
                      <option>Pode ser reativo/bravo</option>
                      <option>Nunca teve contato</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Nível de energia
                    </label>
                    <select
                      value={crecEnergia}
                      onChange={(e) => setCrecEnergia(e.target.value)}
                      className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm"
                    >
                      <option value="">—</option>
                      <option>Muito agitado, precisa gastar energia</option>
                      <option>Brincalhão mas calmo</option>
                      <option>Muito calmo, dorme bastante</option>
                    </select>
                  </div>
                </div>
              )}

              {servicoTipo === 'hospedagem' && (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                        Data de entrada *
                      </label>
                      <input
                        type="date"
                        value={hospEntrada}
                        onChange={(e) => setHospEntrada(e.target.value)}
                        className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                        Horário chegada
                      </label>
                      <input
                        type="time"
                        value={hospHoraEntrada}
                        onChange={(e) => setHospHoraEntrada(e.target.value)}
                        className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'manha', label: 'Manhã (até 12h)' },
                      { id: 'tarde', label: 'Tarde (12h-18h)' },
                      { id: 'noite', label: 'Noite (após 18h)' },
                    ].map((per) => (
                      <button
                        key={per.id}
                        type="button"
                        onClick={() => selectPeriod('entrada', per.id)}
                        className={`min-h-[42px] rounded-xl border px-2 text-xs font-semibold ${
                          hospPeriodoEntrada === per.id
                            ? 'border-[#D36F44] bg-[#F5E4DC] text-[#3D2618]'
                            : 'border-[#E6DFD5] bg-[#F7F4EF] text-[#7A6052]'
                        }`}
                      >
                        {per.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                        Data de saída *
                      </label>
                      <input
                        type="date"
                        value={hospSaida}
                        onChange={(e) => setHospSaida(e.target.value)}
                        className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                        Horário saída
                      </label>
                      <input
                        type="time"
                        value={hospHoraSaida}
                        onChange={(e) => setHospHoraSaida(e.target.value)}
                        className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'manha', label: 'Manhã (até 12h)' },
                      { id: 'tarde', label: 'Tarde (12h-18h)' },
                      { id: 'noite', label: 'Noite (após 18h)' },
                    ].map((per) => (
                      <button
                        key={per.id}
                        type="button"
                        onClick={() => selectPeriod('saida', per.id)}
                        className={`min-h-[42px] rounded-xl border px-2 text-xs font-semibold ${
                          hospPeriodoSaida === per.id
                            ? 'border-[#D36F44] bg-[#F5E4DC] text-[#3D2618]'
                            : 'border-[#E6DFD5] bg-[#F7F4EF] text-[#7A6052]'
                        }`}
                      >
                        {per.label}
                      </button>
                    ))}
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      O pet fica na cama?
                    </label>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {['Sim, pode subir', 'Não, no chão', 'Só com cobertura', 'Tem caminha própria'].map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setHospCama(opt)}
                          className={`min-h-[44px] rounded-xl border px-3 text-left text-sm ${
                            hospCama === opt ? 'border-[#D36F44] bg-[#F5E4DC]' : 'border-[#E6DFD5] bg-[#F7F4EF]'
                          }`}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Chora ou late se ficar sozinho?
                    </label>
                    <select
                      value={hospSozinho}
                      onChange={(e) => setHospSozinho(e.target.value)}
                      className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm"
                    >
                      <option value="">—</option>
                      <option>Não, fica tranquilo</option>
                      <option>Chora um pouco no início</option>
                      <option>Sim, fica muito agitado</option>
                    </select>
                  </div>
                </div>
              )}

              {servicoTipo === 'petsitter' && (
                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Data de Início *
                    </label>
                    <input
                      type="date"
                      value={petInicio}
                      onChange={(e) => setPetInicio(e.target.value)}
                      className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Data de Término *
                    </label>
                    <input
                      type="date"
                      value={petFim}
                      onChange={(e) => setPetFim(e.target.value)}
                      className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Endereço onde o pet vai ficar *
                    </label>
                    <input
                      type="text"
                      value={petEndereco}
                      onChange={(e) => setPetEndereco(e.target.value)}
                      placeholder="Rua, número, bairro"
                      className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Onde fica a chave?
                    </label>
                    <select
                      value={petChave}
                      onChange={(e) => setPetChave(e.target.value)}
                      className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm"
                    >
                      <option value="">—</option>
                      <option>Na portaria</option>
                      <option>Com vizinho/familiar</option>
                      <option>Caixa de correio</option>
                      <option>O tutor entrega no dia</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Tempo sozinho
                    </label>
                    <select
                      value={petTempoSozinho}
                      onChange={(e) => setPetTempoSozinho(e.target.value)}
                      className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm"
                    >
                      <option value="">—</option>
                      <option>Até 2 horas</option>
                      <option>De 2 a 4 horas</option>
                      <option>De 4 a 8 horas</option>
                      <option>Mais de 8 horas</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Áreas da casa com acesso
                    </label>
                    <select
                      value={petAreas}
                      onChange={(e) => setPetAreas(e.target.value)}
                      className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm"
                    >
                      <option value="">—</option>
                      <option>Apenas área interna</option>
                      <option>Área interna e quintal</option>
                      <option>Apenas área externa/quintal</option>
                      <option>A casa toda, livre</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Onde ficam os itens do pet?
                    </label>
                    <input
                      type="text"
                      value={petItensLocal}
                      onChange={(e) => setPetItensLocal(e.target.value)}
                      placeholder="Ex: Ração no armário da cozinha, tapete no banheiro…"
                      className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                      Contato próximo (vizinho/portaria)
                    </label>
                    <input
                      type="text"
                      value={petContatoProximo}
                      onChange={(e) => setPetContatoProximo(e.target.value)}
                      placeholder="Nome e telefone"
                      className="min-h-[46px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] px-3.5 text-sm"
                    />
                  </div>
                </div>
              )}

              <div className="mt-4">
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-[#7A6052]">
                  Observações finais / pedidos especiais
                </label>
                <textarea
                  value={obsHosp}
                  onChange={(e) => setObsHosp(e.target.value)}
                  placeholder="Alguma instrução ou pedido especial?"
                  className="min-h-[80px] w-full rounded-xl border border-[#E6DFD5] bg-[#F7F4EF] p-3 text-sm outline-none focus:border-[#D36F44]"
                />
              </div>
            </div>
          </section>
        )}

        <div className="flex gap-3 pt-2">
          {step > 0 && (
            <button
              type="button"
              onClick={handlePrev}
              disabled={submitting}
              className="inline-flex min-h-[50px] items-center justify-center gap-1.5 rounded-xl border border-[#E6DFD5] bg-white px-5 text-sm font-semibold text-[#3D2618]"
            >
              <ArrowLeft className="h-4 w-4" />
              Voltar
            </button>
          )}
          {step < 3 ? (
            <button
              type="button"
              onClick={handleNext}
              className="inline-flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#D36F44] px-5 text-sm font-semibold text-white hover:opacity-90"
            >
              Próximo
              <ArrowRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmit()}
              className="inline-flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#D36F44] px-5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
              {submitting ? 'Enviando para o Lar Casal Pet…' : 'Enviar Ficha'}
            </button>
          )}
        </div>
      </main>

      {errorMsg && (
        <div className="fixed bottom-5 left-1/2 z-50 max-w-[92vw] -translate-x-1/2 rounded-full bg-[#C0392B] px-5 py-2.5 text-center text-xs font-semibold text-white shadow-lg">
          {errorMsg}
        </div>
      )}
    </div>
  );
};
