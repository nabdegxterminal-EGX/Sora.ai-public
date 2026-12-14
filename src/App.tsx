import React, { useState, useEffect, useRef } from 'react';
import { installAppI18n, langIsAr, toggleLang } from './lib/appI18n';
import { ENGINE_BRAND, brandFor } from './lib/agentBrand';
import { NovaAsterisk } from './components/NovaAsterisk';
import { SideDrawer, ChatSession } from './components/SideDrawer';
import { saveImageToHistory } from './components/SoraExtras';
import ImagesView, { type GalleryImage } from './components/ImagesView';
import SettingsView from './components/SettingsView';
import LinkCheckView from './components/LinkCheckView';
import ConnectionsView from './components/ConnectionsView';
import { Plug, ShieldQuestion } from 'lucide-react';
import { RELEASE } from './release';
import AppearanceView, { type ThemeMode } from './components/AppearanceView';
import LanguageView from './components/LanguageView';
import FeedbackView from './components/FeedbackView';
import { AudioVoiceModal } from './components/AudioVoiceModal';
import { ConversationView, ChatMessage } from './components/ConversationView';
import {
  AttachmentChips,
  AttachButton,
  filesToAttachments,
  MAX_ATTACHMENTS,
  type ChatAttachment
} from './components/AttachmentTray';
import { RunCodeModal } from './components/RunCodeModal';
import { UsernameModal } from './components/UsernameModal';
import { PortScannerPanel } from './components/PortScannerPanel';
import { CodeAuditor } from './components/CodeAuditor';
import { CryptoLab } from './components/CryptoLab';
import { HeaderAuditor } from './components/HeaderAuditor';
import { HardenedVault } from './components/HardenedVault';
import { Toolbox } from './components/Toolbox';
import { SiteCheck } from './components/SiteCheck';
import { PyRunner } from './components/PyRunner';
import { CodeReviewModal, PromptLibraryModal } from './components/AiFeatures';
import { streamChat } from './lib/chatStream';
import { humanError } from './lib/chatErrors';
import { loadChatsFromD1, loadChatMessagesFromD1, saveMessagesToD1, saveChatToD1, deleteChatFromD1, isDeletedChat, rememberDeletedChat } from './lib/d1Chats';
import type { ChatMode, ModelMode } from './server/chatModes';
import { synthesizeCode } from './components/NovaCodeEngine';
import { generateSmartResponse } from './server/novaIntelligence';
import {
  Menu,
  Bot,
  Mic,
  Plus,
  ArrowUp,
  Terminal,
  Code2,
  Shield,
  ShieldCheck,
  KeyRound,
  Network,
  Radar,
  Wrench,
  FileCode2,
  WifiOff,
  Check,
  Sun,
  Moon,
  Sparkles,
  Smartphone,
  AlertTriangle,
  BookMarked,
  Camera,
  Images,
  Film,
  Hammer,
  Link2,
  Wand2,
  Rocket,
  Lightbulb,
  LayoutGrid,
  ScanSearch,
  Paperclip, Image as ImageIcon, X, Zap, ChevronDown, AudioLines, SquarePen, Square, Globe } from 'lucide-react';

// Ready-made image style templates. The suffix is appended to the user's prompt
// when generating, so one tap gives a consistent look without prompt engineering.
const IMAGE_STYLES: Array<{ id: string; label: string; suffix: string }> = [
  { id: 'none', label: '✨ No style', suffix: '' },
  { id: 'anime', label: '🎌 Anime', suffix: ', anime style, cel shading, vibrant colors, clean lineart' },
  { id: 'realistic', label: '📷 Realistic', suffix: ', ultra realistic photograph, high detail, natural lighting, 50mm lens' },
  { id: 'logo', label: '🔷 Logo', suffix: ', minimal flat vector logo design, centered on a solid background, no text, clean edges' },
  { id: 'pixel', label: '👾 Pixel Art', suffix: ', pixel art, 16-bit retro game style, limited palette' },
  { id: '3d', label: '🧊 3D Render', suffix: ', 3d render, octane render, soft studio lighting, high detail' },
  { id: 'watercolor', label: '🎨 Watercolor', suffix: ', watercolor painting, soft color washes, paper texture' }
];

// Language of the auth UI (set by the Worker's `lang` cookie) so the logout control matches it.
const SORA_LANG_AR = (() => {
  try { return /(?:^|;\s*)lang=ar(?:;|$)/.test(document.cookie); } catch { return false; }
})();

installAppI18n();

import {
  syncSessionsToIDB,
  syncMessagesToIDB,
  loadSessionsFromIDB,
  loadMessagesFromIDB,
  deleteSessionFromIDB,
  clearAllFromIDB
} from './utils/indexedDb';

import { auth, googleProvider } from './firebase/config';
import { signInWithPopup, signOut as fbSignOut, onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { syncSessionToFirestore, deleteSessionFromFirestore, loadSessionsFromFirestore } from './firebase/firestoreSync';

type WorkspaceModule = 'console' | 'scanner' | 'auditor' | 'crypto' | 'headers' | 'vault' | 'toolbox' | 'python' | 'connections';

const WORKSPACE_TABS: Array<{ id: WorkspaceModule; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'console', label: 'AI Console', icon: Terminal },
  { id: 'scanner', label: 'Port Scanner', icon: Radar },
  { id: 'auditor', label: 'SAST Auditor', icon: Shield },
  { id: 'crypto', label: 'Crypto Lab', icon: KeyRound },
  { id: 'headers', label: 'HTTP Headers', icon: Network },
  { id: 'vault', label: 'Defense Vault', icon: ShieldCheck },
  { id: 'toolbox', label: 'Toolbox', icon: Wrench },
  { id: 'python', label: 'Python', icon: FileCode2 },
  { id: 'connections', label: 'Connections', icon: Plug }
];

// A chat title should name the conversation, not repeat the opening word.
// "hi" is a greeting, not a subject: when the first message is only a greeting
// (or too short to name anything), the title is taken from Sora's first reply.
const GREETING_ONLY = /^(hi+|hey+|hello+|yo|sup|hiya|salam|salaam|سلام|أهلا|اهلا|مرحبا|صباح الخير|مساء الخير|good (morning|evening|afternoon)|test(ing)?( 1)?|ok|okay|thanks|thank you)[\s!.?؟،,]*$/i;

