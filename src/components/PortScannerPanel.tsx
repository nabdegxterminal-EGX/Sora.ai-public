import React, { useState } from 'react';
import { Play, RefreshCw, ShieldAlert, Terminal, ArrowRight, CheckCircle2, Globe } from 'lucide-react';

interface OpenPortEntry {
  port: number;
  state: string;
  service: string;
  latency_ms: number;
  banner: string;
}

interface ScanResponse {
  success: boolean;
  target: string;
  ip?: string;
  scanned_ports?: number;
  open_count?: number;
  elapsed_seconds?: number;
  open_ports?: OpenPortEntry[];
  error?: string;
}

interface PortScannerPanelProps {
  onSendToAssistant?: (prompt: string) => void;
}

const PORT_PRESETS = [
  { label: 'Core Services', value: '21,22,25,53,80,110,143,443,445,3000,3306,5432,6379,8080,8443' },
  { label: 'Web & Proxy', value: '80,443,3000,5000,8000,8080,8443,8888,9000' },
  { label: 'Databases', value: '1433,1521,3306,5432,6379,9200,27017' },
  { label: 'Top 100 Range', value: '1-100' },
];

export const PortScannerPanel: React.FC<PortScannerPanelProps> = ({ onSendToAssistant }) => {
  const [target, setTarget] = useState('127.0.0.1');
  const [ports, setPorts] = useState('22,80,443,3000,5432,6379,8080,8443');
  const [timeoutSec, setTimeoutSec] = useState('1.0');
  const [concurrency, setConcurrency] = useState('100');
  const [isScanning, setIsScanning] = useState(false);
  const [result, setResult] = useState<ScanResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleRunScan = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanTarget = target.trim();
    if (!cleanTarget) {
      setErrorMsg('Target IP address or hostname is required.');
      return;
    }

    setIsScanning(true);
    setErrorMsg(null);

    try {
      const response = await fetch('/api/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target: cleanTarget,
          ports: ports.trim(),
          timeout: parseFloat(timeoutSec) || 1.0,
          concurrency: parseInt(concurrency, 10) || 100
        })
      });

      const data: ScanResponse = await response.json();
      if (!response.ok || !data.success) {
        setErrorMsg(data.error || 'Port scan execution failed.');
        setResult(null);
      } else {
        setResult(data);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to reach scanner backend.');
      setResult(null);
    } finally {
      setIsScanning(false);
    }
  };

  const handleAnalyzeResults = () => {
    if (!result || !onSendToAssistant) return;
    const summary = (result.open_ports || [])
      .map(p => `Port ${p.port}/tcp (${p.service}) - latency ${p.latency_ms}ms - banner: "${p.banner || 'none'}"`)
      .join('\n');

    const prompt = `Audit the following asynchronous TCP port scan results for authorized target ${result.target} (${result.ip}):\n\n${summary || 'No open ports detected.'}\n\nProvide firewall hardening rules (ufw/iptables), service exposure risks, and verification commands.`;
    onSendToAssistant(prompt);
  };

  return (
    <div className="space-y-6">
      {/* Scanner Configuration Panel */}
      <form
        onSubmit={handleRunScan}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131313] p-5 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Asynchronous TCP Port Scanner
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Execute non-blocking Python asyncio socket probes and grab active service banners.
            </p>
          </div>
          <button
            type="submit"
            disabled={isScanning}
            className="px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-on-accent text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isScanning ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Scanning...</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Execute Scan</span>
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="md:col-span-1 space-y-1.5">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Target Host / IP
            </label>
            <div className="relative flex items-center">
              <Globe className="w-3.5 h-3.5 text-slate-400 absolute start-3 pointer-events-none" />
              <input
                type="text"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder="127.0.0.1"
                className="w-full ps-8 pe-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0d0d0d] text-slate-900 dark:text-slate-100 font-mono text-xs outline-none focus:border-red-500"
              />
            </div>
          </div>

          <div className="md:col-span-1 space-y-1.5">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Ports / Range
            </label>
            <input
              type="text"
              value={ports}
              onChange={(e) => setPorts(e.target.value)}
              placeholder="22,80,443 or 1-1024"
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0d0d0d] text-slate-900 dark:text-slate-100 font-mono text-xs outline-none focus:border-red-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Socket Timeout (s)
            </label>
            <input
              type="number"
              step="0.1"
              min="0.1"
              max="5.0"
              value={timeoutSec}
              onChange={(e) => setTimeoutSec(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0d0d0d] text-slate-900 dark:text-slate-100 font-mono text-xs tabular-nums outline-none focus:border-red-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Concurrency Limit
            </label>
            <input
              type="number"
              min="1"
              max="500"
              value={concurrency}
              onChange={(e) => setConcurrency(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0d0d0d] text-slate-900 dark:text-slate-100 font-mono text-xs tabular-nums outline-none focus:border-red-500"
            />
          </div>
        </div>

        {/* Port Presets */}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-xs text-slate-500 dark:text-slate-400">Presets:</span>
          {PORT_PRESETS.map((preset) => (
            <button
              type="button"
              key={preset.label}
              onClick={() => setPorts(preset.value)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                ports === preset.value
                  ? 'bg-red-500/10 border-red-500/40 text-red-500'
                  : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </form>

      {/* Error State */}
      {errorMsg && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 flex items-start gap-3 text-xs text-red-600 dark:text-red-400">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold">Scan Error</div>
            <p className="mt-0.5 font-mono">{errorMsg}</p>
          </div>
        </div>
      )}

      {/* Results Table */}
      {result && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131313] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                Target: <span className="font-mono">{result.target}</span> ({result.ip})
              </span>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="text-slate-600 dark:text-slate-400 font-mono tabular-nums">
                {result.scanned_ports} ports probed
              </span>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="text-emerald-600 dark:text-emerald-400 font-mono font-medium tabular-nums">
                {result.open_count} open
              </span>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {result.elapsed_seconds}s
              </span>
            </div>

            {onSendToAssistant && (
              <button
                type="button"
                onClick={handleAnalyzeResults}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-red-500/50 text-xs font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Analyze Exposure in AI Console</span>
                <ArrowRight className="w-3.5 h-3.5 text-red-500" />
              </button>
            )}
          </div>

          {!result.open_ports || result.open_ports.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
              <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto" />
              <p className="font-medium text-slate-700 dark:text-slate-300">No open TCP ports detected in specified range.</p>
              <p className="font-mono text-[11px]">All {result.scanned_ports} probed sockets timed out or refused connection.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0d0d0d] text-slate-500 dark:text-slate-400 font-medium">
                    <th className="py-2.5 px-5 font-mono">Port</th>
                    <th className="py-2.5 px-4">State</th>
                    <th className="py-2.5 px-4">Service</th>
                    <th className="py-2.5 px-4 text-end font-mono">Latency</th>
                    <th className="py-2.5 px-5">Captured Banner</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                  {result.open_ports.map((entry) => (
                    <tr
                      key={entry.port}
                      className="hover:bg-slate-50 dark:hover:bg-slate-900/40 transition-colors"
                    >
                      <td className="py-3 px-5 font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                        {entry.port}/tcp
                      </td>
                      <td className="py-3 px-4 font-mono font-medium text-emerald-600 dark:text-emerald-400">
                        OPEN
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">
                        {entry.service}
                      </td>
                      <td className="py-3 px-4 text-end font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        {entry.latency_ms} ms
                      </td>
                      <td className="py-3 px-5 font-mono text-[11px] text-slate-600 dark:text-slate-300 max-w-md truncate" title={entry.banner}>
                        {entry.banner || <span className="text-slate-400 italic">No banner returned</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Initial Empty State */}
      {!result && !errorMsg && !isScanning && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131313] p-8 text-center space-y-2">
          <Terminal className="w-6 h-6 text-slate-400 mx-auto" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            Ready to probe authorized targets
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Specify a target host and port specification above, then click Execute Scan to run the Python asyncio socket scanner.
          </p>
        </div>
      )}
    </div>
  );
};
