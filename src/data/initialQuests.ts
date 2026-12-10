import { SpellArtifact, ShopItem } from '../types';

export const INITIAL_QUESTS: SpellArtifact[] = [
  {
    id: 'quest-astral-scraper',
    title: 'Astral Scraper of the Wandering Webs',
    school: 'Python (Transmutation)',
    language: 'python',
    difficulty: 'Advanced Mage',
    ingredients: ['httpx (Astral Tether)', 'beautifulsoup4 (Scrying Eye)', 'asyncio (Time Dilation Engine)'],
    lore: 'Cast your ethereal net into the shimmering streams of the Global Net, harvesting ancient knowledge from hidden nodes without alerting the Gatekeeper Golems.',
    spellCode: `# [crez] - The Scroll of the Astral Scraper
import asyncio
import httpx
from bs4 import BeautifulSoup

# Amulet of Inconspicuous Passage: Custom headers masking mortal footprints
ASTRONOMIC_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Harmony-Bard/4.2",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
}

# Cauldron of Extraction: Boiling raw markup into crystalized runes
def distill_page_essence(html_stream: str) -> list[dict]:
    scrying_eye = BeautifulSoup(html_stream, "html.parser")
    gleaned_artifacts = []
    
    # Seeking all glowing headings within the tapestry
    for heading in scrying_eye.find_all(["h1", "h2", "h3"]):
        gleaned_artifacts.append({
            "sigil": heading.name,
            "inscription": heading.get_text(strip=True)
        })
    return gleaned_artifacts

# Ritual of Scrying: Traversing the ethereal web asynchronously
async def cast_astral_probe(target_nexus: str):
    async with httpx.AsyncClient(headers=ASTRONOMIC_HEADERS, timeout=12.0) as astral_gate:
        response = await astral_gate.get(target_nexus)
        response.raise_for_status()
        
        # Transmuting byte stream to mortal speech
        artifacts = distill_page_essence(response.text)
        print(f"✨ [Astral Scraper] Harvested {len(artifacts)} runic fragments from {target_nexus}")
        return artifacts

# Beacon of Initiation: Unfurl the incantation across 3 concurrent portals
async def main():
    portals = [
        "https://news.ycombinator.com",
        "https://en.wikipedia.org/wiki/Magic",
        "https://github.com"
    ]
    tasks = [cast_astral_probe(p) for p in portals]
    results = await asyncio.gather(*tasks, return_exceptions=True)
    return results

if __name__ == "__main__":
    asyncio.run(main())`,
    arcaneCommentary: {
      amulet: 'ASTRONOMIC_HEADERS cloaks requests in human guise to soothe the firewall sentinels.',
      cauldron: 'distill_page_essence transmutes unruly chaotic DOM trees into pristine structured records.',
      ritual: 'cast_astral_probe handles ethereal timeouts and asynchronous HTTP dispatching.',
      beacon: 'asyncio.gather opens simultaneous planar rifts for unhindered parallel harvesting.'
    },
    testCommand: 'python astral_scraper.py --nexus "https://news.ycombinator.com"',
    simulatedOutput: [
      '[Astral Realm] Binding to port 443 with TLS 1.3 handshakes...',
      '[Amulet] User-Agent forged: Harmony-Bard/4.2...',
      '[Portal 1] news.ycombinator.com accessed (HTTP 200 OK, 14.2kb)',
      '✨ [Astral Scraper] Harvested 34 runic fragments from news.ycombinator.com',
      '[Portal 2] en.wikipedia.org/wiki/Magic accessed (HTTP 200 OK, 88.6kb)',
      '✨ [Astral Scraper] Harvested 112 runic fragments from Wikipedia',
      '[Beacon] All planar gates closed cleanly in 0.482s. Mana consumed: 12mp.'
    ],
    beasts: [
      {
        id: 'beast-1',
        name: 'The 429 Rate-Limiter Goblin',
        type: 'goblin',
        description: 'A greedy imp that screams "Too Many Invocations!" when the scraper casts too rapidly.',
        solution: 'Apply the "Tincture of Exponential Backoff" with jitter delay in httpx.',
        slain: false,
        xpReward: 120
      },
      {
        id: 'beast-2',
        name: 'The Dragon of Malformed HTML',
        type: 'dragon',
        description: 'A hydra whose mismatched closing tags crash naive regular expression spells.',
        solution: 'Wield BeautifulSoup with lxml parser to safely swallow broken markup without throwing panic spells.',
        slain: false,
        xpReward: 250
      }
    ],
    xpReward: 500,
    gpReward: 180,
    skillUnlocked: 'Weaver of Astral Threads I'
  },
  {
    id: 'quest-chrono-stream',
    title: 'Chrono-Stream Reactive Event Beacon',
    school: 'TypeScript (Conjuration)',
    language: 'typescript',
    difficulty: 'Adept Mage',
    ingredients: ['ws (Runic WebSocket Channel)', 'zod (Seal of True Types)', 'rxjs (Ethereal Pipe Flows)'],
    lore: 'Forge a celestial conduit that broadcasts heartbeat ticks and telepathic messages between mortal clients across the Infinite Library.',
    spellCode: `// [crez] - The Scroll of the Chrono-Stream Beacon
import { WebSocketServer, WebSocket } from 'ws';
import { z } from 'zod';

// Amulet of Schema Verification: Ward against demonic payloads
const MessageSigil = z.object({
  author: z.string().min(1),
  channel: z.enum(['alchemy', 'lore', 'sorcery']),
  chant: z.string().max(500),
  timestamp: z.number().default(() => Date.now())
});

type SacredMessage = z.infer<typeof MessageSigil>;

// Cauldron of Connected Souls: Holding active mystic connections
class ChronoBeacon {
  private sanctuary = new Set<WebSocket>();

  constructor(private port: number) {
    const portal = new WebSocketServer({ port: this.port });
    console.log(\`🔮 [Chrono-Stream] Beacon ignited upon ethereal port \${this.port}\`);

    portal.on('connection', (socket) => this.welcomeAcolyte(socket));
  }

  // Ritual of Communion: Binding an acolyte into the circle
  private welcomeAcolyte(socket: WebSocket) {
    this.sanctuary.add(socket);
    socket.send(JSON.stringify({ realm: "Harmony-RPG", notice: "Soul bound to Chrono-Stream" }));

    socket.on('message', (rawRunes) => {
      try {
        const parsed = JSON.parse(rawRunes.toString());
        const validated = MessageSigil.parse(parsed);
        this.broadcastChant(validated, socket);
      } catch (curse) {
        socket.send(JSON.stringify({ error: "Corrupted Sigil Rejected", details: String(curse) }));
      }
    });

    socket.on('close', () => this.sanctuary.delete(socket));
  }

  // Beacon of Echoes: Radiating verified spells to all attuned spirits
  public broadcastChant(message: SacredMessage, sender: WebSocket) {
    const scroll = JSON.stringify(message);
    for (const spirit of this.sanctuary) {
      if (spirit !== sender && spirit.readyState === WebSocket.OPEN) {
        spirit.send(scroll);
      }
    }
  }
}

// Sparking the eternal flame
const beacon = new ChronoBeacon(8080);`,
    arcaneCommentary: {
      amulet: 'MessageSigil warded with Zod prevents type corruptions and malicious hex strings.',
      cauldron: 'this.sanctuary keeps track of attuned souls without memory leak leeches.',
      ritual: 'welcomeAcolyte verifies every incoming incantation before echoes can ripple.',
      beacon: 'broadcastChant distributes pure verified resonance instantaneously.'
    },
    testCommand: 'tsx chrono_beacon.ts && wscat -c ws://localhost:8080',
    simulatedOutput: [
      '🔮 [Chrono-Stream] Beacon ignited upon ethereal port 8080',
      '⚡ [Acolyte Bound] Connection accepted from 127.0.0.1:51284',
      '📜 [Sigil Verified] { author: "Supreme Architect", channel: "sorcery", chant: "Lumos Code!" }',
      '✨ [Echo Dispatched] Broadcasted to 4 attuned spirits in 1.1ms.',
      '🛡️ [Ward Intact] 0 socket disconnect panics recorded.'
    ],
    beasts: [
      {
        id: 'beast-3',
        name: 'The Zombie Socket Golem',
        type: 'golem',
        description: 'Dead connection phantoms that remain in the sanctuary set, hogging server mana.',
        solution: 'Implement an active Heartbeat Ping/Pong ritual to terminate unresponsive spirits after 30 seconds.',
        slain: false,
        xpReward: 180
      }
    ],
    xpReward: 420,
    gpReward: 140,
    skillUnlocked: 'Resonance of Synchrony I'
  },
  {
    id: 'quest-aegis-rust',
    title: 'The Aegis Lock-Free Ring Buffer',
    school: 'Rust (Abjuration)',
    language: 'rust',
    difficulty: 'Legendary Archmage',
    ingredients: ['std::sync::atomic (Cosmic Atomic Sigils)', 'core::mem (Void Shifter)', 'criterion (Chronometer Benchmark)'],
    lore: 'Engrave an impervious circular ring buffer in pure memory without mutex locks, ensuring threads pass artifacts without a single microsecond of contention.',
    spellCode: `// [crez] - The Scroll of the Aegis Ring Buffer
use std::sync::atomic::{AtomicUsize, Ordering};
use std::cell::UnsafeCell;

pub struct AegisRingBuffer<T, const CAP: usize> {
    // Amulet of the Cosmic Spindle: Circular storage bounded by the stars
    storage: [UnsafeCell<Option<T>>; CAP],
    head: AtomicUsize,
    tail: AtomicUsize,
}

unsafe impl<T: Send, const CAP: usize> Sync for AegisRingBuffer<T, CAP> {}

impl<T, const CAP: usize> AegisRingBuffer<T, CAP> {
    pub const fn new() -> Self {
        // Initializing the void containers
        const INIT: UnsafeCell<Option<()>> = UnsafeCell::new(None);
        Self {
            storage: unsafe { std::mem::transmute([INIT; CAP]) },
            head: AtomicUsize::new(0),
            tail: AtomicUsize::new(0),
        }
    }

    // Ritual of Ingestion: Single producer pushes an artifact
    pub fn push(&self, artifact: T) -> Result<(), T> {
        let head = self.head.load(Ordering::Relaxed);
        let tail = self.tail.load(Ordering::Acquire);

        if head.wrapping_sub(tail) >= CAP {
            return Err(artifact); // Cauldron overflow ward
        }

        unsafe {
            let slot = &mut *self.storage[head % CAP].get();
            *slot = Some(artifact);
        }

        self.head.store(head.wrapping_add(1), Ordering::Release);
        Ok(())
    }

    // Ritual of Extraction: Single consumer claims the oldest artifact
    pub fn pop(&self) -> Option<T> {
        let tail = self.tail.load(Ordering::Relaxed);
        let head = self.head.load(Ordering::Acquire);

        if tail == head {
            return None; // Void emptiness
        }

        let item = unsafe {
            let slot = &mut *self.storage[tail % CAP].get();
            slot.take()
        };

        self.tail.store(tail.wrapping_add(1), Ordering::Release);
        item
    }
}`,
    arcaneCommentary: {
      amulet: 'Ordering::Acquire and Ordering::Release create memory barriers across astral threads.',
      cauldron: 'UnsafeCell allows single-writer mutation under strict atomic mathematical invariants.',
      ritual: 'wrapping_sub prevents overflow crashes even if counter spins into infinity.',
      beacon: 'Zero heap reallocation guarantees predictable nanosecond latency.'
    },
    testCommand: 'cargo test --release -- --nocapture',
    simulatedOutput: [
      'Compiling aegis-buffer v0.1.0 (/infinite-library/spells/rust)...',
      'Running unittests src/lib.rs',
      'test tests::test_concurrent_threads ... ok',
      'test tests::test_zero_allocation_throughput ... ok (48,200,000 ops/sec)',
      '🛡️ Aegis Ward: Borrow checker verified. No data races detected in the astral weave.'
    ],
    beasts: [
      {
        id: 'beast-4',
        name: 'The Borrow Checker Dragon',
        type: 'dragon',
        description: 'The ancient guardian of memory safety that burns undefined behavior to ashes.',
        solution: 'Align with Send and Sync contract traits and enforce SPSC constraints with atomic fences.',
        slain: false,
        xpReward: 350
      }
    ],
    xpReward: 750,
    gpReward: 300,
    skillUnlocked: 'Memory Alchemist of the Void'
  },
  {
    id: 'quest-oracle-sql',
    title: 'The Oracle of Recursive Common Tables',
    school: 'SQL (Divination)',
    language: 'sql',
    difficulty: 'Novice',
    ingredients: ['PostgreSQL / SQLite (Tablets of Truth)', 'WITH RECURSIVE (Eternal Loop Ward)'],
    lore: 'Consult the genealogical tapestry of the realm to trace lineage and dependencies across thousands of kingdom tiers in a single query.',
    spellCode: `-- [crez] - The Scroll of the Divining Oracle
WITH RECURSIVE KingdomAncestry AS (
    -- Amulet of the First Sovereign: Base anchor case
    SELECT 
        entity_id,
        monarch_name,
        parent_entity_id,
        1 AS lineage_depth,
        CAST(monarch_name AS VARCHAR(1000)) AS royal_path
    FROM royal_dynasty
    WHERE parent_entity_id IS NULL

    UNION ALL

    -- Cauldron of Succession: Recursive traversal across descendants
    SELECT 
        child.entity_id,
        child.monarch_name,
        child.parent_entity_id,
        anc.lineage_depth + 1,
        CAST(anc.royal_path || ' -> ' || child.monarch_name AS VARCHAR(1000))
    FROM royal_dynasty child
    INNER JOIN KingdomAncestry anc 
        ON child.parent_entity_id = anc.entity_id
    WHERE anc.lineage_depth < 50 -- Shield against temporal recursion paradox
)
-- Beacon of Insight: Revealing the grand lineage ordered by ascension
SELECT 
    lineage_depth,
    monarch_name,
    royal_path
FROM KingdomAncestry
ORDER BY royal_path ASC;`,
    arcaneCommentary: {
      amulet: 'Anchor SELECT roots the recursion in the primordial sovereigns of the database.',
      cauldron: 'UNION ALL stitches subsequent generational layers together with index lookups.',
      ritual: 'royal_path concatenation visually records the sacred bloodline history.',
      beacon: 'lineage_depth < 50 acts as an impenetrable shield against infinite cyclical references.'
    },
    testCommand: 'psql -d harmony_library -f oracle_recursive.sql',
    simulatedOutput: [
      'Lineage Depth | Monarch Name     | Royal Path',
      '-------------+------------------+----------------------------------------',
      '1            | King Arthur      | King Arthur',
      '2            | Prince Galahad   | King Arthur -> Prince Galahad',
      '3            | Sir Lancelot     | King Arthur -> Prince Galahad -> Sir Lancelot',
      'Divination complete: 48 generations mapped in 3.4ms. Cost estimation: 0.08.'
    ],
    beasts: [
      {
        id: 'beast-5',
        name: 'The Ouroboros Cycle Goblin',
        type: 'goblin',
        description: 'A circular foreign key reference where a prince claims his own grandchild as his parent.',
        solution: 'Use CYCLE monarch_name SET is_cycle USING path in modern SQL or limit depth to 50.',
        slain: false,
        xpReward: 90
      }
    ],
    xpReward: 250,
    gpReward: 90,
    skillUnlocked: 'Diviner of Relational Truths'
  }
];

