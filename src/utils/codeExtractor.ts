import { ChatMessage } from '../components/ConversationView';
import { VaultSnippet } from '../types/codeVault';

function extractTitleFromCode(code: string, fallbackLang: string): string {
  const lines = code.split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length > 0) {
    const firstLine = lines[0];
    if (firstLine.startsWith('#') || firstLine.startsWith('//') || firstLine.startsWith('/*')) {
      const cleaned = firstLine.replace(/^[#/*\s]+/, '').trim();
      if (cleaned.length > 3 && cleaned.length < 50) {
        return cleaned;
      }
    }
    // Check function or class def
    const match = firstLine.match(/(?:def|class|function|const|async def)\s+([a-zA-Z0-9_]+)/);
    if (match && match[1]) {
      return `${match[1]} (${fallbackLang})`;
    }
  }
  return `${fallbackLang.toUpperCase()} Module`;
}

export function extractCodeBlocksFromMessages(messages: ChatMessage[], sessionId?: string): VaultSnippet[] {
  const snippets: VaultSnippet[] = [];
  const seenCodes = new Set<string>();

  messages.forEach((msg, msgIdx) => {
    const content = msg.content || '';
    const regex = /```(\w+)?\s*\n([\s\S]*?)```/g;
    let match: RegExpExecArray | null;
    let blockIndex = 0;

    while ((match = regex.exec(content)) !== null) {
      const rawLang = (match[1] || 'python').toLowerCase();
      const code = match[2].trim();

      if (!code || seenCodes.has(code)) {
        continue;
      }
      seenCodes.add(code);

      const lines = code.split('\n');
      const title = extractTitleFromCode(code, rawLang);

      snippets.push({
        id: `snip-${msg.id || msgIdx}-${blockIndex++}`,
        title,
        language: rawLang,
        code,
        isEncrypted: false,
        isPinned: false,
        timestamp: msg.timestamp || 'Just now',
        sessionId,
        lineCount: lines.length,
        sourceRole: msg.role
      });
    }
  });

  return snippets;
}
