"use client";

import { useEffect, useRef, useState } from "react";
import { norm, type Passport } from "@/lib/data";

/** Упрощённая обложка: цвет, название страны и глобус вместо герба */
function Cover({ passport: p }: { passport: Passport }) {
  return (
    <svg aria-hidden width="46" height="64" viewBox="0 0 46 64" className="cover">
      <rect width="46" height="64" rx="4" fill={p.cover} />
      <path d="M4.5 0v64" stroke="#000" strokeOpacity="0.25" />
      <g fill="none" stroke="#E3C578" strokeWidth="1.1">
        <circle cx="25" cy="32" r="9" />
        <ellipse cx="25" cy="32" rx="4" ry="9" />
        <path d="M16 32h18M17.5 27h15M17.5 37h15" />
        <rect x="20" y="52" width="10" height="5" rx="1" />
        <path d="M20 54.5h3M27 54.5h3" />
      </g>
      <text x="25" y="13" textAnchor="middle" fontSize={p.cover_text.length > 3 ? 6.6 : 8.5} fontWeight="700" fill="#E3C578">{p.cover_text}</text>
    </svg>
  );
}

interface Props {
  passports: Passport[];
  value: Passport;
  onChange: (id: string) => void;
}

/** Карточка выбранного паспорта и список остальных с поиском */
export default function PassportPicker({ passports, value, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const q = norm(query);
  const list = passports.filter((p) => [p.name, p.country, p.cover_text, ...(p.aliases ?? [])].some((n) => norm(n).includes(q)));

  useEffect(() => {
    if (!open) return;
    root.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "center" });
    const away = (ev: PointerEvent) => root.current?.contains(ev.target as Node) || setOpen(false);
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [open]);

  const close = () => {
    setOpen(false);
    toggle.current?.focus();
  };
  const pick = (id: string) => {
    onChange(id);
    setQuery("");
    close();
  };

  return (
    <div
      className="passports"
      ref={root}
      onKeyDown={(ev) => {
        if (ev.key !== "Escape" || !open) return;
        ev.stopPropagation();
        close();
      }}
    >
      <button ref={toggle} type="button" className="passport" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Cover passport={value} />
        <span className="passportName">
          <small>Паспорт</small>
          <b>{value.name}</b>
        </span>
        <span className="change">Сменить</span>
      </button>
      {open && (
        <div className="passportList">
          <form
            onSubmit={(ev) => {
              ev.preventDefault();
              if (q && list[0]) pick(list[0].id);
            }}
          >
            <input
              type="search"
              placeholder="Найти паспорт"
              aria-label="Поиск паспорта"
              autoComplete="off"
              autoFocus
              value={query}
              onChange={(ev) => setQuery(ev.target.value)}
            />
          </form>
          <ul>
            {list.map((p) => (
              <li key={p.id}>
                <button type="button" className="row" aria-current={p.id === value.id} onClick={() => pick(p.id)}>
                  <span className="mini" style={{ background: p.cover }} />
                  {p.name}
                </button>
              </li>
            ))}
            {list.length === 0 && <li className="empty">Такого паспорта в списке нет.</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
