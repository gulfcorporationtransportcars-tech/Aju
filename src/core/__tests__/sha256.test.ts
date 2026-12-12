import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hashSecret, sha256 } from '../lib/sha256';

describe('sha256', () => {
  it('matches the FIPS 180-4 test vectors', () => {
    expect(sha256('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('matches node:crypto for arbitrary UTF-8 input (incl. Arabic, multi-block)', () => {
    const samples = ['درواس الحديثة ش م م', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'x'.repeat(1000), 'OMR 1,234.500 ر.ع.'];
    for (const sample of samples) {
      expect(sha256(sample)).toBe(createHash('sha256').update(sample, 'utf8').digest('hex'));
    }
  });

  it('salts and stretches secrets', () => {
    expect(hashSecret('secret', 'a')).not.toBe(hashSecret('secret', 'b'));
    expect(hashSecret('secret', 'a')).toBe(hashSecret('secret', 'a'));
    expect(hashSecret('secret', 'a', 1)).toBe(sha256('a:secret'));
  });
});
