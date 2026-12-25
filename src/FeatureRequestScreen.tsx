import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ChevronLeft, CircleAlert, MessageSquareText, Send } from 'lucide-react';
import LadybugIcon from './LadybugIcon';
import RequestButton from './RequestButton';
import { api } from './api';
import type { FeatureRequest, ThemeId } from './types';

function formatDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(date);
}

export default function FeatureRequestScreen({ onBack, theme, initialName }: { onBack: () => void; theme: ThemeId; initialName: string }) {
  const [requests, setRequests] = useState<FeatureRequest[]>([]);
  const [name, setName] = useState(initialName);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const result = await api<{ requests: FeatureRequest[] }>('/api/feature-requests');
      setRequests(result.requests);
    } catch (caught) {
      setLoadError(caught instanceof Error ? caught.message : 'Errore di connessione');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFormError('');
    setNotice('');
    try {
      const result = await api<{ request: FeatureRequest }>('/api/feature-requests', {
        method: 'POST',
        body: JSON.stringify({ name, request: text }),
      });
      setRequests((current) => [result.request, ...current].slice(0, 100));
      setLoadError('');
      setText('');
      setNotice('Richiesta registrata nel registro!');
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : 'Errore di connessione');
    } finally {
      setBusy(false);
    }
  }

  return <div className="app-shell request-screen" data-theme={theme}>
    <header className="request-header">
      <button type="button" className="back-button" onClick={onBack}><ChevronLeft size={17} />INDIETRO</button>
      <div className="request-header-brand"><span>CATELLI DAY</span></div>
      <RequestButton iconOnly onClick={() => document.getElementById('feature-request-name')?.focus()} />
    </header>
    <main className="page-container request-page">
      <section className="request-title">
        <div className="eyebrow"><LadybugIcon size={15} /> FEEDBACK DEI PLAYER</div>
        <h1>Segnala o richiedi <span>un cambio</span></h1>
        <p>Scrivici cosa non va o quale nuova funzione vorresti vedere nel gioco.</p>
      </section>
      <div className="request-grid">
        <section className="pixel-panel request-form-panel">
          <div className="section-heading"><div><span className="section-kicker">NUOVO MESSAGGIO</span><h2>La tua richiesta</h2></div><MessageSquareText size={22} /></div>
          <form className="request-form" onSubmit={submit}>
            <label>Nome<input id="feature-request-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Come vuoi essere chiamato?" autoComplete="name" maxLength={80} required /></label>
            <label>Richiesta<textarea value={text} onChange={(event) => setText(event.target.value)} placeholder="Scrivi qui la tua segnalazione o richiesta..." rows={6} maxLength={1000} required /></label>
            {formError && <div className="form-error" role="alert"><CircleAlert size={16} />{formError}</div>}
            {notice && <div className="request-notice" role="status"><Send size={15} />{notice}</div>}
            <button className="pixel-button request-submit" type="submit" disabled={busy}><Send size={17} />{busy ? 'INVIO...' : 'INVIA RICHIESTA'}</button>
          </form>
        </section>
        <section className="pixel-panel request-log-panel">
          <div className="section-heading"><div><span className="section-kicker">REGISTRO RICHIESTE</span><h2>Le parole dei player</h2></div><span className="count-badge">{requests.length}</span></div>
          <div className="request-log" aria-live="polite">
            {loading ? <div className="request-empty">Caricamento registro...</div> : loadError ? <div className="request-empty"><CircleAlert size={20} /><span>{loadError}</span><button type="button" onClick={() => { void load(); }}>Riprova</button></div> : requests.length === 0 ? <div className="request-empty"><MessageSquareText size={25} /><span>Il registro è vuoto. Sii il primo a scrivere!</span></div> : requests.map((item) => <article className="request-message" key={item.id}>
              <div className="request-message-top"><span className="request-avatar">{item.name.slice(0, 2).toUpperCase()}</span><small>{formatDate(item.createdAt)}</small></div>
              <p><b>{item.name}</b> ha detto: <span>{item.request}</span></p>
            </article>)}
          </div>
        </section>
      </div>
    </main>
    <footer className="app-request-footer"><RequestButton onClick={() => document.getElementById('feature-request-name')?.focus()} /></footer>
  </div>;
}
