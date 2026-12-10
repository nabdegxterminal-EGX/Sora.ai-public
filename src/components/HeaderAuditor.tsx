import React, { useState } from 'react';
import { HeaderAuditItem } from '../types/nova';
import { 
  Network, 
  CheckCircle2, 
  XCircle, 
  AlertTriangle, 
  Copy, 
  Check, 
  Terminal, 
  Sparkles, 
  Server
} from 'lucide-react';

const INITIAL_HEADERS: HeaderAuditItem[] = [
  {
    header: 'Strict-Transport-Security (HSTS)',
    status: 'missing',
    recommendedValue: 'max-age=63072000; includeSubDomains; preload',
    currentValue: 'Not configured',
    description: 'Enforces HTTPS communication and prevents SSL-stripping man-in-the-middle attacks.',
    impact: 'High'
  },
  {
    header: 'Content-Security-Policy (CSP)',
    status: 'missing',
    recommendedValue: "default-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none';",
    currentValue: 'Not configured',
    description: 'Restricts script execution sources and prevents Cross-Site Scripting (XSS) and data exfiltration.',
    impact: 'High'
  },
  {
    header: 'X-Frame-Options',
    status: 'insecure',
    recommendedValue: 'DENY',
    currentValue: 'SAMEORIGIN',
    description: 'Prevents clickjacking attacks by forbidding the page from being embedded inside unauthorized iframes.',
    impact: 'High'
  },
  {
    header: 'X-Content-Type-Options',
    status: 'present',
    recommendedValue: 'nosniff',
    currentValue: 'nosniff',
    description: 'Blocks browsers from MIME-sniffing a response away from the declared content-type.',
    impact: 'Medium'
  },
  {
    header: 'Referrer-Policy',
    status: 'insecure',
    recommendedValue: 'strict-origin-when-cross-origin',
    currentValue: 'no-referrer-when-downgrade',
    description: 'Protects confidential paths and query parameters from leaking to external domains.',
    impact: 'Medium'
  },
  {
    header: 'Permissions-Policy',
    status: 'missing',
    recommendedValue: 'camera=(), microphone=(), geolocation=(), payment=()',
    currentValue: 'Not configured',
    description: 'Disables access to browser hardware APIs like camera, microphone, and geolocation.',
    impact: 'Low'
  }
];

