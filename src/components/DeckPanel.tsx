import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Loader2, Presentation } from 'lucide-react';

// Presentation Maker. A brief in, a deck out: the slides are shown here, and the download builds the
// same deck as a PDF in the browser so nothing is uploaded anywhere else.

interface Slide {
  title: string;
  bullets: string[];
  notes: string;
}

interface Deck {
  title: string;
  subtitle: string;
  slides: Slide[];
  dropped: number;
}

interface Props {
  isDark: boolean;
  ar: boolean;
}

const DeckPanel: React.FC<Props> = ({ isDark, ar }) => {
  const [brief, setBrief] = useState('');
  const [slides, setSlides] = useState(8);
  const [busy, setBusy] = useState(false);
  const [deck, setDeck] = useState<Deck | null>(null);
  const [at, setAt] = useState(0);
  const [error, setError] = useState('');
  const [canExport, setCanExport] = useState(true);

  const card = isDark ? 'bg-neutral-900 border-neutral-800' : 'bg-white border-neutral-200';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const field =
    'w-full rounded-2xl border px-4 py-3 text-[14px] outline-none ' +
    (isDark ? 'bg-neutral-950 border-neutral-800 text-neutral-100' : 'bg-white border-neutral-200 text-neutral-900');

  const run = async () => {
    const q = brief.trim();
    if (q.length < 6 || busy) return;
    setBusy(true);
    setError('');
    setDeck(null);
    setAt(0);
    try {
      const res = await fetch('/api/deck/make', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ brief: q, slides }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || (ar ? 'مفيش رد.' : 'Nothing came back.'));
      setDeck(data.deck as Deck);
      setCanExport(data.canExportPdf !== false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  // The PDF is built here, from the deck on screen, so the file is exactly what he is looking at.
  const download = async () => {
    if (!deck) return;
    const { deckToPdf } = await import('../server/deckPdf');
    const bytes = deckToPdf(deck);
    const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = (deck.title || 'deck').replace(/[^\w\u0600-\u06FF -]+/g, '').trim().slice(0, 60) + '.pdf';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const slide = deck?.slides[at];

  return (
    <div className="max-w-3xl mx-auto w-full space-y-4">
      <div className={'rounded-2xl border p-4 ' + card}>
        <div className="flex items-center gap-2 mb-3">
          <Presentation className={'w-4 h-4 ' + muted} />
          <h2 className="text-[15px] font-semibold">{ar ? 'صانع العروض' : 'Presentation Maker'}</h2>
        </div>
        <textarea
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
          rows={3}
          placeholder={ar ? 'موضوع العرض: مثلاً خطة تسويق لمطعم جديد في القاهرة' : 'What is the deck about? For example: a launch plan for a new Cairo restaurant'}
          className={field}
        />
        <div className="flex items-center gap-3 mt-3">
          <label className={'text-[13px] ' + muted}>{ar ? 'عدد الشرائح' : 'Slides'}</label>
          <input
            type="range"
            min={4}
            max={14}
            value={slides}
            onChange={(e) => setSlides(Number(e.target.value))}
            className="flex-1"
          />
          <span className={'text-[13px] tabular-nums ' + muted}>{slides}</span>
        </div>
        <button
          onClick={run}
          disabled={busy || brief.trim().length < 6}
          className="mt-3 inline-flex items-center gap-2 rounded-full bg-indigo-600 px-4 py-2 text-[14px] font-medium text-white disabled:opacity-50"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Presentation className="w-4 h-4" />}
          {busy ? (ar ? 'بيجهّز...' : 'Building...') : ar ? 'اعمل العرض' : 'Build the deck'}
        </button>
        {error ? <p className="mt-3 text-[13px] text-red-500">{error}</p> : null}
      </div>

      {deck ? (
        <div className={'rounded-2xl border overflow-hidden ' + card}>
          <div className={'px-4 py-3 border-b ' + (isDark ? 'border-neutral-800' : 'border-neutral-200')}>
            <p className="text-[15px] font-semibold">{deck.title}</p>
            {deck.subtitle ? <p className={'text-[13px] ' + muted}>{deck.subtitle}</p> : null}
          </div>

          {/* The slide itself, in the same 16:9 shape the PDF uses. */}
          <div className="p-4">
            <div className="aspect-[16/9] w-full rounded-xl bg-neutral-950 text-neutral-100 p-6 flex flex-col">
              {at === 0 ? (
                <div className="m-auto text-center">
                  <p className="text-[22px] font-semibold leading-tight">{deck.title}</p>
                  {deck.subtitle ? <p className="mt-2 text-[13px] text-neutral-400">{deck.subtitle}</p> : null}
                </div>
              ) : (
                <>
                  <p className="text-[18px] font-semibold leading-snug">{slide?.title}</p>
                  <ul className="mt-3 space-y-2">
                    {slide?.bullets.map((b, i) => (
                      <li key={i} className="text-[13px] text-neutral-200 flex gap-2">
                        <span className="mt-[7px] w-1.5 h-1.5 rounded-full bg-indigo-400 shrink-0" />
                        <span>{b}</span>
                      </li>
                    ))}
                  </ul>
                  <span className="mt-auto self-end text-[11px] text-neutral-500">{at}</span>
                </>
              )}
            </div>
            {slide?.notes ? (
              <p className={'mt-3 text-[12px] leading-relaxed ' + muted}>
                <span className="font-semibold">{ar ? 'كلام تقوله: ' : 'Say: '}</span>
                {slide.notes}
              </p>
            ) : null}
          </div>

          <div className={'flex items-center gap-2 px-4 py-3 border-t ' + (isDark ? 'border-neutral-800' : 'border-neutral-200')}>
            <button
              onClick={() => setAt((n) => Math.max(0, n - 1))}
              disabled={at === 0}
              className="p-2 rounded-full border disabled:opacity-40"
              aria-label={ar ? 'السابق' : 'Previous'}
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className={'text-[13px] tabular-nums ' + muted}>
              {at} / {deck.slides.length}
            </span>
            <button
              onClick={() => setAt((n) => Math.min(deck.slides.length, n + 1))}
              disabled={at === deck.slides.length}
              className="p-2 rounded-full border disabled:opacity-40"
              aria-label={ar ? 'التالي' : 'Next'}
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <div className="flex-1" />
            {canExport ? (
              <button
                onClick={download}
                className="inline-flex items-center gap-2 rounded-full border px-3 py-2 text-[13px] font-medium"
              >
                <Download className="w-4 h-4" />
                {ar ? 'نزّل PDF' : 'Download PDF'}
              </button>
            ) : (
              <span className={'text-[12px] ' + muted}>
                {ar ? 'التنزيل مش متاح للعروض العربي لسه' : 'Download is not available for Arabic decks yet'}
              </span>
            )}
          </div>
          {deck.dropped > 0 ? (
            <p className={'px-4 pb-3 text-[12px] ' + muted}>
              {ar
                ? `اتشالت ${deck.dropped} شريحة لأنها كانت فاضية.`
                : `${deck.dropped} slide${deck.dropped > 1 ? 's' : ''} dropped because there was nothing on them.`}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

export default DeckPanel;
