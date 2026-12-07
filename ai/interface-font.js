const interfaceFontRoot = document.documentElement;
const importedInterfaceFamily = 'Imported Interface Font';
const importedMonoFamily = 'Imported Interface Mono';
let interfaceFontProject, interfaceFontRecord, interfaceFontFaces = [];

function interfaceFontFamily(original) {
  return interfaceFontRoot.hasAttribute('data-interface-font') ? '"' + importedInterfaceFamily + '",' + original : original;
}

const fmtInterfaceFontError = error => error?.message || String(error);

function defaultInterfaceFontMode() {
  return document.querySelector('meta[name="interface-font-original"]') ? 'original' : 'system';
}

function interfaceFontDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('interface-fonts', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('projects');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('无法打开字体存储'));
  });
}

async function interfaceFontPreference(record) {
  const db = await interfaceFontDatabase();
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      try { db.close(); } catch {}
      fn(value);
    };
    const transaction = db.transaction('projects', record ? 'readwrite' : 'readonly');
    const store = transaction.objectStore('projects');
    const request = record ? store.put(record, interfaceFontProject) : store.get(interfaceFontProject);
    request.onerror = () => finish(reject, request.error || new Error('字体设置读取失败'));
    transaction.oncomplete = () => finish(resolve, request.result);
    transaction.onabort = () => finish(reject, transaction.error || new Error('字体设置操作已中止'));
    transaction.onerror = () => finish(reject, transaction.error || new Error('字体设置保存失败'));
  });
}

function interfaceFontImport(files) {
  const weights = { ExtraBold: '800', Bold: '700', SemiBold: '600', Medium: '500' };
  const names = files.map(file => file.name.replace(/\.\w+$/, ''));
  const vellum = names.every(name => /^VellumSerif(Mono)?(?:-(?:Regular|Medium|SemiBold|Bold|ExtraBold|Italic|BoldItalic))?$/.test(name));
  if (!vellum && files.length !== 1) throw new Error('自定义字体一次请选择一个字体文件。');

  const faces = new Map();
  files.forEach((file, index) => {
    const [, mono, suffix = 'Regular'] = vellum ? names[index].match(/^VellumSerif(Mono)?(?:-(\w+))?$/) : [];
    const family = mono ? importedMonoFamily : importedInterfaceFamily;
    const weight = weights[suffix.replace('Italic', '')] || '400';
    const style = suffix.includes('Italic') ? 'italic' : 'normal';
    faces.set([family, weight, style].join(' '), { file, family, weight, style });
  });
  if (vellum) {
    const required = ['400 normal', '500 normal', '600 normal', '700 normal', '800 normal', '400 italic', '700 italic'];
    if (required.some(style => !faces.has(importedInterfaceFamily + ' ' + style))) {
      throw new Error('请选择 Vellum Serif 主版的全部七个样式文件。');
    }
    const mono = ['400', '600', '700'].filter(weight => faces.has(importedMonoFamily + ' ' + weight + ' normal'));
    if (mono.length === 1 || mono.length === 2) throw new Error('使用 Mono 时，请同时选中三档字重。');
  }
  return { name: vellum ? 'Vellum Serif' : names[0], vellum, mode: 'custom', faces: [...faces.values()] };
}

async function loadInterfaceFont(record) {
  return Promise.all(record.faces.map(async ({ file, family, weight, style }) => {
    const face = new FontFace(family, await file.arrayBuffer(), { weight, style });
    return face.load();
  }));
}

function applyInterfaceFont(record, faces) {
  interfaceFontFaces.forEach(face => document.fonts.delete(face));
  interfaceFontFaces = faces;
  faces.forEach(face => document.fonts.add(face));
  const mode = record?.mode || defaultInterfaceFontMode();
  const active = mode === 'custom';
  interfaceFontRoot.toggleAttribute('data-interface-font', active);
  interfaceFontRoot.toggleAttribute('data-system-interface-font', mode === 'system');
  interfaceFontRoot.toggleAttribute('data-original-interface-font', mode === 'original');
  interfaceFontRoot.toggleAttribute('data-interface-vellum', active && !!record?.vellum);
  interfaceFontRoot.toggleAttribute('data-interface-mono', faces.some(face => face.family === importedMonoFamily));
  document.dispatchEvent(new Event('interface-font-change'));
}

let initializeInterfaceFont;
const interfaceFontReady = new Promise(resolve => { initializeInterfaceFont = resolve; });
interfaceFontReady.catch(() => {});

async function restoreInterfaceFont() {
  interfaceFontProject = document.querySelector('meta[name="interface-font-project"]')?.content || 'default';
  const record = await interfaceFontPreference();
  interfaceFontRecord = record;
  if (record) applyInterfaceFont(record, record.mode === 'custom' ? await loadInterfaceFont(record) : []);
  else applyInterfaceFont({ mode: defaultInterfaceFontMode() }, []);
}

document.addEventListener('DOMContentLoaded', () => {
  const restored = restoreInterfaceFont();
  restored.catch(() => {});
  initializeInterfaceFont(restored);
  document.querySelectorAll('[data-interface-font-settings]').forEach(mountInterfaceFontSettings);
}, { once: true });

function mountInterfaceFontSettings(host) {
  if (!host) return;
  if (typeof host._interfaceFontCleanup === 'function') host._interfaceFontCleanup();
  const select = document.createElement('select');
  const label = document.createElement('label');
  label.append('界面字体 ', select);
  const upload = document.createElement('button');
  upload.type = 'button';
  upload.textContent = '导入字体';
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.ttf,.otf,.woff,.woff2';
  input.multiple = true;
  input.hidden = true;
  const status = document.createElement('output');
  status.setAttribute('role', 'status');
  host.replaceChildren(label, upload, input, status);
  host.classList.add('interface-font-settings');

  const sync = () => {
    select.replaceChildren(new Option('系统字体', 'system'));
    const original = document.querySelector('meta[name="interface-font-original"]');
    if (original) select.add(new Option(original.content, 'original'));
    if (interfaceFontRecord?.name) select.add(new Option(interfaceFontRecord.name, 'custom'));
    select.value = interfaceFontRecord?.mode || defaultInterfaceFontMode();
  };
  async function choose(record) {
    const faces = record.mode === 'custom' ? await loadInterfaceFont(record) : [];
    await interfaceFontPreference(record);
    interfaceFontRecord = record;
    applyInterfaceFont(record, faces);
  }
  function run(action) {
    select.disabled = upload.disabled = true;
    status.textContent = '';
    Promise.resolve().then(action).then(sync, error => {
      status.textContent = fmtInterfaceFontError(error);
      sync();
    }).finally(() => { select.disabled = upload.disabled = false; });
  }
  const onFontChange = () => {
    if (!host.isConnected) {
      document.removeEventListener('interface-font-change', onFontChange);
      return;
    }
    sync();
  };
  document.addEventListener('interface-font-change', onFontChange);
  host._interfaceFontCleanup = () => {
    document.removeEventListener('interface-font-change', onFontChange);
  };
  upload.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    const files = [...input.files];
    input.value = '';
    if (files.length) run(() => choose(interfaceFontImport(files)));
  });
  select.addEventListener('change', () => run(() => choose({ ...interfaceFontRecord, mode: select.value })));
  select.disabled = upload.disabled = true;
  interfaceFontReady.then(sync, error => {
    status.textContent = fmtInterfaceFontError(error);
    sync();
  }).finally(() => {
    select.disabled = upload.disabled = false;
  });
}

