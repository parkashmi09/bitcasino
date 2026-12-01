import { describe, expect, it } from 'vitest';
import { isNewAccount } from './affiliateJoin';
import { tagOf } from './analytics';
import { pushAppId } from './onesignal';

describe('tagOf', () => {
  it('answers a script only for a known variant with a valid id', () => {
    expect(tagOf({ variant: 'gtm', config: { containerId: 'GTM-ABC1234' } })?.src).toBe('https://www.googletagmanager.com/gtm.js?id=GTM-ABC1234');
    expect(tagOf({ variant: 'gtag', config: { measurementId: 'G-ABC1234567' } })?.src).toBe('https://www.googletagmanager.com/gtag/js?id=G-ABC1234567');
    expect(tagOf({ variant: 'gtm', config: { containerId: 'GTM-ABC&x=1' } })).toBeNull();
    expect(tagOf({ variant: 'gtm', config: { measurementId: 'G-ABC1234567' } })).toBeNull();
    expect(tagOf({ variant: 'toString', config: {} })).toBeNull();
    expect(tagOf(null)).toBeNull();
  });
});

describe('pushAppId', () => {
  it('needs the onesignal variant and a whole App ID', () => {
    const appId = '00000000-0000-0000-0000-000000000000';
    expect(pushAppId({ variant: 'onesignal', config: { appId } })).toBe(appId);
    expect(pushAppId({ variant: 'fcm', config: { appId } })).toBeNull();
    expect(pushAppId({ variant: 'onesignal', config: {} })).toBeNull();
    expect(pushAppId(null)).toBeNull();
  });
});

describe('isNewAccount', () => {
  it('is true only for an account made minutes ago', () => {
    const now = Date.parse('2026-12-01T12:00:00Z');
    expect(isNewAccount({ created: '2026-12-01T11:58:00Z' }, now)).toBe(true);
    expect(isNewAccount({ created: '2026-11-01T11:58:00Z' }, now)).toBe(false);
    expect(isNewAccount({}, now)).toBe(false);
    expect(isNewAccount(null, now)).toBe(false);
  });
});
