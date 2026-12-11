/**
 * @file SHA-256 + hash-chained audit log (AURA format).
 *
 * Pure synchronous SHA-256 (FIPS 180-4) so the chain works identically in
 * the browser and in `node scripts/check.mjs`, with no async WebCrypto.
 * Each entry hashes its own contents plus the previous entry's hash, so
 * editing any earlier entry breaks every hash after it.
 */

// SHA-256 round constants (first 32 bits of the cube roots of the primes).
const K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
];

/** @param {number} x @param {number} n */
function rotr(x, n) {
  return (x >>> n) | (x << (32 - n));
}

/**
 * SHA-256 hex digest of a UTF-8 string.
 * @param {string} message
 * @returns {string}
 */
export function sha256(message) {
  const bytes = new TextEncoder().encode(message);
  const bitLen = bytes.length * 8;
  // Padding: 0x80, zeroes, then the 64-bit big-endian bit length.
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 4, bitLen >>> 0);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000));

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Array(64).fill(0);
  for (let block = 0; block < paddedLen; block += 64) {
    for (let t = 0; t < 16; t += 1) {
      w[t] = view.getUint32(block + t * 4);
    }
    for (let t = 16; t < 64; t += 1) {
      const s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
      const s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
    }
    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;
    for (let t = 0; t < 64; t += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + (K[t] ?? 0) + w[t]) | 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) | 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) | 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) | 0;
    }
    h0 = (h0 + a) | 0;
    h1 = (h1 + b) | 0;
    h2 = (h2 + c) | 0;
    h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0;
    h5 = (h5 + f) | 0;
    h6 = (h6 + g) | 0;
    h7 = (h7 + h) | 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => (v >>> 0).toString(16).padStart(8, '0'))
    .join('');
}

/**
 * @typedef {Object} AuditEntry
 * @property {number} seq
 * @property {string} timestamp ISO timestamp, deterministic in the seed log
 * @property {string} actor
 * @property {string} action
 * @property {string} details
 * @property {string} prevHash 'GENESIS' for the first entry
 * @property {string} hash
 */

/**
 * Hash one entry's contents (everything except `hash` itself).
 * @param {Omit<AuditEntry, 'hash'>} entry
 */
export function hashEntry(entry) {
  return sha256(
    JSON.stringify({
      seq: entry.seq,
      timestamp: entry.timestamp,
      actor: entry.actor,
      action: entry.action,
      details: entry.details,
      prevHash: entry.prevHash
    })
  );
}

/**
 * Append an entry to a log, returning a NEW array (the input is untouched).
 * @param {AuditEntry[]} log
 * @param {{ actor: string, action: string, details: string, timestamp?: string }} event
 * @returns {AuditEntry[]}
 */
export function appendAuditEntry(log, event) {
  const prev = log.length > 0 ? log[log.length - 1] : undefined;
  const seq = log.length + 1;
  const timestamp =
    event.timestamp ?? new Date(Date.UTC(2026, 11, 1, 9, 0, 0) + seq * 60000).toISOString();
  const base = {
    seq,
    timestamp,
    actor: event.actor,
    action: event.action,
    details: event.details,
    prevHash: prev ? prev.hash : 'GENESIS'
  };
  return [...log, { ...base, hash: hashEntry(base) }];
}

/**
 * Build the seed audit log for a mistake log: data load, one profile
 * computation per student, and the two flagged patterns.
 * @param {{ totalMistakes: number, studentCount: number }} summary
 * @param {{ studentId: string, name: string, totalMistakes: number, totalMarksLost: number }[]} profiles
 * @returns {AuditEntry[]}
 */
export function buildAuditLog(summary, profiles) {
  let log = appendAuditEntry([], {
    actor: 'system',
    action: 'DATA_LOADED',
    details: `Seeded ${summary.totalMistakes} simulated mistakes for ${summary.studentCount} students (deterministic demo data).`,
    timestamp: '2026-11-30T09:00:00.000Z'
  });
  for (const p of profiles) {
    log = appendAuditEntry(log, {
      actor: 'engine',
      action: 'PROFILE_COMPUTED',
      details: `${p.name} (${p.studentId}): ${p.totalMistakes} mistakes, ${p.totalMarksLost} marks lost.`,
      timestamp: '2026-11-30T09:01:00.000Z'
    });
  }
  log = appendAuditEntry(log, {
    actor: 'engine',
    action: 'PATTERN_FLAGGED',
    details: 'Aarav Sharma (S01): repeating conceptual errors in Algebra.',
    timestamp: '2026-11-30T09:02:00.000Z'
  });
  log = appendAuditEntry(log, {
    actor: 'engine',
    action: 'PATTERN_FLAGGED',
    details: 'Diya Patel (S02): careless sign errors under time pressure in Algebra.',
    timestamp: '2026-11-30T09:03:00.000Z'
  });
  return log;
}

/**
 * Verify a whole chain: every hash recomputes and every prevHash links.
 * @param {AuditEntry[]} log
 * @returns {{ intact: boolean, reason: string, checked: number }}
 */
export function verifyChain(log) {
  for (let i = 0; i < log.length; i += 1) {
    const entry = log[i];
    if (!entry) return { intact: false, reason: `Missing entry #${i + 1}`, checked: i };
    const prevEntry = i === 0 ? undefined : log[i - 1];
    if (i > 0 && !prevEntry) {
      return { intact: false, reason: `Missing entry #${i}`, checked: i };
    }
    const expectedPrev = prevEntry ? prevEntry.hash : 'GENESIS';
    if (entry.prevHash !== expectedPrev) {
      return {
        intact: false,
        reason: `Entry #${entry.seq} prevHash does not match entry #${i}`,
        checked: i
      };
    }
    const { hash, ...rest } = entry;
    if (hashEntry(rest) !== hash) {
      return { intact: false, reason: `Entry #${entry.seq} hash does not recompute`, checked: i };
    }
  }
  return { intact: true, reason: '', checked: log.length };
}
