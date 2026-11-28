import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { fetchDemos, generateFromFile } from "../lib/api";

export default function Home() {
  const [demos, setDemos] = useState<Array<{ stem: string; file: string; url: string }>>([]);
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  function loadDemos() {
    fetchDemos()
      .then(setDemos)
      .catch(() => setDemos([]));
  }

  useEffect(loadDemos, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const data = await generateFromFile(file);
      navigate("/card", { state: data });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="card">
        <h1>Одне фото — готова картка товару</h1>
        <p className="muted" style={{ margin: "0 0 18px" }}>
          Назва, опис, характеристики, SEO, alt-тексти та FAQ українською. Модель не пише те, чого не
          видно на фото — невідомі поля позначені як «не видно».
        </p>

        <form onSubmit={submit}>
          <div
            className={`drop${drag ? " drag" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              const dropped = e.dataTransfer.files?.[0];
              if (dropped) setFile(dropped);
            }}
          >
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              hidden
            />
            <p style={{ margin: "0 0 10px" }}>
              <b>Перетягни фото сюди</b> або вибери файл
            </p>
            <button type="button" className="btn" onClick={() => inputRef.current?.click()}>
              Вибрати фото
            </button>
            <p className="muted" style={{ margin: "12px 0 0", fontSize: 12.5 }}>
              {file
                ? `${file.name} · ${Math.round(file.size / 1024)} КБ`
                : "JPG/PNG · до 10 МБ · генерується 3–10 с"}
            </p>
          </div>
          <div style={{ marginTop: 14, display: "flex", gap: 10, alignItems: "center" }}>
            <button className="btn" type="submit" disabled={!file || busy}>
              {busy ? "Генерую…" : "Згенерувати картку"}
            </button>
            <span className="muted" style={{ fontSize: 12.5 }}>
              або обери демо-фото нижче
            </span>
          </div>
          {error && (
            <p className="panel bad" style={{ marginTop: 12 }} role="alert">
              {error}
            </p>
          )}
        </form>
      </div>

      <div className="card">
        <h2>Демо-фото</h2>
        {demos.length === 0 ? (
          <div className="empty">
            <p style={{ margin: 0 }}>Демо-фото не завантажились.</p>
            <button type="button" className="btn" onClick={loadDemos}>
              Оновити
            </button>
          </div>
        ) : (
          <div className="demos">
            {demos.map((d) => (
              <Link className="demo" key={d.stem} to={`/demo/${d.stem}`} title={d.file}>
                <img src={d.url} alt={d.file} />
                <span>{d.file}</span>
              </Link>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <h2>Як це працює</h2>
        <div className="steps">
          <div className="step">
            <b>1. Vision</b>
            <span>модель описує тільки видимі властивості й ставить впевненість</span>
          </div>
          <div className="step">
            <b>2. Copy</b>
            <span>текст генерується лише з цих фактів</span>
          </div>
          <div className="step">
            <b>3. Валідатор</b>
            <span>ловить вигадані числа, бренди й матеріали</span>
          </div>
          <div className="step">
            <b>4. Retry / fallback</b>
            <span>одна спроба виправлення, далі безпечний шаблон</span>
          </div>
        </div>
      </div>
    </>
  );
}
