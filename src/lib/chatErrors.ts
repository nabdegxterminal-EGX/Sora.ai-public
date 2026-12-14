// Turns whatever a provider or the network said into words a person can act on.
// The raw text still matters for debugging, so it stays in the console, not on the screen.

export interface HumanError {
  title: string;
  body: string;
  retry: boolean;
}

export function humanError(raw: string, isAr: boolean): HumanError {
  const text = String(raw || '');
  const t = text.toLowerCase();

  // A key that is missing, rejected or not configured: nothing the person did wrong.
  if (/api[_ -]?key|not configured|unauthorized|invalid.?key|401|403|permission/.test(t)) {
    return {
      title: isAr ? 'الموديل مش متاح دلوقتي' : 'The model is not available right now',
      body: isAr
        ? 'الخدمة اللي بتولّد الردود مش متظبطة على السيرفر. جرّب تاني بعد شوية، أو اختار موديل تاني.'
        : 'The reply service is not set up on the server right now. Try again shortly, or pick another model.',
      retry: true,
    };
  }
  if (/429|rate.?limit|too many|quota|exceeded/.test(t)) {
    return {
      title: isAr ? 'الخدمة مزنوقة شوية' : 'The service is busy',
      body: isAr ? 'في طلبات كتير دلوقتي. استنى ثانية وجرّب تاني.' : 'Too many requests right now. Wait a moment and try again.',
      retry: true,
    };
  }
  if (/timeout|timed out|abort|network|failed to fetch|offline|econn|socket/.test(t)) {
    return {
      title: isAr ? 'الاتصال قطع' : 'The connection dropped',
      body: isAr ? 'الرد وقف في النص. اتأكد من النت وجرّب تاني.' : 'The reply stopped halfway. Check your connection and try again.',
      retry: true,
    };
  }
  if (/safety|blocked|policy|content.?filter|refus/.test(t)) {
    return {
      title: isAr ? 'مش قادر أرد على ده' : 'I cannot answer that one',
      body: isAr ? 'الطلب اترفض من ناحية سياسة المحتوى. جرّب تصيغه بطريقة تانية.' : 'The request was refused by the content policy. Try wording it differently.',
      retry: false,
    };
  }
  return {
    title: isAr ? 'حصلت مشكلة' : 'Something went wrong',
    body: isAr ? 'مقدرتش أكمّل الرد. جرّب تاني.' : 'I could not finish that reply. Try again.',
    retry: true,
  };
}
