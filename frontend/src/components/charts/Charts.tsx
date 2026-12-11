/**
 * Small HTML charts for Reports, following the dataviz rules: one hue per single-series chart,
 * thin bars with 4px rounded ends and a 2px gap, value at the bar's tip, a hover/focus tooltip on
 * every mark, a legend whenever there are two or more series, and a table view of every chart.
 * Colours were validated with the dataviz palette script (light surface): all checks pass.
 */
import { useState, type CSSProperties, type ReactNode } from 'react';
import { BarChart3, Table2 } from 'lucide-react';
import { Card } from '@/components/ui';
import styles from '@/styles/CRM.module.css';

/** The app's purple: the single-series colour. */
export const SERIES = '#6655e8';
/** Reserved status colour for "overdue" (always with a legend + label). */
export const CRITICAL = '#dc3c3d';

/** Room kept after the longest bar for its value label (e.g. "$12,500"). */
const LABEL_ROOM = 72;
const barWidth = (ratio: number) => `calc((100% - ${LABEL_ROOM}px) * ${ratio.toFixed(4)})`;

/** A chart card with a title, an optional caption and a Chart / Table switch. */
export function ChartCard({
  title,
  caption,
  table,
  children,
}: {
  title: string;
  caption?: string;
  table: { columns: string[]; rows: (string | number)[][] };
  children: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <Card className={styles.chartCard}>
      <header className={styles.chartHead}>
        <div>
          <h2>{title}</h2>
          {caption && <small>{caption}</small>}
        </div>
        <button
          type="button"
          className={styles.textLink}
          onClick={() => setAsTable(t => !t)}
          aria-pressed={asTable}
        >
          {asTable ? <BarChart3 size={14} /> : <Table2 size={14} />} {asTable ? 'Chart' : 'Table'}
        </button>
      </header>
      {asTable ? (
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                {table.columns.map(c => (
                  <th key={c}>{c.toUpperCase()}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((cell, j) => (
                    <td key={j}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : table.rows.length ? (
        children
      ) : (
        <p className={styles.muted}>Nothing to show yet.</p>
      )}
    </Card>
  );
}

export interface BarRow {
  id: string;
  label: string;
  value: number;
  /** Shown at the bar's tip (defaults to the number). */
  display?: string;
  tooltip: string;
}

/** Horizontal bars, one series, sorted by the caller. */
export function BarList({ rows, color = SERIES }: { rows: BarRow[]; color?: string }) {
  const max = Math.max(1, ...rows.map(r => r.value));
  return (
    <ul className={styles.barList}>
      {rows.map(r => (
        <li key={r.id} tabIndex={0} className={styles.barRow}>
          <span className={styles.barLabel}>{r.label}</span>
          <span className={styles.barTrack}>
            <i
              className={styles.barFill}
              style={{ width: barWidth(r.value / max), background: color } as CSSProperties}
            />
            <b>{r.display ?? r.value.toLocaleString('en-US')}</b>
          </span>
          <span role="tooltip" className={styles.chartTip}>
            {r.tooltip}
          </span>
        </li>
      ))}
    </ul>
  );
}

export interface StackRow {
  id: string;
  label: string;
  /** One value per series, in the series order. */
  parts: number[];
  tooltip: string;
}

/** Horizontal stacked bars with a legend (two or more series). */
export function StackedBarList({
  rows,
  series,
}: {
  rows: StackRow[];
  series: { label: string; color: string }[];
}) {
  const max = Math.max(1, ...rows.map(r => r.parts.reduce((a, b) => a + b, 0)));
  return (
    <>
      <ul className={styles.chartLegend} aria-label="Legend">
        {series.map(s => (
          <li key={s.label}>
            <i style={{ background: s.color }} />
            {s.label}
          </li>
        ))}
      </ul>
      <ul className={styles.barList}>
        {rows.map(r => {
          const total = r.parts.reduce((a, b) => a + b, 0);
          return (
            <li key={r.id} tabIndex={0} className={styles.barRow}>
              <span className={styles.barLabel}>{r.label}</span>
              <span className={styles.barTrack}>
                <span className={styles.barStack} style={{ width: barWidth(total / max) }}>
                  {r.parts.map((v, i) =>
                    v > 0 ? (
                      <i key={i} style={{ flexGrow: v, background: series[i].color }} />
                    ) : null,
                  )}
                </span>
                <b>{total}</b>
              </span>
              <span role="tooltip" className={styles.chartTip}>
                {r.tooltip}
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Vertical columns over time (e.g. per week); the latest and the highest are labelled. */
export function Columns({ cols }: { cols: BarRow[] }) {
  const max = Math.max(1, ...cols.map(c => c.value));
  // An even top keeps the middle gridline on a whole number.
  const top = Math.max(2, Math.ceil(max / 2) * 2);
  const highest = cols.reduce((m, c) => (c.value > m.value ? c : m), cols[0]);
  return (
    <div className={styles.columns}>
      <div className={styles.columnsAxis} aria-hidden>
        <span>{top}</span>
        <span>{top / 2}</span>
        <span>0</span>
      </div>
      <ul className={styles.columnsPlot}>
        {cols.map((c, i) => {
          const labelled = i === cols.length - 1 || c.id === highest?.id;
          return (
            <li key={c.id} tabIndex={0} className={styles.columnItem}>
              <span className={styles.columnBar}>
                {labelled && c.value > 0 && <b>{c.value}</b>}
                <i style={{ height: `${(c.value / top) * 100}%`, background: SERIES }} />
              </span>
              <small>{c.label}</small>
              <span role="tooltip" className={styles.chartTip}>
                {c.tooltip}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
