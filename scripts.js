const STORAGE_KEY = 'sindyDownloader.cobaltConfig';

const COBALT_ERROR_MESSAGES = {
  'error.api.link.missing': 'Por favor ingresa una URL válida.',
  'error.api.link.invalid': 'La URL ingresada no es válida. Verifica que esté completa.',
  'error.api.link.unsupported': 'Esta instancia de Cobalt no soporta este enlace.',
  'error.api.service.unsupported': 'Este servicio no está soportado por la instancia configurada.',
  'error.api.service.disabled': 'Este servicio está deshabilitado en la instancia configurada.',
  'error.api.auth.jwt.missing': 'Esta instancia pide verificación anti-bot (Turnstile). Usa tu propia instancia de Cobalt o configura una API Key.',
  'error.api.auth.jwt.invalid': 'La sesión de verificación venció o no es válida.',
  'error.api.auth.turnstile.missing': 'Esta instancia requiere verificación anti-bot (Turnstile).',
  'error.api.auth.turnstile.invalid': 'No se pudo validar Turnstile en esta instancia.',
  'error.api.auth.key.missing': 'Esta instancia requiere una API Key. Agrégala en Configurar API.',
  'error.api.auth.key.invalid': 'La API Key configurada no es válida.',
  'error.api.auth.key.not_found': 'La API Key configurada no existe en esta instancia.',
  'error.api.auth.key.not_api_key': 'Formato de API Key inválido (debe ser un UUID).',
  'error.api.auth.key.ip_blocked': 'Tu IP no está autorizada para esta API Key.',
  'error.api.auth.key.ua_blocked': 'Este navegador no está autorizado para esta API Key.',
  'error.api.auth.key.service_blocked': 'Esta API Key no tiene permiso para ese servicio.',
  'error.api.rate_exceeded': 'Demasiadas solicitudes seguidas. Espera unos segundos e intenta de nuevo.',
  'error.api.content.post.private': 'Esta publicación es privada o requiere iniciar sesión.',
  'error.api.content.post.age': 'Este contenido tiene restricción de edad.',
  'error.api.content.post.unavailable': 'Este contenido no está disponible o fue eliminado.',
  'error.api.content.too_long': 'El video supera la duración máxima permitida por el servidor.',
  'error.api.fetch.empty': 'No se encontró contenido descargable en esa URL.',
  'error.api.fetch.fail': 'No se pudo obtener el video desde la red social (puede haber bloqueo temporal o falta de cookies en el servidor).',
  'error.api.fetch.critical': 'Error interno del servidor Cobalt al procesar el enlace.',
  'error.api.fetch.critical.core': 'Error interno del servidor Cobalt al procesar el enlace.',
  'error.api.youtube.codec': 'No se encontró ese formato de video en YouTube. Prueba cambiar la calidad en Configuración.',
  'error.api.generic': 'Ocurrió un error en el servidor Cobalt. Intenta nuevamente.'
};

const WORKFLOW_INPUTS = [
  { inputId: 'reelUrl', prefix: 'reel', action: getReelData },
  { inputId: 'statusUrl', prefix: 'status', action: getStatusData },
  { inputId: 'youtubeUrl', prefix: 'youtube', action: getYouTubeData },
  { inputId: 'shortUrl', prefix: 'short', action: getShortData },
  { inputId: 'tiktokUrl', prefix: 'tiktok', action: getTikTokData }
];

// Descargar Reel
async function getReelData() {
  await fetchData('reelUrl', 'reel');
}

// Descargar Estado
async function getStatusData() {
  await fetchData('statusUrl', 'status');
}

// Descargar Videos de YouTube
async function getYouTubeData() {
  await fetchData('youtubeUrl', 'youtube');
}

// Descargar Short
async function getShortData() {
  await fetchData('shortUrl', 'short');
}

// Descargar Videos de TikTok
async function getTikTokData() {
  await fetchData('tiktokUrl', 'tiktok');
}

