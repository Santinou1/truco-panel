import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api, ApiError, message } from "../api";
import "./announcements-admin.css";

type Terms = {
  version: number;
  service: { enabled: boolean; message: string };
  modal: { enabled: boolean; title: string; message: string; revision: number };
};

export function AnnouncementsAdmin({onDenied}: {onDenied: (status: 401 | 403) => void}) {
  const [terms, setTerms] = useState<Terms>();
  const [draft, setDraft] = useState<Terms>();
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [preview, setPreview] = useState(false);
  const lock = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();

  useEffect(() => {
    let active = true;
    setError("");
    void api<Terms>("/admin/announcements").then(current => {
      if (active) {setTerms(current); setDraft(current); setSaved(false);}
    }).catch(cause => {
      if (!active) return;
      if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403)) onDenied(cause.status);
      else setError(message(cause));
    });
    return () => {active = false;};
  }, [attempt, onDenied]);

  useEffect(() => {
    if (!preview) return;
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, [preview]);

  const valid = draft && draft.service.message.trim() && draft.modal.title.trim() && draft.modal.message.trim();
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!terms || !draft || lock.current) return;
    if (!valid) {setError("Completá el título y los mensajes antes de guardar."); return;}
    lock.current = true; setBusy(true); setError(""); setSaved(false);
    try {
      const current = await api<Terms>("/admin/announcements", {
        expectedVersion: terms.version,
        service: draft.service,
        modal: {enabled: draft.modal.enabled, title: draft.modal.title, message: draft.modal.message},
      });
      setTerms(current); setDraft(current); setSaved(true);
    } catch (cause) {
      if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403)) onDenied(cause.status);
      else setError(message(cause));
    } finally {lock.current = false; setBusy(false);}
  }

  return (
    <main className="page announcements-admin">
      <header>
        <span className="eyebrow">COMUNICACIÓN DEL SALÓN</span>
        <h1>Avisos y novedades</h1>
        <p>Administrá el aviso de servicio y el anuncio que ven los jugadores al entrar.</p>
      </header>
      {error && <p className="error-banner" role="alert">{error}</p>}
      {saved && <p className="notice-admin-saved" role="status">Avisos guardados. El juego mostrará la actualización al volver al salón o en la próxima consulta.</p>}
      {!draft && !error && <p role="status">Consultando los avisos…</p>}
      {draft && (
        <form onSubmit={event => void save(event)}>
          <fieldset className="panel" disabled={busy}>
            <legend>Franja de servicio</legend>
            <p>Mensaje visible en el acceso, el salón y la billetera.</p>
            <label className="notice-admin-toggle">
              <input type="checkbox" checked={draft.service.enabled}
                onChange={event => {setSaved(false); setDraft({...draft, service: {...draft.service, enabled: event.target.checked}});}} />
              Mostrar aviso de servicio
            </label>
            <label htmlFor={id + "-service"}>Mensaje de servicio</label>
            <textarea id={id + "-service"} maxLength={1000} rows={5} required value={draft.service.message}
              onChange={event => {setSaved(false); setDraft({...draft, service: {...draft.service, message: event.target.value}});}} />
          </fieldset>
          <fieldset className="panel" disabled={busy}>
            <legend>Anuncio en modal</legend>
            <p>Se abre al entrar al acceso, al salón, al ranking o a la billetera. Se puede cerrar y volver a consultar con «Ver aviso».</p>
            <label className="notice-admin-toggle">
              <input type="checkbox" checked={draft.modal.enabled}
                onChange={event => {setSaved(false); setDraft({...draft, modal: {...draft.modal, enabled: event.target.checked}});}} />
              Mostrar anuncio en modal
            </label>
            <label htmlFor={id + "-title"}>Título del anuncio</label>
            <input id={id + "-title"} type="text" maxLength={120} required value={draft.modal.title}
              onChange={event => {setSaved(false); setDraft({...draft, modal: {...draft.modal, title: event.target.value}});}} />
            <label htmlFor={id + "-modal"}>Mensaje del anuncio</label>
            <textarea id={id + "-modal"} maxLength={1000} rows={10} required value={draft.modal.message}
              onChange={event => {setSaved(false); setDraft({...draft, modal: {...draft.modal, message: event.target.value}});}} />
            <p className="muted">Al cambiar el anuncio o volver a activarlo, aparecerá de nuevo a quienes ya lo cerraron. Las partidas en curso no se interrumpen.</p>
            <button type="button" className="quiet" disabled={!valid} onClick={() => setPreview(true)}>Vista previa del modal</button>
          </fieldset>
          <div className="notice-admin-actions">
            <button type="submit" className="primary" disabled={busy}>{busy ? "Guardando…" : "Guardar avisos"}</button>
            <button type="button" className="quiet" disabled={busy} onClick={() => setAttempt(value => value + 1)}>Recargar configuración</button>
          </div>
        </form>
      )}
      {!draft && error && <button onClick={() => setAttempt(value => value + 1)}>Reintentar</button>}
      <dialog ref={dialog} className="panel notice-admin-preview" aria-labelledby={id + "-preview"}
        onKeyDown={event => {
          if (event.key === "Tab") {event.preventDefault(); dialog.current?.querySelector<HTMLButtonElement>("button")?.focus();}
        }}
        onCancel={event => {event.preventDefault(); setPreview(false);}}>
        <span className="eyebrow">VISTA PREVIA · LA PULPERÍA</span>
        <h2 id={id + "-preview"}>{draft?.modal.title}</h2>
        <p>{draft?.modal.message}</p>
        <button type="button" className="primary" autoFocus onClick={() => setPreview(false)}>Entendido</button>
      </dialog>
    </main>
  );
}
