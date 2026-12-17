-- Schema D1 (SQLite) para Lar Casal Pet
CREATE TABLE IF NOT EXISTS fichas (
  id INTEGER PRIMARY KEY,
  num TEXT NOT NULL DEFAULT '001',
  status TEXT NOT NULL DEFAULT 'active',
  source TEXT NOT NULL DEFAULT 'portal',
  categoria_servico TEXT NOT NULL DEFAULT 'hospedagem',
  tipo_servico TEXT NOT NULL DEFAULT 'particular',
  pet_nome TEXT NOT NULL DEFAULT '',
  owner_nome TEXT NOT NULL DEFAULT '',
  owner_tel TEXT NOT NULL DEFAULT '',
  data_entrada TEXT NOT NULL DEFAULT '',
  data_saida TEXT NOT NULL DEFAULT '',
  mes_ano TEXT NOT NULL DEFAULT '',
  num_dias INTEGER NOT NULL DEFAULT 1,
  valor_diaria REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL DEFAULT 0,
  pagamento_realizado INTEGER NOT NULL DEFAULT 0,
  valor_pago REAL NOT NULL DEFAULT 0,
  service_id INTEGER,
  is_service INTEGER NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_fichas_status ON fichas(status);
CREATE INDEX IF NOT EXISTS idx_fichas_entrada ON fichas(data_entrada);
CREATE INDEX IF NOT EXISTS idx_fichas_service_id ON fichas(service_id);

CREATE TABLE IF NOT EXISTS servicos (
  id INTEGER PRIMARY KEY,
  tipo TEXT NOT NULL DEFAULT 'creche',
  pet_nome TEXT NOT NULL DEFAULT '',
  data_inicio TEXT NOT NULL DEFAULT '',
  data_fim TEXT NOT NULL DEFAULT '',
  valor REAL NOT NULL DEFAULT 0,
  pagamento_realizado INTEGER NOT NULL DEFAULT 0,
  valor_pago REAL NOT NULL DEFAULT 0,
  data_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_servicos_inicio ON servicos(data_inicio);

CREATE TABLE IF NOT EXISTS clientes_obs (
  client_key TEXT PRIMARY KEY,
  note TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY,
  priority TEXT NOT NULL DEFAULT 'media',
  texto TEXT NOT NULL,
  feito INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS staff_emails (
  email TEXT PRIMARY KEY,
  added_by TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
