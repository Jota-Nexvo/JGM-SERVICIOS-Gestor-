/* JGM SERVICIOS — Gestor de clientes y cobros
   Fase 1: modelo de datos + persistencia localStorage, seed, layout y navegación.
   Fase 2: Clientes — lista con secciones + buscador, ficha, CRUD, WhatsApp.
   Modelo y lógica replicados del prototipo (JGM Gestor.dc.html). */

(function () {
  'use strict';

  var STORAGE_KEY = 'jgm_gestor_v1';

  // ===== Utilidades =====
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function initials(name) {
    return (name || '?').trim().split(/\s+/).slice(0, 2).map(function (w) { return w[0]; }).join('').toUpperCase();
  }
  // Normaliza para búsqueda: minúsculas y sin tildes/ñ (ramon = Ramón, dona = Doña)
  function norm(s) {
    return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  // ===== Fechas =====
  function localIso(dt) {
    var p = function (x) { return String(x).padStart(2, '0'); };
    return dt.getFullYear() + '-' + p(dt.getMonth() + 1) + '-' + p(dt.getDate());
  }
  function todayIso() { return localIso(new Date()); }
  function dIso(off) { var d = new Date(); d.setDate(d.getDate() + off); return localIso(d); }
  function daysBetween(a, b) {
    var pa = a.split('-').map(Number), pb = b.split('-').map(Number);
    return Math.round((new Date(pb[0], pb[1] - 1, pb[2]) - new Date(pa[0], pa[1] - 1, pa[2])) / 864e5);
  }
  function addDaysIso(iso, n) {
    var p = iso.split('-').map(Number);
    return localIso(new Date(p[0], p[1] - 1, p[2] + n));
  }
  function dd(iso) { if (!iso) return ''; var p = iso.split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
  function ddShort(iso) { if (!iso) return ''; var p = iso.split('-'); return p[2] + '/' + p[1]; }

  // ===== Dinero (₲ sin decimales, puntos de miles) =====
  function dots(n) {
    n = Math.round(Number(n) || 0);
    return String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }
  function fmtG(n) { return '₲ ' + dots(n); }
  // Con signo: para resultados que pueden ser negativos (caja, margen, neto)
  function fmtGS(n) { return (Math.round(Number(n) || 0) < 0 ? '− ' : '') + '₲ ' + dots(n); }
  function mill(n) {
    n = Number(n) || 0;
    if (n >= 1e6) { return (Math.round(n / 1e5) / 10).toString().replace('.', ',') + ' M'; }
    return dots(n);
  }

  // ===== Cálculos =====
  // Parte de las devoluciones que bajó la deuda de una venta o un trabajo
  function docCredits(x) {
    return (x.returns || []).reduce(function (a, r) { return a + (Number(r.credit) || 0); }, 0);
  }
  function jobPaid(j) {
    if (!j.credit) return Number(j.price) || 0;
    return (j.payments || []).reduce(function (a, p) { return a + (Number(p.amount) || 0); }, 0);
  }
  function jobBalance(j) {
    if (!j.credit) return 0;
    return Math.max(0, (Number(j.price) || 0) - jobPaid(j) - docCredits(j));
  }
  // Ventas de productos (Etapa C3): misma mecánica de saldo que los trabajos
  function saleTotal(s) {
    return (s.items || []).reduce(function (a, it) { return a + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0); }, 0);
  }
  function salePaid(s) {
    if (!s.credit) return saleTotal(s);
    return (s.payments || []).reduce(function (a, p) { return a + (Number(p.amount) || 0); }, 0);
  }
  function saleBalance(s) {
    if (!s.credit) return 0;
    return Math.max(0, saleTotal(s) - salePaid(s) - docCredits(s));
  }
  // Costo (snapshot) de lo vendido en una venta o en los items de un trabajo
  function itemsCost(items) {
    return (items || []).reduce(function (a, it) { return a + (Number(it.qty) || 0) * (Number(it.unitCost) || 0); }, 0);
  }
  // Garantía de un item vendido: null si no tiene
  function warrantyInfo(dateIso, months) {
    var m = Number(months) || 0;
    if (m <= 0 || !dateIso) return null;
    var until = addMonthsIso(dateIso, m);
    return { until: until, active: until >= todayIso() };
  }

  // ===== Datos =====
  function defaultCats() { return ['Perforación', 'Mantenimiento', 'Motobomba', 'Pesca de equipo', 'Otro']; }
  function defaultExpenseCats() { return ['Movilidad', 'Combustible', 'Viáticos', 'Personal', 'Productos/Materiales', 'Otro']; }
  function defaultProductCats() { return ['Motor', 'Bomba', 'Relé', 'Repuesto', 'Otro']; }
  var VIATICO_SUBS = ['Desayuno', 'Almuerzo', 'Cena', 'Hospedaje'];
  // Arranque en blanco: la app empieza vacía para cargar datos reales.
  function seedData() {
    return {
      clients: [],
      jobs: [],
      expenses: [],
      staff: [],
      products: [],
      purchases: [],
      sales: [],
      settings: { categories: defaultCats(), expenseCategories: defaultExpenseCats(), productCategories: defaultProductCats(), remindDays: 3, notifEnabled: false, devices: [] },
      demo: false
    };
  }
  // Datos de ejemplo, opcionales (botón "Cargar datos de ejemplo" cuando está vacía).
  function demoData() {
    var d = dIso;
    // Datos de muestra ficticios y sin teléfonos (el repo puede ser público).
    var clients = [
      { id: 'c1', name: 'Cliente de ejemplo 1', phone: '', address: 'Luque', ci: '', notes: 'Datos de muestra — podés borrarlos.' },
      { id: 'c2', name: 'Cliente de ejemplo 2', phone: '', address: 'Pirayú', ci: '', notes: '' },
      { id: 'c3', name: 'Cliente de ejemplo 3', phone: '', address: 'J. Augusto Saldívar', ci: '', notes: '' },
      { id: 'c4', name: 'Cliente de ejemplo 4', phone: '', address: 'Itauguá', ci: '', notes: '' },
      { id: 'c5', name: 'Cliente de ejemplo 5', phone: '', address: 'Capiatá', ci: '', notes: '' },
      { id: 'c6', name: 'Cliente de ejemplo 6', phone: '', address: 'Areguá', ci: '', notes: '' }
    ];
    var jobs = [
      { id: 'j1', clientId: 'c1', category: 'Perforación', desc: 'Perforación de pozo artesiano 48 m, encamisado 4"', date: d(-53), price: 14500000, credit: true, remind: 3, payments: [{ id: 'p1', amount: 5000000, date: d(-53), note: 'Seña' }, { id: 'p2', amount: 3000000, date: d(-27), note: 'Pagó en su casa' }], dueDates: [{ id: 'd1', date: d(-4), done: false }, { id: 'd2', date: d(13), done: false }], photos: [] },
      { id: 'j2', clientId: 'c2', category: 'Perforación', desc: 'Perforación 52 m + motobomba sumergible 3 HP', date: d(-40), price: 15000000, credit: true, remind: 3, payments: [{ id: 'p3', amount: 4000000, date: d(-40), note: 'Seña' }, { id: 'p4', amount: 2000000, date: d(-20), note: '' }], dueDates: [{ id: 'd3', date: d(-2), done: false }, { id: 'd4', date: d(26), done: false }], photos: [] },
      { id: 'j3', clientId: 'c3', category: 'Motobomba', desc: 'Cambio de motobomba sumergible 2 HP', date: d(-8), price: 8200000, credit: true, remind: 3, payments: [{ id: 'p5', amount: 5000000, date: d(-8), note: 'Seña' }], dueDates: [{ id: 'd5', date: d(0), done: false }], photos: [] },
      { id: 'j4', clientId: 'c4', category: 'Mantenimiento', desc: 'Limpieza y desinfección de pozo + cambio de caños', date: d(-15), price: 2800000, credit: true, remind: 2, payments: [{ id: 'p6', amount: 700000, date: d(-15), note: 'Seña' }, { id: 'p7', amount: 700000, date: d(-1), note: '' }], dueDates: [{ id: 'd6', date: d(3), done: false }], photos: [] },
      { id: 'j5', clientId: 'c5', category: 'Pesca de equipo', desc: 'Pesca de bomba trancada a 60 m', date: d(-2), price: 4500000, credit: true, remind: 3, payments: [{ id: 'p8', amount: 2000000, date: d(-2), note: 'Seña' }, { id: 'p9', amount: 2500000, date: d(-1), note: 'Saldo total' }], dueDates: [{ id: 'd7', date: d(-1), done: true }], photos: [] },
      { id: 'j6', clientId: 'c6', category: 'Motobomba', desc: 'Motobomba sumergible 1.5 HP con instalación', date: d(-5), price: 6900000, credit: false, remind: 3, payments: [], dueDates: [], photos: [] }
    ];
    var staff = [
      { id: 's1', name: 'Personal de ejemplo 1', phone: '', ci: '', notes: 'Ayudante de perforación (dato de muestra).' },
      { id: 's2', name: 'Personal de ejemplo 2', phone: '', ci: '', notes: '' }
    ];
    var expenses = [
      { id: 'e1', date: d(-53), category: 'Combustible', subtype: '', amount: 450000, note: 'Nafta para la perforación', staffId: '', jobId: 'j1', photos: [] },
      { id: 'e2', date: d(-52), category: 'Personal', subtype: '', amount: 1200000, note: 'Ayudante, 3 jornales', staffId: 's1', jobId: 'j1', photos: [] },
      { id: 'e3', date: d(-40), category: 'Viáticos', subtype: 'Almuerzo', amount: 90000, note: '', staffId: '', jobId: '', photos: [] },
      { id: 'e4', date: d(-8), category: 'Productos/Materiales', subtype: '', amount: 700000, note: 'Caños y abrazaderas', staffId: '', jobId: 'j3', photos: [] },
      { id: 'e5', date: d(-2), category: 'Movilidad', subtype: '', amount: 120000, note: 'Flete del equipo', staffId: '', jobId: '', photos: [] }
    ];
    var products = [
      { id: 'pr1', name: 'Motor sumergible 1.5 HP (ejemplo)', category: 'Motor', notes: '', photos: [], cost: 1250000, price: 1900000, resale: 1750000, minPrice: 1600000, warranty: 12, stock: 4, minStock: 1, adjusts: [] },
      { id: 'pr2', name: 'Bomba sumergible 1.5 HP (ejemplo)', category: 'Bomba', notes: '', photos: [], cost: 750000, price: 1200000, resale: 1100000, minPrice: 1000000, warranty: 12, stock: 3, minStock: 1, adjusts: [{ id: 'aj1', date: d(-10), qty: 1, reason: 'Llegó con el cuerpo rajado' }] },
      { id: 'pr3', name: 'Relé falta de fase (ejemplo)', category: 'Relé', notes: '', photos: [], cost: 125000, price: 220000, resale: 200000, minPrice: 180000, warranty: 6, stock: 1, minStock: 2, adjusts: [] }
    ];
    var purchases = [
      {
        id: 'cp1', type: 'import', status: 'received', paidDate: d(-45), receivedDate: d(-12),
        note: 'Primer lote de China (ejemplo)', paidAmount: 8200000, totalFinal: 10250000,
        items: [
          { productId: 'pr1', qty: 5, unitBase: 1000000, unitCost: 1250000 },
          { productId: 'pr2', qty: 5, unitBase: 600000, unitCost: 750000 },
          { productId: 'pr3', qty: 2, unitBase: 100000, unitCost: 125000 }
        ]
      },
      {
        id: 'cp2', type: 'import', status: 'paid', paidDate: d(-3), receivedDate: '',
        note: 'Pedido en viaje (ejemplo)', paidAmount: 3000000, totalFinal: 0,
        items: [{ productId: 'pr3', qty: 30, unitBase: 100000 }]
      }
    ];
    var sales = [
      {
        id: 'v1', clientId: 'c6', date: d(-5), credit: false,
        items: [{ productId: 'pr3', qty: 1, unitPrice: 220000, unitCost: 125000, warrantyMonths: 6 }],
        payments: [], dueDates: []
      },
      {
        id: 'v2', clientId: 'c4', date: d(-3), credit: true,
        items: [
          { productId: 'pr1', qty: 1, unitPrice: 1900000, unitCost: 1250000, warrantyMonths: 12 },
          { productId: 'pr2', qty: 1, unitPrice: 1200000, unitCost: 750000, warrantyMonths: 12 }
        ],
        payments: [{ id: 'vp1', amount: 1000000, date: d(-3), note: 'Seña' }],
        dueDates: [{ id: 'vd1', date: d(11), done: false }]
      }
    ];
    return {
      clients: clients,
      jobs: jobs,
      expenses: expenses,
      staff: staff,
      products: products,
      purchases: purchases,
      sales: sales,
      settings: { categories: defaultCats(), expenseCategories: defaultExpenseCats(), productCategories: defaultProductCats(), remindDays: 3, notifEnabled: false, devices: [] },
      demo: true
    };
  }

  // ===== Persistencia =====
  // Migración suave: completa lo que falte en datos guardados por versiones anteriores
  function normalizeData(d) {
    if (!Array.isArray(d.expenses)) d.expenses = [];
    if (!Array.isArray(d.staff)) d.staff = [];
    if (!Array.isArray(d.products)) d.products = [];
    if (!Array.isArray(d.purchases)) d.purchases = [];
    if (!Array.isArray(d.sales)) d.sales = [];
    if (!Array.isArray(d.settings.devices)) d.settings.devices = [];
    if (!Array.isArray(d.settings.categories)) d.settings.categories = defaultCats();
    if (!Array.isArray(d.settings.expenseCategories)) d.settings.expenseCategories = defaultExpenseCats();
    if (!Array.isArray(d.settings.productCategories)) d.settings.productCategories = defaultProductCats();
    return d;
  }
  // Devuelve false si el navegador no pudo guardar (memoria llena)
  function persist(data) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(data)); return true; } catch (e) { return false; }
  }
  var FULL_MSG = '⚠ Memoria llena: NO se guardó. Guardá una copia y liberá espacio en el celular.';
  // Error propio para cortar al que llamó a mutate(): así no se cierra el
  // formulario ni aparece un «guardado» falso.
  function StorageFullError() { this.name = 'StorageFullError'; this.message = 'Memoria llena: no se guardó'; }
  StorageFullError.prototype = Object.create(Error.prototype);
  window.addEventListener('error', function (e) { if (e.error instanceof StorageFullError) e.preventDefault(); });
  window.addEventListener('unhandledrejection', function (e) { if (e.reason instanceof StorageFullError) e.preventDefault(); });
  function loadData() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var d = JSON.parse(raw);
        if (d && Array.isArray(d.clients) && Array.isArray(d.jobs) && d.settings) {
          normalizeData(d);
          return d;
        }
      }
    } catch (e) {}
    var seed = seedData();
    persist(seed);
    return seed;
  }
  function mutate(fn) {
    var copy = JSON.parse(JSON.stringify(state.data));
    fn(copy);
    if (isHelper() && !(helper && helperAllows(helper.lock, copy))) helperStop();
    if (!persist(copy)) {
      toast(FULL_MSG, 7000);
      throw new StorageFullError();
    }
    state.data = copy;
    render();
  }

  // ===== Estado =====
  var state = {
    view: 'inicio',
    clientId: null,
    search: '',
    expandedJobId: null,
    confirmKey: null,
    photoCache: {},
    viewer: null,
    data: loadData()
  };
  var confirmTimer = null;
  var ajustesMsg = '';     // mensaje de estado en Ajustes (respaldo, etc.)
  var _pp = {};            // fotos en carga (evita pedidos duplicados)
  var _photoTarget = null; // { kind:'job'|'client', id } al que se le agregan fotos
  var PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

  // ===== Fotos (IndexedDB) =====
  var _idbP = null;
  function idb() {
    if (!_idbP) {
      _idbP = new Promise(function (res, rej) {
        var rq = indexedDB.open('jgm_fotos_v1', 1);
        rq.onupgradeneeded = function () { rq.result.createObjectStore('fotos'); };
        rq.onsuccess = function () { res(rq.result); };
        rq.onerror = function () { rej(rq.error); };
      });
    }
    return _idbP;
  }
  function idbOp(mode, fn) {
    return idb().then(function (db) {
      return new Promise(function (res, rej) {
        var tx = db.transaction('fotos', mode);
        var out = fn(tx.objectStore('fotos'));
        tx.oncomplete = function () { res(out && out.result); };
        tx.onerror = function () { rej(tx.error); };
      });
    });
  }
  function idbPut(id, val) { return idbOp('readwrite', function (s) { return s.put(val, id); }); }
  function idbGet(id) { return idbOp('readonly', function (s) { return s.get(id); }); }
  function idbDel(id) { return idbOp('readwrite', function (s) { return s.delete(id); }); }
  function idbClear() { try { localStorage.removeItem('jgm_undo'); } catch (e) {} return idbOp('readwrite', function (s) { return s.clear(); }); }

  // Carga a memoria las fotos (dataURL) de una lista [{id}] desde IndexedDB
  function loadPhotos(list) {
    var ids = (list || []).map(function (p) { return p.id; })
      .filter(function (id) { return !(id in state.photoCache) && !_pp[id]; });
    if (!ids.length) return;
    ids.forEach(function (id) { _pp[id] = true; });
    Promise.all(ids.map(function (id) { return idbGet(id).catch(function () { return null; }); })).then(function (vals) {
      var add = {};
      ids.forEach(function (id, i) { if (vals[i]) add[id] = vals[i]; });
      if (Object.keys(add).length) {
        Object.assign(state.photoCache, add);
        render();
      }
    });
  }
  function loadJobPhotos(j) { loadPhotos(j.photos); }
  // Devuelve el objeto (trabajo, cliente, gasto o producto) dueño de las fotos
  function photoOwner(kind, id) {
    if (kind === 'client') return state.data.clients.find(function (x) { return x.id === id; });
    if (kind === 'exp') return (state.data.expenses || []).find(function (x) { return x.id === id; });
    if (kind === 'prod') return (state.data.products || []).find(function (x) { return x.id === id; });
    return state.data.jobs.find(function (x) { return x.id === id; });
  }
  function imgFromFile(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { res(img); setTimeout(function () { URL.revokeObjectURL(url); }, 1000); };
      img.onerror = rej;
      img.src = url;
    });
  }
  function fileToDataUrl(file) {
    var load = (typeof createImageBitmap === 'function')
      ? createImageBitmap(file, { imageOrientation: 'from-image' }).catch(function () { return imgFromFile(file); })
      : imgFromFile(file);
    return load.then(function (img) {
      var w = img.width, h = img.height;
      var k = Math.min(1, 1280 / Math.max(w, h, 1));
      var cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(w * k));
      cv.height = Math.max(1, Math.round(h * k));
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      return cv.toDataURL('image/jpeg', 0.72);
    });
  }
  // Agrega fotos a un trabajo (kind 'job') o a un cliente (kind 'client')
  function addPhotosTo(kind, id, fileList) {
    var files = Array.prototype.slice.call(fileList || []).filter(function (f) {
      return f && f.type && f.type.indexOf('image/') === 0;
    });
    if (!files.length || !id) return;
    toast(files.length === 1 ? 'Procesando la foto…' : 'Procesando ' + files.length + ' fotos…');
    var work = files.map(function (f) {
      return fileToDataUrl(f).then(function (url) {
        var pid = uid();
        return idbPut(pid, url).then(function () { return { id: pid, url: url }; });
      }).catch(function () { return null; });
    });
    Promise.all(work).then(function (items) {
      var ok = items.filter(Boolean);
      if (!ok.length) { toast('No se pudieron agregar las fotos.'); return; }
      ok.forEach(function (x) { state.photoCache[x.id] = x.url; });
      var entries = ok.map(function (x) { return { id: x.id, date: todayIso() }; });
      mutate(function (d) {
        var o = kind === 'client' ? d.clients.find(function (x) { return x.id === id; })
          : kind === 'exp' ? (d.expenses || []).find(function (x) { return x.id === id; })
          : kind === 'prod' ? (d.products || []).find(function (x) { return x.id === id; })
          : d.jobs.find(function (x) { return x.id === id; });
        if (o) o.photos = (o.photos || []).concat(entries);
      });
      toast(ok.length === 1 ? 'Foto agregada.' : ok.length + ' fotos agregadas.');
    });
  }
  function delPhotoFrom(kind, id, phId) {
    if (isHelper()) helperStop();
    var owner = photoOwner(kind, id);
    var rest = owner ? (owner.photos || []).filter(function (p) { return p.id !== phId; }) : [];
    idbDel(phId).catch(function () {});
    var vw = state.viewer;
    if (vw && vw.kind === kind && vw.id === id) {
      state.viewer = rest.length ? { kind: kind, id: id, idx: Math.min(vw.idx, rest.length - 1) } : null;
      if (!state.viewer) histConsume();
    }
    mutate(function (d) {
      var o = kind === 'client' ? d.clients.find(function (x) { return x.id === id; })
        : kind === 'exp' ? (d.expenses || []).find(function (x) { return x.id === id; })
        : kind === 'prod' ? (d.products || []).find(function (x) { return x.id === id; })
        : d.jobs.find(function (x) { return x.id === id; });
      if (o) o.photos = (o.photos || []).filter(function (p) { return p.id !== phId; });
    });
  }
  function delOwnerPhotos(owner) {
    if (isHelper()) helperStop(); // antes de tocar las fotos
    ((owner && owner.photos) || []).forEach(function (p) { idbDel(p.id).catch(function () {}); });
  }

  // ===== Derivados =====
  function activeClients() { return (state.data.clients || []).filter(function (c) { return !c.archived; }); }
  function clientsForSelect(selId) {
    return (state.data.clients || []).filter(function (c) { return !c.archived || c.id === selId; });
  }
  function clientHasHistory(cid) { return jobsOf(cid).length > 0 || salesOf(cid).length > 0; }
  function clientBalances() {
    var byClient = {};
    (state.data.jobs || []).forEach(function (j) {
      byClient[j.clientId] = (byClient[j.clientId] || 0) + jobBalance(j);
    });
    (state.data.sales || []).forEach(function (s) {
      byClient[s.clientId] = (byClient[s.clientId] || 0) + saleBalance(s);
    });
    return byClient;
  }
  function jobsOf(cid) {
    return (state.data.jobs || []).filter(function (j) { return j.clientId === cid; });
  }
  function salesOf(cid) {
    return (state.data.sales || []).filter(function (s) { return s.clientId === cid; });
  }
  function urgentCounts() {
    var today = todayIso();
    var venc = 0, hoy = 0;
    var scan = function (list, balFn) {
      (list || []).forEach(function (x) {
        if (!x.credit || balFn(x) <= 0) return;
        (x.dueDates || []).forEach(function (dd) {
          if (dd.done) return;
          var diff = daysBetween(today, dd.date);
          if (diff < 0) venc++; else if (diff === 0) hoy++;
        });
      });
    };
    scan(state.data.jobs, jobBalance);
    scan(state.data.sales, saleBalance);
    return { venc: venc, hoy: hoy };
  }
  function totalPending() {
    return (state.data.jobs || []).reduce(function (a, j) { return a + jobBalance(j); }, 0) +
      (state.data.sales || []).reduce(function (a, s) { return a + saleBalance(s); }, 0);
  }
  function debtClientsCount() {
    var bal = clientBalances();
    return Object.keys(bal).filter(function (k) { return bal[k] > 0; }).length;
  }
  function titles() {
    var D = state.data;
    return {
      inicio: ['Inicio', 'Resumen general del negocio'],
      clientes: ['Clientes', activeClients().length + ' registrados · ' + debtClientsCount() + ' con deuda'],
      cliente: ['Cliente', ''],
      cobros: ['Cobros', 'Avisos de cobro y pendientes'],
      registro: ['Finanzas', 'Caja, resultado y registro mensual'],
      regmes: ['Detalle del mes', state.regMonth ? (monthName(state.regMonth) + ' ' + state.regMonth.slice(0, 4)) : ''],
      gastos: ['Gastos', 'Gastos del negocio'],
      personal: ['Personales', 'Tu equipo de trabajo'],
      stock: ['Stock', 'Productos para la venta'],
      producto: ['Producto', ''],
      salidas: ['Informe de salidas', 'Qué se vendió, a quién y cuánto dejó'],
      fallados: ['Fallados', 'Unidades por garantía o devolución'],
      compras: ['Compras', 'Pedidos e ingresos de mercadería'],
      ajustes: ['Ajustes', 'Configuración y respaldo']
    };
  }

  // ===== Historial (botón "atrás" de Android) =====
  // Empujamos un estado por cada nivel de profundidad (vista) y por cada
  // overlay (modal/visor). "Atrás" cierra lo de más arriba en vez de salir.
  var histDepth = 0;   // estados nuestros vivos en el historial
  var histIgnore = 0;  // popstates que debemos ignorar (los generamos nosotros)
  var curViewDepth = 0; // inicio=0 · clientes/cobros/ajustes=1 · cliente=2
  function histPush() {
    try { history.pushState({ jgm: true }, ''); histDepth++; } catch (e) {}
  }
  function histConsume(n) {
    n = n || 1;
    n = Math.min(n, histDepth);
    if (n <= 0) return;
    histIgnore++; // go(-n) dispara un solo popstate, aunque retroceda varios
    histDepth -= n;
    try { history.go(-n); } catch (e) { histIgnore--; }
  }
  function viewDepthOf(v) {
    if (v === 'inicio') return 0;
    // cliente y producto quedan un nivel más adentro de donde se los abrió
    if (v === 'cliente' && state.clientFrom) return viewDepthOf(state.clientFrom.view) + 1;
    if (v === 'producto' && state.prodFrom) return viewDepthOf(state.prodFrom.view) + 1;
    if (v === 'cliente' || v === 'regmes' || v === 'gastos' || v === 'producto' || v === 'compras' || v === 'fallados' || v === 'salidas') return 2;
    if (v === 'personal') return 3; // se entra desde Gastos
    return 1;
  }
  function syncViewHistory(target) {
    var d = viewDepthOf(target);
    if (d > curViewDepth) { for (var i = curViewDepth; i < d; i++) histPush(); }
    else if (d < curViewDepth) { histConsume(curViewDepth - d); }
    curViewDepth = d;
  }
  // Oculta un modal SIN consumir su entrada del historial: la entrada pasa a
  // contar como un nivel de vista y la navegación siguiente ajusta el resto.
  // Evita la carrera entre el history.go(-1) asíncrono del cierre y el
  // pushState de navegar, que desfasaba el botón "atrás" de Android.
  function absorbOverlay(el) {
    if (!el.hidden) { el.hidden = true; curViewDepth++; }
  }

  // ===== Toast =====
  var toastEl = document.getElementById('toast');
  var toastTimer = null;
  function toast(msg, ms) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, ms || 2600);
  }

  // ===== Vibración (sensación nativa en el celular) =====
  function vib(pattern) {
    try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) {}
  }

  // ===== Confirmación de doble toque =====
  function confirm2(key, fn) {
    if (state.confirmKey === key) {
      state.confirmKey = null;
      clearTimeout(confirmTimer);
      vib([30, 60, 30]);
      fn();
      return;
    }
    state.confirmKey = key;
    clearTimeout(confirmTimer);
    confirmTimer = setTimeout(function () { state.confirmKey = null; render(); }, 3500);
    render();
  }

  // ===== Navegación =====
  function go(view) {
    if (view !== 'ajustes') ajustesMsg = '';
    syncViewHistory(view);
    state.view = view;
    state.confirmKey = null;
    render();
    window.scrollTo(0, 0);
  }
  // from: { view } de la pantalla desde la que se entró, para volver ahí
  function goClient(id, from) {
    state.clientFrom = from || (state.view === 'cliente' && state.clientId === id ? state.clientFrom : null);
    syncViewHistory('cliente');
    state.view = 'cliente';
    state.clientId = id;
    state.expandedJobId = null;
    state.confirmKey = null;
    render();
    window.scrollTo(0, 0);
  }
  function goRegMonth(ym) {
    syncViewHistory('regmes');
    state.view = 'regmes';
    state.regMonth = ym;
    state.confirmKey = null;
    render();
    window.scrollTo(0, 0);
  }
  function goProduct(id, tab, from) {
    state.prodFrom = from || null;
    syncViewHistory('producto');
    state.view = 'producto';
    state.prodTab = tab || 'resumen';
    state.productId = id;
    state.confirmKey = null;
    render();
    window.scrollTo(0, 0);
  }

  // ===== Modal cliente =====
  var modalEl = document.getElementById('modal-client');
  var cForm = { id: null };
  function openClientModal(client) {
    cForm = { id: client ? client.id : null };
    document.getElementById('cf-title').textContent = client ? 'Editar cliente' : 'Nuevo cliente';
    document.getElementById('cf-name').value = client ? client.name : '';
    document.getElementById('cf-phone').value = client ? (client.phone || '') : '';
    document.getElementById('cf-address').value = client ? (client.address || '') : '';
    document.getElementById('cf-ci').value = client ? (client.ci || '') : '';
    document.getElementById('cf-notes').value = client ? (client.notes || '') : '';
    var err = document.getElementById('cf-err');
    err.hidden = true;
    err.textContent = '';
    if (modalEl.hidden) histPush();
    modalEl.hidden = false;
    document.getElementById('cf-name').focus();
  }
  function closeClientModal() { if (!modalEl.hidden) { modalEl.hidden = true; histConsume(); } }
  function submitClient() {
    var name = document.getElementById('cf-name').value.trim();
    if (!name) {
      var err = document.getElementById('cf-err');
      err.textContent = 'El nombre es obligatorio.';
      err.hidden = false;
      return;
    }
    var phone = document.getElementById('cf-phone').value;
    var address = document.getElementById('cf-address').value;
    var ci = document.getElementById('cf-ci').value;
    var notes = document.getElementById('cf-notes').value;
    var isNew = !cForm.id;
    var newId = null;
    mutate(function (d) {
      if (cForm.id) {
        var c = d.clients.find(function (x) { return x.id === cForm.id; });
        if (c) { c.name = name; c.phone = phone; c.address = address; c.ci = ci; c.notes = notes; }
      } else {
        newId = uid();
        d.clients.push({ id: newId, name: name, phone: phone, address: address, ci: ci, notes: notes });
      }
    });
    if (isNew && newId) {
      absorbOverlay(modalEl);
      goClient(newId);
      toast('Cliente guardado.');
    } else {
      closeClientModal();
    }
  }

  // ===== Dinero en inputs =====
  function parseMoney(str) { return Number(String(str || '').replace(/\D/g, '')) || 0; }
  function moneyInput(el) {
    el.addEventListener('input', function () {
      var n = parseMoney(el.value);
      el.value = n ? dots(n) : '';
      if (el._onMoney) el._onMoney(n);
    });
  }

  // ===== Filas de productos vendidos (compartidas por trabajo y venta) =====
  function soldItemsTotal(items) {
    return (items || []).reduce(function (a, it) { return a + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0); }, 0);
  }
  function productOptionsStock(selId) {
    var prods = (state.data.products || []).filter(function (p) { return !p.archived || p.id === selId; }).sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); });
    return '<option value="">Elegir producto…</option>' + prods.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (selId === p.id ? ' selected' : '') + '>' +
        esc(p.name + ' (quedan ' + (Number(p.stock) || 0) + ')') + '</option>';
    }).join('');
  }
  // Precio de lista según el tipo de venta; sin precio revendedor usa el público
  function listPriceOf(p, type) {
    if (!p) return 0;
    return (type === 'resale' && Number(p.resale)) || Number(p.price) || 0;
  }
  // Datos que toma una fila al elegir un producto. listPrice y minPrice quedan
  // congelados en la venta, así el descuento no cambia si después cambia la lista.
  function setItemProduct(it, pid, type) {
    var p = productById(pid);
    it.productId = pid;
    it.serials = '';
    delete it.unitCost;
    delete it.costEst;
    it.unitPrice = it.listPrice = listPriceOf(p, type);
    it.minPrice = p ? Number(p.minPrice) || 0 : 0;
    it.warrantyMonths = p ? Number(p.warranty) || 0 : 0;
    return it;
  }
  function newSoldItem(pid, type) { return setItemProduct({ qty: 1 }, pid || '', type); }
  // Fila de una venta ya guardada: `orig` permite volver al producto original
  // sin perder el costo ni los precios que tenía congelados.
  function editSoldItem(it) {
    var row = {
      productId: it.productId, qty: it.qty, unitPrice: it.unitPrice, unitCost: it.unitCost, costEst: it.costEst,
      listPrice: it.listPrice, minPrice: it.minPrice,
      warrantyMonths: it.warrantyMonths || 0, serials: (it.serials || []).join(', ')
    };
    row.orig = Object.assign({}, row);
    return row;
  }
  function parseSerials(t) {
    return String(t || '').split(/[,;\n]/).map(function (x) { return x.trim(); }).filter(Boolean);
  }
  // Dónde figura ya un número de serie (en otra venta o trabajo)
  function serialUse(serial, pid, exceptId) {
    var k = norm(serial), hit = null;
    [state.data.sales, state.data.jobs].forEach(function (list) {
      (list || []).forEach(function (x) {
        if (x.id === exceptId) return;
        (x.items || []).forEach(function (it, i) {
          if (it.productId === pid && serialsNow(x, i).some(function (y) { return norm(y) === k; })) hit = x;
        });
      });
    });
    return hit;
  }
  function serialWarning(it, form) {
    var list = parseSerials(it.serials), seen = {}, i;
    if (list.length > (Number(it.qty) || 0)) return 'Hay más series (' + list.length + ') que unidades.';
    (form.items || []).forEach(function (o) {
      if (o.productId === it.productId) parseSerials(o.serials).forEach(function (x) { seen[norm(x)] = (seen[norm(x)] || 0) + 1; });
    });
    for (i = 0; i < list.length; i++) {
      if (seen[norm(list[i])] > 1) return 'La serie ' + list[i] + ' está repetida acá.';
      var x = serialUse(list[i], it.productId, form.id);
      if (x) return 'La serie ' + list[i] + ' ya figura vendida a ' + clientName(x.clientId) + ' el ' + dd(x.date) + '.';
    }
    return '';
  }
  // form: { id, items, priceType: 'public' | 'resale' } — venta o trabajo
  function renderSoldItemRows(boxId, form, onChange) {
    var box = document.getElementById(boxId);
    var items = form.items || [];
    if (!items.length) {
      box.innerHTML = '<div class="set-hint">Sin productos del stock en esta carga.</div>';
      return;
    }
    var type = form.priceType === 'resale' ? 'resale' : 'public';
    var again = function () { renderSoldItemRows(boxId, form, onChange); onChange(); };
    box.innerHTML = '<div class="segmented price-type" role="group" aria-label="Precio">' +
      '<div data-si-type="public" class="' + (type === 'public' ? 'active' : '') + '">Precio público</div>' +
      '<div data-si-type="resale" class="' + (type === 'resale' ? 'active' : '') + '">Revendedor</div></div>' +
      items.map(function (it, i) {
        return '<div class="sale-item">' +
          '<div class="sale-item-top"><select data-si-prod="' + i + '" aria-label="Producto">' + productOptionsStock(it.productId) + '</select>' +
          '<button type="button" class="bu-rm" data-si-rm="' + i + '" aria-label="Quitar">✕</button></div>' +
          '<div class="sale-item-grid">' +
          '<label>Cant.<input type="number" min="1" max="999" value="' + esc(String(it.qty || 1)) + '" data-si-qty="' + i + '"></label>' +
          '<label>Precio c/u (₲)<input inputmode="numeric" class="mono-input" value="' + (it.unitPrice ? esc(dots(it.unitPrice)) : '') + '" placeholder="0" data-si-price="' + i + '"></label>' +
          '<label>Garantía (meses)<input type="number" min="0" max="120" value="' + esc(String(it.warrantyMonths || 0)) + '" placeholder="0" data-si-war="' + i + '"></label>' +
          '</div><label class="si-serial">N.º de serie (opcional)<input type="text" autocomplete="off" maxlength="400" value="' + esc(it.serials || '') + '" placeholder="Si son varios, separalos con coma" data-si-ser="' + i + '"></label>' +
          '<div class="si-list"></div><div class="si-min-warn" data-w="min" hidden></div><div class="si-min-warn" data-w="ser" hidden></div></div>';
      }).join('');
    var rows = box.querySelectorAll('.sale-item');
    // avisos de cada fila: descuento sobre lista, mínimo y serie (avisan, no bloquean)
    var hints = function () {
      items.forEach(function (it, i) {
        var p = productById(it.productId), el = rows[i];
        var price = Number(it.unitPrice) || 0, list = Number(it.listPrice) || 0;
        var min = it.minPrice != null ? Number(it.minPrice) || 0 : p ? Number(p.minPrice) || 0 : 0;
        var t = '';
        if (list) {
          t = 'Lista ' + fmtG(list);
          if (price && price < list) t += ' · descuento ' + fmtG(list - price) + ' (' + Math.round((list - price) / list * 100) + '%)';
        }
        if (type === 'resale' && p && !Number(p.resale)) t += (t ? ' · ' : '') + 'sin precio revendedor cargado';
        el.querySelector('.si-list').textContent = t;
        var show = function (k, msg) { var w = el.querySelector('[data-w="' + k + '"]'); w.hidden = !msg; w.textContent = msg ? '⚠ ' + msg : ''; };
        show('min', min > 0 && price > 0 && price < min ? 'Debajo de tu venta mínima (' + fmtG(min) + ')' : '');
        show('ser', serialWarning(it, form));
      });
    };
    hints();
    box.querySelectorAll('[data-si-type]').forEach(function (el) {
      el.addEventListener('click', function () {
        var next = el.getAttribute('data-si-type');
        if (next === type) return;
        form.priceType = next;
        items.forEach(function (it) {
          var p = productById(it.productId);
          if (!p) return;
          var before = it.listPrice != null ? Number(it.listPrice) : listPriceOf(p, type);
          var price = Number(it.unitPrice) || 0;
          it.listPrice = listPriceOf(p, next);
          it.minPrice = Number(p.minPrice) || 0;
          if (!price || price === before) it.unitPrice = it.listPrice; // un precio escrito a mano no se pisa
        });
        again();
      });
    });
    box.querySelectorAll('[data-si-rm]').forEach(function (el) {
      el.addEventListener('click', function () {
        items.splice(Number(el.getAttribute('data-si-rm')), 1);
        again();
      });
    });
    box.querySelectorAll('[data-si-prod]').forEach(function (el) {
      el.addEventListener('change', function () {
        var it = items[Number(el.getAttribute('data-si-prod'))];
        if (it.orig && it.orig.productId === el.value) Object.assign(it, it.orig, { qty: it.qty });
        else setItemProduct(it, el.value, type);
        again();
      });
    });
    var onInput = function (attr, fn) {
      box.querySelectorAll('[' + attr + ']').forEach(function (el) {
        el.addEventListener('input', function () {
          fn(items[Number(el.getAttribute(attr))], el);
          hints();
          onChange();
        });
      });
    };
    onInput('data-si-qty', function (it, el) { it.qty = Number(el.value) || 0; });
    onInput('data-si-price', function (it, el) {
      var n = parseMoney(el.value);
      el.value = n ? dots(n) : '';
      it.unitPrice = n;
    });
    onInput('data-si-war', function (it, el) { it.warrantyMonths = Math.max(0, Number(el.value) || 0); });
    onInput('data-si-ser', function (it, el) { it.serials = el.value; });
  }
  // Valida filas y controla stock disponible. extraStock: unidades que se
  // devolverían primero (al editar un trabajo, las de sus items originales).
  function validateSoldItems(items, extraStock) {
    if (!(items || []).length) return { items: [] };
    var wanted = {};
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it.productId) return { error: 'Elegí el producto en todas las filas.' };
      if (!(Number(it.qty) > 0)) return { error: 'Cargá la cantidad en todas las filas.' };
      if (!(Number(it.unitPrice) > 0)) return { error: 'Cargá el precio de venta en todas las filas.' };
      if (parseSerials(it.serials).length > Number(it.qty)) return { error: 'Cargaste más números de serie que unidades.' };
      wanted[it.productId] = (wanted[it.productId] || 0) + Number(it.qty);
    }
    var bad = null;
    Object.keys(wanted).forEach(function (pid) {
      if (bad) return;
      var p = productById(pid);
      var avail = Math.max(0, (p ? (Number(p.stock) || 0) : 0) + ((extraStock && extraStock[pid]) || 0));
      if (!p) { bad = 'Uno de los productos ya no existe en el catálogo.'; return; }
      if (wanted[pid] > avail) bad = 'No hay stock suficiente de ' + p.name + ' (disponible: ' + avail + ').';
    });
    if (bad) return { error: bad };
    return {
      items: items.map(function (it) {
        var p = productById(it.productId);
        var out = {
          productId: it.productId,
          qty: Number(it.qty),
          unitPrice: Number(it.unitPrice),
          // el costo se congela al vender; si la fila viene de una edición, conserva el original
          unitCost: it.unitCost != null ? Number(it.unitCost) : (p ? Number(p.cost) || 0 : 0),
          warrantyMonths: Number(it.warrantyMonths) || 0
        };
        // opcionales: en ventas anteriores a la v0.2.3 no existen
        if (Number(it.listPrice)) out.listPrice = Number(it.listPrice);
        if (it.unitCost != null ? it.costEst : p && p.costEst) out.costEst = true;
        if (Number(it.minPrice)) out.minPrice = Number(it.minPrice);
        var ser = parseSerials(it.serials);
        if (ser.length) out.serials = ser;
        return out;
      })
    };
  }
  // Mueve unidades de un producto a su costo, con promedio ponderado. El stock
  // puede quedar en negativo: son unidades que faltan (se ve en rojo «falta N»).
  // est: el costo de esas unidades es estimado (ver p.costEst).
  function moveStock(p, delta, unit, est) {
    if (!p || !delta) return;
    var old = Number(p.stock) || 0, cost = Number(p.cost) || 0, now = old + delta;
    if (unit == null) unit = cost;
    if (delta > 0) {
      if (old <= 0) {
        p.cost = unit;
        if (est) p.costEst = true; else delete p.costEst;
      } else {
        if (unit !== cost) p.cost = (old * cost + delta * unit) / now;
        if (est) p.costEst = true;
      }
      delete p.archived; // volvió a tener unidades: vuelve a la lista
    } else if (now > 0 && unit !== cost) {
      p.cost = Math.max(0, (old * cost + delta * unit) / now);
    } // sin unidades queda el último costo como referencia
    p.stock = now;
  }
  // Aplica al stock los movimientos de items vendidos (sign: -1 vende, +1 devuelve).
  // Entran y salen a su costo congelado, así el promedio ponderado no se desvía.
  function applySoldItems(d, items, sign) {
    (items || []).forEach(function (it) {
      var p = (d.products || []).find(function (x) { return x.id === it.productId; });
      moveStock(p, sign * (Number(it.qty) || 0), it.unitCost != null ? Number(it.unitCost) || 0 : null, it.costEst);
    });
  }
  // Con devoluciones o cambios cargados no se tocan productos, cantidades,
  // precios ni la forma de pago: las cuentas de esos registros dependen de ellos.
  var LOCK_MSG = 'Tiene un cambio o una devolución: para tocar productos, precios o forma de pago, borrá primero ese registro.';
  function itemsLocked(x, items, credit) {
    if (!(x.returns || []).length) return false;
    var sig = function (l) { return (l || []).map(function (it) { return [it.productId, Number(it.qty), Number(it.unitPrice)].join('|'); }).join(';'); };
    return !!x.credit !== !!credit || sig(x.items) !== sig(items);
  }
  // Deshace todo lo que una venta o un trabajo le hizo al stock
  function undoDocStock(d, x) {
    (x.returns || []).forEach(function (r) { applyReturn(d, r, -1); });
    applySoldItems(d, x.items, +1);
  }
  // Edición: aplica solo la diferencia entre lo que había y lo que queda
  function replaceSoldItems(d, oldItems, newItems) {
    var net = {};
    var add = function (list, sign) {
      (list || []).forEach(function (it) {
        var k = it.productId + '|' + it.unitCost;
        if (!net[k]) net[k] = { productId: it.productId, unitCost: it.unitCost, costEst: it.costEst, n: 0 };
        net[k].n += sign * (Number(it.qty) || 0);
      });
    };
    add(oldItems, 1);
    add(newItems, -1);
    var all = Object.keys(net).map(function (k) { return net[k]; });
    var pick = function (sign) {
      return all.filter(function (x) { return x.n * sign > 0; })
        .map(function (x) { return { productId: x.productId, unitCost: x.unitCost, costEst: x.costEst, qty: Math.abs(x.n) }; });
    };
    applySoldItems(d, pick(1), +1);
    applySoldItems(d, pick(-1), -1);
  }

  // ===== Modal trabajo =====
  var jobModalEl = document.getElementById('modal-job');
  var jForm = {};
  function openNewJob(clientId) {
    var S = state.data.settings;
    if (!activeClients().length) { openClientModal(null); return; }
    jForm = {
      id: null,
      clientId: clientId || '',
      locked: !!clientId,
      category: S.categories[0] || 'Otro',
      dues: [],
      dueNew: addDaysIso(todayIso(), 30),
      credit: true,
      priceType: 'public',
      items: []
    };
    document.getElementById('jf-title').textContent = 'Nuevo trabajo';
    document.getElementById('jf-desc').value = '';
    document.getElementById('jf-date').value = todayIso();
    document.getElementById('jf-price').value = '';
    document.getElementById('jf-down').value = '';
    document.getElementById('jf-remind').value = String(S.remindDays);
    document.getElementById('jf-saldo-label').textContent = 'Saldo que quedará';
    openJobModalCommon();
  }
  function openEditJob(j) {
    var items = (j.items || []).map(editSoldItem);
    var labor = Math.max(0, (Number(j.price) || 0) - soldItemsTotal(items));
    jForm = {
      id: j.id,
      clientId: j.clientId,
      locked: true,
      category: j.category,
      dues: (j.dueDates || []).filter(function (x) { return !x.done; }).map(function (x) { return { id: x.id, date: x.date }; }),
      dueNew: addDaysIso(todayIso(), 30),
      credit: !!j.credit,
      priceType: j.priceType || 'public',
      items: items
    };
    document.getElementById('jf-title').textContent = 'Editar trabajo';
    document.getElementById('jf-desc').value = j.desc || '';
    document.getElementById('jf-date').value = j.date || todayIso();
    document.getElementById('jf-price').value = labor ? dots(labor) : '';
    document.getElementById('jf-down').value = '';
    document.getElementById('jf-remind').value = String(j.remind != null ? j.remind : state.data.settings.remindDays);
    document.getElementById('jf-saldo-label').textContent = 'Saldo actual con este total';
    openJobModalCommon();
  }
  function openJobModalCommon() {
    var err = document.getElementById('jf-err');
    err.hidden = true;
    err.textContent = '';
    // cliente: fijo o seleccionable
    var lockedEl = document.getElementById('jf-client-locked');
    var selectEl = document.getElementById('jf-client');
    if (jForm.locked) {
      var c = state.data.clients.find(function (x) { return x.id === jForm.clientId; });
      lockedEl.textContent = c ? c.name : '';
      lockedEl.hidden = false;
      selectEl.hidden = true;
    } else {
      var opts = '<option value="">Elegir cliente…</option>' + clientsForSelect(jForm.clientId)
        .sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); })
        .map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(x.name) + '</option>'; }).join('');
      selectEl.innerHTML = opts;
      selectEl.value = jForm.clientId || '';
      lockedEl.hidden = true;
      selectEl.hidden = false;
    }
    document.getElementById('jf-down-wrap').style.display = jForm.id ? 'none' : '';
    document.getElementById('jf-due-new').value = jForm.dueNew;
    renderJobModalDynamic();
    if (jobModalEl.hidden) histPush();
    jobModalEl.hidden = false;
  }
  function renderJobModalDynamic() {
    // categorías
    var catsEl = document.getElementById('jf-cats');
    catsEl.innerHTML = (state.data.settings.categories || []).map(function (name) {
      return '<span class="cat-chip' + (jForm.category === name ? ' active' : '') + '" data-cat="' + esc(name) + '">' + esc(name) + '</span>';
    }).join('');
    catsEl.querySelectorAll('[data-cat]').forEach(function (el) {
      el.addEventListener('click', function () {
        jForm.category = el.getAttribute('data-cat');
        renderJobModalDynamic();
      });
    });
    // contado / crédito
    document.getElementById('jf-contado').classList.toggle('active', !jForm.credit);
    document.getElementById('jf-credito').classList.toggle('active', jForm.credit);
    document.getElementById('jf-credit-block').style.display = jForm.credit ? '' : 'none';
    // fechas de cobro
    var duesEl = document.getElementById('jf-dues');
    if (jForm.dues.length) {
      duesEl.innerHTML = jForm.dues.map(function (x, i) {
        return '<span class="due-form-chip">' + esc(dd(x.date)) + ' <span class="x" data-due-rm="' + i + '">✕</span></span>';
      }).join('');
    } else {
      duesEl.innerHTML = '<span class="no-dues-hint">Sin fechas — el trabajo no generará avisos.</span>';
    }
    duesEl.querySelectorAll('[data-due-rm]').forEach(function (el) {
      el.addEventListener('click', function () {
        jForm.dues.splice(Number(el.getAttribute('data-due-rm')), 1);
        renderJobModalDynamic();
      });
    });
    // productos vendidos dentro del trabajo
    renderSoldItemRows('jf-items', jForm, updateJobPreview);
    updateJobPreview();
  }
  function jobFormTotal() {
    return parseMoney(document.getElementById('jf-price').value) + soldItemsTotal(jForm.items);
  }
  function updateJobPreview() {
    var total = jobFormTotal();
    document.getElementById('jf-total').textContent = fmtG(total);
    document.getElementById('jf-total-box').style.display = (jForm.items || []).length ? '' : 'none';
    var minus;
    if (jForm.id) {
      var j = state.data.jobs.find(function (x) { return x.id === jForm.id; });
      minus = j ? jobPaid(j) + docCredits(j) : 0;
    } else {
      minus = parseMoney(document.getElementById('jf-down').value);
    }
    document.getElementById('jf-saldo-preview').textContent = fmtG(Math.max(0, total - minus));
  }
  function closeJobModal() { if (!jobModalEl.hidden) { jobModalEl.hidden = true; histConsume(); } }
  function submitJob() {
    var errEl = document.getElementById('jf-err');
    var showErr = function (m) { errEl.textContent = m; errEl.hidden = false; };
    if (!jForm.locked) jForm.clientId = document.getElementById('jf-client').value;
    var labor = parseMoney(document.getElementById('jf-price').value);
    var down = parseMoney(document.getElementById('jf-down').value);
    if (!jForm.clientId) { showErr('Elegí un cliente.'); return; }
    // stock disponible: al editar, primero se "devuelven" los items originales
    var oldJob = jForm.id ? state.data.jobs.find(function (x) { return x.id === jForm.id; }) : null;
    var extraStock = {};
    ((oldJob && oldJob.items) || []).forEach(function (it) {
      extraStock[it.productId] = (extraStock[it.productId] || 0) + (Number(it.qty) || 0);
    });
    var checked = validateSoldItems(jForm.items, extraStock);
    if (checked.error) { showErr(checked.error); return; }
    var items = checked.items;
    if (oldJob && itemsLocked(oldJob, items, jForm.credit)) { showErr(LOCK_MSG); return; }
    var price = labor + soldItemsTotal(items); // el precio del trabajo = mano de obra + productos
    if (price <= 0) { showErr('Cargá la mano de obra o agregá productos.'); return; }
    if (jForm.credit && !jForm.id && down > price) { showErr('La seña no puede superar el total.'); return; }
    var desc = document.getElementById('jf-desc').value;
    var date = document.getElementById('jf-date').value || todayIso();
    var remind = Math.max(0, Number(document.getElementById('jf-remind').value) || 0);
    var credit = jForm.credit;
    var dues = jForm.dues.slice();
    var cid = jForm.clientId;
    var isNew = !jForm.id;
    mutate(function (d) {
      if (jForm.id) {
        var j = d.jobs.find(function (x) { return x.id === jForm.id; });
        if (!j) return;
        replaceSoldItems(d, j.items, items);
        j.category = jForm.category; j.desc = desc; j.date = date; j.price = price; j.credit = credit; j.remind = remind;
        j.items = items;
        if (jForm.priceType === 'resale' && items.length) j.priceType = 'resale'; else delete j.priceType;
        var done = (j.dueDates || []).filter(function (x) { return x.done; });
        j.dueDates = credit ? done.concat(dues.map(function (x) { return { id: x.id || uid(), date: x.date, done: false }; })) : done;
        recomputeDone(j);
      } else {
        var payments = [];
        if (credit && down > 0) payments.push({ id: uid(), amount: down, date: date, note: 'Seña' });
        applySoldItems(d, items, -1);
        var job = {
          id: uid(), clientId: cid, category: jForm.category, desc: desc, date: date, price: price,
          credit: credit, remind: remind, payments: payments,
          dueDates: credit ? dues.map(function (x) { return { id: uid(), date: x.date, done: false }; }) : [],
          items: items,
          photos: []
        };
        if (jForm.priceType === 'resale' && items.length) job.priceType = 'resale';
        d.jobs.push(job);
      }
    });
    if (isNew) {
      absorbOverlay(jobModalEl);
      goClient(cid);
      toast('Trabajo guardado.');
    } else {
      closeJobModal();
      toast('Trabajo actualizado.');
    }
  }

  // ===== Modal venta (siempre con cliente, por la garantía) =====
  var saleModalEl = document.getElementById('modal-sale');
  var vForm = {};
  function renderSaleModalDynamic() {
    document.getElementById('vf-contado').classList.toggle('active', !vForm.credit);
    document.getElementById('vf-credito').classList.toggle('active', vForm.credit);
    document.getElementById('vf-credit-block').style.display = vForm.credit ? '' : 'none';
    renderSoldItemRows('vf-items', vForm, updateSalePreview);
    updateSalePreview();
  }
  function updateSalePreview() {
    var total = soldItemsTotal(vForm.items);
    document.getElementById('vf-total').textContent = fmtG(total);
    var saldoBox = document.getElementById('vf-saldo-box');
    saldoBox.hidden = !vForm.credit;
    var paid = saleFormPaid();
    if (vForm.credit) document.getElementById('vf-saldo').textContent = fmtG(Math.max(0, total - paid - (vForm.credits || 0)));
    vForm.overOk = false; // cambió algo: si queda pagado de más, se vuelve a confirmar
    document.getElementById('vf-err').hidden = true;
  }
  // Lo ya cobrado: los pagos de la venta que se edita, o la seña que se carga
  function saleFormPaid() {
    if (vForm.paid) return vForm.paid;
    return vForm.credit ? parseMoney(document.getElementById('vf-down').value) : 0;
  }
  function openSaleModal(opts) {
    opts = opts || {};
    var s = opts.sale || null; // editar una venta guardada
    if (!s && !activeProducts().length) {
      toast('Primero cargá productos en el catálogo de Stock.');
      return;
    }
    if (!s && !activeClients().length) {
      toast('Primero cargá al cliente — las ventas siempre van con cliente por la garantía.');
      openClientModal(null);
      return;
    }
    var dues = s ? (s.dueDates || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }) : [];
    var due = dues.find(function (x) { return !x.done; }) || dues[0] || null;
    vForm = s ? {
      id: s.id, clientId: s.clientId, credit: !!s.credit, priceType: s.priceType || 'public',
      items: (s.items || []).map(editSoldItem), dueId: due ? due.id : null,
      credits: docCredits(s),
      paid: (s.payments || []).reduce(function (a, p) { return a + (Number(p.amount) || 0); }, 0)
    } : {
      id: null, clientId: opts.clientId || '', credit: false, priceType: 'public', paid: 0,
      items: [newSoldItem(opts.productId, 'public')]
    };
    document.getElementById('vf-title').textContent = s ? 'Editar venta' : 'Vender producto';
    document.getElementById('vf-save').textContent = s ? 'Guardar cambios' : 'Guardar venta';
    document.getElementById('vf-installed').checked = !!(s && s.installed);
    // con pagos ya cargados no hay seña: se corrigen desde la ficha del cliente
    document.getElementById('vf-down-box').hidden = vForm.paid > 0;
    document.getElementById('vf-paid-box').hidden = !(vForm.paid > 0);
    document.getElementById('vf-paid').textContent = fmtG(vForm.paid);
    var sel = document.getElementById('vf-client');
    sel.innerHTML = '<option value="">Elegir cliente…</option>' + clientsForSelect(vForm.clientId)
      .sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); })
      .map(function (c) { return '<option value="' + esc(c.id) + '">' + esc(c.name) + '</option>'; }).join('');
    sel.value = vForm.clientId || '';
    document.getElementById('vf-date').value = s ? s.date : todayIso();
    document.getElementById('vf-down').value = '';
    document.getElementById('vf-due').value = due ? due.date : s && s.credit ? '' : addDaysIso(todayIso(), 30);
    var err = document.getElementById('vf-err');
    err.hidden = true;
    err.textContent = '';
    renderSaleModalDynamic();
    if (saleModalEl.hidden) histPush();
    saleModalEl.hidden = false;
  }
  function closeSaleModal() { if (!saleModalEl.hidden) { saleModalEl.hidden = true; histConsume(); } }
  function submitSale() {
    var errEl = document.getElementById('vf-err');
    var showErr = function (m) { errEl.textContent = m; errEl.hidden = false; };
    var cid = document.getElementById('vf-client').value;
    if (!cid) { showErr('Elegí el cliente — la fecha de venta queda ligada a él para la garantía.'); return; }
    if (!(vForm.items || []).length) { showErr('Agregá al menos un producto.'); return; }
    var old = vForm.id ? (state.data.sales || []).find(function (x) { return x.id === vForm.id; }) : null;
    if (vForm.id && !old) { showErr('Esta venta ya no existe.'); return; }
    var extraStock = {}; // al editar, primero se "devuelven" las unidades originales
    ((old && old.items) || []).forEach(function (it) {
      extraStock[it.productId] = (extraStock[it.productId] || 0) + (Number(it.qty) || 0);
    });
    var checked = validateSoldItems(vForm.items, extraStock);
    if (checked.error) { showErr(checked.error); return; }
    var items = checked.items;
    if (old && itemsLocked(old, items, vForm.credit)) { showErr(LOCK_MSG); return; }
    var total = soldItemsTotal(items);
    if (total <= 0) { showErr('Cargá el precio de venta.'); return; }
    var date = document.getElementById('vf-date').value || todayIso();
    var credit = vForm.credit;
    var hasPays = vForm.paid > 0;
    var down = credit && !hasPays ? parseMoney(document.getElementById('vf-down').value) : 0;
    if (down > total) { showErr('La seña no puede superar el total.'); return; }
    if (credit && hasPays && total < vForm.paid && !vForm.overOk) {
      vForm.overOk = true;
      showErr('El total (' + fmtG(total) + ') queda por debajo de lo ya pagado (' + fmtG(vForm.paid) + '). Si está bien, tocá Guardar otra vez.');
      return;
    }
    var due = credit ? document.getElementById('vf-due').value : '';
    var installed = document.getElementById('vf-installed').checked;
    var fill = function (x) {
      x.clientId = cid; x.date = date; x.credit = credit; x.items = items;
      if (vForm.priceType === 'resale') x.priceType = 'resale'; else delete x.priceType;
      if (installed) x.installed = true; else delete x.installed;
      if (down > 0) x.payments.push({ id: uid(), amount: down, date: date, note: 'Seña' });
    };
    mutate(function (d) {
      if (old) {
        var s = d.sales.find(function (x) { return x.id === old.id; });
        s.payments = s.payments || [];
        s.dueDates = s.dueDates || [];
        replaceSoldItems(d, s.items, items);
        fill(s);
        if (credit) {
          var dx = s.dueDates.find(function (x) { return x.id === vForm.dueId; });
          if (dx && due) dx.date = due;
          else if (dx) s.dueDates = s.dueDates.filter(function (x) { return x !== dx; });
          else if (due && salePaid(s) < total) s.dueDates.push({ id: uid(), date: due, done: false });
        }
        recomputeSaleDone(s);
        return;
      }
      var sale = { id: uid(), payments: [], dueDates: credit && due && down < total ? [{ id: uid(), date: due, done: false }] : [] };
      fill(sale);
      applySoldItems(d, items, -1);
      d.sales.push(sale);
      recomputeSaleDone(sale);
    });
    vib(30);
    if (old && state.view === 'cliente' && state.clientId === cid) {
      closeSaleModal();
    } else {
      absorbOverlay(saleModalEl);
      goClient(cid);
    }
    toast(old ? 'Venta actualizada.' : credit ? 'Venta a crédito registrada — la vas a ver en Cobros.' : 'Venta registrada.');
  }
  // Borrar una venta = deshacerla: las unidades vuelven al stock
  function delSale(id) {
    var s = (state.data.sales || []).find(function (x) { return x.id === id; });
    if (!s) return;
    mutate(function (d) {
      var sx = (d.sales || []).find(function (x) { return x.id === id; });
      if (!sx) return;
      undoDocStock(d, sx);
      d.sales = d.sales.filter(function (x) { return x.id !== id; });
    });
    toast('Venta eliminada — las unidades volvieron al stock.');
  }

  // ===== Modal pago (sirve para trabajos Y ventas) =====
  var payModalEl = document.getElementById('modal-pay');
  var pForm = {};
  // Marca las fechas de cobro como cumplidas solo si el trabajo/venta está saldado
  function recomputeDone(j) {
    var paid = (j.payments || []).reduce(function (a, p) { return a + (Number(p.amount) || 0); }, 0);
    var paidOff = paid + docCredits(j) >= (Number(j.price) || 0);
    (j.dueDates || []).forEach(function (x) { x.done = paidOff; });
    return paidOff;
  }
  function recomputeSaleDone(s) {
    var paidOff = salePaid(s) + docCredits(s) >= saleTotal(s);
    (s.dueDates || []).forEach(function (x) { x.done = paidOff; });
    return paidOff;
  }
  // El "deudor" que se está cobrando: trabajo ('job') o venta ('sale')
  function payDebtor(kind, id, data) {
    var D = data || state.data;
    return kind === 'sale'
      ? (D.sales || []).find(function (x) { return x.id === id; })
      : (D.jobs || []).find(function (x) { return x.id === id; });
  }
  function payDebtorLabel(kind, x) {
    if (kind === 'sale') {
      var names = (x.items || []).map(function (it) {
        var p = productById(it.productId);
        return (p ? p.name : 'producto') + (it.qty > 1 ? ' ×' + it.qty : '');
      }).join(' + ');
      return 'Venta: ' + (names || 'productos');
    }
    return x.desc || x.category;
  }
  function payDebtorTotal(kind, x) { return (kind === 'sale' ? saleTotal(x) : (Number(x.price) || 0)) - docCredits(x); }
  function payDebtorBalance(kind, x) { return kind === 'sale' ? saleBalance(x) : jobBalance(x); }
  function openPayKind(kind, id, payId) {
    var x = payDebtor(kind, id);
    if (!x) return;
    var c = state.data.clients.find(function (y) { return y.id === x.clientId; });
    var pay = payId ? (x.payments || []).find(function (y) { return y.id === payId; }) : null;
    if (payId && !pay) return;
    pForm = { kind: kind, id: id, payId: payId || null };
    document.getElementById('pf-title').textContent = pay ? 'Editar pago' : 'Registrar pago';
    document.getElementById('pf-save').textContent = pay ? 'Guardar cambios' : 'Guardar pago';
    document.getElementById('pf-sub').textContent = (c ? c.name : '') + ' — ' + payDebtorLabel(kind, x);
    document.getElementById('pf-saldo').textContent = fmtG(payDebtorBalance(kind, x));
    document.getElementById('pf-amount').value = pay ? dots(pay.amount) : '';
    document.getElementById('pf-date').value = pay ? pay.date : todayIso();
    document.getElementById('pf-note').value = pay ? (pay.note || '') : '';
    var err = document.getElementById('pf-err');
    err.hidden = true;
    err.textContent = '';
    document.getElementById('pf-job-wrap').hidden = true;
    updatePayPreview();
    if (payModalEl.hidden) histPush();
    payModalEl.hidden = false;
    document.getElementById('pf-amount').focus();
  }
  function openPay(jobId, payId) { openPayKind('job', jobId, payId); }
  function openPaySale(saleId, payId) { openPayKind('sale', saleId, payId); }
  // Registrar pago desde la ficha del cliente, sin esperar fechas de cobro:
  // junta trabajos Y ventas con saldo; con varios, muestra un selector.
  function openPayForClient(cid) {
    var withDebt = [];
    jobsOf(cid).forEach(function (j) { if (j.credit && jobBalance(j) > 0) withDebt.push({ kind: 'job', x: j }); });
    salesOf(cid).forEach(function (s) { if (s.credit && saleBalance(s) > 0) withDebt.push({ kind: 'sale', x: s }); });
    if (!withDebt.length) { toast('Este cliente está al día — no tiene saldos pendientes.'); return; }
    var firstPend = function (x) {
      var p = (x.dueDates || []).filter(function (y) { return !y.done; })
        .map(function (y) { return y.date; }).sort();
      return p.length ? p[0] : '9999-12-31';
    };
    withDebt.sort(function (a, b) {
      var fa = firstPend(a.x), fb = firstPend(b.x);
      if (fa !== fb) return fa < fb ? -1 : 1;
      return (a.x.date || '') < (b.x.date || '') ? -1 : 1;
    });
    openPayKind(withDebt[0].kind, withDebt[0].x.id);
    if (withDebt.length > 1) {
      var sel = document.getElementById('pf-job');
      sel.innerHTML = withDebt.map(function (w) {
        return '<option value="' + esc(w.kind + ':' + w.x.id) + '">' +
          esc(payDebtorLabel(w.kind, w.x) + ' · saldo ' + fmtG(payDebtorBalance(w.kind, w.x))) + '</option>';
      }).join('');
      sel.value = withDebt[0].kind + ':' + withDebt[0].x.id;
      document.getElementById('pf-job-wrap').hidden = false;
    }
  }
  function updatePayPreview() {
    var x = payDebtor(pForm.kind, pForm.id);
    if (!x) return;
    var total = payDebtorTotal(pForm.kind, x);
    var otherPaid = (x.payments || []).reduce(function (a, p) {
      return a + (p.id === pForm.payId ? 0 : (Number(p.amount) || 0));
    }, 0);
    var amount = parseMoney(document.getElementById('pf-amount').value);
    var txt = fmtG(Math.max(0, total - otherPaid - amount));
    if (amount > 0 && otherPaid + amount >= total) txt += ' — ¡queda pagado!';
    document.getElementById('pf-new').textContent = txt;
  }
  function closePayModal() { if (!payModalEl.hidden) { payModalEl.hidden = true; histConsume(); } }
  function submitPay() {
    var amount = parseMoney(document.getElementById('pf-amount').value);
    if (amount <= 0) {
      var err = document.getElementById('pf-err');
      err.textContent = 'Cargá el monto entregado.';
      err.hidden = false;
      return;
    }
    var date = document.getElementById('pf-date').value || todayIso();
    var note = document.getElementById('pf-note').value || '';
    var editing = !!pForm.payId;
    var paidOff = false;
    mutate(function (d) {
      var x = payDebtor(pForm.kind, pForm.id, d);
      if (!x) return;
      x.payments = x.payments || [];
      if (editing) {
        var p = x.payments.find(function (y) { return y.id === pForm.payId; });
        if (p) { p.amount = amount; p.date = date; p.note = note; }
      } else {
        x.payments.push({ id: uid(), amount: amount, date: date, note: note });
      }
      paidOff = pForm.kind === 'sale' ? recomputeSaleDone(x) : recomputeDone(x);
    });
    closePayModal();
    vib(30);
    toast(editing ? 'Pago actualizado.' : (paidOff ? 'Pago registrado — ¡quedó saldado!' : 'Pago registrado.'));
  }
  function delPayment(kind, ownerId, payId) {
    mutate(function (d) {
      var x = payDebtor(kind, ownerId, d);
      if (!x) return;
      x.payments = (x.payments || []).filter(function (p) { return p.id !== payId; });
      if (kind === 'sale') recomputeSaleDone(x); else recomputeDone(x);
    });
    toast('Pago eliminado.');
  }

  // ===== Modal posponer / fijar fecha =====
  var postModalEl = document.getElementById('modal-post');
  var ppForm = {};
  function openPostKind(kind, id, ddId) {
    var j = payDebtor(kind, id);
    if (!j) return;
    var target = ddId;
    if (!target) {
      var pend = (j.dueDates || []).filter(function (x) { return !x.done; })
        .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      target = pend.length ? pend[0].id : null;
    }
    ppForm = { kind: kind, id: id, ddId: target };
    var c = state.data.clients.find(function (x) { return x.id === j.clientId; });
    document.getElementById('pp-title').textContent = target ? 'Posponer cobro' : 'Fijar fecha de cobro';
    document.getElementById('pp-save').textContent = target ? 'Guardar nueva fecha' : 'Fijar fecha';
    document.getElementById('pp-sub').textContent =
      (c ? c.name : '') + ' — ' + payDebtorLabel(kind, j) + ' · debe ' + fmtG(payDebtorBalance(kind, j));
    document.getElementById('pp-date').value = addDaysIso(todayIso(), 7);
    var err = document.getElementById('pp-err');
    err.hidden = true;
    err.textContent = '';
    if (postModalEl.hidden) histPush();
    postModalEl.hidden = false;
  }
  function openPost(jobId, ddId) { openPostKind('job', jobId, ddId); }
  // El mismo modal sirve para posponer un mantenimiento (ppForm.maintCid)
  function openPostMaint(cid) {
    var c = state.data.clients.find(function (x) { return x.id === cid; });
    if (!c || !c.maint) return;
    ppForm = { maintCid: cid };
    document.getElementById('pp-title').textContent = 'Posponer mantenimiento';
    document.getElementById('pp-save').textContent = 'Guardar nueva fecha';
    document.getElementById('pp-sub').textContent =
      c.name + ' — mantenimiento cada ' + c.maint.months + (Number(c.maint.months) === 1 ? ' mes' : ' meses');
    document.getElementById('pp-date').value = addDaysIso(todayIso(), 7);
    var err = document.getElementById('pp-err');
    err.hidden = true;
    err.textContent = '';
    if (postModalEl.hidden) histPush();
    postModalEl.hidden = false;
  }
  function closePostModal() { if (!postModalEl.hidden) { postModalEl.hidden = true; histConsume(); } }
  function submitPost() {
    var v = document.getElementById('pp-date').value;
    if (!v) {
      var err = document.getElementById('pp-err');
      err.textContent = 'Elegí la nueva fecha.';
      err.hidden = false;
      return;
    }
    if (ppForm.maintCid) {
      mutate(function (d) {
        var c = d.clients.find(function (x) { return x.id === ppForm.maintCid; });
        if (c && c.maint) c.maint.next = v;
      });
      closePostModal();
      toast('Mantenimiento pospuesto al ' + dd(v) + '.');
      return;
    }
    var wasFijar = !ppForm.ddId;
    mutate(function (d) {
      var j = payDebtor(ppForm.kind || 'job', ppForm.id, d);
      if (!j) return;
      j.dueDates = j.dueDates || [];
      if (ppForm.ddId) {
        var x = j.dueDates.find(function (y) { return y.id === ppForm.ddId; });
        if (x) { x.date = v; x.done = false; }
      } else {
        j.dueDates.push({ id: uid(), date: v, done: false });
      }
    });
    closePostModal();
    toast(wasFijar ? 'Fecha de cobro fijada.' : 'Cobro pospuesto al ' + dd(v) + '.');
  }

  // ===== Modal gasto =====
  var expModalEl = document.getElementById('modal-expense');
  var eForm = {};
  function staffById(id) { return (state.data.staff || []).find(function (x) { return x.id === id; }); }
  function renderExpCats() {
    var box = document.getElementById('ef-cats');
    var cats = state.data.settings.expenseCategories || defaultExpenseCats();
    box.innerHTML = cats.map(function (name) {
      return '<span class="cat-chip' + (eForm.category === name ? ' active' : '') + '" data-ecat="' + esc(name) + '">' + esc(name) + '</span>';
    }).join('');
    box.querySelectorAll('[data-ecat]').forEach(function (el) {
      el.addEventListener('click', function () {
        eForm.category = el.getAttribute('data-ecat');
        if (eForm.category !== 'Viáticos') eForm.subtype = '';
        renderExpCats();
      });
    });
    // subtipo de viáticos
    var subWrap = document.getElementById('ef-sub-wrap');
    subWrap.hidden = eForm.category !== 'Viáticos';
    if (!subWrap.hidden) {
      var sb = document.getElementById('ef-subs');
      sb.innerHTML = VIATICO_SUBS.map(function (s) {
        return '<span class="cat-chip' + (eForm.subtype === s ? ' active' : '') + '" data-esub="' + esc(s) + '">' + esc(s) + '</span>';
      }).join('');
      sb.querySelectorAll('[data-esub]').forEach(function (el) {
        el.addEventListener('click', function () {
          eForm.subtype = eForm.subtype === el.getAttribute('data-esub') ? '' : el.getAttribute('data-esub');
          renderExpCats();
        });
      });
    }
    // personal + trabajo (solo categoría Personal)
    var stWrap = document.getElementById('ef-staff-wrap');
    var jbWrap = document.getElementById('ef-job-wrap');
    stWrap.hidden = eForm.category !== 'Personal';
    jbWrap.hidden = eForm.category !== 'Personal';
    if (!stWrap.hidden) {
      var staff = state.data.staff || [];
      var sel = document.getElementById('ef-staff');
      sel.innerHTML = '<option value="">Elegir personal…</option>' + staff.map(function (s) {
        return '<option value="' + esc(s.id) + '">' + esc(s.name) + '</option>';
      }).join('');
      sel.value = eForm.staffId || '';
      sel.onchange = function () { eForm.staffId = sel.value; };
      document.getElementById('ef-staff-hint').hidden = staff.length > 0;
      var jsel = document.getElementById('ef-job');
      var cById = {};
      state.data.clients.forEach(function (c) { cById[c.id] = c; });
      var jobs = (state.data.jobs || []).slice().sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 40);
      jsel.innerHTML = '<option value="">Sin trabajo asociado</option>' + jobs.map(function (j) {
        var cn = (cById[j.clientId] || {}).name || '—';
        return '<option value="' + esc(j.id) + '">' + esc(cn + ' · ' + (j.desc || j.category) + ' · ' + ddShort(j.date)) + '</option>';
      }).join('');
      jsel.value = eForm.jobId || '';
      jsel.onchange = function () { eForm.jobId = jsel.value; };
    }
  }
  function openExpenseModal(exp) {
    eForm = exp
      ? { id: exp.id, category: exp.category, subtype: exp.subtype || '', staffId: exp.staffId || '', jobId: exp.jobId || '' }
      : { id: null, category: (state.data.settings.expenseCategories || defaultExpenseCats())[0], subtype: '', staffId: '', jobId: '' };
    document.getElementById('ef-title').textContent = exp ? 'Editar gasto' : 'Registrar gasto';
    document.getElementById('ef-save').textContent = exp ? 'Guardar cambios' : 'Guardar gasto';
    document.getElementById('ef-date').value = exp ? exp.date : todayIso();
    document.getElementById('ef-amount').value = exp ? dots(exp.amount) : '';
    document.getElementById('ef-note').value = exp ? (exp.note || '') : '';
    var err = document.getElementById('ef-err');
    err.hidden = true;
    err.textContent = '';
    renderExpCats();
    if (expModalEl.hidden) histPush();
    expModalEl.hidden = false;
    document.getElementById('ef-amount').focus();
  }
  function closeExpModal() { if (!expModalEl.hidden) { expModalEl.hidden = true; histConsume(); } }
  function expErr(msg) {
    var err = document.getElementById('ef-err');
    err.textContent = msg;
    err.hidden = false;
  }
  function submitExpense() {
    var amount = parseMoney(document.getElementById('ef-amount').value);
    if (amount <= 0) { expErr('Cargá el monto del gasto.'); return; }
    if (!eForm.category) { expErr('Elegí la categoría.'); return; }
    var staffId = eForm.category === 'Personal' ? (document.getElementById('ef-staff').value || '') : '';
    if (eForm.category === 'Personal' && !staffId) { expErr('Elegí a qué personal le pagaste.'); return; }
    var jobId = eForm.category === 'Personal' ? (document.getElementById('ef-job').value || '') : '';
    var date = document.getElementById('ef-date').value || todayIso();
    var note = document.getElementById('ef-note').value || '';
    var editing = !!eForm.id;
    mutate(function (d) {
      if (editing) {
        var x = d.expenses.find(function (e) { return e.id === eForm.id; });
        if (x) {
          x.date = date; x.category = eForm.category; x.subtype = eForm.subtype || '';
          x.amount = amount; x.note = note; x.staffId = staffId; x.jobId = jobId;
        }
      } else {
        d.expenses.push({
          id: uid(), date: date, category: eForm.category, subtype: eForm.subtype || '',
          amount: amount, note: note, staffId: staffId, jobId: jobId, photos: []
        });
      }
    });
    closeExpModal();
    vib(30);
    toast(editing ? 'Gasto actualizado.' : 'Gasto registrado.');
  }
  function delExpense(id) {
    var x = (state.data.expenses || []).find(function (e) { return e.id === id; });
    if (x) delOwnerPhotos(x);
    mutate(function (d) {
      d.expenses = (d.expenses || []).filter(function (e) { return e.id !== id; });
    });
    toast('Gasto eliminado.');
  }

  // ===== Modal personal =====
  var staffModalEl = document.getElementById('modal-staff');
  var sForm = { id: null };
  function openStaffModal(st) {
    sForm = { id: st ? st.id : null };
    document.getElementById('sf-title').textContent = st ? 'Editar personal' : 'Agregar personal';
    document.getElementById('sf-name').value = st ? st.name : '';
    document.getElementById('sf-phone').value = st ? (st.phone || '') : '';
    document.getElementById('sf-ci').value = st ? (st.ci || '') : '';
    document.getElementById('sf-notes').value = st ? (st.notes || '') : '';
    var err = document.getElementById('sf-err');
    err.hidden = true;
    err.textContent = '';
    if (staffModalEl.hidden) histPush();
    staffModalEl.hidden = false;
    document.getElementById('sf-name').focus();
  }
  function closeStaffModal() { if (!staffModalEl.hidden) { staffModalEl.hidden = true; histConsume(); } }
  function submitStaff() {
    var name = document.getElementById('sf-name').value.trim();
    if (!name) {
      var err = document.getElementById('sf-err');
      err.textContent = 'El nombre es obligatorio.';
      err.hidden = false;
      return;
    }
    var phone = document.getElementById('sf-phone').value;
    var ci = document.getElementById('sf-ci').value;
    var notes = document.getElementById('sf-notes').value;
    mutate(function (d) {
      if (sForm.id) {
        var s = d.staff.find(function (x) { return x.id === sForm.id; });
        if (s) { s.name = name; s.phone = phone; s.ci = ci; s.notes = notes; }
      } else {
        d.staff.push({ id: uid(), name: name, phone: phone, ci: ci, notes: notes });
      }
    });
    closeStaffModal();
    toast(sForm.id ? 'Personal actualizado.' : 'Personal guardado.');
  }
  function delStaff(id) {
    mutate(function (d) {
      d.staff = (d.staff || []).filter(function (s) { return s.id !== id; });
    });
    toast('Personal eliminado. Sus pagos registrados se conservan.');
  }

  // ===== Stock: helpers =====
  function activeProducts() { return (state.data.products || []).filter(function (p) { return !p.archived; }); }
  function productHasHistory(id) {
    var inItems = function (x) { return (x.items || []).some(function (it) { return it.productId === id; }); };
    var p = productById(id);
    return !!(p && (p.adjusts || []).length) || (state.data.sales || []).some(inItems) ||
      (state.data.jobs || []).some(inItems) || (state.data.purchases || []).some(inItems);
  }
  function setProductArchived(id, on) {
    mutate(function (d) {
      var p = (d.products || []).find(function (x) { return x.id === id; });
      if (p) { if (on) p.archived = true; else delete p.archived; }
    });
  }
  function archiveProduct(id) {
    var p = productById(id);
    if (!p) return;
    if (Number(p.stock) || 0) { toast('El stock no está en 0. Se archiva recién cuando queda en 0.', 4000); render(); return; }
    var pending = pendingPurchases().some(function (b) {
      return (b.items || []).some(function (it) { return it.productId === id; });
    });
    if (pending) { toast('Tiene un pedido en viaje. Se archiva después de que llegue.', 4000); render(); return; }
    setProductArchived(id, true);
    go('stock');
    toast('Producto archivado. Su historial se conserva.');
  }
  function productById(id) { return (state.data.products || []).find(function (x) { return x.id === id; }); }
  function clientName(cid) {
    var c = (state.data.clients || []).find(function (x) { return x.id === cid; });
    return c ? c.name : '(cliente eliminado)';
  }
  // Única fuente de entradas y salidas de un producto (ficha e informes).
  // moves: del más viejo al más nuevo, con saldo. El saldo se calcula desde el
  // stock actual hacia atrás; lo que no cuadra queda en `diff` (sin registro).
  // Unidades que suma (+) o resta (−) un ajuste. type: sin tipo = rotura o pérdida;
  // 'initial' = stock inicial; 'count' = conteo físico (con `up` si sobraba).
  function adjustDelta(a) {
    var q = Number(a.qty) || 0;
    return a.type === 'initial' || (a.type === 'count' && a.up) ? q : -q;
  }
  function productMovements(id, data) {
    var D = data || state.data;
    var p = (D.products || []).find(function (x) { return x.id === id; });
    var moves = [], transit = 0, lastBuy = null, failed = 0, failLoss = 0, rets = [], losses = [];
    (D.purchases || []).forEach(function (b) {
      (b.items || []).forEach(function (it) {
        if (it.productId !== id) return;
        var qty = Number(it.qty) || 0;
        if (b.status !== 'received') { transit += qty; return; }
        var date = b.receivedDate || b.paidDate || '';
        moves.push({ kind: 'buy', date: date, order: 0, delta: qty, qty: qty, cost: Number(it.unitCost) || 0, priced: true, type: b.type, note: b.note || '' });
        if (!lastBuy || date >= lastBuy.date) lastBuy = { date: date, cost: Number(it.unitCost) || 0, qty: qty };
      });
    });
    var sell = function (doc, via) {
      (doc.items || []).forEach(function (it, idx) {
        if (it.productId !== id) return;
        var qty = Number(it.qty) || 0;
        var backs = (doc.returns || []).filter(function (r) { return r.type === 'return' && r.item === idx; });
        var retAmount = backs.reduce(function (a, r) { return a + (Number(r.amount) || 0); }, 0);
        var retCost = backs.reduce(function (a, r) { return a + (Number(r.unitCost) || 0); }, 0);
        var price = Number(it.unitPrice) || 0, cost = Number(it.unitCost) || 0;
        moves.push({
          kind: 'sale', via: via, docId: doc.id, clientId: doc.clientId, date: doc.date || '', order: 1,
          delta: -qty, qty: qty, price: price, cost: cost, est: !!it.costEst, total: qty * price, back: backs.length, retAmount: retAmount,
          net: qty * price - retAmount, profit: qty * (price - cost) - retAmount + retCost,
          swaps: (doc.returns || []).filter(function (r) { return r.type === 'exchange' && r.item === idx; }).length,
          credit: !!doc.credit, debt: via === 'job' ? jobBalance(doc) : saleBalance(doc),
          whole: via === 'sale' && doc.items.length === 1, // la deuda es solo de este producto
          installed: via === 'job' || !!doc.installed,
          list: Number(it.listPrice) || 0, below: !!it.minPrice && price < Number(it.minPrice),
          discount: Math.max(0, (Number(it.listPrice) || 0) - price) * qty,
          resale: doc.priceType === 'resale', serials: serialsNow(doc, idx), desc: via === 'job' ? (doc.desc || '') : '',
          warranty: warrantyInfo(doc.date, it.warrantyMonths)
        });
      });
      (doc.returns || []).forEach(function (r) {
        if (r.productId !== id) return;
        var ex = r.type === 'exchange', cost = Number(r.cost) || 0;
        var base = { clientId: doc.clientId, qty: 1, cost: cost, est: !!r.est, reason: r.reason || '' };
        moves.push(Object.assign({ kind: ex ? 'swap' : 'back', date: r.date, order: 1.5, delta: ex ? -1 : r.to === 'stock' ? 1 : 0, priced: r.to === 'stock' }, base));
        if (!ex) rets.push({ clientId: doc.clientId, date: r.date, amount: Number(r.amount) || 0, cost: Number(r.unitCost) || 0 });
        if (isFailed(r)) { failLoss += cost; losses.push({ date: r.date, amount: cost }); if (!r.fix) failed++; }
        if (r.fix && r.fix.status === 'repaired') {
          failLoss -= cost;
          losses.push({ date: r.fix.date, amount: -cost });
          moves.push(Object.assign({ kind: 'fixed', date: r.fix.date, order: 1.7, delta: 1, priced: true }, base));
        }
      });
    };
    (D.sales || []).forEach(function (s) { sell(s, 'sale'); });
    (D.jobs || []).forEach(function (j) { sell(j, 'job'); });
    ((p && p.adjusts) || []).forEach(function (a) {
      var qty = Number(a.qty) || 0;
      var delta = adjustDelta(a);
      moves.push({ kind: 'adjust', id: a.id, atype: a.type || 'loss', date: a.date || '', order: a.type === 'initial' ? 0 : 2, delta: delta, qty: qty, priced: a.type === 'initial', est: !!a.est, reason: a.reason || '', cost: a.cost != null ? Number(a.cost) : (Number(p.cost) || 0) });
    });
    moves.forEach(function (m, i) { m.i = i; });
    moves.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.order - b.order) || (a.i - b.i); });
    var bal = p ? Number(p.stock) || 0 : 0;
    for (var i = moves.length - 1; i >= 0; i--) { moves[i].balance = bal; bal -= moves[i].delta; }

    var sales = moves.filter(function (m) { return m.kind === 'sale'; });
    var sum = function (list, k) { return list.reduce(function (a, m) { return a + m[k]; }, 0); };
    var prices = sales.map(function (m) { return m.price; });
    var out = sum(sales, 'qty'), revenue = sum(sales, 'net'), gross = sum(sales, 'total'), profit = sum(sales, 'profit');
    return {
      moves: moves, sales: sales, rets: rets, losses: losses, transit: transit, lastBuy: lastBuy, diff: bal,
      entered: sum(moves.filter(function (m) { return m.delta > 0 && (m.kind === 'buy' || m.kind === 'adjust'); }), 'qty'),
      back: sum(sales, 'back'), swaps: sum(sales, 'swaps'), failed: failed, failLoss: failLoss,
      out: out, lost: sum(moves.filter(function (m) { return m.kind === 'adjust' && m.delta < 0; }), 'qty'),
      revenue: revenue, profit: profit, discount: sum(sales, 'discount'), costOut: revenue - profit,
      noCost: sum(sales.filter(function (m) { return !m.cost; }), 'qty'),
      est: sales.some(function (m) { return m.est; }),
      margin: revenue > 0 ? Math.round(profit / revenue * 100) : 0,
      avg: out ? gross / out : 0,
      max: prices.length ? Math.max.apply(null, prices) : 0,
      min: prices.length ? Math.min.apply(null, prices) : 0,
      last: sales.length ? sales[sales.length - 1] : null
    };
  }
  // Datos técnicos opcionales: [clave, etiqueta, unidad si se cargó solo el número]
  var SPEC_FIELDS = [
    ['brand', 'Marca', ''], ['model', 'Modelo', ''], ['hp', 'Potencia', ' HP'], ['volt', 'Voltaje', ' V'], ['phase', 'Fase', ''],
    ['diam', 'Diámetro', '"'], ['flow', 'Caudal', ' L/h'], ['head', 'Altura máxima', ' m']
  ];
  function specRows(p) {
    var sp = p.spec || {};
    return SPEC_FIELDS.filter(function (f) { return (sp[f[0]] || '').trim(); }).map(function (f) {
      var v = sp[f[0]].trim();
      return [f[1], /^[\d.,\s\/-]+$/.test(v) ? v + f[2] : v];
    });
  }
  function lowStockProducts() {
    return activeProducts().filter(function (p) {
      return (Number(p.minStock) || 0) > 0 && (Number(p.stock) || 0) <= (Number(p.minStock) || 0);
    });
  }
  function inventoryValue() {
    return (state.data.products || []).reduce(function (a, p) {
      return a + Math.max(0, Number(p.stock) || 0) * (Number(p.cost) || 0);
    }, 0);
  }
  function pendingPurchases() {
    return (state.data.purchases || []).filter(function (b) { return b.status === 'paid'; });
  }
  // Aplica una compra al stock: promedio ponderado del costo + suma unidades.
  // Cada item ya debe traer su unitCost (real, con prorrateo si es importación).
  function applyPurchaseToStock(d, pur) {
    (pur.items || []).forEach(function (it) {
      var p = (d.products || []).find(function (x) { return x.id === it.productId; });
      var qty = Number(it.qty) || 0;
      if (qty > 0) moveStock(p, qty, Number(it.unitCost) || 0);
    });
  }
  // Llegó un pedido: reparte el costo total final según el valor base y entra al stock
  function receivePurchase(d, b, date, total) {
    var sumBase = (b.items || []).reduce(function (a, it) { return a + (Number(it.qty) || 0) * (Number(it.unitBase) || 0); }, 0);
    var factor = sumBase > 0 ? total / sumBase : 1;
    (b.items || []).forEach(function (it) { it.unitCost = (Number(it.unitBase) || 0) * factor; });
    b.status = 'received';
    b.receivedDate = date;
    b.totalFinal = total;
    applyPurchaseToStock(d, b);
  }
  // Costo promedio recalculado desde el historial: las entradas promedian y las
  // salidas no lo mueven. Se usa al editar o borrar una compra o un ajuste.
  function recalcCost(d, p) {
    if (!p) return;
    var mv = productMovements(p.id, d), q = Math.max(0, mv.diff), c = null, est = false;
    mv.moves.forEach(function (m) {
      if (m.delta > 0 && m.priced) {
        if (c === null || q <= 0) { c = m.cost; est = !!m.est; }
        else { c = (q * c + m.delta * m.cost) / (q + m.delta); est = est || !!m.est; }
      }
      q += m.delta;
    });
    p.cost = c || 0;
    if (est) p.costEst = true; else delete p.costEst;
  }
  // Cambia (o quita, con next = null) una compra ya recibida: corrige el stock por
  // la diferencia y recalcula el costo. Lo ya vendido conserva su costo congelado.
  function replacePurchase(d, id, next) {
    var old = (d.purchases || []).find(function (x) { return x.id === id; });
    if (!old) return;
    var delta = {};
    var add = function (b, sign) {
      if (b && b.status === 'received') (b.items || []).forEach(function (it) {
        delta[it.productId] = (delta[it.productId] || 0) + sign * (Number(it.qty) || 0);
      });
    };
    add(old, -1);
    add(next, 1);
    d.purchases = next ? d.purchases.map(function (x) { return x.id === id ? next : x; })
      : d.purchases.filter(function (x) { return x.id !== id; });
    Object.keys(delta).forEach(function (pid) {
      var p = (d.products || []).find(function (x) { return x.id === pid; });
      if (!p) return;
      p.stock = (Number(p.stock) || 0) + delta[pid];
      if (p.stock > 0) delete p.archived;
      recalcCost(d, p);
    });
  }

  // ===== Modal producto =====
  var prodModalEl = document.getElementById('modal-product');
  var prForm = {};
  function renderProdCats() {
    var box = document.getElementById('prf-cats');
    var cats = state.data.settings.productCategories || defaultProductCats();
    box.innerHTML = cats.map(function (name) {
      return '<span class="cat-chip' + (prForm.category === name ? ' active' : '') + '" data-pcat="' + esc(name) + '">' + esc(name) + '</span>';
    }).join('');
    box.querySelectorAll('[data-pcat]').forEach(function (el) {
      el.addEventListener('click', function () {
        prForm.category = el.getAttribute('data-pcat');
        renderProdCats();
      });
    });
  }
  function openProductModal(p) {
    prForm = { id: p ? p.id : null, category: p ? p.category : (state.data.settings.productCategories || defaultProductCats())[0] };
    document.getElementById('prf-title').textContent = p ? 'Editar producto' : 'Nuevo producto';
    document.getElementById('prf-save').textContent = p ? 'Guardar cambios' : 'Guardar producto';
    document.getElementById('prf-name').value = p ? p.name : '';
    document.getElementById('prf-price').value = p && p.price ? dots(p.price) : '';
    document.getElementById('prf-resale').value = p && p.resale ? dots(p.resale) : '';
    document.getElementById('prf-warranty').value = p && p.warranty ? String(p.warranty) : '';
    document.getElementById('prf-minprice').value = p && p.minPrice ? dots(p.minPrice) : '';
    document.getElementById('prf-min').value = p ? String(p.minStock || 0) : '1';
    document.getElementById('prf-notes').value = p ? (p.notes || '') : '';
    var sp = (p && p.spec) || {};
    SPEC_FIELDS.forEach(function (f) { document.getElementById('prf-sp-' + f[0]).value = sp[f[0]] || ''; });
    document.getElementById('prf-spec').open = !!(p && specRows(p).length);
    var err = document.getElementById('prf-err');
    err.hidden = true;
    err.textContent = '';
    renderProdCats();
    if (prodModalEl.hidden) histPush();
    prodModalEl.hidden = false;
    document.getElementById('prf-name').focus();
  }
  function closeProductModal() { if (!prodModalEl.hidden) { prodModalEl.hidden = true; histConsume(); } }
  function submitProduct() {
    var name = document.getElementById('prf-name').value.trim();
    var fail = function (m) {
      var err = document.getElementById('prf-err');
      err.textContent = m;
      err.hidden = false;
    };
    if (!name) { fail('El nombre es obligatorio.'); return; }
    var price = parseMoney(document.getElementById('prf-price').value);
    var resale = parseMoney(document.getElementById('prf-resale').value);
    var minPrice = parseMoney(document.getElementById('prf-minprice').value);
    if (resale && price && resale > price) { fail('El precio revendedor no puede superar al público.'); return; }
    if (minPrice && resale && minPrice > resale) { fail('La venta mínima no puede superar al precio revendedor.'); return; }
    if (minPrice && price && minPrice > price) { fail('La venta mínima no puede superar al precio público.'); return; }
    var warranty = Math.max(0, Math.min(120, Math.round(Number(document.getElementById('prf-warranty').value) || 0)));
    var minStock = Math.max(0, Math.min(999, Number(document.getElementById('prf-min').value) || 0));
    var notes = document.getElementById('prf-notes').value;
    var spec = {};
    SPEC_FIELDS.forEach(function (f) {
      var v = document.getElementById('prf-sp-' + f[0]).value.trim();
      if (v) spec[f[0]] = v;
    });
    var isNew = !prForm.id;
    var newId = null;
    mutate(function (d) {
      if (prForm.id) {
        var p = d.products.find(function (x) { return x.id === prForm.id; });
        if (p) { p.name = name; p.category = prForm.category; p.price = price; p.minPrice = minPrice; p.minStock = minStock; p.notes = notes; p.spec = spec; p.resale = resale; p.warranty = warranty; }
      } else {
        newId = uid();
        d.products.push({ id: newId, name: name, category: prForm.category, notes: notes, spec: spec, photos: [], cost: 0, price: price, resale: resale, warranty: warranty, minPrice: minPrice, stock: 0, minStock: minStock, adjusts: [] });
      }
    });
    if (isNew && newId) {
      absorbOverlay(prodModalEl);
      goProduct(newId);
      toast('Producto guardado. El stock entra con las compras.');
    } else {
      closeProductModal();
      toast('Producto actualizado.');
    }
  }
  function delProduct(id) {
    var p = productById(id);
    if (p) delOwnerPhotos(p);
    mutate(function (d) {
      d.products = (d.products || []).filter(function (x) { return x.id !== id; });
    });
    go('stock');
    toast('Producto eliminado.');
  }

  // ===== Modal compra (importación en 2 pasos / compra local) =====
  var purModalEl = document.getElementById('modal-purchase');
  var buForm = {};
  function productOptions(selId) {
    var prods = (state.data.products || []).filter(function (p) { return !p.archived || p.id === selId; }).sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); });
    return '<option value="">Elegir producto…</option>' + prods.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (selId === p.id ? ' selected' : '') + '>' + esc(p.name) + '</option>';
    }).join('');
  }
  function purchaseSum() {
    return (buForm.items || []).reduce(function (a, it) {
      if (it.kind === 'set') return a + (Number(it.qty) || 0) * (Number(it.setPrice) || 0);
      return a + (Number(it.qty) || 0) * (Number(it.unitBase) || 0);
    }, 0);
  }
  function renderPurchaseForm() {
    document.getElementById('buf-import').classList.toggle('active', buForm.type === 'import');
    document.getElementById('buf-local').classList.toggle('active', buForm.type === 'local');
    document.getElementById('buf-date-label').textContent = buForm.type === 'import' ? 'Fecha del pago' : 'Fecha de compra';
    document.getElementById('buf-items-label').textContent = buForm.type === 'import' ? 'Productos del pedido (precio base de China c/u)' : 'Productos comprados (costo c/u)';
    document.getElementById('buf-sum-label').textContent = buForm.type === 'import' ? 'Suma base del pedido' : 'Total de la compra';
    document.getElementById('buf-paid-wrap').style.display = buForm.type === 'import' ? '' : 'none';
    document.getElementById('buf-hint').style.display = buForm.type === 'import' ? '' : 'none';
    document.getElementById('buf-save').textContent = buForm.id ? 'Guardar cambios' : buForm.type === 'import' ? 'Guardar pedido (pagué)' : 'Guardar compra';
    document.getElementById('buf-type-wrap').hidden = !!buForm.id;
    document.getElementById('buf-recv-wrap').hidden = !(buForm.received && buForm.type === 'import');
    document.getElementById('buf-edit-hint').hidden = !buForm.received;
    if (buForm.id) document.getElementById('buf-hint').style.display = 'none';
    buForm.shortOk = false;

    var box = document.getElementById('buf-items');
    var html = '';
    (buForm.items || []).forEach(function (it, i) {
      if (it.kind === 'set') {
        var bombaPart = Math.max(0, (Number(it.setPrice) || 0) - (Number(it.motorPart) || 0));
        html += '<div class="bu-set"><div class="bu-set-head"><span>Conjunto motor + bomba</span>' +
          '<button type="button" class="bu-rm" data-bu-rm="' + i + '">✕</button></div>' +
          '<div class="bu-grid"><select data-bu-set-motor="' + i + '">' + productOptions(it.motorId) + '</select>' +
          '<select data-bu-set-bomba="' + i + '">' + productOptions(it.bombaId) + '</select></div>' +
          '<div class="bu-grid3">' +
          '<label>Conjuntos<input type="number" min="1" max="999" value="' + esc(String(it.qty || 1)) + '" data-bu-set-qty="' + i + '"></label>' +
          '<label>Precio conjunto<input inputmode="numeric" class="mono-input" value="' + (it.setPrice ? esc(dots(it.setPrice)) : '') + '" placeholder="1.600.000" data-bu-set-price="' + i + '"></label>' +
          '<label>Parte del motor<input inputmode="numeric" class="mono-input" value="' + (it.motorPart ? esc(dots(it.motorPart)) : '') + '" placeholder="1.000.000" data-bu-set-motor-part="' + i + '"></label>' +
          '</div>' +
          '<div class="bu-set-foot">Parte de la bomba: <span class="mono">' + esc(fmtG(bombaPart)) + '</span> (se calcula sola)</div>' +
          '<button type="button" class="set-btn-outline bu-set-auto" data-bu-set-auto="' + i + '">÷ Dividir según mis precios de venta</button></div>';
      } else {
        html += '<div class="bu-item">' +
          '<select data-bu-prod="' + i + '">' + productOptions(it.productId) + '</select>' +
          '<input type="number" min="1" max="999" value="' + esc(String(it.qty || 1)) + '" data-bu-qty="' + i + '" aria-label="Cantidad">' +
          '<input inputmode="numeric" class="mono-input" value="' + (it.unitBase ? esc(dots(it.unitBase)) : '') + '" placeholder="₲ c/u" data-bu-unit="' + i + '" aria-label="Precio unitario">' +
          '<button type="button" class="bu-rm" data-bu-rm="' + i + '">✕</button></div>';
      }
    });
    if (!(buForm.items || []).length) {
      html = '<div class="set-hint">Agregá al menos un producto (o un conjunto motor+bomba).</div>';
    }
    box.innerHTML = html;
    document.getElementById('buf-sum').textContent = fmtG(purchaseSum());

    box.querySelectorAll('[data-bu-rm]').forEach(function (el) {
      el.addEventListener('click', function () {
        buForm.items.splice(Number(el.getAttribute('data-bu-rm')), 1);
        renderPurchaseForm();
      });
    });
    box.querySelectorAll('[data-bu-prod]').forEach(function (el) {
      el.addEventListener('change', function () { buForm.items[Number(el.getAttribute('data-bu-prod'))].productId = el.value; });
    });
    box.querySelectorAll('[data-bu-qty]').forEach(function (el) {
      el.addEventListener('input', function () {
        buForm.items[Number(el.getAttribute('data-bu-qty'))].qty = Number(el.value) || 0;
        document.getElementById('buf-sum').textContent = fmtG(purchaseSum());
      });
    });
    box.querySelectorAll('[data-bu-unit]').forEach(function (el) {
      el.addEventListener('input', function () {
        var n = parseMoney(el.value);
        el.value = n ? dots(n) : '';
        buForm.items[Number(el.getAttribute('data-bu-unit'))].unitBase = n;
        document.getElementById('buf-sum').textContent = fmtG(purchaseSum());
      });
    });
    box.querySelectorAll('[data-bu-set-motor]').forEach(function (el) {
      el.addEventListener('change', function () { buForm.items[Number(el.getAttribute('data-bu-set-motor'))].motorId = el.value; });
    });
    box.querySelectorAll('[data-bu-set-bomba]').forEach(function (el) {
      el.addEventListener('change', function () { buForm.items[Number(el.getAttribute('data-bu-set-bomba'))].bombaId = el.value; });
    });
    box.querySelectorAll('[data-bu-set-qty]').forEach(function (el) {
      el.addEventListener('input', function () {
        buForm.items[Number(el.getAttribute('data-bu-set-qty'))].qty = Number(el.value) || 0;
        document.getElementById('buf-sum').textContent = fmtG(purchaseSum());
      });
    });
    box.querySelectorAll('[data-bu-set-price]').forEach(function (el) {
      el.addEventListener('input', function () {
        var i = Number(el.getAttribute('data-bu-set-price'));
        var n = parseMoney(el.value);
        el.value = n ? dots(n) : '';
        buForm.items[i].setPrice = n;
        document.getElementById('buf-sum').textContent = fmtG(purchaseSum());
        var foot = el.closest('.bu-set').querySelector('.bu-set-foot .mono');
        foot.textContent = fmtG(Math.max(0, n - (Number(buForm.items[i].motorPart) || 0)));
      });
    });
    box.querySelectorAll('[data-bu-set-motor-part]').forEach(function (el) {
      el.addEventListener('input', function () {
        var i = Number(el.getAttribute('data-bu-set-motor-part'));
        var n = parseMoney(el.value);
        el.value = n ? dots(n) : '';
        buForm.items[i].motorPart = n;
        var foot = el.closest('.bu-set').querySelector('.bu-set-foot .mono');
        foot.textContent = fmtG(Math.max(0, (Number(buForm.items[i].setPrice) || 0) - n));
      });
    });
    // división automática del conjunto, proporcional a los precios de venta del catálogo
    box.querySelectorAll('[data-bu-set-auto]').forEach(function (el) {
      el.addEventListener('click', function () {
        var i = Number(el.getAttribute('data-bu-set-auto'));
        var it = buForm.items[i];
        var setPrice = Number(it.setPrice) || 0;
        var m = productById(it.motorId), b = productById(it.bombaId);
        if (!m || !b) { toast('Elegí primero los dos productos del conjunto.'); return; }
        if (setPrice <= 0) { toast('Cargá primero el precio del conjunto.'); return; }
        var pm = Number(m.price) || 0, pb = Number(b.price) || 0;
        if (pm <= 0 || pb <= 0) {
          toast('Para dividir automático, cargá el precio de venta de los dos productos en el catálogo.');
          return;
        }
        it.motorPart = Math.round(setPrice * pm / (pm + pb));
        renderPurchaseForm();
        toast('Dividido según tus precios de venta: ' + fmtG(it.motorPart) + ' / ' + fmtG(setPrice - it.motorPart) + '.');
      });
    });
  }
  function openPurchaseModal(b) {
    if (!b && !activeProducts().length) {
      toast('Primero cargá al menos un producto en el catálogo.');
      openProductModal(null);
      return;
    }
    buForm = b ? {
      id: b.id, type: b.type, received: b.status === 'received',
      items: (b.items || []).map(function (it) { return { kind: 'item', productId: it.productId, qty: it.qty, unitBase: Math.round(Number(it.unitBase) || 0) }; })
    } : { id: null, type: 'import', received: false, items: [{ kind: 'item', productId: '', qty: 1, unitBase: 0 }] };
    document.getElementById('buf-title').textContent = b ? 'Editar compra' : 'Nueva compra';
    document.getElementById('buf-date').value = b ? b.paidDate : todayIso();
    document.getElementById('buf-paid').value = b && b.paidAmount ? dots(b.paidAmount) : '';
    document.getElementById('buf-note').value = b ? (b.note || '') : '';
    document.getElementById('buf-rdate').value = b ? (b.receivedDate || '') : '';
    document.getElementById('buf-total').value = b && b.totalFinal ? dots(b.totalFinal) : '';
    var err = document.getElementById('buf-err');
    err.hidden = true;
    err.textContent = '';
    renderPurchaseForm();
    if (purModalEl.hidden) histPush();
    purModalEl.hidden = false;
  }
  function closePurchaseModal() { if (!purModalEl.hidden) { purModalEl.hidden = true; histConsume(); } }
  function buErr(msg) {
    var err = document.getElementById('buf-err');
    err.textContent = msg;
    err.hidden = false;
  }
  // Convierte las filas del formulario (items y conjuntos) a items planos {productId, qty, unitBase}
  function flattenPurchaseItems() {
    var out = [];
    var bad = null;
    (buForm.items || []).forEach(function (it) {
      if (bad) return;
      if (it.kind === 'set') {
        var setPrice = Number(it.setPrice) || 0;
        var motorPart = Number(it.motorPart) || 0;
        if (!it.motorId || !it.bombaId) { bad = 'En el conjunto: elegí el producto del motor y el de la bomba.'; return; }
        if (it.motorId === it.bombaId) { bad = 'En el conjunto: el motor y la bomba tienen que ser productos distintos.'; return; }
        if (!(Number(it.qty) > 0)) { bad = 'En el conjunto: cargá cuántos conjuntos trajiste.'; return; }
        if (setPrice <= 0) { bad = 'En el conjunto: cargá el precio del conjunto.'; return; }
        if (motorPart <= 0 || motorPart >= setPrice) { bad = 'En el conjunto: la parte del motor tiene que ser mayor a 0 y menor al precio del conjunto.'; return; }
        out.push({ productId: it.motorId, qty: Number(it.qty), unitBase: motorPart });
        out.push({ productId: it.bombaId, qty: Number(it.qty), unitBase: setPrice - motorPart });
      } else {
        if (!it.productId) { bad = 'Elegí el producto en todas las filas.'; return; }
        if (!(Number(it.qty) > 0)) { bad = 'Cargá la cantidad en todas las filas.'; return; }
        if (!(Number(it.unitBase) > 0)) { bad = 'Cargá el precio unitario en todas las filas.'; return; }
        out.push({ productId: it.productId, qty: Number(it.qty), unitBase: Number(it.unitBase) });
      }
    });
    return bad ? { error: bad } : { items: out };
  }
  function submitPurchase() {
    if (!(buForm.items || []).length) { buErr('Agregá al menos un producto.'); return; }
    var flat = flattenPurchaseItems();
    if (flat.error) { buErr(flat.error); return; }
    var date = document.getElementById('buf-date').value || todayIso();
    var note = document.getElementById('buf-note').value || '';
    var sum = flat.items.reduce(function (a, it) { return a + it.qty * it.unitBase; }, 0);
    var isImport = buForm.type === 'import';
    var paid = isImport ? (parseMoney(document.getElementById('buf-paid').value) || sum) : sum;
    var received = !isImport || buForm.received;
    var total = isImport ? (received ? parseMoney(document.getElementById('buf-total').value) : 0) : sum;
    if (isImport && received && total <= 0) { buErr('Cargá el costo total final del lote.'); return; }
    var factor = received && sum > 0 ? total / sum : 1;
    var purchase = {
      id: buForm.id || uid(), type: buForm.type, status: received ? 'received' : 'paid',
      paidDate: date, receivedDate: !isImport ? date : received ? (document.getElementById('buf-rdate').value || date) : '', note: note,
      paidAmount: paid, totalFinal: total,
      items: flat.items.map(function (it) {
        return received ? { productId: it.productId, qty: it.qty, unitBase: it.unitBase, unitCost: it.unitBase * factor } : it;
      })
    };
    if (buForm.id) {
      var cur = (state.data.purchases || []).find(function (x) { return x.id === buForm.id; });
      if (!cur) { buErr('Esta compra ya no existe.'); return; }
      var short = shortAfterPurchase(cur, purchase);
      if (short && !buForm.shortOk) {
        buErr('Ya vendiste más unidades: ' + short + '. Si está bien, tocá Guardar otra vez.');
        buForm.shortOk = true;
        return;
      }
    }
    mutate(function (d) {
      if (buForm.id) { replacePurchase(d, buForm.id, purchase); return; }
      d.purchases.push(purchase);
      if (received) applyPurchaseToStock(d, purchase);
    });
    closePurchaseModal();
    vib(30);
    toast(buForm.id ? 'Compra actualizada.' : isImport ? 'Pedido guardado — cuando llegue, tocá «Llegó la mercadería».' : 'Compra guardada y stock actualizado.');
  }
  // Productos que quedarían con unidades de menos al cambiar o borrar una compra
  function shortAfterPurchase(cur, next) {
    var d = JSON.parse(JSON.stringify({ products: state.data.products, purchases: state.data.purchases, sales: state.data.sales, jobs: state.data.jobs }));
    replacePurchase(d, cur.id, next);
    return d.products.filter(function (p) {
      var now = Number(p.stock) || 0;
      return now < 0 && now < (Number(productById(p.id).stock) || 0);
    }).map(function (p) { return p.name + ' (faltarían ' + (-p.stock) + ')'; }).join(', ');
  }
  // Borrar un pedido "en viaje" = simple. Borrar uno ya "recibido" = deshacerlo:
  // las unidades salen del stock y se recalcula el costo promedio.
  function delPurchase(id) {
    var b = (state.data.purchases || []).find(function (x) { return x.id === id; });
    if (!b) return;
    var wasReceived = b.status === 'received', short = shortAfterPurchase(b, null);
    mutate(function (d) { replacePurchase(d, id, null); });
    vib(30);
    toast(short ? '⚠ Compra eliminada. Ya habías vendido unidades: ' + short + '.' : wasReceived ? 'Compra eliminada: las unidades salieron del stock.' : 'Pedido eliminado.', short ? 6000 : 0);
  }

  // ===== Modal llegada de mercadería (paso 2 con prorrateo) =====
  var rcvModalEl = document.getElementById('modal-receive');
  var rcForm = {};
  function renderReceivePreview() {
    var b = (state.data.purchases || []).find(function (x) { return x.id === rcForm.purchaseId; });
    if (!b) return;
    var sumBase = (b.items || []).reduce(function (a, it) { return a + (Number(it.qty) || 0) * (Number(it.unitBase) || 0); }, 0);
    var total = parseMoney(document.getElementById('rcf-total').value) || 0;
    var factor = sumBase > 0 && total > 0 ? total / sumBase : 1;
    document.getElementById('rcf-items').innerHTML = (b.items || []).map(function (it) {
      var p = productById(it.productId);
      var real = Math.round((Number(it.unitBase) || 0) * factor);
      return '<div class="rcf-row"><span class="rcf-name">' + esc(p ? p.name : '(producto eliminado)') + ' × ' + esc(String(it.qty)) + '</span>' +
        '<span class="rcf-cost mono">' + esc(fmtG(it.unitBase)) + ' → <b>' + esc(fmtG(real)) + '</b> c/u</span></div>';
    }).join('') + '<div class="rcf-row total"><span class="rcf-name">Suma base</span><span class="rcf-cost mono">' + esc(fmtG(sumBase)) + '</span></div>';
  }
  function openReceiveModal(purchaseId) {
    var b = (state.data.purchases || []).find(function (x) { return x.id === purchaseId; });
    if (!b || b.status !== 'paid') return;
    rcForm = { purchaseId: purchaseId };
    document.getElementById('rcf-sub').textContent =
      (b.note ? b.note + ' · ' : '') + 'pedido pagado el ' + dd(b.paidDate) + (b.paidAmount ? ' (' + fmtG(b.paidAmount) + ')' : '');
    document.getElementById('rcf-date').value = todayIso();
    document.getElementById('rcf-total').value = b.paidAmount ? dots(b.paidAmount) : '';
    var err = document.getElementById('rcf-err');
    err.hidden = true;
    err.textContent = '';
    renderReceivePreview();
    if (rcvModalEl.hidden) histPush();
    rcvModalEl.hidden = false;
    document.getElementById('rcf-total').focus();
  }
  function closeReceiveModal() { if (!rcvModalEl.hidden) { rcvModalEl.hidden = true; histConsume(); } }
  function submitReceive() {
    var total = parseMoney(document.getElementById('rcf-total').value);
    if (total <= 0) {
      var err = document.getElementById('rcf-err');
      err.textContent = 'Cargá el costo total final del lote.';
      err.hidden = false;
      return;
    }
    var date = document.getElementById('rcf-date').value || todayIso();
    mutate(function (d) {
      var b = (d.purchases || []).find(function (x) { return x.id === rcForm.purchaseId; });
      if (!b || b.status !== 'paid') return;
      receivePurchase(d, b, date, total);
    });
    closeReceiveModal();
    vib(30);
    toast('Mercadería ingresada al stock con su costo real.');
  }

  // ===== Modal ajuste de stock (rotura, stock inicial, conteo) =====
  var adjModalEl = document.getElementById('modal-adjust');
  var ajForm = {};
  function openAdjustModal(productId) {
    var p = productById(productId);
    if (!p) return;
    var stock = Number(p.stock) || 0;
    ajForm = { productId: productId, mode: stock > 0 ? 'loss' : stock < 0 ? 'count' : 'initial', est: false };
    document.getElementById('ajf-sub').textContent = p.name + ' — en stock: ' + stock;
    document.getElementById('ajf-qty').value = stock < 0 ? '0' : '1';
    document.getElementById('ajf-date').value = todayIso();
    document.getElementById('ajf-reason').value = '';
    document.getElementById('ajf-cost').value = p.cost ? dots(p.cost) : '';
    renderAdjustForm();
    if (adjModalEl.hidden) histPush();
    adjModalEl.hidden = false;
  }
  function renderAdjustForm() {
    var el = function (id) { return document.getElementById(id); };
    var p = productById(ajForm.productId), m = ajForm.mode, stock = Number(p && p.stock) || 0;
    [['loss', 'ajf-m-loss'], ['initial', 'ajf-m-initial'], ['count', 'ajf-m-count']].forEach(function (x) { el(x[1]).classList.toggle('active', m === x[0]); });
    el('ajf-real').classList.toggle('active', !ajForm.est);
    el('ajf-est').classList.toggle('active', ajForm.est);
    el('ajf-cost-wrap').hidden = m !== 'initial';
    el('ajf-qty-label').textContent = m === 'loss' ? 'Unidades a descontar *' : m === 'initial' ? 'Unidades que ya tenías *' : 'Unidades que contaste *';
    el('ajf-reason-label').textContent = m === 'loss' ? 'Motivo *' : 'Nota (opcional)';
    el('ajf-reason').placeholder = m === 'loss' ? 'Ej.: llegó roto de fábrica' : m === 'initial' ? 'Ej.: compra anterior a la app' : 'Ej.: conteo de fin de mes';
    el('ajf-save').textContent = m === 'loss' ? 'Descontar' : m === 'initial' ? 'Sumar al stock' : 'Guardar conteo';
    var diff = (Number(el('ajf-qty').value) || 0) - stock;
    el('ajf-hint').textContent = m === 'loss' ? 'Queda registrada como merma y se resta en el resultado de Finanzas.'
      : m === 'initial' ? 'Para productos que ya tenías antes de usar la app. No sale de caja ni cuenta como gasto.' + (ajForm.est ? ' La ganancia va a decir «estimada» mientras queden unidades con este costo.' : '')
      : diff === 0 ? 'Coincide con la app: no hay nada que corregir.'
      : diff < 0 ? 'Faltan ' + unidades(-diff) + ': se registran como merma.'
      : 'Sobran ' + unidades(diff) + ': se suman al stock y compensan la merma.';
    el('ajf-err').hidden = true;
  }
  function closeAdjustModal() { if (!adjModalEl.hidden) { adjModalEl.hidden = true; histConsume(); } }
  function submitAdjust() {
    var p = productById(ajForm.productId);
    if (!p) { closeAdjustModal(); return; }
    var m = ajForm.mode, stock = Number(p.stock) || 0;
    var raw = document.getElementById('ajf-qty').value;
    var qty = Math.floor(Number(raw) || 0);
    var reason = document.getElementById('ajf-reason').value.trim();
    var cost = parseMoney(document.getElementById('ajf-cost').value);
    var fail = function (t) { var e = document.getElementById('ajf-err'); e.textContent = t; e.hidden = false; };
    if (m === 'loss') {
      if (stock <= 0) { fail('No hay stock para descontar.'); return; }
      if (qty < 1 || qty > stock) { fail('La cantidad tiene que estar entre 1 y ' + stock + '.'); return; }
      if (!reason) { fail('Contá el motivo (queda en el historial).'); return; }
    } else if (m === 'initial') {
      if (qty < 1 || qty > 9999) { fail('Cargá cuántas unidades tenías.'); return; }
      if (cost <= 0) { fail('Cargá el costo por unidad. Si no lo sabés, poné uno aproximado y marcá «Estimado».'); return; }
    } else {
      if (raw === '' || qty < 0 || qty > 9999) { fail('Cargá cuántas unidades contaste.'); return; }
      if (qty === stock) { closeAdjustModal(); toast('El conteo coincide: no hubo cambios.'); return; }
    }
    var date = document.getElementById('ajf-date').value || todayIso();
    mutate(function (d) {
      var pp = d.products.find(function (x) { return x.id === ajForm.productId; });
      var a = { id: uid(), date: date, qty: m === 'count' ? Math.abs(qty - stock) : qty, reason: reason, cost: m === 'initial' ? cost : Number(pp.cost) || 0 };
      if (m !== 'loss') a.type = m;
      if (m === 'count' && qty > stock) a.up = true;
      if (m === 'initial' && ajForm.est) a.est = true;
      pp.adjusts = pp.adjusts || [];
      pp.adjusts.push(a);
      moveStock(pp, adjustDelta(a), a.cost, m === 'initial' ? a.est : pp.costEst);
    });
    closeAdjustModal();
    vib(30);
    toast(m === 'loss' ? 'Stock ajustado: −' + qty + '. Quedó registrado como merma.' : m === 'initial' ? 'Se sumaron ' + unidades(qty) + ' al stock.' : 'Conteo guardado: el stock queda en ' + qty + '.');
  }
  // Deshace un ajuste cargado por error
  function delAdjust(pid, id) {
    mutate(function (d) {
      var p = d.products.find(function (x) { return x.id === pid; });
      var a = p && (p.adjusts || []).find(function (x) { return x.id === id; });
      if (!a) return;
      p.adjusts = p.adjusts.filter(function (x) { return x !== a; });
      p.stock = (Number(p.stock) || 0) - adjustDelta(a);
      if (p.stock > 0) delete p.archived;
      if (a.type === 'initial') recalcCost(d, p);
    });
    toast('Ajuste borrado: el stock volvió a como estaba.');
  }

  // ===== Cambios por garantía, devoluciones y fallados =====
  // Viven dentro de la venta o el trabajo: x.returns[] = { id, type: 'exchange' |
  // 'return', date, item (fila), productId, reason, serial, serialNew, cost, est,
  // y en las devoluciones: amount, credit (bajó la deuda), refund (salió de caja),
  // unitCost, to: 'stock' | 'failed' }. Cada registro es de UNA unidad.
  // fix = { status: 'repaired' | 'discarded', date } cuando se resuelve el fallado.
  function isFailed(r) { return r.type === 'exchange' || r.to === 'failed'; }
  function applyReturn(d, r, sign) {
    var p = (d.products || []).find(function (x) { return x.id === r.productId; });
    var cost = Number(r.cost) || 0;
    if (r.type === 'exchange') moveStock(p, -sign, cost, r.est);
    else if (r.to === 'stock') moveStock(p, sign, cost, r.est);
    if (r.fix && r.fix.status === 'repaired') moveStock(p, sign, cost, r.est);
  }
  function returnedQty(x, i) {
    return (x.returns || []).filter(function (r) { return r.type === 'return' && r.item === i; }).length;
  }
  // Series que tiene hoy el cliente en esa fila (sin las devueltas, con las nuevas)
  function serialsNow(x, i) {
    var list = ((x.items || [])[i].serials || []).slice();
    (x.returns || []).forEach(function (r) {
      if (r.item !== i) return;
      if (r.serial) list = list.filter(function (n) { return norm(n) !== norm(r.serial); });
      if (r.serialNew) list.push(r.serialNew);
    });
    return list;
  }
  function eachReturn(D, fn) {
    [['sale', D.sales], ['job', D.jobs]].forEach(function (k) {
      (k[1] || []).forEach(function (x) { (x.returns || []).forEach(function (r) { fn(r, x, k[0]); }); });
    });
  }
  function failedUnits() {
    var out = [];
    eachReturn(state.data, function (r, x, kind) { if (isFailed(r)) out.push({ r: r, x: x, kind: kind }); });
    return out.sort(function (a, b) { return a.r.date < b.r.date ? 1 : -1; });
  }
  function pendingFailed() { return failedUnits().filter(function (f) { return !f.r.fix; }); }

  var retModalEl = document.getElementById('modal-return');
  var rtForm = {};
  function openReturnModal(kind, id) {
    var x = payDebtor(kind, id);
    if (!x) return;
    var rows = (x.items || []).map(function (it, i) { return i; }).filter(function (i) { return (Number(x.items[i].qty) || 0) > returnedQty(x, i); });
    if (!rows.length) { toast('Ya se devolvió todo lo de esta ' + (kind === 'sale' ? 'venta' : 'carga') + '.'); return; }
    rtForm = { kind: kind, id: id, mode: 'exchange', to: 'stock' };
    var sel = document.getElementById('rtf-item');
    sel.innerHTML = rows.map(function (i) {
      var p = productById(x.items[i].productId), n = Number(x.items[i].qty) - returnedQty(x, i);
      return '<option value="' + i + '">' + esc((p ? p.name : '(producto eliminado)') + (n > 1 ? ' (tiene ' + n + ')' : '')) + '</option>';
    }).join('');
    document.getElementById('rtf-sub').textContent = clientName(x.clientId) + ' — ' + (kind === 'sale' ? 'venta' : 'trabajo') + ' del ' + dd(x.date) + '. Se carga de a una unidad.';
    document.getElementById('rtf-date').value = todayIso();
    document.getElementById('rtf-reason').value = '';
    document.getElementById('rtf-new').value = '';
    pickReturnItem();
    if (retModalEl.hidden) histPush();
    retModalEl.hidden = false;
  }
  function pickReturnItem() {
    var x = payDebtor(rtForm.kind, rtForm.id);
    rtForm.item = Number(document.getElementById('rtf-item').value);
    var list = serialsNow(x, rtForm.item);
    var ser = document.getElementById('rtf-serial');
    ser.innerHTML = '<option value="">Sin indicar</option>' + list.map(function (n) { return '<option>' + esc(n) + '</option>'; }).join('');
    if (list.length === 1) ser.value = list[0];
    document.getElementById('rtf-serial-wrap').hidden = !list.length;
    document.getElementById('rtf-amount').value = dots(x.items[rtForm.item].unitPrice);
    renderReturnForm();
  }
  function returnSplit() {
    var x = payDebtor(rtForm.kind, rtForm.id);
    var amount = parseMoney(document.getElementById('rtf-amount').value);
    var credit = Math.min(amount, payDebtorBalance(rtForm.kind, x));
    return { amount: amount, credit: credit, refund: amount - credit };
  }
  function renderReturnForm() {
    var el = function (id) { return document.getElementById(id); };
    var x = payDebtor(rtForm.kind, rtForm.id), it = x.items[rtForm.item], p = productById(it.productId);
    var ex = rtForm.mode === 'exchange';
    el('rtf-m-exchange').classList.toggle('active', ex);
    el('rtf-m-return').classList.toggle('active', !ex);
    el('rtf-to-stock').classList.toggle('active', rtForm.to === 'stock');
    el('rtf-to-failed').classList.toggle('active', rtForm.to === 'failed');
    el('rtf-new-wrap').hidden = !ex;
    el('rtf-return-wrap').hidden = ex;
    el('rtf-save').textContent = ex ? 'Guardar cambio' : 'Guardar devolución';
    var w = warrantyInfo(x.date, it.warrantyMonths), lines = [];
    if (ex) {
      lines.push(!w ? '⚠ Esta venta no tiene garantía.' : w.active ? 'Garantía vigente hasta el ' + dd(w.until) + '. No se renueva con el cambio.' : '⚠ La garantía venció el ' + dd(w.until) + '.');
      lines.push('Sale otra unidad del stock (quedan ' + Math.max(0, Number(p && p.stock) || 0) + ') y la fallada pasa a «Fallados».');
    } else {
      var sp = returnSplit();
      if (sp.credit) lines.push('Baja la deuda en ' + fmtG(sp.credit) + '.');
      if (sp.refund) lines.push('Le devolvés ' + fmtG(sp.refund) + ': sale de la caja.');
      lines.push(rtForm.to === 'stock' ? 'La unidad vuelve al stock.' : 'La unidad pasa a «Fallados».');
    }
    el('rtf-info').innerHTML = lines.map(function (l) { return '<div>' + esc(l) + '</div>'; }).join('');
    el('rtf-err').hidden = true;
  }
  function closeReturnModal() { if (!retModalEl.hidden) { retModalEl.hidden = true; histConsume(); } }
  function submitReturn() {
    var fail = function (t) { var e = document.getElementById('rtf-err'); e.textContent = t; e.hidden = false; };
    var x = payDebtor(rtForm.kind, rtForm.id), it = x.items[rtForm.item], p = productById(it.productId);
    var ex = rtForm.mode === 'exchange';
    if (!p) { fail('Este producto ya no está en el catálogo.'); return; }
    if (ex && (Number(p.stock) || 0) < 1) { fail('No hay otra unidad en stock para cambiar.'); return; }
    var date = document.getElementById('rtf-date').value || todayIso();
    if (date < x.date) { fail('La fecha no puede ser anterior a la venta.'); return; }
    var rec = { id: uid(), type: rtForm.mode, date: date, item: rtForm.item, productId: it.productId, reason: document.getElementById('rtf-reason').value.trim() };
    var ser = document.getElementById('rtf-serial').value;
    if (ser) rec.serial = ser;
    if (ex) {
      var sn = document.getElementById('rtf-new').value.trim();
      if (sn) rec.serialNew = sn;
      rec.cost = Number(p.cost) || 0;
      if (p.costEst) rec.est = true;
    } else {
      var sp = returnSplit();
      if (sp.amount > Number(it.unitPrice)) { fail('No podés devolver más de lo que pagó por la unidad (' + fmtG(it.unitPrice) + ').'); return; }
      rec.amount = sp.amount; rec.credit = sp.credit; rec.refund = sp.refund;
      rec.unitCost = rec.cost = Number(it.unitCost) || 0;
      if (it.costEst) rec.est = true;
      rec.to = rtForm.to;
    }
    mutate(function (d) {
      var y = payDebtor(rtForm.kind, rtForm.id, d);
      y.returns = (y.returns || []).concat(rec);
      applyReturn(d, rec, 1);
      if (rtForm.kind === 'sale') recomputeSaleDone(y); else recomputeDone(y);
    });
    closeReturnModal();
    vib(30);
    toast(ex ? 'Cambio guardado. La unidad fallada está en «Fallados».' : 'Devolución guardada.');
  }
  function delReturn(kind, id, rid) {
    mutate(function (d) {
      var y = payDebtor(kind, id, d);
      var r = y && (y.returns || []).find(function (x) { return x.id === rid; });
      if (!r) return;
      applyReturn(d, r, -1);
      y.returns = y.returns.filter(function (x) { return x !== r; });
      if (!y.returns.length) delete y.returns;
      if (kind === 'sale') recomputeSaleDone(y); else recomputeDone(y);
    });
    toast('Registro borrado: stock y deuda como antes.');
  }
  // status: 'repaired', 'discarded' o null para volverlo a pendiente
  function fixFailed(kind, id, rid, status) {
    mutate(function (d) {
      var y = payDebtor(kind, id, d);
      var r = y && (y.returns || []).find(function (x) { return x.id === rid; });
      if (!r) return;
      var p = (d.products || []).find(function (x) { return x.id === r.productId; });
      if (r.fix && r.fix.status === 'repaired') moveStock(p, -1, Number(r.cost) || 0);
      if (status) r.fix = { status: status, date: todayIso() }; else delete r.fix;
      if (status === 'repaired') moveStock(p, 1, Number(r.cost) || 0, r.est);
    });
    toast(status === 'repaired' ? 'Reparado: volvió al stock.' : status === 'discarded' ? 'Descartado.' : 'Volvió a pendientes.');
  }
  function returnLinesHtml(x, kind) {
    return (x.returns || []).map(function (r) {
      var p = productById(r.productId), k = kind + ':' + x.id + ':' + r.id;
      var t = (r.type === 'exchange' ? '🔁 Cambio por garantía' : '↩ Devolución de ' + fmtG(r.amount)) + ' · ' + dd(r.date);
      var sub = [p ? p.name : '', r.serial ? 'volvió ' + r.serial : '', r.serialNew ? 'se llevó ' + r.serialNew : '', r.reason].filter(Boolean).join(' · ');
      return '<div class="ret-line"><div><b>' + esc(t) + '</b><span>' + esc(sub) + '</span></div>' +
        '<button type="button" class="pay-btn pay-del" data-ret-del="' + esc(k) + '" aria-label="Borrar registro">' + (state.confirmKey === 'delret:' + k ? '¿?' : '✕') + '</button></div>';
    }).join('');
  }
  function renderFallados() {
    var box = document.getElementById('fallados-content');
    var all = failedUnits(), pend = all.filter(function (f) { return !f.r.fix; }), done = all.filter(function (f) { return f.r.fix; });
    var card = function (f) {
      var r = f.r, p = productById(r.productId), k = f.kind + ':' + f.x.id + ':' + r.id;
      return '<div class="pur-card"><div class="alert-top"><span class="regd-chip ' + (!r.fix ? 'debe">Pendiente' : r.fix.status === 'repaired' ? 'cont">Reparado' : 'inst">Descartado') + '</span>' +
        '<span class="alert-date">' + esc(dd(r.fix ? r.fix.date : r.date)) + '</span></div>' +
        '<div class="pur-note">' + esc((p ? p.name : '(producto eliminado)') + (r.serial ? ' · ' + r.serial : '')) + '</div>' +
        '<div class="pur-items">' + esc((r.type === 'exchange' ? 'Cambio por garantía' : 'Devolución') + ' del ' + dd(r.date) + (r.reason ? ' · ' + r.reason : '')) + '</div>' +
        '<div class="pur-paid">' + esc(r.fix && r.fix.status === 'repaired' ? 'Volvió al stock con costo ' : 'Pérdida: ') + '<span class="mono">' + esc(fmtG(r.cost)) + '</span></div>' +
        '<div class="alert-actions">' + (r.fix ? '<button type="button" class="btn-ghost" data-fix="' + esc(k) + ':">Volver a pendiente</button>'
          : '<button type="button" class="btn-pay" data-fix="' + esc(k) + ':repaired">Reparado</button><button type="button" class="btn-ghost" data-fix="' + esc(k) + ':discarded">Descartar</button>') +
        '<button type="button" class="btn-ghost" data-fcli="' + esc(f.x.clientId) + '">Ver cliente</button></div></div>';
    };
    box.innerHTML = '<div class="detail-header"><button type="button" class="btn-white js-back">‹ Volver</button><div class="spacer"></div></div>' +
      '<div class="section-label gray">Pendientes · ' + pend.length + '</div>' +
      (pend.length ? pend.map(card).join('') : '<div class="dashed-card">No hay unidades falladas pendientes. Se cargan solas con un cambio por garantía o una devolución.</div>') +
      (done.length ? '<div class="section-label gray">Resueltas · ' + done.length + '</div>' + done.map(card).join('') : '');
    box.querySelector('.js-back').addEventListener('click', function () { go('stock'); });
    box.querySelectorAll('[data-fix]').forEach(function (el) {
      el.addEventListener('click', function () { var a = el.getAttribute('data-fix').split(':'); fixFailed(a[0], a[1], a[2], a[3] || null); });
    });
    box.querySelectorAll('[data-fcli]').forEach(function (el) {
      el.addEventListener('click', function () { goClient(el.getAttribute('data-fcli'), { view: 'fallados' }); });
    });
  }
  // Lista «Productos comprados» de la ficha del cliente (sin costos)
  function boughtHtml(cid) {
    var rows = [];
    [['sale', salesOf(cid)], ['job', jobsOf(cid)]].forEach(function (k) {
      k[1].forEach(function (x) { (x.items || []).forEach(function (it, i) { rows.push({ x: x, it: it, i: i, inst: k[0] === 'job' || x.installed }); }); });
    });
    if (!rows.length) return '';
    rows.sort(function (a, b) { return a.x.date < b.x.date ? 1 : -1; });
    var n = rows.reduce(function (a, y) { return a + (Number(y.it.qty) || 0) - returnedQty(y.x, y.i); }, 0);
    return '<details class="panel bought"' + (state.openBought === cid ? ' open' : '') + '><summary class="panel-label">Productos comprados · ' + n + '</summary><div class="regd-list">' +
      rows.map(function (y) {
        var p = productById(y.it.productId), w = warrantyInfo(y.x.date, y.it.warrantyMonths), back = returnedQty(y.x, y.i), qty = Number(y.it.qty) || 0;
        var ser = serialsNow(y.x, y.i), all = back >= qty;
        return '<div class="regd-row"><div class="regd-main"><div class="regd-name">' + esc((p ? p.name : '(producto eliminado)') + (qty > 1 ? ' × ' + qty : '')) + '</div>' +
          '<div class="regd-sub wrap">' + esc([dd(y.x.date), y.inst ? 'instalado' : 'sin instalación', ser.length ? 'serie ' + ser.join(', ') : ''].filter(Boolean).join(' · ')) + '</div>' +
          (back ? '<span class="regd-chip debe">' + (all ? 'Devuelto' : 'Devolvió ' + back) + '</span> ' : '') +
          (w && !all ? '<span class="warranty-chip ' + (w.active ? 'ok">Garantía hasta ' : 'off">Garantía vencida el ') + esc(dd(w.until)) + '</span>' : '') + '</div>' +
          '<span class="regd-amt mono blue">' + esc(fmtG(y.it.unitPrice)) + (qty > 1 ? ' c/u' : '') + '</span></div>';
      }).join('') + '</div></details>';
  }

  // ===== Notificaciones (máx. 1/día) =====
  function notifPerm() { return (typeof Notification !== 'undefined') ? Notification.permission : 'unsupported'; }
  function isNotifOn() { return !!state.data.settings.notifEnabled && notifPerm() === 'granted'; }
  // En Android/Chrome `new Notification()` lanza excepción: hay que usar el
  // service worker. Probamos primero el SW y caemos al constructor (escritorio).
  function showNotif(title, opts) {
    if ('serviceWorker' in navigator && navigator.serviceWorker.ready) {
      return navigator.serviceWorker.ready
        .then(function (reg) { return reg.showNotification(title, opts); })
        .catch(function () { try { new Notification(title, opts); } catch (e) {} });
    }
    return Promise.resolve().then(function () { try { new Notification(title, opts); } catch (e) {} });
  }
  function toggleNotif() {
    if (isNotifOn()) {
      mutate(function (d) { d.settings.notifEnabled = false; });
      toast('Avisos desactivados.');
      return;
    }
    if (typeof Notification === 'undefined') { toast('Este navegador no soporta notificaciones.'); return; }
    Notification.requestPermission().then(function (p) {
      mutate(function (d) { d.settings.notifEnabled = (p === 'granted'); });
      toast(p === 'granted' ? 'Notificaciones activadas.' : 'El navegador no dio permiso para avisarte.');
    });
  }
  function maybeNotify() {
    try {
      if (!isNotifOn()) return;
      var key = 'jgm_lastNotif', t = todayIso();
      if (localStorage.getItem(key) === t) return;
      var u = urgentCounts();
      var mDue = maintAlerts().filter(function (m) { return m.diff <= 0; }).length;
      if (u.venc + u.hoy + mDue === 0) return;
      var parts = [];
      if (u.venc) parts.push(u.venc + (u.venc === 1 ? ' cobro vencido' : ' cobros vencidos'));
      if (u.hoy) parts.push(u.hoy + ' para hoy');
      if (mDue) parts.push(mDue + (mDue === 1 ? ' mantenimiento pendiente' : ' mantenimientos pendientes'));
      var partsTxt = parts.length > 1 ? parts.slice(0, -1).join(', ') + ' y ' + parts[parts.length - 1] : parts[0];
      showNotif('JGM SERVICIOS — Cobros', {
        body: 'Tenés ' + partsTxt + '. Abrí la app para ver los detalles.',
        icon: 'assets/icon-192.png', badge: 'assets/icon-192.png', tag: 'jgm-cobros'
      });
      localStorage.setItem(key, t);
    } catch (e) {}
  }

  // ===== Alertas de cobro (trabajos + ventas) =====
  function buildAlerts() {
    var S = state.data.settings;
    var today = todayIso();
    var alerts = [];
    (state.data.jobs || []).forEach(function (j) {
      if (!j.credit) return;
      var bal = jobBalance(j);
      if (bal <= 0) return;
      var remind = Number(j.remind != null ? j.remind : S.remindDays) || 0;
      (j.dueDates || []).forEach(function (x) {
        if (x.done) return;
        var diff = daysBetween(today, x.date);
        var group = diff < 0 ? 'venc' : diff === 0 ? 'hoy' : diff <= remind ? 'prox' : 'fut';
        alerts.push({ kind: 'job', j: j, x: x, diff: diff, group: group, bal: bal });
      });
    });
    (state.data.sales || []).forEach(function (s) {
      if (!s.credit) return;
      var bal = saleBalance(s);
      if (bal <= 0) return;
      var remind = Number(S.remindDays) || 0;
      (s.dueDates || []).forEach(function (x) {
        if (x.done) return;
        var diff = daysBetween(today, x.date);
        var group = diff < 0 ? 'venc' : diff === 0 ? 'hoy' : diff <= remind ? 'prox' : 'fut';
        alerts.push({ kind: 'sale', j: s, x: x, diff: diff, group: group, bal: bal });
      });
    });
    alerts.sort(function (a, b) { return a.x.date < b.x.date ? -1 : 1; });
    return alerts;
  }
  function jobsSinFecha() {
    var out = [];
    (state.data.jobs || []).forEach(function (j) {
      if (j.credit && jobBalance(j) > 0 && !(j.dueDates || []).some(function (x) { return !x.done; })) {
        out.push({ kind: 'job', x: j });
      }
    });
    (state.data.sales || []).forEach(function (s) {
      if (s.credit && saleBalance(s) > 0 && !(s.dueDates || []).some(function (x) { return !x.done; })) {
        out.push({ kind: 'sale', x: s });
      }
    });
    return out;
  }

  // ===== Mantenimiento periódico por cliente =====
  // client.maint = { months, next } — sin el campo, el cliente no tiene recordatorio.
  function addMonthsIso(iso, months) {
    var p = iso.split('-').map(Number);
    return localIso(new Date(p[0], p[1] - 1 + months, p[2]));
  }
  // Mantenimientos vencidos, de hoy o dentro del aviso anticipado global
  function maintAlerts() {
    var today = todayIso();
    var remind = Number(state.data.settings.remindDays) || 0;
    return (state.data.clients || [])
      .filter(function (c) { return !c.archived && c.maint && c.maint.next; })
      .map(function (c) { return { c: c, diff: daysBetween(today, c.maint.next) }; })
      .filter(function (m) { return m.diff <= remind; })
      .sort(function (a, b) { return a.diff - b.diff; });
  }
  function maintDiffLabel(diff) {
    if (diff < 0) { var n = Math.abs(diff); return 'venció hace ' + n + (n === 1 ? ' día' : ' días'); }
    if (diff === 0) return 'es para hoy';
    return 'en ' + diff + (diff === 1 ? ' día' : ' días');
  }
  function setMaint(cid, months) {
    var next = addMonthsIso(todayIso(), months);
    mutate(function (d) {
      var c = d.clients.find(function (x) { return x.id === cid; });
      if (c) c.maint = { months: months, next: next };
    });
    toast('Recordatorio activado: cada ' + months + (months === 1 ? ' mes' : ' meses') + ' · próximo ' + dd(next) + '.');
  }
  function askMaintMonths(cid) {
    var v = window.prompt('¿Cada cuántos meses hay que hacer el mantenimiento?', '6');
    if (v == null) return;
    var n = parseInt(String(v).replace(/\D/g, ''), 10);
    if (!n || n < 1 || n > 60) { toast('Cargá un número de meses válido (de 1 a 60).'); return; }
    setMaint(cid, n);
  }
  function maintDone(cid) {
    var nextTxt = '';
    mutate(function (d) {
      var c = d.clients.find(function (x) { return x.id === cid; });
      if (c && c.maint) {
        c.maint.next = addMonthsIso(todayIso(), Number(c.maint.months) || 6);
        nextTxt = c.maint.next;
      }
    });
    if (nextTxt) { vib(30); toast('Mantenimiento registrado. Próximo: ' + dd(nextTxt) + '.'); }
  }
  function clearMaint(cid) {
    mutate(function (d) {
      var c = d.clients.find(function (x) { return x.id === cid; });
      if (c) delete c.maint;
    });
    toast('Recordatorio de mantenimiento quitado.');
  }

  // ===== WhatsApp =====
  function waLink(phone, text) {
    var digits = (phone || '').replace(/\D/g, '');
    if (!digits) return '';
    var url = 'https://wa.me/' + (digits.indexOf('595') === 0 ? digits : '595' + digits.replace(/^0/, ''));
    return text ? url + '?text=' + encodeURIComponent(text) : url;
  }
  // Mensaje de cobro pre-escrito
  function waRemindMsg(name, bal, concept) {
    return 'Hola ' + name + ', te recuerdo el saldo pendiente de ' + fmtG(bal) +
      ' por ' + concept + '. ¡Gracias! — JGM SERVICIOS';
  }
  // Abre WhatsApp con el recordatorio de todo lo que debe un cliente
  function openWaRemind(cid) {
    var c = state.data.clients.find(function (x) { return x.id === cid; });
    if (!c || !c.phone) return;
    var jobDebts = jobsOf(cid).filter(function (j) { return j.credit && jobBalance(j) > 0; });
    var saleDebts = salesOf(cid).filter(function (s) { return s.credit && saleBalance(s) > 0; });
    if (!jobDebts.length && !saleDebts.length) { toast('Este cliente está al día.'); return; }
    var bal = jobDebts.reduce(function (a, j) { return a + jobBalance(j); }, 0) +
      saleDebts.reduce(function (a, s) { return a + saleBalance(s); }, 0);
    var concept;
    if (jobDebts.length === 1 && !saleDebts.length) concept = jobDebts[0].desc || jobDebts[0].category;
    else if (!jobDebts.length && saleDebts.length === 1) concept = 'la ' + payDebtorLabel('sale', saleDebts[0]).toLowerCase();
    else if (!jobDebts.length) concept = 'las ventas de productos';
    else if (!saleDebts.length) concept = 'los trabajos realizados';
    else concept = 'los trabajos y ventas';
    window.open(waLink(c.phone, waRemindMsg(c.name, bal, concept)), '_blank', 'noopener');
  }

  // ===== Estado de cuenta compartible =====
  function accountStatement(cid) {
    var c = state.data.clients.find(function (x) { return x.id === cid; });
    if (!c) return '';
    var debts = jobsOf(cid).filter(function (j) { return j.credit && jobBalance(j) > 0; })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var saleDebts = salesOf(cid).filter(function (s) { return s.credit && saleBalance(s) > 0; })
      .sort(function (a, b) { return (a.date || '') < (b.date || '') ? -1 : 1; });
    var total = 0;
    var lines = [];
    lines.push('JGM SERVICIOS — Estado de cuenta');
    lines.push('Cliente: ' + c.name);
    lines.push('Fecha: ' + dd(todayIso()));
    lines.push('');
    if (debts.length || saleDebts.length) {
      if (debts.length) {
        lines.push('Trabajos con saldo pendiente:');
        debts.forEach(function (j) {
          var paid = jobPaid(j), balj = jobBalance(j);
          total += balj;
          lines.push('• ' + (j.desc || j.category) + ' — ' + dd(j.date));
          lines.push('  Precio: ' + fmtG(j.price) + ' · Pagado: ' + fmtG(paid) + (docCredits(j) ? ' · Devuelto: ' + fmtG(docCredits(j)) : '') + ' · Saldo: ' + fmtG(balj));
        });
      }
      if (saleDebts.length) {
        if (debts.length) lines.push('');
        lines.push('Ventas con saldo pendiente:');
        saleDebts.forEach(function (s) {
          var paid = salePaid(s), bals = saleBalance(s);
          total += bals;
          lines.push('• ' + payDebtorLabel('sale', s) + ' — ' + dd(s.date));
          lines.push('  Precio: ' + fmtG(saleTotal(s)) + ' · Pagado: ' + fmtG(paid) + (docCredits(s) ? ' · Devuelto: ' + fmtG(docCredits(s)) : '') + ' · Saldo: ' + fmtG(bals));
        });
      }
      lines.push('');
      lines.push('TOTAL ADEUDADO: ' + fmtG(total));
    } else {
      lines.push('Sin saldos pendientes — cliente al día. ✓');
    }
    return lines.join('\n');
  }
  function copyText(what, text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text)
        .then(function () { toast(what + ' copiado — pegalo donde quieras.'); })
        .catch(function () { window.prompt('Copiá el texto:', text); });
    } else {
      window.prompt('Copiá el texto:', text);
    }
  }
  function shareText(what, text) {
    if (!text) return;
    if (navigator.share) {
      navigator.share({ title: what + ' — JGM SERVICIOS', text: text })
        .catch(function (err) {
          if (err && err.name === 'AbortError') return; // el usuario canceló
          copyText(what, text);
        });
    } else {
      copyText(what, text);
    }
  }
  function shareStatement(cid) { shareText('Estado de cuenta', accountStatement(cid)); }
  // Comparte un archivo por el menú del celular; si no se puede, lo descarga.
  // Devuelve una promesa: true si salió, false si el usuario canceló.
  function shareFile(blob, name, title) {
    var file;
    try { file = new File([blob], name, { type: blob.type }); } catch (e) { file = null; }
    if (file && navigator.canShare && navigator.canShare({ files: [file] }) && navigator.share) {
      return navigator.share({ files: [file], title: title }).then(function () { return true; }).catch(function (err) {
        if (err && err.name === 'AbortError') return false;
        downloadBlob(blob, name);
        return true;
      });
    }
    downloadBlob(blob, name);
    return Promise.resolve(true);
  }

  // ===== PDF (generador propio, sin librerías) =====
  // A4 en puntos, con Helvetica (viene en todo lector de PDF). Esas fuentes no
  // tienen el signo ₲: en los PDF los montos van con «Gs.».
  var PDF_W = 595, PDF_H = 842, PDF_M = 40;
  var HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
  var HELV_B = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
  var PDF_MAP = { '—': 151, '–': 150, '•': 149, '…': 133, '“': 147, '”': 148, '‘': 145, '’': 146, '€': 128 };
  function pdfClean(t) {
    return String(t == null ? '' : t).replace(/₲\s*/g, 'Gs. ').replace(/−/g, '-').replace(/[\r\n\t]+/g, ' ')
      .split('').filter(function (c) { return PDF_MAP[c] || (c >= ' ' && c <= '~') || (c >= '\u00a1' && c <= 'ÿ'); }).join('');
  }
  function pdfWidth(t, size, bold) {
    var tab = bold ? HELV_B : HELV, w = 0;
    pdfClean(t).split('').forEach(function (c) {
      var k = c.normalize ? c.normalize('NFD').charCodeAt(0) : c.charCodeAt(0);
      w += k >= 32 && k <= 126 ? tab[k - 32] : c === '—' ? 1000 : c === '·' ? 278 : 556;
    });
    return w * size / 1000;
  }
  function pdfWrap(t, width, size, bold) {
    var out = [];
    String(t == null ? '' : t).split(/\n/).forEach(function (par) {
      var line = '';
      pdfClean(par).split(/\s+/).forEach(function (word) {
        while (pdfWidth(word, size, bold) > width) { // palabra más larga que el renglón
          var n = word.length;
          while (n > 1 && pdfWidth(word.slice(0, n), size, bold) > width) n--;
          if (line) { out.push(line); line = ''; }
          out.push(word.slice(0, n));
          word = word.slice(n);
        }
        var next = line ? line + ' ' + word : word;
        if (pdfWidth(next, size, bold) > width) { out.push(line); line = word; } else line = next;
      });
      out.push(line);
    });
    return out;
  }
  function newPdf(logo) {
    var pages = [], cur;
    var n2 = function (n) { return (Math.round(n * 100) / 100).toString(); };
    var rgb = function (hex) { return [1, 3, 5].map(function (i) { return n2(parseInt(hex.substr(i, 2), 16) / 255); }).join(' '); };
    var api = {
      y: 0,
      page: function () { cur = []; pages.push(cur); api.y = PDF_M; return api; },
      // pide lugar para h puntos; si no entra, pasa a otra hoja
      need: function (h) { if (api.y + h > PDF_H - 56) { api.page(); return true; } return false; },
      text: function (x, y, t, o) {
        o = o || {};
        var size = o.size || 10, str = pdfClean(t);
        if (o.align === 'right') x -= pdfWidth(str, size, o.bold);
        if (o.align === 'center') x -= pdfWidth(str, size, o.bold) / 2;
        var esc2 = str.split('').map(function (c) {
          var k = PDF_MAP[c] || c.charCodeAt(0);
          return c === '(' || c === ')' || c === '\\' ? '\\' + c : k < 127 ? c : '\\' + ('000' + k.toString(8)).slice(-3);
        }).join('');
        cur.push('BT /' + (o.bold ? 'F2' : 'F1') + ' ' + size + ' Tf ' + rgb(o.color || '#232A56') + ' rg ' + n2(x) + ' ' + n2(PDF_H - y) + ' Td (' + esc2 + ') Tj ET');
        return api;
      },
      line: function (x1, y1, x2, y2, color) {
        cur.push('0.7 w ' + rgb(color || '#DCE3F0') + ' RG ' + n2(x1) + ' ' + n2(PDF_H - y1) + ' m ' + n2(x2) + ' ' + n2(PDF_H - y2) + ' l S');
        return api;
      },
      rect: function (x, y, w, h, color) {
        cur.push(rgb(color) + ' rg ' + n2(x) + ' ' + n2(PDF_H - y - h) + ' ' + n2(w) + ' ' + n2(h) + ' re f');
        return api;
      },
      logo: function (x, y, h) {
        if (logo) cur.push('q ' + n2(h * logo.w / logo.h) + ' 0 0 ' + n2(h) + ' ' + n2(x) + ' ' + n2(PDF_H - y - h) + ' cm /Im1 Do Q');
        return api;
      },
      // foot(api, n, total): pie de cada hoja
      blob: function (foot) {
        pages.forEach(function (pg, i) { cur = pg; if (foot) foot(api, i + 1, pages.length); });
        var objs = [], parts = [], off = [], len = 0;
        var add = function (o) { objs.push(o); return objs.length; };
        add('<< /Type /Catalog /Pages 2 0 R >>');
        add('');
        add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
        add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
        var im = logo ? add(['<< /Type /XObject /Subtype /Image /Width ' + logo.w + ' /Height ' + logo.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + logo.bytes.length + ' >>\nstream\n', logo.bytes, '\nendstream']) : 0;
        var kids = pages.map(function (pg) {
          var body = pg.join('\n');
          var c = add('<< /Length ' + body.length + ' >>\nstream\n' + body + '\nendstream');
          return add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PDF_W + ' ' + PDF_H + '] /Contents ' + c + ' 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >>' + (im ? ' /XObject << /Im1 ' + im + ' 0 R >>' : '') + ' >> >>');
        });
        objs[1] = '<< /Type /Pages /Count ' + kids.length + ' /Kids [' + kids.map(function (k) { return k + ' 0 R'; }).join(' ') + '] >>';
        var push = function (x) { parts.push(x); len += x.length; }; // todo el texto es ASCII
        push('%PDF-1.4\n');
        objs.forEach(function (o, i) {
          off.push(len);
          push((i + 1) + ' 0 obj\n');
          (Array.isArray(o) ? o : [o]).forEach(push);
          push('\nendobj\n');
        });
        var xref = len;
        push('xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + off.map(function (n) { return ('0000000000' + n).slice(-10) + ' 00000 n \n'; }).join(''));
        push('trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF');
        return new Blob(parts, { type: 'application/pdf' });
      }
    };
    return api.page();
  }
  // Logo en JPEG para los PDF (se prepara una sola vez). Sin logo, sigue igual.
  var _pdfLogo = null;
  function pdfLogo() {
    if (_pdfLogo) return _pdfLogo;
    _pdfLogo = new Promise(function (ok) {
      var img = new Image();
      img.onload = function () {
        try {
          var c = document.createElement('canvas');
          c.width = c.height = 320;
          var g = c.getContext('2d');
          g.fillStyle = '#FFFFFF';
          g.fillRect(0, 0, 320, 320);
          g.drawImage(img, 0, 0, 320, 320);
          var bin = atob(c.toDataURL('image/jpeg', 0.9).split(',')[1]), bytes = new Uint8Array(bin.length);
          for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          ok({ w: 320, h: 320, bytes: bytes });
        } catch (e) { ok(null); }
      };
      img.onerror = function () { _pdfLogo = null; ok(null); };
      img.src = 'assets/jgm-logo.png';
    });
    return _pdfLogo;
  }
  // [clave en settings.business, etiqueta, ejemplo]
  var BIZ_FIELDS = [
    ['phone', 'Teléfono / WhatsApp', 'Ej.: 09XX XXX XXX'], ['owner', 'Razón social', 'Como figura en el RUC'], ['ruc', 'RUC', 'Ej.: 1234567-8'],
    ['terms', 'Condiciones de garantía', 'Ej.: cubre defectos de fábrica; no cubre golpes, rayos ni instalación hecha por terceros.']
  ];
  // Encabezado común: logo, datos del negocio y título
  function pdfHead(doc, title, right) {
    var b = state.data.settings.business || {}, y = PDF_M + 14;
    doc.logo(PDF_M, PDF_M - 8, 74);
    doc.text(PDF_M + 88, y, 'JGM SERVICIOS', { size: 15, bold: true });
    [b.owner, b.ruc ? 'RUC: ' + b.ruc : '', b.phone ? 'Tel. / WhatsApp: ' + b.phone : ''].filter(Boolean).forEach(function (t) {
      y += 14;
      doc.text(PDF_M + 88, y, t, { size: 9.5, color: '#55607C' });
    });
    doc.text(PDF_W - PDF_M, PDF_M + 14, title, { size: 14, bold: true, align: 'right' });
    (right || []).forEach(function (t, i) { doc.text(PDF_W - PDF_M, PDF_M + 30 + i * 13, t, { size: 9.5, align: 'right', color: '#55607C' }); });
    doc.y = PDF_M + 84;
    doc.line(PDF_M, doc.y, PDF_W - PDF_M, doc.y);
    doc.y += 20;
  }
  function pdfFoot(left) {
    return function (d, n, total) {
      d.line(PDF_M, PDF_H - 44, PDF_W - PDF_M, PDF_H - 44);
      d.text(PDF_M, PDF_H - 30, left, { size: 8.5, color: '#55607C' });
      d.text(PDF_W - PDF_M, PDF_H - 30, 'Hoja ' + n + ' de ' + total, { size: 8.5, align: 'right', color: '#55607C' });
    };
  }
  // Tabla: cols = [{ t, x, w, right }], filas = [[celda, …]]; una celda puede ser
  // { t, sub: [líneas chicas], bold, color }
  function pdfTable(doc, cols, rows) {
    var head = function () {
      doc.rect(PDF_M, doc.y - 11, PDF_W - 2 * PDF_M, 18, '#EEF1F7');
      cols.forEach(function (c) { doc.text(c.right ? c.x + c.w - 4 : c.x + 4, doc.y + 1.5, c.t, { size: 8.5, bold: true, align: c.right ? 'right' : '' }); });
      doc.y += 21;
    };
    doc.need(60);
    head();
    rows.forEach(function (row) {
      var cells = row.map(function (v, i) {
        v = v && typeof v === 'object' ? v : { t: v };
        var lines = pdfWrap(v.t, cols[i].w - 8, 9.5, v.bold).map(function (t) { return { t: t, bold: v.bold, color: v.color }; });
        (v.sub || []).forEach(function (x) { pdfWrap(x, cols[i].w - 8, 8.5).forEach(function (t) { lines.push({ t: t, size: 8.5, color: '#55607C' }); }); });
        return lines;
      });
      var h = Math.max.apply(null, cells.map(function (c) { return c.length; })) * 12.5 + 7;
      if (doc.need(h)) { doc.y += 12; head(); }
      cells.forEach(function (lines, i) {
        lines.forEach(function (l, k) {
          doc.text(cols[i].right ? cols[i].x + cols[i].w - 4 : cols[i].x + 4, doc.y + k * 12.5, l.t, { size: l.size || 9.5, bold: l.bold, color: l.color, align: cols[i].right ? 'right' : '' });
        });
      });
      doc.y += h;
      doc.line(PDF_M, doc.y - 12, PDF_W - PDF_M, doc.y - 12);
      doc.y += 3;
    });
  }
  function fileSlug(t) { return norm(t || '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'cliente'; }

  // ===== Comprobante de venta (PDF, sin costos ni ganancia) =====
  function receiptPdf(kind, x, logo) {
    var c = state.data.clients.find(function (y) { return y.id === x.clientId; }) || { name: '(cliente eliminado)' };
    var biz = state.data.settings.business || {};
    var doc = newPdf(logo), R = PDF_W - PDF_M;
    pdfHead(doc, 'Comprobante de venta', ['Fecha: ' + dd(x.date), x.credit ? 'Venta a crédito' : 'Venta al contado']);
    doc.text(PDF_M, doc.y, 'Cliente', { size: 8.5, color: '#55607C' });
    pdfWrap(c.name, 330, 12, true).forEach(function (t) { doc.y += 15; doc.text(PDF_M, doc.y, t, { size: 12, bold: true }); });
    [c.ci ? 'CI/RUC: ' + c.ci : '', c.phone ? 'Tel.: ' + c.phone : '', c.address || ''].filter(Boolean).forEach(function (t) {
      pdfWrap(t, R - PDF_M, 9.5).forEach(function (l) { doc.y += 13; doc.text(PDF_M, doc.y, l, { size: 9.5, color: '#55607C' }); });
    });
    doc.y += 28;
    var rows = (x.items || []).map(function (it, i) {
      var p = productById(it.productId), qty = Number(it.qty) || 0, sub = [], sp = (p && p.spec) || {};
      var mk = [sp.brand, sp.model].filter(Boolean).join(' ');
      var ser = serialsNow(x, i), w = warrantyInfo(x.date, it.warrantyMonths);
      if (mk) sub.push(mk);
      if (ser.length) sub.push((ser.length > 1 ? 'Series: ' : 'Serie: ') + ser.join(', '));
      if (returnedQty(x, i) < qty) sub.push(w ? 'Garantía: ' + it.warrantyMonths + (Number(it.warrantyMonths) === 1 ? ' mes' : ' meses') + ', hasta el ' + dd(w.until) : 'Sin garantía');
      return [{ t: p ? p.name : '(producto eliminado)', sub: sub, bold: true }, String(qty), fmtG(it.unitPrice), fmtG(qty * it.unitPrice)];
    });
    var total = kind === 'sale' ? saleTotal(x) : Number(x.price) || 0;
    if (kind === 'job') {
      var labor = total - soldItemsTotal(x.items);
      if (labor > 0) rows.push([{ t: 'Trabajo / mano de obra', sub: [x.desc || x.category || ''].filter(Boolean), bold: true }, '1', fmtG(labor), fmtG(labor)]);
    } else if (x.installed) {
      rows[0][0].sub.push('Con instalación');
    }
    pdfTable(doc, [{ t: 'Producto', x: PDF_M, w: 265 }, { t: 'Cant.', x: 305, w: 45, right: true }, { t: 'Precio', x: 350, w: 100, right: true }, { t: 'Total', x: 450, w: 105, right: true }], rows);
    var back = (x.returns || []).filter(function (r) { return r.type === 'return'; }).reduce(function (a, r) { return a + (Number(r.amount) || 0); }, 0);
    var bal = kind === 'sale' ? saleBalance(x) : jobBalance(x), paid = kind === 'sale' ? salePaid(x) : jobPaid(x);
    var sum = [['Total', fmtG(total), true]];
    if (back) sum.push(['Devoluciones', '- ' + fmtG(back)]);
    sum.push(['Pagado', fmtG(paid)]);
    sum.push(['Saldo', fmtG(bal), true]);
    var due = (x.dueDates || []).filter(function (y) { return !y.done; }).map(function (y) { return y.date; }).sort();
    if (bal > 0 && due.length) sum.push([due.length > 1 ? 'Próximos pagos' : 'Fecha de pago', due.map(dd).join(', ')]);
    doc.y += 8;
    sum.forEach(function (l) {
      doc.need(18);
      doc.text(350, doc.y, l[0], { size: l[2] ? 11 : 10, bold: l[2] });
      doc.text(R - 4, doc.y, l[1], { size: l[2] ? 11 : 10, bold: l[2], align: 'right', color: l[0] === 'Saldo' && bal > 0 ? '#C2452D' : '#232A56' });
      doc.y += 17;
    });
    if ((biz.terms || '').trim()) {
      doc.need(50);
      doc.y += 14;
      doc.text(PDF_M, doc.y, 'Condiciones de garantía', { size: 10, bold: true });
      pdfWrap(biz.terms, R - PDF_M, 9).forEach(function (l) { doc.need(12); doc.y += 12.5; doc.text(PDF_M, doc.y, l, { size: 9, color: '#55607C' }); });
    }
    return doc.blob(pdfFoot('No es factura. Comprobante interno de JGM SERVICIOS.'));
  }
  function shareReceipt(kind, id) {
    var x = payDebtor(kind, id);
    if (!x) return;
    pdfLogo().then(function (logo) {
      return shareFile(receiptPdf(kind, x, logo), 'comprobante-' + fileSlug(clientName(x.clientId)) + '-' + x.date + '.pdf', 'Comprobante de venta — JGM SERVICIOS');
    }).then(function (ok) { if (ok) toast('Comprobante listo.'); }).catch(function () { toast('No se pudo armar el PDF.'); });
  }

  // ===== Ubicación (GPS / link de mapa) =====
  function captureLocation(cid) {
    if (!navigator.geolocation) { toast('Este dispositivo no permite tomar la ubicación.'); return; }
    toast('Obteniendo ubicación…');
    navigator.geolocation.getCurrentPosition(function (pos) {
      var lat = pos.coords.latitude.toFixed(6), lng = pos.coords.longitude.toFixed(6);
      var url = 'https://www.google.com/maps?q=' + lat + ',' + lng;
      mutate(function (d) { var c = d.clients.find(function (x) { return x.id === cid; }); if (c) c.mapsUrl = url; });
      toast('Ubicación guardada.');
    }, function () {
      toast('No se pudo obtener la ubicación. Revisá el permiso de ubicación del navegador.');
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 });
  }
  function pasteLocation(cid) {
    var url = (window.prompt('Pegá el link de Google Maps de este lugar:') || '').trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) { toast('El link no parece válido (tiene que empezar con http).'); return; }
    mutate(function (d) { var c = d.clients.find(function (x) { return x.id === cid; }); if (c) c.mapsUrl = url; });
    toast('Ubicación guardada.');
  }
  function clearLocation(cid) {
    mutate(function (d) { var c = d.clients.find(function (x) { return x.id === cid; }); if (c) delete c.mapsUrl; });
    toast('Ubicación quitada.');
  }

  // ===== Render: lista de clientes =====
  function clientRowHtml(c, bal) {
    var js = jobsOf(c.id);
    var city = (c.address || '').split('·')[0].trim();
    var sub = (c.archived ? 'Archivado · ' : '') + (city ? city + ' · ' : '') + js.length + (js.length === 1 ? ' trabajo' : ' trabajos');
    var right = bal > 0 ? fmtG(bal) : 'Al día';
    var rightCls = bal > 0 ? 'debt' : 'ok';
    return '<button type="button" class="client-row" data-client="' + esc(c.id) + '">' +
      '<div class="avatar">' + esc(initials(c.name)) + '</div>' +
      '<div class="client-row-main"><div class="client-row-name">' + esc(c.name) + '</div>' +
      '<div class="client-row-sub">' + esc(sub) + '</div></div>' +
      '<span class="client-row-right ' + rightCls + '">' + esc(right) + '</span></button>';
  }

  function renderClientesList() {
    var D = state.data;
    var box = document.getElementById('clientes-list');
    var bal = clientBalances();
    var q = norm((state.search || '').trim());
    var html = '';

    if (D.clients.length === 0) {
      html = '<div class="empty-card">' +
        '<div class="empty-card-title">Todavía no hay clientes</div>' +
        '<div class="empty-card-text">Agregá tu primer cliente para empezar a cargar trabajos.</div>' +
        '<button type="button" class="btn-cta js-empty-new">+ Agregar cliente</button></div>';
    } else if (q) {
      var res = D.clients.filter(function (c) {
        return norm((c.name || '') + ' ' + (c.address || '') + ' ' + (c.phone || '') + ' ' + (c.ci || '')).indexOf(q) !== -1;
      });
      html += '<div class="section-label first">Resultados · ' + res.length + '</div>';
      html += res.map(function (c) { return clientRowHtml(c, bal[c.id] || 0); }).join('');
      if (!res.length) html += '<div class="dashed-card">No encontré clientes con «' + esc(state.search.trim()) + '».</div>';
    } else {
      var jx = D.jobs;
      var act = activeClients();
      var arch = D.clients.filter(function (c) { return c.archived; });
      // ① mayor deuda
      var secDeuda = D.clients
        .map(function (c) { return { c: c, bal: bal[c.id] || 0 }; })
        .filter(function (x) { return x.bal > 0; })
        .sort(function (a, b) { return b.bal - a.bal; })
        .slice(0, 5);
      if (secDeuda.length) {
        html += '<div class="section-label red first">① Mayor deuda</div>';
        html += secDeuda.map(function (x) { return clientRowHtml(x.c, x.bal); }).join('');
      }
      // ② últimos trabajos
      var lastJobDate = {};
      jx.forEach(function (j) {
        if (!lastJobDate[j.clientId] || j.date > lastJobDate[j.clientId]) lastJobDate[j.clientId] = j.date;
      });
      var secTrab = act
        .filter(function (c) { return lastJobDate[c.id]; })
        .sort(function (a, b) { return lastJobDate[a.id] < lastJobDate[b.id] ? 1 : -1; })
        .slice(0, 4);
      if (secTrab.length) {
        html += '<div class="section-label blue">② Últimos trabajos</div>';
        html += secTrab.map(function (c) { return clientRowHtml(c, bal[c.id] || 0); }).join('');
      }
      // ③ último movimiento
      var lastMov = {};
      jx.forEach(function (j) {
        (j.payments || []).forEach(function (p) {
          if (!lastMov[j.clientId] || p.date > lastMov[j.clientId]) lastMov[j.clientId] = p.date;
        });
      });
      var secMov = act
        .filter(function (c) { return lastMov[c.id]; })
        .sort(function (a, b) { return lastMov[a.id] < lastMov[b.id] ? 1 : -1; })
        .slice(0, 4);
      if (secMov.length) {
        html += '<div class="section-label">③ Último movimiento</div>';
        html += secMov.map(function (c) { return clientRowHtml(c, bal[c.id] || 0); }).join('');
      }
      // todos A–Z
      html += '<div class="section-label">Todos (A–Z) · ' + act.length + '</div>';
      var azRows = function (list) {
        return list.slice()
          .sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); })
          .map(function (c) { return clientRowHtml(c, bal[c.id] || 0); }).join('');
      };
      html += azRows(act);
      if (arch.length) {
        html += '<button type="button" class="btn-white arch-toggle js-arch-clients">' +
          (state.showArchClients ? 'Ocultar archivados' : 'Ver archivados · ' + arch.length) + '</button>';
        if (state.showArchClients) html += azRows(arch);
      }
    }

    box.innerHTML = html;
    box.querySelectorAll('[data-client]').forEach(function (el) {
      el.addEventListener('click', function () { goClient(el.getAttribute('data-client')); });
    });
    var archBtn = box.querySelector('.js-arch-clients');
    if (archBtn) archBtn.addEventListener('click', function () { state.showArchClients = !state.showArchClients; render(); });
    var emptyNew = box.querySelector('.js-empty-new');
    if (emptyNew) emptyNew.addEventListener('click', function () { openClientModal(null); });
  }

  // ===== Render: ficha de cliente =====
  function dueChipHtml(x, j) {
    var remind = Number(j.remind != null ? j.remind : state.data.settings.remindDays) || 0;
    var diff = daysBetween(todayIso(), x.date);
    var label, bg, fg;
    if (diff < 0) { label = 'Venció ' + ddShort(x.date); bg = '#FBEEEA'; fg = '#C2452D'; }
    else if (diff === 0) { label = 'Cobro hoy'; bg = '#FBF3E4'; fg = '#B87514'; }
    else if (diff <= remind) { label = 'Cobro ' + ddShort(x.date); bg = '#E8EEFB'; fg = '#2B57C8'; }
    else { label = 'Cobro ' + ddShort(x.date); bg = '#EEF1F7'; fg = '#6B7690'; }
    return '<span class="due-chip" style="background:' + bg + ';color:' + fg + ';">' + esc(label) + '</span>';
  }

  function serialLineHtml(x, i) {
    var l = serialsNow(x, i);
    return l.length ? '<div class="serial-line">' + esc((l.length > 1 ? 'Series: ' : 'Serie: ') + l.join(', ')) + '</div>' : '';
  }
  function jobCardHtml(j) {
    var paid = jobPaid(j), bal = jobBalance(j);
    var isPaid = j.credit ? bal <= 0 : true;
    var expanded = state.expandedJobId === j.id;
    var pct = (Number(j.price) || 0) > 0 ? Math.min(100, Math.round((paid + docCredits(j)) / Number(j.price) * 100)) : 0;
    var pendDues = (j.dueDates || []).filter(function (x) { return !x.done; });
    var stText = j.credit ? (isPaid ? 'Pagado' : 'Debe ' + mill(bal)) : 'Pagado';
    var dateLabel = dd(j.date) + ((j.photos || []).length ? ' · ' + j.photos.length + (j.photos.length === 1 ? ' foto' : ' fotos') : '');

    var html = '<div class="job-card">' +
      '<div class="job-head" data-toggle-job="' + esc(j.id) + '">' +
      '<div class="job-head-top"><span class="cat-pill">' + esc(j.category || 'Otro') + '</span>' +
      '<span class="job-date">' + esc(dateLabel) + '</span></div>' +
      '<div class="job-desc-row"><div class="job-desc">' + esc(j.desc || '(sin descripción)') + '</div>' +
      '<span class="job-caret">' + (expanded ? '▲ cerrar' : '▼ detalles') + '</span></div>';
    (j.items || []).forEach(function (it, i) {
      var p = productById(it.productId);
      var w = returnedQty(j, i) < it.qty ? warrantyInfo(j.date, it.warrantyMonths) : null;
      html += '<div class="sale-line"><span class="sale-line-name">🛒 ' +
        esc((p ? p.name : '(producto eliminado)') + (it.qty > 1 ? ' × ' + it.qty : '')) + '</span>' +
        '<span class="sale-line-price mono">' + esc(fmtG((Number(it.qty) || 0) * (Number(it.unitPrice) || 0))) + '</span></div>' + serialLineHtml(j, i);
      if (w) {
        html += '<div class="warranty-chip ' + (w.active ? 'ok' : 'off') + '">' +
          (w.active ? '🛡 Garantía vigente hasta ' + esc(dd(w.until)) : 'Garantía vencida el ' + esc(dd(w.until))) + '</div>';
      }
    });
    html += returnLinesHtml(j, 'job') + '<div class="job-mode-row"><span class="job-mode">' + (j.credit ? 'Crédito' : 'Contado') +
      ' · <span class="mono">' + esc(fmtG(j.price)) + '</span></span>' +
      '<span class="st-pill ' + (isPaid ? 'st-paid' : 'st-debt') + '">' + esc(stText) + '</span></div>';

    if (j.credit) {
      html += '<div class="progress"><div style="width:' + pct + '%;"></div></div>' +
        '<div class="job-pay-row">' +
        '<span>Pagado: <span class="mono" style="color:#1F8A5B;">' + esc(fmtG(paid)) + '</span></span>' +
        '<span>Saldo: <span class="mono" style="color:' + (bal > 0 ? '#C2452D' : '#1F8A5B') + ';">' + esc(fmtG(bal)) + '</span></span></div>';
      if (pendDues.length) {
        html += '<div class="due-chips">' + pendDues.map(function (x) { return dueChipHtml(x, j); }).join('') + '</div>';
      }
    }
    html += '</div>'; // /job-head

    if (expanded) {
      html += '<div class="job-detail">';
      // fotos
      html += '<div class="job-detail-label">Fotos del trabajo</div><div class="photo-grid">';
      (j.photos || []).forEach(function (p, i) {
        var src = state.photoCache[p.id] || PIXEL;
        html += '<img class="photo-thumb" alt="Foto del trabajo" src="' + esc(src) + '" data-ph-open="job:' + esc(j.id) + ':' + i + '">';
      });
      html += '<div class="photo-add" data-ph-add="job:' + esc(j.id) + '">' +
        '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.2"/></svg>' +
        '<span>Agregar</span></div></div>';
      var pays = (j.payments || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      if (pays.length) {
        html += '<div class="job-detail-label">Historial de pagos</div><div class="pay-list">' +
          pays.map(function (p) {
            var delLbl = state.confirmKey === 'delpay:' + p.id ? '¿?' : '✕';
            return '<div class="pay-row"><span class="pay-row-label">' + esc(dd(p.date) + (p.note ? ' · ' + p.note : '')) + '</span>' +
              '<span class="pay-row-right"><span class="pay-row-amount">+ ' + esc(fmtG(p.amount)) + '</span>' +
              '<button type="button" class="pay-btn pay-edit" data-pay-edit="' + esc(j.id) + ':' + esc(p.id) + '" aria-label="Editar pago">✎</button>' +
              '<button type="button" class="pay-btn pay-del" data-pay-del="' + esc(j.id) + ':' + esc(p.id) + '" aria-label="Borrar pago">' + delLbl + '</button></span></div>';
          }).join('') + '</div>';
      } else if (j.credit) {
        html += '<div class="no-pay">Sin pagos registrados todavía.</div>';
      }
      var jDelLabel = state.confirmKey === 'delj:' + j.id ? '¿Seguro?' : 'Eliminar';
      html += '<div class="job-actions">';
      if (j.credit && bal > 0) {
        html += '<button type="button" class="btn-pay" data-job-pay="' + esc(j.id) + '">+ Registrar pago</button>' +
          '<button type="button" class="btn-ghost" data-job-post="' + esc(j.id) + '">' + (pendDues.length ? 'Posponer' : 'Fijar fecha') + '</button>';
      }
      if ((j.items || []).length) html += '<button type="button" class="btn-ghost" data-receipt="job:' + esc(j.id) + '">📄 Comprobante</button><button type="button" class="btn-ghost" data-ret="job:' + esc(j.id) + '">Cambio / devolución</button>';
      html += '<button type="button" class="btn-ghost" data-job-edit="' + esc(j.id) + '">Editar</button>' +
        '<button type="button" class="btn-ghost-danger" data-job-del="' + esc(j.id) + '">' + jDelLabel + '</button></div></div>';
    }

    html += '</div>'; // /job-card
    return html;
  }

  // Tarjeta de una venta en la ficha del cliente: precios de venta completos,
  // SIN costos ni ganancia (eso vive solo en el estado de resultados).
  function saleCardHtml(s) {
    var total = saleTotal(s), paid = salePaid(s), bal = saleBalance(s);
    var isPaid = s.credit ? bal <= 0 : true;
    var pct = total > 0 ? Math.min(100, Math.round((paid + docCredits(s)) / total * 100)) : 0;
    var pendDues = (s.dueDates || []).filter(function (x) { return !x.done; });
    var delLbl = state.confirmKey === 'delsale:' + s.id ? '¿Seguro?' : 'Eliminar';

    var html = '<div class="job-card sale-card">' +
      '<div class="job-head">' +
      '<div class="job-head-top"><span class="cat-pill sale">🛒 Venta</span>' +
      '<span class="job-date">' + esc(dd(s.date)) + '</span></div>';
    if (s.installed) html += '<div class="out-chips"><span class="regd-chip inst">🔧 Con instalación</span></div>';
    (s.items || []).forEach(function (it, i) {
      var p = productById(it.productId);
      var w = returnedQty(s, i) < it.qty ? warrantyInfo(s.date, it.warrantyMonths) : null;
      html += '<div class="sale-line"><span class="sale-line-name">' +
        esc((p ? p.name : '(producto eliminado)') + (it.qty > 1 ? ' × ' + it.qty : '')) + '</span>' +
        '<span class="sale-line-price mono">' + esc(fmtG((Number(it.qty) || 0) * (Number(it.unitPrice) || 0))) + '</span></div>' + serialLineHtml(s, i);
      if (w) {
        html += '<div class="warranty-chip ' + (w.active ? 'ok' : 'off') + '">' +
          (w.active ? '🛡 Garantía vigente hasta ' + esc(dd(w.until)) : 'Garantía vencida el ' + esc(dd(w.until))) + '</div>';
      }
    });
    html += returnLinesHtml(s, 'sale') + '<div class="job-mode-row"><span class="job-mode">' + (s.credit ? 'Crédito' : 'Contado') +
      ' · <span class="mono">' + esc(fmtG(total)) + '</span></span>' +
      '<span class="st-pill ' + (isPaid ? 'st-paid' : 'st-debt') + '">' + esc(isPaid ? 'Pagado' : 'Debe ' + mill(bal)) + '</span></div>';
    if (s.credit) {
      html += '<div class="progress"><div style="width:' + pct + '%;"></div></div>' +
        '<div class="job-pay-row">' +
        '<span>Pagado: <span class="mono" style="color:#1F8A5B;">' + esc(fmtG(paid)) + '</span></span>' +
        '<span>Saldo: <span class="mono" style="color:' + (bal > 0 ? '#C2452D' : '#1F8A5B') + ';">' + esc(fmtG(bal)) + '</span></span></div>';
      if (pendDues.length) {
        html += '<div class="due-chips">' + pendDues.map(function (x) {
          return dueChipHtml(x, { remind: null });
        }).join('') + '</div>';
      }
      var pays = (s.payments || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      if (pays.length) {
        html += '<div class="pay-list" style="margin-top:8px;">' + pays.map(function (p) {
          var delP = state.confirmKey === 'delspay:' + p.id ? '¿?' : '✕';
          return '<div class="pay-row"><span class="pay-row-label">' + esc(dd(p.date) + (p.note ? ' · ' + p.note : '')) + '</span>' +
            '<span class="pay-row-right"><span class="pay-row-amount">+ ' + esc(fmtG(p.amount)) + '</span>' +
            '<button type="button" class="pay-btn pay-edit" data-spay-edit="' + esc(s.id) + ':' + esc(p.id) + '" aria-label="Editar pago">✎</button>' +
            '<button type="button" class="pay-btn pay-del" data-spay-del="' + esc(s.id) + ':' + esc(p.id) + '" aria-label="Borrar pago">' + delP + '</button></span></div>';
        }).join('') + '</div>';
      }
    }
    html += '<div class="job-actions" style="margin-top:10px;">';
    if (s.credit && bal > 0) {
      html += '<button type="button" class="btn-pay" data-sale-pay="' + esc(s.id) + '">+ Registrar pago</button>' +
        '<button type="button" class="btn-ghost" data-sale-post="' + esc(s.id) + '">' + (pendDues.length ? 'Posponer' : 'Fijar fecha') + '</button>';
    }
    html += '<button type="button" class="btn-ghost" data-receipt="sale:' + esc(s.id) + '">📄 Comprobante</button>';
    html += '<button type="button" class="btn-ghost" data-ret="sale:' + esc(s.id) + '">Cambio / devolución</button>';
    html += '<button type="button" class="btn-ghost" data-sale-edit="' + esc(s.id) + '">Editar</button>';
    html += '<button type="button" class="btn-ghost-danger" data-sale-del="' + esc(s.id) + '">' + delLbl + '</button></div>';
    html += '</div></div>';
    return html;
  }

  function renderCliente() {
    var box = document.getElementById('cliente-detail');
    var c = state.data.clients.find(function (x) { return x.id === state.clientId; });
    if (!c) { go('clientes'); return; }
    loadPhotos(c.photos);
    var bal = clientBalances()[c.id] || 0;
    var js = jobsOf(c.id).sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    var vs = salesOf(c.id).sort(function (a, b) { return (a.date || '') < (b.date || '') ? 1 : -1; });
    var wa = waLink(c.phone);
    var docVal = (c.ci || '').trim() || '—';
    var telVal = (c.phone || '').trim() || '—';
    var delLabel = state.confirmKey === 'delc:' + c.id ? '¿Seguro? Tocá otra vez' : (clientHasHistory(c.id) ? 'Archivar' : 'Eliminar');

    var html = '<div class="detail-header">' +
      '<button type="button" class="btn-white js-back"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>Volver</button>' +
      '<div class="spacer"></div>' +
      '<button type="button" class="btn-white js-edit-client">Editar</button>' +
      (c.archived ? '<button type="button" class="btn-white js-unarch-client">Recuperar</button>'
        : '<button type="button" class="btn-danger-outline js-del-client">' + esc(delLabel) + '</button>') + '</div>';
    if (c.archived) html += '<div class="arch-note">Cliente archivado: no aparece en la lista, pero su historial y sus deudas se conservan.</div>';

    html += '<div class="info-card"><div class="info-card-top">' +
      '<div class="avatar-lg">' + esc(initials(c.name)) + '</div>' +
      '<div class="info-main"><div class="info-name">' + esc(c.name) + '</div>' +
      '<div class="info-address">' + esc(c.address || 'Sin dirección cargada') + '</div>' +
      '<div class="info-meta"><span class="info-meta-label">CI/RUC.:</span> ' + esc(docVal) + '</div>' +
      '<div class="info-meta"><span class="info-meta-label">Tel.:</span> ' + esc(telVal) + '</div></div>' +
      (wa ? '<a class="btn-wa" href="' + esc(wa) + '" target="_blank" rel="noopener">' +
        '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.5 8.5 0 0 1-12.3 7.6L4 20l1-4.5A8.5 8.5 0 1 1 21 11.5"/></svg>WhatsApp</a>' : '') +
      '</div>' +
      ((c.notes || '').trim() ? '<div class="notes-box">' + esc(c.notes) + '</div>' : '') +
      '</div>';

    // Ubicación
    var loc = c.mapsUrl || '';
    html += '<div class="info-card"><div class="job-detail-label">Ubicación</div>';
    if (loc) {
      html += '<a class="btn-map" href="' + esc(loc) + '" target="_blank" rel="noopener">' +
        '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-6-5.2-6-10a6 6 0 1 1 12 0c0 4.8-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/></svg>Ver en el mapa</a>' +
        '<div class="loc-actions">' +
        '<button type="button" class="loc-btn" data-loc-gps="' + esc(c.id) + '">Actualizar (GPS)</button>' +
        '<button type="button" class="loc-btn" data-loc-paste="' + esc(c.id) + '">Pegar link</button>' +
        '<button type="button" class="loc-btn danger" data-loc-clear="' + esc(c.id) + '">Quitar</button></div>';
    } else {
      html += '<div class="loc-empty">Sin ubicación guardada.</div>' +
        '<div class="loc-actions">' +
        '<button type="button" class="loc-btn primary" data-loc-gps="' + esc(c.id) + '">📍 Marcar mi ubicación</button>' +
        '<button type="button" class="loc-btn" data-loc-paste="' + esc(c.id) + '">Pegar link</button></div>';
    }
    html += '</div>';

    // Mantenimiento periódico
    html += '<div class="info-card"><div class="job-detail-label">Mantenimiento</div>';
    if (c.maint && c.maint.next) {
      var mDiff = daysBetween(todayIso(), c.maint.next);
      var mCls = mDiff < 0 ? 'venc' : mDiff === 0 ? 'hoy' : '';
      html += '<div class="maint-status ' + mCls + '">Cada ' + esc(c.maint.months) +
        (Number(c.maint.months) === 1 ? ' mes' : ' meses') + ' · próximo <b>' + esc(dd(c.maint.next)) + '</b> (' +
        esc(maintDiffLabel(mDiff)) + ')</div>' +
        '<div class="loc-actions">' +
        '<button type="button" class="loc-btn primary" data-maint-done="' + esc(c.id) + '">✓ Hecho</button>' +
        '<button type="button" class="loc-btn" data-maint-post="' + esc(c.id) + '">Posponer</button>' +
        '<button type="button" class="loc-btn danger" data-maint-off="' + esc(c.id) + '">' +
        (state.confirmKey === 'delmaint:' + c.id ? '¿Seguro?' : 'Quitar') + '</button></div>';
    } else {
      html += '<div class="loc-empty">Sin recordatorio. Elegí cada cuánto revisar este pozo o equipo:</div>' +
        '<div class="loc-actions">' +
        '<button type="button" class="loc-btn" data-maint-set="3">Cada 3 meses</button>' +
        '<button type="button" class="loc-btn" data-maint-set="6">Cada 6 meses</button>' +
        '<button type="button" class="loc-btn" data-maint-set="12">Cada 12 meses</button>' +
        '<button type="button" class="loc-btn" data-maint-set="0">Otro…</button></div>';
    }
    html += '</div>';

    // Fotos del lugar (del cliente, independientes de los trabajos)
    html += '<div class="info-card"><div class="job-detail-label">Fotos del lugar</div><div class="photo-grid">';
    (c.photos || []).forEach(function (p, i) {
      var src = state.photoCache[p.id] || PIXEL;
      html += '<img class="photo-thumb" alt="Foto del lugar" src="' + esc(src) + '" data-ph-open="client:' + esc(c.id) + ':' + i + '">';
    });
    html += '<div class="photo-add" data-ph-add="client:' + esc(c.id) + '">' +
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.2"/></svg>' +
      '<span>Agregar</span></div></div></div>';

    html += '<div class="saldo-card"><span class="saldo-card-label">Saldo pendiente</span>' +
      '<span class="saldo-card-amount" style="color:' + (bal > 0 ? '#FF9D8A' : '#7BD8A8') + ';">' +
      esc(bal > 0 ? fmtG(bal) : 'Al día ✓') + '</span></div>';

    html += '<button type="button" class="btn-big-primary js-client-new-job">+ Nuevo trabajo para este cliente</button>';
    if (activeProducts().length) {
      html += '<button type="button" class="btn-big-sale js-client-sale">🛒 Vender producto del stock</button>';
    }
    if (bal > 0) {
      html += '<button type="button" class="btn-big-pay js-client-pay">+ Registrar pago</button>';
      html += '<div class="acct-actions">' +
        (wa ? '<button type="button" class="acct-btn wa js-client-remind">' +
          '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.5 8.5 0 0 1-12.3 7.6L4 20l1-4.5A8.5 8.5 0 1 1 21 11.5"/></svg>' +
          'Recordar por WhatsApp</button>' : '') +
        '<button type="button" class="acct-btn js-client-statement">📄 Estado de cuenta</button></div>';
    }

    html += boughtHtml(c.id);
    // trabajos y ventas mezclados por fecha (los más nuevos arriba)
    var feed = js.map(function (j) { return { t: 'job', d: j.date || '', o: j }; })
      .concat(vs.map(function (s) { return { t: 'sale', d: s.date || '', o: s }; }))
      .sort(function (a, b) { return a.d < b.d ? 1 : -1; });
    if (feed.length) {
      html += feed.map(function (f) { return f.t === 'job' ? jobCardHtml(f.o) : saleCardHtml(f.o); }).join('');
    } else {
      html += '<div class="dashed-card">Este cliente todavía no tiene trabajos ni ventas cargados.</div>';
    }

    box.innerHTML = html;

    box.querySelector('.js-back').addEventListener('click', function () {
      go(state.clientFrom ? state.clientFrom.view : 'clientes');
    });
    box.querySelector('.js-edit-client').addEventListener('click', function () { openClientModal(c); });
    box.querySelectorAll('[data-loc-gps]').forEach(function (el) {
      el.addEventListener('click', function () { captureLocation(el.getAttribute('data-loc-gps')); });
    });
    box.querySelectorAll('[data-loc-paste]').forEach(function (el) {
      el.addEventListener('click', function () { pasteLocation(el.getAttribute('data-loc-paste')); });
    });
    box.querySelectorAll('[data-loc-clear]').forEach(function (el) {
      el.addEventListener('click', function () { clearLocation(el.getAttribute('data-loc-clear')); });
    });
    var delCliBtn = box.querySelector('.js-del-client');
    if (delCliBtn) delCliBtn.addEventListener('click', function () {
      confirm2('delc:' + c.id, function () {
        // con trabajos o ventas se archiva: así no se pierde a quién se le vendió
        if (clientHasHistory(c.id)) {
          mutate(function (d) {
            var x = d.clients.find(function (y) { return y.id === c.id; });
            if (x) x.archived = true;
          });
          go('clientes');
          toast('Cliente archivado. Su historial se conserva.');
          return;
        }
        delOwnerPhotos(c);
        mutate(function (d) {
          d.clients = d.clients.filter(function (x) { return x.id !== c.id; });
        });
        go('clientes');
        toast('Cliente eliminado.');
      });
    });
    var unarchCli = box.querySelector('.js-unarch-client');
    if (unarchCli) unarchCli.addEventListener('click', function () {
      mutate(function (d) {
        var x = d.clients.find(function (y) { return y.id === c.id; });
        if (x) delete x.archived;
      });
      toast('Cliente recuperado.');
    });
    box.querySelector('.js-client-new-job').addEventListener('click', function () {
      openNewJob(c.id);
    });
    var clientPayBtn = box.querySelector('.js-client-pay');
    if (clientPayBtn) clientPayBtn.addEventListener('click', function () { openPayForClient(c.id); });
    var clientSaleBtn = box.querySelector('.js-client-sale');
    if (clientSaleBtn) clientSaleBtn.addEventListener('click', function () { openSaleModal({ clientId: c.id }); });
    box.querySelectorAll('[data-sale-pay]').forEach(function (el) {
      el.addEventListener('click', function () { openPaySale(el.getAttribute('data-sale-pay')); });
    });
    box.querySelectorAll('[data-sale-post]').forEach(function (el) {
      el.addEventListener('click', function () { openPostKind('sale', el.getAttribute('data-sale-post'), null); });
    });
    box.querySelectorAll('[data-ret]').forEach(function (el) {
      el.addEventListener('click', function (e) { e.stopPropagation(); var a = el.getAttribute('data-ret').split(':'); openReturnModal(a[0], a[1]); });
    });
    box.querySelectorAll('[data-receipt]').forEach(function (el) {
      el.addEventListener('click', function (e) { e.stopPropagation(); var a = el.getAttribute('data-receipt').split(':'); shareReceipt(a[0], a[1]); });
    });
    box.querySelectorAll('[data-ret-del]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        var k = el.getAttribute('data-ret-del'), a = k.split(':');
        confirm2('delret:' + k, function () { delReturn(a[0], a[1], a[2]); });
      });
    });
    var bought = box.querySelector('.bought');
    if (bought) bought.addEventListener('toggle', function () { state.openBought = bought.open ? c.id : null; });
    box.querySelectorAll('[data-sale-edit]').forEach(function (el) {
      el.addEventListener('click', function () {
        var s = payDebtor('sale', el.getAttribute('data-sale-edit'));
        if (s) openSaleModal({ sale: s });
      });
    });
    box.querySelectorAll('[data-sale-del]').forEach(function (el) {
      el.addEventListener('click', function () {
        var id = el.getAttribute('data-sale-del');
        confirm2('delsale:' + id, function () { delSale(id); });
      });
    });
    box.querySelectorAll('[data-spay-edit]').forEach(function (el) {
      el.addEventListener('click', function () {
        var parts = el.getAttribute('data-spay-edit').split(':');
        openPaySale(parts[0], parts[1]);
      });
    });
    box.querySelectorAll('[data-spay-del]').forEach(function (el) {
      el.addEventListener('click', function () {
        var parts = el.getAttribute('data-spay-del').split(':');
        confirm2('delspay:' + parts[1], function () { delPayment('sale', parts[0], parts[1]); });
      });
    });
    var remindBtn = box.querySelector('.js-client-remind');
    if (remindBtn) remindBtn.addEventListener('click', function () { openWaRemind(c.id); });
    var stmtBtn = box.querySelector('.js-client-statement');
    if (stmtBtn) stmtBtn.addEventListener('click', function () { shareStatement(c.id); });
    box.querySelectorAll('[data-maint-set]').forEach(function (el) {
      el.addEventListener('click', function () {
        var n = Number(el.getAttribute('data-maint-set'));
        if (n) setMaint(c.id, n); else askMaintMonths(c.id);
      });
    });
    box.querySelectorAll('[data-maint-done]').forEach(function (el) {
      el.addEventListener('click', function () { maintDone(el.getAttribute('data-maint-done')); });
    });
    box.querySelectorAll('[data-maint-post]').forEach(function (el) {
      el.addEventListener('click', function () { openPostMaint(el.getAttribute('data-maint-post')); });
    });
    box.querySelectorAll('[data-maint-off]').forEach(function (el) {
      el.addEventListener('click', function () {
        var id = el.getAttribute('data-maint-off');
        confirm2('delmaint:' + id, function () { clearMaint(id); });
      });
    });
    box.querySelectorAll('[data-toggle-job]').forEach(function (el) {
      el.addEventListener('click', function () {
        var id = el.getAttribute('data-toggle-job');
        if (state.expandedJobId !== id) {
          var jj = state.data.jobs.find(function (x) { return x.id === id; });
          if (jj) loadJobPhotos(jj);
        }
        state.expandedJobId = state.expandedJobId === id ? null : id;
        render();
      });
    });
    box.querySelectorAll('[data-ph-add]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        var parts = el.getAttribute('data-ph-add').split(':');
        _photoTarget = { kind: parts[0], id: parts[1] };
        photoInput.click();
      });
    });
    box.querySelectorAll('[data-ph-open]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        var parts = el.getAttribute('data-ph-open').split(':');
        var kind = parts[0], id = parts[1], idx = Number(parts[2]);
        var owner = photoOwner(kind, id);
        if (owner) loadPhotos(owner.photos);
        if (!state.viewer) histPush();
        state.viewer = { kind: kind, id: id, idx: idx };
        render();
      });
    });
    box.querySelectorAll('[data-job-pay]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        openPay(el.getAttribute('data-job-pay'));
      });
    });
    box.querySelectorAll('[data-pay-edit]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        var parts = el.getAttribute('data-pay-edit').split(':');
        openPay(parts[0], parts[1]);
      });
    });
    box.querySelectorAll('[data-pay-del]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        var parts = el.getAttribute('data-pay-del').split(':');
        var jobId = parts[0], payId = parts[1];
        confirm2('delpay:' + payId, function () { delPayment('job', jobId, payId); });
      });
    });
    box.querySelectorAll('[data-job-post]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        openPost(el.getAttribute('data-job-post'), null);
      });
    });
    box.querySelectorAll('[data-job-edit]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        var j = state.data.jobs.find(function (x) { return x.id === el.getAttribute('data-job-edit'); });
        if (j) openEditJob(j);
      });
    });
    box.querySelectorAll('[data-job-del]').forEach(function (el) {
      el.addEventListener('click', function (e) {
        e.stopPropagation();
        var id = el.getAttribute('data-job-del');
        confirm2('delj:' + id, function () {
          var jj = state.data.jobs.find(function (x) { return x.id === id; });
          if (jj) delOwnerPhotos(jj);
          mutate(function (d) {
            var dj = d.jobs.find(function (x) { return x.id === id; });
            if (dj) undoDocStock(d, dj); // deshacer: sus productos vuelven al stock
            d.jobs = d.jobs.filter(function (x) { return x.id !== id; });
          });
          toast('Trabajo eliminado.');
        });
      });
    });
  }

  // ===== Render: Inicio =====
  var MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  function renderInicio() {
    var D = state.data;
    var box = document.getElementById('inicio-content');
    var today = todayIso();
    var bal = clientBalances();
    var cById = {};
    D.clients.forEach(function (c) { cById[c.id] = c; });
    var alerts = buildAlerts();
    var alVenc = alerts.filter(function (a) { return a.group === 'venc'; });
    var alHoy = alerts.filter(function (a) { return a.group === 'hoy'; });
    var sumUnique = function (list) {
      var seen = {}, sum = 0;
      list.forEach(function (a) { if (!seen[a.j.id]) { seen[a.j.id] = true; sum += a.bal; } });
      return sum;
    };
    var vencSum = sumUnique(alVenc), hoySum = sumUnique(alHoy);
    var tot = totalPending();
    var credCount = D.jobs.filter(function (j) { return jobBalance(j) > 0; }).length;
    var debtClients = debtClientsCount();
    var totSub = credCount + (credCount === 1 ? ' trabajo con saldo' : ' trabajos con saldo') +
      ' · ' + debtClients + (debtClients === 1 ? ' cliente' : ' clientes');

    // mismos números que la fila del mes en el Registro mensual
    var mes = today.slice(0, 7);
    var mrow = monthlyStats().find(function (r) { return r.ym === mes; });
    var mesReal = mrow ? mrow.facturado : 0;
    var mesCob = mrow ? mrow.cobrado : 0;
    var mesLabel = MESES[Number(today.slice(5, 7)) - 1] + ' ' + today.slice(0, 4);
    mesLabel = mesLabel.charAt(0).toUpperCase() + mesLabel.slice(1);
    var mesPct = mesReal > 0 ? Math.min(100, Math.round(mesCob / mesReal * 100)) : 0;

    var html = '';
    // recordatorio de copia de seguridad
    if (backupDue()) {
      var dsbI = daysSinceBackup();
      var bmsg = dsbI === null
        ? 'Todavía no guardaste una copia de tus datos. Guardala en tu Drive o correo para no perderlos.'
        : 'Hace ' + dsbI + ' días que no guardás copia. Guardala para no perder tus datos si perdés el teléfono.';
      html += '<div class="backup-banner"><span>' + esc(bmsg) + '</span>' +
        '<button type="button" class="js-backup-now">Guardar copia</button></div>';
    }
    if (isHelper() && helper) {
      var hn = syncCount(syncDiff(helper.lock, D));
      html += '<div class="maint-banner"><span>Modo ayudante · ' + (hn ? hn + (hn === 1 ? ' cosa' : ' cosas') + ' sin enviar' : 'todo enviado') + '</span>' +
        '<button type="button" data-go="ajustes">' + (hn ? 'Enviar' : 'Ver') + '</button></div>';
    }
    // aviso de mantenimientos vencidos o para hoy
    var maintDue = maintAlerts().filter(function (m) { return m.diff <= 0; });
    if (maintDue.length) {
      var mMsg = maintDue.length === 1
        ? 'Mantenimiento pendiente: ' + maintDue[0].c.name + ' (' + maintDiffLabel(maintDue[0].diff) + ').'
        : 'Tenés ' + maintDue.length + ' mantenimientos vencidos o para hoy.';
      html += '<div class="maint-banner"><span>🔧 ' + esc(mMsg) + '</span>' +
        '<button type="button" data-go="cobros">Ver</button></div>';
    }
    // aviso de stock bajo
    var lowP = lowStockProducts();
    if (lowP.length) {
      var lMsg = lowP.length === 1
        ? 'Stock bajo: ' + lowP[0].name + ' (' + (lowP[0].stock < 0 ? 'falta' : 'queda') + (Math.abs(Number(lowP[0].stock) || 0) === 1 ? '' : 'n') + ' ' + Math.abs(Number(lowP[0].stock) || 0) + ').'
        : 'Tenés ' + lowP.length + ' productos con stock bajo.';
      html += '<div class="lowstock-banner"><span>⚠ ' + esc(lMsg) + '</span>' +
        '<button type="button" data-go="stock">Ver</button></div>';
    }
    html += '<div class="stat-grid">' +
      '<div class="stat-tot"><div class="stat-tot-label">Total por cobrar</div>' +
      '<div class="stat-tot-amount">' + esc(fmtG(tot)) + '</div>' +
      '<div class="stat-tot-sub">' + esc(totSub) + '</div></div>' +
      '<div class="stat-mini venc" data-go="cobros"><div class="stat-mini-label"><span class="dot"></span>Vencidos · ' + alVenc.length + '</div>' +
      '<div class="stat-mini-amount">' + esc(fmtG(vencSum)) + '</div></div>' +
      '<div class="stat-mini hoy" data-go="cobros"><div class="stat-mini-label"><span class="dot"></span>Hoy · ' + alHoy.length + '</div>' +
      '<div class="stat-mini-amount">' + esc(fmtG(hoySum)) + '</div></div>' +
      '<div class="stat-mes"><div class="stat-mes-label">' + esc(mesLabel) + '</div>' +
      '<div class="mes-row"><span>Realizado</span><span class="mono">' + esc(fmtG(mesReal)) + '</span></div>' +
      '<div class="mes-bar"><div class="real"></div></div>' +
      '<div class="mes-row"><span>Cobrado</span><span class="mono blue">' + esc(fmtG(mesCob)) + '</span></div>' +
      '<div class="mes-bar"><div class="cob" style="width:' + mesPct + '%;"></div></div></div>' +
      '</div>';

    // accesos: finanzas y stock
    html += '<button type="button" class="reg-open" data-go="registro">' +
      '<span class="reg-open-main"><span class="reg-open-title">Finanzas del negocio</span>' +
      '<span class="reg-open-sub">Caja, resultado, gastos y registro mensual</span></span>' +
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></button>';
    var nProds = activeProducts().length;
    var nPend = pendingPurchases().length;
    html += '<button type="button" class="reg-open" data-go="stock">' +
      '<span class="reg-open-main"><span class="reg-open-title">Stock y productos' +
      (nPend ? ' · ' + nPend + ' pedido' + (nPend === 1 ? '' : 's') + ' en viaje' : '') + '</span>' +
      '<span class="reg-open-sub">' + (nProds ? nProds + (nProds === 1 ? ' producto' : ' productos') + ' para la venta' : 'Catálogo, compras y mermas') + '</span></span>' +
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></button>';

    // mayores deudores
    var deudores = D.clients
      .map(function (c) { return { c: c, bal: bal[c.id] || 0 }; })
      .filter(function (x) { return x.bal > 0; })
      .sort(function (a, b) { return b.bal - a.bal; })
      .slice(0, 4);
    var deudoresHtml;
    if (deudores.length) {
      deudoresHtml = '<div class="panel-list">' + deudores.map(function (x) {
        return '<div class="panel-row" data-open-client="' + esc(x.c.id) + '">' +
          '<span class="panel-row-name">' + esc(x.c.name) + '</span>' +
          '<span class="panel-row-amount">' + esc(fmtG(x.bal)) + '</span></div>';
      }).join('') + '</div>';
    } else {
      deudoresHtml = '<div class="panel-empty">Nadie te debe en este momento.</div>';
    }

    // últimos trabajos
    var ultimos = D.jobs.slice()
      .sort(function (a, b) { return a.date < b.date ? 1 : -1; })
      .slice(0, 5);
    var ultimosHtml;
    if (ultimos.length) {
      ultimosHtml = '<div class="panel-list">' + ultimos.map(function (j) {
        var jb = jobBalance(j);
        var isPaid = j.credit ? jb <= 0 : true;
        var chip = j.credit ? (isPaid ? 'Pagado' : 'Debe ' + mill(jb)) : 'Contado';
        var chipBg = isPaid ? '#E9F5EF' : '#FBEEEA';
        var chipFg = isPaid ? '#1F8A5B' : '#C2452D';
        var c = cById[j.clientId];
        return '<div class="panel-row" data-open-client="' + esc(j.clientId) + '">' +
          '<div class="panel-row-main"><div class="panel-row-desc">' + esc(j.desc || j.category) + '</div>' +
          '<div class="panel-row-sub">' + esc((c ? c.name : '—') + ' · ' + ddShort(j.date)) + '</div></div>' +
          '<span class="panel-chip" style="background:' + chipBg + ';color:' + chipFg + ';">' + esc(chip) + '</span></div>';
      }).join('') + '</div>';
    } else {
      ultimosHtml = '<div class="panel-empty">Todavía no cargaste trabajos. Usá el botón «+».</div>';
    }

    html += '<div class="two-cols">' +
      '<div class="panel"><div class="panel-label">Mayor deuda</div>' + deudoresHtml + '</div>' +
      '<div class="panel"><div class="panel-label">Últimos trabajos</div>' + ultimosHtml + '</div>' +
      '</div>';

    box.innerHTML = html;
    box.querySelectorAll('[data-go]').forEach(function (el) {
      el.addEventListener('click', function () { go(el.getAttribute('data-go')); });
    });
    box.querySelectorAll('[data-open-client]').forEach(function (el) {
      el.addEventListener('click', function () { goClient(el.getAttribute('data-open-client')); });
    });
    var backupBtn = box.querySelector('.js-backup-now');
    if (backupBtn) backupBtn.addEventListener('click', doCloudBackup);
  }

  // ===== Registro mensual de ingresos =====
  // Se calcula al vuelo desde trabajos y pagos existentes (sin datos nuevos):
  //  - Facturado: precio del trabajo, en el mes de su fecha (contado o crédito).
  //  - Cobrado: contado -> precio en el mes del trabajo; crédito -> cada pago
  //    en el mes de la fecha del pago. Refleja el flujo de caja real por mes.
  function monthName(ym) {
    var s = MESES[Number(ym.slice(5, 7)) - 1] || '';
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function monthlyStats() {
    var map = {};
    function bkt(ym) {
      if (!map[ym]) map[ym] = { facturado: 0, cobrado: 0, gastos: 0, compras: 0, cogs: 0, mermas: 0, fallas: 0, devol: 0 };
      return map[ym];
    }
    (state.data.jobs || []).forEach(function (j) {
      var jm = (j.date || '').slice(0, 7);
      var price = Number(j.price) || 0;
      if (jm) {
        bkt(jm).facturado += price;
        bkt(jm).cogs += itemsCost(j.items); // costo de los productos vendidos en el trabajo
      }
      if (j.credit) {
        (j.payments || []).forEach(function (p) {
          var pm = (p.date || '').slice(0, 7);
          if (pm) bkt(pm).cobrado += Number(p.amount) || 0;
        });
      } else if (jm) {
        bkt(jm).cobrado += price;
      }
    });
    (state.data.sales || []).forEach(function (s) {
      var sm = (s.date || '').slice(0, 7);
      var total = saleTotal(s);
      if (sm) {
        bkt(sm).facturado += total;
        bkt(sm).cogs += itemsCost(s.items);
      }
      if (s.credit) {
        (s.payments || []).forEach(function (p) {
          var pm = (p.date || '').slice(0, 7);
          if (pm) bkt(pm).cobrado += Number(p.amount) || 0;
        });
      } else if (sm) {
        bkt(sm).cobrado += total;
      }
    });
    (state.data.expenses || []).forEach(function (e) {
      var em = (e.date || '').slice(0, 7);
      if (em) bkt(em).gastos += Number(e.amount) || 0;
    });
    // plata que salió por compras de mercadería (caja, no gasto): lo pagado al
    // pedir, y al recibir la diferencia hasta el costo final (flete/aduana)
    (state.data.purchases || []).forEach(function (b) {
      var pm = (b.paidDate || '').slice(0, 7);
      if (pm) bkt(pm).compras += Number(b.paidAmount) || 0;
      if (b.status === 'received') {
        var rm = (b.receivedDate || '').slice(0, 7);
        var rest = (Number(b.totalFinal) || 0) - (Number(b.paidAmount) || 0);
        if (rm && rest) bkt(rm).compras += rest;
      }
    });
    // cambios y devoluciones: van en su propia fecha, sin tocar meses anteriores
    eachReturn(state.data, function (r) {
      var m = bkt((r.date || '').slice(0, 7)), cost = Number(r.cost) || 0;
      if (r.type === 'return') {
        m.facturado -= Number(r.amount) || 0;
        m.cogs -= Number(r.unitCost) || 0;
        m.devol += Number(r.refund) || 0;
      }
      if (isFailed(r)) m.fallas += cost;
      if (r.fix && r.fix.status === 'repaired') bkt(r.fix.date.slice(0, 7)).fallas -= cost;
    });
    // mermas valorizadas al costo (las nuevas guardan su costo; las viejas usan el vigente)
    (state.data.products || []).forEach(function (p) {
      (p.adjusts || []).forEach(function (a) {
        var am = (a.date || '').slice(0, 7);
        var unit = a.cost != null ? Number(a.cost) : (Number(p.cost) || 0);
        // el stock inicial no es ganancia ni pérdida; un sobrante de conteo compensa
        if (am && a.type !== 'initial') bkt(am).mermas -= adjustDelta(a) * unit;
      });
    });
    return Object.keys(map).sort().reverse().map(function (ym) {
      var m = map[ym];
      var salio = m.gastos + m.compras + m.devol;
      var bruto = m.facturado - m.cogs - m.mermas - m.fallas;
      return {
        ym: ym, mes: monthName(ym), anio: ym.slice(0, 4),
        facturado: m.facturado, cobrado: m.cobrado, gastos: m.gastos,
        compras: m.compras, cogs: m.cogs, mermas: m.mermas, fallas: m.fallas, devol: m.devol,
        salio: salio, caja: m.cobrado - salio,
        bruto: bruto, neto: bruto - m.gastos
      };
    });
  }

  // ===== Gráficos de Finanzas (Etapa D) =====
  // Todo se calcula al vuelo con los mismos datos que ya usa la app; no guarda
  // nada nuevo. Se dibuja a mano en SVG (liviano, sin librerías, 100% offline).
  var CHART_CATS = ['#2a78d6', '#1baf7a', '#eda100', '#4a3aa7', '#eb6834', '#e87ba4', '#8a97b0'];
  var CHART_GREEN = '#1F8A5B', CHART_RED = '#C2452D', CHART_BLUE = '#2B57C8';
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function ymAdd(ym, delta) {
    var y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)) - 1 + delta;
    y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
    return y + '-' + pad2(m + 1);
  }
  function mesCorto(ym) { return (MESES[Number(ym.slice(5, 7)) - 1] || '').slice(0, 3); }
  function lastMonths(n) {
    var end = todayIso().slice(0, 7), a = [];
    for (var i = n - 1; i >= 0; i--) a.push(ymAdd(end, -i));
    return a;
  }
  function niceMax(v) {
    if (v <= 0) return 1;
    var pow = Math.pow(10, Math.floor(Math.log10(v))), f = v / pow;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
  }
  // 1) Entró (cobrado) vs Salió (gastos + compras) por mes
  function cashSeries(n) {
    var by = {}; monthlyStats().forEach(function (r) { by[r.ym] = r; });
    return lastMonths(n).map(function (ym) {
      var r = by[ym] || {};
      return { ym: ym, mes: mesCorto(ym), entro: r.cobrado || 0, salio: r.salio || 0 };
    });
  }
  // 2) Crecimiento del negocio: facturación y ganancia neta por mes.
  //    Facturación = todo lo facturado (trabajos + ventas) en el mes.
  //    Ganancia neta = facturado − costo de lo vendido − mermas − gastos
  //    (el mismo "Resultado neto" de la tarjeta económica, mes a mes; puede
  //    ser negativa si los costos y gastos superan lo facturado ese mes).
  function growthSeries(n) {
    var by = {}; monthlyStats().forEach(function (r) { by[r.ym] = r; });
    return lastMonths(n).map(function (ym) {
      var r = by[ym] || {};
      return { ym: ym, mes: mesCorto(ym), facturado: r.facturado || 0, neto: r.neto || 0 };
    });
  }
  // 3) Gastos de un mes agrupados por categoría (mayor a menor)
  function expenseByCat(ym) {
    var by = {};
    (state.data.expenses || []).forEach(function (e) {
      if ((e.date || '').slice(0, 7) !== ym) return;
      var c = e.category || 'Otro';
      by[c] = (by[c] || 0) + (Number(e.amount) || 0);
    });
    return Object.keys(by).map(function (c) { return { cat: c, amount: by[c] }; })
      .sort(function (a, b) { return b.amount - a.amount; });
  }
  // 4) Clientes con más deuda (con peor atraso en días, si lo hay)
  function topDebtors(n) {
    var bal = clientBalances(), today = todayIso(), overdue = {};
    var scan = function (list, balFn) {
      (list || []).forEach(function (x) {
        if (!x.credit || balFn(x) <= 0) return;
        (x.dueDates || []).forEach(function (dd) {
          if (dd.done) return;
          var diff = daysBetween(today, dd.date);
          if (diff < 0 && -diff > (overdue[x.clientId] || 0)) overdue[x.clientId] = -diff;
        });
      });
    };
    scan(state.data.jobs, jobBalance);
    scan(state.data.sales, saleBalance);
    var byId = {}; (state.data.clients || []).forEach(function (c) { byId[c.id] = c; });
    return Object.keys(bal).map(function (id) {
      return { id: id, name: (byId[id] || {}).name || 'Cliente eliminado', exists: !!byId[id], saldo: bal[id], venc: overdue[id] || 0 };
    }).filter(function (r) { return r.saldo > 0; })
      .sort(function (a, b) { return b.saldo - a.saldo; }).slice(0, n);
  }

  // ---- Dibujo (devuelven strings de SVG/HTML) ----
  function svgEl(tag, attrs, inner) {
    var s = '<' + tag;
    for (var k in attrs) s += ' ' + k + '="' + attrs[k] + '"';
    return s + '>' + (inner || '') + '</' + tag + '>';
  }
  // Barras agrupadas Entró vs Salió
  function barsChartHtml() {
    var data = cashSeries(6);
    var maxV = niceMax(Math.max.apply(null, data.map(function (d) { return Math.max(d.entro, d.salio); }).concat([1])));
    if (maxV <= 1 && !data.some(function (d) { return d.entro || d.salio; })) {
      return '<div class="chart-empty">Todavía no hay cobros ni gastos para mostrar.</div>';
    }
    var W = 340, H = 176, padL = 34, padR = 6, padT = 12, padB = 24;
    var plotW = W - padL - padR, plotH = H - padT - padB;
    function y(v) { return padT + plotH - (v / maxV) * plotH; }
    var svg = '';
    [0, maxV / 2, maxV].forEach(function (t) {
      svg += svgEl('line', { x1: padL, y1: y(t), x2: W - padR, y2: y(t), class: 'grid-line' });
      svg += svgEl('text', { x: padL - 5, y: y(t) + 3, 'text-anchor': 'end', class: 'axis-label' }, esc(mill(t)));
    });
    var gW = plotW / data.length, bw = 15, gap = 4;
    data.forEach(function (d, i) {
      var cx = padL + gW * i + gW / 2;
      var hE = (d.entro / maxV) * plotH, hS = (d.salio / maxV) * plotH;
      svg += svgEl('rect', { x: cx - bw - gap / 2, y: y(d.entro), width: bw, height: hE, rx: 4, fill: CHART_GREEN });
      svg += svgEl('rect', { x: cx + gap / 2, y: y(d.salio), width: bw, height: hS, rx: 4, fill: CHART_RED });
      svg += svgEl('text', { x: cx, y: H - 8, 'text-anchor': 'middle', class: 'x-label' }, esc(d.mes));
      // zona táctil de todo el grupo
      svg += svgEl('rect', { x: padL + gW * i, y: padT, width: gW, height: plotH, fill: 'transparent', class: 'bar-seg', 'data-chart-month': d.ym });
    });
    return '<div class="chart-legend">' +
      '<span><i class="sw" style="background:' + CHART_GREEN + '"></i>Entró (cobrado)</span>' +
      '<span><i class="sw" style="background:' + CHART_RED + '"></i>Salió (gastos + compras)</span></div>' +
      '<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Entradas y salidas por mes">' + svg + '</svg>';
  }
  // Línea combinada: facturación (arriba) y ganancia neta (abajo) por mes.
  // El eje baja de cero cuando algún mes cerró con pérdida.
  function growthChartHtml() {
    var data = growthSeries(8);
    if (!data.some(function (d) { return d.facturado || d.neto; })) {
      return '<div class="chart-empty">Todavía no hay trabajos ni ventas para mostrar.</div>';
    }
    var vals = [];
    data.forEach(function (d) { vals.push(d.facturado, d.neto); });
    var top = niceMax(Math.max.apply(null, vals.concat([1])));
    var minRaw = Math.min.apply(null, vals.concat([0]));
    var bottom = minRaw < 0 ? -niceMax(Math.abs(minRaw)) : 0;
    var W = 340, H = 176, padL = 38, padR = 12, padT = 22, padB = 22;
    var plotW = W - padL - padR, plotH = H - padT - padB;
    function x(i) { return padL + (plotW / (data.length - 1)) * i; }
    function y(v) { return padT + plotH - ((v - bottom) / (top - bottom)) * plotH; }
    var svg = '';
    var ticks = bottom < 0 ? [top, 0, bottom] : [top, top / 2, 0];
    ticks.forEach(function (t) {
      var zero = t === 0 && bottom < 0;
      svg += svgEl('line', { x1: padL, y1: y(t), x2: W - padR, y2: y(t), class: 'grid-line', stroke: zero ? '#C9D3E8' : '#E7ECF5' });
      svg += svgEl('text', { x: padL - 5, y: y(t) + 3, 'text-anchor': 'end', class: 'axis-label' }, esc((t < 0 ? '−' : '') + mill(Math.abs(t))));
    });
    function drawLine(key, color) {
      var poly = data.map(function (d, i) { return x(i) + ',' + y(d[key]); }).join(' ');
      svg += svgEl('polyline', { points: poly, fill: 'none', stroke: color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
      data.forEach(function (d, i) {
        var last = i === data.length - 1;
        svg += svgEl('circle', { cx: x(i), cy: y(d[key]), r: last ? 4.5 : 3, fill: '#fff', stroke: color, 'stroke-width': last ? 2.4 : 2 });
      });
      // etiqueta directa del último mes
      var ld = data[data.length - 1];
      svg += svgEl('text', { x: x(data.length - 1), y: y(ld[key]) + (key === 'neto' && ld.neto < ld.facturado ? 15 : -9), 'text-anchor': 'end', class: 'x-label', fill: color, style: 'font-family:IBM Plex Mono,monospace;font-size:10px;font-weight:700;' }, esc((ld[key] < 0 ? '−' : '') + mill(Math.abs(ld[key]))));
    }
    drawLine('facturado', CHART_BLUE);
    drawLine('neto', CHART_GREEN);
    data.forEach(function (d, i) {
      svg += svgEl('text', { x: x(i), y: H - 7, 'text-anchor': 'middle', class: 'x-label' }, esc(d.mes));
      svg += svgEl('rect', { x: x(i) - plotW / data.length / 2, y: padT, width: plotW / data.length, height: plotH, fill: 'transparent', class: 'bar-seg', 'data-chart-month': d.ym });
    });
    return '<div class="chart-legend">' +
      '<span><i class="sw" style="background:' + CHART_BLUE + '"></i>Facturación</span>' +
      '<span><i class="sw" style="background:' + CHART_GREEN + '"></i>Ganancia neta</span></div>' +
      '<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Facturación y ganancia neta por mes">' + svg + '</svg>';
  }
  // Torta: gastos del mes actual por categoría
  function donutChartHtml() {
    var ym = todayIso().slice(0, 7);
    var data = expenseByCat(ym);
    if (!data.length) {
      return '<div class="chart-empty">Este mes todavía no cargaste gastos.</div>';
    }
    var total = data.reduce(function (a, d) { return a + d.amount; }, 0);
    var cx = 60, cy = 60, rO = 54, rI = 33, a0 = -Math.PI / 2, svg = '';
    function pt(r, a) { return [(cx + r * Math.cos(a)).toFixed(2), (cy + r * Math.sin(a)).toFixed(2)]; }
    data.forEach(function (d, i) {
      var frac = d.amount / total, a1 = a0 + frac * Math.PI * 2, large = frac > 0.5 ? 1 : 0, pgap = data.length > 1 ? 0.02 : 0;
      var p0 = pt(rO, a0 + pgap), p1 = pt(rO, a1 - pgap), p2 = pt(rI, a1 - pgap), p3 = pt(rI, a0 + pgap);
      var dd = 'M' + p0[0] + ',' + p0[1] + ' A' + rO + ',' + rO + ' 0 ' + large + ' 1 ' + p1[0] + ',' + p1[1] +
        ' L' + p2[0] + ',' + p2[1] + ' A' + rI + ',' + rI + ' 0 ' + large + ' 0 ' + p3[0] + ',' + p3[1] + ' Z';
      svg += svgEl('path', { d: dd, fill: CHART_CATS[i % CHART_CATS.length] });
      a0 = a1;
    });
    svg += svgEl('text', { x: cx, y: cy - 1, 'text-anchor': 'middle', class: 'donut-center-v' }, esc(mill(total)));
    svg += svgEl('text', { x: cx, y: cy + 11, 'text-anchor': 'middle', class: 'donut-center-l' }, 'TOTAL');
    var legend = data.map(function (d, i) {
      return '<div class="dl-row" data-chart-gastos="' + esc(ym) + '"><i class="sw" style="background:' + CHART_CATS[i % CHART_CATS.length] + '"></i>' +
        '<span class="dl-name">' + esc(d.cat) + '</span><span class="dl-val">' + esc(fmtG(d.amount)) + '</span></div>';
    }).join('');
    return '<div class="donut-wrap"><svg class="donut-svg" width="120" height="120" viewBox="0 0 120 120" role="img" aria-label="Gastos por categoría">' + svg + '</svg>' +
      '<div class="donut-legend">' + legend + '</div></div>';
  }
  // Ranking: clientes con más deuda
  function rankingHtml() {
    var data = topDebtors(5);
    if (!data.length) {
      return '<div class="chart-empty">¡No hay clientes con deuda! 🎉</div>';
    }
    var maxS = data[0].saldo;
    return '<div class="rank-list">' + data.map(function (d, i) {
      var pct = Math.round((d.saldo / maxS) * 100);
      var venc = d.venc > 0;
      var chip = '<span class="rank-chip ' + (venc ? 'venc' : 'aldia') + '"><span class="dot"></span>' +
        (venc ? 'Vencido hace ' + d.venc + (d.venc === 1 ? ' día' : ' días') : 'Dentro de fecha') + '</span>';
      return '<button type="button" class="rank-row"' + (d.exists ? ' data-chart-client="' + esc(d.id) + '"' : '') + '>' +
        '<span class="rank-num">' + (i + 1) + '</span><div class="rank-body">' +
        '<div class="rank-top"><span class="rank-name">' + esc(d.name) + '</span><span class="rank-amt">' + esc(fmtG(d.saldo)) + '</span></div>' +
        '<div class="rank-track"><div class="rank-fill" style="width:' + pct + '%;background:' + (venc ? CHART_RED : CHART_BLUE) + '"></div></div>' +
        chip + '</div></button>';
    }).join('') + '</div>';
  }
  var TAP_HINT = '<div class="chart-tap-hint"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4l3 2"/></svg>{t}</div>';
  function financeChartsHtml() {
    function card(title, sub, body, hint) {
      return '<div class="chart-card"><div class="chart-head"><div class="chart-title">' + esc(title) + '</div>' +
        '<div class="chart-sub">' + esc(sub) + '</div></div>' + body +
        (hint ? TAP_HINT.replace('{t}', esc(hint)) : '') + '</div>';
    }
    return '<div class="stack-lg" style="margin-bottom:14px;">' +
      card('Entró vs. Salió', 'Últimos 6 meses', barsChartHtml(), 'Tocá un mes para ver su detalle') +
      card('Crecimiento del negocio', 'Facturación vs. ganancia neta, mes a mes', growthChartHtml(), 'Tocá un mes para ver en qué se fue la plata') +
      card('En qué se fue la plata', 'Gastos de ' + monthName(todayIso().slice(0, 7)) + ' por categoría', donutChartHtml(), 'Tocá para ver los gastos del mes') +
      card('Clientes con más deuda', 'Ordenados de mayor a menor saldo', rankingHtml(), 'Tocá un cliente para abrir su ficha') +
      '</div>';
  }
  function wireFinanceCharts(box) {
    box.querySelectorAll('[data-chart-month]').forEach(function (el) {
      el.addEventListener('click', function () { goRegMonth(el.getAttribute('data-chart-month')); });
    });
    box.querySelectorAll('[data-chart-gastos]').forEach(function (el) {
      el.addEventListener('click', function () { goRegMonth(el.getAttribute('data-chart-gastos')); });
    });
    box.querySelectorAll('[data-chart-client]').forEach(function (el) {
      el.addEventListener('click', function () { goClient(el.getAttribute('data-chart-client')); });
    });
  }

  function renderRegistro() {
    var box = document.getElementById('registro-content');
    var rows = monthlyStats();
    var html = '<div class="detail-header">' +
      '<button type="button" class="btn-white js-back"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>Volver</button>' +
      '<div class="spacer"></div></div>';

    // acceso al módulo de gastos (y desde ahí, personales)
    html += '<button type="button" class="reg-open js-goto-gastos">' +
      '<span class="reg-open-main"><span class="reg-open-title">Gastos del negocio</span>' +
      '<span class="reg-open-sub">Registrar combustible, viáticos, personal…</span></span>' +
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></button>';

    // Gráficos (resumen visual) — arriba de las tablas mensuales
    if (rows.length) html += financeChartsHtml();

    if (!rows.length) {
      html += '<div class="panel"><div class="panel-empty">Todavía no hay movimientos. Cuando registres trabajos o gastos, vas a ver acá el resumen mes por mes.</div></div>';
      box.innerHTML = html;
      box.querySelector('.js-back').addEventListener('click', function () { go('inicio'); });
      box.querySelector('.js-goto-gastos').addEventListener('click', function () { go('gastos'); });
      return;
    }

    // totales generales (todo el historial)
    var T = { facturado: 0, cobrado: 0, gastos: 0, compras: 0, cogs: 0, mermas: 0, fallas: 0, devol: 0 };
    rows.forEach(function (r) {
      T.facturado += r.facturado; T.cobrado += r.cobrado; T.gastos += r.gastos;
      T.compras += r.compras; T.cogs += r.cogs; T.mermas += r.mermas; T.fallas += r.fallas; T.devol += r.devol;
    });
    var tSalio = T.gastos + T.compras + T.devol;
    var tCaja = T.cobrado - tSalio;
    var tBruto = T.facturado - T.cogs - T.mermas - T.fallas;
    var tNeto = tBruto - T.gastos;
    var pct = function (n) { return T.facturado > 0 ? ' (' + Math.round(n / T.facturado * 100) + '%)' : ''; };

    // ① Caja real: la plata que entró y salió de verdad
    html += '<div class="reg-total"><div class="reg-total-title">💰 Caja — plata real</div>' +
      '<div class="reg-total-row"><span>Entró (cobrado)</span>' +
      '<span class="mono blue">' + esc(fmtG(T.cobrado)) + '</span></div>' +
      '<div class="reg-total-row"><span>Salió en gastos</span>' +
      '<span class="mono red">− ' + esc(fmtG(T.gastos)) + '</span></div>' +
      '<div class="reg-total-row"><span>Salió en compras de mercadería</span>' +
      '<span class="mono red">− ' + esc(fmtG(T.compras)) + '</span></div>' +
      (T.devol ? '<div class="reg-total-row"><span>Devuelto a clientes</span><span class="mono red">− ' + esc(fmtG(T.devol)) + '</span></div>' : '') +
      '<div class="reg-total-row result"><span>Flujo neto de caja</span>' +
      '<span class="mono ' + (tCaja >= 0 ? 'green' : 'red') + '">' + esc(fmtGS(tCaja)) + '</span></div></div>';

    // ② Resultado económico: la ganancia de verdad (la compra de stock NO es
    //    gasto — el costo entra recién cuando se vende cada unidad)
    html += '<div class="eco-card"><div class="eco-title">📊 Resultado económico</div>' +
      '<div class="eco-row"><span>Ingresos facturados (trabajos + ventas)</span><span class="mono">' + esc(fmtG(T.facturado)) + '</span></div>' +
      '<div class="eco-row"><span>− Costo de los productos vendidos</span><span class="mono red">− ' + esc(fmtG(T.cogs)) + '</span></div>' +
      '<div class="eco-row"><span>− Mermas (roturas / pérdidas)</span><span class="mono red">' + esc(fmtGS(-T.mermas)) + '</span></div>' +
      (T.fallas ? '<div class="eco-row"><span>− Pérdida por garantía y fallados</span><span class="mono red">' + esc(fmtGS(-T.fallas)) + '</span></div>' : '') +
      '<div class="eco-row sub"><span>Margen bruto' + esc(pct(tBruto)) + '</span><span class="mono ' + (tBruto >= 0 ? 'green' : 'red') + '">' + esc(fmtGS(tBruto)) + '</span></div>' +
      '<div class="eco-row"><span>− Gastos operativos</span><span class="mono red">− ' + esc(fmtG(T.gastos)) + '</span></div>' +
      '<div class="eco-row total"><span>Resultado neto' + esc(pct(tNeto)) + '</span><span class="mono ' + (tNeto >= 0 ? 'green' : 'red') + '">' + esc(fmtGS(tNeto)) + '</span></div></div>';

    // ③ tarjetas de estado
    var enViaje = pendingPurchases().reduce(function (a, b) { return a + (Number(b.paidAmount) || 0); }, 0);
    html += '<div class="fin-cards">' +
      '<div class="fin-card"><span class="fin-card-cap">Por cobrar</span><span class="fin-card-val mono">' + esc(fmtG(totalPending())) + '</span></div>' +
      '<div class="fin-card"><span class="fin-card-cap">En stock (al costo)</span><span class="fin-card-val mono">' + esc(fmtG(inventoryValue())) + '</span></div>' +
      '<div class="fin-card"><span class="fin-card-cap">Pedidos en viaje</span><span class="fin-card-val mono">' + esc(fmtG(enViaje)) + '</span></div>' +
      '</div>';

    html += '<div class="reg-hint">Caja = lo que entró menos lo que salió (incluida la mercadería comprada). Resultado económico = tu ganancia real: lo facturado menos lo que costó lo vendido, las mermas y los gastos.</div>';

    // meses agrupados por año, con subtotal anual
    var lastYear = null;
    rows.forEach(function (r) {
      if (r.anio !== lastYear) {
        var yC = 0, yS = 0;
        rows.forEach(function (x) { if (x.anio === r.anio) { yC += x.cobrado; yS += x.salio; } });
        html += '<div class="reg-year"><span class="reg-year-lbl">' + esc(r.anio) + '</span>' +
          '<span class="reg-year-nums">Entró ' + esc(fmtG(yC)) + ' · Salió ' + esc(fmtG(yS)) + ' · Caja ' + esc(fmtGS(yC - yS)) + '</span></div>';
        lastYear = r.anio;
      }
      html += '<div class="reg-row" data-reg-month="' + esc(r.ym) + '">' +
        '<div class="reg-mes">' + esc(r.mes) +
        '<svg class="reg-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></div>' +
        '<div class="reg-nums">' +
          '<div class="reg-num"><span class="reg-cap">Facturado</span><span class="reg-val mono">' + esc(fmtG(r.facturado)) + '</span></div>' +
          '<div class="reg-num"><span class="reg-cap">Cobrado</span><span class="reg-val mono blue">' + esc(fmtG(r.cobrado)) + '</span></div>' +
          '<div class="reg-num"><span class="reg-cap">Salió</span><span class="reg-val mono red">' + (r.salio ? '− ' + esc(fmtG(r.salio)) : esc(fmtG(0))) + '</span></div>' +
          '<div class="reg-num"><span class="reg-cap">Caja</span><span class="reg-val mono ' + (r.caja >= 0 ? 'green' : 'red') + '">' + esc(fmtGS(r.caja)) + '</span></div>' +
        '</div></div>';
    });

    box.innerHTML = html;
    box.querySelector('.js-back').addEventListener('click', function () { go('inicio'); });
    box.querySelector('.js-goto-gastos').addEventListener('click', function () { go('gastos'); });
    box.querySelectorAll('[data-reg-month]').forEach(function (el) {
      el.addEventListener('click', function () { goRegMonth(el.getAttribute('data-reg-month')); });
    });
    wireFinanceCharts(box);
  }

  // ===== Detalle de un mes: facturación y cobros con cliente y fecha =====
  function monthDetail(ym) {
    var D = state.data;
    var cById = {};
    (D.clients || []).forEach(function (c) { cById[c.id] = c; });
    var facturado = [], cobrado = [];
    (D.jobs || []).forEach(function (j) {
      var jm = (j.date || '').slice(0, 7);
      var cname = (cById[j.clientId] || {}).name || 'Cliente eliminado';
      var desc = j.desc || j.category || 'Trabajo';
      var exists = !!cById[j.clientId];
      if (jm === ym) {
        facturado.push({ client: cname, clientId: exists ? j.clientId : '', desc: desc, date: j.date, amount: Number(j.price) || 0, credit: j.credit });
      }
      if (j.credit) {
        (j.payments || []).forEach(function (p) {
          if ((p.date || '').slice(0, 7) === ym) {
            cobrado.push({ client: cname, clientId: exists ? j.clientId : '', concept: (p.note || '').trim() || 'Pago', desc: desc, date: p.date, amount: Number(p.amount) || 0 });
          }
        });
      } else if (jm === ym) {
        cobrado.push({ client: cname, clientId: exists ? j.clientId : '', concept: 'Contado', desc: desc, date: j.date, amount: Number(j.price) || 0 });
      }
    });
    (D.sales || []).forEach(function (s) {
      var sm = (s.date || '').slice(0, 7);
      var cname = (cById[s.clientId] || {}).name || 'Cliente eliminado';
      var exists = !!cById[s.clientId];
      var desc = payDebtorLabel('sale', s);
      var total = saleTotal(s);
      if (sm === ym) {
        facturado.push({ client: cname, clientId: exists ? s.clientId : '', desc: desc, date: s.date, amount: total, credit: s.credit });
      }
      if (s.credit) {
        (s.payments || []).forEach(function (p) {
          if ((p.date || '').slice(0, 7) === ym) {
            cobrado.push({ client: cname, clientId: exists ? s.clientId : '', concept: (p.note || '').trim() || 'Pago', desc: desc, date: p.date, amount: Number(p.amount) || 0 });
          }
        });
      } else if (sm === ym) {
        cobrado.push({ client: cname, clientId: exists ? s.clientId : '', concept: 'Contado', desc: desc, date: s.date, amount: total });
      }
    });
    var devuelto = [];
    eachReturn(D, function (r, x) {
      if (r.type !== 'return' || (r.date || '').slice(0, 7) !== ym) return;
      var c = cById[x.clientId], p = productById(r.productId);
      var row = { client: c ? c.name : 'Cliente eliminado', clientId: c ? c.id : '', desc: 'Devolución: ' + (p ? p.name : 'producto'), date: r.date, back: true };
      facturado.push(Object.assign({ amount: -(Number(r.amount) || 0) }, row));
      if (Number(r.refund)) devuelto.push(Object.assign({ amount: Number(r.refund) }, row));
    });
    var byDate = function (a, b) { return (a.date || '') < (b.date || '') ? -1 : 1; };
    facturado.sort(byDate); cobrado.sort(byDate);
    return { facturado: facturado, cobrado: cobrado, devuelto: devuelto };
  }

  function renderRegMonth() {
    var box = document.getElementById('regmes-content');
    var ym = state.regMonth;
    var det = monthDetail(ym);
    var totF = det.facturado.reduce(function (a, x) { return a + x.amount; }, 0);
    var totC = det.cobrado.reduce(function (a, x) { return a + x.amount; }, 0);
    var gastosMes = (state.data.expenses || []).filter(function (e) { return (e.date || '').slice(0, 7) === ym; })
      .sort(function (a, b) { return (a.date || '') < (b.date || '') ? -1 : 1; });
    var mrow = monthlyStats().find(function (r) { return r.ym === ym; }) ||
      { gastos: 0, compras: 0, cogs: 0, mermas: 0, fallas: 0, devol: 0, salio: 0, caja: totC, bruto: totF, neto: totF };
    var totG = mrow.gastos;

    var html = '<div class="detail-header">' +
      '<button type="button" class="btn-white js-back"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>Volver</button>' +
      '<div class="spacer"></div></div>';

    html += '<div class="regd-head"><div class="regd-title">' + esc(monthName(ym) + ' ' + (ym || '').slice(0, 4)) + '</div>' +
      '<div class="regd-tots">' +
        '<div class="regd-tot"><span class="regd-tot-cap">Facturado</span><span class="regd-tot-val mono">' + esc(fmtG(totF)) + '</span></div>' +
        '<div class="regd-tot"><span class="regd-tot-cap">Cobrado</span><span class="regd-tot-val mono blue">' + esc(fmtG(totC)) + '</span></div>' +
        '<div class="regd-tot"><span class="regd-tot-cap">Salió (gastos + compras' + (mrow.devol ? ' + devoluciones' : '') + ')</span><span class="regd-tot-val mono red">' + (mrow.salio ? '− ' + esc(fmtG(mrow.salio)) : esc(fmtG(0))) + '</span></div>' +
        '<div class="regd-tot"><span class="regd-tot-cap">Caja</span><span class="regd-tot-val mono ' + (mrow.caja >= 0 ? 'green' : 'red') + '">' + esc(fmtGS(mrow.caja)) + '</span></div>' +
      '</div></div>';

    // resultado económico del mes
    html += '<div class="eco-card"><div class="eco-title">📊 Resultado económico del mes</div>' +
      '<div class="eco-row"><span>Ingresos facturados</span><span class="mono">' + esc(fmtG(totF)) + '</span></div>' +
      '<div class="eco-row"><span>− Costo de los productos vendidos</span><span class="mono red">− ' + esc(fmtG(mrow.cogs)) + '</span></div>' +
      '<div class="eco-row"><span>− Mermas</span><span class="mono red">' + esc(fmtGS(-mrow.mermas)) + '</span></div>' +
      (mrow.fallas ? '<div class="eco-row"><span>− Pérdida por garantía y fallados</span><span class="mono red">' + esc(fmtGS(-mrow.fallas)) + '</span></div>' : '') +
      '<div class="eco-row sub"><span>Margen bruto</span><span class="mono ' + (mrow.bruto >= 0 ? 'green' : 'red') + '">' + esc(fmtGS(mrow.bruto)) + '</span></div>' +
      '<div class="eco-row"><span>− Gastos operativos</span><span class="mono red">− ' + esc(fmtG(totG)) + '</span></div>' +
      '<div class="eco-row total"><span>Resultado neto</span><span class="mono ' + (mrow.neto >= 0 ? 'green' : 'red') + '">' + esc(fmtGS(mrow.neto)) + '</span></div></div>';

    // Facturación del mes (trabajos hechos ese mes)
    html += '<div class="panel"><div class="panel-label">Facturado · ' + det.facturado.length +
      (det.facturado.length === 1 ? ' trabajo' : ' trabajos') + '</div>';
    if (det.facturado.length) {
      html += '<div class="regd-list">' + det.facturado.map(function (x) {
        var chip = x.back ? 'Devolución' : x.credit ? 'Crédito' : 'Contado';
        var chipCls = x.back ? 'debe' : x.credit ? 'cred' : 'cont';
        var tap = x.clientId ? ' tap" data-open-client="' + esc(x.clientId) + '"' : '"';
        return '<div class="regd-row' + tap + '><div class="regd-main">' +
          '<div class="regd-name">' + esc(x.client) + '</div>' +
          '<div class="regd-sub">' + esc(x.desc + ' · ' + ddShort(x.date)) + '</div></div>' +
          '<div class="regd-right"><span class="regd-amt mono">' + esc(fmtGS(x.amount)) + '</span>' +
          '<span class="regd-chip ' + chipCls + '">' + chip + '</span></div></div>';
      }).join('') + '</div>';
    } else {
      html += '<div class="panel-empty">No hubo trabajos facturados este mes.</div>';
    }
    html += '</div>';

    // Cobros del mes (plata que entró ese mes)
    html += '<div class="panel"><div class="panel-label">Cobrado · ' + det.cobrado.length +
      (det.cobrado.length === 1 ? ' movimiento' : ' movimientos') + '</div>';
    if (det.cobrado.length) {
      html += '<div class="regd-list">' + det.cobrado.map(function (x) {
        var tap = x.clientId ? ' tap" data-open-client="' + esc(x.clientId) + '"' : '"';
        return '<div class="regd-row' + tap + '><div class="regd-main">' +
          '<div class="regd-name">' + esc(x.client) + '</div>' +
          '<div class="regd-sub">' + esc(x.concept + ' · ' + x.desc + ' · ' + ddShort(x.date)) + '</div></div>' +
          '<span class="regd-amt mono blue">' + esc(fmtG(x.amount)) + '</span></div>';
      }).join('') + '</div>';
    } else {
      html += '<div class="panel-empty">No entró dinero este mes.</div>';
    }
    html += '</div>';

    if (det.devuelto.length) {
      html += '<div class="panel"><div class="panel-label">Plata devuelta a clientes · ' + det.devuelto.length + '</div><div class="regd-list">' + det.devuelto.map(function (x) {
        return '<div class="regd-row' + (x.clientId ? ' tap" data-open-client="' + esc(x.clientId) + '"' : '"') + '><div class="regd-main"><div class="regd-name">' + esc(x.client) + '</div>' +
          '<div class="regd-sub">' + esc(x.desc + ' · ' + ddShort(x.date)) + '</div></div><span class="regd-amt mono red">− ' + esc(fmtG(x.amount)) + '</span></div>';
      }).join('') + '</div></div>';
    }

    // Gastos del mes
    html += '<div class="panel"><div class="panel-label">Gastos · ' + gastosMes.length +
      (gastosMes.length === 1 ? ' movimiento' : ' movimientos') + '</div>';
    if (gastosMes.length) {
      html += '<div class="regd-list">' + gastosMes.map(function (e) {
        var st = e.staffId ? staffById(e.staffId) : null;
        var sub = [e.subtype || '', st ? st.name : (e.staffId ? '(personal eliminado)' : ''), e.note || '']
          .filter(Boolean).join(' · ');
        return '<div class="regd-row tap" data-goto-gastos="1"><div class="regd-main">' +
          '<div class="regd-name">' + esc(e.category || 'Gasto') + '</div>' +
          '<div class="regd-sub">' + esc((sub ? sub + ' · ' : '') + ddShort(e.date)) + '</div></div>' +
          '<span class="regd-amt mono red">− ' + esc(fmtG(e.amount)) + '</span></div>';
      }).join('') + '</div>';
    } else {
      html += '<div class="panel-empty">No hubo gastos registrados este mes.</div>';
    }
    html += '</div>';

    // Compras de mercadería pagadas este mes (caja, no gasto)
    var comprasMes = [];
    (state.data.purchases || []).forEach(function (b) {
      var names = (b.items || []).map(function (it) {
        var p = productById(it.productId);
        return (p ? p.name : '(producto eliminado)') + ' × ' + it.qty;
      }).join(' · ');
      if ((b.paidDate || '').slice(0, 7) === ym && (Number(b.paidAmount) || 0)) {
        comprasMes.push({ date: b.paidDate, names: names, note: b.note, amount: Number(b.paidAmount) || 0, concept: b.type === 'import' ? 'Pago del pedido' : 'Compra local' });
      }
      if (b.status === 'received' && (b.receivedDate || '').slice(0, 7) === ym) {
        var rest = (Number(b.totalFinal) || 0) - (Number(b.paidAmount) || 0);
        if (rest) comprasMes.push({ date: b.receivedDate, names: names, note: b.note, amount: rest, concept: 'Flete / aduana al recibir' });
      }
    });
    comprasMes.sort(function (a, b) { return (a.date || '') < (b.date || '') ? -1 : 1; });
    if (comprasMes.length) {
      html += '<div class="panel"><div class="panel-label">Compras de mercadería · ' + comprasMes.length +
        (comprasMes.length === 1 ? ' pago' : ' pagos') + '</div><div class="regd-list">' +
        comprasMes.map(function (x) {
          return '<div class="regd-row"><div class="regd-main">' +
            '<div class="regd-name">' + esc(x.concept + (x.note ? ' · ' + x.note : '')) + '</div>' +
            '<div class="regd-sub">' + esc(x.names + ' · ' + ddShort(x.date)) + '</div></div>' +
            '<span class="regd-amt mono red">− ' + esc(fmtG(x.amount)) + '</span></div>';
        }).join('') + '</div>' +
        '<div class="set-hint" style="margin-top:8px;">La mercadería comprada no es un gasto: es inversión en stock. Su costo entra al resultado recién cuando se vende cada unidad.</div></div>';
    }

    box.innerHTML = html;
    box.querySelector('.js-back').addEventListener('click', function () { go('registro'); });
    box.querySelectorAll('[data-open-client]').forEach(function (el) {
      el.addEventListener('click', function () { goClient(el.getAttribute('data-open-client')); });
    });
    box.querySelectorAll('[data-goto-gastos]').forEach(function (el) {
      el.addEventListener('click', function () { go('gastos'); });
    });
  }

  // ===== Render: Gastos =====
  function renderGastos() {
    var box = document.getElementById('gastos-content');
    var exps = (state.data.expenses || []).slice()
      .sort(function (a, b) { return (a.date || '') < (b.date || '') ? 1 : -1; });
    var phEntries = [];
    exps.forEach(function (e) { (e.photos || []).forEach(function (p) { phEntries.push(p); }); });
    loadPhotos(phEntries);

    var html = '<div class="detail-header">' +
      '<button type="button" class="btn-white js-back"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>Volver</button>' +
      '<div class="spacer"></div>' +
      '<button type="button" class="btn-white js-goto-personal">Personales</button></div>';

    html += '<button type="button" class="btn-big-primary js-new-expense">+ Registrar gasto</button>';

    if (!exps.length) {
      html += '<div class="dashed-card">Todavía no registraste gastos. Cargá acá el combustible, los viáticos, los pagos al personal y todo lo que gasta el negocio — así el registro mensual muestra tu resultado real.</div>';
    } else {
      var lastMonth = null;
      exps.forEach(function (e) {
        var em = (e.date || '').slice(0, 7);
        if (em !== lastMonth) {
          var mTot = exps.reduce(function (a, x) { return a + ((x.date || '').slice(0, 7) === em ? (Number(x.amount) || 0) : 0); }, 0);
          html += '<div class="reg-year"><span class="reg-year-lbl">' + esc(monthName(em) + ' ' + em.slice(0, 4)) + '</span>' +
            '<span class="reg-year-nums">− ' + esc(fmtG(mTot)) + '</span></div>';
          lastMonth = em;
        }
        var st = e.staffId ? staffById(e.staffId) : null;
        var job = e.jobId ? (state.data.jobs || []).find(function (j) { return j.id === e.jobId; }) : null;
        var subBits = [
          e.subtype || '',
          st ? st.name : (e.staffId ? '(personal eliminado)' : ''),
          job ? 'por: ' + (job.desc || job.category) : '',
          e.note || ''
        ].filter(Boolean);
        var delLbl = state.confirmKey === 'delexp:' + e.id ? '¿?' : '✕';
        html += '<div class="exp-row">' +
          '<div class="exp-main">' +
          '<div class="exp-top"><span class="exp-chip">' + esc(e.category || 'Gasto') + '</span>' +
          '<span class="exp-date">' + esc(dd(e.date)) + '</span></div>' +
          (subBits.length ? '<div class="exp-note">' + esc(subBits.join(' · ')) + '</div>' : '') +
          ((e.photos || []).length ? '<div class="photo-grid mini">' + (e.photos || []).map(function (p, i) {
            var src = state.photoCache[p.id] || PIXEL;
            return '<img class="photo-thumb sm" alt="Comprobante" src="' + esc(src) + '" data-ph-open="exp:' + esc(e.id) + ':' + i + '">';
          }).join('') + '</div>' : '') +
          '</div>' +
          '<div class="exp-right"><span class="exp-amt mono">− ' + esc(fmtG(e.amount)) + '</span>' +
          '<div class="exp-actions">' +
          '<button type="button" class="pay-btn" data-exp-photo="' + esc(e.id) + '" aria-label="Agregar comprobante">📷</button>' +
          '<button type="button" class="pay-btn pay-edit" data-exp-edit="' + esc(e.id) + '" aria-label="Editar gasto">✎</button>' +
          '<button type="button" class="pay-btn pay-del" data-exp-del="' + esc(e.id) + '" aria-label="Borrar gasto">' + delLbl + '</button>' +
          '</div></div></div>';
      });
    }

    box.innerHTML = html;
    box.querySelector('.js-back').addEventListener('click', function () { go('registro'); });
    box.querySelector('.js-goto-personal').addEventListener('click', function () { go('personal'); });
    box.querySelector('.js-new-expense').addEventListener('click', function () { openExpenseModal(null); });
    box.querySelectorAll('[data-exp-edit]').forEach(function (el) {
      el.addEventListener('click', function () {
        var e = (state.data.expenses || []).find(function (x) { return x.id === el.getAttribute('data-exp-edit'); });
        if (e) openExpenseModal(e);
      });
    });
    box.querySelectorAll('[data-exp-del]').forEach(function (el) {
      el.addEventListener('click', function () {
        var id = el.getAttribute('data-exp-del');
        confirm2('delexp:' + id, function () { delExpense(id); });
      });
    });
    box.querySelectorAll('[data-exp-photo]').forEach(function (el) {
      el.addEventListener('click', function () {
        _photoTarget = { kind: 'exp', id: el.getAttribute('data-exp-photo') };
        photoInput.click();
      });
    });
    box.querySelectorAll('[data-ph-open]').forEach(function (el) {
      el.addEventListener('click', function () {
        var parts = el.getAttribute('data-ph-open').split(':');
        var owner = photoOwner(parts[0], parts[1]);
        if (owner) loadPhotos(owner.photos);
        if (!state.viewer) histPush();
        state.viewer = { kind: parts[0], id: parts[1], idx: Number(parts[2]) };
        render();
      });
    });
  }

  // ===== Render: Personales =====
  function renderPersonal() {
    var box = document.getElementById('personal-content');
    var staff = (state.data.staff || []).slice()
      .sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); });
    var paidBy = {};
    (state.data.expenses || []).forEach(function (e) {
      if (e.staffId) paidBy[e.staffId] = (paidBy[e.staffId] || 0) + (Number(e.amount) || 0);
    });

    var html = '<div class="detail-header">' +
      '<button type="button" class="btn-white js-back"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>Volver</button>' +
      '<div class="spacer"></div></div>';

    html += '<button type="button" class="btn-big-primary js-new-staff">+ Agregar personal</button>';

    if (!staff.length) {
      html += '<div class="dashed-card">Todavía no cargaste personales. Agregá a las personas que te ayudan en los trabajos para registrar cuánto le pagás a cada uno.</div>';
    } else {
      html += staff.map(function (s) {
        var meta = [s.phone || '', s.ci || ''].filter(Boolean).join(' · ');
        var delLbl = state.confirmKey === 'delstaff:' + s.id ? '¿Seguro?' : '✕';
        return '<div class="staff-row">' +
          '<div class="avatar">' + esc(initials(s.name)) + '</div>' +
          '<div class="staff-main"><div class="staff-name">' + esc(s.name) + '</div>' +
          '<div class="staff-sub">' + esc(meta || 'Sin datos de contacto') + (s.notes ? ' · ' + esc(s.notes) : '') + '</div>' +
          '<div class="staff-paid">Pagado en total: <span class="mono">' + esc(fmtG(paidBy[s.id] || 0)) + '</span></div></div>' +
          '<div class="exp-actions">' +
          '<button type="button" class="pay-btn pay-edit" data-staff-edit="' + esc(s.id) + '" aria-label="Editar personal">✎</button>' +
          '<button type="button" class="pay-btn pay-del" data-staff-del="' + esc(s.id) + '" aria-label="Borrar personal">' + delLbl + '</button>' +
          '</div></div>';
      }).join('');
    }

    box.innerHTML = html;
    box.querySelector('.js-back').addEventListener('click', function () { go('gastos'); });
    box.querySelector('.js-new-staff').addEventListener('click', function () { openStaffModal(null); });
    box.querySelectorAll('[data-staff-edit]').forEach(function (el) {
      el.addEventListener('click', function () {
        var s = (state.data.staff || []).find(function (x) { return x.id === el.getAttribute('data-staff-edit'); });
        if (s) openStaffModal(s);
      });
    });
    box.querySelectorAll('[data-staff-del]').forEach(function (el) {
      el.addEventListener('click', function () {
        var id = el.getAttribute('data-staff-del');
        confirm2('delstaff:' + id, function () { delStaff(id); });
      });
    });
  }

  // ===== Render: Stock =====
  // Búsqueda por nombre, marca, modelo, categoría o serie. Devuelve null si no
  // coincide, o el texto a mostrar cuando coincidió por un número de serie.
  function productMatch(p, q) {
    var sp = p.spec || {};
    if (!q || norm([p.name, p.category, sp.brand, sp.model, p.notes].join(' ')).indexOf(q) !== -1) return '';
    var hit = null;
    [state.data.sales, state.data.jobs].forEach(function (list) {
      (list || []).forEach(function (x) {
        (x.items || []).forEach(function (it, i) {
          if (it.productId !== p.id) return;
          (it.serials || []).concat(serialsNow(x, i)).forEach(function (n) {
            if (norm(n).indexOf(q) !== -1) hit = 'Serie ' + n + ': vendida a ' + clientName(x.clientId) + ' el ' + dd(x.date);
          });
        });
      });
    });
    return hit;
  }
  function productRowHtml(p, note) {
    var stock = Number(p.stock) || 0;
    var low = !p.archived && (Number(p.minStock) || 0) > 0 && stock <= (Number(p.minStock) || 0);
    var thumb = (p.photos || []).length ? (state.photoCache[p.photos[0].id] || PIXEL) : '';
    return '<button type="button" class="prod-row" data-product="' + esc(p.id) + '">' +
      (thumb ? '<img class="prod-thumb" alt="" src="' + esc(thumb) + '">' :
        '<div class="prod-thumb ph"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#8A97B0" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16v13H4z"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg></div>') +
      '<div class="prod-main"><div class="prod-name">' + esc(p.name) + '</div>' +
      '<div class="prod-sub"><span class="prod-cat">' + esc(p.category || 'Otro') + '</span>' +
      (p.price ? ' · venta ' + esc(fmtG(p.price)) : ' · sin precio de venta') + '</div>' + (typeof note === 'string' && note ? '<div class="prod-note">' + esc(note) + '</div>' : '') + '</div>' +
      '<div class="prod-right"><span class="prod-stock' + (low || stock < 0 ? ' low' : '') + '">' + Math.abs(stock) + '</span>' +
      '<span class="prod-stock-cap">' + (stock < 0 ? (stock < -1 ? 'faltan' : 'falta') : low ? 'stock bajo' : 'en stock') + '</span></div></button>';
  }
  function renderStock() {
    var box = document.getElementById('stock-content');
    var archP = (state.data.products || []).filter(function (p) { return p.archived; });
    var prods = activeProducts()
      .sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); });
    prods.forEach(function (p) { if ((p.photos || []).length) loadPhotos([p.photos[0]]); });
    var pend = pendingPurchases();
    var low = lowStockProducts();
    var html = '';

    if (low.length) {
      html += '<div class="lowstock-banner"><span>⚠ Stock bajo: ' +
        esc(low.map(function (p) { return p.name + ' (' + (p.stock < 0 ? (p.stock < -1 ? 'faltan ' : 'falta ') + -p.stock : Number(p.stock) || 0) + ')'; }).join(', ')) +
        '. Pedí a tiempo — la importación demora.</span></div>';
    }

    html += '<button type="button" class="reg-open js-goto-compras">' +
      '<span class="reg-open-main"><span class="reg-open-title">Compras' +
      (pend.length ? ' · ' + pend.length + ' en viaje' : '') + '</span>' +
      '<span class="reg-open-sub">Pedidos a China y compras locales</span></span>' +
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></button>';

    if ((state.data.sales || []).concat(state.data.jobs || []).some(function (x) { return (x.items || []).length; })) {
      html += '<button type="button" class="reg-open js-goto-salidas"><span class="reg-open-main"><span class="reg-open-title">Informe de salidas</span>' +
        '<span class="reg-open-sub">Qué se vendió, a quién y cuánto dejó</span></span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></button>';
    }
    var nFail = pendingFailed().length;
    if (failedUnits().length) {
      html += '<button type="button" class="reg-open js-goto-fallados"><span class="reg-open-main"><span class="reg-open-title">Fallados' + (nFail ? ' · ' + nFail + (nFail === 1 ? ' pendiente' : ' pendientes') : '') + '</span>' +
        '<span class="reg-open-sub">Unidades para reparar o descartar</span></span><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></button>';
    }
    if (prods.some(function (p) { return (Number(p.stock) || 0) > 0; })) {
      html += '<button type="button" class="btn-big-sale js-sell">🛒 Vender</button>';
    }
    html += '<button type="button" class="btn-big-primary js-new-product">+ Nuevo producto</button>';

    if (!prods.length) {
      html += '<div class="dashed-card">Todavía no hay productos en el catálogo. Cargá los que vas a traer para vender (motor, bomba, relé…) y después registrá la compra para que entre el stock.</div>';
    } else {
      var totVal = inventoryValue();
      html += '<div class="inv-line">Plata en stock (al costo): <span class="mono">' + esc(fmtG(totVal)) + '</span></div>';
    }
    if (prods.length + archP.length) {
      var cats = [];
      prods.forEach(function (p) { var c = p.category || 'Otro'; if (cats.indexOf(c) === -1) cats.push(c); });
      html += '<input type="search" id="stock-search" class="stock-search" autocomplete="off" placeholder="Buscar por nombre, marca o serie…" aria-label="Buscar producto" value="' + esc(state.stockQ || '') + '">';
      html += '<div class="chip-row" id="stock-chips"></div><div class="stack" id="stock-list"></div>';
    }

    box.innerHTML = html;
    var searchEl = document.getElementById('stock-search');
    var paintList = function () {
      var f = state.stockFilter || '';
      if (f === 'arch' && !archP.length) f = state.stockFilter = '';
      if (f.indexOf('cat:') === 0 && cats.indexOf(f.slice(4)) === -1) f = state.stockFilter = '';
      var none = prods.filter(function (p) { return (Number(p.stock) || 0) <= 0; });
      var chips = [['', 'Todos']].concat(cats.length > 1 ? cats.map(function (c) { return ['cat:' + c, c]; }) : []);
      if (low.length) chips.push(['low', 'Stock bajo · ' + low.length]);
      if (none.length) chips.push(['none', 'Sin stock · ' + none.length]);
      if (archP.length) chips.push(['arch', 'Archivados · ' + archP.length]);
      if (!chips.some(function (c) { return c[0] === f; })) f = state.stockFilter = '';
      var chipBox = document.getElementById('stock-chips');
      chipBox.innerHTML = chips.length > 1 ? chips.map(function (c) {
        return '<button type="button" class="cat-chip' + (f === c[0] ? ' active' : '') + (c[0] === 'arch' ? ' js-arch-products' : '') + '" data-sf="' + esc(c[0]) + '">' + esc(c[1]) + '</button>';
      }).join('') : '';
      chipBox.querySelectorAll('[data-sf]').forEach(function (el) {
        el.addEventListener('click', function () { state.stockFilter = el.getAttribute('data-sf'); paintList(); });
      });
      var q = norm((state.stockQ || '').trim());
      var list = f === 'arch' ? archP : f === 'low' ? low : f === 'none' ? none : f ? prods.filter(function (p) { return (p.category || 'Otro') === f.slice(4); }) : prods;
      var rows = list.map(function (p) { return { p: p, note: productMatch(p, q) }; }).filter(function (x) { return x.note !== null; });
      var listBox = document.getElementById('stock-list');
      listBox.innerHTML = rows.length ? rows.map(function (x) { return productRowHtml(x.p, x.note); }).join('')
        : '<div class="dashed-card">' + (q ? 'No encontré productos con «' + esc(state.stockQ.trim()) + '».' : 'No hay productos acá.') + '</div>';
      listBox.querySelectorAll('[data-product]').forEach(function (el) {
        el.addEventListener('click', function () { goProduct(el.getAttribute('data-product')); });
      });
    };
    if (searchEl) {
      searchEl.addEventListener('input', function () { state.stockQ = searchEl.value; paintList(); });
      paintList();
    }
    var comprasBtn = box.querySelector('.js-goto-compras');
    if (comprasBtn) comprasBtn.addEventListener('click', function () { go('compras'); });
    var salBtn = box.querySelector('.js-goto-salidas');
    if (salBtn) salBtn.addEventListener('click', function () { go('salidas'); });
    var fallBtn = box.querySelector('.js-goto-fallados');
    if (fallBtn) fallBtn.addEventListener('click', function () { go('fallados'); });
    box.querySelector('.js-new-product').addEventListener('click', function () { openProductModal(null); });
    var sellBtn = box.querySelector('.js-sell');
    if (sellBtn) sellBtn.addEventListener('click', function () { openSaleModal({}); });
  }

  // ===== Render: ficha de producto =====
  function statHtml(cap, val, cls) {
    return '<div class="prod-stat"><span class="prod-stat-cap">' + esc(cap) + '</span><span class="prod-stat-val ' + (cls || '') + '">' + esc(val) + '</span></div>';
  }
  function kvHtml(rows) {
    return '<div class="kv">' + rows.map(function (x) {
      return '<div class="kv-row"><span>' + esc(x[0]) + '</span><b class="' + (x[2] || '') + '">' + esc(x[1]) + '</b></div>';
    }).join('') + '</div>';
  }
  function unidades(n) { return n + (Math.abs(n) === 1 ? ' unidad' : ' unidades'); }
  // atributos para abrir el cliente al tocar (si todavía existe)
  function openCliAttr(cid) {
    return state.data.clients.some(function (c) { return c.id === cid; }) ? ' data-pcli="' + esc(cid) + '"' : ' disabled';
  }
  function diffNoteHtml(mv) {
    if (!mv.diff) return '';
    return '<div class="diff-note">⚠ Diferencia sin registro: ' + esc((mv.diff > 0 ? 'hay ' : 'faltan ') + unidades(Math.abs(mv.diff)) +
      (mv.diff > 0 ? ' en stock sin una entrada que lo explique.' : ' según lo registrado.')) + '</div>';
  }
  function prodResumenHtml(p, mv) {
    var stock = Number(p.stock) || 0;
    var html = '<div class="prod-stats prod-stats-3">' +
      statHtml('Entraron', String(mv.entered)) + statHtml('Salieron', String(mv.out), 'blue') + statHtml('Mermas', String(mv.lost), mv.lost ? 'red' : '') +
      statHtml(stock < 0 ? 'Faltan' : 'En stock', String(Math.abs(stock)), stock <= 0 ? 'red' : '') + statHtml('En viaje', String(mv.transit)) + statHtml('Al costo', mill(Math.max(0, stock) * (Number(p.cost) || 0))) + '</div>';
    if (mv.back || mv.swaps || mv.failed) html = html.replace(/<\/div>$/, statHtml('Devueltas', String(mv.back)) + statHtml('Cambios', String(mv.swaps)) + statHtml('Fallados', String(mv.failed), mv.failed ? 'red' : '') + '</div>');
    html += diffNoteHtml(mv);

    html += '<div class="panel"><div class="panel-label">Resultado de lo vendido</div>';
    if (mv.sales.length) {
      html += kvHtml([
        ['Vendido', fmtG(mv.revenue), 'blue'],
        ['Costo', '− ' + fmtG(mv.costOut)],
        ['Ganancia' + (mv.est ? ' estimada' : ''), fmtGS(mv.profit) + ' · ' + mv.margin + '%', mv.profit < 0 ? 'red' : 'green']
      ]);
      if (mv.failLoss) html += '<div class="kv">' + '<div class="kv-row"><span>Pérdida por garantía y fallados</span><b class="red">' + esc(fmtGS(-mv.failLoss)) + '</b></div></div>';
      if (mv.noCost) html += '<div class="diff-note in">⚠ ' + esc(unidades(mv.noCost)) + ' sin costo cargado: la ganancia real es menor.</div>';
      html += '<div class="kv-foot">La ganancia no incluye mano de obra, gastos, mermas ni fallados.</div>';
    } else html += '<div class="panel-empty">Todavía no vendiste este producto.</div>';
    html += '</div>';

    var rows = [['Público', p.price ? fmtG(p.price) : '—'], ['Revendedor', p.resale ? fmtG(p.resale) : '—'], ['Mínimo', p.minPrice ? fmtG(p.minPrice) : '—']];
    if (mv.sales.length) rows = rows.concat([
      ['Último vendido', fmtG(mv.last.price)], ['Promedio vendido', fmtG(mv.avg)],
      ['Más alto', fmtG(mv.max)], ['Más bajo', fmtG(mv.min), p.minPrice && mv.min < p.minPrice ? 'red' : '']
    ]);
    if (mv.discount) rows.push(['Descuentos dados', fmtG(mv.discount)]);
    html += '<div class="panel"><div class="panel-label">Precios por unidad</div>' + kvHtml(rows) + '</div>';

    var crows = [['Costo promedio' + (p.costEst ? ' (estimado)' : ''), p.cost ? fmtG(p.cost) : '—'], ['Garantía', p.warranty ? p.warranty + (p.warranty === 1 ? ' mes' : ' meses') : 'Sin garantía']];
    if (mv.lastBuy) crows.push(['Última compra', dd(mv.lastBuy.date) + ' · ' + fmtG(mv.lastBuy.cost)]);
    if (mv.last) crows.push(['Última venta', dd(mv.last.date) + ' · ' + fmtG(mv.last.price)]);
    html += '<div class="panel"><div class="panel-label">Costo, garantía y fechas</div>' + kvHtml(crows) + '</div>';

    var actives = mv.sales.filter(function (x) { return x.warranty && x.warranty.active && x.back < x.qty; })
      .sort(function (a, b) { return a.warranty.until < b.warranty.until ? -1 : 1; });
    if (actives.length) {
      html += '<div class="panel"><div class="panel-label">🛡 Garantías vigentes · ' + actives.reduce(function (a, x) { return a + x.qty - x.back; }, 0) + '</div><div class="regd-list">' +
        actives.map(function (x) {
          return '<button type="button" class="regd-row tap mv-row"' + openCliAttr(x.clientId) + '><span class="regd-main">' +
            '<span class="regd-name">' + esc(clientName(x.clientId) + (x.qty > 1 ? ' × ' + x.qty : '')) + '</span>' +
            '<span class="regd-sub">' + esc('Vendido ' + dd(x.date)) + '</span></span>' +
            '<span class="warranty-chip ok" style="margin:0;">hasta ' + esc(dd(x.warranty.until)) + '</span></button>';
        }).join('') + '</div></div>';
    }

    var specs = specRows(p);
    html += '<div class="panel"><div class="panel-label">Ficha técnica</div>' +
      (specs.length ? kvHtml(specs) : '<div class="panel-empty">Sin datos. Se cargan con «Editar».</div>') + '</div>';

    html += '<div class="info-card"><div class="job-detail-label">Fotos</div><div class="photo-grid">';
    (p.photos || []).forEach(function (ph, i) {
      var src = state.photoCache[ph.id] || PIXEL;
      html += '<img class="photo-thumb" alt="Foto del producto" src="' + esc(src) + '" data-ph-open="prod:' + esc(p.id) + ':' + i + '">';
    });
    html += '<div class="photo-add" data-ph-add="prod:' + esc(p.id) + '">' +
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.2"/></svg>' +
      '<span>Agregar</span></div></div></div>';
    return html + '<button type="button" class="btn-ghost-danger btn-full js-adjust">Ajustar stock (rotura, stock inicial o conteo)</button>';
  }
  function prodSalidasHtml(mv) {
    if (!mv.sales.length) return '<div class="dashed-card">Todavía no vendiste este producto.</div>';
    var by = {}, ids = [];
    mv.sales.forEach(function (m) {
      if (!by[m.clientId]) { by[m.clientId] = { qty: 0, total: 0, profit: 0 }; ids.push(m.clientId); }
      var c = by[m.clientId];
      c.qty += m.qty - m.back; c.total += m.net; c.profit += m.profit;
    });
    ids.sort(function (a, b) { return by[b].qty - by[a].qty || by[b].total - by[a].total; });
    var html = '<div class="panel"><div class="panel-label">Quién lo compró · ' + ids.length + '</div><div class="regd-list">' +
      ids.map(function (cid) {
        var c = by[cid];
        return '<button type="button" class="regd-row tap mv-row"' + openCliAttr(cid) + '><span class="regd-main">' +
          '<span class="regd-name">' + esc(clientName(cid)) + '</span>' +
          '<span class="regd-sub">' + esc(unidades(c.qty) + ' · ganancia ' + fmtGS(c.profit)) + '</span></span>' +
          '<span class="regd-amt mono blue">' + esc(fmtG(c.total)) + '</span></button>';
      }).join('') + '</div></div>';

    html += '<div class="section-label">Salidas por fecha</div>';
    html += mv.sales.slice().reverse().map(function (m) {
      var chips = '<span class="regd-chip ' + (m.credit ? 'cred">Crédito' : 'cont">Contado') + '</span>';
      if (m.installed) chips += '<span class="regd-chip inst">🔧 Instalado</span>';
      if (m.resale) chips += '<span class="regd-chip inst">Revendedor</span>';
      if (m.below) chips += '<span class="regd-chip debe">Debajo del mínimo</span>';
      if (m.back) chips += '<span class="regd-chip debe">' + esc((m.back >= m.qty ? 'Devuelto' : 'Devolvió ' + m.back) + ' · − ' + fmtG(m.retAmount)) + '</span>';
      if (m.swaps) chips += '<span class="regd-chip inst">🔁 ' + (m.swaps > 1 ? m.swaps + ' cambios' : 'Cambio') + ' por garantía</span>';
      if (m.debt > 0) chips += '<span class="regd-chip debe">' + esc((m.whole ? 'Debe ' : m.via === 'job' ? 'Trabajo entero: debe ' : 'Venta entera: debe ') + fmtG(m.debt)) + '</span>';
      else if (m.credit) chips += '<span class="regd-chip cont">Pagado</span>';
      return '<button type="button" class="out-card"' + openCliAttr(m.clientId) + '>' +
        '<span class="out-top"><b>' + esc(clientName(m.clientId)) + '</b><span>' + esc(dd(m.date)) + '</span></span>' +
        '<span class="out-line">' + esc((m.via === 'job' ? 'En trabajo' + (m.desc ? ': ' + m.desc : '') : 'Venta directa')) + '</span>' +
        '<span class="out-nums">' +
        '<span><i>Precio</i>' + esc((m.qty > 1 ? m.qty + ' × ' : '') + fmtG(m.price)) + '</span>' +
        '<span><i>Costo</i>' + esc(m.cost ? (m.qty > 1 ? m.qty + ' × ' : '') + fmtG(m.cost) : 'sin cargar') + '</span>' +
        '<span><i>Lista</i>' + esc(m.list ? fmtG(m.list) : '—') + '</span>' +
        '<span><i>Descuento</i>' + esc(!m.list ? '—' : m.discount ? fmtG(m.discount) + ' (' + Math.round((m.list - m.price) / m.list * 100) + '%)' : 'Sin descuento') + '</span>' +
        '<span><i>Total</i><b class="blue">' + esc(fmtG(m.total)) + '</b></span>' +
        '<span><i>Ganancia' + (m.est ? ' estimada' : '') + '</i><b class="' + (m.profit < 0 ? 'red' : 'green') + '">' + esc(m.cost ? fmtGS(m.profit) : '—') + '</b></span></span>' +
        (m.serials.length ? '<span class="out-line">' + esc((m.serials.length > 1 ? 'Series: ' : 'Serie: ') + m.serials.join(', ')) + '</span>' : '') +
        '<span class="out-chips">' + chips + '</span>' +
        (m.warranty && m.back < m.qty ? '<span class="warranty-chip ' + (m.warranty.active ? 'ok">🛡 Garantía hasta ' : 'off">Garantía vencida el ') + esc(dd(m.warranty.until)) + '</span>' : '') +
        '</button>';
    }).join('');
    return html;
  }
  function prodMovsHtml(mv) {
    if (!mv.moves.length && !mv.diff) return '<div class="dashed-card">Sin movimientos todavía. El stock entra con las compras.</div>';
    var html = '<div class="panel"><div class="panel-label">Entradas y salidas</div>' +
      '<div class="mv-head"><span>Motivo</span><span>Cant.</span><span>Saldo</span></div><div class="regd-list">';
    html += mv.moves.slice().reverse().map(function (m) {
      var name, sub;
      if (m.kind === 'buy') {
        name = m.type === 'import' ? 'Importación' : 'Compra local';
        sub = 'Costo ' + fmtG(m.cost) + ' c/u';
      } else if (m.kind === 'sale') {
        name = clientName(m.clientId);
        sub = (m.via === 'job' ? 'Trabajo' : 'Venta') + ' · ' + fmtG(m.price) + ' c/u';
      } else if (m.kind !== 'adjust') {
        name = m.kind === 'swap' ? 'Cambio por garantía' : m.kind === 'back' ? 'Devolución' + (m.delta ? '' : ' (a Fallados)') : 'Fallado reparado';
        sub = clientName(m.clientId) + (m.reason ? ' · ' + m.reason : '');
      } else {
        name = m.atype === 'initial' ? 'Stock inicial' : m.atype === 'count' ? (m.delta > 0 ? 'Conteo: sobraban' : 'Conteo: faltaban') : 'Rotura o pérdida';
        sub = (m.atype === 'initial' ? 'Costo ' + fmtG(m.cost) + ' c/u' + (m.est ? ' (estimado)' : '') : '') + (m.reason ? (m.atype === 'initial' ? ' · ' : '') + m.reason : '');
      }
      var inner = '<span class="regd-main"><span class="regd-name">' + esc(name) + '</span>' +
        '<span class="regd-sub">' + esc(dd(m.date) + (sub ? ' · ' + sub : '')) + '</span></span>' +
        '<span class="mv-qty ' + (m.delta > 0 ? 'in' : m.delta ? 'out' : '') + '">' + (m.delta > 0 ? '+' + m.qty : m.delta ? '−' + m.qty : '0') + '</span>' +
        '<span class="mv-bal' + (m.balance < 0 ? ' red' : '') + '">' + String(m.balance).replace('-', '−') + '</span>';
      return m.clientId ? '<button type="button" class="regd-row tap mv-row"' + openCliAttr(m.clientId) + '>' + inner + '</button>'
        : '<div class="regd-row mv-row">' + inner + '</div>' + (m.kind === 'adjust' && m.id ? '<button type="button" class="mv-undo" data-adj-del="' + esc(m.id) + '">' + (state.confirmKey === 'deladj:' + m.id ? '¿Seguro? Tocá otra vez' : 'Borrar este ajuste') + '</button>' : '');
    }).join('');
    if (mv.diff) {
      html += '<div class="regd-row mv-row"><span class="regd-main"><span class="regd-name">Diferencia sin registro</span>' +
        '<span class="regd-sub">Antes del primer movimiento</span></span>' +
        '<span class="mv-qty warn">' + (mv.diff > 0 ? '+' : '−') + Math.abs(mv.diff) + '</span><span class="mv-bal">' + String(mv.diff).replace('-', '−') + '</span></div>';
    }
    html += '</div></div>';
    if (mv.transit) html += '<div class="arch-note">Además hay ' + esc(unidades(mv.transit)) + ' en viaje: se suman cuando lleguen.</div>';
    return html;
  }
  function renderProducto() {
    var box = document.getElementById('producto-content');
    var p = productById(state.productId);
    if (!p) { go('stock'); return; }
    loadPhotos(p.photos);
    var stock = Number(p.stock) || 0;
    var low = !p.archived && (Number(p.minStock) || 0) > 0 && stock <= (Number(p.minStock) || 0);
    var delLabel = state.confirmKey === 'delprod:' + p.id ? '¿Seguro? Tocá otra vez' : (productHasHistory(p.id) ? 'Archivar' : 'Eliminar');

    var html = '<div class="detail-header">' +
      '<button type="button" class="btn-white js-back"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>Volver</button>' +
      '<div class="spacer"></div>' +
      '<button type="button" class="btn-white js-edit-product">Editar</button>' +
      (p.archived ? '<button type="button" class="btn-white js-unarch-product">Recuperar</button>'
        : '<button type="button" class="btn-danger-outline js-del-product">' + esc(delLabel) + '</button>') + '</div>';
    if (p.archived) html += '<div class="arch-note">Producto archivado: no aparece en Stock ni al vender, pero su historial se conserva.</div>';

    var mv = productMovements(p.id);
    var tab = state.prodTab || 'resumen';
    html += '<div class="info-card"><div class="info-card-top">' +
      '<div class="info-main"><div class="info-name">' + esc(p.name) + '</div>' +
      '<div class="info-meta"><span class="prod-cat">' + esc(p.category || 'Otro') + '</span></div></div>' +
      '<div class="prod-right"><div class="prod-stock' + (low || stock <= 0 ? ' low' : '') + '">' + Math.abs(stock) + '</div><div class="prod-stock-cap">' + (stock < 0 ? (stock < -1 ? 'faltan' : 'falta') : 'en stock') + '</div></div></div>' +
      ((p.notes || '').trim() ? '<div class="notes-box">' + esc(p.notes) + '</div>' : '') + '</div>';
    if (low) html += '<div class="lowstock-banner"><span>⚠ Stock bajo (avisar cuando queden ≤ ' + esc(String(p.minStock)) + ').</span></div>';

    if (stock > 0) html += '<button type="button" class="btn-big-sale js-sell-product">🛒 Vender este producto</button>';

    html += '<div class="segmented seg-3" role="tablist">' +
      [['resumen', 'Resumen'], ['salidas', 'Salidas · ' + mv.out], ['movs', 'Movimientos']].map(function (t) {
        return '<div role="tab" tabindex="0" aria-selected="' + (tab === t[0]) + '" class="' + (tab === t[0] ? 'active' : '') + '" data-ptab="' + t[0] + '">' + esc(t[1]) + '</div>';
      }).join('') + '</div>';
    html += tab === 'salidas' ? prodSalidasHtml(mv) : tab === 'movs' ? prodMovsHtml(mv) : prodResumenHtml(p, mv);

    box.innerHTML = html;
    box.querySelector('.js-back').addEventListener('click', function () { go(state.prodFrom ? state.prodFrom.view : 'stock'); });
    box.querySelector('.js-edit-product').addEventListener('click', function () { openProductModal(p); });
    var delPrBtn = box.querySelector('.js-del-product');
    if (delPrBtn) delPrBtn.addEventListener('click', function () {
      confirm2('delprod:' + p.id, function () {
        if (productHasHistory(p.id)) archiveProduct(p.id); else delProduct(p.id);
      });
    });
    var unarchPr = box.querySelector('.js-unarch-product');
    if (unarchPr) unarchPr.addEventListener('click', function () {
      setProductArchived(p.id, false);
      toast('Producto recuperado.');
    });
    var adjBtn = box.querySelector('.js-adjust');
    if (adjBtn) adjBtn.addEventListener('click', function () { openAdjustModal(p.id); });
    box.querySelectorAll('[data-ptab]').forEach(function (el) {
      var pick = function () { state.prodTab = el.getAttribute('data-ptab'); state.confirmKey = null; render(); };
      el.addEventListener('click', pick);
      el.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
    });
    box.querySelectorAll('[data-adj-del]').forEach(function (el) {
      var id = el.getAttribute('data-adj-del');
      el.addEventListener('click', function () { confirm2('deladj:' + id, function () { delAdjust(p.id, id); }); });
    });
    box.querySelectorAll('[data-pcli]').forEach(function (el) {
      el.addEventListener('click', function () { goClient(el.getAttribute('data-pcli'), { view: 'producto' }); });
    });
    var sellBtn = box.querySelector('.js-sell-product');
    if (sellBtn) sellBtn.addEventListener('click', function () { openSaleModal({ productId: p.id }); });
    box.querySelectorAll('[data-ph-add]').forEach(function (el) {
      el.addEventListener('click', function () {
        var parts = el.getAttribute('data-ph-add').split(':');
        _photoTarget = { kind: parts[0], id: parts[1] };
        photoInput.click();
      });
    });
    box.querySelectorAll('[data-ph-open]').forEach(function (el) {
      el.addEventListener('click', function () {
        var parts = el.getAttribute('data-ph-open').split(':');
        var owner = photoOwner(parts[0], parts[1]);
        if (owner) loadPhotos(owner.photos);
        if (!state.viewer) histPush();
        state.viewer = { kind: parts[0], id: parts[1], idx: Number(parts[2]) };
        render();
      });
    });
  }

  // ===== Informe de salidas =====
  var OUT_PERIODS = [['mes', 'Este mes'], ['mesp', 'Mes pasado'], ['anio', 'Este año'], ['todo', 'Todo']];
  function outRange(k) {
    var ym = todayIso().slice(0, 7);
    return k === 'mes' ? ym : k === 'mesp' ? ymAdd(ym, -1) : k === 'anio' ? ym.slice(0, 4) : '';
  }
  // Junta productMovements() de todos los productos. Las devoluciones cuentan en su
  // propia fecha, igual que en Finanzas: así el costo coincide con esa pantalla.
  function salesReport(period, cat) {
    var pre = outRange(period), inR = function (date) { return !pre || (date || '').indexOf(pre) === 0; };
    var ids = {}, R = { units: 0, back: 0, revenue: 0, cost: 0, discount: 0, loss: 0, noCost: 0, est: false, rows: [], prods: [], clients: [] }, cl = {};
    state.data.products.forEach(function (p) { ids[p.id] = p; });
    [state.data.sales, state.data.jobs].forEach(function (l) { l.forEach(function (x) { (x.items || []).forEach(function (it) { if (!ids[it.productId]) ids[it.productId] = null; }); }); });
    Object.keys(ids).forEach(function (id) {
      var p = ids[id];
      if (cat && ((p && p.category) || 'Otro') !== cat) return;
      var mv = productMovements(id), P = { id: p ? id : '', name: p ? p.name : '(producto eliminado)', units: 0, revenue: 0, cost: 0 };
      var add = function (cid, units, rev, cost) {
        P.units += units; P.revenue += rev; P.cost += cost;
        if (!cl[cid]) cl[cid] = { id: cid, name: clientName(cid), units: 0, revenue: 0, cost: 0 };
        cl[cid].units += units; cl[cid].revenue += rev; cl[cid].cost += cost;
      };
      var used = false;
      mv.sales.forEach(function (m) {
        if (!inR(m.date)) return;
        used = true;
        add(m.clientId, m.qty, m.total, m.qty * m.cost);
        R.units += m.qty; R.discount += m.discount;
        if (!m.cost) R.noCost += m.qty;
        if (m.est) R.est = true;
        R.rows.push({ m: m, name: P.name });
      });
      mv.rets.forEach(function (r) {
        if (!inR(r.date)) return;
        used = true;
        add(r.clientId, -1, -r.amount, -r.cost);
        R.back++;
      });
      mv.losses.forEach(function (l) { if (inR(l.date)) R.loss += l.amount; });
      if (used) R.prods.push(P);
      R.revenue += P.revenue; R.cost += P.cost;
    });
    R.profit = R.revenue - R.cost;
    R.margin = R.revenue > 0 ? Math.round(R.profit / R.revenue * 100) : 0;
    R.clients = Object.keys(cl).map(function (k) { return cl[k]; });
    var rank = function (a, b) { return b.units - a.units || b.revenue - a.revenue; };
    R.prods.sort(rank);
    R.clients.sort(function (a, b) { return b.revenue - a.revenue; });
    R.rows.sort(function (a, b) { return a.m.date < b.m.date ? 1 : a.m.date > b.m.date ? -1 : 0; });
    R.title = OUT_PERIODS.find(function (x) { return x[0] === period; })[1] + (cat ? ' · ' + cat : '');
    if (period === 'mes' || period === 'mesp') R.title = monthName(pre) + ' ' + pre.slice(0, 4) + (cat ? ' · ' + cat : '');
    if (period === 'anio') R.title = 'Año ' + pre + (cat ? ' · ' + cat : '');
    if (period === 'todo') R.title = 'Todo el historial' + (cat ? ' · ' + cat : '');
    return R;
  }
  var REPORT_NOTE = 'Ganancia de los productos, sin mano de obra, gastos, mermas ni fallados.';
  function reportTotals(R) {
    var t = [['Unidades vendidas', String(R.units)]];
    if (R.back) t.push(['Devueltas', String(R.back)]);
    t.push(['Vendido', fmtGS(R.revenue)], ['Costo', fmtGS(R.cost)], ['Ganancia' + (R.est ? ' estimada' : ''), fmtGS(R.profit) + ' · ' + R.margin + '%']);
    if (R.discount) t.push(['Descuentos dados', fmtG(R.discount)]);
    if (R.loss) t.push(['Pérdida por garantía y fallados', fmtGS(R.loss)]);
    return t;
  }
  function reportText(R) {
    var L = ['*JGM SERVICIOS — Salidas*', R.title, ''];
    reportTotals(R).forEach(function (x) { L.push(x[0] + ': ' + x[1]); });
    if (R.prods.length) { L.push('', '*Productos*'); R.prods.forEach(function (p) { L.push('• ' + p.name + ': ' + unidades(p.units) + ' · ' + fmtGS(p.revenue)); }); }
    if (R.clients.length) { L.push('', '*Clientes*'); R.clients.slice(0, 15).forEach(function (c) { L.push('• ' + c.name + ': ' + unidades(c.units) + ' · ' + fmtGS(c.revenue)); }); }
    if (R.clients.length > 15) L.push('…y ' + (R.clients.length - 15) + ' más');
    return L.concat('', REPORT_NOTE).join('\n');
  }
  function reportPdf(R, logo) {
    var doc = newPdf(logo), X = PDF_M;
    pdfHead(doc, 'Informe de salidas', [R.title, 'Hecho el ' + dd(todayIso())]);
    reportTotals(R).forEach(function (t) {
      doc.text(X, doc.y, t[0], { size: 10.5 });
      doc.text(330, doc.y, t[1], { size: 10.5, bold: true, align: 'right' });
      doc.y += 16;
    });
    doc.text(X, doc.y + 2, REPORT_NOTE, { size: 8.5, color: '#55607C' });
    doc.y += 30;
    var block = function (title, cols, rows) {
      if (!rows.length) return;
      doc.need(80);
      doc.text(X, doc.y, title, { size: 12, bold: true });
      doc.y += 20;
      pdfTable(doc, cols, rows);
      doc.y += 16;
    };
    var cols = function (t) { return [{ t: t, x: X, w: 215 }, { t: 'Unid.', x: 255, w: 40, right: true }, { t: 'Vendido', x: 295, w: 90, right: true }, { t: 'Costo', x: 385, w: 85, right: true }, { t: 'Ganancia', x: 470, w: 85, right: true }]; };
    var row = function (p) { return [p.name, String(p.units), fmtGS(p.revenue), fmtGS(p.cost), fmtGS(p.revenue - p.cost)]; };
    block('Por producto', cols('Producto'), R.prods.map(row));
    block('Por cliente', cols('Cliente'), R.clients.map(row));
    block('Salidas', [{ t: 'Fecha', x: X, w: 62 }, { t: 'Cliente y producto', x: 102, w: 198 }, { t: 'Cant.', x: 300, w: 35, right: true }, { t: 'Precio', x: 335, w: 75, right: true }, { t: 'Costo', x: 410, w: 72, right: true }, { t: 'Ganancia', x: 482, w: 73, right: true }],
      R.rows.map(function (x) {
        var m = x.m;
        return [dd(m.date), { t: clientName(m.clientId), bold: true, sub: [x.name + (m.serials.length ? ' · serie ' + m.serials.join(', ') : ''), [m.installed ? 'Instalado' : '', m.resale ? 'Revendedor' : '', m.below ? 'Debajo del mínimo' : '', m.back ? 'Devolvió ' + m.back : ''].filter(Boolean).join(' · ')].filter(Boolean) },
          String(m.qty), fmtG(m.price), fmtG(m.cost), fmtGS(m.qty * (m.price - m.cost))];
      }));
    return doc.blob(pdfFoot('Informe interno de JGM SERVICIOS. Tiene costos y ganancia: no compartir con clientes.'));
  }
  function renderSalidas() {
    var box = document.getElementById('salidas-content');
    var per = state.outPeriod || 'mes', cat = state.outCat || '';
    var cats = [];
    state.data.products.forEach(function (p) { var c = p.category || 'Otro'; if (cats.indexOf(c) === -1) cats.push(c); });
    if (cat && cats.indexOf(cat) === -1) cat = state.outCat = '';
    var R = salesReport(per, cat);
    var chip = function (attr, v, label, on) { return '<button type="button" class="cat-chip' + (on ? ' active' : '') + '" ' + attr + '="' + esc(v) + '">' + esc(label) + '</button>'; };
    var html = '<div class="detail-header"><button type="button" class="btn-white js-back">‹ Volver</button><div class="spacer"></div></div>' +
      '<div class="chip-row">' + OUT_PERIODS.map(function (x) { return chip('data-op', x[0], x[1], per === x[0]); }).join('') + '</div>';
    if (cats.length > 1) html += '<div class="chip-row">' + chip('data-oc', '', 'Todas las categorías', !cat) + cats.sort().map(function (c) { return chip('data-oc', c, c, cat === c); }).join('') + '</div>';
    if (!R.rows.length && !R.back && !R.loss) {
      html += '<div class="dashed-card">No hubo salidas en este período.</div>';
    } else {
      html += '<div class="panel"><div class="panel-label">' + esc(R.title) + '</div>' + kvHtml(reportTotals(R).map(function (x) {
        return x[0].indexOf('Ganancia') === 0 ? [x[0], x[1], R.profit < 0 ? 'red' : 'green'] : x[0] === 'Vendido' ? [x[0], x[1], 'blue'] : x;
      })) + (R.noCost ? '<div class="diff-note in">⚠ ' + esc(unidades(R.noCost)) + ' sin costo cargado: la ganancia real es menor.</div>' : '') +
        '<div class="kv-foot">' + esc(REPORT_NOTE) + '</div></div>';
      html += '<div class="share-row"><button type="button" class="btn-white js-out-pdf">📄 PDF</button><button type="button" class="btn-white js-out-text">Texto por WhatsApp</button></div>';
      var rankHtml = function (label, list, attr) {
        return '<div class="panel"><div class="panel-label">' + label + '</div><div class="regd-list">' + list.slice(0, 10).map(function (x, i) {
          return '<button type="button" class="regd-row tap mv-row"' + (x.id && (attr !== 'data-ocli' || state.data.clients.some(function (c) { return c.id === x.id; })) ? ' ' + attr + '="' + esc(x.id) + '"' : ' disabled') + '><span class="rank-n">' + (i + 1) + '</span><span class="regd-main"><span class="regd-name">' + esc(x.name) + '</span>' +
            '<span class="regd-sub">' + esc(unidades(x.units) + ' · ganancia ' + fmtGS(x.revenue - x.cost)) + '</span></span><span class="regd-amt mono blue">' + esc(fmtGS(x.revenue)) + '</span></button>';
        }).join('') + '</div>' + (list.length > 10 ? '<div class="kv-foot">Están los 10 primeros. El PDF trae todos.</div>' : '') + '</div>';
      };
      html += rankHtml('Productos que más salieron', R.prods, 'data-oprod') + rankHtml('Clientes que más compraron', R.clients, 'data-ocli');
      var max = state.outAll ? R.rows.length : 30;
      if (R.rows.length) {
        html += '<div class="panel"><div class="panel-label">Salidas · ' + R.rows.length + '</div><div class="regd-list">' + R.rows.slice(0, max).map(function (x) {
          var m = x.m;
          return '<button type="button" class="regd-row tap mv-row"' + (state.data.clients.some(function (c) { return c.id === m.clientId; }) ? ' data-ocli="' + esc(m.clientId) + '"' : ' disabled') + '><span class="regd-main"><span class="regd-name">' + esc(clientName(m.clientId)) + '</span>' +
            '<span class="regd-sub">' + esc(dd(m.date) + ' · ' + (m.qty > 1 ? m.qty + ' × ' : '') + x.name) + '</span></span><span class="regd-amt mono blue">' + esc(fmtG(m.total)) + '</span></button>';
        }).join('') + '</div>' + (R.rows.length > max ? '<button type="button" class="btn-white arch-toggle js-out-all">Ver todas · ' + R.rows.length + '</button>' : '') + '</div>';
      }
    }
    box.innerHTML = html;
    var on = function (sel, fn) { box.querySelectorAll(sel).forEach(function (el) { el.addEventListener('click', function () { fn(el); }); }); };
    on('.js-back', function () { go('stock'); });
    on('[data-op]', function (el) { state.outPeriod = el.getAttribute('data-op'); state.outAll = false; render(); });
    on('[data-oc]', function (el) { state.outCat = el.getAttribute('data-oc'); state.outAll = false; render(); });
    on('.js-out-all', function () { state.outAll = true; render(); });
    on('[data-oprod]', function (el) { goProduct(el.getAttribute('data-oprod'), 'salidas', { view: 'salidas' }); });
    on('[data-ocli]', function (el) { goClient(el.getAttribute('data-ocli'), { view: 'salidas' }); });
    on('.js-out-text', function () { shareText('Informe de salidas', reportText(R)); });
    on('.js-out-pdf', function () {
      pdfLogo().then(function (logo) { return shareFile(reportPdf(R, logo), 'informe-salidas-' + fileSlug(R.title) + '.pdf', 'Informe de salidas — JGM SERVICIOS'); })
        .then(function (ok) { if (ok) toast('Informe listo.'); }).catch(function () { toast('No se pudo armar el PDF.'); });
    });
  }

  // ===== Render: Compras =====
  function purDetailHtml(b) {
    if (state.openPur !== b.id) return '';
    var recv = b.status === 'received', sum = 0;
    var html = '<div class="pur-detail">' + (b.items || []).map(function (it) {
      var p = productById(it.productId), base = Number(it.unitBase) || 0, fin = Number(it.unitCost) || 0, qty = Number(it.qty) || 0;
      sum += qty * base;
      return '<div class="pur-line"><button type="button" class="pur-prod"' + (p ? ' data-product="' + esc(p.id) + '"' : ' disabled') + '>' + esc((p ? p.name : '(producto eliminado)') + ' × ' + qty) + '</button>' +
        kvHtml([['Costo base c/u', fmtG(base)]].concat(recv ? [['Costo final c/u', fmtG(fin)], ['Total', fmtG(qty * fin)]] : [['Total base', fmtG(qty * base)]])) + '</div>';
    }).join('');
    var rows = [['Suma base', fmtG(sum)], ['Pagado el ' + dd(b.paidDate), fmtG(b.paidAmount)]];
    if (recv) {
      var extra = (Number(b.totalFinal) || 0) - sum;
      if (b.type === 'import') rows.push(['Flete, aduana y otros', fmtGS(extra) + (sum ? ' · ' + Math.round(extra / sum * 100) + '%' : '')]);
      rows.push(['Costo total final', fmtG(b.totalFinal), 'blue']);
    }
    return html + kvHtml(rows) + '</div>';
  }
  function renderCompras() {
    var box = document.getElementById('compras-content');
    var all = (state.data.purchases || []).slice()
      .sort(function (a, b) { return (a.paidDate || '') < (b.paidDate || '') ? 1 : -1; });
    var pend = all.filter(function (b) { return b.status === 'paid'; });
    var recv = all.filter(function (b) { return b.status === 'received'; })
      .sort(function (a, b) { return (a.receivedDate || '') < (b.receivedDate || '') ? 1 : -1; });

    var itemsTxt = function (b) {
      return (b.items || []).map(function (it) {
        var p = productById(it.productId);
        return (p ? p.name : '(producto eliminado)') + ' × ' + it.qty;
      }).join(' · ');
    };

    var actions = function (b, delLbl) {
      return '<button type="button" class="btn-ghost" data-pur-open="' + esc(b.id) + '">' + (state.openPur === b.id ? 'Cerrar' : 'Detalle') + '</button>' +
        '<button type="button" class="btn-ghost" data-pur-edit="' + esc(b.id) + '">Editar</button>' +
        '<button type="button" class="btn-ghost-danger" data-pur-del="' + esc(b.id) + '" aria-label="Eliminar">' + delLbl + '</button>';
    };
    var html = '<div class="detail-header">' +
      '<button type="button" class="btn-white js-back"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>Volver</button>' +
      '<div class="spacer"></div></div>';

    html += '<button type="button" class="btn-big-primary js-new-purchase">+ Nueva compra</button>';

    if (pend.length) {
      html += '<div class="section-label amber">En viaje (pagadas, sin llegar) · ' + pend.length + '</div>';
      html += pend.map(function (b) {
        var delLbl = state.confirmKey === 'delpur:' + b.id ? '¿Seguro?' : '✕';
        return '<div class="pur-card pend">' +
          '<div class="alert-top"><span class="pend-chip">✈ En viaje</span>' +
          '<span class="alert-date">pagado ' + esc(dd(b.paidDate)) + '</span></div>' +
          (b.note ? '<div class="pur-note">' + esc(b.note) + '</div>' : '') +
          '<div class="pur-items">' + esc(itemsTxt(b)) + '</div>' +
          '<div class="pur-paid">Pagado: <span class="mono">' + esc(fmtG(b.paidAmount)) + '</span></div>' +
          '<div class="alert-actions">' +
          '<button type="button" class="btn-pay" data-pur-recv="' + esc(b.id) + '">📦 Llegó la mercadería</button>' +
          actions(b, delLbl) + '</div>' + purDetailHtml(b) + '</div>';
      }).join('');
    }

    html += '<div class="section-label gray">Recibidas · ' + recv.length + '</div>';
    if (recv.length) {
      html += recv.map(function (b) {
        var delLbl = state.confirmKey === 'delpur:' + b.id ? '¿Seguro? (revierte el stock)' : '✕';
        return '<div class="pur-card">' +
          '<div class="alert-top"><span class="recv-chip">' + (b.type === 'import' ? '🚢 Importación' : '🏪 Local') + '</span>' +
          '<span class="alert-date">llegó ' + esc(dd(b.receivedDate)) + '</span></div>' +
          (b.note ? '<div class="pur-note">' + esc(b.note) + '</div>' : '') +
          '<div class="pur-items">' + esc(itemsTxt(b)) + '</div>' +
          '<div class="pur-paid">Costo total final: <span class="mono">' + esc(fmtG(b.totalFinal)) + '</span></div>' +
          '<div class="alert-actions">' +
          actions(b, delLbl) + '</div>' + purDetailHtml(b) + '</div>';
      }).join('');
    } else {
      html += '<div class="dashed-card">Todavía no hay compras recibidas.</div>';
    }

    box.innerHTML = html;
    box.querySelector('.js-back').addEventListener('click', function () { go('stock'); });
    box.querySelector('.js-new-purchase').addEventListener('click', function () { openPurchaseModal(null); });
    box.querySelectorAll('[data-pur-open]').forEach(function (el) {
      el.addEventListener('click', function () { var id = el.getAttribute('data-pur-open'); state.openPur = state.openPur === id ? null : id; render(); });
    });
    box.querySelectorAll('[data-pur-edit]').forEach(function (el) {
      el.addEventListener('click', function () {
        openPurchaseModal(state.data.purchases.find(function (x) { return x.id === el.getAttribute('data-pur-edit'); }));
      });
    });
    box.querySelectorAll('[data-product]').forEach(function (el) {
      el.addEventListener('click', function () { goProduct(el.getAttribute('data-product'), 'resumen', { view: 'compras' }); });
    });
    box.querySelectorAll('[data-pur-recv]').forEach(function (el) {
      el.addEventListener('click', function () { openReceiveModal(el.getAttribute('data-pur-recv')); });
    });
    box.querySelectorAll('[data-pur-del]').forEach(function (el) {
      el.addEventListener('click', function () {
        var id = el.getAttribute('data-pur-del');
        confirm2('delpur:' + id, function () { delPurchase(id); });
      });
    });
  }

  // ===== Render: Cobros =====
  function alertDateLabel(a) {
    if (a.group === 'venc') {
      var n = Math.abs(a.diff);
      return 'Venció el ' + dd(a.x.date) + ' · hace ' + n + (n === 1 ? ' día' : ' días');
    }
    if (a.group === 'hoy') return 'Cobro previsto para hoy';
    return dd(a.x.date) + ' · en ' + a.diff + (a.diff === 1 ? ' día' : ' días');
  }
  function renderCobros() {
    var box = document.getElementById('cobros-content');
    var cById = {};
    state.data.clients.forEach(function (c) { cById[c.id] = c; });
    var alerts = buildAlerts();
    var sin = jobsSinFecha();
    var maints = maintAlerts();
    var perm = notifPerm();
    var html = '';

    if (!isNotifOn() && perm !== 'denied' && perm !== 'unsupported') {
      html += '<div class="notif-banner"><span>Activá las notificaciones para que el navegador te avise los cobros aunque no estés mirando la app.</span>' +
        '<button type="button" class="js-notif-on">Activar</button></div>';
    }

    if (!alerts.length && !sin.length && !maints.length) {
      html += '<div class="cobros-empty"><div class="cobros-empty-title">No hay cobros pendientes</div>' +
        '<div class="cobros-empty-text">Cuando cargues trabajos a crédito con fecha de cobro, van a aparecer acá.</div></div>';
    }

    var alertCard = function (a, cls) {
      var c = cById[a.j.clientId];
      var desc = a.kind === 'sale' ? payDebtorLabel('sale', a.j) : (a.j.desc || a.j.category);
      return '<div class="alert-card ' + cls + '">' +
        '<div class="alert-top"><span class="alert-date">● ' + esc(alertDateLabel(a)) + '</span>' +
        '<span class="alert-saldo">' + esc(fmtG(a.bal)) + '</span></div>' +
        '<div class="alert-client" data-alert-open="' + esc(a.j.clientId) + '">' + esc(c ? c.name : '(cliente eliminado)') + '</div>' +
        '<div class="alert-desc">' + esc(desc) + '</div>' +
        '<div class="alert-actions">' +
        '<button type="button" class="btn-pay" data-alert-pay="' + esc(a.kind + ':' + a.j.id) + '">Registrar pago</button>' +
        '<button type="button" class="btn-ghost" data-alert-post="' + esc(a.kind + ':' + a.j.id) + '" data-dd="' + esc(a.x.id) + '">Posponer</button>' +
        (c && c.phone ? '<button type="button" class="btn-wa-sm" data-alert-wa="' + esc(a.j.clientId) + '" aria-label="Recordar por WhatsApp">' +
          '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.5 8.5 0 0 1-12.3 7.6L4 20l1-4.5A8.5 8.5 0 1 1 21 11.5"/></svg></button>' : '') +
        '</div></div>';
    };

    var groups = [
      { key: 'venc', label: 'Vencidos', cls: 'red', card: 'venc' },
      { key: 'hoy', label: 'Para hoy', cls: 'amber', card: 'hoy' },
      { key: 'prox', label: 'Se acercan', cls: 'blue', card: 'prox' }
    ];
    groups.forEach(function (g) {
      var list = alerts.filter(function (a) { return a.group === g.key; });
      if (!list.length) return;
      html += '<div class="section-label ' + g.cls + '">' + g.label + ' · ' + list.length + '</div>';
      html += list.map(function (a) { return alertCard(a, g.card); }).join('');
    });

    if (maints.length) {
      html += '<div class="section-label teal">Mantenimientos · ' + maints.length + '</div>';
      html += maints.map(function (m) {
        return '<div class="maint-card' + (m.diff < 0 ? ' venc' : '') + '">' +
          '<div class="alert-top"><span class="maint-chip">🔧 Mantenimiento</span>' +
          '<span class="alert-date">' + esc(maintDiffLabel(m.diff)) + ' · ' + esc(ddShort(m.c.maint.next)) + '</span></div>' +
          '<div class="alert-client" data-alert-open="' + esc(m.c.id) + '">' + esc(m.c.name) + '</div>' +
          '<div class="alert-desc">Cada ' + esc(m.c.maint.months) + (Number(m.c.maint.months) === 1 ? ' mes' : ' meses') +
          (m.c.address ? ' · ' + esc(m.c.address) : '') + '</div>' +
          '<div class="alert-actions">' +
          '<button type="button" class="btn-pay" data-maint-done="' + esc(m.c.id) + '">✓ Hecho</button>' +
          '<button type="button" class="btn-ghost" data-maint-post="' + esc(m.c.id) + '">Posponer</button>' +
          '</div></div>';
      }).join('');
    }

    var fut = alerts.filter(function (a) { return a.group === 'fut'; });
    if (fut.length) {
      html += '<div class="section-label gray">Más adelante · ' + fut.length + '</div>';
      html += fut.map(function (a) {
        var c = cById[a.j.clientId];
        var desc = a.kind === 'sale' ? payDebtorLabel('sale', a.j) : (a.j.desc || a.j.category);
        return '<div class="fut-card"><div class="fut-main">' +
          '<div class="fut-name" data-alert-open="' + esc(a.j.clientId) + '">' + esc(c ? c.name : '(cliente eliminado)') + '</div>' +
          '<div class="fut-sub">' + esc(desc + ' · ' + alertDateLabel(a)) + '</div></div>' +
          '<div class="fut-right"><span class="fut-saldo">' + esc(fmtG(a.bal)) + '</span>' +
          '<button type="button" class="fut-pay" data-alert-pay="' + esc(a.kind + ':' + a.j.id) + '">Cobrar</button></div></div>';
      }).join('');
    }

    if (sin.length) {
      html += '<div class="section-label gray">Con deuda pero sin fecha de cobro · ' + sin.length + '</div>';
      html += sin.map(function (w) {
        var c = cById[w.x.clientId];
        var desc = w.kind === 'sale' ? payDebtorLabel('sale', w.x) : (w.x.desc || w.x.category);
        return '<div class="sinfecha-card"><div class="sinfecha-main">' +
          '<div class="fut-name" data-alert-open="' + esc(w.x.clientId) + '">' + esc(c ? c.name : '—') + '</div>' +
          '<div class="fut-sub">' + esc(desc + ' · debe ' + fmtG(payDebtorBalance(w.kind, w.x))) + '</div></div>' +
          '<button type="button" class="fut-pay" data-alert-pay="' + esc(w.kind + ':' + w.x.id) + '">Cobrar</button>' +
          '<button type="button" class="btn-fijar" data-sin-post="' + esc(w.kind + ':' + w.x.id) + '">Fijar fecha</button></div>';
      }).join('');
    }

    box.innerHTML = html;
    var notifBtn = box.querySelector('.js-notif-on');
    if (notifBtn) notifBtn.addEventListener('click', toggleNotif);
    box.querySelectorAll('[data-alert-open]').forEach(function (el) {
      el.addEventListener('click', function () { goClient(el.getAttribute('data-alert-open')); });
    });
    var parseKindId = function (v) { var p = String(v || '').split(':'); return { kind: p[0], id: p[1] }; };
    box.querySelectorAll('[data-alert-pay]').forEach(function (el) {
      el.addEventListener('click', function () {
        var w = parseKindId(el.getAttribute('data-alert-pay'));
        openPayKind(w.kind, w.id);
      });
    });
    box.querySelectorAll('[data-alert-post]').forEach(function (el) {
      el.addEventListener('click', function () {
        var w = parseKindId(el.getAttribute('data-alert-post'));
        openPostKind(w.kind, w.id, el.getAttribute('data-dd'));
      });
    });
    box.querySelectorAll('[data-alert-wa]').forEach(function (el) {
      el.addEventListener('click', function () { openWaRemind(el.getAttribute('data-alert-wa')); });
    });
    box.querySelectorAll('[data-sin-post]').forEach(function (el) {
      el.addEventListener('click', function () {
        var w = parseKindId(el.getAttribute('data-sin-post'));
        openPostKind(w.kind, w.id, null);
      });
    });
    box.querySelectorAll('[data-maint-done]').forEach(function (el) {
      el.addEventListener('click', function () { maintDone(el.getAttribute('data-maint-done')); });
    });
    box.querySelectorAll('[data-maint-post]').forEach(function (el) {
      el.addEventListener('click', function () { openPostMaint(el.getAttribute('data-maint-post')); });
    });
  }

  // ===== Ajustes: respaldo (exportar / importar) =====
  function testNotif() {
    showNotif('JGM SERVICIOS', {
      body: 'Así te voy a avisar cuando haya cobros pendientes.',
      icon: 'assets/icon-192.png', badge: 'assets/icon-192.png', tag: 'jgm-test'
    });
  }
  // Arma el objeto de respaldo completo (datos + fotos) leyendo IndexedDB
  function buildBackupObject() {
    var data = state.data;
    var ids = [];
    (data.jobs || []).forEach(function (j) { (j.photos || []).forEach(function (p) { ids.push(p.id); }); });
    (data.clients || []).forEach(function (c) { (c.photos || []).forEach(function (p) { ids.push(p.id); }); });
    (data.expenses || []).forEach(function (e) { (e.photos || []).forEach(function (p) { ids.push(p.id); }); });
    (data.products || []).forEach(function (pr) { (pr.photos || []).forEach(function (p) { ids.push(p.id); }); });
    return Promise.all(ids.map(function (id) { return idbGet(id).catch(function () { return null; }); })).then(function (vals) {
      var photos = {};
      ids.forEach(function (id, i) { if (vals[i]) photos[id] = vals[i]; });
      return Object.assign({}, data, { photos: photos });
    });
  }
  function downloadBlob(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }
  // Registro de la última copia (para el recordatorio)
  function markBackup() { try { localStorage.setItem('jgm_lastBackup', todayIso()); } catch (e) {} }
  function lastBackupIso() { try { return localStorage.getItem('jgm_lastBackup') || null; } catch (e) { return null; } }
  function daysSinceBackup() { var d = lastBackupIso(); return d ? daysBetween(d, todayIso()) : null; }
  function backupDue() {
    if (isHelper()) return false; // las copias las guarda el principal
    if (state.data.clients.length === 0 && state.data.jobs.length === 0) return false;
    var n = daysSinceBackup();
    return n === null || n >= 7;
  }

  // Copia para la nube: SIN cifrar (se abre sin PIN), enviada por el menú de compartir
  function doCloudBackup() {
    buildBackupObject().then(function (out) {
      var n = Object.keys(out.photos || {}).length;
      var name = 'jgm-servicios-copia-' + todayIso() + '.json';
      var blob = new Blob([JSON.stringify(out)], { type: 'application/json' });
      var okMsg = 'Copia lista' + (n ? ' (incluye ' + n + (n === 1 ? ' foto)' : ' fotos)') : '') + '. Guardala en tu Drive o correo.';
      var done = function () { markBackup(); ajustesMsg = okMsg; render(); };
      return shareFile(blob, name, 'Copia de seguridad — JGM SERVICIOS').then(function (ok) { if (ok) done(); });
    }).catch(function () { ajustesMsg = 'No se pudo preparar la copia.'; render(); });
  }

  // Respaldo cifrado (se abre con el PIN) — descarga a archivo
  function doExport() {
    buildBackupObject().then(function (out) {
      var n = Object.keys(out.photos || {}).length;
      encryptBackup(out).then(function (envelope) {
        downloadBlob(new Blob([JSON.stringify(envelope, null, 2)], { type: 'application/json' }), 'jgm-servicios-respaldo-cifrado-' + todayIso() + '.json');
        markBackup();
        ajustesMsg = 'Respaldo cifrado descargado' + (n ? ' (incluye ' + n + (n === 1 ? ' foto).' : ' fotos).') : '.') + ' Se abre con tu PIN.';
        render();
      }).catch(function () { ajustesMsg = 'No se pudo cifrar el respaldo.'; render(); });
    }).catch(function () { ajustesMsg = 'No se pudo exportar.'; render(); });
  }
  function applyImport(d) {
    if (!(d && Array.isArray(d.clients) && Array.isArray(d.jobs) && d.settings)) {
      ajustesMsg = 'El archivo no parece un respaldo válido.';
      render();
      return;
    }
    if (!d.sync && state.data.sync) d.sync = state.data.sync; // no perder el vínculo con el ayudante
    normalizeData(d); // respaldos viejos (sin gastos/personal) importan sin romper
    var photos = (d.photos && typeof d.photos === 'object' && !Array.isArray(d.photos)) ? d.photos : {};
    delete d.photos;
    var nF = Object.keys(photos).length;
    // primero los datos: si no entran, no se toca nada de lo que ya había
    if (!persist(d)) {
      ajustesMsg = 'No se importó: la memoria está llena. Tus datos anteriores siguen intactos.';
      render();
      return;
    }
    _pp = {};
    idbClear().then(function () {
      return Promise.all(Object.keys(photos).map(function (id) { return idbPut(id, photos[id]); }));
    }).catch(function () { toast('⚠ Los datos se importaron, pero algunas fotos no se pudieron guardar.', 7000); });
    state.data = d;
    state.photoCache = photos;
    state.viewer = null;
    ensureDevice();
    ajustesMsg = 'Respaldo importado: ' + d.clients.length + ' clientes, ' + d.jobs.length + ' trabajos, ' +
      d.expenses.length + ' gastos, ' + d.staff.length + ' personales' + (nF ? ' y ' + nF + ' fotos.' : '.');
    render();
  }
  function doImportFile(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var parsed;
      try { parsed = JSON.parse(reader.result); }
      catch (err) { ajustesMsg = 'No se pudo leer el archivo.'; render(); return; }
      if (parsed && parsed.jgm === 'share' && parsed.data) { openShareFile(parsed); return; }
      if (isHelper()) { shareSay('Acá solo se abren copias del celular principal.'); return; }
      if (parsed && parsed.jgm === 'backup' && parsed.data) {
        // respaldo cifrado: se abre con el PIN actual
        decryptBackup(parsed).then(function (plain) { applyImport(plain); })
          .catch(function () { ajustesMsg = 'No se pudo abrir: el respaldo fue cifrado con otro PIN o está dañado.'; render(); });
      } else {
        // respaldo sin cifrar (compatibilidad)
        applyImport(parsed);
      }
    };
    reader.readAsText(file);
  }
  function loadDemo() {
    var d = demoData();
    persist(d);
    idbClear().catch(function () {});
    _pp = {};
    state.data = d;
    state.photoCache = {};
    state.viewer = null;
    ajustesMsg = 'Datos de ejemplo cargados. Cuando quieras empezar de cero, borralos.';
    render();
  }
  function wipeAll() {
    var d = {
      clients: [], jobs: [], expenses: [], staff: [], products: [], purchases: [], sales: [],
      settings: { categories: defaultCats(), expenseCategories: defaultExpenseCats(), productCategories: defaultProductCats(), remindDays: 3, notifEnabled: state.data.settings.notifEnabled, devices: (state.data.settings.devices || []).slice() },
      demo: false
    };
    persist(d);
    idbClear().catch(function () {});
    _pp = {};
    state.data = d;
    state.photoCache = {};
    state.viewer = null;
    ajustesMsg = 'Se borraron todos los datos.';
    render();
  }

  // ===== Celular del ayudante: copia y unión por archivo =====
  // Principal: data.sync = { id, seen: [] } (seen = ids ya unidos: lo que se borró
  // después no vuelve a aparecer).
  // Ayudante: `helper` = { mainId, copyAt, base, lock, sentAt } en IndexedDB.
  //   base = datos como llegaron en la última copia: contra eso se calcula lo nuevo.
  //   lock = datos al último envío: lo que está ahí ya no se corrige.
  var HELPER_FLAG = 'jgm_helper', UNDO_FLAG = 'jgm_undo', SHARE_KEY = 'jgm_share_key';
  var helper = null, shareMsg = [], undoWarned = false;
  var SYNC_COLS = {
    clients: ['photos'], staff: [], products: ['adjusts', 'photos'], purchases: [], expenses: ['photos'],
    sales: ['payments', 'returns', 'dueDates'], jobs: ['payments', 'returns', 'dueDates', 'photos']
  };
  function lsGet(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function lsSet(k, v) { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); return true; } catch (e) { return false; } }
  function isHelper() { return lsGet(HELPER_FLAG) === '1'; }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function byId(list) { var m = {}; (list || []).forEach(function (x) { m[x.id] = x; }); return m; }
  function loadHelper() {
    if (!isHelper() || helper) return Promise.resolve();
    return idbGet('__helper').catch(function () { return null; }).then(function (h) {
      helper = h || { mainId: (state.data.sync || {}).id || '', copyAt: 0, base: clone(state.data), lock: clone(state.data), sentAt: 0 };
    });
  }

  // --- control: el ayudante agrega, pero no borra ni cambia lo que ya vino o envió ---
  var HELPER_MSG = 'En el celular del ayudante no se borra ni se cambia lo que vino del principal o ya se envió.';
  function helperStop(msg) {
    toast(msg || HELPER_MSG, 5000);
    throw new StorageFullError(); // corta al que llamó y deja el formulario abierto
  }
  function sameNested(key, a, b) {
    var strip = function (x) {
      x = Object.assign({}, x);
      if (key === 'dueDates') delete x.done;
      if (key === 'returns') { delete x.credit; delete x.refund; }
      return JSON.stringify(x);
    };
    return strip(a) === strip(b);
  }
  function helperAllows(lock, next) {
    var core = function (col, x, ref) {
      x = Object.assign({}, x);
      SYNC_COLS[col].forEach(function (k) { delete x[k]; });
      if (col === 'products') { delete x.stock; delete x.cost; delete x.costEst; if (ref.archived) delete x.archived; }
      if (col === 'clients' && !ref.mapsUrl) delete x.mapsUrl;
      if (col === 'purchases' && ref.status === 'paid') { // «Llegó la mercadería»
        ['status', 'receivedDate', 'totalFinal'].forEach(function (k) { delete x[k]; });
        x.items = (x.items || []).map(function (it) { it = Object.assign({}, it); delete it.unitCost; return it; });
      }
      return JSON.stringify(x);
    };
    var set = function (d) { var x = Object.assign({}, d.settings); delete x.devices; delete x.notifEnabled; return JSON.stringify(x); };
    if (set(lock) !== set(next)) return false;
    return Object.keys(SYNC_COLS).every(function (col) {
      var now = byId(next[col]), cur = byId(state.data[col]);
      // tampoco se borra lo propio sin enviar: solo se corrige
      if (Object.keys(cur).some(function (id) { return !now[id]; })) return false;
      return (lock[col] || []).every(function (x) {
        var y = now[x.id];
        if (!y || core(col, x, x) !== core(col, y, x)) return false;
        return SYNC_COLS[col].every(function (k) {
          var m = byId(y[k]);
          return (x[k] || []).every(function (r) { return m[r.id] && sameNested(k, r, m[r.id]); });
        });
      });
    });
  }

  // --- lo nuevo: diferencia entre dos estados (solo agregados) ---
  function syncDiff(base, cur) {
    var ch = { add: {}, nested: [], recv: [], maps: [] };
    Object.keys(SYNC_COLS).forEach(function (col) {
      var b = byId(base[col]);
      ch.add[col] = [];
      (cur[col] || []).forEach(function (x) {
        var o = b[x.id];
        if (!o) { ch.add[col].push(clone(x)); return; }
        SYNC_COLS[col].forEach(function (k) {
          var had = byId(o[k]);
          (x[k] || []).forEach(function (r) { if (!had[r.id]) ch.nested.push({ col: col, id: x.id, key: k, rec: clone(r) }); });
        });
        if (col === 'purchases' && o.status === 'paid' && x.status === 'received') ch.recv.push({ id: x.id, date: x.receivedDate, total: x.totalFinal });
        if (col === 'clients' && !o.mapsUrl && x.mapsUrl) ch.maps.push({ id: x.id, url: x.mapsUrl });
      });
    });
    return ch;
  }
  function syncCount(ch) {
    return Object.keys(ch.add).reduce(function (a, k) { return a + ch.add[k].length; }, 0) + ch.nested.length + ch.recv.length + ch.maps.length;
  }
  // --- aplica lo nuevo sobre d. Repetirlo no duplica. Devuelve qué entró y avisos ---
  function syncApply(d, ch, seenList) {
    var seen = {}, rep = { n: {}, notes: [], photos: [], ids: [] }, touched = [];
    (seenList || []).forEach(function (id) { seen[id] = true; });
    var hit = function (k) { rep.n[k] = (rep.n[k] || 0) + 1; };
    var find = function (col, id) { return (d[col] || []).find(function (x) { return x.id === id; }); };
    var pname = function (id) { var p = find('products', id); return p ? p.name : 'un producto'; };
    var note = function (t) { if (rep.notes.indexOf(t) === -1) rep.notes.push(t); };
    var nested = ch.nested.slice(), recv = ch.recv.slice(), before = {};
    d.products.forEach(function (p) { before[p.id] = Number(p.stock) || 0; });
    // un registro nuevo entra entero; si ya había entrado, solo sus agregados
    var fresh = function (col, x) {
      rep.ids.push(x.id);
      var cur = find(col, x.id);
      SYNC_COLS[col].forEach(function (k) {
        (x[k] || []).forEach(function (r) { rep.ids.push(r.id); if (cur) nested.push({ col: col, id: x.id, key: k, rec: r }); });
      });
      if (cur && col === 'purchases' && cur.status === 'paid' && x.status === 'received') recv.push({ id: x.id, date: x.receivedDate, total: x.totalFinal });
      return !cur && !seen[x.id];
    };
    ch.add.clients.forEach(function (x) {
      if (!fresh('clients', x)) return;
      if (d.clients.some(function (c) { return norm(c.name).trim() === norm(x.name).trim(); })) note('Hay dos clientes llamados «' + x.name + '».');
      d.clients.push(clone(x)); hit('clientes');
      (x.photos || []).forEach(function (p) { rep.photos.push(p.id); });
    });
    ch.add.staff.forEach(function (x) { if (fresh('staff', x)) { d.staff.push(clone(x)); hit('personales'); } });
    ch.add.expenses.forEach(function (x) {
      if (!fresh('expenses', x)) return;
      d.expenses.push(clone(x)); hit('gastos');
      (x.photos || []).forEach(function (p) { rep.photos.push(p.id); });
    });
    ch.add.products.forEach(function (x) {
      if (!fresh('products', x)) return;
      var p = Object.assign(clone(x), { stock: 0, cost: 0, adjusts: [] });
      delete p.costEst;
      d.products.push(p); hit('productos');
      (x.photos || []).forEach(function (ph) { rep.photos.push(ph.id); });
      (x.adjusts || []).forEach(function (a) { nested.push({ col: 'products', id: x.id, key: 'adjusts', rec: a }); });
    });
    ch.add.purchases.forEach(function (x) {
      if (!fresh('purchases', x)) return;
      d.purchases.push(clone(x)); hit('compras');
      if (x.status === 'received') applyPurchaseToStock(d, x);
    });
    recv.forEach(function (r) {
      var b = find('purchases', r.id);
      if (!b || b.status !== 'paid') { if (!b && !seen[r.id]) note('Llegó un pedido que ya no está en la app.'); return; }
      receivePurchase(d, b, r.date, r.total); hit('pedidos que llegaron');
    });
    var list = function (key, test) { return nested.filter(function (n) { return n.key === key && (!test || test(n.rec)); }); };
    var LABEL = { payments: 'un pago', returns: 'un cambio o devolución', dueDates: 'una fecha de cobro', adjusts: 'un ajuste de stock', photos: 'una foto' };
    var addNested = function (n) {
      rep.ids.push(n.rec.id);
      var x = find(n.col, n.id);
      if (!x) { if (!seen[n.rec.id] && !seen[n.id]) note('No se agregó ' + LABEL[n.key] + ': el registro al que pertenece ya no existe.'); return null; }
      if (seen[n.rec.id] || (x[n.key] || []).some(function (r) { return r.id === n.rec.id; })) return null;
      return x;
    };
    var push = function (n, x) { var r = clone(n.rec); x[n.key] = (x[n.key] || []).concat(r); return r; };
    var stockIn = function (a) { return adjustDelta(a) > 0; };
    var doAdjust = function (n) {
      var p = addNested(n);
      if (!p) return;
      push(n, p); hit('ajustes de stock');
      moveStock(p, adjustDelta(n.rec), n.rec.cost != null ? Number(n.rec.cost) : null, n.rec.est);
    };
    list('adjusts', stockIn).forEach(doAdjust);
    [['sales', 'ventas'], ['jobs', 'trabajos']].forEach(function (k) {
      ch.add[k[0]].forEach(function (x) {
        if (!fresh(k[0], x)) return;
        var y = clone(x);
        d[k[0]].push(y); hit(k[1]);
        applySoldItems(d, y.items, -1);
        (y.returns || []).forEach(function (r) { applyReturn(d, r, 1); });
        (y.photos || []).forEach(function (p) { rep.photos.push(p.id); });
        if (!find('clients', y.clientId)) note('Entró una carga de un cliente que ya no está en la app.');
      });
    });
    list('payments').forEach(function (n) {
      var x = addNested(n);
      if (!x) return;
      if ((x.payments || []).some(function (p) { return p.date === n.rec.date && Number(p.amount) === Number(n.rec.amount); })) {
        var c = find('clients', x.clientId);
        note('Puede haber un pago repetido de ' + (c ? c.name : 'un cliente') + ': ' + fmtG(n.rec.amount) + ' del ' + dd(n.rec.date) + '.');
      }
      push(n, x); hit('pagos'); touched.push([n.col, x]);
    });
    list('dueDates').forEach(function (n) { var x = addNested(n); if (x) { push(n, x); hit('fechas de cobro'); touched.push([n.col, x]); } });
    list('returns').forEach(function (n) {
      var x = addNested(n), it = x && (x.items || [])[n.rec.item];
      if (!x) return;
      if (!it || it.productId !== n.rec.productId || (n.rec.type === 'return' && returnedQty(x, n.rec.item) >= Number(it.qty))) {
        note('No se agregó un cambio o devolución de ' + pname(n.rec.productId) + ': esa venta cambió en este celular.');
        return;
      }
      // el reparto entre deuda y caja se rehace con el saldo de hoy
      var bal = n.col === 'sales' ? saleBalance(x) : jobBalance(x), r = push(n, x);
      if (r.type === 'return') { r.credit = Math.min(Number(r.amount) || 0, bal); r.refund = (Number(r.amount) || 0) - r.credit; }
      applyReturn(d, r, 1);
      hit('cambios y devoluciones'); touched.push([n.col, x]);
    });
    list('adjusts', function (a) { return !stockIn(a); }).forEach(doAdjust);
    list('photos').forEach(function (n) { var x = addNested(n); if (x) { push(n, x); hit('fotos'); rep.photos.push(n.rec.id); } });
    ch.maps.forEach(function (m) { var c = find('clients', m.id); if (c && !c.mapsUrl) { c.mapsUrl = m.url; hit('ubicaciones'); } });
    touched.forEach(function (t) { if (t[0] === 'sales') recomputeSaleDone(t[1]); else recomputeDone(t[1]); });
    d.products.forEach(function (p) {
      var now = Number(p.stock) || 0;
      if (now < 0 && now < (before[p.id] || 0)) note((now < -1 ? 'Faltan ' : 'Falta ') + -now + ' de ' + p.name + ': se vendieron más unidades de las que había.');
    });
    return rep;
  }

  // --- archivos cifrados con la clave compartida ---
  function sealShare(kind, obj) {
    return encryptWith(lsGet(SHARE_KEY), obj).then(function (env) { env.jgm = 'share'; env.kind = kind; return new Blob([JSON.stringify(env)], { type: 'application/json' }); });
  }
  function photoData(ids) {
    return Promise.all(ids.map(function (id) { return idbGet(id).catch(function () { return null; }); })).then(function (v) {
      var out = {};
      ids.forEach(function (id, i) { if (v[i]) out[id] = v[i]; });
      return out;
    });
  }
  function shareNeedsKey() {
    if (lsGet(SHARE_KEY).length >= 8) return false;
    shareSay('Primero guardá la clave compartida (8 letras o números, o más). Tiene que ser igual en los dos celulares.');
    return true;
  }
  function shareSay(lines) { shareMsg = [].concat(lines); if (state.view === 'ajustes') render(); else if (shareMsg.length) toast(shareMsg[0], 5000); }
  function shareFail(e) { shareSay(e instanceof StorageFullError ? 'Memoria llena: no se cambió nada. Liberá espacio en el celular.' : 'No se pudo hacer. No se cambió nada.'); }
  function makeHelperCopy() {
    if (shareNeedsKey()) return Promise.resolve();
    if (!(state.data.sync || {}).id) mutate(function (d) { d.sync = { id: uid() + uid(), seen: [] }; });
    return buildBackupObject().then(function (out) {
      var photos = out.photos;
      delete out.photos;
      return sealShare('copy', { mainId: out.sync.id, at: Date.now(), data: out, photos: photos });
    }).then(function (blob) { return shareFile(blob, 'jgm-copia-ayudante-' + todayIso() + '.json', 'Copia para el ayudante'); })
      .then(function (ok) { if (ok) shareSay('Copia lista. Mandásela y que la abra desde Ajustes → «Abrir archivo».'); }).catch(shareFail);
  }
  function sendNews() {
    if (shareNeedsKey()) return Promise.resolve();
    var ch = syncDiff(helper.base, state.data), sent = clone(state.data);
    if (!syncCount(ch)) { shareSay('No hay nada nuevo para enviar.'); return Promise.resolve(); }
    var ids = [];
    ch.nested.forEach(function (n) { if (n.key === 'photos') ids.push(n.rec.id); });
    ['clients', 'jobs', 'expenses', 'products'].forEach(function (c) { ch.add[c].forEach(function (x) { (x.photos || []).forEach(function (p) { ids.push(p.id); }); }); });
    return photoData(ids).then(function (photos) {
      return sealShare('news', { mainId: helper.mainId, at: Date.now(), changes: ch, photos: photos });
    }).then(function (blob) { return shareFile(blob, 'jgm-ayudante-' + todayIso() + '.json', 'Lo nuevo del ayudante'); }).then(function (ok) {
      if (!ok) return;
      var h = Object.assign({}, helper, { lock: sent, sentAt: Date.now() });
      return idbPut('__helper', h).then(function () {
        helper = h;
        shareSay('Enviado. Sigue como pendiente hasta que recibas una copia nueva del principal; si el archivo se pierde, mandalo otra vez.');
      });
    }).catch(shareFail);
  }
  function openShareFile(env) {
    if (shareNeedsKey()) return Promise.resolve();
    return decryptWith(lsGet(SHARE_KEY), env).then(function (x) {
      return env.kind === 'news' ? mergeNews(x) : takeCopy(x);
    }, function () { shareSay('No se pudo abrir: la clave compartida no es la misma en los dos celulares, o el archivo está dañado.'); }).catch(shareFail);
  }
  // Ayudante: recibe una copia del principal (la primera o una más nueva)
  function takeCopy(x) {
    var data = x.data, was = isHelper();
    if (!was && (state.data.sync || {}).id === x.mainId) { shareSay('Esta copia salió de este mismo celular. Se abre en el del ayudante.'); return; }
    if (was && helper.mainId !== x.mainId) { shareSay('Esta copia es de otro celular principal.'); return; }
    if (was && x.at < helper.copyAt) { shareSay('Esta copia es más vieja que la que ya tenés. Pedí una nueva.'); return; }
    if (!was && (state.data.clients.length || state.data.jobs.length || state.data.products.length) &&
      !window.confirm('Este celular ya tiene datos. Si seguís, se BORRAN y pasa a ser el del ayudante. ¿Seguir?')) return;
    normalizeData(data);
    var S = state.data.settings;
    data.settings.devices = (S.devices || []).slice();
    data.settings.notifEnabled = S.notifEnabled;
    var next = clone(data), lock = clone(data), seen = (data.sync || {}).seen, left = 0;
    if (was) {
      syncApply(next, syncDiff(helper.base, state.data), seen);
      syncApply(lock, syncDiff(helper.base, helper.lock), seen);
      left = syncCount(syncDiff(data, next));
    }
    var h = { mainId: x.mainId, copyAt: x.at, base: data, lock: lock, sentAt: was ? helper.sentAt : 0 };
    var prev = state.data, prevH = helper, ids = Object.keys(x.photos || {});
    return Promise.all(ids.map(function (id) { return idbPut(id, x.photos[id]); })).then(function () { return idbPut('__helper', h); }).then(function () {
      if (!persist(next) || !lsSet(HELPER_FLAG, '1')) {
        persist(prev);
        return (prevH ? idbPut('__helper', prevH) : idbDel('__helper')).then(function () { throw new StorageFullError(); });
      }
      helper = h; state.data = next; state.photoCache = {}; _pp = {}; state.viewer = null;
      shareSay(was ? 'Copia actualizada.' + (left ? (left === 1 ? ' Te queda 1 cosa' : ' Te quedan ' + left + ' cosas') + ' sin unir en el principal.' : ' No te queda nada pendiente.') : 'Listo: este es el celular del ayudante. Podés cargar todo; no se borra nada.');
    });
  }
  var ONE = { clientes: 'cliente', personales: 'personal', gastos: 'gasto', productos: 'producto', compras: 'compra', 'pedidos que llegaron': 'pedido que llegó', 'ajustes de stock': 'ajuste de stock', ventas: 'venta', trabajos: 'trabajo', pagos: 'pago', 'fechas de cobro': 'fecha de cobro', 'cambios y devoluciones': 'cambio o devolución', fotos: 'foto', ubicaciones: 'ubicación' };
  // Principal: une lo que mandó el ayudante. Antes guarda una copia para deshacer.
  function mergeNews(x) {
    if (isHelper()) { shareSay('Este archivo se abre en el celular principal.'); return; }
    if (!(state.data.sync || {}).id || state.data.sync.id !== x.mainId) { shareSay('Este archivo no salió de una copia de este celular.'); return; }
    var prev = state.data, next = clone(prev);
    var rep = syncApply(next, x.changes, next.sync.seen);
    var had = byId(next.sync.seen.map(function (id) { return { id: id }; }));
    rep.ids.forEach(function (id) { if (!had[id]) { had[id] = true; next.sync.seen.push(id); } });
    var kinds = Object.keys(rep.n);
    if (!kinds.length) { shareSay(['Ya estaba todo unido: no se agregó nada.'].concat(rep.notes)); return; }
    var photos = rep.photos.filter(function (id) { return x.photos && x.photos[id]; });
    return idbPut('__undo', { before: prev, after: dataPrint(next), photos: photos }).then(function () {
      return Promise.all(photos.map(function (id) { return idbPut(id, x.photos[id]); }));
    }).then(function () {
      if (!persist(next)) {
        photos.forEach(function (id) { idbDel(id); });
        lsSet(UNDO_FLAG, '');
        throw new StorageFullError();
      }
      state.data = next; undoWarned = false;
      lsSet(UNDO_FLAG, String(Date.now()));
      vib(30);
      shareSay(['Unido: ' + kinds.map(function (k) { return rep.n[k] + ' ' + (rep.n[k] === 1 ? ONE[k] || k : k); }).join(', ') + '.'].concat(rep.notes.map(function (t) { return '⚠ ' + t; }), 'Mandale una copia nueva al ayudante para que quede al día.'));
    });
  }
  function dataPrint(d) { return JSON.stringify(Object.assign({}, d, { settings: 0 })); }
  function undoMerge() {
    return idbGet('__undo').then(function (u) {
      if (!u) { lsSet(UNDO_FLAG, ''); shareSay('Ya no hay una unión para deshacer.'); return; }
      if (dataPrint(state.data) !== u.after && !undoWarned) {
        undoWarned = true;
        shareSay('⚠ Cargaste o cambiaste cosas después de unir. Si deshacés, también se pierden. Tocá «Deshacer» de nuevo para seguir.');
        return;
      }
      if (!persist(u.before)) throw new StorageFullError();
      state.data = u.before; state.photoCache = {}; _pp = {};
      undoWarned = false;
      lsSet(UNDO_FLAG, '');
      (u.photos || []).forEach(function (id) { idbDel(id); });
      idbDel('__undo');
      shareSay('Unión deshecha: los datos quedaron como antes.');
    }).catch(shareFail);
  }
  function leaveHelper() {
    lsSet(HELPER_FLAG, '');
    helper = null;
    wipeAll();
    shareSay('Este celular ya no es el del ayudante y quedó vacío.');
  }
  function fmtWhen(ms) { var t = new Date(ms); return dd(localIso(t)) + ' ' + pad2(t.getHours()) + ':' + pad2(t.getMinutes()); }
  function shareCardHtml() {
    var h = isHelper(), key = lsGet(SHARE_KEY), undo = Number(lsGet(UNDO_FLAG)) || 0;
    var html = '<div class="set-card" id="share-card"><div class="set-title">' + (h ? 'Modo ayudante' : 'Celular del ayudante') + '</div>';
    if (h) {
      var n = syncCount(syncDiff(helper.base, state.data)), un = syncCount(syncDiff(helper.lock, state.data));
      html += '<div class="set-desc tight">Copia del principal: ' + esc(fmtWhen(helper.copyAt)) + '.</div>' +
        '<div class="set-desc">' + (n ? n + (n === 1 ? ' cosa pendiente' : ' cosas pendientes') + ' de unir' + (helper.sentAt ? ' · ' + un + ' sin enviar' : '') + '.' : 'No hay nada pendiente.') + '</div>' +
        '<button type="button" class="set-btn-primary set-btn-full js-send-news">Enviar lo nuevo</button>';
    } else {
      html += '<div class="set-desc">Le das una copia, carga ventas, pagos y gastos en su celular, y después unís lo que cargó. Todo por archivo, sin internet de por medio.</div>' +
        '<button type="button" class="set-btn-primary set-btn-full js-make-copy">Crear copia para el ayudante</button>';
    }
    html += '<div class="set-btn-row" style="margin-top:8px;"><button type="button" class="set-btn-ghost js-open-share">' + (h ? 'Abrir copia nueva' : 'Abrir archivo') + '</button>' +
      (!h && undo ? '<button type="button" class="set-btn-ghost js-undo-merge">' + (state.confirmKey === 'undomerge' ? '¿Seguro? Tocá otra vez' : 'Deshacer la unión del ' + esc(fmtWhen(undo))) + '</button>' : '') +
      (h ? '<button type="button" class="set-btn-danger js-leave-helper">' + (state.confirmKey === 'leavehelper' ? '¿Seguro? Se borra todo de este celular' : 'Salir del modo ayudante') + '</button>' : '') + '</div>';
    if (shareMsg.length) html += '<div class="set-msg" role="status">' + shareMsg.map(function (t) { return '<div>' + esc(t) + '</div>'; }).join('') + '</div>';
    html += '<div class="cat-add" style="margin-top:12px;"><input id="share-key" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="60" placeholder="Clave compartida (igual en los dos)" aria-label="Clave compartida" value="' + esc(key) + '">' +
      '<button type="button" class="set-btn-outline js-share-key">Guardar</button></div>' +
      '<div class="set-hint">No uses tu PIN como clave.' + (h ? '' : ' ⚠ El celular del ayudante va a tener todos tus clientes, deudas, costos y ganancias, y no se pueden borrar a distancia.') + '</div></div>';
    return html;
  }
  function wireShareCard(box) {
    var on = function (sel, fn) { var el = box.querySelector(sel); if (el) el.addEventListener('click', fn); };
    on('.js-make-copy', makeHelperCopy);
    on('.js-send-news', sendNews);
    on('.js-open-share', function () { document.getElementById('import-input').click(); });
    on('.js-undo-merge', function () { if (undoWarned) undoMerge(); else confirm2('undomerge', undoMerge); });
    on('.js-leave-helper', function () { confirm2('leavehelper', leaveHelper); });
    on('.js-share-key', function () {
      var v = box.querySelector('#share-key').value.trim();
      if (v.length < 8) { shareSay('La clave tiene que tener 8 letras o números, o más.'); return; }
      shareSay(lsSet(SHARE_KEY, v) ? 'Clave guardada. Poné la misma en el otro celular.' : 'No se pudo guardar la clave.');
    });
  }

  // ===== Render: Ajustes =====
  function renderAjustes() {
    var S = state.data.settings;
    var box = document.getElementById('ajustes-content');
    var perm = notifPerm();
    var notifGranted = perm === 'granted';
    var notifOn = isNotifOn();
    var notifStatus = perm === 'unsupported' ? 'este navegador no soporta notificaciones'
      : perm === 'denied' ? 'bloqueadas por el navegador (habilitalas en la configuración del sitio)'
      : notifOn ? 'activadas — te aviso una vez al día si hay cobros' : 'desactivadas';
    var isEmpty = state.data.clients.length === 0 && state.data.jobs.length === 0;
    var demoLabel = state.confirmKey === 'demo' ? '¿Seguro? Tocá otra vez' : 'Cargar datos de ejemplo';
    var wipeLabel = state.confirmKey === 'wipe' ? '¿Seguro? Se pierde todo' : 'Borrar todos los datos';

    var html = '';
    // Notificaciones
    html += '<div class="set-card"><div class="set-title">Notificaciones</div>' +
      '<div class="set-desc">Estado: ' + esc(notifStatus) + '</div>' +
      '<div class="set-btn-row"><button type="button" class="set-btn-primary js-notif-toggle">' +
      (notifOn ? 'Desactivar avisos' : 'Activar notificaciones') + '</button>' +
      (notifGranted ? '<button type="button" class="set-btn-ghost js-notif-test">Probar aviso</button>' : '') +
      '</div></div>';

    if (isHelper()) html = shareCardHtml() + html;
    else {
    // Aviso anticipado
    html += '<div class="set-card"><div class="set-title">Aviso anticipado por defecto</div>' +
      '<div class="set-desc tight">Cuántos días antes de cada fecha de cobro querés que aparezca el aviso (se puede cambiar por trabajo).</div>' +
      '<div class="remind-row"><input type="number" id="set-remind" min="0" max="60" value="' + esc(String(S.remindDays)) + '">' +
      '<span>días antes</span></div></div>';

    // Categorías
    html += '<div class="set-card"><div class="set-title">Categorías de servicio</div><div class="cat-list">';
    (S.categories || []).forEach(function (name, i) {
      html += '<span class="cat-tag">' + esc(name) + ' <span class="x" data-cat-rm="' + i + '">✕</span></span>';
    });
    html += '</div><div class="cat-add"><input id="set-cat-new" type="text" autocomplete="off" placeholder="Nueva categoría…">' +
      '<button type="button" class="set-btn-outline js-cat-add">Agregar</button></div></div>';

    // Categorías de gastos
    html += '<div class="set-card"><div class="set-title">Categorías de gastos</div><div class="cat-list">';
    (S.expenseCategories || []).forEach(function (name, i) {
      html += '<span class="cat-tag">' + esc(name) + ' <span class="x" data-ecat-rm="' + i + '">✕</span></span>';
    });
    html += '</div><div class="cat-add"><input id="set-ecat-new" type="text" autocomplete="off" placeholder="Nueva categoría de gasto…">' +
      '<button type="button" class="set-btn-outline js-ecat-add">Agregar</button></div></div>';

    // Datos del negocio (salen en los comprobantes)
    var biz = S.business || {};
    html += '<div class="set-card"><div class="set-title">Datos del negocio</div>' +
      '<div class="set-desc tight">Salen en los comprobantes y en el informe en PDF.</div><div class="form-stack">' +
      BIZ_FIELDS.map(function (f) {
        return '<label class="biz-f"><span class="field-label">' + esc(f[1]) + '</span>' + (f[0] === 'terms'
          ? '<textarea class="ta-sm" maxlength="600" data-biz="terms" placeholder="' + esc(f[2]) + '">' + esc(biz.terms || '') + '</textarea>'
          : '<input type="text" autocomplete="off" maxlength="80" data-biz="' + f[0] + '" placeholder="' + esc(f[2]) + '" value="' + esc(biz[f[0]] || '') + '">') + '</label>';
      }).join('') + '</div></div>';

    html += shareCardHtml();

    // Respaldo
    var dsb = daysSinceBackup();
    var lastTxt = dsb === null ? 'Todavía no guardaste ninguna copia.'
      : dsb === 0 ? 'Última copia: hoy.'
      : dsb === 1 ? 'Última copia: ayer.'
      : 'Última copia: hace ' + dsb + ' días.';
    var lastCls = (dsb === null || dsb >= 7) ? ' style="color:#C2452D;font-weight:600;"' : '';
    html += '<div class="set-card"><div class="set-title">Respaldo de datos</div>' +
      '<div class="set-desc tight">Guardá una copia cada tanto en tu Google Drive o correo. Si perdés el teléfono, con esa copia recuperás todo en otro.</div>' +
      '<div class="set-desc"' + lastCls + '>' + esc(lastTxt) + '</div>' +
      '<button type="button" class="set-btn-primary set-btn-full js-cloud">☁ Guardar copia en la nube</button>' +
      '<div class="set-btn-row" style="margin-top:8px;">' +
      '<button type="button" class="set-btn-ghost js-import">Importar respaldo</button>' +
      '<button type="button" class="set-btn-ghost js-export">Exportar copia cifrada</button></div>' +
      '<div class="set-hint">La copia en la nube se abre sin PIN (recuperás aunque lo olvides). La cifrada se abre con tu PIN.</div>' +
      (ajustesMsg ? '<div class="set-msg">' + esc(ajustesMsg) + '</div>' : '') + '</div>';

    // Datos de la app
    html += '<div class="set-card"><div class="set-title">Datos de la aplicación</div>' +
      '<div class="set-desc">' + (isEmpty
        ? 'La app está vacía y lista para cargar tus datos. Si querés ver un ejemplo de cómo se usa, podés cargar datos de muestra (después borralos).'
        : 'Cuando quieras vaciar todo y empezar de cero, borrá los datos.') + '</div>' +
      '<div class="set-btn-row">' +
      (isEmpty ? '<button type="button" class="set-btn-ghost js-demo">' + esc(demoLabel) + '</button>' : '') +
      '<button type="button" class="set-btn-danger js-wipe">' + esc(wipeLabel) + '</button></div></div>';

    } // fin: solo en el celular principal
    // Seguridad (PIN + dispositivos)
    if (cryptoOk) {
      var devs = devices();
      var myId = deviceId();
      html += '<div class="set-card"><div class="set-title">Seguridad</div>' +
        '<div class="set-desc">La app se abre con tu PIN (de 6 a 10 números) y se bloquea sola tras unos minutos sin usarla. Tras varios PIN equivocados se bloquea un rato (y cada vez más), para frenar a quien intente adivinarlo. El respaldo se exporta cifrado.</div>' +
        '<div class="set-btn-row" style="margin-bottom:12px;"><button type="button" class="set-btn-primary js-change-pin">Cambiar PIN</button>' +
        '<button type="button" class="set-btn-ghost js-lock-now">Bloquear ahora</button></div>' +
        '<div class="set-desc tight">Dispositivos autorizados · ' + devs.length + ' / 4</div><div class="dev-list">';
      if (devs.length) {
        devs.forEach(function (dv) {
          html += '<div class="dev-item"><div><span class="lock-dev-name">' + esc(dv.name || 'Dispositivo') +
            '</span>' + (dv.id === myId ? '<span class="dev-this">este</span>' : '') +
            '<div class="lock-dev-meta">Agregado ' + esc(dd(dv.added)) + '</div></div>' +
            '<button type="button" class="lock-dev-rm" data-dev-rm="' + esc(dv.id) + '">Quitar</button></div>';
        });
      } else {
        html += '<div class="set-desc" style="margin:0;">Todavía no hay dispositivos registrados.</div>';
      }
      html += '</div></div>';
    }

    // Pie con logo + versión
    html += '<div class="ajustes-footer"><img src="assets/jgm-logo.png" alt="JGM SERVICIOS">' +
      '<span>Gestor de clientes, cobros y stock · v0.3.0</span></div>';

    box.innerHTML = html;

    box.querySelector('.js-notif-toggle').addEventListener('click', toggleNotif);
    var testBtn = box.querySelector('.js-notif-test');
    if (testBtn) testBtn.addEventListener('click', testNotif);
    wireShareCard(box);
    if (!isHelper()) wireMainSettings(box);
    var chg = box.querySelector('.js-change-pin');
    if (chg) chg.addEventListener('click', changePinFlow);
    var lk = box.querySelector('.js-lock-now');
    if (lk) lk.addEventListener('click', lockAppNow);
    box.querySelectorAll('[data-dev-rm]').forEach(function (el) {
      el.addEventListener('click', function () {
        var rid = el.getAttribute('data-dev-rm');
        mutate(function (d) { d.settings.devices = (d.settings.devices || []).filter(function (x) { return x.id !== rid; }); });
        toast('Dispositivo quitado.');
      });
    });
  }

  // Controles de Ajustes que solo existen en el celular principal
  function wireMainSettings(box) {
    box.querySelector('#set-remind').addEventListener('change', function (e) {
      var v = Math.max(0, Math.min(60, Number(e.target.value) || 0));
      mutate(function (d) { d.settings.remindDays = v; });
    });
    box.querySelectorAll('[data-biz]').forEach(function (el) {
      el.addEventListener('change', function () {
        var k = el.getAttribute('data-biz'), v = el.value.trim();
        // sin volver a dibujar: si no, se pierde el campo que se está tocando
        var copy = JSON.parse(JSON.stringify(state.data));
        copy.settings.business = Object.assign({}, copy.settings.business);
        copy.settings.business[k] = v;
        if (persist(copy)) { state.data = copy; toast('Guardado.'); } else toast(FULL_MSG, 7000);
      });
    });
    box.querySelectorAll('[data-cat-rm]').forEach(function (el) {
      el.addEventListener('click', function () {
        var i = Number(el.getAttribute('data-cat-rm'));
        mutate(function (d) { d.settings.categories.splice(i, 1); });
      });
    });
    var addCat = function () {
      var input = box.querySelector('#set-cat-new');
      var v = (input.value || '').trim();
      if (!v) return;
      mutate(function (d) { if (d.settings.categories.indexOf(v) === -1) d.settings.categories.push(v); });
    };
    box.querySelector('.js-cat-add').addEventListener('click', addCat);
    box.querySelector('#set-cat-new').addEventListener('keydown', function (e) { if (e.key === 'Enter') addCat(); });
    box.querySelectorAll('[data-ecat-rm]').forEach(function (el) {
      el.addEventListener('click', function () {
        var i = Number(el.getAttribute('data-ecat-rm'));
        mutate(function (d) { d.settings.expenseCategories.splice(i, 1); });
      });
    });
    var addECat = function () {
      var input = box.querySelector('#set-ecat-new');
      var v = (input.value || '').trim();
      if (!v) return;
      mutate(function (d) { if (d.settings.expenseCategories.indexOf(v) === -1) d.settings.expenseCategories.push(v); });
    };
    box.querySelector('.js-ecat-add').addEventListener('click', addECat);
    box.querySelector('#set-ecat-new').addEventListener('keydown', function (e) { if (e.key === 'Enter') addECat(); });
    box.querySelector('.js-cloud').addEventListener('click', doCloudBackup);
    box.querySelector('.js-export').addEventListener('click', doExport);
    box.querySelector('.js-import').addEventListener('click', function () { document.getElementById('import-input').click(); });
    var demoBtn = box.querySelector('.js-demo');
    if (demoBtn) demoBtn.addEventListener('click', function () { confirm2('demo', loadDemo); });
    box.querySelector('.js-wipe').addEventListener('click', function () { confirm2('wipe', wipeAll); });
  }

  // ===== Render: visor de fotos =====
  var viewerEl = document.getElementById('photo-viewer');
  function renderViewer() {
    var vs = state.viewer;
    if (!vs) { viewerEl.hidden = true; return; }
    var owner = photoOwner(vs.kind, vs.id);
    var list = owner ? (owner.photos || []) : [];
    if (!list.length) { state.viewer = null; viewerEl.hidden = true; return; }
    var idx = Math.max(0, Math.min(vs.idx, list.length - 1));
    var ph = list[idx];
    var multi = list.length > 1;
    document.getElementById('vw-img').src = state.photoCache[ph.id] || PIXEL;
    document.getElementById('vw-label').textContent =
      'Foto ' + (idx + 1) + ' de ' + list.length + (ph.date ? ' · ' + dd(ph.date) : '');
    document.getElementById('vw-nav').hidden = !multi;
    document.getElementById('vw-counter').textContent = (idx + 1) + ' / ' + list.length;
    document.getElementById('vw-del').textContent =
      state.confirmKey === 'delph:' + ph.id ? '¿Seguro? Tocá otra vez' : 'Eliminar foto';
    viewerEl.hidden = false;
  }

  // ===== Render principal =====
  function render() {
    var view = state.view;
    document.body.classList.toggle('is-helper', isHelper());
    var t = titles()[view];

    // pantallas (la vista 'cliente' vive en su propia sección)
    document.querySelectorAll('.screen').forEach(function (s) {
      s.classList.toggle('active', s.id === 'screen-' + view);
    });

    // nav activa: cada subpantalla resalta su pestaña madre
    var navView = view === 'cliente' ? 'clientes'
      : (view === 'regmes' || view === 'gastos' || view === 'personal') ? 'registro'
      : (view === 'producto' || view === 'compras' || view === 'fallados' || view === 'salidas') ? 'stock'
      : view;
    document.querySelectorAll('[data-nav]').forEach(function (el) {
      if (el.classList.contains('nav-item') || el.classList.contains('tab-item')) {
        el.classList.toggle('active', el.getAttribute('data-nav') === navView);
      }
    });

    // títulos
    document.querySelector('.js-page-title').textContent = t[0];
    document.querySelector('.js-page-sub').textContent = t[1];

    // header móvil: logo en Inicio, título en el resto
    document.querySelector('.js-mobile-logo').hidden = view !== 'inicio';
    var mTitle = document.querySelector('.js-mobile-title');
    mTitle.hidden = view === 'inicio';
    mTitle.textContent = t[0];

    // botón "+ Cliente" solo en Clientes (escritorio)
    document.querySelector('.js-new-client').hidden = view !== 'clientes';

    // campanita (vencidos + hoy)
    var u = urgentCounts();
    var bell = u.venc + u.hoy;
    document.querySelectorAll('.js-bell-badge').forEach(function (b) {
      b.textContent = bell;
      b.hidden = bell === 0;
    });

    // total por cobrar (sidebar)
    document.querySelector('.js-total').textContent = fmtG(totalPending());

    // contenido dinámico
    if (view === 'inicio') renderInicio();
    if (view === 'clientes') renderClientesList();
    if (view === 'cliente') renderCliente();
    if (view === 'cobros') renderCobros();
    if (view === 'registro') renderRegistro();
    if (view === 'regmes') renderRegMonth();
    if (view === 'gastos') renderGastos();
    if (view === 'personal') renderPersonal();
    if (view === 'stock') renderStock();
    if (view === 'producto') renderProducto();
    if (view === 'compras') renderCompras();
    if (view === 'fallados') renderFallados();
    if (view === 'salidas') renderSalidas();
    if (view === 'ajustes') renderAjustes();

    // visor de fotos (overlay, independiente de la pantalla)
    renderViewer();
  }

  // ===== Eventos globales =====
  document.querySelectorAll('[data-nav]').forEach(function (el) {
    el.addEventListener('click', function () { go(el.getAttribute('data-nav')); });
  });
  document.querySelectorAll('.js-new-job').forEach(function (el) {
    el.addEventListener('click', function () {
      openNewJob(state.view === 'cliente' ? state.clientId : null);
    });
  });
  document.querySelectorAll('.js-new-client').forEach(function (el) {
    el.addEventListener('click', function () { openClientModal(null); });
  });
  document.getElementById('search-input').addEventListener('input', function (e) {
    state.search = e.target.value;
    renderClientesList();
  });

  // modal cliente
  modalEl.addEventListener('click', function (e) { if (e.target === modalEl) closeClientModal(); });
  document.getElementById('cf-cancel').addEventListener('click', closeClientModal);
  document.getElementById('cf-save').addEventListener('click', submitClient);
  document.getElementById('cf-name').addEventListener('keydown', function (e) { if (e.key === 'Enter') submitClient(); });

  // modal trabajo
  jobModalEl.addEventListener('click', function (e) { if (e.target === jobModalEl) closeJobModal(); });
  document.getElementById('jf-cancel').addEventListener('click', closeJobModal);
  document.getElementById('jf-save').addEventListener('click', submitJob);
  document.getElementById('jf-contado').addEventListener('click', function () { jForm.credit = false; renderJobModalDynamic(); });
  document.getElementById('jf-credito').addEventListener('click', function () { jForm.credit = true; renderJobModalDynamic(); });
  document.getElementById('jf-add-due').addEventListener('click', function () {
    var v = document.getElementById('jf-due-new').value;
    if (!v) return;
    jForm.dues.push({ date: v });
    jForm.dues.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    document.getElementById('jf-due-new').value = addDaysIso(v, 30);
    renderJobModalDynamic();
  });
  moneyInput(document.getElementById('jf-price'));
  document.getElementById('jf-price')._onMoney = updateJobPreview;
  moneyInput(document.getElementById('jf-down'));
  document.getElementById('jf-down')._onMoney = updateJobPreview;
  document.getElementById('jf-add-item').addEventListener('click', function () {
    jForm.items.push(newSoldItem('', jForm.priceType));
    renderSoldItemRows('jf-items', jForm, updateJobPreview);
    updateJobPreview();
  });

  // modal venta
  saleModalEl.addEventListener('click', function (e) { if (e.target === saleModalEl) closeSaleModal(); });
  document.getElementById('vf-cancel').addEventListener('click', closeSaleModal);
  document.getElementById('vf-save').addEventListener('click', submitSale);
  document.getElementById('vf-contado').addEventListener('click', function () { vForm.credit = false; renderSaleModalDynamic(); });
  document.getElementById('vf-credito').addEventListener('click', function () { vForm.credit = true; renderSaleModalDynamic(); });
  document.getElementById('vf-add-item').addEventListener('click', function () {
    vForm.items.push(newSoldItem('', vForm.priceType));
    renderSaleModalDynamic();
  });
  document.getElementById('vf-add-both').addEventListener('click', function () {
    // agrega motor y bomba juntos ("ambas"), cada uno con su precio sugerido
    var byCat = function (cat) {
      return activeProducts().find(function (p) { return p.category === cat && (Number(p.stock) || 0) > 0; }) ||
        activeProducts().find(function (p) { return p.category === cat; });
    };
    var motor = byCat('Motor'), bomba = byCat('Bomba');
    vForm.items.push(newSoldItem(motor && motor.id, vForm.priceType));
    vForm.items.push(newSoldItem(bomba && bomba.id, vForm.priceType));
    renderSaleModalDynamic();
  });
  moneyInput(document.getElementById('vf-down'));
  document.getElementById('vf-down')._onMoney = updateSalePreview;
  clearErrOnInput(['vf-client'], 'vf-err');

  // modal pago
  payModalEl.addEventListener('click', function (e) { if (e.target === payModalEl) closePayModal(); });
  document.getElementById('pf-cancel').addEventListener('click', closePayModal);
  document.getElementById('pf-save').addEventListener('click', submitPay);
  moneyInput(document.getElementById('pf-amount'));
  document.getElementById('pf-amount')._onMoney = updatePayPreview;
  document.getElementById('pf-all').addEventListener('click', function () {
    var x = payDebtor(pForm.kind, pForm.id);
    if (!x) return;
    document.getElementById('pf-amount').value = dots(payDebtorBalance(pForm.kind, x));
    updatePayPreview();
  });
  document.getElementById('pf-half').addEventListener('click', function () {
    var x = payDebtor(pForm.kind, pForm.id);
    if (!x) return;
    document.getElementById('pf-amount').value = dots(Math.round(payDebtorBalance(pForm.kind, x) / 2));
    updatePayPreview();
  });
  // selector de deuda (pago desde la ficha con varios trabajos/ventas con saldo)
  document.getElementById('pf-job').addEventListener('change', function (e) {
    var parts = String(e.target.value || '').split(':');
    var kind = parts[0], id = parts[1];
    var x = payDebtor(kind, id);
    if (!x) return;
    pForm.kind = kind;
    pForm.id = id;
    var c = state.data.clients.find(function (y) { return y.id === x.clientId; });
    document.getElementById('pf-sub').textContent = (c ? c.name : '') + ' — ' + payDebtorLabel(kind, x);
    document.getElementById('pf-saldo').textContent = fmtG(payDebtorBalance(kind, x));
    updatePayPreview();
  });

  // limpiar errores apenas se corrige el dato
  function clearErrOnInput(inputIds, errId) {
    inputIds.forEach(function (id) {
      var el = document.getElementById(id);
      var ev = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(ev, function () { document.getElementById(errId).hidden = true; });
    });
  }
  clearErrOnInput(['cf-name'], 'cf-err');
  clearErrOnInput(['jf-client', 'jf-price', 'jf-down'], 'jf-err');
  clearErrOnInput(['pf-amount'], 'pf-err');

  // modal gasto
  expModalEl.addEventListener('click', function (e) { if (e.target === expModalEl) closeExpModal(); });
  document.getElementById('ef-cancel').addEventListener('click', closeExpModal);
  document.getElementById('ef-save').addEventListener('click', submitExpense);
  moneyInput(document.getElementById('ef-amount'));
  clearErrOnInput(['ef-amount', 'ef-staff'], 'ef-err');

  // modal personal
  staffModalEl.addEventListener('click', function (e) { if (e.target === staffModalEl) closeStaffModal(); });
  document.getElementById('sf-cancel').addEventListener('click', closeStaffModal);
  document.getElementById('sf-save').addEventListener('click', submitStaff);
  document.getElementById('sf-name').addEventListener('keydown', function (e) { if (e.key === 'Enter') submitStaff(); });
  clearErrOnInput(['sf-name'], 'sf-err');

  // modal producto
  prodModalEl.addEventListener('click', function (e) { if (e.target === prodModalEl) closeProductModal(); });
  document.getElementById('prf-cancel').addEventListener('click', closeProductModal);
  document.getElementById('prf-save').addEventListener('click', submitProduct);
  document.getElementById('prf-name').addEventListener('keydown', function (e) { if (e.key === 'Enter') submitProduct(); });
  moneyInput(document.getElementById('prf-price'));
  moneyInput(document.getElementById('prf-resale'));
  moneyInput(document.getElementById('prf-minprice'));
  clearErrOnInput(['prf-name', 'prf-price', 'prf-resale', 'prf-minprice'], 'prf-err');

  // modal compra
  purModalEl.addEventListener('click', function (e) { if (e.target === purModalEl) closePurchaseModal(); });
  document.getElementById('buf-cancel').addEventListener('click', closePurchaseModal);
  document.getElementById('buf-save').addEventListener('click', submitPurchase);
  moneyInput(document.getElementById('buf-total'));
  clearErrOnInput(['buf-total', 'buf-paid', 'buf-items'], 'buf-err');
  document.getElementById('buf-items').addEventListener('input', function () { buForm.shortOk = false; });
  document.getElementById('buf-import').addEventListener('click', function () { buForm.type = 'import'; renderPurchaseForm(); });
  document.getElementById('buf-local').addEventListener('click', function () { buForm.type = 'local'; renderPurchaseForm(); });
  document.getElementById('buf-add-item').addEventListener('click', function () {
    buForm.items.push({ kind: 'item', productId: '', qty: 1, unitBase: 0 });
    renderPurchaseForm();
  });
  document.getElementById('buf-add-set').addEventListener('click', function () {
    buForm.items.push({ kind: 'set', motorId: '', bombaId: '', qty: 1, setPrice: 0, motorPart: 0 });
    renderPurchaseForm();
  });
  moneyInput(document.getElementById('buf-paid'));

  // modal llegada de mercadería
  rcvModalEl.addEventListener('click', function (e) { if (e.target === rcvModalEl) closeReceiveModal(); });
  document.getElementById('rcf-cancel').addEventListener('click', closeReceiveModal);
  document.getElementById('rcf-save').addEventListener('click', submitReceive);
  moneyInput(document.getElementById('rcf-total'));
  document.getElementById('rcf-total').addEventListener('input', function () {
    document.getElementById('rcf-err').hidden = true;
    renderReceivePreview();
  });

  // modal ajuste de stock
  adjModalEl.addEventListener('click', function (e) { if (e.target === adjModalEl) closeAdjustModal(); });
  document.getElementById('ajf-cancel').addEventListener('click', closeAdjustModal);
  document.getElementById('ajf-save').addEventListener('click', submitAdjust);
  [['ajf-m-loss', 'loss'], ['ajf-m-initial', 'initial'], ['ajf-m-count', 'count']].forEach(function (x) {
    document.getElementById(x[0]).addEventListener('click', function () { ajForm.mode = x[1]; renderAdjustForm(); });
  });
  document.getElementById('ajf-real').addEventListener('click', function () { ajForm.est = false; renderAdjustForm(); });
  document.getElementById('ajf-est').addEventListener('click', function () { ajForm.est = true; renderAdjustForm(); });
  document.getElementById('ajf-qty').addEventListener('input', renderAdjustForm);
  moneyInput(document.getElementById('ajf-cost'));
  clearErrOnInput(['ajf-cost', 'ajf-reason'], 'ajf-err');

  // modal cambio / devolución
  retModalEl.addEventListener('click', function (e) { if (e.target === retModalEl) closeReturnModal(); });
  document.getElementById('rtf-cancel').addEventListener('click', closeReturnModal);
  document.getElementById('rtf-save').addEventListener('click', submitReturn);
  document.getElementById('rtf-item').addEventListener('change', pickReturnItem);
  [['exchange', 'mode'], ['return', 'mode'], ['stock', 'to'], ['failed', 'to']].forEach(function (x) {
    document.getElementById((x[1] === 'mode' ? 'rtf-m-' : 'rtf-to-') + x[0]).addEventListener('click', function () { rtForm[x[1]] = x[0]; renderReturnForm(); });
  });
  moneyInput(document.getElementById('rtf-amount'));
  document.getElementById('rtf-amount').addEventListener('input', renderReturnForm);

  // modal posponer / fijar fecha
  postModalEl.addEventListener('click', function (e) { if (e.target === postModalEl) closePostModal(); });
  document.getElementById('pp-cancel').addEventListener('click', closePostModal);
  document.getElementById('pp-save').addEventListener('click', submitPost);
  document.querySelectorAll('[data-pp]').forEach(function (el) {
    el.addEventListener('click', function () {
      document.getElementById('pp-date').value = addDaysIso(todayIso(), Number(el.getAttribute('data-pp')));
      document.getElementById('pp-err').hidden = true;
    });
  });
  document.getElementById('pp-date').addEventListener('input', function () {
    document.getElementById('pp-err').hidden = true;
  });

  // Escape cierra el visor o el modal abierto
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (!viewerEl.hidden) { closeViewer(); return; }
    if (!modalEl.hidden) closeClientModal();
    if (!jobModalEl.hidden) closeJobModal();
    if (!payModalEl.hidden) closePayModal();
    if (!postModalEl.hidden) closePostModal();
    if (!expModalEl.hidden) closeExpModal();
    if (!staffModalEl.hidden) closeStaffModal();
    if (!prodModalEl.hidden) closeProductModal();
    if (!purModalEl.hidden) closePurchaseModal();
    if (!rcvModalEl.hidden) closeReceiveModal();
    if (!adjModalEl.hidden) closeAdjustModal();
    if (!saleModalEl.hidden) closeSaleModal();
    if (!retModalEl.hidden) closeReturnModal();
  });
  // flechas del teclado en el visor (escritorio)
  document.addEventListener('keydown', function (e) {
    if (viewerEl.hidden) return;
    if (e.key === 'ArrowLeft') document.getElementById('vw-prev').click();
    if (e.key === 'ArrowRight') document.getElementById('vw-next').click();
  });

  // input de fotos oculto
  var photoInput = document.getElementById('photo-input');
  photoInput.addEventListener('change', function (e) {
    var fs = Array.prototype.slice.call(e.target.files || []);
    e.target.value = '';
    if (_photoTarget) addPhotosTo(_photoTarget.kind, _photoTarget.id, fs);
  });

  // input de importación de respaldo
  document.getElementById('import-input').addEventListener('change', function (e) {
    var file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (file) doImportFile(file);
  });

  // visor de fotos
  function closeViewer() { if (state.viewer) { state.viewer = null; histConsume(); } state.confirmKey = null; render(); }
  viewerEl.addEventListener('click', function (e) { if (e.target === viewerEl) closeViewer(); });
  document.getElementById('vw-close').addEventListener('click', closeViewer);
  document.getElementById('vw-stage').addEventListener('click', function (e) { e.stopPropagation(); });
  document.getElementById('vw-actions').addEventListener('click', function (e) { e.stopPropagation(); });
  document.getElementById('vw-prev').addEventListener('click', function () {
    var vs = state.viewer; if (!vs) return;
    var owner = photoOwner(vs.kind, vs.id);
    var n = owner ? (owner.photos || []).length : 0; if (!n) return;
    state.viewer = { kind: vs.kind, id: vs.id, idx: (vs.idx - 1 + n) % n };
    state.confirmKey = null;
    render();
  });
  document.getElementById('vw-next').addEventListener('click', function () {
    var vs = state.viewer; if (!vs) return;
    var owner = photoOwner(vs.kind, vs.id);
    var n = owner ? (owner.photos || []).length : 0; if (!n) return;
    state.viewer = { kind: vs.kind, id: vs.id, idx: (vs.idx + 1) % n };
    state.confirmKey = null;
    render();
  });
  document.getElementById('vw-del').addEventListener('click', function () {
    var vs = state.viewer; if (!vs) return;
    var owner = photoOwner(vs.kind, vs.id);
    var list = owner ? (owner.photos || []) : [];
    if (!list.length) return;
    var ph = list[Math.max(0, Math.min(vs.idx, list.length - 1))];
    confirm2('delph:' + ph.id, function () { delPhotoFrom(vs.kind, vs.id, ph.id); });
  });

  // =====================================================================
  // ===== Seguridad: PIN de acceso, bloqueo y dispositivos ==============
  // =====================================================================
  var LOCK_KEY = 'jgm_lock_v1';
  var ATT_KEY = 'jgm_lock_att_v1';
  var DEVID_KEY = 'jgm_device_id';
  var PBKDF2_ITER = 150000;
  var cryptoOk = !!(window.crypto && crypto.subtle && crypto.getRandomValues);
  var unlocked = false;
  var sessionPin = null;
  var lockMode = 'unlock';

  // --- (A) control de intentos fallidos: persistente y con espera creciente ---
  // Se guarda en localStorage para que cerrar/reabrir la app NO reinicie el contador.
  function loadAtt() {
    try { return JSON.parse(localStorage.getItem(ATT_KEY)) || { fails: 0, until: 0 }; }
    catch (e) { return { fails: 0, until: 0 }; }
  }
  function saveAtt(a) { try { localStorage.setItem(ATT_KEY, JSON.stringify(a)); } catch (e) {} }
  function clearAtt() { try { localStorage.removeItem(ATT_KEY); } catch (e) {} }
  // segundos de bloqueo según cuántas veces se erró el PIN (escala hacia arriba)
  function lockSecsFor(fails) {
    if (fails < 5) return 0;
    if (fails === 5) return 30;       // 30 s
    if (fails === 6) return 60;       // 1 min
    if (fails === 7) return 5 * 60;   // 5 min
    if (fails === 8) return 15 * 60;  // 15 min
    if (fails === 9) return 30 * 60;  // 30 min
    return 60 * 60;                   // 1 h (10 o más)
  }
  function fmtWait(ms) {
    var s = Math.ceil(ms / 1000);
    if (s < 60) return s + (s === 1 ? ' segundo' : ' segundos');
    var m = Math.ceil(s / 60);
    return m + (m === 1 ? ' minuto' : ' minutos');
  }

  // --- utilidades cripto ---
  function ab2b64(buf) {
    var b = new Uint8Array(buf), s = '';
    for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s);
  }
  function b642ab(s) {
    var bin = atob(s), b = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
    return b.buffer;
  }
  function randBytes(n) { return crypto.getRandomValues(new Uint8Array(n)); }
  function deriveBits(pin, saltAb, iter) {
    return crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
      .then(function (k) {
        return crypto.subtle.deriveBits({ name: 'PBKDF2', salt: saltAb, iterations: iter, hash: 'SHA-256' }, k, 256);
      });
  }
  function deriveAesKey(pin, saltAb, iter) {
    return crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey'])
      .then(function (k) {
        return crypto.subtle.deriveKey(
          { name: 'PBKDF2', salt: saltAb, iterations: iter, hash: 'SHA-256' },
          k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      });
  }
  function hasLock() { return !!localStorage.getItem(LOCK_KEY); }
  function setPin(pin) {
    var salt = randBytes(16);
    return deriveBits(pin, salt.buffer, PBKDF2_ITER).then(function (bits) {
      localStorage.setItem(LOCK_KEY, JSON.stringify({ salt: ab2b64(salt.buffer), iter: PBKDF2_ITER, hash: ab2b64(bits) }));
    });
  }
  function verifyPin(pin) {
    var rec;
    try { rec = JSON.parse(localStorage.getItem(LOCK_KEY)); } catch (e) { return Promise.resolve(false); }
    if (!rec) return Promise.resolve(false);
    return deriveBits(pin, b642ab(rec.salt), rec.iter).then(function (bits) { return ab2b64(bits) === rec.hash; });
  }
  function encryptBackup(obj) { return encryptWith(sessionPin, obj); }
  function decryptBackup(env) { return decryptWith(sessionPin, env); }
  function encryptWith(pass, obj) {
    var salt = randBytes(16), iv = randBytes(12);
    return deriveAesKey(pass, salt.buffer, PBKDF2_ITER).then(function (key) {
      return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, new TextEncoder().encode(JSON.stringify(obj)));
    }).then(function (ct) {
      return { jgm: 'backup', v: 1, alg: 'AES-GCM', kdf: 'PBKDF2-SHA256', iter: PBKDF2_ITER,
        salt: ab2b64(salt.buffer), iv: ab2b64(iv.buffer), data: ab2b64(ct) };
    });
  }
  function decryptWith(pass, env) {
    return deriveAesKey(pass, b642ab(env.salt), env.iter || PBKDF2_ITER).then(function (key) {
      return crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(b642ab(env.iv)) }, key, b642ab(env.data));
    }).then(function (pt) { return JSON.parse(new TextDecoder().decode(pt)); });
  }

  // --- registro de dispositivos (máx. 4) ---
  function deviceId() {
    var id = localStorage.getItem(DEVID_KEY);
    if (!id) { id = uid() + uid(); localStorage.setItem(DEVID_KEY, id); }
    return id;
  }
  function guessDeviceName() {
    var ua = navigator.userAgent || '';
    if (/iPhone/.test(ua)) return 'iPhone';
    if (/iPad/.test(ua)) return 'iPad';
    if (/Android/.test(ua)) return 'Android';
    if (/Windows/.test(ua)) return 'Windows';
    if (/Mac/.test(ua)) return 'Mac';
    if (/Linux/.test(ua)) return 'Linux';
    return 'Dispositivo';
  }
  function devices() { return (state.data.settings.devices || []); }
  function deviceRegistered() {
    var id = deviceId();
    return devices().some(function (x) { return x.id === id; });
  }
  function registerDeviceIfNeeded() {
    if (deviceRegistered()) return;
    var id = deviceId();
    mutate(function (d) {
      d.settings.devices = d.settings.devices || [];
      d.settings.devices.push({ id: id, name: guessDeviceName(), added: todayIso() });
    });
  }
  function ensureDevice() { /* usado tras importar: no fuerza registro */ }

  // --- DOM de la pantalla de bloqueo ---
  var lockEl = document.getElementById('lock-screen');
  var lkTitle = document.getElementById('lock-title');
  var lkSub = document.getElementById('lock-sub');
  var lkIn1 = document.getElementById('lock-input');
  var lkIn2 = document.getElementById('lock-input2');
  var lkErr = document.getElementById('lock-err');
  var lkGo = document.getElementById('lock-go');
  var lkForgot = document.getElementById('lock-forgot');
  var lkDevices = document.getElementById('lock-devices');
  var appEl = document.querySelector('.app');

  function lockErr(msg) { lkErr.textContent = msg; lkErr.hidden = !msg; }

  // --- (A) cuenta regresiva viva mientras dura el bloqueo por intentos ---
  var cdT = null;
  function stopCountdown() { clearTimeout(cdT); cdT = null; }
  function tickCountdown() {
    var att = loadAtt();
    var rem = att.until - Date.now();
    if (rem <= 0) {
      stopCountdown();
      lkIn1.disabled = false; lkGo.disabled = false;
      lockErr('');
      try { lkIn1.focus(); } catch (e) {}
      return;
    }
    lkIn1.disabled = true; lkGo.disabled = true;
    lockErr('Demasiados intentos. Esperá ' + fmtWait(rem) + ' e intentá de nuevo.');
    cdT = setTimeout(tickCountdown, 500);
  }

  function openLock(mode) {
    lockMode = mode;
    stopCountdown();
    lkIn1.value = ''; lkIn2.value = '';
    lockErr('');
    lkIn1.disabled = false;
    lkDevices.hidden = true; lkDevices.innerHTML = '';
    lkIn1.hidden = false; lkGo.hidden = false; lkGo.disabled = false;
    if (mode === 'create' || mode === 'change') {
      lkTitle.textContent = mode === 'change' ? 'Nuevo PIN' : 'Creá tu PIN';
      lkSub.textContent = 'Elegí un PIN de 6 a 10 números para proteger tus datos.';
      lkIn1.placeholder = 'PIN nuevo'; lkIn2.hidden = false; lkForgot.hidden = true;
      lkGo.textContent = 'Guardar PIN';
    } else if (mode === 'unlock') {
      lkTitle.textContent = 'Ingresá tu PIN';
      lkSub.textContent = 'Desbloqueá para ver tus datos.';
      lkIn1.placeholder = 'PIN'; lkIn2.hidden = true; lkForgot.hidden = false;
      lkGo.textContent = 'Entrar';
    }
    appEl.hidden = true;
    lockEl.hidden = false;
    // si quedó un bloqueo pendiente de intentos previos, retomar la cuenta regresiva
    if (mode === 'unlock') {
      var att = loadAtt();
      if (att.until && att.until > Date.now()) { tickCountdown(); return; }
    }
    setTimeout(function () { lkIn1.focus(); }, 50);
  }
  function showDeviceLimit(pin) {
    lockMode = 'limit';
    lkTitle.textContent = 'Demasiados dispositivos';
    lkSub.textContent = 'Esta app está limitada a 4 dispositivos. Quitá uno para usar este.';
    lkIn1.hidden = true; lkIn2.hidden = true; lkGo.hidden = true; lkForgot.hidden = true;
    lockErr('');
    lkDevices.hidden = false;
    var html = '';
    devices().forEach(function (dv) {
      html += '<div class="lock-dev-row"><div><div class="lock-dev-name">' + esc(dv.name || 'Dispositivo') + '</div>' +
        '<div class="lock-dev-meta">Agregado ' + esc(dd(dv.added)) + '</div></div>' +
        '<button type="button" class="lock-dev-rm" data-rm="' + esc(dv.id) + '">Quitar</button></div>';
    });
    lkDevices.innerHTML = html;
    lkDevices.querySelectorAll('[data-rm]').forEach(function (el) {
      el.addEventListener('click', function () {
        var rid = el.getAttribute('data-rm');
        mutate(function (d) { d.settings.devices = (d.settings.devices || []).filter(function (x) { return x.id !== rid; }); });
        if (devices().length < 4) enterApp(pin); else showDeviceLimit(pin);
      });
    });
    appEl.hidden = true;
    lockEl.hidden = false;
  }
  var autoT = null;
  function startAuto() { clearTimeout(autoT); autoT = setTimeout(function () { if (unlocked) lockNow(); }, 3 * 60 * 1000); }
  function bumpAuto() { if (unlocked) startAuto(); }
  function lockNow() {
    unlocked = false; sessionPin = null;
    clearTimeout(autoT);
    openLock('unlock');
  }
  function enterApp(pin) {
    if (isHelper() && !helper) { loadHelper().then(function () { enterApp(pin); }); return; }
    sessionPin = pin;
    if (!deviceRegistered() && devices().length >= 4) { showDeviceLimit(pin); return; }
    // con la memoria llena igual hay que poder entrar (para sacar una copia)
    try { registerDeviceIfNeeded(); } catch (e) { if (!(e instanceof StorageFullError)) throw e; }
    // pedir al navegador que no borre los datos si le falta espacio
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (e) {}
    unlocked = true;
    lockEl.hidden = true;
    appEl.hidden = false;
    render();
    startAuto();
  }
  function handleLockGo() {
    var v1 = (lkIn1.value || '').trim();
    if (lockMode === 'create' || lockMode === 'change') {
      var v2 = (lkIn2.value || '').trim();
      if (!/^\d{6,10}$/.test(v1)) { lockErr('El PIN debe tener de 6 a 10 números.'); return; }
      if (v1 !== v2) { lockErr('Los PIN no coinciden.'); return; }
      setPin(v1).then(function () {
        if (lockMode === 'change') {
          sessionPin = v1;
          lockEl.hidden = true; appEl.hidden = false;
          toast('PIN actualizado.');
          render();
          startAuto();
        } else {
          enterApp(v1);
        }
      }).catch(function () { lockErr('No se pudo guardar el PIN.'); });
      return;
    }
    // unlock
    var att = loadAtt();
    if (att.until && att.until > Date.now()) { tickCountdown(); return; }
    if (!v1) { lockErr('Ingresá tu PIN.'); return; }
    lkGo.disabled = true;
    verifyPin(v1).then(function (ok) {
      lkGo.disabled = false;
      if (ok) { clearAtt(); stopCountdown(); vib(30); enterApp(v1); return; }
      // fallo: registra el intento y aplica espera creciente (persistente)
      var a = loadAtt();
      a.fails = (a.fails || 0) + 1;
      var secs = lockSecsFor(a.fails);
      if (secs) a.until = Date.now() + secs * 1000;
      saveAtt(a);
      lkIn1.value = '';
      if (secs) { tickCountdown(); return; }
      var left = 5 - a.fails;
      lockErr('PIN incorrecto.' + (left <= 2 ? ' Te queda' + (left === 1 ? '' : 'n') + ' ' + left + ' intento' + (left === 1 ? '' : 's') + ' antes del bloqueo.' : ''));
    });
  }
  lkGo.addEventListener('click', handleLockGo);
  lkIn1.addEventListener('keydown', function (e) { if (e.key === 'Enter') handleLockGo(); });
  lkIn2.addEventListener('keydown', function (e) { if (e.key === 'Enter') handleLockGo(); });
  lkIn1.addEventListener('input', function () { lockErr(''); });
  lkForgot.addEventListener('click', function () {
    if (lkForgot._armed) {
      // borra todo (PIN + datos + fotos) — recuperable desde un respaldo
      localStorage.removeItem(LOCK_KEY);
      clearAtt();
      var fresh = seedData();
      persist(fresh); state.data = fresh; state.photoCache = {}; _pp = {};
      idbClear().catch(function () {});
      [HELPER_FLAG, SHARE_KEY].forEach(function (k) { lsSet(k, ''); });
      helper = null;
      openLock('create');
      return;
    }
    lkForgot._armed = true;
    lkForgot.textContent = 'Se borrarán TODOS los datos. Tocá otra vez para confirmar';
    setTimeout(function () { lkForgot._armed = false; lkForgot.textContent = 'Olvidé mi PIN'; }, 4000);
  });
  document.addEventListener('pointerdown', bumpAuto, true);
  document.addEventListener('keydown', bumpAuto, true);
  // al volver a la app tras estar oculta un rato, re-evaluar (el timer sigue corriendo)
  document.addEventListener('visibilitychange', function () { if (!document.hidden) bumpAuto(); });

  // funciones usadas desde Ajustes (Seguridad)
  function changePinFlow() { openLock('change'); }
  function lockAppNow() { lockNow(); }

  // ===== Botón "atrás" (Android): cierra overlays o retrocede de pantalla =====
  window.addEventListener('popstate', function () {
    if (histIgnore > 0) { histIgnore--; return; }
    if (histDepth > 0) histDepth--;
    // con la app bloqueada no navegamos nada
    if (!lockEl.hidden) return;
    // 1) visor de fotos abierto
    if (!viewerEl.hidden) { state.viewer = null; state.confirmKey = null; render(); return; }
    // 2) algún modal abierto
    if (!modalEl.hidden) { modalEl.hidden = true; return; }
    if (!jobModalEl.hidden) { jobModalEl.hidden = true; return; }
    if (!payModalEl.hidden) { payModalEl.hidden = true; return; }
    if (!postModalEl.hidden) { postModalEl.hidden = true; return; }
    if (!expModalEl.hidden) { expModalEl.hidden = true; return; }
    if (!staffModalEl.hidden) { staffModalEl.hidden = true; return; }
    if (!prodModalEl.hidden) { prodModalEl.hidden = true; return; }
    if (!purModalEl.hidden) { purModalEl.hidden = true; return; }
    if (!rcvModalEl.hidden) { rcvModalEl.hidden = true; return; }
    if (!adjModalEl.hidden) { adjModalEl.hidden = true; return; }
    if (!saleModalEl.hidden) { saleModalEl.hidden = true; return; }
    if (!retModalEl.hidden) { retModalEl.hidden = true; return; }
    // 3) retroceso de pantalla: ficha -> clientes -> inicio
    if (state.view === 'cliente') {
      var from = state.clientFrom;
      state.clientFrom = null;
      state.view = from ? from.view : 'clientes';
      curViewDepth = viewDepthOf(state.view);
      state.confirmKey = null;
      render();
      window.scrollTo(0, 0);
      return;
    }
    // detalle del mes / gastos -> registro
    if (state.view === 'regmes' || state.view === 'gastos') {
      curViewDepth = 1;
      state.view = 'registro';
      state.confirmKey = null;
      render();
      window.scrollTo(0, 0);
      return;
    }
    // ficha de producto / compras -> stock
    if (['producto', 'compras', 'fallados', 'salidas'].indexOf(state.view) !== -1) {
      state.view = state.view === 'producto' && state.prodFrom ? state.prodFrom.view : 'stock';
      state.prodFrom = null;
      curViewDepth = viewDepthOf(state.view);
      state.confirmKey = null;
      render();
      window.scrollTo(0, 0);
      return;
    }
    // personales -> gastos
    if (state.view === 'personal') {
      curViewDepth = 2;
      state.view = 'gastos';
      state.confirmKey = null;
      render();
      window.scrollTo(0, 0);
      return;
    }
    if (state.view !== 'inicio') {
      curViewDepth = 0;
      state.view = 'inicio';
      state.confirmKey = null;
      render();
      window.scrollTo(0, 0);
    }
  });

  // aviso del navegador: al abrir (una vez por día) y cada hora
  setTimeout(maybeNotify, 1800);
  setInterval(maybeNotify, 60 * 60 * 1000);

  // service worker (PWA offline). No falla si el navegador no lo soporta.
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }

  // ===== Arranque: bloqueo antes de mostrar la app =====
  if (!cryptoOk) {
    // Sin WebCrypto (p. ej. abierto como archivo sin https): corre sin bloqueo
    appEl.hidden = false;
    render();
  } else if (!hasLock()) {
    openLock('create');
  } else {
    openLock('unlock');
  }

  // expuesto para fases siguientes
  window.JGM = {
    state: state,
    go: go,
    goClient: goClient,
    mutate: mutate,
    toast: toast,
    seedData: seedData,
    openClientModal: openClientModal,
    openNewJob: openNewJob,
    openEditJob: openEditJob,
    openPay: openPay,
    openPost: openPost,
    toggleNotif: toggleNotif,
    helpers: {
      uid: uid, esc: esc, initials: initials, todayIso: todayIso, dIso: dIso, addDaysIso: addDaysIso,
      daysBetween: daysBetween, dd: dd, ddShort: ddShort, fmtG: fmtG, dots: dots, mill: mill, parseMoney: parseMoney,
      jobPaid: jobPaid, jobBalance: jobBalance, urgentCounts: urgentCounts,
      totalPending: totalPending, clientBalances: clientBalances, waLink: waLink, confirm2: confirm2,
      idbGet: idbGet, idbPut: idbPut, idbClear: idbClear, resetPhotoCache: function () { state.photoCache = {}; _pp = {}; }
    }
  };
})();
