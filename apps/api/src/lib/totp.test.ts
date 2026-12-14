import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildTotpUri, generateTotpSecret, verifyTotp } from './totp.js';

describe('TOTP (RFC 6238)', () => {
  it('generates a valid base32 secret and otpauth URI', () => {
    const secret = generateTotpSecret();
    assert.match(secret, /^[A-Z2-7]+$/);
    assert.ok(secret.length >= 16);

    const uri = buildTotpUri(secret, 'owner@nimbus.local');
    assert.ok(uri.startsWith('otpauth://totp/NIMBUS%3Aowner%40nimbus.local'));
    assert.ok(uri.includes(`secret=${secret}`));
  });

  it('rejects malformed tokens', () => {
    const secret = generateTotpSecret();
    assert.equal(verifyTotp(secret, 'abc'), false);
    assert.equal(verifyTotp(secret, '12345'), false);
  });
});
