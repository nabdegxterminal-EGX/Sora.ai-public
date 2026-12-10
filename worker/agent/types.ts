// Shared types for Sora agent mode (plan -> act -> observe loop).
// Kept dependency-free so it can be imported by the Worker bundle and read by the executors.

export type AgentBackend = 'extension' | 'runner';

export type AgentTaskStatus = 'planning' | 'running' | 'done' | 'failed' | 'cancelled';

export type AgentAction =
  | { type: 'navigate'; url: string }
  | { type: 'search'; query: string }
  | { type: 'open'; index: number }
  | { type: 'click'; target?: string; selector?: string }
  | { type: 'type'; target?: string; selector?: string; text: string; submit?: boolean }
  | { type: 'press'; key: string }
  | { type: 'scroll'; direction: 'down' | 'up'; amount?: number }
  | { type: 'read' }
  | { type: 'wait'; ms: number }
  | { type: 'write'; filename: string; content: string }
  | { type: 'answer'; text: string }
  | { type: 'fail'; reason: string };

export interface AgentLink {
  index: number;
  text: string;
  href: string;
}

export interface AgentObservation {
  ok: boolean;
  url?: string;
  title?: string;
  text?: string;
  links?: AgentLink[];
  error?: string;
  note?: string;
}

export interface AgentStep {
  n: number;
  action: AgentAction;
  observation?: AgentObservation;
  at: number;
}

export interface AgentTaskRow {
  id: string;
  uid: string;
  goal: string;
  backend: AgentBackend;
  status: AgentTaskStatus;
  step: number;
  max_steps: number;
  transcript: string;
  result: string;
  artifact: string;
  error: string;
  created_at: number;
  updated_at: number;
}

export interface AgentActionRow {
  id: string;
  task_id: string;
  seq: number;
  action: string;
  status: string;
  claimed_at: number;
  created_at: number;
}

export const MAX_TEXT = 6000;
export const MAX_LINKS = 40;
export const MAX_STEPS = 12;
export const ACTION_TTL_MS = 90_000;
