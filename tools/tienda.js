/* =====================================================================
 * US19 · la tienda, ejecutada de verdad
 *
 *   node tools/tienda.js [ruta/tienda/index.html]
 *
 * Saca el <script> de la pagina, le monta un navegador de mentira
 * alrededor (document, localStorage, fetch, AbortController) y hace el
 * viaje del comprador: catalogo normal, catalogo vacio, Notion caido, la
 * red que no contesta, el carro que sobrevive, el tope por pedido y el
 * mensaje que acaba en WhatsApp.
 *
 * Existe porque esta pagina es lo UNICO que ve alguien que llega desde
 * Instagram, y porque sus fallos no se ven mirando el codigo: se ven el
 * dia que Apps Script tarda cinco segundos o que Notion devuelve un 500.
 *
 * Regla de oro: si algo no se encuentra, esto FALLA. Nunca pasa en verde
 * por no haber mirado.
 * ===================================================================== */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ruta = process.argv[2] || path.join(__dirname, '..', 'tienda', 'index.html');
const src = fs.readFileSync(ruta, 'utf8');

let ok = 0;
const fallos = [], avisos = [];
const pasa = () => ok++;
const falla = (n, d) => fallos.push(n + (d ? '  →  ' + d : ''));
const comprobar = (n, c, d) => { if (c) pasa(); else falla(n, d); };
const igual = (n, a, b) => {
  if (a === b) pasa();
  else falla(n, 'esperaba ' + JSON.stringify(b) + ', obtuvo ' + JSON.stringify(a));
};
function abortar(motivo) {
  console.log('\nUS19 · tienda\narchivo: ' + ruta + '\n\n  ✗ ' + motivo + '\n');
  process.exit(1);
}

/* --- 0 · Tienda cerrada (25-dic-2026, cancelada por Diego) -----------
   La pagina lleva <meta name="us19-tienda" content="cerrada">. Aqui se
   comprueba que de verdad no venda. Sin la marca corre la suite entera. */

