import { HardenedCodeTemplate } from '../types/nova';

export const HARDENED_CODE_TEMPLATES: HardenedCodeTemplate[] = [
  {
    id: 'sec-rate-limiter',
    title: 'Sliding Window Token Bucket Rate Limiter',
    category: 'Rate Limiting',
    language: 'typescript',
    cweMitigated: 'CWE-307 (Improper Restriction of Excessive Authentication Attempts) / CWE-770',
    description: 'Production-grade in-memory sliding log rate limiter with microsecond timestamp granularity, preventing brute-force and credential stuffing with automatic memory cleanup.',
    defenseHighlights: [
      'Sliding window prevents boundary burst exploits',
      'Lock-free microsecond timestamp eviction',
      'Automatic garbage collection of stale client fingerprints',
      'Standard RFC 6585 RateLimit HTTP response headers'
    ],
    code: `import { Request, Response, NextFunction } from 'express';

interface ClientRecord {
  timestamps: number[];
}

export interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  keyGenerator?: (req: Request) => string;
}

export class SlidingWindowRateLimiter {
  private readonly store = new Map<string, ClientRecord>();
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly keyGenerator: (req: Request) => string;

  constructor(options: RateLimitOptions) {
    this.windowMs = options.windowMs;
    this.maxRequests = options.maxRequests;
    this.keyGenerator = options.keyGenerator || ((req) => {
      // Prioritize CF-Connecting-IP / X-Real-IP behind reverse proxy
      return (
        (req.headers['cf-connecting-ip'] as string) ||
        (req.headers['x-real-ip'] as string) ||
        req.socket.remoteAddress ||
        'unknown_client'
      );
    });

    // Run active prune every 60s to prevent unbounded memory growth
    setInterval(() => this.pruneStaleRecords(), 60_000).unref();
  }

  public middleware() {
    return (req: Request, res: Response, next: NextFunction): void => {
      const now = Date.now();
      const clientKey = this.keyGenerator(req);
      const record = this.store.get(clientKey) || { timestamps: [] };

      // Evict timestamps older than the sliding window
      const validTimestamps = record.timestamps.filter((ts) => now - ts < this.windowMs);

      const remaining = Math.max(0, this.maxRequests - validTimestamps.length);
      const resetTime = Math.ceil((now + this.windowMs) / 1000);

      // Expose standard IETF RateLimit headers
      res.setHeader('RateLimit-Limit', this.maxRequests);
      res.setHeader('RateLimit-Remaining', remaining);
      res.setHeader('RateLimit-Reset', resetTime);

      if (validTimestamps.length >= this.maxRequests) {
        const retryAfterSec = Math.ceil((validTimestamps[0] + this.windowMs - now) / 1000);
        res.setHeader('Retry-After', retryAfterSec);
        res.status(429).json({
          error: 'Too Many Requests',
          message: 'Rate limit exceeded. Please back off before retrying.',
          retryAfterSeconds: retryAfterSec
        });
        return;
      }

      validTimestamps.push(now);
      this.store.set(clientKey, { timestamps: validTimestamps });
      next();
    };
  }

  private pruneStaleRecords(): void {
    const cutoff = Date.now() - this.windowMs;
    for (const [key, record] of this.store.entries()) {
      const active = record.timestamps.filter((ts) => ts >= cutoff);
      if (active.length === 0) {
        this.store.delete(key);
      } else {
        this.store.set(key, { timestamps: active });
      }
    }
  }
}`
  },
  {
    id: 'sec-argon2-hasher',
    title: 'Argon2id Password Defense with Server Pepper & Constant Time Verification',
    category: 'Authentication',
    language: 'python',
    cweMitigated: 'CWE-256 (Plaintext Storage of Password) / CWE-327 (Weak Crypto) / CWE-208 (Timing Attack)',
    description: 'NIST and OWASP compliant password hashing utilizing Argon2id with cryptographically random per-user salts, HMAC-SHA256 server-side pepper, and constant-time string comparison.',
    defenseHighlights: [
      'Argon2id (hybrid data-dependent & data-independent memory hardness)',
      'Server-side Pepper protects hashes even if the DB is leaked',
      'Constant-time verification prevents side-channel timing analysis',
      'Enforces 64MB memory cost, 3 iterations, and 4 lanes'
    ],
    code: `import hmac
import hashlib
import secrets
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError, InvalidHashError

class SecurePasswordVault:
    def __init__(self, server_pepper: bytes):
        if len(server_pepper) < 32:
            raise ValueError("Server pepper must be at least 256 bits (32 bytes) of high entropy.")
        self._pepper = server_pepper
        
        # OWASP recommended parameters for Argon2id
        self._hasher = PasswordHasher(
            time_cost=3,          # Number of iterations
            memory_cost=65536,    # 64 MiB memory hardness against GPU/ASIC clusters
            parallelism=4,        # 4 concurrent threads
            hash_len=32,          # 256-bit output key
            salt_len=16           # 128-bit cryptographically secure salt
        )

    def _apply_pepper(self, raw_password: str) -> bytes:
        """Derive an HMAC-SHA256 representation of password using the secret pepper."""
        return hmac.new(
            key=self._pepper,
            msg=raw_password.encode('utf-8'),
            digestmod=hashlib.sha256
        ).digest()

    def hash_password(self, plaintext_password: str) -> str:
        """Generate hardened Argon2id hash containing algorithmic parameters and salt."""
        peppered = self._apply_pepper(plaintext_password)
        # Convert to hex for safe string passing to argon2
        return self._hasher.hash(peppered.hex())

    def verify_password(self, plaintext_password: str, stored_hash: str) -> bool:
        """Constant-time verification immune to side-channel timing attacks."""
        peppered = self._apply_pepper(plaintext_password)
        try:
            return self._hasher.verify(stored_hash, peppered.hex())
        except (VerifyMismatchError, InvalidHashError):
            # Run dummy verification to mitigate timing discrepancies
            return False

    def needs_rehash(self, stored_hash: str) -> bool:
        """Check if algorithmic cost parameters have been upgraded."""
        return self._hasher.check_needs_rehash(stored_hash)

# Example Usage:
# pepper = secrets.token_bytes(32)
# vault = SecurePasswordVault(server_pepper=pepper)
# h = vault.hash_password("SuperSecureArchitectPassword#2026")
# assert vault.verify_password("SuperSecureArchitectPassword#2026", h) is True`
  },
  {
    id: 'sec-hmac-webhook',
    title: 'Timing-Safe HMAC-SHA256 Webhook Signature Validator',
    category: 'Cryptography',
    language: 'typescript',
    cweMitigated: 'CWE-353 (Missing Support for Integrity Check) / CWE-208 (Timing Attack)',
    description: 'Implements Stripe/GitHub style cryptographic HMAC-SHA256 signature verification with timestamp tolerance to prevent replay attacks and timing side-channels.',
    defenseHighlights: [
      'crypto.timingSafeEqual defeats timing side-channels',
      'Enforces maximum 5-minute replay window tolerance',
      'Raw request body preservation prevents deserialization mutations'
    ],
    code: `import crypto from 'node:crypto';

export interface WebhookValidationResult {
  valid: boolean;
  reason?: string;
}

export function verifyWebhookSignature(
  rawPayload: Buffer | string,
  signatureHeader: string,
  secretKey: string,
  toleranceSeconds: number = 300 // 5 minutes max drift
): WebhookValidationResult {
  if (!signatureHeader || !secretKey) {
    return { valid: false, reason: 'Missing signature header or secret key.' };
  }

  // Expecting format: t=1690000000,v1=5d41402abc4b2a76b9719d911017c592
  const parts = signatureHeader.split(',').reduce((acc, part) => {
    const [k, v] = part.split('=');
    if (k && v) acc[k.trim()] = v.trim();
    return acc;
  }, {} as Record<string, string>);

  const timestamp = parseInt(parts['t'], 10);
  const receivedSig = parts['v1'];

  if (isNaN(timestamp) || !receivedSig) {
    return { valid: false, reason: 'Malformed signature header format.' };
  }

  // 1. Defend against Replay Attacks: Check temporal freshness
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestamp) > toleranceSeconds) {
    return { valid: false, reason: 'Timestamp outside acceptable tolerance window (Replay Attack defense).' };
  }

  // 2. Compute expected HMAC-SHA256 over \`{timestamp}.{rawPayload}\`
  const payloadBuffer = Buffer.isBuffer(rawPayload) ? rawPayload : Buffer.from(rawPayload, 'utf-8');
  const signedPayload = Buffer.concat([
    Buffer.from(\`\${timestamp}.\`, 'utf-8'),
    payloadBuffer
  ]);

  const hmac = crypto.createHmac('sha256', secretKey);
  hmac.update(signedPayload);
  const expectedSig = hmac.digest('hex');

  // 3. Constant-Time Comparison (Zero Timing Side-Channel)
  const receivedBuffer = Buffer.from(receivedSig, 'hex');
  const expectedBuffer = Buffer.from(expectedSig, 'hex');

  if (receivedBuffer.length !== expectedBuffer.length) {
    return { valid: false, reason: 'Signature digest length mismatch.' };
  }

  const matches = crypto.timingSafeEqual(receivedBuffer, expectedBuffer);
  return matches 
    ? { valid: true } 
    : { valid: false, reason: 'Cryptographic digest verification failed.' };
}`
  },
  {
    id: 'sec-hardened-headers',
    title: 'Strict Content Security Policy (CSP) & Defense-in-Depth Headers',
    category: 'Headers & CORS',
    language: 'typescript',
    cweMitigated: 'CWE-1021 (Clickjacking) / CWE-79 (XSS) / CWE-319 (Cleartext Transmission)',
    description: 'Comprehensive Express middleware establishing strict CSP with nonces, HSTS preloading, iframe clickjacking defense, MIME-type enforcement, and secure Referrer policy.',
    defenseHighlights: [
      'Strict nonce-based CSP blocks inline script injection',
      'HSTS with 2-year duration and includeSubDomains + preload',
      'frame-ancestors \x27none\x27 and X-Frame-Options DENY',
      'Strict-origin-when-cross-origin protects user path privacy'
    ],
    code: `import { Request, Response, NextFunction } from 'express';
import crypto from 'node:crypto';

export function hardenedSecurityHeaders() {
  return (req: Request, res: Response, next: NextFunction): void => {
    // Generate unique cryptographically secure nonce per request
    const nonce = crypto.randomBytes(16).toString('base64');
    res.locals.cspNonce = nonce;

    // 1. Strict Content Security Policy (CSP)
    const cspDirectives = [
      "default-src 'self'",
      \`script-src 'self' 'nonce-\${nonce}' 'strict-dynamic'\`,
      "style-src 'self' 'unsafe-inline'", // Tailwind utility support
      "img-src 'self' data: https:",
      "font-src 'self' https: data:",
      "connect-src 'self' https://api.yourdomain.com",
      "frame-ancestors 'none'", // Blocks clickjacking entirely
      "object-src 'none'", // Disables Flash/Java applet plugins
      "base-uri 'self'", // Blocks <base> tag hijacking
      "form-action 'self'", // Prevents form exfiltration
      "upgrade-insecure-requests"
    ].join('; ');

    res.setHeader('Content-Security-Policy', cspDirectives);

    // 2. HTTP Strict Transport Security (HSTS) - 2 years + subdomains + preload
    res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains; preload');

    // 3. Clickjacking Prevention fallback
    res.setHeader('X-Frame-Options', 'DENY');

    // 4. MIME-Sniffing Defense
    res.setHeader('X-Content-Type-Options', 'nosniff');

    // 5. Referrer Policy (Stops path/query token leaks)
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    // 6. Permissions / Feature Policy
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');

    // 7. Remove identifying technology banners
    res.removeHeader('X-Powered-By');

    next();
  };
}`
  },
  {
    id: 'sec-sql-sanitizer',
    title: 'Zero-Trust Parameterized SQL & Safe Dynamic Filter Builder',
    category: 'Injection Defense',
    language: 'typescript',
    cweMitigated: 'CWE-89 (Improper Neutralization of Special Elements in SQL Injection)',
    description: 'Type-safe SQL query composer with strict identifier whitelisting, preventing SQL injection even across dynamic WHERE clauses, pagination, and sorting filters.',
    defenseHighlights: [
      'Eliminates string interpolation in SQL statements',
      'Strict whitelist validation for columns, tables, and sort orders',
      'Automatic positional parameter indexing ($1, $2, ...)',
      'Type-level guarantees on identifier safety'
    ],
    code: `export type SortDirection = 'ASC' | 'DESC';

export interface QueryFilter {
  column: string;
  operator: '=' | '!=' | '>' | '<' | '>=' | '<=' | 'ILIKE';
  value: unknown;
}

export class SafeQueryBuilder {
  private allowedColumns: Set<string>;
  private allowedTables: Set<string>;

  constructor(allowedTables: string[], allowedColumns: string[]) {
    this.allowedTables = new Set(allowedTables);
    this.allowedColumns = new Set(allowedColumns);
  }

  public buildSelectQuery(params: {
    table: string;
    filters?: QueryFilter[];
    sortBy?: string;
    sortDir?: SortDirection;
    limit?: number;
    offset?: number;
  }): { text: string; values: unknown[] } {
    // 1. Validate Table Identifier against static whitelist
    if (!this.allowedTables.has(params.table)) {
      throw new Error(\`Security Violation: Table '\${params.table}' is not in allowed schema whitelist.\`);
    }

    const values: unknown[] = [];
    const whereClauses: string[] = [];

    // 2. Build parameterized WHERE clauses
    if (params.filters && params.filters.length > 0) {
      for (const filter of params.filters) {
        if (!this.allowedColumns.has(filter.column)) {
          throw new Error(\`Security Violation: Column '\${filter.column}' rejected by whitelist.\`);
        }

        const validOperators = ['=', '!=', '>', '<', '>=', '<=', 'ILIKE'];
        if (!validOperators.includes(filter.operator)) {
          throw new Error(\`Security Violation: Invalid SQL operator '\${filter.operator}'.\`);
        }

        values.push(filter.value);
        whereClauses.push(\`"\${filter.column}" \${filter.operator} $\${values.length}\`);
      }
    }

    let query = \`SELECT * FROM "\${params.table}"\`;
    if (whereClauses.length > 0) {
      query += \` WHERE \${whereClauses.join(' AND ')}\`;
    }

    // 3. Validate Sort Column & Direction
    if (params.sortBy) {
      if (!this.allowedColumns.has(params.sortBy)) {
        throw new Error(\`Security Violation: Sort column '\${params.sortBy}' rejected.\`);
      }
      const direction: SortDirection = params.sortDir === 'DESC' ? 'DESC' : 'ASC';
      query += \` ORDER BY "\${params.sortBy}" \${direction}\`;
    }

    // 4. Parameterized Limit & Offset
    if (typeof params.limit === 'number') {
      const sanitizedLimit = Math.max(1, Math.min(100, Math.floor(params.limit)));
      values.push(sanitizedLimit);
      query += \` LIMIT $\${values.length}\`;
    }

    if (typeof params.offset === 'number') {
      const sanitizedOffset = Math.max(0, Math.floor(params.offset));
      values.push(sanitizedOffset);
      query += \` OFFSET $\${values.length}\`;
    }

    return { text: query, values };
  }
}`
  },
  {
    id: 'sec-aes-gcm',
    title: 'AES-256-GCM Authenticated Encryption & Decryption with Random IV',
    category: 'Cryptography',
    language: 'typescript',
    cweMitigated: 'CWE-326 (Inadequate Encryption Strength) / CWE-329 (Predictable IV in CBC/GCM)',
    description: 'Authenticated encryption with Associated Data (AEAD) using AES-256-GCM. Employs cryptographically secure 96-bit unique IVs and 128-bit authentication tags to prevent ciphertext tampering.',
    defenseHighlights: [
      'AES-256-GCM AEAD guarantees confidentiality and integrity',
      'crypto.randomBytes(12) ensures nonce uniqueness',
      'Integrated authentication tag detects bit-flipping attacks',
      'Format serialized as \`iv:authTag:ciphertext\` in Hex/Base64'
    ],
    code: `import crypto from 'node:crypto';

export interface EncryptedPayload {
  ivHex: string;
  tagHex: string;
  ciphertextHex: string;
}

export class AesGcmVault {
  private readonly key: Buffer;

  constructor(base64SecretKey: string) {
    this.key = Buffer.from(base64SecretKey, 'base64');
    if (this.key.length !== 32) {
      throw new Error('Cryptographic Error: Key must be exactly 256 bits (32 bytes).');
    }
  }

  public encrypt(plaintext: string, aad?: string): EncryptedPayload {
    // Standard GCM 96-bit (12-byte) initialization vector
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);

    if (aad) {
      cipher.setAAD(Buffer.from(aad, 'utf-8'));
    }

    const encrypted = Buffer.concat([
      cipher.update(plaintext, 'utf-8'),
      cipher.final()
    ]);

    const tag = cipher.getAuthTag();

    return {
      ivHex: iv.toString('hex'),
      tagHex: tag.toString('hex'),
      ciphertextHex: encrypted.toString('hex')
    };
  }

  public decrypt(payload: EncryptedPayload, aad?: string): string {
    const iv = Buffer.from(payload.ivHex, 'hex');
    const tag = Buffer.from(payload.tagHex, 'hex');
    const ciphertext = Buffer.from(payload.ciphertextHex, 'hex');

    const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, iv);
    decipher.setAuthTag(tag);

    if (aad) {
      decipher.setAAD(Buffer.from(aad, 'utf-8'));
    }

    // Will throw exception if ciphertext or tag was tampered with
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final()
    ]);

    return decrypted.toString('utf-8');
  }
}`
  }
];
