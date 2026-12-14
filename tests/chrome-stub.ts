// Minimal chrome API stand-in so the extension modules can be exercised outside a browser.
export const state: {
  origins: Set<string>;
  storage: Map<string, any>;
  badge: string;
  title: string;
  alarms: string[];
  messages: any[];
  promptAnswer: boolean;
} = { origins: new Set(), storage: new Map(), badge: '', title: '', alarms: [], messages: [], promptAnswer: true };

const listeners: Record<string, Function[]> = {};
function listen(name: string) {
  return { addListener: (fn: Function) => (listeners[name] ||= []).push(fn) };
}

(globalThis as any).chrome = {
  runtime: {
    id: 'test-extension-id',
    onInstalled: listen('installed'),
    onStartup: listen('startup'),
    onMessage: listen('message'),
    onMessageExternal: listen('messageExternal'),
    sendMessage: async (m: any) => {
      state.messages.push(m);
      return { ok: true };
    },
  },
  alarms: {
    create: (name: string) => state.alarms.push(name),
    onAlarm: listen('alarm'),
  },
  storage: {
    local: {
      get: async (keys: string[] | string) => {
        const list = Array.isArray(keys) ? keys : [keys];
        const out: Record<string, any> = {};
        for (const k of list) if (state.storage.has(k)) out[k] = state.storage.get(k);
        return out;
      },
      set: async (patch: Record<string, any>) => {
        for (const [k, v] of Object.entries(patch)) state.storage.set(k, v);
      },
      remove: async (keys: string[] | string) => {
        for (const k of Array.isArray(keys) ? keys : [keys]) state.storage.delete(k);
      },
    },
    session: { get: async () => ({}), set: async () => undefined },
  },
  action: {
    setBadgeText: async ({ text }: any) => {
      state.badge = text;
    },
    setBadgeBackgroundColor: async () => undefined,
    setTitle: async ({ title }: any) => {
      state.title = title;
    },
  },
  permissions: {
    contains: async ({ origins }: any) => (origins || []).every((o: string) => state.origins.has(o)),
    request: async ({ origins }: any) => {
      if (state.promptAnswer) for (const o of origins || []) state.origins.add(o);
      return state.promptAnswer;
    },
    remove: async ({ origins }: any) => {
      for (const o of origins || []) state.origins.delete(o);
      return true;
    },
    getAll: async () => ({ origins: [...state.origins], permissions: ['storage'] }),
  },
  tabs: {
    get: async () => ({ id: 1, status: 'complete', url: 'https://example.com/' }),
    create: async () => ({ id: 1 }),
    update: async () => undefined,
  },
  scripting: { executeScript: async () => [{ result: { ok: true } }] },
};
