/* =====================================================================
 * US19 · la ficha de ingreso, ejecutada de verdad
 *
 *   node tools/ficha.js [ruta/ficha/index.html]
 *
 * Esta pagina no guarda nada: arma un mensaje de WhatsApp y lo manda el
 * propio socio desde su numero. Eso la hace segura y la hace fragil de
 * una manera concreta: **su unico producto es un texto**, y al otro lado
 * hay un bot que lo lee por etiquetas. Si aqui se renombra «Emergencia»
 * o se pierde un salto de linea, la ficha se sigue enviando, el socio
 * sigue leyendo «gracias» — y el dato no llega a Notion. Nadie se entera.
 *
 * Por eso la comprobacion central de este archivo no es de esta pagina:
 * es del CONTRATO. Se saca el parser de verdad del asistente
 * (US19_FICHA_esFormulario_ y US19_FICHA_campo_) y se le da el mensaje
 * que esta pagina produce. Si el bot no encuentra un campo, aqui falla.
 *
 * Y lo que se firma aqui son declaraciones de salud y un consentimiento
 * de imagen: que el formulario no deje enviar sin ellos no es un detalle
 * de interfaz, es lo que hace que el papel sirva.
 *
 * Regla de oro: si algo no se encuentra, esto FALLA. Nunca pasa en verde
 * por no haber mirado.
 * ===================================================================== */

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ruta = process.argv[2] || path.join(__dirname, '..', 'ficha', 'index.html');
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
const aviso = t => avisos.push(t);
function abortar(motivo) {
  console.log('\nUS19 · ficha de ingreso\narchivo: ' + ruta + '\n\n  ✗ ' + motivo + '\n');
  process.exit(1);
}

/* --- 1 · El script y los ids, sacados de la pagina ------------------- */

const m = src.match(/<script>([\s\S]*?)<\/script>/);
if (!m) abortar('no encuentro el bloque <script> en la pagina');
const codigo = m[1];

['function marcadas(', 'function imagen(', 'function limpio(', 'function armar('].forEach(f => {
  if (codigo.indexOf(f) < 0) abortar('el script no contiene ' + f + ')  ¿se renombro?');
});

/* Los ids salen del marcado, nunca de una lista escrita a mano: asi
   renombrar uno en el HTML rompe aqui y no en el movil de alguien.
   (Es el agujero que tenia tools/tienda.js hasta el 8-sep-2026.) */
