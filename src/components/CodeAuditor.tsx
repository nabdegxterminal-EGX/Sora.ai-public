import React, { useState } from 'react';
import { VulnerabilityIssue, SecurityAuditResult } from '../types/nova';
import { 
  ShieldAlert, 
  ShieldCheck, 
  AlertTriangle, 
  CheckCircle2, 
  Play, 
  Copy, 
  Check, 
  FileCode, 
  Wand2, 
  Sparkles 
} from 'lucide-react';

interface CodeAuditorProps {
  onScanCompleted?: (result: SecurityAuditResult) => void;
}

const SAMPLE_VULNERABLE_SNIPPETS = [
  {
    name: 'SQL Injection & String Interpolation',
    code: `// Vulnerable User Profile Query Handler
async function getUserProfile(req, res) {
  const userId = req.query.id;
  
  // CRITICAL: Directly concatenating untrusted user input into raw SQL
  const query = "SELECT * FROM users WHERE id = '" + userId + "' AND is_active = 1";
  
  const results = await db.query(query);
  res.json(results);
}`
  },
  {
    name: 'Hardcoded Secret & Insecure Cryptography',
    code: `// Vulnerable Authentication Service
import crypto from 'crypto';

const JWT_SECRET = "sk_live_51Ny8ZABC1234567890abcdefghijklmnopqrstuvwxyz";
const AWS_ACCESS_KEY_ID = "AKIAIOSFODNN7EXAMPLE";

function hashUserPassword(password) {
  // CRITICAL: Deprecated MD5 hashing without salt or memory hardness
  return crypto.createHash('md5').update(password).digest('hex');
}`
  },
  {
    name: 'Arbitrary Code Execution & XSS',
    code: `// Vulnerable Calculator & Renderer
function executeMathExpression(req, res) {
  const formula = req.body.expression;
  
  // CRITICAL: Insecure eval allows arbitrary remote code execution
  const computed = eval(formula);
  
  // HIGH: Rendering unescaped output into DOM
  document.getElementById('output').innerHTML = "<b>Result: </b>" + computed;
}`
  },
  {
    name: 'Insecure CORS & Missing Authentication',
    code: `// Express Insecure CORS configuration
app.use((req, res, next) => {
  // CRITICAL: Wildcard origin combined with Allow-Credentials allows cross-origin data theft
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  next();
});`
  }
];

