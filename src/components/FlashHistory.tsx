import { useEffect, useId, useRef, useState } from "react";
import { api, ApiError, message } from "../api";
import type { FlashHistoryData, FlashHistoryMatch } from "../flash-admin";
import { FLASH_MULTIPLIERS, flashMoney } from "../flash-admin.mjs";
import {
  flashHistoryCount,
  flashHistoryMultiplier,
  flashHistoryPayout,
  flashHistoryPlayerName,
  flashHistoryPotStatus,
  flashHistoryStatus,
  flashObservedFrequency,
} from "../flash-history.mjs";
import "./flash-history.css";

const dates = new Intl.DateTimeFormat("es-AR", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Argentina/Buenos_Aires",
});
type Denied = (status: 401 | 403) => void;
function HistoryMatch({ match }: { match: FlashHistoryMatch }) {
  const title = useId();
  const payout = flashHistoryPayout(match);
  const winner = match.players.find(
    (player) => player.userId === match.winnerUserId,
  );
  return (
    <article
      className="flash-history-match"
      aria-labelledby={title}
      data-match-id={match.matchId}
      data-match-status={match.status}
      data-pot-status={match.potStatus}
    >
      <header>
        <time dateTime={match.createdAt}>
          Iniciada {dates.format(new Date(match.createdAt))}
        </time>
        <span className={`flash-history-state ${match.status}`}>
          {flashHistoryStatus(match.status)}
        </span>
      </header>
      <h3 id={title} className="flash-history-players">
        {match.players.map((player, index) => (
          <span className="flash-history-player" key={player.userId}>
            <strong>{flashHistoryPlayerName(player)}</strong>
            {player.username &&
              player.username !== flashHistoryPlayerName(player) && (
                <small>@{player.username}</small>
              )}
            {index === 0 && (
              <span className="flash-history-vs" aria-hidden="true">
                vs.
              </span>
            )}
          </span>
        ))}
      </h3>
      <dl className="flash-history-details">
        <div>
          <dt>Entrada por jugador</dt>
          <dd>{flashMoney(match.entryFeeMinor)}</dd>
        </div>
        <div>
          <dt>Multiplicador sorteado</dt>
          <dd className="flash-history-drawn">
            {flashHistoryMultiplier(match.multiplierBps)}
          </dd>
        </div>
        <div>
          <dt>Ganador confirmado</dt>
          <dd data-winner-id={winner?.userId}>
            {(winner ? flashHistoryPlayerName(winner) : null) ??
              (match.status === "active"
                ? "Pendiente"
                : "Sin ganador confirmado")}
          </dd>
        </div>
        <div>
          <dt>Premio neto acreditado</dt>
          <dd
            data-history-payout
            data-payout-minor={payout !== null ? match.payoutMinor! : undefined}
          >
            {payout ?? "—"}
          </dd>
        </div>
      </dl>
      <footer>
        <span>{flashHistoryPotStatus(match.potStatus)}</span>
        {match.closedAt && (
          <time dateTime={match.closedAt}>
            Cerrada {dates.format(new Date(match.closedAt))}
          </time>
        )}
      </footer>
    </article>
  );
}

