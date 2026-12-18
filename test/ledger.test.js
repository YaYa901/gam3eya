import test from 'node:test';
import assert from 'node:assert/strict';
import { addMonths, drawProof, inviteCode } from '../src/db.js';
import { monthLabel, renderLedger, renderDrawRecord, money } from '../public/ledger.js';

test('الشهور بتتزاد صح عبر السنة', () => {
  assert.equal(addMonths('2026-11', 1), '2026-12');
  assert.equal(addMonths('2026-12', 1), '2027-01');
  assert.equal(addMonths('2026-12', 13), '2028-01');
  assert.equal(monthLabel('2027-03'), 'مارس 2027');
});

test('كود الدعوة من حروف واضحة ومن غير تشابه', () => {
  for (let i = 0; i < 50; i += 1) {
    const code = inviteCode();
    assert.equal(code.length, 7);
    assert.match(code, /^[2-9A-HJ-NP-Z]{7}$/);
  }
});

test('بصمة السحب بتتغير لو الترتيب أو الوقت اتغير', () => {
  const base = { circleId: 1, drawnAt: '2026-12-18T10:00:00.000Z', memberSet: [1, 2, 3], order: [2, 1, 3], slots: 3, amountEgp: 1000 };
  const first = drawProof(base);
  assert.equal(first, drawProof({ ...base }));
  assert.notEqual(first, drawProof({ ...base, order: [1, 2, 3] }));
  assert.notEqual(first, drawProof({ ...base, drawnAt: '2026-12-18T10:00:01.000Z' }));
  assert.notEqual(first, drawProof({ ...base, memberSet: [1, 2, 3, 4] }));
  assert.match(first, /^[a-f0-9]{64}$/);
});

test('الدفتر بيرسم أزرار الدفع والتأكيد للأشخاص الصح', () => {
  const detail = {
    currentRound: { id: 10 },
    rounds: [
      {
        id: 10,
        round_no: 1,
        due_month: '2027-01',
        recipient_id: 2,
        recipient_name: 'هند',
        contributions: [
          { id: 100, user_id: 1, user_name: 'أحمد', amount_egp: 500, claimed_at: '2026-12-18T10:00:00.000Z', confirmed_at: null },
          { id: 101, user_id: 2, user_name: 'هند', amount_egp: 500, claimed_at: null, confirmed_at: null },
        ],
      },
    ],
  };
  const asRecipient = renderLedger(detail, { id: 2, role: 'member' });
  assert.match(asRecipient, /data-action="confirm" data-contribution="100"/);
  assert.match(asRecipient, /data-action="claim" data-contribution="101"/);
  assert.doesNotMatch(asRecipient, /data-action="claim" data-contribution="100"/);

  const asOwner = renderLedger(detail, { id: 3, role: 'owner' });
  assert.match(asOwner, /data-action="confirm" data-contribution="100"/);
  assert.doesNotMatch(asOwner, /data-action="claim"/);

  const asOther = renderLedger(detail, { id: 9, role: 'member' });
  assert.doesNotMatch(asOther, /data-action/);
});

test('سجل القرعة بيقول مطابق لما البصمة تتحقق', () => {
  const record = {
    drawnAt: '2026-12-18T10:00:00.000Z',
    proof: 'a'.repeat(64),
    matches: true,
    orderMatchesMembers: true,
    memberSet: [1, 2],
    order: [2, 1],
    members: [
      { user_id: 1, name: 'أحمد' },
      { user_id: 2, name: 'هند' },
    ],
  };
  const html = renderDrawRecord(record, '2027-01');
  assert.match(html, /السجل مطابق للبصمة/);
  assert.match(html, /فبراير 2027/);
  const broken = renderDrawRecord({ ...record, matches: false }, '2027-01');
  assert.match(broken, /السجل مش مطابق/);
});

test('المبالغ بتظهر بالجنيه المصري', () => {
  assert.equal(money(1500), '1,500 ج.م');
});
