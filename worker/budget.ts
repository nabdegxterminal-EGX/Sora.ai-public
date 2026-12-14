// The free Workers AI allowance is 10,000 neurons a day for the whole Cloudflare account, and every
// person using the app spends from the same pot. A per-user image cap cannot protect it, so the
// spend is counted here: one row per UTC day, written by every Workers AI call the app makes.
import type { D1Db } from './db';

export const DAILY_NEURONS = 10_000;

// Published Cloudflare prices, in neurons. A tile is 512x512. Klein bills per tile with no step
// charge; Schnell bills per tile plus a charge per step.
// https://developers.cloudflare.com/workers-ai/platform/pricing/
export const NEURON = {
  kleinInputTile: 5.37,
  kleinOutputTile: 26.05,
  schnellTile: 4.8,
  schnellStep: 9.6,
  visionCall: 30,
  expandCall: 5,
} as const;

const tiles = (px: number) => Math.max(1, Math.ceil(Math.max(1, px) / 512));

/** What one Klein image costs: output tiles, plus input tiles when a picture goes in for editing. */
export function kleinNeurons(w: number, h: number, withInput = false): number {
  const out = tiles(w) * tiles(h) * NEURON.kleinOutputTile;
  const input = withInput ? tiles(w) * tiles(h) * NEURON.kleinInputTile : 0;
  return Math.ceil(out + input);
}

/** What one Schnell image costs: tiles plus the step charge, which is per image, not per tile. */
export function schnellNeurons(w: number, h: number, steps: number): number {
  return Math.ceil(tiles(w) * tiles(h) * NEURON.schnellTile + Math.max(1, steps) * NEURON.schnellStep);
}

export type BudgetLevel = 'full' | 'tight' | 'spent';

export function levelFor(used: number): BudgetLevel {
  if (used >= DAILY_NEURONS * 0.95) return 'spent';
  if (used >= DAILY_NEURONS * 0.7) return 'tight';
  return 'full';
}

export interface BudgetState {
  used: number;
  limit: number;
  level: BudgetLevel;
  resetsInMs: number;
}

export function msUntilReset(now = Date.now()): number {
  const d = new Date(now);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0);
  return Math.max(0, next - now);
}

const dayKey = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

export async function readBudget(db: D1Db): Promise<BudgetState> {
  const row = await db
    .prepare('SELECT neurons FROM ai_budget WHERE day = ?1')
    .bind(dayKey())
    .first<{ neurons: number }>();
  const used = Number(row?.neurons) || 0;
  return { used, limit: DAILY_NEURONS, level: levelFor(used), resetsInMs: msUntilReset() };
}

/** Record what a call cost. Called after the call succeeds, so a failed request is not charged. */
export async function spend(db: D1Db, neurons: number, isImage = false): Promise<void> {
  const n = Math.max(0, Math.round(neurons));
  if (!n && !isImage) return;
  await db
    .prepare(
      `INSERT INTO ai_budget (day, neurons, images) VALUES (?1, ?2, ?3)
       ON CONFLICT(day) DO UPDATE SET neurons = neurons + ?2, images = images + ?3`,
    )
    .bind(dayKey(), n, isImage ? 1 : 0)
    .run();
}

/** Counting must never break a request that already worked. */
export function spendQuietly(db: D1Db | undefined, neurons: number, isImage = false): void {
  if (!db) return;
  spend(db, neurons, isImage).catch(() => {});
}

export function canAfford(state: BudgetState, estimate: number): boolean {
  return state.used + estimate <= state.limit;
}

// ---------- which engine runs, in which order ----------

export type Engine = 'klein' | 'schnell' | 'horde' | 'pollinations' | 'keyless';

/**
 * Klein first while the day is cheap. Once most of the allowance is gone the cheap model goes
 * first and the volunteer network (which costs no neurons at all) is tried before paying again.
 * An edit has no substitute: no other engine here can take his picture as the starting point, and
 * a plain generation would look like an answer while ignoring what he sent.
 */
export function planAttempts(o: { edit: boolean; level: BudgetLevel; ai: boolean }): Engine[] {
  const { edit, level, ai } = o;
  if (edit) return ai && level !== 'spent' ? ['klein'] : [];
  if (!ai || level === 'spent') return ['horde', 'pollinations', 'keyless'];
  if (level === 'tight') return ['schnell', 'horde', 'klein', 'pollinations', 'keyless'];
  return ['klein', 'horde', 'schnell', 'pollinations', 'keyless'];
}

/**
 * The line he sees when the free allowance is gone. It names the thing that ran out, says when it
 * comes back, and does not pretend the request failed for no reason.
 */
export function editUnavailable(arabic: boolean): string {
  return arabic
    ? 'تعديل الصورة محتاج موديل الصور المجاني، ومش بيرد دلوقتي. مفيش صورة اتعملت، وصورتك زي ما هي. جرّب تاني بعد دقيقة.'
    : 'Editing needs the free image model, and it is not answering right now. Nothing was generated and your picture is untouched. Try again in a minute.';
}

export function allowanceMessage(arabic: boolean, resetsInMs: number): string {
  const mins = Math.max(1, Math.round(resetsInMs / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (arabic) {
    // Arabic counts hours in threes: one hour, two hours, three to ten hours, then the singular again.
    const hours = h === 1 ? 'ساعة واحدة' : h === 2 ? 'ساعتين' : h <= 10 ? `${h} ساعات` : `${h} ساعة`;
    const span = h > 0 ? `${hours} و${m} دقيقة` : `${m} دقيقة`;
    return `حصة الصور المجانية بتاعت النهاردة خلصت. بترجع تاني الساعة 12 بالليل بتوقيت UTC، بعد ${span}. الشات شغال عادي.`;
  }
  const span = h > 0 ? `${h}h ${m}m` : `${m}m`;
  return `The free image allowance for today is used up. It comes back at midnight UTC, in ${span}. Chat still works.`;
}
