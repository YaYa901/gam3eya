import { esc, money, monthLabel, renderDrawRecord, renderLedger } from '../public/ledger.js';

const STATUS_LABEL = {
  forming: { label: 'بتتجمّع', className: 'is-forming' },
  active: { label: 'شغالة', className: 'is-active' },
  closed: { label: 'خلصت', className: 'is-closed' },
};

const csrfField = (csrf) => `<input type="hidden" name="_csrf" value="${esc(csrf)}">`;

function layout({ title, description, body, user = null, active = '', scripts = true, circle = '' }) {
  const link = (href, label, key) =>
    `<a class="nav-link${active === key ? ' is-active' : ''}" href="${href}">${label}</a>`;
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="#241f3a">
<meta name="csrf" content="${esc(user?.csrf ?? '')}">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%23241f3a'/%3E%3Ccircle cx='16' cy='16' r='7.5' fill='none' stroke='%23d9a441' stroke-width='2.4'/%3E%3C/svg%3E">
<link rel="stylesheet" href="/styles.css">
</head>
<body data-circle="${esc(circle)}">
<header class="site-header">
  <div class="wrap header-inner">
    <a class="brand" href="/">
      <span class="brand-mark">جمعية</span>
      <span class="brand-note">دفتر جمعية الشهر</span>
    </a>
    <nav class="nav">
      ${
        user
          ? `${link('/app', 'جمعياتي', 'app')}${link('/privacy', 'الخصوصية', 'privacy')}
             <form class="inline" method="post" action="/logout">${csrfField(user.csrf)}<button class="link-button" type="submit">خروج</button></form>`
          : `${link('/login', 'دخول', 'login')}${link('/signup', 'حساب جديد', 'signup')}`
      }
    </nav>
  </div>
</header>
<main class="wrap">
${body}
</main>
<footer class="site-footer">
  <div class="wrap footer-inner">
    <p class="small muted">جمعية دفتر حسابات، مش محفظة: بيسجّل مين دفع ومين استلم، ومش بيستلم فلوس ولا بيحتفظ ببيانات كروت.</p>
    <div class="footer-links small"><a href="/privacy">الخصوصية</a></div>
  </div>
</footer>
${scripts ? '<script type="module" src="/app.js"></script>' : ''}
</body>
</html>`;
}

// الصفحة الرئيسية -------------------------------------------------------

export function landingPage({ user = null } = {}) {
  const body = `
  <section class="hero">
    <div class="hero-copy">
      <p class="eyebrow">لجمعيات الشهر بين الأصحاب</p>
      <h1>الدور بيتسحب مرة واحدة، والدفتر يفضل مفتوح للكل</h1>
      <p class="lead">الجمعية بتقف دايمًا عند سؤال واحد: مين بياخد الشهر ده، ومين دفع فعلاً. «جمعية» بتسحب الترتيب بالقرعة قدام الأعضاء كلهم وبتحفظ سجلها، وبتسجّل كل دورة في دفتر واحد الكل شايفه.</p>
      <div class="hero-actions">
        <a class="button" href="/signup">ابدأ جمعيتك</a>
        <a class="button button-quiet" href="/login">عندي كود دعوة</a>
      </div>
      <p class="small muted">التطبيق بيسجّل، ومش بيمسك فلوس: مفيش تحويل، مفيش كروت، ومفيش أرصدة.</p>
    </div>
    <div class="mock">
      <div class="mock-head">
        <span class="mock-title">جمعية الشغل</span>
        <span class="chip is-active">شغالة</span>
      </div>
      <div class="mock-row"><span>الدورة 3</span><span class="muted">مارس 2027</span></div>
      <div class="mock-recipient">بتستلم: <strong>هند</strong></div>
      <ul class="mock-list">
        <li><span>أحمد</span><span class="chip is-confirmed">اتأكد الاستلام</span></li>
        <li><span>هند</span><span class="chip is-confirmed">اتأكد الاستلام</span></li>
        <li><span>مصطفى</span><span class="chip is-claimed">قال إنه دفع</span></li>
        <li><span>سارة</span><span class="chip is-due">لسه</span></li>
      </ul>
      <p class="mock-foot small muted">1,000 ج.م × 4 أعضاء</p>
    </div>
  </section>

  <section class="features">
    <article class="feature">
      <h2>قرعة بسجل</h2>
      <p>الترتيب بيتسحب لما العدد يكتمل، والسجل بيحفظ وقت السحب والأعضاء والترتيب وبصمة SHA-256. كل عضو يشوف السجل ويتأكد إن محدش غيّر الترتيب بعد كده.</p>
    </article>
    <article class="feature">
      <h2>دفتر بدل الكلام</h2>
      <p>كل دورة ليها شهر ومستلم، وكل عضو ليه سطر: لسه، قال إنه دفع، أو اتأكد الاستلام. اللي بيستلم هو اللي بيأكد، مش اللي دفع.</p>
    </article>
    <article class="feature">
      <h2>صلاحيات واضحة</h2>
      <p>صاحب الجمعية بيسحب وبيقفل، والمستلم بيأكد استلامه، وكل عضو بيشوف جمعيته بس. مفيش عضو بيقدر يعدّل سطر حد تاني.</p>
    </article>
  </section>

  <section class="honest">
    <h2>إيه اللي التطبيق مش بيعمله</h2>
    <p>مش بيستلم فلوس، ولا بيحوّل، ولا بيحتفظ بأرقام كروت. الدفع بيحصل بينكم براحتكم، كاش أو تحويل، والتطبيق بيسجّل اللي حصل بس. عشان كده مفيش أي حاجة مالية تتسرب منه.</p>
  </section>`;
  return layout({
    title: 'جمعية — دفتر جمعية الشهر مع قرعة مسجّلة',
    description: 'إدارة جمعية الشهر بين الأصحاب: قرعة تحدد الدور بسجل يتحقق منه كل الأعضاء، ودفتر اشتراكات يوضح مين دفع ومين استلم.',
    body,
    user,
  });
}

// التسجيل والدخول -------------------------------------------------------

export function authPage({ mode, csrf, errors = [], values = {}, user = null }) {
  const isSignup = mode === 'signup';
  const body = `
  <section class="auth">
    <div class="auth-card">
      <h1>${isSignup ? 'حساب جديد' : 'دخول'}</h1>
      <p class="muted">${isSignup ? 'الحساب بيربطك بجمعياتك: اللي إنت عضو فيها واللي إنت صاحبها.' : 'ادخل عشان تشوف جمعياتك ودفاترها.'}</p>
      ${errors.length ? `<ul class="errors">${errors.map((error) => `<li>${esc(error)}</li>`).join('')}</ul>` : ''}
      <form method="post" action="${isSignup ? '/signup' : '/login'}" class="stack">
        ${csrfField(csrf)}
        ${isSignup ? `<label class="field"><span>الاسم</span><input name="name" value="${esc(values.name ?? '')}" required maxlength="60" autocomplete="name"></label>` : ''}
        <label class="field"><span>البريد الإلكتروني</span><input type="email" name="email" value="${esc(values.email ?? '')}" required autocomplete="email"></label>
        <label class="field"><span>كلمة المرور</span><input type="password" name="password" required minlength="8" autocomplete="${isSignup ? 'new-password' : 'current-password'}"></label>
        <button class="button" type="submit">${isSignup ? 'إنشاء الحساب' : 'دخول'}</button>
      </form>
      <p class="small muted">${isSignup ? 'عندك حساب؟ <a href="/login">ادخل</a>' : 'مش عندك حساب؟ <a href="/signup">اعمل واحد</a>'}</p>
    </div>
  </section>`;
  return layout({
    title: isSignup ? 'حساب جديد — جمعية' : 'دخول — جمعية',
    description: 'الدخول لحسابك في جمعية.',
    body,
    user,
  });
}

// لوحة الجمعيات ---------------------------------------------------------

function circleCard(circle) {
  const status = STATUS_LABEL[circle.status] ?? STATUS_LABEL.forming;
  const mine = circle.my_round ? `دورك: ${circle.my_round}` : 'لسه مفيش قرعة';
  return `<a class="circle-card" href="/c/${esc(circle.invite_code)}">
    <div class="circle-card-head">
      <h3>${esc(circle.name)}</h3>
      <span class="chip ${status.className}">${status.label}</span>
    </div>
    <p class="small muted">${money(circle.amount_egp)} شهريًا · ${circle.member_count} من ${circle.slots} أعضاء</p>
    <p class="small">${mine}${circle.role === 'owner' ? ' · إنت صاحب الجمعية' : ''}</p>
  </a>`;
}

export function dashboardPage({ user, circles, csrf, notice = '', error = '' }) {
  const body = `
  <section class="dash">
    <header class="dash-head">
      <div>
        <p class="eyebrow">أهلًا ${esc(user.name)}</p>
        <h1>جمعياتك</h1>
      </div>
      <p class="muted small">${circles.length ? `${circles.length} جمعية` : 'لسه مفيش جمعيات على حسابك'}</p>
    </header>
    ${notice ? `<p class="notice">${esc(notice)}</p>` : ''}
    ${error ? `<p class="notice is-error">${esc(error)}</p>` : ''}

    <div class="dash-grid">
      <div class="panel">
        <h2>الجمعيات اللي إنت فيها</h2>
        ${
          circles.length
            ? `<div class="circle-list">${circles.map(circleCard).join('')}</div>`
            : '<p class="empty">ابدأ جمعية جديدة أو انضم بكود دعوة من صاحبها.</p>'
        }
      </div>

      <div class="side">
        <section class="panel">
          <h2>جمعية جديدة</h2>
          <form class="stack" data-api="/api/circles" data-method="POST" data-redirect="circle">
            <label class="field"><span>اسم الجمعية</span><input name="name" required maxlength="60" placeholder="جمعية الشغل"></label>
            <label class="field"><span>الاشتراك الشهري (ج.م)</span><input name="amountEgp" type="number" min="50" max="100000" step="50" value="1000" required></label>
            <label class="field"><span>عدد الأعضاء</span><input name="slots" type="number" min="3" max="24" value="6" required></label>
            <label class="field"><span>تبدأ من شهر</span><input name="startMonth" type="month" required></label>
            <label class="field"><span>ملاحظة (اختياري)</span><input name="note" maxlength="160" placeholder="بناخد آخر الشهر"></label>
            <button class="button" type="submit">اعمل الجمعية</button>
            <p class="small muted">بيتولّد كود دعوة تبعته للأعضاء. القرعة بتتنفّذ لما العدد يكتمل.</p>
          </form>
        </section>

        <section class="panel">
          <h2>انضم بكود</h2>
          <form class="stack" data-api="/api/circles/join" data-method="POST" data-redirect="circle">
            <label class="field"><span>كود الدعوة</span><input name="code" required maxlength="12" placeholder="A7K2M9Q" autocapitalize="characters"></label>
            <button class="button button-quiet" type="submit">انضم</button>
          </form>
        </section>
      </div>
    </div>
  </section>`;
  return layout({
    title: 'جمعياتي — جمعية',
    description: 'جمعياتك ودفاترها.',
    body,
    user,
    active: 'app',
  });
}

// صفحة الجمعية ----------------------------------------------------------

export function circlePage({ user, detail, draw, notice = '', error = '' }) {
  const { circle, members, rounds, currentRound, stats } = detail;
  const status = STATUS_LABEL[circle.status] ?? STATUS_LABEL.forming;
  const isOwner = Number(circle.owner_id) === Number(user.id);
  const viewer = { id: user.id, role: isOwner ? 'owner' : 'member' };
  const myMembership = members.find((member) => Number(member.user_id) === Number(user.id));
  const full = members.length === circle.slots;

  const invitePanel =
    circle.status === 'forming'
      ? `<section class="panel invite">
           <h2>كود الدعوة</h2>
           <p class="small muted">ابعت الكود ده للأعضاء. أول ما العدد يكتمل، صاحب الجمعية بيسحب الدور.</p>
           <div class="invite-row">
             <input id="invite-code" class="code-input" value="${esc(circle.invite_code)}" readonly>
             <button class="button button-small" type="button" data-copy="invite-code">انسخ</button>
           </div>
           <p class="small">${members.length} من ${circle.slots} انضموا${full ? ' — العدد اكتمل، جاهزة للقرعة' : ''}</p>
         </section>`
      : '';

  const drawPanel =
    circle.status === 'forming'
      ? `<section class="panel">
           <h2>القرعة</h2>
           ${renderDrawRecord(null)}
           ${
             isOwner && full
               ? `<form class="stack" data-api="/api/circles/${esc(circle.invite_code)}/draw" data-method="POST" data-reload="1">
                    <p class="small">العدد اكتمل. السحب بيحدد ترتيب الاستلام مرة واحدة، وبعد كده مفيش تغيير.</p>
                    <button class="button" type="submit">اسحب الدور دلوقتي</button>
                  </form>`
               : isOwner
                 ? `<p class="small muted">استنى لما العدد يكتمل عشان تسحب.</p>`
                 : `<p class="small muted">السحب بيتعمل من صاحب الجمعية لما العدد يكتمل.</p>`
           }
         </section>`
      : `<section class="panel">
           <h2>سجل القرعة</h2>
           ${renderDrawRecord(draw, circle.start_month)}
         </section>`;

  const membersPanel = `<section class="panel">
      <h2>الأعضاء</h2>
      <ul class="members">
        ${members
          .map(
            (member) => `<li>
              <span class="member-name">${esc(member.name)}${Number(member.user_id) === Number(user.id) ? ' <span class="me-tag">إنت</span>' : ''}</span>
              <span class="small muted">${member.payout_round ? `الدور ${member.payout_round}` : 'لسه'}</span>
              ${member.role === 'owner' ? '<span class="chip is-owner">صاحب الجمعية</span>' : ''}
            </li>`
          )
          .join('')}
      </ul>
    </section>`;

  const closePanel =
    circle.status === 'active' && isOwner
      ? `<section class="panel">
           <h2>قفل الجمعية</h2>
           <p class="small muted">القفل بيتم لما كل الاشتراكات تتأكد. بعدها الدفتر بيفضل للقراءة بس.</p>
           <form data-api="/api/circles/${esc(circle.invite_code)}/close" data-method="POST" data-reload="1">
             <button class="button button-quiet" type="submit">اقفل الجمعية</button>
           </form>
         </section>`
      : '';

  const leavePanel =
    circle.status === 'forming' && myMembership?.role === 'member'
      ? `<form data-api="/api/circles/${esc(circle.invite_code)}/leave" data-method="POST" data-redirect="app">
           <button class="link-button small" type="submit">انسحاب من الجمعية</button>
         </form>`
      : '';

  const body = `
  <section class="circle-page">
    <header class="circle-head">
      <div>
        <h1>${esc(circle.name)}</h1>
        <p class="muted">${money(circle.amount_egp)} شهريًا · ${members.length} من ${circle.slots} أعضاء · المجموع ${money(stats.potEgp)}</p>
        ${circle.note ? `<p class="small muted">${esc(circle.note)}</p>` : ''}
      </div>
      <span class="chip ${status.className}">${status.label}</span>
    </header>
    ${notice ? `<p class="notice">${esc(notice)}</p>` : ''}
    ${error ? `<p class="notice is-error">${esc(error)}</p>` : ''}

    ${
      circle.status === 'active' && currentRound
        ? `<p class="current-strip">الدورة الحالية: <strong>${esc(currentRound.round_no)}</strong> — بتستلم <strong>${esc(currentRound.recipient_name)}</strong> في ${monthLabel(currentRound.due_month)}. اتأكد <span class="nowrap">${stats.confirmedContributions} من ${stats.totalContributions}</span> اشتراك.</p>`
        : ''
    }

    <div class="circle-grid">
      <div class="main-col">
        <section class="panel">
          <div class="panel-head">
            <h2>دفتر الاشتراكات</h2>
            <p class="small muted">«دفعت» معناها العضو قال إنه دفع. «اتأكد الاستلام» معناها اللي بيستلم أكّد إنه استلم.</p>
          </div>
          <div id="ledger">${renderLedger(detail, viewer)}</div>
        </section>
        ${closePanel}
      </div>
      <div class="side">
        ${invitePanel}
        ${drawPanel}
        ${membersPanel}
        ${leavePanel}
      </div>
    </div>
  </section>`;
  return layout({
    title: `${circle.name} — جمعية`,
    description: `دفتر جمعية ${circle.name}.`,
    body,
    user,
    active: 'app',
    circle: circle.invite_code,
  });
}

export function privacyPage({ user = null } = {}) {
  const body = `
  <section class="prose">
    <h1>الخصوصية</h1>
    <p>جمعية بتخزّن اللي محتاجه عشان الدفتر يشتغل، ومش أكتر.</p>
    <h2>اللي بيتخزن</h2>
    <ul>
      <li>الاسم والبريد الإلكتروني، وكلمة المرور مشفّرة بـ scrypt (هاش، مش نص مقروء).</li>
      <li>بيانات الجمعية: اسمها، الاشتراك الشهري، عدد الأعضاء، كود الدعوة، وملاحظتك.</li>
      <li>سجل القرعة: وقت السحب، الأعضاء، الترتيب، والبصمة.</li>
      <li>سطور الدفتر: مين قال إنه دفع ومين أكّد الاستلام، والتواريخ.</li>
    </ul>
    <h2>اللي مش بيتخزن</h2>
    <ul>
      <li>مفيش أرقام كروت ولا بيانات دفع، لأن التطبيق مش بيمسك فلوس أصلًا.</li>
      <li>مفيش رسائل ولا جهات اتصال ولا موقع.</li>
    </ul>
    <h2>مين بيشوف إيه</h2>
    <p>أعضاء الجمعية بس هما اللي بيشوفوا دفترها. عضو من جمعية تانية مش بيوصل لبياناتكم. السيرفر بيحتفظ بسجل تقني عادي للطلبات عشان الأمان وتحديد معدل الاستخدام، ومش بيتباع ولا بيتشارك.</p>
    <h2>حذف الحساب</h2>
    <p>من صفحة جمعياتي تقدر تمسح حسابك. المسح بيشيل حسابك وجمعياتك ودفاترها نهائيًا. لو إنت عضو في جمعية حد تاني، سطرك في الدفتر بيتمسح مع حسابك.</p>
  </section>`;
  return layout({
    title: 'الخصوصية — جمعية',
    description: 'اللي بيتخزن واللي مش بيتخزن في جمعية.',
    body,
    user,
    active: 'privacy',
  });
}

export function notFoundPage({ user = null } = {}) {
  const body = `
  <section class="prose">
    <h1>الصفحة مش موجودة</h1>
    <p>الرابط ده مش بيوصل لحاجة. <a href="/">ارجع للصفحة الرئيسية</a>.</p>
  </section>`;
  return layout({
    title: 'الصفحة مش موجودة — جمعية',
    description: 'الرابط مش موجود.',
    body,
    user,
    scripts: false,
  });
}