function getDefaultConfig() {
  const defaults = window.COBALT_DEFAULT_CONFIG || {};
  return {
    apiUrl: normalizeApiUrl(defaults.apiUrl || ''),
    apiKey: String(defaults.apiKey || '').trim(),
    videoQuality: defaults.videoQuality || '1080',
    downloadMode: defaults.downloadMode || 'auto',
    alwaysProxy: Boolean(defaults.alwaysProxy)
  };
}

function getCobaltConfig() {
  const defaults = getDefaultConfig();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const saved = JSON.parse(raw);
    return {
      apiUrl: saved.apiUrl ? normalizeApiUrl(saved.apiUrl) : defaults.apiUrl,
      apiKey: typeof saved.apiKey === 'string' ? saved.apiKey.trim() : defaults.apiKey,
      videoQuality: saved.videoQuality || defaults.videoQuality,
      downloadMode: saved.downloadMode || defaults.downloadMode,
      alwaysProxy: typeof saved.alwaysProxy === 'boolean' ? saved.alwaysProxy : defaults.alwaysProxy
    };
  } catch {
    return defaults;
  }
}

function saveCobaltConfig(config) {
  const normalized = {
    apiUrl: normalizeApiUrl(config.apiUrl),
    apiKey: String(config.apiKey || '').trim(),
    videoQuality: config.videoQuality || '1080',
    downloadMode: config.downloadMode || 'auto',
    alwaysProxy: Boolean(config.alwaysProxy)
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  updateApiStatusUI();
  return normalized;
}

function resetCobaltConfig() {
  localStorage.removeItem(STORAGE_KEY);
  const defaults = getDefaultConfig();
  populateSettingsForm(defaults);
  updateApiStatusUI();
  return defaults;
}

function normalizeApiUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function normalizeMediaUrl(rawUrl) {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (/(^|\.)instagram\.com$/i.test(parsed.hostname) && !/^\/share(\/|$)/i.test(parsed.pathname)) {
      const userReelMatch = parsed.pathname.match(/^\/[^/]+\/(reel|reels|p|tv)\/([^/]+)/i);
      if (userReelMatch) {
        parsed.pathname = `/${userReelMatch[1]}/${userReelMatch[2]}/`;
      } else {
        const directMatch = parsed.pathname.match(/^\/(reel|reels|p|tv)\/([^/]+)/i);
        if (directMatch) {
          parsed.pathname = `/${directMatch[1]}/${directMatch[2]}/`;
        }
      }
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

function isImageAsset(filename, url) {
  const imageExt = /\.(jpe?g|png|webp|gif)$/i;
  if (filename && imageExt.test(String(filename).trim())) return true;
  try {
    const pathname = new URL(String(url || '')).pathname;
    return imageExt.test(pathname);
  } catch {
    return false;
  }
}

function isSafeHttpUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ''));
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function buildCobaltHeaders(apiKey) {
  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json'
  };
  if (apiKey) {
    headers.Authorization = `Api-Key ${apiKey}`;
  }
  return headers;
}

function buildCobaltPayload(config, videoUrl) {
  return {
    url: videoUrl,
    videoQuality: config.videoQuality || '1080',
    downloadMode: config.downloadMode || 'auto',
    audioFormat: 'mp3',
    filenameStyle: 'basic',
    youtubeVideoCodec: 'h264',
    youtubeVideoContainer: 'mp4',
    localProcessing: 'disabled',
    alwaysProxy: Boolean(config.alwaysProxy)
  };
}

