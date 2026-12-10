import React, { useState } from 'react';
import {
  BookOpen,
  Bug,
  Fingerprint,
  FileWarning,
  Flame,
  Link2,
  MessagesSquare,
  PhoneCall,
  Radar,
  Bell,
} from 'lucide-react';
import { HashPanel } from './HashPanel';
import { LinkPanel } from './LinkPanel';
import { CtfPanel } from './CtfPanel';
import { DocsPanel } from './DocsPanel';
import { CollabPanel } from './CollabPanel';
import { FilePanel } from './FilePanel';
import { CvePanel } from './CvePanel';
import { VoicePanel } from './VoicePanel';
import { NotifyPanel } from './NotifyPanel';
import { T } from './ui';

type LabId = 'hash' | 'link' | 'ctf' | 'docs' | 'collab' | 'files' | 'cve' | 'voice' | 'notify';

const TABS: Array<{ id: LabId; label: string; labelAr: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'ctf', label: 'Daily CTF', labelAr: 'تحدي يومي', icon: Flame },
  { id: 'docs', label: 'Ask a document', labelAr: 'اسأل كتاب', icon: BookOpen },
  { id: 'link', label: 'Link check', labelAr: 'فحص رابط', icon: Link2 },
  { id: 'files', label: 'File triage', labelAr: 'فحص ملف', icon: FileWarning },
  { id: 'hash', label: 'Hash ID', labelAr: 'معرّف الهاش', icon: Fingerprint },
  { id: 'collab', label: 'Shared chat', labelAr: 'شات مشترك', icon: MessagesSquare },
  { id: 'cve', label: 'CVE board', labelAr: 'لوحة الثغرات', icon: Bug },
  { id: 'voice', label: 'Voice call', labelAr: 'مكالمة صوتية', icon: PhoneCall },
  { id: 'notify', label: 'Install & alerts', labelAr: 'التثبيت والتنبيهات', icon: Bell },
];

// The Labs hub: every newer Sora tool lives behind one tab.
export const LabsHub: React.FC = () => {
  const [tab, setTab] = useState<LabId>('ctf');

  return (
    <div className="px-3 sm:px-4 pb-24 pt-2 max-w-3xl mx-auto">
      <div className="flex items-center gap-2 mb-3">
        <Radar className="w-4 h-4 text-red-500" />
        <h2 className="text-sm font-semibold text-slate-900 dark:text-neutral-100">
          {T('Labs', 'المعمل')}
        </h2>
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-2 -mx-1 px-1">
        {TABS.map((entry) => {
          const Icon = entry.icon;
          const active = tab === entry.id;
          return (
            <button
              key={entry.id}
              type="button"
              onClick={() => setTab(entry.id)}
              className={
                'px-2.5 py-1.5 rounded-lg text-[11px] font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer border ' +
                (active
                  ? 'bg-red-600/15 text-red-600 dark:text-red-400 border-red-500/30'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800/60 border-transparent')
              }
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{T(entry.label, entry.labelAr)}</span>
            </button>
          );
        })}
      </div>

      {tab === 'ctf' && <CtfPanel />}
      {tab === 'docs' && <DocsPanel />}
      {tab === 'link' && <LinkPanel />}
      {tab === 'files' && <FilePanel />}
      {tab === 'hash' && <HashPanel />}
      {tab === 'collab' && <CollabPanel />}
      {tab === 'cve' && <CvePanel />}
      {tab === 'voice' && <VoicePanel />}
      {tab === 'notify' && <NotifyPanel />}
    </div>
  );
};
