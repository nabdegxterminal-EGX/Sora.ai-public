import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ArrowUp, Download, Image as ImageIcon, Loader2, Pencil, Play, Share2, Trash2, Video, X } from 'lucide-react';
import { langIsAr } from '../lib/appI18n';
import VoicePanel from './VoicePanel';
import PdfPanel from './PdfPanel';
import AgentsPanel from './AgentsPanel';
import DesignPanel from './DesignPanel';
import DeckPanel from './DeckPanel';
import CoderPanel from './CoderPanel';
import CyberChat from './CyberChat';
import MemoryPanel from './MemoryPanel';
import ResearchPanel from './ResearchPanel';
import CodePanel from './CodePanel';

export interface GalleryImage {
  id: string;
  prompt: string;
  mime: string;
  created_at: number;
}

export interface GalleryVideo {
  id: string;
  prompt: string;
  seconds: number;
  created_at: number;
  // Set only for a clip that has just finished: it plays from the link the server just gave us.
  url?: string;
}

interface Props {
  isDark: boolean;
  onClose: () => void;
  onEdit: (image: GalleryImage) => void;
  /** The Cyber tab is the owner's: the server refuses everyone else, and the tab is not drawn for them. */
  owner?: boolean;
}

type Tab = 'images' | 'video' | 'voice' | 'pdf' | 'memory' | 'research' | 'code' | 'agents' | 'design' | 'deck' | 'coder' | 'cyber';

/**
 * What the editor can do to a picture, and what each one costs in transformation counts. The cost
 * is shown before it is spent, because the whole month's allowance is shared with everything else.
 */
const PHOTO_OPS: { id: string; en: string; ar: string; counts: number }[] = [
  { id: 'remove-bg', en: 'Remove background', ar: 'شيل الخلفية', counts: 75 },
  { id: 'enhance', en: 'Enhance', ar: 'حسّن الصورة', counts: 100 },
  { id: 'sharpen', en: 'Sharpen', ar: 'زوّد الحدّة', counts: 1 },
  { id: 'brighten', en: 'Brighten', ar: 'فتّح', counts: 1 },
  { id: 'grayscale', en: 'Black and white', ar: 'أبيض وأسود', counts: 1 },
  { id: 'restore', en: 'Restore', ar: 'رمّمها', counts: 100 },
  { id: 'upscale', en: 'Upscale', ar: 'كبّرها', counts: 100 },
];

const PHOTO_MAX_BYTES = 10 * 1024 * 1024;

/**
 * The Studio: everything this account has made, newest first. Images in a grid you can open, and the
 * video tab, which makes a clip from a prompt, waits for it, and keeps it in the same history.
 * The voice tab hears a line read out, and turns a recording into text.
 */
