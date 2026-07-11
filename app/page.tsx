"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Bar = [string, number, number, number, number, number];

type ShapeEvent = {
  id: string;
  kind: "V" | "INV_V";
  session: "AM" | "PM";
  left: number;
  pivot: number;
  right: number;
  leftTime: string;
  pivotTime: string;
  rightTime: string;
  leftAmp: number;
  rightAmp: number;
  leftDuration: number;
  rightDuration: number;
  leftEff: number;
  rightEff: number;
  symmetry: number;
  threshold: number;
  score: number;
};

type DayPayload = {
  bars: Bar[];
  events: ShapeEvent[];
  threshold: number | null;
};

type IndexMeta = {
  code: string;
  slug: string;
  name: string;
  dates: string[];
  eventDates: string[];
  counts: { V: number; INV_V: number; total: number };
};

type Manifest = {
  title: string;
  generatedAt: string;
  range: { min: string; max: string };
  indices: IndexMeta[];
};

type YearPayload = {
  code: string;
  name: string;
  year: number;
  days: Record<string, DayPayload>;
};

const formatNumber = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });

function nearestDate(dates: string[], target: string) {
  if (!dates.length) return target;
  if (dates.includes(target)) return target;
  const future = dates.find((date) => date >= target);
  return future ?? dates[dates.length - 1];
}

function eventName(kind: ShapeEvent["kind"]) {
  return kind === "V" ? "V反" : "反V";
}

function strengthLabel(score: number) {
  if (score >= 1.5) return "强";
  if (score >= 1.05) return "标准";
  return "临界";
}

function Diamond({ x, y, color, selected }: { x: number; y: number; color: string; selected: boolean }) {
  const size = selected ? 8 : 6;
  return (
    <polygon
      points={`${x},${y - size} ${x + size},${y} ${x},${y + size} ${x - size},${y}`}
      fill={color}
      stroke={selected ? "#ffffff" : color}
      strokeWidth={selected ? 2 : 1}
      className="shape-diamond"
    />
  );
}

