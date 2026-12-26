import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  ChevronLeft,
  CircleAlert,
  Clock,
  Coins,
  Copy,
  Crown,
  DoorOpen,
  Gamepad2,
  Gift,
  Hash,
  KeyRound,
  Landmark,
  LockKeyhole,
  LogOut,
  Medal,
  Plus,
  Scale,
  Send,
  ShieldCheck,
  Snowflake,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Trophy,
  UserPlus,
  UserRound,
  Users,
  Volume2,
  VolumeX,
  Wallet,
} from 'lucide-react';
import { api, apiPath } from './api';
import InstallButton from './InstallButton';
import FeatureRequestScreen from './FeatureRequestScreen';
import RequestButton from './RequestButton';
import { playCoinSound, playTransferSound } from './sound';
import { themeName } from './themes';
import type { GameState, Membership, Player, Room, User } from './types';

type View = 'lobby' | 'game' | 'stats';
type AuthMode = 'login' | 'register';
type Toast = { message: string; error?: boolean; pending?: boolean } | null;
type Batch = {
  key: string;
  kind: 'coin' | 'pay';
  roomId: number;
  senderId: number;
  receiverId?: number;
  username?: string;
  count: number;
  timer: number | null;
};
type BalanceAdjustment = {
  roomId: number;
  userId: number;
  amount: number;
};

const batchWindowMs = 1300;
const maxBatchCoins = 100;

function batchMessage(batch: Batch) {
  if (batch.kind === 'pay') return `Inviato ${batch.count} Catelli Coin a ${batch.username}`;
  return `${batch.count === 1 ? 'Aggiunto' : 'Aggiunti'} ${batch.count} Catelli Coin al tuo saldo`;
}

function money(cents: number) {
  return new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(cents / 100);
}

function playSound(sound: 'coin' | 'transfer', muted: boolean) {
  if (muted) return;
  try {
    if (sound === 'coin') playCoinSound();
    else playTransferSound();
  } catch {
    return;
  }
}

function initials(username: string) {
  return username.slice(0, 2).toUpperCase();
}

function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`logo ${compact ? 'logo-compact' : ''}`}>
      <div className="logo-mark"><Gamepad2 size={compact ? 19 : 25} /><Snowflake size={compact ? 11 : 14} /></div>
      <div>
        <div className="logo-title">CATELLI DAY</div>
        {!compact && <div className="logo-subtitle">NATALE EDITION</div>}
      </div>
    </div>
  );
}

function PixelCoin({ small = false }: { small?: boolean }) {
  return <span className={`pixel-coin ${small ? 'pixel-coin-small' : ''}`}><span>¢</span></span>;
}

function ThemeLabel({ theme }: { theme: User['theme'] }) {
  return <span className="theme-label"><span className="theme-dot" />{themeName(theme)}</span>;
}

function LoadingScreen() {
  return (
    <div className="loading-screen" data-theme="metal-slug">
      <Logo />
      <div className="loading-coin"><PixelCoin /></div>
      <p>CARICANDO LA MISSIONE...</p>
    </div>
  );
}

function AuthScreen({ onAuthenticated, onRequest }: { onAuthenticated: (state: GameState, mode: AuthMode) => Promise<void>; onRequest: () => void }) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const result = await api<{ state: GameState }>(`/api/auth/${mode}`, {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      if (!result.state) throw new Error('Risposta di autenticazione non valida. Riprova.');
      await onAuthenticated(result.state, mode);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Errore di connessione');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-screen" data-theme="metal-slug">
      <div className="auth-stars" aria-hidden="true"><i /><i /><i /><i /><i /><i /></div>
      <header className="auth-header"><Logo /><div className="auth-header-actions"><span className="header-tag">INSERT CATELLI COIN · 2026</span><RequestButton iconOnly onClick={onRequest} /></div></header>
      <main className="auth-layout">
        <section className="auth-hero">
          <div className="eyebrow"><Sparkles size={15} /> LA FESTA DIVENTA ARCADE</div>
          <h1>IL NATALE<br /><span>È UN GIOCO.</span></h1>
          <p>Raccogli Catelli Coin, paga i tuoi amici e scopri chi porta a casa il tesoro più grande.</p>
          <div className="auth-feature-row">
            <div><Users size={19} /><span>Gioca con<br /><b>i tuoi amici</b></span></div>
            <div><ShieldCheck size={19} /><span>Account<br /><b>al sicuro</b></span></div>
            <div><Trophy size={19} /><span>Classifiche<br /><b>retro</b></span></div>
          </div>
          <div className="auth-coin-stage" aria-hidden="true">
            <div className="stage-grid" />
            <div className="stage-moon" />
            <div className="stage-tree"><i /><i /><i /></div>
            <PixelCoin />
            <div className="stage-ground" />
            <span className="stage-caption">1UP · CATELLI COIN</span>
          </div>
        </section>
        <section className="auth-card pixel-panel">
          <div className="auth-card-top"><span>PLAYER REGISTRATION</span><Gamepad2 size={20} /></div>
          <h2>{mode === 'login' ? 'Bentornato, player!' : 'Entra nella squadra'}</h2>
          <p className="auth-card-description">{mode === 'login' ? 'Il tuo tesoro ti sta aspettando.' : 'Crea il tuo personaggio e inizia la missione.'}</p>
          <div className="auth-tabs" role="tablist">
            <button className={mode === 'login' ? 'active' : ''} onClick={() => { setMode('login'); setError(''); }} role="tab">LOGIN</button>
            <button className={mode === 'register' ? 'active' : ''} onClick={() => { setMode('register'); setError(''); }} role="tab">REGISTRA</button>
          </div>
          <form onSubmit={submit} className="auth-form">
            <label>Username<div className="input-with-icon"><UserRound size={17} /><input value={username} onChange={(event) => setUsername(event.target.value)} placeholder="es. BabboNatale" autoComplete="username" required /></div></label>
            <label>Password<div className="input-with-icon"><LockKeyhole size={17} /><input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="••••••••" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required /></div></label>
            {mode === 'register' && <div className="register-note"><Sparkles size={15} /> Riceverai un tema retro casuale per il tuo profilo.</div>}
            {error && <div className="form-error" role="alert"><CircleAlert size={16} />{error}</div>}
            <button className="pixel-button auth-submit" disabled={busy} type="submit">{busy ? 'CARICAMENTO...' : mode === 'login' ? 'INIZIA LA MISSIONE' : 'CREA IL MIO ACCOUNT'}<ArrowRight size={17} /></button>
          </form>
          <div className="auth-security"><KeyRound size={14} /> Password protetta con hash scrypt</div>
          <InstallButton />
          <RequestButton onClick={onRequest} />
        </section>
      </main>
      <footer className="auth-footer"><span>CATELLI DAY</span><span>FAI CLICK. RACCOLGI. DIVERTITI.</span></footer>
    </div>
  );
}

