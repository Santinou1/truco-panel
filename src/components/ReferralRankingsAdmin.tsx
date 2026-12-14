import { useEffect, useState, type FormEvent } from "react";
import { api, message } from "../api";
import { ReferralRankingStandings } from "./ReferralRankingStandings";
import "./referral-rankings-admin.css";

export type ReferralRankingConfig = {
  code: string;
  alias: string | null;
  title: string;
  imageUrl: string;
  prizePool: number;
  enabled: boolean;
  version: number;
};
type Page = { items: ReferralRankingConfig[]; hasMore: boolean };
type Account = { id: string; displayName: string; email: string };
type Draft = Omit<ReferralRankingConfig, "alias">;
const empty = (): Draft => ({
  code: "trucogold",
  title: "Ranking Exclusivo",
  imageUrl: "/assets/referrals/trucogold.png",
  prizePool: 50000,
  enabled: true,
  version: 0,
});

async function imageData(file: File) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type))
    throw new Error("Elegí una imagen PNG, JPG o WebP.");
  if (file.size > 10 * 1024 * 1024)
    throw new Error("La imagen debe pesar hasta 10 MB.");
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width * bitmap.height > 40000000)
      throw new Error(
        "La imagen es demasiado grande. Usá una de hasta 40 megapíxeles.",
      );
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context)
      throw new Error(
        "No pudimos preparar la imagen. Podés usar su URL HTTPS.",
      );
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.82, 0.65, 0.45]) {
      const result = canvas.toDataURL("image/webp", quality);
      if (result.length <= 300000) return result;
    }
    throw new Error(
      "La imagen sigue siendo muy pesada. Elegí una más pequeña.",
    );
  } finally {
    bitmap.close();
  }
}

