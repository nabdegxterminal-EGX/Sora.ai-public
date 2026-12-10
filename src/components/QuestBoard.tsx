import React, { useState } from 'react';
import { SpellArtifact, SchoolOfMagic, DifficultyLevel } from '../types';
import { Scroll, Zap, Shield, Sparkles, Filter, ChevronRight, Award, Coins } from 'lucide-react';
import { playChime } from '../utils/sound';

interface QuestBoardProps {
  quests: SpellArtifact[];
  activeQuestId: string;
  onSelectQuest: (questId: string) => void;
  onOpenCrucible: (questId: string) => void;
}

export const QuestBoard: React.FC<QuestBoardProps> = ({
  quests,
  activeQuestId,
  onSelectQuest,
  onOpenCrucible
}) => {
  const [selectedSchool, setSelectedSchool] = useState<string>('All');
  const [selectedDiff, setSelectedDiff] = useState<string>('All');

  const schools = ['All', 'Python (Transmutation)', 'TypeScript (Conjuration)', 'Rust (Abjuration)', 'SQL (Divination)'];
  const difficulties = ['All', 'Novice', 'Adept Mage', 'Advanced Mage', 'Legendary Archmage'];

  const filteredQuests = quests.filter((q) => {
    const matchesSchool = selectedSchool === 'All' || q.school === selectedSchool;
    const matchesDiff = selectedDiff === 'All' || q.difficulty === selectedDiff;
    return matchesSchool && matchesDiff;
  });

  const getDifficultyColor = (diff: DifficultyLevel) => {
    switch (diff) {
      case 'Novice': return 'text-emerald-400 bg-emerald-950/40 border-emerald-800/60';
      case 'Adept Mage': return 'text-sky-400 bg-sky-950/40 border-sky-800/60';
      case 'Advanced Mage': return 'text-purple-400 bg-purple-950/40 border-purple-800/60';
      case 'Legendary Archmage': return 'text-amber-400 bg-amber-950/40 border-amber-800/60 shadow-sm shadow-amber-500/20';
    }
  };

  const getSchoolBadgeColor = (school: SchoolOfMagic) => {
    if (school.includes('Python')) return 'text-yellow-300 bg-yellow-950/40 border-yellow-700/50';
    if (school.includes('TypeScript')) return 'text-blue-300 bg-blue-950/40 border-blue-700/50';
    if (school.includes('Rust')) return 'text-orange-300 bg-orange-950/40 border-orange-700/50';
    if (school.includes('SQL')) return 'text-cyan-300 bg-cyan-950/40 border-cyan-700/50';
    return 'text-purple-300 bg-purple-950/40 border-purple-700/50';
  };

  return (
    <div className="space-y-6">
      {/* Board Briefing Banner */}
      <div className="relative overflow-hidden rounded-2xl border border-amber-500/20 bg-gradient-to-br from-neutral-900/90 via-purple-950/20 to-neutral-900/90 p-6 shadow-xl">
        <div className="absolute -right-6 -bottom-6 w-36 h-36 bg-amber-500/5 rounded-full blur-2xl pointer-events-none" />
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-amber-400 font-semibold mb-1">
              <Scroll className="w-4 h-4" /> Grand Quest Roster
            </div>
            <h2 className="text-2xl font-serif font-bold text-amber-50">
              Artifacts Awaiting Creation
            </h2>
            <p className="text-sm text-neutral-400 mt-1 max-w-2xl">
              Choose an arcane endeavor to inscribe into the scrolls. Each artifact brings pristine logic, new combat skills, and bountiful gold.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto text-xs bg-neutral-900 border border-neutral-800 px-3 py-2 rounded-xl text-neutral-300">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <span>{quests.length} Quests in Grimoire</span>
          </div>
        </div>

        {/* Filter Controls */}
        <div className="mt-6 pt-5 border-t border-neutral-800/80 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs text-neutral-400">
            <Filter className="w-3.5 h-3.5 text-amber-400" /> Filter:
          </div>

          {/* School filter */}
          <div className="flex flex-wrap gap-1.5">
            {schools.map((school) => (
              <button
                key={school}
                onClick={() => {
                  setSelectedSchool(school);
                  playChime([523.25]);
                }}
                className={`text-xs px-2.5 py-1 rounded-lg border transition-all ${
                  selectedSchool === school
                    ? 'bg-amber-500/20 text-amber-200 border-amber-500/50 shadow-sm'
                    : 'bg-neutral-900 text-neutral-400 border-neutral-800 hover:border-neutral-700 hover:text-neutral-200'
                }`}
              >
                {school === 'All' ? 'All Schools' : school.split(' ')[0]}
              </button>
            ))}
          </div>

          <div className="h-4 w-px bg-neutral-800 hidden sm:block" />

          {/* Difficulty filter */}
          <div className="flex flex-wrap gap-1.5">
            {difficulties.map((diff) => (
              <button
                key={diff}
                onClick={() => {
                  setSelectedDiff(diff);
                  playChime([587.33]);
                }}
                className={`text-xs px-2.5 py-1 rounded-lg border transition-all ${
                  selectedDiff === diff
                    ? 'bg-indigo-500/20 text-indigo-200 border-indigo-500/50 shadow-sm'
                    : 'bg-neutral-900 text-neutral-400 border-neutral-800 hover:border-neutral-700 hover:text-neutral-200'
                }`}
              >
                {diff}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Quest Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {filteredQuests.map((quest) => {
          const isActive = quest.id === activeQuestId;

          return (
            <div
              key={quest.id}
              className={`group relative rounded-2xl border transition-all duration-300 p-5 flex flex-col justify-between ${
                isActive
                  ? 'bg-gradient-to-b from-neutral-900 to-amber-950/20 border-amber-500/50 shadow-lg shadow-amber-500/10'
                  : 'bg-neutral-900/70 border-neutral-800/80 hover:border-neutral-700 hover:bg-neutral-900'
              }`}
            >
              {isActive && (
                <div className="absolute top-3 end-3 flex items-center gap-1 text-[10px] font-bold text-amber-300 uppercase tracking-widest bg-amber-500/20 px-2 py-0.5 rounded-full border border-amber-500/30">
                  <span className="w-1.5 h-1.5 rounded-full bg-accent animate-ping" />
                  Active Inscription
                </div>
              )}

              <div>
                {/* Meta Badges */}
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  <span className={`text-[11px] font-medium px-2.5 py-0.5 rounded-md border ${getSchoolBadgeColor(quest.school)}`}>
                    {quest.school}
                  </span>
                  <span className={`text-[11px] font-medium px-2 py-0.5 rounded-md border ${getDifficultyColor(quest.difficulty)}`}>
                    {quest.difficulty}
                  </span>
                </div>

                {/* Quest Title & Lore */}
                <h3 className="text-lg font-serif font-bold text-amber-100 group-hover:text-amber-300 transition-colors">
                  {quest.title}
                </h3>
                <p className="text-xs text-neutral-400 mt-2 line-clamp-2 italic leading-relaxed">
                  "{quest.lore}"
                </p>

                {/* Ingredients checklist */}
                <div className="mt-4 pt-3 border-t border-neutral-800/60">
                  <div className="text-[10px] text-neutral-500 uppercase tracking-wider mb-1.5 font-semibold">
                    Required Catalysts & Libraries
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {quest.ingredients.map((ing, i) => (
                      <span key={i} className="text-[11px] font-mono bg-neutral-950 text-neutral-300 px-2 py-0.5 rounded border border-neutral-800">
                        {ing}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* Bottom Actions & Rewards */}
              <div className="mt-5 pt-3 border-t border-neutral-800/60 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 text-xs">
                  <span className="text-indigo-300 font-semibold flex items-center gap-1">
                    <Award className="w-3.5 h-3.5" /> +{quest.xpReward} XP
                  </span>
                  <span className="text-yellow-400 font-semibold flex items-center gap-1">
                    <Coins className="w-3.5 h-3.5" /> +{quest.gpReward} GP
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      onSelectQuest(quest.id);
                      playChime();
                    }}
                    className={`text-xs px-3 py-1.5 rounded-xl font-medium flex items-center gap-1.5 transition-all ${
                      isActive
                        ? 'bg-accent text-on-accent font-semibold shadow-md shadow-amber-500/20'
                        : 'bg-neutral-800 text-neutral-200 hover:bg-neutral-700 hover:text-white'
                    }`}
                  >
                    <Scroll className="w-3.5 h-3.5" />
                    <span>{isActive ? 'View Scroll' : 'Select Quest'}</span>
                  </button>
                  <button
                    onClick={() => {
                      onOpenCrucible(quest.id);
                      playChime([659.25, 783.99]);
                    }}
                    className="text-xs px-3 py-1.5 rounded-xl bg-purple-950/80 hover:bg-purple-900 border border-purple-800/60 text-purple-200 transition-colors flex items-center gap-1"
                    title="Test artifact against dragons and goblins"
                  >
                    <Zap className="w-3.5 h-3.5 text-purple-400" />
                    <span>Crucible</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
