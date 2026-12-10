import React, { useState, useEffect } from 'react';
import { Terminal, Shield, RefreshCw, Sparkles, Trash2, CheckCircle2 } from 'lucide-react';

interface LogEntry {
  id: string;
  timestamp: string;
  level: 'INFO' | 'WARN' | 'SECURE' | 'AUDIT';
  message: string;
}

const INITIAL_LOGS: LogEntry[] = [
  { id: '1', timestamp: '16:56:01.102', level: 'INFO', message: 'Nova Cyber Defense Engine v4.8.2 initialized.' },
  { id: '2', timestamp: '16:56:01.145', level: 'SECURE', message: 'WebCrypto hardware acceleration online: SHA-256, SHA-512, AES-GCM 256-bit active.' },
  { id: '3', timestamp: '16:56:02.340', level: 'AUDIT', message: 'Loaded 6 hardened production code templates into the local vault.' },
  { id: '4', timestamp: '16:56:03.012', level: 'SECURE', message: 'Zero-trust parameterization rules compiled. CWE-89, CWE-798, CWE-79 rulesets active.' }
];

export const CyberTerminal: React.FC = () => {
  const [logs, setLogs] = useState<LogEntry[]>(INITIAL_LOGS);
  const [isSimulating, setIsSimulating] = useState(false);

  const runTelemetryScan = () => {
    setIsSimulating(true);
    const newEvents = [
      { level: 'INFO' as const, msg: 'Initiating telemetry probe across runtime environment...' },
      { level: 'AUDIT' as const, msg: 'Inspecting TLS 1.3 cipher suite and entropy availability: 256 bits verified.' },
      { level: 'SECURE' as const, msg: 'Memory hardness benchmark: Argon2id lanes calibrated for 64MB allocation.' },
      { level: 'SECURE' as const, msg: 'Defense posture: 100% integrity across security boundaries. Ready.' }
    ];

    newEvents.forEach((ev, i) => {
      setTimeout(() => {
        const time = new Date().toTimeString().split(' ')[0] + '.' + String(Math.floor(Math.random() * 900 + 100));
        setLogs(prev => [
          ...prev,
          { id: String(Date.now() + i), timestamp: time, level: ev.level, message: ev.msg }
        ]);
        if (i === newEvents.length - 1) {
          setIsSimulating(false);
        }
      }, (i + 1) * 350);
    });
  };

  const clearLogs = () => {
    setLogs([]);
  };

  return (
    <div className="rounded-2xl border border-neutral-800 bg-[#080808] overflow-hidden shadow-2xl font-mono">
      <div className="bg-neutral-900/90 border-b border-neutral-800 px-4 py-2.5 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs text-neutral-300">
          <Terminal className="w-3.5 h-3.5 text-cyan-400" />
          <span className="font-bold text-neutral-200">Nova Telemetry & Event Console</span>
          <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-950 text-emerald-400 border border-emerald-800">
            ONLINE
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={runTelemetryScan}
            disabled={isSimulating}
            className="text-[11px] px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 flex items-center gap-1 transition-colors"
          >
            <RefreshCw className={`w-3 h-3 ${isSimulating ? 'animate-spin text-cyan-400' : ''}`} />
            <span>Telemetry Ping</span>
          </button>
          <button
            onClick={clearLogs}
            className="text-[11px] px-2.5 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-400 hover:text-white flex items-center gap-1 transition-colors"
            title="Clear Console"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      <div className="p-4 text-xs space-y-1.5 max-h-56 overflow-y-auto leading-relaxed">
        {logs.map((log) => (
          <div key={log.id} className="flex items-start gap-2.5">
            <span className="text-neutral-500 select-none">{log.timestamp}</span>
            <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${
              log.level === 'SECURE' ? 'bg-emerald-950/80 text-emerald-400 border border-emerald-800/60' :
              log.level === 'AUDIT' ? 'bg-cyan-950/80 text-cyan-400 border border-cyan-800/60' :
              log.level === 'WARN' ? 'bg-amber-950/80 text-amber-400 border border-amber-800/60' :
              'bg-neutral-800 text-neutral-300'
            }`}>
              {log.level}
            </span>
            <span className="text-neutral-300">{log.message}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