export function ReferralRankingsAdmin({
  onFailure,
  onChanged,
}: {
  onFailure: (cause: unknown, report: (text: string) => void) => void;
  onChanged: () => void;
}) {
  const [data, setData] = useState<Page>();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState({ search: "", offset: 0 });
  const [revision, setRevision] = useState(0);
  const [draft, setDraft] = useState<Draft>(() => ({ ...empty(), code: "" }));
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [standings, setStandings] = useState<{ code: string; label: string }>();
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({
      search: filter.search,
      offset: String(filter.offset),
      limit: "20",
    });
    void api<Page>(`/admin/referrals/rankings?${params}`)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((cause) => {
        if (active) onFailure(cause, setLoadError);
      });
    return () => {
      active = false;
    };
  }, [filter.search, filter.offset, revision, onFailure]);

  const edit = (item: ReferralRankingConfig) => {
    setDraft(item);
    setError("");
    setNotice("");
  };
  const reload = () => {
    setData(undefined);
    setLoadError("");
    setRevision((value) => value + 1);
  };
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || preparing) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = await api<ReferralRankingConfig>(
        "/admin/referrals/rankings",
        {
          code: draft.code.trim(),
          title: draft.title.trim(),
          imageUrl: draft.imageUrl.trim(),
          enabled: draft.enabled,
          prizePool: draft.prizePool,
          expectedVersion: draft.version,
        },
      );
      edit(result);
      setNotice(
        "Ranking exclusivo guardado. La imagen y la configuración ya están actualizadas.",
      );
      reload();
      onChanged();
    } catch (cause) {
      onFailure(cause, setError);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="panel referrals-admin-panel referral-rankings"
      aria-labelledby="referral-rankings-title"
    >
      <h2 id="referral-rankings-title">Rankings exclusivos</h2>
      <p>
        Configurá la tarjeta de cada código. Los administradores y creadores del
        portal eligen los puntos de cada partida. Se juega gratis por enlace,
        incluso como invitado. El ranking cierra los sábados a las 23:59:59, hora argentina.
      </p>
      <form
        className="referrals-admin-actions"
        onSubmit={(event) => {
          event.preventDefault();
          setData(undefined);
          setLoadError("");
          setFilter({ search: query.trim(), offset: 0 });
          setRevision((value) => value + 1);
        }}
      >
        <label>
          Buscar ranking por código o alias
          <input
            value={query}
            maxLength={254}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <button className="secondary">Buscar rankings</button>
        <button
          className="secondary"
          type="button"
          disabled={saving || preparing}
          onClick={() => {
            setDraft({ ...empty(), code: "" });
            setNotice("");
            setError("");
          }}
        >
          Nuevo ranking
        </button>
      </form>
      {loadError && (
        <div role="alert">
          <p>{loadError}</p>
          <button className="secondary" onClick={reload}>
            Reintentar rankings
          </button>
        </div>
      )}
      {!data && !loadError && <p role="status">Consultando rankings…</p>}
      {data && (
        <>
          {data.items.length === 0 ? (
            <p>
              No hay rankings para esta búsqueda. Podés configurar uno nuevo.
            </p>
          ) : (
            <ul className="referral-rankings-list">
              {data.items.map((item) => (
                <li key={item.code}>
                  <span>
                    <strong>{item.alias ?? item.code}</strong> · {item.title} ·{" "}
                    {item.enabled ? "Habilitado" : "Deshabilitado"}
                  </span>
                  <div className="referrals-admin-actions">
                    {item.version > 0 && (
                      <button
                        type="button"
                        className="secondary"
                        onClick={() =>
                          setStandings({
                            code: item.code,
                            label: item.alias ?? item.code,
                          })
                        }
                      >
                        Ver posiciones de {item.alias ?? item.code}
                      </button>
                    )}
                    <button
                      type="button"
                      className="secondary"
                      disabled={saving || preparing}
                      onClick={() => edit(item)}
                    >
                      Editar {item.alias ?? item.code}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {(filter.offset > 0 || data.hasMore) && (
            <div className="referrals-admin-actions">
              <button
                className="secondary"
                disabled={filter.offset === 0}
                onClick={() => {
                  setData(undefined);
                  setFilter((value) => ({
                    ...value,
                    offset: value.offset - 20,
                  }));
                }}
              >
                Rankings anteriores
              </button>
              <button
                className="secondary"
                disabled={!data.hasMore}
                onClick={() => {
                  setData(undefined);
                  setFilter((value) => ({
                    ...value,
                    offset: value.offset + 20,
                  }));
                }}
              >
                Rankings siguientes
              </button>
            </div>
          )}
        </>
      )}
      {standings && (
        <ReferralRankingStandings
          key={standings.code}
          code={standings.code}
          label={standings.label}
          onFailure={onFailure}
          onClose={() => setStandings(undefined)}
        />
      )}
      <form onSubmit={save} aria-busy={saving || preparing}>
        <fieldset disabled={saving || preparing}>
          <legend>Configuración del ranking exclusivo</legend>
          <div className="referral-ranking-grid">
            <label>
              Código o alias del ranking
              <input
                required
                value={draft.code}
                maxLength={24}
                onChange={(event) =>
                  setDraft((value) => ({
                    ...value,
                    code: event.target.value,
                    version: 0,
                  }))
                }
              />
            </label>
            <label>
              Título del ranking
              <input
                required
                maxLength={80}
                value={draft.title}
                onChange={(event) =>
                  setDraft((value) => ({ ...value, title: event.target.value }))
                }
              />
            </label>
            <label>
              Premio semanal en ARS
              <input
                type="number"
                required
                min={0}
                max={100000000}
                step={1}
                value={draft.prizePool}
                onChange={(event) =>
                  setDraft((value) => ({
                    ...value,
                    prizePool: Number(event.target.value),
                  }))
                }
              />
            </label>
            <label className="referral-ranking-checkbox">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(event) =>
                  setDraft((value) => ({
                    ...value,
                    enabled: event.target.checked,
                  }))
                }
              />
              Ranking habilitado
            </label>
          </div>
          <p className="muted">
            El premio se muestra en el juego. Su pago se gestiona por fuera de
            la aplicación.
          </p>
          <label>
            URL de la imagen del ranking
            <input
              required
              maxLength={300000}
              value={draft.imageUrl.startsWith("data:") ? "" : draft.imageUrl}
              placeholder={
                draft.imageUrl.startsWith("data:")
                  ? "Imagen cargada desde archivo"
                  : "https://… o /assets/…"
              }
              onChange={(event) =>
                setDraft((value) => ({
                  ...value,
                  imageUrl: event.target.value,
                }))
              }
              disabled={draft.imageUrl.startsWith("data:")}
            />
          </label>
          <div className="referrals-admin-actions">
            <label>
              Subir imagen del ranking
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (!file) return;
                  setPreparing(true);
                  setError("");
                  void imageData(file)
                    .then((imageUrl) =>
                      setDraft((value) => ({ ...value, imageUrl })),
                    )
                    .catch((cause) => setError(message(cause)))
                    .finally(() => setPreparing(false));
                }}
              />
            </label>
            {draft.imageUrl.startsWith("data:") && (
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  setDraft((value) => ({
                    ...value,
                    imageUrl: "/assets/referrals/trucogold.png",
                  }))
                }
              >
                Usar URL de imagen
              </button>
            )}
          </div>
          {draft.imageUrl && (
            <img
              className="referral-ranking-preview"
              src={
                draft.imageUrl.startsWith("/")
                  ? new URL(
                      draft.imageUrl,
                      import.meta.env.VITE_GAME_URL || "http://localhost:5174",
                    ).href
                  : draft.imageUrl
              }
              alt="Vista previa de la imagen del ranking"
            />
          )}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        <button className="primary" disabled={saving || preparing}>
          {preparing
            ? "Preparando imagen…"
            : saving
              ? "Guardando ranking…"
              : "Guardar ranking exclusivo"}
        </button>
      </form>
    </section>
  );
}
