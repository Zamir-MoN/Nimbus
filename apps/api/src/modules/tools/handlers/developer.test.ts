import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  runBase64Codec,
  runHashGenerator,
  runJsonFormatter,
  runJwtInspector,
  runRegexTester,
  runTimestampConverter,
  runUrlCodec,
  runUuidGenerator,
} from './developer.js';

describe('Developer Tool Handlers', () => {
  it('formats and validates JSON', () => {
    const res = runJsonFormatter({ text: '{"a":1,"b":[2,3]}', mode: 'format', indent: 2 });
    assert.equal(res.valid, true);
    assert.ok(res.formatted?.includes('\n'));

    const bad = runJsonFormatter({ text: '{bad}' });
    assert.equal(bad.valid, false);
  });

  it('encodes and decodes Base64', () => {
    const enc = runBase64Codec({ text: 'NIMBUS', action: 'encode' });
    assert.equal(enc.output, 'TklNQlVT');
    const dec = runBase64Codec({ text: 'TklNQlVT', action: 'decode' });
    assert.equal(dec.output, 'NIMBUS');
  });

  it('encodes and decodes URLs', () => {
    const enc = runUrlCodec({ text: 'hello world?', action: 'encode' });
    assert.equal(enc.output, 'hello%20world%3F');
    const dec = runUrlCodec({ text: 'hello%20world%3F', action: 'decode' });
    assert.equal(dec.output, 'hello world?');
  });

  it('computes hashes', () => {
    const res = runHashGenerator({ text: 'nimbus' });
    assert.equal(res.sha256.length, 64);
    assert.equal(res.sha512.length, 128);
  });

  it('inspects JWT payloads', () => {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(JSON.stringify({ sub: 'user-1', iat: 1700000000 })).toString('base64url');
    const token = `${header}.${payload}.sig`;
    const res = runJwtInspector({ token });
    assert.equal(res.header.alg, 'HS256');
    assert.equal(res.payload.sub, 'user-1');
    assert.equal(res.signaturePresent, true);
  });

  it('generates UUIDs', () => {
    const res = runUuidGenerator({ count: 3 });
    assert.equal(res.uuids.length, 3);
  });

  it('converts timestamps', () => {
    const res = runTimestampConverter({ value: '1700000000' });
    assert.equal(res.unixSeconds, 1700000000);
    assert.ok(res.iso8601.startsWith('2023-11-14'));
  });

  it('tests regex patterns', () => {
    const res = runRegexTester({ pattern: '\\d+', flags: 'g', text: 'a1 b22 c333' });
    assert.equal(res.matchCount, 3);
  });
});