export function makeChatTitle(firstUser: string, firstReply?: string): string {
  const clean = (value: string) =>
    (value || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/[*_`#>|]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  const user = clean(firstUser);
  const reply = clean(firstReply || '');
  const userIsSubject = user.length >= 12 && !GREETING_ONLY.test(user);
  const source = userIsSubject ? user : reply || user;
  const sentence = source.split(/(?<=[.!?؟])\s/).find(s => s.trim().length >= 20) || source.split(/(?<=[.!?؟])\s/)[0] || source;
  let title = '';
  for (const word of sentence.split(' ')) {
    if ((title + ' ' + word).trim().length > 48) break;
    title = (title + ' ' + word).trim();
  }
  return title || sentence.slice(0, 48) || 'New chat';
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('novasec_theme');
    return saved === 'light' ? 'light' : 'dark';
  });
  // Theme mode: light, dark, or follow the system. `theme` stays the resolved value.
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('novasec_theme_mode');
    return saved === 'light' || saved === 'system' ? saved : 'dark';
  });
  const [fontScale, setFontScale] = useState<number>(() => {
    const saved = Number(localStorage.getItem('sora_font_scale'));
    return saved >= 0.9 && saved <= 1.3 ? saved : 1;
  });
  const [activeModule, setActiveModule] = useState<WorkspaceModule>('console');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [overlay, setOverlay] = useState<'images' | 'settings' | 'feedback' | 'appearance' | 'language' | 'linkcheck' | null>(null);
  const [searchSignal, setSearchSignal] = useState(0);
  const composerRef = useRef<HTMLDivElement | null>(null);
  const [composerHeight, setComposerHeight] = useState(0);
  const [keyboardInset, setKeyboardInset] = useState(0);
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [usernameModalOpen, setUsernameModalOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authStep, setAuthStep] = useState<'email' | 'password'>('email');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  const submitSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (authBusy) return;
    setAuthBusy(true);
    setAuthError('');
    try {
      const res = await fetch('/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ email: authEmail.trim(), password: authPassword, next: '/' }).toString(),
        credentials: 'same-origin',
        redirect: 'manual'
      });
      if (res.type === 'opaqueredirect' || res.status === 0 || res.status === 302) {
        window.location.href = '/';
        return;
      }
      setAuthError(langIsAr() ? 'الإيميل أو كلمة السر غير صحيحة.' : 'Wrong email or password.');
    } catch {
      setAuthError(langIsAr() ? 'تعذر الاتصال. جرب تاني.' : 'Could not reach the server. Try again.');
    } finally {
      setAuthBusy(false);
    }
  };
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  // The worker session is what actually authorises the console, and an owner password sign-in
  // creates one without Firebase. The header reads this so a signed-in owner never sees Sign up.
  const [workerSignedIn, setWorkerSignedIn] = useState(false);
  const [runCodeModal, setRunCodeModal] = useState<{ open: boolean; code: string; language: string }>({
    open: false,
    code: '',
    language: 'python'
  });

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('novasec_theme', theme);
  }, [theme]);

  // Arabic mirrors the page; English is the default left-to-right layout.
  useEffect(() => {
    const ar = langIsAr();
    document.documentElement.dir = ar ? 'rtl' : 'ltr';
    document.documentElement.lang = ar ? 'ar' : 'en';
  }, []);

  // The dialog always starts at the email step.
  useEffect(() => {
    if (!authModalOpen) setAuthStep('email');
  }, [authModalOpen]);

  // Persistent user handle (customizable, never randomized)
  const [userName, setUserName] = useState<string>(() => {
    // No name is baked in: the user sets it, and an empty value falls back to a neutral label.
    return localStorage.getItem('nova_user_name') || '';
  });

  const handleUpdateUserName = (newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed) return;
    setUserName(trimmed);
    localStorage.setItem('nova_user_name', trimmed);
  };

  const user = {
    name: userName,
    email: firebaseUser?.email || '',
    initial: (userName.trim()[0] || 'S').toUpperCase(),
    plan: 'Security Ops'
  };

  const [inputMessage, setInputMessage] = useState('');
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  // Admin flag exactly as the worker reported it for this session.
  const [staffFlag, setStaffFlag] = useState(false);
  // Ownership is the server's answer about this session's account, not a client-side guess.
  const [ownerFlag, setOwnerFlag] = useState(false);
  // A short, honest line when something the person asked for did not happen.
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(''), 7000);
    return () => window.clearTimeout(t);
  }, [notice]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  // One controller per reply in flight, so the stop control can end exactly that request.
  const abortRef = useRef<AbortController | null>(null);
  const stoppedRef = useRef(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [modelSheetOpen, setModelSheetOpen] = useState(false);
  const [modelMode, setModelMode] = useState<ModelMode>('fast');
  const [modesAvailable, setModesAvailable] = useState<Record<string, boolean>>({ fast: true, expert: true, heavy: false, build: true, auto: true });
  const [modeNotice, setModeNotice] = useState('');
  const [codeReviewOpen, setCodeReviewOpen] = useState(false);
  const [promptLibOpen, setPromptLibOpen] = useState(false);
  // True while a reply is being written token by token: hides the typing dots and pauses cloud saves until it ends.
  const [streamingActive, setStreamingActive] = useState(false);
  const streamingRef = useRef(false);
  const activeSessionIdRef = useRef<string | null>(null);
  // Read once at startup, before the effect below overwrites it.
  const lastSessionOnLoad = useRef<{ id?: string; at?: number } | null>(
    (() => {
      try { return JSON.parse(localStorage.getItem('sora_last_session') || 'null'); } catch { return null; }
    })()
  );
  const imageReadInputRef = useRef<HTMLInputElement>(null);
  const [imageMode, setImageMode] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [attachmentNotice, setAttachmentNotice] = useState<string>('');
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<'1:1' | '16:9' | '9:16' | '4:3' | '3:4'>('1:1');
  // Arabic words are drawn on the picture by the server, never asked of the image model.
  const [arText, setArText] = useState('');
  const [arPos, setArPos] = useState<'bottom' | 'top' | 'center'>('bottom');
  const [arSize, setArSize] = useState(0); // 0 lets the server fit it
  const [arColor, setArColor] = useState('#ffffff');
  const [arOpen, setArOpen] = useState(false);
  // Ready-made image style templates: one tap wraps the prompt with a tuned style suffix.
  const [imageStyle, setImageStyle] = useState<string>('none');
  const [activeNav, setActiveNav] = useState<'chats' | 'projects' | 'code' | 'artifacts'>('chats');

  // Custom Persona Engine State
  const [currentPersona, setCurrentPersona] = useState<string>(() => {
    return localStorage.getItem('nova_custom_persona') || '';
  });
  const [personaBadge, setPersonaBadge] = useState<string>(() => {
    const saved = localStorage.getItem('nova_persona_badge');
    return !saved || saved === 'Worm Claude Base' ? 'Sora Base' : saved;
  });

  const handleApplyPersona = (directive: string, badge = 'CUSTOM DIRECTIVE ACTIVE') => {
    setCurrentPersona(directive);
    setPersonaBadge(badge);
    localStorage.setItem('nova_custom_persona', directive);
    localStorage.setItem('nova_persona_badge', badge);
  };

  const handleResetPersona = () => {
    setCurrentPersona('');
    setPersonaBadge('Sora Base');
    localStorage.removeItem('nova_custom_persona');
    localStorage.setItem('nova_persona_badge', 'Sora Base');
  };

  const [sessions, setSessions] = useState<ChatSession[]>(() => {
    try {
      const saved = localStorage.getItem('nova_sessions');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [modelPreference, setModelPreference] = useState<'groq' | 'gemini' | 'agent' | 'pollinations'>('groq');
  // Live web search for the next message: the server fetches real pages and the answer cites them.
  const [webSearch, setWebSearch] = useState(false);
  const [modelStatus, setModelStatus] = useState<{
    groqAvailable: boolean;
    geminiAvailable: boolean;
    agentAvailable?: boolean;
    agentModel?: string;
    pollinationsAvailable?: boolean;
    pollinationsModel?: string;
    primaryModel: string;
    provider: string;
  }>({
    groqAvailable: false,
    geminiAvailable: false,
    agentAvailable: false,
    primaryModel: 'llama-3.3-70b-versatile',
    provider: 'Groq'
  });

  // The worker owns the session cookie; Firebase only proves who you are. Without this exchange a
  // Google sign-in stayed a guest in the worker's eyes, so the five-minute guest trial ended and the
  // page fell back to /login. Kept outside the listener so the sign-in handler can await it too.
  const syncWorkerSession = async (user: any) => {
    try {
      const idToken = await user.getIdToken();
      await fetch('/api/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken, next: '/' }),
        credentials: 'same-origin'
      });
    } catch (err: any) {
      console.warn('Session exchange failed:', err?.message || err);
    }
  };

  useEffect(() => {
    let alive = true;
    fetch('/api/session', { credentials: 'same-origin' })
      .then((r) => r.json())
      .then((d: any) => {
        if (!alive || !d || !d.authenticated) return;
        setWorkerSignedIn(true);
        // The flag comes from the server session, so the row can only appear for a session the
        // worker itself stamped. The pages stay gated on their own.
        // The panel row appears for anyone the server calls staff, which now includes the owner
        // even on a session issued before the owner role existed.
        setStaffFlag(d.admin === true || d.owner === true);
        setOwnerFlag(d.owner === true);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  // Firebase Auth State Listener & Firestore Cloud Sync
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setFirebaseUser(u);
      if (u) {
        // A returning visitor restores Firebase first; make sure the worker session matches it.
        await syncWorkerSession(u);
        try {
          const cloudSessions = await loadSessionsFromFirestore(u.uid);
          if (cloudSessions && cloudSessions.length > 0) {
            setSessions(prev => {
              const map = new Map<string, ChatSession>();
              prev.forEach(s => map.set(s.id, s));
              cloudSessions.forEach(s => map.set(s.id, s));
              return Array.from(map.values());
            });
          }
        } catch {
          // fallback to local IndexedDB
        }
      }
    });
    return () => unsub();
  }, []);

  const handleGoogleSignIn = async () => {
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      await syncWorkerSession(cred.user);
    } catch (err: any) {
      console.warn('Google sign in error:', err.message);
    }
  };

  const handleSignOut = async () => {
    try {
      await fbSignOut(auth);
      setFirebaseUser(null);
    } catch (err: any) {
      console.warn('Sign out error:', err.message);
    }
    // /logout is the path that revokes this session's signature on the worker and clears the
    // cookie. The cookie is the real credential, so clearing Firebase alone would leave the
    // session alive on the server. Only the button moved; what it does is unchanged.
    window.location.assign('/logout');
  };

  // Hydrate sessions from IndexedDB on startup
  useEffect(() => {
    loadSessionsFromIDB().then(async (idbSessions) => {
      if (idbSessions && idbSessions.length > 0) {
        // Merge instead of replace, and drop anything this browser deleted: a stale IndexedDB copy
        // was one of the ways a deleted conversation came back on the next visit.
        setSessions(prev => {
          const map = new Map<string, ChatSession>();
          prev.forEach(s => { if (!isDeletedChat(s.id)) map.set(s.id, s); });
          idbSessions.forEach(s => { if (!isDeletedChat(s.id)) map.set(s.id, s); });
          return Array.from(map.values());
        });
      }
      // Pick up where the user left off: reopen the chat they had open in the last 12 hours.
      try {
        const last = lastSessionOnLoad.current;
        if (last && last.id && Date.now() - Number(last.at) < 12 * 3600 * 1000 && !activeSessionIdRef.current) {
          let saved = await loadMessagesFromIDB(last.id);
          if (!saved || !saved.length) saved = await loadChatMessagesFromD1(last.id);
          if (saved && saved.length && !activeSessionIdRef.current) {
            setActiveSessionId(last.id);
            setMessages(saved);
            window.setTimeout(() => window.scrollTo({ top: document.documentElement.scrollHeight }), 80);
          }
        }
      } catch {
        // nothing to restore
      }
    }).catch(() => {});
  }, []);

  // Remember which chat is open so the next visit can reopen it.
  useEffect(() => {
    activeSessionIdRef.current = activeSessionId;
    try {
      if (activeSessionId) localStorage.setItem('sora_last_session', JSON.stringify({ id: activeSessionId, at: Date.now() }));
      else localStorage.removeItem('sora_last_session');
    } catch {
      // storage unavailable
    }
  }, [activeSessionId, messages.length]);

  // Fetch active model status from server
  useEffect(() => {
    fetch('/api/model-status')
      .then(res => res.json())
      .then(data => {
        if (data?.modes) setModesAvailable(data.modes);
        if (data && data.primaryModel) {
          setModelStatus(data);
        }
      })
      .catch(() => {});
  }, []);

  // Synchronize sessions to localStorage, IndexedDB, and Firestore
  useEffect(() => {
    try {
      localStorage.setItem('nova_sessions', JSON.stringify(sessions));
    } catch {
      // ignore
    }
    syncSessionsToIDB(sessions).catch(() => {});
    if (firebaseUser?.uid) {
      sessions.forEach(s => syncSessionToFirestore(s, firebaseUser.uid).catch(() => {}));
    }
  }, [sessions, firebaseUser]);

  // The cloud store is the shared one: the Android app reads and writes the same rows, so the
  // account's D1 chats are merged into the list here instead of living only in this browser.
  useEffect(() => {
    let cancelled = false;
    loadChatsFromD1()
      .then(list => {
        if (cancelled || !list.length) return;
        setSessions(prev => {
          const map = new Map<string, ChatSession>();
          prev.forEach(item => map.set(item.id, item));
          list.forEach(cloud => {
            const local = map.get(cloud.id);
            map.set(cloud.id, local ? { ...local, title: cloud.title || local.title } : cloud);
          });
          return Array.from(map.values());
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // Synchronize messages for the active session to IndexedDB
  useEffect(() => {
    if (activeSessionId && messages.length > 0 && !streamingRef.current) {
      syncMessagesToIDB(activeSessionId, messages).catch(() => {});
      // Same reply, pushed to the shared store so the Android app sees it.
      const cloudTitle = sessions.find(item => item.id === activeSessionId)?.title;
      saveMessagesToD1(activeSessionId, messages, cloudTitle).catch(() => {});
    }
  }, [activeSessionId, messages, streamingActive]);

  // Follow the reply while it streams in (only if the reader has not scrolled up), and jump down after sending.
  useEffect(() => {
    if (!messages.length) return;
    const doc = document.documentElement;
    const nearBottom = doc.scrollHeight - window.scrollY - window.innerHeight < 260;
    const lastIsUser = messages[messages.length - 1].role === 'user';
    if (nearBottom || lastIsUser) window.scrollTo({ top: doc.scrollHeight });
  }, [messages]);

  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const isDark = theme === 'dark';

  const applyThemeMode = (mode: ThemeMode) => {
    setThemeMode(mode);
    localStorage.setItem('novasec_theme_mode', mode);
    if (mode !== 'system') setTheme(mode);
  };

  useEffect(() => {
    if (themeMode !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => setTheme(mq.matches ? 'dark' : 'light');
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [themeMode]);

  useEffect(() => {
    document.documentElement.style.fontSize = (16 * fontScale) + 'px';
    localStorage.setItem('sora_font_scale', String(fontScale));
  }, [fontScale]);


  // Stop the reply that is arriving now and keep the words that already came.
  const handleStop = () => {
    stoppedRef.current = true;
    try { abortRef.current?.abort(); } catch {}
    abortRef.current = null;
  };

  // Re-answer the user question that produced a given assistant reply.
  const handleRegenerate = (assistantMsgId: string) => {
    if (isLoading) return;
    const idx = messages.findIndex(m => m.id === assistantMsgId);
    if (idx < 0) return;
    const lastUser = [...messages.slice(0, idx)].reverse().find(m => m.role === 'user');
    if (!lastUser) return;
    setMessages(prev => prev.filter(m => m.id !== assistantMsgId));
    void handleSendMessage(lastUser.content);
  };

  // Read picked, dropped or pasted files into chat attachments (images keep a preview,
  // text-like files also keep their text so the model can read them).
  const handlePickFiles = async (fileList: FileList | File[] | null) => {
    const files = fileList ? Array.from(fileList as unknown as File[]) : [];
    if (!files.length) return;
    const room = MAX_ATTACHMENTS - pendingAttachments.length;
    const { attachments, errors } = await filesToAttachments(files, room);
    if (attachments.length) {
      setPendingAttachments(prev => [...prev, ...attachments].slice(0, MAX_ATTACHMENTS));
    }
    setAttachmentNotice(errors.join(' '));
    if (errors.length) {
      window.setTimeout(() => setAttachmentNotice(''), 4000);
    }
  };

  // Editing one of his own pictures starts where every edit starts: the picture attached to the
  // composer, with image mode on, so the next thing he types is an instruction about it.
  const handleEditGalleryImage = async (img: GalleryImage) => {
    try {
      const res = await fetch('/api/images/' + encodeURIComponent(img.id), { credentials: 'same-origin' });
      if (!res.ok) throw new Error('missing');
      const blob = await res.blob();
      const name = ((img.prompt || 'sora-image').slice(0, 30).replace(/[^\w\-]+/g, '-') || 'sora-image') + '.png';
      await handlePickFiles([new File([blob], name, { type: blob.type || 'image/png' })]);
      setOverlay(null);
      setActiveModule('console');
      setImageMode(true);
      window.setTimeout(() => inputRef.current?.focus(), 50);
    } catch {
      setAttachmentNotice(langIsAr() ? 'مش قادر أفتح الصورة دي للتعديل' : 'Could not open that image for editing');
      window.setTimeout(() => setAttachmentNotice(''), 4000);
    }
  };

  // Offline indicator: old chats and the app shell still open, new replies need a connection.
  useEffect(() => {
    const on = () => setOffline(false);
    const off = () => setOffline(true);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  // Global shortcuts: Ctrl/Cmd+K search chats, Alt+N new chat, Esc closes the drawer.
  const shortcutRef = useRef<{ newChat: () => void }>({ newChat: () => {} });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setDrawerOpen(true);
        setSearchSignal((n) => n + 1);
      } else if (e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        shortcutRef.current.newChat();
      } else if (e.key === 'Escape') {
        setDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Keep the conversation clear of the fixed composer: measure the composer and
  // reserve exactly its height, so no card, message or control can sit under it
  // on a phone screen.
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    const measure = () => setComposerHeight(el.getBoundingClientRect().height);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeModule]);

  // On a phone the on-screen keyboard pushes the fixed composer down behind
  // itself. Track the visual viewport so the composer rides above the keyboard
  // instead of hiding under it.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const inset = Math.round(window.innerHeight - vv.height - vv.offsetTop);
      setKeyboardInset(inset > 80 ? inset : 0);
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);

  const handleSendMessage = async (textToSend?: string, opts?: { mode?: ChatMode; attachments?: ChatAttachment[] }) => {
    const query = (textToSend || inputMessage).trim();
    if ((!query && pendingAttachments.length === 0 && !(opts?.attachments?.length)) || isLoading) return;

    setActiveModule('console');
    setInputMessage('');
    setPlusMenuOpen(false);

    const outgoingAttachments = opts?.attachments ?? pendingAttachments;
    setPendingAttachments([]);
    setAttachmentNotice('');

    let currentSessId = activeSessionId;
    if (!currentSessId) {
      currentSessId = `sess-${Date.now()}`;
      setActiveSessionId(currentSessId);
      const titleSource = query || outgoingAttachments[0]?.name || 'Attachment';
      const newTitle = makeChatTitle(titleSource);
      setSessions(prev => [{ id: currentSessId!, title: newTitle, timestamp: 'Just now' }, ...prev]);
    }

    const userMsg: ChatMessage = {
      id: `msg-${Date.now()}`,
      role: 'user',
      content: query,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      attachments: outgoingAttachments.length ? outgoingAttachments : undefined
    };

    setMessages(prev => [...prev, userMsg]);
    setIsLoading(true);

    const slashVideoMatch = query.match(/^\/(?:video|vid)\s+([\s\S]+)/i);
    const slashImageMatch = query.match(/^\/(?:image|img|imagine)\s+([\s\S]+)/i);
    // One shared classifier on the server decides what this message is asking for, so the site and the
    // app give the same answer. The image mode still forces a picture, and a failed call falls back.
    let classified: { intent?: string; prompt?: string } | null = null;
    if (!slashImageMatch && !slashVideoMatch) {
      try {
        const res = await fetch('/api/intent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ text: query })
        });
        if (res.ok) classified = await res.json();
      } catch {
        classified = null;
      }
    }
    const videoPrompt = slashVideoMatch
      ? slashVideoMatch[1].trim()
      : classified?.intent === 'video'
      ? String(classified.prompt || query)
      : null;
    const imagePrompt = slashImageMatch
      ? slashImageMatch[1].trim()
      : classified?.intent === 'image'
      ? String(classified.prompt || query)
      : imageMode
      ? query
      : null;

    if (videoPrompt) {
      const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const pendingId = `ai-${Date.now()}`;
      setMessages(prev => [...prev, {
        id: pendingId,
        role: 'assistant',
        content: 'Rendering your video. This can take a couple of minutes...',
        timestamp: stamp
      }]);
      try {
        const res = await fetch('/api/video', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: videoPrompt })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.project) {
          setMessages(prev => prev.map(m => m.id === pendingId
            ? { ...m, content: data.error || 'Video generation failed.' }
            : m));
        } else {
          const deadline = Date.now() + 6 * 60 * 1000;
          let settled = false;
          while (!settled && Date.now() < deadline) {
            await new Promise(r => setTimeout(r, 7000));
            try {
              const sres = await fetch(`/api/video/status?project=${encodeURIComponent(data.project)}`);
              const sdata = await sres.json().catch(() => ({}));
              if (sdata.status === 'done' && sdata.video?.url) {
                setMessages(prev => prev.map(m => m.id === pendingId
                  ? { ...m, content: '', video: sdata.video, model: sdata.model, provider: sdata.provider }
                  : m));
                settled = true;
              } else if (sdata.status === 'error') {
                setMessages(prev => prev.map(m => m.id === pendingId
                  ? { ...m, content: sdata.error || 'Video generation failed. Try again.' }
                  : m));
                settled = true;
              }
            } catch {
              // a failed status poll just retries on the next tick
            }
          }
          if (!settled) {
            setMessages(prev => prev.map(m => m.id === pendingId
              ? { ...m, content: 'The video is taking longer than expected. Try again later.' }
              : m));
          }
        }
      } catch {
        setMessages(prev => prev.map(m => m.id === pendingId
          ? { ...m, content: 'Could not reach the server for video generation.' }
          : m));
      }
      setIsLoading(false);
      return;
    }

    // A picture attached in image mode is the starting point for an edit, not something to describe:
    // it goes to the model with the instruction. Any other attachment stays a chat message.
    const editSource = imageMode ? outgoingAttachments.find(a => a.kind === 'image' && !!a.dataUrl) : undefined;
    if (imagePrompt && (outgoingAttachments.length === 0 || editSource)) {
      const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const styleSuffix = IMAGE_STYLES.find(s => s.id === imageStyle)?.suffix || '';
      const styledPrompt = styleSuffix ? `${imagePrompt}${styleSuffix}` : imagePrompt;
      try {
        const res = await fetch('/api/image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: styledPrompt,
            aspectRatio,
            provider: modelPreference,
            ...(arText.trim() ? { arText: arText.trim(), arPosition: arPos, arSize: arSize || undefined, arColor } : {}),
            ...(editSource?.dataUrl
              ? { sourceImage: { mimeType: editSource.mimeType, data: editSource.dataUrl.split(',')[1] || '' } }
              : {}),
          })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.image?.data) {
          void saveImageToHistory(data.image, imagePrompt);
          setMessages(prev => [...prev, {
            id: `ai-${Date.now()}`,
            role: 'assistant',
            content: data.text || '',
            images: [data.image],
            imagePrompt: typeof data.prompt === 'string' ? data.prompt : undefined,
            timestamp: stamp,
            model: data.model,
            provider: data.provider,
            latencyMs: data.latencyMs
          }]);
        } else {
          setMessages(prev => [...prev, {
            id: `ai-${Date.now()}`,
            role: 'assistant',
            content: data.error || 'Image generation failed.',
            timestamp: stamp
          }]);
        }
      } catch {
        setMessages(prev => [...prev, {
          id: `ai-${Date.now()}`,
          role: 'assistant',
          content: 'Could not reach the server for image generation.',
          timestamp: stamp
        }]);
      }
      // The mode is a one-shot: without this every later message becomes an image request.
      if (imageMode) setImageMode(false);
      setIsLoading(false);
      return;
    }

    // A screenshot sent with no words means "read this for me".
    const chatMode: ChatMode | null =
      opts?.mode ?? (!query && outgoingAttachments.some(a => a.kind === 'image') ? 'image-read' : null);
    const aiId = `ai-${Date.now()}`;
    const stamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    let started = false;
    let acc = '';
    let flushTimer: number | null = null;
    const flush = () => {
      flushTimer = null;
      const text = acc;
      setMessages(prev => prev.map(m => (m.id === aiId ? { ...m, content: text } : m)));
    };
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    stoppedRef.current = false;
    try {
      const result = await streamChat(
        {
          message: query,
          mode: chatMode || undefined,
          history: messages.slice(-6).map(m => ({ role: m.role, content: m.content })),
          modelPreference,
          modelMode,
          web: webSearch,
          customPersona: currentPersona,
          attachments: outgoingAttachments.map(a => ({
            name: a.name,
            mimeType: a.mimeType,
            kind: a.kind,
            size: a.size,
            dataUrl: a.kind === 'image' ? a.dataUrl : undefined,
            text: a.text
          }))
        },
        piece => {
          acc += piece;
          if (!started) {
            started = true;
            streamingRef.current = true;
            setStreamingActive(true);
            setMessages(prev => [...prev, { id: aiId, role: 'assistant', content: acc, timestamp: stamp }]);
            return;
          }
          if (flushTimer === null) flushTimer = window.setTimeout(flush, 60);
        },
        ctrl.signal
      );
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      streamingRef.current = false;
      setStreamingActive(false);
      abortRef.current = null;

      // The person pressed stop: keep the partial words and mark the reply as stopped.
      if (!result.ok && result.aborted) {
        const wasStopped = stoppedRef.current;
        stoppedRef.current = false;
        setMessages(prev =>
          started
            ? prev.map(m => (m.id === aiId ? { ...m, content: acc, stopped: wasStopped } : m))
            : [...prev, { id: aiId, role: 'assistant' as const, content: '', timestamp: stamp, stopped: true }]
        );
        setIsLoading(false);
        return;
      }

      if (result.ok) {
        const finalFields = {
          content: acc,
          sources: result.meta.sources,
          model: result.meta.model || modelStatus.primaryModel,
          provider: result.meta.provider || (modelPreference === 'groq' ? 'Groq' : modelPreference === 'agent' ? 'AI Agent API' : modelPreference === 'pollinations' ? 'Pollinations' : 'Google Gemini'),
          latencyMs: result.meta.latencyMs
        };
        setMessages(prev =>
          started
            ? prev.map(m => (m.id === aiId ? { ...m, ...finalFields } : m))
            : [...prev, { id: aiId, role: 'assistant', timestamp: stamp, ...finalFields }]
        );
        // A greeting is not a subject: once Sora has answered, name the chat
        // after what the conversation is actually about.
        setSessions(prev =>
          prev.map(s => {
            if (s.id !== currentSessId) return s;
            const next = makeChatTitle(query, acc);
            return next === s.title ? s : { ...s, title: next };
          })
        );
        setIsLoading(false);
        return;
      }

      // The provider failed. Keep the raw text in the console for us, and show the person words they can act on.
      console.warn('chat provider error:', result.error, result.provider || '');
      const shown = humanError(result.error, langIsAr());
      if (started) {
        setMessages(prev => prev.map(m => (m.id === aiId ? { ...m, content: acc, error: shown } : m)));
      } else {
        setMessages(prev => [...prev, {
          id: aiId,
          role: 'assistant',
          content: '',
          timestamp: stamp,
          error: shown
        }]);
      }
      setIsLoading(false);
      return;
    } catch {
      if (flushTimer !== null) window.clearTimeout(flushTimer);
      streamingRef.current = false;
      setStreamingActive(false);
      if (started) {
        // The connection dropped mid-reply, or the person stopped it: keep what arrived.
        const wasStopped = stoppedRef.current;
        stoppedRef.current = false;
        setMessages(prev => prev.map(m => (m.id === aiId ? { ...m, content: acc, stopped: wasStopped } : m)));
        setIsLoading(false);
        return;
      }
      // Server unreachable and nothing arrived: tell the person, do not fake a reply.
      setMessages(prev => [...prev, {
        id: aiId,
        role: 'assistant',
        content: '',
        timestamp: stamp,
        error: humanError('network', langIsAr())
      }]);
      setIsLoading(false);
      return;
    }

    setTimeout(() => {
      const smartReply = generateSmartResponse(query, messages.slice(-6).map(m => ({ role: m.role, content: m.content })));
      const aiMsg: ChatMessage = {
        id: `ai-${Date.now()}`,
        role: 'assistant',
        content: smartReply,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        model: 'Sora Local Engine',
        provider: 'Fallback',
        latencyMs: 120
      };

      setMessages(prev => [...prev, aiMsg]);
      setIsLoading(false);
    }, 220);
  };

  const handleStartNewChat = () => {
    setActiveModule('console');
    setActiveSessionId(null);
    setMessages([]);
    setInputMessage('');
    if (inputRef.current) {
      inputRef.current.focus();
    }
  };
  shortcutRef.current.newChat = handleStartNewChat;

  const handleSelectSession = async (id: string) => {
    setActiveModule('console');
    setActiveSessionId(id);
    const session = sessions.find(s => s.id === id);
    if (!session) return;

    try {
      const persisted = await loadMessagesFromIDB(id);
      if (persisted && persisted.length > 0) {
        setMessages(persisted);
        return;
      }
    } catch {
      // Fallback
    }

    // No copy on this device: load the saved chat from the cloud.
    const remote = await loadChatMessagesFromD1(id);
    if (remote.length > 0) {
      setMessages(remote);
      syncMessagesToIDB(id, remote).catch(() => {});
      return;
    }

    const synthesized = synthesizeCode(session.title, 'generate', 'python');
    setMessages([
      {
        id: '1',
        role: 'user',
        content: session.title,
        timestamp: 'Archived'
      },
      {
        id: '2',
        role: 'assistant',
        content: `\`\`\`${synthesized.language}\n${synthesized.code}\n\`\`\`\n\n${synthesized.explanation}`,
        timestamp: 'Archived'
      }
    ]);
  };

  // Voice input: live transcript into the composer, Arabic when the UI is Arabic,
  // tap the mic again (or it stops on its own) to end. Nothing is sent until the user sends.
  const [isListening, setIsListening] = useState(false);
  const recognitionRef = useRef<any>(null);

  const startVoiceInput = () => {
    if (isListening) {
      try { recognitionRef.current?.stop(); } catch {}
      setIsListening(false);
      return;
    }
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setVoiceModalOpen(true);
      return;
    }
    try {
      const rec = new SpeechRecognition();
      recognitionRef.current = rec;
      rec.continuous = false;
      rec.interimResults = true;
      rec.lang = langIsAr() ? 'ar-EG' : 'en-US';
      rec.onresult = (e: any) => {
        let finalText = '';
        let interim = '';
        for (let i = 0; i < e.results.length; i++) {
          const t = e.results[i][0].transcript;
          if (e.results[i].isFinal) finalText += t; else interim += t;
        }
        const heard = (finalText || interim).trim();
        if (heard) setInputMessage(heard);
      };
      rec.onend = () => {
        setIsListening(false);
        recognitionRef.current = null;
      };
      rec.onerror = () => {
        setIsListening(false);
        recognitionRef.current = null;
        setVoiceModalOpen(true);
      };
      rec.start();
      setIsListening(true);
    } catch {
      setIsListening(false);
      recognitionRef.current = null;
      setVoiceModalOpen(true);
    }
  };

  const handleRenameSession = (id: string, title: string) => {
    setSessions(prev => prev.map(s => (s.id === id ? { ...s, title } : s)));
    const target = sessions.find(s => s.id === id);
    if (target) void saveChatToD1({ ...target, title });
  };

  const handleMoveSession = (id: string, project: string) => {
    setSessions(prev => prev.map(s => (s.id === id ? { ...s, project } : s)));
    try {
      const raw = JSON.parse(localStorage.getItem('sora_projects') || '{}');
      raw[id] = project;
      localStorage.setItem('sora_projects', JSON.stringify(raw));
    } catch {
      // storage may be unavailable
    }
  };

  // Deleting is permanent and happens on the server, so nothing is removed from the screen until the
  // server has said it is gone. A failure keeps the conversation and says why.
  const handleDeleteSession = async (id: string) => {
    // Recorded before the request so a failed or slow delete cannot let a local copy come back.
    rememberDeletedChat(id);
    try {
      await deleteChatFromD1(id);
    } catch (err: any) {
      setNotice(err?.message || (langIsAr() ? 'مش قادر أمسح المحادثة دلوقتي.' : 'Could not delete that conversation.'));
      return;
    }
    try {
      if (firebaseUser?.uid) await deleteSessionFromFirestore(id, firebaseUser.uid);
    } catch {
      setNotice(langIsAr() ? 'اتمسحت من السيرفر، بس النسخة السحابية لسه — هتتشال في المحاولة الجاية.' : 'Deleted on the server, but the cloud copy is still there; it will be retried.');
    }
    deleteSessionFromIDB(id).catch(() => {});
    setSessions(prev => prev.filter(s => s.id !== id));
    if (activeSessionId === id) {
      handleStartNewChat();
    }
  };

  const handleClearAllSessions = () => {
    sessions.forEach(item => deleteChatFromD1(item.id).catch(() => {}));
    setSessions([]);
    clearAllFromIDB().catch(() => {});
    handleStartNewChat();
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0d0d0d] text-slate-900 dark:text-slate-100 transition-colors duration-200">
      {/* Something the person asked for did not happen, said plainly and then it goes. */}
      {notice && (
        <div className="fixed top-3 inset-x-3 z-[90] mx-auto max-w-md rounded-xl bg-red-600 text-white text-[13px] leading-relaxed px-4 py-3 shadow-lg">
          {notice}
        </div>
      )}
      {/* Clean Three-Zone Responsive Header: Zero Overlap */}
      <header className="sticky top-0 z-30 w-full bg-slate-50 dark:bg-[#0d0d0d]">
        <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4">
          {/* Zone 1: Brand Identity (Shrink-0, dedicated space) */}
          <button
            type="button"
            onClick={handleStartNewChat}
            className="w-10 h-10 rounded-full bg-white dark:bg-[#1b1b1b] border border-slate-200 dark:border-[#2a2a2a] flex items-center justify-center text-slate-800 dark:text-slate-100 shrink-0 cursor-pointer hover:bg-slate-100 dark:hover:bg-[#242424] transition-colors"
            title={langIsAr() ? 'محادثة جديدة' : 'New chat'}
            aria-label={langIsAr() ? 'محادثة جديدة' : 'New chat'}
          >
            <SquarePen className="w-[18px] h-[18px]" />
          </button>

          {/* Header right side: the two sign-in actions from the grok-shape spec. */}
          <div className="flex items-center gap-2 shrink-0">
            {firebaseUser || workerSignedIn ? (
              <>
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="w-10 h-10 rounded-full bg-white dark:bg-[#1b1b1b] border border-slate-200 dark:border-[#2a2a2a] flex items-center justify-center text-slate-800 dark:text-slate-100 shrink-0 cursor-pointer hover:bg-slate-100 dark:hover:bg-[#242424] transition-colors"
                title={langIsAr() ? 'القائمة' : 'Menu'}
                aria-label={langIsAr() ? 'القائمة' : 'Menu'}
              >
                <Menu className="w-[18px] h-[18px]" />
              </button>
              </>
            ) : (
              <>
                <a
                  href="/signup"
                  className="inline-flex items-center justify-center px-4 py-2 rounded-full bg-slate-900 dark:bg-white text-white dark:text-black text-[13px] font-medium hover:opacity-90 transition-opacity whitespace-nowrap"
                >
                  {langIsAr() ? 'إنشاء حساب' : 'Sign up'}
                </a>
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="inline-flex items-center justify-center px-4 py-2 rounded-full border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-[13px] font-medium hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors whitespace-nowrap cursor-pointer"
                >
                  {langIsAr() ? 'تسجيل الدخول' : 'Sign in'}
                </button>
              </>
            )}
            {/* One entry point only: the circle above when signed in, this plain one for guests. */}
            {!firebaseUser && !workerSignedIn && (
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="p-1.5 rounded-full text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                title={langIsAr() ? 'القائمة' : 'Menu'}
                aria-label={langIsAr() ? 'القائمة' : 'Menu'}
              >
                <Menu className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

      </header>

      {offline && (
        <div className="w-full border-b border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-neutral-900 text-slate-700 dark:text-neutral-300 text-xs px-4 py-2 flex items-center justify-center gap-2" role="status">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>{langIsAr() ? 'أنت بدون إنترنت. تقدر تقرأ محادثاتك القديمة، والردود الجديدة محتاجة اتصال.' : 'You are offline. You can read your saved chats. New replies need a connection.'}</span>
        </div>
      )}

      {/* Main Content Workspace */}
      <main
        className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col"
        onDragOver={(e) => {
          if (e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            setIsDraggingFiles(true);
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setIsDraggingFiles(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDraggingFiles(false);
          void handlePickFiles(e.dataTransfer?.files || null);
        }}
      >
        {isDraggingFiles && (
          <div className="fixed inset-0 z-40 pointer-events-none flex items-center justify-center bg-slate-950/40 backdrop-blur-[1px]">
            <div className="px-6 py-4 rounded-2xl border-2 border-dashed border-red-500 bg-[#131313]/95 text-sm font-mono text-red-400 shadow-2xl">
              Drop images or files to attach
            </div>
          </div>
        )}
        {activeModule === 'console' && (
          <div className="flex-1 flex flex-col">
            {messages.length === 0 ? (
              <div
                className="flex-1 flex flex-col justify-end w-full px-4 pb-3"
                style={{ paddingBottom: composerHeight ? composerHeight + 12 : 130 }}
              >
                <div className="w-full max-w-2xl mx-auto flex flex-col items-start gap-2">
                  <div className="w-full mb-1">
                    <div className="text-[10px] font-mono uppercase tracking-[0.16em] text-slate-400 dark:text-neutral-500">SORA</div>
                    <p className="mt-1 text-[15px] leading-relaxed text-slate-600 dark:text-neutral-300">
                      {langIsAr() ? 'اسأل عن أي حاجة، أو ابدأ بصورة.' : 'Ask anything, or start with an image.'}
                    </p>
                  </div>
                  {[
                    { text: langIsAr() ? 'إنشاء صورة' : 'Create an image', icon: ImageIcon, act: () => { setImageMode(true); inputRef.current?.focus(); } },
                    { text: langIsAr() ? 'استوديو سورا' : 'Sora Studio', icon: Images, act: () => setOverlay('images') }
                  ].map(({ text, icon: RowIcon, act }) => (
                    <button
                      key={text}
                      type="button"
                      onClick={act}
                      className="flex items-center gap-2 h-9 px-3.5 rounded-full border border-slate-200 dark:border-[#232323] bg-slate-100/70 dark:bg-[#141414] text-[13px] text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-[#3a3a3a] transition-colors cursor-pointer"
                    >
                      <RowIcon className="w-3.5 h-3.5 shrink-0 text-slate-500 dark:text-slate-300" />
                      <span className="whitespace-nowrap">{text}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <ConversationView
                messages={messages}
                isLoading={isLoading && !streamingActive}
                isStreaming={streamingActive}
                isDark={isDark}
                currentModel={brandFor(modelPreference).name}
                onRunCode={(code, lang) => setRunCodeModal({ open: true, code, language: lang })}
                onRegenerate={handleRegenerate}
                onSuggestion={(text) => handleSendMessage(text)}
                bottomInset={composerHeight}
              />
            )}
          </div>
        )}

        {activeModule === 'scanner' && (
          <PortScannerPanel onSendToAssistant={(prompt) => handleSendMessage(prompt)} />
        )}

        {activeModule === 'auditor' && <CodeAuditor />}

        {activeModule === 'crypto' && <CryptoLab />}

        {activeModule === 'headers' && (
          <>
            <SiteCheck onAskAssistant={(prompt) => handleSendMessage(prompt)} />
            <HeaderAuditor />
          </>
        )}

        {activeModule === 'vault' && <HardenedVault />}

        {activeModule === 'toolbox' && <Toolbox />}

        {activeModule === 'python' && <PyRunner />}
        {activeModule === 'connections' && <ConnectionsView isDark={isDark} />}
      </main>

      {/* Docked Bottom Security Command Input (Visible in AI Console) */}
      {activeModule === 'console' && (
        <div
          ref={composerRef}
          className="fixed bottom-0 start-0 end-0 px-4 pt-2 pb-5 flex justify-center z-30 bg-slate-50 dark:bg-[#0d0d0d]"
          style={{
            bottom: keyboardInset,
            paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))'
          }}
        >
          <div className="w-full max-w-2xl pointer-events-auto relative">
            {/* Attach sheet: five rows, exactly the reference's list */}
            {plusMenuOpen && (
              <div className="absolute bottom-full mb-3 start-0 rtl:start-auto rtl:end-0 p-2 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131313] text-slate-800 dark:text-slate-200 text-sm z-40 w-64">
                {/* The two controls that used to sit in the bar live here now: the web search switch
                    and the speed/mode choice, one tap away instead of always in his face. */}
                <button
                  type="button"
                  onClick={() => setWebSearch(!webSearch)}
                  className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-[#1c1c1c] cursor-pointer"
                  aria-pressed={webSearch}
                >
                  <span className="flex items-center gap-2">
                    <Globe className="w-4 h-4" />
                    {langIsAr() ? 'بحث في الويب' : 'Search the web'}
                  </span>
                  <span className={'text-[11px] font-semibold ' + (webSearch ? 'text-emerald-500' : 'text-slate-400 dark:text-neutral-500')}>
                    {webSearch ? (langIsAr() ? 'مشغّل' : 'On') : (langIsAr() ? 'مقفول' : 'Off')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const order: Array<typeof modelMode> = ['fast', 'expert', 'heavy', 'build', 'auto'];
                    const next = order[(order.indexOf(modelMode) + 1) % order.length];
                    setModelMode(next);
                  }}
                  className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-slate-100 dark:hover:bg-[#1c1c1c] cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Zap className="w-4 h-4" />
                    {langIsAr() ? 'الوضع' : 'Mode'}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">
                    {modelMode === 'fast' ? (langIsAr() ? 'سريع' : 'Fast')
                      : modelMode === 'expert' ? (langIsAr() ? 'الخبير' : 'Expert')
                      : modelMode === 'heavy' ? (langIsAr() ? 'هيڤي' : 'Heavy')
                      : modelMode === 'build' ? 'Build'
                      : (langIsAr() ? 'تلقائي' : 'Auto')}
                  </span>
                </button>
                <div className="my-1 h-px bg-slate-200 dark:bg-[#232323]" />
                {[
                  { key: 'camera', label: langIsAr() ? 'كاميرا' : 'Camera', Icon: Camera },
                  { key: 'gallery', label: langIsAr() ? 'معرض الصور' : 'Photo gallery', Icon: Images },
                  { key: 'files', label: langIsAr() ? 'الملفات' : 'Files', Icon: Paperclip }
                ].map(({ key, label, Icon }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setPlusMenuOpen(false);
                      if (key === 'camera') cameraInputRef.current?.click();
                      else if (key === 'gallery') galleryInputRef.current?.click();
                      else fileInputRef.current?.click();
                    }}
                    disabled={key === 'files' && pendingAttachments.length >= MAX_ATTACHMENTS}
                    className="w-full px-3 py-2.5 rounded-xl transition-colors flex items-center justify-between gap-3 hover:bg-slate-100 dark:hover:bg-[#1c1c1c] cursor-pointer disabled:opacity-40"
                  >
                    <span className="truncate">{label}</span>
                    <Icon className="w-4 h-4 shrink-0 opacity-80" />
                  </button>
                ))}
                <div className="h-px bg-slate-200 dark:bg-slate-800 my-1" />
                <button
                  type="button"
                  onClick={() => { setPlusMenuOpen(false); setOverlay('linkcheck'); }}
                  className="w-full px-3 py-2.5 rounded-xl transition-colors flex items-center justify-between gap-3 hover:bg-slate-100 dark:hover:bg-[#1c1c1c] cursor-pointer"
                >
                  <span className="truncate">{langIsAr() ? 'افحص رابط' : 'Check a link'}</span>
                  <ShieldQuestion className="w-4 h-4 shrink-0 opacity-80" />
                </button>
                {[
                  { key: 'skills', label: langIsAr() ? 'المهارات' : 'Skills', Icon: Wand2 },
                  { key: 'links', label: langIsAr() ? 'الروابط' : 'Links', Icon: Link2 }
                ].map(({ key, label, Icon }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setPlusMenuOpen(false);
                      if (key === 'skills') setPromptLibOpen(true);
                      else {
                        const url = window.prompt(langIsAr() ? 'الصق الرابط' : 'Paste the link');
                        if (url && url.trim()) {
                          setInputMessage(url.trim() + ' ');
                          inputRef.current?.focus();
                        }
                      }
                    }}
                    className="w-full px-3 py-2.5 rounded-xl transition-colors flex items-center justify-between gap-3 hover:bg-slate-100 dark:hover:bg-[#1c1c1c] cursor-pointer"
                  >
                    <span className="truncate">{label}</span>
                    <Icon className="w-4 h-4 shrink-0 opacity-80" />
                  </button>
                ))}
              </div>
            )}

            {/* Model sheet: the modes the server can actually answer with */}
            {modelSheetOpen && (
              <div className="absolute bottom-full mb-3 start-0 end-0 p-2 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131313] text-slate-800 dark:text-slate-200 z-40">
                {([
                  { id: 'expert' as ModelMode, name: langIsAr() ? 'الخبير' : 'Expert', sub: langIsAr() ? 'يفكر بعمق' : 'Thinks it through', Icon: Lightbulb },
                  { id: 'fast' as ModelMode, name: langIsAr() ? 'سريع' : 'Fast', sub: langIsAr() ? 'استجابات سريعة' : 'Quick answers', Icon: Zap },
                  { id: 'auto' as ModelMode, name: langIsAr() ? 'تلقائي' : 'Auto', sub: langIsAr() ? 'يختار الوضع السريع أو الخبير' : 'Picks Fast or Expert', Icon: Rocket }
                ]).map(({ id, name, sub, Icon }) => {
                  const available = modesAvailable[id] !== false;
                  const selected = modelMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        if (!available) {
                          setModeNotice(langIsAr()
                            ? `${name}: المزوّد مش متصل دلوقتي، فهيرد الخبير.`
                            : `${name}: that provider is not connected, so Expert answers instead.`);
                          setModelSheetOpen(false);
                          return;
                        }
                        setModelMode(id);
                        setModeNotice('');
                        setModelSheetOpen(false);
                      }}
                      className={`w-full px-3 py-3 rounded-xl flex items-center gap-3 transition-colors cursor-pointer ${selected ? 'bg-slate-100 dark:bg-[#1e1e1e]' : 'hover:bg-slate-50 dark:hover:bg-[#1a1a1a]'} ${available ? '' : 'opacity-60'}`}
                    >
                      <Icon className="w-5 h-5 shrink-0" />
                      <span className="flex-1 min-w-0 text-end">
                        <span className="flex items-center justify-end gap-2">
                          <span className="font-medium truncate">{name}</span>
                        </span>
                        <span className="block text-[12px] text-slate-500 dark:text-slate-400 truncate">
                          {sub}{!available ? (langIsAr() ? ' · غير متصل' : ' · not connected') : ''}
                        </span>
                      </span>
                      <span className="w-4 shrink-0">{selected && <Check className="w-4 h-4" />}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Aspect Ratio + Style Templates when Image Mode is active */}
            {imageMode && (
              <div className="mb-2 space-y-1.5 px-3 py-2 rounded-lg border border-red-500/30 bg-[#131313]/95 text-xs font-mono text-slate-300">
                <div className="flex items-center justify-between">
                <span className="text-red-400 font-semibold">IMAGE GEN MODE</span>
                <div className="flex items-center gap-1">
                  {(['1:1', '16:9', '9:16', '4:3', '3:4'] as const).map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => setAspectRatio(ratio)}
                      className={`px-2 py-0.5 rounded text-[11px] transition-colors cursor-pointer ${
                        aspectRatio === ratio
                          ? 'bg-accent text-on-accent'
                          : 'bg-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap pt-0.5 border-t border-slate-800/70">
                  <button
                    type="button"
                    onClick={() => setArOpen(!arOpen)}
                    className={`px-2 py-0.5 rounded-full text-[11px] transition-colors cursor-pointer ${arText.trim() ? 'bg-accent text-on-accent' : 'bg-slate-800 text-slate-400 hover:text-white'}`}
                  >
                    {langIsAr() ? 'نص عربي على الصورة' : 'Arabic text on image'}
                  </button>
                  {arText.trim() ? <span className="text-[10px] text-slate-500 truncate max-w-[9rem]" dir="auto">{arText}</span> : null}
                </div>
                {arOpen && (
                  <div className="space-y-1.5 pt-1">
                    <input
                      value={arText}
                      onChange={(e) => setArText(e.target.value)}
                      dir="auto"
                      maxLength={120}
                      placeholder={langIsAr() ? 'الكلام اللي يتكتب على الصورة' : 'Words to put on the picture'}
                      className="w-full rounded-md bg-[#0f0f0f] border border-slate-800 px-2 py-1 text-[12px] text-slate-200 outline-none focus:border-slate-600"
                    />
                    <div className="flex items-center gap-1 flex-wrap">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500">{langIsAr() ? 'المكان' : 'Where'}</span>
                      {([['bottom', langIsAr() ? 'أسفل' : 'Bottom'], ['center', langIsAr() ? 'وسط' : 'Centre'], ['top', langIsAr() ? 'أعلى' : 'Top']] as const).map(([id, label]) => (
                        <button key={id} type="button" onClick={() => setArPos(id)}
                          className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${arPos === id ? 'bg-accent text-on-accent' : 'bg-slate-800 text-slate-400 hover:text-white'}`}>{label}</button>
                      ))}
                      <span className="text-[10px] uppercase tracking-wider text-slate-500 ms-1">{langIsAr() ? 'الحجم' : 'Size'}</span>
                      {([['S', 56], ['M', 88], ['L', 130]] as const).map(([label, value]) => (
                        <button key={label} type="button" onClick={() => setArSize(arSize === value ? 0 : value)}
                          className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${arSize === value ? 'bg-accent text-on-accent' : 'bg-slate-800 text-slate-400 hover:text-white'}`}>{label}</button>
                      ))}
                      {['#ffffff', '#111111', '#f5c518', '#e53935'].map((c) => (
                        <button key={c} type="button" onClick={() => setArColor(c)} aria-label={c}
                          className={`w-4 h-4 rounded-full border cursor-pointer ${arColor === c ? 'border-white' : 'border-slate-700'}`} style={{ background: c }} />
                      ))}
                    </div>
                  </div>
                )}
                <div className="flex items-center gap-1.5 flex-wrap pt-0.5 border-t border-slate-800/70">
                  <span className="text-[10px] uppercase tracking-wider text-slate-500">Style</span>
                  {IMAGE_STYLES.map((style) => (
                    <button
                      key={style.id}
                      type="button"
                      onClick={() => setImageStyle(style.id)}
                      className={`px-2 py-0.5 rounded-full text-[11px] transition-colors cursor-pointer ${
                        imageStyle === style.id
                          ? 'bg-accent text-on-accent'
                          : 'bg-slate-800/80 text-slate-400 hover:text-white'
                      }`}
                    >
                      {style.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {attachmentNotice && (
              <div className="mb-2 flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-600 dark:text-amber-400">
                <AlertTriangle className="w-3 h-3 shrink-0" />
                <span>{attachmentNotice}</span>
              </div>
            )}

            <AttachmentChips
              attachments={pendingAttachments}
              onRemove={(id) => setPendingAttachments(prev => prev.filter(a => a.id !== id))}
              isDark={isDark}
            />

            {/* Composer: field on top, labelled control row inside the same container */}
            <div className="rounded-[26px] border border-slate-200 dark:border-[#232323] bg-white dark:bg-[#131313] px-2 pt-1 pb-2">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={(e) => {
                  void handlePickFiles(e.target.files);
                  e.currentTarget.value = '';
                }}
              />

              {/* One row, the shape he pointed at: send arrow, microphone, the field, and the
                  picture button. The mode and web-search controls moved into that button's sheet
                  rather than sitting in the bar, so the bar says four things and nothing else. */}
              <div className="flex items-end gap-1.5 px-1 pb-1">
                {isLoading ? (
                  <button
                    type="button"
                    onClick={handleStop}
                    className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center border border-slate-300 dark:border-[#3a3a3a] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1c1c1c] transition-colors cursor-pointer"
                    aria-label={langIsAr() ? 'إيقاف' : 'Stop'}
                    title={langIsAr() ? 'إيقاف الرد' : 'Stop the reply'}
                  >
                    <Square className="w-3.5 h-3.5" fill="currentColor" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleSendMessage()}
                    disabled={!inputMessage.trim() && pendingAttachments.length === 0}
                    className={`w-9 h-9 shrink-0 rounded-full flex items-center justify-center transition-opacity cursor-pointer ${
                      inputMessage.trim() || pendingAttachments.length
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-black'
                        : 'bg-slate-200 dark:bg-[#242424] text-slate-400 dark:text-neutral-500'
                    }`}
                    aria-label={langIsAr() ? 'إرسال' : 'Send'}
                    title={langIsAr() ? 'إرسال' : 'Send'}
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setVoiceModalOpen(true)}
                  className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center border border-slate-300 dark:border-[#3a3a3a] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1c1c1c] transition-colors cursor-pointer"
                  aria-label={langIsAr() ? 'تكلم' : 'Talk'}
                  title={langIsAr() ? 'تكلم' : 'Talk'}
                >
                  <Mic className="w-4 h-4" />
                </button>

                <textarea
                  ref={inputRef as unknown as React.RefObject<HTMLTextAreaElement>}
                  rows={1}
                  value={inputMessage}
                  onChange={(e) => {
                    setInputMessage(e.target.value);
                    const el = e.currentTarget;
                    el.style.height = 'auto';
                    el.style.height = Math.min(el.scrollHeight, 120) + 'px';
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage();
                    }
                  }}
                  onPaste={(e) => {
                    const pasted = Array.from(e.clipboardData?.files || []);
                    if (pasted.length) {
                      e.preventDefault();
                      void handlePickFiles(pasted);
                    }
                  }}
                  placeholder={
                    imageMode
                      ? pendingAttachments.some((a) => a.kind === 'image')
                        ? (langIsAr() ? 'اوصف التغيير اللي عايزه في الصورة…' : 'Describe the change you want in this picture…')
                        : (langIsAr() ? 'اوصف الصورة اللي عايزها…' : 'Describe the image to generate…')
                      : pendingAttachments.length
                      ? (langIsAr() ? 'اكتب رسالة عن الملفات دي (اختياري)…' : 'Add a message about these files (optional)…')
                      : langIsAr() ? 'اكتب لسورا أي حاجة…' : 'Ask Sora anything…'
                  }
                  className="flex-1 min-w-0 resize-none bg-transparent border-none outline-none text-[15px] leading-6 px-1 py-1.5 placeholder:text-slate-400 dark:placeholder:text-slate-500 select-text overflow-y-auto"
                  style={{ maxHeight: 120 }}
                />

                <button
                  type="button"
                  onClick={() => { setPlusMenuOpen(!plusMenuOpen); setModelSheetOpen(false); }}
                  className={`w-9 h-9 shrink-0 rounded-full border flex items-center justify-center transition-colors cursor-pointer ${
                    plusMenuOpen || imageMode
                      ? 'border-slate-900 dark:border-white text-slate-900 dark:text-white'
                      : 'border-slate-300 dark:border-[#3a3a3a] text-slate-600 dark:text-slate-200 hover:border-slate-400 dark:hover:border-[#555]'
                  }`}
                  title={langIsAr() ? 'صورة أو ملف' : 'Image or file'}
                  aria-label={langIsAr() ? 'صورة أو ملف' : 'Image or file'}
                >
                  <ImageIcon className="w-4 h-4" />
                </button>
              </div>

            </div>
          </div>
        </div>
      )}

      <input
        ref={imageReadInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        className="hidden"
        onChange={async (e) => {
          const files = Array.from(e.target.files || []);
          e.currentTarget.value = '';
          if (!files.length) return;
          const { attachments, errors } = await filesToAttachments(files.slice(0, 1), 1);
          if (!attachments.length) {
            setAttachmentNotice(errors.join(' ') || 'Could not read that image.');
            window.setTimeout(() => setAttachmentNotice(''), 4000);
            return;
          }
          void handleSendMessage(inputMessage, { mode: 'image-read', attachments });
        }}
      />

      {codeReviewOpen && (
        <CodeReviewModal
          onClose={() => setCodeReviewOpen(false)}
          onSubmit={(prompt) => {
            setCodeReviewOpen(false);
            void handleSendMessage(prompt, { mode: 'code-review' });
          }}
        />
      )}

      {promptLibOpen && (
        <PromptLibraryModal
          onClose={() => setPromptLibOpen(false)}
          onSend={(prompt) => {
            setPromptLibOpen(false);
            void handleSendMessage(prompt);
          }}
        />
      )}

      {overlay === 'images' && (
        <ImagesView
          isDark={isDark}
          owner={ownerFlag}
          onClose={() => setOverlay(null)}
          onEdit={(img) => void handleEditGalleryImage(img)}
        />
      )}
      {overlay === 'settings' && (
        <SettingsView
          isDark={isDark}
          onToggleTheme={() => applyThemeMode(isDark ? 'light' : 'dark')}
          onOpenAppearance={() => setOverlay('appearance')}
          onOpenLanguage={() => setOverlay('language')}
          onClose={() => setOverlay(null)}
          onOpenFeedback={() => setOverlay('feedback')}
          onSignOut={handleSignOut}
          email={firebaseUser?.email || undefined}
          version={RELEASE.version}
          modelPreference={modelPreference}
          onModelPreference={setModelPreference}
          webSearch={webSearch}
          onWebSearch={setWebSearch}
        />
      )}
      {overlay === 'appearance' && (
        <AppearanceView
          isDark={isDark}
          mode={themeMode}
          onMode={applyThemeMode}
          fontScale={fontScale}
          onFontScale={setFontScale}
          onClose={() => setOverlay('settings')}
        />
      )}
      {overlay === 'language' && (
        <LanguageView isDark={isDark} onClose={() => setOverlay('settings')} />
      )}
      {overlay === 'linkcheck' && (
        <LinkCheckView isDark={isDark} onClose={() => setOverlay(null)} />
      )}
      {overlay === 'feedback' && (
        <FeedbackView isDark={isDark} onClose={() => setOverlay('settings')} />
      )}

      {/* Side Vault, Session History & System Persona Injector Drawer */}
      <SideDrawer
        isStaff={staffFlag}
        isOwner={ownerFlag}
        isOpen={drawerOpen}
        searchFocusSignal={searchSignal}
        onClose={() => setDrawerOpen(false)}
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelectSession={handleSelectSession}
        onDeleteSession={handleDeleteSession}
        onClearAllSessions={handleClearAllSessions}
        onNewChat={handleStartNewChat}
        theme={theme}
        onToggleTheme={() => setTheme(prev => (prev === 'light' ? 'dark' : 'light'))}
        activeNav={activeNav}
        onSelectNav={setActiveNav}
        modules={WORKSPACE_TABS.map((t) => ({ id: t.id, label: t.label, icon: t.icon }))}
        activeModule={activeModule}
        onSelectModule={(id) => setActiveModule(id as WorkspaceModule)}
        user={user}
        onQuickAction={(prompt) => handleSendMessage(prompt)}
        messages={messages}
        onRunCode={(code, lang) => setRunCodeModal({ open: true, code, language: lang })}
        currentPersona={currentPersona}
        personaBadge={personaBadge}
        onApplyPersona={handleApplyPersona}
        onResetPersona={handleResetPersona}
        onUpdateUserName={handleUpdateUserName}
        onOpenUsernameModal={() => setUsernameModalOpen(true)}
        onRenameSession={handleRenameSession}
        onMoveSession={handleMoveSession}
        onOpenImages={() => { setDrawerOpen(false); setOverlay('images'); }}
        onOpenSettings={() => { setDrawerOpen(false); setOverlay('settings'); }}
        firebaseUser={firebaseUser}
        onGoogleSignIn={handleGoogleSignIn}
        onOpenAuth={() => setAuthModalOpen(true)}
        onSignOut={handleSignOut}
      />

      {/* Voice Transcript Modal */}
      <AudioVoiceModal
        isOpen={voiceModalOpen}
        onClose={() => setVoiceModalOpen(false)}
        onSendTranscript={handleSendMessage}
        isDark={isDark}
      />

      {/* Sandboxed Code Verifier Modal */}
      <RunCodeModal
        isOpen={runCodeModal.open}
        onClose={() => setRunCodeModal({ open: false, code: '', language: 'python' })}
        code={runCodeModal.code}
        language={runCodeModal.language}
        isDark={isDark}
      />

      {/* Operator Username Modal */}
      {authModalOpen && (
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-4 bg-black/50 backdrop-blur-sm" onClick={() => setAuthModalOpen(false)}>
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-sm rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131313] text-slate-900 dark:text-slate-100 px-5 pt-7 pb-5 shadow-2xl"
          >
            <button
              onClick={() => setAuthModalOpen(false)}
              className="absolute top-3 end-3 p-1.5 rounded-full text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              aria-label={langIsAr() ? 'إغلاق' : 'Close'}
            >
              <X className="w-4 h-4" />
            </button>

            <h2 className="text-center text-lg font-semibold mb-5">
              {authStep === 'password'
                ? (langIsAr() ? 'أدخل كلمة السر' : 'Enter your password')
                : (langIsAr() ? 'تسجيل الدخول' : 'Sign in')}
            </h2>

            <button
              type="button"
              onClick={() => { void handleGoogleSignIn(); }}
              className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-medium transition-colors cursor-pointer"
            >
              <span>{langIsAr() ? 'المتابعة باستخدام جوجل' : 'Continue with Google'}</span>
              <svg viewBox="0 0 48 48" className="w-4 h-4 shrink-0" aria-hidden="true"><path fill="#c1c1c1" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#c7c7c7" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#e4e4e4" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#c6c6c6" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
            </button>

            <div className="flex items-center gap-3 my-4">
              <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
              <span className="text-[11px] text-slate-400">{langIsAr() ? 'أو' : 'or'}</span>
              <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
            </div>

            <form onSubmit={submitSignIn} className="space-y-2.5">
              <input
                type="email"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                required
                autoComplete="username"
                inputMode="email"
                placeholder={langIsAr() ? 'الإيميل' : 'Email'}
                className="w-full px-3.5 py-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0f0f0f] text-sm outline-none focus:border-slate-400 dark:focus:border-slate-600"
              />
              {authStep === 'password' && (
                <input
                  type="password"
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  required
                  autoFocus
                  autoComplete="current-password"
                  placeholder={langIsAr() ? 'كلمة السر' : 'Password'}
                  className="w-full px-3.5 py-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0f0f0f] text-sm outline-none focus:border-slate-400 dark:focus:border-slate-600"
                />
              )}
              {authError && (
                <div className="text-[11px] text-red-500 px-1">{authError}</div>
              )}
              {authStep === 'email' ? (
                <button
                  type="button"
                  onClick={() => setAuthStep('password')}
                  disabled={!authEmail.trim().includes('@')}
                  className={`w-full px-4 py-3 rounded-xl text-sm font-medium transition-colors ${
                    authEmail.trim().includes('@')
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-black hover:opacity-90 cursor-pointer'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                  }`}
                >
                  {langIsAr() ? 'متابعة' : 'Continue'}
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={authBusy || !authPassword}
                  className={`w-full px-4 py-3 rounded-xl text-sm font-medium transition-colors ${
                    authBusy || !authPassword
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                      : 'bg-slate-900 text-white dark:bg-white dark:text-black hover:opacity-90 cursor-pointer'
                  }`}
                >
                  {authBusy
                    ? (langIsAr() ? 'جاري الدخول…' : 'Signing in…')
                    : (langIsAr() ? 'تسجيل الدخول' : 'Sign in')}
                </button>
              )}
            </form>

            <div className="mt-4 text-[11px] text-slate-500 text-center">
              {langIsAr() ? 'معندكش حساب؟ ' : "Don't have an account? "}
              <a href="/signup" className="underline hover:text-slate-900 dark:hover:text-white">
                {langIsAr() ? 'أنشئ واحد' : 'Sign up'}
              </a>
            </div>
          </div>
        </div>
      )}

      <UsernameModal
        isOpen={usernameModalOpen}
        onClose={() => setUsernameModalOpen(false)}
        currentUsername={userName}
        onSaveUsername={handleUpdateUserName}
        isDark={isDark}
      />
    </div>
  );
              }