function mapCobaltError(data, prefix, videoUrl) {
  const code = data?.error?.code || '';
  if (
    code === 'error.api.link.unsupported' &&
    (prefix === 'status' || /instagram\.com\/stories\//i.test(videoUrl))
  ) {
    return 'Los Estados/Historias de Instagram requieren que tu instancia Cobalt tenga cookies de Instagram configuradas (COOKIES_JSON).';
  }
  if (code && COBALT_ERROR_MESSAGES[code]) {
    const service = data?.error?.context?.service;
    return service
      ? `${COBALT_ERROR_MESSAGES[code]} (Servicio: ${service})`
      : COBALT_ERROR_MESSAGES[code];
  }
  if (code) {
    return `Error de Cobalt (${code}).`;
  }
  return 'No se pudo procesar esta URL en Cobalt.';
}

function clearMediaResults(prefix) {
  const videoContainer = document.getElementById(`${prefix}VideoContainer`);
  const videoQuality = document.getElementById(`${prefix}VideoQuality`);
  const downloadLink = document.getElementById(`${prefix}DownloadLink`);
  const pickerContainer = document.getElementById(`${prefix}PickerContainer`);

  videoContainer.classList.add('d-none');
  videoQuality.textContent = '';
  downloadLink.href = '#';
  downloadLink.removeAttribute('download');
  downloadLink.classList.remove('d-none');

  if (pickerContainer) {
    pickerContainer.replaceChildren();
    pickerContainer.classList.add('d-none');
  }
}

function renderSingleDownload(prefix, url, filename, label) {
  if (!isSafeHttpUrl(url)) {
    throw new Error('La instancia devolvió un enlace inválido.');
  }
  const videoContainer = document.getElementById(`${prefix}VideoContainer`);
  const videoQuality = document.getElementById(`${prefix}VideoQuality`);
  const downloadLink = document.getElementById(`${prefix}DownloadLink`);
  const pickerContainer = document.getElementById(`${prefix}PickerContainer`);

  const isImage = isImageAsset(filename, url);
  const isAudio = /\.mp3$/i.test(String(filename || ''));
  const safeFilename = filename || `${prefix}_video.${isImage ? 'jpg' : isAudio ? 'mp3' : 'mp4'}`;
  videoQuality.textContent = label || safeFilename;
  downloadLink.href = url;
  downloadLink.download = safeFilename;
  downloadLink.rel = 'noopener noreferrer';
  downloadLink.textContent = isImage ? 'Descargar Imagen' : isAudio ? 'Descargar Audio' : 'Descargar Video';
  downloadLink.classList.remove('d-none');

  if (pickerContainer) {
    pickerContainer.replaceChildren();
    pickerContainer.classList.add('d-none');
  }

  videoContainer.classList.remove('d-none');
}

function createPickerCard(item, index, prefix) {
  const card = document.createElement('div');
  card.className = 'picker-card';

  if (item.thumb && isSafeHttpUrl(item.thumb)) {
    const img = document.createElement('img');
    img.src = item.thumb;
    img.alt = `Elemento ${index + 1}`;
    img.className = 'picker-thumb';
    img.loading = 'lazy';
    card.appendChild(img);
  }

  const info = document.createElement('div');
  info.className = 'picker-info';

  const typeLabel = item.type === 'photo' ? 'Foto' : item.type === 'gif' ? 'GIF' : 'Video';
  const ext = item.type === 'photo' ? 'jpg' : item.type === 'gif' ? 'gif' : 'mp4';

  const title = document.createElement('span');
  title.className = 'picker-title';
  title.textContent = `${typeLabel} ${index + 1}`;

  const link = document.createElement('a');
  link.href = item.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.download = `${prefix}_${index + 1}.${ext}`;
  link.className = 'btn btn-success btn-sm';
  link.textContent = `Descargar ${typeLabel}`;

  info.appendChild(title);
  info.appendChild(link);
  card.appendChild(info);
  return card;
}

function renderPickerDownloads(prefix, data) {
  const items = Array.isArray(data.picker)
    ? data.picker.filter(item => item && isSafeHttpUrl(item.url))
    : [];

  if (!items.length) {
    throw new Error('No se encontraron archivos descargables en el carrusel.');
  }

  const videoContainer = document.getElementById(`${prefix}VideoContainer`);
  const videoQuality = document.getElementById(`${prefix}VideoQuality`);
  const downloadLink = document.getElementById(`${prefix}DownloadLink`);
  const pickerContainer = document.getElementById(`${prefix}PickerContainer`);

  videoQuality.textContent = `Se encontraron ${items.length} archivos listos para descargar:`;
  downloadLink.classList.add('d-none');

  pickerContainer.replaceChildren();
  items.forEach((item, index) => {
    pickerContainer.appendChild(createPickerCard(item, index, prefix));
  });

  if (data.audio && isSafeHttpUrl(data.audio)) {
    const audioLink = document.createElement('a');
    audioLink.href = data.audio;
    audioLink.target = '_blank';
    audioLink.rel = 'noopener noreferrer';
    audioLink.download = data.audioFilename || `${prefix}_audio.mp3`;
    audioLink.className = 'btn btn-outline-warning btn-sm w-100 mt-2';
    audioLink.textContent = 'Descargar audio de fondo';
    pickerContainer.appendChild(audioLink);
  }

  pickerContainer.classList.remove('d-none');
  videoContainer.classList.remove('d-none');
}

// Función genérica para manejar descargas con Cobalt API
async function fetchData(inputId, prefix) {
  const rawInput = document.getElementById(inputId).value;
  const videoUrl = normalizeMediaUrl(rawInput);
  const loading = document.getElementById(`${prefix}Loading`);
  const error = document.getElementById(`${prefix}Error`);
  const config = getCobaltConfig();

  if (!config.apiUrl) {
    clearMediaResults(prefix);
    showError(
      error,
      loading,
      'Falta configurar la URL de tu API Cobalt. Toca "Configurar API" arriba para ingresarla.'
    );
    return;
  }

  if (!videoUrl) {
    clearMediaResults(prefix);
    showError(error, loading, 'Por favor ingresa una URL válida (ej: https://...).');
    return;
  }

  let wakeTimer = null;
  try {
    loading.textContent = 'Cargando...';
    loading.classList.remove('d-none');
    clearMediaResults(prefix);
    error.classList.add('d-none');

    wakeTimer = setTimeout(() => {
      loading.textContent = 'Despertando servidor y procesando... (en Render free puede tardar ~40s)';
    }, 6000);

    const response = await fetch(`${config.apiUrl}/`, {
      method: 'POST',
      headers: buildCobaltHeaders(config.apiKey),
      body: JSON.stringify(buildCobaltPayload(config, videoUrl))
    });

    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error(`El servidor respondió HTTP ${response.status} sin formato JSON.`);
    }

    if (data?.status === 'error') {
      throw new Error(mapCobaltError(data, prefix, videoUrl));
    }

    if (!response.ok) {
      throw new Error(`Error HTTP ${response.status}: ${response.statusText || 'Fallo en el servidor'}`);
    }

    if (data.status === 'tunnel' || data.status === 'redirect') {
      const isImage = isImageAsset(data.filename, data.url);
      let label;
      if (isImage && prefix === 'reel') {
        label = `Imagen detectada (${data.filename || 'portada.jpg'}). Si era un Reel con video, Instagram bloqueó el MP4 desde el servidor.`;
      } else if (isImage) {
        label = data.filename ? `Imagen — ${data.filename}` : 'Imagen lista';
      } else {
        const modeText = config.downloadMode === 'audio' ? 'Audio MP3' : `Video (${config.videoQuality}p)`;
        label = data.filename ? `${modeText} — ${data.filename}` : modeText;
      }
      renderSingleDownload(prefix, data.url, data.filename, label);
      return;
    }

    if (data.status === 'picker') {
      renderPickerDownloads(prefix, data);
      return;
    }

    if (data.status === 'local-processing') {
      if (Array.isArray(data.tunnel) && data.tunnel.length === 1 && isSafeHttpUrl(data.tunnel[0])) {
        const filename = data.output?.filename || `${prefix}_archivo.mp4`;
        renderSingleDownload(prefix, data.tunnel[0], filename, filename);
        return;
      }
      throw new Error(
        'La instancia Cobalt tiene FORCE_LOCAL_PROCESSING activado y devolvió flujos separados. Configura FORCE_LOCAL_PROCESSING=never en tu servidor.'
      );
    }

    throw new Error('Respuesta inesperada de la API Cobalt.');
  } catch (err) {
    const isNetworkError = err instanceof TypeError;
    const message = isNetworkError
      ? 'No se pudo conectar con la instancia Cobalt (verifica la URL, si el servidor está encendido o si permite CORS).'
      : err.message;
    showError(error, loading, `Error: ${message}`);
  } finally {
    if (wakeTimer) clearTimeout(wakeTimer);
    loading.textContent = 'Cargando...';
    loading.classList.add('d-none');
  }
}

