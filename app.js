(function () {
  'use strict';

  var S = window.SAKINA;
  var view = document.getElementById('view');

  /* ---------- storage ---------- */
  function load(key, fallback) {
    try { var raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; }
    catch (e) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { return false; }
  }

  var SET_KEY = 'sakina.settings.v1';
  var settings = Object.assign({ city: 'cairo', method: 'egypt', asr: 'shafi', lat: null, lon: null, tz: null, label: null, theme: 'dark', fs: 1 }, load(SET_KEY, {}));

  function currentCity() {
    if (settings.lat !== null && settings.lon !== null) {
      return { name: settings.label || 'موقعي', lat: settings.lat, lon: settings.lon, tz: settings.tz || deviceTz() };
    }
    var found = S.CITIES.filter(function (c) { return c.id === settings.city; })[0];
    return found || S.CITIES[0];
  }
  function deviceTz() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Cairo'; }
    catch (e) { return 'Africa/Cairo'; }
  }

  function applyLook() {
    document.documentElement.setAttribute('data-theme', settings.theme === 'light' ? 'light' : 'dark');
    var z = Number(settings.fs) || 1;
    document.body.style.zoom = z === 1 ? '' : String(z);
    var meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', settings.theme === 'light' ? '#f4efe4' : '#0a1220');
  }

  /* ---------- dates ---------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dateKey(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function cityParts(tz, when) {
    var dtf = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
    var p = {};
    dtf.formatToParts(when || new Date()).forEach(function (x) { p[x.type] = x.value; });
    return { y: +p.year, m: +p.month, d: +p.day, h: (+p.hour) % 24, min: +p.minute, s: +p.second };
  }
  function tzOffsetMinutes(date, tz) {
    try {
      var dtf = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
      var p = {};
      dtf.formatToParts(date).forEach(function (x) { p[x.type] = x.value; });
      var asUTC = Date.UTC(+p.year, +p.month - 1, +p.day, (+p.hour) % 24, +p.minute, +p.second);
      return Math.round((asUTC - date.getTime()) / 60000);
    } catch (e) { return -new Date().getTimezoneOffset(); }
  }

  var HIJRI_FMT = null;
  try {
    HIJRI_FMT = new Intl.DateTimeFormat('ar-EG-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });
  } catch (e) { HIJRI_FMT = null; }
  function hijriParts(when) {
    if (!HIJRI_FMT) return null;
    try {
      var p = {};
      HIJRI_FMT.formatToParts(when || new Date()).forEach(function (x) { p[x.type] = x.value; });
      return { day: parseInt(p.day, 10), month: p.month, year: p.year };
    } catch (e) { return null; }
  }
  function hijriText(when) {
    var h = hijriParts(when);
    if (!h) return '';
    return h.day + ' ' + h.month + ' ' + h.year + ' هـ';
  }

  /* ---------- prayer math ---------- */
  var D2R = Math.PI / 180;
  function sind(a) { return Math.sin(a * D2R); }
  function cosd(a) { return Math.cos(a * D2R); }
  function tand(a) { return Math.tan(a * D2R); }
  function asind(x) { return Math.asin(x) / D2R; }
  function acosd(x) { return Math.acos(x) / D2R; }
  function atand(x) { return Math.atan(x) / D2R; }
  function fixAngle(a) { a = a - 360 * Math.floor(a / 360); return a < 0 ? a + 360 : a; }
  function fixHour(h) { h = h - 24 * Math.floor(h / 24); return h < 0 ? h + 24 : h; }

  function julian(y, m, d) {
    if (m <= 2) { y -= 1; m += 12; }
    var A = Math.floor(y / 100), B = 2 - A + Math.floor(A / 4);
    return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;
  }
  function sunPos(jd) {
    var D = jd - 2451545.0;
    var g = fixAngle(357.529 + 0.98560028 * D);
    var q = fixAngle(280.459 + 0.98564736 * D);
    var L = fixAngle(q + 1.915 * sind(g) + 0.020 * sind(2 * g));
    var e = (23.439 - 0.00000036 * D) * D2R;
    var RA = Math.atan2(Math.cos(e) * sind(L), cosd(L)) / D2R / 15;
    return { decl: asind(Math.sin(e) * sind(L)), eqt: q / 15 - fixHour(RA) };
  }
  function hourAngle(lat, decl, alt) {
    var c = (-sind(alt) - sind(lat) * sind(decl)) / (cosd(lat) * cosd(decl));
    if (c > 1 || c < -1 || isNaN(c)) return NaN;
    return acosd(c) / 15;
  }

  function prayerHours(y, m, d, city) {
    var M = S.METHODS[settings.method] || S.METHODS.egypt;
    var jd = julian(y, m, d) - city.lon / (15 * 24);
    var sp = sunPos(jd);
    var off = tzOffsetMinutes(new Date(Date.UTC(y, m - 1, d, 12, 0, 0)), city.tz) / 60;
    var dhuhr = fixHour(12 + off - city.lon / 15 - sp.eqt);
    var rise = hourAngle(city.lat, sp.decl, 0.833);
    if (isNaN(rise)) rise = 6;
    var night = 24 - 2 * rise;
    var fajrA = hourAngle(city.lat, sp.decl, M.fajr);
    var ishaA = M.isha > 60 ? NaN : hourAngle(city.lat, sp.decl, M.isha);
    var asrAlt = atand(1 / ((settings.asr === 'hanafi' ? 2 : 1) + tand(Math.abs(city.lat - sp.decl))));
    var asrA = hourAngle(city.lat, sp.decl, -asrAlt);
    if (isNaN(asrA)) asrA = rise * 0.75;
    var fajr = isNaN(fajrA) ? dhuhr - rise - night / 7 : dhuhr - fajrA;
    var isha = M.isha > 60 ? dhuhr + rise + M.isha / 60 : (isNaN(ishaA) ? dhuhr + rise + night / 7 : dhuhr + ishaA);
    return {
      fajr: fajr, sunrise: dhuhr - rise, dhuhr: dhuhr,
      asr: dhuhr + asrA, maghrib: dhuhr + rise, isha: isha
    };
  }

  function hoursToTs(y, m, d, hours, city) {
    var base = Date.UTC(y, m - 1, d, 0, 0, 0);
    var off = tzOffsetMinutes(new Date(base + 12 * 3600000), city.tz);
    return base + hours * 3600000 - off * 60000;
  }
  function fmtTime(h) {
    if (h === null || isNaN(h)) return '—';
    var total = Math.round(h * 60);
    var hh = Math.floor(total / 60) % 24, mm = total % 60;
    var suffix = hh < 12 ? 'ص' : 'م';
    var h12 = hh % 12; if (h12 === 0) h12 = 12;
    return h12 + ':' + pad(mm) + ' ' + suffix;
  }

  var NAMES = { fajr: 'الفجر', sunrise: 'الشروق', dhuhr: 'الظهر', asr: 'العصر', maghrib: 'المغرب', isha: 'العشاء' };
  var ORDER = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];

  function daySchedule(offsetDays) {
    var city = currentCity();
    var now = new Date();
    var p = cityParts(city.tz, now);
    var base = new Date(Date.UTC(p.y, p.m - 1, p.d, 12, 0, 0));
    base.setUTCDate(base.getUTCDate() + (offsetDays || 0));
    var y = base.getUTCFullYear(), m = base.getUTCMonth() + 1, d = base.getUTCDate();
    var hours = prayerHours(y, m, d, city);
    var out = {};
    ORDER.forEach(function (k) { out[k] = { h: hours[k], ts: hoursToTs(y, m, d, hours[k], city) }; });
    return out;
  }
  function nextPrayer() {
    var now = Date.now();
    var today = daySchedule(0);
    for (var i = 0; i < ORDER.length; i++) {
      var k = ORDER[i];
      if (k === 'sunrise') continue;
      if (today[k].ts > now) return { key: k, name: NAMES[k], h: today[k].h, ts: today[k].ts, today: today };
    }
    var tomorrow = daySchedule(1);
    return { key: 'fajr', name: NAMES.fajr, h: tomorrow.fajr.h, ts: tomorrow.fajr.ts, today: today };
  }
  function remainingText(ms) {
    if (ms < 0) ms = 0;
    var s = Math.floor(ms / 1000);
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    if (h > 0) return h + ' ساعة و' + m + ' دقيقة';
    if (m > 0) return m + ' دقيقة و' + sec + ' ثانية';
    return sec + ' ثانية';
  }

  /* ---------- qibla ---------- */
  function qiblaBearing(lat, lon) {
    var kLat = 21.4225, kLon = 39.8262;
    var dLon = (kLon - lon) * D2R;
    var y = Math.sin(dLon);
    var x = Math.cos(lat * D2R) * Math.tan(kLat * D2R) - Math.sin(lat * D2R) * Math.cos(dLon);
    var b = Math.atan2(y, x) / D2R;
    return (b + 360) % 360;
  }

  function kaabaDistanceKm(lat, lon) {
    var R = 6371, kLat = 21.4225, kLon = 39.8262;
    var dLat = (kLat - lat) * D2R, dLon = (kLon - lon) * D2R;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat * D2R) * Math.cos(kLat * D2R) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  }

  /* ---------- ramadan ---------- */
  function daysToRamadan() {
    if (!HIJRI_FMT) return null;
    var today = new Date();
    for (var i = 0; i < 400; i++) {
      var d = new Date(today.getTime() + i * 86400000);
      var h = hijriParts(d);
      if (h && h.month.indexOf('رمضان') !== -1) return i;
    }
    return null;
  }

  /* ---------- shared state ---------- */
  var ADHKAR_KEY = 'sakina.adhkar.v1';
  var HAJJ_KEY = 'sakina.hajj.v1';
  var RAMADAN_KEY = 'sakina.ramadan.v1';
  var TASBIH_KEY = 'sakina.tasbih.v1';

  function adhkarState() {
    var st = load(ADHKAR_KEY, { date: '', counts: {} });
    var today = dateKey();
    if (st.date !== today) { st = { date: today, counts: {} }; save(ADHKAR_KEY, st); }
    return st;
  }
  function adhkarDone(sectionId, index) {
    var sec = S.ADHKAR.filter(function (s) { return s.id === sectionId; })[0];
    if (!sec) return false;
    var st = adhkarState();
    return (st.counts[sectionId + ':' + index] || 0) >= sec.items[index].count;
  }
  function sectionProgress(sec) {
    var st = adhkarState();
    var done = 0;
    sec.items.forEach(function (it, i) {
      if ((st.counts[sec.id + ':' + i] || 0) >= it.count) done++;
    });
    return { done: done, total: sec.items.length, pct: Math.round(done / sec.items.length * 100) };
  }

  /* ---------- helpers ---------- */
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]; }); }
  function toast(msg) {
    var el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    document.body.appendChild(el);
    requestAnimationFrame(function () { el.classList.add('show'); });
    setTimeout(function () { el.classList.remove('show'); setTimeout(function () { el.remove(); }, 250); }, 1400);
  }
  function setTab(name) {
    document.querySelectorAll('.tabbar a').forEach(function (a) {
      a.classList.toggle('active', a.getAttribute('data-tab') === name);
    });
  }

  /* ---------- views ---------- */
  function homeView() {
    var city = currentCity();
    var nx = nextPrayer();
    var today = nx.today;
    var times = ORDER.map(function (k) {
      return '<div class="t' + (k === nx.key ? ' now' : '') + '"><span class="n">' + NAMES[k] + '</span><span class="v">' + fmtTime(today[k].h) + '</span></div>';
    }).join('');
    var rd = daysToRamadan();
    var ramadanCard = rd === null ? '' :
      '<a class="card tight row" href="#/ramadan" style="text-decoration:none;color:inherit">' +
      '<div><div style="font-weight:600">' + (rd === 0 ? 'رمضان مبارك' : 'باقي ' + rd + ' يوم على رمضان') + '</div>' +
      '<div class="small muted">قائمة الثلاثين يوم جاهزة</div></div><span class="chev">‹</span></a>';
    view.innerHTML =
      '<section class="card next">' +
        '<svg class="arch" viewBox="0 0 100 100" aria-hidden="true"><path d="M14 96V52a36 36 0 0 1 72 0v44" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/></svg>' +
        '<div class="row"><span class="label">الصلاة القادمة</span><span class="badge">' + esc(city.name) + '</span></div>' +
        '<div class="pname">' + nx.name + '</div>' +
        '<div class="ptime">' + fmtTime(nx.h) + '</div>' +
        '<div class="countdown">باقي <b id="cd">' + remainingText(nx.ts - Date.now()) + '</b></div>' +
      '</section>' +
      '<h2 class="section">مواقيت اليوم</h2>' +
      '<div class="times">' + times + '</div>' +
      '<a class="card tight row" href="#/cities" style="text-decoration:none;color:inherit;margin-top:12px">' +
        '<div><div style="font-weight:600">المدينة</div><div class="small muted">' + esc(city.name) + ' — اضغط لتغييرها</div></div><span class="chev">‹</span></a>' +
      ramadanCard +
      '<div class="tiles" style="margin-top:12px">' +
        '<a class="tile" href="#/qibla"><span class="ti"><svg class="i"><use href="#i-compass"/></svg></span><span class="tt">القبلة</span><span class="ts">اتجاه الكعبة من مكانك</span></a>' +
        '<a class="tile" href="#/tasbih"><span class="ti"><svg class="i"><use href="#i-beads"/></svg></span><span class="tt">المسبحة</span><span class="ts">عدّ التسبيح</span></a>' +
      '</div>' +
      '<a class="tile" href="#/zakat" style="margin-top:10px;flex-direction:row;align-items:center;gap:12px"><span class="ti"><svg class="i"><use href="#i-compass"/></svg></span><span><span class="tt">حساب الزكاة</span><span class="ts" style="display:block">ذهب وفضة ونقد — والنصاب</span></span></a>' +
      '<p class="footnote">المواقيت محسوبة على الجهاز من إحداثيات المدينة، بدون إنترنت. تأكد من مسجدك لو الفرق دقيقة أو دقيقتين.</p>';

    var cd = document.getElementById('cd');
    var timer = setInterval(function () {
      if (!document.getElementById('cd')) { clearInterval(timer); return; }
      var ms = nx.ts - Date.now();
      cd.textContent = remainingText(ms);
      if (ms <= 0) { clearInterval(timer); render(); }
    }, 1000);
    timers.push(timer);
  }

  function adhkarListView() {
    view.innerHTML = '<h2 class="section">الأذكار</h2>' + S.ADHKAR.map(function (sec) {
      var p = sectionProgress(sec);
      return '<a class="card" href="#/adhkar/' + sec.id + '" style="text-decoration:none;color:inherit;display:block">' +
        '<div class="row"><div><div style="font-weight:600;font-size:16px">' + sec.title + '</div>' +
        '<div class="small muted">' + sec.when + '</div></div><span class="badge">' + p.total + ' ذكر</span></div>' +
        '<div class="progress"><i style="width:' + p.pct + '%"></i></div></a>';
    }).join('') +
      '<a class="card" href="#/duas" style="text-decoration:none;color:inherit;display:block">' +
      '<div class="row"><div><div style="font-weight:600;font-size:16px">أدعية مختارة</div>' +
      '<div class="small muted">من القرآن والسنة — مع مصدر كل دعاء</div></div><span class="badge">' + S.DUAS.reduce(function (a, c) { return a + c.items.length; }, 0) + ' دعاء</span></div></a>';
  }

  function duasView() {
    view.innerHTML = '<a class="back" href="#/adhkar">› الأذكار</a>' +
      S.DUAS.map(function (c) {
        return '<h2 class="section">' + c.cat + '</h2>' + c.items.map(function (it) {
          return '<div class="dhikr"><p class="txt" style="font-size:18px">' + esc(it.text) + '</p>' +
            '<p class="note" style="margin:0">' + esc(it.src) + '</p></div>';
        }).join('');
      }).join('');
  }

  function adhkarDetail(id) {
    var sec = S.ADHKAR.filter(function (s) { return s.id === id; })[0];
    if (!sec) { location.hash = '#/adhkar'; return; }
    var st = adhkarState();
    view.innerHTML =
      '<a class="back" href="#/adhkar">› الأذكار</a>' +
      '<h2 class="section">' + sec.title + '</h2>' +
      '<p class="small muted" style="margin:0 4px 12px">' + sec.when + ' — اضغط الزر كل ما تقول الذكر</p>' +
      sec.items.map(function (it, i) {
        var c = st.counts[sec.id + ':' + i] || 0;
        var done = c >= it.count;
        return '<div class="dhikr">' +
          '<p class="txt">' + esc(it.text) + '</p>' +
          (it.note ? '<p class="note">' + esc(it.note) + '</p>' : '') +
          '<div class="foot"><button class="tap' + (done ? ' done' : '') + '" data-adhkar="' + sec.id + ':' + i + '">' +
          (done ? 'تم ✓' : 'اذكر') + '</button>' +
          '<span class="cnum">' + c + ' / ' + it.count + '</span></div></div>';
      }).join('') +
      '<button class="btn block" id="resetAdhkar" style="margin:6px 0 20px">ابدأ من جديد</button>';

    view.querySelectorAll('[data-adhkar]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var key = btn.getAttribute('data-adhkar');
        var parts = key.split(':');
        var s = S.ADHKAR.filter(function (x) { return x.id === parts[0]; })[0];
        var idx = +parts[1];
        var state = adhkarState();
        var cur = state.counts[key] || 0;
        if (cur >= s.items[idx].count) { toast('خلصت الذكر ده'); return; }
        cur++;
        state.counts[key] = cur;
        save(ADHKAR_KEY, state);
        btn.parentNode.querySelector('.cnum').textContent = cur + ' من ' + s.items[idx].count;
        if (cur >= s.items[idx].count) {
          btn.textContent = 'تم ✓';
          btn.classList.add('done');
          if (navigator.vibrate) navigator.vibrate(20);
          toast('تم ✓');
        }
      });
    });
    var reset = document.getElementById('resetAdhkar');
    if (reset) reset.addEventListener('click', function () {
      var state = adhkarState();
      sec.items.forEach(function (_, i) { delete state.counts[sec.id + ':' + i]; });
      save(ADHKAR_KEY, state);
      render();
    });
  }

  function hajjState() { return load(HAJJ_KEY, {}); }
  function hajjListView() {
    var done = hajjState();
    view.innerHTML =
      '<h2 class="section">العمرة خطوة بخطوة</h2>' +
      '<div class="list">' + S.UMRAH.map(function (s, i) {
        var on = !!done['umrah' + i];
        return '<div class="item"><button class="num" data-hajj-toggle="umrah' + i + '" style="border:none;cursor:pointer;' + (on ? 'background:rgba(79,191,139,.18);color:#9ce3bf' : '') + '">' + (on ? '✓' : (i + 1)) + '</button>' +
          '<a class="body" href="#/hajj/umrah' + i + '" style="text-decoration:none;color:inherit"><b>' + esc(s.title) + '</b><p>' + esc(s.short || '') + '</p></a><span class="chev">‹</span></div>';
      }).join('') + '</div>' +
      '<h2 class="section">الحج يوم بيوم</h2>' +
      '<div class="list">' + S.HAJJ.map(function (s, i) {
        var on = !!done['hajj' + i];
        return '<div class="item"><button class="num" data-hajj-toggle="hajj' + i + '" style="border:none;cursor:pointer;' + (on ? 'background:rgba(79,191,139,.18);color:#9ce3bf' : '') + '">' + (on ? '✓' : (i + 1)) + '</button>' +
          '<a class="body" href="#/hajj/hajj' + i + '" style="text-decoration:none;color:inherit"><b>' + esc(s.title) + '</b><p>' + esc(s.short || s.day) + '</p></a><span class="chev">‹</span></div>';
      }).join('') + '</div>' +
      '<p class="footnote">العلامة ✓ محفوظة على جهازك، تقدر ترجع لها في أي وقت.</p>';

    view.querySelectorAll('[data-hajj-toggle]').forEach(function (b) {
      b.addEventListener('click', function (e) {
        e.preventDefault();
        var key = b.getAttribute('data-hajj-toggle');
        var st = hajjState();
        st[key] = !st[key];
        save(HAJJ_KEY, st);
        render();
      });
    });
  }

  function hajjDetail(id) {
    var isUmrah = id.indexOf('umrah') === 0;
    var idx = +id.replace('umrah', '').replace('hajj', '');
    var list = isUmrah ? S.UMRAH : S.HAJJ;
    var step = list[idx];
    if (!step) { location.hash = '#/hajj'; return; }
    var st = hajjState();
    var on = !!st[id];
    view.innerHTML =
      '<a class="back" href="#/hajj">› الحج والعمرة</a>' +
      '<div class="card">' +
        '<span class="badge">' + (isUmrah ? 'العمرة' : 'الحج') + ' — خطوة ' + (idx + 1) + ' من ' + list.length + '</span>' +
        (step.day ? '<p class="small muted" style="margin:10px 0 0">' + esc(step.day) + '</p>' : '') +
        '<h2 style="margin:8px 0 10px;font-size:20px">' + esc(step.title) + '</h2>' +
        '<p style="line-height:1.9;margin:0">' + esc(step.body) + '</p>' +
        (step.say ? '<div style="margin-top:14px;padding:12px;border-radius:14px;background:var(--gold-dim);border:1px solid var(--line)"><div class="small" style="color:var(--gold-soft);margin-bottom:6px">تقول</div><p style="margin:0;font-family:var(--font-text);font-size:17px;line-height:2">' + esc(step.say) + '</p></div>' : '') +
        '<button class="btn ' + (on ? '' : 'primary') + ' block" id="markStep" style="margin-top:16px">' + (on ? '✓ تمت — اضغط للتراجع' : 'علّمها كخطوة تمت') + '</button>' +
      '</div>' +
      '<div class="row" style="margin:0 2px 24px">' +
        (idx > 0 ? '<a class="btn" href="#/hajj/' + (isUmrah ? 'umrah' : 'hajj') + (idx - 1) + '">السابق</a>' : '<span></span>') +
        (idx < list.length - 1 ? '<a class="btn" href="#/hajj/' + (isUmrah ? 'umrah' : 'hajj') + (idx + 1) + '">التالي</a>' : '<span></span>') +
      '</div>';
    document.getElementById('markStep').addEventListener('click', function () {
      var state = hajjState();
      state[id] = !state[id];
      save(HAJJ_KEY, state);
      render();
    });
  }

  function ramadanState() { return load(RAMADAN_KEY, {}); }
  function ramadanView() {
    var st = ramadanState();
    var rd = daysToRamadan();
    var cells = '';
    for (var i = 1; i <= 30; i++) {
      var day = st[i] || {};
      var n = 0, total = S.RAMADAN_ITEMS.length;
      S.RAMADAN_ITEMS.forEach(function (it) { if (day[it.id]) n++; });
      var cls = n === 0 ? '' : (n >= total ? 'full' : 'some');
      cells += '<button class="day ' + cls + '" data-day="' + i + '">' + i + '</button>';
    }
    view.innerHTML =
      '<section class="card"><div class="row"><div><div style="font-size:18px;font-weight:700">' +
      (rd === null ? 'رحلة رمضان' : (rd === 0 ? 'رمضان مبارك' : 'باقي ' + rd + ' يوم على رمضان')) +
      '</div><div class="small muted">علّم كل يوم اللي خلصته — محفوظ على جهازك</div></div><span class="moonbig"><svg><use href="#i-moon"/></svg></span></div></section>' +
      '<h2 class="section">الثلاثين يوم</h2>' +
      '<div class="daygrid">' + cells + '</div>' +
      '<h2 class="section">كل يوم فيه</h2>' +
      '<div class="card tight"><div style="display:flex;flex-wrap:wrap;gap:8px">' +
      S.RAMADAN_ITEMS.map(function (it) { return '<span class="badge" style="font-size:12.5px;padding:6px 11px">' + it.label + '</span>'; }).join('') +
      '</div><p class="small muted" style="margin:10px 0 0">اضغط على أي يوم تفتح قائمته وتعلّم اللي خلصته.</p></div>';
    view.querySelectorAll('[data-day]').forEach(function (b) {
      b.addEventListener('click', function () { location.hash = '#/ramadan/' + b.getAttribute('data-day'); });
    });
  }

  function ramadanDayView(day) {
    var st = ramadanState();
    var d = st[day] || {};
    view.innerHTML =
      '<a class="back" href="#/ramadan">› رحلة رمضان</a>' +
      '<h2 class="section">يوم ' + day + ' من رمضان</h2>' +
      '<div id="checks">' + S.RAMADAN_ITEMS.map(function (it) {
        var on = !!d[it.id];
        return '<div class="check' + (on ? ' on' : '') + '" data-item="' + it.id + '"><div class="box">' + (on ? '✓' : '') + '</div><span class="lbl">' + it.label + '</span></div>';
      }).join('') + '</div>' +
      '<p class="footnote">العلامات بتتحفظ لوحدها على الموبايل، وتفضل موجودة لو قفلت التطبيق.</p>';
    view.querySelectorAll('[data-item]').forEach(function (row) {
      row.addEventListener('click', function () {
        var id = row.getAttribute('data-item');
        var state = ramadanState();
        var dayState = state[day] || {};
        dayState[id] = !dayState[id];
        state[day] = dayState;
        save(RAMADAN_KEY, state);
        render();
      });
    });
  }

  function moreView() {
    var city = currentCity();
    var M = S.METHODS[settings.method] || S.METHODS.egypt;
    view.innerHTML =
      '<h2 class="section">الإعدادات</h2>' +
      '<div class="card">' +
        '<div class="row"><span>المدينة</span><a class="linkbtn" href="#/cities">' + esc(city.name) + ' ›</a></div>' +
        '<div style="margin-top:14px"><div class="small muted">طريقة الحساب</div><div class="seg" id="methods">' +
          Object.keys(S.METHODS).map(function (k) {
            return '<button class="btn' + (settings.method === k ? ' on' : '') + '" data-method="' + k + '">' + S.METHODS[k].name + '</button>';
          }).join('') + '</div></div>' +
        '<div style="margin-top:14px"><div class="small muted">مذهب العصر</div><div class="seg" id="asr">' +
          '<button class="btn' + (settings.asr === 'shafi' ? ' on' : '') + '" data-asr="shafi">شافعي (الجمهور)</button>' +
          '<button class="btn' + (settings.asr === 'hanafi' ? ' on' : '') + '" data-asr="hanafi">حنفي</button></div></div>' +
      '</div>' +
      '<h2 class="section">الشكل</h2>' +
      '<div class="card">' +
        '<div class="small muted">الوضع</div>' +
        '<div class="seg" id="themes">' +
          '<button class="btn' + (settings.theme !== 'light' ? ' on' : '') + '" data-theme-set="dark">غامق</button>' +
          '<button class="btn' + (settings.theme === 'light' ? ' on' : '') + '" data-theme-set="light">فاتح</button>' +
        '</div>' +
        '<div class="small muted" style="margin-top:14px">حجم الخط</div>' +
        '<div class="seg" id="fonts">' +
          [[0.9, 'أ صغير'], [1, 'أ عادي'], [1.12, 'أ كبير'], [1.25, 'أ أكبر']].map(function (o) {
            return '<button class="btn' + (Number(settings.fs) === o[0] ? ' on' : '') + '" data-fs="' + o[0] + '">' + o[1] + '</button>';
          }).join('') +
        '</div>' +
      '</div>' +
      '<h2 class="section">أدوات</h2>' +
      '<div class="list">' +
        '<a class="item" href="#/qibla"><span class="num"><svg class="i" style="width:16px;height:16px"><use href="#i-compass"/></svg></span><span class="body"><b>اتجاه القبلة</b><p>من إحداثيات مكانك</p></span><span class="chev">‹</span></a>' +
        '<a class="item" href="#/tasbih"><span class="num"><svg class="i" style="width:16px;height:16px"><use href="#i-beads"/></svg></span><span class="body"><b>المسبحة</b><p>عدّاد تسبيح بسيط</p></span><span class="chev">‹</span></a>' +
        '<a class="item" href="#/names"><span class="num">٩٩</span><span class="body"><b>أسماء الله الحسنى</b><p>٩٩ اسم بمعانيها</p></span><span class="chev">‹</span></a>' +
        '<a class="item" href="#/khitma"><span class="num"><svg class="i" style="width:16px;height:16px"><use href="#i-book"/></svg></span><span class="body"><b>الختمة</b><p>خطة ٣٠ أو ٦٠ يوم وتتبع التقدم</p></span><span class="chev">‹</span></a>' +
        '<a class="item" href="#/zakat"><span class="num"><svg class="i" style="width:16px;height:16px"><use href="#i-compass"/></svg></span><span class="body"><b>حساب الزكاة</b><p>النقد والذهب والفضة والنصاب</p></span><span class="chev">‹</span></a>' +
      '</div>' +
      '<h2 class="section">تثبيت التطبيق</h2>' +
      '<div class="card tight"><p class="small" style="margin:0;line-height:1.9">افتح الرابط في كروم على الموبايل، واضغط النقط الثلاثة فوق يمين ← «إضافة إلى الشاشة الرئيسية». هيبقى أيقونة على الشاشة ويفتح زي أي تطبيق، ويشتغل من غير نت.</p></div>' +
      '<p class="footnote">سكينة — تطبيق مواقيت وأذكار ومناسك. كل حاجة فيه محسوبة ومحفوظة على جهازك، ويشتغل بدون إنترنت بعد أول فتحة.</p>';

    view.querySelectorAll('[data-theme-set]').forEach(function (b) {
      b.addEventListener('click', function () {
        settings.theme = b.getAttribute('data-theme-set');
        save(SET_KEY, settings); render();
      });
    });
    view.querySelectorAll('[data-fs]').forEach(function (b) {
      b.addEventListener('click', function () {
        settings.fs = Number(b.getAttribute('data-fs')) || 1;
        save(SET_KEY, settings); render();
      });
    });
    view.querySelectorAll('[data-method]').forEach(function (b) {
      b.addEventListener('click', function () {
        settings.method = b.getAttribute('data-method');
        save(SET_KEY, settings); render();
      });
    });
    view.querySelectorAll('[data-asr]').forEach(function (b) {
      b.addEventListener('click', function () {
        settings.asr = b.getAttribute('data-asr');
        save(SET_KEY, settings); render();
      });
    });
  }

  function citiesView() {
    view.innerHTML =
      '<a class="back" href="#/more">› رجوع</a>' +
      '<h2 class="section">اختار المدينة</h2>' +
      '<input class="input" id="citySearch" placeholder="دوّر على مدينة…" autocomplete="off">' +
      '<button class="btn block" id="useLoc" style="margin-top:10px">استخدم موقعي الحالي (GPS)</button>' +
      '<div class="list" id="cityList" style="margin-top:12px"></div>';
    var list = document.getElementById('cityList');
    function draw(q) {
      q = (q || '').trim();
      var items = S.CITIES.filter(function (c) { return !q || c.name.indexOf(q) !== -1; });
      list.innerHTML = items.map(function (c) {
        var active = (settings.lat === null && settings.city === c.id);
        return '<button class="item" data-city="' + c.id + '" style="text-align:right;font-family:inherit;cursor:pointer;' + (active ? 'border-color:var(--gold)' : '') + '">' +
          '<span class="num">' + (active ? '✓' : '•') + '</span><span class="body"><b>' + c.name + '</b></span></button>';
      }).join('') || '<p class="muted small">مفيش نتيجة</p>';
      list.querySelectorAll('[data-city]').forEach(function (b) {
        b.addEventListener('click', function () {
          settings.city = b.getAttribute('data-city');
          settings.lat = null; settings.lon = null; settings.tz = null; settings.label = null;
          save(SET_KEY, settings);
          toast('اتغيرت المدينة');
          location.hash = '#/home';
        });
      });
    }
    draw('');
    document.getElementById('citySearch').addEventListener('input', function (e) { draw(e.target.value); });
    document.getElementById('useLoc').addEventListener('click', function () {
      if (!navigator.geolocation) { toast('الموبايل مش بيدعم تحديد الموقع'); return; }
      toast('بحدد موقعك…');
      navigator.geolocation.getCurrentPosition(function (pos) {
        settings.lat = pos.coords.latitude;
        settings.lon = pos.coords.longitude;
        settings.tz = deviceTz();
        settings.label = 'موقعي';
        save(SET_KEY, settings);
        toast('تم تحديد موقعك');
        location.hash = '#/home';
      }, function () {
        toast('مقدرتش أجيب موقعك — اختار مدينة');
      }, { timeout: 12000, maximumAge: 600000 });
    });
  }

  var compassHandler = null;
  function qiblaView() {
    var city = currentCity();
    var bearing = qiblaBearing(city.lat, city.lon);
    view.innerHTML =
      '<a class="back" href="#/home">› الرئيسية</a>' +
      '<h2 class="section">اتجاه القبلة</h2>' +
      '<div class="compass" id="compass">' +
        '<div class="kaaba"><svg style="width:22px;height:22px;fill:none;stroke:#d9b45c;stroke-width:1.7"><use href="#i-kaaba"/></svg></div>' +
        '<div class="needle" id="needle"></div>' +
        '<div class="n">N</div>' +
      '</div>' +
      '<div class="big-deg">' + Math.round(bearing) + '°</div>' +
      '<p class="small" style="text-align:center;margin:6px 0 0;color:var(--gold-soft)">المسافة للكعبة: ' + kaabaDistanceKm(city.lat, city.lon).toLocaleString('en-US') + ' كم</p>' +
      '<p class="small muted" style="text-align:center;margin:6px 0 0">من الشمال، في اتجاه عقارب الساعة — من ' + esc(city.name) + '</p>' +
      '<div class="card tight" style="margin-top:16px"><p class="small" style="margin:0;line-height:1.8">لو البوصلة مش بتتحرك، دوّر الموبايل ببطء على شكل رقم ٨. ولو لسه مش شغالة، وجّه الموبايل بحيث الشمال يبقى عند 0°، والقبلة عند ' + Math.round(bearing) + '°.</p></div>' +
      '<p class="footnote">الاتجاه محسوب من إحداثيات المدينة إلى الكعبة.</p>';
    var needle = document.getElementById('needle');
    function onOrient(e) {
      var heading = null;
      if (typeof e.webkitCompassHeading === 'number') heading = e.webkitCompassHeading;
      else if (e.absolute && typeof e.alpha === 'number') heading = (360 - e.alpha) % 360;
      if (heading === null) return;
      needle.dataset.live = '1';
      needle.style.transform = 'translate(-50%,-100%) rotate(' + (bearing - heading) + 'deg)';
    }
    if (window.DeviceOrientationEvent) {
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        var btn = document.createElement('button');
        btn.className = 'btn primary block';
        btn.textContent = 'تشغيل البوصلة';
        btn.style.marginTop = '14px';
        btn.addEventListener('click', function () {
          DeviceOrientationEvent.requestPermission().then(function (r) {
            if (r === 'granted') { window.addEventListener('deviceorientationabsolute', onOrient, true); window.addEventListener('deviceorientation', onOrient, true); }
          });
        });
        view.appendChild(btn);
      } else {
        window.addEventListener('deviceorientationabsolute', onOrient, true);
        window.addEventListener('deviceorientation', onOrient, true);
      }
      compassHandler = onOrient;
      setTimeout(function () {
        if (needle && !needle.dataset.live) {
          needle.style.transform = 'translate(-50%,-100%) rotate(' + bearing + 'deg)';
        }
      }, 1600);
    }
  }

  function tasbihView() {
    var st = load(TASBIH_KEY, { count: 0, target: 33 });
    view.innerHTML =
      '<a class="back" href="#/home">› الرئيسية</a>' +
      '<h2 class="section">المسبحة</h2>' +
      '<div class="tasbih-tap" id="tap"><div><div class="n" id="tcount">' + st.count + '</div><div class="h" id="ttarget">من ' + st.target + '</div></div></div>' +
      '<div class="seg" style="margin-top:16px">' +
        [33, 99, 100, 500, 1000].map(function (n) { return '<button class="btn' + (st.target === n ? ' on' : '') + '" data-target="' + n + '">' + n + '</button>'; }).join('') +
      '</div>' +
      '<button class="btn block" id="resetTasbih" style="margin-top:12px">تصفير</button>' +
      '<p class="footnote">اضغط في الدايرة كل ما تسبّح. الرقم محفوظ لو قفلت التطبيق.</p>';
    var tap = document.getElementById('tap');
    tap.addEventListener('click', function () {
      st.count++;
      if (st.count > st.target) st.count = st.count;
      if (st.count === st.target) { if (navigator.vibrate) navigator.vibrate([30, 60, 30]); }
      save(TASBIH_KEY, st);
      document.getElementById('tcount').textContent = st.count;
    });
    view.querySelectorAll('[data-target]').forEach(function (b) {
      b.addEventListener('click', function () {
        st.target = +b.getAttribute('data-target');
        st.count = 0;
        save(TASBIH_KEY, st);
        render();
      });
    });
    document.getElementById('resetTasbih').addEventListener('click', function () {
      st.count = 0; save(TASBIH_KEY, st);
      document.getElementById('tcount').textContent = 0;
    });
  }


  /* ---------- Quran ---------- */
  var QURAN_KEY = 'sakina.quran.v1';
  var RECITERS = [
    { id: 'ar.alafasy', name: 'مشاري العفاسي', surah: true },
    { id: 'ar.abdulbasitmurattal', name: 'عبد الباسط عبد الصمد', surah: true },
    { id: 'ar.husary', name: 'محمود خليل الحصري', surah: false },
    { id: 'ar.minshawi', name: 'محمد صديق المنشاوي', surah: false },
    { id: 'ar.mahermuaiqly', name: 'ماهر المعيقلي', surah: false }
  ];
  var quranState = load(QURAN_KEY, { reciter: 'ar.alafasy', last: null });
  var AYAH_OFFSETS = null;
  var quranFilter = '';
  var normCache = null;

  function reciterObj() {
    return RECITERS.filter(function (r) { return r.id === quranState.reciter; })[0] || RECITERS[0];
  }
  function saveQuran() { save(QURAN_KEY, quranState); }
  function arNum(n) {
    return String(n).replace(/[0-9]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[+d]; });
  }
  function loadQuran(cb) {
    if (window.QURAN) { cb(null); return; }
    var s = document.createElement('script');
    s.src = './quran.js';
    s.onload = function () { cb(window.QURAN ? null : new Error('empty')); };
    s.onerror = function () { cb(new Error('load')); };
    document.body.appendChild(s);
  }
  function ensureOffsets() {
    if (AYAH_OFFSETS) return;
    AYAH_OFFSETS = [];
    var total = 0;
    window.QURAN.surahs.forEach(function (s) { AYAH_OFFSETS.push(total); total += s.ayahs.length; });
  }
  function globalAyah(n, i) { ensureOffsets(); return AYAH_OFFSETS[n - 1] + i + 1; }
  function basmala() {
    var t = window.QURAN.surahs[0].ayahs[0];
    return String(t).replace(/^\s+/, '');
  }
  function normalizeAr(s) {
    return s.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640\u08F0-\u08F2\uFEFF]/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
      .replace(/ة/g, 'ه').replace(/[^\u0621-\u064A\s]/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }

  function quranIndexView() {
    view.innerHTML = '<h2 class="section">المصحف</h2><div id="qBody"><p class="muted small">بحمّل نص المصحف…</p></div>';
    loadQuran(function (err) {
      var box = document.getElementById('qBody');
      if (!box) return;
      if (err || !window.QURAN) {
        box.innerHTML = '<div class="card"><p class="small" style="margin:0">النص مش محمّل. افتح التطبيق والنت شغال مرة واحدة، وبعدها المصحف هيفضل على الموبايل ويشتغل من غير نت.</p></div>';
        return;
      }
      drawQuranIndex(box);
    });
  }

  function drawQuranIndex(box) {
    var last = quranState.last;
    var resume = '';
    if (last && window.QURAN.surahs[last.n - 1]) {
      var ls = window.QURAN.surahs[last.n - 1];
      resume = '<a class="card tight row" href="#/quran/' + last.n + '" style="text-decoration:none;color:inherit">' +
        '<div><div style="font-weight:600">متابعة القراءة</div><div class="small muted">' + ls.name + ' — آية ' + arNum(last.i + 1) + '</div></div><span class="chev">‹</span></a>';
    }
    box.innerHTML =
      '<a class="card tight row" href="#/khitma" style="text-decoration:none;color:inherit"><div><div style="font-weight:600">الختمة</div>' +
      '<div class="small muted">' + (function(){var k=khitmaState();var done=Object.keys(k.done).filter(function(x){return k.done[x];}).length;return 'خطة ' + arNum(k.days) + ' يوم — خلصت ' + arNum(done);})() + '</div></div><span class="chev">‹</span></a>' +
      '<input class="input" id="qSearch" placeholder="دوّر باسم السورة أو بآية…" value="' + esc(quranFilter) + '" autocomplete="off">' +
      resume +
      '<div class="row" style="margin:10px 2px 4px"><span class="small muted" id="qCount"></span><a class="linkbtn" href="#/quran/settings">القارئ: ' + reciterObj().name + '</a></div>' +
      '<div id="qList" class="list"></div>';

    var list = document.getElementById('qList');
    function drawList() {
      var q = quranFilter.trim();
      var nq = normalizeAr(q);
      if (q.length >= 2 && !/^[\u0621-\u064A\s]+$/.test(q) === false && nq.length >= 2) { }
      // surah-name filter
      var items = window.QURAN.surahs.filter(function (s) {
        return !nq || normalizeAr(s.name).indexOf(nq) !== -1 || normalizeAr(s.en).indexOf(nq) !== -1;
      });
      document.getElementById('qCount').textContent = nq ? items.length + ' سورة' : '١١٤ سورة';
      var html = items.slice(0, 114).map(function (s) {
        return '<a class="item" href="#/quran/' + s.n + '"><span class="num">' + arNum(s.n) + '</span>' +
          '<span class="body"><b>' + s.name + '</b><p>' + (s.type === 'Meccan' ? 'مكية' : 'مدنية') + ' — ' + arNum(s.ayahs.length) + ' آية</p></span><span class="chev">‹</span></a>';
      }).join('');
      if (nq.length >= 3) {
        var hits = searchAyahs(nq, 40);
        if (hits.length) {
          var surahHtml = items.length ? '<h2 class="section">السور</h2>' + items.map(function (s) {
            return '<a class="item" href="#/quran/' + s.n + '"><span class="num">' + arNum(s.n) + '</span>' +
              '<span class="body"><b>' + s.name + '</b><p>' + (s.type === 'Meccan' ? 'مكية' : 'مدنية') + ' — ' + arNum(s.ayahs.length) + ' آية</p></span><span class="chev">‹</span></a>';
          }).join('') : '';
          html = surahHtml + '<h2 class="section">نتايج في الآيات (' + hits.length + ')</h2>' + hits.map(function (h) {
            return '<a class="item" href="#/quran/' + h.n + '?a=' + h.i + '"><span class="num">' + arNum(h.n) + '</span>' +
              '<span class="body"><b>' + window.QURAN.surahs[h.n - 1].name + ' — ' + arNum(h.i + 1) + '</b><p>' + esc(h.snip) + '</p></span><span class="chev">‹</span></a>';
          }).join('');
        }
      }
      list.innerHTML = html || '<p class="muted small">مفيش نتيجة</p>';
    }
    drawList();
    var input = document.getElementById('qSearch');
    input.addEventListener('input', function () { quranFilter = input.value; drawList(); });
  }

  function searchAyahs(nq, limit) {
    if (!normCache) {
      normCache = [];
      window.QURAN.surahs.forEach(function (s) {
        normCache.push(s.ayahs.map(normalizeAr));
      });
    }
    var out = [];
    for (var n = 1; n <= 114 && out.length < limit; n++) {
      var arr = normCache[n - 1];
      for (var i = 0; i < arr.length && out.length < limit; i++) {
        var pos = arr[i].indexOf(nq);
        if (pos !== -1) {
          var raw = window.QURAN.surahs[n - 1].ayahs[i];
          var words = raw.split(' ');
          var start = Math.max(0, pos - 30);
          out.push({ n: n, i: i, snip: '…' + raw.slice(Math.max(0, raw.length * start / Math.max(1, arr[i].length))).slice(0, 110) + '…' });
        }
      }
    }
    return out;
  }

  function quranSurahView(n, ayahParam) {
    var num = parseInt(n, 10);
    view.innerHTML = '<a class="back" href="#/quran">› المصحف</a><div id="qBody"><p class="muted small">بحمّل…</p></div>';
    loadQuran(function (err) {
      var box = document.getElementById('qBody');
      if (!box) return;
      if (err || !window.QURAN || !window.QURAN.surahs[num - 1]) {
        box.innerHTML = '<div class="card"><p class="small" style="margin:0">النص مش محمّل. افتح النت مرة واحدة وهو هيتخزن على الموبايل.</p></div>';
        return;
      }
      var s = window.QURAN.surahs[num - 1];
      var bsm = basmala();
      var showBasmala = num !== 1 && num !== 9 && s.ayahs[0].indexOf(bsm) === 0;
      var firstText = showBasmala ? s.ayahs[0].slice(bsm.length).replace(/^\s+/, '') : s.ayahs[0];
      var startIdx = ayahParam ? Math.max(0, Math.min(s.ayahs.length - 1, parseInt(ayahParam, 10))) : -1;

      var ayahs = s.ayahs.map(function (t, i) {
        var text = i === 0 ? firstText : t;
        return '<div class="ayah" data-i="' + i + '" id="ay-' + i + '">' +
          '<div class="arow"><button class="play" data-play="' + i + '" aria-label="تشغيل الآية">▶</button>' +
          '<span class="atxt">' + text + '</span>' +
          '<span class="anum">' + arNum(i + 1) + '</span></div></div>';
      }).join('');

      box.innerHTML =
        '<div class="card tight">' +
          '<div class="row"><div><div style="font-size:19px;font-weight:700">' + s.name + '</div>' +
          '<div class="small muted">' + (s.type === 'Meccan' ? 'مكية' : 'مدنية') + ' — ' + arNum(s.ayahs.length) + ' آية — ترتيبها ' + arNum(s.n) + '</div></div>' +
          '<button class="btn" id="playSurah" style="padding:9px 12px">▶ اسمع السورة</button></div>' +
        '</div>' +
        (showBasmala ? '<p class="basmala">' + bsm + '</p>' : '') +
        '<div id="ayahs">' + ayahs + '</div>' +
        '<p class="footnote">النص من مصحف المدينة (رسم عثماني) — بدون أي تعديل. الصوت من سيرفر islamic.network ومحتاج إنترنت.</p>' +
        '<div class="row" style="margin:0 2px 24px">' +
          (num > 1 ? '<a class="btn" href="#/quran/' + (num - 1) + '">السورة السابقة</a>' : '<span></span>') +
          (num < 114 ? '<a class="btn" href="#/quran/' + (num + 1) + '">السورة التالية</a>' : '<span></span>') +
        '</div>';

      quranState.last = { n: num, i: startIdx >= 0 ? startIdx : 0 };
      saveQuran();

      if (startIdx > 0) {
        var el = document.getElementById('ay-' + startIdx);
        if (el) setTimeout(function () { el.scrollIntoView({ block: 'center' }); el.classList.add('flash'); }, 120);
      }

      box.querySelectorAll('[data-play]').forEach(function (b) {
        b.addEventListener('click', function () {
          playAyah(num, +b.getAttribute('data-play'), false);
        });
      });
      document.getElementById('playSurah').addEventListener('click', function () { playSurah(num); });
      if (!navigator.onLine) toast('الصوت محتاج إنترنت — النص شغال عادي');
    });
  }

  function quranSettingsView() {
    view.innerHTML = '<a class="back" href="#/quran">› المصحف</a>' +
      '<h2 class="section">القارئ</h2>' +
      '<div class="list">' + RECITERS.map(function (r) {
        var on = r.id === quranState.reciter;
        return '<button class="item" data-rec="' + r.id + '" style="font-family:inherit;cursor:pointer;text-align:right;' + (on ? 'border-color:var(--gold)' : '') + '">' +
          '<span class="num">' + (on ? '✓' : '•') + '</span><span class="body"><b>' + r.name + '</b><p>' + (r.surah ? 'السورة كاملة آية ورا آية أو ملف واحد' : 'آية آية') + '</p></span></button>';
      }).join('') + '</div>' +
      '<p class="footnote">الصوت من cdn.islamic.network — مجاني وبدون تسجيل، ومحتاج إنترنت وقت السماع.</p>';
    view.querySelectorAll('[data-rec]').forEach(function (b) {
      b.addEventListener('click', function () {
        quranState.reciter = b.getAttribute('data-rec');
        saveQuran(); render();
      });
    });
  }


  /* ---------- Asma Allah ---------- */
  var namesFilter = '';
  function namesView() {
    var list = window.ASMA || [];
    view.innerHTML = '<a class="back" href="#/more">› المزيد</a>' +
      '<h2 class="section">أسماء الله الحسنى</h2>' +
      '<input class="input" id="nSearch" placeholder="دوّر على اسم أو معنى…" value="' + esc(namesFilter) + '" autocomplete="off">' +
      '<div class="row" style="margin:10px 2px 6px"><span class="small muted" id="nCount"></span></div>' +
      '<div id="nList"></div>' +
      '<p class="footnote">الأسماء ومعانيها من quranapi.misryoum.com — منقولة كما هي.</p>';
    function draw() {
      var q = normalizeAr(namesFilter);
      var items = list.filter(function (x) { return !q || normalizeAr(x.name).indexOf(q) !== -1 || normalizeAr(x.text).indexOf(q) !== -1; });
      document.getElementById('nCount').textContent = items.length + ' من ' + list.length;
      document.getElementById('nList').innerHTML = items.map(function (x) {
        return '<div class="nameitem"><p class="nm">' + esc(x.name) + '</p><p class="mn">' + esc(x.text) + '</p></div>';
      }).join('') || '<p class="muted small">مفيش نتيجة</p>';
    }
    draw();
    var input = document.getElementById('nSearch');
    input.addEventListener('input', function () { namesFilter = input.value; draw(); });
  }

  /* ---------- Khitma ---------- */
  var KHITMA_KEY = 'sakina.khitma.v1';
  function khitmaState() { return load(KHITMA_KEY, { days: 30, done: {} }); }
  function globalToRef(g) {
    ensureOffsets();
    for (var n = 1; n <= 114; n++) {
      var start = AYAH_OFFSETS[n - 1];
      var len = window.QURAN.surahs[n - 1].ayahs.length;
      if (g <= start + len) return { n: n, i: g - start - 1 };
    }
    return { n: 114, i: 5 };
  }
  function khitmaPortion(day, days) {
    var total = 6236;
    var from = Math.floor((day - 1) * total / days) + 1;
    var to = Math.floor(day * total / days);
    if (to < from) to = from;
    return { from: globalToRef(from), to: globalToRef(to), fromG: from, toG: to };
  }
  function khitmaView() {
    view.innerHTML = '<a class="back" href="#/quran">› المصحف</a><h2 class="section">الختمة</h2><p class="muted small" id="kLoad">بحمّل…</p>';
    loadQuran(function (err) {
      if (err || !window.QURAN) {
        var l = document.getElementById('kLoad');
        if (l) l.textContent = 'النص مش محمّل. افتح النت مرة واحدة.';
        return;
      }
      drawKhitma();
    });
  }
  function drawKhitma() {
    var st = khitmaState();
    var doneCount = Object.keys(st.done).filter(function (k) { return st.done[k]; }).length;
    var pct = Math.round(doneCount / st.days * 100);
    var rows = '';
    for (var d = 1; d <= st.days; d++) {
      var p = khitmaPortion(d, st.days);
      var sn = window.QURAN.surahs;
      var fromName = sn[p.from.n - 1].name, toName = sn[p.to.n - 1].name;
      var label = fromName + ' ' + arNum(p.from.i + 1) + ' — ' + (p.to.n === p.from.n ? '' : toName + ' ') + arNum(p.to.i + 1);
      rows += '<div class="kday' + (st.done[d] ? ' done' : '') + '">' +
        '<span class="knum">' + arNum(d) + '</span>' +
        '<a class="kbody" href="#/quran/' + p.from.n + '?a=' + p.from.i + '" style="text-decoration:none;color:inherit"><b>' + esc(label) + '</b>' +
        '<p>' + arNum(p.toG - p.fromG + 1) + ' آية</p></a>' +
        '<button class="kbtn" data-kday="' + d + '">' + (st.done[d] ? '✓ تم' : 'تم') + '</button></div>';
    }
    view.innerHTML = '<a class="back" href="#/quran">› المصحف</a>' +
      '<h2 class="section">الختمة</h2>' +
      '<div class="card tight">' +
        '<div class="row"><div><div style="font-weight:600">' + (doneCount >= st.days ? 'خلصت الختمة' : 'خلصت ' + arNum(doneCount) + ' من ' + arNum(st.days) + ' يوم') + '</div>' +
        '<div class="small muted">باقي ' + arNum(Math.max(0, st.days - doneCount)) + ' يوم</div></div><span class="badge">' + pct + '%</span></div>' +
        '<div class="progress"><i style="width:' + pct + '%"></i></div>' +
        '<div class="seg" style="margin-top:12px">' +
          [30, 60, 90].map(function (n) { return '<button class="btn' + (st.days === n ? ' on' : '') + '" data-kdays="' + n + '">' + n + ' يوم</button>'; }).join('') +
        '</div>' +
        '<div class="row" style="margin-top:10px;gap:8px"><input class="input" id="kCustom" inputmode="numeric" placeholder="عدد أيام تاني" style="flex:1">' +
        '<button class="btn" id="kSet">ظبط</button></div>' +
      '</div>' +
      '<div id="kList">' + rows + '</div>' +
      '<p class="footnote">التقسيم على عدد الآيات (٦٢٣٦ آية) بالسوا، ومحفوظ على جهازك.</p>';

    view.querySelectorAll('[data-kday]').forEach(function (b) {
      b.addEventListener('click', function () {
        var state = khitmaState();
        var d = b.getAttribute('data-kday');
        state.done[d] = !state.done[d];
        save(KHITMA_KEY, state);
        render();
      });
    });
    view.querySelectorAll('[data-kdays]').forEach(function (b) {
      b.addEventListener('click', function () {
        var state = khitmaState();
        state.days = parseInt(b.getAttribute('data-kdays'), 10);
        state.done = {};
        save(KHITMA_KEY, state);
        render();
      });
    });
    document.getElementById('kSet').addEventListener('click', function () {
      var v = parseInt(document.getElementById('kCustom').value, 10);
      if (!v || v < 1 || v > 365) { toast('اكتب عدد أيام بين ١ و٣٦٥'); return; }
      var state = khitmaState();
      state.days = v; state.done = {};
      save(KHITMA_KEY, state);
      render();
    });
  }

  /* ---------- Zakat ---------- */
  var ZAKAT_KEY = 'sakina.zakat.v1';
  function zakatState() {
    return load(ZAKAT_KEY, {
      cash: '', bank: '', goldG: '', goldK: '21', goldPrice: '', silverG: '', silverPrice: '',
      invest: '', owedToMe: '', debts: '', shortTerm: '', nisab: 'silver'
    });
  }
  function num(v) { var n = parseFloat(String(v).replace(/[^0-9.]/g, '')); return isNaN(n) ? 0 : n; }

  function zakatCalc(z) {
    var Z = S.ZAKAT;
    var gold24 = num(z.goldG) * (num(z.goldK) / 24);
    var goldVal = gold24 * num(z.goldPrice);
    var silverVal = num(z.silverG) * num(z.silverPrice);
    var assets = num(z.cash) + num(z.bank) + goldVal + silverVal + num(z.invest) + num(z.owedToMe);
    var liabilities = num(z.debts) + num(z.shortTerm);
    var net = Math.max(0, assets - liabilities);
    var goldNisabVal = Z.goldNisabG * num(z.goldPrice);
    var silverNisabVal = Z.silverNisabG * num(z.silverPrice);
    var useGold = z.nisab === 'gold';
    var nisabVal = useGold ? goldNisabVal : silverNisabVal;
    var hasPrices = useGold ? num(z.goldPrice) > 0 : num(z.silverPrice) > 0;
    var reached = hasPrices && net >= nisabVal;
    return {
      goldVal: goldVal, silverVal: silverVal, assets: assets, liabilities: liabilities, net: net,
      nisabVal: nisabVal, useGold: useGold, hasPrices: hasPrices, reached: reached,
      zakat: reached ? net * Z.rate : 0
    };
  }

  function money(n) {
    var v = Math.round(n * 100) / 100;
    return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  }

  function zakatView() {
    var z = zakatState();
    function field(id, label, hint, val) {
      return '<label style="display:block;margin-bottom:12px"><span class="small muted" style="display:block;margin-bottom:5px">' + label +
        (hint ? ' <span style="opacity:.7">— ' + hint + '</span>' : '') + '</span>' +
        '<input class="input" inputmode="decimal" data-z="' + id + '" value="' + esc(val) + '" placeholder="0"></label>';
    }
    view.innerHTML = '<a class="back" href="#/more">› المزيد</a>' +
      '<h2 class="section">حساب الزكاة</h2>' +
      '<div class="card">' +
        field('cash', 'كاش في إيدك', 'المحفظة أو البيت', z.cash) +
        field('bank', 'فلوس في البنك', 'كل الحسابات', z.bank) +
        field('goldG', 'وزن الذهب (جرام)', '', z.goldG) +
        '<div style="display:flex;gap:10px;margin-bottom:12px">' +
          '<label style="flex:1"><span class="small muted" style="display:block;margin-bottom:5px">العيار</span>' +
          '<select class="input" data-z="goldK">' + ['24', '22', '21', '18', '14'].map(function (k) {
            return '<option value="' + k + '"' + (String(z.goldK) === k ? ' selected' : '') + '>' + k + '</option>';
          }).join('') + '</select></label>' +
          '<label style="flex:1"><span class="small muted" style="display:block;margin-bottom:5px">سعر جرام ٢٤ اليوم</span>' +
          '<input class="input" inputmode="decimal" data-z="goldPrice" value="' + esc(z.goldPrice) + '" placeholder="0"></label>' +
        '</div>' +
        field('silverG', 'وزن الفضة (جرام)', '', z.silverG) +
        field('silverPrice', 'سعر جرام الفضة', '', z.silverPrice) +
        field('invest', 'أسهم أو استثمارات', 'القيمة السوقية دلوقتي', z.invest) +
        field('owedToMe', 'فلوس ليك عند ناس', 'ديون مضمونة الرجوع', z.owedToMe) +
        field('debts', 'ديون عليك', '', z.debts) +
        field('shortTerm', 'التزامات خلال سنة', 'أقساط أو إيجار مستحق', z.shortTerm) +
        '<div class="small muted" style="margin:4px 0 6px">النصاب حسب</div>' +
        '<div class="seg" id="zNisab">' +
          '<button class="btn' + (z.nisab === 'silver' ? ' on' : '') + '" data-nisab="silver">الفضة (أحوط للفقراء)</button>' +
          '<button class="btn' + (z.nisab === 'gold' ? ' on' : '') + '" data-nisab="gold">الذهب</button>' +
        '</div>' +
      '</div>' +
      '<div id="zResult"></div>' +
      '<p class="footnote">الأسعار بتتغير كل يوم — اكتب سعر النهارده. النتيجة تقديرية، ولو مالك معقد (شركة، عقار للتجارة، ديون متعثرة) اسأل عالم.</p>';

    function update() {
      var st = zakatState();
      var r = zakatCalc(st);
      var box = document.getElementById('zResult');
      var nisabLine = r.hasPrices
        ? 'النصاب: ' + money(r.nisabVal) + ' جنيه (' + (r.useGold ? '٨٥ جرام ذهب' : '٥٩٥ جرام فضة') + ' × السعر اللي كتبته)'
        : 'اكتب سعر ' + (r.useGold ? 'جرام الذهب' : 'جرام الفضة') + ' عشان نحسب النصاب';
      var verdict = !r.hasPrices ? '' : (r.reached
        ? '<div class="countdown" style="margin-top:10px">الزكاة المستحقة: <b>' + money(r.zakat) + ' جنيه</b></div>'
        : '<div class="countdown" style="margin-top:10px">مالك أقل من النصاب — مفيش زكاة</div>');
      var bar = document.getElementById('zBar');
      if (!bar) { bar = document.createElement('div'); bar.id = 'zBar'; bar.className = 'player'; document.body.appendChild(bar); }
      bar.innerHTML = '<div class="pinfo"><b>الصافي: ' + money(r.net) + ' جنيه</b><span class="small muted">' +
        (r.reached ? 'الزكاة: ' + money(r.zakat) + ' جنيه' : (r.hasPrices ? 'أقل من النصاب' : 'اكتب سعر ' + (r.useGold ? 'الذهب' : 'الفضة'))) + '</span></div>';
      box.innerHTML = '<div class="card">' +
        '<div class="row"><span class="small muted">إجمالي اللي معاك</span><span>' + money(r.assets) + ' جنيه</span></div>' +
        '<div class="row" style="margin-top:6px"><span class="small muted">اللي عليك</span><span>' + money(r.liabilities) + ' جنيه</span></div>' +
        '<div class="row" style="margin-top:6px"><span class="small muted">الصافي</span><b>' + money(r.net) + ' جنيه</b></div>' +
        '<div class="small muted" style="margin-top:10px">' + nisabLine + '</div>' +
        verdict +
        '</div>';
    }

    view.querySelectorAll('[data-z]').forEach(function (el) {
      el.addEventListener('input', function () {
        var st = zakatState();
        st[el.getAttribute('data-z')] = el.value;
        save(ZAKAT_KEY, st);
        update();
      });
      el.addEventListener('change', function () {
        var st = zakatState();
        st[el.getAttribute('data-z')] = el.value;
        save(ZAKAT_KEY, st);
        update();
      });
    });
    view.querySelectorAll('[data-nisab]').forEach(function (b) {
      b.addEventListener('click', function () {
        var st = zakatState();
        st.nisab = b.getAttribute('data-nisab');
        save(ZAKAT_KEY, st);
        render();
      });
    });
    update();
  }

  /* ---------- audio ---------- */
  var audioEl = null;
  var audioState = { active: false, playing: false, surah: 0, idx: 0, seq: false, label: '' };

  function ensureAudio() {
    if (audioEl) return audioEl;
    audioEl = new Audio();
    audioEl.preload = 'none';
    audioEl.setAttribute('playsinline', '');
    audioEl.style.display = 'none';
    document.body.appendChild(audioEl);
    audioEl.addEventListener('ended', function () {
      if (audioState.seq) {
        var s = window.QURAN.surahs[audioState.surah - 1];
        if (audioState.idx + 1 < s.ayahs.length) {
          playAyah(audioState.surah, audioState.idx + 1, true);
          return;
        }
      }
      audioState.playing = false;
      renderPlayer();
    });
    audioEl.addEventListener('error', function () {
      audioState.playing = false;
      renderPlayer();
      toast(navigator.onLine ? 'مش عارف أشغّل الصوت دلوقتي' : 'الصوت محتاج إنترنت');
    });
    return audioEl;
  }

  function audioUrl(kind, surah, idx) {
    var r = reciterObj();
    if (kind === 'surah') return 'https://cdn.islamic.network/quran/audio-surah/128/' + r.id + '/' + surah + '.mp3';
    return 'https://cdn.islamic.network/quran/audio/128/' + r.id + '/' + globalAyah(surah, idx) + '.mp3';
  }

  function playSurah(n) {
    if (!navigator.onLine) { toast('الصوت محتاج إنترنت'); return; }
    var r = reciterObj();
    ensureAudio();
    audioState = { active: true, playing: true, surah: n, idx: 0, seq: !r.surah, label: window.QURAN.surahs[n - 1].name };
    if (r.surah) {
      audioEl.src = audioUrl('surah', n, 0);
      highlightAyah(-1);
    } else {
      audioEl.src = audioUrl('ayah', n, 0);
      highlightAyah(0);
    }
    audioEl.play().catch(function () { toast('الصوت محتاج إنترنت'); audioState.playing = false; renderPlayer(); });
    renderPlayer();
  }

  function playAyah(n, i, fromSeq) {
    if (!navigator.onLine) { toast('الصوت محتاج إنترنت'); return; }
    ensureAudio();
    var r = reciterObj();
    audioState = { active: true, playing: true, surah: n, idx: i, seq: fromSeq || !r.surah, label: window.QURAN.surahs[n - 1].name + ' — آية ' + arNum(i + 1) };
    audioEl.src = audioUrl('ayah', n, i);
    audioEl.play().catch(function () { toast('الصوت محتاج إنترنت'); audioState.playing = false; renderPlayer(); });
    highlightAyah(i);
    renderPlayer();
  }

  function highlightAyah(i) {
    document.querySelectorAll('.ayah.playing').forEach(function (e) { e.classList.remove('playing'); });
    if (i >= 0) {
      var el = document.getElementById('ay-' + i);
      if (el) { el.classList.add('playing'); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    }
  }

  function renderPlayer() {
    var old = document.getElementById('player');
    if (old) old.remove();
    if (!audioState.active) return;
    var bar = document.createElement('div');
    bar.className = 'player';
    bar.id = 'player';
    bar.innerHTML = '<div class="pinfo"><b>' + esc(audioState.label) + '</b><span class="small muted">' + reciterObj().name + '</span></div>' +
      '<button class="pbtn" id="pToggle">' + (audioState.playing ? '⏸' : '▶') + '</button>' +
      '<button class="pbtn" id="pClose">✕</button>';
    document.body.appendChild(bar);
    document.getElementById('pToggle').addEventListener('click', function () {
      if (!audioEl) return;
      if (audioState.playing) { audioEl.pause(); audioState.playing = false; }
      else { audioEl.play().catch(function () {}); audioState.playing = true; }
      renderPlayer();
    });
    document.getElementById('pClose').addEventListener('click', function () {
      if (audioEl) { audioEl.pause(); audioEl.removeAttribute('src'); }
      audioState = { active: false, playing: false, surah: 0, idx: 0, seq: false, label: '' };
      highlightAyah(-1);
      renderPlayer();
    });
  }

  /* ---------- router ---------- */
  var timers = [];
  function clearTimers() {
    timers.forEach(function (t) { clearInterval(t); });
    timers = [];
    if (compassHandler) {
      window.removeEventListener('deviceorientationabsolute', compassHandler, true);
      window.removeEventListener('deviceorientation', compassHandler, true);
      compassHandler = null;
    }
  }

  function render() {
    clearTimers();
    applyLook();
    var zb = document.getElementById('zBar');
    if (zb) zb.remove();
    var hash = location.hash.replace(/^#\/?/, '') || 'home';
    var parts = hash.split('/');
    var root = parts[0] || 'home';
    var hijriEl = document.getElementById('hijri');
    if (hijriEl) hijriEl.textContent = hijriText(new Date()) || '';

    if (root === 'home') { setTab('home'); homeView(); }
    else if (root === 'adhkar') {
      setTab('adhkar');
      if (parts[1]) adhkarDetail(parts[1]); else adhkarListView();
    }
    else if (root === 'duas') { setTab('adhkar'); duasView(); }
    else if (root === 'names') { setTab('more'); namesView(); }
    else if (root === 'khitma') { setTab('quran'); khitmaView(); }
    else if (root === 'hajj') {
      setTab('hajj');
      if (parts[1]) hajjDetail(parts[1]); else hajjListView();
    }
    else if (root === 'ramadan') {
      setTab('ramadan');
      if (parts[1]) ramadanDayView(parts[1]); else ramadanView();
    }
    else if (root === 'quran') {
      setTab('quran');
      var qp = (parts[1] || '').split('?')[0];
      var qa = (hash.split('?')[1] || '');
      if (!qp) quranIndexView();
      else if (qp === 'settings') quranSettingsView();
      else quranSurahView(qp, qa.indexOf('a=') === 0 ? qa.slice(2) : null);
    }
    else if (root === 'more') { setTab('more'); moreView(); }
    else if (root === 'zakat') { setTab('more'); zakatView(); }
    else if (root === 'cities') { setTab('more'); citiesView(); }
    else if (root === 'qibla') { setTab('home'); qiblaView(); }
    else if (root === 'tasbih') { setTab('home'); tasbihView(); }
    else { location.hash = '#/home'; }
    window.scrollTo(0, 0);
  }

  window.addEventListener('hashchange', render);
  document.addEventListener('DOMContentLoaded', render);
  if (document.readyState !== 'loading') render();

  /* ---------- service worker ---------- */
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    });
  }
})();
