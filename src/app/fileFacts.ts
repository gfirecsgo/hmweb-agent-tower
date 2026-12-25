/** Facts about a file, read from its own text, and the wrapping that makes its preview harmless. */
const MAX_HOSTS = 5;

export function formatBytes(n: number, locale: 'en' | 'pt-BR'): string {
  const kb = n / 1024;
  if (kb < 1) return `${n} bytes`;
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: kb < 10 ? 1 : 0 }).format(kb)} KB`;
}

/** Script tags, inline handlers and javascript: addresses. */
export const runsScripts = (text: string) => /<script\b|\son[a-z]+\s*=\s*["']|javascript:/i.test(text);

/** Machines named in the text by a full address. */
export function outsideHosts(text: string): string[] {
  const hosts = new Set<string>();
  for (const m of text.matchAll(/(?:https?:)?\/\/((?:[a-z0-9-]+\.)+[a-z]{2,})(?=[:/"'\s)?#<]|$)/gi)) hosts.add(m[1].toLowerCase());
  // The address of the SVG vocabulary is a name, nothing is loaded from it.
  hosts.delete('www.w3.org');
  const all = [...hosts];
  return all.length > MAX_HOSTS ? [...all.slice(0, MAX_HOSTS), `+${all.length - MAX_HOSTS}`] : all;
}

const POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; form-action 'none'; base-uri 'none'";
/** First in the document, so the policy is on before anything of the page is read. */
export const isolated = (html: string) => `<!doctype html><meta http-equiv="Content-Security-Policy" content="${POLICY}">${html}`;
