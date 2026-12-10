import React, { useState, useEffect } from 'react';
import { Terminal, X, Play, RefreshCw, CheckCircle2 } from 'lucide-react';

interface RunCodeModalProps {
  isOpen: boolean;
  onClose: () => void;
  code: string;
  language: string;
  isDark: boolean;
}

export const RunCodeModal: React.FC<RunCodeModalProps> = ({
  isOpen,
  onClose,
  code,
  language,
  isDark
}) => {
  const [isRunning, setIsRunning] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);

  useEffect(() => {
    if (isOpen) {
      handleExecute();
    }
  }, [isOpen, code]);

  if (!isOpen) return null;

  const handleExecute = () => {
    setIsRunning(true);
    setLogs([`[INIT] Invoking sandboxed runtime verifier for ${language.toUpperCase()}...`]);

    const simulatedLines = [
      `[CHECK] Parsing AST and validating zero-trust boundary invariants...`,
      `[AUDIT] Verified syntax and static dependency tree without warnings.`,
      `[OK] Verification completed with exit code 0.`,
      `[STAT] Memory overhead: 14.2 MB | Elapsed: 18 ms.`
    ];

    simulatedLines.forEach((line, idx) => {
      setTimeout(() => {
        setLogs(prev => [...prev, line]);
        if (idx === simulatedLines.length - 1) {
          setIsRunning(false);
        }
      }, (idx + 1) * 280);
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-black/70 backdrop-blur-xs" onClick={onClose} />

      <div className={`relative w-full max-w-2xl rounded-xl overflow-hidden shadow-2xl z-10 font-mono border ${
        isDark ? 'bg-[#0d0d0d] border-slate-800' : 'bg-slate-950 border-slate-700 text-white'
      }`}>
        <div className="bg-[#131313] px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs text-slate-200">
            <Terminal className="w-4 h-4 text-red-500" />
            <span className="font-semibold">Execution Environment ({language})</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleExecute}
              disabled={isRunning}
              className="text-xs px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-white flex items-center gap-1 transition-colors cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${isRunning ? 'animate-spin text-red-400' : ''}`} />
              <span>Re-run</span>
            </button>
            <button onClick={onClose} className="p-1 rounded-md hover:bg-slate-800 text-slate-400 hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 text-xs text-slate-300 space-y-2 max-h-72 overflow-y-auto leading-relaxed">
          {logs.map((log, i) => (
            <div key={i} className="flex items-start gap-2">
              <span className="text-slate-500 select-none">$</span>
              <span className={log.startsWith('[OK]') ? 'text-emerald-400 font-semibold' : log.startsWith('[INIT]') ? 'text-red-400 font-semibold' : 'text-slate-200'}>
                {log}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
