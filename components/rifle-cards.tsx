import { baseZoom, scopeFor, zoomLabel } from "../lib/scope";
import { Check } from "lucide-react";
import { WEAPONS, type MapId, type WeaponId } from "../lib/duel-config";

function PixelRifle({ id }: { id: WeaponId }) {
  const heavy = id === "heavy", wood = id === "balanced";
  const paint = heavy ? "#8297a9" : wood ? "#c57c44" : "#95a46e";
  const shade = heavy ? "#41556e" : wood ? "#834529" : "#57663c";
  const light = heavy ? "#bcd1db" : wood ? "#ffc17d" : "#cbd893";
  return <svg aria-hidden="true" viewBox="0 0 96 32" shapeRendering="crispEdges" className="rifle-art">
    <g fill="#09111c">
      <path d="M17 14h40v6H38v4h-9v-2H17zM50 13h39v4H50z"/>
      <path d="M26 8h4v7h-4zM39 8h4v7h-4zM22 7h23v5H22z"/>
      <path fill="#687c8a" d="M22 8h23v2H22zM54 14h35v1H54z"/>
      <path fill="#c9d8d8" d="M25 8h14v1H25zM65 14h20v1H65z"/>
      <path d="M20 6h7v7h-7zM33 5h4v3h-4z"/>
      <path fill="#465669" d="M21 7h5v4h-5zM34 5h2v2h-2z"/>
      <path fill="#d1e9e7" d="M21 7h4v1h-4z"/>
      <path fill="#89e3e9" d="M20 8h1v3h-1z"/>
      {heavy ? <>
        <path d="M1 13h14v2h8v6h-6v2H9v3H1zM40 6h4V4h10v10H44v-2h-4zM84 12h11v6H84zM39 18h9v9h-9z"/>
        <path fill={paint} d="M3 14h11v2h8v3h-7v2H8v3H3zM23 14h39v6H23zM40 20h6v5h-6z"/>
        <path fill={shade} d="M4 21h3v2H4zM12 17h9v2h-9zM23 18h39v2H23zM40 24h6v2h-6zM45 6h8v6h-8z"/>
        <path fill={light} d="M4 14h10v1H4zM24 14h38v1H24zM45 5h8v2h-8zM85 13h9v1h-9z"/>
        <path d="M4 12h10v2H4zM8 17h5v2H8zM26 19h6v4h-2v5h-6v-4h2zM57 19h3v4h2v3h2v2h-4v-3h-2v-3h-1zM55 20h2v3h-2v3h-2v2h-3v-2h2v-3h2z"/>
        <path fill="#75909e" d="M85 14h2v3h-2zM89 14h2v3h-2zM93 14h1v3h-1zM26 23h3v3h-3z"/>
        <path fill="#73e8fa" d="M52 7h1v4h-1z"/>
      </> : wood ? <>
        <path d="M2 16h13v1h8v-3h39v5H49v2H34v3h-6v-2h-6v1h-6v2H9v2H2zM41 7h4V5h7v8h-7v-1h-4zM86 12h5v6h-5z"/>
        <path fill={paint} d="M4 17h10v1h7v-2h38v3H37v1H23v1h-8v2H9v2H4z"/>
        <path fill={shade} d="M4 23h5v-2h6v-1h8v1h-7v2H9v2H4zM38 18h20v2H38z"/>
        <path fill={light} d="M5 17h9v1H5zM8 19h8v1H8zM40 16h19v1H40z"/>
        <path fill="#738899" d="M24 13h16v4H24zM44 7h7v4h-7zM87 13h3v3h-3z"/>
        <path fill="#d9e3de" d="M24 13h16v1H24zM45 6h6v1h-6zM22 16h4v2h-4z"/>
        <path fill="#6ce1e9" d="M50 7h1v4h-1z"/>
      </> : <>
        <path d="M5 14h14v2h7v5h-7v2h-8v3H5zM41 6h7v7h-7zM39 18h9v5h2v5h-8v-3h-2zM76 12h16v6H76zM22 19h7v4h-2v5h-7v-4h2z"/>
        <path fill={paint} d="M7 15h11v2h6v2h-8v2H9v3H7zM23 14h43v6H23zM41 20h6v4h2v3h-6v-3h-2z"/>
        <path fill={shade} d="M9 19h7v2H9zM23 18h43v2H23zM44 21h2v4h-2zM77 14h14v3H77z"/>
        <path fill={light} d="M8 15h10v1H8zM23 14h43v1H23zM77 13h14v1H77z"/>
        <path fill="#788d98" d="M42 7h5v4h-5zM22 23h3v3h-3zM72 13h2v4h-2z"/>
        <path fill="#73e8fa" d="M46 8h1v3h-1z"/>
      </>}
      <path d="M29 15h13v3H29zM32 20h5v3h-5z"/>
      <path fill="#9dabb2" d="M30 15h9v1h-9zM33 20h3v2h-3z"/>
      {!wood && [47,51,55,59].map(x=><rect key={x} x={x} y="16" width="2" height="2"/>)}
    </g>
  </svg>;
}

export function RifleCards({ map, value, choose }: { map: MapId; value: WeaponId; choose: (id: WeaponId) => void }) {
  return <div className="rifles" role="group" aria-label="Tüfek seçimi">
    {(["heavy", "balanced", "rapid"] as const).map((id,index) => {
      const selected = id === value;
      return <button key={id} type="button" className="rifle" aria-pressed={selected} onClick={()=>choose(id)}>
        <span className="rifle-name">{WEAPONS[id].name}<i>{selected && <Check size={13} strokeWidth={3}/>}</i></span>
        <PixelRifle id={id}/>
        <span className="ratings">{[["Güç",3-index],["Atış hızı",1+index],["Sekme",3-index]].map(([label,score])=>
          <span key={label} className="rating"><span>{label}</span><span className="bars" aria-hidden="true">{[1,2,3].map(n=><i key={n} className={n<=Number(score)?"lit":""}/>)}</span><strong>{score}/3</strong></span>
        )}
          <span className="rating projectile-speed"><span>Mermi hızı</span><strong>{WEAPONS[id].speed.toLocaleString("tr-TR")} m/s</strong></span>
          <span className="rating optic"><span>Dürbün</span><strong>{zoomLabel(baseZoom(WEAPONS[id].scopeFov))}–{scopeFor(map,id).maxZoom}×</strong></span>
        </span>
      </button>;
    })}
  </div>;
}