export const HeaderAuditor: React.FC = () => {
  const [headers, setHeaders] = useState<HeaderAuditItem[]>(INITIAL_HEADERS);
  const [serverType, setServerType] = useState<'express' | 'nginx' | 'caddy'>('express');
  const [copiedConfig, setCopiedConfig] = useState(false);

  const passedCount = headers.filter(h => h.status === 'present').length;
  const score = Math.round((passedCount / headers.length) * 100);

  const handleFixAll = () => {
    setHeaders(prev => prev.map(h => ({
      ...h,
      status: 'present',
      currentValue: h.recommendedValue
    })));
  };

  const generateServerConfig = () => {
    if (serverType === 'express') {
      return `// Express.js Hardened Security Headers Middleware
app.use((req, res, next) => {
  res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none';");
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  res.removeHeader('X-Powered-By');
  next();
});`;
    }
    if (serverType === 'nginx') {
      return `# Nginx Hardened Security Headers
add_header Strict-Transport-Security "max-age=63072000; includeSubDomains; preload" always;
add_header Content-Security-Policy "default-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none';" always;
add_header X-Frame-Options "DENY" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=()" always;
server_tokens off;`;
    }
    return `# Caddyfile Hardened Headers
header {
    Strict-Transport-Security "max-age=63072000; includeSubDomains; preload"
    Content-Security-Policy "default-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none';"
    X-Frame-Options "DENY"
    X-Content-Type-Options "nosniff"
    Referrer-Policy "strict-origin-when-cross-origin"
    Permissions-Policy "camera=(), microphone=(), geolocation=(), payment=()"
    -Server
}`;
  };

  const handleCopyConfig = () => {
    navigator.clipboard.writeText(generateServerConfig());
    setCopiedConfig(true);
    setTimeout(() => setCopiedConfig(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-5 backdrop-blur flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono font-bold text-sky-400 uppercase tracking-widest mb-1">
            <Network className="w-4 h-4" /> HTTP Security Header Posture
          </div>
          <h3 className="text-xl font-mono font-bold text-neutral-100">
            Network Edge & Transport Security Auditor
          </h3>
          <p className="text-xs text-neutral-400 mt-0.5">
            Audit HTTP response headers against OWASP secure headers standards and generate instant server configurations.
          </p>
        </div>

        <div className="flex items-center gap-4">
          <div className="text-end font-mono">
            <span className="text-[10px] text-neutral-500 uppercase block">Posture Score</span>
            <span className={`text-2xl font-black ${score >= 80 ? 'text-emerald-400' : 'text-amber-400'}`}>
              {score}%
            </span>
          </div>

          <button
            onClick={handleFixAll}
            className="px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-on-accent font-mono text-xs font-bold shadow-md shadow-sky-600/20 flex items-center gap-1.5 transition-all"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Simulate Fix All</span>
          </button>
        </div>
      </div>

      {/* Header Audit Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {headers.map((h, i) => (
          <div
            key={i}
            className={`p-4 rounded-xl border font-mono transition-all space-y-2 ${
              h.status === 'present'
                ? 'bg-neutral-900/60 border-neutral-800'
                : h.status === 'insecure'
                ? 'bg-amber-950/20 border-amber-800/50'
                : 'bg-rose-950/20 border-rose-800/50'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                {h.status === 'present' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : h.status === 'insecure' ? (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                )}
                <div>
                  <h4 className="text-xs font-bold text-neutral-200">{h.header}</h4>
                  <span className="text-[10px] text-neutral-500 uppercase">Impact: {h.impact}</span>
                </div>
              </div>

              <span className={`text-[10px] font-bold px-2 py-0.5 rounded border uppercase ${
                h.status === 'present'
                  ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                  : h.status === 'insecure'
                  ? 'bg-amber-950 text-amber-300 border-amber-800'
                  : 'bg-rose-950 text-rose-300 border-rose-800'
              }`}>
                {h.status}
              </span>
            </div>

            <p className="text-xs text-neutral-400 leading-relaxed font-sans">{h.description}</p>

            <div className="bg-neutral-950 p-2.5 rounded-lg border border-neutral-900 text-xs space-y-1">
              <div className="text-neutral-500 text-[10px]">Current: <span className="text-neutral-300">{h.currentValue}</span></div>
              <div className="text-emerald-400 text-[10px]">Recommended: <span className="text-emerald-300">{h.recommendedValue}</span></div>
            </div>
          </div>
        ))}
      </div>

      {/* Generated Server Config Snippet */}
      <div className="rounded-2xl border border-neutral-800 bg-[#0a0a0a] overflow-hidden shadow-2xl font-mono">
        <div className="bg-neutral-900/90 border-b border-neutral-800 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Server className="w-4 h-4 text-sky-400" />
            <span className="text-xs font-bold text-neutral-200">
              One-Click Production Config Export
            </span>
            <div className="flex bg-neutral-950 p-1 rounded-lg border border-neutral-800 text-[11px]">
              {(['express', 'nginx', 'caddy'] as const).map(type => (
                <button
                  key={type}
                  onClick={() => setServerType(type)}
                  className={`px-2.5 py-0.5 rounded capitalize ${
                    serverType === type ? 'bg-sky-500/20 text-sky-300 font-bold' : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  {type}
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={handleCopyConfig}
            className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-xs text-neutral-200 flex items-center gap-1.5 transition-colors"
          >
            {copiedConfig ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-sky-400" />}
            <span>{copiedConfig ? 'Copied to Clipboard' : 'Copy Configuration'}</span>
          </button>
        </div>

        <div className="p-4 text-xs text-neutral-300 overflow-x-auto leading-relaxed">
          <pre>
            <code>{generateServerConfig()}</code>
          </pre>
        </div>
      </div>
    </div>
  );
};
