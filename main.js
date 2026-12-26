// Alquileres IPC — proceso principal (Electron)
// Guarda los datos en un archivo JSON local y busca el IPC del INDEC en la API oficial de series de tiempo.
const { app, BrowserWindow, ipcMain, dialog, net, shell, Menu, nativeTheme, Tray, Notification, nativeImage, safeStorage, screen } = require('electron');
const path = require('path');
const fs = require('fs');

app.commandLine.appendSwitch('lang', 'es-AR');

const IPC_URL = 'https://apis.datos.gob.ar/series/api/series/?ids=148.3_INIVELNAL_DICI_M_26&limit=1000&format=csv';
// Respaldo: serie publicada directamente por el INDEC (si la API de datos.gob.ar no responde).
const INDEC_CSV_URL = 'https://www.indec.gob.ar/ftp/cuadros/economia/serie_ipc_divisiones.csv';
// Listado oficial de informes técnicos del IPC: de acá salen los enlaces al PDF de cada mes.
const INFORMES_URL = 'https://www.indec.gob.ar/Institucional/Indec/InformesTecnicos/31';

// Modo portable: si existe un archivo "portable.txt" junto al .exe, los datos se guardan en la carpeta "datos" de al lado
// (útil para llevar la app en un pendrive). Si no, se guardan en %APPDATA%\Alquileres IPC.
function dataDir() {
  const exeDir = path.dirname(app.getPath('exe'));
  if (fs.existsSync(path.join(exeDir, 'portable.txt'))) return path.join(exeDir, 'datos');
  return app.getPath('userData');
}
const DIR = () => { const d = dataDir(); fs.mkdirSync(d, { recursive: true }); return d; };
const FILE = () => path.join(DIR(), 'datos.json');
const IPC_FILE = () => path.join(DIR(), 'ipc.json');

function readJSON(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}
function writeJSONAtomic(file, obj) {
  const tmp = file + '.tmp';
  // Se fuerza la escritura al disco antes de reemplazar: un corte de luz no debe dejar el archivo a medias.
  const fd = fs.openSync(tmp, 'w');
  try { fs.writeFileSync(fd, JSON.stringify(obj, null, 2), 'utf8'); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  if (fs.existsSync(file)) fs.copyFileSync(file, file.replace(/\.json$/, '.anterior.json'));
  fs.renameSync(tmp, file);
}

// ---- Datos dañados: nunca se guarda encima de un datos.json que no se pudo leer ----
const datosValidos = j => !!j && typeof j === 'object' && Array.isArray(j.inquilinos);
// Lee datos.json con reintentos (un antivirus puede tenerlo tomado un instante). Estados: 'ok', 'falta' o 'danado'.
function leerDatosSeguro() {
  if (!fs.existsSync(FILE())) return { estado: 'falta', datos: null };
  for (let i = 0; i < 4; i++) {
    const j = readJSON(FILE()); if (datosValidos(j)) return { estado: 'ok', datos: j };
    if (i < 3) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150);
  }
  return { estado: 'danado', datos: null };
}
// La copia legible más reciente entre datos.anterior.json y las copias diarias.
function mejorCopia() {
  const c = [path.join(DIR(), 'datos.anterior.json')];
  try { for (const f of fs.readdirSync(COPIAS_DIR())) if (RE_COPIA.test(f)) c.push(path.join(COPIAS_DIR(), f)); } catch { /* sin copias */ }
  return c.map(abs => { const datos = readJSON(abs); return datosValidos(datos) && datos.inquilinos.length ? { abs, datos, mtime: fs.statSync(abs).mtimeMs } : null; })
    .filter(Boolean).sort((a, b) => b.mtime - a.mtime)[0] || null;
}
// El archivo dañado se conserva con otro nombre, por si se puede rescatar algo a mano.
function apartarDanado() {
  if (fs.existsSync(FILE())) fs.renameSync(FILE(), path.join(DIR(), `datos-danado-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.json`));
}
// Se llama antes de abrir la ventana. Devuelve false si hay que cerrar la app sin tocar nada.
function verificarDatos() {
  const { estado } = leerDatosSeguro();
  if (estado === 'ok') return true;
  const copia = mejorCopia();
  if (estado === 'falta' && !copia) return true; // primera vez que se usa
  const que = estado === 'falta' ? 'No se encontró el archivo con tus datos (datos.json).' : 'El archivo con tus datos (datos.json) está dañado y no se puede leer.';
  if (copia) {
    const n = copia.datos.inquilinos.length, cuando = new Date(copia.mtime).toLocaleString('es-AR', { dateStyle: 'long', timeStyle: 'short' });
    const r = dialog.showMessageBoxSync({ type: 'warning', title: 'Alquileres IPC', message: que,
      detail: `Hay una copia del ${cuando} con ${n} ${n === 1 ? 'inquilino' : 'inquilinos'}. Lo que hayas cargado después de esa fecha puede faltar.${estado === 'danado' ? ' El archivo dañado se conserva aparte.' : ''}`,
      buttons: ['Recuperar esa copia', 'Abrir la carpeta y cerrar la app'], defaultId: 0, cancelId: 1, noLink: true });
    if (r === 0) { apartarDanado(); writeJSONAtomic(FILE(), copia.datos); return true; }
  } else {
    const r = dialog.showMessageBoxSync({ type: 'error', title: 'Alquileres IPC', message: que,
      detail: 'No hay copias automáticas para recuperar en esta computadora. Si tenés una copia de seguridad (por ejemplo, la del mail), elegí empezar sin datos y después restaurala en Ajustes › Datos. El archivo dañado se conserva aparte.',
      buttons: ['Abrir la carpeta y cerrar la app', 'Empezar sin datos'], defaultId: 0, cancelId: 0, noLink: true });
    if (r === 1) { apartarDanado(); return true; }
  }
  shell.openPath(DIR());
  return false;
}

// Parsea el CSV de la API: "indice_tiempo,ipc_nivel_general_nacional\n2016-12-01,100.0\n..."
function parseIpcCsv(text) {
  const rows = String(text).trim().split(/\r?\n/).slice(1)
    .map(l => l.split(','))
    .filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r[0]) && isFinite(parseFloat(r[1])))
    .map(r => [r[0].slice(0, 7), parseFloat(r[1])]);
  return validarSerie(rows);
}