const idsPagina = new Set();
(src.match(/\bid="[A-Za-z0-9_-]+"/g) || []).forEach(t => idsPagina.add(t.slice(4, -1)));
const idsPedidos = new Set();
(codigo.match(/\$\(\s*['"][A-Za-z0-9_-]+['"]\s*\)/g) || [])
  .forEach(t => idsPedidos.add(t.replace(/^\$\(\s*['"]/, '').replace(/['"]\s*\)$/, '')));
if (!idsPedidos.size) abortar('el script no pide ningun elemento por id: ¿cambio el ayudante $()?');
const huerfanos = [...idsPedidos].filter(id => !idsPagina.has(id));
if (huerfanos.length) {
  abortar('el script pide elementos que ya no estan en el marcado: ' + huerfanos.join(', ')
    + '\n    ¿se renombro un id en la pagina y no en el <script>?');
}
pasa();

/* --- 2 · La pagina no guarda nada, y eso es a proposito -------------- */

comprobar('privacidad · la pagina no habla con ningun servidor',
  !/\bfetch\s*\(|XMLHttpRequest|navigator\.sendBeacon/.test(codigo),
  'si algun dia necesita servidor, deja de ser «no hay formulario que exponer»');
comprobar('privacidad · no guarda nada en el navegador',
  !/localStorage|sessionStorage|indexedDB|document\.cookie/.test(codigo),
  'son datos de salud: no pueden quedarse en el equipo de nadie');
comprobar('privacidad · el destino es WhatsApp, con el texto codificado',
  /wa\.me\/'\s*\+\s*BOT\s*\+\s*'\?text='\s*\+\s*encodeURIComponent/.test(codigo));

/* --- 3 · Un navegador de mentira ------------------------------------ */

function nuevoEntorno(valores, opciones) {
  opciones = opciones || {};
  const els = {};
  const marcados = opciones.salud || [];
  const enfocado = [];
  let irA = '';

  idsPagina.forEach(function (id) {
    els[id] = {
      id, value: '', checked: false, hidden: src.indexOf('id="' + id + '" hidden') >= 0, textContent: '', className: '',
      _ev: {},
      addEventListener(ev, fn) { this._ev[ev] = fn; },
      focus() { enfocado.push(id); },
      scrollIntoView() {},
      querySelector(sel) {
        if (id !== 'salud') return null;
        return marcados.length ? { value: marcados[0] } : null;
      },
      querySelectorAll(sel) {
        if (id !== 'salud') return [];
        return marcados.map(v => ({ value: v }));
      },
    };
  });
  Object.keys(valores || {}).forEach(k => {
    if (!els[k]) throw new Error('la prueba usa un id que no esta en la pagina: ' + k);
    if (typeof valores[k] === 'boolean') els[k].checked = valores[k];
    else els[k].value = valores[k];
  });

  const document = {
    getElementById(id) { return els[id] || null; },
    querySelector(sel) {
      if (/input\[name="imagen"\]:checked/.test(sel)) {
        return opciones.imagen ? { value: opciones.imagen } : null;
      }
      if (/input\[name="imagen"\]/.test(sel)) return { focus() { enfocado.push('imagen'); }, scrollIntoView() {} };
      return null;
    },
  };
  /* Fecha fija: la campaña de Navidad vence sola y la suite no puede cambiar de color con el calendario. */
  const hoy = opciones.hoy || '2026-12-23T12:00:00';
  class FechaFija extends Date { constructor(...a) { if (a.length) super(...a); else super(hoy); } }
  const ctx = {
    Date: FechaFija,
    document,
    window: { get location() { return { href: irA }; }, set location(v) { irA = v; } },
    encodeURIComponent, decodeURIComponent, console, String, Array, RegExp, Object,
  };
  /* `window.location.href = …` es como la pagina navega: se intercepta. */
  ctx.window = { location: { search: opciones.search || '', set href(v) { irA = v; }, get href() { return irA; } } };
  vm.createContext(ctx);
  vm.runInContext(codigo, ctx);
  return {
    els, enfocado,
    pulsar() { if (els.btn._ev.click) els.btn._ev.click(); },
    cambiarSalud() { if (els.salud._ev.change) els.salud._ev.change(); },
    destino: () => irA,
    mensaje() {
      const u = irA;
      const i = u.indexOf('?text=');
      return i < 0 ? '' : decodeURIComponent(u.slice(i + 6));
    },
  };
}

/* --- 4 · Lo que NO deja enviar -------------------------------------- */

const COMPLETA = {
  nombre: '  Juan   Pérez  ', rut: '11.111.111-1', nacimiento: '1990-05-02',
  emergencia: 'María 912345678', antecedentes: 'ninguno', medicamentos: '',
  comollegaste: 'Recomendación', quienrecomendo: 'Pedro', objetivo: '  Ganar fuerza  ', acepta: true,
};

let E = nuevoEntorno(Object.assign({}, COMPLETA, { nombre: '   ' }), { imagen: 'Si' });
E.pulsar();
igual('validacion · sin nombre no se envia', E.destino(), '');
comprobar('validacion · y el foco va al nombre', E.enfocado.indexOf('nombre') >= 0);
comprobar('validacion · con un aviso que dice que falta', /nombre/i.test(E.els.aviso.textContent), E.els.aviso.textContent);

E = nuevoEntorno(Object.assign({}, COMPLETA, { acepta: false }), { imagen: 'Si' });
E.pulsar();
igual('validacion · sin aceptar el consentimiento no se envia', E.destino(), '');
comprobar('validacion · y dice en que seccion esta', /5/.test(E.els.aviso.textContent), E.els.aviso.textContent);

E = nuevoEntorno(COMPLETA, {});
E.pulsar();
igual('validacion · sin responder lo de las fotos no se envia', E.destino(), '');
comprobar('validacion · y deja claro que un NO tambien vale',
  /cualquiera de las dos/i.test(E.els.aviso.textContent), E.els.aviso.textContent);

/* v192 (26-oct-2026): el objetivo y el canal, obligatorios. Vacíos en 59 y 41
   de 62 activos porque nada obligaba a decirlos al entrar. */
E = nuevoEntorno(Object.assign({}, COMPLETA, { objetivo: '   ' }), { imagen: 'Si' });
E.pulsar();
igual('validacion · sin objetivo no se envia', E.destino(), '');
comprobar('validacion · y el foco va al objetivo', E.enfocado.indexOf('objetivo') >= 0);
comprobar('validacion · con un aviso que habla de lograr', /lograr/i.test(E.els.aviso.textContent), E.els.aviso.textContent);

E = nuevoEntorno(Object.assign({}, COMPLETA, { comollegaste: '' }), { imagen: 'Si' });
E.pulsar();
igual('validacion · sin elegir como llego no se envia', E.destino(), '');
comprobar('validacion · y el foco va al desplegable', E.enfocado.indexOf('comollegaste') >= 0);
comprobar('validacion · con un aviso que habla de como llegaste', /llegaste/i.test(E.els.aviso.textContent), E.els.aviso.textContent);

E = nuevoEntorno(Object.assign({}, COMPLETA, { comollegaste: 'Prefiero no decir' }), { imagen: 'Si' });
E.pulsar();
igual('validacion · un canal que no es de los seis de Notion tampoco se envia', E.destino(), '');

['Instagram', 'Facebook', 'Recomendación', 'Pasó por el gym', 'Google / Web', 'Otro'].forEach(function (canal) {
  const F = nuevoEntorno(Object.assign({}, COMPLETA, { comollegaste: canal }), { imagen: 'Si' });
  F.pulsar();
  comprobar('validacion · el canal «' + canal + '» deja enviar', F.destino().indexOf('wa.me') > 0);
});

comprobar('marcado · ya no existe la opcion «Prefiero no decir»', src.indexOf('Prefiero no decir') < 0);
comprobar('marcado · el desplegable arranca sin canal elegido (marcador deshabilitado con value="")',
  /<option value="" disabled selected>/.test(src), 'sin marcador el navegador preselecciona el primer canal y el dato se inventa');
comprobar('marcado · el objetivo tiene tope de 200 caracteres en el campo',
  /id="objetivo" maxlength="200"/.test(src));

E = nuevoEntorno(Object.assign({}, COMPLETA, { objetivo: 'x'.repeat(250) }), { imagen: 'Si' });
E.pulsar();
igual('mensaje · un objetivo de 250 caracteres viaja recortado a 200',
  ((E.mensaje().match(/^Objetivo: (.*)$/m) || [])[1] || '').length, 200);

/* Que un NO a las fotos SI deje enviar: si no, el consentimiento no seria
   libre, y un consentimiento obligatorio no vale justo cuando hace falta. */
E = nuevoEntorno(COMPLETA, { imagen: 'No' });
E.pulsar();
comprobar('consentimiento · decir NO a las fotos deja enviar igual', E.destino().indexOf('wa.me') > 0);
comprobar('consentimiento · y el mensaje lo dice', /^Fotos: NO$/m.test(E.mensaje()), E.mensaje());

/* --- 5 · El mensaje, que es todo el producto ------------------------ */

E = nuevoEntorno(COMPLETA, { imagen: 'Si', salud: ['Asma', 'Hipertensión'] });
E.pulsar();
const MSG = E.mensaje();
comprobar('mensaje · va al 4042 (asistente en pausa desde el 7-dic-2026)', E.destino().indexOf('wa.me/56929244042') > 0, E.destino().slice(0, 60));
comprobar('mensaje · empieza por FICHA US19', /^FICHA US19$/m.test(MSG.split('\n')[0]), MSG.split('\n')[0]);
comprobar('mensaje · el nombre llega limpio de espacios de mas',
  /^Nombre: Juan Pérez$/m.test(MSG), (MSG.match(/^Nombre:.*$/m) || [])[0]);
comprobar('mensaje · las marcas de salud van juntas y separadas por " / "',
  /^Salud: Asma \/ Hipertensión$/m.test(MSG), (MSG.match(/^Salud:.*$/m) || [])[0]);
comprobar('mensaje · un campo vacio va como "-", no como vacio',
  /^Medicamentos: -$/m.test(MSG), (MSG.match(/^Medicamentos:.*$/m) || [])[0]);
comprobar('mensaje · la atribucion viaja', /^Como llegaste: Recomendación$/m.test(MSG));
comprobar('mensaje · y quien recomendo tambien', /^Quien recomendo: Pedro$/m.test(MSG));
comprobar('mensaje · el objetivo viaja limpio y con su etiqueta', /^Objetivo: Ganar fuerza$/m.test(MSG), (MSG.match(/^Objetivo:.*$/m) || [])[0]);

/* 11-nov-2026 (pendiente 407): las etiquetas que lee el bot, comprobadas
   AQUI y no solo en el contrato (seccion 6). El contrato necesita el
   Código.js del asistente, que no viaja con este repositorio; sin el,
   renombrar «Emergencia» a «Contacto» pasaba en verde. Esta lista es la
   copia local de lo que US19_FICHA_campo_ busca, con el valor que debe
   llevar cada linea: si el bot cambia una etiqueta, se cambia aqui. */
const ETIQUETAS_BOT = {
  'Nombre': 'Juan Pérez',
  'RUT': '11.111.111-1',
  'Nacimiento': '1990-05-02',
  'Emergencia': 'María 912345678',
  'Salud': 'Asma / Hipertensión',
  'Antecedentes': 'ninguno',
  'Medicamentos': '-',
  'Fotos': 'SI',
  'Como llegaste': 'Recomendación',
  'Quien recomendo': 'Pedro',
  'Objetivo': 'Ganar fuerza',
};
Object.keys(ETIQUETAS_BOT).forEach(function (etq) {
  const lineas = MSG.split('\n').filter(l => l.indexOf(etq + ': ') === 0);
  igual('mensaje · la etiqueta «' + etq + '» que lee el bot viaja una vez y con su valor',
    lineas.join(' | '), etq + ': ' + ETIQUETAS_BOT[etq]);
});
comprobar('mensaje · el contacto de emergencia viaja bajo «Emergencia» y no con otra etiqueta',
  (MSG.match(/^.*María 912345678.*$/gm) || []).join(' | ') === 'Emergencia: María 912345678',
  (MSG.match(/^.*María 912345678.*$/gm) || []).join(' | '));

const SIN_SALUD = (() => {
  const F = nuevoEntorno(COMPLETA, { imagen: 'Si', salud: [] });
  F.pulsar();
  return F.mensaje();
})();
comprobar('mensaje · sin nada marcado dice "ninguna marcada"',
  /^Salud: ninguna marcada$/m.test(SIN_SALUD), (SIN_SALUD.match(/^Salud:.*$/m) || [])[0]);

/* 23-dic-2026: la campaña de Navidad. Quien reserva tiene que quedar identificado, y quien no, no. */
const CAMP = (extra, op) => {
  const F = nuevoEntorno(Object.assign({}, COMPLETA, extra), Object.assign({ imagen: 'Si' }, op));
  F.pulsar();
  return { F, linea: (F.mensaje().match(/^Campana: .*$/gm) || []).join(' | '), msg: F.mensaje() };
};
let K = CAMP({}, {});
igual('campana · vigente: el bloque se ve', K.F.els['bloque-campana'].hidden, false);
igual('campana · entrar sin enlace no la marca sola', K.linea, '');
K = CAMP({ campana: true }, {});
igual('campana · marcarla a mano la manda una vez', K.linea, 'Campana: Navidad 2026');
comprobar('campana · va al final, sin mover las demas lineas', /\nObjetivo: Ganar fuerza\nCampana: Navidad 2026$/.test(K.msg));
K = CAMP({}, { search: '?c=navidad' });
igual('campana · el enlace ?c=navidad llega marcado', K.linea, 'Campana: Navidad 2026');
K = CAMP({}, { search: '?utm_source=ig&c=navidad&fbclid=x' });
igual('campana · y sobrevive a lo que Instagram agrega al enlace', K.linea, 'Campana: Navidad 2026');
K = CAMP({}, { search: '?c=navidad2' });
igual('campana · otro valor no la marca', K.linea, '');
K = CAMP({}, { search: '?c=navidad', hoy: '2026-12-31T23:59:00' });
igual('campana · el 31 de diciembre a las 23:59 todavia vale', K.linea, 'Campana: Navidad 2026');
K = CAMP({ campana: true }, { search: '?c=navidad', hoy: '2027-01-01T00:00:01' });
igual('campana · desde el 1 de enero no se manda', K.linea, '');
comprobar('campana · desde el 1 de enero el bloque sigue escondido', K.F.els['bloque-campana'].hidden === true);
comprobar('campana · el bloque nace escondido en el HTML', /id="bloque-campana" hidden/.test(src));

/* El aviso de salud aparece al marcar algo, no antes. */
const G = nuevoEntorno(COMPLETA, { imagen: 'Si', salud: ['Asma'] });
G.cambiarSalud();
igual('interfaz · al marcar algo de salud se muestra el aviso', G.els['aviso-salud'].hidden, false);
const H = nuevoEntorno(COMPLETA, { imagen: 'Si', salud: [] });
H.cambiarSalud();
igual('interfaz · sin nada marcado, el aviso sigue escondido', H.els['aviso-salud'].hidden, true);

/* --- 6 · EL CONTRATO CON EL BOT ------------------------------------- */
/* Lo que de verdad puede romperse en silencio. El asistente lee este
   mensaje por etiquetas; si aqui se renombra una, la ficha se envia
   igual, el socio lee «gracias» y el dato no llega. Asi que se usa el
   parser DE VERDAD, no una imitacion. */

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
  aviso('CONTRATO SIN COMPROBAR: no encuentro el Código.js del asistente en ' + RUTA_BOT
      + '. Es el repositorio del bot, que no viaja con este. Con la variable US19_BOT se le puede dar otra ruta.');
} else {
  const bot = fs.readFileSync(RUTA_BOT, 'utf8');
  function fnBot(nombre) {
    const i = bot.indexOf('function ' + nombre + '(');
    if (i < 0) return null;
    const j = bot.indexOf('\r\n}\r\n', i);
    const k = bot.indexOf('\n}\n', i);
    const fin = j >= 0 ? j + 5 : (k >= 0 ? k + 3 : -1);
    return fin < 0 ? null : bot.slice(i, fin);
  }
  const esForm = fnBot('US19_FICHA_esFormulario_');
  const campo = fnBot('US19_FICHA_campo_');
  if (!esForm || !campo) {
    falla('contrato · no pude sacar el parser del asistente',
      'US19_FICHA_esFormulario_ o US19_FICHA_campo_ cambiaron de forma');
  } else {
    const api = new Function(esForm + '\n' + campo
      + '\nreturn { esFormulario: US19_FICHA_esFormulario_, campo: US19_FICHA_campo_ };')();

    comprobar('contrato · el bot reconoce el mensaje como una ficha', api.esFormulario(MSG) === true);

    /* Las ocho etiquetas que el asistente lee de verdad, sacadas de su
       propio codigo: si añade una novena y la pagina no la manda, aqui
       se ve. */
    const pedidas = [...new Set(
      (bot.match(/US19_FICHA_campo_\(\s*\w+\s*,\s*'([^']+)'/g) || [])
        .map(t => t.replace(/.*'([^']+)'.*/, '$1'))
    )];
    comprobar('contrato · el asistente lee al menos las ocho etiquetas conocidas',
      pedidas.length >= 8, pedidas.join(', '));

    const vacias = pedidas.filter(et => {
      const v = api.campo(MSG, et);
      /* «Salud» y los opcionales pueden venir vacios a proposito; lo que
         no puede es que la ETIQUETA no exista en el mensaje. */
      return !new RegExp('^\\s*' + et + '\\s*:', 'im').test(MSG);
    });
    igual('contrato · la pagina manda TODAS las etiquetas que el bot busca',
      vacias.join(', '), '');

    igual('contrato · el bot lee el nacimiento', api.campo(MSG, 'Nacimiento'), '1990-05-02');
    igual('contrato · el bot lee el contacto de emergencia', api.campo(MSG, 'Emergencia'), 'María 912345678');
    igual('contrato · el bot lee la salud marcada', api.campo(MSG, 'Salud'), 'Asma / Hipertensión');
    igual('contrato · el bot lee como llego', api.campo(MSG, 'Como llegaste'), 'Recomendación');
    igual('contrato · el bot lee quien recomendo', api.campo(MSG, 'Quien recomendo'), 'Pedro');
    igual('contrato · el bot lee el objetivo', api.campo(MSG, 'Objetivo'), 'Ganar fuerza');
    igual('contrato · el bot lee la respuesta de fotos', api.campo(MSG, 'Fotos'), 'SI');
    /* Un campo vacio viaja como «-» y el bot lo traduce a cadena vacia:
       si eso deja de coincidir, Notion se llena de guiones. */
    igual('contrato · el "-" de un campo vacio le llega al bot como vacio',
      api.campo(MSG, 'Medicamentos'), '');
    igual('contrato · «ninguna marcada» tambien le llega como vacio',
      api.campo(SIN_SALUD, 'Salud'), '');
    aviso('contrato comprobado contra el Código.js del asistente (' + pedidas.length + ' etiquetas)');
  }
}

/* --- salida ---------------------------------------------------------- */

/* --- Las condiciones del plan y el dinero ---------------------------
   Diego lo pidio el 10-sep-2026: que todo el que entra sepa desde el
   primer dia que no se congelan planes ni se devuelven sesiones sin usar.

   Lo que se vigila aqui no es que ESTE la clausula: es que siga estando la
   EXCEPCION. Una clausula absoluta de «no se devuelve nunca» es justo lo
   que el SERNAC ha hecho cambiar en contratos de gimnasios, y una clausula
   nula no protege: deja el contrato como si no existiera. La frase que la
   hace valida es la que dice que si el que falla es el gimnasio, si se
   devuelve. Si alguien la borra por parecer mas dura, el descargo entero
   se debilita. */
comprobar('plan · la ficha dice que no se congelan planes',
  /no congela planes/i.test(src));
comprobar('plan · y que las sesiones sin usar no se devuelven',
  /no se devuelven ni se acumulan/i.test(src));
comprobar('plan · PERO mantiene la excepcion de cuando falla el gimnasio',
  /si el que no cumple es el gimnasio/i.test(src),
  'sin esa frase la clausula seria abusiva y por tanto nula: no protegeria nada');
comprobar('plan · y dice que ese derecho no se esta renunciando',
  /no\s+lo\s+estás\s+renunciando\s+al\s+firmar/i.test(src),
  'el HTML parte las frases largas en varias lineas: la expresion tiene que tolerar el salto');

/* --- Vocabulario prohibido en una pagina publica ---------------------
   Regla de Diego del 8-sep-2026: nada de profesiones de la salud en
   contenido publico, «ni el tema, ni insinuado». El 9-sep se encontro la palabra
   dentro del consentimiento —en una negacion, puesta para protegerle— y
   se cambio por «de salud», que cubre lo mismo y ademas cubre mas.

   tools/web.js ya vigila esto en index.html. La ficha no tenia ningun
   chequeo: por eso la palabra llevaba meses ahi sin que nada la viera.

   Ojo con lo que NO esta en esta lista: «diagnostico» y «tratamiento» se
   usan a proposito en el descargo, igual que en index.html, y quitarlos
   convertiria la pagina en una que afirma en vez de describir. */
['kinesiolog', 'fisioterap', 'kinesiterap', 'rehabilitaci', 'paciente',
 'deficit', 'déficit', 'riesgo de lesi'].forEach(function (mala) {
  comprobar('vocabulario · la ficha no dice «' + mala + '»',
    src.toLowerCase().indexOf(mala) === -1,
    'nombrar la disciplina, aunque sea para negarla, sigue siendo nombrarla; y esta pagina la firma cada socio nuevo');
});


console.log('\nUS19 · ficha de ingreso');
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