export const INITIAL_SHOP_ITEMS: ShopItem[] = [
  {
    id: 'potion-refactor',
    name: 'Elixir of Pristine Refactoring',
    cost: 120,
    iconName: 'Sparkles',
    school: 'Universal',
    description: 'Cleanse code smells, eliminate dead runes, and polish architectural modularity.',
    effect: '+15% bonus XP on all future quest completions.',
    purchased: false
  },
  {
    id: 'tome-async',
    name: 'Grimoire of Asynchronous Mastery',
    cost: 250,
    iconName: 'BookOpen',
    school: 'Conjuration',
    description: 'Master time-dilation, promises, microtasks, and thread coordination.',
    effect: 'Unlocks concurrent spell-testing in the Crucible.',
    purchased: false
  },
  {
    id: 'shield-tests',
    name: 'Aegis Dragon-Scale Unit Tests',
    cost: 200,
    iconName: 'Shield',
    school: 'Abjuration',
    description: 'Shield your code artifacts from future regression goblins and runtime horrors.',
    effect: 'Instant banishment of 1 Bug Beast per quest.',
    purchased: false
  },
  {
    id: 'lens-profiler',
    name: 'Scrying Lens of Memory Profiling',
    cost: 160,
    iconName: 'Eye',
    school: 'Divination',
    description: 'Pinpoint memory leaks, cache misses, and garbage collection pauses.',
    effect: 'Grants +50 GP bonus whenever inspecting artifact metrics.',
    purchased: false
  }
];
