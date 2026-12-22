// Chunked to avoid exceeding the max call stack size when spreading large arrays into fromCharCode().
const CHUNK_SIZE = 0x8000;

function toBinaryString(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK_SIZE));
  }
  return binary;
}

/**
 * Base64 (RFC 4648 §4) and base64url (RFC 4648 §5, unpadded) encoding using only Web APIs.
 *
 * @internal
 */
export const Base64 = {
  encode(bytes: Uint8Array): string {
    return btoa(toBinaryString(bytes));
  },

  encodeStr(str: string): string {
    return Base64.encode(new TextEncoder().encode(str));
  },

  urlEncode(bytes: Uint8Array): string {
    return Base64.encode(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },

  /** @throws {DOMException} If the input is not valid base64url. */
  urlDecode(value: string): Uint8Array {
    const standard = value.replace(/-/g, '+').replace(/_/g, '/');
    const binary = atob(standard.padEnd(standard.length + ((4 - (standard.length % 4)) % 4), '='));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  },
};
