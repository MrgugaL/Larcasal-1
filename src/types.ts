export type TabId = 'home' | 'dashboard' | 'cal' | 'db' | 'clients' | 'import' | 'config';

export type FichaStatus = 'active' | 'hospedado' | 'completed' | 'cancelled';
export type ServiceCategory = 'hospedagem' | 'creche' | 'petsitter';
export type ContractType = 'particular' | 'petlove';
export type TaskPriority = 'alta' | 'media' | 'baixa';

export interface PetData {
  petNome: string;
  petEspecie?: string;
  petRaca?: string;
  petSexo?: string;
  petIdade?: string;
  petPeso?: string;
  petPorte?: string;
  petCastrado?: string;
  petPelagem?: string;
  necessidades?: string;
  ansioso?: string;
  ansiosoObs?: string;
  ficouLonge?: string;
  ficouLongeObs?: string;
  petObs?: string;
  passeia?: string;
  passeioQtdDia?: string;
  passeioDuracao?: string;
  horaPasseio?: string;
  passeioColeira?: string;
  racaoTipo?: string;
  racaoQtd?: string;
  racaoRef?: string;
  hora1?: string;
  hora2?: string;
  hora3?: string;
  horasAlim?: string;
  petisco?: string;
  alimentoProib?: string;
  alimentoObs?: string;
  petAlergia?: string;
  petMed?: string;
  vetNome?: string;
  vetTel?: string;
  petVacinas?: string;
  petParasita?: string;
}

export interface AdditionalPet {
  nome: string;
  especie?: string;
  raca?: string;
  sexo?: string;
  idade?: string;
  peso?: string;
  porte?: string;
  castrado?: string;
}

export interface PagamentoItem {
  id: string;
  valor: number;
  forma: string;
  data: string;
  pagador?: string;
  obs?: string;
}

export interface Ficha extends PetData {
  id: number;
  num: string;
  dataCriacao?: string;
  mesAno: string;
  _importada?: boolean;
  source?: 'portal' | 'client_form';
  _isService?: boolean;
  _serviceId?: number;
  categoriaServico?: ServiceCategory;
  servicoTipo?: string;
  periodoEntrada?: string;
  periodoSaida?: string;
  dataInicio?: string;
  dataFim?: string;
  endereco?: string;
  hosp_cama?: string;
  hosp_sozinho?: string;
  pet_areas?: string;
  pet_chave?: string;
  pet_contatoProximo?: string;
  pet_itensLocal?: string;
  pet_tempoSozinho?: string;
  tipoServico: ContractType | string;
  comissaoPetlove?: number;
  ownerNome?: string;
  ownerTel?: string;
  ownerEmail?: string;
  ownerEnd?: string;
  emergNome?: string;
  emergRel?: string;
  emergTel?: string;
  emergTel2?: string;
  dataEntrada?: string;
  horaEntrada?: string;
  dataSaida?: string;
  horaSaida?: string;
  petCama?: string;
  numDias: number;
  valorDiaria: number;
  extraDiaria?: number;
  total: number;
  obsHosp?: string;
  foto?: string;
  itensTrouxe?: string[];
  agendarLembrete?: boolean;
  pagamentoRealizado?: boolean;
  pagamentoAdiantado?: boolean;
  valorPago?: number;
  dataPagamento?: string;
  formaPagamento?: string;
  pagamentos?: PagamentoItem[];
  status: FichaStatus;
  autoCheckin?: boolean;
  dataCancelamento?: string;
  dataCheckout?: string;
  pets?: PetData[];
  petsAdicionaisData?: AdditionalPet[];
  _syncUpdatedAt?: number;
}

export interface Servico {
  id: number;
  tipo: ServiceCategory;
  petNome: string;
  dataInicio: string;
  dataFim?: string;
  horaInicio?: string;
  horaFim?: string;
  endereco?: string;
  valor: number;
  contato?: string;
  obs?: string;
  foto?: string;
  agendarLembrete?: boolean;
  pagamentoRealizado?: boolean;
  pagamentoAdiantado?: boolean;
  valorPago?: number;
  dataPagamento?: string;
  formaPagamento?: string;
  pagamentos?: PagamentoItem[];
  _syncUpdatedAt?: number;
}

export interface TaskItem {
  id: number;
  texto: string;
  feito: boolean;
}

export interface TasksState {
  alta: TaskItem[];
  media: TaskItem[];
  baixa: TaskItem[];
}

export interface AppConfig {
  cloudId: string;
  cloudKey: string;
  cloudKeyType: 'master' | 'access';
  workerApiUrl?: string;
  defaultDiaria: number;
  defaultPetloveTaxa: number;
  defaultTipoServico: ContractType;
  lockEnabled: boolean;
  passcodeHash: string;
}

export interface SyncStatus {
  state: 'idle' | 'syncing' | 'ok' | 'error';
  message: string;
  lastSyncedAt?: string;
  bytes?: number;
  dirty?: boolean;
  thumbsCount?: number;
}
