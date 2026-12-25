const previewBase = window.location.pathname.match(/^\/__preview\/\d+\//)?.[0] || '/';

export function apiPath(path: string) {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return previewBase === '/' ? normalized : `${previewBase.slice(0, -1)}${normalized}`;
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiPath(path), {
      ...options,
      credentials: 'same-origin',
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
    });
  } catch {
    throw new Error('Impossibile raggiungere il server. Controlla la connessione e riprova.');
  }

  const text = await response.text();
  let body: (T & { error?: string }) | null = null;
  try {
    body = (text ? JSON.parse(text) : {}) as T & { error?: string };
  } catch {
    if (!response.ok) throw new Error(`Errore del server (${response.status}). Riprova.`);
    throw new Error('Il server ha restituito una risposta non valida. Riprova.');
  }

  if (!response.ok) throw new Error(body?.error || 'Qualcosa è andato storto. Riprova.');
  if (!body || typeof body !== 'object') throw new Error('Risposta del server non valida. Riprova.');
  return body;
}
