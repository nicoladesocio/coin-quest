import LadybugIcon from './LadybugIcon';

const label = 'Segnala qualcosa o richiedi un cambio';

export default function RequestButton({ onClick, iconOnly = false }: { onClick: () => void; iconOnly?: boolean }) {
  return <button type="button" className={iconOnly ? 'request-icon-button' : 'request-button'} onClick={onClick} title={label} aria-label={label}>
    <LadybugIcon size={iconOnly ? 20 : 18} />
    {!iconOnly && <span>SEGNALA QUALCOSA O RICHIEDI UN CAMBIO</span>}
  </button>;
}
