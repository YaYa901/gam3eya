import { createClient } from '@libsql/client';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes, randomInt, createHash } from 'node:crypto';
import { migrate } from './migrations.js';

const now = () => new Date().toISOString();

export const newPublicId = () => randomBytes(8).toString('hex');

// حروف واضحة من غير 0/O و1/I عشان الكود يتقرا من الشاشة بسهولة
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export function inviteCode(length = 7) {
  let out = '';
  for (let i = 0; i < length; i += 1) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}

export function addMonths(month, count) {
  const [year, mon] = String(month).split('-').map(Number);
  const total = year * 12 + (mon - 1) + count;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

export function drawProof({ circleId, drawnAt, memberSet, order, slots, amountEgp }) {
  const payload = [
    `circle:${circleId}`,
    `drawn_at:${drawnAt}`,
    `members:${memberSet.join(',')}`,
    `order:${order.join(',')}`,
    `slots:${slots}`,
    `amount:${amountEgp}`,
  ].join('|');
  return createHash('sha256').update(payload).digest('hex');
}

export async function openDb({ url, authToken, log } = {}) {
  const target = url ?? process.env.DATABASE_URL ?? 'file:data/gam3eya.db';
  if (target.startsWith('file:')) {
    const path = target.slice('file:'.length);
    if (path && !path.startsWith(':memory:')) mkdirSync(dirname(path), { recursive: true });
  }
  const client = createClient({ url: target, authToken: authToken ?? process.env.TURSO_AUTH_TOKEN });
  await migrate(client, { log });
  return client;
}

// المستخدمين ------------------------------------------------------------

export async function createUser(client, { name, email, passwordHash }) {
  await client.execute({
    sql: 'INSERT INTO users (public_id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)',
    args: [newPublicId(), name, email, passwordHash, now()],
  });
  return findUserByEmail(client, email);
}

export async function findUserByEmail(client, email) {
  const result = await client.execute({ sql: 'SELECT * FROM users WHERE email = ?', args: [email] });
  return result.rows[0] ?? null;
}

export async function findUserById(client, id) {
  const result = await client.execute({ sql: 'SELECT * FROM users WHERE id = ?', args: [id] });
  return result.rows[0] ?? null;
}

export async function deleteUser(client, id) {
  await client.execute({ sql: 'DELETE FROM users WHERE id = ?', args: [id] });
}

// الجلسات ---------------------------------------------------------------

export async function createSession(client, userId, token, ttlDays = 30) {
  const expires = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000).toISOString();
  await client.execute({
    sql: 'INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    args: [token, userId, now(), expires],
  });
}

export const findSessionUser = (client, token) =>
  client
    .execute({
      sql: `SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id
            WHERE sessions.token = ? AND sessions.expires_at > ?`,
      args: [token, now()],
    })
    .then((result) => result.rows[0] ?? null);

export async function deleteSession(client, token) {
  await client.execute({ sql: 'DELETE FROM sessions WHERE token = ?', args: [token] });
}

export async function purgeExpiredSessions(client) {
  await client.execute({ sql: 'DELETE FROM sessions WHERE expires_at <= ?', args: [now()] });
}

// الجمعيات --------------------------------------------------------------

export async function findCircleById(client, id) {
  const result = await client.execute({ sql: 'SELECT * FROM circles WHERE id = ?', args: [id] });
  return result.rows[0] ?? null;
}

export async function findCircleByCode(client, code) {
  const result = await client.execute({
    sql: 'SELECT * FROM circles WHERE invite_code = ?',
    args: [String(code ?? '').toUpperCase()],
  });
  return result.rows[0] ?? null;
}

