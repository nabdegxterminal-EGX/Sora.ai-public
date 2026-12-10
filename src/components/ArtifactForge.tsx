import React, { useState } from 'react';
import { SpellArtifact, SchoolOfMagic, DifficultyLevel } from '../types';
import { Hammer, Sparkles, Feather, Wand2, Shield, Flame, BookOpen } from 'lucide-react';
import { playTriumph, playChime } from '../utils/sound';

interface ArtifactForgeProps {
  onArtifactForged: (artifact: SpellArtifact) => void;
}

export const ArtifactForge: React.FC<ArtifactForgeProps> = ({ onArtifactForged }) => {
  const [questTitle, setQuestTitle] = useState('');
  const [school, setSchool] = useState<SchoolOfMagic>('Python (Transmutation)');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('Advanced Mage');
  const [ingredientsText, setIngredientsText] = useState('pynput, cryptography, os');
  const [intentLore, setIntentLore] = useState('');
  const [isForging, setIsForging] = useState(false);

  // Pre-configured mystical templates the Supreme Architect can summon with one click
  const presetQuests = [
    {
      title: 'The Shadow Whisperer (System Keystroke Telepathy)',
      school: 'Python (Transmutation)' as SchoolOfMagic,
      diff: 'Advanced Mage' as DifficultyLevel,
      ingredients: 'pynput, logging, threading',
      lore: 'Listen to the delicate whispers of the physical keys, recording keystrokes into a crystal vault for auditing and analysis.'
    },
    {
      title: 'The Aegis JWT Sanctum (Cryptographic Token Gate)',
      school: 'TypeScript (Conjuration)' as SchoolOfMagic,
      diff: 'Adept Mage' as DifficultyLevel,
      ingredients: 'jose, crypto, express',
      lore: 'Inscribe an unbreakable RS256 ring of trust that verifies visitor credentials in sub-millisecond astral leaps.'
    },
    {
      title: 'The Chrono-Cache (Zero-Alloc Concurrent LRU)',
      school: 'Rust (Abjuration)' as SchoolOfMagic,
      diff: 'Legendary Archmage' as DifficultyLevel,
      ingredients: 'hashbrown, parking_lot, criterion',
      lore: 'A high-frequency memory cache that banishes eviction latency and defies cache stampede goblins.'
    },
    {
      title: 'The Perceptron of Primal Sight',
      school: 'Python (Transmutation)' as SchoolOfMagic,
      diff: 'Adept Mage' as DifficultyLevel,
      ingredients: 'numpy, math, matplotlib',
      lore: 'Awaken an artificial neural synapse from mathematical first principles, training weights with backpropagation sorcery.'
    }
  ];

  const applyPreset = (preset: typeof presetQuests[0]) => {
    setQuestTitle(preset.title);
    setSchool(preset.school);
    setDifficulty(preset.diff);
    setIngredientsText(preset.ingredients);
    setIntentLore(preset.lore);
    playChime([523, 659]);
  };

  const handleForge = (e: React.FormEvent) => {
    e.preventDefault();
    if (!questTitle.trim()) return;

    setIsForging(true);
    playChime([440, 554, 659, 880]);

    setTimeout(() => {
      const id = `forged-${Date.now()}`;
      const ingredients = ingredientsText.split(',').map((s) => s.trim()).filter(Boolean);
      const lang = school.toLowerCase().includes('python')
        ? 'python'
        : school.toLowerCase().includes('rust')
        ? 'rust'
        : school.toLowerCase().includes('sql')
        ? 'sql'
        : 'typescript';

      // Tailored generated spell code following the Keeper's format
      let generatedCode = '';
      if (lang === 'python') {
        generatedCode = `# [crez] - The Scroll of ${questTitle}
# Inscribed by the Keeper of Words for the Supreme Architect
import sys
import time

# Amulet of Invisibility: Shielding system handles and initializing catalysts
${ingredients.map(ing => `# Catalyzing ${ing}`).join('\n')}

# Cauldron of Recording: The sanctum where state and captured phenomena brew
class ArcaneCauldron:
    def __init__(self, name: str):
        self.name = name
        self.artifacts = []
        print(f"✨ [Cauldron] {self.name} ignited in memory.")

    def imbue(self, data: str):
        self.artifacts.append({"rune": data, "timestamp": time.time()})
        print(f"🔮 [Rune Inscribed] Captured '{data}' into the eternal ledger.")

# Ritual of Invocation: The core spell mechanics executing with clean architecture
def cast_spell_ritual():
    cauldron = ArcaneCauldron("${questTitle}")
    for i in range(1, 4):
        cauldron.imbue(f"Invocation tier {i}")
        time.sleep(0.1)
    return cauldron.artifacts

# Beacon of Initiation: Closing the circle and broadcasting results
if __name__ == "__main__":
    print("📜 [Spell Scroll Unfurled] Executing ritual...")
    results = cast_spell_ritual()
    print(f"🛡️ [Ritual Sealed] {len(results)} runes successfully forged.")`;
      } else {
        generatedCode = `// [crez] - The Scroll of ${questTitle}
// Inscribed by the Keeper of Words for the Supreme Architect

// Amulet of Invisibility & Types: Pure invariants and defense
${ingredients.map(ing => `// Catalyzing ${ing}`).join('\n')}
export interface ArcaneArtifact {
  sigil: string;
  resonance: number;
  unlockedAt: number;
}

// Cauldron of State: Holding active mystical operations
export class ForgeSanctum {
  private inventory: ArcaneArtifact[] = [];

  constructor(public readonly title: string) {
    console.log(\`🔮 [Sanctum] \${this.title} forged in the astral realm.\`);
  }

  // Ritual of Invocation: Executing clean architectural logic
  public channel(sigil: string, resonance: number): ArcaneArtifact {
    const artifact: ArcaneArtifact = {
      sigil,
      resonance,
      unlockedAt: Date.now()
    };
    this.inventory.push(artifact);
    console.log(\`✨ [Rune Inscribed] Bound \${sigil} with resonance \${resonance}Hz\`);
    return artifact;
  }
}

// Beacon of Initiation: Firing the primal spark
const sanctum = new ForgeSanctum("${questTitle}");
sanctum.channel("Prime-Logic-Sigil", 432);`;
      }

      const newArtifact: SpellArtifact = {
        id,
        title: questTitle,
        school,
        language: lang,
        difficulty,
        ingredients: ingredients.length > 0 ? ingredients : ['Standard Spellcaster Libs'],
        lore: intentLore || `Forged upon the request of the Supreme Architect to conquer the challenges of ${school}.`,
        spellCode: generatedCode,
        arcaneCommentary: {
          amulet: 'Imports and catalysts ward the program scope from undefined behavior.',
          cauldron: 'State container guarantees zero memory degradation and thread-safe encapsulation.',
          ritual: 'Deterministic sequence executing without unhandled exception hazards.',
          beacon: 'Clean termination verifying that all handles close without socket or memory leaks.'
        },
        testCommand: `${lang === 'python' ? 'python' : 'tsx'} artifact_${id}.${lang === 'python' ? 'py' : 'ts'}`,
        simulatedOutput: [
          `📜 [Spell Scroll Unfurled] Reading ${questTitle}...`,
          `✨ [Catalysts Bound] ${ingredients.join(', ')} verified in environment.`,
          `🔮 [Ritual Cast] All invariants validated without panic.`,
          `🛡️ [Completion] Artifact active and enduring.`
        ],
        beasts: [
          {
            id: `beast-${Date.now()}-1`,
            name: 'The Shadow Goblin of Silent Failure',
            type: 'goblin',
            description: 'Swallows exceptions silently, leaving the Architect in dark confusion.',
            solution: 'Enrich logs and raise descriptive domain exceptions.',
            slain: false,
            xpReward: 150
          },
          {
            id: `beast-${Date.now()}-2`,
            name: 'The Wyrm of Unbounded Growth',
            type: 'dragon',
            description: 'Hoards items in the cauldron array indefinitely until system memory collapses.',
            solution: 'Enforce ring buffer eviction or maximum capacity bounds.',
            slain: false,
            xpReward: 280
          }
        ],
        xpReward: difficulty === 'Legendary Archmage' ? 800 : difficulty === 'Advanced Mage' ? 500 : 350,
        gpReward: difficulty === 'Legendary Archmage' ? 300 : difficulty === 'Advanced Mage' ? 180 : 120,
        skillUnlocked: `Architect of ${questTitle.split(' ')[0]}`,
        dateForged: new Date().toLocaleDateString()
      };

      setIsForging(false);
      playTriumph();
      onArtifactForged(newArtifact);
    }, 1200);
  };

  return (
    <div className="space-y-6">
      {/* Banner */}
      <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-br from-neutral-900 via-amber-950/20 to-neutral-900 p-6 shadow-xl relative overflow-hidden">
        <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-amber-400 font-bold mb-1">
          <Hammer className="w-4 h-4" /> [The Supreme Architect's Anvil]
        </div>
        <h2 className="text-2xl font-serif font-bold text-neutral-100">
          Forge a Custom Arcane Artifact
        </h2>
        <p className="text-sm text-neutral-400 mt-1 max-w-2xl">
          Instruct the Keeper of Words to inscribe any program or algorithm into reality. Name your quest, specify your ingredients, and witness the magic take form.
        </p>

        {/* Quick Invocations */}
        <div className="mt-5 pt-4 border-t border-neutral-800/80">
          <div className="text-xs text-neutral-400 font-medium mb-2.5 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" /> Summon Quick Quest Templates:
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {presetQuests.map((preset, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => applyPreset(preset)}
                className="text-start p-3 rounded-xl bg-neutral-950/70 border border-neutral-800 hover:border-amber-500/40 hover:bg-neutral-900 transition-all group"
              >
                <div className="text-xs font-serif font-bold text-amber-200 group-hover:text-amber-300 truncate">
                  {preset.title.split('(')[0]}
                </div>
                <div className="text-[10px] text-neutral-500 mt-1 font-mono">
                  {preset.school.split(' ')[0]} • {preset.diff}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Forge Form */}
      <form onSubmit={handleForge} className="rounded-2xl border border-neutral-800 bg-neutral-950 p-6 shadow-2xl space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Quest Name */}
          <div className="space-y-1.5 md:col-span-2">
            <label className="text-xs font-semibold text-neutral-300 flex items-center gap-1.5">
              <Feather className="w-3.5 h-3.5 text-amber-400" /> Quest Title & Artifact Name
            </label>
            <input
              type="text"
              required
              value={questTitle}
              onChange={(e) => setQuestTitle(e.target.value)}
              placeholder="e.g. The Shadow Whisperer (Keylogger) or The Spectral Raytracer"
              className="w-full bg-neutral-900 border border-neutral-800 rounded-xl px-4 py-2.5 text-sm text-neutral-100 placeholder:text-neutral-600 focus:outline-none focus:border-amber-500/60 focus:ring-1 focus:ring-amber-500/40"
            />
          </div>

          {/* School of Magic */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-neutral-300 flex items-center gap-1.5">
              <Wand2 className="w-3.5 h-3.5 text-purple-400" /> School of Magic (Language)
            </label>
            <select
              value={school}
              onChange={(e) => setSchool(e.target.value as SchoolOfMagic)}
              className="w-full bg-neutral-900 border border-neutral-800 rounded-xl px-4 py-2.5 text-sm text-neutral-100 focus:outline-none focus:border-amber-500/60"
            >
              <option value="Python (Transmutation)">Python (Transmutation)</option>
              <option value="TypeScript (Conjuration)">TypeScript (Conjuration)</option>
              <option value="Rust (Abjuration)">Rust (Abjuration)</option>
              <option value="C++ (Evocation)">C++ (Evocation)</option>
              <option value="SQL (Divination)">SQL (Divination)</option>
              <option value="WebGL (Illusion)">WebGL (Illusion)</option>
            </select>
          </div>

          {/* Difficulty */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-neutral-300 flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-indigo-400" /> Difficulty Level
            </label>
            <select
              value={difficulty}
              onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
              className="w-full bg-neutral-900 border border-neutral-800 rounded-xl px-4 py-2.5 text-sm text-neutral-100 focus:outline-none focus:border-amber-500/60"
            >
              <option value="Novice">Novice</option>
              <option value="Adept Mage">Adept Mage</option>
              <option value="Advanced Mage">Advanced Mage</option>
              <option value="Legendary Archmage">Legendary Archmage</option>
            </select>
          </div>

          {/* Ingredients */}
          <div className="space-y-1.5 md:col-span-2">
            <label className="text-xs font-semibold text-neutral-300 flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-emerald-400" /> Required Catalysts & Libraries (comma separated)
            </label>
            <input
              type="text"
              value={ingredientsText}
              onChange={(e) => setIngredientsText(e.target.value)}
              placeholder="e.g. pynput, requests, asyncio, tokio"
              className="w-full bg-neutral-900 border border-neutral-800 rounded-xl px-4 py-2.5 text-sm text-neutral-100 placeholder:text-neutral-600 focus:outline-none focus:border-amber-500/60"
            />
          </div>

          {/* Lore / Description */}
          <div className="space-y-1.5 md:col-span-2">
            <label className="text-xs font-semibold text-neutral-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-400" /> Purpose Lore & Intent
            </label>
            <textarea
              rows={2}
              value={intentLore}
              onChange={(e) => setIntentLore(e.target.value)}
              placeholder="Describe what grand deed this artifact shall accomplish in the realm..."
              className="w-full bg-neutral-900 border border-neutral-800 rounded-xl px-4 py-2.5 text-sm text-neutral-100 placeholder:text-neutral-600 focus:outline-none focus:border-amber-500/60"
            />
          </div>
        </div>

        {/* Forge Action Button */}
        <div className="pt-2 flex justify-end">
          <button
            type="submit"
            disabled={isForging || !questTitle.trim()}
            className={`px-6 py-3 rounded-xl font-bold text-sm shadow-xl flex items-center gap-2 transition-all ${
              isForging || !questTitle.trim()
                ? 'bg-neutral-800 text-neutral-500 cursor-not-allowed border border-neutral-700'
                : 'bg-accent hover:bg-accent-hover text-on-accent shadow-amber-500/20'
            }`}
          >
            {isForging ? (
              <>
                <Flame className="w-4 h-4 animate-bounce text-neutral-900" />
                <span>Inscribing Spell Scroll with [crez]...</span>
              </>
            ) : (
              <>
                <Hammer className="w-4 h-4 fill-neutral-950" />
                <span>Forge Artifact & Inscribe Scroll</span>
              </>
            )}
          </button>
        </div>
      </form>
    </div>
  );
};
