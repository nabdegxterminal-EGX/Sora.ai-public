export type VulnerabilitySeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';

export interface VulnerabilityIssue {
  id: string;
  cwe: string;
  title: string;
  severity: VulnerabilitySeverity;
  lineNumber: number;
  matchedCode: string;
  explanation: string;
  remediation: string;
  fixedCodeSnippet: string;
}

export interface SecurityAuditResult {
  score: number;
  grade: 'A+' | 'A' | 'B' | 'C' | 'D' | 'F';
  issues: VulnerabilityIssue[];
  scannedLines: number;
  passedChecks: number;
  scanTimeMs: number;
}

export interface HardenedCodeTemplate {
  id: string;
  title: string;
  category: 'Authentication' | 'Cryptography' | 'Rate Limiting' | 'Injection Defense' | 'Headers & CORS' | 'Zero-Trust';
  language: 'typescript' | 'python' | 'go' | 'rust';
  description: string;
  cweMitigated: string;
  code: string;
  defenseHighlights: string[];
}

export interface HeaderAuditItem {
  header: string;
  status: 'present' | 'missing' | 'insecure';
  recommendedValue: string;
  currentValue?: string;
  description: string;
  impact: 'High' | 'Medium' | 'Low';
}
