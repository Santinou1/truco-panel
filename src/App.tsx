import { TournamentAdmin } from "./components/TournamentAdmin";
import { AssignedMatchesAdmin } from "./components/AssignedMatchesAdmin";
import { DailyRankingAdmin } from "./components/DailyRankingAdmin";
import { LobbyActivityAdmin } from "./components/LobbyActivityAdmin";
import { FiatGamesAdmin } from "./components/FiatGamesAdmin";
import { FlashAdmin } from "./components/FlashAdmin";
import { FiatTransfersAdmin } from "./components/FiatTransfersAdmin";
import { ReferralsAdmin } from "./components/ReferralsAdmin";
import { SupportAdmin } from "./components/SupportAdmin";
import { AnnouncementsAdmin } from "./components/AnnouncementsAdmin";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, message, navigate } from "./api";
import { Access } from "./components/Access";
import { Admin } from "./components/Admin";
import { asset } from "./catalog";
import type { User } from "./types";

export function App() {
  const [section, setSection] = useState<
    "catalog" | "tournaments" | "assigned-matches" | "free-matches" | "ranking" | "lobby" | "flash" | "fiat-games" | "fiat-transfers" | "referrals" | "support" | "announcements"
  >("catalog");
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [google, setGoogle] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const gameUrl = import.meta.env.VITE_GAME_URL || "http://localhost:5174";
  const accept = useCallback(async (next: User) => {
    setUser(next);
    setError("");
    navigate("/", { replace: true });
  }, []);
  useEffect(() => {
    let live = true;
    setBooting(true);
    setBootError(false);
    void (async () => {
      try {
        const providers = await api<{ googlePanel: boolean }>(
          "/auth/providers",
        );
        if (!live) return;
        setGoogle(providers.googlePanel);
        const current = await api<User>("/users/me");
        if (live) await accept(current);
      } catch (cause) {
        if (!live) return;
        if (!(cause instanceof ApiError && cause.status === 401)) {
          setError(message(cause));
          setBootError(true);
        } else {
          const oauthError = new URLSearchParams(location.search).has("error");
          navigate("/", { replace: true });
          if (oauthError)
            setError(
              "No se completó el ingreso con Google. Volvé a intentarlo.",
            );
        }
      } finally {
        if (live) setBooting(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [accept, attempt]);
  const run = (work: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    void work()
      .catch((cause) => setError(message(cause)))
      .finally(() => {
        lock.current = false;
        setBusy(false);
      });
  };
  const denied = useCallback((status: 401 | 403) => {
    if (status === 401) {
      setUser(null);
      navigate("/", { replace: true });
      setError("Tu sesión venció. Volvé a ingresar.");
    } else {
      setUser((current) => (current ? { ...current, role: "user" } : null));
      setError("Tu cuenta ya no tiene permisos de administración.");
    }
  }, []);
  const logout = () =>
    run(async () => {
      try {
        await api("/auth/logout", {});
      } catch (cause) {
        if (!(cause instanceof ApiError && cause.status === 401)) throw cause;
      }
      setUser(null);
      navigate("/", { replace: true });
    });
  return (
    <div className={user ? "workspace" : "entry"}>
      <a href="#main-content" className="skip-link">
        Saltar al contenido
      </a>
      {user && (
        <aside className="sidebar">
          <a href="/" className="brand">
            La Pulpería<span>ADMINISTRACIÓN</span>
          </a>
          <div className="sidebar-rule" />
          <span className="eyebrow">LA CASA</span>
          <nav aria-label="Administración">
            {user.role === "super_admin" && (
              <>
                <button
                  aria-current={section === "catalog" ? "page" : undefined}
                  onClick={() => setSection("catalog")}
                >
                  ▦ Catálogo y precios
                </button>
                <button
                  aria-current={section === "tournaments" ? "page" : undefined}
                  onClick={() => setSection("tournaments")}
                >
                  ♠ Torneos
                </button>
                <button
                  aria-current={section === "assigned-matches" ? "page" : undefined}
                  onClick={() => setSection("assigned-matches")}
                >
                  Partidas por usuario
                </button>
                <button
                  aria-current={section === "ranking" ? "page" : undefined}
                  onClick={() => setSection("ranking")}
                >
                  ▤ Ranking diario
                </button>
                <button
                  aria-current={section === "lobby" ? "page" : undefined}
                  onClick={() => setSection("lobby")}
                >
                  Actividad del salón
                </button>
                <button
                  aria-current={section === "flash" ? "page" : undefined}
                  onClick={() => setSection("flash")}
                >
                  Truco Flash
                </button>
                <button
                  aria-current={section === "fiat-games" ? "page" : undefined}
                  onClick={() => setSection("fiat-games")}
                >
                  Mesas con patacones reales
                </button>
                <button
                  aria-current={section === "fiat-transfers" ? "page" : undefined}
                  onClick={() => setSection("fiat-transfers")}
                >
                  Auditoría de transferencias
                </button>
                <button
                  aria-current={section === "referrals" ? "page" : undefined}
                  onClick={() => setSection("referrals")}
                >
                  Referidos
                </button>
                <button aria-current={section === "free-matches" ? "page" : undefined} onClick={() => setSection("free-matches")}>Crear partida gratis</button>
                <button
                  aria-current={section === "support" ? "page" : undefined}
                  onClick={() => setSection("support")}
                >
                  Ticketera
                </button>
                <button aria-current={section === "announcements" ? "page" : undefined}
                  onClick={() => setSection("announcements")}>
                  Avisos y novedades
                </button>
              </>
            )}
            <a href={gameUrl} target="_blank" rel="noreferrer">
              <span aria-hidden="true">↗</span> Abrir el juego
            </a>
          </nav>
          <div className="sidebar-bottom">
            <img src={asset("economia/cofre-cerrado.png")} alt="" />
            <p>
              Las cuentas claras.
              <br />
              La casa en orden.
            </p>
            <small>La Pulpería · Truco argentino</small>
          </div>
        </aside>
      )}
      <div className="workspace-body">
        <header className="topbar">
          {user ? (
            <span className="breadcrumb">
              La casa <span>/</span> Administración
            </span>
          ) : (
            <a className="brand" href="/">
              La Pulpería<span>ADMINISTRACIÓN</span>
            </a>
          )}
          {user ? (
            <div className="session">
              <span>
                <strong>{user.email || user.displayName}</strong>
                <small>
                  {user.role === "super_admin"
                    ? "Superadministrador"
                    : "Sin permisos de administración"}
                </small>
              </span>
              <button className="quiet" onClick={logout} disabled={busy}>
                Salir
              </button>
            </div>
          ) : (
            <a className="game-link" href={gameUrl}>
              Ir al juego ↗
            </a>
          )}
        </header>
        <div id="main-content" tabIndex={-1}>
          {error && (
            <div className="error-banner" role="alert">
              {error}
              <button
                className="quiet"
                aria-label="Cerrar mensaje"
                onClick={() => setError("")}
              >
                ×
              </button>
            </div>
          )}
          {booting ? (
            <main className="empty-state" role="status">
              Preparando la casa…
            </main>
          ) : bootError ? (
            <main className="empty-state">
              <h1>No pudimos conectar</h1>
              <p>Reintentá para consultar tu sesión.</p>
              <button onClick={() => setAttempt((value) => value + 1)}>
                Reintentar conexión
              </button>
            </main>
          ) : !user ? (
            <><Access onSuccess={accept} run={run} busy={busy} google={google} /><p className="portal-access"><a href="/referidos">Ingresar al panel exclusivo de referidos →</a></p></>
          ) : user.role === "super_admin" ? (
            section === "announcements" ? (
              <AnnouncementsAdmin key={user.id} onDenied={denied} />
            ) : section === "ranking" ? (
              <DailyRankingAdmin key={user.id} onDenied={denied} />
            ) : section === "assigned-matches" ? (
              <AssignedMatchesAdmin key={user.id} gameUrl={gameUrl} onDenied={denied} />
            ) : section === "lobby" ? (
              <LobbyActivityAdmin key={user.id} onDenied={denied} />
            ) : section === "flash" ? (
              <FlashAdmin key={user.id} onDenied={denied} />
            ) : section === "fiat-games" ? (
              <FiatGamesAdmin key={user.id} onDenied={denied} />
            ) : section === "fiat-transfers" ? (
              <FiatTransfersAdmin key={user.id} onDenied={denied} />
            ) : section === "referrals" ? (
              <ReferralsAdmin key={user.id} userId={user.id} onDenied={denied} onCreateMatch={() => setSection("free-matches")} />
            ) : section === "free-matches" ? (
              <AssignedMatchesAdmin key={user.id + ":free"} gameUrl={gameUrl} onDenied={denied} free />
            ) : section === "support" ? (
              <SupportAdmin key={user.id} onDenied={denied} />
            ) : section === "tournaments" ? (
              <TournamentAdmin
                key={user.id}
                userId={user.id}
                onDenied={denied}
              />
            ) : (
              <Admin key={user.id} onDenied={denied} />
            )
          ) : (
            <main className="page">
              <section className="panel empty-state">
                <span className="eyebrow">ACCESO RESTRINGIDO</span>
                <h1>Este panel es privado</h1>
                <p>Tu cuenta no tiene permisos de superadministrador.</p>
                <p><a href="/referidos">Ingresar con mis credenciales del panel de referidos →</a></p>
                <button className="primary" onClick={logout} disabled={busy}>
                  Ingresar con otra cuenta
                </button>
              </section>
            </main>
          )}
        </div>
      </div>
    </div>
  );
}
