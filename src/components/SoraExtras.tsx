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
