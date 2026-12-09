import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { api, ApiError, message } from "../api";
import type {
  FlashAdminData,
  FlashAvailabilityBody,
  FlashPlayer,
  FlashSaveBody,
  FlashSettings,
} from "../flash-admin";
import {
  FLASH_MULTIPLIERS,
  flashMoney,
  flashPercentText,
  parseFlashPercent,
  parseFlashProbabilities,
} from "../flash-admin.mjs";
import "./flash-admin.css";
import { FlashHistory } from "./FlashHistory";
import { FlashAvailability } from "./FlashAvailability";
import { flashAvailability, newerFlashSettings, sameFlashPolicy } from "../flash-availability.mjs";

type Denied = (status: 401 | 403) => void;
type Draft = { percentages: string[]; players: FlashPlayer[] };
type Lookup = {
  query: string;
  players?: FlashPlayer[];
  hasMore?: boolean;
  error?: string;
};
const endpoint = "/admin/flash";
const policyConflictMessage = "La configuración cambió en otra sesión. Conservamos tu borrador. Descartá y recargá la versión vigente antes de volver a guardar.";
const count = new Intl.NumberFormat("es-AR");
const date = new Intl.DateTimeFormat("es-AR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Argentina/Buenos_Aires",
});
function toDraft(settings: FlashSettings): Draft {
  return {
    percentages: FLASH_MULTIPLIERS.map((factor) => {
      const value = settings.probabilities.find(
        (row) => row.multiplierBps === factor,
      );
      return value ? flashPercentText(value.probabilityBps) : "";
    }),
    players: [...settings.restrictedPlayers],
  };
}
function samePlayers(first: FlashPlayer[], second: FlashPlayer[]) {
  return (
    JSON.stringify(first.map((player) => player.userId).sort()) ===
    JSON.stringify(second.map((player) => player.userId).sort())
  );
}