// Función para manejar errores y mostrarlos
function showError(errorElement, loadingElement, message) {
  errorElement.textContent = message;
  errorElement.classList.remove('d-none');
  loadingElement.classList.add('d-none');
}

function updateApiStatusUI() {
  const config = getCobaltConfig();
  const badge = document.getElementById('cobaltStatusBadge');
  const setupBanner = document.getElementById('cobaltSetupBanner');

  if (badge) {
    if (config.apiUrl) {
      let hostLabel = config.apiUrl;
      try {
        hostLabel = new URL(config.apiUrl).host;
      } catch {
        hostLabel = config.apiUrl;
      }
      badge.textContent = `Cobalt listo (${hostLabel})`;
      badge.className = 'badge status-badge status-ready';
    } else {
      badge.textContent = 'API Cobalt sin configurar';
      badge.className = 'badge status-badge status-missing';
    }
  }

  if (setupBanner) {
    setupBanner.classList.toggle('d-none', Boolean(config.apiUrl));
  }
}

function populateSettingsForm(config) {
  const urlInput = document.getElementById('cobaltApiUrl');
  const keyInput = document.getElementById('cobaltApiKey');
  const qualitySelect = document.getElementById('cobaltVideoQuality');
  const modeSelect = document.getElementById('cobaltDownloadMode');
  const proxyCheck = document.getElementById('cobaltAlwaysProxy');

  if (urlInput) urlInput.value = config.apiUrl || '';
  if (keyInput) keyInput.value = config.apiKey || '';
  if (qualitySelect) qualitySelect.value = config.videoQuality || '1080';
  if (modeSelect) modeSelect.value = config.downloadMode || 'auto';
  if (proxyCheck) proxyCheck.checked = Boolean(config.alwaysProxy);
}

