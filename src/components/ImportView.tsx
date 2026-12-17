import React, { useRef, useState } from 'react';
import { Check, FileUp, Search, X } from 'lucide-react';
import { calcNights, fmtDateBR, getAllPetNames, parseImportPayload } from '../utils/petHelpers';

interface ImportViewProps {
  onConfirmImport: (payload: Record<string, unknown>) => void;
  onToast: (msg: string) => void;
}

export const ImportView: React.FC<ImportViewProps> = ({ onConfirmImport, onToast }) => {
  const [rawCode, setRawCode] = useState('');
  const [dragging, setDragging] = useState(false);
  const [preview, setPreview] = useState<Record<string, unknown> | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleParse = (inputOverride?: string) => {
    const content = inputOverride ?? rawCode;
    try {
      const parsed = parseImportPayload(content);
      setPreview(parsed);
      onToast('Ficha lida com sucesso!');
    } catch (err) {
      setPreview(null);
      onToast(err instanceof Error ? err.message : 'Não consegui ler a ficha. Verifique o código.');
    }
  };

  const handleFile = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const txt = String(ev.target?.result || '');
      setRawCode(txt);
      handleParse(txt);
    };
    reader.readAsText(file);
  };

  const handleConfirm = () => {
    if (!preview) return;
    onConfirmImport(preview);
    setPreview(null);
    setRawCode('');
  };

  const nights = preview
    ? calcNights(String(preview.dataEntrada || ''), String(preview.dataSaida || ''))
    : 0;

  return (
    <div className="space-y-5">
      <section className="boutique-card overflow-hidden">
        <div className="boutique-cfg-header flex items-center gap-3.5 px-4 py-4 sm:px-6 sm:py-5">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#E6DFD5] bg-white text-[#D36F44]">
            <FileUp className="h-5 w-5" />
          </div>
          <div>
            <h1 className="font-display text-xl font-bold text-[#3D2618] sm:text-2xl">Importar Ficha do Cliente</h1>
            <p className="mt-0.5 text-xs text-[#7A6052]">
              Cole o código JSON ou a linha <code className="rounded bg-[#EFEBE9] px-1.5 py-0.5 font-mono">IMPORT::</code> gerada pelo formulário de pré-cadastro.
            </p>
          </div>
        </div>

        <div className="p-4 sm:p-6">
          <div
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handleFile(e.dataTransfer.files?.[0]);
            }}
            className={`mb-5 flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition-colors sm:p-8 ${
              dragging
                ? 'border-[#3D2618] bg-[#F4DFD5]'
                : 'border-[#D36F44] bg-[#F4DFD5]/45 hover:bg-[#F4DFD5]/75'
            }`}
          >
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-[#E6DFD5] bg-white text-[#D36F44]">
              <FileUp className="h-6 w-6" />
            </div>
            <p className="text-sm font-bold text-[#3D2618]">
              Clique para selecionar ou arraste o arquivo aqui
            </p>
            <p className="mt-1 text-xs text-[#7A6052]">Compatível com arquivos .txt, .json e .html de pré-cadastro</p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.json,.html"
              onChange={(e) => handleFile(e.target.files?.[0])}
              className="hidden"
            />
          </div>

          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[#7A6052]">
            Código de Importação
          </label>
          <textarea
            value={rawCode}
            onChange={(e) => setRawCode(e.target.value)}
            placeholder="Cole aqui o JSON ou a linha IMPORT:: ..."
            className="mb-4 min-h-[120px] w-full rounded-xl border border-[#E6DFD5] bg-[#F8F3ED] p-3.5 font-mono text-xs text-[#3D2618] outline-none focus:border-[#D36F44]"
          />

          {preview && (
            <div className="mb-5 rounded-2xl border border-[#D36F44] bg-[#F4DFD5]/45 p-5">
              <div className="mb-3 flex items-center justify-between gap-2 border-b border-[#D36F44]/30 pb-2.5">
                <p className="font-display text-lg font-bold text-[#3D2618]">
                  Ficha lida — confirme os dados antes de salvar
                </p>
              </div>
              <div className="grid gap-2 text-sm text-[#3D2618] sm:grid-cols-2">
                <div>
                  <span className="text-xs uppercase text-[#7A6052]">Pets:</span>{' '}
                  <strong>{getAllPetNames(preview as { petNome?: string })}</strong>
                </div>
                <div>
                  <span className="text-xs uppercase text-[#7A6052]">Tutor:</span>{' '}
                  <strong>{String(preview.ownerNome || '—')}</strong>
                  {preview.ownerTel ? ` (${String(preview.ownerTel)})` : ''}
                </div>
                <div>
                  <span className="text-xs uppercase text-[#7A6052]">Entrada:</span>{' '}
                  <strong>
                    {fmtDateBR(String(preview.dataEntrada || ''))}
                    {preview.horaEntrada ? ` às ${String(preview.horaEntrada)}` : ''}
                  </strong>
                </div>
                <div>
                  <span className="text-xs uppercase text-[#7A6052]">Saída:</span>{' '}
                  <strong>
                    {fmtDateBR(String(preview.dataSaida || ''))}
                    {preview.horaSaida ? ` às ${String(preview.horaSaida)}` : ''}
                  </strong>
                </div>
                <div>
                  <span className="text-xs uppercase text-[#7A6052]">Diárias estimadas:</span>{' '}
                  <strong className="tabular-nums">{nights > 0 ? `${nights} diária(s)` : '—'}</strong>
                </div>
                {Boolean(preview.racaoTipo) && (
                  <div>
                    <span className="text-xs uppercase text-[#7A6052]">Ração:</span>{' '}
                    <strong>{String(preview.racaoTipo)}</strong>
                  </div>
                )}
              </div>
              <div className="mt-4 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={handleConfirm}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#3D2618] px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
                >
                  <Check className="h-4 w-4" />
                  Salvar no Banco
                </button>
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#3D2618] bg-white px-4 py-2 text-sm font-semibold text-[#3D2618]"
                >
                  <X className="h-4 w-4" />
                  Cancelar
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => handleParse()}
            className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#3D2618] px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90"
          >
            <Search className="h-4 w-4" />
            Ler Ficha
          </button>
        </div>
      </section>
    </div>
  );
};
