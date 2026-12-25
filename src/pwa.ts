type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let initialized = false;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

export function pathBase() {
  return window.location.pathname.match(/^\/__preview\/\d+\//)?.[0] || '/';
}

export function hasInstallPrompt() {
  return deferredPrompt !== null;
}

export function subscribeInstallPrompt(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isStandalone() {
  const standaloneNavigator = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia('(display-mode: standalone)').matches || standaloneNavigator.standalone === true;
}

export function installInstructions() {
  if (/iPhone|iPad|iPod/i.test(navigator.userAgent)) return 'Su iPhone: Condividi → Aggiungi a Home.';
  return 'Apri il menu del browser e scegli Installa app oppure Aggiungi a Home.';
}

export function initPWA() {
  if (initialized) return;
  initialized = true;
  const base = pathBase();
  const manifest = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (manifest) manifest.href = `${base}manifest.webmanifest`;
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch(() => undefined);
  }
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    notify();
  });
}

export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable';
  const prompt = deferredPrompt;
  deferredPrompt = null;
  notify();
  try {
    await prompt.prompt();
    const choice = await prompt.userChoice;
    return choice.outcome;
  } catch {
    return 'unavailable';
  }
}
