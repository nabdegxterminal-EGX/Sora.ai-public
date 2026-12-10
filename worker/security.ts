// Security lookups that need no account: domain reputation through Cloudflare's
// malware-blocking resolver, WHOIS over RDAP, CVE lookup over NVD, CISA's known
// exploited catalogue, IP geolocation, and urlscan when a key is configured.
// Every route answers honestly when a source is down or a key is missing.
import type { D1Db } from './db.ts';

export interface SecEnv {
  DB: D1Db;
  URLSCAN_API_KEY?: string;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

async function get(url: string, init: RequestInit = {}, ms = 9000): Promise<Response> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, {
      ...init,
      signal: ctl.signal,
      headers: { 'user-agent': 'Sora/1.0 (+https://sora.sora-ai.workers.dev)', accept: '*/*', ...((init.headers as Record<string, string>) || {}) },
    });
  } finally {
    clearTimeout(timer);
  }
}

let ready: Promise<void> | null = null;
function ensureCache(db: D1Db): Promise<void> {
  if (!ready) {
    ready = db
      .prepare(`CREATE TABLE IF NOT EXISTS security_cache (key TEXT PRIMARY KEY, body TEXT NOT NULL, at INTEGER NOT NULL)`)
      .run()
      .then(() => undefined)
      .catch((err) => {
        ready = null;
        throw err;
      });
  }
  return ready;
}

async function cached(db: D1Db, key: string, ttlMs: number, build: () => Promise<unknown>): Promise<{ body: any; cached: boolean }> {
  await ensureCache(db);
  const row = await db.prepare('SELECT body, at FROM security_cache WHERE key = ?1').bind(key).first<{ body: string; at: number }>();
  if (row && Date.now() - row.at < ttlMs) {
    try {
      return { body: JSON.parse(row.body), cached: true };
    } catch {
      /* rebuild */
    }
  }
  const body = await build();
  try {
    await db
      .prepare('INSERT INTO security_cache (key, body, at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET body = excluded.body, at = excluded.at')
      .bind(key, JSON.stringify(body), Date.now())
      .run();
  } catch {
    /* cache is best effort */
  }
  return { body, cached: false };
}

// ---------- domain reputation ----------

const DOMAIN_SHAPE = /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(\.[a-z0-9-]{1,63})+$/i;

function hostOf(input: string): string {
  const raw = input.trim();
  if (!raw) return '';
  try {
    const withScheme = /^[a-z]+:\/\//i.test(raw) ? raw : 'https://' + raw;
    return new URL(withScheme).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return '';
  }
}

async function doh(name: string, families: boolean): Promise<{ status: number; ips: string[]; blocked: boolean }> {
  const host = families ? 'security.cloudflare-dns.com' : 'cloudflare-dns.com';
  const res = await get(`https://${host}/dns-query?name=${encodeURIComponent(name)}&type=A`, { headers: { accept: 'application/dns-json' } }, 8000);
  if (!res.ok) throw new Error('resolver answered ' + res.status);
  const data = (await res.json()) as { Status?: number; Answer?: { data?: string }[] };
  const ips = (data.Answer || []).map((a) => String(a.data || '')).filter((d) => /^\d{1,3}(\.\d{1,3}){3}$/.test(d));
  return { status: Number(data.Status ?? 0), ips, blocked: ips.includes('0.0.0.0') };
}

async function reputation(url: URL): Promise<Response> {
  const target = hostOf(String(url.searchParams.get('q') || ''));
  if (!target || !DOMAIN_SHAPE.test(target)) return json({ error: 'That is not a domain. Give something like example.com.' }, 400);
  try {
    const [normal, families] = await Promise.all([doh(target, false), doh(target, true)]);
    const verdict = families.blocked ? 'blocked' : normal.ips.length ? 'clean' : 'unresolved';
    return json({
      target,
      verdict,
      note:
        verdict === 'blocked'
          ? 'A public malware resolver refuses to resolve this domain.'
          : verdict === 'clean'
            ? 'The domain resolves normally and the malware resolver has no block on it.'
            : 'The domain does not resolve at all right now.',
      addresses: normal.ips,
      blockedBy: families.blocked ? 'Cloudflare 1.1.1.2 (malware and phishing blocking)' : '',
      source: 'Cloudflare DNS over HTTPS',
      checkedAt: Date.now(),
    });
  } catch (err) {
    return json({ error: 'The resolver could not be reached: ' + (err instanceof Error ? err.message : 'unknown') }, 200);
  }
}

// ---------- WHOIS over RDAP ----------