function setTestResult(message, type) {
  const box = document.getElementById('cobaltTestResult');
  if (!box) return;
  box.textContent = message;
  box.className = `alert py-2 px-3 mt-3 mb-0 small alert-${type}`;
}

async function testCobaltConnection() {
  const rawUrl = document.getElementById('cobaltApiUrl').value;
  const apiKey = document.getElementById('cobaltApiKey').value.trim();
  const apiUrl = normalizeApiUrl(rawUrl);

  if (!apiUrl) {
    setTestResult('Ingresa una URL válida (ej: https://tu-espacio.hf.space).', 'danger');
    return;
  }

  setTestResult('Probando conexión con la instancia Cobalt...', 'secondary');

  const wakeTimer = setTimeout(() => {
    setTestResult('Despertando servidor Cobalt... (en Render free puede tardar ~40s)', 'secondary');
  }, 6000);

  try {
    const response = await fetch(`${apiUrl}/`, {
      method: 'GET',
      headers: { Accept: 'application/json' }
    });
    clearTimeout(wakeTimer);

    if (!response.ok) {
      setTestResult(`El servidor respondió con error HTTP ${response.status}.`, 'danger');
      return;
    }

    const info = await response.json();
    const cobalt = info?.cobalt;
    if (!cobalt?.version) {
      setTestResult('La URL respondió, pero no parece ser una API Cobalt válida.', 'warning');
      return;
    }

    const servicesCount = Array.isArray(cobalt.services) ? cobalt.services.length : 0;
    if (cobalt.turnstileSitekey && !apiKey) {
      setTestResult(
        `Conexión OK (Cobalt v${cobalt.version}), pero esta instancia tiene Turnstile activo y requiere una API Key o usar tu propia instancia.`,
        'warning'
      );
      return;
    }

    if (apiKey) {
      const authCheck = await fetch(`${apiUrl}/`, {
        method: 'POST',
        headers: buildCobaltHeaders(apiKey),
        body: JSON.stringify({})
      });
      const authData = await authCheck.json().catch(() => ({}));
      const authCode = authData?.error?.code || '';
      if (authCode.startsWith('error.api.auth.key.')) {
        setTestResult(COBALT_ERROR_MESSAGES[authCode] || `API Key rechazada (${authCode}).`, 'danger');
        return;
      }
    }

    setTestResult(
      `Conexión exitosa: Cobalt v${cobalt.version} (${servicesCount} servicios disponibles).`,
      'success'
    );
  } catch {
    clearTimeout(wakeTimer);
    setTestResult(
      'No se pudo conectar (posible bloqueo CORS, URL incorrecta o servidor dormido/apagado).',
      'danger'
    );
  }
}

