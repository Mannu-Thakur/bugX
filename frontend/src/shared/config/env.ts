const resolveApiUrl = (): string => {
  const envUrl = import.meta.env.VITE_API_URL;

  // If VITE_API_URL is set to an absolute URL (e.g. Render/production backend),
  // always use it directly — this is the correct path for Vercel deployments.
  if (envUrl && !envUrl.startsWith('/') && !envUrl.includes('localhost') && !envUrl.includes('127.0.0.1')) {
    return envUrl.replace(/\/+$/, '');
  }

  // Local development on localhost: use VITE_API_URL as-is (relative /api/v1
  // is handled by the Vite dev-server proxy).
  if (
    typeof window === 'undefined' ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1'
  ) {
    return envUrl || 'http://127.0.0.1:8000/api/v1';
  }

  // Fallback for Vercel production and preview deployments
  if (window.location.hostname.includes('vercel.app')) {
    return 'https://bugx-api.onrender.com/api/v1';
  }

  // LAN access (non-localhost, no absolute VITE_API_URL set):
  // derive backend URL from browser hostname so other devices on the same
  // Wi-Fi network reach the correct backend port.
  return `${window.location.protocol}//${window.location.hostname}:8000/api/v1`;
};

const resolveWsUrl = (apiUrl: string, path: string): string => {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (apiUrl.startsWith('/')) {
    const wsProtocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const basePath = apiUrl.replace(/\/$/, '');
    return `${wsProtocol}://${window.location.host}${basePath}${normalizedPath}`;
  }
  const parsed = new URL(apiUrl);
  const wsProtocol = parsed.protocol === 'https:' ? 'wss' : 'ws';
  const basePath = parsed.pathname.replace(/\/$/, '');
  return `${wsProtocol}://${parsed.host}${basePath}${normalizedPath}`;
};

const apiUrl = resolveApiUrl();

export const ENV = {
  API_URL: apiUrl,
  APP_NAME: import.meta.env.VITE_APP_NAME || 'bugX',
  getWsUrl: (path: string) => resolveWsUrl(apiUrl, path),
};
