import { useId } from 'react'

export function Brand() {
  return <div className="brand">
    <svg viewBox="0 0 46 46" className="brand-symbol" aria-hidden="true">
      <rect x="1" y="1" width="44" height="44" rx="13" fill="#153e40" />
      <path d="M10 25v-3a13 13 0 0 1 26 0v3" fill="none" stroke="#67e0ce" strokeWidth="3.4" strokeLinecap="round"/>
      <path d="M9 24h5v10h-3a3 3 0 0 1-3-3v-6zM32 24h5v7a3 3 0 0 1-3 3h-2z" fill="#90f0dc"/>
      <path className="headset-trim" d="M31.8 27.5h5.4M9 27.5h3.7" strokeWidth="1.6"/>
      <path className="headset-trim" d="M31.8 30h5.4" strokeWidth=".9"/>
      <text className="headset-number" x="23" y="29" textAnchor="middle" fill="white" fontSize="13" fontWeight="800" fontFamily="Arial,sans-serif">01</text>
    </svg>
    <span><strong>Miku<span>Ledger</span></strong><small>接单账本</small></span>
  </div>
}

/** Vector headset with its own highlight, shadow and perforated ear cup. */
export function HeadsetArt() {
  const id = useId().replace(/:/g, '')
  const paint = (name: string) => 'url(#' + id + name + ')'
  return <svg className="headset-art" viewBox="0 0 400 202" aria-hidden="true">
    <defs>
      <linearGradient id={id+'band'} x1=".12" y1="0" x2=".9" y2="1" gradientUnits="objectBoundingBox">
        <stop stopColor="#e5fff3"/><stop offset=".19" stopColor="#8dd8c6"/><stop offset=".47" stopColor="#3da49f"/><stop offset=".71" stopColor="#82daca"/><stop offset="1" stopColor="#278d8c"/>
      </linearGradient>
      <linearGradient id={id+'shell'} x1="0" y1="0" x2="1" y2="1"><stop stopColor="#c3f9e4"/><stop offset=".33" stopColor="#8cddc9"/><stop offset=".67" stopColor="#53bcaf"/><stop offset="1" stopColor="#198983"/></linearGradient>
      <linearGradient id={id+'pad'}><stop stopColor="#15393d"/><stop offset=".45" stopColor="#356166"/><stop offset="1" stopColor="#102c30"/></linearGradient>
      <linearGradient id={id+'tint'} x2=".85" y2="1"><stop stopColor="#285b5d"/><stop offset="1" stopColor="#143c41"/></linearGradient>
      <pattern id={id+'mesh'} width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".8" fill="#122f35"/></pattern>
    </defs>
    <g fill="none" stroke="#a4e8d5" opacity=".22">
      <circle cx="233" cy="108" r="83" strokeDasharray="2 7"/><circle cx="233" cy="108" r="100" opacity=".62"/>
      <path d="M118 32h8m-4-4v8m215 100h8m-4-4v8m-268-34h5m-2.5-2.5v5"/>
    </g>
    <g transform="translate(101,5) rotate(14 110 99)">
      <path d="M48 119V94C48 4 165-9 178 78l3 34" fill="none" stroke="#0b3237" strokeWidth="23" strokeLinecap="round"/>
      <path d="M45 111V87C46-2 163-7 175 78l4 33" fill="none" stroke={paint('band')} strokeWidth="15" strokeLinecap="round"/>
      <path d="M39 89C37 33 84 6 119 12c25 3 42 16 53 39" fill="none" stroke="#dcffed" strokeWidth="2.5" opacity=".83"/>
      <path d="M54 80c7-46 47-64 80-48" fill="none" stroke="#528f8d" strokeWidth="4" strokeLinecap="round"/>
      <g transform="rotate(6 50 119)">
        <rect x="32" y="88" width="27" height="65" rx="12" fill={paint('shell')} stroke="#b3edda"/>
        <rect x="46" y="91" width="21" height="63" rx="9" fill={paint('pad')} stroke="#254f51" strokeWidth="2"/>
        <path className="headset-trim" d="M34 104v22l3 4" strokeWidth="2.4"/>
        <path className="headset-trim" d="M37.5 106v15" strokeWidth="1"/>
      </g>
      <g transform="rotate(6 170 128)">
        <rect x="142" y="95" width="39" height="74" rx="16" fill={paint('pad')} stroke="#214a4c" strokeWidth="2"/>
        <rect x="148" y="98" width="34" height="68" rx="14" fill={paint('mesh')}/>
        <path d="M162 94q4-9 15-9h8q13 0 15 15l1 43q-1 17-14 20l-10 1q-13 0-15-13z" fill={paint('shell')} stroke="#a3e8d7" strokeWidth="1.8"/>
        <path d="M179 90h6q9 0 10 10l1 43q0 12-9 14l-6 1q-8 0-9-10l-1-45q0-12 8-13z" fill={paint('tint')} stroke="#5bad9e" strokeWidth="1.8"/>
        <path className="headset-trim" d="M176 103l3-4h10l3 3v5" strokeWidth="2.2"/>
        <path className="headset-trim" d="M178 105h8m2 0h2m3 35v8l-3 4" strokeWidth="1.1"/>
        <text className="headset-number" x="184" y="134" textAnchor="middle" fill="#d5fff3" fontFamily="Arial,sans-serif" fontSize="15" fontWeight="700">01</text>
        <path d="M179 144h10m-8 3h6" stroke="#67b7ab" strokeWidth="1.2"/>
        <circle cx="169" cy="104" r="2.4" fill="#e1ffee"/><path d="M168 113v24" stroke="#3e9a92" strokeWidth="2"/>
      </g>
      <path d="M181 165v7q0 15 19 15h11q19 0 19 18" fill="none" stroke="#6ebfaf" strokeWidth="2.5"/>
    </g>
  </svg>
}

export function Equalizer({ feedback = false }: { feedback?: boolean }) {
  return <svg className={'equalizer' + (feedback ? ' feedback' : '')} viewBox="0 0 560 82" preserveAspectRatio="none" aria-hidden="true">
    {Array.from({length: 112}, (_, i) => {
      const envelope = .28 + .72 * Math.abs(Math.sin(i * .046 - 1.4))
      const height = 4 + envelope * (15 + 50 * Math.abs(Math.sin(i * .21) * Math.cos(i * .077)))
      return <rect key={i} x={i * 5} y={(82-height)/2} width="2" height={height} rx="1" fill="currentColor"/>
    })}
  </svg>
}
