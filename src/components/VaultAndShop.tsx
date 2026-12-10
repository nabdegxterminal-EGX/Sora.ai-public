import React, { useState } from 'react';
import { ArchitectProfile, ShopItem, SpellArtifact } from '../types';
import { 
  Package, 
  Coins, 
  Sparkles, 
  BookOpen, 
  Shield, 
  Eye, 
  Check, 
  Scroll, 
  Award, 
  Compass,
  ArrowRight
} from 'lucide-react';
import { playTriumph, playChime } from '../utils/sound';

interface VaultAndShopProps {
  profile: ArchitectProfile;
  shopItems: ShopItem[];
  forgedHistory: SpellArtifact[];
  onPurchaseItem: (item: ShopItem) => void;
  onSelectHistoricalArtifact: (artifact: SpellArtifact) => void;
}

export const VaultAndShop: React.FC<VaultAndShopProps> = ({
  profile,
  shopItems,
  forgedHistory,
  onPurchaseItem,
  onSelectHistoricalArtifact
}) => {
  const [activeTab, setActiveTab] = useState<'inventory' | 'bazaar'>('inventory');

  const getShopIcon = (iconName: string) => {
    switch (iconName) {
      case 'Sparkles': return <Sparkles className="w-5 h-5 text-amber-400" />;
      case 'BookOpen': return <BookOpen className="w-5 h-5 text-indigo-400" />;
      case 'Shield': return <Shield className="w-5 h-5 text-emerald-400" />;
      case 'Eye': return <Eye className="w-5 h-5 text-sky-400" />;
      default: return <Coins className="w-5 h-5 text-yellow-400" />;
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Header & Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-neutral-900/80 border border-neutral-800 p-4 rounded-2xl">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-300">
            <Package className="w-5 h-5" />
          </div>
          <div>
            <h3 className="font-serif font-bold text-amber-100 text-base">
              The Architect's Vault & Mystic Bazaar
            </h3>
            <p className="text-xs text-neutral-400">
              Review your forged history or spend your earned GP on powerful enhancements.
            </p>
          </div>
        </div>

        <div className="flex bg-neutral-950 p-1 rounded-xl border border-neutral-800 text-xs self-start sm:self-auto">
          <button
            onClick={() => {
              setActiveTab('inventory');
              playChime([523]);
            }}
            className={`px-3.5 py-1.5 rounded-lg flex items-center gap-1.5 transition-all ${
              activeTab === 'inventory'
                ? 'bg-amber-500/20 text-amber-200 font-semibold'
                : 'text-neutral-400 hover:text-neutral-200'
            }`}
          >
            <Scroll className="w-3.5 h-3.5 text-amber-400" />
            <span>Artifact Inventory ({forgedHistory.length})</span>
          </button>

          <button
            onClick={() => {
              setActiveTab('bazaar');
              playChime([659]);
            }}
            className={`px-3.5 py-1.5 rounded-lg flex items-center gap-1.5 transition-all ${
              activeTab === 'bazaar'
                ? 'bg-yellow-500/20 text-yellow-200 font-semibold'
                : 'text-neutral-400 hover:text-neutral-200'
            }`}
          >
            <Coins className="w-3.5 h-3.5 text-yellow-400" />
            <span>Mystic Bazaar ({profile.gp} GP)</span>
          </button>
        </div>
      </div>

      {activeTab === 'inventory' ? (
        /* Inventory History */
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-xs uppercase tracking-widest text-amber-400 font-bold flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5" /> Forged Artifacts in this Session
            </h4>
            <span className="text-xs text-neutral-400">
              {profile.unlockedSkills.length} Arcane Skills Mastered
            </span>
          </div>

          {/* Mastered Skills Bar */}
          <div className="bg-neutral-950 border border-neutral-800 p-4 rounded-xl">
            <span className="text-[10px] uppercase tracking-wider text-neutral-500 font-semibold block mb-2">
              Mastered Arcane Skills
            </span>
            <div className="flex flex-wrap gap-2">
              {profile.unlockedSkills.map((skill, idx) => (
                <span
                  key={idx}
                  className="inline-flex items-center gap-1.5 text-xs bg-purple-950/60 border border-purple-800/60 text-purple-200 px-3 py-1 rounded-full shadow-sm"
                >
                  <Award className="w-3 h-3 text-purple-400" />
                  {skill}
                </span>
              ))}
            </div>
          </div>

          {/* List of artifacts */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {forgedHistory.map((item) => (
              <div
                key={item.id}
                onClick={() => onSelectHistoricalArtifact(item)}
                className="group p-5 rounded-2xl bg-neutral-900/60 border border-neutral-800 hover:border-amber-500/40 hover:bg-neutral-900 transition-all cursor-pointer flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between text-[11px] mb-2 font-mono">
                    <span className="text-amber-400">{item.school}</span>
                    <span className="text-neutral-500">{item.difficulty}</span>
                  </div>
                  <h4 className="text-sm font-serif font-bold text-neutral-100 group-hover:text-amber-300 transition-colors">
                    {item.title}
                  </h4>
                  <p className="text-xs text-neutral-400 mt-1 line-clamp-2 italic">
                    "{item.lore}"
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-neutral-800/60 flex items-center justify-between text-xs">
                  <span className="text-emerald-400 font-medium">Skill: {item.skillUnlocked}</span>
                  <span className="text-amber-400 font-medium flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                    Inspect <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        /* The Mystic Bazaar */
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h4 className="text-xs uppercase tracking-widest text-yellow-400 font-bold flex items-center gap-1.5">
              <Coins className="w-3.5 h-3.5" /> Spells, Hints & Optimization Catalysts
            </h4>
            <span className="text-xs font-mono font-bold text-yellow-300 bg-yellow-500/10 px-2 py-0.5 rounded border border-yellow-500/20">
              Pouch: {profile.gp} GP
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {shopItems.map((item) => {
              const canAfford = profile.gp >= item.cost;

              return (
                <div
                  key={item.id}
                  className={`p-5 rounded-2xl border transition-all flex flex-col justify-between ${
                    item.purchased
                      ? 'bg-neutral-950/70 border-neutral-800 opacity-60'
                      : 'bg-neutral-900/80 border-neutral-800 hover:border-yellow-500/40'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3 mb-2">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-neutral-950 border border-neutral-800 flex items-center justify-center">
                          {getShopIcon(item.iconName)}
                        </div>
                        <div>
                          <h4 className="text-sm font-serif font-bold text-neutral-100">
                            {item.name}
                          </h4>
                          <span className="text-[10px] uppercase font-mono text-neutral-500">
                            School: {item.school}
                          </span>
                        </div>
                      </div>

                      <span className="text-xs font-mono font-bold text-yellow-400 bg-yellow-500/10 px-2.5 py-1 rounded-lg border border-yellow-500/20">
                        {item.cost} GP
                      </span>
                    </div>

                    <p className="text-xs text-neutral-400 mt-2 leading-relaxed">
                      {item.description}
                    </p>

                    <div className="mt-3 bg-neutral-950 p-2.5 rounded-lg border border-neutral-800/80 text-[11px] text-amber-200">
                      <strong className="text-amber-400">Blessing: </strong>
                      {item.effect}
                    </div>
                  </div>

                  <div className="mt-4 pt-3 border-t border-neutral-800/60 flex justify-end">
                    {item.purchased ? (
                      <span className="text-xs font-semibold text-emerald-400 flex items-center gap-1.5 py-1">
                        <Check className="w-4 h-4" /> Bound to Soul
                      </span>
                    ) : (
                      <button
                        onClick={() => {
                          if (canAfford) {
                            playTriumph();
                            onPurchaseItem(item);
                          }
                        }}
                        disabled={!canAfford}
                        className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                          canAfford
                            ? 'bg-accent hover:bg-accent-hover text-on-accent shadow-md shadow-yellow-500/20'
                            : 'bg-neutral-800 text-neutral-500 cursor-not-allowed border border-neutral-700'
                        }`}
                      >
                        <Coins className="w-3.5 h-3.5 fill-current" />
                        <span>Acquire Catalyst</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
