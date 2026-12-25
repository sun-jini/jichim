/* 업무 지침·공모사업 모아보기 — 화면 동작
   자료는 data/meta.js · data/guides.js · data/gongmo.js 에서 읽어요 (collect.py가 만들어 줌). */
(() => {
  'use strict';

  const META = window.DATA_META || null;
  const GUIDES = Array.isArray(window.DATA_GUIDES) ? window.DATA_GUIDES : [];
  const GONGMO = Array.isArray(window.DATA_GONGMO) ? window.DATA_GONGMO : [];
  const FIELDS = META && Array.isArray(META.fields) ? META.fields : [];
  const FIELD_NAMES = FIELDS.map((f) => f.name);
  const FIELD_BY_NAME = new Map(FIELDS.map((f) => [f.name, f]));
  const ALL = '__all'; // '전체 목록' 표시용

  const KINDS = ['법률', '시행령', '시행규칙', '훈령', '예규', '고시', '지침', '기타'];
  const KIND_LABEL = { 시행령: '시행령·대통령령', 시행규칙: '시행규칙·부령' };
  const KIND_CLASS = { 법률: 'law', 시행령: 'dec', 시행규칙: 'rule', 훈령: 'hun', 예규: 'yegu', 고시: 'gosi', 지침: 'jichim', 기타: 'etc' };
  const KIND_ORDER = {};
  KINDS.forEach((k, i) => { KIND_ORDER[k] = i; });
  const STATUS_FILTERS = [['open', '진행중'], ['accepting', '접수중'], ['urgent', '마감임박'], ['soon', '접수예정'], ['closed', '마감'], ['all', '전체']];
  const ST_LABEL = { always: '상시·미정', soon: '접수예정', open: '접수중', urgent: '마감임박', closed: '마감' };
  const ST_ORDER = { urgent: 0, open: 1, always: 2, soon: 3, closed: 4 };
  const PAGE = 50;
  const RECENT_DAYS = 30;
  const URGENT_DAYS = 7;

  const $ = (sel) => document.querySelector(sel);
  const coll = new Intl.Collator('ko');
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const CUR_YEAR = today.getFullYear();

  /* ---------------- 작은 도구 ---------------- */
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else el.setAttribute(k, v === true ? '' : String(v));
      }
    }
    const add = (c) => {
      if (c === null || c === undefined || c === false) return;
      if (Array.isArray(c)) { c.forEach(add); return; }
      el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
    };
    kids.forEach(add);
    return el;
  }
  // collect.py 의 norm 과 똑같이 맞춤: 띄어쓰기·가운뎃점·괄호를 빼고 비교
  const norm = (s) => String(s || '').toLowerCase().replace(/[\s·ㆍ・‧∙•「」『』()[\]〈〉《》<>"'“”‘’]/g, '');
  const toDate = (d) => (d && d.length >= 8 ? new Date(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8)) : null);
  const fmt = (d) => (d && d.length >= 8 ? `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6, 8)}` : '');
  const daysUntil = (dt) => Math.round((dt - today) / 86400000);
  const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : null);
  const orgsOf = (o) => String(o || '').split(',').map((s) => s.trim()).filter(Boolean);
  const cssEsc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/["\\]/g, '\\$&'));
  const link = (url, text, cls) => (safeUrl(url)
    ? h('a', { class: cls || null, href: url, target: '_blank', rel: 'noopener' }, text)
    : h('span', { class: cls || null }, text));
  // 법제처 공식 한글주소 (띄어쓰기를 빼면 열림). 법제처 자료는 파일 크기를 줄이려고 주소를 저장하지 않음
  const lawUrl = (kind, name) => `https://www.law.go.kr/${encodeURIComponent(kind)}/${encodeURIComponent(String(name).replace(/\s+/g, ''))}`;
  const gUrl = (g) => g.u || (g.id[0] === 'L' ? lawUrl('법령', g.n) : g.id[0] === 'A' ? lawUrl('행정규칙', g.n) : '');
  // 국고보조금 공고: 공고번호(nt)로 보조금24 공고 화면 주소를 만듦 (파일 크기 줄이기)
  const pUrl = (p) => p.u || (p.nt
    ? `https://www.bojo.go.kr/bojo.do?popShareUrl=/ia/getIA005100Popup.do?&bsnsyear=&wdrLcgvCode=&labSfrndCode=&manageBsnsId=&nttId=${encodeURIComponent(p.nt)}&pid=POPUP&title=%EA%B3%B5%EB%AA%A8%EC%A0%95%EB%B3%B4`
    : '');
  const SRC_LABEL = { 국고보조금: '기획예산처 국고보조금 공모사업(공공데이터포털)' };
  const p2 = (n) => String(n).padStart(2, '0');
  const stamp = () => `${CUR_YEAR}${p2(today.getMonth() + 1)}${p2(today.getDate())}`;

  /* ---------------- 즐겨찾기 (이 브라우저에만 저장) ---------------- */
  const FAV_KEY = 'gg-favs-v1';
  const favs = (() => {
    try {
      const v = JSON.parse(localStorage.getItem(FAV_KEY) || 'null');
      if (v && typeof v === 'object' && v.g && v.p) return v;
    } catch (e) { /* 저장 공간을 못 쓰는 환경 */ }
    return { g: {}, p: {} };
  })();
  const saveFavs = () => { try { localStorage.setItem(FAV_KEY, JSON.stringify(favs)); } catch (e) { /* 무시 */ } };

  /* ---------------- 자료 준비 ---------------- */
  for (const g of GUIDES) {
    g.g = KINDS.includes(g.g) ? g.g : '기타';
    g._nn = norm(`${g.n} ${g.o || ''}`);
    g._orgs = orgsOf(g.o);
    g._fs = new Set(g.f || []);
    const d = toDate(g.d);
    const e = toDate(g.e);
    const dd = d ? daysUntil(d) : null;
    g._recent = dd !== null && dd <= 0 && dd >= -RECENT_DAYS;
    g._soon = !!(e && daysUntil(e) > 0);
  }
  const guideById = new Map(GUIDES.map((g) => [g.id, g]));
  const guideByName = new Map();
  GUIDES.forEach((g) => { const k = norm(g.n); if (!guideByName.has(k)) guideByName.set(k, g); });
  const guideOrgCount = new Map();
  GUIDES.forEach((g) => g._orgs.forEach((o) => guideOrgCount.set(o, (guideOrgCount.get(o) || 0) + 1)));

  function statusOf(p) {
    const s = toDate(p.s);
    const e = toDate(p.e);
    if (!s && !e) return { key: 'always', dday: '' };
    if (s && today < s) { const n = daysUntil(s); return { key: 'soon', dday: n === 1 ? '내일 시작' : `${n}일 뒤 시작` }; }
    if (e && today > e) return { key: 'closed', dday: '' };
    if (e) { const n = daysUntil(e); return { key: n <= URGENT_DAYS ? 'urgent' : 'open', dday: n === 0 ? '오늘 마감' : `D-${n}` }; }
    return { key: 'open', dday: '' };
  }
  for (const p of GONGMO) {
    p._nn = norm([p.t, p.o, p.ex, p.biz, p.sum, p.tg].join(' '));
    p._orgs = orgsOf(p.o);
    p._fs = new Set(p.f || []);
    p._st = statusOf(p);
    p._y = p.y ? Number(p.y) : null;
  }
  const gongmoById = new Map(GONGMO.map((p) => [p.id, p]));

  // 샘플 → 실제 자료로 바뀌어 번호가 달라져도 이름이 같으면 즐겨찾기를 이어 줌
  (() => {
    let changed = false;
    for (const id of Object.keys(favs.g)) {
      if (guideById.has(id)) continue;
      const snap = favs.g[id];
      const g = guideByName.get(norm(snap.n));
      if (g && !favs.g[g.id]) {
        favs.g[g.id] = { n: g.n, d: snap.d || g.d || '', e: snap.e || g.e || '', r: snap.r || g.r || '', at: snap.at };
        delete favs.g[id];
        changed = true;
      }
    }
    if (changed) saveFavs();
  })();
  const favChanged = (id) => {
    const s = favs.g[id];
    const g = guideById.get(id);
    return !!(s && g && ((s.d || '') !== (g.d || '') || (s.e || '') !== (g.e || '') || (s.r || '') !== (g.r || '')));
  };

  /* ---------------- 화면 상태 (주소창 # 뒤에 저장 → 링크로 공유 가능) ---------------- */
  const state = {
    tab: 'guides',
    field: '', org: '', kind: '', q: '', recent: false, gsort: 'kind', gshown: PAGE,
    porg: '', pfield: '', pq: '', pyear: 'cur', pstatus: 'open', psort: 'deadline', pshown: PAGE,
  };

  function hashFor() {
    const p = new URLSearchParams();
    if (state.tab === 'guides') {
      if (state.field) p.set('field', state.field);
      if (state.org) p.set('org', state.org);
      if (state.kind) p.set('kind', state.kind);
      if (state.q) p.set('q', state.q);
      if (state.recent) p.set('recent', '1');
    } else if (state.tab === 'gongmo') {
      if (state.porg) p.set('org', state.porg);
      if (state.pfield) p.set('field', state.pfield);
      if (state.pq) p.set('q', state.pq);
      if (state.pyear !== 'cur') p.set('year', state.pyear);
      if (state.pstatus !== 'open') p.set('status', state.pstatus);
    }
    const qs = p.toString();
    return `#${state.tab}${qs ? `?${qs}` : ''}`;
  }
  function writeHash(push) {
    const next = hashFor();
    if (location.hash === next) return;
    try { history[push ? 'pushState' : 'replaceState'](null, '', next); } catch (e) { /* 일부 환경에서는 막힘 */ }
  }
  function readHash() {
    const raw = location.hash.slice(1);
    const i = raw.indexOf('?');
    let tab = i < 0 ? raw : raw.slice(0, i);
    try { tab = decodeURIComponent(tab); } catch (e) { /* 무시 */ }
    const p = new URLSearchParams(i < 0 ? '' : raw.slice(i + 1));
    state.tab = ['guides', 'gongmo', 'favs'].includes(tab) ? tab : 'guides';
    if (state.tab === 'guides') {
      const f = p.get('field') || '';
      state.field = f === ALL || FIELD_NAMES.includes(f) ? f : '';
      state.org = p.get('org') || '';
      const k = p.get('kind') || '';
      state.kind = KINDS.includes(k) ? k : '';
      state.q = p.get('q') || '';
      state.recent = p.get('recent') === '1';
      state.gshown = PAGE;
      if (!state.field && (state.org || state.kind || state.q || state.recent)) state.field = ALL;
    } else if (state.tab === 'gongmo') {
      state.porg = p.get('org') || '';
      const f = p.get('field') || '';
      state.pfield = FIELD_NAMES.includes(f) ? f : '';
      state.pq = p.get('q') || '';
      const y = p.get('year') || 'cur';
      state.pyear = ['cur', 'prev', 'all'].includes(y) ? y : 'cur';
      const s = p.get('status') || 'open';
      state.pstatus = STATUS_FILTERS.some((x) => x[0] === s) ? s : 'open';
      state.pshown = PAGE;
    }
  }
  function go(changes, push) {
    Object.assign(state, changes);
    writeHash(push);
    render();
  }
  const goField = (name) => { go({ tab: 'guides', field: name, gshown: PAGE }, true); window.scrollTo(0, 0); };
  const goTab = (tab) => { go({ tab }, true); window.scrollTo(0, 0); };
  const goOrgGuides = (org) => {
    go({ tab: 'guides', field: ALL, org, kind: '', q: '', recent: false, gshown: PAGE }, true);
    window.scrollTo(0, 0);
  };

  /* ---------------- 공통 조각 ---------------- */
  function starButton(type, item) {
    const on = !!favs[type][item.id];
    return h('button', {
      type: 'button',
      class: `star${on ? ' on' : ''}`,
      'aria-pressed': String(on),
      title: on ? '즐겨찾기에서 빼기' : '즐겨찾기에 넣기',
      'data-fav': `${type}:${item.id}`,
      onclick: (ev) => { ev.preventDefault(); ev.stopPropagation(); toggleFav(type, item); },
    }, on ? '★' : '☆');
  }
  function toggleFav(type, item) {
    if (favs[type][item.id]) delete favs[type][item.id];
    else if (type === 'g') favs.g[item.id] = { n: item.n, d: item.d || '', e: item.e || '', r: item.r || '', at: Date.now() };
    else favs.p[item.id] = { t: item.t, at: Date.now() };
    saveFavs();
    const on = !!favs[type][item.id];
    document.querySelectorAll(`[data-fav="${cssEsc(`${type}:${item.id}`)}"]`).forEach((b) => {
      b.classList.toggle('on', on);
      b.textContent = on ? '★' : '☆';
      b.setAttribute('aria-pressed', String(on));
      b.title = on ? '즐겨찾기에서 빼기' : '즐겨찾기에 넣기';
    });
    updateCounts();
    if (state.tab === 'favs') render();
  }
  const kindBadge = (g) => h('span', { class: `kind k-${KIND_CLASS[g.g] || 'etc'}` }, g.k || g.g);

  function guideItem(g, opts = {}) {
    const bits = [];
    if (g._orgs.length) bits.push(g._orgs.join('·'));
    if (g.e) bits.push(`시행 ${fmt(g.e)}`);
    if (g.r || g.d) bits.push([g.r, g.d ? fmt(g.d) : ''].filter(Boolean).join(' '));
    const badges = [];
    if (g._recent) badges.push(h('span', { class: 'badge b-new' }, g.r === '제정' ? '최근 제정' : '최근 개정'));
    if (g._soon) badges.push(h('span', { class: 'badge b-soon' }, '시행 예정'));
    if (g.src === '직접추가') badges.push(h('span', { class: 'badge b-manual' }, '직접 추가'));
    if (opts.changed) badges.push(h('span', { class: 'badge b-changed' }, '즐겨찾기 후 바뀜'));
    return h('li', { class: 'item' },
      starButton('g', g),
      h('div', { class: 'body' },
        h('div', { class: 'title-row' }, link(gUrl(g), g.n, 'name'), badges),
        h('div', { class: 'meta' }, kindBadge(g), bits.join(' · ')),
        g.memo ? h('div', { class: 'memo' }, g.memo) : null,
        opts.extra || null));
  }
  function missingItem(c) {
    return h('li', { class: 'item missing' },
      h('span', { class: 'star-gap' }),
      h('div', { class: 'body' },
        h('div', { class: 'title-row' }, link(c.u, c.n, 'name')),
        h('div', { class: 'meta' }, h('span', { class: 'kind' }, '확인 필요'), '자료 목록에서 이 이름을 찾지 못했어요 (분야설정.csv 이름 확인)')));
  }

  /* ---------------- 업무 지침 ---------------- */
  function guideOpts() {
    return { org: state.org, kind: state.kind, recent: state.recent, terms: state.q.split(/\s+/).map(norm).filter(Boolean) };
  }
  function guideMatch(g, o) {
    if (o.org && !g._orgs.includes(o.org)) return false;
    if (o.kind && g.g !== o.kind) return false;
    if (o.recent && !g._recent) return false;
    for (const t of o.terms) if (!g._nn.includes(t)) return false;
    return true;
  }
  const hasGuideFilter = () => !!(state.org || state.kind || state.q || state.recent);
  function sortGuides(arr) {
    if (state.gsort === 'recent') return arr.sort((a, b) => (b.d || '').localeCompare(a.d || '') || coll.compare(a.n, b.n));
    if (state.gsort === 'name') return arr.sort((a, b) => coll.compare(a.n, b.n));
    return arr.sort((a, b) => (KIND_ORDER[a.g] - KIND_ORDER[b.g]) || coll.compare(a.n, b.n));
  }
  function syncGuideControls() {
    const q = $('#gq');
    if (q.value.trim() !== state.q) q.value = state.q;
    const org = $('#gorg');
    org.value = state.org;
    if (org.value !== state.org) { state.org = ''; org.value = ''; }
    $('#gsort').value = state.gsort;
    $('#grecent').checked = state.recent;
    document.querySelectorAll('#gkind .chip').forEach((c) => c.classList.toggle('on', c.dataset.v === state.kind));
  }
  function renderFieldList(base) {
    const counts = {};
    for (const g of base) for (const f of g._fs) counts[f] = (counts[f] || 0) + 1;
    const box = $('#fieldList');
    box.textContent = '';
    const btn = (value, label, n, extraClass, title) => h('button', {
      type: 'button',
      class: `field${state.field === value ? ' on' : ''}${extraClass ? ` ${extraClass}` : ''}`,
      title: title || null,
      onclick: () => (value === '' ? go({ field: '', org: '', kind: '', q: '', recent: false }, true) : goField(value)),
    }, h('span', null, label), n === null ? null : h('span', { class: 'n' }, n.toLocaleString()));
    box.appendChild(btn('', '한눈에 보기', null));
    for (const f of FIELDS) box.appendChild(btn(f.name, f.name, counts[f.name] || 0, '', f.desc));
    box.appendChild(btn(ALL, '전체 목록', base.length, 'sep'));
  }
  function renderHome() {
    const home = $('#home');
    home.textContent = '';
    // 이번 주 마감 공모
    const urgent = GONGMO.filter((p) => p._st.key === 'urgent' && (p._y === null || p._y >= CUR_YEAR))
      .sort((a, b) => (a.e || '').localeCompare(b.e || '')).slice(0, 4);
    if (urgent.length) {
      home.appendChild(h('section', { class: 'panel urgent-panel' },
        h('div', { class: 'panel-head' },
          h('h3', null, `이번 주 마감되는 공모사업 ${urgent.length}건`),
          h('button', { type: 'button', class: 'btn-sub', onclick: () => goTab('gongmo') }, '공모사업 모두 보기 →')),
        h('ul', { class: 'mini' }, urgent.map((p) => h('li', null,
          h('span', { class: 'dday' }, p._st.dday), link(pUrl(p), p.t), h('span', { class: 'muted small' }, p._orgs.join('·')))))));
    }
    // 분야 카드
    const grid = h('div', { class: 'field-grid' });
    for (const f of FIELDS) {
      const items = GUIDES.filter((g) => g._fs.has(f.name));
      const recentN = items.filter((g) => g._recent).length;
      const coreNames = (f.core || []).map((c) => (typeof c === 'string' ? (guideById.get(c) || {}).n : c.n)).filter(Boolean);
      grid.appendChild(h('button', { type: 'button', class: 'field-card', onclick: () => goField(f.name) },
        h('div', { class: 'fc-top' }, h('span', { class: 'fc-name' }, f.name), h('span', { class: 'fc-count' }, `${items.length.toLocaleString()}건`)),
        f.desc ? h('div', { class: 'fc-desc' }, f.desc) : null,
        coreNames.length ? h('div', { class: 'fc-core' }, `핵심: ${coreNames[0]}${coreNames.length > 1 ? ` 외 ${coreNames.length - 1}건` : ''}`) : null,
        recentN ? h('span', { class: 'badge b-new fc-badge' }, `최근 개정 ${recentN}`) : null));
    }
    home.appendChild(h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h3', null, '업무 분야별로 보기')), grid));
    // 최근 바뀐 지침
    const recent = GUIDES.filter((g) => g._recent).sort((a, b) => (b.d || '').localeCompare(a.d || '')).slice(0, 12);
    home.appendChild(h('section', { class: 'panel' },
      h('div', { class: 'panel-head' },
        h('h3', null, '최근 30일 사이 바뀐 지침·법령'),
        recent.length ? h('button', { type: 'button', class: 'btn-sub', onclick: () => go({ field: ALL, recent: true, gsort: 'recent', gshown: PAGE }, true) }, '모두 보기 →') : null),
      recent.length ? h('ul', { class: 'items flat' }, recent.map((g) => guideItem(g))) : h('p', { class: 'empty' }, '최근 30일 안에 바뀐 지침이 없어요.')));
  }

  let lastGuides = [];
  function renderGuides() {
    syncGuideControls();
    const o = guideOpts();
    const base = GUIDES.filter((g) => guideMatch(g, o));
    renderFieldList(base);
    const home = $('#home');
    const head = $('#fieldHead');
    const coreBox = $('#coreBox');
    const ul = $('#glist');
    const more = $('#gmore');
    head.textContent = '';
    coreBox.textContent = '';
    ul.textContent = '';
    more.hidden = true;

    if (state.field === '') {
      home.hidden = false;
      $('#glistHead').hidden = true;
      ul.hidden = true;
      renderHome();
      lastGuides = [];
      return;
    }
    home.hidden = true;
    home.textContent = '';
    $('#glistHead').hidden = false;
    ul.hidden = false;

    const f = FIELD_BY_NAME.get(state.field) || null;
    const coreItems = [];
    const coreIds = new Set();
    if (f) {
      head.appendChild(h('div', { class: 'field-head' }, h('h2', null, f.name), f.desc ? h('p', null, f.desc) : null));
      const lis = [];
      for (const c of f.core || []) {
        if (typeof c === 'string') {
          const g = guideById.get(c);
          if (!g) continue;
          coreIds.add(g.id);
          if (guideMatch(g, o)) { lis.push(guideItem(g)); coreItems.push(g); }
        } else if (!hasGuideFilter()) {
          lis.push(missingItem(c));
        }
      }
      if (lis.length) {
        coreBox.appendChild(h('section', { class: 'core' },
          h('div', { class: 'core-title' }, h('span', { class: 'core-badge' }, '핵심'), `꼭 보는 지침 ${lis.length}`),
          h('ul', { class: 'items' }, lis)));
      }
    }
    const list = sortGuides(f ? base.filter((g) => g._fs.has(f.name) && !coreIds.has(g.id)) : base.slice());
    const onlyCore = !!(f && coreIds.size && !list.length && !hasGuideFilter());
    $('#glistTitle').textContent = onlyCore
      ? '그 밖의 관련 지침은 없어요'
      : `${f ? (coreIds.size ? '그 밖의 관련 지침' : '관련 지침') : '전체 지침·법령'} ${list.length.toLocaleString()}건`;
    ul.hidden = onlyCore;
    if (!list.length && !onlyCore) {
      const inField = !!f && hasGuideFilter();
      ul.appendChild(h('li', { class: 'empty' },
        inField ? `'${f.name}' 분야 안에서는 찾지 못했어요. ` : '조건에 맞는 지침이 없어요. 검색어나 필터를 바꿔 보세요.',
        inField ? h('button', { type: 'button', class: 'btn-sub', onclick: () => go({ field: ALL, gshown: PAGE }, false) }, '전체에서 찾기 →') : null));
    }
    list.slice(0, state.gshown).forEach((g) => ul.appendChild(guideItem(g)));
    const left = list.length - state.gshown;
    more.hidden = left <= 0;
    more.textContent = `더 보기 (${Math.min(PAGE, Math.max(left, 0)).toLocaleString()}건 더 · 남은 ${Math.max(left, 0).toLocaleString()}건)`;
    lastGuides = coreItems.concat(list);
  }

  /* ---------------- 공모사업 ---------------- */
  function statusOk(key, filter) {
    if (filter === 'all') return true;
    if (filter === 'open') return key !== 'closed';
    if (filter === 'accepting') return key === 'open' || key === 'urgent' || key === 'always';
    return key === filter;
  }
  function yearOk(p) {
    if (state.pyear === 'all') return true;
    if (state.pyear === 'prev') return p._y === CUR_YEAR - 1;
    return p._y === null || p._y >= CUR_YEAR;
  }
  function sortGongmo(arr) {
    if (state.psort === 'recent') return arr.sort((a, b) => (b.s || '').localeCompare(a.s || '') || coll.compare(a.t, b.t));
    return arr.sort((a, b) => {
      const o = ST_ORDER[a._st.key] - ST_ORDER[b._st.key];
      if (o) return o;
      if (a._st.key === 'closed') return (b.e || '').localeCompare(a.e || '');
      if (a._st.key === 'soon') return (a.s || '').localeCompare(b.s || '');
      return (a.e || '99999999').localeCompare(b.e || '99999999');
    });
  }
  function relatedFor(p) {
    const groups = [];
    const seen = new Set();
    for (const fname of ['보조금', ...p._fs]) {
      const f = FIELD_BY_NAME.get(fname);
      if (!f) continue;
      const rows = [];
      for (const c of f.core || []) {
        const g = typeof c === 'string' ? guideById.get(c) : null;
        const item = g ? { n: g.n, u: gUrl(g), k: g.k || g.g } : { n: c.n, u: c.u, k: '' };
        const key = norm(item.n);
        if (!item.n || seen.has(key)) continue;
        seen.add(key);
        rows.push(item);
      }
      if (rows.length) groups.push({ name: fname === '보조금' ? '보조금 공통' : fname, rows: rows.slice(0, 8) });
    }
    return groups;
  }
  function gongmoCard(p) {
    const st = p._st;
    const period = p.s || p.e ? `접수 ${fmt(p.s) || '미정'} ~ ${fmt(p.e) || '미정'}` : (p.always || '접수기간 미정');
    const metaBits = [p._orgs.join('·'), p.ex ? `수행 ${p.ex}` : ''].filter(Boolean).join(' · ');
    const dl = h('dl', { class: 'detail' });
    const add = (k, v) => { if (v) { dl.appendChild(h('dt', null, k)); dl.appendChild(h('dd', null, v)); } };
    add('사업명', p.biz);
    add('사업개요', p.sum);
    add('지원대상', p.tg);
    add('신청방법', p.how);
    add('선정기준', p.sel);
    add('지원예산', p.amt);
    add('제출서류', p.docs);
    add('제외대상', p.excl);
    add('사업연도', p._y ? `${p._y}년` : '');
    add('메모', p.memo);
    add('자료 출처', SRC_LABEL[p.src || '국고보조금'] || p.src);
    const links = [];
    const url = pUrl(p);
    if (safeUrl(url)) links.push(h('a', { class: 'btn-link', href: url, target: '_blank', rel: 'noopener' }, '공고 원문 보기 ↗'));
    for (const file of p.files || []) {
      if (safeUrl(file.u)) links.push(h('a', { class: 'btn-link sub', href: file.u, target: '_blank', rel: 'noopener' }, `첨부: ${file.n || '파일'}`));
    }
    const groups = relatedFor(p);
    const org = p._orgs[0];
    const related = h('div', { class: 'related' },
      h('div', { class: 'related-title' }, '관련 지침·법령'),
      groups.length ? groups.map((gr) => h('div', null,
        h('div', { class: 'rel-field' }, gr.name),
        h('ul', null, gr.rows.map((x) => h('li', null, link(x.u, x.n), x.k ? h('span', { class: 'muted small' }, ` ${x.k}`) : null)))))
        : h('div', { class: 'muted small' }, '연결된 분야가 없어요.'),
      org && guideOrgCount.has(org)
        ? h('div', null, h('button', { type: 'button', class: 'btn-sub', onclick: () => goOrgGuides(org) }, `${org} 지침 모두 보기 →`))
        : null);
    return h('article', { class: `card st-${st.key}` },
      h('div', { class: 'card-top' },
        h('span', { class: `status s-${st.key}` }, ST_LABEL[st.key]),
        st.dday ? h('span', { class: 'dday' }, st.dday) : null,
        h('span', { class: 'spacer' }),
        starButton('p', p)),
      h('h4', { class: 'card-title' }, link(url, p.t)),
      metaBits ? h('div', { class: 'meta' }, metaBits) : null,
      h('div', { class: 'period' }, period),
      p._fs.size ? h('div', { class: 'tags' }, [...p._fs].map((fname) => h('button', { type: 'button', class: 'tag', title: `${fname} 지침 보기`, onclick: () => goField(fname) }, fname))) : null,
      h('details', null, h('summary', null, '자세히 보기 · 관련 지침'), dl, links.length ? h('div', { class: 'links' }, links) : null, related));
  }

  let lastGongmo = [];
  function renderGongmo() {
    const q = $('#pq');
    if (q.value.trim() !== state.pq) q.value = state.pq;
    const org = $('#porg');
    org.value = state.porg;
    if (org.value !== state.porg) { state.porg = ''; org.value = ''; }
    $('#pfield').value = state.pfield;
    $('#pyear').value = state.pyear;
    $('#psort').value = state.psort;
    const terms = state.pq.split(/\s+/).map(norm).filter(Boolean);
    const base = GONGMO.filter((p) => (!state.porg || p._orgs.includes(state.porg))
      && (!state.pfield || p._fs.has(state.pfield)) && yearOk(p) && terms.every((t) => p._nn.includes(t)));
    document.querySelectorAll('#pstatus .chip').forEach((c) => {
      c.classList.toggle('on', c.dataset.v === state.pstatus);
      c.querySelector('.n').textContent = String(base.filter((p) => statusOk(p._st.key, c.dataset.v)).length);
    });
    const list = sortGongmo(base.filter((p) => statusOk(p._st.key, state.pstatus)));
    $('#plistTitle').textContent = `공모사업 ${list.length.toLocaleString()}건`;
    const box = $('#plist');
    box.textContent = '';
    if (!list.length) {
      box.appendChild(h('p', { class: 'empty' }, GONGMO.length ? '조건에 맞는 공모사업이 없어요. 상태나 연도를 바꿔 보세요.' : '공모사업 자료가 아직 없어요.'));
    }
    list.slice(0, state.pshown).forEach((p) => box.appendChild(gongmoCard(p)));
    const left = list.length - state.pshown;
    const more = $('#pmore');
    more.hidden = left <= 0;
    more.textContent = `더 보기 (${Math.min(PAGE, Math.max(left, 0))}건 더)`;
    lastGongmo = list;
  }

  /* ---------------- 즐겨찾기 ---------------- */
  function renderFavs() {
    const ul = $('#favGuides');
    ul.textContent = '';
    const rows = Object.keys(favs.g).map((id) => ({ id, snap: favs.g[id], g: guideById.get(id) }))
      .sort((a, b) => coll.compare((a.g ? a.g.n : a.snap.n) || '', (b.g ? b.g.n : b.snap.n) || ''));
    if (!rows.length) ul.appendChild(h('li', { class: 'empty' }, '지침 옆의 ☆을 누르면 여기에 모여요. 자주 보는 지침을 모아 두세요.'));
    for (const r of rows) {
      if (r.g) {
        const changed = favChanged(r.id);
        const extra = changed ? h('div', { class: 'meta' }, '즐겨찾기한 뒤에 개정·시행일이 바뀌었어요. ',
          h('button', {
            type: 'button',
            class: 'btn-sub small',
            onclick: () => { favs.g[r.id] = { n: r.g.n, d: r.g.d || '', e: r.g.e || '', r: r.g.r || '', at: r.snap.at }; saveFavs(); render(); },
          }, '확인했어요')) : null;
        ul.appendChild(guideItem(r.g, { changed, extra }));
      } else {
        ul.appendChild(h('li', { class: 'item missing' },
          h('button', { type: 'button', class: 'star on', title: '즐겨찾기에서 빼기', onclick: () => { delete favs.g[r.id]; saveFavs(); render(); } }, '★'),
          h('div', { class: 'body' },
            h('div', { class: 'title-row' }, h('span', { class: 'name' }, r.snap.n || '(이름 없음)')),
            h('div', { class: 'meta' }, '지금 자료에서 찾을 수 없어요 (폐지되었거나 이름이 바뀌었을 수 있어요)'))));
      }
    }
    const box = $('#favGongmo');
    box.textContent = '';
    const ids = Object.keys(favs.p);
    if (!ids.length) box.appendChild(h('p', { class: 'empty' }, '공모사업 카드의 ☆을 누르면 여기에 모여요.'));
    for (const id of ids) {
      const p = gongmoById.get(id);
      if (p) { box.appendChild(gongmoCard(p)); continue; }
      box.appendChild(h('article', { class: 'card st-closed' },
        h('div', { class: 'card-top' }, h('span', { class: 'status s-closed' }, '목록에 없음'), h('span', { class: 'spacer' }),
          h('button', { type: 'button', class: 'star on', title: '즐겨찾기에서 빼기', onclick: () => { delete favs.p[id]; saveFavs(); render(); } }, '★')),
        h('h4', { class: 'card-title' }, favs.p[id].t || ''),
        h('div', { class: 'meta' }, '자료 목록에서 사라졌어요')));
    }
  }

  /* ---------------- 엑셀(CSV) 내려받기 ---------------- */
  function csvCell(v) {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // 엑셀 수식으로 오해받지 않게
    return `"${s.replace(/"/g, '""')}"`;
  }
  function downloadCsv(filename, header, rows) {
    const text = `\uFEFF${[header].concat(rows).map((r) => r.map(csvCell).join(',')).join('\r\n')}`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function exportGuides() {
    const label = state.field === ALL ? '전체' : state.field || '전체';
    downloadCsv(`업무지침_${label}_${stamp()}.csv`,
      ['분야', '이름', '종류', '소관부처', '시행일', '제·개정', '발령·공포일', '원문 주소'],
      lastGuides.map((g) => [(g.f || []).join(', '), g.n, g.k || g.g, g._orgs.join(', '), fmt(g.e), g.r || '', fmt(g.d), gUrl(g)]));
  }
  function exportGongmo() {
    downloadCsv(`공모사업_${stamp()}.csv`,
      ['상태', '공모명', '소관부처', '수행기관', '접수 시작', '접수 마감', '사업연도', '분야', '지원대상', '원문 주소', '자료 출처'],
      lastGongmo.map((p) => [ST_LABEL[p._st.key], p.t, p._orgs.join(', '), p.ex || '', fmt(p.s), fmt(p.e), p._y || '', [...p._fs].join(', '), p.tg || '', pUrl(p), p.src || '국고보조금']));
  }

  /* ---------------- 머리·알림 ---------------- */
  function renderNotice() {
    const box = $('#notice');
    box.textContent = '';
    if (!META) {
      box.appendChild(h('div', { class: 'alert warn' }, h('strong', null, '아직 자료가 없어요. '), '폴더에 있는 “업데이트.bat”을 더블클릭해 자료를 받아 주세요.'));
      return;
    }
    const parts = META.sampleParts || [];
    if (parts.length) {
      box.appendChild(h('div', { class: 'alert info' }, h('strong', null, '미리보기 화면이에요. '),
        `지금 보이는 ${parts.join('·')} 자료는 샘플이에요${parts.includes('업무 지침') ? ' (핵심 지침만, 법제처에서 확인한 실제 정보)' : ''}. 인증키를 키설정.txt에 넣고 업데이트하면 전체 실제 자료로 바뀌어요.`));
    }
    for (const w of META.warnings || []) box.appendChild(h('div', { class: 'alert warn' }, w));
  }
  function renderUpdated() {
    const el = $('#updated');
    const d = META && META.updatedAt ? new Date(META.updatedAt) : null;
    el.textContent = d && !Number.isNaN(d.getTime())
      ? `${d.getFullYear()}.${p2(d.getMonth() + 1)}.${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())} 업데이트`
      : '';
  }
  function updateCounts() {
    $('#cntGuides').textContent = GUIDES.length ? GUIDES.length.toLocaleString() : '';
    const openN = GONGMO.filter((p) => p._st.key !== 'closed' && (p._y === null || p._y >= CUR_YEAR)).length;
    $('#cntGongmo').textContent = openN ? String(openN) : '';
    const favN = Object.keys(favs.g).length + Object.keys(favs.p).length;
    const changedN = Object.keys(favs.g).filter(favChanged).length;
    const el = $('#cntFavs');
    el.textContent = favN ? String(favN) : '';
    el.classList.toggle('alert-dot', changedN > 0);
    el.title = changedN ? `바뀐 지침 ${changedN}개` : '';
  }

  function render() {
    document.querySelectorAll('.tabs [data-tab]').forEach((b) => {
      const on = b.dataset.tab === state.tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
    });
    for (const t of ['guides', 'gongmo', 'favs']) $(`#view-${t}`).hidden = t !== state.tab;
    if (state.tab === 'guides') renderGuides();
    else if (state.tab === 'gongmo') renderGongmo();
    else renderFavs();
    updateCounts();
  }

  /* ---------------- 처음 한 번 준비 ---------------- */
  function buildControls() {
    const gorg = $('#gorg');
    gorg.appendChild(h('option', { value: '' }, '모든 부처'));
    [...guideOrgCount.keys()].sort(coll.compare)
      .forEach((o) => gorg.appendChild(h('option', { value: o }, `${o} (${guideOrgCount.get(o).toLocaleString()})`)));
    const gk = $('#gkind');
    [['', '전체 종류']].concat(KINDS.map((k) => [k, KIND_LABEL[k] || k])).forEach(([v, label]) => gk.appendChild(
      h('button', { type: 'button', class: 'chip', 'data-v': v, onclick: () => go({ kind: v, field: state.field || ALL, gshown: PAGE }, false) }, label)));

    const orgCount = new Map();
    GONGMO.forEach((p) => p._orgs.forEach((o) => orgCount.set(o, (orgCount.get(o) || 0) + 1)));
    const porg = $('#porg');
    porg.appendChild(h('option', { value: '' }, '모든 부처'));
    [...orgCount.keys()].sort(coll.compare).forEach((o) => porg.appendChild(h('option', { value: o }, `${o} (${orgCount.get(o)})`)));
    const pfield = $('#pfield');
    pfield.appendChild(h('option', { value: '' }, '모든 분야'));
    FIELD_NAMES.forEach((f) => pfield.appendChild(h('option', { value: f }, f)));
    const pyear = $('#pyear');
    [['cur', `올해(${CUR_YEAR})·내년`], ['prev', `작년(${CUR_YEAR - 1}) 공고`], ['all', '모든 연도']]
      .forEach(([v, label]) => pyear.appendChild(h('option', { value: v }, label)));
    const ps = $('#pstatus');
    STATUS_FILTERS.forEach(([v, label]) => ps.appendChild(
      h('button', { type: 'button', class: 'chip', 'data-v': v, onclick: () => go({ pstatus: v, pshown: PAGE }, false) }, label, ' ', h('span', { class: 'n' }))));

    let t1 = 0;
    let t2 = 0;
    $('#gq').addEventListener('input', (e) => {
      clearTimeout(t1);
      t1 = setTimeout(() => {
        const q = e.target.value.trim();
        go({ q, field: q && !state.field ? ALL : state.field, gshown: PAGE }, false);
      }, 200);
    });
    $('#gorg').addEventListener('change', (e) => go({ org: e.target.value, field: state.field || ALL, gshown: PAGE }, false));
    $('#gsort').addEventListener('change', (e) => go({ gsort: e.target.value, field: state.field || ALL }, false));
    $('#grecent').addEventListener('change', (e) => go({ recent: e.target.checked, field: state.field || ALL, gshown: PAGE }, false));
    $('#gmore').addEventListener('click', () => { state.gshown += PAGE; render(); });
    $('#gcsv').addEventListener('click', exportGuides);
    $('#pq').addEventListener('input', (e) => { clearTimeout(t2); t2 = setTimeout(() => go({ pq: e.target.value.trim(), pshown: PAGE }, false), 200); });
    $('#porg').addEventListener('change', (e) => go({ porg: e.target.value, pshown: PAGE }, false));
    $('#pfield').addEventListener('change', (e) => go({ pfield: e.target.value, pshown: PAGE }, false));
    $('#pyear').addEventListener('change', (e) => {
      const y = e.target.value;
      go({ pyear: y, pstatus: y === 'prev' && state.pstatus === 'open' ? 'all' : state.pstatus, pshown: PAGE }, false);
    });
    $('#psort').addEventListener('change', (e) => go({ psort: e.target.value }, false));
    $('#pmore').addEventListener('click', () => { state.pshown += PAGE; render(); });
    $('#pcsv').addEventListener('click', exportGongmo);
    document.querySelectorAll('.tabs [data-tab]').forEach((b) => b.addEventListener('click', () => goTab(b.dataset.tab)));
    const fromUrl = () => { readHash(); render(); };
    window.addEventListener('popstate', fromUrl);
    window.addEventListener('hashchange', fromUrl);
  }

  buildControls();
  readHash();
  renderNotice();
  renderUpdated();
  render();
})();
