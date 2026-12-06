import { webcrypto } from 'node:crypto';
import { beforeEach, vi } from 'vitest';

if (!globalThis.crypto?.subtle) {
  globalThis.crypto = webcrypto;
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});
