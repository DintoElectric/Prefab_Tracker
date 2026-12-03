import {
  wiremoldGeometry, fillBuild, formatLength, wireColor, wireLengthText, wiredChannels, seriesLabel,
  FEED_ENDS, DEVICE_COLORS, END_FITS, RECEPTACLES, sizeLabel, roleLabel, materialLabel, conductorSize, receptacleDef,
  type WiremoldBuild, type WireColor, type DeviceType, type DeviceColor, type Place, type EndFit
} from '../data/wiremold';

// To-scale shop sketch of one wiremold build, drawn from wiremoldGeometry().
// Along the run everything is true to scale — the length, each box's length,
// and the spacing. Up and down it is a diagram: the raceway is a bar (two
// stacked channels when it is a double), a box is drawn standing up or lying
// along the raceway, and on a double each box sits in the channel it was put
// in. Wire is drawn in every channel that has a device. A long run wraps onto
// extra rows (up to 20 ft each).

const W = 940;            // drawing width
const PADX = 72;          // room beside the run for the feed arrow and the labels of the whip and the end fitting
const ROW_H = 160;
const TOP = 12;
const BAR_CY = 94;        // centerline of the raceway, within a row
const DIM_Y = 54;         // dimension line, within a row
const DEV_H = 50;         // a box standing up
const MIN_BOX_PX = 6;     // never draw a box thinner than this
// The badge marked on a box for each receptacle that isn't the standard 5-20R.
export const BADGE: Record<string, string> = { gfci: 'G', usb: 'U', '5-15R': '15' };

const ink = 'var(--color-text)';
const accent = 'var(--color-accent)';
const muted = 'var(--color-neutral-600)';
const hair = 'var(--color-neutral-400)';

// One device box. `units` is 1 for a duplex, 2 for a double duplex; each unit
// shows its two outlets — stacked when the box stands up, side by side when it
// lies along the raceway. A data jack shows the triangle used for a data outlet
// on the drawings instead.
function DeviceBox({ cx, cy, w, h, type, horizontal, color, place, recept }: {
  cx: number; cy: number; w: number; h: number; type: DeviceType; horizontal: boolean; color: DeviceColor; place: Place; recept: string;
}) {
  const units = type === 'double' ? 2 : 1;
  const unitW = w / units;
  const tag = BADGE[recept] || '';
  const x0 = cx - w / 2, y0 = cy - h / 2;
  const marks: JSX.Element[] = [];
  for (let u = 0; u < units; u++) {
    const ux = x0 + unitW * (u + 0.5);
    if (type === 'data') {
      const t = Math.min(15, unitW - 6, h - 12);      // triangle size, to fit the box
      if (t >= 4) {
        marks.push(<polygon key={`t${u}`} className="wm-data-mark" points={`${ux},${cy - t / 2} ${ux - t / 2},${cy + t / 2} ${ux + t / 2},${cy + t / 2}`}
          fill={color.ink} opacity={0.62} />);
      }
    } else if (horizontal) {
      const ow = Math.min(13, (unitW - 11) / 2), oh = Math.min(10, h - 12);
      if (ow >= 3 && oh >= 3) {
        marks.push(<rect key={`a${u}`} x={ux - 2.5 - ow} y={cy - oh / 2} width={ow} height={oh} rx={2} fill={color.ink} opacity={0.42} />);
        marks.push(<rect key={`b${u}`} x={ux + 2.5} y={cy - oh / 2} width={ow} height={oh} rx={2} fill={color.ink} opacity={0.42} />);
        marks.push(<circle key={`c${u}`} cx={ux} cy={cy} r={1.4} fill={color.ink} opacity={0.6} />);
      }
    } else {
      // two outlets stacked, sized to the box so they never run into each other
      const ow = Math.min(9, unitW - 5), oh = Math.min(13, (h - 18) / 2);
      if (ow >= 3 && oh >= 3) {
        marks.push(<rect key={`a${u}`} x={ux - ow / 2} y={y0 + 6} width={ow} height={oh} rx={2} fill={color.ink} opacity={0.42} />);
        marks.push(<rect key={`b${u}`} x={ux - ow / 2} y={y0 + h - 6 - oh} width={ow} height={oh} rx={2} fill={color.ink} opacity={0.42} />);
        marks.push(<circle key={`c${u}`} cx={ux} cy={cy} r={1.6} fill={color.ink} opacity={0.6} />);
      }
    }
  }
  return (
    <g>
      <rect className="wm-dev-box" data-type={type} data-place={place} x={x0} y={y0} width={w} height={h} rx={2.5}
        fill={color.hex} stroke="#201e1d" strokeWidth={1.5} />
      {units === 2 && unitW >= 5 && (
        <line x1={cx} y1={y0 + 3} x2={cx} y2={y0 + h - 3} stroke={color.ink} strokeWidth={1} opacity={0.45} />
      )}
      {marks}
      {/* a badge on the box's corner for anything but the standard 5-20R: G = GFCI, U = USB, 15 = 5-15R */}
      {tag && (
        <g className="wm-recept-badge" data-badge={tag}>
          <circle cx={x0 + w} cy={y0} r={7} fill="#fff" stroke="#201e1d" strokeWidth={1.4} />
          <text x={x0 + w} y={y0 + 3.2} textAnchor="middle" fontSize={tag.length > 1 ? 7.5 : 9} fontWeight={800} style={{ fill: '#201e1d' }}>{tag}</text>
        </g>
      )}
    </g>
  );
}

