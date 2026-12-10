import React, { useState } from 'react';
import { SpellArtifact, BugBeast } from '../types';
import { 
  Zap, 
  Terminal, 
  ShieldAlert, 
  Swords, 
  CheckCircle2, 
  RefreshCw, 
  Sparkles, 
  Award, 
  Coins, 
  Flame,
  Bug
} from 'lucide-react';
import { playStrike, playTriumph, playChime } from '../utils/sound';

interface CrucibleProps {
  quest: SpellArtifact;
  onRewardClaimed: (xp: number, gp: number, skill: string) => void;
  claimedQuestIds: string[];
}

export const Crucible: React.FC<CrucibleProps> = ({
  quest,
  onRewardClaimed,
  claimedQuestIds
}) => {
  const [isRunning, setIsRunning] = useState(false);
  const [consoleLogs, setConsoleLogs] = useState<string[]>([]);
  const [beasts, setBeasts] = useState<BugBeast[]>(quest.beasts);
  const isClaimed = claimedQuestIds.includes(quest.id);

  const runTestRitual = () => {
    setIsRunning(true);
    setConsoleLogs([]);
    playChime([440, 554, 659]);

    quest.simulatedOutput.forEach((line, index) => {
      setTimeout(() => {
        setConsoleLogs((prev) => [...prev, line]);
        if (index === quest.simulatedOutput.length - 1) {
          setIsRunning(false);
          playChime([880, 1046]);
        }
      }, (index + 1) * 350);
    });
  };

  const handleSlayBeast = (beastId: string) => {
    playStrike();
    setBeasts((prev) =>
      prev.map((b) => {
        if (b.id === beastId) {
          return { ...b, slain: true };
        }
        return b;
      })
    );

    const beast = beasts.find((b) => b.id === beastId);
    if (beast && !beast.slain) {
      setTimeout(() => {
        playTriumph();
        onRewardClaimed(beast.xpReward, 50, `Slayer of ${beast.name}`);
      }, 300);
    }
  };

  const handleClaimQuest = () => {
    if (isClaimed) return;
    playTriumph();
    onRewardClaimed(quest.xpReward, quest.gpReward, quest.skillUnlocked);
  };

  return (
    <div className="space-y-6">
      {/* Crucible Intro Banner */}
      <div className="rounded-2xl border border-purple-500/30 bg-gradient-to-br from-neutral-900 via-purple-950/20 to-neutral-900 p-6 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-purple-400 font-bold mb-1">
            <Zap className="w-4 h-4" /> [Artifact Inspection & Testing]
          </div>
          <h2 className="text-2xl font-serif font-bold text-neutral-100">
            The Testing Crucible of Harmony
          </h2>
          <p className="text-sm text-neutral-400 mt-1 max-w-xl">
            Ignite the artifact's runtime runes. Flush out the dragons and goblins lurking within memory, logic, and asynchronous race corridors.
          </p>
        </div>

        <button
          onClick={runTestRitual}
          disabled={isRunning}
          className={`px-5 py-3 rounded-xl font-bold text-sm shadow-lg flex items-center justify-center gap-2 transition-all ${
            isRunning
              ? 'bg-neutral-800 text-neutral-400 cursor-not-allowed border border-neutral-700'
              : 'bg-accent hover:bg-accent-hover text-on-accent shadow-purple-500/20'
          }`}
        >
          {isRunning ? (
            <>
              <RefreshCw className="w-4 h-4 animate-spin text-purple-300" />
              <span>Chanting Invocations...</span>
            </>
          ) : (
            <>
              <Flame className="w-4 h-4 text-amber-300 fill-amber-300" />
              <span>Ignite Crucible Test</span>
            </>
          )}
        </button>
      </div>

      {/* Terminal Viewport */}
      <div className="rounded-2xl border border-neutral-800 bg-[#0a0a0a] overflow-hidden shadow-2xl">
        <div className="bg-neutral-900/90 border-b border-neutral-800 px-4 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="flex gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-red-500/60" />
              <span className="w-2.5 h-2.5 rounded-full bg-yellow-500/60" />
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/60" />
            </div>
            <span className="text-xs font-mono text-neutral-400 ms-2 flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5 text-purple-400" />
              <span>Invocation Command:</span>
              <code className="text-amber-300 bg-neutral-950 px-2 py-0.5 rounded border border-neutral-800">
                {quest.testCommand}
              </code>
            </span>
          </div>

          <span className="text-[10px] text-neutral-500 uppercase tracking-widest font-mono">
            {isRunning ? 'TRANSMUTING' : consoleLogs.length > 0 ? 'HARMONIZED' : 'STANDBY'}
          </span>
        </div>

        <div className="p-5 font-mono text-xs text-neutral-300 min-h-[160px] max-h-[280px] overflow-y-auto space-y-1.5 leading-relaxed selection:bg-purple-900 selection:text-purple-100">
          {consoleLogs.length === 0 ? (
            <div className="h-28 flex flex-col items-center justify-center text-neutral-500 text-center">
              <Sparkles className="w-6 h-6 mb-2 opacity-40 text-purple-400" />
              <p>The crucible stands silent.</p>
              <p className="text-[11px] text-neutral-600">Click "Ignite Crucible Test" to inspect runtime output.</p>
            </div>
          ) : (
            consoleLogs.map((log, i) => (
              <div key={i} className="flex items-start gap-2">
                <span className="text-neutral-600 select-none">{String(i + 1).padStart(2, '0')}</span>
                <span className={log.includes('✨') ? 'text-amber-300 font-semibold' : log.includes('🛡️') ? 'text-emerald-400' : 'text-neutral-300'}>
                  {log}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Dragons and Goblins of the Code World */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-serif font-bold text-amber-200 uppercase tracking-wider flex items-center gap-2">
            <Swords className="w-4 h-4 text-red-400" /> Dragons & Goblins of the Artifact (Bugs & Bottlenecks)
          </h3>
          <span className="text-xs text-neutral-400">
            {beasts.filter(b => b.slain).length} of {beasts.length} Banished
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {beasts.map((beast) => (
            <div
              key={beast.id}
              className={`rounded-xl border p-4.5 transition-all ${
                beast.slain
                  ? 'bg-emerald-950/20 border-emerald-800/40 opacity-70'
                  : 'bg-neutral-900/90 border-red-900/40 hover:border-red-700/60'
              }`}
            >
              <div className="flex items-start justify-between gap-2 mb-2">
                <div className="flex items-center gap-2">
                  <div className={`w-7 h-7 rounded-lg flex items-center justify-center ${
                    beast.slain ? 'bg-emerald-500/20 text-emerald-300' : 'bg-red-500/20 text-red-400'
                  }`}>
                    {beast.slain ? <CheckCircle2 className="w-4 h-4" /> : <Bug className="w-4 h-4" />}
                  </div>
                  <div>
                    <h4 className={`text-xs font-serif font-bold ${beast.slain ? 'text-emerald-300 line-through' : 'text-neutral-200'}`}>
                      {beast.name}
                    </h4>
                    <span className="text-[10px] uppercase font-mono text-neutral-400">
                      Tier: {beast.type.toUpperCase()}
                    </span>
                  </div>
                </div>

                <span className="text-[11px] font-mono font-bold text-amber-300 bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                  +{beast.xpReward} XP
                </span>
              </div>

              <p className="text-xs text-neutral-400 mb-3 leading-relaxed">
                {beast.description}
              </p>

              <div className="bg-neutral-950/80 rounded-lg p-2.5 border border-neutral-800 text-[11px] text-neutral-300 mb-3">
                <span className="text-amber-400 font-semibold block mb-0.5">Counter-Spell Remedy:</span>
                {beast.solution}
              </div>

              {!beast.slain ? (
                <button
                  onClick={() => handleSlayBeast(beast.id)}
                  className="w-full py-1.5 rounded-lg bg-red-950/80 hover:bg-red-900 border border-red-700/60 text-red-200 font-medium text-xs flex items-center justify-center gap-1.5 transition-colors shadow-sm"
                >
                  <Swords className="w-3.5 h-3.5 text-red-400" />
                  <span>Slay Bug with Counter-Spell</span>
                </button>
              ) : (
                <div className="text-center text-xs font-semibold text-emerald-400 py-1 flex items-center justify-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Beast Vanquished! (+{beast.xpReward} XP Earned)
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* [Your Progress] Quest Claim Section */}
      <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-r from-amber-950/30 via-neutral-900 to-purple-950/30 p-6 shadow-xl flex flex-col sm:flex-row items-center justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-widest text-amber-400 font-bold mb-1 flex items-center gap-1">
            <Award className="w-4 h-4" /> [Your Progress]
          </div>
          <h3 className="text-lg font-serif font-bold text-neutral-100">
            Quest Completion Spoils
          </h3>
          <p className="text-xs text-neutral-400 mt-1">
            Reap the fruits of this artifact's creation: <strong className="text-indigo-300">+{quest.xpReward} XP</strong>, <strong className="text-yellow-400">+{quest.gpReward} GP</strong>, and unlock skill <strong className="text-emerald-300">"{quest.skillUnlocked}"</strong>.
          </p>
        </div>

        <button
          onClick={handleClaimQuest}
          disabled={isClaimed}
          className={`px-6 py-2.5 rounded-xl font-bold text-xs flex items-center gap-2 transition-all ${
            isClaimed
              ? 'bg-neutral-800 text-neutral-500 border border-neutral-700 cursor-not-allowed'
              : 'bg-accent hover:bg-accent-hover text-on-accent shadow-md shadow-amber-500/20'
          }`}
        >
          {isClaimed ? (
            <>
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              <span>Spoils Inscribed in Tome</span>
            </>
          ) : (
            <>
              <Coins className="w-4 h-4 fill-neutral-950" />
              <span>Claim Quest Rewards</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
};
