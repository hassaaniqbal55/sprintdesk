import { useEffect, useRef } from 'react';
import { AlertCircle, Layers3, X } from 'lucide-react';

export const columns = [
  { id: 'todo', label: 'To Do' },
  { id: 'in-progress', label: 'In Progress' },
  { id: 'done', label: 'Done' },
];
export const priorities = ['Low', 'Medium', 'High'];
const dateFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
export const formatDate = (date) => dateFormat.format(new Date(`${date}T00:00:00Z`));
export const formatTimestamp = (date) => new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium', timeStyle: 'short',
}).format(new Date(date));

export function Brand() {
  return <div className="brand"><span className="brand-icon"><Layers3 size={20} /></span>SprintDesk</div>;
}

export function Avatar({ name, className = '' }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join('').toUpperCase();
  const tone = [...name].reduce((sum, letter) => sum + letter.codePointAt(0), 0) % 4;
  return <span className={`avatar tone-${tone} ${className}`} aria-hidden="true">{initials}</span>;
}

export function ErrorMessage({ message, children }) {
  if (!message) return null;
  return <div className="error-message" role="alert"><AlertCircle size={17} /><span>{message}</span>{children}</div>;
}

export function Modal({ title, onClose, children, wide = false }) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);
  return (
    <dialog
      className={`modal ${wide ? 'modal-wide' : ''}`}
      ref={dialog}
      aria-labelledby="dialog-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
    >
      <header className="modal-header">
        <h2 id="dialog-title">{title}</h2>
        <button className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={20} /></button>
      </header>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}
