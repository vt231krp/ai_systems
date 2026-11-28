import { Link, Outlet } from "react-router-dom";

export default function App() {
  return (
    <div className="wrap">
      <header>
        <Link className="logo" to="/">
          Card<span>Gen</span>
        </Link>
        <span className="tag">фото товару → готова картка українською</span>
      </header>
      <Outlet />
      <footer>CardGen · Gemini + детермінований валідатор · без вигаданих характеристик</footer>
    </div>
  );
}
