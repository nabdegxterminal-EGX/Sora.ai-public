import React, { useEffect, useState } from 'react';
import { brandFromModel } from '../lib/agentBrand';
import { langIsAr } from '../lib/appI18n';
import { Copy, Check, Play, Download, Share2, Terminal, FileText, Sparkles, RotateCcw, Volume2, Square , CornerDownLeft } from 'lucide-react';
import { AttachmentList, shareFile, downloadHref, type ChatAttachment } from './AttachmentTray';
import Prism from 'prismjs';
import 'prismjs/components/prism-python';
import 'prismjs/components/prism-bash';
import 'prismjs/components/prism-c';
import 'prismjs/components/prism-cpp';
import 'prismjs/components/prism-typescript';
import 'prismjs/components/prism-javascript';
import 'prismjs/components/prism-json';
import 'prismjs/components/prism-sql';
import 'prismjs/components/prism-yaml';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  codeBlocks?: Array<{
    language: string;
    code: string;
    title?: string;
  }>;
  timestamp: string;
  model?: string;
  provider?: string;
  latencyMs?: number;
  images?: Array<{ mimeType: string; data: string }>;
  /** The expanded prompt the picture was actually generated from, shown under it as a card. */
  imagePrompt?: string;
  video?: { url: string; thumbnail?: string };
  attachments?: ChatAttachment[];
  sources?: Array<{ n: number; title: string; url: string }>;
}

interface ConversationViewProps {
  messages: ChatMessage[];
  isLoading: boolean;
  isDark: boolean;
  currentModel?: string;
  onRunCode?: (code: string, language: string) => void;
  onRegenerate?: (assistantMessageId: string) => void;
  onSuggestion?: (text: string) => void;
  // Height of the fixed composer overlaying the bottom of the screen; the
  // conversation reserves this much space so nothing hides behind it.
  bottomInset?: number;
}

/** Clipboard write that survives a browser without the async API (some in-app webviews). */
const copyText = async (text: string): Promise<boolean> => {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy path below.
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
};

