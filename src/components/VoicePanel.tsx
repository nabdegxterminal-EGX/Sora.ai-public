import React, { useEffect, useRef, useState } from 'react';
import { AudioLines, Copy, Download, Mic, Square, Volume2 } from 'lucide-react';

interface Props {
  isDark: boolean;
  ar: boolean;
}

/** What the server says when it refuses: a plain line, never a vendor name. */
async function refusal(res: Response, ar: boolean): Promise<string> {
  const data = await res.json().catch(() => ({} as { error?: string }));
  const line = typeof data.error === 'string' && data.error.trim() ? data.error : '';
  if (line) return line;
  return ar ? 'الصوت مش متاح دلوقتي.' : 'Voice is not available right now.';
}

const MAX_CHARS = 600;
const MAX_SECONDS = 60;

/**
 * The voice half of Studio: hear a line read out, and turn a recording into text.
 *
 * Speech out takes the words in the box and plays them back; Arabic text gets the Arabic voice,
 * anything else the English one, and the server decides which. Speech in records from the mic (or
 * takes a file) and shows what was said. Nothing here says which service does the work.
 */
export default function VoicePanel({ isDark, ar }: Props) {
  const card = isDark ? 'bg-[#131313] border-[#262626]' : 'bg-white border-neutral-200';
  const muted = isDark ? 'text-neutral-400' : 'text-neutral-500';
  const field = isDark
    ? 'bg-[#0d0d0d] border-[#262626] text-neutral-100 placeholder:text-neutral-500'
    : 'bg-neutral-50 border-neutral-200 text-neutral-900 placeholder:text-neutral-400';
  const primary =
    'px-4 py-2 rounded-full text-[13px] font-medium transition-colors cursor-pointer bg-slate-900 dark:bg-white text-white dark:text-black disabled:opacity-40 disabled:cursor-not-allowed';

  const [text, setText] = useState('');
  const [reading, setReading] = useState(false);
  const [audio, setAudio] = useState<{ url: string; lang: 'ar' | 'en'; text: string } | null>(null);
  const [note, setNote] = useState('');

  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [writing, setWriting] = useState(false);
  const [transcript, setTranscript] = useState('');

  const recRef = useRef<{ rec: MediaRecorder; chunks: Blob[]; stream: MediaStream } | null>(null);
  const tickRef = useRef<number | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!note) return;
    const t = window.setTimeout(() => setNote(''), 4000);
    return () => window.clearTimeout(t);
  }, [note]);

  // The player holds a blob URL; it has to be released when it is replaced or the screen closes.
  useEffect(() => () => {
    if (audio?.url) URL.revokeObjectURL(audio.url);
  }, [audio?.url]);

  useEffect(() => () => {
    if (tickRef.current) window.clearInterval(tickRef.current);
    const live = recRef.current;
    if (live) {
      try { live.rec.stop(); } catch { /* already stopped */ }
      live.stream.getTracks().forEach((t) => t.stop());
    }
  }, []);

  const readAloud = async (line: string) => {
    const trimmed = line.trim();
    if (!trimmed || reading) return;
    setReading(true);
    setNote('');
    try {
      const res = await fetch('/api/speech/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ text: trimmed }),
      });
      if (!res.ok) {
        setNote(await refusal(res, ar));
      } else {
        const blob = await res.blob();
        const lang = (res.headers.get('X-Speech-Lang') === 'ar' ? 'ar' : 'en') as 'ar' | 'en';
        setAudio((prev) => {
          if (prev?.url) URL.revokeObjectURL(prev.url);
          return { url: URL.createObjectURL(blob), lang, text: trimmed };
        });
      }
    } catch {
      setNote(ar ? 'مفيش اتصال بالسيرفر' : 'Could not reach the server');
    }
    setReading(false);
  };

  const downloadAudio = () => {
    if (!audio) return;
    const a = document.createElement('a');
    a.href = audio.url;
    a.download = 'sora-voice-' + audio.lang + '.wav';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setNote(ar ? 'اتنزل' : 'Downloaded');
  };

  const transcribe = async (blob: Blob) => {
    if (!blob.size) {
      setNote(ar ? 'التسجيل فاضي' : 'That recording was empty');
      return;
    }
    setWriting(true);
    setNote('');
    try {
      const res = await fetch('/api/speech/stt', {
        method: 'POST',
        headers: { 'Content-Type': blob.type || 'audio/webm' },
        credentials: 'same-origin',
        body: blob,
      });
      const data = await res.json().catch(() => ({} as { text?: string; error?: string }));
      if (!res.ok || !data.text) {
        setNote(typeof data.error === 'string' && data.error ? data.error : (ar ? 'مش قادر أسمع الكلام ده' : 'Could not make that out'));
      } else {
        setTranscript(String(data.text));
      }
    } catch {
      setNote(ar ? 'مفيش اتصال بالسيرفر' : 'Could not reach the server');
    }
    setWriting(false);
  };

  const stopRecording = () => {
    const live = recRef.current;
    if (!live) return;
    if (tickRef.current) {
      window.clearInterval(tickRef.current);
      tickRef.current = null;
    }
    setRecording(false);
    try { live.rec.stop(); } catch { /* already stopped */ }
  };

  const startRecording = async () => {
    if (recording) {
      stopRecording();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setNote(ar ? 'الجهاز ده مش بيسجل صوت. اختار ملف صوتي بدل كده.' : 'This device cannot record. Pick an audio file instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        recRef.current = null;
        void transcribe(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
      };
      recRef.current = { rec, chunks, stream };
      rec.start();
      setSeconds(0);
      setRecording(true);
      setNote('');
      tickRef.current = window.setInterval(() => {
        setSeconds((s) => {
          if (s + 1 >= MAX_SECONDS) {
            stopRecording();
            return MAX_SECONDS;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      setNote(ar ? 'محتاج إذن المايك عشان أسجل' : 'I need the microphone permission to record');
    }
  };

  const pickFile = () => fileRef.current?.click();

  const clock = (s: number) => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');

  return (
    <div className="space-y-3 pt-1">
      {/* Hear it */}
      <section className={'rounded-2xl border p-4 ' + card}>
        <div className="flex items-center gap-2">
          <Volume2 className={'w-4 h-4 ' + muted} />
          <p className="text-[14px] font-medium">{ar ? 'اسمعها' : 'Hear it'}</p>
        </div>
        <p className={'mt-1 text-[12.5px] leading-relaxed ' + muted}>
          {ar
            ? 'اكتب أو الصق الكلام، وهتلاقيه بيتقرا بصوت عربي لو الكلام عربي، وإنجليزي لو إنجليزي.'
            : 'Type or paste a line and hear it read out. Arabic text gets an Arabic voice, anything else English.'}
        </p>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, MAX_CHARS))}
          rows={3}
          dir="auto"
          placeholder={ar ? 'اكتب حاجة تسمعها…' : 'Write something to hear…'}
          className={'mt-3 w-full resize-none rounded-xl border px-3 py-2 text-[14px] leading-6 outline-none ' + field}
        />
        <div className="mt-2 flex items-center gap-2">
          <button
            type="button"
            onClick={() => void readAloud(text)}
            disabled={!text.trim() || reading}
            className={primary}
          >
            {reading ? (ar ? 'بيتقرا…' : 'Reading…') : (ar ? 'اقراها بصوت عالي' : 'Read it aloud')}
          </button>
          <span className={'text-[11px] ' + muted}>{text.length}/{MAX_CHARS}</span>
        </div>

        {audio && (
          <div className={'mt-3 rounded-xl border p-3 ' + (isDark ? 'border-[#262626] bg-[#0d0d0d]' : 'border-neutral-200 bg-neutral-50')}>
            <audio src={audio.url} controls autoPlay className="w-full" />
            <div className="mt-2 flex items-center gap-2">
              <p className={'flex-1 text-[11.5px] ' + muted}>
                {audio.lang === 'ar' ? (ar ? 'صوت عربي' : 'Arabic voice') : (ar ? 'صوت إنجليزي' : 'English voice')}
              </p>
              <button
                type="button"
                onClick={downloadAudio}
                className={'flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[12px] cursor-pointer ' + card}
              >
                <Download className="w-3.5 h-3.5" />
                {ar ? 'نزّل الصوت' : 'Download'}
              </button>
            </div>
            <p className={'mt-2 text-[11.5px] leading-relaxed line-clamp-2 ' + muted}>{audio.text}</p>
          </div>
        )}
      </section>

      {/* Write it */}
      <section className={'rounded-2xl border p-4 ' + card}>
        <div className="flex items-center gap-2">
          <AudioLines className={'w-4 h-4 ' + muted} />
          <p className="text-[14px] font-medium">{ar ? 'حوّلها لكلام مكتوب' : 'Turn speech into text'}</p>
        </div>
        <p className={'mt-1 text-[12.5px] leading-relaxed ' + muted}>
          {ar
            ? 'سجّل من المايك أو اختار ملف صوتي، وهتلاقي اللي اتقال مكتوب تحت.'
            : 'Record from the mic or pick an audio file, and what was said appears below as text.'}
        </p>
        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => void startRecording()}
            className={
              'flex items-center gap-1.5 px-4 py-2 rounded-full text-[13px] font-medium cursor-pointer ' +
              (recording ? 'bg-red-600 text-white' : 'bg-slate-900 dark:bg-white text-white dark:text-black')
            }
          >
            {recording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            {recording
              ? (ar ? 'وقف ' + clock(seconds) : 'Stop ' + clock(seconds))
              : (ar ? 'سجّل' : 'Record')}
          </button>
          <button
            type="button"
            onClick={pickFile}
            className={'px-3 py-2 rounded-full border text-[12.5px] cursor-pointer ' + card}
          >
            {ar ? 'اختار ملف' : 'Choose a file'}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void transcribe(f);
            }}
          />
        </div>
        {writing && <p className={'mt-3 text-[12.5px] ' + muted}>{ar ? 'بيكتب اللي اتقال…' : 'Writing down what was said…'}</p>}
        {transcript && (
          <div className={'mt-3 rounded-xl border p-3 ' + (isDark ? 'border-[#262626] bg-[#0d0d0d]' : 'border-neutral-200 bg-neutral-50')}>
            {/* One line at a time, each in its own direction: a mixed Arabic and English note keeps
                every line the right way round instead of dragging the Latin one across. */}
            <div className="space-y-1">
              {transcript.split('\n').filter((line) => line.trim()).map((line, i) => (
                <p key={i} dir="auto" className="text-[13.5px] leading-6 text-start">{line}</p>
              ))}
            </div>
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => { setText(transcript.slice(0, MAX_CHARS)); setNote(ar ? 'بقى في خانة السماع' : 'Moved up to the box above'); }}
                className={'px-3 py-1.5 rounded-full border text-[12px] cursor-pointer ' + card}
              >
                {ar ? 'اقراها بصوت عالي' : 'Read this aloud'}
              </button>
              <button
                type="button"
                onClick={() => { void navigator.clipboard?.writeText(transcript); setNote(ar ? 'اتنسخ' : 'Copied'); }}
                className={'flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[12px] cursor-pointer ' + card}
              >
                <Copy className="w-3.5 h-3.5" />
                {ar ? 'انسخ' : 'Copy'}
              </button>
            </div>
          </div>
        )}
      </section>

      {note && <p className={'text-center text-[11.5px] ' + muted}>{note}</p>}
    </div>
  );
}
