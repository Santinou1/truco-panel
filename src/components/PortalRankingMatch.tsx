import { useEffect, useState } from "react";
import { api, ApiError, message } from "../api";
import { AssignedMatchesAdmin } from "./AssignedMatchesAdmin";
import type { PortalAccount } from "./ReferralPortal";

type Ranking = {
  title: string;
  prizePool: number;
  code: string;
  alias: string | null;
  entryFee: number;
  winPoints: number;
  lossPoints: number;
};
type Props = { account: PortalAccount; onDenied: () => void; apiBase?: string };

export function PortalRankingMatch({
  account,
  onDenied,
  apiBase = "/referral-portal",
}: Props) {
  const [ranking, setRanking] = useState<Ranking | null>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setRanking(undefined);
    setError("");
    void api<{ ranking: Ranking | null }>(apiBase + "/ranking")
      .then((result) => {
        if (active) setRanking(result.ranking);
      })
      .catch((cause) => {
        if (!active) return;
        if (
          cause instanceof ApiError &&
          (cause.status === 401 || cause.status === 403)
        )
          onDenied();
        else setError(message(cause));
      });
    return () => {
      active = false;
    };
  }, [apiBase, onDenied, attempt]);
  if (error)
    return (
      <section className="panel portal-section" role="alert">
        <p>{error}</p>
        <button onClick={() => setAttempt((value) => value + 1)}>
          Reintentar ranking exclusivo
        </button>
      </section>
    );
  if (ranking === undefined)
    return <p role="status">Consultando el ranking de este código…</p>;
  if (!ranking)
    return (
      <section className="panel portal-section">
        <h2>Ranking exclusivo no habilitado</h2>
        <p>
          El administrador general puede habilitarlo para{" "}
          {account.alias ?? account.code} desde Referidos.
        </p>
        <button onClick={() => setAttempt((value) => value + 1)}>
          Actualizar ranking exclusivo
        </button>
      </section>
    );
  return (
    <>
      <section
        className="panel portal-notice"
        aria-label="Reglas del ranking exclusivo"
      >
        <strong>
          {ranking.title} · {ranking.alias ?? ranking.code}
        </strong>
        <p>
          ${new Intl.NumberFormat("es-AR").format(ranking.prizePool)}{" "}
          ARS/semanales. Cierre: sábados a las 23:59, hora argentina.
        </p>
        <p>
          El enlace reserva dos lugares para cuentas verificadas con este
          código. Pueden entrar a la espera sin partidas previas, depósitos ni
          saldo. Al marcar Listo se valida la entrada de $1.000 ARS por jugador;
          se cobra al iniciar, cuando ambos están listos. Victoria: 2 puntos;
          derrota: 1 punto.
        </p>
      </section>
      <AssignedMatchesAdmin
        key={account.id + ":ranking"}
        gameUrl={import.meta.env.VITE_GAME_URL || "http://localhost:5174"}
        onDenied={onDenied}
        ranking
        embedded
        referralLabel={account.alias ?? account.code}
        endpoint={apiBase + "/ranking-matches"}
      />
    </>
  );
}

export function PortalMatchWorkspace({
  account,
  onDenied,
  apiBase = "/referral-portal",
}: Props) {
  const [mode, setMode] = useState<"free" | "ranking">("free");
  return (
    <>
      <nav className="portal-actions" aria-label="Tipo de partida del referido">
        <button
          type="button"
          className={mode === "free" ? "primary" : "secondary"}
          aria-current={mode === "free" ? "page" : undefined}
          onClick={() => setMode("free")}
        >
          Crear partida gratis
        </button>
        <button
          type="button"
          className={mode === "ranking" ? "primary" : "secondary"}
          aria-current={mode === "ranking" ? "page" : undefined}
          onClick={() => setMode("ranking")}
        >
          Crear partida de ranking
        </button>
      </nav>
      {mode === "ranking" ? (
        <PortalRankingMatch
          account={account}
          apiBase={apiBase}
          onDenied={onDenied}
        />
      ) : (
        <AssignedMatchesAdmin
          key={account.id + ":free"}
          gameUrl={import.meta.env.VITE_GAME_URL || "http://localhost:5174"}
          onDenied={onDenied}
          free
          embedded
          referralLabel={account.alias ?? account.code}
          endpoint={apiBase + "/free-matches"}
        />
      )}
    </>
  );
}
