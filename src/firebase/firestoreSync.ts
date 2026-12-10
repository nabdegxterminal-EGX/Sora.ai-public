import { 
  collection, 
  doc, 
  setDoc, 
  deleteDoc, 
  getDocs, 
  query, 
  orderBy,
  serverTimestamp 
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './config';
import { ChatSession } from '../components/SideDrawer';
import { VaultSnippet } from '../types/codeVault';
import { loadChatsFromD1, hydrateMessagesFromD1, saveChatToD1, deleteChatFromD1 } from '../lib/d1Chats';

export async function syncSessionToFirestore(session: ChatSession, uid: string): Promise<void> {
  if (session && session.id) saveChatToD1(session).catch(() => {});
  if (!uid || !session.id) return;
  const path = `users/${uid}/sessions/${session.id}`;
  try {
    const sessionRef = doc(db, 'users', uid, 'sessions', session.id);
    await setDoc(sessionRef, {
      id: session.id,
      userId: uid,
      title: session.title.slice(0, 200),
      timestamp: session.timestamp || 'Just now',
      updatedAt: new Date().toISOString()
    }, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteSessionFromFirestore(sessionId: string, uid: string): Promise<void> {
  if (sessionId) deleteChatFromD1(sessionId).catch(() => {});
  if (!uid || !sessionId) return;
  const path = `users/${uid}/sessions/${sessionId}`;
  try {
    const sessionRef = doc(db, 'users', uid, 'sessions', sessionId);
    await deleteDoc(sessionRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function loadSessionsFromFirestore(uid: string): Promise<ChatSession[]> {
  const d1Sessions = await loadChatsFromD1();
  if (d1Sessions.length) hydrateMessagesFromD1(d1Sessions).catch(() => {});
  if (!uid) return d1Sessions;
  const path = `users/${uid}/sessions`;
  try {
    const q = query(collection(db, 'users', uid, 'sessions'));
    const snapshot = await getDocs(q);
    const sessions: ChatSession[] = [];
    snapshot.forEach(docSnap => {
      const data = docSnap.data();
      sessions.push({
        id: data.id || docSnap.id,
        title: data.title || 'Untitled Session',
        timestamp: data.timestamp || 'Recent'
      });
    });
    const merged = new Map<string, ChatSession>();
    d1Sessions.forEach((s) => merged.set(s.id, s));
    sessions.forEach((s) => merged.set(s.id, s));
    return Array.from(merged.values());
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
    return d1Sessions;
  }
}

export async function syncVaultSnippetToFirestore(snippet: VaultSnippet, uid: string): Promise<void> {
  if (!uid || !snippet.id) return;
  const path = `users/${uid}/vault/${snippet.id}`;
  try {
    const snippetRef = doc(db, 'users', uid, 'vault', snippet.id);
    await setDoc(snippetRef, {
      id: snippet.id,
      userId: uid,
      title: snippet.title.slice(0, 150),
      language: snippet.language.slice(0, 30),
      code: snippet.code.slice(0, 50000),
      isEncrypted: Boolean(snippet.isEncrypted),
      isPinned: Boolean(snippet.isPinned),
      lineCount: Number(snippet.lineCount) || 1,
      createdAt: snippet.timestamp || new Date().toISOString()
    }, { merge: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function deleteVaultSnippetFromFirestore(snippetId: string, uid: string): Promise<void> {
  if (!uid || !snippetId) return;
  const path = `users/${uid}/vault/${snippetId}`;
  try {
    const snippetRef = doc(db, 'users', uid, 'vault', snippetId);
    await deleteDoc(snippetRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function loadVaultSnippetsFromFirestore(uid: string): Promise<VaultSnippet[]> {
  if (!uid) return [];
  const path = `users/${uid}/vault`;
  try {
    const q = query(collection(db, 'users', uid, 'vault'));
    const snapshot = await getDocs(q);
    const snippets: VaultSnippet[] = [];
    snapshot.forEach(docSnap => {
      const data = docSnap.data();
      snippets.push({
        id: data.id || docSnap.id,
        title: data.title || 'Untitled Snippet',
        language: data.language || 'python',
        code: data.code || '',
        isEncrypted: Boolean(data.isEncrypted),
        isPinned: Boolean(data.isPinned),
        timestamp: data.createdAt || 'Saved',
        lineCount: Number(data.lineCount) || 1
      });
    });
    return snippets;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
    return [];
  }
}
