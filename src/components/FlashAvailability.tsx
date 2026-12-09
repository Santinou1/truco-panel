import { useId } from "react";
import "./flash-availability.css";

export function FlashAvailability({
  enabled, version, loading, reading, busy, blocked, uncertain, needsRefresh,
  error, notice, onToggle, onRetry, onRefresh,
}: {
  enabled: boolean | null;
  version?: number;
  loading: boolean;
  reading: boolean;
  busy: boolean;
  blocked: boolean;
  uncertain: boolean;
  needsRefresh: boolean;
  error: string;
  notice: string;
  onToggle: () => void;
  onRetry: () => void;
  onRefresh: () => void;
}) {
  const id = useId();
  const unavailable = enabled === null;
  const status = unavailable ? "Estado no disponible" : enabled ? "Activo" : "En mantenimiento";
  return (
    <section className="panel flash-availability" aria-labelledby={id+"-title"}
      aria-busy={busy || reading} data-flash-availability-version={version}>
      <div className="flash-admin-section-heading">
        <h2 id={id+"-title"}>Disponibilidad de Truco Flash</h2>
        <button type="button" onClick={onRefresh} disabled={loading || reading || busy || blocked || uncertain}>
          {reading ? "Actualizando estado…" : "Actualizar estado"}
        </button>
      </div>
      <div className="flash-availability-row">
        <div>
          <span id={id+"-label"}>Truco Flash habilitado</span>
          <strong id={id+"-state"} className="flash-availability-state" data-state={unavailable ? "unknown" : enabled ? "active" : "maintenance"}>
            {status}
          </strong>
        </div>
        <button type="button" role="switch" aria-checked={enabled === true}
          aria-labelledby={id+"-label"} aria-describedby={id+"-state "+id+"-help"}
          className="flash-availability-switch"
          disabled={loading || reading || busy || blocked || uncertain || needsRefresh || unavailable}
          onClick={onToggle}>
          <span aria-hidden="true" />
        </button>
      </div>
      <p id={id+"-help"} className="muted">
        Al desactivar se cancelan todas las búsquedas que esperan rival, sin cobrar entrada.
        Las partidas ya creadas, incluida la ruleta, continúan hasta terminar.
      </p>
      {(loading || busy || notice) && <p className="flash-admin-feedback" role="status">
        {loading ? "Consultando estado…" : busy ? "Guardando estado…" : notice}
      </p>}
      {error && <p className="flash-admin-feedback error" role="alert">{error}</p>}
      {uncertain && <button type="button" onClick={onRetry} disabled={busy || blocked || reading}>
        Reintentar cambio de estado
      </button>}
    </section>
  );
}
