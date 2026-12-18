import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp, makeClient, signedUpClient } from './helpers.js';

let ctx;
let counter = 0;
const unique = () => {
  counter += 1;
  return `${Date.now()}-${counter}`;
};

before(async () => {
  ctx = await startApp();
});

after(async () => {
  await ctx.stop();
});

async function buildCircle({ slots = 3, amountEgp = 500, name = 'جمعية الشغل' } = {}) {
  const owner = await signedUpClient(ctx.base, 'صاحب الجمعية', `owner-${unique()}@example.com`);
  const created = await owner.api('/api/circles', {
    method: 'POST',
    body: { name, amountEgp, slots, startMonth: '2027-01' },
  });
  assert.equal(created.response.status, 201);
  const code = created.data.invite_code;
  const members = [];
  for (let index = 1; index < slots; index += 1) {
    const member = await signedUpClient(ctx.base, `عضو ${index}`, `member-${unique()}@example.com`);
    const joined = await member.api('/api/circles/join', { method: 'POST', body: { code } });
    assert.equal(joined.data.ok, true);
    members.push(member);
  }
  return { owner, code, members };
}

test('تسجيل حساب جديد بيفتح لوحة الجمعيات', async () => {
  const client = makeClient(ctx.base);
  await client.request('/');
  const response = await client.signup({ name: 'أحمد', email: `ahmed-${unique()}@example.com` });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), '/app');
  const page = await client.request('/app');
  assert.equal(page.status, 200);
  assert.match(await page.text(), /جمعياتك/);
});

test('البريد المكرر مرفوض بكلمة واضحة', async () => {
  const email = `dup-${unique()}@example.com`;
  const first = makeClient(ctx.base);
  await first.request('/');
  await first.signup({ name: 'سارة', email });
  const second = makeClient(ctx.base);
  await second.request('/');
  const response = await second.signup({ name: 'سارة تانية', email });
  assert.equal(response.status, 400);
  assert.match(await response.text(), /مسجل عندنا بالفعل/);
});

test('كلمة مرور قصيرة مرفوضة من السيرفر', async () => {
  const client = makeClient(ctx.base);
  await client.request('/');
  const response = await client.signup({ name: 'مصطفى', email: `short-${unique()}@example.com`, password: '123' });
  assert.equal(response.status, 400);
  assert.match(await response.text(), /8 حروف/);
});

test('إنشاء جمعية عبر الـ API بيطلع كود دعوة وبيتحقق من المدخلات', async () => {
  const owner = await signedUpClient(ctx.base, 'هند', `hind-${unique()}@example.com`);
  const bad = await owner.api('/api/circles', {
    method: 'POST',
    body: { name: 'ج', amountEgp: 10, slots: 99, startMonth: '2027-13' },
  });
  assert.equal(bad.response.status, 400);
  assert.equal(bad.data.ok, false);

  const good = await owner.api('/api/circles', {
    method: 'POST',
    body: { name: 'جمعية الكلية', amountEgp: 1000, slots: 4, startMonth: '2027-02', note: 'آخر الشهر' },
  });
  assert.equal(good.response.status, 201);
  assert.match(good.data.invite_code, /^[2-9A-HJ-NP-Z]{7}$/);

  const list = await owner.api('/api/circles');
  assert.equal(list.data.circles.length, 1);
  assert.equal(list.data.circles[0].memberCount, 1);
  assert.equal(list.data.circles[0].status, 'forming');
});

test('انضمام بكود، ورفض الانضمام لما العدد يكتمل', async () => {
  const { owner, code } = await buildCircle({ slots: 3 });
  const late = await signedUpClient(ctx.base, 'متأخر', `late-${unique()}@example.com`);
  const full = await late.api('/api/circles/join', { method: 'POST', body: { code } });
  assert.equal(full.response.status, 409);
  assert.match(full.data.message, /مكتملة/);

  const unknown = await late.api('/api/circles/join', { method: 'POST', body: { code: 'ZZZZZZZ' } });
  assert.equal(unknown.response.status, 404);

  const twice = await owner.api('/api/circles/join', { method: 'POST', body: { code } });
  assert.equal(twice.data.ok, true);
  assert.equal(twice.data.already, true);
});

test('اللي مش عضو مش بيشوف الجمعية ولا دفترها', async () => {
  const { code } = await buildCircle({ slots: 3 });
  const outsider = await signedUpClient(ctx.base, 'غريب', `outsider-${unique()}@example.com`);
  const api = await outsider.api(`/api/circles/${code}`);
  assert.equal(api.response.status, 404);
  const page = await outsider.request(`/c/${code}`);
  assert.equal(page.status, 404);
  const list = await outsider.api('/api/circles');
  assert.equal(list.data.circles.length, 0);
});