function validarSerie(rows) {
  if (rows.length < 12 || rows[0][0] !== '2016-12' || Math.abs(rows[0][1] - 100) > 0.5) throw new Error('Formato inesperado de la serie');
  const mi = s => (+s.slice(0, 4)) * 12 + (+s.slice(5, 7) - 1);
  for (let i = 1; i < rows.length; i++) if (mi(rows[i][0]) !== mi(rows[i - 1][0]) + 1) throw new Error('Serie con meses faltantes');
  return { start: rows[0][0], v: rows.map(r => r[1]) };
}

// CSV del INDEC: separado por ";", decimales con coma, columnas Codigo;Descripcion;...;Periodo;Indice_IPC;...;Region
function parseIndecCsv(buf) {
  const text = new TextDecoder('latin1').decode(buf);
  const lines = text.split(/\r?\n/).filter(Boolean);
  const head = lines[0].split(';').map(h => h.replace(/"/g, '').trim().toLowerCase());
  const ix = n => head.indexOf(n);
  const iC = ix('codigo'), iR = ix('region'), iP = ix('periodo'), iV = ix('indice_ipc');
  if ([iC, iR, iP, iV].some(i => i < 0)) throw new Error('Columnas inesperadas en el CSV del INDEC');
  const rows = [];
  for (const l of lines.slice(1)) {
    const c = l.split(';').map(x => x.replace(/"/g, '').trim());
    if (c[iC] !== '0' || c[iR].toLowerCase() !== 'nacional') continue;
    const per = c[iP], raw = String(c[iV]), v = parseFloat(raw.includes(',') ? raw.replace(/\./g, '').replace(',', '.') : raw);
    if (/^\d{6}$/.test(per) && isFinite(v)) rows.push([per.slice(0, 4) + '-' + per.slice(4, 6), v]);
  }
  rows.sort((a, b) => a[0] < b[0] ? -1 : 1);
  return validarSerie(rows);
}

// Busca en el listado de informes los PDF "ipc_MM_AA....pdf". El informe publicado en el mes MM trae el IPC del mes anterior.
function parseInformes(html) {
  const out = {};
  const re = /uploads\/informesdeprensa\/(ipc_(\d{2})_(\d{2})[0-9A-Fa-f]*\.pdf)/g;
  let m;
  while ((m = re.exec(html))) {
    const mm = +m[2], yy = 2000 + +m[3];
    if (mm < 1 || mm > 12) continue;
    const dato = yy * 12 + (mm - 1) - 1;
    const key = `${Math.floor(dato / 12)}-${String(dato % 12 + 1).padStart(2, '0')}`;
    if (!out[key]) out[key] = 'https://www.indec.gob.ar/uploads/informesdeprensa/' + m[1];
  }
  return out;
}

// Serie incluida con la app (renderer/ipc-base.js), usada como referencia la primera vez.
function serieIncluida() {
  try { const t = fs.readFileSync(path.join(__dirname, 'renderer', 'ipc-base.js'), 'utf8'); const m = /window\.IPC_BASE=(\{.*?\});/s.exec(t); const j = m && JSON.parse(m[1]); return j && j.start === '2016-12' && Array.isArray(j.v) ? j.v : null; } catch { return null; }
}
async function fetchIpc() {
  const prev = readJSON(IPC_FILE()) || {};
  let serie = null, fuente = '', errores = [];
  // Se consultan las dos fuentes a la vez: la API de datos.gob.ar suele tardar unos días en sumar el mes que
  // el INDEC ya publicó en su propio archivo. Se usa la serie con más meses (a igualdad, la de la API).
  const [api, indec] = await Promise.all([
    (async () => { try { const res = await net.fetch(IPC_URL, { headers: { 'Accept': 'text/csv' } }); if (!res.ok) throw new Error('datos.gob.ar respondió ' + res.status); return parseIpcCsv(await res.text()); } catch (e) { errores.push(String(e.message || e)); return null; } })(),
    (async () => { try { const res = await net.fetch(INDEC_CSV_URL); if (!res.ok) throw new Error('indec.gob.ar respondió ' + res.status); return parseIndecCsv(Buffer.from(await res.arrayBuffer())); } catch (e) { errores.push(String(e.message || e)); return null; } })(),
  ]);
  const largo = x => x && x.start === '2016-12' && Array.isArray(x.v) ? x.v.length : -1;
  if (largo(indec) > largo(api)) { serie = indec; fuente = 'INDEC (serie_ipc_divisiones.csv)'; }
  else if (api) { serie = api; fuente = 'INDEC vía apis.datos.gob.ar'; }
  else if (indec) { serie = indec; fuente = 'INDEC (serie_ipc_divisiones.csv)'; }
  let informes = prev.informes || {};
  try {
    const res = await net.fetch(INFORMES_URL);
    if (res.ok) informes = { ...informes, ...parseInformes(await res.text()) };
  } catch { /* sin listado: se usan los enlaces ya guardados */ }
  if (!serie) {
    if (Object.keys(informes).length) writeJSONAtomic(IPC_FILE(), { ...prev, informes });
    throw new Error(errores.join(' · '));
  }
  if (Array.isArray(prev.v) && serie.v.length < prev.v.length) throw new Error('La serie recibida es más corta que la guardada');
  // Protección del historial: si la fuente cambia meses ya guardados, se conservan los valores anteriores
  // y el cambio queda pendiente hasta que el usuario lo confirme.
  const ref = Array.isArray(prev.v) && prev.start === serie.start ? prev.v : serieIncluida();
  // Desde encDesde, los meses guardados están encadenados a los valores viejos: se compara su variación mensual, no el índice.
  const cambios = [], enc = ref === prev.v && Number.isInteger(prev.encDesde) ? prev.encDesde : Infinity;
  // Cualquier corrección real se avisa. Solo se ignora la diferencia que se explica por redondeo (una fuente con menos
  // decimales que la otra), y en ese caso también se conserva el valor ya guardado.
  const dec = x => Math.min(6, (String(x).split('.')[1] || '').length);
  const tolDe = i => 0.5 * 10 ** -Math.min(dec(ref[i]), dec(serie.v[i])) + 1e-7;
  if (ref) for (let i = 0; i < Math.min(ref.length, serie.v.length); i++) {
    if (i >= enc && Math.abs(ref[i - 1] * serie.v[i] / serie.v[i - 1] - ref[i]) <= 2 * tolDe(i)) continue;
    if (Math.abs(serie.v[i] - ref[i]) > tolDe(i)) { const [y, m] = serie.start.split('-').map(Number), d0 = new Date(y, m - 1 + i, 1); cambios.push([`${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}`, ref[i], serie.v[i]]); }
  }
  let v = serie.v, revPendiente = prev.revPendiente || null, encDesde = null;
  if (cambios.length) {
    // Los meses nuevos se suman con su variación oficial sobre el último valor conservado; pegar el índice nuevo
    // directamente mezclaría las dos series y daría mal el aumento de ese mes.
    const n = Math.min(ref.length, serie.v.length), k = ref[n - 1] / serie.v[n - 1];
    v = [...ref.slice(0, n), ...serie.v.slice(n).map(x => x * k)];
    encDesde = enc !== Infinity ? enc : (serie.v.length > n && k !== 1 ? n : null);
    const nueva = !revPendiente || JSON.stringify(revPendiente.cambios) !== JSON.stringify(cambios);
    revPendiente = { cambios, v: serie.v, fecha: new Date().toISOString() };
    if (nueva && Notification.isSupported()) new Notification({ title: 'La fuente oficial cambió valores del IPC', body: `Cambiaron ${cambios.length} ${cambios.length === 1 ? 'mes ya publicado' : 'meses ya publicados'}. La app sigue usando los valores anteriores hasta que lo revises en la pestaña IPC.`, icon: ICON }).show();
  } else {
    revPendiente = null;
    if (ref) { const n = Math.min(ref.length, serie.v.length, enc); v = [...ref.slice(0, n), ...serie.v.slice(n)]; }
  }
  const d = new Date();
  const out = { start: serie.start, v, informes, revPendiente, encDesde, actualizado: `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`, fuente };
  writeJSONAtomic(IPC_FILE(), out);
  return out;
}

// ---- Facturas: se copian a <carpeta de datos>\facturas\<inquilino>\ ----
const FACT_DIR = () => { const d = path.join(DIR(), 'facturas'); fs.mkdirSync(d, { recursive: true }); return d; };
// Solo documentos: un programa disfrazado de factura ("factura.pdf.exe") no se guarda ni se abre desde la app.
const EXT_OK = ['pdf', 'jpg', 'jpeg', 'jfif', 'png', 'webp', 'heic', 'heif', 'gif', 'bmp', 'tif', 'tiff', 'xml', 'doc', 'docx'];
const extOk = f => EXT_OK.includes(path.extname(String(f)).slice(1).toLowerCase());
const exigirDocumento = f => { if (!extOk(f)) throw new Error('solo se aceptan PDF, imágenes, XML y Word'); };
const MSG_TIPO = 'por seguridad, la app solo abre PDF, imágenes, XML y Word. Podés encontrarlo con "Ver en la carpeta"';
const limpiarNombre = s => String(s).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 100) || 'factura';
function absFactura(rel) {
  const base = FACT_DIR(), abs = path.resolve(base, String(rel || ''));
  if (!abs.startsWith(base + path.sep)) throw new Error('Ruta de factura inválida');
  return abs;
}
// Nombre del archivo: "AAAA-MM - <nombre del inquilino>.ext". Al reemplazar, la anterior pasa a _quitadas.
function guardarFactura(tid, ym, src, etiqueta, reemplaza) {
  if (!/^[\w-]{1,64}$/.test(String(tid)) || !/^(\d{4}-\d{2}|resc)$/.test(String(ym))) throw new Error('Datos inválidos');
  const st = fs.statSync(src);
  if (!st.isFile()) throw new Error('No es un archivo');
  exigirDocumento(src);
  if (st.size > 50 * 1024 * 1024) throw new Error('El archivo supera los 50 MB');
  const dir = path.join(FACT_DIR(), tid); fs.mkdirSync(dir, { recursive: true });
  const nombre = path.basename(src), ext = path.extname(nombre).toLowerCase().slice(0, 10);
  const baseName = ym === 'resc' ? limpiarNombre(etiqueta || 'mes extra rescision') : `${ym} - ${limpiarNombre(etiqueta || path.basename(nombre, path.extname(nombre)))}`;
  // Primero se copia a un temporal; recién si la copia salió bien se aparta la anterior.
  const tmp = path.join(dir, `.subiendo-${Date.now()}${ext}`);
  fs.copyFileSync(src, tmp);
  try { if (reemplaza) apartarFactura(reemplaza); } catch { /* si no se puede apartar, se conserva igual */ }
  let dest = path.join(dir, baseName + ext), n = 2;
  while (fs.existsSync(dest)) dest = path.join(dir, `${baseName} (${n++})${ext}`);
  fs.renameSync(tmp, dest);
  const d = new Date();
  return { archivo: path.relative(FACT_DIR(), dest).split(path.sep).join('/'), nombre, bytes: st.size,
    subido: `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` };
}
// Al quitar o reemplazar una factura, el archivo no se borra: se mueve a facturas\_quitadas.
function apartarFactura(rel) {
  const abs = absFactura(rel);
  if (!fs.existsSync(abs)) return;
  const dir = path.join(FACT_DIR(), '_quitadas'); fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  fs.renameSync(abs, path.join(dir, `${stamp} ${path.basename(abs)}`));
}
const res = fn => { try { return { ok: true, ...fn() }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } };
ipcMain.handle('factura:elegir', async (e, { tid, ym, etiqueta, reemplaza }) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, { title: 'Elegir la factura de ' + ym, properties: ['openFile'],
    filters: [{ name: 'Facturas (PDF, imágenes, XML, Word)', extensions: EXT_OK }] });
  if (r.canceled || !r.filePaths[0]) return { ok: false, cancelado: true };
  return res(() => ({ factura: guardarFactura(tid, ym, r.filePaths[0], etiqueta, reemplaza) }));
});
ipcMain.handle('factura:importar', (_e, { tid, ym, src, etiqueta, reemplaza }) => res(() => ({ factura: guardarFactura(tid, ym, src, etiqueta, reemplaza) })));
ipcMain.handle('factura:abrir', async (_e, rel) => { try { const abs = absFactura(rel); if (!fs.existsSync(abs)) return { ok: false, error: 'No se encuentra el archivo' }; if (!extOk(abs)) return { ok: false, error: MSG_TIPO }; const err = await shell.openPath(abs); return err ? { ok: false, error: err } : { ok: true }; } catch (e) { return { ok: false, error: String(e.message || e) }; } });
ipcMain.handle('factura:mostrar', (_e, rel) => res(() => { shell.showItemInFolder(absFactura(rel)); return {}; }));
ipcMain.handle('factura:quitar', (_e, rel) => res(() => { apartarFactura(rel); return {}; }));
// ---- Documentos del contrato: <carpeta de datos>\contratos\<inquilino>\ ----
const CONT_DIR = () => { const d = path.join(DIR(), 'contratos'); fs.mkdirSync(d, { recursive: true }); return d; };
function absDoc(rel) {
  const base = CONT_DIR(), abs = path.resolve(base, String(rel || ''));
  if (!abs.startsWith(base + path.sep)) throw new Error('Ruta de documento inválida');
  return abs;
}
function guardarDoc(tid, inicio, src, etiqueta) {
  if (!/^[\w-]{1,64}$/.test(String(tid)) || !/^\d{4}-\d{2}$/.test(String(inicio))) throw new Error('Datos inválidos');
  const st = fs.statSync(src);
  if (!st.isFile()) throw new Error('No es un archivo');
  exigirDocumento(src);
  if (st.size > 100 * 1024 * 1024) throw new Error('El archivo supera los 100 MB');
  const dir = path.join(CONT_DIR(), tid); fs.mkdirSync(dir, { recursive: true });
  const nombre = path.basename(src), ext = path.extname(nombre).toLowerCase().slice(0, 10);
  const baseName = `${inicio} - ${limpiarNombre(etiqueta || 'Contrato')} - ${limpiarNombre(path.basename(nombre, path.extname(nombre)))}`.slice(0, 150);
  let dest = path.join(dir, baseName + ext), n = 2;
  while (fs.existsSync(dest)) dest = path.join(dir, `${baseName} (${n++})${ext}`);
  fs.copyFileSync(src, dest);
  const d = new Date();
  return { archivo: path.relative(CONT_DIR(), dest).split(path.sep).join('/'), nombre, bytes: st.size,
    subido: `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}` };
}
ipcMain.handle('doc:elegir', async (e, { tid, inicio, etiqueta }) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, { title: 'Adjuntar documentos del contrato', properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Documentos (PDF, imágenes, XML, Word)', extensions: EXT_OK }] });
  if (r.canceled || !r.filePaths.length) return { ok: false, cancelado: true };
  return res(() => ({ docs: r.filePaths.slice(0, 20).map(f => guardarDoc(tid, inicio, f, etiqueta)) }));
});
ipcMain.handle('doc:importar', (_e, { tid, inicio, src, etiqueta }) => res(() => ({ docs: [guardarDoc(tid, inicio, src, etiqueta)] })));
ipcMain.handle('doc:abrir', async (_e, rel) => { try { const abs = absDoc(rel); if (!fs.existsSync(abs)) return { ok: false, error: 'No se encuentra el archivo' }; if (!extOk(abs)) return { ok: false, error: MSG_TIPO }; const err = await shell.openPath(abs); return err ? { ok: false, error: err } : { ok: true }; } catch (e) { return { ok: false, error: String(e.message || e) }; } });
ipcMain.handle('doc:mostrar', (_e, rel) => res(() => { shell.showItemInFolder(absDoc(rel)); return {}; }));
ipcMain.handle('doc:quitar', (_e, rel) => res(() => {
  const abs = absDoc(rel); if (!fs.existsSync(abs)) return {};
  const dir = path.join(CONT_DIR(), '_quitados'); fs.mkdirSync(dir, { recursive: true });
  fs.renameSync(abs, path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)} ${path.basename(abs)}`)); return {};
}));
ipcMain.handle('factura:existe', (_e, rels) => { const out = {}; for (const r of Array.isArray(rels) ? rels : []) { try { out[r] = fs.existsSync(absFactura(r)); } catch { out[r] = false; } } return out; });

let lecturaFallida = false;
ipcMain.handle('datos:leer', () => { const r = leerDatosSeguro(); lecturaFallida = r.estado === 'danado'; return r.datos; });
// ---- Copias diarias: <carpeta de datos>\copias\datos-AAAA-MM-DD.json, se conservan las últimas 30 ----
const COPIAS_DIR = () => { const d = path.join(DIR(), 'copias'); fs.mkdirSync(d, { recursive: true }); return d; };
const RE_COPIA = /^datos-\d{4}-\d{2}-\d{2}\.json$/;
function copiaDiaria() {
  try {
    if (!datosValidos(readJSON(FILE()))) return; // no copiar un archivo dañado
    const d = new Date(), n = `datos-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
    const dest = path.join(COPIAS_DIR(), n);
    if (!fs.existsSync(dest)) fs.copyFileSync(FILE(), dest);
    const l = fs.readdirSync(COPIAS_DIR()).filter(f => RE_COPIA.test(f)).sort();
    for (const f of l.slice(0, -30)) fs.unlinkSync(path.join(COPIAS_DIR(), f));
  } catch { /* una copia fallida no debe impedir guardar */ }
}
ipcMain.handle('copias:listar', () => {
  try { return fs.readdirSync(COPIAS_DIR()).filter(f => RE_COPIA.test(f)).sort().reverse().map(f => { const j = readJSON(path.join(COPIAS_DIR(), f)) || {}; return { nombre: f, fecha: f.slice(6, 16), inquilinos: Array.isArray(j.inquilinos) ? j.inquilinos.length : 0 }; }); } catch { return []; }
});
ipcMain.handle('copias:leer', (_e, nombre) => RE_COPIA.test(String(nombre)) ? readJSON(path.join(COPIAS_DIR(), String(nombre))) : null);
ipcMain.handle('copias:abrir', () => shell.openPath(COPIAS_DIR()));
ipcMain.handle('datos:guardar', (_e, obj) => {
  if (lecturaFallida) throw new Error('el archivo de datos no se pudo leer. Cerrá la app (clic derecho en el ícono junto al reloj › Salir) y volvé a abrirla para recuperarlo.');
  copiaDiaria(); writeJSONAtomic(FILE(), obj); return true; });
ipcMain.handle('ipc:leer', () => readJSON(IPC_FILE()));
ipcMain.handle('ipc:aceptarRevision', () => {
  const p = readJSON(IPC_FILE()); if (!p || !p.revPendiente) return { ok: false };
  const out = { ...p, v: p.revPendiente.v, revPendiente: null, encDesde: null, revAceptada: { fecha: new Date().toISOString(), cambios: p.revPendiente.cambios } };
  writeJSONAtomic(IPC_FILE(), out); return { ok: true, serie: out };
});
ipcMain.handle('ipc:actualizar', async () => {
  try { return { ok: true, serie: await fetchIpc() }; }
  catch (e) { return { ok: false, error: String(e && e.message || e) }; }
});
ipcMain.handle('archivo:exportar', async (e, { nombre, contenido, filtro }) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), nombre), filters: [filtro] });
  if (r.canceled || !r.filePath) return null;
  fs.writeFileSync(r.filePath, contenido, 'utf8');
  return r.filePath;
});
ipcMain.handle('archivo:importar', async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'Copia de seguridad', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  return readJSON(r.filePaths[0]);
});
ipcMain.handle('tema:set', (_e, t) => { nativeTheme.themeSource = t === 'claro' ? 'light' : t === 'sistema' ? 'system' : 'dark'; });
ipcMain.handle('carpeta:abrir', () => shell.openPath(DIR()));
ipcMain.handle('link:abrir', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });

// ---- Ventana, segundo plano, avisos ----
const APP_ID = 'ar.alquileres.ipc';
const ICON = path.join(__dirname, 'assets', 'icono-256.png');
const CONFIG = () => path.join(DIR(), 'config.json');
let config = { segundoPlano: true, inicioWindows: true, iniciarMinimizada: true, ...(readJSON(CONFIG()) || {}) };
let win = null, tray = null, saliendo = false, avisoSegundoPlano = false;
const ocultaAlIniciar = process.argv.includes('--oculta');

function aplicarInicioWindows() {
  if (process.platform !== 'win32') return;
  try { app.setLoginItemSettings({ openAtLogin: !!config.inicioWindows, path: process.execPath, args: ['--oculta'] }); } catch { /* sin permisos: se ignora */ }
}
function mostrar() {
  if (!win) return createWindow('normal');
  if (win.isMinimized()) win.restore();
  // Si arrancó oculta, recién ahora se aplica el maximizado guardado (maximizar antes la hacía aparecer).
  if (!win.isVisible() && config.ventana && config.ventana.maximizada) win.maximize();
  win.show(); win.focus();
}
function crearTray() {
  if (tray || !config.segundoPlano) return;
  tray = new Tray(nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 }));
  tray.setToolTip('Alquileres IPC');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir Alquileres IPC', click: mostrar },
    { label: 'Buscar IPC nuevo', click: () => { if (win) win.webContents.send('buscar-ipc'); } },
    { type: 'separator' },
    { label: 'Salir', click: () => { saliendo = true; app.quit(); } },
  ]));
  tray.on('click', mostrar);
}
function quitarTray() { if (tray) { tray.destroy(); tray = null; } }
// En Windows, las notificaciones necesitan un acceso directo en el menú Inicio con el mismo AppUserModelId.
function accesoMenuInicio() {
  if (process.platform !== 'win32') return;
  try {
    const lnk = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Alquileres IPC.lnk');
    shell.writeShortcutLink(lnk, fs.existsSync(lnk) ? 'update' : 'create', { target: process.execPath, appUserModelId: APP_ID, icon: process.execPath, iconIndex: 0, description: 'Alquileres e IPC' });
  } catch { /* si no se puede, las notificaciones pueden no mostrarse */ }
}
ipcMain.handle('config:get', () => config);
ipcMain.handle('config:set', (_e, c) => {
  config = { ...config, segundoPlano: !!(c && c.segundoPlano), inicioWindows: !!(c && c.inicioWindows), iniciarMinimizada: !!(c && c.iniciarMinimizada) };
  writeJSONAtomic(CONFIG(), config);
  aplicarInicioWindows();
  if (config.segundoPlano) crearTray(); else quitarTray();
  return config;
});
ipcMain.handle('aviso:mostrar', (_e, { titulo, cuerpo, tid }) => {
  if (!Notification.isSupported()) return false;
  const n = new Notification({ title: String(titulo || 'Alquileres IPC').slice(0, 120), body: String(cuerpo || '').slice(0, 400), icon: ICON });
  n.on('click', () => { mostrar(); if (tid && win) win.webContents.send('abrir-inquilino', String(tid)); });
  n.show();
  return true;
});
ipcMain.handle('acceso:escritorio', () => {
  if (process.platform !== 'win32') return { ok: false, error: 'Solo en Windows' };
  try {
    const lnk = path.join(app.getPath('desktop'), 'Alquileres IPC.lnk');
    const ok = shell.writeShortcutLink(lnk, fs.existsSync(lnk) ? 'replace' : 'create', { target: process.execPath, appUserModelId: APP_ID, icon: process.execPath, iconIndex: 0, description: 'Alquileres e IPC' });
    return { ok };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
});

// ---- Copia mensual por mail (Gmail) ----
// La contraseña de aplicación se guarda cifrada con Windows (safeStorage) y nunca vuelve a la interfaz.
const MESES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const ymDe = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const nombreMes = ym => `${MESES[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;
const mailCfg = () => ({ habilitado: false, usuario: '', para: '', clave: '', ultimoEnviado: '', ultimoResultado: '', ...(config.mail || {}) });
function guardarMail(m) { config = { ...config, mail: m }; writeJSONAtomic(CONFIG(), config); }
function estadoMail() { const m = mailCfg(); return { habilitado: !!m.habilitado, usuario: m.usuario, para: m.para, tieneClave: !!m.clave, ultimoEnviado: m.ultimoEnviado, ultimoResultado: m.ultimoResultado, cifrado: safeStorage.isEncryptionAvailable() }; }
function claveMail() { const m = mailCfg(); if (!m.clave) return ''; try { return safeStorage.decryptString(Buffer.from(m.clave, 'base64')); } catch { return ''; } }

// Arma la copia: datos.json + ipc.json + facturas y documentos de contratos que todavía no se enviaron
// (se anota lo enviado, así una factura vieja cargada tarde también sale). La prueba lleva solo las facturas del mes. Las carpetas del .zip son iguales a las de la carpeta de datos
// (facturas\<código>\ y contratos\<código>\), así restaurar es copiarlas encima; LEEME.txt dice de quién es cada código.
// Si no entra en un mail (Gmail admite 25 MB), se reparte en varias partes de hasta ~20 MB cada una.
const LIMITE_PARTE = 20 * 1024 * 1024;
function armarZips(meses, esPrueba) {
  const { fflate } = require('./vendor/mail.js');
  const datos = readJSON(FILE()) || {};
  const nombres = Object.fromEntries((datos.inquilinos || []).map(t => [t.id, limpiarNombre(t.nombre || t.id)]));
  const base0 = { 'datos.json': new Uint8Array(fs.readFileSync(FILE())) };
  if (fs.existsSync(IPC_FILE())) base0['ipc.json'] = new Uint8Array(fs.readFileSync(IPC_FILE()));
  const facturas = [], docs = [], omitidas = [], yaEnviados = new Set(mailCfg().docsEnviados || []);
  const base = FACT_DIR();
  for (const tid of fs.readdirSync(base)) {
    const dir = path.join(base, tid);
    if (tid.startsWith('_') || !fs.statSync(dir).isDirectory()) continue;
    for (const f of fs.readdirSync(dir)) {
      const abs = path.join(dir, f), st = fs.statSync(abs);
      if (!st.isFile() || f.startsWith('.')) continue;
      const clave = `f:${tid}/${f}|${st.size}|${Math.round(st.mtimeMs / 1000)}`;
      if (esPrueba ? !meses.some(ym => f.startsWith(ym)) && !meses.includes(ymDe(st.mtime)) : yaEnviados.has(clave)) continue;
      const nombre = `facturas/${tid}/${f}`;
      if (st.size > LIMITE_PARTE) { omitidas.push(`${nombres[tid] || tid}/${f}`); continue; }
      facturas.push({ nombre, abs, size: st.size, clave });
    }
  }
  for (const tid of fs.readdirSync(CONT_DIR())) {
    const dir = path.join(CONT_DIR(), tid);
    if (tid.startsWith('_') || !fs.statSync(dir).isDirectory()) continue;
    for (const f of fs.readdirSync(dir)) {
      const abs = path.join(dir, f), st = fs.statSync(abs), clave = `${tid}/${f}|${st.size}`;
      if (!st.isFile() || f.startsWith('.') || yaEnviados.has(clave)) continue;
      if (st.size > LIMITE_PARTE) { omitidas.push(`${nombres[tid] || tid}/${f}`); continue; }
      docs.push({ nombre: `contratos/${tid}/${f}`, abs, size: st.size, clave, doc: true });
    }
  }
  base0['LEEME.txt'] = new Uint8Array(Buffer.from('\ufeff' + ['Copia de Alquileres IPC', '',
    'Para restaurar:', '1. En la app: Ajustes > Datos > Restaurar copia, y elegí datos.json.',
    '2. En la app: Ajustes > Datos > Abrir carpeta de datos, y copiá ahí las carpetas "facturas" y "contratos" de cada .zip que hayas recibido.', '',
    'De quién es cada carpeta:', ...Object.entries(nombres).map(([k, n]) => `${k} = ${n}`)].join('\r\n'), 'utf8'));
  // Reparto: la primera parte lleva los datos; los archivos se agregan en orden hasta llenar cada parte.
  const archivos = [...facturas, ...docs].sort((a, b) => a.nombre.localeCompare(b.nombre));
  const grupos = [[]]; let usado = base0['datos.json'].length + (base0['ipc.json'] ? base0['ipc.json'].length : 0);
  for (const fct of archivos) {
    if (usado + fct.size > LIMITE_PARTE && grupos[grupos.length - 1].length) { grupos.push([]); usado = 0; }
    grupos[grupos.length - 1].push(fct); usado += fct.size;
  }
  const partes = grupos.map((g, i) => {
    const files = i === 0 ? { ...base0 } : {};
    for (const fct of g) files[fct.nombre] = new Uint8Array(fs.readFileSync(fct.abs));
    return { zip: Buffer.from(fflate.zipSync(files, { level: 6 })), nFact: g.filter(x => !x.doc).length, nDocs: g.filter(x => x.doc).length };
  });
  return { partes, nFact: facturas.length, nDocs: docs.length, claves: archivos.map(x => x.clave), omitidas };
}
async function enviarCopia(meses, esPrueba) {
  const m = mailCfg(), clave = claveMail();
  if (!m.usuario || !clave) throw new Error('Falta configurar la cuenta de Gmail y la contraseña de aplicación');
  const { nodemailer } = require('./vendor/mail.js');
  const { partes, nFact, nDocs, claves, omitidas } = armarZips(meses, esPrueba);
  const cuenta = p => [p.nFact ? `${p.nFact} ${p.nFact === 1 ? 'factura' : 'facturas'}` : '', p.nDocs ? `${p.nDocs} ${p.nDocs === 1 ? 'documento de contrato' : 'documentos de contratos'}` : ''].filter(Boolean).join(' y ');
  const etiqueta = meses.map(nombreMes).join(', '), n = partes.length;
  const tr = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user: m.usuario, pass: clave } });
  for (let i = 0; i < n; i++) {
    const p = partes[i], sufijo = n > 1 ? ` (parte ${i + 1} de ${n})` : '';
    const texto = (i === 0
      ? `Copia de seguridad de Alquileres IPC (${etiqueta})${sufijo}.\n\nAdjunto: los datos de la app (inquilinos, cobros, condiciones de los contratos e IPC)${cuenta(p) ? `, más ${cuenta(p)}` : ''}. ${esPrueba ? 'Es una prueba: lleva solo las facturas de este mes. La copia mensual incluye todas las que todavía no se hayan enviado.' : 'Las facturas y los documentos de contratos se mandan una sola vez: guardá todos estos mails, porque lo que ya salió no se repite.'}${n > 1 ? `\nEl resto de los archivos llega en ${n - 1 === 1 ? 'otro mail' : `otros ${n - 1} mails`} con el mismo asunto.` : ''}\n\nPara restaurar: en la app, Ajustes › Datos › Restaurar copia, y elegí el archivo datos.json que está dentro del .zip. Después, en Ajustes › Datos › Abrir carpeta de datos, copiá las carpetas "facturas" y "contratos" de cada .zip. El archivo LEEME.txt dice de qué inquilino es cada carpeta.\n`
      : `Copia de seguridad de Alquileres IPC (${etiqueta})${sufijo}.\n\nAdjunto: ${cuenta(p)}. Los datos de la app van en la parte 1.\n`)
      + (i === n - 1 && omitidas.length ? `\nNo se adjuntaron por superar los 20 MB (están en la carpeta de datos de la app): ${omitidas.join(', ')}.\n` : '');
    await tr.sendMail({
      from: `Alquileres IPC <${m.usuario}>`, to: m.para || m.usuario,
      subject: `${esPrueba ? '[Prueba] ' : ''}Alquileres IPC: copia de ${etiqueta}${sufijo}`,
      text: texto,
      attachments: [{ filename: `alquileres-copia-${meses[meses.length - 1]}${n > 1 ? `-parte${i + 1}` : ''}.zip`, content: p.zip }],
    });
  }
  return { nFact, nDocs, claves, partes: n, mb: partes.reduce((t, p) => t + p.zip.length, 0) / 1048576, omitidas: omitidas.length };
}
// Meses pendientes: el actual si hoy es el último día del mes, y los anteriores que no se enviaron.
function mesesPendientes(hoy = new Date()) {
  const m = mailCfg(); if (!m.habilitado) return [];
  const ultimoDia = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0).getDate() === hoy.getDate();
  const fin = ultimoDia ? ymDe(hoy) : ymDe(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1));
  const desde = m.ultimoEnviado || ymDe(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1));
  const out = []; let [y, mm] = desde.split('-').map(Number);
  for (let i = 0; i < 24; i++) { const d = new Date(y, mm, 1); const k = ymDe(d); if (k > fin) break; out.push(k); y = d.getFullYear(); mm = d.getMonth() + 1; }
  return out.slice(-3);
}
let enviando = false;
async function revisarCopiaMensual() {
  if (enviando) return; const meses = mesesPendientes(); if (!meses.length) return;
  enviando = true;
  try {
    const r = await enviarCopia(meses, false);
    guardarMail({ ...mailCfg(), docsEnviados: [...new Set([...(mailCfg().docsEnviados || []), ...r.claves])], ultimoEnviado: meses[meses.length - 1], ultimoResultado: `ok|${new Date().toISOString()}|${r.nFact}` });
    if (Notification.isSupported()) new Notification({ title: 'Copia mensual enviada', body: `Se envió la copia de ${meses.map(nombreMes).join(', ')} a ${mailCfg().para || mailCfg().usuario} (${r.nFact} facturas${r.nDocs ? ` y ${r.nDocs} ${r.nDocs === 1 ? 'documento' : 'documentos'} de contratos` : ''}${r.partes > 1 ? `, en ${r.partes} mails` : ''})${r.omitidas ? `. ${r.omitidas} archivo(s) superaban los 20 MB y quedaron solo en la computadora` : ''}.`, icon: ICON }).show();
  } catch (e) {
    const msg = String(e && e.message || e);
    guardarMail({ ...mailCfg(), ultimoResultado: `error|${new Date().toISOString()}|${msg}` });
    if (Notification.isSupported()) new Notification({ title: 'No se pudo enviar la copia mensual', body: msg.slice(0, 200) + ' Se vuelve a intentar en una hora.', icon: ICON }).show();
  } finally { enviando = false; if (win) win.webContents.send('mail-estado'); }
}
ipcMain.handle('mail:estado', () => estadoMail());
ipcMain.handle('mail:guardar', (_e, d) => {
  const m = mailCfg(), usuario = String(d && d.usuario || '').trim(), para = String(d && d.para || '').trim();
  const okMail = x => !x || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x);
  if (!okMail(usuario) || !okMail(para)) return { ok: false, error: 'Revisá las direcciones de correo' };
  let clave = m.clave;
  if (d && typeof d.clave === 'string' && d.clave.trim()) {
    if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: 'Windows no permite cifrar la contraseña en esta computadora' };
    clave = safeStorage.encryptString(d.clave.replace(/\s+/g, '')).toString('base64');
  }
  if (d && d.borrarClave) clave = '';
  // Al activar por primera vez, se toma como enviado el mes anterior: la primera copia sale el último día de este mes.
  const ultimoEnviado = m.ultimoEnviado || ymDe(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1));
  // Si cambia el destino, las facturas y los documentos se vuelven a mandar completos.
  const docsEnviados = (para || usuario) === (m.para || m.usuario) ? m.docsEnviados || [] : [];
  guardarMail({ ...m, usuario, para, clave, docsEnviados, habilitado: !!(d && d.habilitado), ultimoEnviado });
  return { ok: true, estado: estadoMail() };
});
ipcMain.handle('mail:probar', async () => {
  try { const r = await enviarCopia([ymDe(new Date())], true); return { ok: true, ...r }; }
  catch (e) { return { ok: false, error: String(e && e.message || e) }; }
});

// Tamaño y posición de la ventana: se recuerdan entre sesiones (solo si siguen dentro de una pantalla conectada).
function ventanaGuardada() {
  const v = config.ventana; if (!v || !(v.width > 400 && v.height > 300)) return {};
  try { const a = screen.getDisplayMatching(v).workArea; if (v.x + 80 > a.x + a.width || v.y + 40 > a.y + a.height || v.x + v.width < a.x + 80 || v.y < a.y - 20) return { width: v.width, height: v.height }; } catch { return {}; }
  return { x: v.x, y: v.y, width: v.width, height: v.height };
}
let tGuardarVentana = 0;
function guardarVentana() {
  clearTimeout(tGuardarVentana);
  tGuardarVentana = setTimeout(() => { if (!win || win.isDestroyed() || win.isMinimized()) return; config = { ...config, ventana: { ...win.getNormalBounds(), maximizada: win.isMaximized() } }; writeJSONAtomic(CONFIG(), config); }, 600);
}
// Menú del clic derecho: la interfaz manda las opciones y recibe la elegida.
ipcMain.handle('menu:contextual', (e, items) => new Promise((resolve) => {
  let listo = false; const fin = (v) => { if (!listo) { listo = true; resolve(v); } };
  const tpl = (Array.isArray(items) ? items : []).slice(0, 20).map(it => it && it.sep ? { type: 'separator' } : { label: String(it.label || '').slice(0, 80), enabled: it.enabled !== false, click: () => fin(String(it.id)) });
  Menu.buildFromTemplate(tpl).popup({ window: BrowserWindow.fromWebContents(e.sender), callback: () => setTimeout(() => fin(null), 100) });
}));

// modo: 'normal' (se ve), 'bandeja' (oculta junto al reloj) o 'minimizada' (en la barra de tareas).
function createWindow(modo) {
  win = new BrowserWindow({
    width: 1200, height: 860, minWidth: 720, minHeight: 500, ...ventanaGuardada(),
    title: 'Alquileres IPC', icon: ICON, show: false,
    backgroundColor: '#16191e',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  const max = !!(config.ventana && config.ventana.maximizada);
  if (modo === 'minimizada') { win.once('ready-to-show', () => win.minimize()); if (max) win.once('restore', () => win.maximize()); }
  else if (modo !== 'bandeja') { if (max) win.maximize(); win.once('ready-to-show', () => win.show()); }
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize']) win.on(ev, guardarVentana);
  // Al cerrar, si está activado el segundo plano, se oculta en vez de salir (los avisos siguen funcionando).
  win.on('close', (ev) => {
    if (saliendo || !config.segundoPlano) return;
    ev.preventDefault(); win.hide();
    if (!avisoSegundoPlano && Notification.isSupported()) {
      avisoSegundoPlano = true;
      new Notification({ title: 'Alquileres IPC sigue abierta', body: 'Queda junto al reloj para avisarte de aumentos y cobros. Para cerrarla del todo: clic derecho en el ícono > Salir.', icon: ICON }).show();
    }
  });
  win.on('closed', () => { win = null; });
  // Los enlaces externos se abren en el navegador, nunca dentro de la app.
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (ev, url) => { if (!url.startsWith('file://')) { ev.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); } });
}

// ---- Actualizaciones automáticas (desde las versiones publicadas en GitHub) ----
// Revisa al iniciar y cada 6 horas; si hay una versión nueva la baja en segundo plano y avisa.
// Se instala solo cuando el usuario toca "Actualizar ahora". Los datos no se tocan (están en otra carpeta).
const REPO = { owner: 'MauroRobFuentes', repo: 'Alquileres-IPC' };
const PAGINA_VERSIONES = `https://github.com/${REPO.owner}/${REPO.repo}/releases/latest`;
let upd = { estado: 'nada', version: null, notas: '', progreso: 0, error: '', auto: false, ultima: null };
let updater = null;
// Solo la versión instalada con el instalador se puede actualizar sola; la portable (.zip) solo avisa.
function instalada() {
  if (!app.isPackaged || process.platform !== 'win32') return false;
  try { return fs.readdirSync(path.dirname(process.execPath)).some(f => /^Uninstall .*\.exe$/i.test(f)); } catch { return false; }
}
function textoNotas(n) {
  const t = Array.isArray(n) ? n.map(x => x && x.note || '').join('\n') : String(n || '');
  return t.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\n{3,}/g, '\n\n').trim().slice(0, 1500);
}
function enviarUpd(cambios) {
  upd = { ...upd, ...cambios };
  if (win && !win.isDestroyed()) win.webContents.send('upd-estado', upd);
}
function avisarVersion(v, cuerpo) {
  if (config.updAvisada === v || !Notification.isSupported()) return;
  config.updAvisada = v; writeJSONAtomic(CONFIG(), config);
  const n = new Notification({ title: `Nueva versión ${v} de Alquileres IPC`, body: cuerpo, icon: ICON });
  n.on('click', () => { mostrar(); if (win) win.webContents.send('upd-mostrar'); });
  n.show();
}
function iniciarActualizador() {
  if (updater || !app.isPackaged) return;
  try { updater = require('./vendor/updater.js').autoUpdater; } catch { return; }
  upd.auto = instalada();
  updater.logger = null;
  updater.autoDownload = upd.auto;
  updater.autoInstallOnAppQuit = false;
  updater.allowPrerelease = false;
  updater.setFeedURL({ provider: 'github', owner: REPO.owner, repo: REPO.repo });
  updater.on('checking-for-update', () => enviarUpd({ estado: 'buscando', error: '' }));
  updater.on('update-not-available', () => enviarUpd({ estado: 'aldia', ultima: Date.now() }));
  updater.on('update-available', (i) => {
    enviarUpd({ estado: upd.auto ? 'descargando' : 'disponible', version: i.version, notas: textoNotas(i.releaseNotes), progreso: 0, ultima: Date.now() });
    if (!upd.auto) avisarVersion(i.version, 'Tocá para ver cómo descargarla.');
  });
  updater.on('download-progress', (p) => enviarUpd({ estado: 'descargando', progreso: Math.round(p.percent || 0) }));
  updater.on('update-downloaded', (i) => {
    enviarUpd({ estado: 'lista', version: i.version, progreso: 100 });
    avisarVersion(i.version, 'Ya está descargada. Tocá para abrir la app y actualizar con un clic.');
  });
  updater.on('error', (e) => enviarUpd({ estado: upd.estado === 'lista' ? 'lista' : 'error', error: String(e && e.message || e).split('\n')[0].slice(0, 200), ultima: Date.now() }));
  const revisar = () => { if (upd.estado !== 'descargando' && upd.estado !== 'lista') updater.checkForUpdates().catch(() => {}); };
  setTimeout(revisar, 30 * 1000);
  setInterval(revisar, 6 * 60 * 60 * 1000);
}
const VERSION = (() => { try { return require(path.join(__dirname, 'package.json')).version; } catch { return app.getVersion(); } })();
ipcMain.handle('upd:estado', () => ({ ...upd, actual: VERSION, pagina: PAGINA_VERSIONES, disponibleSistema: !!updater }));
ipcMain.handle('upd:buscar', async () => {
  if (!updater) return { ok: false, error: app.isPackaged ? 'El actualizador no está disponible.' : 'Las actualizaciones solo funcionan en la versión instalada.' };
  if (upd.estado === 'descargando' || upd.estado === 'lista') return { ok: true };
  try { await updater.checkForUpdates(); return { ok: true }; } catch (e) { return { ok: false, error: String(e && e.message || e).split('\n')[0] }; }
});
ipcMain.handle('upd:instalar', () => {
  if (!updater || upd.estado !== 'lista') return false;
  saliendo = true;
  // Instalación silenciosa y vuelve a abrir la app al terminar.
  setImmediate(() => updater.quitAndInstall(true, true));
  return true;
});

