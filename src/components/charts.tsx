import { Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, LineChart, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtDate, fmtMoney, fmtPct, monthLabel } from '../lib/util';

const INK3 = '#5b6772';
const axis = { fontSize: 12, fill: INK3 };
const compact = (v: number) => (Math.abs(v) >= 1e6 ? `${(v / 1e6).toFixed(1)}m` : Math.abs(v) >= 1e3 ? `${Math.round(v / 1e3)}k` : String(Math.round(v)));

/** Portfolio value against the money put in: the gap is the gain. */
export function ValueChart({ data, ccy, height = 280 }: { data: Array<{ date: string; value: number; invested: number }>; ccy: string; height?: number }) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="vfill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#2f6b4f" stopOpacity={0.28} />
              <stop offset="100%" stopColor="#2f6b4f" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="#e3e8e5" vertical={false} />
          <XAxis dataKey="date" tick={axis} tickFormatter={(d) => monthLabel(d)} minTickGap={40} axisLine={false} tickLine={false} />
          <YAxis tick={axis} tickFormatter={compact} width={48} axisLine={false} tickLine={false} domain={['auto', 'auto']} />
          <Tooltip
            formatter={(v: any, n: any) => [`${fmtMoney(Number(v))} ${ccy}`, n === 'value' ? 'Value' : 'Money put in']}
            labelFormatter={(d: any) => fmtDate(String(d))}
            contentStyle={{ borderRadius: 8, border: '1px solid #d9dfdc', fontSize: 13 }}
          />
          <Area type="monotone" dataKey="value" stroke="#2f6b4f" strokeWidth={2} fill="url(#vfill)" isAnimationActive={false} />
          <Line type="stepAfter" dataKey="invested" stroke="#7a3b5e" strokeDasharray="5 4" strokeWidth={1.6} dot={false} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export function Donut({ data, height = 220 }: { data: Array<{ key: string; value: number; colour: string }>; height?: number }) {
  const shown = data.filter((d) => d.value > 0);
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <PieChart>
          <Pie data={shown} dataKey="value" nameKey="key" innerRadius="62%" outerRadius="95%" paddingAngle={1} stroke="none" isAnimationActive={false}>
            {shown.map((d) => (
              <Cell key={d.key} fill={d.colour} />
            ))}
          </Pie>
          <Tooltip formatter={(v: any, n: any) => [fmtMoney(Number(v)), n]} contentStyle={{ borderRadius: 8, border: '1px solid #d9dfdc', fontSize: 13 }} />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Gain per month (or year): green up, plum down. */
export function GainBars({ data, ccy, height = 240, label }: { data: Array<{ key: string; gain: number }>; ccy: string; height?: number; label?: (k: string) => string }) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="#e3e8e5" vertical={false} />
          <XAxis dataKey="key" tick={axis} tickFormatter={label} axisLine={false} tickLine={false} minTickGap={8} />
          <YAxis tick={axis} tickFormatter={compact} width={48} axisLine={false} tickLine={false} />
          <ReferenceLine y={0} stroke="#c4ccc8" />
          <Tooltip formatter={(v: any) => [`${fmtMoney(Number(v), { sign: true })} ${ccy}`, 'Gain']} labelFormatter={(k: any) => (label ? label(String(k)) : String(k))} contentStyle={{ borderRadius: 8, border: '1px solid #d9dfdc', fontSize: 13 }} />
          <Bar dataKey="gain" isAnimationActive={false} radius={[3, 3, 0, 0]}>
            {data.map((d) => (
              <Cell key={d.key} fill={d.gain >= 0 ? '#2f6b4f' : '#7a3b5e'} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Change in wealth per period, split into new money put in and investment gain (stacked). */
export function GrowthBars({ data, ccy, height = 380, label }: { data: Array<{ key: string; added: number; gain: number }>; ccy: string; height?: number; label?: (k: string) => string }) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} stackOffset="sign">
          <CartesianGrid stroke="#e3e8e5" vertical={false} />
          <XAxis dataKey="key" tick={axis} tickFormatter={label} axisLine={false} tickLine={false} minTickGap={8} />
          <YAxis tick={axis} tickFormatter={compact} width={52} axisLine={false} tickLine={false} />
          <ReferenceLine y={0} stroke="#c4ccc8" />
          <Tooltip
            formatter={(v: any, name: any) => [`${fmtMoney(Number(v), { sign: true })} ${ccy}`, name]}
            labelFormatter={(k: any) => (label ? label(String(k)) : String(k))}
            contentStyle={{ borderRadius: 8, border: '1px solid #d9dfdc', fontSize: 13 }}
          />
          <Bar dataKey="added" name="New money" stackId="g" fill="#8fb3cc" isAnimationActive={false} />
          <Bar dataKey="gain" name="Investment gain" stackId="g" isAnimationActive={false}>
            {data.map((d) => (
              <Cell key={d.key} fill={d.gain >= 0 ? '#2f6b4f' : '#7a3b5e'} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Several funds next to each other per period, one colour per fund. Values are keyed by fund id. */
export function FundBars({ data, funds, format, tick, height = 400, label }: { data: Array<{ key: string; values: Record<string, number | null> }>; funds: Array<{ id: string; colour: string }>; format: (v: number) => string; tick: (v: number) => string; height?: number; label?: (k: string) => string }) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={1} barCategoryGap="18%">
          <CartesianGrid stroke="#e3e8e5" vertical={false} />
          <XAxis dataKey="key" tick={axis} tickFormatter={label} axisLine={false} tickLine={false} minTickGap={8} />
          <YAxis tick={axis} tickFormatter={tick} width={52} axisLine={false} tickLine={false} />
          <ReferenceLine y={0} stroke="#c4ccc8" />
          <Tooltip formatter={(v: any, name: any) => [format(Number(v)), name]} labelFormatter={(k: any) => (label ? label(String(k)) : String(k))} contentStyle={{ borderRadius: 8, border: '1px solid #d9dfdc', fontSize: 13 }} />
          {funds.map((f) => (
            // a function, not a path: fund ids contain dots
            <Bar key={f.id} name={f.id} dataKey={(d: any) => d.values[f.id]} fill={f.colour} isAnimationActive={false} radius={[2, 2, 0, 0]} />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function PriceChart({ data, ccy, height = 220, marks = [] }: { data: Array<{ date: string; close: number }>; ccy: string; height?: number; marks?: Array<{ date: string; label: string }> }) {
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="#e3e8e5" vertical={false} />
          <XAxis dataKey="date" tick={axis} tickFormatter={(d) => monthLabel(d)} minTickGap={40} axisLine={false} tickLine={false} />
          <YAxis tick={axis} width={48} axisLine={false} tickLine={false} domain={['auto', 'auto']} />
          <Tooltip formatter={(v: any) => [`${Number(v).toFixed(4)} ${ccy}`, 'Close']} labelFormatter={(d: any) => fmtDate(String(d))} contentStyle={{ borderRadius: 8, border: '1px solid #d9dfdc', fontSize: 13 }} />
          {marks.map((m) => (
            <ReferenceLine key={m.date + m.label} x={m.date} stroke="#c8921a" strokeDasharray="3 3" />
          ))}
          <Line type="monotone" dataKey="close" stroke="#3c6e91" strokeWidth={1.8} dot={false} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export const pctTick = (v: number) => fmtPct(v, { dp: 0 });
