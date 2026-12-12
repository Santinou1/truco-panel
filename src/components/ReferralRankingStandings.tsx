import { useEffect, useState } from "react";
import { api } from "../api";

type Row = {
  userId: string;
  displayName: string;
  username: string | null;
  position: number;
  points: number;
  played: number;
  won: number;
  lost: number;
};
type Ranking = {
  startsAt: string;
  firstPrizeAt: string;
  isFirstPeriod: boolean;
  weekStartsAt: string;
  weekEndsAt: string;
  items: Row[];
  total: number;
  offset: number;
  limit: number;
  pendingMatches?: number;
};
const date = new Intl.DateTimeFormat("es-AR", {
  dateStyle: "medium",
  timeZone: "America/Argentina/Buenos_Aires",
});

const inputDate = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: "America/Argentina/Buenos_Aires",
});

export function ReferralRankingStandings({
  code,
  label,
  onFailure,
  onClose,
}: {
  code: string;
  label: string;
  onFailure: (cause: unknown, report: (text: string) => void) => void;
  onClose: () => void;
}) {
  const [week, setWeek] = useState("");
  const [offset, setOffset] = useState(0);
  const [ranking, setRanking] = useState<Ranking>();
  const [calendar, setCalendar] = useState<{ code: string; startsAt: string }>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setRanking(undefined);
    setError("");
    const params = new URLSearchParams({
      limit: "20",
      offset: String(offset),
      ...(week ? { week } : {}),
    });
    void api<{ ranking: Ranking }>(
      `/admin/referrals/rankings/${encodeURIComponent(code)}/standings?${params}`,
    )
      .then((data) => {
        if (active) {
          setRanking(data.ranking);
          setCalendar({ code, startsAt: data.ranking.startsAt });
        }
      })
      .catch((cause) => {
        if (active) onFailure(cause, setError);
      });
    return () => {
      active = false;
    };
  }, [code, week, offset, attempt, onFailure]);
  return (
    <section
      className="referral-ranking-standings"
      aria-labelledby="referral-ranking-results-title"
    >
      <div className="referrals-admin-actions">
        <h3 id="referral-ranking-results-title">Clasificación de {label}</h3>
        <button type="button" className="secondary" onClick={onClose}>
          Cerrar clasificación
        </button>
      </div>
      <div className="referrals-admin-actions">
        <label>
          Fecha del período a consultar
          <input
            type="date"
            min={
              calendar?.code === code && calendar.startsAt
                ? inputDate.format(new Date(calendar.startsAt))
                : undefined
            }
            value={week}
            onChange={(event) => {
              setWeek(event.target.value);
              setOffset(0);
            }}
          />
        </label>
        <button
          type="button"
          className="secondary"
          onClick={() => {
            setWeek("");
            setOffset(0);
            setAttempt((value) => value + 1);
          }}
        >
          Consultar período actual
        </button>
      </div>
      {error ? (
        <div role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="secondary"
            onClick={() => setAttempt((value) => value + 1)}
          >
            Reintentar clasificación
          </button>
        </div>
      ) : !ranking ? (
        <p role="status">Consultando clasificación…</p>
      ) : (
        <>
          <p>
            Período del {date.format(new Date(ranking.weekStartsAt))} al{" "}
            {date.format(new Date(new Date(ranking.weekEndsAt).getTime() - 1))}.
            Cierre a las 23:59:59, hora argentina.
          </p>
          {ranking.isFirstPeriod && (
            <p>
              Primera entrega de premios:{" "}
              {date.format(new Date(ranking.firstPrizeAt))}.
            </p>
          )}
          {!!ranking.pendingMatches && (
            <p role="status">
              {ranking.pendingMatches === 1
                ? "Queda 1 partida en curso que puede actualizar esta clasificación."
                : `Quedan ${ranking.pendingMatches} partidas en curso que pueden actualizar esta clasificación.`}
            </p>
          )}
          {ranking.total === 0 ? (
            <p role="status">No hay partidas puntuadas en este período.</p>
          ) : (
            <>
              <div
                className="referrals-tracking-table"
                role="region"
                aria-label={`Clasificación del período de ${label}`}
                tabIndex={0}
              >
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Puesto</th>
                      <th scope="col">Jugador</th>
                      <th scope="col">Puntos</th>
                      <th scope="col">Partidas</th>
                      <th scope="col">Ganadas</th>
                      <th scope="col">Perdidas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ranking.items.map((player) => (
                      <tr key={player.userId}>
                        <td>{player.position}</td>
                        <th scope="row">
                          {player.displayName}
                          {player.username && <small>@{player.username}</small>}
                        </th>
                        <td>{player.points}</td>
                        <td>{player.played}</td>
                        <td>{player.won}</td>
                        <td>{player.lost}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="referrals-admin-actions">
                <button
                  type="button"
                  className="secondary"
                  disabled={offset === 0}
                  onClick={() => setOffset((value) => Math.max(0, value - 20))}
                >
                  Posiciones anteriores
                </button>
                <span>
                  {offset + 1}–{Math.min(offset + ranking.limit, ranking.total)}{" "}
                  de {ranking.total}
                </span>
                <button
                  type="button"
                  className="secondary"
                  disabled={offset + ranking.limit >= ranking.total}
                  onClick={() => setOffset((value) => value + 20)}
                >
                  Posiciones siguientes
                </button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
