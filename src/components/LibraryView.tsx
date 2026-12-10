import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Download, FileText, Image as ImageIcon, Search, Trash2, X } from 'lucide-react';
import { langIsAr } from '../lib/appI18n';

export interface LibraryFile {
  id: string;
  title: string;
  createdAt: number;
}

interface LibraryImage {
  id: string;
  prompt: string;
  mime: string;
  created_at: number;
}

interface Props {
  isDark: boolean;
  files: LibraryFile[];
  onClose: () => void;
  onDeleteFile: (id: string) => void;
  onNewChat?: () => void;
}

type Tab = 'all' | 'media' | 'files';

/**
 * The Library: everything this account has made, in one place. Media are the generated images the
 * backend keeps, files are the conversations saved as text. Long-press a tile for download and delete,
 * the same way the reference does it.
 */
export default function LibraryView({ isDark, files, onClose, onDeleteFile, onNewChat }: Props) {
  const ar = langIsAr();
  const [tab, setTab] = useState<Tab>('all');
  const [query, setQuery] = useState('');
  const [images, setImages] = useState<LibraryImage[]>([]);
  const [loading, setLoading] = useState(true);
  const [sheet, setSheet] = useState<{ kind: 'image' | 'file'; id: string; label: string } | null>(null);
  const [note, setNote] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/images', { credentials: 'same-origin' });
      const data = await res.json().catch(() => ({}));
      setImages(Array.isArray(data.images) ? data.images : []);
    } catch {
      setImages([]);
    }
    setLoading(false);
  };

  useEffect(() => { void load(); }, []);

  const fmt = (ms: number) => {
    if (!ms) return '';
    const d = new Date(ms);
    try {
      return d.toLocaleDateString(ar ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short' });
    } catch {
      return d.toDateString();
    }
  };

  const q = query.trim().toLowerCase();
  const shownImages = useMemo(
    () => (tab === 'files' ? [] : images.filter((i) => !q || (i.prompt || '').toLowerCase().includes(q))),
    [images, tab, q],
  );
  const shownFiles = useMemo(
    () => (tab === 'media' ? [] : files.filter((f) => !q || f.title.toLowerCase().includes(q))),
    [files, tab, q],
  );

  const downloadImage = async (img: LibraryImage) => {
    try {
      const res = await fetch('/api/images/' + encodeURIComponent(img.id), { credentials: 'same-origin' });
      if (!res.ok) throw new Error('missing');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = (img.prompt || 'sora-image').slice(0, 40).replace(/[^\w\-]+/g, '-') + '.png';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      setNote(ar ? 'اتنزلت' : 'Downloaded');
    } catch {
      setNote(ar ? 'مش قادر أنزّلها' : 'Could not download that');
    }
    setSheet(null);
  };

  const downloadFile = (file: LibraryFile) => {
    const body = '# ' + file.title + '\n';
    const blob = new Blob([body], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.title.slice(0, 40).replace(/[^\w\-]+/g, '-') + '.md';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    setSheet(null);
  };

  const removeImage = async (id: string) => {
    try {
      const res = await fetch('/api/images/' + encodeURIComponent(id), { method: 'DELETE', credentials: 'same-origin' });
      if (!res.ok) throw new Error('failed');
      setImages((prev) => prev.filter((i) => i.id !== id));
      setNote(ar ? 'اتمسحت' : 'Deleted');
    } catch {
      setNote(ar ? 'مش قادر أمسحها' : 'Could not delete that');
    }
    setSheet(null);
  };

  const card = isDark ? 'bg-neutral-900 border-neutral-800 text-neutral-100' : 'bg-white border-neutral-200 text-neutral-900';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const tabCls = (on: boolean) =>
    'px-4 py-1.5 rounded-full text-[13px] transition-colors ' +
    (on
      ? isDark ? 'bg-neutral-100 text-black font-medium' : 'bg-neutral-900 text-white font-medium'
      : isDark ? 'text-neutral-400 hover:text-neutral-200' : 'text-neutral-600 hover:text-neutral-900');

  const tabs: Array<[Tab, string]> = [
    ['all', ar ? 'الكل' : 'All'],
    ['media', ar ? 'الوسائط' : 'Media'],
    ['files', ar ? 'الملفات' : 'Files'],
  ];

  return (
    <div className={'fixed inset-0 z-50 flex flex-col ' + (isDark ? 'bg-[#0d0d0d]' : 'bg-slate-50')}>
      <div className="flex items-center gap-3 px-4 pt-4">
        <button onClick={onClose} aria-label={ar ? 'رجوع' : 'Back'} className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10">
          <ArrowRight className={'w-5 h-5 ' + (isDark ? 'text-neutral-200' : 'text-neutral-700')} />
        </button>
        <h1 className="flex-1 text-center text-[17px] font-semibold pe-9">{ar ? 'المكتبة' : 'Library'}</h1>
      </div>

      <div className="flex items-center justify-center gap-2 py-3 overflow-x-auto no-scrollbar px-2">
        {tabs.map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} className={tabCls(tab === id)}>{label}</button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-28">
        {loading && tab !== 'files' ? (
          <p className={'text-center text-xs py-10 ' + muted}>{ar ? 'بحمّل...' : 'Loading...'}</p>
        ) : shownImages.length === 0 && shownFiles.length === 0 ? (
          <p className={'text-center text-xs py-10 ' + muted}>
            {ar ? 'مفيش حاجة هنا لسه.' : 'Nothing here yet.'}
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {shownImages.map((img) => (
              <button
                key={img.id}
                onClick={() => setSheet({ kind: 'image', id: img.id, label: img.prompt || 'Image' })}
                className={'rounded-2xl border p-2 text-start ' + card}
              >
                <div className={'w-full h-28 rounded-xl flex items-center justify-center ' + (isDark ? 'bg-neutral-800' : 'bg-neutral-100')}>
                  <ImageIcon className={'w-6 h-6 ' + muted} />
                </div>
                <p className="mt-2 text-[12px] truncate">{(img.prompt || 'Image').slice(0, 40)}</p>
                <p className={'text-[11px] ' + muted}>{fmt(img.created_at)}</p>
              </button>
            ))}
            {shownFiles.map((file) => (
              <button
                key={file.id}
                onClick={() => setSheet({ kind: 'file', id: file.id, label: file.title })}
                className={'rounded-2xl border p-2 text-start ' + card}
              >
                <div className={'w-full h-28 rounded-xl flex items-center justify-center ' + (isDark ? 'bg-neutral-800' : 'bg-neutral-100')}>
                  <FileText className={'w-6 h-6 ' + muted} />
                </div>
                <p className="mt-2 text-[12px] truncate">{file.title || 'Chat'}</p>
                <p className={'text-[11px] ' + muted}>{fmt(file.createdAt)}</p>
              </button>
            ))}
          </div>
        )}
        {note && <p className={'text-center text-[11px] mt-4 ' + muted}>{note}</p>}
      </div>

      <div className="absolute bottom-4 inset-x-4 flex items-center gap-2">
        {onNewChat && (
          <button
            onClick={() => { onClose(); onNewChat(); }}
            className={'w-11 h-11 rounded-full flex items-center justify-center shrink-0 ' + (isDark ? 'bg-white text-black' : 'bg-neutral-900 text-white')}
            aria-label={ar ? 'محادثة جديدة' : 'New chat'}
          >
            <span className="text-[20px] leading-none">+</span>
          </button>
        )}
        <div className={'flex-1 min-w-0 flex items-center gap-2 rounded-full border px-4 py-2.5 ' + card}>
          <Search className={'w-4 h-4 ' + muted} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={ar ? 'البحث' : 'Search'}
            className="flex-1 bg-transparent outline-none text-[13px]"
          />
          {query && <button onClick={() => setQuery('')} aria-label="clear"><X className={'w-3.5 h-3.5 ' + muted} /></button>}
        </div>
        <button
          onClick={() => setMoreOpen(!moreOpen)}
          className={'w-11 h-11 rounded-full border flex items-center justify-center shrink-0 ' + card}
          aria-label={ar ? 'خيارات' : 'Options'}
        >
          <span className="text-[18px] leading-none">⋮</span>
        </button>
      </div>

      {moreOpen && (
        <div className="absolute inset-0 z-10" onClick={() => setMoreOpen(false)}>
          <div className="absolute inset-0 bg-black/30" />
          <div
            className={'absolute bottom-20 end-4 w-44 rounded-2xl border p-1 shadow-2xl ' + card}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => { setMoreOpen(false); void load(); }}
              className="w-full flex items-center justify-between px-4 py-3 text-[14px] hover:bg-black/5 dark:hover:bg-white/5 rounded-xl"
            >
              <span>{ar ? 'تحديث' : 'Refresh'}</span>
            </button>
            <button
              onClick={() => { setMoreOpen(false); setQuery(''); }}
              className="w-full flex items-center justify-between px-4 py-3 text-[14px] hover:bg-black/5 dark:hover:bg-white/5 rounded-xl"
            >
              <span>{ar ? 'امسح البحث' : 'Clear search'}</span>
            </button>
          </div>
        </div>
      )}

      {sheet && (
        <div className="absolute inset-0 z-10" onClick={() => setSheet(null)}>
          <div className="absolute inset-0 bg-black/30" />
          <div
            className={'absolute bottom-24 inset-x-6 rounded-2xl border p-1 shadow-2xl ' + card}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => (sheet.kind === 'image' ? downloadImage(images.find((i) => i.id === sheet.id)!) : downloadFile(files.find((f) => f.id === sheet.id)!))}
              className="w-full flex items-center justify-between px-4 py-3 text-[14px] hover:bg-black/5 dark:hover:bg-white/5 rounded-xl"
            >
              <span>{ar ? 'تحميل' : 'Download'}</span>
              <Download className="w-4 h-4" />
            </button>
            <button
              onClick={() => (sheet.kind === 'image' ? removeImage(sheet.id) : (onDeleteFile(sheet.id), setSheet(null)))}
              className="w-full flex items-center justify-between px-4 py-3 text-[14px] text-red-500 hover:bg-red-500/10 rounded-xl"
            >
              <span>{ar ? 'حذف' : 'Delete'}</span>
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
