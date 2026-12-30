/* IsrBox Mobile API Layer — Capacitor-ready (centralized server base URL + CSRF + progress uploads) */
(function (global) {
  'use strict';

  const boot = global.ISRBOX_MOBILE_BOOT || {};

  function getServerBase() {
    // Empty on web (same-origin); configurable when wrapped inside Capacitor later
    const saved = (localStorage.getItem('isrbox_server_url') || '').trim().replace(/\/+$/, '');
    if (saved && !/^https?:\/\/[^/\s]+$/i.test(saved)) return '';
    return saved || '';
  }

  function fullUrl(path) {
    const base = getServerBase();
    if (!base) return path;
    return base + (path.startsWith('/') ? path : '/' + path);
  }

  function handleAuthStatus(resp, data) {
    if (resp && resp.status === 401) {
      const idle = (data && data.code === 'SESSION_IDLE_EXPIRED') ? '?idle=1' : '';
      global.location.href = '/m/' + idle;
      return true;
    }
    return false;
  }

  async function apiGet(path) {
    const resp = await fetch(fullUrl(path), {
      method: 'GET',
      credentials: 'include',
      headers: { 'Accept': 'application/json' },
    });
    const txt = await resp.text();
    let data = null;
    try { data = JSON.parse(txt); } catch (_) { data = { ok: false, error: `HTTP ${resp.status}` }; }
    if (handleAuthStatus(resp, data)) return { ok: false, authRedirect: true };
    return data;
  }

  async function apiPost(endpoint, payloadObj) {
    const fd = new FormData();
    fd.append('csrf', boot.csrf || '');
    for (const [k, v] of Object.entries(payloadObj || {})) {
      if (v === undefined || v === null) continue;
      if (v instanceof File || v instanceof Blob) {
        fd.append(k, v);
      } else if (Array.isArray(v)) {
        v.forEach((item) => fd.append(k, item));
      } else {
        fd.append(k, String(v));
      }
    }
    const resp = await fetch(fullUrl(endpoint), {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-CSRF-Token': boot.csrf || '' },
      body: fd,
    });
    const txt = await resp.text();
    let data = null;
    try { data = JSON.parse(txt); } catch (_) { data = { ok: false, error: `HTTP ${resp.status}` }; }
    if (handleAuthStatus(resp, data)) return { ok: false, authRedirect: true };
    return data;
  }

  function apiUpload(share, path, file, onProgress) {
    return new Promise((resolve) => {
      const fd = new FormData();
      fd.append('csrf', boot.csrf || '');
      fd.append('action', 'ajax_upload');
      fd.append('share', share || 'home');
      fd.append('path', path || '');
      fd.append('rel_file_path', file.name);
      fd.append('file', file, file.name);

      const xhr = new XMLHttpRequest();
      xhr.open('POST', fullUrl('/api/desktop.php'), true);
      xhr.withCredentials = true;
      xhr.setRequestHeader('X-CSRF-Token', boot.csrf || '');
      if (xhr.upload && typeof onProgress === 'function') {
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable) {
            onProgress(Math.round((ev.loaded / ev.total) * 100));
          }
        };
      }
      xhr.onload = () => {
        if (xhr.status === 401) {
          global.location.href = '/m/?idle=1';
          resolve({ ok: false, authRedirect: true });
          return;
        }
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch (_) {
          resolve({ ok: false, error: `HTTP ${xhr.status}` });
        }
      };
      xhr.onerror = () => resolve({ ok: false, error: 'Network error' });
      xhr.send(fd);
    });
  }

  function fileDownloadUrl(share, rel, inline) {
    const q = new URLSearchParams({
      download_file: rel || '',
      share: share || 'home',
    });
    if (inline) q.set('inline', '1');
    return fullUrl('/?' + q.toString());
  }

  function photoThumbUrl(share, rel, dim = 240) {
    const q = new URLSearchParams({
      thumb: '1',
      share: share || 'home',
      rel: rel || '',
      dim: String(dim),
    });
    return fullUrl('/api/photos.php?' + q.toString());
  }

  global.IsrMobileAPI = {
    boot,
    fullUrl,
    apiGet,
    apiPost,
    apiUpload,
    fileDownloadUrl,
    photoThumbUrl,
  };
})(window);