export default function ImagesView({ isDark, onClose, onEdit, owner = false }: Props) {
  const ar = langIsAr();
  const [tab, setTab] = useState<Tab>('images');
  const [images, setImages] = useState<GalleryImage[]>([]);
  const [videos, setVideos] = useState<GalleryVideo[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<GalleryImage | null>(null);
  const [openVideo, setOpenVideo] = useState<GalleryVideo | null>(null);
  const [confirmVideoDelete, setConfirmVideoDelete] = useState(false);
  // A clip being rendered right now: the prompt it was made from, and when the wait started.
  const [generating, setGenerating] = useState<{ project: string; prompt: string; started: number } | null>(null);
  const pollRef = useRef<number | null>(null);
  const cancelRef = useRef(false);
  const [note, setNote] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  // The photo editor: one transformation at a time, on the picture that is open.
  const [editing, setEditing] = useState('');
  const [editNote, setEditNote] = useState('');
  // The composer inside this screen: its own field, and its placeholder follows the tab.
  const [draft, setDraft] = useState('');
  const [making, setMaking] = useState(false);

  const card = isDark ? 'bg-[#131313] border-[#262626]' : 'bg-white border-neutral-200';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  // With six tabs on a phone the row scrolls: keep the one he is on in the middle of it.
  useEffect(() => {
    const el = document.getElementById('studio-tab-' + tab);
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ inline: 'center', block: 'nearest' });
  }, [tab]);

  const pill = (on: boolean) =>
    'shrink-0 px-3.5 py-1.5 rounded-full text-[13px] font-medium transition-colors cursor-pointer ' +
    (on
      ? isDark
        ? 'bg-white text-black'
        : 'bg-neutral-900 text-white'
      : isDark
        ? 'text-neutral-400 hover:text-neutral-200'
        : 'text-neutral-500 hover:text-neutral-800');

  const load = async () => {
    setLoading(true);
    try {
      const [imgRes, vidRes] = await Promise.all([
        fetch('/api/images', { credentials: 'same-origin', cache: 'no-store' }),
        fetch('/api/videos', { credentials: 'same-origin', cache: 'no-store' }),
      ]);
      const data = await imgRes.json().catch(() => ({}));
      const list: GalleryImage[] = Array.isArray(data.images) ? data.images : [];
      // Newest first, whatever order the server answered in.
      setImages([...list].sort((a, b) => (b.created_at || 0) - (a.created_at || 0)));
      // A history that failed to load leaves what is on screen alone rather than wiping the clip he
      // just watched.
      if (vidRes.ok) {
        const vdata = await vidRes.json().catch(() => ({}));
        const vlist: GalleryVideo[] = Array.isArray(vdata.videos) ? vdata.videos : [];
        setVideos([...vlist].sort((a, b) => (b.created_at || 0) - (a.created_at || 0)));
      }
    } catch {
      setImages([]);
      setVideos([]);
    }
    setLoading(false);
  };

  useEffect(() => { void load(); }, []);

  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(''), 4000);
    return () => window.clearTimeout(t);
  }, [note]);

  // The history stores seconds, so a bare value would render as 1970.
  const when = (value: number) => {
    if (!value) return '';
    const ms = value < 1e12 ? value * 1000 : value;
    try {
      return new Date(ms).toLocaleDateString(ar ? 'ar-EG' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    } catch {
      return new Date(ms).toDateString();
    }
  };

  const imageUrl = (img: GalleryImage) => '/api/images/' + encodeURIComponent(img.id);
  const fileName = (img: GalleryImage) =>
    ((img.prompt || 'sora-image').slice(0, 40).replace(/[^\w\-]+/g, '-').replace(/^-+|-+$/g, '') || 'sora-image') +
    (img.mime === 'image/png' ? '.png' : img.mime === 'image/webp' ? '.webp' : '.jpg');

  const download = async (img: GalleryImage) => {
    try {
      const res = await fetch(imageUrl(img), { credentials: 'same-origin' });
      if (!res.ok) throw new Error('missing');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName(img);
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setNote(ar ? 'اتنزلت' : 'Downloaded');
    } catch {
      setNote(ar ? 'مش قادر أنزّلها' : 'Could not download that');
    }
  };

  const share = async (img: GalleryImage) => {
    try {
      const res = await fetch(imageUrl(img), { credentials: 'same-origin' });
      if (!res.ok) throw new Error('missing');
      const blob = await res.blob();
      const file = new File([blob], fileName(img), { type: blob.type || 'image/png' });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (nav.share && nav.canShare?.({ files: [file] })) {
        await nav.share({ files: [file], text: img.prompt || '' });
        return;
      }
      // No file sharing on this device: hand over the link, and say what it really is.
      await navigator.clipboard.writeText(window.location.origin + imageUrl(img));
      setNote(ar ? 'اتنسخ لينك الصورة. بيفتح ليك وانت مسجل دخول.' : 'Image link copied. It opens for you while you are signed in.');
    } catch {
      setNote(ar ? 'مش قادر أشاركها' : 'Could not share that');
    }
  };

  const remove = async (img: GalleryImage) => {
    try {
      const res = await fetch(imageUrl(img), { method: 'DELETE', credentials: 'same-origin' });
      if (!res.ok) throw new Error('failed');
      setImages((prev) => prev.filter((i) => i.id !== img.id));
      setOpen(null);
      setConfirmDelete(false);
      setNote(ar ? 'اتمسحت' : 'Deleted');
    } catch {
      setNote(ar ? 'مش قادر أمسحها' : 'Could not delete that');
      setConfirmDelete(false);
    }
  };

  // ---- video ----
  const videoUrl = (v: GalleryVideo) => v.url || '/api/videos/' + encodeURIComponent(v.id) + '/file';
  const videoFileName = (v: GalleryVideo) =>
    ((v.prompt || 'sora-video').slice(0, 40).replace(/[^\w\-]+/g, '-').replace(/^-+|-+$/g, '') || 'sora-video') + '.mp4';

  // Every failure says in plain words what happened and what to do next, in the language on screen.
  const videoError = (data: any, status: number) => {
    const code = String(data?.code || '');
    if (code === 'daily')
      return ar
        ? 'خلصت فيديوهات النهاردة. بترجع تاني بعد نص الليل UTC.'
        : "You have used today's videos. They come back at midnight UTC.";
    if (code === 'busy' || status === 429)
      return ar ? 'الفيديو مشغول دلوقتي. جرّب تاني بعد دقيقة.' : 'Video is busy right now. Try again in a minute.';
    if (code === 'unavailable' || status === 503)
      return ar ? 'الفيديو مش متاح مؤقتًا.' : 'Video is temporarily unavailable.';
    if (code === 'timeout') return ar ? 'خد وقت طويل. جرّب تاني.' : 'That took too long. Try again.';
    return ar ? 'مقدرتش أعمله. جرّب وصف أبسط.' : 'Could not make that video. Try a simpler prompt.';
  };

  const stopPolling = () => {
    cancelRef.current = true;
    if (pollRef.current) {
      window.clearTimeout(pollRef.current);
      pollRef.current = null;
    }
  };

  useEffect(() => () => stopPolling(), []);

  // The server answers one poll per call, so the tab asks every few seconds and stops the moment it
  // is told the clip is ready, has failed, or someone presses Cancel.
  const pollStatus = (project: string, started: number) => {
    const tick = async () => {
      if (cancelRef.current) return;
      let data: any = {};
      let status = 0;
      try {
        const res = await fetch('/api/video/status?project=' + encodeURIComponent(project), {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        status = res.status;
        data = await res.json().catch(() => ({}));
      } catch {
        if (cancelRef.current) return;
        pollRef.current = window.setTimeout(tick, 8000);
        return;
      }
      if (cancelRef.current) return;
      if (data.status === 'done' && data.video?.url) {
        stopPolling();
        const made = generating;
        setGenerating(null);
        // The clip goes to the top of the grid straight away, then the history refreshes behind it.
        setVideos((prev) => [
          {
            id: project,
            prompt: made?.prompt || '',
            seconds: 5,
            created_at: Math.floor(Date.now() / 1000),
            url: data.video.url,
          },
          ...prev.filter((x) => x.id !== project),
        ]);
        setNote(ar ? 'الفيديو خلص' : 'Your video is ready');
        void load();
        return;
      }
      if (data.status === 'error' || status >= 500) {
        stopPolling();
        setGenerating(null);
        setNote(videoError(data, status));
        return;
      }
      if (Date.now() - started > 6 * 60 * 1000) {
        stopPolling();
        setGenerating(null);
        setNote(ar ? 'خد وقت أطول من المتوقع. جرّب تاني.' : 'That took longer than expected. Try again.');
        return;
      }
      pollRef.current = window.setTimeout(tick, 5000);
    };
    pollRef.current = window.setTimeout(tick, 3000);
  };

  const cancelGenerating = () => {
    stopPolling();
    setGenerating(null);
    setNote(ar ? 'اتلغى. مش هيتحفظ.' : 'Cancelled. It will not be saved.');
  };

  const createVideo = async (text: string) => {
    setMaking(true);
    setNote('');
    try {
      const res = await fetch('/api/video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ prompt: text }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.project) {
        setNote(videoError(data, res.status));
      } else {
        setDraft('');
        cancelRef.current = false;
        setGenerating({ project: data.project, prompt: text, started: Date.now() });
        pollStatus(data.project, Date.now());
      }
    } catch {
      setNote(ar ? 'مفيش اتصال بالسيرفر' : 'Could not reach the server');
    }
    setMaking(false);
  };

  const downloadVideo = async (v: GalleryVideo) => {
    try {
      const res = await fetch(videoUrl(v), { credentials: 'same-origin' });
      if (!res.ok) throw new Error('missing');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = videoFileName(v);
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setNote(ar ? 'اتنزل' : 'Downloaded');
    } catch {
      setNote(ar ? 'مش قادر أنزّله' : 'Could not download that');
    }
  };

  const removeVideo = async (v: GalleryVideo) => {
    try {
      const res = await fetch('/api/videos/' + encodeURIComponent(v.id), { method: 'DELETE', credentials: 'same-origin' });
      if (!res.ok) throw new Error('failed');
      setVideos((prev) => prev.filter((x) => x.id !== v.id));
      setOpenVideo(null);
      setConfirmVideoDelete(false);
      setNote(ar ? 'اتمسح' : 'Deleted');
    } catch {
      setNote(ar ? 'مش قادر أمسحه' : 'Could not delete that');
      setConfirmVideoDelete(false);
    }
  };

  // Sending from inside Studio. On the images tab it makes a picture and puts it at the top of the
  // grid; on the video tab it starts a clip and shows the wait until the clip is ready.
  const send = async () => {
    const text = draft.trim();
    if (!text || making || generating) return;
    if (tab === 'video') {
      await createVideo(text);
      return;
    }
    setMaking(true);
    setNote('');
    try {
      const res = await fetch('/api/image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ prompt: text, aspectRatio: '1:1' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.image?.data) {
        setNote(String(data.error || (ar ? 'مش قادر أعمل الصورة دي' : 'Could not make that picture')));
      } else {
        setDraft('');
        await load();
        setNote(ar ? 'الصورة اتعملت' : 'Picture made');
      }
    } catch {
      setNote(ar ? 'مفيش اتصال بالسيرفر' : 'Could not reach the server');
    }
    setMaking(false);
  };

  // One edit: hand the picture to the server, take the edited one back, and keep it in the
  // account's pictures so the phone and the site both see it.
  const applyOp = async (img: GalleryImage, op: string) => {
    if (editing) return;
    setEditing(op);
    setEditNote('');
    try {
      const source = await fetch(imageUrl(img), { credentials: 'same-origin' });
      if (!source.ok) throw new Error('missing');
      const blob = await source.blob();
      if (blob.size > PHOTO_MAX_BYTES) {
        setEditNote(ar ? 'الصورة أكبر من ١٠ ميجا. اختار صورة أصغر.' : 'That picture is bigger than 10 MB. Pick a smaller one.');
        setEditing('');
        return;
      }
      const dataUri = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('read'));
        reader.readAsDataURL(blob);
      });
      const res = await fetch('/api/photo/edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ data: dataUri, op }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({} as { error?: string }));
        setEditNote(typeof data.error === 'string' && data.error ? data.error : (ar ? 'التعديل ده مشي' : 'That edit did not work'));
        setEditing('');
        return;
      }
      const edited = await res.blob();
      const editedUri = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('read'));
        reader.readAsDataURL(edited);
      });
      const saved = await fetch('/api/images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          prompt: (img.prompt || '') + ' — ' + op,
          mimeType: edited.type || 'image/png',
          data: editedUri.replace(/^data:[^,]*,/, ''),
        }),
      });
      if (!saved.ok) throw new Error('save');
      setEditNote(ar ? 'اتحفظت في صورك' : 'Saved to your pictures');
      setOpen(null);
      await load();
    } catch {
      setEditNote(ar ? 'مش قادر أعدّلها' : 'Could not edit that');
    }
    setEditing('');
  };

  const sorted = useMemo(() => images, [images]);

  return (
    <div className={'fixed inset-0 z-50 flex flex-col ' + (isDark ? 'bg-[#0d0d0d] text-neutral-100' : 'bg-white text-neutral-900')}>
      <div className="flex items-center px-2 pt-3 pb-1">
        <button onClick={onClose} aria-label={ar ? 'رجوع' : 'Back'} className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10">
          <ArrowRight className={'w-5 h-5 ' + (isDark ? 'text-neutral-200' : 'text-neutral-700')} />
        </button>
        <h1 className="flex-1 text-center text-[17px] font-semibold pe-9">{ar ? 'استوديو سورا' : 'Sora Studio'}</h1>
      </div>

      {/* Six tabs do not fit a phone: the row scrolls sideways instead of clipping the ends. */}
      <div className="flex items-center gap-1 py-3 px-2 overflow-x-auto whitespace-nowrap [scrollbar-width:none]">
        <button onClick={() => setTab('images')} id="studio-tab-images" className={pill(tab === 'images')}>{ar ? 'صور' : 'Images'}</button>
        <button onClick={() => setTab('video')} id="studio-tab-video" className={pill(tab === 'video')}>{ar ? 'فيديو' : 'Video'}</button>
        <button onClick={() => setTab('voice')} id="studio-tab-voice" className={pill(tab === 'voice')}>{ar ? 'صوت' : 'Voice'}</button>
        <button onClick={() => setTab('pdf')} id="studio-tab-pdf" className={pill(tab === 'pdf')}>PDF</button>
        <button onClick={() => setTab('memory')} id="studio-tab-memory" className={pill(tab === 'memory')}>{ar ? 'ذاكرة' : 'Memory'}</button>
        <button onClick={() => setTab('research')} id="studio-tab-research" className={pill(tab === 'research')}>{ar ? 'بحث' : 'Research'}</button>
        <button onClick={() => setTab('code')} id="studio-tab-code" className={pill(tab === 'code')}>{ar ? 'كود' : 'Code'}</button>
        <button onClick={() => setTab('agents')} id="studio-tab-agents" className={pill(tab === 'agents')}>{ar ? 'وكلاء' : 'Agents'}</button>
        <button onClick={() => setTab('design')} id="studio-tab-design" className={pill(tab === 'design')}>{ar ? 'تصميم' : 'Design'}</button>
        <button onClick={() => setTab('deck')} id="studio-tab-deck" className={pill(tab === 'deck')}>{ar ? 'عروض' : 'Slides'}</button>
        <button onClick={() => setTab('coder')} id="studio-tab-coder" className={pill(tab === 'coder')}>{ar ? 'كودر' : 'Coder'}</button>
        {owner ? (
          <button onClick={() => setTab('cyber')} id="studio-tab-cyber" className={pill(tab === 'cyber')}>{ar ? 'سايبر' : 'Cyber'}</button>
        ) : null}
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-10">
        {tab === 'cyber' ? (
          <CyberChat isDark={isDark} ar={ar} />
        ) : tab === 'coder' ? (
          <CoderPanel isDark={isDark} ar={ar} />
        ) : tab === 'deck' ? (
          <DeckPanel isDark={isDark} ar={ar} />
        ) : tab === 'design' ? (
          <DesignPanel isDark={isDark} ar={ar} />
        ) : tab === 'agents' ? (
          <AgentsPanel isDark={isDark} ar={ar} />
        ) : tab === 'code' ? (
          <CodePanel isDark={isDark} ar={ar} />
        ) : tab === 'research' ? (
          <ResearchPanel isDark={isDark} ar={ar} />
        ) : tab === 'memory' ? (
          <MemoryPanel isDark={isDark} ar={ar} />
        ) : tab === 'pdf' ? (
          <PdfPanel isDark={isDark} ar={ar} />
        ) : tab === 'voice' ? (
          <VoicePanel isDark={isDark} ar={ar} />
        ) : tab === 'video' ? (
          generating ? (
            <div className={'mt-10 rounded-2xl border p-5 text-center ' + card}>
              <Loader2 className={'w-6 h-6 mx-auto animate-spin ' + muted} />
              <p className="mt-3 text-[14px] font-medium">{ar ? 'بنجهّز الفيديو…' : 'Generating your video...'}</p>
              <p className={'mt-1.5 text-[12px] leading-relaxed line-clamp-2 ' + muted}>{generating.prompt}</p>
              <p className={'mt-2 text-[11.5px] ' + muted}>{ar ? 'بياخد دقيقة تقريبًا.' : 'This usually takes a minute or two.'}</p>
              <button onClick={cancelGenerating} className={'mt-4 px-4 py-1.5 rounded-full border text-[12.5px] cursor-pointer ' + card}>
                {ar ? 'إلغاء' : 'Cancel'}
              </button>
            </div>
          ) : loading ? (
            <p className={'text-center text-xs py-16 ' + muted}>{ar ? 'بحمّل...' : 'Loading...'}</p>
          ) : videos.length === 0 ? (
            <div className={'mt-16 text-center px-6'}>
              <Video className={'w-7 h-7 mx-auto ' + muted} />
              <p className="mt-3 text-[14px] font-medium">{ar ? 'لسه مفيش فيديوهات' : 'No videos yet'}</p>
              <p className={'mt-1.5 text-[12.5px] leading-relaxed ' + muted}>
                {ar ? 'اوصف المقطع تحت واضغط «اعمل فيديو».' : 'Describe a clip below and press Create video.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-1.5">
              {videos.map((v) => (
                <button
                  key={v.id}
                  onClick={() => { setOpenVideo(v); setConfirmVideoDelete(false); }}
                  className={'relative aspect-square rounded-xl overflow-hidden border ' + card}
                  aria-label={v.prompt || (ar ? 'فيديو' : 'Video')}
                >
                  <video src={videoUrl(v)} preload="metadata" muted playsInline className="w-full h-full object-cover" />
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="w-7 h-7 rounded-full bg-black/55 flex items-center justify-center">
                      <Play className="w-3.5 h-3.5 text-white" />
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )
        ) : loading ? (
          <p className={'text-center text-xs py-16 ' + muted}>{ar ? 'بحمّل...' : 'Loading...'}</p>
        ) : sorted.length === 0 ? (
          <div className={'mt-16 text-center px-6'}>
            <ImageIcon className={'w-7 h-7 mx-auto ' + muted} />
            <p className="mt-3 text-[14px] font-medium">{ar ? 'لسه مفيش صور' : 'No images yet'}</p>
            <p className={'mt-1.5 text-[12.5px] leading-relaxed ' + muted}>
              {ar ? 'اعمل أول صورة من الكومبوزر وهتلاقيها هنا.' : 'Make your first one from the composer and it will be here.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1.5">
            {sorted.map((img) => (
              <button
                key={img.id}
                onClick={() => { setOpen(img); setConfirmDelete(false); }}
                className={'relative aspect-square rounded-xl overflow-hidden border ' + card}
                aria-label={img.prompt || (ar ? 'صورة' : 'Image')}
              >
                <img
                  src={imageUrl(img)}
                  alt={img.prompt || ''}
                  loading="lazy"
                  className="w-full h-full object-cover"
                />
              </button>
            ))}
          </div>
        )}
        {note && <p className={'text-center text-[11.5px] mt-4 ' + muted}>{note}</p>}
      </div>

      {/* The bar he pointed at, in this screen: the send arrow, the field, and a picture button.
          The voice tab and the PDF tab have their own fields, so the bar stays out of the way there. */}
      {tab !== 'voice' && tab !== 'pdf' && tab !== 'memory' && tab !== 'research' && tab !== 'code' && tab !== 'agents' && tab !== 'design' && tab !== 'deck' && tab !== 'coder' && tab !== 'cyber' && <div className="px-3 pb-4 pt-1">
        <div className={'flex items-end gap-1.5 rounded-[24px] border px-1.5 py-1.5 ' + card}>
          {tab === 'video' ? (
            <button
              type="button"
              onClick={() => void send()}
              disabled={!draft.trim() || making || !!generating}
              className={`h-9 shrink-0 px-3 rounded-full flex items-center gap-1.5 text-[12.5px] font-medium cursor-pointer ${
                draft.trim() && !making && !generating
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-black'
                  : 'bg-slate-200 dark:bg-[#242424] text-slate-400 dark:text-neutral-500'
              }`}
              aria-label={ar ? 'اعمل فيديو' : 'Create video'}
              title={ar ? 'اعمل فيديو' : 'Create video'}
            >
              <Video className="w-3.5 h-3.5" />
              {ar ? 'اعمل فيديو' : 'Create video'}
            </button>
          ) : (
          <button
            type="button"
            onClick={() => void send()}
            disabled={!draft.trim() || making}
            className={`w-9 h-9 shrink-0 rounded-full flex items-center justify-center cursor-pointer ${
              draft.trim() && !making
                ? 'bg-slate-900 dark:bg-white text-white dark:text-black'
                : 'bg-slate-200 dark:bg-[#242424] text-slate-400 dark:text-neutral-500'
            }`}
            aria-label={ar ? 'إرسال' : 'Send'}
            title={ar ? 'إرسال' : 'Send'}
          >
            <ArrowUp className="w-4 h-4" />
          </button>
          )}
          <textarea
            rows={1}
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              const el = e.currentTarget;
              el.style.height = 'auto';
              el.style.height = Math.min(el.scrollHeight, 110) + 'px';
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={
              tab === 'video'
                ? (ar ? 'اوصف الفيديو اللي عايزه…' : 'Describe the video you want…')
                : (ar ? 'اوصف الصورة اللي عايزها…' : 'Describe the picture you want…')
            }
            className="flex-1 min-w-0 resize-none bg-transparent border-none outline-none text-[15px] leading-6 px-1 py-1.5 placeholder:text-slate-400 dark:placeholder:text-slate-500"
            style={{ maxHeight: 110 }}
          />
          <button
            type="button"
            onClick={() => setTab(tab === 'images' ? 'video' : 'images')}
            className={'w-9 h-9 shrink-0 rounded-full border flex items-center justify-center cursor-pointer ' + card}
            aria-label={ar ? 'بدّل بين الصور والفيديو' : 'Switch between images and video'}
            title={ar ? 'بدّل بين الصور والفيديو' : 'Switch between images and video'}
          >
            {tab === 'images' ? <Video className="w-4 h-4" /> : <ImageIcon className="w-4 h-4" />}
          </button>
        </div>
      </div>}

      {open && (
        <div className="absolute inset-0 z-10 flex flex-col" style={{ background: isDark ? '#0d0d0d' : '#ffffff' }}>
          <div className="flex items-center px-2 pt-3 pb-1">
            <button
              onClick={() => { setOpen(null); setConfirmDelete(false); }}
              aria-label={ar ? 'إغلاق' : 'Close'}
              className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10"
            >
              <X className={'w-5 h-5 ' + (isDark ? 'text-neutral-200' : 'text-neutral-700')} />
            </button>
            <p className={'flex-1 text-center text-[12.5px] ' + muted}>{when(open.created_at)}</p>
            <span className="w-9" />
          </div>

          <div className="flex-1 min-h-0 flex items-center justify-center px-4">
            <img src={imageUrl(open)} alt={open.prompt || ''} className="max-h-full max-w-full rounded-2xl object-contain" />
          </div>

          <div className="px-4 pb-5 pt-3">
            {open.prompt && (
              <p className={'text-[12.5px] leading-relaxed line-clamp-3 ' + muted}>{open.prompt}</p>
            )}
            <div className="mt-3">
              <p className={'text-[11.5px] ' + muted}>
                {ar ? 'عدّل الصورة دي (الصور لحد ١٠ ميجا)' : 'Edit this picture (up to 10 MB)'}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {PHOTO_OPS.map((op) => (
                  <button
                    key={op.id}
                    onClick={() => void applyOp(open, op.id)}
                    disabled={!!editing}
                    className={
                      'px-3 py-1.5 rounded-full border text-[12px] cursor-pointer disabled:opacity-40 ' +
                      (editing === op.id ? 'bg-slate-900 dark:bg-white text-white dark:text-black ' : '') +
                      card
                    }
                  >
                    {editing === op.id
                      ? (ar ? 'بيشتغل…' : 'Working…')
                      : (ar ? op.ar : op.en) + ' · ' + op.counts}
                  </button>
                ))}
              </div>
              {editNote && <p className={'mt-2 text-[11.5px] ' + muted}>{editNote}</p>}
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              <button
                onClick={() => onEdit(open)}
                className={'flex flex-col items-center gap-1 py-3 rounded-2xl border text-[12px] ' + card}
              >
                <Pencil className="w-4 h-4" />
                {ar ? 'عدّل' : 'Edit'}
              </button>
              <button
                onClick={() => void download(open)}
                className={'flex flex-col items-center gap-1 py-3 rounded-2xl border text-[12px] ' + card}
              >
                <Download className="w-4 h-4" />
                {ar ? 'نزّل' : 'Download'}
              </button>
              <button
                onClick={() => void share(open)}
                className={'flex flex-col items-center gap-1 py-3 rounded-2xl border text-[12px] ' + card}
              >
                <Share2 className="w-4 h-4" />
                {ar ? 'شارك' : 'Share'}
              </button>
            </div>
            {confirmDelete ? (
              <div className={'mt-2 flex items-center gap-2 rounded-2xl border p-3 ' + card}>
                <p className="flex-1 text-[12.5px]">{ar ? 'تمسح الصورة دي خلاص؟' : 'Delete this image for good?'}</p>
                <button onClick={() => setConfirmDelete(false)} className={'px-3 py-1.5 rounded-full text-[12.5px] ' + (isDark ? 'bg-neutral-800' : 'bg-neutral-100')}>
                  {ar ? 'لا' : 'No'}
                </button>
                <button onClick={() => void remove(open)} className="px-3 py-1.5 rounded-full text-[12.5px] bg-red-600 text-white">
                  {ar ? 'امسح' : 'Delete'}
                </button>
              </div>
            ) : (
              <button
                onClick={() => setConfirmDelete(true)}
                className={'mt-2 w-full flex items-center justify-center gap-1.5 py-2.5 rounded-2xl text-[12.5px] ' + muted}
              >
                <Trash2 className="w-3.5 h-3.5" />
                {ar ? 'امسح الصورة' : 'Delete image'}
              </button>
            )}
          </div>
        </div>
      )}

      {openVideo && (
        <div className="absolute inset-0 z-10 flex flex-col" style={{ background: isDark ? '#0d0d0d' : '#ffffff' }}>
          <div className="flex items-center px-2 pt-3 pb-1">
            <button
              onClick={() => { setOpenVideo(null); setConfirmVideoDelete(false); }}
              aria-label={ar ? 'إغلاق' : 'Close'}
              className="p-2 rounded-full hover:bg-black/5 dark:hover:bg-white/10"
            >
              <X className={'w-5 h-5 ' + (isDark ? 'text-neutral-200' : 'text-neutral-700')} />
            </button>
            <p className={'flex-1 text-center text-[12.5px] ' + muted}>{when(openVideo.created_at)}</p>
            <span className="w-9" />
          </div>

          <div className="flex-1 min-h-0 flex items-center justify-center px-3">
            <video
              key={openVideo.id}
              src={videoUrl(openVideo)}
              controls
              autoPlay
              playsInline
              className="max-h-full max-w-full rounded-2xl"
            />
          </div>

          <div className="px-4 pb-5 pt-3">
            {openVideo.prompt && (
              <p className={'text-[12.5px] leading-relaxed line-clamp-3 ' + muted}>{openVideo.prompt}</p>
            )}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                onClick={() => void downloadVideo(openVideo)}
                className={'flex items-center justify-center gap-1.5 py-3 rounded-2xl border text-[12.5px] cursor-pointer ' + card}
              >
                <Download className="w-4 h-4" />
                {ar ? 'نزّل' : 'Download'}
              </button>
              <button
                onClick={() => setConfirmVideoDelete(true)}
                className={'flex items-center justify-center gap-1.5 py-3 rounded-2xl border text-[12.5px] cursor-pointer ' + card}
              >
                <Trash2 className="w-4 h-4" />
                {ar ? 'امسح' : 'Delete'}
              </button>
            </div>
            {confirmVideoDelete && (
              <div className={'mt-2 flex items-center gap-2 rounded-2xl border p-3 ' + card}>
                <p className="flex-1 text-[12.5px]">{ar ? 'تمسح الفيديو ده خلاص؟' : 'Delete this video for good?'}</p>
                <button
                  onClick={() => setConfirmVideoDelete(false)}
                  className={'px-3 py-1.5 rounded-full text-[12.5px] ' + (isDark ? 'bg-neutral-800' : 'bg-neutral-100')}
                >
                  {ar ? 'لا' : 'No'}
                </button>
                <button onClick={() => void removeVideo(openVideo)} className="px-3 py-1.5 rounded-full text-[12.5px] bg-red-600 text-white">
                  {ar ? 'امسح' : 'Delete'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
