function ridge(seed: number, base: number, amplitude: number) {
  let d = "M0 240";
  for(let x = 0; x<=440; x+=2) {
    const y=base+Math.round(amplitude*(Math.sin(x/41+seed)*0.5+Math.cos(x/19-seed)*0.3+Math.sin(x/7+seed)*0.12)+Math.sin(x*1.48)*2);
    d+= "H"+x+"V"+y;
  }
  return d+"V240Z";
}
export function RangeSky() {
  return <svg className="lobby-backdrop" viewBox="0 0 440 240" preserveAspectRatio="xMidYMid slice" shapeRendering="crispEdges" aria-hidden="true">
    <defs>
      <linearGradient id="dusk" x2="0" y2="1">
        <stop stopColor="#142933"/><stop offset=".34" stopColor="#567782"/><stop offset=".56" stopColor="#e59b63"/><stop offset="1" stopColor="#57373a"/>
      </linearGradient>
      <path id="fir" d="M0 0h2v3h2v4h2v2H4v2h3v3h2v2H5v2h3v2h2v3h2v2H3v7h-4v-7h-9v-2h2v-3h2v-2h3v-2h-4v-2h2v-3h3V9h-2V7h2V3h2Z"/>
    </defs>
    <path fill="url(#dusk)" d="M0 0h440v240H0z"/>
    <circle cx="376" cy="97" r="29" fill="#ffc16d" opacity=".1"/>
    <circle cx="376" cy="97" r="18" fill="#ffe5a8"/>
    <path fill="#ffdaa2" opacity=".55" d="M277 95h69v1h-69zM338 107h64v2h-64zM29 78h47v1H29zM53 76h48v1H53zM323 59h79v1h-79zM380 57h29v2h-29z"/>
    <path fill="#56616b" d={ridge(3,126,29)}/>
    <path fill="#344a56" d={ridge(1,145,36)}/>
    <path fill="#1b3540" d={ridge(5,166,32)}/>
    {[0,1,2].map(i=><g key={i} fill={["#142b35","#0e222c","#071720"][i]}>
      <path d={ridge(i+2,186+i*18,14)}/>
      {Array.from({length:81},(_,n)=>{
        const x=n*5.6, scale=(0.44+0.29*i)*(1+0.4*Math.sin(234*n+i))*1.25;
        return <use key={n} href="#fir" transform={`translate(${Math.round(x)} ${Math.round(202+14*i+Math.sin(x/18)*6-30*scale)}) scale(${scale.toFixed(3)})`}/>;
      })}
    </g>)}
  </svg>;
}
