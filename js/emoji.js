/* Emoji picker — a smiley button appears inside any text field you are typing in (phone and desktop), like WhatsApp:
   categories, search (Arabic + English), recently used, skin tones (long-press / right-click). Inserts at the caret. */
(function(){
const MSA = window.MSA, T = (a, e) => MSA.T(a, e);
const RK = 'msa_emoji_recent', MAXR = 36;
let btn = null, pick = null, target = null, sel = { s: 0, e: 0 }, open = false, tone = null, anchorRaf = 0;

const lsGet = () => { try { return JSON.parse(localStorage.getItem(RK) || '[]').filter(x => typeof x === 'string'); } catch (e) { return []; } };
const lsSet = a => { try { localStorage.setItem(RK, JSON.stringify(a.slice(0, MAXR))); } catch (e) {} };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const coarse = () => window.matchMedia && matchMedia('(pointer:coarse)').matches;
const sheet = () => window.innerWidth <= 640;

/* ---------- which fields get the button ---------- */
const SKIP = /search|بحث|ابحث|url|link|رابط|key|مفتاح|token|pass|pin|code|كود|email|mail|ايميل|hex|color|colour|لون|phone|tel|هاتف|price|سعر|amount|مبلغ|width|height|size|rate|hours|ساعات|qty|count|عدد|^q$|^lq$|^fq$|^sq$/i;
function eligible(el){
  if (!el || el.nodeType !== 1) return false;
  if (el.closest('#emoPick,#emoBtn,#lock,.lockscreen,[data-noemoji]')) return false;
  if (el.isContentEditable && el.hasAttribute('data-emoji')) return true;
  const tg = el.tagName;
  if (tg !== 'TEXTAREA' && !(tg === 'INPUT' && (!el.type || el.type === 'text'))) return false;
  if (el.readOnly || el.disabled) return false;
  const im = (el.inputMode || '').toLowerCase(); if (/numeric|decimal|tel|url|email/.test(im)) return false;
  const hint = [el.id, el.name, el.getAttribute('aria-label') || '', el.placeholder || '', el.getAttribute('autocomplete') || '', el.className && String(el.className)].join(' ');
  if (SKIP.test(el.id || '') || SKIP.test(el.name || '') || /ابحث|search|https?:|@|#[0-9a-f]{3,6}/i.test(hint)) return false;
  if (tg === 'INPUT' && el.maxLength > 0 && el.maxLength <= 12) return false;
  const r = el.getBoundingClientRect(); if (r.width < 90 || r.height < 22) return false;
  return true;
}

/* ---------- caret helpers ---------- */
function saveSel(el){
  if (!el) return;
  if (el.isContentEditable) { const s = getSelection(); if (s && s.rangeCount && el.contains(s.anchorNode)) el._emoR = s.getRangeAt(0).cloneRange(); return; }
  try { sel = { s: el.selectionStart == null ? el.value.length : el.selectionStart, e: el.selectionEnd == null ? el.value.length : el.selectionEnd }; } catch (e) { sel = { s: el.value.length, e: el.value.length }; }
}
function insert(ch){
  const el = target; if (!el || !document.body.contains(el)) return;
  if (el.isContentEditable) {
    el.focus(); const s = getSelection(); if (el._emoR) { s.removeAllRanges(); s.addRange(el._emoR); }
    document.execCommand('insertText', false, ch); saveSel(el); return;
  }
  const v = el.value, a = Math.min(sel.s, v.length), b = Math.min(sel.e, v.length);
  if (el.maxLength > 0 && v.length - (b - a) + ch.length > el.maxLength) { MSA.toast(T('وصلت للحد الأقصى للحروف', 'Character limit reached'), 'warn', 1200); return; }
  el.value = v.slice(0, a) + ch + v.slice(b);
  const p = a + ch.length; sel = { s: p, e: p };
  try { el.setSelectionRange(p, p); } catch (e) {}
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
function remember(ch){ const r = lsGet().filter(x => x !== ch); r.unshift(ch); lsSet(r); }

/* ---------- floating button ---------- */
const SMILE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M8 14.2c.9 1.3 2.2 2 4 2s3.1-.7 4-2"/><circle cx="9" cy="9.6" r=".9" fill="currentColor" stroke="none"/><circle cx="15" cy="9.6" r=".9" fill="currentColor" stroke="none"/></svg>';
function ensureBtn(){
  if (btn) return btn;
  btn = document.createElement('button'); btn.id = 'emoBtn'; btn.type = 'button'; btn.hidden = true; btn.innerHTML = SMILE;
  btn.setAttribute('aria-label', T('إيموجي', 'Emoji')); btn.title = T('إيموجي', 'Emoji');
  btn.addEventListener('pointerdown', e => e.preventDefault());   /* keep focus + caret in the field */
  btn.addEventListener('mousedown', e => e.preventDefault());
  btn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); open ? closePick() : openPick(); });
  document.body.appendChild(btn); return btn;
}
function place(){
  anchorRaf = 0; if (!btn || !target || !document.body.contains(target)) { hideBtn(); return; }
  const r = target.getBoundingClientRect(); if (r.width < 1 || r.bottom < 0 || r.top > innerHeight) { btn.hidden = true; return; }
  const rtl = getComputedStyle(target).direction === 'rtl', multi = target.tagName === 'TEXTAREA' || target.isContentEditable, S = 30;
  const top = multi ? Math.min(r.bottom - S - 4, Math.max(r.top + 4, innerHeight - S - 4)) : r.top + (r.height - S) / 2;
  const left = rtl ? r.left + 5 : r.right - S - 5;
  btn.style.top = Math.max(2, Math.round(top)) + 'px'; btn.style.left = Math.max(2, Math.round(left)) + 'px'; btn.hidden = false;
}
const sched = () => { if (!anchorRaf) anchorRaf = requestAnimationFrame(place); };
function showFor(el){
  ensureBtn(); if (target && target !== el) target.classList.remove('emo-pad');
  target = el; el.classList.add('emo-pad'); saveSel(el); place();
}
function hideBtn(){ if (btn) btn.hidden = true; if (target) target.classList.remove('emo-pad'); }

document.addEventListener('focusin', e => {
  const el = e.target;
  if (el.closest && el.closest('#emoPick')) return;
  if (eligible(el)) showFor(el); else if (!open) hideBtn();
});
document.addEventListener('focusout', e => {
  const to = e.relatedTarget; if (open || (to && to.closest && to.closest('#emoPick,#emoBtn'))) return;
  setTimeout(() => { if (open) return; const a = document.activeElement; if (!(a && eligible(a))) hideBtn(); }, 120);
});
['keyup', 'click', 'select', 'input'].forEach(ev => document.addEventListener(ev, e => { if (e.target === target) { saveSel(target); sched(); } }, true));
document.addEventListener('selectionchange', () => { if (target && document.activeElement === target) saveSel(target); });
window.addEventListener('resize', () => { sched(); if (open) layout(); });
window.addEventListener('scroll', sched, true);
if (window.visualViewport) visualViewport.addEventListener('resize', () => { sched(); if (open) layout(); });

/* ---------- picker ---------- */
const D = () => MSA.emojiData || [];
let ALL = null;
function all(){
  if (ALL) return ALL; ALL = [];
  D().forEach(c => c.l.forEach(rec => { const p = rec.split('|'); ALL.push({ e: p[0], k: (p[1] || '').toLowerCase(), s: p[2] ? p[2].split(',') : null, c: c.id }); }));
  return ALL;
}
/* hide emoji this device's font can't draw (shows as an empty box) */
let OK = null;
function supported(){
  if (OK) return OK; OK = {};
  try {
    const cv = document.createElement('canvas'); cv.width = cv.height = 32; const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.font = '24px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji","Twemoji Mozilla",sans-serif'; cx.textBaseline = 'top';
    const draw = s => { cx.clearRect(0, 0, 32, 32); cx.fillText(s, 2, 2); return cx.getImageData(0, 0, 32, 32).data; };
    const sig = s => { const d = draw(s); let h = 0, n = 0; for (let i = 3; i < d.length; i += 4) if (d[i]) { n++; h = (h * 31 + i + d[i - 3] + d[i - 2] * 3) | 0; } return n ? n + ':' + h : ''; };
    const tofu = sig('\u{10FFFE}'), base = cx.measureText('😀').width || 24;
    all().forEach(x => {
      const first = [...x.e][0], cp = first.codePointAt(0);
      if (cp < 0x1F000 && x.e.length <= 2) return;                                   /* old BMP emoji: assume fine */
      const w = cx.measureText(x.e).width; if (w > base * 1.7) { OK[x.e] = 0; return; }   /* unsupported ZWJ sequence falls apart into several glyphs */
      const sg = sig(x.e); if (!sg || sg === tofu) OK[x.e] = 0;
    });
  } catch (e) {}
  return OK;
}
const good = x => supported()[x.e] !== 0;

function build(){
  if (pick) return pick;
  pick = document.createElement('div'); pick.id = 'emoPick'; pick.hidden = true; pick.setAttribute('role', 'dialog'); pick.setAttribute('aria-label', T('اختيار إيموجي', 'Emoji picker'));
  pick.dir = document.documentElement.dir || 'rtl';
  pick.innerHTML = '<div class="ep-grab"></div><div class="ep-top"><input id="epQ" type="text" data-noemoji autocomplete="off" spellcheck="false" placeholder="' + esc(T('ابحث عن إيموجي…', 'Search emoji…')) + '" aria-label="' + esc(T('بحث', 'Search')) + '"><button type="button" class="ep-x" aria-label="' + esc(T('إغلاق', 'Close')) + '">✕</button></div><div class="ep-tabs" id="epTabs"></div><div class="ep-body" id="epBody" tabindex="-1"></div>';
  document.body.appendChild(pick);
  pick.addEventListener('pointerdown', e => { if (!e.target.closest('#epQ')) e.preventDefault(); });   /* tapping a button never steals the caret */
  pick.addEventListener('mousedown', e => { if (!e.target.closest('#epQ')) e.preventDefault(); });
  pick.querySelector('.ep-x').addEventListener('click', closePick);
  const q = pick.querySelector('#epQ'); q.addEventListener('input', () => renderBody(q.value));
  q.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closePick(); } if (e.key === 'Enter') { e.preventDefault(); const f = pick.querySelector('.ep-e'); if (f) choose(f.dataset.e); } });
  pick.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); closePick(); } });
  let lp = null, held = false;
  const pop = b => showTone(b);
  pick.addEventListener('pointerdown', e => { const b = e.target.closest('.ep-e[data-s]'); if (!b) return; held = false; lp = setTimeout(() => { held = true; pop(b); }, 450); });
  ['pointerup', 'pointerleave', 'pointercancel', 'scroll'].forEach(ev => pick.addEventListener(ev, () => { if (lp) { clearTimeout(lp); lp = null; } }, true));
  pick.addEventListener('contextmenu', e => { const b = e.target.closest('.ep-e[data-s]'); if (b) { e.preventDefault(); showTone(b); } else if (e.target.closest('.ep-e')) e.preventDefault(); });
  pick.addEventListener('click', e => {
    const b = e.target.closest('.ep-e'); if (b) { if (held) { held = false; return; } hideTone(); choose(b.dataset.e); return; }
    const t = e.target.closest('.ep-t');
    if (t) { hideTone(); const q2 = pick.querySelector('#epQ'); if (q2.value) { q2.value = ''; renderBody(''); } const sec = pick.querySelector('[data-sec="' + t.dataset.t + '"]'); if (sec) $body().scrollTo({ top: sec.offsetTop - $body().offsetTop, behavior: 'smooth' }); return; }
    if (!e.target.closest('.ep-tone')) hideTone();
  });
  $body().addEventListener('scroll', spy, { passive: true });
  return pick;
}
const $body = () => pick.querySelector('#epBody');
function tabsHTML(){
  const rec = lsGet().length;
  return (rec ? '<button type="button" class="ep-t" data-t="recent" title="' + esc(T('المستخدمة مؤخرًا', 'Recent')) + '">🕘</button>' : '') +
    D().map(c => '<button type="button" class="ep-t" data-t="' + c.id + '" title="' + esc(T(c.ar, c.en)) + '">' + c.ic + '</button>').join('');
}
const btnHTML = x => '<button type="button" class="ep-e" data-e="' + x.e + '"' + (x.s ? ' data-s="' + x.s.join(',') + '"' : '') + ' aria-label="' + esc(x.k.split(' ').slice(0, 3).join(' ')) + '">' + x.e + '</button>';
function renderBody(q){
  const body = $body(); q = (q || '').trim().toLowerCase();
  if (q) {
    const words = q.split(/\s+/), res = all().filter(x => good(x) && words.every(w => x.k.includes(w)));
    res.sort((a, b) => (b.k.split(' ').includes(words[0]) ? 1 : 0) - (a.k.split(' ').includes(words[0]) ? 1 : 0));
    body.innerHTML = res.length ? '<div class="ep-g">' + res.slice(0, 160).map(btnHTML).join('') + '</div>' : '<div class="ep-none">' + esc(T('مفيش نتيجة', 'No results')) + '</div>';
    pick.querySelector('#epTabs').classList.add('off'); return;
  }
  pick.querySelector('#epTabs').classList.remove('off');
  const byE = {}; all().forEach(x => byE[x.e] = x);
  const rec = lsGet().map(e => byE[e] || (/[^\u0000-\u007f]/.test(e) ? { e, k: '', s: null } : null)).filter(Boolean);
  let h = rec.length ? '<div class="ep-sec" data-sec="recent"><div class="ep-h">' + esc(T('المستخدمة مؤخرًا', 'Recently used')) + '</div><div class="ep-g">' + rec.map(btnHTML).join('') + '</div></div>' : '';
  D().forEach(c => { h += '<div class="ep-sec" data-sec="' + c.id + '"><div class="ep-h">' + esc(T(c.ar, c.en)) + '</div><div class="ep-g">' + all().filter(x => x.c === c.id && good(x)).map(btnHTML).join('') + '</div></div>'; });
  body.innerHTML = h; pick.querySelector('#epTabs').innerHTML = tabsHTML(); spy();
}
function spy(){
  if (!pick) return; const body = $body(), top = body.scrollTop + 12; let cur = null;
  body.querySelectorAll('.ep-sec').forEach(s => { if (s.offsetTop - body.offsetTop <= top) cur = s.dataset.sec; });
  pick.querySelectorAll('.ep-t').forEach(t => t.classList.toggle('on', t.dataset.t === (cur || (pick.querySelector('.ep-t') || {}).dataset?.t)));
}
function choose(ch){ if (!ch) return; insert(ch); remember(ch); }
function showTone(b){
  hideTone(); const list = [b.dataset.e].concat((b.dataset.s || '').split(',')).filter(Boolean);
  const m = document.createElement('div'); m.className = 'ep-tone'; m.innerHTML = list.map(e => '<button type="button" class="ep-e" data-e="' + e + '">' + e + '</button>').join('');
  pick.appendChild(m); const r = b.getBoundingClientRect(), pr = pick.getBoundingClientRect();
  const w = m.offsetWidth; let left = r.left - pr.left + r.width / 2 - w / 2; left = Math.max(6, Math.min(pr.width - w - 6, left));
  m.style.left = left + 'px'; m.style.top = Math.max(4, r.top - pr.top - m.offsetHeight - 6) + 'px'; tone = m;
}
function hideTone(){ if (tone) { tone.remove(); tone = null; } }

