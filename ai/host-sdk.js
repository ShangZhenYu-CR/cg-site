let hostNonce = null;
let hostOrigin = null;
let configuredOrigin = null;
let ready = false;
const pending = new Map();
const readyHandlers = [];
const CALL_TIMEOUT_MS = 60000;

function normalizeOrigin(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const u = new URL(value.trim());
    if (!/^https?:$/.test(u.protocol) || u.origin === 'null') return null;
    return u.origin;
  } catch {
    return null;
  }
}

function getExpectedOrigin() {
  if (hostOrigin) return hostOrigin;
  if (configuredOrigin) return configuredOrigin;
  const fromGlobal = normalizeOrigin(typeof window !== 'undefined' ? window.__DSH_HOST_ORIGIN__ : '');
  if (fromGlobal) return fromGlobal;
  const meta = typeof document !== 'undefined' ? document.querySelector('meta[name="dsh-host-origin"]')?.content : '';
  const fromMeta = normalizeOrigin(meta);
  if (fromMeta) return fromMeta;
  const fromRef = normalizeOrigin(typeof document !== 'undefined' ? document.referrer : '');
  if (fromRef) return fromRef;
  return normalizeOrigin(import.meta.url);
}

export function setHostOrigin(origin) {
  configuredOrigin = normalizeOrigin(origin);
}

window.addEventListener('message', (e) => {
  if (e.source !== window.parent) return;
  if (!e.origin || e.origin === 'null') return;
  const expected = getExpectedOrigin();
  if (!expected || e.origin !== expected) return;
  const d = e.data;
  if (!d || typeof d !== 'object') return;
  if (d.type === 'dsh:host_hello') {
    if (hostOrigin && e.origin !== hostOrigin) return;
    if (typeof d.nonce !== 'string' || !d.nonce) return;
    hostOrigin = e.origin;
    hostNonce = d.nonce;
    ready = true;
    try { window.parent.postMessage({ type: 'dsh:plugin_ready', nonce: hostNonce }, hostOrigin); } catch {}
    for (const fn of readyHandlers.splice(0)) {
      try { fn({ nonce: hostNonce, apiVersion: d.apiVersion || 1 }); } catch {}
    }
    return;
  }
  if (d.type === 'dsh:host_ready') {
    if (!hostOrigin || e.origin !== hostOrigin) return;
    if (hostNonce && d.nonce && d.nonce !== hostNonce) return;
    ready = true;
    return;
  }
  if (d.type === 'dsh:result' && d.id && pending.has(d.id)) {
    if (!hostOrigin || e.origin !== hostOrigin) return;
    if (!hostNonce || d.nonce !== hostNonce) return;
    const p = pending.get(d.id);
    pending.delete(d.id);
    clearTimeout(p.timer);
    if (d.ok) p.resolve(d.result);
    else p.reject(new Error(d.error || '工具调用失败'));
  }
});

export function onReady(fn) {
  if (ready) fn({ nonce: hostNonce });
  else readyHandlers.push(fn);
}

export function callTool(name, args) {
  return new Promise((resolve, reject) => {
    if (!ready || !hostNonce || !hostOrigin) {
      reject(new Error('宿主尚未就绪'));
      return;
    }
    const id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2);
    const timer = setTimeout(() => {
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      p.reject(new Error('工具调用超时'));
    }, CALL_TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    try {
      window.parent.postMessage({ type: 'dsh:call', id, nonce: hostNonce, name, args: args || {} }, hostOrigin);
    } catch (e) {
      clearTimeout(timer);
      pending.delete(id);
      reject(e);
    }
  });
}
