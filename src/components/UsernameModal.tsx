import React, { useState } from 'react';
import { User, Check, X, Shield, Sparkles } from 'lucide-react';

interface UsernameModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUsername: string;
  onSaveUsername: (name: string) => void;
  isDark: boolean;
}

export const UsernameModal: React.FC<UsernameModalProps> = ({
  isOpen,
  onClose,
  currentUsername,
  onSaveUsername,
  isDark
}) => {
  const [nameInput, setNameInput] = useState(currentUsername);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const suggestions = [
    'Cipher',
    'Root',
    'NetSec Engineer',
    'ZeroCool',
    'Operator'
  ];

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed) {
      setError('Username cannot be empty');
      return;
    }
    if (trimmed.length > 30) {
      setError('Username must be 30 characters or less');
      return;
    }
    setError(null);
    onSaveUsername(trimmed);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div 
        className="fixed inset-0 bg-black/60 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />

      {/* Modal Dialog */}
      <div className={`relative w-full max-w-sm rounded-3xl p-6 shadow-2xl border transition-all z-10 animate-fade-in ${
        isDark ? 'bg-[#131313] border-neutral-800 text-neutral-100' : 'bg-white border-neutral-200 text-neutral-900'
      }`}>
        {/* Header */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-red-600/10 flex items-center justify-center text-red-500">
              <User className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold tracking-tight">Choose Username</h2>
              <p className="text-[11px] text-neutral-400 font-mono">Custom identity, not random</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className={`p-1.5 rounded-full transition-colors ${
              isDark ? 'hover:bg-neutral-800 text-neutral-400' : 'hover:bg-neutral-200 text-neutral-600'
            }`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Input Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-mono text-neutral-400">
              Operator Handle / Full Name
            </label>
            <input
              type="text"
              value={nameInput}
              onChange={(e) => {
                setNameInput(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Enter your custom username..."
              autoFocus
              className="w-full px-3.5 py-2.5 rounded-xl bg-black/30 border border-neutral-700/80 text-sm font-medium outline-none focus:border-red-500 transition-colors"
            />
            {error && (
              <p className="text-[11px] text-rose-400 font-mono">{error}</p>
            )}
          </div>

          {/* Quick Suggestions */}
          <div className="space-y-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-neutral-500">
              Quick Suggestions
            </span>
            <div className="flex flex-wrap gap-1.5">
              {suggestions.map((sug) => (
                <button
                  type="button"
                  key={sug}
                  onClick={() => {
                    setNameInput(sug);
                    if (error) setError(null);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-xs font-mono border transition-colors ${
                    nameInput.toLowerCase() === sug.toLowerCase()
                      ? 'bg-red-500/10 text-red-500 border-red-500/30'
                      : isDark
                        ? 'bg-neutral-900 border-neutral-800 hover:border-neutral-700 text-neutral-300'
                        : 'bg-neutral-100 border-neutral-200 hover:border-neutral-300 text-neutral-700'
                  }`}
                >
                  {sug}
                </button>
              ))}
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-800/40">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl text-xs text-neutral-400 hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-on-accent text-xs font-bold font-mono flex items-center gap-1.5 shadow-md transition-all active:scale-95"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Save Username</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
