// بيانات تجريبية للتشغيل المحلي بس. السكربت بيرفض يشتغل في الإنتاج
// عشان مفيش حسابات تجريبية تتحط على قاعدة بيانات حقيقية.
import { openDb, createUser, createCircle, joinByCode, drawCircle, claimContribution, confirmContribution, circleDetail } from '../src/db.js';
import { hashPassword } from '../src/auth.js';

if (process.env.NODE_ENV === 'production') {
  console.error('السكربت ده للتشغيل المحلي بس ومش بيشتغل في الإنتاج.');
  process.exit(1);
}

const password = hashPassword('password123');
const db = await openDb({ url: process.env.DATABASE_URL ?? 'file:data/gam3eya.db' });

const people = [
  { name: 'منى', email: 'mona@example.com' },
  { name: 'أحمد', email: 'ahmed@example.com' },
  { name: 'هند', email: 'hind@example.com' },
  { name: 'مصطفى', email: 'mostafa@example.com' },
  { name: 'سارة', email: 'sara@example.com' },
];

const users = {};
for (const person of people) {
  const existing = await db.execute({ sql: 'SELECT * FROM users WHERE email = ?', args: [person.email] });
  users[person.name] = existing.rows[0] ?? (await createUser(db, { ...person, passwordHash: password }));
}

// جمعية شغالة: 4 أعضاء، اتسحبت، والدورة الأولى نصها متأكد
const circle = await createCircle(db, {
  ownerId: users['منى'].id,
  name: 'جمعية الشغل',
  amountEgp: 1000,
  slots: 4,
  startMonth: '2027-01',
  note: 'بناخد آخر الشهر',
});
for (const name of ['أحمد', 'هند', 'مصطفى']) {
  await joinByCode(db, { code: circle.invite_code, userId: users[name].id });
}
await drawCircle(db, { circleId: circle.id, actorId: users['منى'].id });

const detail = await circleDetail(db, circle.id);
const firstRound = detail.rounds[0];
const rows = firstRound.contributions;
await claimContribution(db, { contributionId: rows[0].id, userId: rows[0].user_id });
await confirmContribution(db, { contributionId: rows[0].id, userId: firstRound.recipient_id });
await claimContribution(db, { contributionId: rows[1].id, userId: rows[1].user_id });

// جمعية لسه بتتجمّع
const forming = await createCircle(db, {
  ownerId: users['منى'].id,
  name: 'جمعية الكلية',
  amountEgp: 500,
  slots: 5,
  startMonth: '2027-03',
  note: 'للطلبة، آخر كل شهر',
});
for (const name of ['هند', 'سارة']) {
  await joinByCode(db, { code: forming.invite_code, userId: users[name].id });
}

console.log('اتعملت البيانات التجريبية.');
console.log(`دخول: ${people[0].email} / password123`);
console.log(`كود جمعية الشغل: ${circle.invite_code}`);
console.log(`كود جمعية الكلية: ${forming.invite_code}`);
