import { useEffect, useState } from 'react';
import { Check, Download } from 'lucide-react';
import { hasInstallPrompt, installInstructions, isStandalone, promptInstall, subscribeInstallPrompt } from './pwa';

export default function InstallButton() {
  const [available, setAvailable] = useState(hasInstallPrompt);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => subscribeInstallPrompt(() => setAvailable(hasInstallPrompt())), []);

  async function install() {
    setBusy(true);
    setMessage('');
    const outcome = await promptInstall();
    if (outcome === 'accepted') setMessage('Installazione avviata dal browser.');
    else if (outcome === 'dismissed') setMessage('Installazione annullata.');
    else setMessage(installInstructions());
    setBusy(false);
  }

  if (isStandalone()) return <div className="install-area install-installed"><Check size={16} /><span>App installata</span></div>;

  return <div className="install-area">
    <button type="button" className="install-button" onClick={install} disabled={busy}><Download size={17} />{busy ? 'APRI IL BROWSER...' : 'INSTALLA L’APP'}</button>
    <small>{available ? 'Pronta da installare come app.' : 'Nessuno store: installazione dal browser.'}</small>
    {message && <p className="install-message" role="status">{message}</p>}
  </div>;
}
