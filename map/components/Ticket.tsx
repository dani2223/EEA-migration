import type { ReactNode } from "react";
import { ZONE_COLOR, ruDate, type CategoryInfo, type VisaEntry } from "@/lib/data";
import type { Selected } from "@/components/WorldMap";

const QUICK = ["Турция", "Таиланд", "Грузия", "Франция", "Япония", "США"];
const BARCODE =
  "M0 0h3v44H0zM6 0h1v44H6zM10 0h4v44h-4zM17 0h2v44h-2zM22 0h1v44h-1zM26 0h5v44h-5zM34 0h1v44h-1zM38 0h3v44h-3zM44 0h2v44h-2zM50 0h1v44h-1zM54 0h4v44h-4zM61 0h1v44h-1zM65 0h2v44h-2zM70 0h5v44h-5zM78 0h1v44h-1zM82 0h3v44h-3zM88 0h1v44h-1zM92 0h4v44h-4zM99 0h2v44h-2zM104 0h1v44h-1zM108 0h3v44h-3zM114 0h2v44h-2zM118 0h2v44h-2z";

interface Props {
  /** Страна паспорта: откуда выписан билет */
  from: string;
  selected: Selected;
  entries: VisaEntry[];
  category: CategoryInfo | null;
  onFind: (e: VisaEntry) => void;
  onClose: () => void;
}

/** Билет «паспорт → страна» поверх карты */
export default function Ticket({ from, selected, entries, category, onFind, onClose }: Props) {
  const entry = selected && selected !== "zone" ? selected : null;
  const quick = QUICK.flatMap((n) => entries.find((e) => e.name === n && e.category !== "home") ?? []);
  return (
    <section className={selected ? "ticket" : "ticket blank"} aria-live="polite" aria-label="Правила въезда">
      <div className="ticketMain">
        {selected && (
          <button type="button" className="close" onClick={onClose} aria-label="Закрыть билет">×</button>
        )}
        {entry && <Rules entry={entry} from={from} />}
        {selected === "zone" && (
          <>
            <h2>Россия и Украина</h2>
            <p>Зона войны, границы не показаны. Выберите, куда хотите въехать.</p>
            <div className="zoneRows">
              {entries.filter((e) => e.zone).map((e) => (
                <button key={e.country} type="button" className="row" onClick={() => onFind(e)}>
                  <span><b>{e.name}.</b> {e.requirement}</span>
                </button>
              ))}
            </div>
          </>
        )}
        {!selected && (
          <>
            <div>
              <h2>{from} → куда?</h2>
              <p>Нажмите на страну, и здесь появится её билет.</p>
            </div>
            <div className="quick">
              {quick.map((e) => (
                <button key={e.country} type="button" onClick={() => onFind(e)}>{e.name}</button>
              ))}
            </div>
          </>
        )}
      </div>
      {entry && category && (
        <Stub
          {...(entry.zone && entry.category !== "home"
            ? {
                color: ZONE_COLOR,
                ink: "#FFFFFF",
                label: "Зона войны",
                verdict: entry.disputed ? "Спорная территория" : "Границы не показаны",
              }
            : category)}
        />
      )}
    </section>
  );
}

function Stub({ color, ink, label, verdict }: { color: string; ink: string; label: string; verdict: string }) {
  return (
    <div className="stub" style={{ background: color, color: ink }}>
      <strong>{label}</strong>
      <span>{verdict}</span>
      <svg aria-hidden width="100%" height="44" preserveAspectRatio="none" viewBox="0 0 120 44" fill="currentColor">
        <path d={BARCODE} />
      </svg>
    </div>
  );
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function Rules({ entry: e, from }: { entry: VisaEntry; from: string }) {
  if (e.category === "home") {
    return (
      <>
        <h2>{e.name}</h2>
        <p>{e.explanation}</p>
      </>
    );
  }
  return (
    <>
      <div className="route">
        <span>{from}</span>
        <svg aria-hidden width="54" height="16" viewBox="0 0 54 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M1 8h50M44 2l7 6l-7 6" />
        </svg>
        <h2>{e.name}</h2>
      </div>
      <dl>
        <Fact name="Виза">{e.requirement}</Fact>
        {e.stay && <Fact name="Срок">{e.stay}</Fact>}
      </dl>
      {e.tourist_visa && (
        <p><b>{e.tourist_visa === "issued" ? "Турвизы россиянам выдают." : "Турвизы россиянам в России не выдают."}</b></p>
      )}
      {e.territory_of && <p>Территория с особым статусом: {e.territory_of}</p>}
      {e.recognition && (
        <p>
          {
            {
              none: "Спорная территория: непризнанное государство.",
              partial: "Спорная территория: признана частью стран.",
              disputed: "Спорная территория: на неё претендуют несколько стран.",
            }[e.recognition]
          }
        </p>
      )}
      {e.perks && (
        <div>
          <b>Льготы</b>
          <ul>
            {e.perks.map((p) => (
              <li key={p.text}>
                {p.text} <a href={p.source}>Источник</a> <span className="muted">({p.status})</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {e.explanation && <p>{e.explanation}</p>}
      {e.note && (
        <details className="note">
          <summary>Примечание Википедии на английском</summary>
          <p lang="en">{e.note}</p>
        </details>
      )}
      <p className="muted">
        Источники:{" "}
        {e.sources.map((s, i) => (
          <span key={s.url}>
            {i > 0 && ", "}
            <a href={s.url}>{s.title}</a>
          </span>
        ))}
        . {e.status}. Проверено {ruDate(e.checked)}. Уточните перед поездкой.
      </p>
    </>
  );
}
