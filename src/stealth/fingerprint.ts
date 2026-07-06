export interface Fingerprint {
  userAgent: string;
  viewport: { width: number; height: number };
  language: string;
  languages: string[];
  platform: string;
  hardwareConcurrency: number;
  deviceMemory: number;
  timezone: string;
  colorDepth: number;
  pixelRatio: number;
  screenAvailWidth: number;
  screenAvailHeight: number;
}

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/127.0.0.0 Safari/537.36',
];

const VIEWPORTS = [
  { width: 1920, height: 1080 },
  { width: 1536, height: 864 },
  { width: 1440, height: 900 },
  { width: 1366, height: 768 },
];

const WEBGL_VENDORS = [
  { vendor: 'Google Inc. (Intel)', renderer: 'ANGLE (Intel, Intel(R) UHD Graphics Direct3D11 vs_5_0 ps_5_0)' },
  { vendor: 'Google Inc. (NVIDIA)', renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0)' },
  { vendor: 'Google Inc. (AMD)', renderer: 'ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0)' },
  { vendor: 'Google Inc. (Intel)', renderer: 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0)' },
];

const PLUGINS_DATA = [
  {
    name: 'Chrome PDF Plugin',
    filename: 'internal-pdf-viewer',
    description: 'Portable Document Format',
  },
  {
    name: 'Chrome PDF Viewer',
    filename: 'mhjfbmdgcfjbbpaeojofohoefgiehjai',
    description: '',
  },
  {
    name: 'Native Client',
    filename: 'internal-nacl-plugin',
    description: '',
  },
];

export function generateFingerprint(): Fingerprint {
  const ua = pick(USER_AGENTS);
  const vp = pick(VIEWPORTS);

  return {
    userAgent: ua,
    viewport: vp,
    language: 'ru-RU',
    languages: ['ru-RU', 'ru', 'en-US', 'en'],
    platform: 'Win32',
    hardwareConcurrency: randInt(4, 16),
    deviceMemory: pick([4, 8, 8, 16]),
    timezone: 'Europe/Moscow',
    colorDepth: 24,
    pixelRatio: 1,
    screenAvailWidth: vp.width,
    screenAvailHeight: vp.height - pick([30, 40, 48, 60]),
  };
}