async function whois(url: URL): Promise<Response> {
  const raw = String(url.searchParams.get('q') || '').trim();
  const ip = /^(\d{1,3}\.){3}\d{1,3}$/.test(raw) ? raw : '';
  const domain = ip ? '' : hostOf(raw);
  if (!ip && (!domain || !DOMAIN_SHAPE.test(domain))) return json({ error: 'Give a domain like example.com or an IPv4 address.' }, 400);
  const tld = domain.split('.').pop() || '';
  const endpoint = ip
    ? `https://rdap.arin.net/registry/ip/${ip}`
    : tld === 'com' || tld === 'net'
      ? `https://rdap.verisign.com/${tld}/v1/domain/${domain}`
      : `https://rdap.org/domain/${domain}`;
  try {
    const res = await get(endpoint, { headers: { accept: 'application/rdap+json' } }, 9000);
    if (!res.ok) return json({ error: 'The registry answered ' + res.status + ' for ' + (ip || domain) + '.' }, 200);
    const d = (await res.json()) as any;
    const events = Array.isArray(d.events) ? d.events : [];
    const ev = (action: string) => String(events.find((e: any) => e.eventAction === action)?.eventDate || '').slice(0, 10);
    const nameservers = (Array.isArray(d.nameservers) ? d.nameservers : []).map((n: any) => String(n.ldhName || '').toLowerCase()).filter(Boolean);
    const registrar = (Array.isArray(d.entities) ? d.entities : []).find((e: any) => (e.roles || []).includes('registrar'));
    const vcard = registrar?.vcardArray?.[1] || [];
    const regName = String(vcard.find((v: any) => v[0] === 'fn')?.[3] || '');
    return json({
      target: ip || domain,
      kind: ip ? 'ip' : 'domain',
      registrar: regName,
      created: ev('registration'),
      updated: ev('last changed'),
      expires: ev('expiration'),
      status: Array.isArray(d.status) ? d.status : [],
      nameservers,
      network: ip ? { name: String(d.name || ''), handle: String(d.handle || ''), range: `${String(d.startAddress || '')} - ${String(d.endAddress || '')}` } : undefined,
      source: 'RDAP',
      checkedAt: Date.now(),
    });
  } catch (err) {
    return json({ error: 'WHOIS failed: ' + (err instanceof Error ? err.message : 'unknown') }, 200);
  }
}

// ---------- CVE ----------

async function cve(url: URL): Promise<Response> {
  const q = String(url.searchParams.get('q') || '').trim();
  if (!q) return json({ error: 'Give a CVE id like CVE-2024-3094, or a word to search for.' }, 400);
  const byId = /^CVE-\d{4}-\d{4,}$/i.test(q);
  const endpoint = byId
    ? `https://services.nvd.nist.gov/rest/json/cves/2.0?cveId=${encodeURIComponent(q.toUpperCase())}`
    : `https://services.nvd.nist.gov/rest/json/cves/2.0?keywordSearch=${encodeURIComponent(q)}&resultsPerPage=8`;
  try {
    const res = await get(endpoint, { headers: { accept: 'application/json' } }, 12000);
    if (!res.ok) return json({ error: 'NVD answered ' + res.status + (res.status === 403 || res.status === 503 ? ' (it rate-limits without a key; try again in a moment).' : '.') }, 200);
    const d = (await res.json()) as any;
    const items = (Array.isArray(d.vulnerabilities) ? d.vulnerabilities : []).map((v: any) => {
      const c = v.cve || {};
      const metrics = c.metrics || {};
      const m = (metrics.cvssMetricV31 || metrics.cvssMetricV30 || metrics.cvssMetricV2 || [])[0] || {};
      const data = m.cvssData || {};
      return {
        id: String(c.id || ''),
        score: typeof data.baseScore === 'number' ? data.baseScore : null,
        severity: String(data.baseSeverity || m.baseSeverity || ''),
        published: String(c.published || '').slice(0, 10),
        summary: String((c.descriptions || []).find((x: any) => x.lang === 'en')?.value || '').slice(0, 600),
        url: `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(String(c.id || ''))}`,
      };
    });
    return json({ query: q, count: items.length, items, source: 'NIST NVD', checkedAt: Date.now() });
  } catch (err) {
    return json({ error: 'CVE lookup failed: ' + (err instanceof Error ? err.message : 'unknown') }, 200);
  }
}

// ---------- CISA ----------

async function advisories(env: SecEnv): Promise<Response> {
  try {
    const { body, cached: hit } = await cached(env.DB, 'cisa-kev', 6 * 3600 * 1000, async () => {
      const res = await get('https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json', {}, 15000);
      if (!res.ok) throw new Error('CISA answered ' + res.status);
      const d = (await res.json()) as any;
      const vulns = (Array.isArray(d.vulnerabilities) ? d.vulnerabilities : []).slice(0, 40).map((v: any) => ({
        cve: String(v.cveID || ''),
        vendor: String(v.vendorProject || ''),
        product: String(v.product || ''),
        name: String(v.vulnerabilityName || ''),
        added: String(v.dateAdded || ''),
        due: String(v.dueDate || ''),
        ransomware: String(v.knownRansomwareCampaignUse || ''),
      }));
      return { version: String(d.catalogVersion || ''), released: String(d.dateReleased || ''), total: Number(d.count || vulns.length), items: vulns };
    });
    return json({ ...body, cached: hit, source: 'CISA KEV' });
  } catch (err) {
    return json({ error: 'CISA could not be reached: ' + (err instanceof Error ? err.message : 'unknown') }, 200);
  }
}

