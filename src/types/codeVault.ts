import { EncryptedPayload } from '../utils/cryptoVault';

export interface VaultSnippet {
  id: string;
  title: string;
  language: string;
  code: string; // Plaintext if decrypted, or '[ENCRYPTED]'
  isEncrypted: boolean;
  encryptedPayload?: EncryptedPayload;
  isPinned: boolean;
  timestamp: string;
  sessionId?: string;
  lineCount: number;
  sourceRole?: 'user' | 'assistant' | 'custom';
}
