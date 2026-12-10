import React, { useState } from 'react';
import { Sparkles, Feather, Volume2, VolumeX, Shield, Award, Coins } from 'lucide-react';
import { ArchitectProfile } from '../types';
import { toggleSound, isSoundEnabled, playChime } from '../utils/sound';

interface HeaderProps {
  profile: ArchitectProfile;
}

export const Header: React.FC<HeaderProps> = ({ profile }) => {
  const [soundOn, setSoundOn] = useState(isSoundEnabled());
  const [verseIdx, setVerseIdx] = useState(0);

  const ballads = [
    "From silence deep the cosmic runes arise, woven in logic 'neath eternal skies.",
    "No bug shall dwell where careful minds decree; each typed invariant sets the spirit free.",
    "The spell unrolls, the compiler sings in choir; clean architecture fuels the mystic fire.",
    "In Harmony's high halls the scrolls abide; with quill and keyboard, walk in wisdom's stride."
  ];

  const handleToggleSound = () => {
    const nextState = toggleSound();
    setSoundOn(nextState);
    if (nextState) {
      playChime([523.25, 659.25, 783.99]);
    }
  };

  const nextVerse = () => {
    setVerseIdx((prev) => (prev + 1) % ballads.length);
    playChime([659.25, 880]);
  };

  // Calculate XP percentage to next rank tier
  const rankTiers = [
    { title: 'Novice Scribe', minXp: 0, maxXp: 500 },
    { title: 'Acolyte of Code', minXp: 500, maxXp: 1200 },
    { title: 'Adept Spellweaver', minXp: 1200, maxXp: 2500 },
    { title: 'High Archmage of Harmony', minXp: 2500, maxXp: 5000 }
  ];

  const currentTier = rankTiers.find(t => profile.xp >= t.minXp && profile.xp < t.maxXp) || rankTiers[rankTiers.length - 1];
  const nextTierMin = currentTier.maxXp;
  const progressPercent = Math.min(100, Math.max(0, ((profile.xp - currentTier.minXp) / (currentTier.maxXp - currentTier.minXp)) * 100));

  return (
    <header className="border-b border-amber-500/20 bg-neutral-950/80 backdrop-blur-md sticky top-0 z-50 transition-all">
      {/* Bard's Inscribed Poetic Banner */}
      <div className="bg-gradient-to-r from-amber-950/50 via-purple-950/40 to-neutral-950 px-4 py-2 text-xs border-b border-amber-500/10 flex items-center justify-between">
        <div className="flex items-center gap-2 overflow-hidden text-amber-200/90 italic cursor-pointer group" onClick={nextVerse} title="Click to hear another verse of the Keeper">
          <span className="font-mono text-amber-400 font-bold not-italic px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/30 text-[10px] tracking-wide">
            [crez]
          </span>
          <span className="truncate group-hover:text-amber-100 transition-colors">
            "{ballads[verseIdx]}"
          </span>
        </div>
        <button
          onClick={handleToggleSound}
          className="text-neutral-400 hover:text-amber-300 flex items-center gap-1.5 ms-3 transition-colors text-[11px]"
          title="Toggle magical audio harmonics"
        >
          {soundOn ? <Volume2 className="w-3.5 h-3.5 text-amber-400" /> : <VolumeX className="w-3.5 h-3.5 text-neutral-600" />}
          <span className="hidden sm:inline">{soundOn ? 'Harmonics On' : 'Muted'}</span>
        </button>
      </div>

      {/* Main Nav Bar */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
        {/* Realm & Bard Signature */}
        <div className="flex items-center gap-3">
          <div className="relative w-10 h-10 rounded-xl bg-accent to-indigo-900 p-0.5 shadow-lg shadow-amber-500/10 ring-1 ring-amber-400/30 flex items-center justify-center">
            <Feather className="w-5 h-5 text-amber-200" />
            <Sparkles className="w-3 h-3 text-amber-300 absolute -top-1 -right-1 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-serif tracking-wide text-lg font-bold text-amber-100">
                The Infinite Library
              </span>
              <span className="text-[10px] uppercase font-bold tracking-widest px-2 py-0.5 rounded-full bg-purple-950/80 text-purple-300 border border-purple-800/60">
                Harmony-RPG
              </span>
            </div>
            <p className="text-xs text-neutral-400">
              Presided over by the <span className="text-amber-300 font-medium">Keeper of Words</span>
            </p>
          </div>
        </div>

        {/* Supreme Architect Stats & Rank */}
        <div className="flex items-center gap-3 sm:gap-6 bg-neutral-900/90 border border-neutral-800 rounded-xl px-4 py-2 shadow-inner">
          {/* Rank Badge */}
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <Shield className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[10px] text-neutral-400 uppercase tracking-wider">Architect Rank</div>
              <div className="text-xs font-semibold text-amber-200">{currentTier.title}</div>
            </div>
          </div>

          <div className="h-7 w-px bg-neutral-800" />

          {/* XP Gauge */}
          <div className="min-w-[110px]">
            <div className="flex justify-between text-[10px] mb-1">
              <span className="text-neutral-400 flex items-center gap-1">
                <Award className="w-3 h-3 text-indigo-400" /> XP
              </span>
              <span className="font-mono text-indigo-300 font-semibold">{profile.xp} / {nextTierMin}</span>
            </div>
            <div className="w-full bg-neutral-800 h-1.5 rounded-full overflow-hidden">
              <div
                className="bg-accent h-full rounded-full transition-all duration-500"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          <div className="h-7 w-px bg-neutral-800" />

          {/* GP Pouch */}
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-yellow-500/10 border border-yellow-500/30 flex items-center justify-center text-yellow-400">
              <Coins className="w-4 h-4" />
            </div>
            <div>
              <div className="text-[10px] text-neutral-400 uppercase tracking-wider">Gold Pieces</div>
              <div className="text-xs font-mono font-bold text-yellow-300">{profile.gp} GP</div>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
};