test('القرعة من حق صاحب الجمعية بس، ولازم العدد يكتمل', async () => {
  const partial = await signedUpClient(ctx.base, 'صاحب ناقص', `partial-${unique()}@example.com`);
  const created = await partial.api('/api/circles', {
    method: 'POST',
    body: { name: 'جمعية ناقصة', amountEgp: 300, slots: 4, startMonth: '2027-01' },
  });
  const notFull = await partial.api(`/api/circles/${created.data.invite_code}/draw`, { method: 'POST' });
  assert.equal(notFull.response.status, 409);
  assert.match(notFull.data.message, /مكتملش/);

  const { owner, code, members } = await buildCircle({ slots: 3 });
  const byMember = await members[0].api(`/api/circles/${code}/draw`, { method: 'POST' });
  assert.equal(byMember.response.status, 403);

  const drawn = await owner.api(`/api/circles/${code}/draw`, { method: 'POST' });
  assert.equal(drawn.response.status, 200);
  assert.equal(drawn.data.circle.status, 'active');
  const rounds = drawn.data.rounds;
  assert.equal(rounds.length, 3);
  assert.deepEqual(rounds.map((round) => round.round_no), [1, 2, 3]);
  assert.equal(new Set(rounds.map((round) => round.recipient_id)).size, 3);
  assert.deepEqual(
    rounds.map((round) => round.due_month),
    ['2027-01', '2027-02', '2027-03']
  );
  assert.equal(rounds[0].contributions.length, 3);

  const again = await owner.api(`/api/circles/${code}/draw`, { method: 'POST' });
  assert.equal(again.response.status, 409);
});

test('سجل القرعة بيتحفظ وبيقدر أي عضو يتأكد من البصمة', async () => {
  const { owner, code, members } = await buildCircle({ slots: 3 });
  await owner.api(`/api/circles/${code}/draw`, { method: 'POST' });
  const asMember = await members[0].api(`/api/circles/${code}`);
  const draw = asMember.data.draw;
  assert.equal(draw.matches, true);
  assert.equal(draw.orderMatchesMembers, true);
  assert.equal(draw.memberSet.length, 3);
  assert.equal(draw.order.length, 3);
  assert.match(draw.proof, /^[a-f0-9]{64}$/);
  assert.equal(draw.proof, draw.recomputed);
  assert.ok(draw.drawnAt);

  const page = await members[0].request(`/c/${code}`);
  const html = await page.text();
  assert.match(html, /السجل مطابق للبصمة/);
});

test('الإقرار بالدفع والتأكيد بالاستلام: كل واحد في حدوده', async () => {
  const { owner, code, members } = await buildCircle({ slots: 3 });
  const drawn = await owner.api(`/api/circles/${code}/draw`, { method: 'POST' });
  const round = drawn.data.rounds[0];
  const recipientId = round.recipient_id;
  const ownerId = drawn.data.circle.owner_id;
  const memberIds = drawn.data.members.map((member) => member.user_id);
  const clientById = new Map([[ownerId, owner]]);
  memberIds
    .filter((id) => id !== ownerId)
    .forEach((id, index) => clientById.set(id, members[index]));

  const recipient = clientById.get(recipientId);
  const thirdId = memberIds.find((id) => id !== recipientId && id !== ownerId);
  const third = clientById.get(thirdId);
  const thirdContribution = round.contributions.find((row) => row.user_id === thirdId);
  const recipientContribution = round.contributions.find((row) => row.user_id === recipientId);

  const wrongClaim = await owner.api(`/api/circles/${code}/contributions/${thirdContribution.id}/claim`, { method: 'POST' });
  assert.equal(wrongClaim.response.status, 403);

  const earlyConfirm = await recipient.api(`/api/circles/${code}/contributions/${thirdContribution.id}/confirm`, { method: 'POST' });
  assert.equal(earlyConfirm.response.status, 409);
  assert.match(earlyConfirm.data.message, /لسه مقلش/);

  const claim = await recipient.api(`/api/circles/${code}/contributions/${recipientContribution.id}/claim`, { method: 'POST' });
  assert.equal(claim.response.status, 200);
  const claimedRow = claim.data.rounds[0].contributions.find((row) => row.id === recipientContribution.id);
  assert.ok(claimedRow.claimed_at);
  assert.equal(claimedRow.confirmed_at, null);

  const thirdClaim = await third.api(`/api/circles/${code}/contributions/${thirdContribution.id}/claim`, { method: 'POST' });
  assert.equal(thirdClaim.response.status, 200);

  const confirmByThird = await third.api(`/api/circles/${code}/contributions/${thirdContribution.id}/confirm`, { method: 'POST' });
  assert.equal(confirmByThird.response.status, 403);

  const confirmByRecipient = await recipient.api(`/api/circles/${code}/contributions/${thirdContribution.id}/confirm`, { method: 'POST' });
  assert.equal(confirmByRecipient.response.status, 200);
  const confirmedRow = confirmByRecipient.data.rounds[0].contributions.find((row) => row.id === thirdContribution.id);
  assert.ok(confirmedRow.confirmed_at);

  const again = await recipient.api(`/api/circles/${code}/contributions/${thirdContribution.id}/confirm`, { method: 'POST' });
  assert.equal(again.response.status, 409);
});

