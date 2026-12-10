import React, { useEffect, useState } from 'react';
import { X, Trash2, Download, RefreshCw } from 'lucide-react';

const AR = (() => {
  try { return /(?:^|;\s*)lang=ar(?:;|$)/.test(document.cookie); } catch { return false; }
})();

export const EXTRAS_TEXT = {
  images: AR ? 'سجل الصور' : 'Image history',
  empty: AR ? 'لسه مفيش صور. اطلب صورة وهتتحفظ هنا.' : 'No images yet. Generate one and it will be saved here.',
  share: AR ? 'مشاركة المحادثة برابط' : 'Share chat via link',
  copied: AR ? 'تم نسخ الرابط (قراءة فقط)' : 'Link copied (read-only)',
  stop: AR ? 'إيقاف المشاركة' : 'Stop sharing',
  stopped: AR ? 'اتوقفت المشاركة' : 'Sharing stopped',
  fail: AR ? 'تعذرت المشاركة' : 'Could not share',
  del: AR ? 'حذف' : 'Delete',
  save: AR ? 'تحميل' : 'Download'
};

export async function saveImageToHistory(image: { mimeType?: string; data?: string }, prompt: string): Promise<void> {
  if (!image || !image.data) return;
  try {
    await fetch('/api/images', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, mimeType: image.mimeType || 'image/png', data: image.data })
    });
  } catch {
    // history is best effort
  }
}

export async function createShareLink(chatId: string): Promise<{ url?: string; error?: string }> {
  try {
    const res = await fetch('/api/chats/' + encodeURIComponent(chatId) + '/share', { method: 'POST', credentials: 'same-origin' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { error: data.error || EXTRAS_TEXT.fail };
    return { url: data.url };
  } catch {
    return { error: EXTRAS_TEXT.fail };
  }
}

export async function stopShareLink(chatId: string): Promise<boolean> {
  try {
    const res = await fetch('/api/chats/' + encodeURIComponent(chatId) + '/share', { method: 'DELETE', credentials: 'same-origin' });
    return res.ok;
  } catch {
    return false;
  }
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

interface ImgRow { id: string; prompt: string | null; created_at: number }

export const ImageHistoryModal: React.FC<{ open: boolean; onClose: () => void; isDark: boolean; onRegenerate?: (prompt: string) => void }> = ({ open, onClose, isDark, onRegenerate }) => {
  const [items, setItems] = useState<ImgRow[] | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setItems(null);
    fetch('/api/images', { credentials: 'same-origin', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { images: [] }))
      .then((d) => { if (alive) setItems(Array.isArray(d.images) ? d.images : []); })
      .catch(() => { if (alive) setItems([]); });
    return () => { alive = false; };
  }, [open]);

  if (!open) return null;

  const remove = async (id: string) => {
    setItems((prev) => (prev ? prev.filter((i) => i.id !== id) : prev));
    try { await fetch('/api/images/' + id, { method: 'DELETE', credentials: 'same-origin' }); } catch { /* ignore */ }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-3" dir={AR ? 'rtl' : 'ltr'}>
      <div className="absolute inset-0 bg-black/70" onClick={onClose} />
      <div className={`relative w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl p-4 shadow-2xl ${isDark ? 'bg-[#0f0f0f] text-slate-100 border border-slate-800' : 'bg-white text-slate-900 border border-slate-200'}`}>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-base font-semibold">{AR ? 'معرض الصور' : 'Image gallery'}</h2>
          <button onClick={onClose} className="p-1 hover:text-red-500" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>
        {items === null ? (
          <div className="py-10 text-center text-sm text-neutral-400">...</div>
        ) : items.length === 0 ? (
          <div className="py-10 text-center text-sm text-neutral-400">{EXTRAS_TEXT.empty}</div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {items.map((it) => (
              <div key={it.id} className="rounded-xl overflow-hidden border border-neutral-700/40">
                <a href={'/api/images/' + it.id} target="_blank" rel="noreferrer">
                  <img src={'/api/images/' + it.id} alt={it.prompt || ''} loading="lazy" className="w-full aspect-square object-cover" />
                </a>
                <div className="p-2 text-[11px] text-neutral-400 line-clamp-2" dir="auto">{it.prompt}</div>
                <div className="flex items-center justify-between px-2 pb-2">
                  <a href={'/api/images/' + it.id} download={'sora-' + it.id + '.png'} className="p-1 hover:text-red-500" title={EXTRAS_TEXT.save}><Download className="w-4 h-4" /></a>
                  {onRegenerate && it.prompt && (
                    <button onClick={() => onRegenerate(it.prompt as string)} className="p-1 hover:text-red-500" title={AR ? 'توليد تاني' : 'Regenerate'} aria-label={AR ? 'توليد تاني' : 'Regenerate'}><RefreshCw className="w-4 h-4" /></button>
                  )}
                  <button onClick={() => remove(it.id)} className="p-1 hover:text-red-500" title={EXTRAS_TEXT.del}><Trash2 className="w-4 h-4" /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
