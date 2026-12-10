export type SchoolOfMagic = 
  | 'Python (Transmutation)' 
  | 'TypeScript (Conjuration)' 
  | 'Rust (Abjuration)' 
  | 'C++ (Evocation)' 
  | 'SQL (Divination)' 
  | 'WebGL (Illusion)';

export type DifficultyLevel = 'Novice' | 'Adept Mage' | 'Advanced Mage' | 'Legendary Archmage';

export interface BugBeast {
  id: string;
  name: string;
  type: 'goblin' | 'dragon' | 'golem' | 'phantom';
  description: string;
  solution: string;
  slain: boolean;
  xpReward: number;
}

export interface SpellArtifact {
  id: string;
  title: string;
  school: SchoolOfMagic;
  language: string;
  difficulty: DifficultyLevel;
  ingredients: string[];
  lore: string;
  spellCode: string;
  arcaneCommentary: {
    amulet: string;
    cauldron: string;
    ritual: string;
    beacon: string;
  };
  testCommand: string;
  simulatedOutput: string[];
  beasts: BugBeast[];
  xpReward: number;
  gpReward: number;
  skillUnlocked: string;
  dateForged?: string;
}

export interface ArchitectProfile {
  name: string;
  title: string;
  xp: number;
  gp: number;
  rank: string;
  unlockedSkills: string[];
  inventory: string[];
}

export interface ShopItem {
  id: string;
  name: string;
  cost: number;
  iconName: string;
  description: string;
  school: string;
  effect: string;
  purchased: boolean;
}