test('قفل الجمعية بيستنى تأكيد كل الاشتراكات', async () => {
  const { owner, code } = await buildCircle({ slots: 3 });
  await owner.api(`/api/circles/${code}/draw`, { method: 'POST' });
  const early = await owner.api(`/api/circles/${code}/close`, { method: 'POST' });
  assert.equal(early.response.status, 409);
  assert.match(early.data.message, /ماتأكدتش/);
});

test('الـ API بيرفض الطلب من غير توكن CSRF', async () => {
  const client = await signedUpClient(ctx.base, 'بدون توكن', `nocsrf-${unique()}@example.com`);
  const response = await client.request('/api/circles', {
    method: 'POST',
    body: { name: 'جمعية', amountEgp: 500, slots: 3, startMonth: '2027-01' },
    headers: { 'content-type': 'application/json' },
  });
  assert.equal(response.status, 403);
  const data = await response.json();
  assert.equal(data.error, 'csrf');
});

test('الفورمات بترفض الطلب من غير توكن CSRF', async () => {
  const client = makeClient(ctx.base);
  await client.request('/');
  const response = await client.request('/signup', {
    method: 'POST',
    form: { name: 'حد', email: `noformcsrf-${unique()}@example.com`, password: 'password123' },
  });
  assert.equal(response.status, 403);
});

test('الـ API محتاج تسجيل دخول', async () => {
  const anonymous = makeClient(ctx.base);
  await anonymous.request('/');
  const response = await anonymous.request('/api/circles', { headers: { accept: 'application/json' } });
  assert.equal(response.status, 401);
});

test('اسم الجمعية بيتعرض كنص مش HTML', async () => {
  const owner = await signedUpClient(ctx.base, 'مخرب', `xss-${unique()}@example.com`);
  const created = await owner.api('/api/circles', {
    method: 'POST',
    body: { name: '<script>alert(1)</script>', amountEgp: 500, slots: 3, startMonth: '2027-01' },
  });
  const page = await owner.request(`/c/${created.data.invite_code}`);
  const html = await page.text();
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test('الانسحاب قبل القرعة مسموح للعضو، وممنوع بعدها', async () => {
  const { owner, code, members } = await buildCircle({ slots: 3 });
  const leave = await members[0].api(`/api/circles/${code}/leave`, { method: 'POST' });
  assert.equal(leave.response.status, 200);
  const afterLeave = await members[0].api(`/api/circles/${code}`);
  assert.equal(afterLeave.response.status, 404);

  const ownerLeave = await owner.api(`/api/circles/${code}/leave`, { method: 'POST' });
  assert.equal(ownerLeave.response.status, 409);

  const late = await signedUpClient(ctx.base, 'بديل', `replacement-${unique()}@example.com`);
  const rejoin = await late.api('/api/circles/join', { method: 'POST', body: { code } });
  assert.equal(rejoin.data.ok, true);
  await owner.api(`/api/circles/${code}/draw`, { method: 'POST' });
  const locked = await late.api(`/api/circles/${code}/leave`, { method: 'POST' });
  assert.equal(locked.response.status, 409);
});

test('كل عضو بيشوف جمعيته بس في اللوحة', async () => {
  const { owner, code } = await buildCircle({ slots: 3 });
  const stranger = await signedUpClient(ctx.base, 'بعيد', `far-${unique()}@example.com`);
  const strangerPage = await (await stranger.request('/app')).text();
  assert.doesNotMatch(strangerPage, new RegExp(`/c/${code}`));
  const ownerPage = await (await owner.request('/app')).text();
  assert.match(ownerPage, new RegExp(`/c/${code}`));
});
