// الواجهة بتتعامل مع الـ API نفسه: الفورمز بتبعت JSON، والدفتر بيتحدّث من
// GET /api/circles/:code من غير reload، وفيه تحديث كل ٢٠ ثانية لو الصفحة مفتوحة.
import { renderLedger } from '/ledger.js';

const csrf = document.querySelector('meta[name="csrf"]')?.content ?? '';
const code = document.body.dataset.circle ?? '';

async function call(path, { method = 'GET', body } = {}) {
  try {
    const response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        'X-CSRF-Token': csrf,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json().catch(() => ({ ok: false, message: 'حصل خطأ في الاتصال.' }));
    return { ok: response.ok && data.ok !== false, data };
  } catch {
    return { ok: false, data: { ok: false, message: 'مفيش اتصال بالسيرفر.' } };
  }
}

function toast(message, isError = false) {
  let box = document.getElementById('toast');
  if (!box) {
    box = document.createElement('p');
    box.id = 'toast';
    box.className = 'toast';
    document.body.appendChild(box);
  }
  box.textContent = message;
  box.classList.toggle('is-error', isError);
  box.classList.add('is-visible');
  clearTimeout(box._timer);
  box._timer = setTimeout(() => box.classList.remove('is-visible'), 4000);
}

// فورمز الـ API (جمعية جديدة، انضمام، سحب، قفل)
document.querySelectorAll('form[data-api]').forEach((form) => {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    const payload = Object.fromEntries(new FormData(form).entries());
    const { ok, data } = await call(form.dataset.api, { method: form.dataset.method ?? 'POST', body: payload });
    if (!ok) {
      toast(data.message ?? 'مش عارف أنفّذ الطلب.', true);
      if (button) button.disabled = false;
      return;
    }
    if (form.dataset.reload) {
      window.location.reload();
      return;
    }
    const target = form.dataset.redirect === 'app' ? '/app' : data.invite_code ? `/c/${data.invite_code}` : null;
    if (target) window.location.assign(target);
    else window.location.reload();
  });
});

// دفتر الاشتراكات: إعادة الرسم من الـ API
function paint(detail) {
  const ledger = document.getElementById('ledger');
  if (!ledger) return;
  ledger.innerHTML = renderLedger({ rounds: detail.rounds, currentRound: detail.current_round }, detail.viewer);
}

async function refresh() {
  if (!code) return;
  const { ok, data } = await call(`/api/circles/${code}`);
  if (ok) paint(data);
}

document.addEventListener('click', async (event) => {
  const button = event.target.closest('[data-action]');
  if (!button || !code) return;
  const action = button.dataset.action;
  const contribution = button.dataset.contribution;
  if (!['claim', 'confirm'].includes(action) || !contribution) return;
  button.disabled = true;
  const { ok, data } = await call(`/api/circles/${code}/contributions/${contribution}/${action}`, { method: 'POST' });
  if (!ok) {
    toast(data.message ?? 'مش عارف أنفّذ الطلب.', true);
    button.disabled = false;
    return;
  }
  paint(data);
  toast(action === 'claim' ? 'اتسجل إنك دفعت. المستلم هو اللي بيأكد الاستلام.' : 'اتسجل الاستلام.');
});

if (code) {
  setInterval(() => {
    if (!document.hidden) refresh();
  }, 20000);
}

// نسخ كود الدعوة
document.querySelectorAll('[data-copy]').forEach((button) => {
  button.addEventListener('click', async () => {
    const input = document.getElementById(button.dataset.copy);
    if (!input) return;
    const original = button.textContent;
    try {
      await navigator.clipboard.writeText(input.value);
      button.textContent = 'اتنسخ';
    } catch {
      input.select();
      button.textContent = 'اختار وانسخ';
    }
    setTimeout(() => {
      button.textContent = original;
    }, 1800);
  });
});