if (/<meta name="us19-tienda" content="cerrada">/.test(src)) {
  comprobar('cerrada · lo dice en el titulo', /<h1>[^<]*cerrada[^<]*<\/h1>/i.test(src));
  comprobar('cerrada · no se indexa', /<meta name="robots" content="noindex">/.test(src));
  comprobar('cerrada · no ejecuta nada ni lee el catalogo', !/<script|catalogo\.json|script\.google/i.test(src));
  comprobar('cerrada · no muestra precios', !/\$\s?\d/.test(src));
  comprobar('cerrada · quien ya pidio puede escribir', /wa\.me\/569\d{8}\?text=[^"]*pedido/.test(src));
  comprobar('cerrada · nada invita a comprar', !/quiero(%20|\s)+(encargar|comprar)/i.test(src));
  const raiz = path.join(__dirname, '..');
  ['index.html', 'sorteo/index.html', 'sitemap.xml'].forEach(function (f) {
    comprobar('cerrada · ' + f + ' ya no enlaza a la tienda', !/tienda\//.test(fs.readFileSync(path.join(raiz, f), 'utf8')));
  });
  console.log('\nUS19 · tienda (cerrada)\n' + fallos.map(f => '  ✗ ' + f).join('\n') +
    '\ncomprobaciones OK: ' + ok + '  ·  fallos: ' + fallos.length + '\n');
  process.exit(fallos.length ? 1 : 0);
}

/* --- 1 · Sacar el script de la pagina ------------------------------- */

const m = src.match(/<script>([\s\S]*?)<\/script>/);
if (!m) abortar('no encuentro el bloque <script> en la pagina');
const codigo = m[1];

['function cargar(', 'function aplicar(', 'function pintar(', 'function reconciliar(',
 'function pedirCatalogo(', 'function esc(', 'function mensaje('].forEach(function (f) {
  if (codigo.indexOf(f) < 0) abortar('el script no contiene ' + f + ')  ¿se renombro?');
});

/* --- 1 bis · Los ids, sacados de la pagina ---------------------------
   Esta suite tenia un agujero que encontro la auditoria del 8-sep: la
   lista de ids del DOM de mentira estaba escrita A MANO, asi que
   renombrar `id="pronto"` en la pagina pasaba en VERDE — el navegador
   falso devolvia un elemento para un id que ya no existia.
   Ahora los ids salen del marcado, y el DOM falso devuelve null para
   cualquier otro, igual que un navegador de verdad. */

const idsPagina = new Set();
(src.match(/\bid="[A-Za-z0-9_-]+"/g) || []).forEach(function (t) {
  idsPagina.add(t.slice(4, -1));
});
const idsPedidos = new Set();
(codigo.match(/\$\(\s*['"][A-Za-z0-9_-]+['"]\s*\)/g) || []).forEach(function (t) {
  idsPedidos.add(t.replace(/^\$\(\s*['"]/, '').replace(/['"]\s*\)$/, ''));
});
if (!idsPedidos.size) abortar('el script no pide ningun elemento por id: ¿cambio el ayudante $()?');

const huerfanos = [...idsPedidos].filter(id => !idsPagina.has(id));
/* Aborta en vez de anotar el fallo y seguir. Sin ese elemento, todo lo que
   viene despues revienta con un TypeError que no explica nada; asi se dice
   cual es el id y donde mirar. */
if (huerfanos.length) {
  abortar('el script pide elementos que ya no estan en el marcado: ' + huerfanos.join(', ')
    + '\n    ¿se renombro un id en la pagina y no en el <script>?');
}
pasa();
const sinUsar = [...idsPagina].filter(id => !idsPedidos.has(id));
/* Un id sin usar no es un fallo (un ancla de enlace, por ejemplo), pero se
   dice. Hasta el 14-sep esto llamaba a un `aviso()` que no existía y la
   suite entera reventaba con el primer id decorativo. */
if (sinUsar.length) avisos.push('ids en la pagina que el script no usa: ' + sinUsar.join(', '));

/* La pagina y el bot tienen que hablar del mismo tope. Antes estaba
   escrito a mano en los dos sitios. */
comprobar('contrato · el tope por pedido lo manda el catalogo',
  /d\.maxPedido/.test(codigo),
  'si vuelve a estar fijo en la pagina, cambiar el del bot no sirve de nada');

/* --- 1 ter · EL CONTRATO ENTERO, CONTRA EL CÓDIGO DEL BOT -----------
   Arriba solo se ataba el tope. Los otros nueve campos no los miraba
   nadie, y es el mismo fallo silencioso que ya tiene su prueba en
   `ficha.js`: el bot renombra `precio` -> `precioCLP` en
   `US19_TIENDA_leer_`, la pagina sigue leyendo `p.precio`, y la tienda se
   ve entera con toda la ropa a $0. No hay error en ninguna consola, ni en
   el registro del bot, ni en Notion. Se descubre cuando alguien pregunta
   por WhatsApp por que la ropa sale gratis.

   Los dos lados viven en repositorios distintos y nada los ataba.

   La pagina tiene una convencion firme: `p` es siempre una prenda y `d` es
   siempre el payload del catalogo. Si esto falla, es que se renombro un
   campo en el bot... o que alguien uso `p`/`d` para otra cosa. Las dos
   merecen mirarse. */

/* 11-nov-2026: la copia de OneDrive se borro el 2-nov; la unica copia del
   bot es LOCAL_NEGOCIO\ASISTENTE_LIMPIO. Con la ruta vieja el contrato
   llevaba dias sin correr (solo un aviso). Se prueba la nueva primero. */
const RUTA_BOT = process.env.US19_BOT
  || [path.join('C:', 'Users', 'diego', 'LOCAL_NEGOCIO', 'ASISTENTE_LIMPIO', 'proyecto_clasp', 'Código.js'),
      path.join('C:', 'Users', 'diego', 'OneDrive', 'Documentos',
                'RESPALDO_ASISTENTE_APPSSCRIPT', 'proyecto_clasp', 'Código.js')]
       .filter(r => fs.existsSync(r))[0]
  || path.join('C:', 'Users', 'diego', 'LOCAL_NEGOCIO', 'ASISTENTE_LIMPIO', 'proyecto_clasp', 'Código.js');

if (!fs.existsSync(RUTA_BOT)) {
  avisos.push('CONTRATO SIN COMPROBAR: no encuentro el Código.js del asistente en ' + RUTA_BOT
    + '. Es el repositorio del bot, que no viaja con este. Con la variable US19_BOT se le puede dar otra ruta.');
} else {
  const bot = fs.readFileSync(RUTA_BOT, 'utf8');

  /* Se corta desde la funcion que interesa: `out.push({` aparece en varios
     sitios del Código.js y el primero no tiene por que ser este. */
  /* 14-sep-2026: la prenda la arma US19_TIENDA_prenda_ (la lectura en serie y
     la paralela la comparten); antes era el out.push de US19_TIENDA_leer_. */
  const iLeer = bot.indexOf('function US19_TIENDA_prenda_');
  comprobar('contrato · el bot sigue teniendo US19_TIENDA_prenda_', iLeer >= 0,
    'es la funcion que arma cada prenda del catalogo');
  const trozoLeer = iLeer >= 0 ? bot.slice(iLeer) : '';

  /* Lo que el bot manda por prenda: el objeto del `return {...};`. */
  const mPrenda = /\n\s*return \{([\s\S]*?)\n\s*\};/.exec(trozoLeer);
  comprobar('contrato · encuentro el objeto que el bot manda por prenda',
    !!mPrenda, 'busco el return {...} de US19_TIENDA_prenda_ — ¿se reescribio?');

  /* Y lo que manda envolviendo: el JSON.stringify del catalogo, mas los
     dos campos que solo aparecen cuando algo va mal. */
  const mSobre = /var payload = JSON\.stringify\(\{([\s\S]*?)\n\s*\}\);/.exec(bot);
  comprobar('contrato · encuentro el sobre del catalogo',
    !!mSobre, 'busco el var payload = JSON.stringify({...}) de US19_TIENDA_catalogo_');

  if (mPrenda && mSobre) {
    const claves = txt => {
      const out = new Set(), re = /(?:^|\n)\s*([a-zA-Z_$][\w$]*)\s*:/g;
      let c; while ((c = re.exec(txt)) !== null) out.add(c[1]);
      return out;
    };
    const dePrenda = claves(mPrenda[1]);
    const deSobre  = claves(mSobre[1]);
    /* `error` y `respaldo` no estan en el sobre normal: los pone el bot
       solo cuando Notion falla, y la pagina los lee para decirlo. */
    /* Los dos se ponen de formas distintas: `error` es una clave del objeto
       de emergencia y `respaldo` una asignacion sobre el sobre ya parseado
       (`o.respaldo = true`). Se aceptan las dos formas a proposito. */
    ['error', 'respaldo'].forEach(k => {
      comprobar('contrato · el bot sigue marcando «' + k + '» cuando Notion falla',
        new RegExp('[.\\s{]' + k + '\\s*[:=]\\s*true').test(bot),
        'la pagina lo lee para avisar de que el catalogo puede estar viejo');
      deSobre.add(k);
    });

    /* `p` no es SIEMPRE una prenda: en algun sitio es un array y se le
       llama `p.push`, `p.length`, `p.join`. Se descartan los miembros
       propios del lenguaje. El precio de esta lista es que un campo del
       catalogo que se llamara `length` pasaria sin mirar — no va a pasar,
       y es mejor que una prueba que grita por un `.push`. */
    const DEL_LENGUAJE = new Set(['push', 'pop', 'shift', 'unshift', 'length', 'join',
      'map', 'filter', 'forEach', 'indexOf', 'lastIndexOf', 'slice', 'splice', 'concat',
      'sort', 'reverse', 'includes', 'some', 'every', 'find', 'findIndex', 'reduce',
      'trim', 'toLowerCase', 'toUpperCase', 'replace', 'split', 'charAt', 'substring',
      'substr', 'startsWith', 'endsWith', 'padStart', 'padEnd', 'repeat', 'match',
      'toString', 'valueOf', 'hasOwnProperty', 'toFixed', 'toLocaleString']);
    const leidos = campo => {
      const out = new Set(), re = new RegExp('\\b' + campo + '\\.([a-zA-Z_$][\\w$]*)', 'g');
      let c; while ((c = re.exec(codigo)) !== null) if (!DEL_LENGUAJE.has(c[1])) out.add(c[1]);
      return out;
    };
    const huerfanos = [];
    leidos('p').forEach(k => { if (!dePrenda.has(k)) huerfanos.push('p.' + k); });
    leidos('d').forEach(k => { if (!deSobre.has(k))  huerfanos.push('d.' + k); });

    comprobar('contrato · todo lo que la pagina lee, el bot lo manda',
      huerfanos.length === 0,
      'la pagina lee ' + huerfanos.join(', ') + ' y el bot no lo manda. ' +
      'Campos del bot: prenda {' + [...dePrenda].join(', ') + '}  sobre {' + [...deSobre].join(', ') + '}');

    avisos.push('contrato comprobado contra el Código.js del asistente (' +
      dePrenda.size + ' campos por prenda, ' + deSobre.size + ' en el sobre)');
  }
}

/* --- 2 · Un navegador de mentira ------------------------------------ */

function nuevoElemento(id) {
  return {
    id, innerHTML: '', textContent: '', hidden: false, className: '', href: '', value: '',
    _attrs: {},
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k); },
    addEventListener(ev, fn) { (this._ev = this._ev || {})[ev] = fn; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    insertAdjacentHTML() {},
    remove() {},
  };
}

function nuevoEntorno(respuestas, opciones) {
  opciones = opciones || {};
  const els = {};
  const store = {};
  /* Solo existen los ids que estan de verdad en la pagina. Si uno se
     renombra en el marcado, aqui devuelve null y la prueba que lo usaba
     se cae — que es justo lo que antes no pasaba. */
  idsPagina.forEach(function (id) { els[id] = nuevoElemento(id); });

  let handlerClick = null;
  let handlerVis = null;
  let handlerChange = null;
  let handlerInput = null;
  let handlerKey = null;
  let nPeticiones = 0;
  const irA = [];

  const document = {
    getElementById(id) { return els[id] || null; },
    addEventListener(ev, fn) {
      if (ev === 'click') handlerClick = fn;
      if (ev === 'visibilitychange') handlerVis = fn;
      if (ev === 'change') handlerChange = fn;
      if (ev === 'input') handlerInput = fn;
      if (ev === 'keydown') handlerKey = fn;
    },
    visibilityState: 'visible',
  };

  const localStorage = {
    getItem(k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem(k, v) { store[k] = String(v); },
    removeItem(k) { delete store[k]; },
  };
  if (opciones.store) Object.keys(opciones.store).forEach(k => { store[k] = opciones.store[k]; });

  /* fetch de mentira: `respuestas` es una lista; cada llamada consume una.
     Un elemento Error significa «la red fallo»; un numero, «tardo tanto». */
  function fetchFalso() {
    const r = respuestas[Math.min(nPeticiones, respuestas.length - 1)];
    nPeticiones++;
    if (r instanceof Error) return Promise.reject(r);
    /* `ok` solo si el entorno lo pide: la copia fija (catalogo.json) exige r.ok, y sin él
       la página salta al bot como hacía antes; así las pruebas viejas no cambian. */
    return Promise.resolve(Object.assign({ json: () => Promise.resolve(r) }, opciones.okCopia ? { ok: true } : {}));
  }

  const location = { hash: opciones.hash || '', pathname: '/US19/tienda/', search: '', href: '' };
  Object.defineProperty(location, 'href', {
    get() { return irA[irA.length - 1] || ''; },
    set(v) { irA.push(v); },
  });

  const ctx = {
    document, localStorage, fetch: fetchFalso, location,
    history: { replaceState() {} },
    window: { location },
    AbortController: function () { this.signal = {}; this.abort = function () {}; },
    setTimeout, clearTimeout, Promise, JSON, Math, Date, Number, String, Object, Array, Error,
    encodeURIComponent, decodeURIComponent, console,
  };
  ctx.window.document = document;
  vm.createContext(ctx);
  vm.runInContext(codigo, ctx);

  return {
    els, store, ctx, irA,
    peticiones: () => nPeticiones,
    click(target) { if (handlerClick) handlerClick({ target }); },
    cambiar(target) { if (handlerChange) handlerChange({ target }); },
    escribir(target) { if (handlerInput) handlerInput({ target }); },
    tecla(target, key) { const ev = { target, key, prevenido: false, preventDefault() { ev.prevenido = true; } }; if (handlerKey) handlerKey(ev); return ev; },
    volverAlaPestana() { if (handlerVis) handlerVis(); },
  };
}

/* Un boton de tarjeta de mentira, para simular el toque en «Lo quiero». */
function botonDe(id) {
  const card = { className: '', querySelectorAll: () => [], querySelector: () => null };
  const btn = {
    textContent: 'Lo quiero',
    getAttribute: k => (k === 'data-id' ? id : null),
    hasAttribute: () => false,
    closest: sel => (sel === '.card button' ? btn : (sel === '.card' ? card : null)),
  };
  btn.closest = sel => (sel === '.card button' ? btn : (sel === '.card' ? card : null));
  return { target: { closest: sel => btn.closest(sel) }, btn, card };
}

const PRENDA = (i, extra) => Object.assign({
  id: 'id-' + i, nombre: 'Polera ' + i, categoria: 'Polera', talla: 'M',
  estado: 'Como nuevo', precio: 9990, notas: '', foto: 'https://x/f' + i + '.jpg',
}, extra || {});

const CATALOGO = (n, extra) => Object.assign({
  actualizado: '2026-09-08T14:00:00-03:00',
  wsp: '56900000000',
  maxPedido: 3,
  prendas: Array.from({ length: n }, (_, i) => PRENDA(i)),
}, extra || {});

const esperar = () => new Promise(r => setTimeout(r, 60));
/* El reintento de la pagina espera 2 s a proposito (arranque en frio de
   Apps Script). Las pruebas que lo ejercitan tienen que esperar mas que
   eso o miden el estado de antes: los tres primeros fallos de esta suite
   fueron justo eso, y no un fallo de la pagina. */
const esperarReintento = () => new Promise(r => setTimeout(r, 2600));

/* --- 3 · El viaje ---------------------------------------------------- */

async function principal() {

  /* a) Lo normal ---------------------------------------------------- */

  const A = nuevoEntorno([CATALOGO(5)]);
  await esperar();
  comprobar('normal · pinta las cinco prendas', (A.els.grid.innerHTML.match(/<li class="card/g) || []).length === 5,
    A.els.grid.innerHTML.slice(0, 120));
  igual('normal · el recuento lo dice', A.els.conteo.textContent, '5 prendas disponibles');
  igual('normal · esconde el aviso de «próximamente»', A.els.pronto.hidden, true);
  igual('normal · no muestra el estado vacio', A.els.vacio.hidden, true);
  comprobar('normal · pinta los filtros de categoria', A.els.filtros.innerHTML.indexOf('Todo') >= 0);
  comprobar('normal · guarda copia del catalogo para la proxima visita', !!A.store['us19_tienda_catalogo_v1']);
  comprobar('normal · dice cuando se actualizo', A.els.actualizado.textContent.indexOf('08/09') >= 0,
    A.els.actualizado.textContent);

  /* b) Sin ropa ------------------------------------------------------ */

  const B = nuevoEntorno([CATALOGO(0)]);
  await esperar();
  igual('sin ropa · muestra el estado vacio', B.els.vacio.hidden, false);
  igual('sin ropa · MANTIENE el aviso de «próximamente»', B.els.pronto.hidden, false,
    'con la tienda sin cargar, ese aviso es justo lo que hay que decir');
  igual('sin ropa · no deja filtros colgando', B.els.filtros.innerHTML, '');

  /* Y al reves: el aviso se apaga solo. Este es el fallo que estaba vivo
     en produccion — la pagina decia «el primer fardo viene en camino»
     encima de dos prendas que ya se podian comprar. */
  igual('el aviso se decide solo, no a mano', A.els.pronto.hidden !== B.els.pronto.hidden, true);

  /* c) Notion caido -------------------------------------------------- */

  const C = nuevoEntorno([{ error: true, prendas: [] }]);
  await esperar();
  igual('Notion caido · lo dice, no deja la pagina en blanco', C.els.vacio.hidden, false);
  comprobar('Notion caido · el texto invita a escribir por WhatsApp',
    C.els.vacio.innerHTML.indexOf('WhatsApp') >= 0);

  /* d) La red no contesta -------------------------------------------- */

  const D = nuevoEntorno([new Error('sin red'), new Error('sin red')]);
  await esperarReintento();
  igual('sin red · copia fija, bot y un reintento', D.peticiones(), 3,
    'primero la copia de la web; si falla, el bot con un reintento (el arranque en frio falla la primera)');
  igual('sin red · si no hay nada que mostrar, lo dice', D.els.vacio.hidden, false);

  const E = nuevoEntorno([new Error('sin red'), CATALOGO(4)]);
  await esperarReintento();
  comprobar('sin red · el reintento salva la visita', (E.els.grid.innerHTML.match(/<li class="card/g) || []).length === 4,
    'peticiones: ' + E.peticiones());

  /* d2) La copia fija de la web (15-sep-2026): si responde, no se llama al bot */

  const F0 = nuevoEntorno([CATALOGO(3)], { okCopia: true });
  await esperar();
  igual('copia fija · con la copia buena no se llama al bot', F0.peticiones(), 1);
  comprobar('copia fija · pinta lo que trae la copia', (F0.els.grid.innerHTML.match(/<li class="card/g) || []).length === 3,
    F0.els.grid.innerHTML.slice(0, 120));

  /* d3) El bot contesta con el RESPALDO (11-nov-2026, pendiente 407) ---
     Cuando Notion falla, el bot manda la ultima version guardada con
     `respaldo: true`. La pagina tiene que enterarse: pinta igual, pero
     avisa de que puede estar vieja y NO la guarda como copia buena (si la
     guardara, la proxima visita arrancaria con un catalogo viejo como si
     fuera fresco). Antes nada miraba esto: renombrar `d.respaldo` en la
     pagina pasaba en verde si el contrato no podia correr. */

  const RSP = nuevoEntorno([CATALOGO(3, { respaldo: true })]);
  await esperar();
  comprobar('respaldo · pinta las prendas del respaldo', (RSP.els.grid.innerHTML.match(/<li class="card/g) || []).length === 3,
    RSP.els.grid.innerHTML.slice(0, 120));
  comprobar('respaldo · avisa de que es la ultima version guardada',
    RSP.els.nota.hidden === false && RSP.els.nota.innerHTML.indexOf('última versión guardada') >= 0,
    'hidden=' + RSP.els.nota.hidden + ' · ' + RSP.els.nota.innerHTML.slice(0, 120));
  comprobar('respaldo · NO lo guarda como copia buena para la proxima visita',
    !RSP.store['us19_tienda_catalogo_v1'], 'un catalogo de respaldo no puede pasar por fresco');

  /* Y el contraste: el mismo catalogo sin la marca no dice nada de respaldo. */
  const RSP2 = nuevoEntorno([CATALOGO(3)]);
  await esperar();
  comprobar('respaldo · sin la marca no se avisa de respaldo',
    RSP2.els.nota.innerHTML.indexOf('versión guardada') < 0, RSP2.els.nota.innerHTML.slice(0, 120));

  /* e) La copia local: la tienda aparece antes de que conteste nadie -- */

  const copia = JSON.stringify({ t: Date.now(), d: CATALOGO(3) });
  const F = nuevoEntorno([new Error('sin red'), new Error('sin red')],
                         { store: { us19_tienda_catalogo_v1: copia } });
  comprobar('copia local · pinta al instante, sin esperar a la red',
    (F.els.grid.innerHTML.match(/<li class="card/g) || []).length === 3,
    'lo primero que ve alguien no puede ser una pantalla vacia');
  await esperarReintento();
  comprobar('copia local · si la red falla del todo, la deja puesta',
    (F.els.grid.innerHTML.match(/<li class="card/g) || []).length === 3);
  comprobar('copia local · pero avisa de que puede haber cambiado',
    F.els.nota.innerHTML.indexOf('cambiado') >= 0 && F.els.nota.hidden === false,
    F.els.nota.innerHTML);

  const vieja = JSON.stringify({ t: Date.now() - 3600000, d: CATALOGO(3) });
  const G = nuevoEntorno([CATALOGO(1)], { store: { us19_tienda_catalogo_v1: vieja } });
  comprobar('copia local · una copia de hace una hora NO se usa',
    G.els.grid.innerHTML.indexOf('<li class="card') < 0 || G.els.grid.innerHTML.indexOf('esq') >= 0,
    'las fotos que firma Notion caducan a la hora: se verian rotas');

  /* f) Nada de lo que viene de Notion puede ejecutarse --------------- */

  const malicia = '<img src=x onerror=alert(1)>';
  const H = nuevoEntorno([CATALOGO(1, { prendas: [PRENDA(0, { nombre: malicia, notas: malicia })] })]);
  await esperar();
  comprobar('inyeccion · el nombre de la prenda sale escapado',
    H.els.grid.innerHTML.indexOf('<img src=x') < 0 && H.els.grid.innerHTML.indexOf('&lt;img') >= 0,
    'un nombre con etiquetas no puede acabar ejecutandose en el navegador del comprador');

  /* Y en el aviso de «ya no está disponible», que se pinta con innerHTML
     y antes no pasaba por esc(). */
  const carroMalo = JSON.stringify({ t: Date.now(), c: { 'id-99': { id: 'id-99', nombre: malicia, precio: 1000 } } });
  const I = nuevoEntorno([CATALOGO(2)], { store: { us19_tienda_carro_v1: carroMalo } });
  await esperar();
  comprobar('inyeccion · tambien en el aviso de prendas caidas',
    I.els.nota.innerHTML.indexOf('<img src=x') < 0,
    I.els.nota.innerHTML.slice(0, 120));
  comprobar('carro · la prenda que ya no esta se cae y se avisa',
    I.els.nota.hidden === false && I.els.nota.innerHTML.indexOf('ya no est') >= 0);

  /* g) El carro sobrevive -------------------------------------------- */

  const carroBueno = JSON.stringify({ t: Date.now(), c: { 'id-1': PRENDA(1) } });
  const J = nuevoEntorno([CATALOGO(3)], { store: { us19_tienda_carro_v1: carroBueno } });
  await esperar();
  igual('carro · sobrevive a la recarga', J.els.resumen.textContent, '1 prenda');
  igual('carro · la barra se ve', J.els.barra.className, 'barra visible');
  igual('carro · suma bien', J.els.total.textContent, '$9.990');

  const carroCaducado = JSON.stringify({ t: Date.now() - 90000000, c: { 'id-1': PRENDA(1) } });
  const K = nuevoEntorno([CATALOGO(3)], { store: { us19_tienda_carro_v1: carroCaducado } });
  await esperar();
  igual('carro · a las 24 h se olvida', K.els.resumen.textContent, '0 prendas');

  /* h) El tope por pedido lo manda el bot ---------------------------- */

  const L = nuevoEntorno([CATALOGO(6)]);   // maxPedido: 3
  await esperar();
  const b0 = botonDe('id-0'), b1 = botonDe('id-1'), b2 = botonDe('id-2'), b3 = botonDe('id-3');
  L.click(b0.target); L.click(b1.target); L.click(b2.target);
  igual('tope · tres prendas entran', L.els.resumen.textContent, '3 prendas');
  L.click(b3.target);
  igual('tope · la cuarta no', L.els.resumen.textContent, '3 prendas');
  comprobar('tope · y se explica, con el numero que dijo el bot',
    L.els.nota.innerHTML.indexOf('3 prendas por pedido') >= 0,
    L.els.nota.innerHTML);

  /* i) El mensaje que llega al bot ----------------------------------- */

  L.els.pedir._ev.click();
  const url = L.irA[L.irA.length - 1] || '';
  comprobar('pedido · abre WhatsApp con el numero del catalogo', url.indexOf('wa.me/56900000000') >= 0, url.slice(0, 80));
  const texto = decodeURIComponent(url.split('text=')[1] || '');
  comprobar('pedido · empieza por la palabra que el bot reconoce', /^PEDIDO US19/.test(texto), texto.slice(0, 40));
  igual('pedido · lleva un #id por prenda', (texto.match(/#id-\d/g) || []).length, 3);
  comprobar('pedido · el total va una sola vez, al final, tras la línea divisoria',
    /\n-{20,}\nTotal \(3 prendas\): \$29\.970$/.test(texto), texto);
  comprobar('pedido · cada línea: nombre — Talla — #id', texto.indexOf('- Polera 0 — Talla M — #id-0') >= 0, texto);
  comprobar('pedido · la URL cabe de sobra (WhatsApp corta las largas)', url.length < 2000,
    'mide ' + url.length + ' caracteres');

  /* j) Filtros que viajan en el enlace ------------------------------- */

  const M = nuevoEntorno([CATALOGO(4, {
    prendas: [PRENDA(0), PRENDA(1, { categoria: 'Short' }), PRENDA(2, { talla: 'L' }), PRENDA(3)],
  })], { hash: '#cat=Polera&talla=M' });
  await esperar();
  igual('enlace filtrado · aplica categoria y talla al abrir', M.els.conteo.textContent, '2 prendas disponibles de 4');

  /* k) Ordenar por precio -------------------------------------------- */

  const precios = [5000, 20000, 12000, 8000, 30000, 1000, 7000, 15000, 9000];
  const N = nuevoEntorno([CATALOGO(9, {
    prendas: precios.map((p, i) => PRENDA(i, { precio: p })),
  })]);
  await esperar();
  comprobar('orden · con nueve prendas aparece el control', N.els.orden.innerHTML.indexOf('Más barato') >= 0);
  N.click({ closest: sel => (sel === '.chip' ? { hasAttribute: k => k === 'data-orden', getAttribute: () => 'barato' } : null) });
  const orden = (N.els.grid.innerHTML.match(/\$[\d.]+/g) || []).slice(0, 3);
  igual('orden · «más barato» ordena de verdad', orden.join(' '), '$1.000 $5.000 $7.000');

  const O = nuevoEntorno([CATALOGO(5)]);
  await esperar();
  igual('orden · con pocas prendas el control estorba y no sale', O.els.orden.innerHTML, '');

  /* l) APARTADOS, POR ENCARGO Y EXTRAS (14-sep-2026) ----------------------
     Las camisetas del proveedor: no se apartan, se piden con talla, llevan
     extras de personalizacion, y viven en su apartado (la categoria de
     Notion) junto al de fardo. */

  const ENC = (i, extra) => Object.assign({
    id: 'enc-' + i, nombre: 'Camiseta ' + i, categoria: 'Camiseta de fútbol', estado: 'Nuevo',
    precio: 25000, foto: 'https://ultrasport19-boop.github.io/US19-FOTOS/fotos/' + i + '-v2.webp',
    encargo: true, equipo: 'Equipo ' + i, temporada: '25/26', modelo: 'Local',
  }, extra || {});
  const CATS = ['Polera', 'Poleron', 'Chaqueta', 'Short', 'Calza', 'Pantalon', 'Zapatilla', 'Accesorio'];
  const CAT_ENC = (lista, extra) => Object.assign(CATALOGO(0), {
    maxPedido: 12, precioRef: 23000, plazoEncargo: '2 a 3 semanas', tallasEncargo: ['S', 'M', 'L', 'XL', 'XXL'],
    catsFardo: CATS, extras: { nombre_numero: 2000, parche: 2000, pack_jugador: 3500 },
    estampadoGratisDesde: 3, parches: ['Liga', 'Champions'], prendas: lista,
  }, extra || {});
  const tarjetas = E => (E.els.grid.innerHTML.match(/<li class="card/g) || []).length;
  const pestanas = E => (E.els.secciones.innerHTML.match(/data-sec="[^"]+"/g) || []).map(s => s.slice(10, -1));
  const irPestana = (E, k) => E.click({ closest: sel => (sel === '[data-sec]' ? { getAttribute: () => k } : null) });
  const textoWa = E => decodeURIComponent((E.irA[E.irA.length - 1] || '').split('text=')[1] || '');

  /* Una tarjeta de encargo de mentira: su <select> de talla, el de extra,
     el de parche, los dos campos del estampado y el boton. */
  function tarjetaEnc(id) {
    const btn = { textContent: 'Elige talla', disabled: true,
      getAttribute: k => (k === 'data-id' ? id : (k === 'data-enc' ? '1' : null)), hasAttribute: () => false };
    const card = { className: 'card enc', querySelectorAll: () => [], querySelector: s => (s === 'button[data-id]' ? btn : null) };
    btn.closest = sel => (sel === '.card button' ? btn : (sel === '.card' ? card : null));
    const campo = nombre => ({ value: '', getAttribute: k => (k === 'data-para' ? id : (k === 'data-campo' ? nombre : null)),
      closest: sel => (sel === '.card' ? card : null) });
    return { btn, card, talla: campo('talla'), tipo: campo('tipo'), parche: campo('parche'),
      nombre: campo('nombre'), numero: campo('numero'), toque: { closest: sel => btn.closest(sel) } };
  }
  /* Elegir y agregar en un solo paso, como lo haria alguien en el telefono. */
  function elegir(E, t, o) {
    t.talla.value = o.talla; E.cambiar(t.talla);
    if (o.tipo !== undefined) { t.tipo.value = o.tipo; E.cambiar(t.tipo); }
    if (o.nombre !== undefined) { t.nombre.value = o.nombre; E.escribir(t.nombre); }
    if (o.numero !== undefined) { t.numero.value = String(o.numero); E.escribir(t.numero); }
    if (o.parche !== undefined) { t.parche.value = o.parche; E.cambiar(t.parche); }
    E.click(t.toque);
  }

  // Apartados desde «Categoria»: fardo junto, cada categoria nueva con el suyo
  const P1 = nuevoEntorno([CAT_ENC([PRENDA(0), PRENDA(1, { categoria: 'Short' }), ENC(0), ENC(1), ENC(2),
    ENC(3, { categoria: 'NBA', nombre: 'Camiseta Lakers' })])]);
  await esperar();
  igual('apartados · salen de la categoria: Fardo primero, luego las demás', pestanas(P1).join(','), 'Fardo,Camiseta de fútbol,NBA');
  comprobar('apartados · cada uno con su contador real', /Fardo <span>\(2\)/.test(P1.els.secciones.innerHTML) &&
    /Camiseta de fútbol <span>\(3\)/.test(P1.els.secciones.innerHTML) && /NBA <span>\(1\)/.test(P1.els.secciones.innerHTML), P1.els.secciones.innerHTML);
  igual('apartados · abre en Fardo cuando hay ropa de fardo', tarjetas(P1), 2);
  igual('apartados · en Fardo se ve el aviso de pieza única', P1.els.unica.hidden, false);
  igual('apartados · en Fardo no se ve el plazo', P1.els.plazo.hidden, true);
  comprobar('apartados · dentro de Fardo siguen los chips de Polera/Short', P1.els.filtros.innerHTML.indexOf('Short') >= 0);
  irPestana(P1, 'Camiseta de fútbol');
  igual('apartados · «Camiseta de fútbol» muestra solo las suyas', (P1.els.grid.innerHTML.match(/<li class="card enc/g) || []).length, 3);
  igual('apartados · ahí se ve el plazo', P1.els.plazo.hidden, false);
  igual('apartados · y no el aviso de pieza única', P1.els.unica.hidden, true);
  igual('apartados · el recuento es el del apartado', P1.els.conteo.textContent, '3 prendas por encargo');
  igual('apartados · sin chips sueltos de categoria', P1.els.filtros.innerHTML, '');
  comprobar('apartados · cada tarjeta dice que es por encargo',
    (P1.els.grid.innerHTML.match(/Por encargo, llega en 2 a 3 semanas/g) || []).length === 3);

  // Solo encargos: abre directo en su apartado
  const P2 = nuevoEntorno([CAT_ENC([ENC(0), ENC(1, { precio: 20000 }), ENC(2, { precio: 23000 }), ENC(3, { tallas: 'S-4XL' }),
    ENC(4, { tallas: 'S / M / L' }), ENC(5, { tallas: 'Dato a confirmar' })])]);
  await esperar();
  igual('encargo · sin fardo abre en «Camiseta de fútbol»', pestanas(P2).join(','), 'Camiseta de fútbol');
  igual('encargo · OFERTA solo bajo el precio de referencia', (P2.els.grid.innerHTML.match(/class="oferta"/g) || []).length, 1);
  comprobar('encargo · la foto va con medidas fijas (sin salto al cargar)', /width="1000" height="1000" loading="lazy"/.test(P2.els.grid.innerHTML));
  const tarj = P2.els.grid.innerHTML.split('<li class="card');
  const opciones = t => ((t.split('data-campo="talla"')[1] || '').split('</select>')[0].match(/<option value="([^"]+)"/g) || []).map(x => x.slice(15, -1)).join(',');
  igual('tallas · vacía → las del catalogo', opciones(tarj[1]), 'S,M,L,XL,XXL');
  igual('tallas · «S-4XL» → el rango entero', opciones(tarj[4]), 'S,M,L,XL,XXL,3XL,4XL');
  igual('tallas · «S / M / L» → la lista', opciones(tarj[5]), 'S,M,L');
  igual('tallas · «Dato a confirmar» → las del catalogo', opciones(tarj[6]), 'S,M,L,XL,XXL');
  /* 21-nov-2026: 18 camisetas traian la temporada «Dato a confirmar» desde
     Notion y la tarjeta lo mostraba tal cual. Es un texto interno. */
  const P2t = nuevoEntorno([CAT_ENC([ENC(0, { temporada: 'Dato a confirmar' }), ENC(1, { temporada: 'dato a CONFIRMAR' })])]);
  await esperar();
  comprobar('temporada: «Dato a confirmar» no se ve en la tarjeta', !/confirmar/i.test(P2t.els.grid.innerHTML), P2t.els.grid.innerHTML.slice(0, 400));
  comprobar('temporada: el equipo y el modelo siguen en la tarjeta', P2t.els.grid.innerHTML.indexOf('Equipo 0, Local') >= 0, P2t.els.grid.innerHTML.slice(0, 400));
  comprobar('talla · el boton nace desactivado', /data-enc="1" disabled>Elige talla/.test(tarj[1]), tarj[1].slice(-160));
  comprobar('extras · NO aparecen antes de elegir talla (el precio queda limpio)', P2.els.grid.innerHTML.indexOf('Estampado con tu nombre') < 0);
  comprobar('extras · ningún valor de extra junto al precio de la tarjeta', P2.els.grid.innerHTML.indexOf('2.000') < 0 && P2.els.grid.innerHTML.indexOf('3.500') < 0);

  // Sin catalogo nuevo (sin precioRef ni extras) no se inventa ni oferta ni extras
  const P3 = nuevoEntorno([CATALOGO(0, { prendas: [ENC(0, { precio: 1000 })] })]);
  await esperar();
  igual('encargo · sin precio de referencia no hay OFERTA (nada escrito a mano)', (P3.els.grid.innerHTML.match(/class="oferta"/g) || []).length, 0);

  // La talla es obligatoria, y después aparecen los extras
  const T = nuevoEntorno([CAT_ENC([ENC(0), ENC(1), ENC(2), ENC(3)])]);
  await esperar();
  const t0 = tarjetaEnc('enc-0');
  T.click(t0.toque);
  igual('talla · sin elegir, no entra al pedido', T.els.resumen.textContent, '0 prendas');
  comprobar('talla · y se le dice por qué', T.els.nota.innerHTML.indexOf('talla') >= 0 && T.els.nota.hidden === false, T.els.nota.innerHTML);
  t0.talla.value = 'M'; T.cambiar(t0.talla);
  igual('talla · al elegirla se activa el boton', t0.btn.disabled, false);
  /* Al elegir talla la tarjeta se repinta (outerHTML): ahí aparecen los extras. */
  comprobar('extras · aparecen recién después de la talla, con el texto pedido',
    String(t0.card.outerHTML || '').indexOf('Estampado con tu nombre y número: +$2.000. Como el del estadio, pero con tu apellido.') >= 0,
    String(t0.card.outerHTML || '(no se repintó)').slice(0, 200));
  comprobar('extras · las cuatro opciones con su valor del config',
    /Sin personalización[\s\S]*Nombre \+ número \(\+\$2\.000\)[\s\S]*Parche \(\+\$2\.000\)[\s\S]*Pack Jugador \(\+\$3\.500\)/.test(String(t0.card.outerHTML || '')));

  // Estampado: validaciones
  const V1 = nuevoEntorno([CAT_ENC([ENC(0)])]);
  await esperar();
  const v1 = tarjetaEnc('enc-0');
  elegir(V1, v1, { talla: 'L', tipo: 'nombre_numero', nombre: '', numero: 10 });
  igual('estampado · con el nombre vacío NO entra', V1.els.resumen.textContent, '0 prendas');
  comprobar('estampado · y dice qué falta', V1.els.nota.innerHTML.indexOf('nombre a estampar') >= 0, V1.els.nota.innerHTML);
  v1.numero.value = '0'; V1.escribir(v1.numero); v1.nombre.value = 'Valenzuela'; V1.escribir(v1.nombre); V1.click(v1.toque);
  igual('estampado · número 0 NO entra', V1.els.resumen.textContent, '0 prendas');
  v1.numero.value = '100'; V1.escribir(v1.numero); V1.click(v1.toque);
  igual('estampado · número 100 NO entra', V1.els.resumen.textContent, '0 prendas');
  comprobar('estampado · y dice el rango', V1.els.nota.innerHTML.indexOf('1 al 99') >= 0, V1.els.nota.innerHTML);
  v1.numero.value = '10'; v1.nombre.value = 'Valen2uela'; V1.escribir(v1.numero); V1.escribir(v1.nombre); V1.click(v1.toque);
  igual('estampado · un nombre con dígitos NO entra', V1.els.resumen.textContent, '0 prendas');
  v1.nombre.value = 'Abcdefghijklm'; V1.escribir(v1.nombre); V1.click(v1.toque);
  igual('estampado · 13 letras NO entra', V1.els.resumen.textContent, '0 prendas');
  v1.nombre.value = 'núñez'; V1.escribir(v1.nombre); V1.click(v1.toque);
  igual('estampado · con tildes y Ñ entra', V1.els.resumen.textContent, '1 prenda');
  V1.els.pedir._ev.click();
  comprobar('estampado · sale en MAYÚSCULAS con su número', textoWa(V1).indexOf('Estampado: NÚÑEZ 10') >= 0, textoWa(V1));
  const V2 = nuevoEntorno([CAT_ENC([ENC(0)])]);
  await esperar();
  const v2 = tarjetaEnc('enc-0');
  elegir(V2, v2, { talla: 'M', tipo: 'nombre_numero', nombre: '  di   maria ', numero: '7' });
  igual('estampado · nombre con espacios entra', V2.els.resumen.textContent, '1 prenda');
  V2.els.pedir._ev.click();
  comprobar('estampado · los espacios se ordenan: «DI MARIA 7»', textoWa(V2).indexOf('Estampado: DI MARIA 7') >= 0, textoWa(V2));
  const V3 = nuevoEntorno([CAT_ENC([ENC(0)])]);
  await esperar();
  const v3 = tarjetaEnc('enc-0');
  elegir(V3, v3, { talla: 'M', tipo: 'parche' });
  igual('parche · sin elegir cuál, NO entra', V3.els.resumen.textContent, '0 prendas');
  v3.parche.value = 'Champions'; V3.cambiar(v3.parche); V3.click(v3.toque);
  igual('parche · elegido, entra', V3.els.resumen.textContent, '1 prenda');

  // Promo: con 2 prendas no, con 3 sí; el pack queda en el valor del parche
  const PR = nuevoEntorno([CAT_ENC([ENC(0), ENC(1), ENC(2)])]);
  await esperar();
  const pa = tarjetaEnc('enc-0'), pb = tarjetaEnc('enc-1'), pc = tarjetaEnc('enc-2');
  elegir(PR, pa, { talla: 'L', tipo: 'pack_jugador', nombre: 'Valenzuela', numero: 10, parche: 'Liga' });
  igual('promo · con 1: el aviso dice cuánto falta', PR.els.promo.textContent, 'Agrega 2 camisetas más y el estampado va de regalo');
  igual('promo · con 1 el pack se cobra entero', PR.els.total.textContent, '$28.500');
  elegir(PR, pb, { talla: 'M', tipo: 'nombre_numero', nombre: 'Messi', numero: 10 });
  igual('promo · con 2: falta 1', PR.els.promo.textContent, 'Te falta 1 camiseta para el estampado gratis');
  igual('promo · con 2 NO se activa (25.000+3.500 + 25.000+2.000)', PR.els.total.textContent, '$55.500');
  elegir(PR, pc, { talla: 'S', tipo: 'parche', parche: 'Champions' });
  igual('promo · con 3: aplicada', PR.els.promo.textContent, 'Estampado gratis aplicado');
  igual('promo · con 3: pack = parche, estampado $0, parche suelto se cobra', PR.els.total.textContent, '$79.000');
  PR.els.pedir._ev.click();
  const txtD = textoWa(PR);
  const [detalle, cierre] = txtD.split('---------------------------');
  comprobar('mensaje · dos bloques separados por la línea divisoria', !!cierre && /^PEDIDO US19\n/.test(detalle), txtD);
  comprobar('mensaje · al distribuidor ninguna cifra de precio por línea', !/\$|\d{1,3}\.\d{3}/.test(detalle), detalle);
  comprobar('mensaje · el total, una sola vez, al final', /^\nTotal \(3 prendas\): \$79\.000$/.test(cierre), cierre);
  comprobar('mensaje · la línea del pack', detalle.indexOf('- Camiseta 0 — Talla L — Estampado: VALENZUELA 10 — Parche: Liga — #enc-0') >= 0, detalle);
  comprobar('mensaje · la línea del parche suelto', detalle.indexOf('- Camiseta 2 — Talla S — Sin estampado — Parche: Champions — #enc-2') >= 0, detalle);
  igual('mensaje · el boton dice «Pedir», no «Reservar»', PR.els.pedir.textContent, 'Pedir por WhatsApp');

  // Una sola camiseta sin extra: el formato exacto
  const T1 = nuevoEntorno([CAT_ENC([ENC(0, { nombre: 'Camiseta Napoli 26/27 tercera' })])]);
  await esperar();
  elegir(T1, tarjetaEnc('enc-0'), { talla: 'M' });
  T1.els.pedir._ev.click();
  igual('mensaje · una camiseta sin extra, exacto', textoWa(T1),
    'PEDIDO US19\n- Camiseta Napoli 26/27 tercera — Talla M — Sin estampado — #enc-0\n---------------------------\nTotal (1 prenda): $25.000');
  comprobar('mensaje · solo el título: no le pega equipo, temporada ni modelo', textoWa(T1).indexOf('Equipo 0') < 0);

  // La misma camiseta en dos tallas son dos líneas
  const T2 = nuevoEntorno([CAT_ENC([ENC(0)])]);
  await esperar();
  const d0 = tarjetaEnc('enc-0');
  elegir(T2, d0, { talla: 'M' });
  elegir(T2, d0, { talla: 'L' });
  igual('talla · la misma camiseta en otra talla es otra línea', T2.els.resumen.textContent, '2 prendas');

  // Fardo: mismo formato, talla de la fila; sin talla, la línea va sin ella (el bot la pide)
  const FT = nuevoEntorno([CATALOGO(2, { prendas: [PRENDA(0), PRENDA(1, { talla: '' })] })]);
  await esperar();
  FT.click(botonDe('id-0').target); FT.click(botonDe('id-1').target);
  FT.els.pedir._ev.click();
  const txtF = textoWa(FT);
  comprobar('fardo · la línea lleva la talla de la fila', txtF.indexOf('- Polera 0 — Talla M — #id-0') >= 0, txtF);
  comprobar('fardo · sin talla en la fila, la línea va sin ella y el bot la pide', txtF.indexOf('- Polera 1 — #id-1') >= 0, txtF);
  comprobar('fardo · sin «Sin estampado» (los extras son solo por encargo)', txtF.indexOf('estampado') < 0, txtF);
  comprobar('fardo · ni un precio por línea', !/\$|\d{1,3}\.\d{3}/.test(txtF.split('---------------------------')[0]), txtF);

  // Carro mixto
  const X = nuevoEntorno([CAT_ENC([PRENDA(0), ENC(0)])]);
  await esperar();
  X.click(botonDe('id-0').target);
  irPestana(X, 'Camiseta de fútbol');
  elegir(X, tarjetaEnc('enc-0'), { talla: 'S' });
  X.els.pedir._ev.click();
  const txtMix = textoWa(X);
  igual('mixto · un #id por línea, las dos', (txtMix.match(/#/g) || []).length, 2);
  comprobar('mixto · total de las dos', txtMix.indexOf('Total (2 prendas): $34.990') >= 0, txtMix);
  igual('mixto · con fardo en el carro, el boton dice «Reservar»', X.els.pedir.textContent, 'Reservar por WhatsApp');

  // Ver más y buscador por apartado, sobre TODO el apartado
  const muchas = Array.from({ length: 130 }, (_, i) => ENC(i, i === 125 ? { nombre: 'Camiseta Atlético de Madrid', equipo: 'Atlético de Madrid' } : {}));
  const V = nuevoEntorno([CAT_ENC(muchas.concat([PRENDA(0)]))]);
  await esperar();
  irPestana(V, 'Camiseta de fútbol');
  igual('ver más · pinta 60 de entrada', tarjetas(V), 60);
  igual('ver más · el boton dice cuántas quedan', V.els.mas.textContent, 'Ver más (70)');
  igual('ver más · el recuento habla del total del apartado', V.els.conteo.textContent, '130 prendas por encargo');
  V.els.mas._ev.click();
  igual('ver más · suma otras 60', tarjetas(V), 120);
  V.els.mas._ev.click();
  igual('ver más · al final desaparece', V.els.mas.hidden, true);
  V.els.buscar._ev.input({ target: { value: 'ATLETICO' } });
  igual('buscador · espera a que se deje de escribir', tarjetas(V), 130);
  await new Promise(r => setTimeout(r, 260));
  igual('buscador · sin acentos ni mayúsculas, y más allá de las 60 pintadas', tarjetas(V), 1);
  irPestana(V, 'Fardo');
  igual('buscador · cada apartado tiene el suyo: Fardo no quedó filtrado', tarjetas(V), 1);
  comprobar('buscador · y el campo muestra lo del apartado', V.els.buscar.value === '', String(V.els.buscar.value));
  irPestana(V, 'Camiseta de fútbol');
  comprobar('buscador · al volver, su búsqueda sigue ahí', V.els.buscar.value === 'ATLETICO' && tarjetas(V) === 1, String(V.els.buscar.value));
  V.els.buscar._ev.input({ target: { value: 'Colo-Colo' } });
  await new Promise(r => setTimeout(r, 260));
  comprobar('buscador · sin resultados lo dice', V.els.conteo.textContent.indexOf('Nada con esa búsqueda') === 0, V.els.conteo.textContent);
  const W = nuevoEntorno([CAT_ENC([ENC(0, { nombre: 'Camiseta Colo Colo 24/25 local', equipo: 'Colo Colo' }), ENC(1)])]);
  await esperar();
  W.els.buscar._ev.input({ target: { value: 'Colo-Colo' } });
  await new Promise(r => setTimeout(r, 260));
  igual('buscador · «Colo-Colo» con guion encuentra «Colo Colo»', tarjetas(W), 1);

  /* Sinonimos y busqueda por palabras: lo que un hincha escribe contra lo
     que dice Notion. */
  const S = nuevoEntorno([CAT_ENC([
    ENC(0, { nombre: 'Camiseta Paris Saint-Germain 26/27 visita', equipo: 'Paris Saint-Germain' }),
    ENC(1, { nombre: 'Camiseta Manchester United 25/26 local', equipo: 'Manchester United' }),
    ENC(2, { nombre: 'Camiseta Real Madrid 26/27 edición especial', equipo: 'Real Madrid White' }),
    ENC(3, { nombre: 'Camiseta Universidad de Chile 26/27 local', equipo: 'Universidad de Chile' }),
    ENC(4, { nombre: 'Camiseta Atlético de Madrid 26/27 local', equipo: 'Atletico Madrid' }),
  ])]);
  await esperar();
  const busca = async (t) => { S.els.buscar._ev.input({ target: { value: t } }); await new Promise(r => setTimeout(r, 260)); return S.els.grid.innerHTML; };
  comprobar('buscador · «psg» encuentra Paris Saint-Germain', (await busca('psg')).indexOf('Paris Saint') >= 0 && tarjetas(S) === 1);
  comprobar('buscador · «man utd» encuentra Manchester United', (await busca('man utd')).indexOf('Manchester United') >= 0 && tarjetas(S) === 1);
  comprobar('buscador · «la u» encuentra Universidad de Chile', (await busca('la u')).indexOf('Universidad de Chile') >= 0 && tarjetas(S) === 1);
  comprobar('buscador · «madrid edicion» busca por palabras aunque no vayan juntas',
    (await busca('madrid edicion')).indexOf('Real Madrid 26/27 edición especial') >= 0 && tarjetas(S) === 1);
  comprobar('buscador · «madrid» trae el Real y el Atlético', (await busca('madrid'), tarjetas(S)) === 2);
  comprobar('buscador · sin sinónimo sigue siendo búsqueda normal', (await busca('visita'), tarjetas(S)) === 1);

  // El carro recuerda talla y extra aunque se recargue el catalogo
  const carroEnc = JSON.stringify({ t: Date.now(), c: { 'enc-0|M|nombre_numero|PEREZ|9|': Object.assign(ENC(0), {
    tallaElegida: 'M', precio: 1, extra: { tipo: 'nombre_numero', nombre: 'PEREZ', numero: '9', parche: '' } }) } });
  const R = nuevoEntorno([CAT_ENC([ENC(0)])], { store: { us19_tienda_carro_v1: carroEnc } });
  await esperar();
  igual('carro · el encargo sobrevive a la recarga con precio al día (+ extra)', R.els.total.textContent, '$27.000');
  R.els.pedir._ev.click();
  comprobar('carro · y conserva talla y estampado', textoWa(R).indexOf('Talla M — Estampado: PEREZ 9') >= 0, textoWa(R));

  /* El aviso de «próximamente» empieza escondido: visible mientras carga le
     decía «el primer fardo viene en camino» a todo el que entraba. */
  comprobar('aviso · empieza escondido en el marcado', /<section class="pronto" id="pronto" hidden>/.test(src));
  comprobar('aviso · ya no habla del «primer fardo»', !/primer fardo/i.test(src));
  /* El 2000 del reintento (setTimeout de 2 s) no es un precio. */
  const sinTemporizadores = codigo.replace(/setTimeout\([^)]*\)/g, '');
  comprobar('extras · ningún valor escrito a mano en la página', !/\b(2000|3500|23000)\b/.test(sinTemporizadores),
    (sinTemporizadores.match(/.{0,40}\b(2000|3500|23000)\b.{0,20}/) || [''])[0]);

  /* m) CONDICIONES DE VENTA (14-sep-2026, Ley 19.496) ---------------------
     Diego cobra por adelantado productos que llegan en tres semanas, sin
     empresa constituida. Lo que la pagina promete tiene que ser verdad y
     tiene que seguir ahi: estas comprobaciones lo atan. */
  const cond = (src.split('id="condiciones"')[1] || '').split('</section>')[0];
  comprobar('condiciones · la seccion existe y tiene ancla', cond.length > 500, 'no encuentro <section ... id="condiciones">');
  comprobar('condiciones · separa encargo (nuevo) de fardo (usado)',
    /<b>Por encargo<\/b>[\s\S]*<b>nuevas<\/b>/.test(cond) && /<b>Fardo<\/b>[\s\S]*<b>usadas<\/b>/.test(cond));
  comprobar('condiciones · plazo del encargo declarado', cond.indexOf('llega en 2 a 3 semanas') >= 0);
  comprobar('condiciones · atraso o no envío → devolución del 100 %', cond.indexOf('100 % de lo que pagaste') >= 0);
  comprobar('condiciones · el comprobante no es boleta ni factura (Diego no está formalizado)', cond.indexOf('no es boleta ni factura') >= 0);
  comprobar('condiciones · el retracto se excluye y se dice que no cubre atrasos ni fallas',
    cond.indexOf('derecho a retracto') >= 0 && /no<\/b> cubre atrasos ni fallas/.test(cond));
  comprobar('condiciones · garantía legal para fallas y para «no es lo que pediste»',
    cond.indexOf('garantía legal') >= 0 && cond.indexOf('falla de') >= 0);
  comprobar('condiciones · reclamo con correo real, WhatsApp y SERNAC',
    cond.indexOf('ultrasport19@gmail.com') >= 0 && cond.indexOf('wa.me/56929244042') >= 0 && cond.indexOf('SERNAC') >= 0);
  comprobar('condiciones · enlaza la política de privacidad', cond.indexOf('../privacidad.html') >= 0);
  comprobar('condiciones · no promete ni boleta ni factura ni «original»',
    !/\bboleta electr|\bfactura electr|\boriginal(es)?\b/i.test(cond));
  comprobar('condiciones · no fija la forma de pago (decisión pendiente de Diego)',
    !/100\s?% al pedir|50\s?\/\s?50|mitad al pedir/i.test(cond));

  /* n) REGLAS DURAS: NADA INTERNO SALE (14-sep-2026) ------------------------
     El Costo ($11.280 por camiseta), la URL del proveedor, el fardo de
     origen y «Vendida a» son confidenciales. El bloque de arriba de la
     linea divisoria se reenvia al distribuidor: no puede llevar precios.
     Si el bot algun dia mandara esos campos, la pagina NO debe pintarlos
     ni guardarlos: aqui se le mete un catalogo envenenado y se mira. */
  const VENENO = { costo: 11280, urlProveedor: 'https://x.yupoo.com/albums/9', fardo: 'F-07', vendidaA: 'Juan +569', 'Costo': 11280, 'URL proveedor': 'https://x.yupoo.com/albums/9', 'Vendida a': 'Juan +569' };
  const E1 = nuevoEntorno([CAT_ENC([ENC(0, VENENO), ENC(1, VENENO), ENC(2, VENENO), PRENDA(9, VENENO)])]);
  await esperar();
  const html1 = E1.els.grid.innerHTML + E1.els.secciones.innerHTML + E1.els.conteo.textContent;
  comprobar('fuga · un catalogo con Costo, URL proveedor, Fardo y Vendida a no los pinta',
    !/11\.?280|yupoo|F-07|Juan \+569|Costo|proveedor|Vendida/i.test(html1), html1.slice(0, 200));
  irPestana(E1, 'Camiseta de fútbol');
  elegir(E1, tarjetaEnc('enc-0'), { talla: 'L', tipo: 'pack_jugador', nombre: 'Valenzuela', numero: 10, parche: 'Liga' });
  elegir(E1, tarjetaEnc('enc-1'), { talla: 'M', tipo: 'nombre_numero', nombre: 'Di Maria', numero: 11 });
  elegir(E1, tarjetaEnc('enc-2'), { talla: 'S' });
  E1.els.pedir._ev.click();
  const txtV = textoWa(E1);
  const [bloqueV, cierreV] = txtV.split('---------------------------');
  comprobar('fuga · el bloque reenviable no lleva Costo, URL del proveedor, fardo ni comprador',
    !!cierreV && !/11\.?280|yupoo|F-07|Juan \+569|Costo|proveedor|Vendida/i.test(bloqueV), bloqueV);
  comprobar('fuga · el bloque reenviable no lleva NINGUN precio unitario ($, 25.000, 23000, 20.000)',
    !/\$|\b(25\.?000|23\.?000|20\.?000|2\.?000|3\.?500)\b/.test(bloqueV), bloqueV);
  comprobar('fuga · el total va solo DESPUES de la linea, una vez', (cierreV.match(/\$/g) || []).length === 1 && /^\nTotal \(3 prendas\): \$/.test(cierreV), cierreV);
  comprobar('fuga · el carro guardado en el telefono tampoco guarda lo interno',
    !/11280|yupoo|F-07|Juan \+569/i.test(E1.store['us19_tienda_carro_v1'] || ''));
  /* «Costo» con mayuscula es la columna interna; «sin costo» en la entrega
     es castellano corriente y puede quedarse. */
  const sinComentarios = src.replace(/<!--[\s\S]*?-->/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  comprobar('fuga · el HTML publico no menciona Costo, URL proveedor, Vendida a ni yupoo',
    !/\bCosto\b|url proveedor|vendida a|yupoo|11\.?280/.test(sinComentarios) && !/vendida a|yupoo/i.test(sinComentarios),
    (sinComentarios.match(/.{0,40}(\bCosto\b|url proveedor|vendida a|yupoo|11\.?280).{0,40}/i) || [''])[0]);
  comprobar('fuga · el catalogo de la pagina no pide ningun campo interno al bot',
    !/\bp\.(costo|fardo|vendida|urlProveedor|proveedor)\b/.test(codigo));

  /* o) RENDIMIENTO EN CELULAR (14-sep-2026) --------------------------------
     Medido en 3G lento antes de tocar nada: CLS 2,07 porque «Cómo comprar»
     estaba en pantalla con la rejilla vacía y bajaba al llegar las tarjetas.
     Lo que lo arregla tiene que seguir en el HTML, no solo en el script. */
  comprobar('rendimiento · el esqueleto viene en el HTML (seis siluetas antes de que corra nada)',
    (src.match(/<li class="card esq"/g) || []).length >= 6);
  comprobar('rendimiento · el bloque de pestañas y el buscador existen desde el primer pintado',
    /id="secciones"[^>]*>\s*<button/.test(src) && /id="buscar"[^>]*\bdisabled\b/.test(src));
  comprobar('rendimiento · preconexión a las fuentes y al catálogo',
    /rel="preconnect" href="https:\/\/fonts\.gstatic\.com" crossorigin/.test(src) && /rel="preconnect" href="https:\/\/script\.google\.com"/.test(src));
  comprobar('rendimiento · las fuentes no piden la itálica que la página no usa',
    !/ital,wght/.test(src));
  const R1 = nuevoEntorno([CAT_ENC([ENC(0), ENC(1), ENC(2), ENC(3)])]);
  await esperar();
  const tarjR = R1.els.grid.innerHTML.split('<li class="card').slice(1);
  comprobar('rendimiento · las dos primeras fotos van con prioridad alta y sin carga diferida',
    /fetchpriority="high"/.test(tarjR[0]) && !/loading="lazy"/.test(tarjR[0]) && /fetchpriority="high"/.test(tarjR[1]));
  comprobar('rendimiento · de la tercera en adelante, carga diferida', /loading="lazy"/.test(tarjR[2]) && !/fetchpriority/.test(tarjR[2]));
  igual('rendimiento · con prendas el buscador se habilita', R1.els.buscar.disabled, false);
  const R0 = nuevoEntorno([CATALOGO(0)]);
  await esperar();
  igual('rendimiento · sin prendas el buscador queda deshabilitado', R0.els.buscar.disabled, true);

  /* o2) RÉPLICAS (14-sep-2026) ------------------------------------------
     Son réplicas de buena confección, sin licencia de los clubes. La página
     lo dice y nunca las llama oficiales, originales ni auténticas. */
  const sinNoOficial = src.replace(/no oficial(es)?/gi, '').replace(/Diario Oficial/g, '');
  comprobar('réplica · la página nunca dice «oficial», «original» ni «auténtica» (salvo «no oficiales»)', !/oficial|original|aut[eé]ntic/i.test(sinNoOficial),
    (sinNoOficial.match(/.{0,40}(oficial|original|aut[eé]ntic).{0,40}/i) || [''])[0]);
  comprobar('réplica · el aviso de por encargo dice que son réplicas, no oficiales', /id="plazo"[^>]*>[\s\S]*?réplicas de buena confección, no oficiales[\s\S]*?<\/p>/.test(src));
  comprobar('réplica · y las condiciones lo repiten (sin licencia de los clubes)', /réplicas de buena\s+confección, no oficiales ni con licencia de los clubes/.test(src));

  /* p) SEO Y COMPARTIR (14-sep-2026) ------------------------------------ */
  const ogImg = (src.match(/<meta property="og:image" content="([^"]+)"/) || [])[1] || '';
  /* Del repo (__dirname), no de al lado de la pagina: los mutantes prueban
     una copia en otra carpeta y ahi no hay img/ ni sitemap.xml. */
  const rutaOg = path.join(__dirname, '..', 'img', 'og-tienda.jpg');
  comprobar('seo · la vista previa es el collage de la tienda, no la foto del gimnasio', /\/img\/og-tienda\.jpg$/.test(ogImg), ogImg);
  comprobar('seo · og-tienda.jpg existe en el repo y pesa menos de 300 KB', fs.existsSync(rutaOg) && fs.statSync(rutaOg).size < 300 * 1024);
  comprobar('seo · twitter:image es la misma imagen', (src.match(/<meta name="twitter:image" content="([^"]+)"/) || [])[1] === ogImg);
  const mLd = /<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/.exec(src);
  let ld = null; try { ld = mLd ? JSON.parse(mLd[1]) : null; } catch (e) { ld = null; }
  comprobar('seo · hay datos estructurados y son JSON valido', !!ld);
  comprobar('seo · los datos estructurados son un Store con la misma URL canonica', !!ld && ld['@type'] === 'Store' && ld.url === (src.match(/<link rel="canonical" href="([^"]+)"/) || [])[1]);
  comprobar('seo · el telefono de los datos estructurados es el mismo wa.me de la pagina', !!ld && String(ld.telephone).replace(/\D/g, '') === (src.match(/wa\.me\/(\d+)/) || [])[1]);
  comprobar('seo · los datos estructurados no inventan horarios ni stock', !!ld && !ld.openingHours && !ld.openingHoursSpecification && !/inventory|stock|aggregateRating|review/i.test(mLd ? mLd[1] : ''));
  const rutaSm = path.join(__dirname, '..', 'sitemap.xml');
  const sitemap = fs.existsSync(rutaSm) ? fs.readFileSync(rutaSm, 'utf8') : '';
  const lmT = (sitemap.match(/tienda\/<\/loc>\s*<lastmod>(\d{4}-\d{2}-\d{2})/) || [])[1] || '';
  comprobar('seo · el sitemap tiene la tienda con lastmod del 14-sep-2026 o posterior', lmT >= '2026-09-14', lmT || '(sin lastmod)');
  comprobar('seo · el sitemap enlaza el collage como imagen de la tienda', /og-tienda\.jpg/.test(sitemap));

  /* q) ACCESIBILIDAD (14-sep-2026) --------------------------------------- */
  comprobar('a11y · hay foco visible para teclado (focus-visible con contorno)', /:focus-visible[^{]*\{outline:\s*3px solid/.test(src));
  const cssChip = (src.match(/\.chip\{([\s\S]*?)\}/) || [])[1] || '';
  comprobar('a11y · los chips miden al menos 44 px de alto (dedo, no raton)', /min-height:\s*44px/.test(cssChip), cssChip.slice(0, 120));
  const cssMini = (src.match(/\.mini\{([^}]*)\}/) || [])[1] || '';
  comprobar('a11y · las miniaturas de foto miden al menos 40 px de ancho', Number((cssMini.match(/width:\s*(\d+)px/) || [])[1]) >= 40, cssMini.slice(0, 80));
  const AK = nuevoEntorno([CAT_ENC([PRENDA(0), PRENDA(1), ENC(0), ENC(1)])]);
  await esperar();
  const tabsA = AK.els.secciones.innerHTML;
  comprobar('a11y · la pestaña activa es la unica parada del tabulador (tabindex 0; las demas -1)',
    (tabsA.match(/tabindex="0"/g) || []).length === 1 && (tabsA.match(/tabindex="-1"/g) || []).length === 1 && /aria-selected="true" tabindex="0"/.test(tabsA), tabsA.slice(0, 200));
  const tecla = (E, key) => E.tecla({ closest: sel => (sel === '[data-sec]' ? { getAttribute: () => 'Fardo' } : null) }, key);
  igual('a11y · abre en Fardo', pestanas(AK)[0], 'Fardo');
  let evK = tecla(AK, 'ArrowRight');
  comprobar('a11y · flecha derecha pasa al apartado siguiente y lo marca', /data-sec="Camiseta de fútbol" aria-selected="true" tabindex="0"/.test(AK.els.secciones.innerHTML) && evK.prevenido, AK.els.secciones.innerHTML.slice(0, 200));
  igual('a11y · y las tarjetas son las del apartado nuevo (2 camisetas)', tarjetas(AK), 2);
  tecla(AK, 'ArrowRight');
  comprobar('a11y · la flecha da la vuelta (del ultimo al primero)', /data-sec="Fardo" aria-selected="true" tabindex="0"/.test(AK.els.secciones.innerHTML));
  tecla(AK, 'End');
  comprobar('a11y · Fin va al ultimo apartado', /data-sec="Camiseta de fútbol" aria-selected="true"/.test(AK.els.secciones.innerHTML));
  tecla(AK, 'Home');
  comprobar('a11y · Inicio vuelve al primero', /data-sec="Fardo" aria-selected="true"/.test(AK.els.secciones.innerHTML));
  evK = tecla(AK, 'Enter');
  comprobar('a11y · otras teclas no hacen nada ni se bloquean', /data-sec="Fardo" aria-selected="true"/.test(AK.els.secciones.innerHTML) && !evK.prevenido);
  const evFuera = AK.tecla({ closest: () => null }, 'ArrowRight');
  comprobar('a11y · las flechas fuera de las pestañas no cambian de apartado', /data-sec="Fardo" aria-selected="true"/.test(AK.els.secciones.innerHTML) && !evFuera.prevenido);

  avisos.push('el catalogo de prueba usa maxPedido=3 para no montar 13 clics');
}

principal().then(function () {
  console.log('\nUS19 · tienda');
  console.log('archivo: ' + ruta + '\n');
  avisos.forEach(a => console.log('  · ' + a));
  console.log('');
  if (fallos.length) {
    console.log('FALLOS (' + fallos.length + '):');
    fallos.forEach(f => console.log('  ✗ ' + f));
    console.log('\ncomprobaciones OK: ' + ok + '  ·  FALLIDAS: ' + fallos.length);
    process.exit(1);
  }
  console.log('comprobaciones OK: ' + ok + '  ·  sin fallos');
  process.exit(0);
}).catch(function (e) {
  console.log('\n  ✗ la suite reventó: ' + (e && e.stack || e));
  process.exit(1);
});
