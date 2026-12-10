import React, { useEffect, useState } from 'react';
import { NovaAsterisk } from './NovaAsterisk';
import { brandFromModel } from '../lib/agentBrand';
import { Copy, Check, Play, Download, Share2, Terminal, Sparkles, RotateCcw, Volume2, Square, FileText, ImageDown } from 'lucide-react';
import { AttachmentList, shareFile, type ChatAttachment } from './AttachmentTray';
import { exportChatAsPdf, renderChatImage, downloadBlob } from '../lib/labs';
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
  video?: { url: string; thumbnail?: string };
  attachments?: ChatAttachment[];
}

interface ConversationViewProps {
  messages: ChatMessage[];
  isLoading: boolean;
  isDark: boolean;
  currentModel?: string;
  onRunCode?: (code: string, language: string) => void;
  onRegenerate?: (assistantMessageId: string) => void;
}

export const ConversationView: React.FC<ConversationViewProps> = ({
  messages,
  isLoading,
  isDark,
  currentModel,
  onRunCode,
  onRegenerate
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
    text.split(/(\*\*[^*\n]+\*\*|`[^`\n]+`)/g).map((seg, i) =>
      seg.length > 4 && seg.startsWith('**') && seg.endsWith('**') ? (
        <strong key={i}>{seg.slice(2, -2)}</strong>
      ) : seg.length > 2 && seg.startsWith('`') && seg.endsWith('`') ? (
        <code key={i} className="px-1 py-0.5 rounded bg-slate-200/70 dark:bg-white/10 font-mono text-[0.85em]">{seg.slice(1, -1)}</code>
      ) : (
        seg
      )
    );
  const renderText = (part: string) =>
    part.split('\n').map((line, i, arr) => {
      const h = /^#{1,3}\s+(.*)$/.exec(line);
      return (
        <React.Fragment key={i}>
          {h ? <strong>{renderInline(h[1])}</strong> : renderInline(line)}
          {i < arr.length - 1 ? '\n' : null}
        </React.Fragment>
      );
    });

  const renderMessageContent = (msg: ChatMessage) => {
    let content = msg.content;
    // A reply that is still streaming can stop inside a code block: close it so it already looks like code.
    if ((content.match(/```/g) || []).length % 2 === 1) content += '\n```';
    const parts = content.split(/(```[\s\S]*?```)/g);

    return parts.map((part, idx) => {
      if (part.startsWith('```') && part.endsWith('```')) {
        const firstLineEnd = part.indexOf('\n');
        const lang = part.slice(3, firstLineEnd).trim() || 'python';
        const code = part.slice(firstLineEnd + 1, -3).trim();
        const blockId = `${msg.id}-${idx}`;

        return (
          <div key={idx} className="my-3 rounded-2xl overflow-hidden border border-neutral-800 bg-[#0d0d0d] font-mono text-xs shadow-xl">
            {/* Code Header */}
            <div className="bg-neutral-900/90 px-4 py-2 border-b border-neutral-800 flex items-center justify-between text-neutral-400">
              <span className="text-[11px] font-bold uppercase text-red-400">{lang}</span>
              <div className="flex items-center gap-2">
                {onRunCode && (
                  <button
                    onClick={() => onRunCode(code, lang)}
                    className="px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-white flex items-center gap-1 transition-colors"
                  >
                    <Play className="w-3 h-3 text-red-400 fill-red-400" />
                    <span>Run</span>
                  </button>
                )}
                <button
                  onClick={() => handleCopy(code, blockId)}
                  className="px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-white flex items-center gap-1 transition-colors"
                >
                  {copiedIndex === blockId ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedIndex === blockId ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  onClick={() => handleDownload(code, lang)}
                  className="p-1 rounded-lg hover:bg-neutral-800 text-neutral-400 hover:text-white transition-colors"
                  title="Download Code"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Code Body with Prism.js Highlighting */}
            <div className="p-4 overflow-x-auto text-neutral-200 leading-relaxed max-h-96">
              <pre className="font-mono text-xs leading-relaxed">
                <code
                  className={`language-${lang}`}
                  dangerouslySetInnerHTML={{ __html: getHighlightedHtml(code, lang) }}
                />
              </pre>
            </div>
          </div>
        );
      }

      return (
        <div key={idx} className="whitespace-pre-wrap leading-relaxed">
          {msg.role === 'assistant' ? renderText(part) : part}
        </div>
      );
    });
  };

  const [exportNote, setExportNote] = useState<string | null>(null);

  const exportPdf = () => {
    const result = exportChatAsPdf(
      messages.map((m) => ({ role: m.role, content: m.content, timestamp: m.timestamp })),
      'Sora chat report'
    );
    if (!result.ok) {
      setExportNote(result.reason || 'Could not open the report.');
      window.setTimeout(() => setExportNote(null), 4000);
    }
  };

  const exportImage = async () => {
    try {
      const blob = await renderChatImage(
        messages.map((m) => ({ role: m.role, content: m.content, timestamp: m.timestamp })),
        'Sora chat'
      );
      const file = new File([blob], 'sora-chat.png', { type: 'image/png' });
      const nav = navigator as any;
      if (nav.canShare && nav.canShare({ files: [file] })) {
        await nav.share({ files: [file], title: 'Sora chat' });
      } else {
        downloadBlob(blob, 'sora-chat.png');
      }
    } catch (err) {
      setExportNote(err instanceof Error ? err.message : 'Could not build the image.');
      window.setTimeout(() => setExportNote(null), 4000);
    }
  };

  return (
    <div className="w-full max-w-4xl mx-auto space-y-6 pb-32 pt-6 px-4">
      {messages.length > 0 && (
        <div className="flex flex-wrap items-center justify-end gap-1.5 -mb-2">
          <button
            type="button"
            onClick={exportPdf}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
            title="Save this chat as a PDF report"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>PDF report</span>
          </button>
          <button
            type="button"
            onClick={exportImage}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
            title="Share this chat as an image"
          >
            <ImageDown className="w-3.5 h-3.5" />
            <span>Share as image</span>
          </button>
        </div>
      )}
      {exportNote && (
        <div className="px-2 text-[11px] text-amber-500 dark:text-amber-400">{exportNote}</div>
      )}
      {messages.map((msg) => (
        <div
          key={msg.id}
          className={`flex gap-3.5 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
        >
          {msg.role === 'assistant' && (
            <div className="shrink-0 mt-1">
              <NovaAsterisk size={26} />
            </div>
          )}

          <div className={`flex-1 ${msg.role === 'user' ? 'max-w-[80%] flex flex-col items-end' : 'max-w-[90%]'}`}>
            <div
              className={`rounded-xl px-4 py-3 text-sm leading-relaxed select-text ${
                msg.role === 'user'
                  ? isDark
                    ? 'bg-slate-800/90 text-slate-100 border border-slate-700/80'
                    : 'bg-slate-200/80 text-slate-900 border border-slate-300/70'
                  : isDark
                    ? 'bg-[#131313] text-slate-200 border border-slate-800/90'
                    : 'bg-white text-slate-800 border border-slate-200'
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
                    <a
                      href={`data:${img.mimeType};base64,${img.data}`}
                      download={`novasec-image-${msg.id}-${i + 1}.png`}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-slate-200 text-xs font-mono transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Download Image</span>
                    </a>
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
            {msg.role === 'assistant' && (
              <div className="mt-1.5 flex items-center gap-1.5 px-1">
                <button
                  type="button"
                  onClick={() => handleCopyWhole(msg.content, `whole-${msg.id}`)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                  title="Copy reply"
                >
                  {copiedIndex === `whole-${msg.id}` ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedIndex === `whole-${msg.id}` ? 'Copied' : 'Copy'}</span>
                </button>
                {onRegenerate && (
                  <button
                    type="button"
                    onClick={() => onRegenerate(msg.id)}
                    disabled={isLoading}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70 disabled:opacity-40 transition-colors cursor-pointer"
                    title="Regenerate reply"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Regenerate</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => toggleSpeak(msg)}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
                  title={speakingId === msg.id ? 'Stop' : 'Listen'}
                >
                  {speakingId === msg.id ? <Square className="w-3.5 h-3.5 text-red-500" /> : <Volume2 className="w-3.5 h-3.5" />}
                  <span>{speakingId === msg.id ? 'Stop' : 'Listen'}</span>
                </button>
              </div>
            )}

          </div>
        </div>
      ))}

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
