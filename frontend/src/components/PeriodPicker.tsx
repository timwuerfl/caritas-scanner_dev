import { useId, useRef, useState } from "react";
import { dayKey, isoWeek, mondayOf, parseDay, useT } from "../i18n";
import { makePeriod, MAX_OFFSET, usePeriod } from "../period";

const locale = "de-DE";

function daysFrom(date: Date, count: number) {
  const result = new Date(date);
  result.setDate(result.getDate() + count);
  return result;
}

export function PeriodPicker() {
  const t = useT();
  const { period, selectOffset } = usePeriod();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [page, setPage] = useState(() => parseDay(period.from));
  const today = new Date();
  const oldest = makePeriod(period.gran, MAX_OFFSET[period.gran], today).from;
  const newest = makePeriod(period.gran, 0, today).from;
  const year = page.getFullYear();
  const month = page.getMonth();
  const weekly = period.gran === "w";
  const first = new Date(year, month, 1);
  const weeks = weekly ? Math.ceil(((first.getDay() + 6) % 7 + new Date(year, month + 1, 0).getDate()) / 7) : 0;
  const starts = Array.from({ length: weekly ? weeks : period.gran === "m" ? 12 : 4 }, (_, i) =>
    weekly ? daysFrom(mondayOf(first), i * 7) : new Date(year, period.gran === "m" ? i : i * 3, 1));
  const pageKey = (iso: string) => iso.slice(0, weekly ? 7 : 4);
  const pageLabel = weekly ? first.toLocaleDateString(locale, { month: "long", year: "numeric" }) : String(year);
  const pageStep = (by: number) => setPage(weekly ? new Date(year, month + by, 1) : new Date(year + by, 0, 1));
  const available = new Map(Array.from({ length: MAX_OFFSET[period.gran] + 1 }, (_, offset) => {
    const option = makePeriod(period.gran, offset, today);
    return [option.from, option] as const;
  }));
  const weekdays = Array.from({ length: 7 }, (_, i) => daysFrom(mondayOf(first), i).toLocaleDateString(locale, { weekday: "short" }));

  return (
    <>
      <button type="button" className="hit num px-2 min-h-[42px] text-[13.5px] font-bold"
              aria-haspopup="dialog" aria-label={t("period_pick", { range: period.range })}
              onClick={() => { setPage(parseDay(period.from)); dialog.current?.showModal(); }}>
        {period.range} <span aria-hidden>▾</span>
      </button>
      <dialog ref={dialog} aria-labelledby={heading}
              className="m-auto w-[min(94vw,420px)] max-h-[90dvh] overflow-auto border border-ink bg-bg text-ink p-4 sm:p-5 backdrop:bg-black/35">
        <header className="flex items-center justify-between gap-3 mb-4">
          <h2 id={heading} className="font-bold">{t("period_picker_title")}</h2>
          <button type="button" className="btn btn-small" onClick={() => dialog.current?.close()}>{t("period_close")}</button>
        </header>
        <div className="flex items-center justify-between gap-2 mb-3">
          <button type="button" className="btn btn-small" aria-label={t("period_prev_page")}
                  disabled={pageKey(dayKey(page)) <= pageKey(oldest)} onClick={() => pageStep(-1)}>‹</button>
          <p aria-live="polite" className="font-bold">{pageLabel}</p>
          <button type="button" className="btn btn-small" aria-label={t("period_next_page")}
                  disabled={pageKey(dayKey(page)) >= pageKey(newest)} onClick={() => pageStep(1)}>›</button>
        </div>
        {weekly && <div aria-hidden className="grid grid-cols-8 text-center text-[12px] mut mb-1">
          <span>KW</span>{weekdays.map((day) => <span key={day}>{day}</span>)}
        </div>}
        <div className={weekly ? "grid gap-1" : "grid grid-cols-2 sm:grid-cols-3 gap-2"}>
          {starts.map((start, i) => {
            const key = dayKey(start);
            const option = available.get(key);
            const name = weekly ? `KW ${isoWeek(start).week}` : period.gran === "m"
              ? start.toLocaleDateString(locale, { month: "long" }) : `${i + 1}. Quartal`;
            return (
              <button key={key} type="button" disabled={!option} aria-pressed={key === period.from}
                      aria-label={option ? `${name}, ${option.range}` : name}
                      className={`hit min-h-[42px] border border-ink/25 text-[13px] disabled:opacity-40 ${weekly ? "grid grid-cols-8 items-center" : "px-2"}`}
                      onClick={() => { if (option) selectOffset(option.offset); dialog.current?.close(); }}>
                {weekly ? <><span className="font-bold">{isoWeek(start).week}</span>
                  {weekdays.map((day, n) => <span key={day}>{daysFrom(start, n).getDate()}</span>)}</> : name}
              </button>
            );
          })}
        </div>
      </dialog>
    </>
  );
}
