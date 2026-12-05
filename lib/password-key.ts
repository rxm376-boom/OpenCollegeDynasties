// The browser stretches a password before it leaves the device (lib/auth-api.mjs stores a salted
// hash of the result). PBKDF2-SHA256 with 600,000 rounds, salted by the username, takes a moment
// on a phone, and every guess against a copied database costs the same.
export const PASSWORD_ROUNDS = 600_000;
export const MIN_PASSWORD = 8;

export async function passwordKey(username: string, password: string): Promise<string> {
  const enc = new TextEncoder(),
    base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
      'deriveBits',
    ]),
    bits = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        hash: 'SHA-256',
        salt: enc.encode('college-dynasties:' + username.trim().toLowerCase()),
        iterations: PASSWORD_ROUNDS,
      },
      base,
      256,
    );
  return [...new Uint8Array(bits)].map((n) => n.toString(16).padStart(2, '0')).join('');
}
