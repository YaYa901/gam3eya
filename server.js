import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as store from './src/db.js';
import {
  hashPassword,
  verifyPassword,
  newToken,
  parseCookies,
  sessionCookie,
  clearCookie,
  validateSignup,
} from './src/auth.js';
import {
  landingPage,
  authPage,
  dashboardPage,
  circlePage,
  privacyPage,
  notFoundPage,
} from './src/views.js';

const here = dirname(fileURLToPath(import.meta.url));

function limiter({ limit = 60, windowMs = 60_000 } = {}) {
  const buckets = new Map();
  return (req, res, next) => {
    const key = req.ip || 'unknown';
    const stamp = Date.now();
    const bucket = buckets.get(key);
    if (!bucket || stamp - bucket.start > windowMs) {
      buckets.set(key, { start: stamp, count: 1 });
      return next();
    }
    bucket.count += 1;
    if (bucket.count > limit) {
      if (req.originalUrl.startsWith('/api/')) {
        res.status(429).json({ ok: false, error: 'rate_limited', message: 'حاول تاني بعد شوية.' });
      } else {
        res.status(429).type('text').send('حاول تاني بعد شوية.');
      }
      return;
    }
    next();
  };
}

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export function validateCircleInput({ name, amountEgp, slots, startMonth, note }) {
  const errors = [];
  const cleanName = String(name ?? '').trim();
  if (cleanName.length < 2) errors.push('اسم الجمعية لازم يكون حرفين على الأقل.');
  if (cleanName.length > 60) errors.push('اسم الجمعية طويل أوي.');
  const amount = Number(amountEgp);
  if (!Number.isInteger(amount) || amount < 50 || amount > 100000) {
    errors.push('الاشتراك الشهري لازم يكون رقم صحيح بين 50 و100,000 جنيه.');
  }
  const slotCount = Number(slots);
  if (!Number.isInteger(slotCount) || slotCount < 3 || slotCount > 24) {
    errors.push('عدد الأعضاء لازم يكون بين 3 و24.');
  }
  const month = String(startMonth ?? '');
  if (!MONTH_PATTERN.test(month)) errors.push('اختار شهر البداية.');
  const cleanNote = String(note ?? '').trim();
  if (cleanNote.length > 160) errors.push('الملاحظة طويلة أوي.');
  return {
    errors,
    value: { name: cleanName, amountEgp: amount, slots: slotCount, startMonth: month, note: cleanNote },
  };
}

