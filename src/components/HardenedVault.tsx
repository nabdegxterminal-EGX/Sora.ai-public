import React, { useState } from 'react';
import { HardenedCodeTemplate } from '../types/nova';
import { HARDENED_CODE_TEMPLATES } from '../data/hardenedCodeTemplates';
import { 
  ShieldCheck, 
  Copy, 
  Check, 
  Download, 
  Search, 
  Code2, 
  Layers, 
  Terminal, 
  Sparkles 
} from 'lucide-react';

export const HardenedVault: React.FC = () => {
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTemplateId, setActiveTemplateId] = useState(HARDENED_CODE_TEMPLATES[0].id);
  const [copied, setCopied] = useState(false);

  const categories = ['All', 'Rate Limiting', 'Authentication', 'Cryptography', 'Headers & CORS', 'Injection Defense'];

  const filteredTemplates = HARDENED_CODE_TEMPLATES.filter((tmpl) => {
    const matchesCat = selectedCategory === 'All' || tmpl.category === selectedCategory;
    const matchesSearch = tmpl.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          tmpl.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          tmpl.cweMitigated.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCat && matchesSearch;
  });

  const activeTemplate = HARDENED_CODE_TEMPLATES.find((t) => t.id === activeTemplateId) || HARDENED_CODE_TEMPLATES[0];

  const handleCopy = () => {
    navigator.clipboard.writeText(activeTemplate.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const ext = activeTemplate.language === 'python' ? 'py' : activeTemplate.language === 'go' ? 'go' : 'ts';
    const blob = new Blob([activeTemplate.code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${activeTemplate.id}.${ext}`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Banner */}
      <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-5 backdrop-blur flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono font-bold text-emerald-400 uppercase tracking-widest mb-1">
            <ShieldCheck className="w-4 h-4" /> Production-Grade Defense Library
          </div>
          <h3 className="text-xl font-mono font-bold text-neutral-100">
            Hardened Cybersecurity Code Vault
          </h3>
          <p className="text-xs text-neutral-400 mt-0.5">
            Complete, runnable, zero-compromise security implementations with zero stubs and real RFC standards.
          </p>
        </div>

        {/* Search */}
        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-neutral-500 absolute start-3 top-3" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search CWE, Argon2, HMAC..."
            className="w-full bg-neutral-950 border border-neutral-800 rounded-xl ps-9 pe-3 py-2 text-xs font-mono text-neutral-200 placeholder:text-neutral-600 focus:outline-none focus:border-emerald-500"
          />
        </div>
      </div>

      {/* Category Pills */}
      <div className="flex flex-wrap gap-1.5 font-mono text-xs">
        {categories.map((cat) => (
          <button
            key={cat}
            onClick={() => setSelectedCategory(cat)}
            className={`px-3 py-1.5 rounded-lg border transition-all ${
              selectedCategory === cat
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50 font-bold shadow-sm'
                : 'bg-neutral-900 text-neutral-400 border-neutral-800 hover:text-white'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Main Grid: Sidebar List + Code Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left List */}
        <div className="lg:col-span-4 space-y-2.5 max-h-[700px] overflow-y-auto pe-1">
          {filteredTemplates.map((item) => {
            const isSelected = item.id === activeTemplateId;
            return (
              <div
                key={item.id}
                onClick={() => setActiveTemplateId(item.id)}
                className={`p-4 rounded-xl border transition-all cursor-pointer font-mono ${
                  isSelected
                    ? 'bg-gradient-to-r from-neutral-900 to-emerald-950/30 border-emerald-500/60 shadow-lg'
                    : 'bg-neutral-900/70 border-neutral-800/80 hover:border-neutral-700 hover:bg-neutral-900'
                }`}
              >
                <div className="flex items-center justify-between text-[10px] text-neutral-500 mb-1">
                  <span className="text-emerald-400 font-semibold">{item.category}</span>
                  <span className="uppercase text-neutral-400">{item.language}</span>
                </div>
                <h4 className="text-xs font-bold text-neutral-100 line-clamp-1">{item.title}</h4>
                <div className="text-[10px] text-rose-400 mt-1 truncate">{item.cweMitigated}</div>
              </div>
            );
          })}
        </div>

        {/* Right Code Display */}
        <div className="lg:col-span-8 rounded-2xl border border-neutral-800 bg-[#0a0a0a] overflow-hidden shadow-2xl flex flex-col justify-between">
          <div>
            {/* Header Toolbar */}
            <div className="bg-neutral-900/90 border-b border-neutral-800 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[10px] font-mono text-emerald-400 font-semibold block uppercase">
                  {activeTemplate.category} • {activeTemplate.cweMitigated}
                </span>
                <h4 className="text-sm font-mono font-bold text-neutral-100 mt-0.5">
                  {activeTemplate.title}
                </h4>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopy}
                  className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-xs font-mono text-neutral-200 flex items-center gap-1.5 transition-colors"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-emerald-400" />}
                  <span>{copied ? 'Copied' : 'Copy Code'}</span>
                </button>
                <button
                  onClick={handleDownload}
                  className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-xs font-mono text-neutral-200 flex items-center gap-1.5 transition-colors"
                >
                  <Download className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Export</span>
                </button>
              </div>
            </div>

            {/* Defense Highlights */}
            <div className="bg-neutral-950 p-4 border-b border-neutral-900 font-mono text-xs space-y-1.5">
              <span className="text-[10px] text-neutral-500 uppercase tracking-wider font-bold block mb-1">
                Security Defense Guarantees
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {activeTemplate.defenseHighlights.map((hl, i) => (
                  <div key={i} className="flex items-center gap-1.5 text-neutral-300 text-[11px]">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>{hl}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Code Viewport */}
            <div className="p-4 overflow-x-auto max-h-[500px] text-xs font-mono text-neutral-200 leading-relaxed selection:bg-emerald-500/30">
              <pre>
                <code>{activeTemplate.code}</code>
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
