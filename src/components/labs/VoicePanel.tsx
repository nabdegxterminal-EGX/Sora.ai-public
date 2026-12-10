import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneCall, Volume2 } from 'lucide-react';
import { PanelTitle, T, btn, card, ErrorLine, hint, label } from './ui';

// Voice call: talk, it answers out loud, then it listens again.
export const VoicePanel: React.FC = () => {
  const [active, setActive] = useState(false);
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const [reply, setReply] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<Array<{ role: 'you' | 'sora'; text: string }>>([]);

  const recognitionRef = useRef<any>(null);
  const activeRef = useRef(false);
  const historyRef = useRef<Array<{ role: 'user' | 'assistant'; content: string }>>([]);

  const speechSupported = typeof window !== 'undefined' && !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
  const synthSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const speak = (text: string) =>
    new Promise<void>((resolve) => {
      if (!synthSupported) {
        resolve();
        return;
      }
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text.slice(0, 1200));
        const arabic = /[\u0600-\u06FF]/.test(text);
        utter.lang = arabic ? 'ar-EG' : 'en-US';
        utter.rate = 1.02;
        utter.onend = () => resolve();
        utter.onerror = () => resolve();
        window.speechSynthesis.speak(utter);
      } catch {
        resolve();
      }
    });

  const listenOnce = () => {
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!Ctor) return;
    const recognition = new Ctor();
    recognition.lang = /(?:^|;\s*)lang=ar/.test(document.cookie) ? 'ar-EG' : 'en-US';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    recognition.onstart = () => setListening(true);
    recognition.onend = () => {
      setListening(false);
      if (activeRef.current) window.setTimeout(() => listenOnce(), 400);
    };
    recognition.onerror = (event: any) => {
      setListening(false);
      if (event?.error === 'not-allowed' || event?.error === 'service-not-allowed') {
        setError(T('Microphone permission was refused. Allow it in the browser and start again.', 'المتصفح رفض المايك. اسمحله وابدأ تاني.'));
        stopCall();
      }
    };
    recognition.onresult = async (event: any) => {
      let finalText = '';
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) finalText += result[0].transcript;
        else interim += result[0].transcript;
      }
      setHeard(finalText || interim);
      if (!finalText.trim()) return;
      recognition.stop();
      await handleUtterance(finalText.trim());
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      /* already running */
    }
  };

  const handleUtterance = async (text: string) => {
    setBusy(true);
    setError('');
    setLog((prev) => [...prev, { role: 'you', text }]);
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text + '\n\n(Answer in two or three short spoken sentences. No markdown, no code blocks.)',
          history: historyRef.current.slice(-8),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.reply) throw new Error(data.error || 'No answer came back.');
      const answer = String(data.reply);
      setReply(answer);
      setLog((prev) => [...prev, { role: 'sora', text: answer }]);
      const turn: Array<{ role: 'user' | 'assistant'; content: string }> = [
        { role: 'user', content: text },
        { role: 'assistant', content: answer },
      ];
      historyRef.current = [...historyRef.current, ...turn].slice(-16);
      await speak(answer);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The answer failed.');
    } finally {
      setBusy(false);
    }
  };

  const startCall = () => {
    if (!speechSupported) {
      setError(T('This browser cannot listen. Use Chrome or Edge on Android or desktop.', 'المتصفح ده مش بيدعم الاستماع. استخدم Chrome على أندرويد أو الكمبيوتر.'));
      return;
    }
    setError('');
    setActive(true);
    activeRef.current = true;
    setLog([]);
    setReply('');
    listenOnce();
  };

  const stopCall = () => {
    activeRef.current = false;
    setActive(false);
    setListening(false);
    try {
      recognitionRef.current?.stop();
    } catch {
      /* ignore */
    }
    try {
      window.speechSynthesis?.cancel();
    } catch {
      /* ignore */
    }
  };

  useEffect(() => () => stopCall(), []);

  return (
    <div className="space-y-3">
      <div className={card}>
        <PanelTitle
          title={T('Voice call', 'مكالمة صوتية')}
          subtitle={T(
            'Talk to Sora and hear the answer. Works in Chrome; the microphone stays on only while the call is open.',
            'اتكلم مع سورا واسمع الرد. شغال في Chrome؛ المايك شغال بس وقت المكالمة.',
          )}
        />

        <div className="flex flex-col items-center gap-3 py-3">
          <button
            type="button"
            onClick={active ? stopCall : startCall}
            className={
              'w-24 h-24 rounded-full flex items-center justify-center transition-all cursor-pointer border ' +
              (active
                ? 'bg-red-600/20 border-red-500/60 text-red-500 shadow-[0_0_0_8px_rgba(239,68,68,0.08)]'
                : 'bg-slate-100 dark:bg-neutral-800 border-slate-300 dark:border-neutral-700 text-slate-700 dark:text-neutral-200 hover:bg-slate-200 dark:hover:bg-neutral-700')
            }
            aria-label={active ? T('End call', 'إنهاء المكالمة') : T('Start call', 'ابدأ المكالمة')}
          >
            {active ? <MicOff className="w-8 h-8" /> : <PhoneCall className="w-8 h-8" />}
          </button>
          <div className={label + ' inline-flex items-center gap-1'}>
            {listening ? <Mic className="w-3 h-3 text-red-500 animate-pulse" /> : <Volume2 className="w-3 h-3" />}
            {busy ? T('thinking…', 'بيفكر…') : listening ? T('listening', 'بيسمع') : active ? T('in call', 'في مكالمة') : T('tap to call', 'اضغط للمكالمة')}
          </div>
          {heard ? <p className={hint} dir="auto">“{heard}”</p> : null}
        </div>

        <ErrorLine text={error} />
        {!speechSupported ? (
          <p className={hint}>{T('Speech input is not available in this browser.', 'إدخال الصوت مش متاح في المتصفح ده.')}</p>
        ) : null}
      </div>

      {log.length ? (
        <div className={card}>
          <div className={label}>{T('Call transcript', 'نص المكالمة')}</div>
          <div className="mt-2 space-y-2">
            {log.map((entry, i) => (
              <div key={i} className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-black/30 px-3 py-2">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-neutral-400">
                  {entry.role === 'you' ? T('You', 'انت') : 'Sora'}
                </div>
                <p className="mt-1 text-[12px] leading-relaxed text-slate-800 dark:text-neutral-200" dir="auto">{entry.text}</p>
              </div>
            ))}
          </div>
          <button type="button" className={btn + ' mt-3'} onClick={() => speak(reply)} disabled={!reply}>
            <Volume2 className="w-3 h-3 inline me-1" /> {T('Repeat the last answer', 'عيد آخر رد')}
          </button>
        </div>
      ) : null}
    </div>
  );
};
