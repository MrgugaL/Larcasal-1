import React, { useMemo, useState } from 'react';
import { ChevronRight, Search, Users } from 'lucide-react';
import type { AppConfig, Ficha } from '../types';
import { calcFicha, clientGroupingKey, fmt, getPetsDisplayName, getPetsList } from '../utils/petHelpers';

interface ClientsViewProps {
  fichas: Ficha[];
  config: AppConfig;
  onOpenClient: (clientKey: string) => void;
}

export const ClientsView: React.FC<ClientsViewProps> = ({ fichas, config, onOpenClient }) => {
  const [search, setSearch] = useState('');

  const clients = useMemo(() => {
    const map: Record<
      string,
      {
        key: string;
        nome: string;
        tel: string;
        pets: Set<string>;
        total: number;
        count: number;
        latestPetName: string;
        latestPhoto: string;
      }
    > = {};

    for (const f of fichas) {
      const key = clientGroupingKey(f);
      if (!map[key]) {
        map[key] = {
          key,
          nome: f.ownerNome || 'Sem Nome',
          tel: f.ownerTel || '',
          pets: new Set(),
          total: 0,
          count: 0,
          latestPetName: '',
          latestPhoto: f.foto || '',
        };
      }
      for (const p of getPetsList(f)) {
        if (p.petNome) map[key].pets.add(p.petNome);
      }
      if (f.status !== 'cancelled') {
        map[key].total += calcFicha(f).liquido;
      }
      map[key].count += 1;
      const disp = getPetsDisplayName(f);
      if (disp && disp !== '—') map[key].latestPetName = disp;
      if (f.foto) map[key].latestPhoto = f.foto;
    }

    const q = search.trim().toLowerCase();
    return Object.values(map)
      .filter((c) => {
        if (!q) return true;
        return (
          c.nome.toLowerCase().includes(q) ||
          c.tel.toLowerCase().includes(q) ||
          c.latestPetName.toLowerCase().includes(q) ||
          Array.from(c.pets).some((p) => p.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => (a.latestPetName || a.nome).localeCompare(b.latestPetName || b.nome));
  }, [fichas, search]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E6DFD5] bg-[#F4DFD5] text-[#D36F44]">
            <Users className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold text-[#3D2618] sm:text-3xl">Meus Clientes</h1>
            <p className="text-xs text-[#7A6052]">
              {clients.length} {clients.length === 1 ? 'cliente cadastrado' : 'clientes cadastrados'}
            </p>
          </div>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7A6052]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar pet, tutor ou telefone..."
            className="min-h-[44px] w-full rounded-xl border border-[#E6DFD5] bg-white pl-9 pr-3.5 text-sm text-[#3D2618] outline-none focus:border-[#D36F44]"
          />
        </div>
      </div>

      {clients.length === 0 ? (
        <div className="boutique-card py-14 text-center text-[#7A6052]">
          <Users className="mx-auto mb-3 h-8 w-8 opacity-60" />
          <p className="text-sm">Nenhum cliente encontrado.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {clients.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => onOpenClient(c.key)}
              className="boutique-card group flex w-full items-center gap-3 p-3.5 text-left transition-all hover:border-[#D36F44] hover:shadow-md sm:gap-4 sm:p-4"
            >
              <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-2 border-[#E6DFD5] bg-[#F4DFD5] font-display text-xl font-bold text-[#3D2618] sm:h-15 sm:w-15">
                {c.latestPhoto ? (
                  <img
                    src={c.latestPhoto}
                    alt={c.latestPetName}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  (c.latestPetName || c.nome).slice(0, 2).toUpperCase()
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-display text-xl font-bold leading-tight text-[#3D2618] sm:text-2xl">
                  {c.latestPetName || c.nome}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-[#7A6052]">
                  <span>
                    Tutor: <strong className="text-[#3D2618]">{c.nome}</strong>
                  </span>
                  {c.tel && <span>· {c.tel}</span>}
                  <span>· Pets: {Array.from(c.pets).join(', ') || '—'}</span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-[#3D2618] tabular-nums">
                  <span>
                    {c.count} {c.count === 1 ? 'estadia' : 'estadias'}
                  </span>
                  <span>
                    Total líquido: <span className="text-[#D36F44]">{fmt(c.total)}</span>
                  </span>
                </div>
              </div>
              <span className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl bg-[#3D2618] px-3.5 py-2 text-xs font-semibold text-white transition-colors group-hover:bg-[#D36F44]">
                <span className="hidden sm:inline">Ver Dossiê</span>
                <ChevronRight className="h-4 w-4" />
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