export function FlashHistory({ onDenied }: { onDenied: Denied }) {
  const title = useId();
  const rowsId = useId();
  const [data, setData] = useState<FlashHistoryData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const navigating = useRef(true);
  const focusAfterRead = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const cursor = cursors[page];
  useEffect(() => {
    let active = true;
    navigating.current = true;
    setLoading(true);
    setError("");
    setData(null);
    const query = new URLSearchParams({ limit: "20" });
    if (cursor) query.set("cursor", cursor);
    void api<FlashHistoryData>("/admin/flash/matches?" + query)
      .then((value) => {
        if (!active) return;
        setData(value);
        if (focusAfterRead.current) {
          heading.current?.focus();
          focusAfterRead.current = false;
        }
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
        if (active) {
          navigating.current = false;
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [cursor, revision, onDenied]);

  function refresh(firstPage: boolean) {
    if (navigating.current) return;
    navigating.current = true;
    focusAfterRead.current = true;
    setLoading(true);
    if (firstPage) {
      setCursors([null]);
      setPage(0);
    }
    setRevision((value) => value + 1);
  }
  function previous() {
    if (navigating.current || page === 0) return;
    navigating.current = true;
    focusAfterRead.current = true;
    setLoading(true);
    setPage((value) => value - 1);
  }
  function next() {
    if (navigating.current || !data?.nextCursor) return;
    navigating.current = true;
    focusAfterRead.current = true;
    setLoading(true);
    setCursors((values) => [...values.slice(0, page + 1), data.nextCursor]);
    setPage((value) => value + 1);
  }
  const available = !!data?.scope.companyId;
  return (
    <section className="panel flash-history" aria-labelledby={title}>
      <div className="flash-admin-section-heading">
        <div>
          <h2 ref={heading} tabIndex={-1} id={title}>
            Historial de Truco Flash
          </h2>
          <p className="muted">
            Participantes, bonus sorteados y premios acreditados.
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          aria-controls={rowsId}
          onClick={() => refresh(true)}
        >
          Actualizar historial
        </button>
      </div>
      {loading && <p role="status">Consultando el historial de Truco Flash…</p>}
      {error && (
        <div className="flash-admin-feedback error" role="alert">
          <p>{error}</p>
          <button
            type="button"
            disabled={loading}
            onClick={() => refresh(false)}
          >
            Reintentar historial
          </button>
        </div>
      )}
      {data && !available && (
        <p className="muted" role="status">
          El historial no está disponible para el proveedor actual.
        </p>
      )}
      {data && available && (
        <>
          <p className="muted flash-history-scope">
            Historial completo del proveedor actual ·{" "}
            {data.scope.environment === "production" ? "Producción" : "Sandbox"}{" "}
            · Empresa {data.scope.companyId}.
          </p>
          <div
            className="flash-history-summary"
            data-total-draws={data.stats.totalDraws}
            data-unknown-draws={data.stats.unknownDraws}
          >
            <h3>Frecuencia observada de los bonus</h3>
            <p className="muted">
              Sobre <strong>{flashHistoryCount(data.stats.totalDraws)}</strong>{" "}
              sorteos de partidas en juego, finalizadas y canceladas. Las
              búsquedas en espera quedan fuera del historial. Los porcentajes
              para próximos sorteos se editan más abajo.
            </p>
            <dl className="flash-history-factors">
              {FLASH_MULTIPLIERS.map((factor) => {
                const appearances = data.stats.byMultiplier.find(
                  (value) => value.multiplierBps === factor,
                )?.appearances;
                const frequency =
                  appearances === undefined
                    ? null
                    : flashObservedFrequency(
                        appearances,
                        data.stats.totalDraws,
                      );
                return (
                  <div
                    key={factor}
                    data-multiplier={factor}
                    data-appearances={appearances}
                  >
                    <dt>{flashHistoryMultiplier(factor)}</dt>
                    <dd>
                      <strong>
                        {appearances === undefined
                          ? "—"
                          : flashHistoryCount(appearances)}
                      </strong>
                      <span>
                        {frequency ?? "—"} <small>observado</small>
                      </span>
                    </dd>
                  </div>
                );
              })}
            </dl>
            {data.stats.totalDraws === "0" && (
              <p className="muted">Todavía no hay sorteos registrados.</p>
            )}
            {BigInt(data.stats.unknownDraws) > 0n && (
              <p className="flash-history-unknown">
                Sin multiplicador registrado:{" "}
                <strong>{flashHistoryCount(data.stats.unknownDraws)}</strong>.
                Estas partidas también forman parte del total usado para las
                frecuencias.
              </p>
            )}
          </div>
          <div className="flash-history-list-heading">
            <h3>Partidas registradas</h3>
            <span>{flashHistoryCount(data.total)} en total</span>
          </div>
          <p className="muted">
            Los nombres corresponden a la partida original. El premio neto se
            muestra cuando está confirmado en la liquidación; — indica que no
            hay un pago acreditado confirmado.
          </p>
          {data.matches.length ? (
            <ol id={rowsId} className="flash-history-matches">
              {data.matches.map((match) => (
                <li key={match.matchId}>
                  <HistoryMatch match={match} />
                </li>
              ))}
            </ol>
          ) : (
            <p id={rowsId} className="flash-history-empty" role="status">
              No hay partidas de Truco Flash registradas en este proveedor.
            </p>
          )}
        </>
      )}
      <nav
        className="flash-history-pagination"
        aria-label="Páginas del historial Flash"
        aria-busy={loading}
      >
        <button
          type="button"
          disabled={loading || page === 0}
          aria-controls={rowsId}
          onClick={previous}
        >
          Anterior
        </button>
        <p role="status" aria-atomic="true">
          Página {page + 1}
          {data && available
            ? ` · ${data.matches.length} partidas en esta página`
            : ""}
        </p>
        <button
          type="button"
          disabled={loading || !available || !data?.nextCursor}
          aria-controls={rowsId}
          onClick={next}
        >
          Siguiente
        </button>
      </nav>
    </section>
  );
}
