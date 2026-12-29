// Secrets by their shape: private keys and access tokens. No file, message
// or pushed commit may hold one, in any checkout; unlike the private
// patterns this needs no file outside the repository. A finding names the
// place and the kind, never the value.

const KINDS = [
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY( BLOCK)?-----/],
  ["minisign key", /minisign (encrypted )?[s]ecret key|\bRW(RTY0Iy|QAAEIy)[A-Za-z0-9+/]{100,}/],
  ["GitHub token", /\b(gh[oprsu]_[A-Za-z0-9]{36,}|github_pat_\w{60,})/],
  ["npm token", /\bnpm_[A-Za-z0-9]{36}\b/],
  ["API key", /\bsk-[A-Za-z0-9_-]{32,}/],
  ["AWS access key", /\b(AKIA|ASIA)[A-Z0-9]{16}\b/],
  ["Google API key", /\bAIza[\w-]{35}/],
  ["Slack token", /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/],
  ["password in a URL", /\bhttps?:\/\/[^\s/:@]+:[^\s/@]+@/],
];

/**
 * @param {string} text
 * @param {string} where
 * @returns {string[]}
 */
export function findSecrets(text, where) {
  return text
    .split(/\r?\n/)
    .flatMap((line, i) =>
      KINDS.filter(([, re]) => re.test(line)).map(([kind]) => `${where}:${i + 1}: a ${kind}`),
    );
}