function layout(){
  if (!pick || pick.hidden) return;
  if (sheet()) { pick.classList.add('ep-sheet'); pick.style.left = pick.style.top = pick.style.right = ''; const vv = window.visualViewport; pick.style.bottom = '0px'; return; }
  pick.classList.remove('ep-sheet'); pick.style.bottom = '';
  const b = btn.getBoundingClientRect(), W = 352, H = 400, m = 8;
  let left = b.left + b.width / 2 - W / 2; left = Math.max(m, Math.min(innerWidth - W - m, left));
  let top = b.top - H - 8; if (top < m) top = Math.min(innerHeight - H - m, b.bottom + 8); top = Math.max(m, top);
  pick.style.left = left + 'px'; pick.style.top = top + 'px';
}
function openPick(){
  if (!target) return; build(); saveSel(target); open = true; pick.hidden = false; btn.classList.add('on'); pick.querySelector('#epQ').value = '';
  renderBody(''); layout();
  if (coarse() || sheet()) { try { target.blur(); } catch (e) {} }                 /* phone: hide the keyboard so the sheet is usable */
  document.documentElement.classList.add('emo-open');
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
  document.addEventListener('keydown', esck, true);
}
function closePick(){
  if (!open) return; open = false; hideTone(); if (pick) pick.hidden = true; if (btn) btn.classList.remove('on');
  document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esck, true); document.documentElement.classList.remove('emo-open');
  const el = target; if (el && document.body.contains(el)) { try { el.focus({ preventScroll: true }); if (!el.isContentEditable) el.setSelectionRange(sel.s, sel.e); } catch (e) {} showFor(el); } else hideBtn();
}
function outside(e){ if (e.target.closest && e.target.closest('#emoPick,#emoBtn')) return; closePick(); }
function esck(e){ if (e.key === 'Escape' && open) { e.stopPropagation(); e.preventDefault(); closePick(); } }

MSA.emoji = { open: el => { if (el && eligible(el)) { showFor(el); openPick(); } }, close: closePick, eligible, isOpen: () => open, recent: lsGet };
})();
