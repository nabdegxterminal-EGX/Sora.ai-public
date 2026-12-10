import { ChatSession } from '../components/SideDrawer';
import { ChatMessage } from '../components/ConversationView';
import { loadMessagesFromIDB, syncMessagesToIDB } from '../utils/indexedDb';

// D1-backed chat sync (worker /api/chats). The Worker session cookie authorises
// every call, so this works for any signed-in account without extra tokens.
const lastSaved = new Map<string, string>();

function localSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem('nova_sessions');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function localTitle(sessionId: string): string {
  const found = localSessions().find((s) => s && s.id === sessionId);
  return (found && found.title) || 'Chat';
}

function compact(messages: ChatMessage[]): any[] {
  return (messages || []).slice(-100).map((m: any, i: number) => ({
    id: String(m.id || i),
    role: m.role === 'assistant' ? 'assistant' : 'user',
    content: String(m.content || '').slice(0, 200000),
    // Attachment names ride along so cloud history is not misleading; the file
    // bytes stay in the browser's IndexedDB instead of D1.
    attachments: Array.isArray(m.attachments) && m.attachments.length
      ? m.attachments.slice(0, 4).map((a: any) => ({
          id: String(a.id || ''),
          name: String(a.name || 'attachment').slice(0, 160),
          mimeType: String(a.mimeType || ''),
          size: Number(a.size) || 0,
          kind: a.kind === 'image' ? 'image' : 'file'
        }))
      : undefined
  }));
}

export async function loadChatsFromD1(): Promise<ChatSession[]> {
  try {
    const res = await fetch('/api/chats', { credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) return [];
    const data = await res.json();
    const list = data && Array.isArray(data.chats) ? data.chats : [];
    return list.map((c: any) => ({
      id: String(c.id),
      title: String(c.title || 'Chat'),
      timestamp: c.updated_at ? new Date(Number(c.updated_at) * 1000).toLocaleDateString() : 'Saved'
    }));
  } catch {
    return [];
  }
}

// One saved chat straight from the cloud, for when this device has no local copy of it.
export async function loadChatMessagesFromD1(sessionId: string): Promise<ChatMessage[]> {
  if (!sessionId) return [];
  try {
    const res = await fetch('/api/chats/' + encodeURIComponent(sessionId), { credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) return [];
    const data = await res.json();
    const rows = data && Array.isArray(data.messages) ? data.messages : [];
    return rows.map((m: any, i: number) => ({
      id: String(m.id || i + 1),
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: String(m.content || ''),
      timestamp: 'Saved'
    })) as ChatMessage[];
  } catch {
    return [];
  }
}

export async function hydrateMessagesFromD1(sessions: ChatSession[]): Promise<void> {
  const list = (sessions || []).slice(0, 30);
  for (const s of list) {
    try {
      // The local copy wins: it can carry attachment data the cloud row cannot.
      const local = await loadMessagesFromIDB(s.id);
      if (local && local.length) continue;
      const res = await fetch('/api/chats/' + encodeURIComponent(s.id), {
        credentials: 'same-origin',
        cache: 'no-store'
      });
      if (!res.ok) continue;
      const data = await res.json();
      const rows = data && Array.isArray(data.messages) ? data.messages : [];
      if (!rows.length) continue;
      const mapped = rows.map((m: any, i: number) => ({
        id: String(m.id || i + 1),
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: String(m.content || ''),
        timestamp: 'Saved'
      })) as ChatMessage[];
      await syncMessagesToIDB(s.id, mapped);
    } catch {
      // ignore individual chat failures
    }
  }
}

export async function saveMessagesToD1(sessionId: string, messages: ChatMessage[], title?: string): Promise<void> {
  if (!sessionId) return;
  try {
    const body = {
      id: sessionId,
      title: (title || localTitle(sessionId)).slice(0, 200),
      messages: compact(messages)
    };
    const sig = JSON.stringify(body);
    if (lastSaved.get(sessionId) === sig) return;
    const res = await fetch('/api/chats', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: sig
    });
    if (res.ok) lastSaved.set(sessionId, sig);
  } catch {
    // offline or quota: the local copy stays the source of truth
  }
}

export async function saveChatToD1(session: ChatSession): Promise<void> {
  if (!session || !session.id) return;
  try {
    const messages = await loadMessagesFromIDB(session.id);
    await saveMessagesToD1(session.id, messages || [], session.title);
  } catch {
    // ignore
  }
}

export async function deleteChatFromD1(sessionId: string): Promise<void> {
  if (!sessionId) return;
  lastSaved.delete(sessionId);
  try {
    await fetch('/api/chats/' + encodeURIComponent(sessionId), {
      method: 'DELETE',
      credentials: 'same-origin'
    });
  } catch {
    // ignore
  }
}
