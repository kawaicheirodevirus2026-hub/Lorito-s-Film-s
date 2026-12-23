import { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Image as ImageIcon,
  Images,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { FIELD_LIMITS, isValidImageUrl } from '../types/media';

export interface GalleryImageOption {
  url: string;
  label: string;
}

interface CoverImageFieldProps {
  label: string;
  value: string;
  onChange: (nextUrl: string) => void;
  aspect: 'poster' | 'landscape';
  folderKey: string;
  galleryImages: GalleryImageOption[];
  placeholder?: string;
  copyLabel?: string;
  onCopy?: () => void;
  hint?: string;
}

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_SOURCE_BYTES = 12 * 1024 * 1024;

function compressImageToDataUrl(file: File, aspect: 'poster' | 'landscape'): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo selecionado.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Arquivo de imagem inválido ou corrompido.'));
      img.onload = () => {
        const maxW = aspect === 'poster' ? 420 : 960;
        const maxH = aspect === 'poster' ? 630 : 540;
        const targetMaxChars = aspect === 'poster' ? 115000 : 140000;

        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;
        const scale = Math.min(1, maxW / width, maxH / height);
        width = Math.max(1, Math.round(width * scale));
        height = Math.max(1, Math.round(height * scale));

        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Não foi possível processar a imagem neste navegador.'));
          return;
        }

        const attempt = (w: number, h: number, quality: number): string => {
          canvas.width = w;
          canvas.height = h;
          ctx.fillStyle = '#09090b';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          return canvas.toDataURL('image/jpeg', quality);
        };

        const qualities = [0.82, 0.72, 0.62, 0.5];
        for (const q of qualities) {
          const out = attempt(width, height, q);
          if (out.length <= targetMaxChars) {
            resolve(out);
            return;
          }
        }

        // Last resort: shrink slightly further for ultra-detailed photos
        const shrunkW = Math.max(1, Math.round(width * 0.72));
        const shrunkH = Math.max(1, Math.round(height * 0.72));
        const finalOut = attempt(shrunkW, shrunkH, 0.58);
        if (finalOut.length <= FIELD_LIMITS.imageUrl) {
          resolve(finalOut);
          return;
        }
        reject(new Error('Imagem muito pesada mesmo após compressão. Tente outra foto menor.'));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function CoverImageField({
  label,
  value,
  onChange,
  aspect,
  galleryImages,
  placeholder = 'https://... ou /assets/media/...',
  copyLabel,
  onCopy,
  hint,
}: CoverImageFieldProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [orientation, setOrientation] = useState<'poster' | 'landscape'>(aspect);
  const [processing, setProcessing] = useState(false);
  const [imgError, setImgError] = useState(false);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const [uploadOk, setUploadOk] = useState<string | null>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);

  const trimmed = value.trim();
  const isDataUrl = trimmed.startsWith('data:image/');
  const schemeValid = !trimmed || isValidImageUrl(trimmed);

  useEffect(() => {
    setImgError(false);
  }, [trimmed]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadErr(null);
    setUploadOk(null);
    if (!ALLOWED_TYPES.has(file.type)) {
      setUploadErr('Use uma imagem JPG, PNG ou WebP.');
      return;
    }
    if (file.size > MAX_SOURCE_BYTES) {
      setUploadErr('Escolha uma imagem com até 12 MB.');
      return;
    }

    setProcessing(true);
    try {
      const dataUrl = await compressImageToDataUrl(file, orientation);
      onChange(dataUrl);
      const kb = Math.round((dataUrl.length * 0.75) / 1024);
      setUploadOk(`Imagem pronta (${kb} KB). Clique em salvar o título para gravar no catálogo.`);
    } catch (err) {
      setUploadErr(
        err instanceof Error ? err.message : 'Não foi possível preparar a imagem selecionada.'
      );
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="rounded-xl bg-zinc-950/70 border border-zinc-800 p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <span className="block text-xs font-bold uppercase tracking-wider text-zinc-200">
            {label}
          </span>
          {hint && <span className="block text-[11px] text-zinc-500 mt-0.5">{hint}</span>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div
            className="inline-flex rounded-lg bg-zinc-900 border border-zinc-800 p-0.5"
            role="group"
            aria-label="Formato da imagem"
          >
            <button
              type="button"
              onClick={() => setOrientation('poster')}
              className={`px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                orientation === 'poster'
                  ? 'bg-[#d4af37] text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Vertical
            </button>
            <button
              type="button"
              onClick={() => setOrientation('landscape')}
              className={`px-2 py-1 rounded-md text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                orientation === 'landscape'
                  ? 'bg-[#d4af37] text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Horizontal
            </button>
          </div>
          {trimmed && (
            <button
              type="button"
              onClick={() => {
                onChange('');
                setUploadErr(null);
                setUploadOk(null);
              }}
              className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-[#e11d2e] cursor-pointer shrink-0"
              title="Remover imagem"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Limpar
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-4 items-start">
        {/* Live preview */}
        <div
          className={`shrink-0 rounded-lg overflow-hidden border border-zinc-800 bg-zinc-900 flex items-center justify-center relative transition-all ${
            orientation === 'poster' ? 'w-28 aspect-[2/3]' : 'w-full sm:w-48 aspect-video'
          }`}
        >
          {trimmed && schemeValid && !imgError ? (
            <img
              src={trimmed}
              alt={label}
              onError={() => setImgError(true)}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="flex flex-col items-center justify-center text-center px-2 text-zinc-500 gap-1">
              <ImageIcon className="w-6 h-6 text-zinc-600" />
              <span className="text-[10px] leading-tight">
                {imgError
                  ? 'Erro ao carregar'
                  : !schemeValid
                    ? 'Link inválido'
                    : orientation === 'poster'
                      ? 'Vertical 2:3'
                      : 'Horizontal 16:9'}
              </span>
            </div>
          )}
        </div>

        {/* Controls */}
        <div className="flex-1 w-full space-y-2.5">
          {isDataUrl ? (
            <div className="px-3 py-2 rounded-lg bg-zinc-900 border border-[#d4af37]/40 text-xs text-[#f3dc8c] flex items-center justify-between gap-2">
              <span className="truncate">Imagem enviada do dispositivo (pronta para salvar)</span>
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  setUploadOk(null);
                }}
                className="text-[11px] underline text-zinc-300 hover:text-white shrink-0 cursor-pointer"
              >
                Trocar por link
              </button>
            </div>
          ) : (
            <input
              type="text"
              maxLength={FIELD_LIMITS.url}
              value={value}
              onChange={(e) => {
                onChange(e.target.value);
                setUploadErr(null);
                setUploadOk(null);
              }}
              placeholder={placeholder}
              className="w-full px-3 py-2 rounded-lg bg-zinc-900 border border-zinc-800 text-xs sm:text-sm text-white placeholder-zinc-500 focus:border-[#d4af37] focus:outline-none"
            />
          )}

          {!schemeValid && (
            <p className="text-[11px] text-amber-300">
              Use um link <strong>https://</strong>, <strong>/assets/</strong> ou clique em{' '}
              <strong>Enviar do celular/PC</strong>.
            </p>
          )}
          {schemeValid && imgError && trimmed && (
            <p className="text-[11px] text-red-300">
              Não foi possível carregar essa imagem. Verifique o endereço ou escolha outra opção abaixo.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={processing}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#d4af37] hover:bg-[#e5c158] text-black text-xs font-bold transition-colors cursor-pointer disabled:opacity-60"
            >
              {processing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              {processing ? 'Preparando...' : 'Enviar do celular/PC'}
            </button>

            <button
              type="button"
              onClick={() => setGalleryOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-100 text-xs font-semibold transition-colors cursor-pointer"
            >
              <Images className="w-3.5 h-3.5 text-[#d4af37]" />
              Escolher da galeria
            </button>

            {copyLabel && onCopy && (
              <button
                type="button"
                onClick={onCopy}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-zinc-300 text-xs font-medium transition-colors cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                {copyLabel}
              </button>
            )}
          </div>

          {uploadOk && (
            <p className="text-[11px] text-[#f3dc8c]">{uploadOk}</p>
          )}
          {uploadErr && (
            <div className="px-3 py-2 rounded-lg bg-[#e11d2e]/10 border border-[#e11d2e]/40 text-[11px] text-red-200">
              {uploadErr}
            </div>
          )}
        </div>
      </div>

      {/* Gallery modal */}
      {galleryOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setGalleryOpen(false)}
        >
          <div
            className="bg-[#111114] border border-zinc-800 rounded-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-b border-zinc-800">
              <div>
                <h3 className="text-base font-bold text-white">Escolher Imagem da Galeria</h3>
                <p className="text-xs text-zinc-400">
                  Toque em qualquer imagem para aplicar em {label}.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-lg bg-zinc-900 border border-zinc-800 p-0.5">
                  <button
                    type="button"
                    onClick={() => setOrientation('poster')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold uppercase cursor-pointer ${
                      orientation === 'poster'
                        ? 'bg-[#d4af37] text-black'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Vertical
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrientation('landscape')}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-bold uppercase cursor-pointer ${
                      orientation === 'landscape'
                        ? 'bg-[#d4af37] text-black'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    Horizontal
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setGalleryOpen(false)}
                  className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
                  aria-label="Fechar galeria"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-5 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {galleryImages.map((img) => {
                const isSelected = trimmed === img.url;
                return (
                  <button
                    key={img.url}
                    type="button"
                    onClick={() => {
                      onChange(img.url);
                      setUploadErr(null);
                      setUploadOk(null);
                      setGalleryOpen(false);
                    }}
                    className={`group text-left rounded-lg overflow-hidden border transition-all cursor-pointer ${
                      isSelected
                        ? 'border-[#d4af37] ring-2 ring-[#d4af37]/40'
                        : 'border-zinc-800 hover:border-zinc-600'
                    }`}
                  >
                    <div
                      className={`bg-zinc-900 overflow-hidden ${
                        orientation === 'poster' ? 'aspect-[2/3]' : 'aspect-video'
                      }`}
                    >
                      <img
                        src={img.url}
                        alt={img.label}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    </div>
                    <p className="px-2 py-1.5 text-[11px] text-zinc-300 truncate bg-zinc-950">
                      {img.label}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
