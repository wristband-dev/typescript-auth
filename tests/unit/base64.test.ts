import { describe, expect, it } from 'vitest';

import { Base64 } from '../../src/crypto/base64';

const bytes = (...values: number[]) => new Uint8Array(values);

describe('Base64', () => {
  describe('encode', () => {
    // RFC 4648 §10 test vectors.
    it.each([
      ['', ''],
      ['f', 'Zg=='],
      ['fo', 'Zm8='],
      ['foo', 'Zm9v'],
      ['foob', 'Zm9vYg=='],
      ['fooba', 'Zm9vYmE='],
      ['foobar', 'Zm9vYmFy'],
    ])('encodes %j as %j', (input, expected) => {
      expect(Base64.encode(new TextEncoder().encode(input))).toBe(expected);
    });

    it('uses the standard alphabet with + and /', () => {
      expect(Base64.encode(bytes(0xfb, 0xff, 0xbf))).toBe('+/+/');
    });

    it('encodes inputs larger than one chunk', () => {
      const large = new Uint8Array(0x8000 * 3 + 5).map((_, i) => i % 256);
      expect(Base64.urlDecode(Base64.encode(large))).toEqual(large);
    });
  });

  describe('encodeStr', () => {
    it('encodes a string as UTF-8', () => {
      expect(Base64.encodeStr('client-id:client-secret')).toBe('Y2xpZW50LWlkOmNsaWVudC1zZWNyZXQ=');
      expect(Base64.encodeStr('é')).toBe('w6k=');
    });
  });

  describe('urlEncode', () => {
    it('uses - and _ and drops the padding', () => {
      expect(Base64.urlEncode(bytes(0xfb, 0xff, 0xbf))).toBe('-_-_');
      expect(Base64.urlEncode(new TextEncoder().encode('f'))).toBe('Zg');
      expect(Base64.urlEncode(new TextEncoder().encode('fo'))).toBe('Zm8');
    });
  });

  describe('urlDecode', () => {
    it('decodes unpadded base64url', () => {
      expect(Base64.urlDecode('-_-_')).toEqual(bytes(0xfb, 0xff, 0xbf));
      expect(new TextDecoder().decode(Base64.urlDecode('Zg'))).toBe('f');
      expect(new TextDecoder().decode(Base64.urlDecode('Zm8'))).toBe('fo');
    });

    it('decodes padded input', () => {
      expect(new TextDecoder().decode(Base64.urlDecode('Zg=='))).toBe('f');
    });

    it('round-trips every byte value', () => {
      const all = new Uint8Array(256).map((_, i) => i);
      expect(Base64.urlDecode(Base64.urlEncode(all))).toEqual(all);
    });

    it.each(['a', 'ab$d', 'Zg=x'])('throws for invalid input %j', (value) => {
      expect(() => Base64.urlDecode(value)).toThrow();
    });
  });
});
