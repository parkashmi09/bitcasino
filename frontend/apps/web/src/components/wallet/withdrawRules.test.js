import { describe, expect, it } from 'vitest';
import { fiatDestinationReady, forfeitNotice, isAddressShape, limitLines, manualDepositFields, requirementLines, savedFor } from './withdrawRules';

describe('requirementLines', () => {
  it('is empty when nothing blocks or nothing was read', () => {
    expect(requirementLines(null)).toEqual([]);
    expect(requirementLines({ ok: true, missing: [] })).toEqual([]);
  });

  it('names each missing requirement', () => {
    const lines = requirementLines({ ok: false, missing: ['kyc', 'wager', 'daily'], wager: { remaining: '12.5', currency: 'USD' } });
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/KYC/);
    expect(lines[1]).toBe('Wager 12.5 USD more before withdrawing.');
    expect(lines[2]).toMatch(/today/);
  });

  it('drops bonus-only wagering when a forfeit is allowed, and counts what is left after it', () => {
    const wager = { remaining: '30', remainingAfterForfeit: '0', currency: 'USD' };
    expect(requirementLines({ ok: false, missing: ['wager'], bonusForfeitAllowed: true, wager })).toEqual([]);
    expect(requirementLines({ ok: false, missing: ['wager'], bonusForfeitAllowed: true, wager: { ...wager, remainingAfterForfeit: '20' } })).toEqual([
      'Wager 20 USD more before withdrawing.',
    ]);
    expect(requirementLines({ ok: false, missing: ['wager'], bonusForfeitAllowed: false, wager: { ...wager, remainingAfterForfeit: '30' } })).toHaveLength(1);
  });
});

describe('limitLines / forfeitNotice', () => {
  it('shows what is left of the cap and the daily limit', () => {
    expect(limitLines(null)).toEqual([]);
    expect(
      limitLines({ cap: { enabled: true, remaining: '40', currency: 'USDT' }, dailyLimit: { enabled: true, remaining: '5', limit: '10', currency: 'USDT' } }),
    ).toEqual(['Withdrawal cap: 40 USDT left to withdraw.', 'Daily limit: 5 of 10 USDT left today.']);
    expect(limitLines({ cap: { enabled: false }, dailyLimit: { enabled: true, remaining: null } })).toEqual([]);
  });

  it('lists the bonuses lost, only when a forfeit is required and allowed', () => {
    const wager = { bonus: { bonuses: [{ amount: '10', currency: 'USDT' }, { amount: '5', currency: 'INR' }] } };
    expect(forfeitNotice({ bonusForfeitRequired: true, bonusForfeitAllowed: true, wager })).toBe('10 USDT, 5 INR');
    expect(forfeitNotice({ bonusForfeitRequired: false, bonusForfeitAllowed: true, wager })).toBeNull();
    expect(forfeitNotice(null)).toBeNull();
  });
});

describe('savedFor', () => {
  const rows = [
    { id: '1', currency: 'USDT', network: 'TRC20', address: 'Tabc' },
    { id: '2', currency: 'usdt', network: 'ERC20', address: '0xabc' },
    { id: '3', currency: 'BTC', network: null, address: 'bc1q' },
  ];
  it('keeps the coin, and the network when one is chosen', () => {
    expect(savedFor(rows, 'USDT').map((r) => r.id)).toEqual(['1', '2']);
    expect(savedFor(rows, 'USDT', 'trc20').map((r) => r.id)).toEqual(['1']);
    expect(savedFor(rows, 'BTC', 'BTC').map((r) => r.id)).toEqual(['3']);
  });
  it('leaves out an address that is not usable yet', () => {
    const now = Date.parse('2026-11-23T12:00:00Z');
    const fresh = [
      { id: 'a', currency: 'BTC', address: 'bc1a', activeAt: '2026-11-24T00:00:00Z' },
      { id: 'b', currency: 'BTC', address: 'bc1b', activeAt: '2026-11-22T00:00:00Z' },
    ];
    expect(savedFor(fresh, 'BTC', null, now).map((r) => r.id)).toEqual(['b']);
    expect(savedFor(undefined, 'BTC')).toEqual([]);
  });
});

describe('isAddressShape', () => {
  it('follows the backend validator', () => {
    expect(isAddressShape('TXyz1234')).toBe(true);
    expect(isAddressShape('abc')).toBe(false);
    expect(isAddressShape('has space')).toBe(false);
  });
});

describe('manualDepositFields', () => {
  it('sends only declared, non-empty destination fields', () => {
    const fields = manualDepositFields({
      amount: '500',
      currency: 'inr',
      reference: ' UTR123 ',
      account: { id: 7, upiId: 'house@upi', bankName: '', hasQrImage: true, minAmount: 100 },
    });
    expect(fields).toEqual({ amount: '500', currency: 'INR', transactionId: 'UTR123', upiId: 'house@upi' });
  });
});

describe('fiatDestinationReady', () => {
  const blank = { method: 'upi', holder: '', upiId: '', bankName: '', accountNumber: '', ifsc: '' };
  it('needs the holder and a UPI id for INR UPI', () => {
    expect(fiatDestinationReady({ ...blank, upiId: 'a@b' }, 'INR')).toBe(false);
    expect(fiatDestinationReady({ ...blank, holder: 'A', upiId: 'ab@bank' }, 'INR')).toBe(true);
    expect(fiatDestinationReady({ ...blank, holder: 'A', upiId: 'a@b' }, 'PKR')).toBe(false);
  });
  it('needs bank name, account number and IFSC for a bank payout', () => {
    const bank = { ...blank, method: 'bank', holder: 'A', bankName: 'SBI', accountNumber: '123' };
    expect(fiatDestinationReady(bank, 'INR')).toBe(false);
    expect(fiatDestinationReady({ ...bank, ifsc: 'SBIN0000001' }, 'PKR')).toBe(true);
  });
  it('holds INR to the backend formats: UPI name@bank, account 6-20 digits, IFSC like SBIN0001234', () => {
    const bank = { ...blank, method: 'bank', holder: 'A', bankName: 'SBI', accountNumber: '123456', ifsc: 'sbin0001234' };
    expect(fiatDestinationReady(bank, 'INR')).toBe(true);
    expect(fiatDestinationReady({ ...bank, accountNumber: '12345' }, 'INR')).toBe(false);
    expect(fiatDestinationReady({ ...bank, ifsc: 'SBIN1001234' }, 'INR')).toBe(false);
    expect(fiatDestinationReady({ ...blank, holder: 'A', upiId: 'nobank' }, 'INR')).toBe(false);
  });
});
