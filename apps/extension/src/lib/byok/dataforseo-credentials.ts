/**
 * Cleans up DataForSEO credentials as people paste them: stray spaces and
 * line breaks, surrounding quotes, and the ready-made Base64 token
 * (`login:password`, with or without a `Basic ` prefix) that the DataForSEO
 * dashboard and docs show next to the API login and API password.
 */
export interface DataForSeoCredentials {
  login: string;
  password: string;
}

function clean(value: string): string {
  const trimmed = value.trim();
  const quoted = /^(["'`])(.*)\1$/s.exec(trimmed);
  return (quoted?.[2] ?? trimmed).trim();
}

/** `login:password` held in a Base64 token, or null when the text is not one. */
function fromToken(value: string): DataForSeoCredentials | null {
  const token = value.replace(/^basic\s+/i, '');
  if (token.length < 8 || token.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(token)) {
    return null;
  }
  let decoded: string;
  try {
    const bin = atob(token);
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(
      Uint8Array.from(bin, (c) => c.charCodeAt(0)),
    );
  } catch {
    return null;
  }
  const at = decoded.indexOf(':');
  if (at <= 0 || at === decoded.length - 1) return null;
  const login = decoded.slice(0, at);
  const password = decoded.slice(at + 1);
  // Only when it clearly reads as credentials: an e-mail login, printable text.
  if (!/^[^\s@:]+@[^\s@:]+\.[^\s@:]+$/.test(login) || !/^[\x21-\x7e]+$/.test(password)) return null;
  return { login, password };
}

export function normalizeDataForSeoCredentials(
  rawLogin: string,
  rawPassword: string,
): DataForSeoCredentials {
  const login = clean(rawLogin);
  const password = clean(rawPassword);
  // The whole token pasted into either field.
  const token = fromToken(password) ?? fromToken(login);
  if (token && (login === '' || login === token.login || fromToken(login) !== null)) return token;
  if (token && password !== '' && fromToken(password) !== null) {
    // Token in the password field next to a different login: trust the token's
    // password only when the logins agree, otherwise keep what was typed.
    return token.login.toLowerCase() === login.toLowerCase() ? token : { login, password };
  }
  return { login, password };
}
