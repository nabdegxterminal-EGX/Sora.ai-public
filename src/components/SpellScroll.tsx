import React, { useState } from 'react';
import { SpellArtifact } from '../types';
import { 
  Scroll, 
  Copy, 
  Check, 
  Download, 
  Sparkles, 
  Flame, 
  ShieldCheck, 
  Compass, 
  Layers, 
  Code2, 
  Play
} from 'lucide-react';
import { playChime } from '../utils/sound';

interface SpellScrollProps {
  quest: SpellArtifact;
  onGoToCrucible: () => void;
}

export const SpellScroll: React.FC<SpellScrollProps> = ({ quest, onGoToCrucible }) => {
  const [copied, setCopied] = useState(false);
  const [viewMode, setViewMode] = useState<'arcane' | 'source'>('arcane');

  const handleCopy = () => {
    navigator.clipboard.writeText(quest.spellCode);
    setCopied(true);
    playChime([783.99, 1046.50]);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const extMap: Record<string, string> = {
      python: 'py',
      typescript: 'ts',
      rust: 'rs',
      sql: 'sql',
      cpp: 'cpp'
    };
    const ext = extMap[quest.language] || 'txt';
    const blob = new Blob([quest.spellCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${quest.id}.${ext}`;
    link.click();
    URL.revokeObjectURL(url);
    playChime();
  };

  return (
    <div className="space-y-6">
      {/* Adventure Log Briefing Card */}
      <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-br from-neutral-900 via-amber-950/20 to-neutral-900 p-6 shadow-xl relative overflow-hidden">
        <div className="absolute top-0 end-0 px-4 py-1.5 bg-amber-500/20 border-b border-s border-amber-500/40 rounded-bl-xl text-xs font-mono font-bold text-amber-300">
          [crez] Bardic Inscription
        </div>

        <div className="text-xs uppercase tracking-widest text-amber-400 font-bold mb-3 flex items-center gap-1.5">
          <Compass className="w-4 h-4" /> [Adventure Log]
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 pt-2">
          <div className="bg-neutral-950/70 border border-neutral-800 p-3.5 rounded-xl">
            <span className="text-[10px] text-neutral-400 uppercase font-semibold block mb-1">Quest Objective</span>
            <span className="text-sm font-serif font-bold text-amber-100">{quest.title}</span>
          </div>

          <div className="bg-neutral-950/70 border border-neutral-800 p-3.5 rounded-xl">
            <span className="text-[10px] text-neutral-400 uppercase font-semibold block mb-1">School of Magic</span>
            <span className="text-sm font-medium text-yellow-300">{quest.school}</span>
          </div>

          <div className="bg-neutral-950/70 border border-neutral-800 p-3.5 rounded-xl">
            <span className="text-[10px] text-neutral-400 uppercase font-semibold block mb-1">Difficulty Level</span>
            <span className="text-sm font-semibold text-purple-300">{quest.difficulty}</span>
          </div>

          <div className="bg-neutral-950/70 border border-neutral-800 p-3.5 rounded-xl">
            <span className="text-[10px] text-neutral-400 uppercase font-semibold block mb-1">Unlocked Skill</span>
            <span className="text-sm font-semibold text-emerald-300 truncate block">{quest.skillUnlocked}</span>
          </div>
        </div>

        <div className="mt-4 pt-3 border-t border-neutral-800/80 flex flex-wrap items-center gap-2">
          <span className="text-xs text-neutral-400 font-medium">Required Ingredients:</span>
          {quest.ingredients.map((ing, i) => (
            <span key={i} className="text-xs font-mono bg-amber-950/40 text-amber-200 border border-amber-800/50 px-2.5 py-0.5 rounded-md">
              {ing}
            </span>
          ))}
        </div>
      </div>

      {/* Main Spell Scroll Canvas */}
      <div className="rounded-2xl border border-neutral-800 bg-neutral-950 shadow-2xl overflow-hidden">
        {/* Scroll Header Toolbar */}
        <div className="bg-neutral-900/90 border-b border-neutral-800 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Scroll className="w-4 h-4 text-amber-400" />
            <span className="font-serif font-bold text-amber-200 text-sm">
              [Spell Scroll] • {quest.language.toUpperCase()} Inscription
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* View toggle */}
            <div className="flex bg-neutral-950 p-1 rounded-xl border border-neutral-800 text-xs">
              <button
                onClick={() => setViewMode('arcane')}
                className={`px-2.5 py-1 rounded-lg flex items-center gap-1.5 transition-all ${
                  viewMode === 'arcane' ? 'bg-amber-500/20 text-amber-200 font-medium' : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                <Sparkles className="w-3 h-3 text-amber-400" /> Arcane Grimoire
              </button>
              <button
                onClick={() => setViewMode('source')}
                className={`px-2.5 py-1 rounded-lg flex items-center gap-1.5 transition-all ${
                  viewMode === 'source' ? 'bg-indigo-500/20 text-indigo-200 font-medium' : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                <Code2 className="w-3 h-3 text-indigo-400" /> Source Code
              </button>
            </div>

            {/* Copy button */}
            <button
              onClick={handleCopy}
              className="px-3 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs text-neutral-200 transition-colors flex items-center gap-1.5"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-amber-400" />}
              <span>{copied ? 'Runes Inscribed!' : 'Copy Scroll'}</span>
            </button>

            {/* Download button */}
            <button
              onClick={handleDownload}
              className="px-3 py-1.5 rounded-xl bg-neutral-800 hover:bg-neutral-700 text-xs text-neutral-200 transition-colors flex items-center gap-1.5"
              title="Download Artifact file"
            >
              <Download className="w-3.5 h-3.5 text-indigo-400" />
              <span>Export</span>
            </button>

            {/* Test in Crucible action */}
            <button
              onClick={() => {
                onGoToCrucible();
                playChime([659.25, 880]);
              }}
              className="px-3.5 py-1.5 rounded-xl bg-accent hover:bg-accent-hover text-on-accent font-bold text-xs shadow-md shadow-amber-500/20 flex items-center gap-1.5 transition-all"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Test Artifact</span>
            </button>
          </div>
        </div>

        {/* Code Viewport with Arcane Aesthetic */}
        <div className="p-5 font-mono text-xs sm:text-sm overflow-x-auto bg-[#0d0d0d] text-neutral-300 leading-relaxed border-b border-neutral-900">
          <pre className="selection:bg-amber-500/30 selection:text-amber-100">
            <code>{quest.spellCode}</code>
          </pre>
        </div>

        {/* Arcane Commentary (The 4 Pillars of the Spell) */}
        {viewMode === 'arcane' && (
          <div className="bg-neutral-900/60 p-6 border-t border-neutral-800/80">
            <h4 className="text-xs uppercase tracking-widest text-amber-400 font-bold mb-4 flex items-center gap-2">
              <Flame className="w-4 h-4 text-amber-500" /> Arcane Commentary (Essence of the Spell)
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-neutral-950/80 border border-neutral-800/80 rounded-xl p-4">
                <div className="flex items-center gap-2 text-amber-300 font-serif font-bold text-xs mb-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-amber-400" /> Amulet (Invisibility & Protection)
                </div>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  {quest.arcaneCommentary.amulet}
                </p>
              </div>

              <div className="bg-neutral-950/80 border border-neutral-800/80 rounded-xl p-4">
                <div className="flex items-center gap-2 text-purple-300 font-serif font-bold text-xs mb-1.5">
                  <Layers className="w-3.5 h-3.5 text-purple-400" /> Cauldron (State & Extraction)
                </div>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  {quest.arcaneCommentary.cauldron}
                </p>
              </div>

              <div className="bg-neutral-950/80 border border-neutral-800/80 rounded-xl p-4">
                <div className="flex items-center gap-2 text-sky-300 font-serif font-bold text-xs mb-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-sky-400" /> Ritual (Execution & Flow)
                </div>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  {quest.arcaneCommentary.ritual}
                </p>
              </div>

              <div className="bg-neutral-950/80 border border-neutral-800/80 rounded-xl p-4">
                <div className="flex items-center gap-2 text-emerald-300 font-serif font-bold text-xs mb-1.5">
                  <Play className="w-3.5 h-3.5 text-emerald-400" /> Beacon (Initiation & Broadcast)
                </div>
                <p className="text-xs text-neutral-400 leading-relaxed">
                  {quest.arcaneCommentary.beacon}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
