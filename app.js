(() => {
  const C = window.APP_CONFIG || {};
  const $ = s => document.querySelector(s);
  const MAX_PAR = 2, MAX_SIDE = 2000, QUALITY = 0.85;

  const slug = ((new URLSearchParams(location.search).get('e')) || C.DEFAULT_EVENT || 'main')
    .toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40) || 'main';

  const store = {
    get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };

  const el = {
    finder: $('#finder'), video: $('#video'), off: $('#off'), offTitle: $('#offTitle'), offBody: $('#offBody'),
    hint: $('#hint'), flash: $('#flash'), shutter: $('#shutter'), flip: $('#flip'),
    gal: $('#gal'), galLabel: $('#galLabel'), nativeCam: $('#nativeCam'),
    tray: $('#tray'), send: $('#send'), sendline: $('#sendline'),
    count: $('#count'), eventName: $('#eventName'), who: $('#who'),
    sheet: $('#sheet'), nameInput: $('#nameInput'), passInput: $('#passInput'),
    passRow: $('#passRow'), passErr: $('#passErr')
  };

  let facing = 'environment', stream = null, needPass = false, closed = false;
  let count = null;
  const items = [];
  let active = 0;

  /* ---------- ชื่อผู้ถ่าย / รหัส ---------- */
  function paintWho() { el.who.textContent = store.get('who') || 'ไม่ระบุชื่อ'; }
  paintWho();
  el.eventName.textContent = C.EVENT_NAME || 'ภาพบรรยากาศงาน';

  function openSheet(wrongPass) {
    el.nameInput.value = store.get('who');
    el.passInput.value = '';
    el.passRow.hidden = !needPass;
    el.passErr.hidden = !wrongPass;
    if (!el.sheet.open) el.sheet.showModal();
  }
  $('#whoBtn').onclick = () => openSheet(false);
  $('#sheetForm').addEventListener('submit', () => {
    store.set('who', el.nameInput.value.trim());
    if (needPass && el.passInput.value) store.set('pass', el.passInput.value);
    paintWho();
  });

  /* ---------- Apps Script (ไดรฟ์) ---------- */
  const gasReady = () => C.GAS_URL && !/PASTE_DEPLOYMENT_ID/.test(C.GAS_URL);

  async function loadGasConfig() {
    if (!gasReady()) return;
    try {
      const r = await fetch(C.GAS_URL + '?action=config');
      const j = await r.json();
      if (j.ok) {
        needPass = !!j.needPasscode;
        if (needPass && !store.get('pass')) openSheet(false);
      }
    } catch (e) { /* ใช้งานต่อได้ รหัสจะถูกตรวจตอนอัปโหลด */ }
  }

  async function uploadToDrive(it) {
    if (!gasReady()) throw coded('ผู้ดูแลยังไม่ได้ตั้งค่าลิงก์ไดรฟ์', 'NO_CONFIG');
    let r;
    try {
      r = await fetch(C.GAS_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'upload', slug,
          uploader: store.get('who'), passcode: store.get('pass'),
          data: it.b64
        })
      });
    } catch (e) { throw coded('ส่งไม่ได้ ตรวจสัญญาณอินเทอร์เน็ต', 'NETWORK'); }
    let j;
    try { j = await r.json(); } catch (e) { throw coded('เซิร์ฟเวอร์ตอบกลับไม่ถูกต้อง', 'BAD_RESPONSE'); }
    if (!j.ok) throw coded(j.error || 'อัปโหลดไม่สำเร็จ', j.code);
  }
  function coded(msg, code) { const e = new Error(msg); e.code = code; return e; }

  /* ---------- Supabase (ชื่องาน, ตัวนับ) ---------- */
  const sbReady = () => C.SUPABASE_URL && C.SUPABASE_ANON_KEY;
  async function sb(path, opts) {
    const r = await fetch(C.SUPABASE_URL + '/rest/v1/' + path, Object.assign({}, opts, {
      headers: {
        apikey: C.SUPABASE_ANON_KEY,
        Authorization: 'Bearer ' + C.SUPABASE_ANON_KEY,
        'Content-Type': 'application/json'
      }
    }));
    if (!r.ok) throw new Error('supabase ' + r.status);
    return r.json();
  }
  async function loadEvent() {
    if (!sbReady()) return;
    try {
      const rows = await sb('events?slug=eq.' + slug + '&select=name,active');
      if (rows[0]) {
        el.eventName.textContent = rows[0].name;
        document.title = rows[0].name;
      } else if (slug !== (C.DEFAULT_EVENT || 'main')) {
        closeEvent('ไม่พบงานนี้', 'ตรวจลิงก์ที่ได้รับจากผู้จัดอีกครั้ง');
      }
    } catch (e) {}
  }
  async function loadCount() {
    if (!sbReady()) { el.count.parentElement.textContent = 'ไดรฟ์กลางของงาน'; return; }
    try {
      count = await sb('rpc/event_photo_count', { method: 'POST', body: JSON.stringify({ p_slug: slug }) });
      paintCount();
    } catch (e) {}
  }
  function paintCount() { if (count !== null) el.count.textContent = count.toLocaleString('th-TH'); }

  function closeEvent(title, body) {
    closed = true;
    stopCamera();
    el.finder.dataset.state = 'off';
    el.offTitle.textContent = title;
    el.offBody.textContent = body;
    el.off.hidden = false;
    $('#retryCam').hidden = true;
    el.hint.hidden = true;
    el.shutter.disabled = true;
    el.flip.setAttribute('aria-disabled', 'true');
    el.galLabel.setAttribute('aria-disabled', 'true');
  }

  /* ---------- กล้อง ---------- */
  function showOff(title, body) {
    el.finder.dataset.state = 'off';
    el.offTitle.textContent = title;
    el.offBody.textContent = body;
    el.off.hidden = false;
    $('#retryCam').hidden = false;
    el.hint.hidden = true;
  }
  function stopCamera() {
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    el.video.srcObject = null;
  }
  async function startCamera() {
    if (closed) return;
    stopCamera();
    el.off.hidden = true;
    el.hint.hidden = false;
    el.finder.dataset.state = 'starting';
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return showOff('ยังเปิดกล้องในหน้านี้ไม่ได้', 'กดปุ่มชัตเตอร์เพื่อถ่ายด้วยกล้องของเครื่อง หรือเลือกภาพจากอัลบั้ม');
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facing }, width: { ideal: 1920 } }, audio: false
      });
      el.video.srcObject = stream;
      await el.video.play().catch(() => {});
      el.finder.dataset.state = 'live';
      el.finder.classList.toggle('mirror', facing === 'user');
    } catch (e) {
      const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      showOff(denied ? 'ยังไม่ได้อนุญาตให้ใช้กล้อง' : 'ยังเปิดกล้องในหน้านี้ไม่ได้',
        denied ? 'อนุญาตกล้องในเบราว์เซอร์แล้วกดลองอีกครั้ง หรือกดชัตเตอร์เพื่อถ่ายด้วยกล้องของเครื่อง'
               : 'กดปุ่มชัตเตอร์เพื่อถ่ายด้วยกล้องของเครื่อง หรือเลือกภาพจากอัลบั้ม');
    }
  }
  $('#retryCam').onclick = startCamera;
  el.flip.onclick = () => { facing = facing === 'user' ? 'environment' : 'user'; startCamera(); };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopCamera(); else if (!el.sheet.open) startCamera();
  });

  /* ---------- ถ่าย / เลือกภาพ ---------- */
  function encode(src, sw, sh) {
    const s = Math.min(1, MAX_SIDE / Math.max(sw, sh));
    const w = Math.round(sw * s), h = Math.round(sh * s);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(src, 0, 0, w, h);
    const t = document.createElement('canvas');
    const ts = Math.min(1, 160 / Math.max(w, h));
    t.width = Math.round(w * ts); t.height = Math.round(h * ts);
    t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
    return { b64: c.toDataURL('image/jpeg', QUALITY).split(',')[1], thumb: t.toDataURL('image/jpeg', 0.7) };
  }
  function fileToImage(file) {
    return new Promise((res, rej) => {
      const u = URL.createObjectURL(file), i = new Image();
      i.onload = () => { URL.revokeObjectURL(u); res(i); };
      i.onerror = () => { URL.revokeObjectURL(u); rej(new Error('เปิดไฟล์ภาพไม่ได้')); };
      i.src = u;
    });
  }

  el.shutter.onclick = () => {
    if (closed) return;
    if (el.finder.dataset.state === 'live' && el.video.videoWidth) {
      el.flash.classList.remove('on'); void el.flash.offsetWidth; el.flash.classList.add('on');
      if (navigator.vibrate) navigator.vibrate(15);
      addShot(encode(el.video, el.video.videoWidth, el.video.videoHeight));
    } else {
      el.nativeCam.click();
    }
  };

  async function handleFiles(files) {
    for (const f of Array.from(files)) {
      if (!/^image\//.test(f.type) && !/\.(heic|heif)$/i.test(f.name)) continue;
      try {
        const img = await fileToImage(f);
        addShot(encode(img, img.naturalWidth, img.naturalHeight));
      } catch (e) {
        addShot(null, e.message);
      }
    }
  }
  [el.gal, el.nativeCam].forEach(inp => inp.addEventListener('change', e => {
    handleFiles(e.target.files);
    e.target.value = '';
  }));

  /* ---------- คิวอัปโหลด ---------- */
  function addShot(enc, failMsg) {
    const it = { b64: enc && enc.b64, thumb: enc && enc.thumb, state: failMsg ? 'err' : 'wait', msg: failMsg || '', tries: 0 };
    it.node = document.createElement('button');
    it.node.type = 'button';
    it.node.className = 'shot';
    it.node.innerHTML = '<img alt=""><span class="tag"></span>';
    if (it.thumb) it.node.querySelector('img').src = it.thumb;
    it.node.onclick = () => { if (it.state === 'err' && it.b64) { it.state = 'wait'; it.tries = 0; pump(); } };
    el.tray.prepend(it.node);
    items.push(it);
    pump();
  }

  function paint(it) {
    it.node.dataset.s = it.state;
    const tag = it.node.querySelector('.tag');
    const labels = { wait: '', up: '', ok: '', err: it.b64 ? 'ลองใหม่' : 'ข้าม' };
    tag.textContent = labels[it.state];
    tag.hidden = !labels[it.state];
    it.node.setAttribute('aria-label',
      { wait: 'รอส่ง', up: 'กำลังส่งเข้าไดรฟ์', ok: 'ส่งเข้าไดรฟ์แล้ว', err: it.msg + ' แตะเพื่อลองใหม่' }[it.state]);
  }
  function paintSummary() {
    el.send.hidden = items.length === 0;
    const ok = items.filter(x => x.state === 'ok').length;
    const bad = items.filter(x => x.state === 'err').length;
    el.sendline.textContent = 'ส่งเข้าไดรฟ์แล้ว ' + ok + ' จาก ' + items.length + ' ภาพ' +
      (bad ? ' · ' + bad + ' ภาพส่งไม่สำเร็จ แตะที่ภาพเพื่อลองใหม่' : '');
  }

  function pump() {
    items.forEach(paint);
    paintSummary();
    while (active < MAX_PAR) {
      const next = items.find(x => x.state === 'wait');
      if (!next) break;
      send(next);
    }
  }

  async function send(it) {
    active++;
    it.state = 'up'; paint(it);
    try {
      await uploadToDrive(it);
      it.state = 'ok';
      it.b64 = null;
      if (count !== null) { count++; paintCount(); }
    } catch (e) {
      it.msg = e.message;
      if (e.code === 'BAD_PASSCODE') {
        store.set('pass', '');
        it.state = 'err';
        openSheet(true);
      } else if (e.code === 'NETWORK' && it.tries < 1) {
        it.tries++;
        it.state = 'wait';
        setTimeout(pump, 2500);
      } else {
        it.state = 'err';
      }
    }
    active--;
    pump();
  }

  /* ---------- เริ่มทำงาน ---------- */
  loadEvent();
  loadCount();
  setInterval(() => { if (!document.hidden) loadCount(); }, 20000);
  loadGasConfig();
  startCamera();
})();