Menu.setApplicationMenu(Menu.buildFromTemplate([
  { label: 'Archivo', submenu: [{ role: 'reload', label: 'Recargar' }, { type: 'separator' }, { label: 'Salir', accelerator: 'CmdOrCtrl+Q', click: () => { saliendo = true; app.quit(); } }] },
  { label: 'Ver', submenu: [{ role: 'zoomIn', label: 'Agrandar' }, { role: 'zoomOut', label: 'Achicar' }, { role: 'resetZoom', label: 'Tamaño normal' }, { type: 'separator' }, { role: 'togglefullscreen', label: 'Pantalla completa' }] },
]));

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.setAppUserModelId(APP_ID);
  app.on('second-instance', mostrar);
  app.on('before-quit', () => { saliendo = true; });
  app.whenReady().then(() => {
    nativeTheme.themeSource = 'dark';
    if (!verificarDatos()) { saliendo = true; app.quit(); return; }
    if (!fs.existsSync(CONFIG())) writeJSONAtomic(CONFIG(), config);
    aplicarInicioWindows(); accesoMenuInicio(); crearTray(); copiaDiaria();
    createWindow(ocultaAlIniciar && config.iniciarMinimizada ? (config.segundoPlano ? 'bandeja' : 'minimizada') : 'normal');
    setTimeout(revisarCopiaMensual, 60 * 1000); setInterval(revisarCopiaMensual, 60 * 60 * 1000);
    iniciarActualizador();
  });
  app.on('window-all-closed', () => { if (!config.segundoPlano || saliendo) app.quit(); });
}

module.exports = { parseIpcCsv, parseIndecCsv, parseInformes, verificarDatos };