export function WiremoldDiagram({ build: raw }: { build: WiremoldBuild }) {
  const build = fillBuild(raw);
  const g = wiremoldGeometry(build);
  const nRows = g.rows.length;
  const rowIn = g.rows[0].to - g.rows[0].from;
  const innerW = W - PADX * 2;
  const pxIn = Math.min(innerW / rowIn, 26);
  const rowW = rowIn * pxIn;
  const x0 = PADX + (innerW - rowW) / 2;
  const shift = nRows > 1 ? 0 : -26;          // a single row has no caption line above it
  const H = TOP + shift + nRows * ROW_H + 4;

  // The raceway: one channel, or two stacked. On a double every box sits in its
  // own channel — top or bottom — and wire runs in each channel that has one.
  const double = g.channels === 2;
  const chH = double ? 22 : 28;
  const barH = chH * g.channels;
  const barTop = BAR_CY - barH / 2;
  const chTop = (place: Place) => barTop + (double && place === 'bottom' ? chH : 0);
  const chCy = (place: Place) => chTop(place) + chH / 2;
  // A box lying along the raceway just covers its channel. Standing up, it
  // fills a single raceway; on a double it stands in its channel, a little proud of it.
  const boxH = g.horizontal ? chH + 8 : double ? chH + 14 : DEV_H;
  const boxCy = (place: Place) => (double ? chCy(place) : BAR_CY);
  const wired = g.wired.length > 0;            // false when every device is a data jack: no wire, so no feed
  const feedCy = g.wired.length === 1 ? chCy(g.wired[0]) : BAR_CY;   // into the wired channel, or between the two
  const labelY = BAR_CY + DEV_H / 2 + 16;      // device numbers share one baseline

  const X = (row: number, inches: number) => x0 + (inches - g.rows[row].from) * pxIn;
  const conductors = build.wire.conductors;
  const feedLeft = build.feed === 'left' || build.feed === 'both';
  const feedRight = build.feed === 'right' || build.feed === 'both';
  const tw = (s: string, size: number) => s.length * size * 0.58;   // rough text width

  // A dimension that crosses a row break is drawn on every row it touches, but
  // its text is printed once — on the widest piece that has room for it.
  const pieceW = (i: number) => X(g.segments[i].row, g.segments[i].to) - X(g.segments[i].row, g.segments[i].from);
  const labelOn = new Map<number, number>();
  g.segments.forEach((s, i) => {
    if (pieceW(i) < tw(s.label, 11.5) + 6) return;
    const cur = labelOn.get(s.dim);
    if (cur === undefined || pieceW(i) > pieceW(cur)) labelOn.set(s.dim, i);
  });

  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: 'block', background: '#fff' }}
      role="img" aria-label={`Wiremold build, ${formatLength(build.lengthIn)} long with ${build.devices} devices`}>
      {g.rows.map(r => {
        const top = TOP + shift + r.index * ROW_H;
        const y = (n: number) => top + n;
        const xl = X(r.index, r.from), xr = X(r.index, r.to);
        const devs = g.devices.filter(d => d.row === r.index);
        const segs = g.segments.map((s, i) => ({ s, i })).filter(x => x.s.row === r.index);
        const isFirst = r.index === 0, isLast = r.index === nRows - 1;
        return (
          <g key={r.index}>
            {/* row caption for wrapped runs */}
            {nRows > 1 && (
              <text x={xl} y={y(14)} style={{ fill: muted }} fontSize={11.5} fontWeight={700}>
                {formatLength(r.from)} – {formatLength(r.to)}
              </text>
            )}
            {nRows > 1 && !isLast && (
              <text x={xr} y={y(14)} textAnchor="end" style={{ fill: muted }} fontSize={11.5} fontWeight={700}>continues below ↓</text>
            )}

            {/* raceway */}
            <rect className="wm-raceway" x={xl} y={y(barTop)} width={xr - xl} height={barH} rx={isFirst && isLast ? 3 : 0}
              fill="#ebe7df" style={{ stroke: muted }} strokeWidth={1.2} />
            {double && (
              <line className="wm-divider" x1={xl} y1={y(barTop + chH)} x2={xr} y2={y(barTop + chH)} style={{ stroke: muted }} strokeWidth={1.2} />
            )}

            {/* conductors running the length of the run, in every channel that has a device */}
            {g.wired.map(place => conductors.map((c, i) => {
              const cy = y(chTop(place) + ((i + 1) * chH) / (conductors.length + 1));
              const col: WireColor = wireColor(c.color);
              return (
                <g key={`${place}-${i}`} className="wm-wire" data-place={place}>
                  <line x1={xl + 2} y1={cy} x2={xr - 2} y2={cy} stroke="rgba(32,30,29,.55)" strokeWidth={3.6} strokeLinecap="round" />
                  <line x1={xl + 2} y1={cy} x2={xr - 2} y2={cy} stroke={col.hex} strokeWidth={2.2} strokeLinecap="round" />
                  {col.tracer && (
                    <line x1={xl + 2} y1={cy} x2={xr - 2} y2={cy} stroke={col.tracer} strokeWidth={2.2} strokeDasharray="5 7" />
                  )}
                </g>
              );
            }))}

            {/* break marks where a long run wraps */}
            {!isFirst && <path d={`M ${xl - 3},${y(barTop - 5)} L ${xl + 3},${y(barTop + barH + 5)}`} style={{ stroke: muted }} strokeWidth={2} />}
            {!isLast && <path d={`M ${xr - 3},${y(barTop - 5)} L ${xr + 3},${y(barTop + barH + 5)}`} style={{ stroke: muted }} strokeWidth={2} />}

            {/* what closes each end of the run: an end cap, an entrance end fitting, or a corner */}
            {isFirst && <EndFitting kind={build.endLeft} side="left" x={xl} top={y(barTop)} h={barH} labelY={y(BAR_CY + 54)} />}
            {isLast && <EndFitting kind={build.endRight} side="right" x={xr} top={y(barTop)} h={barH} labelY={y(BAR_CY + 54)} />}

            {/* feed: a whip, or none (the wires capped off) */}
            {wired && isFirst && feedLeft && <FeedArrow x={xl} cy={y(feedCy)} dir="right" whipIn={build.whipIn} />}
            {wired && isLast && feedRight && <FeedArrow x={xr} cy={y(feedCy)} dir="left" whipIn={build.whipIn} />}

            {/* dimensions: one line per piece, its text printed once */}
            {segs.map(({ s, i }) => {
              const a = X(r.index, s.from), z = X(r.index, s.to);
              const dy = y(DIM_Y);
              return (
                <g key={'s' + i}>
                  <line x1={a} y1={dy} x2={z} y2={dy} style={{ stroke: muted }} strokeWidth={1} />
                  {s.startsHere
                    ? <line x1={a} y1={dy - 5} x2={a} y2={dy + 5} style={{ stroke: muted }} strokeWidth={1} />
                    : <path d={`M ${a + 6},${dy - 3} L ${a},${dy} L ${a + 6},${dy + 3}`} fill="none" style={{ stroke: muted }} strokeWidth={1} />}
                  {s.endsHere
                    ? <line x1={z} y1={dy - 5} x2={z} y2={dy + 5} style={{ stroke: muted }} strokeWidth={1} />
                    : <path d={`M ${z - 6},${dy - 3} L ${z},${dy} L ${z - 6},${dy + 3}`} fill="none" style={{ stroke: muted }} strokeWidth={1} />}
                  {labelOn.get(s.dim) === i && (
                    <text x={(a + z) / 2} y={dy - 7} textAnchor="middle" style={{ fill: ink }} fontSize={11.5} fontWeight={700}>{s.label}</text>
                  )}
                </g>
              );
            })}

            {/* extension lines: to each box edge when spacing is between boxes, to its center otherwise */}
            {devs.map(d => {
              const at = g.measure === 'clear' ? [d.left, d.right] : [d.at];
              return at.map((inch, k) => (
                <line key={`e${d.index}-${k}`} x1={X(r.index, inch)} y1={y(DIM_Y)} x2={X(r.index, inch)} y2={y(boxCy(d.place) - boxH / 2)}
                  style={{ stroke: hair }} strokeWidth={1} />
              ));
            })}

            {/* devices */}
            {devs.map((d, k) => {
              const cx = X(r.index, d.at);
              const neighbor = Math.min(
                k > 0 ? cx - X(r.index, devs[k - 1].at) : Infinity,
                k < devs.length - 1 ? X(r.index, devs[k + 1].at) - cx : Infinity
              );
              const posLabel = formatLength(d.at);
              return (
                <g key={'d' + d.index}>
                  <DeviceBox cx={cx} cy={y(boxCy(d.place))} w={Math.max(MIN_BOX_PX, d.widthIn * pxIn)} h={boxH}
                    type={d.type} horizontal={g.horizontal} color={d.color} place={d.place} recept={build.receptacles[d.index] || ''} />
                  {neighbor >= 14 && (
                    <text x={cx} y={y(labelY)} textAnchor="middle" style={{ fill: ink }} fontSize={12} fontWeight={800}
                      fontFamily="var(--font-heading)">{d.index + 1}</text>
                  )}
                  {neighbor >= tw(posLabel, 10.5) + 6 && (
                    <text x={cx} y={y(labelY + 14)} textAnchor="middle" style={{ fill: muted }} fontSize={10.5}>{posLabel}</text>
                  )}
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}

// The fitting that closes one end of the run, drawn over the last few inches of
// the raceway and named underneath, outside the run. An end cap is a solid
// block; an entrance end fitting (where the feed comes in) is an open block
// with a knockout; an internal or external corner turns the run into or out of the wall
// (shown as a mitred block, the diagonal leaning the way it turns); a flat
// corner turns the run along the wall, so a short stub rises from the end.
function EndFitting({ kind, side, x, top, h, labelY }: {
  kind: EndFit; side: 'left' | 'right'; x: number; top: number; h: number; labelY: number;
}) {
  const s = side === 'left' ? 1 : -1;            // inward from the end
  const wv = 9;                                   // how much of the run it covers, in px
  const x1 = Math.min(x, x + s * wv), x2 = Math.max(x, x + s * wv);
  const def = END_FITS.find(f => f.v === kind)!;
  const out = x - s * 36;                          // label sits outside the run
  return (
    <g className="wm-endfit" data-kind={kind} data-side={side}>
      {kind === 'cap' && <rect x={x1} y={top - 3} width={wv} height={h + 6} rx={1.5} fill="#5d5955" />}
      {kind === 'entrance' && (
        <>
          <rect x={x1} y={top - 3} width={wv} height={h + 6} rx={1.5} fill="#d9d3c8" stroke="#5d5955" strokeWidth={1.4} />
          <circle cx={(x1 + x2) / 2} cy={top + h / 2} r={2.6} fill="#fff" stroke="#5d5955" strokeWidth={1.2} />
        </>
      )}
      {(kind === 'internal' || kind === 'external') && (
        <>
          <rect x={x1} y={top - 3} width={wv} height={h + 6} fill="#d9d3c8" stroke="#5d5955" strokeWidth={1.4} />
          <line x1={kind === 'internal' ? x1 : x2} y1={top - 3} x2={kind === 'internal' ? x2 : x1} y2={top + h + 3} stroke="#5d5955" strokeWidth={1.4} />
        </>
      )}
      {kind === 'flat' && (
        <path d={`M ${x1},${top + h + 3} L ${x1},${top - 22} L ${x2},${top - 22} L ${x2},${top + h + 3} Z`}
          fill="#d9d3c8" stroke="#5d5955" strokeWidth={1.4} />
      )}
      <text x={out} y={labelY} textAnchor="middle" style={{ fill: 'var(--color-text)' }} fontSize={9} fontWeight={800} letterSpacing={0.2}>{def.short}</text>
    </g>
  );
}

// The fed end of the run. `dir` is the way the feed points: "right" sits left of
// the run (feeding the left end), "left" sits right of it.
//   • with a whip: a wavy lead into the run, labeled with the whip's length
//   • without one: a straight arrow into the end — no whip, the wires capped off there
// The whip is not to scale (it hangs off the end of the run).
function FeedArrow({ x, cy, dir, whipIn }: {
  x: number; cy: number; dir: 'left' | 'right'; whipIn: number | null;
}) {
  const side = dir === 'right' ? -1 : 1;          // which side of the run it sits on
  const tail = x + side * 64;
  const tip = x + side * 4;
  const base = tip + side * 9;                    // back of the arrowhead
  const mid = (tail + tip) / 2;
  const waves = 5, step = (base - tail) / waves;  // signed: runs from the tail toward the run
  const wavy = `M ${tail},${cy} ` + Array.from({ length: waves }, (_, i) =>
    `Q ${tail + step * (i + 0.5)},${cy + (i % 2 ? 8 : -8)} ${tail + step * (i + 1)},${cy}`).join(' ');
  return (
    <g>
      {whipIn
        ? <path d={wavy} fill="none" style={{ stroke: accent }} strokeWidth={3} strokeLinecap="round" />
        : <line x1={tail} y1={cy} x2={base} y2={cy} style={{ stroke: accent }} strokeWidth={3.5} />}
      <polygon points={`${tip},${cy} ${base},${cy - 7} ${base},${cy + 7}`} style={{ fill: accent }} />
      <text x={mid} y={cy - 14} textAnchor="middle" style={{ fill: accent }} fontSize={11} fontWeight={800} letterSpacing={1}>FEED</text>
      <text x={mid} y={cy + 24} textAnchor="middle" style={{ fill: ink }} fontSize={10.5} fontWeight={800}>
        {whipIn ? formatLength(whipIn) : 'NO WHIP'}
      </text>
      {whipIn && (
        <text x={mid} y={cy + 36} textAnchor="middle" style={{ fill: muted }} fontSize={10} fontWeight={700} letterSpacing={0.6}>WHIP</text>
      )}
    </g>
  );
}

// Everything the foreman or the shop needs beside the drawing.
export function WiremoldFigure({ build: raw }: { build: WiremoldBuild }) {
  const build = fillBuild(raw);
  const counts = new Map<string, number>();
  for (const k of build.deviceColors) counts.set(k, (counts.get(k) || 0) + 1);
  const used = DEVICE_COLORS.filter(c => counts.has(c.key));
  const feed = FEED_ENDS.find(f => f.v === build.feed)!.label;

  // box sizes actually on this build, by type
  const kinds: { type: DeviceType; label: string }[] = [
    { type: 'duplex', label: 'duplex' }, { type: 'double', label: 'double duplex' }, { type: 'data', label: 'data jack' }
  ];
  const hasWire = wiredChannels(build).length > 0;
  // receptacles on this build, by kind — a double duplex is two
  const rc = new Map<string, number>();
  build.deviceTypes.forEach((t, i) => { if (t !== 'data') rc.set(build.receptacles[i] || '', (rc.get(build.receptacles[i] || '') || 0) + (t === 'double' ? 2 : 1)); });
  const recepts = [
    ...RECEPTACLES.filter(r => rc.has(r.v)).map(r => ({ v: r.v, label: r.label, n: rc.get(r.v)! })),
    ...(rc.has('') ? [{ v: '', label: 'not specified', n: rc.get('')! }] : [])
  ];
  const boxes = kinds.map(k => {
    const idx = build.deviceTypes.map((t, i) => (t === k.type ? i : -1)).filter(i => i >= 0);
    const sizes = Array.from(new Set(idx.map(i => build.widthsIn[i])));
    return { ...k, n: idx.length, size: sizes.map(formatLength).join(' / ') };
  }).filter(k => k.n > 0);

  return (
    <figure className="wm-fig">
      <WiremoldDiagram build={build} />
      <figcaption className="wm-legend">
        <div className="wm-legend-row">
          <span className="wm-legend-k">Raceway</span>
          <span className="wm-key"><b>{seriesLabel(build.series)}</b></span>
          <span className="wm-key">{materialLabel(build.material)}</span>
          <span className="wm-key">{build.channels === 2 ? 'Double (two-channel)' : 'Single'}</span>
          <span className="wm-key">{formatLength(build.lengthIn)} long</span>
        </div>
        <div className="wm-legend-row">
          <span className="wm-legend-k">Boxes</span>
          {boxes.map(k => (
            <span key={k.type} className="wm-key"><b>{k.n} {k.label}</b>&nbsp;· {k.size} each</span>
          ))}
          <span className="wm-key">{build.horizontal ? 'turned along the raceway' : 'standing up'}</span>
          {build.channels === 2 && (
            <span className="wm-key">
              <b>{(['top', 'bottom'] as Place[]).map(pl => ({ pl, n: build.places.filter(x => x === pl).length })).filter(x => x.n)
                .map(x => `${x.n} in the ${x.pl} channel`).join(' · ')}</b>
            </span>
          )}
          <span className="wm-note">Spacing shown {build.measure === 'clear' ? 'between boxes' : 'center to center'}</span>
        </div>
        <div className="wm-legend-row">
          <span className="wm-legend-k">Devices</span>
          {used.map(c => (
            <span key={c.key} className="wm-key">
              <i className="wm-sw" style={{ background: c.hex }} />{c.label}{c.note ? ` (${c.note})` : ''} × {counts.get(c.key)}
            </span>
          ))}
        </div>
        {recepts.length > 0 && (
          <div className="wm-legend-row">
            <span className="wm-legend-k">Receptacles</span>
            {recepts.map(r => (
              <span key={r.v} className="wm-key">
                {BADGE[r.v] && <i className="wm-badge-key">{BADGE[r.v]}</i>}<b>{r.n}</b>&nbsp;× {r.label}
              </span>
            ))}
          </div>
        )}
        <div className="wm-legend-row">
          <span className="wm-legend-k">Ends</span>
          <span className="wm-key">Left: <b>&nbsp;{END_FITS.find(f => f.v === build.endLeft)!.label}</b></span>
          <span className="wm-key">Right: <b>&nbsp;{END_FITS.find(f => f.v === build.endRight)!.label}</b></span>
        </div>
        <div className="wm-legend-row">
          <span className="wm-legend-k">Wire</span>
          <span className="wm-key"><b>{sizeLabel(build.wire.size)} {build.wire.type}</b></span>
          {build.wire.conductors.map((c, i) => {
            const col = wireColor(c.color);
            const size = conductorSize(c, build.wire);
            return (
              <span key={i} className="wm-key">
                <i className="wm-sw wire" style={{ background: col.tracer ? `repeating-linear-gradient(90deg, ${col.hex} 0 5px, ${col.tracer} 5px 9px)` : col.hex }} />
                {roleLabel(c.role)} · {col.label}{size !== build.wire.size && <b>&nbsp;· {sizeLabel(size)}</b>}
              </span>
            );
          })}
        </div>
        <div className="wm-legend-row">
          <span className="wm-legend-k">Cut wire</span>
          {/* a full sentence when both channels are wired — it must be allowed to wrap */}
          <span className="wm-long"><b>{wireLengthText(build)}</b></span>
        </div>
        <div className="wm-legend-row">
          <span className="wm-legend-k">Fed from</span>
          {hasWire ? (
            <>
              <span className="wm-key"><b>{feed}</b></span>
              <span className="wm-key">
                {build.whipIn
                  ? `${formatLength(build.whipIn)} whip${build.feed === 'both' ? ' at each end' : ''}`
                  : 'no whip — wires capped off'}
              </span>
            </>
          ) : <span className="wm-key">Not fed — data jacks only</span>}
          <span className="wm-note">Left and right as you face the run · lengths to scale along the run</span>
        </div>
      </figcaption>
    </figure>
  );
}
