import { ChatSession } from '../components/SideDrawer';
import { ChatMessage } from '../components/ConversationView';
import { VaultSnippet } from '../types/codeVault';
import { saveMessagesToD1, loadChatsFromD1, hydrateMessagesFromD1, deleteChatFromD1 } from '../lib/d1Chats';

const DB_NAME = 'nova_indexed_vault';
const DB_VERSION = 2;
const STORE_SESSIONS = 'sessions';
const STORE_MESSAGES = 'messages';
const STORE_VAULT = 'vault_snippets';

export function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB not supported in this environment'));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
        db.createObjectStore(STORE_SESSIONS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_MESSAGES)) {
        const msgStore = db.createObjectStore(STORE_MESSAGES, { keyPath: 'id' });
        msgStore.createIndex('sessionId', 'sessionId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_VAULT)) {
        db.createObjectStore(STORE_VAULT, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function syncSessionsToIDB(sessions: ChatSession[]): Promise<void> {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SESSIONS, 'readwrite');
      const store = tx.objectStore(STORE_SESSIONS);

      // Clear existing and rewrite current batch
      const clearReq = store.clear();
      clearReq.onsuccess = () => {
        for (const s of sessions) {
          store.put(s);
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('[IndexedDB] syncSessions failed:', err);
  }
}

export async function syncMessagesToIDB(sessionId: string, messages: ChatMessage[]): Promise<void> {
  if (!sessionId) return;
  saveMessagesToD1(sessionId, messages).catch(() => {});
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_MESSAGES, 'readwrite');
      const store = tx.objectStore(STORE_MESSAGES);

      // Store messages under session envelope
      store.put({
        id: `sess_msgs_${sessionId}`,
        sessionId,
        messages,
        updatedAt: Date.now()
      });

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('[IndexedDB] syncMessages failed:', err);
  }
}

export async function loadSessionsFromIDB(): Promise<ChatSession[]> {
  let local: ChatSession[] = [];
  try {
    const db = await openDatabase();
    local = await new Promise<ChatSession[]>((resolve, reject) => {
      const tx = db.transaction(STORE_SESSIONS, 'readonly');
      const store = tx.objectStore(STORE_SESSIONS);
      const req = store.getAll();

      req.onsuccess = () => resolve((req.result as ChatSession[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    local = [];
  }
  const remote = await loadChatsFromD1();
  if (remote.length) hydrateMessagesFromD1(remote).catch(() => {});
  const merged = new Map<string, ChatSession>();
  local.forEach((s) => merged.set(s.id, s));
  remote.forEach((s) => merged.set(s.id, s));
  return Array.from(merged.values());
}

export async function loadMessagesFromIDB(sessionId: string): Promise<ChatMessage[]> {
  if (!sessionId) return [];
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_MESSAGES, 'readonly');
      const store = tx.objectStore(STORE_MESSAGES);
      const req = store.get(`sess_msgs_${sessionId}`);

      req.onsuccess = () => {
        if (req.result && Array.isArray(req.result.messages)) {
          resolve(req.result.messages);
        } else {
          resolve([]);
        }
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function deleteSessionFromIDB(sessionId: string): Promise<void> {
  if (sessionId) deleteChatFromD1(sessionId).catch(() => {});
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_SESSIONS, STORE_MESSAGES], 'readwrite');
      tx.objectStore(STORE_SESSIONS).delete(sessionId);
      tx.objectStore(STORE_MESSAGES).delete(`sess_msgs_${sessionId}`);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function clearAllFromIDB(): Promise<void> {
  try {
    const remote = await loadChatsFromD1();
    for (const c of remote) await deleteChatFromD1(c.id);
  } catch {
    // ignore
  }
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORE_SESSIONS, STORE_MESSAGES, STORE_VAULT], 'readwrite');
      tx.objectStore(STORE_SESSIONS).clear();
      tx.objectStore(STORE_MESSAGES).clear();
      tx.objectStore(STORE_VAULT).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function saveVaultSnippetToIDB(snippet: VaultSnippet): Promise<void> {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_VAULT, 'readwrite');
      tx.objectStore(STORE_VAULT).put(snippet);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('[IndexedDB] saveVaultSnippet failed:', err);
  }
}

export async function loadVaultSnippetsFromIDB(): Promise<VaultSnippet[]> {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_VAULT, 'readonly');
      const store = tx.objectStore(STORE_VAULT);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as VaultSnippet[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function deleteVaultSnippetFromIDB(snippetId: string): Promise<void> {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_VAULT, 'readwrite');
      tx.objectStore(STORE_VAULT).delete(snippetId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function syncVaultSnippetsToIDB(snippets: VaultSnippet[]): Promise<void> {
  try {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_VAULT, 'readwrite');
      const store = tx.objectStore(STORE_VAULT);
      for (const snip of snippets) {
        store.put(snip);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

