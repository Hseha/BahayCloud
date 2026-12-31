const SECRET_PATTERNS: Array<{ pattern: RegExp; replace: string }> = [
  {
    pattern:
      /((?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key)\s*[:=]\s*['"])([^'"\s]{3,})(['"])/gi,
    replace: '$1[REDACTED]$3',
  },
  {
    pattern: /(\b(?:mysql|mariadb|postgres(?:ql)?|mongodb(?:\+srv)?):\/\/[^:/\s]+:)([^@\s]+)(@)/gi,
    replace: '$1[REDACTED]$3',
  },
  {
    pattern: /(-----BEGIN [A-Z ]*PRIVATE KEY-----)[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----)/g,
    replace: '$1[REDACTED]$2',
  },
  {
    pattern:
      /\b(?:AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9]{16,})\b/g,
    replace: '[REDACTED]',
  },
];

export function redactSecretText(input: string): string {
  let output = input;
  for (const { pattern, replace } of SECRET_PATTERNS) {
    output = output.replace(pattern, replace);
  }
  return output;
}

export function containsLikelySecretValue(input: string): boolean {
  return redactSecretText(input) !== input;
}
