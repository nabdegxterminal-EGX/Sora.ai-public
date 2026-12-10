// Ready-made prompts for security work. All of them are defensive or educational:
// learning, hardening, checking your own systems and reading evidence.
// Prompts that need the user's own text end with a marker line the user fills in.

export interface LibraryPrompt {
  id: string;
  title: string;
  titleAr: string;
  prompt: string;
}

export interface LibraryCategory {
  id: string;
  label: string;
  labelAr: string;
  items: LibraryPrompt[];
}

export const PROMPT_LIBRARY: LibraryCategory[] = [
  {
    id: 'ctf',
    label: 'CTF',
    labelAr: 'مسابقات CTF',
    items: [
      {
        id: 'ctf-web',
        title: 'Web challenge walkthrough',
        titleAr: 'حل تحدي ويب',
        prompt:
          'I am practising a web CTF challenge on a platform that allows it. Challenge description and what I see:\n\n[paste the description, URL parts and responses here]\n\nGive me a step by step plan: what to look at first, which vulnerability classes fit, and what to test in what order. Guide me with hints first, then the full explanation of the solution.'
      },
      {
        id: 'ctf-crypto',
        title: 'Crypto challenge approach',
        titleAr: 'تحدي تشفير',
        prompt:
          'CTF crypto challenge. Here is the ciphertext, code or description:\n\n[paste here]\n\nIdentify the likely scheme, what weakness the challenge builds on, and write a short Python script to solve it. Explain each step.'
      },
      {
        id: 'ctf-forensics',
        title: 'Forensics / file analysis',
        titleAr: 'تحليل ملفات وفورنزكس',
        prompt:
          'CTF forensics challenge. I have a file and this is the output of file, strings and exiftool:\n\n[paste output here]\n\nWhat should I check next (headers, hidden data, embedded files, encodings)? Give the exact commands in order.'
      },
      {
        id: 'ctf-rev',
        title: 'Reverse engineering a binary',
        titleAr: 'هندسة عكسية',
        prompt:
          'CTF reverse engineering. Here is the disassembly or decompiled code:\n\n[paste here]\n\nExplain what the program does, find where the check on the input happens, and show how to recover the expected input.'
      },
      {
        id: 'ctf-learn',
        title: 'Start from zero: CTF learning path',
        titleAr: 'خطة تعلم CTF من الصفر',
        prompt:
          'I am a beginner and want to get into CTFs. Give me a 4 week learning plan with free platforms, the tools to install, and 3 practice challenges per week, ordered from easiest to hardest.'
      }
    ]
  },
  {
    id: 'checklists',
    label: 'Checklists',
    labelAr: 'قوائم فحص',
    items: [
      {
        id: 'chk-web',
        title: 'Web app security checklist',
        titleAr: 'قائمة أمان تطبيق ويب',
        prompt:
          'Make a security checklist for a web app I own, with checkboxes, grouped by: authentication, sessions, input handling, access control, headers, secrets, dependencies, logging. Keep each line to one action I can verify.'
      },
      {
        id: 'chk-linux',
        title: 'Linux server hardening',
        titleAr: 'تأمين سيرفر لينكس',
        prompt:
          'Give me a Linux server hardening checklist with the exact commands: SSH config, users and sudo, firewall, updates, fail2ban, file permissions, and logging. Mark which items matter most.'
      },
      {
        id: 'chk-workers',
        title: 'Cloudflare Workers app checklist',
        titleAr: 'قائمة أمان تطبيق Cloudflare Workers',
        prompt:
          'Security checklist for an app running on Cloudflare Workers with D1 and Firebase auth: secrets handling, CORS, rate limiting, input validation, cookie flags, and admin routes. One verifiable line per item.'
      },
      {
        id: 'chk-wifi',
        title: 'Home Wi-Fi and router hardening',
        titleAr: 'تأمين الواي فاي والراوتر',
        prompt:
          'Checklist to secure my home Wi-Fi and router: admin password, WPA3 or WPA2, WPS, guest network, firmware, remote management, and how to see which devices are connected.'
      },
      {
        id: 'chk-ir',
        title: 'Incident response first hour',
        titleAr: 'أول ساعة بعد اختراق',
        prompt:
          'I think an account or server of mine was compromised. Give me a first-hour checklist: what to do first, what to preserve as evidence, what to rotate, and how to tell how far it went.'
      }
    ]
  },
  {
    id: 'logs',
    label: 'Log analysis',
    labelAr: 'تحليل اللوجات',
    items: [
      {
        id: 'log-auth',
        title: 'SSH / auth log: brute force',
        titleAr: 'لوج SSH: محاولات تخمين',
        prompt:
          'Analyse this auth.log excerpt. Tell me if there is brute force or a successful login after failures, list the source IPs and usernames, and what I should do about it.\n\n[paste log lines here]'
      },
      {
        id: 'log-web',
        title: 'Web server access log',
        titleAr: 'لوج سيرفر الويب',
        prompt:
          'Look at these web server access log lines. Flag scanners, injection attempts, path traversal and odd user agents, group them by type, and say which ones need action.\n\n[paste log lines here]'
      },
      {
        id: 'log-win',
        title: 'Windows event log IDs',
        titleAr: 'أحداث ويندوز',
        prompt:
          'Explain these Windows Security event log entries in plain words, say which are suspicious (for example 4625, 4624 type 10, 4672, 4720) and what to check next.\n\n[paste events here]'
      },
      {
        id: 'log-error',
        title: 'Stack trace or error',
        titleAr: 'تحليل خطأ أو Stack Trace',
        prompt:
          'Explain this error or stack trace: the root cause, the exact line to look at, whether it has a security impact, and the fix.\n\n[paste the error here]'
      },
      {
        id: 'log-timeline',
        title: 'Build an incident timeline',
        titleAr: 'تسلسل زمني للحادثة',
        prompt:
          'From these log lines from different sources, build a timeline of what happened in order, mark the first sign of the incident, and list what is still unknown.\n\n[paste log lines here]'
      }
    ]
  },
  {
    id: 'learn',
    label: 'Learn',
    labelAr: 'تعلّم',
    items: [
      {
        id: 'learn-vuln',
        title: 'Explain a vulnerability',
        titleAr: 'اشرح ثغرة',
        prompt:
          'Explain this vulnerability in simple words with a small vulnerable code example, how it is fixed, and how to test my own app for it: [name, for example XSS, CSRF, SQL injection, IDOR, SSRF]'
      },
      {
        id: 'learn-jwt',
        title: 'JWT mistakes to avoid',
        titleAr: 'أخطاء JWT الشائعة',
        prompt:
          'List the most common JWT mistakes (algorithm none, weak secrets, no expiry, storing in localStorage) with a one-line fix for each and a correct minimal example.'
      },
      {
        id: 'learn-hash',
        title: 'Hashing vs encryption vs encoding',
        titleAr: 'الفرق بين التشفير والهاش والترميز',
        prompt:
          'Explain the difference between hashing, encryption and encoding with an everyday example for each, and tell me which one to use for passwords, files and URLs.'
      }
    ]
  }
];
