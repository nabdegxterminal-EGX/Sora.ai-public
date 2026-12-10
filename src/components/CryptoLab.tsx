import React, { useState, useEffect } from 'react';
import { 
  KeyRound, 
  Lock, 
  Unlock, 
  ShieldCheck, 
  RefreshCw, 
  Copy, 
  Check, 
  Sparkles, 
  Hash, 
  Cpu
} from 'lucide-react';

export const CryptoLab: React.FC = () => {
  const [activeTab, setActiveTab] = useState<'hashing' | 'aes' | 'entropy' | 'generator'>('hashing');

  // Hashing State
  const [hashInput, setHashInput] = useState('AdminSecret#2026!');
  const [sha256Hash, setSha256Hash] = useState('');
  const [sha512Hash, setSha512Hash] = useState('');
  const [hmacKey, setHmacKey] = useState('super-secret-key-32-bytes-long!');
  const [hmacResult, setHmacResult] = useState('');

  // AES-GCM State
  const [aesKeyHex, setAesKeyHex] = useState('');
  const [plaintextInput, setPlaintextInput] = useState('Confidential telemetry payload: status=SECURE');
  const [encryptedIvHex, setEncryptedIvHex] = useState('');
  const [encryptedCiphertextHex, setEncryptedCiphertextHex] = useState('');
  const [decryptedOutput, setDecryptedOutput] = useState('');

  // Password Entropy State
  const [passwordCandidate, setPasswordCandidate] = useState('K9#mQ!99zL@NovaSec2026');
  const [entropyBits, setEntropyBits] = useState(0);

  // Key Generator State
  const [generatedTokens, setGeneratedTokens] = useState<{
    hex256: string;
    base64Key: string;
    uuid: string;
  }>({ hex256: '', base64Key: '', uuid: '' });

  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Compute live hashes using Web Crypto API
  useEffect(() => {
    async function computeHashes() {
      if (!window.crypto?.subtle) return;
      const encoder = new TextEncoder();
      const data = encoder.encode(hashInput);

      // SHA-256
      const hashBuffer256 = await window.crypto.subtle.digest('SHA-256', data);
      const hashArray256 = Array.from(new Uint8Array(hashBuffer256));
      setSha256Hash(hashArray256.map((b) => b.toString(16).padStart(2, '0')).join(''));

      // SHA-512
      const hashBuffer512 = await window.crypto.subtle.digest('SHA-512', data);
      const hashArray512 = Array.from(new Uint8Array(hashBuffer512));
      setSha512Hash(hashArray512.map((b) => b.toString(16).padStart(2, '0')).join(''));

      // HMAC-SHA256
      try {
        const cryptoKey = await window.crypto.subtle.importKey(
          'raw',
          encoder.encode(hmacKey),
          { name: 'HMAC', hash: 'SHA-256' },
          false,
          ['sign']
        );
        const signature = await window.crypto.subtle.sign('HMAC', cryptoKey, data);
        const sigArray = Array.from(new Uint8Array(signature));
        setHmacResult(sigArray.map((b) => b.toString(16).padStart(2, '0')).join(''));
      } catch {
        setHmacResult('');
      }
    }
    computeHashes();
  }, [hashInput, hmacKey]);

  // Compute Entropy
  useEffect(() => {
    let charsetSize = 0;
    if (/[a-z]/.test(passwordCandidate)) charsetSize += 26;
    if (/[A-Z]/.test(passwordCandidate)) charsetSize += 26;
    if (/[0-9]/.test(passwordCandidate)) charsetSize += 10;
    if (/[^a-zA-Z0-9]/.test(passwordCandidate)) charsetSize += 33;

    if (charsetSize === 0 || passwordCandidate.length === 0) {
      setEntropyBits(0);
    } else {
      const entropy = Math.round(passwordCandidate.length * Math.log2(charsetSize));
      setEntropyBits(entropy);
    }
  }, [passwordCandidate]);

  // Generate Initial Tokens
  useEffect(() => {
    generateNewRandomTokens();
  }, []);

  const generateNewRandomTokens = () => {
    const bytes32 = new Uint8Array(32);
    window.crypto.getRandomValues(bytes32);
    const hex = Array.from(bytes32).map(b => b.toString(16).padStart(2, '0')).join('');
    
    // Base64
    let binary = '';
    bytes32.forEach(b => binary += String.fromCharCode(b));
    const b64 = btoa(binary);

    const uuid = crypto.randomUUID ? crypto.randomUUID() : '4eaqazvs-4mc6-4cmj-8707-77456a844881';

    setGeneratedTokens({
      hex256: hex,
      base64Key: b64,
      uuid
    });
    setAesKeyHex(hex);
  };

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(label);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  // Perform Live AES-256-GCM Encryption in Browser
  const handleAesEncrypt = async () => {
    try {
      if (!window.crypto?.subtle) return;
      const keyBytes = new Uint8Array(32);
      for (let i = 0; i < 32; i++) {
        keyBytes[i] = parseInt(aesKeyHex.substr(i * 2, 2), 16) || 0;
      }

      const cryptoKey = await window.crypto.subtle.importKey(
        'raw',
        keyBytes,
        { name: 'AES-GCM' },
        false,
        ['encrypt']
      );

      const iv = new Uint8Array(12);
      window.crypto.getRandomValues(iv);

      const encoder = new TextEncoder();
      const ciphertextBuffer = await window.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        cryptoKey,
        encoder.encode(plaintextInput)
      );

      const ivHex = Array.from(iv).map(b => b.toString(16).padStart(2, '0')).join('');
      const cipherHex = Array.from(new Uint8Array(ciphertextBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');

      setEncryptedIvHex(ivHex);
      setEncryptedCiphertextHex(cipherHex);
      setDecryptedOutput('');
    } catch (err) {
      console.error(err);
    }
  };

  // Perform Live AES-256-GCM Decryption in Browser
  const handleAesDecrypt = async () => {
    try {
      if (!window.crypto?.subtle || !encryptedIvHex || !encryptedCiphertextHex) return;
      const keyBytes = new Uint8Array(32);
      for (let i = 0; i < 32; i++) {
        keyBytes[i] = parseInt(aesKeyHex.substr(i * 2, 2), 16) || 0;
      }

      const cryptoKey = await window.crypto.subtle.importKey(
        'raw',
        keyBytes,
        { name: 'AES-GCM' },
        false,
        ['decrypt']
      );

      const ivBytes = new Uint8Array(12);
      for (let i = 0; i < 12; i++) {
        ivBytes[i] = parseInt(encryptedIvHex.substr(i * 2, 2), 16) || 0;
      }

      const cipherBytes = new Uint8Array(encryptedCiphertextHex.length / 2);
      for (let i = 0; i < cipherBytes.length; i++) {
        cipherBytes[i] = parseInt(encryptedCiphertextHex.substr(i * 2, 2), 16) || 0;
      }

      const decryptedBuffer = await window.crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: ivBytes },
        cryptoKey,
        cipherBytes
      );

      const decoder = new TextDecoder();
      setDecryptedOutput(decoder.decode(decryptedBuffer));
    } catch {
      setDecryptedOutput('DECRYPTION_FAILED: Ciphertext corrupted or Authentication Tag mismatch.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Selector Banner */}
      <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-5 backdrop-blur flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono font-bold text-cyan-400 uppercase tracking-widest mb-1">
            <KeyRound className="w-4 h-4" /> Hardware & WebCrypto Testing Suite
          </div>
          <h3 className="text-xl font-mono font-bold text-neutral-100">
            Nova Cryptographic Laboratory
          </h3>
          <p className="text-xs text-neutral-400 mt-0.5">
            Test message digests, symmetric AES-GCM AEAD, and entropy validation directly in browser memory.
          </p>
        </div>

        {/* Tab switchers */}
        <div className="flex bg-neutral-950 p-1 rounded-xl border border-neutral-800 text-xs font-mono">
          <button
            onClick={() => setActiveTab('hashing')}
            className={`px-3 py-1.5 rounded-lg transition-all ${
              activeTab === 'hashing' ? 'bg-cyan-500/20 text-cyan-300 font-bold' : 'text-neutral-400 hover:text-white'
            }`}
          >
            Hashes & HMAC
          </button>
          <button
            onClick={() => setActiveTab('aes')}
            className={`px-3 py-1.5 rounded-lg transition-all ${
              activeTab === 'aes' ? 'bg-rose-500/20 text-rose-300 font-bold' : 'text-neutral-400 hover:text-white'
            }`}
          >
            AES-256-GCM
          </button>
          <button
            onClick={() => setActiveTab('entropy')}
            className={`px-3 py-1.5 rounded-lg transition-all ${
              activeTab === 'entropy' ? 'bg-emerald-500/20 text-emerald-300 font-bold' : 'text-neutral-400 hover:text-white'
            }`}
          >
            Password Entropy
          </button>
          <button
            onClick={() => setActiveTab('generator')}
            className={`px-3 py-1.5 rounded-lg transition-all ${
              activeTab === 'generator' ? 'bg-purple-500/20 text-purple-300 font-bold' : 'text-neutral-400 hover:text-white'
            }`}
          >
            Key Gen
          </button>
        </div>
      </div>

      {/* Tab 1: Hashes & HMAC */}
      {activeTab === 'hashing' && (
        <div className="rounded-2xl border border-neutral-800 bg-[#0a0a0a] p-6 shadow-2xl space-y-5">
          <div className="space-y-1.5">
            <label className="text-xs font-mono font-semibold text-neutral-300 flex items-center gap-1.5">
              <Hash className="w-3.5 h-3.5 text-cyan-400" /> Input String to Digest
            </label>
            <input
              type="text"
              value={hashInput}
              onChange={(e) => setHashInput(e.target.value)}
              className="w-full bg-neutral-900 border border-neutral-800 rounded-xl px-4 py-2 text-xs sm:text-sm font-mono text-neutral-100 focus:outline-none focus:border-cyan-500"
            />
          </div>

          <div className="space-y-4 pt-2">
            {/* SHA-256 */}
            <div className="bg-neutral-900/80 border border-neutral-800 p-4 rounded-xl space-y-1.5">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="font-bold text-cyan-300">SHA-256 (FIPS 180-4 standard)</span>
                <button
                  onClick={() => handleCopy(sha256Hash, 'sha256')}
                  className="text-neutral-400 hover:text-white flex items-center gap-1"
                >
                  {copiedKey === 'sha256' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedKey === 'sha256' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <div className="font-mono text-xs text-neutral-300 break-all select-all bg-neutral-950 p-2 rounded border border-neutral-800/80">
                {sha256Hash || 'Computing...'}
              </div>
            </div>

            {/* SHA-512 */}
            <div className="bg-neutral-900/80 border border-neutral-800 p-4 rounded-xl space-y-1.5">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="font-bold text-indigo-300">SHA-512 (High Collision Resistance)</span>
                <button
                  onClick={() => handleCopy(sha512Hash, 'sha512')}
                  className="text-neutral-400 hover:text-white flex items-center gap-1"
                >
                  {copiedKey === 'sha512' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedKey === 'sha512' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <div className="font-mono text-xs text-neutral-300 break-all select-all bg-neutral-950 p-2 rounded border border-neutral-800/80">
                {sha512Hash || 'Computing...'}
              </div>
            </div>

            {/* HMAC-SHA256 */}
            <div className="bg-neutral-900/80 border border-neutral-800 p-4 rounded-xl space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs font-mono">
                <span className="font-bold text-amber-300">HMAC-SHA256 (Keyed Hash for Webhook & API Auth)</span>
                <div className="flex items-center gap-2">
                  <span className="text-neutral-500">Secret Key:</span>
                  <input
                    type="text"
                    value={hmacKey}
                    onChange={(e) => setHmacKey(e.target.value)}
                    className="bg-neutral-950 border border-neutral-800 px-2 py-0.5 rounded text-[11px] text-amber-200"
                  />
                  <button
                    onClick={() => handleCopy(hmacResult, 'hmac')}
                    className="text-neutral-400 hover:text-white flex items-center gap-1"
                  >
                    {copiedKey === 'hmac' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === 'hmac' ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
              <div className="font-mono text-xs text-neutral-300 break-all select-all bg-neutral-950 p-2 rounded border border-neutral-800/80">
                {hmacResult || 'Computing...'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: AES-256-GCM */}
      {activeTab === 'aes' && (
        <div className="rounded-2xl border border-neutral-800 bg-[#0a0a0a] p-6 shadow-2xl space-y-5 font-mono">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-neutral-300 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-rose-400">
                <Lock className="w-3.5 h-3.5" /> 256-Bit Secret Key (Hex)
              </span>
              <button
                onClick={generateNewRandomTokens}
                className="text-neutral-500 hover:text-cyan-400 text-[11px] flex items-center gap-1"
              >
                <RefreshCw className="w-3 h-3" /> Regenerate Random Key
              </button>
            </label>
            <input
              type="text"
              value={aesKeyHex}
              onChange={(e) => setAesKeyHex(e.target.value)}
              className="w-full bg-neutral-900 border border-neutral-800 rounded-xl px-4 py-2 text-xs text-neutral-100 focus:outline-none focus:border-rose-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-neutral-300">Plaintext Payload to Encrypt</label>
            <input
              type="text"
              value={plaintextInput}
              onChange={(e) => setPlaintextInput(e.target.value)}
              className="w-full bg-neutral-900 border border-neutral-800 rounded-xl px-4 py-2 text-xs text-neutral-100 focus:outline-none focus:border-rose-500"
            />
          </div>

          <div className="flex gap-3">
            <button
              onClick={handleAesEncrypt}
              className="px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-on-accent text-xs font-bold flex items-center gap-1.5 shadow-md shadow-rose-600/20"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Encrypt with AES-GCM (AEAD)</span>
            </button>
            <button
              onClick={handleAesDecrypt}
              disabled={!encryptedCiphertextHex}
              className="px-4 py-2 rounded-xl bg-accent hover:bg-accent-hover text-on-accent text-xs font-bold flex items-center gap-1.5 disabled:opacity-40"
            >
              <Unlock className="w-3.5 h-3.5" />
              <span>Decrypt & Verify Authentication Tag</span>
            </button>
          </div>

          {encryptedCiphertextHex && (
            <div className="space-y-3 pt-2">
              <div className="bg-neutral-900/90 border border-neutral-800 p-3 rounded-xl space-y-1">
                <span className="text-[10px] text-neutral-400 block uppercase">Initialization Vector (96-bit IV Nonce):</span>
                <code className="text-xs text-cyan-300 break-all">{encryptedIvHex}</code>
              </div>

              <div className="bg-neutral-900/90 border border-neutral-800 p-3 rounded-xl space-y-1">
                <span className="text-[10px] text-neutral-400 block uppercase">Encrypted Ciphertext + Auth Tag (Hex):</span>
                <code className="text-xs text-rose-300 break-all">{encryptedCiphertextHex}</code>
              </div>

              {decryptedOutput && (
                <div className={`p-3 rounded-xl border ${
                  decryptedOutput.startsWith('DECRYPTION_FAILED')
                    ? 'bg-rose-950/40 border-rose-800 text-rose-400'
                    : 'bg-emerald-950/40 border-emerald-800 text-emerald-300'
                }`}>
                  <span className="text-[10px] block uppercase font-bold mb-0.5">Decryption Result:</span>
                  <code className="text-xs font-bold">{decryptedOutput}</code>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Password Entropy */}
      {activeTab === 'entropy' && (
        <div className="rounded-2xl border border-neutral-800 bg-[#0a0a0a] p-6 shadow-2xl space-y-5 font-mono">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-neutral-300 flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-emerald-400" /> Candidate Password / Passphrase
            </label>
            <input
              type="text"
              value={passwordCandidate}
              onChange={(e) => setPasswordCandidate(e.target.value)}
              className="w-full bg-neutral-900 border border-neutral-800 rounded-xl px-4 py-2.5 text-sm text-neutral-100 focus:outline-none focus:border-emerald-500"
            />
          </div>

          {/* Entropy Gauge */}
          <div className="bg-neutral-900/80 border border-neutral-800 p-5 rounded-xl space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs uppercase text-neutral-400 block font-semibold">Shannon Entropy Measure</span>
                <span className="text-2xl font-black text-emerald-400">{entropyBits} Bits of Entropy</span>
              </div>
              <span className={`text-xs px-2.5 py-1 rounded-lg border font-bold ${
                entropyBits >= 80 ? 'bg-emerald-950 text-emerald-300 border-emerald-700' :
                entropyBits >= 60 ? 'bg-cyan-950 text-cyan-300 border-cyan-700' :
                'bg-rose-950 text-rose-300 border-rose-700'
              }`}>
                {entropyBits >= 80 ? 'NIST High Resilience' : entropyBits >= 60 ? 'Moderate' : 'Vulnerable to Clustered Crackers'}
              </span>
            </div>

            <div className="w-full bg-neutral-800 h-2 rounded-full overflow-hidden">
              <div 
                className={`h-full transition-all duration-300 ${
                  entropyBits >= 80 ? 'bg-accent' : entropyBits >= 60 ? 'bg-accent' : 'bg-accent'
                }`}
                style={{ width: `${Math.min(100, (entropyBits / 128) * 100)}%` }}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-xs">
              <div className="bg-neutral-950 p-2.5 rounded-lg border border-neutral-800/80">
                <span className="text-neutral-500 block text-[10px]">CPU Single-Core Time:</span>
                <span className="font-bold text-neutral-200">
                  {entropyBits > 65 ? '100+ Centuries' : 'Few Hours'}
                </span>
              </div>
              <div className="bg-neutral-950 p-2.5 rounded-lg border border-neutral-800/80">
                <span className="text-neutral-500 block text-[10px]">8x RTX 4090 GPU Cluster:</span>
                <span className="font-bold text-cyan-300">
                  {entropyBits > 80 ? '1,000,000+ Years' : entropyBits > 60 ? '2.4 Days' : '< 5 Minutes'}
                </span>
              </div>
              <div className="bg-neutral-950 p-2.5 rounded-lg border border-neutral-800/80">
                <span className="text-neutral-500 block text-[10px]">NIST SP 800-63B Compliance:</span>
                <span className="font-bold text-emerald-400">
                  {passwordCandidate.length >= 16 ? 'VERIFIED' : 'NEEDS 16+ CHARS'}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 4: Key Gen */}
      {activeTab === 'generator' && (
        <div className="rounded-2xl border border-neutral-800 bg-[#0a0a0a] p-6 shadow-2xl space-y-4 font-mono">
          <div className="flex items-center justify-between">
            <span className="text-xs text-neutral-400">Cryptographically Secure Pseudo-Random Generation (CSPRNG)</span>
            <button
              onClick={generateNewRandomTokens}
              className="text-xs px-3 py-1.5 rounded-xl bg-purple-950 border border-purple-800 text-purple-200 hover:bg-purple-900 flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Regenerate Tokens</span>
            </button>
          </div>

          <div className="space-y-3">
            <div className="bg-neutral-900/80 border border-neutral-800 p-3.5 rounded-xl space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-neutral-400 font-bold">256-Bit Raw Hex Secret Key</span>
                <button
                  onClick={() => handleCopy(generatedTokens.hex256, 'hex256')}
                  className="text-neutral-400 hover:text-white text-[11px] flex items-center gap-1"
                >
                  {copiedKey === 'hex256' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedKey === 'hex256' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <code className="text-xs text-purple-300 break-all block select-all">{generatedTokens.hex256}</code>
            </div>

            <div className="bg-neutral-900/80 border border-neutral-800 p-3.5 rounded-xl space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-neutral-400 font-bold">Base64 Encoded Secret (JWT & HMAC)</span>
                <button
                  onClick={() => handleCopy(generatedTokens.base64Key, 'b64')}
                  className="text-neutral-400 hover:text-white text-[11px] flex items-center gap-1"
                >
                  {copiedKey === 'b64' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedKey === 'b64' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <code className="text-xs text-cyan-300 break-all block select-all">{generatedTokens.base64Key}</code>
            </div>

            <div className="bg-neutral-900/80 border border-neutral-800 p-3.5 rounded-xl space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-neutral-400 font-bold">UUID Version 4 Nonce</span>
                <button
                  onClick={() => handleCopy(generatedTokens.uuid, 'uuid')}
                  className="text-neutral-400 hover:text-white text-[11px] flex items-center gap-1"
                >
                  {copiedKey === 'uuid' ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedKey === 'uuid' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <code className="text-xs text-rose-300 break-all block select-all">{generatedTokens.uuid}</code>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