function CandleChart({
  day,
  selectedEvent,
  onSelectEvent,
}: {
  day: DayPayload;
  selectedEvent: string | null;
  onSelectEvent: (id: string) => void;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const width = 1220;
  const height = 560;
  const margin = { left: 22, right: 72, top: 28, bottom: 42 };
  const volumeHeight = 72;
  const priceBottom = height - margin.bottom - volumeHeight - 18;
  const plotWidth = width - margin.left - margin.right;
  const plotHeight = priceBottom - margin.top;
  const bars = day.bars;
  const lows = bars.map((bar) => bar[3]);
  const highs = bars.map((bar) => bar[2]);
  const rawMin = Math.min(...lows);
  const rawMax = Math.max(...highs);
  const padding = Math.max((rawMax - rawMin) * 0.08, rawMax * 0.0004);
  const minPrice = rawMin - padding;
  const maxPrice = rawMax + padding;
  const maxVolume = Math.max(...bars.map((bar) => bar[5]), 1);
  const step = plotWidth / Math.max(1, bars.length);
  const candleWidth = Math.max(1.2, Math.min(3.2, step * 0.64));
  const x = (index: number) => margin.left + step * (index + 0.5);
  const y = (price: number) => margin.top + ((maxPrice - price) / (maxPrice - minPrice)) * plotHeight;
  const volumeY = (volume: number) => height - margin.bottom - (volume / maxVolume) * volumeHeight;
  const gridPrices = Array.from({ length: 6 }, (_, index) => minPrice + ((maxPrice - minPrice) * index) / 5).reverse();
  const hoveredBar = hovered === null ? null : bars[hovered];

  const pointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const localX = ((event.clientX - rect.left) / rect.width) * width;
    const index = Math.max(0, Math.min(bars.length - 1, Math.floor((localX - margin.left) / step)));
    setHovered(index);
  };

  return (
    <div className="chart-shell" data-testid="candle-chart">
      <div className="chart-head">
        <div>
          <span className="eyebrow">分钟K线</span>
          <strong>全天形态轨迹</strong>
        </div>
        <div className="legend" aria-label="图例">
          <span><i className="legend-candle up" />上涨</span>
          <span><i className="legend-candle down" />下跌</span>
          <span><i className="legend-dot v" />V反（左 / 右）</span>
          <span><i className="legend-dot inv" />反V（左 / 右）</span>
        </div>
      </div>

      <div className="svg-wrap">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label="分钟K线与V反形态标记"
          onPointerMove={pointerMove}
          onPointerLeave={() => setHovered(null)}
        >
          <defs>
            <linearGradient id="volumeFade" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#2cd4c6" stopOpacity="0.42" />
              <stop offset="1" stopColor="#2cd4c6" stopOpacity="0.05" />
            </linearGradient>
            <filter id="glow">
              <feGaussianBlur stdDeviation="2.4" result="blur" />
              <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
          </defs>

          {gridPrices.map((price) => (
            <g key={price}>
              <line x1={margin.left} x2={width - margin.right} y1={y(price)} y2={y(price)} className="grid-line" />
              <text x={width - margin.right + 10} y={y(price) + 4} className="axis-label">
                {formatNumber.format(price)}
              </text>
            </g>
          ))}

          <rect
            x={x(119) + step / 2}
            y={margin.top}
            width={step}
            height={height - margin.top - margin.bottom}
            className="session-gap"
          />
          <text x={x(119) + step} y={margin.top + 16} className="session-label">午间</text>

          {bars.map((bar, index) => {
            const [, open, high, low, close, volume] = bar;
            const rising = close >= open;
            const color = rising ? "#ff5d55" : "#26c77a";
            const bodyTop = Math.min(y(open), y(close));
            const bodyHeight = Math.max(1.2, Math.abs(y(open) - y(close)));
            return (
              <g key={`${bar[0]}-${index}`}>
                <line x1={x(index)} x2={x(index)} y1={y(high)} y2={y(low)} stroke={color} strokeWidth="1" />
                <rect x={x(index) - candleWidth / 2} y={bodyTop} width={candleWidth} height={bodyHeight} fill={color} rx="0.4" />
                <rect
                  x={x(index) - Math.max(0.7, candleWidth * 0.35)}
                  y={volumeY(volume)}
                  width={Math.max(1.4, candleWidth * 0.7)}
                  height={Math.max(1, height - margin.bottom - volumeY(volume))}
                  fill={rising ? "#ff5d55" : "url(#volumeFade)"}
                  opacity="0.42"
                />
              </g>
            );
          })}

          {day.events.map((shape) => {
            const color = shape.kind === "V" ? "#f5b942" : "#2bd8e6";
            const leftY = y(bars[shape.left][4]);
            const pivotY = y(bars[shape.pivot][4]);
            const rightY = y(bars[shape.right][4]);
            const selected = selectedEvent === shape.id;
            const labelY = shape.kind === "V" ? pivotY + 26 : pivotY - 18;
            return (
              <g
                key={shape.id}
                className={`shape-overlay ${selected ? "selected" : ""}`}
                onClick={(event) => { event.stopPropagation(); onSelectEvent(shape.id); }}
                role="button"
                aria-label={`${eventName(shape.kind)} ${shape.pivotTime}`}
              >
                <polyline
                  points={`${x(shape.left)},${leftY} ${x(shape.pivot)},${pivotY} ${x(shape.right)},${rightY}`}
                  fill="none"
                  stroke={color}
                  strokeWidth={selected ? 2.6 : 1.6}
                  strokeDasharray={selected ? "0" : "5 4"}
                  opacity={selected ? 1 : 0.8}
                  filter={selected ? "url(#glow)" : undefined}
                />
                <circle cx={x(shape.left)} cy={leftY} r={selected ? 5 : 3.5} fill={color} />
                <Diamond x={x(shape.pivot)} y={pivotY} color={color} selected={selected} />
                <circle cx={x(shape.right)} cy={rightY} r={selected ? 5 : 3.5} fill={color} />
                <text x={x(shape.left)} y={leftY - 9} textAnchor="middle" fill={color} className="side-label">左</text>
                <text x={x(shape.right)} y={rightY - 9} textAnchor="middle" fill={color} className="side-label">右</text>
                <text x={x(shape.pivot)} y={labelY} textAnchor="middle" fill={color} className="shape-label">
                  {eventName(shape.kind)} {shape.pivotTime}
                </text>
              </g>
            );
          })}

          {[0, 30, 60, 90, 119, 120, 150, 180, 210, 239].filter((index) => index < bars.length).map((index) => (
            <text key={index} x={x(index)} y={height - 13} textAnchor="middle" className="axis-label time">
              {bars[index][0]}
            </text>
          ))}

          {hovered !== null && hoveredBar && (
            <g pointerEvents="none">
              <line x1={x(hovered)} x2={x(hovered)} y1={margin.top} y2={height - margin.bottom} className="crosshair" />
              <circle cx={x(hovered)} cy={y(hoveredBar[4])} r="4" className="hover-point" />
            </g>
          )}
        </svg>

        {hoveredBar && hovered !== null && (
          <div className="ohlc-float">
            <strong>{hoveredBar[0]}</strong>
            <span>开 {formatNumber.format(hoveredBar[1])}</span>
            <span>高 {formatNumber.format(hoveredBar[2])}</span>
            <span>低 {formatNumber.format(hoveredBar[3])}</span>
            <span>收 {formatNumber.format(hoveredBar[4])}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function IndicatorChart({ day }: { day: DayPayload }) {
  const width = 1220;
  const height = 170;
  const left = 22;
  const right = 72;
  const top = 16;
  const bottom = 26;
  const plotWidth = width - left - right;
  const mid = (height - bottom + top) / 2;
  const amplitude = (height - top - bottom) / 2 - 8;
  const values = Array.from({ length: day.bars.length }, () => 0);

  day.events.forEach((event) => {
    const sign = event.kind === "V" ? 1 : -1;
    const peak = sign * Math.min(1, event.score / 1.8);
    for (let index = event.left; index <= event.pivot; index += 1) {
      const ratio = (index - event.left) / Math.max(1, event.pivot - event.left);
      if (Math.abs(peak * ratio) > Math.abs(values[index])) values[index] = peak * ratio;
    }
    for (let index = event.pivot; index <= event.right; index += 1) {
      const ratio = 1 - (index - event.pivot) / Math.max(1, event.right - event.pivot);
      if (Math.abs(peak * ratio) > Math.abs(values[index])) values[index] = peak * ratio;
    }
  });

  const step = plotWidth / Math.max(1, values.length - 1);
  const points = values.map((value, index) => `${left + index * step},${mid - value * amplitude}`).join(" ");

  return (
    <div className="indicator-shell">
      <div className="indicator-title">
        <span>形态强度</span>
        <div className="legend"><span><i className="legend-dot v" />V反</span><span><i className="legend-dot inv" />反V</span></div>
      </div>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="V反与反V形态强度指标">
        <line x1={left} x2={width - right} y1={mid} y2={mid} className="indicator-zero" />
        <line x1={left} x2={width - right} y1={top} y2={top} className="grid-line" />
        <line x1={left} x2={width - right} y1={height - bottom} y2={height - bottom} className="grid-line" />
        <polyline points={points} fill="none" stroke="#f5b942" strokeWidth="2" />
        {values.map((value, index) => value < 0 ? (
          <line
            key={index}
            x1={left + index * step}
            x2={left + index * step}
            y1={mid}
            y2={mid - value * amplitude}
            stroke="#2bd8e6"
            strokeWidth={Math.max(1, step * 0.7)}
            opacity="0.72"
          />
        ) : null)}
        <text x={width - right + 12} y={top + 4} className="axis-label">V反</text>
        <text x={width - right + 12} y={height - bottom + 4} className="axis-label">反V</text>
      </svg>
    </div>
  );
}

function EventDetail({ event }: { event: ShapeEvent | null }) {
  if (!event) {
    return (
      <aside className="detail-panel empty-detail">
        <span className="detail-icon">◇</span>
        <strong>当日无严格形态</strong>
        <p>可以切换前后交易日，或选择其他指数查看历史信号。</p>
      </aside>
    );
  }
  const colorClass = event.kind === "V" ? "v" : "inv";
  return (
    <aside className={`detail-panel ${colorClass}`} data-testid="event-detail">
      <div className="detail-top">
        <div>
          <span className="eyebrow">当前形态</span>
          <h2>{eventName(event.kind)} · {strengthLabel(event.score)}</h2>
        </div>
        <span className={`signal-badge ${colorClass}`}>{event.pivotTime}</span>
      </div>

      <div className="route-strip">
        <div><span>左侧</span><strong>{event.leftTime}</strong></div>
        <i />
        <div><span>拐点</span><strong>{event.pivotTime}</strong></div>
        <i />
        <div><span>右侧</span><strong>{event.rightTime}</strong></div>
      </div>

      <div className="metric-grid">
        <div><span>左侧振幅</span><strong>{event.leftAmp.toFixed(2)}%</strong></div>
        <div><span>右侧振幅</span><strong>{event.rightAmp.toFixed(2)}%</strong></div>
        <div><span>左侧耗时</span><strong>{event.leftDuration} min</strong></div>
        <div><span>右侧耗时</span><strong>{event.rightDuration} min</strong></div>
        <div><span>左侧效率</span><strong>{event.leftEff.toFixed(1)}%</strong></div>
        <div><span>右侧效率</span><strong>{event.rightEff.toFixed(1)}%</strong></div>
        <div><span>形态对称</span><strong>{event.symmetry.toFixed(1)}%</strong></div>
        <div><span>当日阈值</span><strong>{event.threshold.toFixed(3)}%</strong></div>
      </div>

      <div className="score-row">
        <span>综合强度</span>
        <div className="score-track"><i style={{ width: `${Math.min(100, event.score * 52)}%` }} /></div>
        <strong>{event.score.toFixed(2)}</strong>
      </div>
    </aside>
  );
}

export default function Home() {
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [code, setCode] = useState("000001.XSHG");
  const [date, setDate] = useState("");
  const [day, setDay] = useState<DayPayload | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const cache = useRef(new Map<string, YearPayload>());

  useEffect(() => {
    fetch("/data/manifest.json")
      .then((response) => {
        if (!response.ok) throw new Error("manifest");
        return response.json();
      })
      .then((payload: Manifest) => {
        setManifest(payload);
        const first = payload.indices[0];
        setCode(first.code);
        setDate(first.eventDates[first.eventDates.length - 1] ?? first.dates[first.dates.length - 1]);
      })
      .catch(() => setNotice("演示数据加载失败，请重新启动页面。"));
  }, []);

  const indexMeta = useMemo(
    () => manifest?.indices.find((item) => item.code === code) ?? null,
    [manifest, code],
  );

  const loadDay = useCallback(async (targetCode: string, targetDate: string) => {
    if (!manifest || !targetDate) return;
    const meta = manifest.indices.find((item) => item.code === targetCode);
    if (!meta) return;
    const actualDate = nearestDate(meta.dates, targetDate);
    if (actualDate !== targetDate) {
      setDate(actualDate);
      setNotice(`已切换至最近交易日 ${actualDate}`);
    }
    const year = actualDate.slice(0, 4);
    const key = `${meta.slug}-${year}`;
    setLoading(true);
    try {
      let payload = cache.current.get(key);
      if (!payload) {
        const response = await fetch(`/data/${meta.slug}/${year}.json`);
        if (!response.ok) throw new Error("year");
        payload = await response.json();
        cache.current.set(key, payload!);
      }
      const nextDay = payload!.days[actualDate];
      setDay(nextDay);
      setSelectedEvent(nextDay.events[0]?.id ?? null);
    } catch {
      setNotice("该交易日数据暂时无法读取。");
    } finally {
      setLoading(false);
    }
  }, [manifest]);

  useEffect(() => {
    if (!manifest || !date) return;
    const timer = window.setTimeout(() => void loadDay(code, date), 0);
    return () => window.clearTimeout(timer);
  }, [manifest, code, date, loadDay]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 2600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const moveDate = (direction: -1 | 1) => {
    if (!indexMeta || !date) return;
    const current = indexMeta.dates.indexOf(date);
    const next = Math.max(0, Math.min(indexMeta.dates.length - 1, current + direction));
    setDate(indexMeta.dates[next]);
  };

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") moveDate(-1);
      if (event.key === "ArrowRight") moveDate(1);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  });

  const selected = day?.events.find((event) => event.id === selectedEvent) ?? day?.events[0] ?? null;
  const vCount = day?.events.filter((event) => event.kind === "V").length ?? 0;
  const invCount = day?.events.filter((event) => event.kind === "INV_V").length ?? 0;
  const strongest = day?.events.length ? Math.max(...day.events.map((event) => event.score)) : 0;

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">V</span>
          <div><strong>反转形态观测台</strong><span>INDEX INTRADAY SIGNALS</span></div>
        </div>
        <div className="top-status"><i />历史数据已载入 <span>{manifest?.range.min.slice(0, 4)}—{manifest?.range.max}</span></div>
      </header>

      <section className="hero">
        <div>
          <span className="hero-kicker">分钟级 · 指数形态演示</span>
          <h1>V反 / 反V 历史形态回放</h1>
          <p>自由切换指数与交易日，查看分钟K线中的左右侧路径、拐点位置和形态强度。</p>
        </div>
        <div className="hero-stat">
          <span>全历史形态</span>
          <strong>{formatNumber.format(manifest?.indices.reduce((sum, item) => sum + item.counts.total, 0) ?? 0)}</strong>
          <em>三个宽基指数</em>
        </div>
      </section>

      <section className="control-bar" aria-label="行情筛选">
        <label>
          <span>指数</span>
          <select value={code} onChange={(event) => {
            const nextCode = event.target.value;
            const nextMeta = manifest?.indices.find((item) => item.code === nextCode);
            setCode(nextCode);
            if (nextMeta) setDate(nearestDate(nextMeta.dates, date));
          }} aria-label="指数">
            {manifest?.indices.map((item) => <option value={item.code} key={item.code}>{item.name} · {item.code}</option>)}
          </select>
        </label>
        <div className="date-stepper">
          <button onClick={() => moveDate(-1)} aria-label="上一个交易日">‹</button>
          <label>
            <span>交易日期</span>
            <input
              type="date"
              value={date}
              min={manifest?.range.min}
              max={manifest?.range.max}
              onInput={(event) => setDate(event.currentTarget.value)}
              aria-label="交易日期"
            />
          </label>
          <button onClick={() => moveDate(1)} aria-label="下一个交易日">›</button>
        </div>
        <div className="control-summary">
          <div><span>当前指数</span><strong>{indexMeta?.name ?? "—"}</strong></div>
          <div><span>历史事件</span><strong>{formatNumber.format(indexMeta?.counts.total ?? 0)}</strong></div>
        </div>
      </section>

      <section className="summary-grid">
        <article><span>当日形态</span><strong>{day?.events.length ?? 0}</strong><em>个</em></article>
        <article className="v-card"><span>V反信号</span><strong>{vCount}</strong><em>个</em></article>
        <article className="inv-card"><span>反V信号</span><strong>{invCount}</strong><em>个</em></article>
        <article><span>当日振幅阈值</span><strong>{day?.threshold?.toFixed(3) ?? "—"}</strong><em>%</em></article>
        <article><span>最强形态</span><strong>{strongest ? strongest.toFixed(2) : "—"}</strong><em>score</em></article>
      </section>

      <section className="workspace-grid">
        <div className={`chart-column ${loading ? "is-loading" : ""}`}>
          {day ? <CandleChart day={day} selectedEvent={selectedEvent} onSelectEvent={setSelectedEvent} /> : <div className="chart-placeholder">正在读取行情…</div>}
          {day ? <IndicatorChart day={day} /> : null}
        </div>
        <EventDetail event={selected} />
      </section>

      <section className="event-section">
        <div className="section-title"><div><span className="eyebrow">当日清单</span><h2>形态事件</h2></div><span>{date} · {day?.events.length ?? 0}条</span></div>
        {day?.events.length ? (
          <div className="event-list">
            {day.events.map((event, index) => (
              <button
                key={event.id}
                className={`event-row ${event.kind === "V" ? "v" : "inv"} ${selectedEvent === event.id ? "active" : ""}`}
                onClick={() => setSelectedEvent(event.id)}
              >
                <span className="event-index">{String(index + 1).padStart(2, "0")}</span>
                <span className="event-type">{eventName(event.kind)}</span>
                <span><small>左右路径</small>{event.leftTime} → {event.pivotTime} → {event.rightTime}</span>
                <span><small>振幅</small>{event.leftAmp.toFixed(2)}% / {event.rightAmp.toFixed(2)}%</span>
                <span><small>效率</small>{event.leftEff.toFixed(0)}% / {event.rightEff.toFixed(0)}%</span>
                <span className="event-strength">{strengthLabel(event.score)} · {event.score.toFixed(2)}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="empty-list"><span>◇</span><p>该交易日未出现严格形态信号</p><button onClick={() => moveDate(-1)}>查看上一交易日</button></div>
        )}
      </section>

      <footer><span>V / INV-V SHAPE DEMO</span><p>历史分钟行情形态展示 · 数据截至 {manifest?.range.max ?? "—"}</p></footer>
      {notice ? <div className="toast" role="status">{notice}</div> : null}
    </main>
  );
}