function AppHeader({ state, view, onNavigate, onRequest, onLogout, muted, onToggleMute }: {
  state: GameState;
  view: View;
  onNavigate: (view: View) => void;
  onRequest: () => void;
  onLogout: () => void;
  muted: boolean;
  onToggleMute: () => void;
}) {
  return (
    <header className="app-header">
      <div className="header-logo-group"><button className="logo-button" onClick={() => onNavigate('lobby')}><Logo compact /></button></div>
      <nav className="main-nav" aria-label="Navigazione principale">
        <button className={view === 'lobby' ? 'active' : ''} onClick={() => onNavigate('lobby')}><DoorOpen size={16} />Lobby</button>
        <button className={view === 'game' ? 'active' : ''} onClick={() => onNavigate('game')}><Gamepad2 size={16} />Gioco</button>
        <button className={view === 'stats' ? 'active' : ''} onClick={() => onNavigate('stats')}><Trophy size={16} />Statistiche</button>
      </nav>
      <div className="header-actions">
        <button className="icon-button sound-toggle" onClick={onToggleMute} title={muted ? 'Attiva audio' : 'Disattiva audio'}>{muted ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
        <div className="header-user"><span className="avatar avatar-small">{initials(state.user.username)}</span><div><b>{state.user.username}</b><ThemeLabel theme={state.user.theme} /></div></div>
        <button className="icon-button" onClick={onLogout} title="Esci"><LogOut size={18} /></button>
        <RequestButton iconOnly onClick={onRequest} />
      </div>
    </header>
  );
}

function SummaryChip({ icon, label, value }: { icon: ReactNode; label: string; value: string | number }) {
  return <div className="summary-chip"><span>{icon}</span><div><small>{label}</small><b>{value}</b></div></div>;
}

function LobbyScreen({ state, onCreate, onJoin, onEnter, pending }: {
  state: GameState;
  onCreate: (name: string) => Promise<void>;
  onJoin: (code: string) => Promise<void>;
  onEnter: (room: Room) => void;
  pending: boolean;
}) {
  const [name, setName] = useState('');
  const [code, setCode] = useState('');

  async function create(event: FormEvent) {
    event.preventDefault();
    try {
      await onCreate(name);
      setName('');
    } catch {
      return;
    }
  }

  async function join(event: FormEvent) {
    event.preventDefault();
    try {
      await onJoin(code);
      setCode('');
    } catch {
      return;
    }
  }

  return (
    <main className="page-container lobby-screen">
      <section className="welcome-banner">
        <div><div className="eyebrow"><Snowflake size={15} /> MISSIONE NATALE · LIVELLO 01</div><h1>Ciao, <span>{state.user.username}!</span></h1><p>La tua prossima grande vittoria inizia da qui.</p></div>
        <div className="welcome-coin"><PixelCoin /><span>1 CATELLI COIN</span></div>
      </section>
      <div className="summary-row">
        <SummaryChip icon={<Users size={20} />} label="PLAYER" value={state.summary.players} />
        <SummaryChip icon={<DoorOpen size={20} />} label="STANZE" value={state.summary.rooms} />
        <SummaryChip icon={<Coins size={20} />} label="CATELLI COIN RACCOLTI" value={money(state.summary.coins)} />
        <SummaryChip icon={<Gift size={20} />} label="PAGAMENTI" value={money(state.summary.transfers)} />
      </div>
      <div className="lobby-grid">
        <section className="pixel-panel section-panel">
          <div className="section-heading"><div><span className="section-kicker">IL TUO PARTY</span><h2>Le tue stanze</h2></div><span className="count-badge">{state.memberships.length}</span></div>
          {state.memberships.length === 0 ? (
            <div className="empty-state"><div className="empty-icon"><DoorOpen size={30} /></div><h3>Nessuna stanza, nessun problema.</h3><p>Crea una nuova partita o unisciti con un codice.</p></div>
          ) : <div className="membership-list">{state.memberships.map((membership) => (
            <article className="membership-card" key={membership.room.id}>
              <div className="room-icon"><Gamepad2 size={23} /></div>
              <div className="membership-info"><div className="room-title-row"><h3>{membership.room.name}</h3><span className="live-badge"><i /> LIVE</span></div><p><Users size={13} />{membership.players.length} player · COD {membership.room.code}</p></div>
              <div className="membership-balance"><small>IL TUO SALDO</small><b>{money(membership.players.find((player) => player.id === state.user.id)?.balance || 0)}</b></div>
              <button className="pixel-button small-button" onClick={() => onEnter(membership.room)}>ENTRA<ArrowRight size={15} /></button>
            </article>
          ))}</div>}
        </section>
        <aside className="lobby-side">
          <section className="pixel-panel mini-panel"><div className="section-kicker">NUOVA MISSIONE</div><h2>Crea una stanza</h2><p>Invita gli amici con un codice segreto.</p><form onSubmit={create} className="stack-form"><label>Nome della stanza<input value={name} onChange={(event) => setName(event.target.value)} placeholder="es. Festa di Nonna" required /></label><button className="pixel-button" disabled={pending || name.trim().length < 2} type="submit"><Plus size={17} />CREA STANZA</button></form></section>
          <section className="pixel-panel mini-panel join-panel"><div className="section-kicker"><Hash size={14} /> HAI UN CODICE?</div><h2>Unisciti al party</h2><form onSubmit={join} className="stack-form"><label>Codice stanza<input value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder="ABC123" maxLength={6} required /></label><button className="pixel-button secondary-button" disabled={pending || code.trim().length !== 6} type="submit"><UserPlus size={17} />UNISCITI</button></form></section>
        </aside>
      </div>
      <div className="lobby-bottom-grid">
        <section className="pixel-panel section-panel"><div className="section-heading"><div><span className="section-kicker">ESPLORA</span><h2>Stanze disponibili</h2></div><span className="count-badge">{state.rooms.length}</span></div><div className="room-list">{state.rooms.length === 0 ? <p className="muted-copy">Le stanze che creerai appariranno qui.</p> : state.rooms.map((room) => <div className="room-row" key={room.id}><div className="room-row-icon"><Hash size={17} /></div><div><b>{room.name}</b><small>COD {room.code} · {room.memberCount || 0} player</small></div>{room.isMember ? <button className="text-button" onClick={() => onEnter(room)}>ENTRA<ArrowRight size={14} /></button> : <button className="text-button" disabled={pending} onClick={() => onJoin(room.code)}>UNISCITI<Plus size={14} /></button>}</div>)}</div></section>
        <section className="pixel-panel section-panel"><div className="section-heading"><div><span className="section-kicker">LA SQUADRA</span><h2>Giocatori</h2></div><Users size={20} /></div><div className="global-player-list">{state.users.map((player) => <div className="global-player" key={player.id}><span className="avatar">{initials(player.username)}</span><div><b>{player.username}{player.id === state.user.id && <span className="you-badge">TU</span>}</b><ThemeLabel theme={player.theme} /></div><strong>{money(player.balance)}</strong></div>)}</div></section>
      </div>
    </main>
  );
}

function ActivityRow({ item }: { item: Membership['activity'][number] }) {
  let description: ReactNode;
  let total: string;
  let icon: ReactNode = <ArrowRight size={16} />;
  if (item.kind === 'coin') {
    description = <><b>{item.senderName}</b> ha raccolto</>;
    total = `+ ${item.count} Catelli Coin · ${money(item.amount)}`;
    icon = <Coins size={16} />;
  } else if (item.kind === 'transfer') {
    description = <><b>{item.senderName}</b> ha pagato <b>{item.receiverName}</b></>;
    total = `→ ${item.count} Catelli Coin · ${money(item.amount)}`;
  } else if (item.kind === 'settlement') {
    description = <><b>{item.senderName}</b> ha equalizzato con <b>{item.receiverName}</b></>;
    total = `↔ ${item.count} ${item.count === 1 ? 'equalizzazione' : 'equalizzazioni'} · ${money(item.amount)}`;
    icon = <Scale size={16} />;
  } else if (item.kind === 'bank_deposit') {
    description = <><b>{item.senderName}</b> ha versato al banco</>;
    total = `${item.count} ${item.count === 1 ? 'versamento' : 'versamenti'} · ${money(item.amount)}`;
    icon = <Landmark size={16} />;
  } else {
    description = <><b>{item.receiverName}</b> ha prelevato dal banco</>;
    total = `${item.count} ${item.count === 1 ? 'prelievo' : 'prelievi'} · ${money(item.amount)}`;
    icon = <Landmark size={16} />;
  }
  return <div className="activity-row"><span className={`activity-icon ${item.kind}`}>{icon}</span><p>{description}</p><strong>{total}</strong></div>;
}

type DebtPair = {
  first: Membership['players'][number];
  second: Membership['players'][number];
  firstToSecond: number;
  secondToFirst: number;
  firstSettlement: number;
  secondSettlement: number;
};

function getDebtPairs(membership: Membership) {
  const pairs = new Map<string, DebtPair>();
  for (const entry of membership.ledger) {
    const sender = membership.players.find((player) => player.id === entry.senderId);
    const receiver = membership.players.find((player) => player.id === entry.receiverId);
    if (!sender || !receiver || sender.id === receiver.id) continue;
    const first = sender.id < receiver.id ? sender : receiver;
    const second = sender.id < receiver.id ? receiver : sender;
    const key = `${first.id}-${second.id}`;
    const pair = pairs.get(key) || { first, second, firstToSecond: 0, secondToFirst: 0, firstSettlement: 0, secondSettlement: 0 };
    if (entry.kind === 'transfer') {
      if (entry.senderId === first.id) pair.firstToSecond += entry.amount;
      else pair.secondToFirst += entry.amount;
    } else if (entry.senderId === first.id) pair.firstSettlement += entry.amount;
    else pair.secondSettlement += entry.amount;
    pairs.set(key, pair);
  }
  return Array.from(pairs.values()).map((pair) => {
    const difference = pair.firstToSecond - pair.secondToFirst - pair.firstSettlement + pair.secondSettlement;
    return {
      ...pair,
      firstToSecond: difference > 0 ? difference : 0,
      secondToFirst: difference < 0 ? -difference : 0,
      amount: Math.abs(difference),
      payer: difference > 0 ? pair.first : difference < 0 ? pair.second : null,
      receiver: difference > 0 ? pair.second : difference < 0 ? pair.first : null,
    };
  });
}

function GlobalLedger({ membership, currentUser, onEqualize, pending }: {
  membership: Membership;
  currentUser: User;
  onEqualize: (receiverId: number) => void;
  pending: boolean;
}) {
  const pairs = getDebtPairs(membership);
  if (pairs.length === 0) return <div className="empty-activity"><Scale size={25} /><span>Nessun debito tra i player. Fai un pagamento per iniziare.</span></div>;
  return <><p className="ledger-note">Il globale mostra solo il debito residuo; lo storico è nel tab Attività. Equalizza è esterno al gioco e non modifica i saldi.</p><div className="debt-list">{pairs.map((pair) => {
    const isPayer = pair.payer?.id === currentUser.id;
    return <article className="debt-card" key={`${pair.first.id}-${pair.second.id}`}>
      <div className="debt-pair-heading"><div className="debt-names"><b>{pair.first.username}</b><ArrowLeftRight size={16} /><b>{pair.second.username}</b></div><span className={pair.amount === 0 ? 'settled-label' : 'debt-amount'}>{pair.amount === 0 ? 'EQUALIZZATO' : money(pair.amount)}</span></div>
      <div className="debt-directions"><span>{pair.first.username} → {pair.second.username}<b>{money(pair.firstToSecond)}</b></span><span>{pair.second.username} → {pair.first.username}<b>{money(pair.secondToFirst)}</b></span></div>
      <div className="debt-footer"><span>{pair.amount === 0 ? 'Nessun debito residuo' : `${pair.payer?.username} deve a ${pair.receiver?.username}`}</span>{pair.amount > 0 && isPayer && pair.receiver ? <button className="pixel-button small-button equalize-button" disabled={pending} onClick={() => { if (pair.receiver) onEqualize(pair.receiver.id); }}><Scale size={14} />EQUALIZZA</button> : pair.amount > 0 ? <span className="debt-wait">In attesa di {pair.payer?.username}</span> : <Check size={16} />}</div>
    </article>;
  })}</div></>;
}

function LedgerPanel({ membership, currentUser, onEqualize, pending }: {
  membership: Membership;
  currentUser: User;
  onEqualize: (receiverId: number) => void;
  pending: boolean;
}) {
  const [tab, setTab] = useState<'global' | 'activity'>('global');
  return <section className="pixel-panel activity-panel ledger-panel">
    <div className="section-heading ledger-heading"><div><span className="section-kicker">REGISTRO</span><h2>Debiti e attività</h2></div><div className="ledger-tabs" role="tablist"><button className={tab === 'global' ? 'active' : ''} onClick={() => setTab('global')} role="tab" aria-selected={tab === 'global'}>GLOBALE</button><button className={tab === 'activity' ? 'active' : ''} onClick={() => setTab('activity')} role="tab" aria-selected={tab === 'activity'}>ATTIVITÀ</button></div></div>
    {tab === 'global' ? <GlobalLedger membership={membership} currentUser={currentUser} onEqualize={onEqualize} pending={pending} /> : <><p className="ledger-note">Le isole raggruppano solo azioni identiche consecutive.</p>{membership.activity.length === 0 ? <div className="empty-activity"><PixelCoin small /><span>Il registro è vuoto. Il primo Catelli Coin è tuo!</span></div> : <div className="activity-list">{membership.activity.map((item) => <ActivityRow item={item} key={item.id} />)}</div>}</>}
  </section>;
}

function GameScreen({ state, membership, onBack, onCoin, onPay, onBankDeposit, onBankWithdraw, onEqualize, pending, availableBalance, muted, onToggleMute, onCopy }: {
  state: GameState;
  membership: Membership;
  onBack: () => void;
  onCoin: () => void;
  onPay: (receiverId: number) => void;
  onBankDeposit: () => void;
  onBankWithdraw: () => void;
  onEqualize: (receiverId: number) => void;
  pending: boolean;
  availableBalance: number;
  muted: boolean;
  onToggleMute: () => void;
  onCopy: (code: string) => void;
}) {
  const player = membership.players.find((item) => item.id === state.user.id);
  const otherPlayers = membership.players.filter((item) => item.id !== state.user.id);
  const insufficientFunds = availableBalance < 10;

  return (
    <main className="page-container game-screen">
      <div className="screen-topline"><button className="back-button" onClick={onBack}><ChevronLeft size={17} />TORNA ALLA LOBBY</button><div className="room-code"><Hash size={14} />{membership.room.code}<button onClick={() => onCopy(membership.room.code)} title="Copia codice"><Copy size={14} /></button></div></div>
      <section className="game-title-row"><div><div className="eyebrow"><Gamepad2 size={15} /> PARTITA IN CORSO</div><h1>{membership.room.name}</h1></div><span className="live-badge"><i /> SINCRONIZZATO</span></section>
      <div className="game-grid">
        <section className="pixel-panel balance-panel">
          <div className="panel-topline"><span>PLAYER 1 · {state.user.username.toUpperCase()}</span><ThemeLabel theme={state.user.theme} /></div>
          <div className="balance-heading"><span>IL TUO TESORO</span><Wallet size={21} /></div>
          <div className="big-balance">{money(player?.balance || 0)}</div>
          <div className="coin-equation"><PixelCoin small /><span>1 CATELLI COIN</span></div>
          <button className="pixel-button coin-button" onClick={onCoin} disabled={pending}><Plus size={25} /><span>AGGIUNGI CATELLI COIN</span><kbd>+</kbd></button>
          <button className="sound-note" onClick={onToggleMute}>{muted ? <VolumeX size={15} /> : <Volume2 size={15} />}{muted ? 'Audio disattivato' : 'Suono Catelli Coin attivo · clicca + per sentirlo'}</button>
          <div className="balance-stats"><div><small>RACCOLTI</small><b>{money(player?.collected || 0)}</b></div><div><small>INVIATI</small><b>{money(player?.sent || 0)}</b></div><div><small>RICEVUTI</small><b>{money(player?.received || 0)}</b></div></div>
        </section>
        <section className="pixel-panel payment-panel">
          <div className="panel-topline"><span><Users size={16} /> PAGA UN GIOCATORE</span><span className="step-badge">STEP 02</span></div>
          <h2>Invia un Catelli Coin</h2><p className="panel-description">Premi INVIA <Send size={14} /> accanto al player per inviare 1 Catelli Coin.</p>
          <div className="payment-player-list">{otherPlayers.length === 0 ? <div className="empty-state compact-empty"><Users size={25} /><h3>Il party è tutto tuo</h3><p>Invita un amico con il codice stanza.</p></div> : otherPlayers.map((item) => <div key={item.id} className="payment-player">
            <span className="avatar">{initials(item.username)}</span>
            <span className="payment-player-info"><b>{item.username}</b><small>{money(item.balance)} disponibili</small></span>
            <button className="pixel-button payment-send-button" disabled={pending || insufficientFunds} onClick={() => onPay(item.id)} aria-label={insufficientFunds ? 'Saldo insufficiente o Catelli Coin in arrivo' : `Invia 1 Catelli Coin a ${item.username}`} title={insufficientFunds ? 'Saldo insufficiente o Catelli Coin in arrivo' : `Invia 1 Catelli Coin a ${item.username}`}><Send size={16} /></button>
          </div>)}</div>
          {insufficientFunds && otherPlayers.length > 0 && <p className="insufficient-note"><CircleAlert size={14} />Saldo insufficiente o Catelli Coin in arrivo.</p>}
        </section>
      </div>
      <section className="pixel-panel bank-panel">
        <div className="bank-info"><span className="bank-icon"><Landmark size={25} /></span><div><span className="section-kicker">BANCO CONDIVISO</span><h2>La cassa della stanza</h2><p>Versa o preleva 1 Catelli Coin dal saldo comune.</p></div></div>
        <div className="bank-balance"><small>SALDO BANCO</small><b>{money(membership.room.bankBalance)}</b></div>
        <div className="bank-actions"><button className="pixel-button small-button" disabled={pending} onClick={onBankDeposit}><ArrowRight size={15} />PAGA AL BANCO</button><button className="pixel-button small-button secondary-button" disabled={pending} onClick={onBankWithdraw}><ChevronLeft size={15} />PRENDI DAL BANCO</button></div>
      </section>
      <LedgerPanel key={membership.room.id} membership={membership} currentUser={state.user} onEqualize={onEqualize} pending={pending} />
    </main>
  );
}

function StatsScreen({ state, onBack }: { state: GameState; onBack: () => void }) {
  const [roomFilter, setRoomFilter] = useState<string>('global');
  const players = useMemo(() => {
    if (roomFilter === 'global') return state.users;
    const membership = state.memberships.find((item) => String(item.room.id) === roomFilter);
    return membership?.players || state.users;
  }, [roomFilter, state]);
  const sortedBySent = [...players].sort((a, b) => b.sent - a.sent);
  const sortedByLoss = [...players].sort((a, b) => a.net - b.net);
  const topSpender = sortedBySent[0];
  const biggestLoss = sortedByLoss[0];
  const totalCoins = players.reduce((total, player) => total + player.collected, 0);

  return (
    <main className="page-container stats-screen">
      <div className="screen-topline"><button className="back-button" onClick={onBack}><ChevronLeft size={17} />TORNA ALLA LOBBY</button><span className="section-kicker">DATI AGGIORNATI IN TEMPO REALE</span></div>
      <section className="stats-title"><div><div className="eyebrow"><Trophy size={15} /> HALL OF FAME</div><h1>Chi ha fatto <span>meglio?</span></h1><p>Le classifiche della festa, senza trucchi.</p></div><select value={roomFilter} onChange={(event) => setRoomFilter(event.target.value)} aria-label="Filtra statistiche"><option value="global">Tutte le stanze</option>{state.memberships.map((membership) => <option key={membership.room.id} value={String(membership.room.id)}>{membership.room.name}</option>)}</select></section>
      <div className="award-grid">
        <article className="award-card award-gold"><div className="award-icon"><Crown size={25} /></div><div><span className="section-kicker">RE DEL TESORO</span><h2>{topSpender?.username || '—'}</h2><p>Ha speso di più</p></div><strong>{money(topSpender?.sent || 0)}</strong></article>
        <article className="award-card award-red"><div className="award-icon"><TrendingDown size={25} /></div><div><span className="section-kicker">IL PEGGIOR COLPO</span><h2>{biggestLoss?.username || '—'}</h2><p>Perdita netta maggiore</p></div><strong>{biggestLoss && biggestLoss.net < 0 ? money(Math.abs(biggestLoss.net)) : money(0)}</strong></article>
        <article className="award-card award-blue"><div className="award-icon"><Coins size={25} /></div><div><span className="section-kicker">IL RACCOLTO TOTALE</span><h2>{money(totalCoins)}</h2><p>Catelli Coin entrati in gioco</p></div><Medal size={32} /></article>
      </div>
      <section className="pixel-panel stats-table-panel"><div className="section-heading"><div><span className="section-kicker">LE CLASSIFICHE</span><h2>Tutti i player</h2></div><TrendingUp size={20} /></div><div className="table-scroll"><table><thead><tr><th>POS</th><th>Giocatore</th><th>Saldo</th><th>Raccolti</th><th>Inviati</th><th>Ricevuti</th><th>Bilancio netto</th></tr></thead><tbody>{[...players].sort((a, b) => b.sent - a.sent).map((player, index) => <tr key={player.id} className={player.id === state.user.id ? 'current-player' : ''}><td><span className={`position-badge ${index < 3 ? `top-${index + 1}` : ''}`}>{index + 1}</span></td><td><div className="table-player"><span className="avatar avatar-tiny">{initials(player.username)}</span><div><b>{player.username}{player.id === state.user.id && <span className="you-badge">TU</span>}</b><ThemeLabel theme={player.theme} /></div></div></td><td><b>{money(player.balance)}</b></td><td className="positive">+{money(player.collected)}</td><td>{money(player.sent)}</td><td className="positive">+{money(player.received)}</td><td className={player.net < 0 ? 'negative' : 'positive'}>{player.net > 0 ? '+' : ''}{money(player.net)}</td></tr>)}</tbody></table></div></section>
      <div className="stats-footnote"><ShieldCheck size={16} /> I saldi sono condivisi tra tutti i player della stanza. Ogni pagamento aggiorna entrambi i bilanci.</div>
    </main>
  );
}

export default function App() {
  const [state, setState] = useState<GameState | null>(null);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState<View>('lobby');
  const [activeRoomId, setActiveRoomId] = useState<number | null>(null);
  const [pendingActions, setPendingActions] = useState(0);
  const pending = pendingActions > 0;
  const [toast, setToast] = useState<Toast>(null);
  const [muted, setMuted] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);
  const [balanceAdjustments, setBalanceAdjustments] = useState<BalanceAdjustment[]>([]);
  const [reservedPayCoins, setReservedPayCoins] = useState<Record<number, number>>({});
  const batchesRef = useRef(new Map<string, Batch>());
  const flushChainRef = useRef<Promise<void>>(Promise.resolve());

  const loadState = useCallback(async () => {
    const result = await api<{ state: GameState }>('/api/state');
    setState(result.state);
  }, []);

  const optimisticState = useMemo(() => {
    if (!state) return null;
    if (balanceAdjustments.length === 0) return state;
    const adjustmentFor = (roomId: number, userId: number) => balanceAdjustments.find(
      (item) => item.roomId === roomId && item.userId === userId,
    )?.amount || 0;
    const adjustPlayer = (player: Player, roomId?: number): Player => {
      const amount = roomId === undefined
        ? balanceAdjustments
          .filter((item) => item.userId === player.id)
          .reduce((total, item) => total + item.amount, 0)
        : adjustmentFor(roomId, player.id);
      return amount ? { ...player, balance: player.balance + amount } : player;
    };
    return {
      ...state,
      users: state.users.map((player) => adjustPlayer(player)),
      rooms: state.rooms.map((room) => ({
        ...room,
        myBalance: room.myBalance === undefined
          ? room.myBalance
          : room.myBalance + adjustmentFor(room.id, state.user.id),
      })),
      memberships: state.memberships.map((membership) => ({
        ...membership,
        room: {
          ...membership.room,
          myBalance: membership.room.myBalance === undefined
            ? membership.room.myBalance
            : membership.room.myBalance + adjustmentFor(membership.room.id, state.user.id),
        },
        players: membership.players.map((player) => adjustPlayer(player, membership.room.id)),
      })),
    };
  }, [state, balanceAdjustments]);

  useEffect(() => {
    api<{ user: User }>('/api/me')
      .then(() => loadState())
      .catch(() => setState(null))
      .finally(() => setLoading(false));
  }, [loadState]);

  useEffect(() => {
    if (!state?.user) return;
    if (import.meta.env.VITE_REALTIME === 'polling') {
      const interval = window.setInterval(() => { void loadState().catch(() => undefined); }, 3000);
      return () => window.clearInterval(interval);
    }
    const events = new EventSource(apiPath('/api/events'));
    events.onmessage = () => { void loadState().catch(() => undefined); };
    return () => events.close();
  }, [state?.user?.id, loadState]);

  useEffect(() => {
    if (!toast || toast.pending) return;
    const timeout = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  useEffect(() => () => {
    for (const batch of batchesRef.current.values()) {
      if (batch.timer !== null) window.clearTimeout(batch.timer);
    }
    batchesRef.current.clear();
  }, []);

  useEffect(() => {
    if (state && view === 'game' && state.memberships.length === 0) setView('lobby');
  }, [state, view]);

  async function authenticated(nextState: GameState, mode: AuthMode) {
    setState(nextState);
    setView('lobby');
    setToast({ message: mode === 'register' ? 'Registrazione completata! Sei entrato come player.' : 'Login completato! Bentornato nella missione.' });
  }

  async function runAction<T extends { state: GameState }>(action: () => Promise<T>, message: string, sound?: 'coin' | 'transfer'): Promise<T> {
    setPendingActions((count) => count + 1);
    try {
      if (sound) playSound(sound, muted);
      const result = await action();
      setState(result.state);
      setToast({ message });
      return result;
    } catch (caught) {
      setToast({ message: caught instanceof Error ? caught.message : 'Errore di connessione', error: true });
      throw caught;
    } finally {
      setPendingActions((count) => Math.max(0, count - 1));
    }
  }

  function changeBalance(roomId: number, userId: number, delta: number) {
    setBalanceAdjustments((current) => {
      const existing = current.find((item) => item.roomId === roomId && item.userId === userId);
      if (!existing) return delta === 0 ? current : [...current, { roomId, userId, amount: delta }];
      return current
        .map((item) => item.roomId === roomId && item.userId === userId
          ? { ...item, amount: item.amount + delta }
          : item)
        .filter((item) => item.amount !== 0);
    });
  }

  function changeReserved(roomId: number, delta: number) {
    setReservedPayCoins((current) => ({
      ...current,
      [roomId]: Math.max(0, (current[roomId] || 0) + delta),
    }));
  }

  async function writeBatch(batch: Batch) {
    const path = batch.kind === 'pay'
      ? `/api/rooms/${batch.roomId}/pay`
      : `/api/rooms/${batch.roomId}/coins`;
    const body = batch.kind === 'pay'
      ? { receiverId: batch.receiverId, count: batch.count }
      : { count: batch.count };
    try {
      await runAction(
        () => api<{ state: GameState }>(path, { method: 'POST', body: JSON.stringify(body) }),
        batchMessage(batch),
      );
    } catch {
      await loadState().catch(() => undefined);
    } finally {
      if (batch.kind === 'coin') {
        changeBalance(batch.roomId, batch.senderId, -batch.count * 10);
      } else {
        changeBalance(batch.roomId, batch.senderId, batch.count * 10);
        if (batch.receiverId !== undefined) {
          changeBalance(batch.roomId, batch.receiverId, -batch.count * 10);
        }
        changeReserved(batch.roomId, -batch.count);
      }
    }
  }

  function flushBatch(key: string) {
    const batch = batchesRef.current.get(key);
    if (!batch) return;
    batchesRef.current.delete(key);
    if (batch.timer !== null) window.clearTimeout(batch.timer);
    flushChainRef.current = flushChainRef.current
      .then(() => writeBatch(batch))
      .catch(() => undefined);
  }

  function queueBatch(kind: 'coin' | 'pay', roomId: number, receiver?: { id: number; username: string }) {
    if (!state || (kind === 'pay' && !receiver)) return;
    const key = kind === 'pay' ? `pay:${roomId}:${receiver?.id}` : `coin:${roomId}`;
    const batch: Batch = batchesRef.current.get(key) || {
      key,
      kind,
      roomId,
      senderId: state.user.id,
      receiverId: receiver?.id,
      username: receiver?.username,
      count: 0,
      timer: null,
    };
    batch.count += 1;
    batchesRef.current.set(key, batch);
    if (kind === 'coin') {
      changeBalance(roomId, state.user.id, 10);
    } else if (receiver) {
      changeBalance(roomId, state.user.id, -10);
      changeBalance(roomId, receiver.id, 10);
      changeReserved(roomId, 1);
    }
    setToast({ message: batchMessage(batch), pending: true });
    playSound(kind === 'pay' ? 'transfer' : 'coin', muted);
    if (batch.count >= maxBatchCoins) {
      flushBatch(key);
    } else {
      if (batch.timer !== null) window.clearTimeout(batch.timer);
      batch.timer = window.setTimeout(() => { flushBatch(key); }, batchWindowMs);
    }
  }

  async function createRoom(name: string) {
    const result = await runAction(() => api<{ state: GameState; roomId: number }>('/api/rooms', { method: 'POST', body: JSON.stringify({ name }) }), 'Nuova stanza creata!');
    setActiveRoomId(result.roomId);
    setView('game');
  }

  async function joinRoom(code: string) {
    const result = await runAction(() => api<{ state: GameState; roomId: number }>('/api/rooms/join', { method: 'POST', body: JSON.stringify({ code }) }), 'Ti sei unito al party!');
    setActiveRoomId(result.roomId);
    setView('game');
  }

  function addCoin(roomId: number) {
    queueBatch('coin', roomId);
  }

  function pay(receiverId: number, roomId: number) {
    const receiver = state?.users.find((player) => player.id === receiverId);
    if (receiver) queueBatch('pay', roomId, receiver);
  }

  async function bankDeposit(roomId: number) {
    await runAction(() => api<{ state: GameState }>(`/api/rooms/${roomId}/bank/deposit`, { method: 'POST' }), 'Versamento al banco effettuato', 'transfer').catch(() => undefined);
  }

  async function bankWithdraw(roomId: number) {
    await runAction(() => api<{ state: GameState }>(`/api/rooms/${roomId}/bank/withdraw`, { method: 'POST' }), 'Prelievo dal banco effettuato', 'transfer').catch(() => undefined);
  }

  async function equalize(receiverId: number, roomId: number) {
    await runAction(() => api<{ state: GameState }>(`/api/rooms/${roomId}/equalize`, { method: 'POST', body: JSON.stringify({ receiverId }) }), 'Debito equalizzato!', 'transfer').catch(() => undefined);
  }

  async function logout() {
    for (const batch of batchesRef.current.values()) {
      if (batch.timer !== null) window.clearTimeout(batch.timer);
    }
    batchesRef.current.clear();
    setBalanceAdjustments([]);
    setReservedPayCoins({});
    await api('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    setState(null);
    setView('lobby');
    setActiveRoomId(null);
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setToast({ message: `Codice ${code} copiato!` });
    } catch {
      setToast({ message: `Codice stanza: ${code}` });
    }
  }

  if (loading) return <LoadingScreen />;
  if (requestOpen) return <FeatureRequestScreen theme={state?.user.theme || 'metal-slug'} initialName={state?.user.username || ''} onBack={() => setRequestOpen(false)} />;
  if (!state) return <AuthScreen onAuthenticated={authenticated} onRequest={() => setRequestOpen(true)} />;

  const displayState = optimisticState || state;
  const activeMembership = displayState.memberships.find((membership) => membership.room.id === activeRoomId) || displayState.memberships[0];
  const serverMembership = state.memberships.find((membership) => membership.room.id === activeMembership?.room.id);
  const confirmedBalance = serverMembership?.players.find((player) => player.id === state.user.id)?.balance || 0;
  const confirmedAvailableBalance = confirmedBalance
    - (activeMembership ? reservedPayCoins[activeMembership.room.id] || 0 : 0) * 10;

  return (
    <div className="app-shell" data-theme={displayState.user.theme}>
      <AppHeader state={displayState} view={view} onNavigate={(nextView) => { if (nextView === 'game' && !activeMembership) setToast({ message: 'Crea o unisciti prima a una stanza', error: true }); else setView(nextView); }} onRequest={() => setRequestOpen(true)} onLogout={logout} muted={muted} onToggleMute={() => setMuted((value) => !value)} />
      <div className="app-background" aria-hidden="true"><div className="background-grid" /><div className="background-glow" /></div>
      {view === 'lobby' && <LobbyScreen state={displayState} onCreate={createRoom} onJoin={joinRoom} onEnter={(room) => { setActiveRoomId(room.id); setView('game'); }} pending={pending} />}
      {view === 'game' && activeMembership && <GameScreen state={displayState} membership={activeMembership} onBack={() => setView('lobby')} onCoin={() => { if (activeRoomId !== activeMembership.room.id) setActiveRoomId(activeMembership.room.id); void addCoin(activeMembership.room.id); }} onPay={(receiverId) => pay(receiverId, activeMembership.room.id)} onBankDeposit={() => void bankDeposit(activeMembership.room.id)} onBankWithdraw={() => void bankWithdraw(activeMembership.room.id)} onEqualize={(receiverId) => void equalize(receiverId, activeMembership.room.id)} pending={pending} availableBalance={confirmedAvailableBalance} muted={muted} onToggleMute={() => setMuted((value) => !value)} onCopy={copyCode} />}
      {view === 'stats' && <StatsScreen state={displayState} onBack={() => setView('lobby')} />}
      <footer className="app-request-footer"><RequestButton onClick={() => setRequestOpen(true)} /></footer>
      {toast && <div className={`toast ${toast.error ? 'toast-error' : ''}`} role="status">{toast.error ? <CircleAlert size={18} /> : toast.pending ? <Clock size={18} /> : <Check size={18} />}<span>{toast.message}</span><button onClick={() => setToast(null)} aria-label="Chiudi">×</button></div>}
    </div>
  );
}
