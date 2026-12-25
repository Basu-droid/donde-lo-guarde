'use strict';
const $ = (id) => document.getElementById(id);
const DIA = 86400000;
const DIAS_AVISO = 15;
const LADO_MAX = 1280;      // píxeles del lado mayor de cada foto
const CALIDAD = 0.75;       // calidad JPEG
const MARCA = 'donde-lo-guarde';

/* ---------- Base de datos (IndexedDB) ---------- */
let bd;
const espera = (pet) => new Promise((ok, mal) => {
  pet.onsuccess = () => ok(pet.result);
  pet.onerror = () => mal(pet.error);
});
function abrirBD() {
  const pet = indexedDB.open(MARCA, 1);
  pet.onupgradeneeded = () => {
    pet.result.createObjectStore('objetos', { keyPath: 'id' });
    pet.result.createObjectStore('ajustes');
  };
  return espera(pet);
}
// Todo lo que se hace en una transacción se guarda entero o no se guarda.
function escribir(almacen, accion) {
  return new Promise((ok, mal) => {
    const tx = bd.transaction(almacen, 'readwrite');
    tx.oncomplete = () => ok();
    tx.onerror = tx.onabort = () => mal(tx.error || new Error('No se pudo guardar'));
    accion(tx.objectStore(almacen));
  });
}
const leerTodos = () => espera(bd.transaction('objetos').objectStore('objetos').getAll());
const leerAjuste = (k) => espera(bd.transaction('ajustes').objectStore('ajustes').get(k));
const ponerAjuste = (k, v) => escribir('ajustes', (s) => s.put(v, k));

/* ---------- Utilidades ---------- */
const nuevoId = () => Date.now().toString(36) + '-' +
  [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
const normal = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const fecha = (ms) => new Date(ms).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });
const cuantos = (n) => n === 1 ? '1 objeto' : `${n} objetos`;
let relojMensaje;
function mensaje(texto) {
  $('mensaje').textContent = texto;
  // Un diálogo modal tapa el resto: el mensaje va dentro del que esté abierto.
  ([...document.querySelectorAll('dialog[open]')].pop() || document.body).append($('mensaje'));
  $('mensaje').hidden = false;
  clearTimeout(relojMensaje);
  relojMensaje = setTimeout(() => { $('mensaje').hidden = true; }, 4500);
}
const motivo = (e) => e && e.name === 'QuotaExceededError'
  ? 'No queda espacio en el móvil. Libera espacio y vuelve a intentarlo.'
  : 'No se ha podido guardar. Vuelve a intentarlo.';

async function reducirFoto(archivo) {
  const mapa = await createImageBitmap(archivo); // respeta la orientación de la cámara
  const escala = Math.min(1, LADO_MAX / Math.max(mapa.width, mapa.height));
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.max(1, Math.round(mapa.width * escala));
  lienzo.height = Math.max(1, Math.round(mapa.height * escala));
  const c = lienzo.getContext('2d');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, lienzo.width, lienzo.height);
  c.imageSmoothingQuality = 'high';
  c.drawImage(mapa, 0, 0, lienzo.width, lienzo.height);
  mapa.close();
  const blob = await new Promise((ok) => lienzo.toBlob(ok, 'image/jpeg', CALIDAD));
  if (!blob) throw new Error('foto');
  return blob;
}

/* ---------- Lista y buscador ---------- */
let fichas = []; // { objeto, texto, li, url }

