const labels: Record<string, string> = {
  ABUSE_OR_THREATS: "Abuse or threats",
  PRIVATE_INFORMATION: "Private information",
  SPAM_OR_PROMOTION: "Spam or promotion",
  UNRELATED_CONTENT: "Possibly unrelated content",
  BOOKING_NOT_VERIFIED: "Completed booking not verified",
  MEDIA_REQUIRES_REVIEW: "Media needs manual review",
  MULTIPLE_REVIEWS_SHORT_TIME: "Multiple reviews in a short time",
  FIRST_REVIEW: "First review (previous rule)",
  LOW_RATING: "Low rating (previous rule)",
  VERY_SHORT_TEXT: "Short review (previous rule)",
  LINK_DETECTED: "Link detected",
  PHONE_NUMBER_DETECTED: "Phone number detected",
};

export function reviewFlagLabels(flagReasons?: string[], legacyReason?: string) {
  if (flagReasons?.length) return flagReasons.map((code) => labels[code] ?? code);
  if (!legacyReason) return [];
  return legacyReason.split(",").map((code) => code.trim()).map((code) => labels[code] ?? code);
}
