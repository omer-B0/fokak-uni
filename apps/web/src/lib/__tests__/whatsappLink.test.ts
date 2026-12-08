import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { whatsappDigits, whatsappLink } from '@fokak/shared';
import { describe, expect, it } from 'vitest';

// contact.whatsapp is typed into the admin by hand (owner, 2026-10-05: support WhatsApp 01011010197). Typed the local
// way it used to become wa.me/01011010197, which WhatsApp cannot open — wa.me needs the country code.
describe('a WhatsApp number becomes a link that opens', () => {
  it('gives an Egyptian local mobile number its +20, however it is typed', () => {
    expect(whatsappLink('01011010197')).toBe('https://wa.me/201011010197');
    expect(whatsappLink('010 1101 0197')).toBe('https://wa.me/201011010197');
    expect(whatsappLink('+20 101 101 0197')).toBe('https://wa.me/201011010197');
    expect(whatsappLink('00201011010197')).toBe('https://wa.me/201011010197');
    expect(whatsappDigits('+201011010197')).toBe('201011010197');
  });

  it('leaves a non-Egyptian international number as typed', () => {
    expect(whatsappLink('+44 7700 900123')).toBe('https://wa.me/447700900123');
  });

  it('is the ONLY place a wa.me link is built', () => {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          if (name !== '__tests__') walk(path);
        } else if (/\.tsx?$/.test(name) && readFileSync(path, 'utf-8').includes('wa.me/')) offenders.push(path);
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});