export async function createApp(options = {}) {
  const db = await store.openDb({ url: options.dbUrl, authToken: options.dbToken, log: options.log });
  const limits = { signup: 15, login: 20, join: 30, api: 240, ...(options.limits ?? {}) };
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.urlencoded({ extended: false, limit: '64kb' }));
  app.use(express.json({ limit: '32kb' }));
  app.use(express.static(join(here, 'public'), { maxAge: '1h' }));

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    if (process.env.NODE_ENV === 'production') {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
    );
    next();
  });

  app.use(async (req, res, next) => {
    try {
      const cookies = parseCookies(req.headers.cookie || '');
      req.sessionToken = cookies.sid;
      req.user = cookies.sid ? await store.findSessionUser(db, cookies.sid) : null;
      const existing = /^[a-f0-9]{64}$/.test(cookies.csrf || '') ? cookies.csrf : '';
      req.csrfToken = existing || newToken();
      if (!existing) {
        res.append('Set-Cookie', `csrf=${req.csrfToken}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400`);
      }
      next();
    } catch (error) {
      next(error);
    }
  });

  const sameToken = (a, b) => {
    const left = Buffer.from(String(a ?? ''));
    const right = Buffer.from(String(b ?? ''));
    return left.length === right.length && timingSafeEqual(left, right);
  };

  // حماية كل الطلبات اللي بتغيّر حاجة: فورم بيبعت _csrf، والـ API بيبعت X-CSRF-Token
  app.use((req, res, next) => {
    if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return next();
    const sent = req.get('x-csrf-token') ?? req.body?._csrf;
    if (sameToken(sent, req.csrfToken)) return next();
    if (req.path.startsWith('/api/')) {
      res.status(403).json({ ok: false, error: 'csrf', message: 'الطلب مرفوض. حدّث الصفحة وجرب تاني.' });
      return;
    }
    res.status(403).type('html').send(
      notFoundPage({ user: req.user })
        .replace('الصفحة مش موجودة', 'الطلب مرفوض')
        .replace(
          'الرابط ده مش بيوصل لحاجة. <a href="/">ارجع للصفحة الرئيسية</a>.',
          'الفورم ده قديم أو مش من الصفحة نفسها. <a href="/">ارجع للصفحة الرئيسية</a>.'
        )
    );
  });

  const requireUser = (req, res, next) => {
    if (!req.user) {
      if (req.originalUrl.startsWith('/api/')) {
        res.status(401).json({ ok: false, error: 'unauthenticated', message: 'لازم تدخل الأول.' });
        return;
      }
      res.redirect(303, '/login');
      return;
    }
    next();
  };

  const withUser = (req) => ({ ...req.user, csrf: req.csrfToken });

  const signIn = async (res, userId) => {
    const token = newToken();
    await store.createSession(db, userId, token);
    res.setHeader('Set-Cookie', sessionCookie(token, { secure: process.env.NODE_ENV === 'production' }));
  };

  const viewerOf = (circle, userId) => ({
    id: Number(userId),
    role: Number(circle.owner_id) === Number(userId) ? 'owner' : 'member',
  });

  const apiDetail = async (circle, userId) => {
    const detail = await store.circleDetail(db, circle.id);
    const draw = circle.status === 'forming' ? null : await store.drawRecord(db, circle);
    return {
      ok: true,
      circle: {
        id: Number(circle.id),
        invite_code: circle.invite_code,
        name: circle.name,
        amount_egp: Number(circle.amount_egp),
        slots: Number(circle.slots),
        start_month: circle.start_month,
        note: circle.note,
        status: circle.status,
        owner_id: Number(circle.owner_id),
      },
      members: detail.members.map((member) => ({
        user_id: Number(member.user_id),
        name: member.name,
        role: member.role,
        payout_round: member.payout_round ? Number(member.payout_round) : null,
      })),
      rounds: detail.rounds.map((round) => ({
        id: Number(round.id),
        round_no: Number(round.round_no),
        due_month: round.due_month,
        recipient_id: Number(round.recipient_id),
        recipient_name: round.recipient_name,
        contributions: round.contributions.map((row) => ({
          id: Number(row.id),
          user_id: Number(row.user_id),
          user_name: row.user_name,
          amount_egp: Number(row.amount_egp),
          claimed_at: row.claimed_at,
          confirmed_at: row.confirmed_at,
        })),
      })),
      current_round: detail.currentRound ? { id: Number(detail.currentRound.id) } : null,
      stats: detail.stats,
      draw,
      viewer: viewerOf(circle, userId),
    };
  };

  // الصفحات العامة ------------------------------------------------------

  app.get('/', (req, res) => {
    res.type('html').send(landingPage({ user: req.user ? withUser(req) : null }));
  });

  app.get('/privacy', (req, res) => {
    res.type('html').send(privacyPage({ user: req.user ? withUser(req) : null }));
  });

  app.get('/healthz', (req, res) => res.json({ ok: true }));

  app.get('/signup', (req, res) => {
    if (req.user) return res.redirect(303, '/app');
    res.type('html').send(authPage({ mode: 'signup', csrf: req.csrfToken, user: null }));
  });

  app.post('/signup', limiter({ limit: limits.signup }), async (req, res, next) => {
    try {
      const { name, email, password } = req.body ?? {};
      const errors = validateSignup({ name, email, password });
      const cleanEmail = String(email ?? '').trim().toLowerCase();
      if (!errors.length && (await store.findUserByEmail(db, cleanEmail))) {
        errors.push('البريد ده مسجل عندنا بالفعل. جرّب تدخل.');
      }
      if (errors.length) {
        res.status(400).type('html').send(
          authPage({ mode: 'signup', csrf: req.csrfToken, errors, values: { name, email }, user: null })
        );
        return;
      }
      const user = await store.createUser(db, {
        name: String(name).trim(),
        email: cleanEmail,
        passwordHash: hashPassword(password),
      });
      await signIn(res, user.id);
      res.redirect(303, '/app');
    } catch (error) {
      next(error);
    }
  });

  app.get('/login', (req, res) => {
    if (req.user) return res.redirect(303, '/app');
    res.type('html').send(authPage({ mode: 'login', csrf: req.csrfToken, user: null }));
  });

  app.post('/login', limiter({ limit: limits.login }), async (req, res, next) => {
    try {
      const { email, password } = req.body ?? {};
      const cleanEmail = String(email ?? '').trim().toLowerCase();
      const user = await store.findUserByEmail(db, cleanEmail);
      if (!user || !verifyPassword(String(password ?? ''), user.password_hash)) {
        res.status(401).type('html').send(
          authPage({
            mode: 'login',
            csrf: req.csrfToken,
            errors: ['البريد أو كلمة المرور مش صح.'],
            values: { email },
            user: null,
          })
        );
        return;
      }
      await store.purgeExpiredSessions(db);
      await signIn(res, user.id);
      res.redirect(303, '/app');
    } catch (error) {
      next(error);
    }
  });

  app.post('/logout', async (req, res, next) => {
    try {
      if (req.sessionToken) await store.deleteSession(db, req.sessionToken);
      res.setHeader('Set-Cookie', clearCookie());
      res.redirect(303, '/');
    } catch (error) {
      next(error);
    }
  });

  // صفحات محتاجة حساب --------------------------------------------------

  app.get('/app', requireUser, async (req, res, next) => {
    try {
      const circles = await store.listMyCircles(db, req.user.id);
      res.type('html').send(
        dashboardPage({ user: withUser(req), circles, csrf: req.csrfToken })
      );
    } catch (error) {
      next(error);
    }
  });

  app.post('/account/delete', requireUser, async (req, res, next) => {
    try {
      const password = String(req.body?.password ?? '');
      if (!verifyPassword(password, req.user.password_hash)) {
        const circles = await store.listMyCircles(db, req.user.id);
        res.status(400).type('html').send(
          dashboardPage({
            user: withUser(req),
            circles,
            csrf: req.csrfToken,
            error: 'كلمة المرور مش صح، فالحساب ماتمسحش.',
          })
        );
        return;
      }
      await store.deleteUser(db, req.user.id);
      res.setHeader('Set-Cookie', clearCookie());
      res.redirect(303, '/');
    } catch (error) {
      next(error);
    }
  });

  app.get('/c/:code', requireUser, async (req, res, next) => {
    try {
      const circle = await store.findCircleByCode(db, req.params.code);
      if (!circle) {
        res.status(404).type('html').send(notFoundPage({ user: withUser(req) }));
        return;
      }
      const membership = await store.membershipOf(db, circle.id, req.user.id);
      if (!membership) {
        res.status(404).type('html').send(notFoundPage({ user: withUser(req) }));
        return;
      }
      const detail = await store.circleDetail(db, circle.id);
      const draw = circle.status === 'forming' ? null : await store.drawRecord(db, circle);
      res.type('html').send(circlePage({ user: withUser(req), detail, draw, csrf: req.csrfToken }));
    } catch (error) {
      next(error);
    }
  });

  // الـ API -------------------------------------------------------------

  const api = express.Router();
  api.use(limiter({ limit: limits.api }));

  api.get('/circles', requireUser, async (req, res, next) => {
    try {
      const circles = await store.listMyCircles(db, req.user.id);
      res.json({
        ok: true,
        circles: circles.map((circle) => ({
          inviteCode: circle.invite_code,
          name: circle.name,
          amountEgp: Number(circle.amount_egp),
          slots: Number(circle.slots),
          status: circle.status,
          memberCount: Number(circle.member_count),
          myRound: circle.my_round ? Number(circle.my_round) : null,
          role: circle.my_role,
        })),
      });
    } catch (error) {
      next(error);
    }
  });

  api.post('/circles', requireUser, async (req, res, next) => {
    try {
      const { errors, value } = validateCircleInput(req.body ?? {});
      if (errors.length) {
        res.status(400).json({ ok: false, error: 'invalid', message: errors[0], errors });
        return;
      }
      const circle = await store.createCircle(db, { ownerId: req.user.id, ...value });
      res.status(201).json({ ok: true, invite_code: circle.invite_code });
    } catch (error) {
      next(error);
    }
  });

  api.post('/circles/join', requireUser, limiter({ limit: limits.join }), async (req, res, next) => {
    try {
      const code = String(req.body?.code ?? '').trim().toUpperCase();
      if (!code) {
        res.status(400).json({ ok: false, error: 'invalid', message: 'اكتب كود الدعوة.' });
        return;
      }
      const result = await store.joinByCode(db, { code, userId: req.user.id });
      if (result.error === 'not_found') {
        res.status(404).json({ ok: false, error: 'not_found', message: 'الكود ده مش موجود.' });
        return;
      }
      if (result.error === 'full') {
        res.status(409).json({ ok: false, error: 'full', message: 'الجمعية مكتملة، مفيش مكان جديد.' });
        return;
      }
      if (result.error === 'closed') {
        res.status(409).json({ ok: false, error: 'closed', message: 'الجمعية دي بدأت خلاص، مينفعش تنضم بعد القرعة.' });
        return;
      }
      res.json({ ok: true, invite_code: result.circle.invite_code, already: result.error === 'already_member' });
    } catch (error) {
      next(error);
    }
  });

  const loadMemberCircle = async (req, res) => {
    const circle = await store.findCircleByCode(db, req.params.code);
    if (!circle) {
      res.status(404).json({ ok: false, error: 'not_found', message: 'الجمعية مش موجودة.' });
      return null;
    }
    const membership = await store.membershipOf(db, circle.id, req.user.id);
    if (!membership) {
      res.status(404).json({ ok: false, error: 'not_found', message: 'الجمعية مش موجودة.' });
      return null;
    }
    return circle;
  };

  api.get('/circles/:code', requireUser, async (req, res, next) => {
    try {
      const circle = await loadMemberCircle(req, res);
      if (!circle) return;
      res.json(await apiDetail(circle, req.user.id));
    } catch (error) {
      next(error);
    }
  });

  api.post('/circles/:code/draw', requireUser, async (req, res, next) => {
    try {
      const circle = await loadMemberCircle(req, res);
      if (!circle) return;
      const result = await store.drawCircle(db, { circleId: circle.id, actorId: req.user.id });
      if (result.error === 'forbidden') {
        res.status(403).json({ ok: false, error: 'forbidden', message: 'السحب من حق صاحب الجمعية بس.' });
        return;
      }
      if (result.error === 'already_drawn') {
        res.status(409).json({ ok: false, error: 'already_drawn', message: 'الجمعية اتسحبت خلاص.' });
        return;
      }
      if (result.error === 'not_full') {
        res.status(409).json({
          ok: false,
          error: 'not_full',
          message: `العدد لسه مكتملش: ${result.members} من ${circle.slots}.`,
        });
        return;
      }
      if (result.error) {
        res.status(400).json({ ok: false, error: result.error, message: 'مش عارف أسحب دلوقتي.' });
        return;
      }
      res.json(await apiDetail(result.circle, req.user.id));
    } catch (error) {
      next(error);
    }
  });

  const contributionAction = (handler) => async (req, res, next) => {
    try {
      const circle = await loadMemberCircle(req, res);
      if (!circle) return;
      const contributionId = Number(req.params.contributionId);
      if (!Number.isInteger(contributionId)) {
        res.status(400).json({ ok: false, error: 'invalid', message: 'سطر مش معروف.' });
        return;
      }
      const row = await store.contributionWithContext(db, contributionId);
      if (!row || Number(row.circle_id) !== Number(circle.id)) {
        res.status(404).json({ ok: false, error: 'not_found', message: 'السطر ده مش في الجمعية دي.' });
        return;
      }
      const result = await handler(contributionId, req.user.id);
      const messages = {
        forbidden: 'السطر ده مش بتاعك.',
        not_claimed: 'العضو لسه مقلش إنه دفع.',
        already_confirmed: 'السطر ده متأكد خلاص.',
        not_active: 'الجمعية مش شغالة دلوقتي.',
        not_found: 'السطر مش موجود.',
      };
      if (result.error) {
        res.status(result.error === 'forbidden' ? 403 : 409).json({
          ok: false,
          error: result.error,
          message: messages[result.error] ?? 'مش عارف أنفّذ الطلب.',
        });
        return;
      }
      res.json(await apiDetail(circle, req.user.id));
    } catch (error) {
      next(error);
    }
  };

  api.post(
    '/circles/:code/contributions/:contributionId/claim',
    requireUser,
    contributionAction((contributionId, userId) => store.claimContribution(db, { contributionId, userId }))
  );

  api.post(
    '/circles/:code/contributions/:contributionId/confirm',
    requireUser,
    contributionAction((contributionId, userId) => store.confirmContribution(db, { contributionId, userId }))
  );

  api.post('/circles/:code/close', requireUser, async (req, res, next) => {
    try {
      const circle = await loadMemberCircle(req, res);
      if (!circle) return;
      const result = await store.closeCircle(db, { circleId: circle.id, actorId: req.user.id });
      if (result.error === 'forbidden') {
        res.status(403).json({ ok: false, error: 'forbidden', message: 'القفل من حق صاحب الجمعية بس.' });
        return;
      }
      if (result.error === 'pending_contributions') {
        res.status(409).json({
          ok: false,
          error: 'pending',
          message: 'فيه اشتراكات لسه ماتأكدتش، اقفل بعد ما تتأكد كلها.',
        });
        return;
      }
      if (result.error) {
        res.status(409).json({ ok: false, error: result.error, message: 'مش عارف أقفل الجمعية دلوقتي.' });
        return;
      }
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  api.post('/circles/:code/leave', requireUser, async (req, res, next) => {
    try {
      const circle = await loadMemberCircle(req, res);
      if (!circle) return;
      const result = await store.leaveCircle(db, { circleId: circle.id, userId: req.user.id });
      if (result.error === 'locked') {
        res.status(409).json({ ok: false, error: 'locked', message: 'القرعة اتنفّذت، مينفعش تنسحب بعد كده.' });
        return;
      }
      if (result.error === 'owner_cannot_leave') {
        res.status(409).json({ ok: false, error: 'owner', message: 'صاحب الجمعية مينفعش ينسحب منها.' });
        return;
      }
      if (result.error) {
        res.status(400).json({ ok: false, error: result.error, message: 'مش عارف أنفّذ الانسحاب.' });
        return;
      }
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  app.use('/api', api);

  app.use((req, res) => {
    if (req.originalUrl.startsWith('/api/')) {
      res.status(404).json({ ok: false, error: 'not_found', message: 'المسار مش موجود.' });
      return;
    }
    res.status(404).type('html').send(notFoundPage({ user: req.user ? withUser(req) : null }));
  });

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (req.originalUrl.startsWith('/api/')) {
      res.status(500).json({ ok: false, error: 'server', message: 'حصل خطأ عندنا. جرّب تاني.' });
      return;
    }
    res.status(500).type('text').send('حصل خطأ عندنا. جرّب تاني.');
  });

  app.locals.db = db;
  return app;
}

if (process.env.NODE_ENV !== 'test' && process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 3000);
  const app = await createApp({});
  app.listen(port, () => {
    console.log(`جمعية شغالة على http://localhost:${port}`);
  });
}