export const ConversationView: React.FC<ConversationViewProps> = ({
  messages,
  isLoading,
  isDark,
  currentModel,
  onRunCode,
  onRegenerate,
  onSuggestion,
  bottomInset = 0
}) => {
  const [copiedIndex, setCopiedIndex] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);

  const stopSpeaking = () => {
    try { window.speechSynthesis?.cancel(); } catch {}
    setSpeakingId(null);
  };

  const toggleSpeak = (msg: ChatMessage) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speakingId === msg.id) { stopSpeaking(); return; }
    stopSpeaking();
    // Strip code fences and markdown so it reads naturally
    const plain = msg.content
      .replace(/```[\s\S]*?```/g, ' code block ')
      .replace(/[*_`#>~-]/g, '')
      .trim();
    if (!plain) return;
    const utter = new SpeechSynthesisUtterance(plain.slice(0, 4000));
    utter.lang = /[\u0600-\u06FF]/.test(plain) ? 'ar-EG' : 'en-US';
    utter.rate = 1;
    utter.onend = () => setSpeakingId(prev => (prev === msg.id ? null : prev));
    utter.onerror = () => setSpeakingId(prev => (prev === msg.id ? null : prev));
    setSpeakingId(msg.id);
    window.speechSynthesis.speak(utter);
  };

  useEffect(() => () => { try { window.speechSynthesis?.cancel(); } catch {} }, []);

  const [shareNote, setShareNote] = useState<string | null>(null);

  const handleShareImage = async (base64: string, mimeType: string, name: string) => {
    const result = await shareFile({
      dataUrl: `data:${mimeType};base64,${base64}`,
      name,
      mimeType,
      title: name
    });
    if (result === 'downloaded') {
      setShareNote('Sharing is not available here, so the image was downloaded instead.');
      window.setTimeout(() => setShareNote(null), 2500);
    }
  };

  const handleCopy = (code: string, id: string) => {
    navigator.clipboard.writeText(code);
    setCopiedIndex(id);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  const handleCopyWhole = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(id);
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  const handleDownload = (code: string, language: string, title?: string) => {
    const ext = language === 'python' ? 'py' : language === 'sql' ? 'sql' : 'ts';
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${title || 'nova_code'}.${ext}`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const getHighlightedHtml = (rawCode: string, language: string) => {
    const norm = (language || '').toLowerCase().trim();
    const grammar =
      Prism.languages[norm] ||
      (norm === 'py' || norm === 'python3' ? Prism.languages.python : null) ||
      (norm === 'js' || norm === 'jsx' ? Prism.languages.javascript : null) ||
      (norm === 'ts' || norm === 'tsx' ? Prism.languages.typescript : null) ||
      (norm === 'sh' || norm === 'shell' || norm === 'zsh' ? Prism.languages.bash : null) ||
      (norm === 'c++' ? Prism.languages.cpp : null) ||
      Prism.languages.python;

    if (grammar) {
      try {
        return Prism.highlight(rawCode, grammar, norm);
      } catch {
        // fallback
      }
    }
    return rawCode
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  };

  // Helper to parse markdown codeblocks if raw text has them
  // Light formatting for replies: **bold**, `code` and # headings. User messages stay as typed.
  const renderInline = (text: string) =>
    text.split(/(\*\*[^*\n]+\*\*|\*[^*\n]+\*|_[^_\n]+_|`[^`\n]+`)/g).map((seg, i) =>
      seg.length > 4 && seg.startsWith('**') && seg.endsWith('**') ? (
        <strong key={i}>{seg.slice(2, -2)}</strong>
      ) : seg.length > 2 && seg.startsWith('*') && seg.endsWith('*') ? (
        <em key={i}>{seg.slice(1, -1)}</em>
      ) : seg.length > 2 && seg.startsWith('_') && seg.endsWith('_') ? (
        <em key={i}>{seg.slice(1, -1)}</em>
      ) : seg.length > 2 && seg.startsWith('`') && seg.endsWith('`') ? (
        <code key={i} className="px-1 py-0.5 rounded bg-slate-200/70 dark:bg-white/10 font-mono text-[0.85em]">{seg.slice(1, -1)}</code>
      ) : (
        // Anything the model marked up but we did not turn into an element is shown as plain words.
        seg.replace(/\*\*|[*_]{1,2}/g, '')
      )
    );
  const renderText = (part: string) =>
    part.split('\n').map((line, i, arr) => {
      const h = /^\s*#{1,6}\s+(.*)$/.exec(line);
      const b = /^(\s*)[*\-+]\s+(.*)$/.exec(line);
      const n = /^(\s*)(\d{1,2})[.)]\s+(.*)$/.exec(line);
      return (
        <React.Fragment key={i}>
          {h ? (
            <strong className="text-[1.08em]">{renderInline(h[1])}</strong>
          ) : b ? (
            <span className="inline-flex gap-2 align-top">
              <span aria-hidden>•</span>
              <span>{renderInline(b[2])}</span>
            </span>
          ) : n ? (
            <span className="inline-flex gap-2 align-top">
              <span>{n[2]}.</span>
              <span>{renderInline(n[3])}</span>
            </span>
          ) : (
            renderInline(line)
          )}
          {i < arr.length - 1 ? '\n' : null}
        </React.Fragment>
      );
    });

  /** A fenced block is prose when its tag says so, or when it reads like words rather than code. */
  const isProseBlock = (lang: string, body: string): boolean => {
    const tag = lang.trim().toLowerCase();
    if (tag.startsWith('prompt') || tag === 'برومبت' || tag === 'text' || tag === 'txt') return true;
    if (tag && !['md', 'markdown', ''].includes(tag)) return false;
    const codeish = (body.match(/[{};=<>]/g) || []).length;
    const words = body.split(/\s+/).filter(Boolean).length;
    return words > 12 && codeish / Math.max(1, body.length) < 0.02;
  };

  /** Copies the block exactly as written: every line, no markers, no trimming of the middle. */
  const handleCopyBlock = async (text: string, blockId: string) => {
    const ok = await copyText(text);
    if (!ok) return;
    setCopiedIndex(blockId);
    window.setTimeout(() => setCopiedIndex((cur) => (cur === blockId ? null : cur)), 1600);
  };

  const handleShareBlock = async (text: string, blockId: string) => {
    const nav = navigator as Navigator & { share?: (data: { text: string }) => Promise<void> };
    if (nav.share) {
      try {
        await nav.share({ text });
        return;
      } catch {
        // The user dismissed the share sheet; nothing else to do.
        return;
      }
    }
    await handleCopyBlock(text, blockId);
  };

  const renderMessageContent = (msg: ChatMessage) => {
    let content = msg.content;
    // A reply that is still streaming can stop inside a code block: close it so it already looks like code.
    if ((content.match(/```/g) || []).length % 2 === 1) content += '\n```';
    const parts = content.split(/(```[\s\S]*?```)/g);

    return parts.map((part, idx) => {
      if (part.startsWith('```') && part.endsWith('```')) {
        const firstLineEnd = part.indexOf('\n');
        const lang = part.slice(3, firstLineEnd).trim();
        // The block keeps every character between the fences: copy is the whole point of the card.
        const body = part.slice(firstLineEnd + 1, -3).replace(/\n$/, '');
        const blockId = `${msg.id}-${idx}`;
        const prose = isProseBlock(lang, body);
        const label = prose ? (lang.toLowerCase().startsWith('prompt') || lang === 'برومبت' ? 'برومبت' : 'الكتابة') : 'كود';

        return (
          <div key={idx} className="my-4">
            {/* Label row: what this block is, then the two controls that act on it. */}
            <div className="flex items-center justify-between px-1 pb-1.5">
              <div className="flex items-center gap-1">
                <button
                  onClick={() => handleCopyBlock(body, blockId)}
                  className="flex items-center gap-1 px-2 py-1 rounded-lg text-neutral-500 dark:text-neutral-400 hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                  aria-label={langIsAr() ? 'انسخ الكل' : 'Copy all'}
                >
                  {copiedIndex === blockId ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  <span className="text-[11px]">{copiedIndex === blockId ? (langIsAr() ? 'اتنسخ' : 'Copied') : (langIsAr() ? 'انسخ' : 'Copy')}</span>
                </button>
                <button
                  onClick={() => handleShareBlock(body, blockId)}
                  className="p-1.5 rounded-lg text-neutral-500 dark:text-neutral-400 hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                  aria-label={langIsAr() ? 'شارك' : 'Share'}
                >
                  <Share2 className="w-3.5 h-3.5" />
                </button>
                {!prose && onRunCode && (
                  <button
                    onClick={() => onRunCode(body, lang || 'python')}
                    className="flex items-center gap-1 px-2 py-1 rounded-lg text-neutral-500 dark:text-neutral-400 hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                  >
                    <Play className="w-3 h-3" />
                    <span className="text-[11px]">{langIsAr() ? 'شغل' : 'Run'}</span>
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                <span>{label}</span>
                {prose ? <FileText className="w-3.5 h-3.5" /> : <Terminal className="w-3.5 h-3.5" />}
              </div>
            </div>

            <div className={`rounded-2xl border overflow-hidden ${isDark ? 'border-neutral-800 bg-[#0d0d0d]' : 'border-neutral-200 bg-white'}`}>
              {prose ? (
                // A prompt is read, not executed: wrapped prose, never a monospaced scroll box.
                <div dir="auto" className="p-4 whitespace-pre-wrap break-words text-[14px] leading-relaxed text-neutral-800 dark:text-neutral-100">
                  {body}
                </div>
              ) : (
                <div dir="ltr" className="overflow-x-auto">
                  <pre className="p-4 font-mono text-xs leading-relaxed text-neutral-200 text-left">
                    <code
                      className={`language-${lang || 'text'}`}
                      dangerouslySetInnerHTML={{ __html: getHighlightedHtml(body, lang || 'text') }}
                    />
                  </pre>
                </div>
              )}
            </div>
          </div>
        );
      }

      return (
        <div key={idx} dir="auto" className="whitespace-pre-wrap leading-relaxed">
          {msg.role === 'assistant' ? renderText(part) : part}
        </div>
      );
    });
  };

  return (
    <div
      className="w-full max-w-4xl mx-auto space-y-6 pb-32 pt-6 px-4"
      style={bottomInset ? { paddingBottom: bottomInset + 24 } : undefined}
    >
      {messages.map((msg) => (
        <div
          key={msg.id}
          className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
        >
          <div className={`flex-1 min-w-0 ${msg.role === 'user' ? 'max-w-[80%] flex flex-col items-end' : 'max-w-[90%]'}`}>
            <div
              className={`text-sm leading-relaxed select-text break-words [overflow-wrap:anywhere] ${
                msg.role === 'user'
                  ? `rounded-[18px] px-4 py-3 ${isDark ? 'bg-[#1f1f1f] text-slate-100' : 'bg-[#ececec] text-slate-900'}`
                  : `${isDark ? 'text-slate-200' : 'text-slate-800'}`
              }`}
            >
              {renderMessageContent(msg)}
              {msg.attachments && msg.attachments.length > 0 && (
                <AttachmentList attachments={msg.attachments} isDark={isDark} />
              )}
              {msg.images?.map((img, i) => (
                <div key={i} className="mt-3 space-y-2">
                  <img
                    src={`data:${img.mimeType};base64,${img.data}`}
                    alt="Generated visual"
                    className="rounded-xl max-w-full max-h-[32rem] border border-slate-700/60"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => downloadHref(
                        `data:${img.mimeType};base64,${img.data}`,
                        `sora-image-${msg.id}-${i + 1}.png`
                      )}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-200 text-xs font-mono transition-colors cursor-pointer"
                      title="Download Image"
                      aria-label="Download Image"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download Image</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleShareImage(img.data, img.mimeType, `sora-image-${msg.id}-${i + 1}.png`)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-200 text-xs font-mono transition-colors cursor-pointer"
                      title="Share Image"
                      aria-label="Share Image"
                    >
                      <Share2 className="w-3.5 h-3.5" />
                      <span>Share Image</span>
                    </button>
                  </div>
                </div>
              ))}
              {msg.imagePrompt ? (
                <div className="mt-2">
                  {renderMessageContent({ ...msg, content: '```prompt\n' + msg.imagePrompt + '\n```', images: [], imagePrompt: undefined })}
                </div>
              ) : null}
              {msg.video && (
                <div className="mt-3 space-y-2">
                  <video
                    src={msg.video.url}
                    poster={msg.video.thumbnail}
                    controls
                    playsInline
                    className="rounded-xl max-w-full max-h-[32rem] border border-slate-700/60"
                  />
                  <a
                    href={msg.video.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-200 text-xs font-mono transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download Video</span>
                  </a>
                </div>
              )}
            </div>

            {/* Reply actions: copy, regenerate, listen */}
            {msg.role === 'assistant' && msg.sources && msg.sources.length > 0 && (
              <div className="mb-2 space-y-1.5">
                <div className={'text-[11px] font-medium ' + (isDark ? 'text-neutral-500' : 'text-slate-400')}>
                  {langIsAr() ? 'المصادر' : 'Sources'}
                </div>
                {msg.sources.map((src) => (
                  <a
                    key={src.n}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={'flex items-start gap-1.5 text-[12px] underline decoration-dotted underline-offset-2 hover:no-underline ' + (isDark ? 'text-neutral-400 hover:text-neutral-100' : 'text-slate-500 hover:text-slate-900')}
                  >
                    <span className="shrink-0">[{src.n}]</span>
                    <span className="truncate">{src.title}</span>
                  </a>
                ))}
              </div>
            )}

            {msg.role === 'assistant' && (
              <div className="mt-1.5 flex items-center px-1">
                <button
                  type="button"
                  onClick={() => handleCopyWhole(msg.content, `whole-${msg.id}`)}
                  className="flex-1 inline-flex items-center justify-center py-1 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                  title="Copy reply"
                  aria-label="Copy reply"
                >
                  {copiedIndex === `whole-${msg.id}` ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
                {onRegenerate && (
                  <button
                    type="button"
                    onClick={() => onRegenerate(msg.id)}
                    disabled={isLoading}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70 disabled:opacity-40 transition-colors cursor-pointer"
                    title="Regenerate reply"
                    aria-label="Regenerate reply"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => toggleSpeak(msg)}
                  className="flex-1 inline-flex items-center justify-center py-1 rounded-md text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                  title={speakingId === msg.id ? 'Stop' : 'Listen'}
                  aria-label={speakingId === msg.id ? 'Stop' : 'Listen'}
                >
                  {speakingId === msg.id ? <Square className="w-3.5 h-3.5 text-red-500" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>
              </div>
            )}

          </div>
        </div>
      ))}

      {/* Follow-up suggestions: muted lines with a small arrow at the trailing edge */}
      {!isLoading && onSuggestion && messages.some((m) => m.role === 'assistant') && (
        <div className="space-y-2 pt-1">
          {[
            { label: 'اشرح أكتر', prompt: 'اشرح أكتر' },
            { label: 'اديني مثال', prompt: 'اديني مثال عملي' },
          ].map((sug) => (
            <button
              key={sug.label}
              type="button"
              onClick={() => onSuggestion(sug.prompt)}
              className="w-full flex items-center justify-between gap-2 text-[13px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
            >
              <span className="text-start">{sug.label}</span>
              <CornerDownLeft className="w-3.5 h-3.5 shrink-0 opacity-70" />
            </button>
          ))}
        </div>
      )}

      {shareNote && (
        <div className="px-2 text-[11px] text-amber-500 dark:text-amber-400">{shareNote}</div>
      )}

      {isLoading && (
        <div className="flex gap-3 items-center text-xs font-mono text-slate-400 px-2 py-2">
          <Terminal className="w-4 h-4 text-red-500 animate-pulse" />
          <span>
            Analyzing request via {brandFromModel(currentModel)}...
          </span>
        </div>
      )}
    </div>
  );
};