export async function createCircle(client, { ownerId, name, amountEgp, slots, startMonth, note }) {
  let code = inviteCode();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const clash = await client.execute({ sql: 'SELECT 1 FROM circles WHERE invite_code = ?', args: [code] });
    if (clash.rows.length === 0) break;
    code = inviteCode();
  }
  const tx = await client.transaction('write');
  try {
    const inserted = await tx.execute({
      sql: `INSERT INTO circles (invite_code, name, amount_egp, slots, start_month, note, owner_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [code, name, amountEgp, slots, startMonth, note, ownerId, now()],
    });
    const circleId = Number(inserted.lastInsertRowid);
    await tx.execute({
      sql: "INSERT INTO memberships (circle_id, user_id, role, joined_at) VALUES (?, ?, 'owner', ?)",
      args: [circleId, ownerId, now()],
    });
    await tx.commit();
    return findCircleById(client, circleId);
  } catch (error) {
    await tx.rollback();
    throw error;
  }
}

export async function listMyCircles(client, userId) {
  const result = await client.execute({
    sql: `SELECT c.*, m.role AS my_role, m.payout_round AS my_round,
                 (SELECT COUNT(*) FROM memberships x WHERE x.circle_id = c.id) AS member_count,
                 (SELECT COUNT(*) FROM rounds r WHERE r.circle_id = c.id) AS round_count
          FROM circles c
          JOIN memberships m ON m.circle_id = c.id AND m.user_id = ?
          ORDER BY CASE c.status WHEN 'active' THEN 0 WHEN 'forming' THEN 1 ELSE 2 END, c.created_at DESC`,
    args: [userId],
  });
  return result.rows;
}

export async function membersOf(client, circleId) {
  const result = await client.execute({
    sql: `SELECT m.user_id, m.role, m.payout_round, m.joined_at, u.name, u.public_id
          FROM memberships m JOIN users u ON u.id = m.user_id
          WHERE m.circle_id = ?
          ORDER BY COALESCE(m.payout_round, 999), m.joined_at`,
    args: [circleId],
  });
  return result.rows;
}

export async function membershipOf(client, circleId, userId) {
  const result = await client.execute({
    sql: 'SELECT * FROM memberships WHERE circle_id = ? AND user_id = ?',
    args: [circleId, userId],
  });
  return result.rows[0] ?? null;
}

export async function joinByCode(client, { code, userId }) {
  const circle = await findCircleByCode(client, code);
  if (!circle) return { error: 'not_found' };
  if (circle.status !== 'forming') return { error: 'closed' };
  const existing = await membershipOf(client, circle.id, userId);
  if (existing) return { error: 'already_member', circle };
  const members = await membersOf(client, circle.id);
  if (members.length >= circle.slots) return { error: 'full', circle };
  await client.execute({
    sql: "INSERT INTO memberships (circle_id, user_id, role, joined_at) VALUES (?, ?, 'member', ?)",
    args: [circle.id, userId, now()],
  });
  return { circle: await findCircleById(client, circle.id) };
}

export async function leaveCircle(client, { circleId, userId }) {
  const circle = await findCircleById(client, circleId);
  if (!circle) return { error: 'not_found' };
  if (circle.status !== 'forming') return { error: 'locked' };
  const membership = await membershipOf(client, circleId, userId);
  if (!membership) return { error: 'not_member' };
  if (membership.role === 'owner') return { error: 'owner_cannot_leave' };
  await client.execute({
    sql: 'DELETE FROM memberships WHERE circle_id = ? AND user_id = ?',
    args: [circleId, userId],
  });
  return { ok: true };
}

// السحب: القرعة اللي بتحدد مين بياخد الدور الأول ومين بعده
export async function drawCircle(client, { circleId, actorId }) {
  const circle = await findCircleById(client, circleId);
  if (!circle) return { error: 'not_found' };
  if (circle.owner_id !== actorId) return { error: 'forbidden' };
  if (circle.status !== 'forming') return { error: 'already_drawn' };

  const members = await membersOf(client, circleId);
  if (members.length !== circle.slots) return { error: 'not_full', members: members.length };

  const memberSet = members.map((member) => Number(member.user_id)).sort((a, b) => a - b);
  const order = [...memberSet];
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }

  const drawnAt = now();
  const proof = drawProof({
    circleId: circle.id,
    drawnAt,
    memberSet,
    order,
    slots: circle.slots,
    amountEgp: circle.amount_egp,
  });

  const tx = await client.transaction('write');
  try {
    for (const [index, userId] of order.entries()) {
      const roundNo = index + 1;
      await tx.execute({
        sql: 'UPDATE memberships SET payout_round = ? WHERE circle_id = ? AND user_id = ?',
        args: [roundNo, circleId, userId],
      });
      const inserted = await tx.execute({
        sql: 'INSERT INTO rounds (circle_id, round_no, recipient_id, due_month, created_at) VALUES (?, ?, ?, ?, ?)',
        args: [circleId, roundNo, userId, addMonths(circle.start_month, index), drawnAt],
      });
      const roundId = Number(inserted.lastInsertRowid);
      for (const member of members) {
        await tx.execute({
          sql: 'INSERT INTO contributions (round_id, user_id, amount_egp) VALUES (?, ?, ?)',
          args: [roundId, member.user_id, circle.amount_egp],
        });
      }
    }
    await tx.execute({
      sql: `UPDATE circles SET status = 'active', drawn_at = ?, drawn_order = ?, member_set = ?, draw_proof = ?
            WHERE id = ?`,
      args: [drawnAt, order.join(','), memberSet.join(','), proof, circleId],
    });
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }

  return { circle: await findCircleById(client, circleId) };
}

// السجل: كل دورة بمين استلمها ومين دفع فيها
export async function circleDetail(client, circleId) {
  const circle = await findCircleById(client, circleId);
  if (!circle) return null;
  const members = await membersOf(client, circleId);
  const roundsResult = await client.execute({
    sql: `SELECT r.*, u.name AS recipient_name FROM rounds r JOIN users u ON u.id = r.recipient_id
          WHERE r.circle_id = ? ORDER BY r.round_no`,
    args: [circleId],
  });
  const contributionsResult = await client.execute({
    sql: `SELECT c.*, u.name AS user_name FROM contributions c
          JOIN users u ON u.id = c.user_id
          JOIN rounds r ON r.id = c.round_id
          WHERE r.circle_id = ? ORDER BY c.id`,
    args: [circleId],
  });
  const byRound = new Map();
  for (const row of contributionsResult.rows) {
    if (!byRound.has(row.round_id)) byRound.set(row.round_id, []);
    byRound.get(row.round_id).push(row);
  }
  const rounds = roundsResult.rows.map((round) => ({
    ...round,
    contributions: byRound.get(round.id) ?? [],
  }));
  const allContributions = contributionsResult.rows;
  const confirmed = allContributions.filter((row) => row.confirmed_at).length;
  const currentRound =
    rounds.find((round) => round.contributions.some((row) => !row.confirmed_at)) ?? null;
  return {
    circle,
    members,
    rounds,
    currentRound,
    stats: {
      totalContributions: allContributions.length,
      confirmedContributions: confirmed,
      potEgp: circle.amount_egp * circle.slots,
    },
  };
}

export async function contributionWithContext(client, contributionId) {
  const result = await client.execute({
    sql: `SELECT c.*, r.circle_id, r.round_no, r.recipient_id, ci.status AS circle_status, ci.owner_id
          FROM contributions c
          JOIN rounds r ON r.id = c.round_id
          JOIN circles ci ON ci.id = r.circle_id
          WHERE c.id = ?`,
    args: [contributionId],
  });
  return result.rows[0] ?? null;
}

export async function claimContribution(client, { contributionId, userId }) {
  const row = await contributionWithContext(client, contributionId);
  if (!row) return { error: 'not_found' };
  if (Number(row.user_id) !== Number(userId)) return { error: 'forbidden' };
  if (row.circle_status !== 'active') return { error: 'not_active' };
  if (row.confirmed_at) return { error: 'already_confirmed' };
  await client.execute({
    sql: 'UPDATE contributions SET claimed_at = COALESCE(claimed_at, ?) WHERE id = ?',
    args: [now(), contributionId],
  });
  return { ok: true };
}

export async function confirmContribution(client, { contributionId, userId }) {
  const row = await contributionWithContext(client, contributionId);
  if (!row) return { error: 'not_found' };
  const isRecipient = Number(row.recipient_id) === Number(userId);
  const isOwner = Number(row.owner_id) === Number(userId);
  if (!isRecipient && !isOwner) return { error: 'forbidden' };
  if (row.circle_status !== 'active') return { error: 'not_active' };
  if (!row.claimed_at) return { error: 'not_claimed' };
  if (row.confirmed_at) return { error: 'already_confirmed' };
  await client.execute({
    sql: 'UPDATE contributions SET confirmed_at = ? WHERE id = ?',
    args: [now(), contributionId],
  });
  return { ok: true };
}

export async function closeCircle(client, { circleId, actorId }) {
  const circle = await findCircleById(client, circleId);
  if (!circle) return { error: 'not_found' };
  if (circle.owner_id !== actorId) return { error: 'forbidden' };
  if (circle.status !== 'active') return { error: 'not_active' };
  const pending = await client.execute({
    sql: `SELECT COUNT(*) AS pending FROM contributions c JOIN rounds r ON r.id = c.round_id
          WHERE r.circle_id = ? AND c.confirmed_at IS NULL`,
    args: [circleId],
  });
  if (Number(pending.rows[0].pending) > 0) return { error: 'pending_contributions' };
  await client.execute({ sql: "UPDATE circles SET status = 'closed' WHERE id = ?", args: [circleId] });
  return { ok: true };
}

export async function drawRecord(client, circle) {
  if (!circle || !circle.draw_proof) return null;
  const memberSet = String(circle.member_set ?? '').split(',').filter(Boolean).map(Number);
  const order = String(circle.drawn_order ?? '').split(',').filter(Boolean).map(Number);
  const recomputed = drawProof({
    circleId: circle.id,
    drawnAt: circle.drawn_at,
    memberSet,
    order,
    slots: circle.slots,
    amountEgp: circle.amount_egp,
  });
  const members = await membersOf(client, circle.id);
  const byRound = [...members]
    .filter((member) => member.payout_round != null)
    .sort((a, b) => a.payout_round - b.payout_round)
    .map((member) => Number(member.user_id));
  return {
    drawnAt: circle.drawn_at,
    proof: circle.draw_proof,
    recomputed,
    matches: recomputed === circle.draw_proof,
    orderMatchesMembers: byRound.length === order.length && byRound.every((id, i) => id === order[i]),
    memberSet,
    order,
    members,
  };
}