export function stealthInitScript(fp: Fingerprint): string {
  const webgl = pick(WEBGL_VENDORS);
  return `
(() => {
  const fp = ${JSON.stringify(fp)};
  const wv = ${JSON.stringify(webgl)};
  const pluginsData = ${JSON.stringify(PLUGINS_DATA)};

  // ── 1. navigator.webdriver ──
  Object.defineProperty(navigator, 'webdriver', { get: () => undefined });

  // ── 2. navigator.plugins (real names, real lengths) ──
  const makePlugin = (d, i) => {
    const p = {
      name: d.name,
      filename: d.filename,
      description: d.description,
      length: 1,
      0: { type: 'application/x-google-chrome-pdf', suffixes: 'pdf', description: 'Portable Document Format', enabledPlugin: true },
      item: () => null, namedItem: () => null, refresh: () => {},
    };
    return p;
  };
  const pluginsArray = Object.assign(
    pluginsData.map((d, i) => makePlugin(d, i)),
    { length: pluginsData.length, item: i => pluginsData[i] || null, namedItem: n => null, refresh: () => {} }
  );
  Object.defineProperty(navigator, 'plugins', { get: () => pluginsArray });

  // ── 3. navigator.mimeTypes ──
  const mimeTypesData = [
    { type: 'application/pdf', suffixes: 'pdf', description: 'Portable Document Format' },
    { type: 'text/pdf', suffixes: 'pdf', description: 'Portable Document Format' },
  ];
  const mimeTypesArray = Object.assign(
    mimeTypesData.map(d => ({ ...d, enabledPlugin: pluginsArray[0] })),
    { length: mimeTypesData.length, item: i => mimeTypesArray[i] || null, namedItem: n => null }
  );
  Object.defineProperty(navigator, 'mimeTypes', { get: () => mimeTypesArray });

  // ── 4. navigator.languages ──
  Object.defineProperty(navigator, 'languages', { get: () => fp.languages });
  Object.defineProperty(navigator, 'language', { get: () => fp.language });

  // ── 5. navigator.platform ──
  Object.defineProperty(navigator, 'platform', { get: () => fp.platform });

  // ── 6. navigator.hardwareConcurrency ──
  Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => fp.hardwareConcurrency });

  // ── 7. navigator.deviceMemory ──
  if (navigator.deviceMemory !== undefined) {
    Object.defineProperty(navigator, 'deviceMemory', { get: () => fp.deviceMemory });
  }

  // ── 8. navigator.connection ──
  if (navigator.connection) {
    Object.defineProperty(navigator.connection, 'rtt', { get: () => 50 + Math.floor(Math.random() * 200) });
    Object.defineProperty(navigator.connection, 'downlink', { get: () => (5 + Math.random() * 45).toFixed(1) });
    Object.defineProperty(navigator.connection, 'effectiveType', { get: () => '4g' });
  }

  // ── 9. screen ──
  Object.defineProperty(screen, 'colorDepth', { get: () => fp.colorDepth });
  Object.defineProperty(screen, 'pixelDepth', { get: () => fp.colorDepth });
  Object.defineProperty(screen, 'availWidth', { get: () => fp.screenAvailWidth });
  Object.defineProperty(screen, 'availHeight', { get: () => fp.screenAvailHeight });
  Object.defineProperty(screen, 'availTop', { get: () => 0 });
  Object.defineProperty(screen, 'availLeft', { get: () => 0 });
  if (screen.orientation) {
    Object.defineProperty(screen.orientation, 'type', { get: () => 'landscape-primary' });
    Object.defineProperty(screen.orientation, 'angle', { get: () => 0 });
  }

  // ── 10. window.chrome ──
  if (!window.chrome) window.chrome = {};
  // chrome.runtime
  if (!window.chrome.runtime) {
    const runtimeId = 'a' + Math.random().toString(36).substring(2, 12);
    window.chrome.runtime = {
      id: runtimeId,
      connect: () => ({ postMessage: () => {}, onMessage: { addListener: () => {} }, onDisconnect: { addListener: () => {} } }),
      sendMessage: () => {},
      getManifest: () => ({ version: '1.0', name: 'Chrome' }),
      getURL: (p) => 'chrome-extension://' + runtimeId + '/' + p,
      onMessage: { addListener: () => {} },
      onConnect: { addListener: () => {} },
      lastError: undefined,
    };
  }
  // chrome.loadTimes
  if (window.chrome.loadTimes === undefined) {
    window.chrome.loadTimes = () => ({
      requestTime: performance.now() / 1000,
      startLoadTime: performance.now() / 1000,
      commitLoadTime: performance.now() / 1000,
      finishDocumentLoadTime: performance.now() / 1000,
      finishLoadTime: performance.now() / 1000,
      firstPaintTime: performance.now() / 1000,
      firstPaintAfterLoadTime: performance.now() / 1000,
      navigationType: 'other',
      wasFetchedViaSpdy: true,
      wasNpnNegotiated: true,
      npnNegotiatedProtocol: 'h2',
      connectionInfo: 'http/2',
    });
  }
  // chrome.csi
  if (window.chrome.csi === undefined) {
    window.chrome.csi = () => ({
      onloadT: performance.now(),
      startE: performance.now(),
      pageT: Date.now(),
      tran: Math.random().toString(36).substring(2, 8),
    });
  }
  // chrome.app
  if (window.chrome.app === undefined) {
    window.chrome.app = {
      isInstalled: false,
      InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' },
      RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' },
      getDetails: () => null,
      getIsInstalled: () => false,
      getRunningState: () => 'cannot_run',
    };
  }

  // ── 11. Permissions ──
  if (navigator.permissions && navigator.permissions.query) {
    const origQuery = navigator.permissions.query.bind(navigator.permissions);
    navigator.permissions.query = (desc) => {
      if (desc.name === 'notifications') return Promise.resolve({ state: 'denied', onchange: null });
      if (desc.name === 'geolocation') return Promise.resolve({ state: 'prompt', onchange: null });
      if (desc.name === 'clipboard-read' || desc.name === 'clipboard-write') return Promise.resolve({ state: 'granted', onchange: null });
      return origQuery(desc);
    };
  }

  // ── 12. document.hidden / visibilityState ──
  Object.defineProperty(document, 'hidden', { get: () => false });
  Object.defineProperty(document, 'visibilityState', { get: () => 'visible' });

  // ── 13. navigator.webdriver remove from prototype ──
  if (Object.getOwnPropertyDescriptor(navigator, 'webdriver')) {
    delete Object.getOwnPropertyDescriptor(navigator, 'webdriver').get;
  }

  // ── 14. WebGL vendor/renderer ──
  const origGetContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function(type, attrs) {
    const ctx = origGetContext.call(this, type, { ...attrs, willReadFrequently: true });
    if (ctx && ctx.getParameter) {
      const origParam = ctx.getParameter.bind(ctx);
      ctx.getParameter = (p) => {
        if (p === 37445) return wv.vendor;
        if (p === 37446) return wv.renderer;
        return origParam(p);
      };
    }
    return ctx;
  };

  // ── 15. Canvas fingerprint noise (subtle, 1 pixel noise) ──
  const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
  HTMLCanvasElement.prototype.toDataURL = function(type) {
    if (this.width > 16 && this.height > 16) {
      const ctx = this.getContext('2d');
      if (ctx) {
        const imageData = ctx.getImageData(0, 0, this.width, this.height);
        if (imageData && imageData.data) {
          const idx = Math.floor(Math.random() * imageData.data.length / 4) * 4;
          imageData.data[idx] = imageData.data[idx] ^ 1;
          ctx.putImageData(imageData, 0, 0);
        }
      }
    }
    return origToDataURL.call(this, type);
  };

  // ── 16. AudioContext fingerprint ──
  const origGetChannelData = AudioBuffer.prototype.getChannelData;
  AudioBuffer.prototype.getChannelData = function(channel) {
    const data = origGetChannelData.call(this, channel);
    if (data && data.length > 0) {
      const idx = Math.floor(Math.random() * data.length);
      data[idx] = data[idx] + (Math.random() - 0.5) * 0.000001;
    }
    return data;
  };

  // ── 17. navigator.mediaDevices.enumerateDevices ──
  if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
    const origEnum = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);
    navigator.mediaDevices.enumerateDevices = () => origEnum().then(devices => {
      if (devices.length === 0) {
        return [
          { deviceId: '', kind: 'audioinput', label: '', groupId: '' },
          { deviceId: '', kind: 'audiooutput', label: '', groupId: '' },
          { deviceId: '', kind: 'videoinput', label: '', groupId: '' },
        ];
      }
      return devices;
    });
  }

  // ── 18. navigator.keyboard ──
  if (navigator.keyboard === undefined) {
    Object.defineProperty(navigator, 'keyboard', {
      get: () => ({ getLayoutMap: () => Promise.reject(), lock: () => Promise.reject(), unlock: () => {} }),
    });
  }

  // ── 19. navigator.credentials ──
  if (navigator.credentials === undefined) {
    Object.defineProperty(navigator, 'credentials', {
      get: () => ({ get: () => Promise.resolve(null), store: () => Promise.resolve(), create: () => Promise.resolve(null), preventSilentAccess: () => Promise.resolve() }),
    });
  }

  // ── 20. performance.memory ──
  if (performance.memory === undefined) {
    Object.defineProperty(performance, 'memory', {
      get: () => ({
        jsHeapSizeLimit: 2172649472,
        totalJSHeapSize: 10000000 + Math.floor(Math.random() * 50000000),
        usedJSHeapSize: 8000000 + Math.floor(Math.random() * 30000000),
      }),
    });
  }

  // ── 21. Storage ──
  try {
    if (window.sessionStorage) window.sessionStorage.setItem('_test', '1');
    if (window.localStorage) window.localStorage.setItem('_test', '1');
  } catch(e) {}

  // ── 22. navigator.cookieEnabled ──
  Object.defineProperty(navigator, 'cookieEnabled', { get: () => true });

  // ── 23. navigator.vendor ──
  Object.defineProperty(navigator, 'vendor', { get: () => 'Google Inc.' });

  // ── 24. navigator.productSub ──
  Object.defineProperty(navigator, 'productSub', { get: () => '20030107' });

  // ── 25. navigator.product ──
  Object.defineProperty(navigator, 'product', { get: () => 'Gecko' });

  // ── 26. navigator.appVersion ──
  Object.defineProperty(navigator, 'appVersion', { get: () => fp.userAgent.replace('Mozilla/', '') });

  // ── 27. navigator.appCodeName ──
  Object.defineProperty(navigator, 'appCodeName', { get: () => 'Mozilla' });

  // ── 28. navigator.appName ──
  Object.defineProperty(navigator, 'appName', { get: () => 'Netscape' });

  // ── 29. navigator.oscpu ──
  Object.defineProperty(navigator, 'oscpu', { get: () => 'Windows NT 10.0; Win64; x64' });

  // ── 30. navigator.userAgent ──
  Object.defineProperty(navigator, 'userAgent', { get: () => fp.userAgent });

  // ── 31. Remove $cdc_ artifacts ──
  const doc = document;
  const all = doc.all;
  if (all) {
    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      if (el.id && el.id.startsWith('$cdc_')) el.remove();
      if (el.className && typeof el.className === 'string' && el.className.startsWith('$cdc_')) el.className = '';
    }
  }
})();
`;
}