export function FlashAdmin({ onDenied }: { onDenied: Denied }) {
  const title = useId();
  const searchId = useId();
  const resultsId = useId();
  const totalId = useId();
  const [data, setData] = useState<FlashAdminData | null>(null);
  const [settings, setSettings] = useState<FlashSettings | null>(null);
  const [latestSettings, setLatestSettings] = useState<FlashSettings | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [knownVersion, setKnownVersion] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [availabilityUncertain, setAvailabilityUncertain] = useState(false);
  const [availabilityNeedsRefresh, setAvailabilityNeedsRefresh] = useState(false);
  const [availabilityError, setAvailabilityError] = useState("");
  const [availabilityNotice, setAvailabilityNotice] = useState("");
  const [search, setSearch] = useState("");
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [searchAttempt, retrySearch] = useState(0);
  const saving = useRef(false);
  const readingLock = useRef(false);
  const pending = useRef<{ key: string; body: FlashSaveBody } | null>(null);
  const availabilityPending = useRef<{ key: string; body: FlashAvailabilityBody } | null>(null);
  const latestSettingsRef = useRef<FlashSettings | null>(null);
  const baselineRef = useRef<FlashSettings | null>(null);
  const mounted = useRef(true);
  const searchInput = useRef<HTMLInputElement>(null);
  const suggestions = useRef<HTMLUListElement>(null);
  const frozen = busy || uncertain || availabilityBusy || availabilityUncertain;
  const parsed = parseFlashProbabilities(draft?.percentages ?? []);
  const dirty =
    !!draft &&
    !!settings &&
    (draft.percentages.some(
      (value, index) =>
        parseFlashPercent(value) !==
        settings.probabilities.find(
          (row) => row.multiplierBps === FLASH_MULTIPLIERS[index],
        )?.probabilityBps,
    ) ||
      !samePlayers(draft.players, settings.restrictedPlayers));
  const query = search.trim();
  const searchActive = !!draft && !frozen && query.length >= 2;
  const currentLookup = searchActive && lookup?.query === query ? lookup : null;
  const selected = new Set(draft?.players.map((player) => player.userId));

  const receiveSettings = useCallback((incoming: FlashSettings, replaceDraft = false) => {
    const latest = newerFlashSettings(latestSettingsRef.current,incoming) as FlashSettings;
    latestSettingsRef.current = latest;
    setLatestSettings(latest);
    setKnownVersion(current => Math.max(current,latest.version));
    if (replaceDraft || !baselineRef.current) {
      baselineRef.current = latest;
      setSettings(latest);
      setDraft(toDraft(latest));
      setConflict(false);
    } else if (sameFlashPolicy(baselineRef.current,latest)) {
      // A pure availability change can safely advance the draft's CAS version.
      // Its field values and any uncertain operation body remain untouched.
      baselineRef.current = latest;
      setSettings(latest);
      setConflict(false);
      setError(current => current === policyConflictMessage ? "" : current);
    } else {
      setConflict(true);
      setError(policyConflictMessage);
    }
    return latest;
  }, []);

  useEffect(() => {
    mounted.current = true;
    let active = true;
    void api<FlashAdminData>(endpoint)
      .then((value) => {
        if (!active) return;
        const latest = receiveSettings(value.settings,true);
        setData({...value,settings:latest});
      })
      .catch((cause) => {
        if (!active) return;
        if (
          cause instanceof ApiError &&
          (cause.status === 401 || cause.status === 403)
        )
          onDenied(cause.status);
        else setError(message(cause));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      mounted.current = false;
    };
  }, [onDenied,receiveSettings]);

  useEffect(() => {
    if (!searchActive) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const value = await api<{ players: FlashPlayer[]; hasMore?: boolean }>(
          endpoint + "/players/search",
          { search: query },
        );
        if (active) setLookup({ query, ...value });
      } catch (cause) {
        if (!active) return;
        if (
          cause instanceof ApiError &&
          (cause.status === 401 || cause.status === 403)
        )
          onDenied(cause.status);
        else setLookup({ query, error: message(cause) });
      }
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [searchActive, query, searchAttempt, onDenied]);

  async function refresh(replaceDraft: boolean) {
    if (readingLock.current || saving.current || pending.current || availabilityPending.current) return;
    readingLock.current = true;
    setReading(true);
    setError("");
    setNotice("");
    try {
      const value = await api<FlashAdminData>(endpoint);
      if (!mounted.current) return;
      const latest = receiveSettings(value.settings,replaceDraft);
      setData({...value,settings:latest});
      setAvailabilityNeedsRefresh(false);
      setAvailabilityError("");
      if (replaceDraft || !settings) {
        setSearch("");
        setLookup(null);
        setNotice("Se cargó la configuración guardada.");
      } else setNotice("Resumen actualizado. Tu borrador se conserva.");
    } catch (cause) {
      if (!mounted.current) return;
      if (
        cause instanceof ApiError &&
        (cause.status === 401 || cause.status === 403)
      )
        onDenied(cause.status);
      else setError(message(cause));
    } finally {
      readingLock.current = false;
      if (mounted.current) setReading(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current || readingLock.current || availabilityPending.current || availabilityNeedsRefresh || !settings || !draft) return;
    if (!pending.current) {
      if (parsed.error || !parsed.probabilities || conflict) {
        setError(
          parsed.error || "Recargá la configuración vigente antes de guardar.",
        );
        return;
      }
      pending.current = {
        key: crypto.randomUUID(),
        body: {
          expectedVersion: baselineRef.current!.version,
          probabilities: parsed.probabilities.map((row) => ({
            multiplierBps: row.multiplierBps,
            probabilityBps: row.probabilityBps!,
          })),
          restrictedUserIds: draft.players
            .map((player) => player.userId)
            .sort(),
        },
      };
    }
    const operation = pending.current;
    saving.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const value = await api<FlashSettings>(
        endpoint + "/settings",
        operation.body,
        operation.key,
      );
      if (!mounted.current) return;
      pending.current = null;
      setUncertain(false);
      receiveSettings(value,true);
      setAvailabilityNeedsRefresh(false);
      setAvailabilityError("");
      setNotice(
        "Cambios guardados. Las nuevas partidas usarán esta configuración.",
      );
    } catch (cause) {
      if (!mounted.current) return;
      if (
        cause instanceof ApiError &&
        (cause.status === 401 || cause.status === 403)
      ) {
        pending.current = null;
        onDenied(cause.status);
      } else if (cause instanceof ApiError && cause.status === 409) {
        pending.current = null;
        setUncertain(false);
        setConflict(true);
        setError(policyConflictMessage);
      } else if (
        !(cause instanceof ApiError) ||
        cause.status === 0 ||
        cause.status === 408 ||
        cause.status >= 500
      ) {
        setUncertain(true);
        setError(
          "No pudimos confirmar el guardado. Reintentá para confirmar la misma operación; tu borrador se conserva.",
        );
      } else {
        pending.current = null;
        setUncertain(false);
        setError(message(cause));
      }
    } finally {
      saving.current = false;
      if (mounted.current) setBusy(false);
    }
  }

  async function changeAvailability() {
    if (saving.current || readingLock.current || pending.current) return;
    if (!availabilityPending.current) {
      const current = latestSettingsRef.current;
      const enabled = flashAvailability(current);
      if (enabled === null || !current || availabilityNeedsRefresh) return;
      availabilityPending.current = {key:crypto.randomUUID(),body:{enabled:!enabled,expectedVersion:current.version}};
    }
    const operation = availabilityPending.current;
    saving.current = true;
    setAvailabilityBusy(true);
    setAvailabilityError("");
    setAvailabilityNotice("");
    try {
      const value = await api<FlashSettings>(endpoint+"/availability",operation.body,operation.key);
      if (!mounted.current) return;
      availabilityPending.current = null;
      setAvailabilityUncertain(false);
      setAvailabilityNeedsRefresh(false);
      const latest = receiveSettings(value);
      const availability = flashAvailability(latest);
      setAvailabilityNotice(availability === null ? "Estado no disponible. Actualizá para volver a consultarlo."
        : availability ? "Truco Flash activado."
          : "Truco Flash en mantenimiento. Las búsquedas en espera se cancelaron sin cobrar entrada.");
    } catch (cause) {
      if (!mounted.current) return;
      if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403)) {
        availabilityPending.current = null;
        setAvailabilityUncertain(false);
        onDenied(cause.status);
      } else if (cause instanceof ApiError && cause.status === 409) {
        availabilityPending.current = null;
        setAvailabilityUncertain(false);
        setAvailabilityNeedsRefresh(true);
        try {
          const value = await api<FlashAdminData>(endpoint);
          if (!mounted.current) return;
          const latest = receiveSettings(value.settings);
          setData({...value,settings:latest});
          setAvailabilityNeedsRefresh(false);
          setAvailabilityError("El estado cambió en otra sesión. Se actualizó el estado guardado; tu borrador de porcentajes y usuarios se conserva.");
        } catch (readError) {
          if (!mounted.current) return;
          if (readError instanceof ApiError && (readError.status === 401 || readError.status === 403)) onDenied(readError.status);
          else setAvailabilityError("El estado cambió en otra sesión. Actualizá el estado antes de volver a cambiarlo; tu borrador se conserva.");
        }
      } else if (!(cause instanceof ApiError) || cause.status === 0 || cause.status === 408 || cause.status >= 500) {
        setAvailabilityUncertain(true);
        setAvailabilityError("No pudimos confirmar el cambio de estado. Reintentá para confirmar la misma operación; tu borrador se conserva.");
      } else {
        availabilityPending.current = null;
        setAvailabilityUncertain(false);
        setAvailabilityError(message(cause));
      }
    } finally {
      saving.current = false;
      if (mounted.current) setAvailabilityBusy(false);
    }
  }

  function addPlayer(player: FlashPlayer) {
    if (!draft || selected.has(player.userId) || frozen) return;
    if (draft.players.length >= 1000) {
      setError("La lista admite hasta 1.000 usuarios.");
      return;
    }
    setDraft({ ...draft, players: [...draft.players, player] });
    setSearch("");
    setLookup(null);
    setNotice("");
    searchInput.current?.focus();
  }

  const overview = data?.overview;
  const scope = overview?.scope;
  return (
    <main className="page flash-admin">
      <header className="flash-admin-heading">
        <div>
          <span className="eyebrow">LA CASA · JUEGO RÁPIDO</span>
          <h1 id={title}>Truco Flash</h1>
          <p className="muted">
            Actividad, probabilidades y emparejamiento de las mesas Flash.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refresh(false)}
          disabled={loading || reading || frozen}
        >
          {reading ? "Actualizando…" : "Actualizar resumen"}
        </button>
      </header>
      {error && (
        <p className="flash-admin-feedback error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="flash-admin-feedback" role="status">
          {notice}
        </p>
      )}
      {loading && <p role="status">Consultando Truco Flash…</p>}
      {!loading && !data && (
        <button
          type="button"
          disabled={reading}
          onClick={() => void refresh(true)}
        >
          Reintentar consulta
        </button>
      )}
      <FlashAvailability enabled={flashAvailability(latestSettings)} version={latestSettings?.version}
        loading={loading} reading={reading} busy={availabilityBusy} blocked={busy || uncertain}
        uncertain={availabilityUncertain} needsRefresh={availabilityNeedsRefresh}
        error={availabilityError} notice={availabilityNotice}
        onToggle={() => void changeAvailability()} onRetry={() => void changeAvailability()}
        onRefresh={() => void refresh(false)} />
      {overview && (
        <section
          className="panel flash-admin-overview"
          aria-labelledby={title + "-overview"}
        >
          <div className="flash-admin-section-heading">
            <h2 id={title + "-overview"}>Actividad de Truco Flash</h2>
            <span className="muted">
              Entradas ARS · Comisión {data.commissionBps / 100}%
            </span>
          </div>
          <dl className="flash-admin-metrics">
            {(
              [
                ["Esperando rival", overview.waitingPlayers],
                ["Partidas en juego", overview.activeMatches],
                ["Finalizadas", overview.finishedMatches],
                ["Canceladas", overview.cancelledMatches],
                ["Liquidadas", overview.settledMatches],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{count.format(value)}</dd>
              </div>
            ))}
          </dl>
          <div
            className="flash-admin-stakes"
            aria-label="Actividad por entrada"
          >
            {overview.stakes.map((stake) => (
              <article key={stake.entryFeeMinor}>
                <h3>{flashMoney(String(stake.entryFeeMinor))}</h3>
                <p>
                  <strong>{count.format(stake.waitingPlayers)}</strong>{" "}
                  esperando rival
                </p>
                <p>
                  <strong>{count.format(stake.activeMatches)}</strong> partidas
                  en juego
                </p>
              </article>
            ))}
          </div>
          <h3>Importes de partidas liquidadas</h3>
          <p className="muted">
            Historial acumulado del proveedor actual
            {scope
              ? ` · ${scope.environment === "production" ? "Producción" : "Sandbox"}${scope.companyId ? ` · Empresa ${scope.companyId}` : ""}`
              : ""}
            . Las esperas muestran los jugadores online de Flash.
          </p>
          {overview.financials ? (
            <dl className="flash-admin-financials">
              {(
                [
                  ["Entradas recaudadas", overview.financials.entryTotalMinor],
                  ["Premios brutos", overview.financials.prizeMinor],
                  [
                    "Comisión de La Pulpería",
                    overview.financials.commissionMinor,
                  ],
                  [
                    "Premios netos para ganadores",
                    overview.financials.payoutMinor,
                  ],
                  [
                    "Diferencia entre entradas y premios (antes de otros costos)",
                    overview.financials.netPlatformMinor,
                  ],
                ] as const
              ).map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd
                    className={value.startsWith("-") ? "negative" : undefined}
                  >
                    {flashMoney(value)}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="muted">
              No hay información financiera disponible para el proveedor actual.
            </p>
          )}
        </section>
      )}
      <FlashHistory onDenied={onDenied} />
      {draft && settings && (
        <form
          className="panel flash-admin-editor"
          aria-labelledby={title + "-settings"}
          onSubmit={(event) => void save(event)}
          data-flash-settings-version={settings.version}
        >
          <div className="flash-admin-section-heading">
            <h2 id={title + "-settings"}>
              Configuración de las próximas partidas
            </h2>
            <small className="muted">
              Versión {settings.version} ·{" "}
              {date.format(new Date(settings.updatedAt))}
            </small>
          </div>
          <p className="muted">
            Los cambios se aplican a nuevos sorteos y a búsquedas que aún
            esperan rival. Las partidas ya iniciadas conservan sus condiciones.
          </p>
          {knownVersion > settings.version && !conflict && (
            <p className="flash-admin-feedback" role="status">
              Hay una configuración más reciente. Tu borrador conserva la
              versión que cargaste.
            </p>
          )}
          <fieldset disabled={frozen} aria-describedby={totalId}>
            <legend>Probabilidades del bonus</legend>
            <p className="muted">
              Los cinco porcentajes deben sumar 100%. Podés usar hasta dos
              decimales; 0% desactiva ese bonus.
            </p>
            <div className="flash-admin-probabilities">
              {FLASH_MULTIPLIERS.map((factor, index) => (
                <label key={factor}>
                  Bonus ×{factor / 10000}
                  <span className="flash-admin-percent-input">
                    <input
                      type="text"
                      inputMode="decimal"
                      required
                      maxLength={6}
                      aria-label={`Probabilidad ×${factor / 10000} (%)`}
                      aria-invalid={
                        parseFlashPercent(draft.percentages[index]) === null ||
                        undefined
                      }
                      value={draft.percentages[index]}
                      onChange={(event) => {
                        const text = event.target.value;
                        setDraft((current) =>
                          current
                            ? {
                                ...current,
                                percentages: current.percentages.map(
                                  (value, i) => (i === index ? text : value),
                                ),
                              }
                            : current,
                        );
                        setNotice("");
                      }}
                    />
                    <span aria-hidden="true">%</span>
                  </span>
                </label>
              ))}
            </div>
            <p
              id={totalId}
              className={`flash-admin-total${parsed.error ? " invalid" : ""}`}
              role="status"
              aria-atomic="true"
            >
              Total:{" "}
              {parsed.totalBps === null
                ? "completá los porcentajes"
                : flashPercentText(parsed.totalBps) + "%"}
              {parsed.error && <small>{parsed.error}</small>}
            </p>
          </fieldset>
          <fieldset disabled={frozen} className="flash-admin-restrictions">
            <legend>Usuarios que no se enfrentarán entre sí</legend>
            <p className="muted">
              Los usuarios de esta lista no pueden ser rivales entre sí en Truco
              Flash. Sí pueden jugar contra cualquiera que esté fuera de la
              lista. Sus cuentas y las partidas del salón siguen disponibles.
            </p>
            <label htmlFor={searchId}>Buscar usuario para agregar</label>
            <input
              id={searchId}
              ref={searchInput}
              type="search"
              value={search}
              maxLength={100}
              aria-controls={resultsId}
              autoComplete="off"
              placeholder="Nombre o usuario · al menos 2 caracteres"
              onChange={(event) => {
                setSearch(event.target.value);
                setLookup(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.preventDefault();
                if (event.key === "ArrowDown") {
                  const first =
                    suggestions.current?.querySelector<HTMLButtonElement>(
                      "button:not(:disabled)",
                    );
                  if (first) {
                    event.preventDefault();
                    first.focus();
                  }
                }
              }}
            />
            {searchActive && !currentLookup && (
              <p role="status">Buscando usuarios…</p>
            )}
            {currentLookup?.error && (
              <p role="alert">
                {currentLookup.error}{" "}
                <button
                  type="button"
                  onClick={() => retrySearch((value) => value + 1)}
                >
                  Reintentar búsqueda
                </button>
              </p>
            )}
            {currentLookup?.players && (
              <>
                <ul
                  id={resultsId}
                  ref={suggestions}
                  className="flash-admin-search-results"
                  aria-label="Usuarios encontrados"
                >
                  {currentLookup.players.map((player) => (
                    <li key={player.userId}>
                      <button
                        type="button"
                        disabled={selected.has(player.userId)}
                        aria-label={`Agregar a ${player.displayName} a la lista`}
                        onClick={() => addPlayer(player)}
                      >
                        <span>
                          <strong>{player.displayName}</strong>
                          <small>
                            {player.username
                              ? "@" + player.username
                              : "Sin nombre de usuario"}
                          </small>
                        </span>
                        <span>
                          {selected.has(player.userId)
                            ? "Agregado"
                            : "Agregar +"}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                {!currentLookup.players.length && (
                  <p role="status">No encontramos usuarios con esa búsqueda.</p>
                )}
                {currentLookup.hasMore && (
                  <p className="muted">
                    Hay más resultados. Escribí un nombre más preciso.
                  </p>
                )}
              </>
            )}
            <div className="flash-admin-list-heading">
              <h3>Lista de exclusión mutua</h3>
              <span>{count.format(draft.players.length)} usuarios</span>
            </div>
            {draft.players.length ? (
              <ul
                className="flash-admin-selected"
                aria-label="Usuarios que no se enfrentarán entre sí"
              >
                {draft.players.map((player) => (
                  <li key={player.userId}>
                    <span>
                      <strong>{player.displayName}</strong>
                      <small>
                        {player.username
                          ? "@" + player.username
                          : "Sin nombre de usuario"}
                      </small>
                    </span>
                    <button
                      type="button"
                      className="quiet"
                      aria-label={`Quitar a ${player.displayName} de la lista`}
                      onClick={() => {
                        setDraft((current) =>
                          current
                            ? {
                                ...current,
                                players: current.players.filter(
                                  (value) => value.userId !== player.userId,
                                ),
                              }
                            : current,
                        );
                        setNotice("");
                      }}
                    >
                      Quitar <span aria-hidden="true">×</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">La lista está vacía.</p>
            )}
          </fieldset>
          <footer className="flash-admin-save">
            <p>
              {uncertain
                ? "El guardado sigue pendiente de confirmación. Reintentá la misma operación."
                : conflict
                  ? "Tu borrador sigue disponible; recargá la versión vigente para continuar."
                  : dirty
                    ? "Tenés cambios sin guardar."
                    : "Estás viendo la configuración guardada."}
            </p>
            <div>
              <button
                type="button"
                disabled={frozen || reading}
                onClick={() => void refresh(true)}
              >
                Descartar borrador y recargar
              </button>
              <button
                type="submit"
                className="primary"
                disabled={
                  busy ||
                  reading ||
                  availabilityBusy ||
                  availabilityUncertain ||
                  availabilityNeedsRefresh ||
                  (!uncertain && (!!parsed.error || !dirty || conflict))
                }
              >
                {busy
                  ? "Guardando…"
                  : uncertain
                    ? "Reintentar guardado"
                    : "Guardar cambios"}
              </button>
            </div>
          </footer>
        </form>
      )}
    </main>
  );
}
