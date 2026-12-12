import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api, ApiError, message } from "../api";
import "./assigned-matches-admin.css";

type Player = {
  id: string;
  displayName: string;
  username: string | null;
  email: string | null;
};
type PlayerResults = { items: Player[]; hasMore: boolean };
type PlayerLookup = { query: string } & (
  | { results: PlayerResults; error?: never }
  | { error: string; results?: never }
);
type Invitation = {
  path: string;
  expiresAt: string;
  rankingCurrency?: "ARS" | "PLAY_CHIP";
  referral?: string;
  referralCode?: string;
  entryFee?: number;
  commissionBps?: number;
};
type MatchRules = { target: 15 | 30; flor: boolean };
type Denied = (status: 401 | 403) => void;
const argentinaTime = new Intl.DateTimeFormat("es-AR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Argentina/Buenos_Aires",
});

function reportError(
  error: unknown,
  onDenied: Denied,
  setError: (text: string) => void,
) {
  if (
    error instanceof ApiError &&
    (error.status === 401 || error.status === 403)
  ) {
    onDenied(error.status);
  } else {
    setError(message(error));
  }
}

function PlayerPicker({
  label,
  player,
  otherId,
  disabled,
  onSelect,
  onDenied,
  endpoint,
  free,
  scopedPlayers,
}: {
  label: string;
  player: Player | null;
  otherId?: string;
  disabled: boolean;
  onSelect: (player: Player | null) => void;
  onDenied: Denied;
  endpoint: string;
  free: boolean;
  scopedPlayers: boolean;
}) {
  const inputId = useId();
  const resultsId = useId();
  const input = useRef<HTMLInputElement>(null);
  const suggestions = useRef<HTMLUListElement>(null);
  const [search, setSearch] = useState("");
  const [lookup, setLookup] = useState<PlayerLookup | null>(null);
  const [attempt, setAttempt] = useState(0);
  const query = search.trim();
  const shouldSearch = !player && !disabled && query.length >= 2;
  const current = shouldSearch && lookup?.query === query ? lookup : null;
  const results = current?.results;

  useEffect(() => {
    if (!shouldSearch) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const results = await api<PlayerResults>(endpoint + "/players/search", {
          search: query,
        });
        if (active) setLookup({ query, results });
      } catch (cause) {
        if (active)
          reportError(cause, onDenied, (error) => setLookup({ query, error }));
      }
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [shouldSearch, query, attempt, onDenied, endpoint]);

  return (
    <div className="assigned-player">
      <label htmlFor={inputId}>{label}</label>
      <input
        id={inputId}
        ref={input}
        value={search}
        onChange={(event) => {
          const next = event.target.value;
          if (next.trim() !== query) setLookup(null);
          setSearch(next);
          if (player) onSelect(null);
        }}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown") return;
          const first = suggestions.current?.querySelector<HTMLButtonElement>(
            "button:not(:disabled)",
          );
          if (!first) return;
          event.preventDefault();
          first.focus();
        }}
        type="search"
        maxLength={254}
        placeholder={scopedPlayers ? "Nombre o usuario del jugador" : "Nombre, usuario, correo o ID"}
        autoComplete="off"
        aria-controls={results?.items.length ? resultsId : undefined}
        disabled={disabled}
      />
      {shouldSearch && !current && (
        <p className="muted" role="status">
          Buscando…
        </p>
      )}
      {current?.error && (
        <>
          <p role="alert">{current.error}</p>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setLookup(null);
              setAttempt((value) => value + 1);
              input.current?.focus();
            }}
          >
            Reintentar búsqueda
          </button>
        </>
      )}
      {player && (
        <p role="status">
          <strong>{player.displayName}</strong> · {player.email ?? (scopedPlayers ? "Jugador vinculado" : "Invitado")}
        </p>
      )}
      {results && (
        <>
          <p role="status" className="muted">
            {results.items.length
              ? results.hasMore
                ? "Más de 10 resultados. Podés afinar la búsqueda."
                : "Elegí la cuenta."
              : free
                ? "No encontramos jugadores con esa búsqueda."
                : "No encontramos cuentas verificadas con esa búsqueda."}
          </p>
          {!!results.items.length && (
            <ul
              id={resultsId}
              ref={suggestions}
              className="assigned-results"
              aria-label={`Sugerencias para ${label.toLowerCase()}`}
            >
              {results.items.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className="secondary"
                    disabled={disabled || item.id === otherId}
                    onClick={() => {
                      onSelect(item);
                      setSearch(
                        item.username ? "@" + item.username : item.email ?? item.id,
                      );
                      setLookup(null);
                      input.current?.focus();
                    }}
                  >
                    <strong>
                      {item.displayName}
                      {item.username && ` · @${item.username}`}
                    </strong>
                    <small>
                      {item.email ?? (scopedPlayers ? "Jugador vinculado" : "Invitado")}
                      {item.id === otherId && " · Ya elegido"}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

export function AssignedMatchesAdmin({
  gameUrl,
  onDenied,
  free = false,
  ranking = false,
  embedded = false,
  endpoint: customEndpoint,
  scopedPlayers = false,
  referralLabel = "TrucoGold",
}: {
  gameUrl: string;
  onDenied: Denied;
  free?: boolean;
  ranking?: boolean;
  embedded?: boolean;
  endpoint?: string;
  scopedPlayers?: boolean;
  referralLabel?: string;
}) {
  const endpoint = customEndpoint ?? (free ? "/admin/referrals/open-matches" : "/admin/assigned-matches");
  const open = free || ranking;
  const Container = embedded ? "div" : "main";
  const Heading = embedded ? "h2" : "h1";
  const [one, setOne] = useState<Player | null>(null);
  const [two, setTwo] = useState<Player | null>(null);
  const [target, setTarget] = useState<MatchRules["target"]>(30);
  const [flor, setFlor] = useState(false);
  const [win, setWin] = useState("");
  const [loss, setLoss] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<
    | (Invitation & MatchRules & {
        title: string;
        winPoints: number;
        lossPoints: number;
      })
    | null
  >(null);
  const [copyStatus, setCopyStatus] = useState("");
  const intent = useRef<{ body: string; key: string } | null>(null);
  const linkInput = useRef<HTMLInputElement>(null);
  const link = result ? new URL(result.path, gameUrl).href : "";

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      (!open && (!one || !two || one.id === two.id || !win || !loss)) || saving
    ) return;
    const body = open ? {target, flor} : {
      playerOneId: one!.id, playerTwoId: two!.id, target, flor,
      winPoints: Number(win), lossPoints: Number(loss),
    };
    const fingerprint = JSON.stringify(body);
    if (intent.current?.body !== fingerprint) {
      intent.current = { body: fingerprint, key: crypto.randomUUID() };
    }
    setSaving(true);
    setError("");
    setCopyStatus("");
    try {
      const invitation = await api<Invitation>(
        endpoint,
        body,
        intent.current.key,
      );
      setResult({
        ...invitation,
        title: open ? "la partida" : `${one!.displayName} vs. ${two!.displayName}`,
        target: body.target,
        flor: body.flor,
        winPoints: ranking ? 2 : free ? 0 : Number(win),
        lossPoints: ranking ? 1 : free ? 0 : Number(loss),
      });
      intent.current = null;
      setWin("");
      setLoss("");
    } catch (cause) {
      reportError(cause, onDenied, setError);
    } finally {
      setSaving(false);
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link);
      setCopyStatus("Enlace copiado.");
    } catch {
      linkInput.current?.focus();
      linkInput.current?.select();
      setCopyStatus("El enlace está seleccionado para que puedas copiarlo.");
    }
  }

  return (
    <Container className={embedded ? undefined : "page"}>
      <section
        className="panel assigned-matches"
        aria-labelledby="assigned-matches-title"
      >
        <Heading id="assigned-matches-title">
          {ranking ? "Crear partida de ranking exclusivo" : free ? "Crear partida gratis" : "Partidas por usuario"}
        </Heading>
        <p className="muted">
          {ranking
            ? `Compartí el enlace con dos cuentas verificadas vinculadas al referido ${referralLabel}. Pueden entrar a la espera sin partidas previas, depósitos ni saldo. La entrada de $1.000 ARS por jugador se valida al marcar Listo y se cobra al iniciar, cuando ambos están listos. Victoria +2 y derrota +1. Cierre semanal: sábados a las 23:59, hora argentina.`
            : free
            ? `Compartí el enlace con jugadores vinculados al referido de ${referralLabel}. Los primeros dos en entrar ocupan los lugares. Entrada: 0 patacones ficticios, sin saldo mínimo.`
            : "Creá una mesa privada 1 vs. 1, gratuita."}
        </p>
        {!open && <div className="assigned-grid">
          <PlayerPicker
            label="Jugador 1"
            player={one}
            otherId={two?.id}
            disabled={saving}
            onSelect={setOne}
            onDenied={onDenied}
            endpoint={endpoint}
            free={free}
            scopedPlayers={scopedPlayers}
          />
          <PlayerPicker
            label="Jugador 2"
            player={two}
            otherId={one?.id}
            disabled={saving}
            onSelect={setTwo}
            onDenied={onDenied}
            endpoint={endpoint}
            free={free}
            scopedPlayers={scopedPlayers}
          />
        </div>}
        <form onSubmit={create} aria-busy={saving}>
          <fieldset disabled={saving}>
            <legend>Reglas de la partida</legend>
            <div className="assigned-grid">
              <label>
                Puntos para ganar
                <select
                  value={target}
                  onChange={(event) =>
                    setTarget(event.currentTarget.value === "15" ? 15 : 30)
                  }
                >
                  <option value="15">15 puntos</option>
                  <option value="30">30 puntos</option>
                </select>
              </label>
              <label>
                Flor
                <select
                  value={flor ? "with" : "without"}
                  onChange={(event) =>
                    setFlor(event.currentTarget.value === "with")
                  }
                >
                  <option value="without">Sin flor</option>
                  <option value="with">Con flor</option>
                </select>
              </label>
            </div>
          </fieldset>
          {!open && <fieldset disabled={saving}>
            <legend>Ranking diario de Patacones reales</legend>
            <p className="muted">
              La jornada cuenta partidas iniciadas desde las 09:00 hasta antes
              de las 03:00 del día siguiente, hora argentina.
            </p>
            <div className="assigned-grid">
              <label>
                Puntos por victoria
                <input
                  type="number"
                  min={0}
                  max={1000}
                  step={1}
                  required
                  value={win}
                  onChange={(event) => setWin(event.target.value)}
                />
              </label>
              <label>
                Puntos que se descuentan por derrota
                <input
                  type="number"
                  min={0}
                  max={1000}
                  step={1}
                  required
                  value={loss}
                  onChange={(event) => setLoss(event.target.value)}
                />
              </label>
            </div>
          </fieldset>}
          {error && <p role="alert">{error}</p>}
          <button className="primary" disabled={saving || (!open && (!one || !two))}>
            {saving ? "Creando partida…" : "Crear partida y generar enlace"}
          </button>
        </form>
        {result && (
          <section
            className="assigned-link"
            aria-labelledby="assigned-link-title"
          >
            <h2 id="assigned-link-title" aria-live="polite">
              Enlace listo para {result.title}
            </h2>
            <p>
              {result.target} puntos · {result.flor ? "Con flor" : "Sin flor"}
            </p>
            {ranking ? (
              <p>Ranking exclusivo · {result.referral ?? result.referralCode ?? referralLabel} · Entrada: $1.000 ARS por jugador · +2 por victoria y +1 por derrota. Cupo: dos cuentas verificadas del mismo referido. Ingreso a la espera sin partidas previas, depósitos ni saldo; entrada validada al marcar Listo y cobrada al iniciar ambos listos.{result.commissionBps !== undefined && ` Comisión del pozo: ${result.commissionBps / 100}%.`}</p>
            ) : free ? (
              <><p>Gratis · Entrada: 0 patacones ficticios.</p><p>Solo pueden entrar jugadores con el referido de {result.referral ?? referralLabel}. Cupo: 2 jugadores.</p></>
            ) : (
              <p>
                Ranking diario de Patacones{" "}
                {result.rankingCurrency === "ARS" ? "reales" : "ficticios"} · +
                {result.winPoints} por victoria y −
                {result.lossPoints} por derrota.
              </p>
            )}
            <p className="muted">
              Compartí el enlace. Pueden iniciar la partida hasta el{" "}
              {argentinaTime.format(new Date(result.expiresAt))} (hora
              argentina).
            </p>
            <label htmlFor="assigned-invite-url">Enlace de la partida</label>
            <div className="assigned-inline">
              <input
                id="assigned-invite-url"
                ref={linkInput}
                readOnly
                value={link}
              />
              <button type="button" className="secondary" onClick={copyLink}>
                Copiar enlace
              </button>
            </div>
            {copyStatus && <p role="status">{copyStatus}</p>}
          </section>
        )}
      </section>
    </Container>
  );
}
