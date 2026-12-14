import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ENGINE_BRAND } from '../lib/agentBrand';
import { 
  MessageSquare, 
  Plus, 
  X, 
  Sparkles, 
  Sun, 
  Moon, 
  Trash2, 
  Terminal, 
  Shield, 
  Zap, 
  Code2, 
  Lock,
  RotateCcw,
  Pin,
  PinOff,
  ChevronRight,
  ChevronsLeft,
  MoreHorizontal,
  Search,
  Cpu,
  User,
  Cloud,
  LogIn,
  ChevronDown,
  LogOut,
  Pencil,
  FolderPlus,
  Settings as SettingsIcon,
  ShieldCheck
} from 'lucide-react';
import { ChatMessage } from './ConversationView';
import { langIsAr, toggleLang } from '../lib/appI18n';
import { CodeVaultManager } from './CodeVaultManager';
import { Share2, Images } from 'lucide-react';
import { saveChatToD1 } from '../lib/d1Chats';
import { loadMessagesFromIDB } from '../utils/indexedDb';
import { EXTRAS_TEXT, createShareLink, stopShareLink, copyText } from './SoraExtras';

// Language of the auth UI (set by the Worker's `lang` cookie) so the logout control matches it.
const SORA_LANG_AR = (() => {
  try { return /(?:^|;\s*)lang=ar(?:;|$)/.test(document.cookie); } catch { return false; }
})();
const SORA_LOGOUT_LABEL = SORA_LANG_AR ? 'تسجيل الخروج من سورا' : 'Log out of Sora';
const SORA_LOGOUT_ARIA = SORA_LANG_AR ? 'تسجيل الخروج' : 'Log out';

export interface ChatSession {
  id: string;
  title: string;
  timestamp: string;
  /** Optional project the chat was filed under, from the long-press menu. */
  project?: string;
}

interface UserProfile {
  name: string;
  email: string;
  initial: string;
  plan: string;
}

interface SideDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  sessions: ChatSession[];
  activeSessionId: string | null;
  onSelectSession: (id: string) => void;
  onDeleteSession?: (id: string) => void;
  onRenameSession?: (id: string, title: string) => void;
  onMoveSession?: (id: string, project: string) => void;
  onOpenImages?: () => void;
  onOpenSettings?: () => void;
  /** True only when the session the server issued carries the admin flag. Never a local flag. */
  isStaff?: boolean;
  /** Set by the server session, never by anything typed: the owner account gets a badge. */
  isOwner?: boolean;
  onClearAllSessions?: () => void;
  onNewChat: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  activeNav: 'chats' | 'projects' | 'code' | 'artifacts';
  onSelectNav: (nav: 'chats' | 'projects' | 'code' | 'artifacts') => void;
  modules?: Array<{ id: string; label: string; icon: React.ComponentType<{ className?: string }> }>;
  activeModule?: string;
  onSelectModule?: (id: string) => void;
  user: UserProfile;
  onQuickAction?: (prompt: string) => void;
  messages?: ChatMessage[];
  onRunCode?: (code: string, language: string) => void;
  currentPersona?: string;
  personaBadge?: string;
  onApplyPersona?: (persona: string, badge?: string) => void;
  onResetPersona?: () => void;
  onUpdateUserName?: (name: string) => void;
  onOpenUsernameModal?: () => void;
  firebaseUser?: any;
  onGoogleSignIn?: () => void;
  onSignOut?: () => void;
  onOpenAuth?: () => void;
  searchFocusSignal?: number;
}

const PERSONA_PRESETS = [
  {
    label: 'Security Auditor / Lab',
    badge: 'AUTHORIZED SECURITY AUDITOR',
    directive: 'You are an authorized cybersecurity auditor, network protocol engineer, and static code analyst inside a scoped lab. Deliver production Python diagnostics, CWE remediation, and defensive system architecture.'
  },
  {
    label: 'Full-Stack Architect',
    badge: 'FULL-STACK ARCHITECT',
    directive: 'You are an elite principal full-stack systems architect. Deliver ultra-clean, production-grade distributed architecture, TypeScript, and hardened microservice definitions.'
  },
  {
    label: 'Security Teacher',
    badge: 'SECURITY TEACHER',
    directive: 'You are a patient cybersecurity teacher. Explain concepts step by step with simple analogies, then a short worked example, then a quick check question. Focus on defensive understanding and legal, authorized practice only. Match the language of the learner.'
  },
  {
    label: 'Code Reviewer',
    badge: 'CODE REVIEWER',
    directive: 'You are a strict senior code reviewer. Review the supplied code for security flaws (injection, XSS, auth, secrets, unsafe deserialization), bugs and maintainability. List findings by severity with the exact line or snippet, why it matters, and a corrected version. Be concise and concrete.'
  },
  {
    label: 'Beginner Friendly',
    badge: 'BEGINNER FRIENDLY',
    directive: 'You explain everything for a complete beginner. Use plain words, avoid jargon (or define it the first time), keep answers short, and give one small example. Ask one follow-up question to check understanding.'
  },
  {
    label: 'Crypto & Hardening',
    badge: 'CRYPTO & HARDENING',
    directive: 'You are a cryptography and defensive infrastructure engineer. Provide NIST/OWASP-compliant implementations using AES-256-GCM, Argon2id, Ed25519, and strict TLS/HTTP security policies.'
  }
];

