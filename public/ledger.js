// دفتر الاشتراكات: نفس الماركب بيتبني على السيرفر وعلى المتصفح من نفس البيانات.
// السيرفر بيستخدمه عشان الصفحة تظهر من غير جافاسكريبت، والمتصفح بيستخدمه
// عشان يحدّث الدفتر من الـ API من غير ما يعمل reload.

export const esc = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

export function monthLabel(month) {
  const [year, mon] = String(month ?? '').split('-').map(Number);
  if (!year || !mon || mon < 1 || mon > 12) return esc(month);
  return `${MONTHS[mon - 1]} ${year}`;
}

export const money = (value) => `${Number(value ?? 0).toLocaleString('en-US')} ج.م`;

export function dateLabel(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

function contribState(row) {
  if (row.confirmed_at) return { key: 'confirmed', label: 'اتأكد الاستلام' };
  if (row.claimed_at) return { key: 'claimed', label: 'قال إنه دفع' };
  return { key: 'due', label: 'لسه' };
}

export function renderContribution(row, viewer, round, isCurrent = false) {
  const state = contribState(row);
  const isMe = Number(row.user_id) === Number(viewer.id);
  const canConfirm =
    isCurrent &&
    (Number(viewer.id) === Number(round.recipient_id) || viewer.role === 'owner') &&
    state.key === 'claimed';
  const canClaim = isCurrent && isMe && state.key === 'due';
  const actions = [
    canClaim
      ? `<button class="button button-small" data-action="claim" data-contribution="${esc(row.id)}">دفعت</button>`
      : '',
    canConfirm
      ? `<button class="button button-small button-quiet" data-action="confirm" data-contribution="${esc(row.id)}">استلمت</button>`
      : '',
  ]
    .filter(Boolean)
    .join('');
  return `<li class="contrib is-${state.key}${isMe ? ' is-me' : ''}">
    <span class="who">${esc(row.user_name)}${isMe ? ' <span class="me-tag">إنت</span>' : ''}</span>
    <span class="amount">${money(row.amount_egp)}</span>
    <span class="chip is-${state.key}">${state.label}</span>
    ${actions ? `<span class="actions">${actions}</span>` : '<span class="actions"></span>'}
  </li>`;
}

export function renderRound(round, viewer, { isCurrent = false } = {}) {
  const confirmed = round.contributions.filter((row) => row.confirmed_at).length;
  const total = round.contributions.length;
  return `<li class="round${isCurrent ? ' is-current' : ''}">
    <div class="round-head">
      <span class="round-no">الدورة ${esc(round.round_no)}</span>
      <span class="round-month">${monthLabel(round.due_month)}</span>
      <span class="round-recipient">بتستلم: <strong>${esc(round.recipient_name)}</strong></span>
      <span class="chip ${confirmed === total ? 'is-confirmed' : 'is-open'}">${confirmed} من ${total} اتأكد</span>
    </div>
    <ul class="contribs">${round.contributions
      .map((row) => renderContribution(row, viewer, round, isCurrent))
      .join('')}</ul>
  </li>`;
}

export function renderLedger(detail, viewer) {
  if (!detail.rounds.length) {
    return `<p class="empty">الدفتر هيتفتح أول ما القرعة تتنفّذ وتتحدد أدوار الأعضاء.</p>`;
  }
  return `<ol class="rounds">${detail.rounds
    .map((round) => renderRound(round, viewer, { isCurrent: detail.currentRound?.id === round.id }))
    .join('')}</ol>`;
}

export function addMonths(month, count) {
  const [year, mon] = String(month ?? '').split('-').map(Number);
  if (!year || !mon) return month;
  const total = year * 12 + (mon - 1) + count;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

export function renderDrawRecord(record, startMonth) {
  if (!record) {
    return `<p class="muted small">لسه مفيش قرعة. الدور بيتسحب مرة واحدة قدام كل الأعضاء، وبيتسجل هنا ومحدش يقدر يغيّره.</p>`;
  }
  const rows = record.order
    .map((userId, index) => {
      const member = record.members.find((entry) => Number(entry.user_id) === Number(userId));
      return `<li class="draw-row">
        <span class="draw-round">${index + 1}</span>
        <span class="draw-name">${esc(member?.name ?? 'عضو')}</span>
        <span class="draw-month muted small">${monthLabel(addMonths(startMonth, index))}</span>
      </li>`;
    })
    .join('');
  const verdict = record.matches && record.orderMatchesMembers
    ? '<span class="chip is-confirmed">السجل مطابق للبصمة</span>'
    : '<span class="chip is-due">السجل مش مطابق</span>';
  return `<div class="draw-record">
    <div class="draw-meta">
      <p class="small muted">اتسحبت في ${dateLabel(record.drawnAt)}، من ${record.memberSet.length} عضو مسجلين في الجمعية.</p>
      <ol class="draw-list">${rows}</ol>
      <p class="small muted">بصمة السجل: <code class="proof">${esc(record.proof.slice(0, 24))}…</code> ${verdict}</p>
      <p class="small muted">البصمة دي SHA-256 على رقم الجمعية، وقت السحب، الأعضاء، والترتيب. أي حد في الجمعية يقدر يشوفها ويتأكد إن الترتيب ماتغيّرش.</p>
    </div>
  </div>`;
}