function crearFicha(objeto) {
  const li = document.createElement('li');
  const boton = document.createElement('button');
  boton.type = 'button';
  boton.className = 'ficha';
  let url = null;
  if (objeto.foto) {
    url = URL.createObjectURL(objeto.foto);
    const img = document.createElement('img');
    img.loading = 'lazy';
    img.decoding = 'async';
    img.alt = '';
    img.src = url;
    boton.append(img);
  }
  const datos = document.createElement('span');
  const linea = (clase, texto) => {
    const s = document.createElement('span');
    s.className = clase;
    s.textContent = texto;
    datos.append(s);
  };
  linea('nombre', objeto.nombre);
  linea('lugar', objeto.lugar);
  if (objeto.nota) linea('nota', objeto.nota);
  linea('fecha', fecha(objeto.modificado));
  boton.append(datos);
  boton.addEventListener('click', () => abrirObjeto(objeto));
  li.append(boton);
  return { objeto, li, url, texto: normal([objeto.nombre, objeto.lugar, objeto.nota].join('\n')) };
}
async function recargar() {
  const objetos = await leerTodos();
  objetos.sort((a, b) => b.modificado - a.modificado);
  fichas.forEach((f) => f.url && URL.revokeObjectURL(f.url));
  fichas = objetos.map(crearFicha);
  $('lista').replaceChildren(...fichas.map((f) => f.li));
  filtrar();
  await revisarAviso();
}
function filtrar() {
  const palabras = normal($('buscar').value).split(/\s+/).filter(Boolean);
  let visibles = 0;
  for (const f of fichas) {
    const si = palabras.every((p) => f.texto.includes(p));
    f.li.hidden = !si;
    if (si) visibles++;
  }
  $('contador').textContent = !fichas.length ? '' :
    palabras.length ? `${visibles} de ${cuantos(fichas.length)}` : cuantos(fichas.length);
  $('vacio').hidden = visibles > 0;
  $('vacio').textContent = fichas.length
    ? 'Nada coincide con tu búsqueda. Prueba con otra palabra.'
    : 'Aún no has guardado nada. Añade tu primer objeto y apunta dónde lo dejas.';
}

/* ---------- Añadir, editar y borrar ---------- */
let editando = null, fotoActual = null, urlVista = null, cambios = false, turnoFoto = 0;

function mostrarFoto(blob) {
  if (urlVista) URL.revokeObjectURL(urlVista);
  fotoActual = blob || null;
  urlVista = blob ? URL.createObjectURL(blob) : null;
  if (urlVista) $('f-vista').src = urlVista; else $('f-vista').removeAttribute('src');
  $('f-vista').hidden = $('foto-quitar').hidden = !blob;
}
function error(texto) {
  $('f-error').textContent = texto || '';
  $('f-error').hidden = !texto;
}
function abrirObjeto(objeto) {
  editando = objeto || null;
  cambios = false;
  turnoFoto++;
  $('titulo-objeto').textContent = objeto ? 'Editar objeto' : 'Añadir objeto';
  $('f-nombre').value = objeto ? objeto.nombre : '';
  $('f-lugar').value = objeto ? objeto.lugar : '';
  $('f-nota').value = objeto ? objeto.nota : '';
  $('btn-borrar').hidden = !objeto;
  $('btn-guardar').disabled = false;
  mostrarFoto(objeto && objeto.foto);
  error();
  $('dlg-objeto').showModal();
  if (objeto) { document.activeElement.blur(); $('dlg-objeto').scrollTop = 0; }
}
const puedeCerrar = () => !cambios || confirm('¿Salir sin guardar los cambios?');