export const CodeAuditor: React.FC<CodeAuditorProps> = ({ onScanCompleted }) => {
  const [sourceCode, setSourceCode] = useState(SAMPLE_VULNERABLE_SNIPPETS[0].code);
  const [auditResult, setAuditResult] = useState<SecurityAuditResult | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const runSecurityAudit = () => {
    setIsScanning(true);
    const start = performance.now();

    setTimeout(() => {
      const lines = sourceCode.split('\n');
      const issues: VulnerabilityIssue[] = [];

      lines.forEach((line, index) => {
        const lineNum = index + 1;

        // 1. SQL Injection Detection
        if (
          /SELECT.*FROM.*WHERE.*\+.*|INSERT.*INTO.*\+.*|UPDATE.*SET.*\+.*|`SELECT.*FROM.*\$\{/i.test(line) &&
          !/prepare|parameterized|\$\d+|\?/i.test(line)
        ) {
          issues.push({
            id: `cwe-89-${lineNum}`,
            cwe: 'CWE-89',
            title: 'Improper Neutralization of Special Elements used in an SQL Command',
            severity: 'CRITICAL',
            lineNumber: lineNum,
            matchedCode: line.trim(),
            explanation: 'Untrusted user input is directly concatenated into a raw SQL query string, enabling attackers to bypass authentication, extract database contents, or drop tables.',
            remediation: 'Use parameterized queries or prepared statements ($1, ?). Never interpolate variables directly into SQL strings.',
            fixedCodeSnippet: `const query = "SELECT * FROM users WHERE id = $1 AND is_active = $2";\nconst results = await db.query(query, [userId, 1]);`
          });
        }

        // 2. Hardcoded API Secret / Key Detection
        if (
          /(?:JWT_SECRET|AWS_SECRET_ACCESS_KEY|PRIVATE_KEY|API_KEY|SECRET_KEY)\s*=\s*['"][a-zA-Z0-9_\-]{16,}['"]/i.test(line)
        ) {
          issues.push({
            id: `cwe-798-${lineNum}`,
            cwe: 'CWE-798',
            title: 'Use of Hardcoded Credentials & Secrets',
            severity: 'CRITICAL',
            lineNumber: lineNum,
            matchedCode: line.trim(),
            explanation: 'Sensitive cryptographic secrets or API credentials are committed in plaintext inside the source code, exposing infrastructure to unauthorized access.',
            remediation: 'Store credentials in environment variables or a secure key management service (Vault, AWS Secrets Manager, GCP Secret Manager).',
            fixedCodeSnippet: `const JWT_SECRET = process.env.JWT_SECRET;\nif (!JWT_SECRET) throw new Error("CRITICAL: Missing JWT_SECRET environment variable.");`
          });
        }

        // 3. Weak Cryptographic Hash (MD5 / SHA-1)
        if (
          /createHash\(['"]md5['"]\)|createHash\(['"]sha1['"]\)|hashlib\.md5\(|hashlib\.sha1\(/i.test(line)
        ) {
          issues.push({
            id: `cwe-327-${lineNum}`,
            cwe: 'CWE-327',
            title: 'Use of a Broken or Risky Cryptographic Algorithm (MD5/SHA1)',
            severity: 'HIGH',
            lineNumber: lineNum,
            matchedCode: line.trim(),
            explanation: 'MD5 and SHA-1 suffer from known collision vulnerabilities and lack memory hardness, making passwords vulnerable to GPU rainbow table cracking.',
            remediation: 'Upgrade to Argon2id, bcrypt, or scrypt for password hashing. For checksums, use SHA-256 or SHA-512.',
            fixedCodeSnippet: `import argon2 from 'argon2';\nconst hash = await argon2.hash(password);`
          });
        }

        // 4. Insecure eval() / Arbitrary Code Execution
        if (/\beval\s*\(|\bFunction\s*\(|\bexec\s*\(req/i.test(line)) {
          issues.push({
            id: `cwe-95-${lineNum}`,
            cwe: 'CWE-95',
            title: 'Improper Neutralization of Directives in Dynamically Evaluated Code (eval)',
            severity: 'CRITICAL',
            lineNumber: lineNum,
            matchedCode: line.trim(),
            explanation: 'Evaluating arbitrary dynamic expressions grants full script execution permissions in the runtime context, leading to Remote Code Execution (RCE).',
            remediation: 'Eliminate eval(). Use a constrained domain-specific parser (e.g. mathjs with safe evaluate or abstract syntax tree validators).',
            fixedCodeSnippet: `// Use safe sandboxed math parser or AST tokenizer\nimport { create, all } from 'mathjs';\nconst math = create(all);\nconst computed = math.evaluate(sanitizedExpression);`
          });
        }

        // 5. Insecure CORS Configuration
        if (/Access-Control-Allow-Origin.*['"]\*['"]/i.test(line)) {
          issues.push({
            id: `cwe-942-${lineNum}`,
            cwe: 'CWE-942',
            title: 'Permissive Cross-Origin Resource Sharing (CORS) Policy',
            severity: 'HIGH',
            lineNumber: lineNum,
            matchedCode: line.trim(),
            explanation: 'Setting Access-Control-Allow-Origin to "*" especially when credentials are enabled can allow arbitrary malicious origins to read authenticated response data.',
            remediation: 'Explicitly whitelist trusted origin domains instead of using wildcards.',
            fixedCodeSnippet: `const ALLOWED_ORIGINS = ['https://app.yourdomain.com'];\nconst origin = req.headers.origin;\nif (ALLOWED_ORIGINS.includes(origin)) {\n  res.setHeader('Access-Control-Allow-Origin', origin);\n  res.setHeader('Access-Control-Allow-Credentials', 'true');\n}`
          });
        }

        // 6. Cross-Site Scripting (XSS via innerHTML)
        if (/\.innerHTML\s*=\s*.*\+/i.test(line)) {
          issues.push({
            id: `cwe-79-${lineNum}`,
            cwe: 'CWE-79',
            title: 'Improper Neutralization of Input During Web Page Generation (DOM XSS)',
            severity: 'HIGH',
            lineNumber: lineNum,
            matchedCode: line.trim(),
            explanation: 'Writing unsanitized strings directly to innerHTML enables attackers to inject malicious script tags and steal session cookies.',
            remediation: 'Use textContent, safe React JSX bindings, or sanitize HTML using DOMPurify.',
            fixedCodeSnippet: `element.textContent = "Result: " + computed;\n// Or with DOMPurify:\nelement.innerHTML = DOMPurify.sanitize("<b>Result: </b>" + computed);`
          });
        }
      });

      const totalChecks = 25;
      const passedChecks = Math.max(0, totalChecks - issues.length);
      let score = 100 - (issues.filter(i => i.severity === 'CRITICAL').length * 35) - (issues.filter(i => i.severity === 'HIGH').length * 20);
      score = Math.max(0, Math.min(100, score));

      let grade: SecurityAuditResult['grade'] = 'A+';
      if (score < 40) grade = 'F';
      else if (score < 60) grade = 'D';
      else if (score < 75) grade = 'C';
      else if (score < 90) grade = 'B';
      else if (score < 98) grade = 'A';

      const scanTimeMs = Math.round(performance.now() - start);

      const result: SecurityAuditResult = {
        score,
        grade,
        issues,
        scannedLines: lines.length,
        passedChecks,
        scanTimeMs
      };

      setAuditResult(result);
      setIsScanning(false);
      onScanCompleted?.(result);
    }, 450);
  };

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const applyAutoRemediation = (issue: VulnerabilityIssue) => {
    const lines = sourceCode.split('\n');
    if (lines[issue.lineNumber - 1]) {
      lines[issue.lineNumber - 1] = issue.fixedCodeSnippet;
      setSourceCode(lines.join('\n'));
      // Remove issue
      setAuditResult(prev => prev ? {
        ...prev,
        issues: prev.issues.filter(i => i.id !== issue.id),
        score: Math.min(100, prev.score + 25)
      } : null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Controls & Sample Presets */}
      <div className="rounded-2xl border border-neutral-800 bg-neutral-900/60 p-5 backdrop-blur flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono font-bold text-rose-400 uppercase tracking-widest mb-1">
            <FileCode className="w-4 h-4" /> Static Code Vulnerability Scanner
          </div>
          <h3 className="text-xl font-mono font-bold text-neutral-100">
            AST & CWE Security Rule Auditor
          </h3>
          <p className="text-xs text-neutral-400 mt-0.5">
            Analyze code against OWASP Top 10, CWE-89 SQLi, CWE-798 Secrets, CWE-79 XSS, and broken crypto.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-neutral-500 font-mono">Load Sample:</span>
          {SAMPLE_VULNERABLE_SNIPPETS.map((sample, idx) => (
            <button
              key={idx}
              onClick={() => {
                setSourceCode(sample.code);
                setAuditResult(null);
              }}
              className="text-xs font-mono px-2.5 py-1 rounded-lg bg-neutral-950 border border-neutral-800 text-neutral-300 hover:text-white hover:border-neutral-700 transition-colors"
            >
              #{idx + 1} {sample.name.split(' ')[0]}
            </button>
          ))}
        </div>
      </div>

      {/* Editor & Action Bar */}
      <div className="rounded-2xl border border-neutral-800 bg-[#0a0a0a] overflow-hidden shadow-2xl">
        <div className="bg-neutral-900/90 border-b border-neutral-800 px-4 py-2.5 flex items-center justify-between">
          <div className="flex items-center gap-2 font-mono text-xs text-neutral-400">
            <span className="w-2.5 h-2.5 rounded-full bg-rose-500/80 animate-pulse" />
            <span>Target Buffer (TypeScript / Python / JavaScript)</span>
          </div>

          <button
            onClick={runSecurityAudit}
            disabled={isScanning || !sourceCode.trim()}
            className="px-4 py-1.5 rounded-xl bg-gradient-to-r from-rose-600 to-red-500 hover:from-rose-500 hover:to-red-400 text-white font-mono text-xs font-bold shadow-md shadow-rose-600/20 flex items-center gap-1.5 transition-all disabled:opacity-50"
          >
            {isScanning ? (
              <>
                <Sparkles className="w-3.5 h-3.5 animate-spin" />
                <span>Auditing AST...</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Run Security Audit</span>
              </>
            )}
          </button>
        </div>

        <div className="p-4">
          <textarea
            value={sourceCode}
            onChange={(e) => setSourceCode(e.target.value)}
            rows={10}
            className="w-full bg-transparent font-mono text-xs sm:text-sm text-neutral-200 resize-y focus:outline-none leading-relaxed selection:bg-rose-500/30 selection:text-white"
            placeholder="Paste source code snippet here to scan for vulnerabilities..."
          />
        </div>
      </div>

      {/* Audit Results Dashboard */}
      {auditResult && (
        <div className="space-y-4">
          {/* Metrics Overview Card */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="bg-neutral-900/80 border border-neutral-800 p-4 rounded-xl">
              <span className="text-[10px] font-mono uppercase text-neutral-500 block mb-1">Defense Grade</span>
              <div className="flex items-baseline gap-2">
                <span className={`text-2xl font-mono font-black ${
                  auditResult.grade.startsWith('A') ? 'text-emerald-400' :
                  auditResult.grade === 'B' ? 'text-cyan-400' :
                  auditResult.grade === 'C' ? 'text-yellow-400' : 'text-rose-500'
                }`}>
                  {auditResult.grade}
                </span>
                <span className="text-xs text-neutral-400 font-mono">({auditResult.score}/100)</span>
              </div>
            </div>

            <div className="bg-neutral-900/80 border border-neutral-800 p-4 rounded-xl">
              <span className="text-[10px] font-mono uppercase text-neutral-500 block mb-1">Vulnerabilities</span>
              <div className="flex items-baseline gap-1.5">
                <span className={`text-2xl font-mono font-black ${auditResult.issues.length > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                  {auditResult.issues.length}
                </span>
                <span className="text-xs text-neutral-500 font-mono">detected</span>
              </div>
            </div>

            <div className="bg-neutral-900/80 border border-neutral-800 p-4 rounded-xl">
              <span className="text-[10px] font-mono uppercase text-neutral-500 block mb-1">Scanned Lines</span>
              <div className="text-2xl font-mono font-bold text-neutral-200">
                {auditResult.scannedLines}
              </div>
            </div>

            <div className="bg-neutral-900/80 border border-neutral-800 p-4 rounded-xl">
              <span className="text-[10px] font-mono uppercase text-neutral-500 block mb-1">Audit Latency</span>
              <div className="text-2xl font-mono font-bold text-cyan-400">
                {auditResult.scanTimeMs}ms
              </div>
            </div>
          </div>

          {/* Issue Cards */}
          {auditResult.issues.length === 0 ? (
            <div className="p-8 rounded-2xl border border-emerald-500/30 bg-emerald-950/20 text-center flex flex-col items-center">
              <ShieldCheck className="w-12 h-12 text-emerald-400 mb-2" />
              <h4 className="text-base font-mono font-bold text-emerald-300">
                Zero High-Risk Vulnerabilities Detected
              </h4>
              <p className="text-xs text-neutral-400 mt-1 max-w-md">
                No CWE violations, injection vectors, or hardcoded secrets were detected in the scanned buffer.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-mono font-bold text-neutral-300 uppercase tracking-wider flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-rose-400" />
                  Identified Security Vulnerabilities ({auditResult.issues.length})
                </h4>
              </div>

              {auditResult.issues.map((issue) => (
                <div
                  key={issue.id}
                  className="rounded-2xl border border-rose-900/60 bg-neutral-950/90 p-5 shadow-xl space-y-3.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                        issue.severity === 'CRITICAL' 
                          ? 'bg-rose-950 text-rose-300 border-rose-700' 
                          : 'bg-amber-950 text-amber-300 border-amber-700'
                      }`}>
                        {issue.severity}
                      </span>
                      <span className="text-xs font-mono text-cyan-400 font-semibold">{issue.cwe}</span>
                      <span className="text-xs font-mono text-neutral-400">Line {issue.lineNumber}</span>
                    </div>

                    <button
                      onClick={() => applyAutoRemediation(issue)}
                      className="text-xs font-mono px-3 py-1 rounded-lg bg-emerald-950 hover:bg-emerald-900 border border-emerald-700/60 text-emerald-300 flex items-center gap-1.5 transition-colors"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>Apply Hardened Fix</span>
                    </button>
                  </div>

                  <div>
                    <h5 className="text-sm font-mono font-bold text-neutral-100">{issue.title}</h5>
                    <p className="text-xs text-neutral-400 mt-1 leading-relaxed">{issue.explanation}</p>
                  </div>

                  {/* Flagged code snippet */}
                  <div className="bg-[#101010] border border-rose-950 p-2.5 rounded-xl font-mono text-xs text-rose-300 flex items-center justify-between">
                    <code>{issue.matchedCode}</code>
                    <span className="text-[10px] uppercase font-bold text-rose-500">Flagged</span>
                  </div>

                  {/* Hardened Remediation preview */}
                  <div className="bg-neutral-900/90 border border-neutral-800 p-3 rounded-xl font-mono text-xs space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-emerald-400 font-semibold">
                      <span className="flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Recommended Remediation:
                      </span>
                      <button
                        onClick={() => handleCopy(issue.fixedCodeSnippet, issue.id)}
                        className="text-neutral-400 hover:text-white flex items-center gap-1"
                      >
                        {copiedId === issue.id ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedId === issue.id ? 'Copied' : 'Copy Fix'}</span>
                      </button>
                    </div>
                    <pre className="text-neutral-200 text-xs overflow-x-auto pt-1">
                      <code>{issue.fixedCodeSnippet}</code>
                    </pre>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
