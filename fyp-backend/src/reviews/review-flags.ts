const textRules = [
  ['ABUSE_OR_THREATS', /\b(?:kill yourself|i (?:will|'ll) (?:kill|hurt) you|go die|fuck you|madarchod|behenchod|bhenchod)\b/i],
  ['PRIVATE_INFORMATION', /(?:\+92|0092|0)3\d{2}[\s-]?\d{7}\b|\b\d{5}-\d{7}-\d\b|(?:\+1[\s.-]?)?(?:\(\d{3}\)|\b\d{3})[\s.-]\d{3}[\s.-]\d{4}\b|\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]){11,30}\b|\b(?:home address|bank account|account number|cnic)\s*[:#]\s*\S+/i],
  ['SPAM_OR_PROMOTION', /(?:https?:\/\/|www\.)\S+|\b(?:use (?:my|our) (?:referral|promo) code|buy followers)\b/i],
  ['UNRELATED_CONTENT', /\b(?:unrelated to (?:this|the) (?:booking|service)|never booked (?:this|the) (?:vendor|service))\b/i],
] as const;

export function reviewTextFlags(text: string): string[] {
  const normalizedText = text.normalize('NFKC').replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
  return textRules
    .filter(([, pattern]) => pattern.test(normalizedText))
    .map(([code]) => code);
}
