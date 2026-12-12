import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError, message } from "../api";

type Creator = { id: string; email: string; displayName: string; revokedAt: string | null };
type Page = { items: Creator[]; hasMore: boolean };

export function PortalCreators({ endpoint, code, onDenied }: {
  endpoint: string; code: string; onDenied: () => void;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<"match_creator">("match_creator");
  const [page, setPage] = useState<Page>();
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const lock = useRef(false);
  // Keep uncertain requests in memory so a retry cannot create a second access.
  const intent = useRef<{ body: string; key: string } | null>(null);
  const revokeKeys = useRef(new Map<string, string>());
  const fail = useCallback((cause: unknown) => {
    if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403)) onDenied();
    else setError(message(cause));
  }, [onDenied]);

  useEffect(() => {
    let live = true;
    setPage(undefined);
    void api<Page>(endpoint + "/search", { search: "", limit: 20, offset })
      .then(result => { if (live) setPage(result); })
      .catch(cause => { if (live) fail(cause); });
    return () => { live = false; };
  }, [endpoint, offset, revision, fail]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(""); setNotice("");
    const body = { email: email.trim().toLowerCase(), password, role, displayName: name.trim() };
    const fingerprint = JSON.stringify(body);
    if (intent.current?.body !== fingerprint) intent.current = { body: fingerprint, key: crypto.randomUUID() };
    try {
      const created = await api<Creator>(endpoint, body, intent.current.key);
      setNotice(`Acceso creado para ${created.email}. Puede ingresar en el panel de referidos con su correo y contraseña.`);
      setPassword(""); setEmail(""); setName(""); intent.current = null;
      setOffset(0); setRevision(value => value + 1);
    } catch (cause) { fail(cause); }
    finally { lock.current = false; setBusy(false); }
  }

  async function revoke(creator: Creator) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError(""); setNotice("");
    const key = revokeKeys.current.get(creator.id) ?? crypto.randomUUID();
    revokeKeys.current.set(creator.id, key);
    try {
      await api(endpoint + "/revoke", { creatorId: creator.id }, key);
      revokeKeys.current.delete(creator.id);
      setNotice(`Acceso revocado para ${creator.email}.`);
      setRevision(value => value + 1);
    } catch (cause) { fail(cause); }
    finally { lock.current = false; setBusy(false); }
  }

  return <section className="panel portal-access" aria-labelledby="portal-creators-title">
    <h2 id="portal-creators-title">Crear usuario</h2>
    <p>Creá un acceso para el código {code}. Su rol será Creador de partidas y podrá crear partidas gratis y partidas del ranking exclusivo habilitado para este código.</p>
    <form onSubmit={create} aria-busy={busy} aria-label="Crear usuario referido">
      <fieldset disabled={busy}>
        <legend>Nuevo usuario</legend>
        <label>Nombre del usuario<input autoComplete="off" maxLength={60} value={name} onChange={event => setName(event.target.value)} /></label>
        <label>Email del usuario<input type="email" autoComplete="off" required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} /></label>
        <label>Rol<select value={role} onChange={event => { if (event.target.value === "match_creator") setRole("match_creator"); }}>
          <option value="match_creator">Creador de partidas</option>
        </select></label>
        <label>Contraseña del usuario<input type="password" autoComplete="new-password" required minLength={12} maxLength={128} value={password} onChange={event => setPassword(event.target.value)} /></label>
        <p>Usá al menos 12 caracteres. Compartí las credenciales con la persona que va a crear partidas.</p>
        <button className="primary" type="submit">{busy ? "Guardando…" : "Crear usuario"}</button>
      </fieldset>
    </form>
    {error && <p role="alert">{error} <button type="button" disabled={busy} onClick={() => setRevision(value => value + 1)}>Reintentar listado</button></p>}
    {notice && <p role="status">{notice} <a href="/referidos" target="_blank" rel="noopener noreferrer">Abrir ingreso de referidos</a></p>}
    {!page && !error && <p role="status">Cargando usuarios…</p>}
    {page && <>
      <ul className="portal-records" aria-label="Usuarios del código">
        {page.items.map(creator => <li key={creator.id}>
          <strong>{creator.displayName || creator.email}</strong><p>{creator.email} · Creador de partidas · {creator.revokedAt ? "Revocado" : "Activo"}</p>
          {!creator.revokedAt && <button type="button" disabled={busy} onClick={() => void revoke(creator)}>Revocar acceso de {creator.email}</button>}
        </li>)}
      </ul>
      {!page.items.length && <p>Todavía no hay usuarios en esta página.</p>}
      <div className="portal-actions">
        <button type="button" disabled={busy || !offset} onClick={() => setOffset(value => value - 20)}>Usuarios anteriores</button>
        <button type="button" disabled={busy || !page.hasMore} onClick={() => setOffset(value => value + 20)}>Más usuarios</button>
      </div>
    </>}
  </section>;
}