function handleSaveCobaltSettings(event) {
  event.preventDefault();
  const rawUrl = document.getElementById('cobaltApiUrl').value;
  const normalizedUrl = normalizeApiUrl(rawUrl);

  if (rawUrl.trim() && !normalizedUrl) {
    setTestResult('La URL ingresada no es válida.', 'danger');
    return;
  }

  saveCobaltConfig({
    apiUrl: normalizedUrl,
    apiKey: document.getElementById('cobaltApiKey').value,
    videoQuality: document.getElementById('cobaltVideoQuality').value,
    downloadMode: document.getElementById('cobaltDownloadMode').value,
    alwaysProxy: document.getElementById('cobaltAlwaysProxy').checked
  });

  const modalEl = document.getElementById('cobaltSettingsModal');
  if (modalEl && window.bootstrap?.Modal) {
    const instance = window.bootstrap.Modal.getInstance(modalEl);
    if (instance) instance.hide();
  }
}

async function pasteFromClipboard(inputId) {
  const input = document.getElementById(inputId);
  if (!input) return;

  if (!navigator.clipboard?.readText) {
    input.focus();
    return;
  }

  try {
    const text = await navigator.clipboard.readText();
    if (text) {
      input.value = text.trim();
    }
    input.focus();
  } catch {
    input.focus();
  }
}

function clearWorkflowInput(inputId, prefix) {
  const input = document.getElementById(inputId);
  const error = document.getElementById(`${prefix}Error`);
  const loading = document.getElementById(`${prefix}Loading`);
  if (input) {
    input.value = '';
    input.focus();
  }
  if (error) error.classList.add('d-none');
  if (loading) loading.classList.add('d-none');
  clearMediaResults(prefix);
}

function initWorkflows() {
  if (typeof document === 'undefined') return;

  updateApiStatusUI();
  populateSettingsForm(getCobaltConfig());

  WORKFLOW_INPUTS.forEach(({ inputId, action }) => {
    const input = document.getElementById(inputId);
    if (!input) return;
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        action();
      }
    });
  });

  const form = document.getElementById('cobaltSettingsForm');
  if (form) {
    form.addEventListener('submit', handleSaveCobaltSettings);
  }

  const modalEl = document.getElementById('cobaltSettingsModal');
  if (modalEl) {
    modalEl.addEventListener('show.bs.modal', () => {
      populateSettingsForm(getCobaltConfig());
      const testBox = document.getElementById('cobaltTestResult');
      if (testBox) {
        testBox.className = 'd-none';
        testBox.textContent = '';
      }
    });
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', initWorkflows);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    normalizeApiUrl,
    normalizeMediaUrl,
    isSafeHttpUrl,
    isImageAsset,
    buildCobaltHeaders,
    buildCobaltPayload,
    mapCobaltError
  };
}
