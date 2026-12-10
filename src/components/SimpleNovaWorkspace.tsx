import React, { useState } from 'react';
import { synthesizeCode, CodeGenerationResult } from './NovaCodeEngine';
import { 
  Sparkles, 
  Play, 
  Copy, 
  Check, 
  Download, 
  Terminal, 
  BookOpen, 
  Wand2, 
  ShieldCheck, 
  Code2, 
  Flame, 
  History, 
  ArrowRight,
  Zap,
  CheckCircle2
} from 'lucide-react';

export const SimpleNovaWorkspace: React.FC = () => {
  const [prompt, setPrompt] = useState('Build a secure JWT authentication system with password hashing');
  const [language, setLanguage] = useState('typescript');
  const [mode, setMode] = useState<'generate' | 'fix' | 'secure' | 'optimize' | 'convert'>('generate');
  const [isGenerating, setIsGenerating] = useState(false);
  const [currentResult, setCurrentResult] = useState<CodeGenerationResult>(() =>
    synthesizeCode('Build a secure JWT authentication system with password hashing', 'generate', 'typescript')
  );
  const [copied, setCopied] = useState(false);
  const [isRunningTest, setIsRunningTest] = useState(false);
  const [testLogs, setTestLogs] = useState<string[]>(currentResult.outputLog);
  const [history, setHistory] = useState<CodeGenerationResult[]>([currentResult]);

  const quickPrompts = [
    { label: '🔐 JWT Auth System', prompt: 'Build a secure JWT authentication system with password hashing', lang: 'typescript' },
    { label: '⚡ REST API with CRUD', prompt: 'Create an Express REST API with CRUD and validation', lang: 'typescript' },
    { label: '🕷️ Async Web Scraper', prompt: 'Write an asynchronous web scraper with rate limit defense', lang: 'python' },
    { label: '📊 React Dashboard UI', prompt: 'Build a modern responsive analytics dashboard component', lang: 'typescript' },
    { label: '🗄️ SQL Database Schema', prompt: 'Create a production database schema with foreign keys and indexes', lang: 'sql' },
    { label: '🛡️ Sliding Rate Limiter', prompt: 'Build an in-memory sliding window rate limiter', lang: 'typescript' }
  ];

  const handleGenerate = (customPrompt?: string, customLang?: string) => {
    const textToUse = customPrompt || prompt;
    const langToUse = customLang || language;
    if (!textToUse.trim()) return;

    setIsGenerating(true);
    setTimeout(() => {
      const result = synthesizeCode(textToUse, mode, langToUse);
      setCurrentResult(result);
      setTestLogs(result.outputLog);
      setIsGenerating(false);

      setHistory(prev => [result, ...prev.filter(item => item.title !== result.title)].slice(0, 8));
    }, 350);
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(currentResult.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob([currentResult.code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = currentResult.filename;
    link.click();
    URL.revokeObjectURL(url);
  };

  const runCodeSimulation = () => {
    setIsRunningTest(true);
    setTestLogs([]);

    currentResult.outputLog.forEach((log, index) => {
      setTimeout(() => {
        setTestLogs(prev => [...prev, log]);
        if (index === currentResult.outputLog.length - 1) {
          setIsRunningTest(false);
        }
      }, (index + 1) * 280);
    });
  };

  return (
    <div className="space-y-6">
      {/* Super Simple Prompt Bar */}
      <div className="rounded-3xl border border-rose-500/30 bg-gradient-to-b from-neutral-900/90 to-[#0d0d0d] p-5 sm:p-7 shadow-2xl relative overflow-hidden">
        <div className="absolute top-0 end-0 w-80 h-80 bg-rose-600/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-xs font-mono font-bold tracking-widest text-rose-400 uppercase flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" /> Instant Universal Code Generator
              </span>
              <h2 className="text-2xl sm:text-3xl font-mono font-bold text-white mt-1">
                What do you want to code?
              </h2>
            </div>

            {/* Mode Selector */}
            <div className="flex bg-neutral-950 p-1 rounded-xl border border-neutral-800 text-xs font-mono self-start sm:self-auto">
              {(['generate', 'fix', 'secure', 'optimize'] as const).map(m => (
                <button
                  key={m}
                  onClick={() => setMode(m)}
                  className={`px-3 py-1.5 rounded-lg capitalize transition-all ${
                    mode === m ? 'bg-accent text-on-accent font-bold shadow-md shadow-rose-600/30' : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  {m === 'generate' ? '⚡ New Code' : m === 'fix' ? '🐞 Fix Code' : m === 'secure' ? '🛡️ Secure' : '🚀 Optimize'}
                </button>
              ))}
            </div>
          </div>

          {/* Clean Input Box & Language Picker */}
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <input
                type="text"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleGenerate()}
                placeholder="Describe anything: e.g. 'Build a REST API', 'JWT authentication', 'Web Scraper'..."
                className="w-full bg-neutral-950/90 border border-neutral-800 rounded-2xl px-5 py-3.5 text-sm sm:text-base font-mono text-white placeholder:text-neutral-600 focus:outline-none focus:border-rose-500 focus:ring-1 focus:ring-rose-500/50 shadow-inner"
              />
            </div>

            {/* Language Picker */}
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="bg-neutral-950 border border-neutral-800 rounded-2xl px-4 py-3.5 text-xs sm:text-sm font-mono text-neutral-200 focus:outline-none focus:border-rose-500"
            >
              <option value="typescript">TypeScript</option>
              <option value="python">Python</option>
              <option value="sql">SQL</option>
              <option value="go">Go</option>
              <option value="rust">Rust</option>
              <option value="cpp">C++</option>
            </select>

            {/* Generate Button */}
            <button
              onClick={() => handleGenerate()}
              disabled={isGenerating}
              className="px-6 py-3.5 rounded-2xl bg-accent hover:bg-accent-hover text-on-accent font-mono text-xs sm:text-sm font-bold shadow-lg shadow-rose-600/30 flex items-center justify-center gap-2 transition-all shrink-0 disabled:opacity-50"
            >
              <Wand2 className={`w-4 h-4 ${isGenerating ? 'animate-spin' : ''}`} />
              <span>{isGenerating ? 'Generating...' : 'Make Code'}</span>
            </button>
          </div>

          {/* Quick One-Click Prompts */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11px] font-mono text-neutral-500 me-1">Instant Ideas:</span>
            {quickPrompts.map((item, idx) => (
              <button
                key={idx}
                onClick={() => {
                  setPrompt(item.prompt);
                  setLanguage(item.lang);
                  handleGenerate(item.prompt, item.lang);
                }}
                className="text-xs font-mono px-3 py-1.5 rounded-xl bg-neutral-950/80 border border-neutral-800/80 text-neutral-300 hover:text-white hover:border-rose-500/40 hover:bg-neutral-900 transition-all flex items-center gap-1"
              >
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Code Result & Execution Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Code Viewport */}
        <div className="lg:col-span-8 rounded-2xl border border-neutral-800 bg-[#0a0a0a] overflow-hidden shadow-2xl flex flex-col justify-between">
          <div>
            {/* Toolbar */}
            <div className="bg-neutral-900/90 border-b border-neutral-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 font-mono">
                <Code2 className="w-4 h-4 text-rose-400" />
                <span className="text-xs font-bold text-white">{currentResult.filename}</span>
                <span className="text-[10px] uppercase px-1.5 py-0.2 rounded bg-neutral-950 text-neutral-400 border border-neutral-800">
                  {currentResult.language}
                </span>
              </div>

              <div className="flex items-center gap-2 font-mono text-xs">
                <button
                  onClick={runCodeSimulation}
                  disabled={isRunningTest}
                  className="px-3 py-1.5 rounded-xl bg-accent hover:bg-accent-hover text-on-accent font-bold flex items-center gap-1.5 shadow-md shadow-rose-600/20 transition-all"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>{isRunningTest ? 'Running...' : 'Run & Test'}</span>
                </button>

                <button
                  onClick={handleCopy}
                  className="px-3 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 flex items-center gap-1.5 transition-colors"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-rose-400" />}
                  <span>{copied ? 'Copied!' : 'Copy Code'}</span>
                </button>

                <button
                  onClick={handleDownload}
                  className="px-3 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-neutral-200 flex items-center gap-1.5 transition-colors"
                  title="Download File"
                >
                  <Download className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Download</span>
                </button>
              </div>
            </div>

            {/* Code Box */}
            <div className="p-4 sm:p-5 overflow-x-auto max-h-[550px] font-mono text-xs sm:text-sm text-neutral-200 leading-relaxed selection:bg-rose-500/30">
              <pre>
                <code>{currentResult.code}</code>
              </pre>
            </div>
          </div>

          {/* Simple Explanation Bar */}
          <div className="bg-neutral-950 p-4 border-t border-neutral-900 font-mono text-xs flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <p className="text-neutral-300 leading-relaxed">
              <strong className="text-white">Explanation: </strong>
              {currentResult.explanation}
            </p>
          </div>
        </div>

        {/* Right: Interactive Terminal & Tips */}
        <div className="lg:col-span-4 space-y-5 flex flex-col">
          {/* Live Output Terminal */}
          <div className="rounded-2xl border border-neutral-800 bg-[#080808] overflow-hidden shadow-2xl flex-1 flex flex-col font-mono">
            <div className="bg-neutral-900/90 border-b border-neutral-800 px-4 py-2.5 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs text-neutral-300">
                <Terminal className="w-3.5 h-3.5 text-cyan-400" />
                <span className="font-bold">Test Output Terminal</span>
              </div>
              <span className="text-[10px] text-neutral-500">
                {currentResult.testCommand}
              </span>
            </div>

            <div className="p-4 text-xs space-y-1.5 flex-1 min-h-[160px] overflow-y-auto leading-relaxed bg-[#080808]">
              {testLogs.map((log, i) => (
                <div key={i} className="flex items-start gap-2">
                  <span className="text-neutral-600 select-none">❯</span>
                  <span className={log.includes('✅') || log.includes('✨') ? 'text-emerald-300 font-semibold' : 'text-neutral-300'}>
                    {log}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Tips Card */}
          <div className="rounded-2xl border border-neutral-800 bg-neutral-900/70 p-4 font-mono space-y-2">
            <span className="text-[11px] font-bold text-rose-400 uppercase tracking-wider block">
              💡 Production Best Practice
            </span>
            <ul className="text-xs text-neutral-300 space-y-1.5 list-disc ps-4">
              {currentResult.tips.map((tip, idx) => (
                <li key={idx} className="leading-relaxed">{tip}</li>
              ))}
            </ul>
          </div>

          {/* History Snippets */}
          {history.length > 1 && (
            <div className="rounded-2xl border border-neutral-800 bg-neutral-950 p-4 font-mono space-y-2">
              <span className="text-[11px] text-neutral-400 font-bold uppercase flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-rose-400" /> Recent Codes ({history.length})
              </span>
              <div className="space-y-1.5">
                {history.slice(1, 4).map((hist, i) => (
                  <button
                    key={i}
                    onClick={() => {
                      setCurrentResult(hist);
                      setTestLogs(hist.outputLog);
                    }}
                    className="w-full text-start p-2 rounded-xl bg-neutral-900/60 border border-neutral-800 hover:border-neutral-700 text-xs text-neutral-300 hover:text-white truncate flex items-center justify-between group"
                  >
                    <span className="truncate">{hist.title}</span>
                    <ArrowRight className="w-3 h-3 text-neutral-500 group-hover:text-rose-400 transition-colors shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
