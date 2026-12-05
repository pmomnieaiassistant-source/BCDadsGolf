// Original schematic vector placeholder, not an actual course map or a redrawing of owner's artwork.
// Replace only with an approved, locally stored verified course asset.
export function SampleHoleArt() {
  return <figure style={{margin:0}}><svg className="pv-art" viewBox="0 0 260 146" role="img" aria-label="Illustrative pen and wash golf hole, not a real map">
    <defs><pattern id="pv-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(27)"><path d="M0 0v5" stroke="#535e47" strokeWidth=".45" opacity=".4"/></pattern></defs>
    <path d="M6 124Q25 85 48 91T92 61Q127 33 160 40T212 17L249 32 252 73 214 92 172 83Q126 102 88 124T10 136Z" fill="#c9d1b9" stroke="#78816a" strokeWidth=".6"/>
    <path d="M22 121Q43 96 69 97T119 74Q144 48 178 50L219 36 229 55Q194 77 161 70Q127 83 101 101T54 129Z" fill="#a6bb8b" stroke="#72865e" strokeWidth=".8"/>
    <path d="M22 121Q43 96 69 97T119 74Q144 48 178 50L219 36M44 124Q76 110 104 95T155 65 210 48" fill="none" stroke="#e2e9cf" strokeWidth="3" opacity=".7"/>
    <path d="M134 37q-12 -7 -22 3t9 14q22 1 13 -17M185 77q-14 -3 -18 6t15 8q16 -5 3 -14" fill="#e1d7bd" stroke="#9b9074" strokeWidth=".8"/>
    {Array.from({length:25},(_,i)=>{const x=9+(i*37)%238;const y=i%2===0?12+(i*11)%35:105+(i*7)%27;const r=5+i%5;return <g key={i}><path d={'M'+x+' '+(y+r)+'v5'} stroke="#656a4c" strokeWidth=".8"/><path d={'M'+(x-r)+' '+y+'q-2 -7 4 -8q5 -7 10 0q7 0 5 9q3 6 -5 8q-10 3 -14 -2Z'} fill={['#a1af8b','#738a65','#8f9d77'][i%3]} stroke="#55654d" strokeWidth=".7"/><circle cx={x} cy={y} r={r} fill="url(#pv-hatch)"/></g>;})}
    <rect x="22" y="117" width="26" height="11" rx="4" fill="#8ea476" stroke="#657a52" transform="rotate(-13 22 117)"/>
    <path d="M208 41q-10 -13 8 -19q20 -5 25 7t-6 16q-16 8 -27 -4Z" fill="#b9cc9d" stroke="#6d845d"/>
    <path d="M222 34V11m0 0 14 5 -14 5" fill="#9c5347" stroke="#663c32" strokeWidth=".9"/>
    <path d="M18 139q30 -3 55 -11m100 -31q35 1 67 -10" stroke="#8e927e" fill="none" strokeWidth=".6" strokeDasharray="2 2"/>
  </svg><figcaption className="pv-caption">Illustrative layout · not a course map</figcaption></figure>;
}
