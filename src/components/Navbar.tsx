import React from 'react';
import { NovaLogo } from './NovaLogo';
import { 
  Wand2,
  FileCode, 
  KeyRound, 
  ShieldCheck, 
  Network, 
  Shield
} from 'lucide-react';

export type NovaTab = 'easy' | 'auditor' | 'cryptolab' | 'vault' | 'headers';

interface NavbarProps {
  activeTab: NovaTab;
  onTabChange: (tab: NovaTab) => void;
}

export const Navbar: React.FC<NavbarProps> = ({ activeTab, onTabChange }) => {
  return (
    <header className="border-b border-neutral-800/90 bg-[#080808]/90 backdrop-blur-md sticky top-0 z-50">
      {/* Top Telemetry Alert Ribbon */}
      <div className="bg-gradient-to-r from-rose-950/40 via-neutral-900 to-cyan-950/40 px-4 py-1.5 border-b border-neutral-800/60 flex items-center justify-between text-xs font-mono">
        <div className="flex items-center gap-2 text-neutral-300">
          <span className="w-1.5 h-1.5 rounded-full bg-accent animate-ping" />
          <span className="text-neutral-400">NOVA CYBERSECURITY KERNEL:</span>
          <span className="text-emerald-300 font-semibold">ALL DEFENSIVE SHIELDS ACTIVE</span>
        </div>

        <div className="flex items-center gap-4 text-[11px] text-neutral-500">
          <span className="hidden sm:inline">SHA-256 / AES-256-GCM / Argon2id</span>
          <span className="text-cyan-400 bg-cyan-950/60 border border-cyan-800/50 px-2 py-0.5 rounded">
            UNLIMITED SEC//OPS
          </span>
        </div>
      </div>

      {/* Main Navigation Bar */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-4">
        {/* Nova Logo with Gradient */}
        <NovaLogo size="md" showText={true} />

        {/* Tab Buttons */}
        <nav className="flex items-center gap-1.5 bg-neutral-950/90 p-1 rounded-2xl border border-neutral-800/80 font-mono text-xs overflow-x-auto">
          <button
            onClick={() => onTabChange('easy')}
            className={`px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-all whitespace-nowrap ${
              activeTab === 'easy'
                ? 'bg-accent text-on-accent font-bold shadow-md shadow-rose-600/30'
                : 'text-neutral-400 hover:text-neutral-100 hover:bg-neutral-900'
            }`}
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>Easy Coder</span>
          </button>

          <button
            onClick={() => onTabChange('auditor')}
            className={`px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-all whitespace-nowrap ${
              activeTab === 'auditor'
                ? 'bg-accent text-on-accent font-bold shadow-md shadow-rose-600/30'
                : 'text-neutral-400 hover:text-neutral-100 hover:bg-neutral-900'
            }`}
          >
            <FileCode className="w-3.5 h-3.5" />
            <span>Vulnerability Scanner</span>
          </button>

          <button
            onClick={() => onTabChange('cryptolab')}
            className={`px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-all whitespace-nowrap ${
              activeTab === 'cryptolab'
                ? 'bg-accent text-on-accent font-bold shadow-md shadow-cyan-600/30'
                : 'text-neutral-400 hover:text-neutral-100 hover:bg-neutral-900'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Crypto Lab</span>
          </button>

          <button
            onClick={() => onTabChange('vault')}
            className={`px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-all whitespace-nowrap ${
              activeTab === 'vault'
                ? 'bg-accent text-on-accent font-bold shadow-md shadow-emerald-600/30'
                : 'text-neutral-400 hover:text-neutral-100 hover:bg-neutral-900'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Code Vault</span>
          </button>

          <button
            onClick={() => onTabChange('headers')}
            className={`px-3 py-1.5 rounded-xl flex items-center gap-1.5 transition-all whitespace-nowrap ${
              activeTab === 'headers'
                ? 'bg-accent text-on-accent font-bold shadow-md shadow-purple-600/30'
                : 'text-neutral-400 hover:text-neutral-100 hover:bg-neutral-900'
            }`}
          >
            <Network className="w-3.5 h-3.5" />
            <span>Edge & Headers</span>
          </button>
        </nav>

        {/* Defense Status Pill */}
        <div className="hidden lg:flex items-center gap-2 font-mono text-xs bg-neutral-900 border border-neutral-800 px-3 py-1.5 rounded-xl">
          <Shield className="w-3.5 h-3.5 text-rose-400" />
          <span className="text-neutral-400">Posture:</span>
          <span className="text-rose-300 font-bold">Grade A+ Hardened</span>
        </div>
      </div>
    </header>
  );
};
