/** Obvious credentials never reach the screen, the file or another employee, even if someone pastes one. */
const KINDS = {
  private_key: '-----BEGIN [A-Z ]*PRIVATE KEY-----[\\s\\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)',
  ai: '\\bsk-[\\w-]{16,}',
  github: '\\b(?:gh[pousr]_\\w{20,}|github_pat_\\w{20,})',
  aws: '\\bAKIA[0-9A-Z]{16}',
  slack: '\\bxox[abprs]-[\\w-]{10,}',
  google: '\\bAIza[\\w-]{30,}',
  jwt: '\\beyJ[\\w-]{10,}\\.[\\w-]{10,}\\.[\\w-]{10,}',
} as const;
export type SecretKind = keyof typeof KINDS;
const SECRET_RE = new RegExp(Object.entries(KINDS).map(([k, re]) => `(?<${k}>${re})`).join('|'), 'g');

export const redact = (s: string) => s.replace(SECRET_RE, '[segredo removido]');

/** Where the credentials are and of what kind. Never the value. */
export function secretsIn(s: string): { kind: SecretKind; line: number }[] {
  return [...s.matchAll(SECRET_RE)].slice(0, 20).map((m) => ({
    kind: Object.entries(m.groups!).find(([, v]) => v !== undefined)![0] as SecretKind,
    line: s.slice(0, m.index).split('\n').length,
  }));
}
