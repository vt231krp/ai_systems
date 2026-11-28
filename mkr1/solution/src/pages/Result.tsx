import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { fetchDemo, type GenerateResponse } from "../lib/api";
import {
  ATTRIBUTE_KEYS,
  ATTRIBUTE_LABELS,
  type Attributes,
  type CardResult,
  grounded,
} from "../../shared/types";

function CopyBtn({ text, label = "копіювати" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="copy"
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1200);
        } catch {
          /* clipboard may be blocked */
        }
      }}
    >
      {done ? "скопійовано" : label}
    </button>
  );
}

function Counter({ value, min, max }: { value: number; min: number; max: number }) {
  const ok = value >= min && value <= max;
  return <span className={`count ${ok ? "ok" : "bad"}`}>{value} / {min}–{max}</span>;
}

function Conf({ level }: { level: string }) {
  return <span className={`badge b-${level}`}>{level}</span>;
}

export default function Result() {
  const location = useLocation();
  const { stem } = useParams();
  const [data, setData] = useState<GenerateResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (location.state) {
      setData(location.state as GenerateResponse);
      return;
    }
    if (!stem) {
      setError("немає даних: спочатку згенеруй картку");
      return;
    }
    setError(null);
    fetchDemo(stem)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [stem, location.state]);

  if (error) {
    return (
      <div className="card">
        <h1>Не вдалося згенерувати картку</h1>
        <p style={{ color: "var(--bad)" }}>{error}</p>
        <p style={{ marginTop: 14 }}>
          <Link to="/">← спробувати ще раз</Link>
        </p>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="layout" aria-busy="true" aria-live="polite">
        <div className="sticky">
          <div className="card" style={{ padding: 12 }}>
            <div className="skeleton photo" />
            <div className="skeleton" style={{ marginTop: 12, width: "55%" }} />
          </div>
        </div>
        <div>
          <div className="card">
            <div className="skeleton h1" />
            <div className="skeleton line" />
            <div className="skeleton line" style={{ width: "92%" }} />
            <div className="skeleton line" style={{ width: "84%" }} />
            <div className="skeleton line" style={{ width: "60%" }} />
            <p className="muted" style={{ marginBottom: 0, fontSize: 12.5 }}>Генерую картку…</p>
          </div>
        </div>
      </div>
    );
  }

  const result: CardResult = data.result;
  const card = result.card;
  const attrs: Attributes = result.attributes;
  const errors = result.validation.filter((v) => v.severity === "error");
  const warnings = result.validation.filter((v) => v.severity === "warning");
  const totalTime = Object.values(result.timings).reduce((a, b) => a + b, 0);

  return (
    <>
      <div className="layout">
        <div className="sticky">
          <div className="card" style={{ padding: 12 }}>
            <img className="photo" src={data.photoSrc} alt={card.title} />
            <div className="meta" style={{ marginTop: 12 }}>
              <span>⏱ {totalTime.toFixed(1)} с</span>
              <span>${result.cost_usd.toFixed(5)}</span>
              <span>спроб: {result.attempts}</span>
              {result.fallback_used && <span style={{ color: "var(--warn)" }}>fallback</span>}
            </div>
          </div>

          <div className="card">
            <h2>Що видно на фото</h2>
            <div className="attrs">
              {ATTRIBUTE_KEYS.map((key) => {
                const attr = attrs[key];
                const isGrounded = grounded(attr);
                return (
                  <span className={`attr${isGrounded ? "" : " none"}`} key={key}>
                    {ATTRIBUTE_LABELS[key]}:{" "}
                    {isGrounded ? (
                      <>
                        <b>{attr.value}</b> <Conf level={attr.confidence} />
                      </>
                    ) : (
                      "не видно"
                    )}
                  </span>
                );
              })}
            </div>
            {attrs.details.length > 0 && (
              <p className="muted" style={{ fontSize: 12.5, margin: "10px 0 0" }}>
                Деталі: {attrs.details.join(", ")}
              </p>
            )}
          </div>
        </div>

        <div>
          <div className="card">
            <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
              <h1 className="title" style={{ flex: 1 }}>{card.title}</h1>
              <CopyBtn text={card.title} />
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 6 }}>
              <Counter value={card.title.length} min={30} max={90} />
            </div>

            <div className="desc">{card.description}</div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <CopyBtn text={card.description} label="копіювати опис" />
              <Counter value={card.description.length} min={350} max={900} />
            </div>
          </div>

          <div className="card">
            <h2>Характеристики</h2>
            <div className="specs">
              {Object.entries(card.specs).map(([key, value]) => (
                <div className="spec" key={key}>
                  <b>{key}</b>
                  <span>{value}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <h2>SEO</h2>
            <div className="field">
              <span className="k">SEO title</span>
              <span className="v">{card.seo_title}</span>
              <Counter value={card.seo_title.length} min={40} max={65} />
            </div>
            <div className="field">
              <span className="k">Meta description</span>
              <span className="v">{card.meta_description}</span>
              <Counter value={card.meta_description.length} min={130} max={175} />
            </div>
            {card.alt_texts.map((alt, i) => (
              <div className="field" key={i}>
                <span className="k">{i === 0 ? "Alt-тексти" : ""}</span>
                <span className="v">{alt}</span>
                <span className="count">{alt.length}</span>
              </div>
            ))}
          </div>

          <div className="card">
            <h2>FAQ</h2>
            {card.faq.map((item, i) => (
              <details className="faq" key={i} open={i === 0} style={{ borderTop: "1px solid var(--line)", padding: "10px 0" }}>
                <summary>{item.q}</summary>
                <p className="muted" style={{ margin: "8px 0 0" }}>{item.a}</p>
              </details>
            ))}
          </div>

          <div className="card">
            <h2>Перевірки</h2>
            {errors.length > 0 ? (
              <div className="panel bad">
                <b>Знайдено проблеми ({errors.length})</b>
                <ul>{errors.map((e, i) => <li key={i}>{e.message}</li>)}</ul>
              </div>
            ) : warnings.length > 0 ? (
              <div className="panel warn">
                <b>Попередження ({warnings.length})</b>
                <ul>{warnings.map((w, i) => <li key={i}>{w.message}</li>)}</ul>
              </div>
            ) : (
              <div className="panel ok">
                <b>Усі перевірки пройдено.</b> Немає вигаданих чисел, брендів чи характеристик.
              </div>
            )}
            {result.fallback_used && (
              <p className="muted" style={{ fontSize: 12.5, margin: "10px 0 0" }}>
                Модель не пройшла перевірку з другої спроби — застосовано безпечний шаблон із фактів.
              </p>
            )}
          </div>

          <p style={{ marginTop: 16 }}>
            <Link to="/">← інше фото</Link>
          </p>
        </div>
      </div>
    </>
  );
}