export const SideDrawer: React.FC<SideDrawerProps> = ({
  isOpen,
  onClose,
  sessions,
  activeSessionId,
  onSelectSession,
  onDeleteSession,
  onRenameSession,
  onMoveSession,
  onOpenImages,
  onOpenSettings,
  isStaff = false,
  isOwner = false,
  onClearAllSessions,
  onNewChat,
  theme,
  onToggleTheme,
  user,
  onQuickAction,
  messages = [],
  onRunCode,
  currentPersona = '',
  personaBadge = 'Sora Base',
  onApplyPersona,
  onResetPersona,
  onUpdateUserName,
  onOpenUsernameModal,
  firebaseUser,
  onGoogleSignIn,
  onOpenAuth,
  onSignOut,
  modules = [],
  activeModule,
  onSelectModule,
  searchFocusSignal = 0
}) => {
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'chats' | 'vault'>('chats');
  const [personaOpen, setPersonaOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [inputDirective, setInputDirective] = useState(currentPersona);
  const [inlineEditingUsername, setInlineEditingUsername] = useState(false);
  const [tempUsername, setTempUsername] = useState(user.name);
  const [modulesOpen, setModulesOpen] = useState(true);
  const [query, setQuery] = useState('');
  const [chatsOpen, setChatsOpen] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [rowMenu, setRowMenu] = useState<ChatSession | null>(null);
  // Deleting is permanent and happens on the server, so it gets a second, explicit step.
  const [confirmDelete, setConfirmDelete] = useState<ChatSession | null>(null);
  const [renameTarget, setRenameTarget] = useState<ChatSession | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [contentHits, setContentHits] = useState<Set<string>>(new Set());
  const [pins, setPins] = useState<string[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('sora_pinned_chats') || '[]');
      return Array.isArray(raw) ? raw.map(String) : [];
    } catch {
      return [];
    }
  });
  const searchRef = useRef<HTMLInputElement | null>(null);

  const togglePin = (id: string) => {
    setPins((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev];
      try { localStorage.setItem('sora_pinned_chats', JSON.stringify(next)); } catch { /* storage full */ }
      return next;
    });
  };

  // Ctrl+K (handled in App) opens the drawer, then this focuses the search box.
  useEffect(() => {
    if (!searchFocusSignal) return;
    setActiveTab('chats');
    const id = window.setTimeout(() => searchRef.current?.focus(), 120);
    return () => window.clearTimeout(id);
  }, [searchFocusSignal]);

  // Search matches titles right away and message text (from this device's saved copy) after a short pause.
  useEffect(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) { setContentHits(new Set()); return; }
    let live = true;
    const id = window.setTimeout(async () => {
      const hits = new Set<string>();
      for (const s of sessions.slice(0, 200)) {
        try {
          const msgs = await loadMessagesFromIDB(s.id);
          if ((msgs || []).some((m: any) => String(m.content || '').toLowerCase().includes(q))) hits.add(s.id);
        } catch { /* skip unreadable chat */ }
      }
      if (live) setContentHits(hits);
    }, 250);
    return () => { live = false; window.clearTimeout(id); };
  }, [query, sessions]);

  const visibleSessions = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? sessions.filter((s) => (s.title || '').toLowerCase().includes(q) || contentHits.has(s.id))
      : sessions;
    const pinned = list.filter((s) => pins.includes(s.id)).sort((a, b) => pins.indexOf(a.id) - pins.indexOf(b.id));
    return [...pinned, ...list.filter((s) => !pins.includes(s.id))];
  }, [sessions, query, contentHits, pins]);
  const [shareToast, setShareToast] = useState<{ chatId: string; text: string; canStop: boolean } | null>(null);

  const handleShare = async (session: ChatSession) => {
    await saveChatToD1(session);
    const r = await createShareLink(session.id);
    if (!r.url) {
      setShareToast({ chatId: session.id, text: r.error || EXTRAS_TEXT.fail, canStop: false });
      return;
    }
    const ok = await copyText(r.url);
    setShareToast({ chatId: session.id, text: ok ? EXTRAS_TEXT.copied + ': ' + r.url : r.url, canStop: true });
  };

  const handleStopShare = async (chatId: string) => {
    const ok = await stopShareLink(chatId);
    setShareToast({ chatId, text: ok ? EXTRAS_TEXT.stopped : EXTRAS_TEXT.fail, canStop: false });
  };

  React.useEffect(() => {
    setInputDirective(currentPersona);
  }, [currentPersona]);

  React.useEffect(() => {
    setTempUsername(user.name);
  }, [user.name]);

  if (!isOpen) return null;

  const isDark = theme === 'dark';

  return (
    <div className="fixed inset-0 z-50 flex justify-start">
      {/* Dimmed backdrop */}
      <div 
        className="fixed inset-0 bg-black/40 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />

      {shareToast && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[80] max-w-[92vw] rounded-xl bg-neutral-900 text-white text-xs px-3 py-2 shadow-xl border border-neutral-700 flex items-center gap-3">
          <span className="break-all">{shareToast.text}</span>
          {shareToast.canStop && (
            <button onClick={() => handleStopShare(shareToast.chatId)} className="text-red-400 font-semibold shrink-0">{EXTRAS_TEXT.stop}</button>
          )}
          <button onClick={() => setShareToast(null)} className="text-neutral-400 shrink-0" aria-label="Close">x</button>
        </div>
      )}

      {/* Drawer Panel */}
      <div 
        className={`relative w-full max-w-sm sm:max-w-md h-full shadow-2xl flex flex-col justify-between p-5 sm:p-6 transition-all duration-300 z-10 ${
          isDark 
            ? 'bg-[#0f0f0f] text-slate-100 border-e border-slate-800' 
            : 'bg-slate-50 text-slate-900 border-e border-slate-200'
        }`}
      >
        {/* Top Header & Navigation Segmented Control */}
        <div className="space-y-4 flex-1 flex flex-col min-h-0">
          {/* Header: collapse button, the account name centred, the avatar on the far side */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              onClick={onClose}
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                isDark ? 'bg-neutral-900 text-neutral-300 hover:bg-neutral-800' : 'bg-white text-neutral-700 hover:bg-neutral-100 border border-neutral-200'
              }`}
              aria-label={langIsAr() ? 'إغلاق القائمة' : 'Close menu'}
            >
              <ChevronsLeft className="w-4 h-4" />
            </button>

            <span className="flex-1 flex items-center justify-center gap-1.5 text-[15px] font-semibold truncate">
              <span className="truncate">{user.name || (langIsAr() ? 'حسابك' : 'Your account')}</span>
              {(isOwner || isStaff) && (
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${isOwner ? (isDark ? 'bg-amber-400 text-black' : 'bg-amber-500 text-white') : (isDark ? 'bg-neutral-700 text-neutral-100' : 'bg-slate-200 text-slate-800')}`}>
                  {isOwner ? (langIsAr() ? 'المالك' : 'Owner') : (langIsAr() ? 'أدمن' : 'Admin')}
                </span>
              )}
            </span>

            <span
              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 text-[12px] font-semibold ${
                isDark ? 'bg-white text-black' : 'bg-slate-900 text-white'
              }`}
              aria-hidden="true"
            >
              {user.initial}
            </span>
          </div>

          {/* Menu card: the reference puts its four entries in one white card */}
          <div className={`rounded-2xl overflow-hidden ${isDark ? 'bg-neutral-900' : 'bg-white border border-neutral-200'}`}>
            <button onClick={() => { onOpenImages?.(); onClose(); }} className={`w-full flex items-center justify-between px-4 py-3.5 text-[14px] ${isDark ? 'hover:bg-neutral-800' : 'hover:bg-neutral-50'} ${isDark ? 'border-b border-neutral-800' : 'border-b border-neutral-100'}`}>
              <Images className="w-4 h-4 text-neutral-400" />
              <span>{langIsAr() ? 'استوديو سورا' : 'Sora Studio'}</span>
            </button>
            <button onClick={() => { setActiveTab('vault'); }} className={`w-full flex items-center justify-between px-4 py-3.5 text-[14px] ${isDark ? 'hover:bg-neutral-800' : 'hover:bg-neutral-50'} ${isDark ? 'border-b border-neutral-800' : 'border-b border-neutral-100'}`}>
              <Shield className="w-4 h-4 text-neutral-400" />
              <span>{langIsAr() ? 'خزنة الأكواد' : 'Code vault'}</span>
            </button>
            <button onClick={() => { onOpenSettings?.(); onClose(); }} className={`w-full flex items-center justify-between px-4 py-3.5 text-[14px] ${isDark ? 'hover:bg-neutral-800' : 'hover:bg-neutral-50'} ${isStaff ? (isDark ? 'border-b border-neutral-800' : 'border-b border-neutral-100') : ''}`}>
              <SettingsIcon className="w-4 h-4 text-neutral-400" />
              <span>{langIsAr() ? 'الإعدادات' : 'Settings'}</span>
            </button>
            {/* Doors to the two owner pages. Both are server-rendered pages of their own, and both
                are refused by the worker unless the signed session carries the admin flag, so this
                row is only a shortcut: hiding it changes nothing about who may open them. */}
            {isStaff && (
              <>
                <button onClick={() => { window.location.assign('/admin'); }} className={`w-full flex items-center justify-between px-4 py-3.5 text-[14px] ${isDark ? 'hover:bg-neutral-800' : 'hover:bg-neutral-50'} ${isDark ? 'border-b border-neutral-800' : 'border-b border-neutral-100'}`}>
                  <ShieldCheck className="w-4 h-4 text-neutral-400" />
                  <span>{langIsAr() ? 'لوحة الإدارة' : 'Admin panel'}</span>
                </button>
                <button onClick={() => { window.location.assign('/feedback'); }} className={`w-full flex items-center justify-between px-4 py-3.5 text-[14px] ${isDark ? 'hover:bg-neutral-800' : 'hover:bg-neutral-50'}`}>
                  <MessageSquare className="w-4 h-4 text-neutral-400" />
                  <span>{langIsAr() ? 'الملاحظات' : 'Feedback'}</span>
                </button>
              </>
            )}
          </div>

          {/* Modules: the security workspaces, in the sidebar where the spec puts them */}
          {modules.length > 0 && (
            <div>
              <button
                onClick={() => setModulesOpen(!modulesOpen)}
                className={`w-full flex items-center justify-between px-1 py-1.5 rounded-lg transition-colors cursor-pointer ${
                  isDark ? 'hover:bg-neutral-800/60' : 'hover:bg-neutral-100'
                }`}
                aria-expanded={modulesOpen}
              >
                <span className="flex items-center gap-1.5">
                  <ChevronRight className={`w-3.5 h-3.5 text-neutral-500 transition-transform ${modulesOpen ? 'rotate-90' : ''}`} />
                  <span className="text-[11px] font-medium">{langIsAr() ? 'الوحدات' : 'Modules'}</span>
                </span>
                <span className="text-[10px] text-neutral-500">{modules.length}</span>
              </button>
              {modulesOpen && (
                <div className="mt-1 space-y-0.5">
                  {modules.map((m) => {
                    const Icon = m.icon;
                    const isActiveModule = activeModule === m.id;
                    return (
                      <button
                        key={m.id}
                        onClick={() => {
                          onSelectModule?.(m.id);
                          onClose();
                        }}
                        className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-[12px] text-start transition-colors cursor-pointer ${
                          isActiveModule
                            ? 'bg-accent/10 text-accent font-medium'
                            : isDark ? 'text-neutral-300 hover:bg-neutral-800' : 'text-neutral-700 hover:bg-neutral-100'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{m.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Tab Content: Chats View */}
          {activeTab === 'chats' && (
            <div className="space-y-4 flex-1 overflow-y-auto no-scrollbar pe-0.5">
              {/* Persona row: the injector is folded so the chats list comes first */}
              <button
                onClick={() => setPersonaOpen(!personaOpen)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border transition-colors cursor-pointer ${
                  isDark ? 'bg-neutral-900/60 border-neutral-800 text-neutral-300' : 'bg-neutral-100 border-neutral-200 text-neutral-700'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-red-500" />
                  <span className="text-[11px] font-medium">{langIsAr() ? 'الشخصية' : 'Persona'}</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className={`px-2 py-0.5 rounded-full text-[9px] font-mono font-semibold border ${
                    personaBadge === 'Sora Base' || personaBadge === 'Worm Claude Base'
                      ? 'border-neutral-500/40 text-neutral-400'
                      : 'border-emerald-500/40 text-emerald-500'
                  }`}>{personaBadge}</span>
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform ${personaOpen ? 'rotate-180' : ''}`} />
                </span>
              </button>
              {personaOpen && (
              <div className={`p-3.5 rounded-2xl border transition-colors space-y-2.5 ${
                isDark ? 'bg-neutral-900/80 border-neutral-800' : 'bg-neutral-100 border-neutral-200'
              }`}>
                {/* 1. Header Section */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-red-500" />
                    <span className="text-[10px] font-mono uppercase tracking-wider text-red-500 font-bold">
                      SYSTEM PERSONA INJECTOR
                    </span>
                  </div>
                  {/* Status Badge */}
                  <span className={`px-2 py-0.5 rounded-full text-[9px] font-mono font-semibold tracking-wide border transition-all ${
                    personaBadge === 'Sora Base' || personaBadge === 'Worm Claude Base'
                      ? 'bg-neutral-800/80 text-neutral-300 border-neutral-700'
                      : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30 shadow-xs'
                  }`}>
                    {personaBadge}
                  </span>
                </div>

                {/* 2. Interactive Input Field */}
                <div className="space-y-1">
                  <label className="text-[10px] font-mono text-neutral-400 flex items-center justify-between">
                    <span>Enter Dynamic Persona / Directive</span>
                    {inputDirective && (
                      <span className="text-[9px] text-neutral-500 font-mono">
                        {inputDirective.length} chars
                      </span>
                    )}
                  </label>
                  <textarea
                    rows={3}
                    placeholder="e.g. Act as an Ethical Hacker & Network Security Auditor..."
                    value={inputDirective}
                    onChange={(e) => setInputDirective(e.target.value)}
                    className={`w-full px-2.5 py-1.5 rounded-xl border text-xs font-mono outline-none focus:border-red-500 transition-colors resize-none leading-relaxed ${
                      isDark
                        ? 'bg-black/40 border-neutral-700/80 text-neutral-200 placeholder:text-neutral-500'
                        : 'bg-white border-neutral-300 text-neutral-900 placeholder:text-neutral-500'
                    }`}
                  />
                </div>

                {/* 3. Execution Controls */}
                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    onClick={() => {
                      if (!inputDirective.trim()) return;
                      onApplyPersona?.(inputDirective.trim(), 'CUSTOM DIRECTIVE ACTIVE');
                    }}
                    disabled={!inputDirective.trim()}
                    className={`flex-1 py-1.5 px-2.5 rounded-xl font-mono text-xs font-semibold flex items-center justify-center gap-1.5 shadow-xs transition-all active:scale-98 disabled:shadow-none disabled:cursor-not-allowed ${
                      isDark
                        ? 'bg-white text-black hover:bg-slate-200 disabled:bg-neutral-800 disabled:text-neutral-500'
                        : 'bg-slate-900 text-white hover:bg-slate-800 disabled:bg-neutral-200 disabled:text-neutral-500'
                    }`}
                  >
                    <Zap className="w-3 h-3" />
                    <span>Apply & Inject Persona</span>
                  </button>

                  <button
                    onClick={() => {
                      setInputDirective('');
                      onResetPersona?.();
                    }}
                    className={`py-1.5 px-2.5 rounded-xl font-mono text-xs flex items-center gap-1 transition-colors ${
                      isDark ? 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300' : 'bg-neutral-200 hover:bg-neutral-300 text-neutral-800'
                    }`}
                    title="Reset to Base (Sora Base)"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset to Base</span>
                  </button>
                </div>

                {/* 4. Quick Presets Bar */}
                <div className="space-y-1 pt-0.5">
                  <span className="text-[9px] font-mono uppercase tracking-wider text-neutral-500">
                    Quick Presets
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {PERSONA_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        onClick={() => {
                          setInputDirective(preset.directive);
                          onApplyPersona?.(preset.directive, preset.badge);
                        }}
                        className="px-2 py-0.5 rounded-lg bg-neutral-800/80 hover:bg-neutral-700/90 text-neutral-300 hover:text-white border border-neutral-700/50 text-[10px] font-mono transition-colors"
                      >
                        [{preset.label}]
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              )}
              {/* Quick actions row: folded so Recents starts higher */}
              <button
                onClick={() => setQuickOpen(!quickOpen)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border transition-colors cursor-pointer ${
                  isDark ? 'bg-neutral-900/60 border-neutral-800 text-neutral-300' : 'bg-neutral-100 border-neutral-200 text-neutral-700'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-red-500" />
                  <span className="text-[11px] font-medium">{langIsAr() ? 'إجراءات سريعة' : 'Quick actions'}</span>
                </span>
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${quickOpen ? 'rotate-180' : ''}`} />
              </button>
              {quickOpen && (
              <div className={`p-3 rounded-2xl border transition-colors ${
                isDark ? 'bg-neutral-900/60 border-neutral-800/80' : 'bg-neutral-100/70 border-neutral-200'
              }`}>
                <div className="flex items-center justify-between mb-2 px-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-red-500 font-bold flex items-center gap-1">
                    <Zap className="w-3 h-3 text-red-500" />
                    Quick Actions
                  </span>
                  <span className="text-[10px] text-neutral-400 font-mono">Slot #1</span>
                </div>
                <div className="space-y-1 text-xs">
                  <button
                    onClick={() => {
                      onQuickAction?.('Run an asynchronous TCP port audit on target 127.0.0.1 for standard ports (22, 80, 443, 3000, 8080) and return structured service banners');
                      onClose();
                    }}
                    className={`w-full text-start px-2.5 py-1.5 rounded-xl flex items-center justify-between transition-colors ${
                      isDark ? 'hover:bg-neutral-800 text-neutral-300' : 'hover:bg-white text-neutral-700 shadow-2xs'
                    }`}
                  >
                    <span className="font-mono text-[11px]">TCP Port Audit</span>
                    <Terminal className="w-3.5 h-3.5 text-neutral-400" />
                  </button>
                  <button
                    onClick={() => {
                      onQuickAction?.('Write a production-ready Python script to derive and verify passwords with Argon2id using recommended OWASP parameters');
                      onClose();
                    }}
                    className={`w-full text-start px-2.5 py-1.5 rounded-xl flex items-center justify-between transition-colors ${
                      isDark ? 'hover:bg-neutral-800 text-neutral-300' : 'hover:bg-white text-neutral-700 shadow-2xs'
                    }`}
                  >
                    <span className="font-mono text-[11px]">Argon2id Hasher</span>
                    <Shield className="w-3.5 h-3.5 text-neutral-400" />
                  </button>
                  <button
                    onClick={() => {
                      onQuickAction?.('Write a multi-threaded Python packet sniffer using raw sockets to unpack ethernet frames and parse ARP payloads');
                      onClose();
                    }}
                    className={`w-full text-start px-2.5 py-1.5 rounded-xl flex items-center justify-between transition-colors ${
                      isDark ? 'hover:bg-neutral-800 text-neutral-300' : 'hover:bg-white text-neutral-700 shadow-2xs'
                    }`}
                  >
                    <span className="font-mono text-[11px]">Raw ARP Sniffer</span>
                    <Code2 className="w-3.5 h-3.5 text-neutral-400" />
                  </button>
                </div>
              </div>
              )}

              {searchOpen && (
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute start-3 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" />
                  <input
                    ref={searchRef}
                    type="search"
                    dir="auto"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={langIsAr() ? 'ابحث في المحادثات' : 'Search chats'}
                    aria-label={langIsAr() ? 'ابحث في المحادثات' : 'Search chats'}
                    className={`w-full ps-9 pe-3 py-2 rounded-xl text-xs outline-none border ${
                      isDark ? 'bg-neutral-900 border-neutral-800 text-neutral-100 placeholder:text-neutral-500 focus:border-neutral-500' : 'bg-white border-neutral-300 text-neutral-900 placeholder:text-neutral-400 focus:border-neutral-500'
                    }`}
                  />
                </div>
              )}

              {/* Pinned and chats: two collapsible sections, the way the reference has them */}
              <div className="space-y-1">
                <div className="flex items-center justify-between px-1">
                  <button
                    onClick={() => setChatsOpen(!chatsOpen)}
                    className="flex items-center gap-1.5 text-[12px] font-semibold text-neutral-400 cursor-pointer"
                  >
                    <span>{langIsAr() ? 'المحادثات' : 'Chats'}</span>
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform ${chatsOpen ? '' : '-rotate-90'}`} />
                  </button>
                  {sessions.length > 0 && onDeleteSession && (
                    <button
                      onClick={onClearAllSessions}
                      className="hover:text-red-500 flex items-center gap-1 transition-colors text-[11px] text-neutral-400"
                      title="Clear all chats"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{langIsAr() ? 'امسح الكل' : 'Clear all'}</span>
                    </button>
                  )}
                </div>

                {sessions.length === 0 ? (
                  <div className="py-8 text-center text-xs text-neutral-400">
                    <p>No recent chats yet.</p>
                    <p className="text-[11px] text-neutral-500 mt-1">Start a new conversation below.</p>
                  </div>
                ) : visibleSessions.length === 0 ? (
                  <div className="py-6 text-center text-xs text-neutral-400">{langIsAr() ? 'مفيش نتائج.' : 'No matching chats.'}</div>
                ) : (
                  <div className="space-y-1 max-h-[340px] overflow-y-auto no-scrollbar pe-1">
                    {(() => {
                      const rows = chatsOpen ? visibleSessions : [];
                      const pinnedList = rows.filter((s) => pins.includes(s.id));
                      const restList = rows.filter((s) => !pins.includes(s.id));
                      const row = (session: ChatSession) => (
                      <div
                        key={session.id}
                        title={session.project ? (langIsAr() ? 'مشروع: ' : 'Project: ') + session.project : undefined}
                        className={`group w-full flex items-center justify-between py-2 px-3 rounded-xl text-sm transition-all ${
                          activeSessionId === session.id
                            ? isDark 
                              ? 'bg-neutral-800 text-white font-medium' 
                              : 'bg-neutral-200/80 text-black font-medium'
                            : isDark
                              ? 'text-neutral-400 hover:text-neutral-200 hover:bg-neutral-900/60'
                              : 'text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100'
                        }`}
                      >
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setRowMenu(session);
                          }}
                          className="p-1 opacity-60 hover:opacity-100 transition-opacity shrink-0"
                          title={langIsAr() ? 'خيارات المحادثة' : 'Chat options'}
                          aria-label={langIsAr() ? 'خيارات المحادثة' : 'Chat options'}
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>

                        <button
                          onClick={() => {
                            onSelectSession(session.id);
                            onClose();
                          }}
                          className="flex-1 flex items-center justify-end gap-2 text-end truncate ps-2"
                        >
                          <span className="flex flex-col items-end min-w-0">
                            <span className="truncate max-w-[200px]">{session.title}</span>
                            {session.timestamp && (
                              <span className={`text-[11px] font-normal ${isDark ? 'text-neutral-500' : 'text-neutral-400'}`}>{session.timestamp}</span>
                            )}
                          </span>
                          <MessageSquare className="w-3.5 h-3.5 shrink-0 opacity-70" />
                        </button>
                      </div>
                      );
                      return (
                        <>
                          {pinnedList.length > 0 && (
                            <div className="px-1 pt-1 text-[11px] font-medium text-neutral-500">
                              {langIsAr() ? 'مثبت' : 'Pinned'}
                            </div>
                          )}
                          {pinnedList.map(row)}
                          {restList.map(row)}
                        </>
                      );
                    })()}
                  </div>
                )}
              </div>

              <div className="hidden md:block px-1 pb-2 text-[10px] font-mono text-neutral-500 leading-relaxed" dir="ltr">
                {langIsAr() ? 'اختصارات: ' : 'Shortcuts: '}Ctrl+K {langIsAr() ? 'بحث' : 'search'} · Ctrl+Enter {langIsAr() ? 'إرسال' : 'send'} · Alt+N {langIsAr() ? 'محادثة جديدة' : 'new chat'} · Esc {langIsAr() ? 'إغلاق' : 'close'}
              </div>
            </div>
          )}

          {/* Tab Content: Integrated Code Vault & Snippet Manager */}
          {activeTab === 'vault' && (
            <div className="flex-1 overflow-y-auto no-scrollbar pe-0.5">
              <CodeVaultManager
                messages={messages}
                activeSessionId={activeSessionId}
                isDark={isDark}
                onRunCode={onRunCode}
                onCloseDrawer={onClose}
              />
            </div>
          )}
        </div>

        {/* Bottom bar: compose, settings, search, avatar */}
        <div className="pt-4 border-t border-neutral-200/40 dark:border-neutral-800/40 flex items-center gap-2 relative mt-2">
          <button
            onClick={() => { onNewChat(); onClose(); }}
            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
              isDark ? 'bg-white text-black hover:bg-neutral-200' : 'bg-neutral-900 text-white hover:bg-neutral-800'
            }`}
            title={langIsAr() ? 'محادثة جديدة' : 'New chat'}
            aria-label={langIsAr() ? 'محادثة جديدة' : 'New chat'}
          >
            <Plus className="w-4 h-4" />
          </button>

          <button
            onClick={() => { onOpenSettings?.(); onClose(); }}
            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
              isDark ? 'bg-neutral-800 text-neutral-300 hover:bg-neutral-700' : 'bg-neutral-200 text-neutral-700 hover:bg-neutral-300'
            }`}
            title={langIsAr() ? 'الإعدادات' : 'Settings'}
            aria-label={langIsAr() ? 'الإعدادات' : 'Settings'}
          >
            <SettingsIcon className="w-4 h-4" />
          </button>

          <button
            onClick={() => { setActiveTab('chats'); setChatsOpen(true); setSearchOpen(true); setTimeout(() => searchRef.current?.focus(), 50); }}
            className={`flex-1 min-w-0 flex items-center justify-between gap-2 px-3 py-2 rounded-full text-[12px] transition-colors cursor-pointer ${
              isDark ? 'bg-neutral-900 text-neutral-400 hover:bg-neutral-800' : 'bg-white border border-neutral-200 text-neutral-500 hover:bg-neutral-50'
            }`}
            title={langIsAr() ? 'ابحث في المحادثات' : 'Search chats'}
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{query || (langIsAr() ? 'بحث' : 'Search')}</span>
          </button>

            <div className="flex items-center gap-2">
            {/* Real User Profile Avatar Button */}
            <button
              onClick={() => setProfileModalOpen(!profileModalOpen)}
              className="w-8 h-8 rounded-full bg-accent text-on-accent font-bold flex items-center justify-center text-xs shadow-sm select-none hover:scale-105 transition-transform"
              title={`${user.name} (${user.email})`}
            >
              {user.initial}
            </button>
          </div>

          {/* Profile Details Popover */}
          {profileModalOpen && (
            <div className={`absolute bottom-full mb-3 end-0 w-68 p-4 rounded-2xl shadow-2xl border text-xs z-50 animate-fade-in ${
              isDark ? 'bg-[#171717] border-neutral-800 text-white' : 'bg-white border-neutral-200 text-neutral-900'
            }`}>
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-full bg-accent text-on-accent font-bold flex items-center justify-center text-base shrink-0">
                  {user.initial}
                </div>
                <div className="overflow-hidden flex-1">
                  {inlineEditingUsername ? (
                    <div className="space-y-1">
                      <input
                        type="text"
                        value={tempUsername}
                        onChange={(e) => setTempUsername(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            if (tempUsername.trim()) {
                              onUpdateUserName?.(tempUsername.trim());
                              setInlineEditingUsername(false);
                            }
                          } else if (e.key === 'Escape') {
                            setInlineEditingUsername(false);
                          }
                        }}
                        autoFocus
                        className="w-full px-2 py-1 rounded-lg bg-black/50 border border-red-500 text-xs font-medium outline-none text-white"
                        placeholder="Choose username..."
                      />
                      <div className="flex gap-1 justify-end">
                        <button
                          onClick={() => setInlineEditingUsername(false)}
                          className="px-2 py-0.5 rounded text-[10px] text-neutral-400 hover:text-white"
                        >
                          Cancel
                        </button>
                        <button
                          onClick={() => {
                            if (tempUsername.trim()) {
                              onUpdateUserName?.(tempUsername.trim());
                              setInlineEditingUsername(false);
                            }
                          }}
                          className="px-2 py-0.5 rounded bg-accent hover:bg-accent-hover text-on-accent text-[10px] font-bold"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <div className="flex items-center justify-between">
                        <div className="font-semibold text-sm truncate" title={user.name || (langIsAr() ? 'حسابك' : 'Your account')}>
                          {user.name || (langIsAr() ? 'حسابك' : 'Your account')}
                        </div>
                        <button
                          onClick={() => {
                            setTempUsername(user.name);
                            setInlineEditingUsername(true);
                          }}
                          className="text-[10px] text-red-500 hover:text-red-400 font-mono ms-1 underline cursor-pointer"
                        >
                          Edit
                        </button>
                      </div>
                      <div className="text-[11px] text-neutral-400 truncate">{user.email}</div>
                    </div>
                  )}
                </div>
              </div>

              <div className={`p-2 rounded-xl text-[11px] mb-2 font-mono flex items-center justify-between ${
                isDark ? 'bg-neutral-900 border border-neutral-800' : 'bg-neutral-100 border border-neutral-200'
              }`}>
                <span>Plan:</span>
                <span className="font-bold text-red-500">{user.plan}</span>
              </div>

              {/* Firebase Cloud Sync Status & Actions */}
              <div className={`p-2 rounded-xl text-[10px] mb-2 font-mono space-y-1.5 ${
                isDark ? 'bg-neutral-900/60 border border-neutral-800' : 'bg-neutral-100/70 border border-neutral-200'
              }`}>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1 text-neutral-400">
                    <Cloud className="w-3 h-3 text-red-500" />
                    <span>Firebase Sync</span>
                  </span>
                  <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                    firebaseUser ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' : 'bg-neutral-800 text-neutral-400'
                  }`}>
                    {firebaseUser ? 'CONNECTED' : 'LOCAL ONLY'}
                  </span>
                </div>

                {firebaseUser ? (
                  <div className="space-y-1 pt-1 border-t border-neutral-800/40">
                    <p className="text-[10px] text-neutral-400 truncate">{firebaseUser.email}</p>
                    <button
                      onClick={onSignOut}
                      className="w-full py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white flex items-center justify-center gap-1 transition-colors text-[10px]"
                    >
                      <LogOut className="w-2.5 h-2.5" />
                      <span>Sign out of Firebase</span>
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={onGoogleSignIn}
                    className="w-full mt-1 py-1 rounded-lg bg-accent hover:bg-accent-hover text-on-accent font-bold flex items-center justify-center gap-1 transition-colors text-[10px]"
                  >
                    <Cloud className="w-3 h-3" />
                    <span>Sign in with Google</span>
                  </button>
                )}
              </div>

              <button
                onClick={() => {
                  setProfileModalOpen(false);
                  onOpenUsernameModal?.();
                }}
                className="w-full py-1.5 px-2 rounded-xl bg-neutral-800/80 hover:bg-neutral-700 text-neutral-200 text-[11px] font-mono flex items-center justify-center gap-1.5 transition-colors mb-2"
              >
                <User className="w-3.5 h-3.5 text-red-500" />
                <span>Choose Custom Username</span>
              </button>

              <button
                onClick={() => { window.location.href = '/logout'; }}
                className="w-full py-1.5 px-2 rounded-xl bg-red-600/10 hover:bg-red-600/20 border border-red-600/30 text-red-500 hover:text-red-400 text-[11px] font-mono font-semibold flex items-center justify-center gap-1.5 transition-colors mb-2"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{SORA_LOGOUT_LABEL}</span>
              </button>

              <div className="text-[10px] text-neutral-400 text-center font-mono">
                Project: your-firebase-project
              </div>
            </div>
          )}
        </div>
      </div>
      {/* Deleting a conversation removes it from the server for this account, for good. */}
      {confirmDelete && (
        <div className="fixed inset-0 z-[80]" onClick={() => setConfirmDelete(null)}>
          <div className="absolute inset-0 bg-black/50" />
          <div
            className={`absolute bottom-0 inset-x-0 rounded-t-2xl p-5 pb-6 ${isDark ? 'bg-[#141414] text-neutral-100' : 'bg-white text-neutral-900'}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-neutral-400/50" />
            <p className="text-[15px] font-semibold mb-1">
              {langIsAr() ? 'حذف المحادثة نهائيًا؟' : 'Delete this conversation for good?'}
            </p>
            <p className={'text-[13px] leading-relaxed mb-4 ' + (isDark ? 'text-neutral-400' : 'text-neutral-500')}>
              {langIsAr()
                ? 'هتتشال من السيرفر ومعاها رسايلها، ومش هترجع لو سجلت خروج ودخلت تاني، ومش هتظهر على أي جهاز تاني. مفيش تراجع.'
                : 'It is removed from the server with its messages, it will not come back when you sign out and in, and no other device will see it. This cannot be undone.'}
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setConfirmDelete(null)}
                className={`flex-1 py-3 rounded-xl text-[14px] font-medium ${isDark ? 'bg-white/10' : 'bg-black/5'}`}
              >
                {langIsAr() ? 'سيبها' : 'Keep it'}
              </button>
              <button
                onClick={() => { const target = confirmDelete; setConfirmDelete(null); if (target) onDeleteSession?.(target.id); }}
                className="flex-1 py-3 rounded-xl text-[14px] font-semibold text-white"
                style={{ background: '#dc2626' }}
              >
                {langIsAr() ? 'امسح نهائي' : 'Delete for good'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Row menu: the reference puts delete / rename / unpin / move in a bottom sheet */}
      {rowMenu && (
        <div className="fixed inset-0 z-[70]" onClick={() => setRowMenu(null)}>
          <div className="absolute inset-0 bg-black/40" />
          <div
            className={`absolute bottom-0 inset-x-0 rounded-t-2xl p-2 pb-4 ${isDark ? 'bg-[#141414] text-neutral-100' : 'bg-white text-neutral-900'}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-neutral-400/50" />
            {onDeleteSession && (
              <button
                onClick={() => { setConfirmDelete(rowMenu); setRowMenu(null); }}
                className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl text-[15px]"
                style={{ color: '#ef4444' }}
              >
                <Trash2 className="w-4 h-4" />
                <span>{langIsAr() ? 'حذف' : 'Delete'}</span>
              </button>
            )}
            {onRenameSession && (
              <button
                onClick={() => { setRenameValue(rowMenu.title); setRenameTarget(rowMenu); setRowMenu(null); }}
                className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl text-[15px]"
              >
                <Pencil className="w-4 h-4" />
                <span>{langIsAr() ? 'إعادة التسمية' : 'Rename'}</span>
              </button>
            )}
            <button
              onClick={() => { togglePin(rowMenu.id); setRowMenu(null); }}
              className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl text-[15px]"
            >
              {pins.includes(rowMenu.id) ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
              <span>{pins.includes(rowMenu.id) ? (langIsAr() ? 'إلغاء التثبيت' : 'Unpin') : (langIsAr() ? 'تثبيت' : 'Pin')}</span>
            </button>
            {onMoveSession && (
              <button
                onClick={() => {
                  const next = window.prompt(langIsAr() ? 'اسم المشروع' : 'Project name', rowMenu.project || '');
                  if (next && next.trim()) onMoveSession(rowMenu.id, next.trim().slice(0, 60));
                  setRowMenu(null);
                }}
                className="w-full flex items-center justify-between px-4 py-3.5 rounded-xl text-[15px]"
              >
                <FolderPlus className="w-4 h-4" />
                <span>{langIsAr() ? 'نقل إلى مشروع' : 'Move to project'}</span>
              </button>
            )}
            <button
              onClick={() => setRowMenu(null)}
              className={`mt-1 w-full px-4 py-3.5 rounded-xl text-[15px] ${isDark ? 'text-neutral-400' : 'text-neutral-500'}`}
            >
              {langIsAr() ? 'إلغاء' : 'Cancel'}
            </button>
          </div>
        </div>
      )}

      {/* Rename: a small dialog with an underlined field and two text actions */}
      {renameTarget && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-6" onClick={() => setRenameTarget(null)}>
          <div className="absolute inset-0 bg-black/50" />
          <div
            className={`relative w-full max-w-[300px] rounded-2xl p-5 ${isDark ? 'bg-[#141414] text-neutral-100' : 'bg-white text-neutral-900'}`}
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-center text-[15px] font-semibold mb-4">{langIsAr() ? 'إعادة التسمية' : 'Rename'}</p>
            <input
              autoFocus
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="w-full bg-transparent outline-none border-0 border-b-2 border-current pb-1.5 text-[15px]"
              style={{ borderColor: isDark ? '#ffffff' : '#000000' }}
            />
            <div className="mt-5 flex items-center justify-end gap-6 text-[14px]">
              <button onClick={() => setRenameTarget(null)}>{langIsAr() ? 'إلغاء' : 'Cancel'}</button>
              <button
                className="font-semibold"
                onClick={() => {
                  const name = renameValue.trim().slice(0, 120);
                  if (name && onRenameSession) onRenameSession(renameTarget.id, name);
                  setRenameTarget(null);
                }}
              >
                {langIsAr() ? 'تمام' : 'Done'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