async function elegirFoto(ev) {
  const archivo = ev.target.files[0];
  ev.target.value = '';
  if (!archivo) return;
  const turno = ++turnoFoto;
  $('btn-guardar').disabled = true;
  error();
  try {
    const blob = await reducirFoto(archivo);
    if (turno !== turnoFoto) return;
    mostrarFoto(blob);
    cambios = true;
  } catch {
    if (turno === turnoFoto) error('No se ha podido abrir esa foto. Prueba con otra.');
  } finally {
    if (turno === turnoFoto) $('btn-guardar').disabled = false;
  }
}
async function guardar(ev) {
  ev.preventDefault();
  if ($('btn-guardar').disabled) return;
  const nombre = $('f-nombre').value.trim();
  const lugar = $('f-lugar').value.trim();
  if (!nombre) { error('Escribe el nombre del objeto.'); $('f-nombre').focus(); return; }
  if (!lugar) { error('Escribe dónde lo has guardado.'); $('f-lugar').focus(); return; }
  const ahora = Date.now();
  const objeto = {
    id: editando ? editando.id : nuevoId(),
    nombre, lugar, nota: $('f-nota').value.trim(), foto: fotoActual,
    creado: editando ? editando.creado : ahora, modificado: ahora,
  };
  $('btn-guardar').disabled = true;
  try {
    await escribir('objetos', (s) => s.put(objeto));
  } catch (e) {
    error(motivo(e));
    $('btn-guardar').disabled = false;
    return;
  }
  $('dlg-objeto').close();
  await recargar();
  mensaje('Guardado');
  // Pide a Chrome que no borre los datos si falta espacio.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}
async function borrar() {
  if (!editando || !confirm(`¿Borrar «${editando.nombre}»? No se puede deshacer.`)) return;
  const id = editando.id;
  try {
    await escribir('objetos', (s) => s.delete(id));
  } catch { error('No se ha podido borrar. Vuelve a intentarlo.'); return; }
  $('dlg-objeto').close();
  await recargar();
  mensaje('Borrado');
}

/* ---------- Copias de seguridad ---------- */
const aTexto = (blob) => new Promise((ok, mal) => {
  const l = new FileReader();
  l.onload = () => ok(l.result);
  l.onerror = () => mal(l.error);
  l.readAsDataURL(blob);
});
function aBlob(dato) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(dato);
  if (!m) throw new Error('foto');
  return new Blob([Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0))], { type: m[1] });
}
async function exportar() {
  const botones = [$('btn-exportar'), $('aviso-exportar')];
  botones.forEach((b) => { b.disabled = true; });
  try {
    const objetos = await leerTodos();
    if (!objetos.length) { mensaje('Todavía no hay nada que exportar.'); return; }
    const partes = [`{"app":"${MARCA}","version":1,"exportado":"${new Date().toISOString()}","objetos":[`];
    for (let i = 0; i < objetos.length; i++) {
      const o = objetos[i];
      partes.push((i ? ',\n' : '\n') + JSON.stringify({ ...o, foto: o.foto ? await aTexto(o.foto) : null }));
    }
    partes.push('\n]}');
    const url = URL.createObjectURL(new Blob(partes, { type: 'application/json' }));
    const d = new Date();
    const dos = (n) => String(n).padStart(2, '0');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${MARCA}-${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}.json`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    await ponerAjuste('ultimaExportacion', Date.now());
    await revisarAviso();
    await pintarUltima();
    mensaje(`Copia creada con ${cuantos(objetos.length)}. Búscala en Descargas.`);
  } catch {
    mensaje('No se ha podido crear la copia. Vuelve a intentarlo.');
  } finally {
    botones.forEach((b) => { b.disabled = false; });
  }
}
// Comprueba la copia completa antes de tocar los datos del móvil.
function leerCopia(texto) {
  const copia = JSON.parse(texto);
  if (!copia || copia.app !== MARCA || copia.version !== 1 || !Array.isArray(copia.objetos)) throw new Error('formato');
  return copia.objetos.map((o) => {
    const valido = o && [o.id, o.nombre, o.lugar].every((t) => typeof t === 'string' && t) &&
      Number.isFinite(o.modificado);
    if (!valido) throw new Error('objeto');
    return {
      id: o.id, nombre: o.nombre, lugar: o.lugar, nota: typeof o.nota === 'string' ? o.nota : '',
      foto: o.foto ? aBlob(o.foto) : null,
      creado: Number.isFinite(o.creado) ? o.creado : o.modificado, modificado: o.modificado,
    };
  });
}
let pendientes = null;
async function elegirCopia(ev) {
  const archivo = ev.target.files[0];
  ev.target.value = '';
  if (!archivo) return;
  try {
    pendientes = leerCopia(await archivo.text());
  } catch {
    mensaje('Ese archivo no es una copia válida de esta app. No se ha cambiado nada.');
    return;
  }
  $('dlg-copias').close();
  $('imp-resumen').textContent = `La copia tiene ${cuantos(pendientes.length)}. En el móvil tienes ${cuantos(fichas.length)}.`;
  $('dlg-importar').showModal();
}
async function importar(reemplazar) {
  if (!pendientes) return;
  if (reemplazar && fichas.length &&
    !confirm(`Se borrará lo que tienes ahora (${cuantos(fichas.length)}). ¿Reemplazar?`)) return;
  const nuevos = pendientes;
  pendientes = null;
  try {
    const actuales = new Map((await leerTodos()).map((o) => [o.id, o.modificado]));
    await escribir('objetos', (s) => {
      if (reemplazar) s.clear();
      for (const o of nuevos) {
        if (reemplazar || !actuales.has(o.id) || o.modificado > actuales.get(o.id)) s.put(o);
      }
    });
  } catch (e) {
    pendientes = nuevos;
    mensaje(motivo(e) + ' Tus datos siguen como estaban.');
    return;
  }
  $('dlg-importar').close();
  $('buscar').value = '';
  await recargar();
  mensaje(`Importación terminada. Ahora tienes ${cuantos(fichas.length)}.`);
}
async function pintarUltima() {
  const t = await leerAjuste('ultimaExportacion');
  $('ultima').textContent = t ? `Última exportación: ${fecha(t)}.` : 'Todavía no has exportado ninguna copia.';
}
async function revisarAviso() {
  const ultima = await leerAjuste('ultimaExportacion');
  const pospuesto = (await leerAjuste('pospuestoHasta')) || 0;
  let desde = ultima || await leerAjuste('primerUso');
  if (!desde) { desde = Date.now(); await ponerAjuste('primerUso', desde); }
  const dias = Math.floor((Date.now() - desde) / DIA);
  $('aviso').hidden = !(fichas.length && dias >= DIAS_AVISO && Date.now() >= pospuesto);
  $('aviso-texto').textContent = ultima
    ? `Llevas ${dias} días sin exportar una copia.`
    : `Llevas ${dias} días usando la app y aún no has exportado ninguna copia.`;
}

/* ---------- Botones ---------- */
$('buscar').addEventListener('input', filtrar);
$('btn-nuevo').addEventListener('click', () => abrirObjeto());
$('form-objeto').addEventListener('submit', guardar);
$('form-objeto').addEventListener('input', () => { cambios = true; });
$('btn-cancelar').addEventListener('click', () => { if (puedeCerrar()) $('dlg-objeto').close(); });
$('dlg-objeto').addEventListener('cancel', (e) => {
  // Los selectores de archivo también emiten «cancel»: solo interesa el del diálogo.
  if (e.target === $('dlg-objeto') && !puedeCerrar()) e.preventDefault();
});
$('dlg-objeto').addEventListener('close', () => { turnoFoto++; mostrarFoto(null); editando = null; });
$('btn-borrar').addEventListener('click', borrar);
$('foto-camara').addEventListener('click', () => $('in-camara').click());
$('foto-galeria').addEventListener('click', () => $('in-galeria').click());
$('foto-quitar').addEventListener('click', () => { mostrarFoto(null); cambios = true; });
$('in-camara').addEventListener('change', elegirFoto);
$('in-galeria').addEventListener('change', elegirFoto);
$('btn-copias').addEventListener('click', async () => { await pintarUltima(); $('dlg-copias').showModal(); });
$('btn-exportar').addEventListener('click', exportar);
$('aviso-exportar').addEventListener('click', exportar);
$('aviso-luego').addEventListener('click', async () => {
  await ponerAjuste('pospuestoHasta', Date.now() + DIA);
  await revisarAviso();
});
$('btn-importar').addEventListener('click', () => $('in-importar').click());
$('in-importar').addEventListener('change', elegirCopia);
$('imp-combinar').addEventListener('click', () => importar(false));
$('imp-reemplazar').addEventListener('click', () => importar(true));
document.querySelectorAll('[data-cerrar]').forEach((b) =>
  b.addEventListener('click', () => b.closest('dialog').close()));
document.addEventListener('visibilitychange', () => { if (!document.hidden && bd) revisarAviso(); });

let invitacion = null;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  invitacion = e;
  $('btn-instalar').hidden = false;
});
$('btn-instalar').addEventListener('click', () => {
  if (invitacion) invitacion.prompt();
  invitacion = null;
  $('btn-instalar').hidden = true;
});
addEventListener('appinstalled', () => { $('btn-instalar').hidden = true; });

/* ---------- Arranque ---------- */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
abrirBD().then((b) => { bd = b; return recargar(); }).catch(() => {
  $('btn-nuevo').hidden = true;
  $('vacio').hidden = false;
  $('vacio').textContent = 'No se han podido abrir tus datos. Cierra la app y vuelve a abrirla. En modo incógnito puede no funcionar.';
});
