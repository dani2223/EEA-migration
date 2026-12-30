import type { Passport } from "@/lib/data";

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
      <text x="25" y="13" textAnchor="middle" fontSize="6.6" fontWeight="700" fill="#E3C578">{p.cover_text}</text>
    </svg>
  );
}

interface Props {
  passports: Passport[];
  value: string;
  onChange: (id: string) => void;
}

export default function PassportPicker({ passports, value, onChange }: Props) {
  return (
    <fieldset className="passports">
      <legend className="hidden">Ваш паспорт</legend>
      {passports.map((p) => (
        <label key={p.id} className="passport">
          <input type="radio" name="passport" value={p.id} checked={p.id === value} onChange={() => onChange(p.id)} />
          <Cover passport={p} />
          <span>{p.title}</span>
        </label>
      ))}
    </fieldset>
  );
}