// ---------- IP geolocation ----------

async function geo(url: URL): Promise<Response> {
  const raw = String(url.searchParams.get('q') || '').trim();
  if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(raw) && !/^[a-f0-9:]+$/i.test(raw)) return json({ error: 'Give an IP address.' }, 400);
  try {
    const res = await get(`https://ipwho.is/${encodeURIComponent(raw)}`, { headers: { accept: 'application/json' } }, 9000);
    if (!res.ok) return json({ error: 'The geolocation service answered ' + res.status + '.' }, 200);
    const d = (await res.json()) as any;
    if (d.success === false) return json({ error: String(d.message || 'No location for that address.') }, 200);
    return json({
      ip: String(d.ip || raw),
      country: String(d.country || ''),
      countryCode: String(d.country_code || ''),
      region: String(d.region || ''),
      city: String(d.city || ''),
      latitude: typeof d.latitude === 'number' ? d.latitude : null,
      longitude: typeof d.longitude === 'number' ? d.longitude : null,
      timezone: String(d.timezone?.id || ''),
      connection: { isp: String(d.connection?.isp || ''), org: String(d.connection?.org || ''), asn: String(d.connection?.asn || '') },
      source: 'ipwho.is',
      checkedAt: Date.now(),
    });
  } catch (err) {
    return json({ error: 'Geolocation failed: ' + (err instanceof Error ? err.message : 'unknown') }, 200);
  }
}

// ---------- urlscan ----------

async function urlscan(env: SecEnv, url: URL): Promise<Response> {
  const key = (env.URLSCAN_API_KEY || '').trim();
  if (!key) {
    return json({
      configured: false,
      note: 'urlscan needs a free API key. Without one there is nothing honest to show here.',
      where: 'urlscan.io > Settings > API key, free account, no card',
    });
  }
  const q = String(url.searchParams.get('q') || '').trim();
  if (!q) return json({ error: 'Give a domain or a URL to search urlscan for.' }, 400);
  const query = /^https?:\/\//i.test(q) ? `page.url:"${q}"` : `page.domain:${hostOf(q) || q}`;
  try {
    const res = await get(`https://urlscan.io/api/v1/search/?q=${encodeURIComponent(query)}&size=10`, { headers: { 'api-key': key, accept: 'application/json' } }, 12000);
    if (res.status === 401) return json({ configured: true, error: 'urlscan rejected the saved key.' }, 200);
    if (!res.ok) return json({ configured: true, error: 'urlscan answered ' + res.status + '.' }, 200);
    const d = (await res.json()) as any;
    const items = (Array.isArray(d.results) ? d.results : []).map((r: any) => ({
      url: String(r.page?.url || ''),
      domain: String(r.page?.domain || ''),
      ip: String(r.page?.ip || ''),
      country: String(r.page?.country || ''),
      verdict: Array.isArray(r.verdicts?.overall?.tags) ? r.verdicts.overall.tags.join(', ') : '',
      malicious: !!r.verdicts?.overall?.malicious,
      scannedAt: String(r.task?.time || ''),
      report: String(r.result || ''),
    }));
    return json({ configured: true, query: q, count: items.length, items, source: 'urlscan.io' });
  } catch (err) {
    return json({ configured: true, error: 'urlscan failed: ' + (err instanceof Error ? err.message : 'unknown') }, 200);
  }
}

// ---------- router ----------

export async function handleSecurityApi(req: Request, env: SecEnv, session: { uid: string }, url: URL): Promise<Response | null> {
  const { pathname } = url;
  if (!pathname.startsWith('/api/security')) return null;
  void session;
  try {
    if (pathname === '/api/security/reputation' && req.method === 'GET') return await reputation(url);
    if (pathname === '/api/security/whois' && req.method === 'GET') return await whois(url);
    if (pathname === '/api/security/cve' && req.method === 'GET') return await cve(url);
    if (pathname === '/api/security/advisories' && req.method === 'GET') return await advisories(env);
    if (pathname === '/api/security/geo' && req.method === 'GET') return await geo(url);
    if (pathname === '/api/security/urlscan' && req.method === 'GET') return await urlscan(env, url);
    if (pathname === '/api/security/status' && req.method === 'GET') {
      return json({
        live: ['reputation', 'whois', 'cve', 'advisories', 'geo'],
        needsKey: [{ name: 'urlscan', key: 'URLSCAN_API_KEY', configured: !!(env.URLSCAN_API_KEY || '').trim() }],
      });
    }
    return json({ error: 'No such security route.' }, 404);
  } catch (err) {
    return json({ error: 'Security lookup failed: ' + (err instanceof Error ? err.message : 'unknown') }, 500);
  }
}
