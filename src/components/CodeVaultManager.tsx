import React, { useState, useEffect, useMemo } from 'react';
import { 
  Shield, 
  Lock, 
  Unlock, 
  Pin, 
  Copy, 
  Check, 
  Play, 
  Trash2, 
  Plus, 
  Search, 
  ChevronDown, 
  ChevronUp, 
  Key, 
  Terminal, 
  Code2, 
  Sparkles,
  AlertCircle
} from 'lucide-react';
import { VaultSnippet } from '../types/codeVault';
import { encryptSnippet, decryptSnippet } from '../utils/cryptoVault';
import { extractCodeBlocksFromMessages } from '../utils/codeExtractor';
import { ChatMessage } from './ConversationView';
import { 
  loadVaultSnippetsFromIDB, 
  saveVaultSnippetToIDB, 
  deleteVaultSnippetFromIDB 
} from '../utils/indexedDb';

interface CodeVaultManagerProps {
  messages: ChatMessage[];
  activeSessionId: string | null;
  isDark: boolean;
  onRunCode?: (code: string, language: string) => void;
  onCloseDrawer?: () => void;
}

export const CodeVaultManager: React.FC<CodeVaultManagerProps> = ({
  messages,
  activeSessionId,
  isDark,
  onRunCode,
  onCloseDrawer
}) => {
  const [persistedVault, setPersistedVault] = useState<VaultSnippet[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'session' | 'pinned' | 'encrypted'>('all');
  
  // Encrypt modal / prompt state
  const [encryptTargetId, setEncryptTargetId] = useState<string | null>(null);
  const [encryptPassphrase, setEncryptPassphrase] = useState('');
  const [encryptError, setEncryptError] = useState<string | null>(null);

  // Decrypt prompt state per card
  const [decryptInputs, setDecryptInputs] = useState<Record<string, string>>({});
  const [decryptErrors, setDecryptErrors] = useState<Record<string, string>>({});
  const [decryptedCache, setDecryptedCache] = useState<Record<string, string>>({});

  // Copied feedback
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Manual new snippet creation state
  const [creatingNew, setCreatingNew] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newLang, setNewLang] = useState('python');
  const [newCode, setNewCode] = useState('');
  const [newPassphrase, setNewPassphrase] = useState('');

  // 1. Load persisted vault snippets from IndexedDB on mount
  useEffect(() => {
    loadVaultSnippetsFromIDB().then((stored) => {
      if (stored && stored.length > 0) {
        setPersistedVault(stored);
      }
    }).catch(() => {});
  }, []);

  // 2. Automatically capture code blocks from the current session
  const sessionSnippets = useMemo(() => {
    return extractCodeBlocksFromMessages(messages, activeSessionId || undefined);
  }, [messages, activeSessionId]);

  // 3. Merge session snippets with persisted vault (persisted snippets override session items by id)
  const allSnippets = useMemo(() => {
    const map = new Map<string, VaultSnippet>();
    
    // Add captured session snippets
    for (const s of sessionSnippets) {
      map.set(s.id, s);
    }
    
    // Add persisted vault snippets
    for (const s of persistedVault) {
      map.set(s.id, s);
    }

    return Array.from(map.values());
  }, [sessionSnippets, persistedVault]);

  // Filtered snippets based on search and active tab
  const filteredSnippets = useMemo(() => {
    return allSnippets.filter((item) => {
      if (filterMode === 'pinned' && !item.isPinned) return false;
      if (filterMode === 'encrypted' && !item.isEncrypted) return false;
      if (filterMode === 'session' && item.sessionId !== activeSessionId) return false;

      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        item.title.toLowerCase().includes(q) ||
        item.language.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q)
      );
    });
  }, [allSnippets, filterMode, searchQuery, activeSessionId]);

  // Toggle Pin snippet into persistent Vault
  const handleTogglePin = async (snippet: VaultSnippet) => {
    const updated: VaultSnippet = {
      ...snippet,
      isPinned: !snippet.isPinned
    };
    
    // Update local state
    setPersistedVault(prev => {
      const exists = prev.some(p => p.id === updated.id);
      if (exists) {
        return prev.map(p => p.id === updated.id ? updated : p);
      }
      return [updated, ...prev];
    });

    // Save to IndexedDB
    await saveVaultSnippetToIDB(updated);
  };

  // Encrypt snippet using AES-GCM
  const handleExecuteEncrypt = async (snippetId: string) => {
    if (!encryptPassphrase || encryptPassphrase.length < 4) {
      setEncryptError('Passphrase must be at least 4 characters');
      return;
    }

    const snippet = allSnippets.find(s => s.id === snippetId);
    if (!snippet) return;

    try {
      setEncryptError(null);
      const plain = decryptedCache[snippetId] || snippet.code;
      const payload = await encryptSnippet(plain, encryptPassphrase);

      const updated: VaultSnippet = {
        ...snippet,
        isEncrypted: true,
        encryptedPayload: payload,
        code: '[AES-GCM ENCRYPTED]'
      };

      // Clear decrypted cache and form
      setDecryptedCache(prev => {
        const next = { ...prev };
        delete next[snippetId];
        return next;
      });

      setPersistedVault(prev => {
        const exists = prev.some(p => p.id === updated.id);
        if (exists) {
          return prev.map(p => p.id === updated.id ? updated : p);
        }
        return [updated, ...prev];
      });

      await saveVaultSnippetToIDB(updated);
      setEncryptTargetId(null);
      setEncryptPassphrase('');
    } catch (err: any) {
      setEncryptError(err.message || 'Encryption failed');
    }
  };

  // Decrypt snippet on-the-fly using AES-GCM
  const handleExecuteDecrypt = async (snippet: VaultSnippet) => {
    const pass = decryptInputs[snippet.id] || '';
    if (!pass) {
      setDecryptErrors(prev => ({ ...prev, [snippet.id]: 'Enter passphrase' }));
      return;
    }
    if (!snippet.encryptedPayload) {
      setDecryptErrors(prev => ({ ...prev, [snippet.id]: 'No payload found' }));
      return;
    }

    try {
      const plaintext = await decryptSnippet(snippet.encryptedPayload, pass);
      setDecryptedCache(prev => ({ ...prev, [snippet.id]: plaintext }));
      setDecryptErrors(prev => {
        const next = { ...prev };
        delete next[snippet.id];
        return next;
      });
      setDecryptInputs(prev => {
        const next = { ...prev };
        delete next[snippet.id];
        return next;
      });
    } catch {
      setDecryptErrors(prev => ({ ...prev, [snippet.id]: 'Authentication check failed: Wrong passphrase' }));
    }
  };

  // Lock a previously decrypted snippet again
  const handleLockSnippet = (snippetId: string) => {
    setDecryptedCache(prev => {
      const next = { ...prev };
      delete next[snippetId];
      return next;
    });
  };

  // Copy code to clipboard
  const handleCopyCode = (snippet: VaultSnippet) => {
    const textToCopy = decryptedCache[snippet.id] || snippet.code;
    if (snippet.isEncrypted && !decryptedCache[snippet.id]) return;

    navigator.clipboard.writeText(textToCopy);
    setCopiedId(snippet.id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  // Delete snippet from vault
  const handleDeleteSnippet = async (id: string) => {
    setPersistedVault(prev => prev.filter(p => p.id !== id));
    await deleteVaultSnippetFromIDB(id);
  };

  // Create manual snippet
  const handleSaveNewSnippet = async () => {
    if (!newTitle.trim() || !newCode.trim()) return;

    let payload = undefined;
    let isEnc = false;
    let codeBody = newCode.trim();

    if (newPassphrase.trim()) {
      try {
        payload = await encryptSnippet(codeBody, newPassphrase.trim());
        isEnc = true;
        codeBody = '[AES-GCM ENCRYPTED]';
      } catch (err: any) {
        alert('Encryption failed: ' + err.message);
        return;
      }
    }

    const created: VaultSnippet = {
      id: `vault-custom-${Date.now()}`,
      title: newTitle.trim(),
      language: newLang,
      code: codeBody,
      isEncrypted: isEnc,
      encryptedPayload: payload,
      isPinned: true,
      timestamp: 'Just now',
      sessionId: activeSessionId || undefined,
      lineCount: newCode.trim().split('\n').length,
      sourceRole: 'custom'
    };

    setPersistedVault(prev => [created, ...prev]);
    await saveVaultSnippetToIDB(created);

    // Reset form
    setNewTitle('');
    setNewCode('');
    setNewPassphrase('');
    setCreatingNew(false);
    setExpandedId(created.id);
  };

  const getLanguageBadgeColor = (lang: string) => {
    const l = lang.toLowerCase();
    if (l === 'python' || l === 'py') return 'text-amber-400 bg-amber-500/10 border-amber-500/20';
    if (l === 'typescript' || l === 'ts') return 'text-sky-400 bg-sky-500/10 border-sky-500/20';
    if (l === 'javascript' || l === 'js') return 'text-yellow-400 bg-yellow-500/10 border-yellow-500/20';
    if (l === 'bash' || l === 'sh' || l === 'shell') return 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20';
    if (l === 'sql') return 'text-purple-400 bg-purple-500/10 border-purple-500/20';
    return 'text-red-400 bg-red-500/10 border-red-500/20';
  };

  return (
    <div className="flex flex-col h-full space-y-3 font-sans">
      {/* Top Header & New Snippet Trigger */}
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-1.5">
          <Shield className="w-4 h-4 text-red-500" />
          <span className="text-xs font-bold uppercase tracking-wider text-red-500 font-mono">
            Code Vault & Snippets
          </span>
        </div>
        <button
          onClick={() => setCreatingNew(!creatingNew)}
          className={`p-1.5 rounded-xl text-xs flex items-center gap-1 transition-colors ${
            creatingNew 
              ? 'bg-red-500/20 text-red-400' 
              : 'hover:bg-neutral-800 text-neutral-400 hover:text-white'
          }`}
          title="Add Manual Snippet"
        >
          <Plus className="w-3.5 h-3.5" />
          <span className="font-mono text-[10px]">Add</span>
        </button>
      </div>

      {/* Manual New Snippet Modal / Drawer Dropdown */}
      {creatingNew && (
        <div className={`p-3 rounded-2xl border space-y-2 text-xs animate-fade-in ${
          isDark ? 'bg-neutral-900 border-red-500/30 text-neutral-200' : 'bg-neutral-100 border-red-400/30 text-neutral-800'
        }`}>
          <div className="flex items-center justify-between">
            <span className="font-mono font-bold text-red-500 text-[11px]">Save Custom Snippet</span>
            <span className="text-[10px] text-neutral-400 font-mono">AES-GCM Ready</span>
          </div>

          <input
            type="text"
            placeholder="Snippet title (e.g. ARP Raw Sniffer)"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            className="w-full px-2.5 py-1.5 rounded-lg bg-black/40 border border-neutral-700 text-neutral-100 placeholder:text-neutral-500 text-xs font-mono outline-none focus:border-red-500"
          />

          <div className="flex gap-2">
            <select
              value={newLang}
              onChange={(e) => setNewLang(e.target.value)}
              className="px-2 py-1.5 rounded-lg bg-black/40 border border-neutral-700 text-neutral-100 text-xs font-mono outline-none"
            >
              <option value="python">Python</option>
              <option value="typescript">TypeScript</option>
              <option value="bash">Bash / Shell</option>
              <option value="javascript">JavaScript</option>
              <option value="sql">SQL</option>
            </select>

            <input
              type="password"
              placeholder="AES Passphrase (Optional)"
              value={newPassphrase}
              onChange={(e) => setNewPassphrase(e.target.value)}
              className="flex-1 px-2.5 py-1.5 rounded-lg bg-black/40 border border-neutral-700 text-neutral-100 placeholder:text-neutral-500 text-xs font-mono outline-none focus:border-red-500"
            />
          </div>

          <textarea
            placeholder="Paste code snippet here..."
            value={newCode}
            onChange={(e) => setNewCode(e.target.value)}
            rows={4}
            className="w-full px-2.5 py-1.5 rounded-lg bg-black/40 border border-neutral-700 text-neutral-100 placeholder:text-neutral-500 text-xs font-mono outline-none focus:border-red-500 leading-relaxed resize-none"
          />

          <div className="flex justify-end gap-2 pt-1">
            <button
              onClick={() => setCreatingNew(false)}
              className="px-3 py-1 rounded-lg text-neutral-400 hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleSaveNewSnippet}
              disabled={!newTitle.trim() || !newCode.trim()}
              className="px-3 py-1 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-40 text-on-accent font-mono text-xs font-medium transition-colors"
            >
              Save to Vault
            </button>
          </div>
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="space-y-1.5">
        <div className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border text-xs ${
          isDark ? 'bg-neutral-900/80 border-neutral-800' : 'bg-neutral-100 border-neutral-200'
        }`}>
          <Search className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
          <input
            type="text"
            placeholder="Filter snippets..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-transparent border-none outline-none text-xs placeholder:text-neutral-500 font-mono"
          />
        </div>

        {/* Filter Tabs */}
        <div className="flex items-center gap-1 text-[11px] font-mono px-0.5 overflow-x-auto no-scrollbar">
          <button
            onClick={() => setFilterMode('all')}
            className={`px-2 py-0.5 rounded-lg transition-colors whitespace-nowrap ${
              filterMode === 'all'
                ? 'bg-red-500/20 text-red-400 font-medium'
                : 'text-neutral-400 hover:text-neutral-200'
            }`}
          >
            All ({allSnippets.length})
          </button>
          <button
            onClick={() => setFilterMode('session')}
            className={`px-2 py-0.5 rounded-lg transition-colors whitespace-nowrap ${
              filterMode === 'session'
                ? 'bg-red-500/20 text-red-400 font-medium'
                : 'text-neutral-400 hover:text-neutral-200'
            }`}
          >
            Session ({sessionSnippets.length})
          </button>
          <button
            onClick={() => setFilterMode('pinned')}
            className={`px-2 py-0.5 rounded-lg transition-colors whitespace-nowrap flex items-center gap-1 ${
              filterMode === 'pinned'
                ? 'bg-red-500/20 text-red-400 font-medium'
                : 'text-neutral-400 hover:text-neutral-200'
            }`}
          >
            <Pin className="w-2.5 h-2.5" />
            <span>Vault ({allSnippets.filter(s => s.isPinned).length})</span>
          </button>
          <button
            onClick={() => setFilterMode('encrypted')}
            className={`px-2 py-0.5 rounded-lg transition-colors whitespace-nowrap flex items-center gap-1 ${
              filterMode === 'encrypted'
                ? 'bg-red-500/20 text-red-400 font-medium'
                : 'text-neutral-400 hover:text-neutral-200'
            }`}
          >
            <Lock className="w-2.5 h-2.5" />
            <span>Encrypted ({allSnippets.filter(s => s.isEncrypted).length})</span>
          </button>
        </div>
      </div>

      {/* Snippet Expandable Cards List */}
      <div className="space-y-2 overflow-y-auto no-scrollbar pe-0.5 flex-1 max-h-[380px]">
        {filteredSnippets.length === 0 ? (
          <div className="py-8 text-center text-xs text-neutral-400 space-y-1">
            <Code2 className="w-6 h-6 mx-auto opacity-30 text-neutral-500" />
            <p className="font-mono text-[11px]">No matching code snippets.</p>
            <p className="text-[10px] text-neutral-500">
              Code blocks generated in chats will automatically appear here.
            </p>
          </div>
        ) : (
          filteredSnippets.map((snippet) => {
            const isExpanded = expandedId === snippet.id;
            const isDecrypted = Boolean(decryptedCache[snippet.id]);
            const displayCode = decryptedCache[snippet.id] || snippet.code;
            const isLocked = snippet.isEncrypted && !isDecrypted;

            return (
              <div
                key={snippet.id}
                className={`rounded-2xl border transition-all text-xs overflow-hidden ${
                  isExpanded
                    ? isDark ? 'bg-neutral-900/90 border-neutral-700 shadow-xl' : 'bg-white border-neutral-300 shadow-md'
                    : isDark ? 'bg-neutral-900/40 border-neutral-800 hover:border-neutral-700' : 'bg-neutral-100/60 border-neutral-200 hover:border-neutral-300'
                }`}
              >
                {/* Card Header (Click to expand/collapse) */}
                <div
                  onClick={() => setExpandedId(isExpanded ? null : snippet.id)}
                  className="p-2.5 flex items-center justify-between cursor-pointer select-none"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleTogglePin(snippet);
                      }}
                      className={`p-1 rounded-lg transition-colors ${
                        snippet.isPinned 
                          ? 'text-red-500 bg-red-500/10' 
                          : 'text-neutral-500 hover:text-neutral-300'
                      }`}
                      title={snippet.isPinned ? 'Pinned in Vault' : 'Pin to Vault'}
                    >
                      <Pin className="w-3 h-3" />
                    </button>

                    <div className="truncate">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-medium text-[11px] truncate max-w-[140px]">
                          {snippet.title}
                        </span>
                        {snippet.isEncrypted && (
                          <span title={isLocked ? 'AES-GCM Locked' : 'AES-GCM Decrypted'} className="shrink-0">
                            {isLocked ? (
                              <Lock className="w-3 h-3 text-red-500" />
                            ) : (
                              <Unlock className="w-3 h-3 text-emerald-400" />
                            )}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 mt-0.5 text-[10px] text-neutral-400 font-mono">
                        <span className={`px-1.5 py-0.2 rounded border uppercase font-bold text-[9px] ${getLanguageBadgeColor(snippet.language)}`}>
                          {snippet.language}
                        </span>
                        <span>·</span>
                        <span>{snippet.lineCount} lines</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-neutral-400" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-neutral-400" />
                    )}
                  </div>
                </div>

                {/* Card Body (Expanded) */}
                {isExpanded && (
                  <div className="p-3 pt-0 border-t border-neutral-800/60 space-y-2 font-mono">
                    {/* Encrypted Locked State */}
                    {isLocked ? (
                      <div className={`p-3 rounded-xl border space-y-2 mt-2 ${
                        isDark ? 'bg-black/60 border-red-500/20' : 'bg-neutral-200/50 border-red-400/20'
                      }`}>
                        <div className="flex items-center justify-between text-[11px] text-red-400">
                          <span className="flex items-center gap-1 font-bold">
                            <Lock className="w-3.5 h-3.5 text-red-500" />
                            AES-256-GCM Encrypted
                          </span>
                          <span className="text-[9px] text-neutral-400">PBKDF2 SHA-256</span>
                        </div>

                        <p className="text-[10px] text-neutral-400 leading-normal">
                          This code block is secured locally in your browser with AES-GCM. Enter your decryption passphrase to unlock the plain script:
                        </p>

                        <div className="flex gap-1.5">
                          <input
                            type="password"
                            placeholder="Decryption passphrase"
                            value={decryptInputs[snippet.id] || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setDecryptInputs(prev => ({ ...prev, [snippet.id]: val }));
                            }}
                            onKeyDown={(e) => e.key === 'Enter' && handleExecuteDecrypt(snippet)}
                            className="flex-1 px-2.5 py-1 rounded-lg bg-black/80 border border-neutral-700 text-neutral-100 placeholder:text-neutral-500 text-xs outline-none focus:border-red-500"
                          />
                          <button
                            onClick={() => handleExecuteDecrypt(snippet)}
                            className="px-3 py-1 rounded-lg bg-accent hover:bg-accent-hover text-on-accent text-xs font-bold transition-colors"
                          >
                            Decrypt
                          </button>
                        </div>

                        {decryptErrors[snippet.id] && (
                          <div className="flex items-center gap-1 text-[10px] text-rose-400">
                            <AlertCircle className="w-3 h-3" />
                            <span>{decryptErrors[snippet.id]}</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      /* Decrypted or Plain Code State */
                      <div className="space-y-2 mt-2">
                        {/* Inline Code Preview */}
                        <div className="relative rounded-xl overflow-hidden border border-neutral-800 bg-black/80">
                          <pre className="p-2.5 text-[11px] leading-relaxed overflow-x-auto max-h-48 text-neutral-200 font-mono no-scrollbar">
                            <code>{displayCode}</code>
                          </pre>
                        </div>

                        {/* Action buttons */}
                        <div className="flex items-center justify-between pt-1 text-[11px]">
                          <div className="flex items-center gap-1">
                            {onRunCode && (
                              <button
                                onClick={() => {
                                  onRunCode(displayCode, snippet.language);
                                  onCloseDrawer?.();
                                }}
                                className="px-2 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-white flex items-center gap-1 transition-colors"
                                title="Run in Terminal"
                              >
                                <Play className="w-3 h-3 text-red-500 fill-red-500" />
                                <span>Run</span>
                              </button>
                            )}

                            <button
                              onClick={() => handleCopyCode(snippet)}
                              className="px-2 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-white flex items-center gap-1 transition-colors"
                              title="Copy code"
                            >
                              {copiedId === snippet.id ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-400" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </div>

                          <div className="flex items-center gap-1">
                            {snippet.isEncrypted && isDecrypted ? (
                              <button
                                onClick={() => handleLockSnippet(snippet.id)}
                                className="px-2 py-1 rounded-lg bg-red-500/10 hover:bg-red-500/20 text-red-400 flex items-center gap-1 transition-colors"
                                title="Lock payload with AES-GCM"
                              >
                                <Lock className="w-3 h-3" />
                                <span>Lock</span>
                              </button>
                            ) : (
                              <button
                                onClick={() => {
                                  setEncryptTargetId(snippet.id);
                                  setEncryptPassphrase('');
                                  setEncryptError(null);
                                }}
                                className="px-2 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white flex items-center gap-1 transition-colors"
                                title="Encrypt with AES-GCM"
                              >
                                <Shield className="w-3 h-3 text-red-400" />
                                <span>Encrypt</span>
                              </button>
                            )}

                            <button
                              onClick={() => handleDeleteSnippet(snippet.id)}
                              className="p-1 rounded-lg hover:bg-red-500/10 hover:text-red-400 text-neutral-500 transition-colors"
                              title="Delete Snippet"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {/* Encrypt Inline Form */}
                        {encryptTargetId === snippet.id && (
                          <div className={`p-2.5 rounded-xl border space-y-1.5 mt-2 animate-fade-in ${
                            isDark ? 'bg-black border-red-500/40 text-neutral-200' : 'bg-neutral-200 border-red-400 text-neutral-800'
                          }`}>
                            <div className="flex items-center justify-between text-[10px] font-bold text-red-400">
                              <span>SET AES-GCM PASSPHRASE</span>
                              <Key className="w-3 h-3 text-red-500" />
                            </div>
                            <div className="flex gap-1.5">
                              <input
                                type="password"
                                placeholder="Min 4 characters..."
                                value={encryptPassphrase}
                                onChange={(e) => setEncryptPassphrase(e.target.value)}
                                className="flex-1 px-2 py-1 rounded-lg bg-neutral-900 border border-neutral-700 text-neutral-100 text-xs outline-none focus:border-red-500"
                              />
                              <button
                                onClick={() => handleExecuteEncrypt(snippet.id)}
                                className="px-2.5 py-1 rounded-lg bg-accent hover:bg-accent-hover text-on-accent text-xs font-bold transition-colors"
                              >
                                Lock
                              </button>
                              <button
                                onClick={() => setEncryptTargetId(null)}
                                className="px-2 py-1 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-400 text-xs transition-colors"
                              >
                                ✕
                              </button>
                            </div>
                            {encryptError && (
                              <p className="text-[10px] text-rose-400">{encryptError}</p>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
