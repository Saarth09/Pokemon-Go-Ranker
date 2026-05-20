import React, { useMemo, useState, useEffect, useRef } from "react";

/** PvPoke Rankings Clone (Top 500 + League/CP + Offline DB fallback) */

const DEMO_DATA = [
  { id:"medicham", name:"Medicham", types:["Fighting","Psychic"], score:94.6, stats:{atk:121,def:120,hp:135}, moves:{fast:["Counter"],charged:["Ice Punch","Psychic","Power-Up Punch"]}, tags:["XL","Core Meta"] },
  { id:"azumarill", name:"Azumarill", types:["Water","Fairy"], score:93.4, stats:{atk:98,def:121,hp:165}, moves:{fast:["Bubble"],charged:["Play Rough","Ice Beam","Hydro Pump"]}, tags:["Bulky","Core Meta"] },
  { id:"stunfisk_galarian", name:"Stunfisk (Galarian)", types:["Ground","Steel"], score:93.1, stats:{atk:112,def:158,hp:129}, moves:{fast:["Mud Shot"],charged:["Rock Slide","Earthquake"]}, tags:["Bulky","Core Meta"] },
  { id:"registeel", name:"Registeel", types:["Steel"], score:92.9, stats:{atk:93,def:176,hp:137}, moves:{fast:["Lock On"],charged:["Focus Blast","Zap Cannon"]}, tags:["Bulky","Closer"] },
  { id:"altaria", name:"Altaria", types:["Dragon","Flying"], score:91.2, stats:{atk:116,def:140,hp:137}, moves:{fast:["Dragon Breath"],charged:["Sky Attack","Moonblast"]}, tags:["Core Meta"] },
  { id:"lanturn", name:"Lanturn", types:["Water","Electric"], score:90.8, stats:{atk:108,def:110,hp:181}, moves:{fast:["Spark","Water Gun"],charged:["Surf","Thunderbolt"]}, tags:["Flexible"] },
  { id:"trevenant", name:"Trevenant", types:["Ghost","Grass"], score:90.2, stats:{atk:127,def:103,hp:137}, moves:{fast:["Shadow Claw"],charged:["Seed Bomb","Shadow Ball"]}, tags:["Closer"] },
  { id:"noctowl", name:"Noctowl", types:["Normal","Flying"], score:89.7, stats:{atk:113,def:101,hp:198}, moves:{fast:["Wing Attack"],charged:["Sky Attack","Shadow Ball"]}, tags:["Safe Switch"] },
  { id:"sableye", name:"Sableye", types:["Dark","Ghost"], score:88.5, stats:{atk:120,def:120,hp:115}, moves:{fast:["Shadow Claw"],charged:["Foul Play","Return"]}, tags:["XL","Safe Switch"] },
  { id:"walrein", name:"Walrein", types:["Ice","Water"], score:87.9, stats:{atk:132,def:121,hp:162}, moves:{fast:["Powder Snow"],charged:["Icicle Spear","Earthquake"]}, tags:["Closer"] },
];

const TYPE_COLORS = {
  Normal:"bg-zinc-200 text-zinc-700 border border-zinc-300", Fire:"bg-orange-100 text-orange-800 border border-orange-200",
  Water:"bg-sky-100 text-sky-800 border border-sky-200", Electric:"bg-yellow-100 text-yellow-800 border border-yellow-200",
  Grass:"bg-green-100 text-green-800 border border-green-200", Ice:"bg-cyan-100 text-cyan-800 border border-cyan-200",
  Fighting:"bg-red-100 text-red-800 border border-red-200", Poison:"bg-fuchsia-100 text-fuchsia-800 border border-fuchsia-200",
  Ground:"bg-amber-100 text-amber-800 border border-amber-200", Flying:"bg-indigo-100 text-indigo-800 border border-indigo-200",
  Psychic:"bg-pink-100 text-pink-800 border border-pink-200", Bug:"bg-lime-100 text-lime-800 border border-lime-200",
  Rock:"bg-stone-100 text-stone-800 border border-stone-200", Ghost:"bg-violet-100 text-violet-800 border border-violet-200",
  Dragon:"bg-purple-100 text-purple-800 border border-purple-200", Dark:"bg-slate-600 text-white border border-slate-700",
  Steel:"bg-slate-200 text-slate-800 border border-slate-300", Fairy:"bg-rose-100 text-rose-800 border border-rose-200",
};

const clamp = (n, min=0, max=100) => Math.max(min, Math.min(max, n));
const statProduct = (p) => p.stats.atk * p.stats.def * p.stats.hp;
const rankingsCache = new Map();
const CATEGORY_ENDPOINT = {
  overall: "overall",
  leads: "leads",
  closers: "closers",
  switches: "switches",
  chargers: "chargers",
  attackers: "attackers",
  consistency: "consistency",
};

// Map incoming (PvPoke-like) to our shape
function mapIncoming(item) {
  if (item.id && item.name && item.stats && item.moves) return item;
  const name = item.speciesName || item.name || item.id || item.speciesId || "Unknown";
  const id = (item.speciesId || name).toString().toLowerCase().replace(/[^a-z0-9_\-]/g,"_");
  const types = item.types || item.type || [];
  const score = Number(item.score ?? item.rating ?? item.total ?? 0);
  const atk = Number(item.atk ?? item.attack ?? item.stats?.atk ?? 0);
  const def = Number(item.def ?? item.defense ?? item.stats?.def ?? 0);
  const hp  = Number(item.hp  ?? item.stamina ?? item.stats?.hp  ?? 0);
  const normalizeMove = (m) => {
    if (!m) return "";
    const raw = m.moveId || m.move || m.name || m;
    return raw
      .toString()
      .replace(/_/g, " ")
      .toLowerCase()
      .replace(/\b\w/g, (c) => c.toUpperCase());
  };
  const moves = {
    fast: (item.fastMoves || item.moves?.fast || item.moves?.fastMoves || item.fast || []).map(normalizeMove).filter(Boolean),
    charged: (item.chargedMoves || item.moves?.charged || item.moves?.chargedMoves || item.charged || []).map(normalizeMove).filter(Boolean),
  };
  const tags = item.tags || item.traits || [];
  const performance = Array.isArray(item.scores) ? item.scores.map((n)=>Number(n)||0) : [];
  const keyWins = Array.isArray(item.matchups) ? item.matchups : [];
  const keyLosses = Array.isArray(item.counters) ? item.counters : [];
  const editorScore = Number(item.editorScore ?? 0);
  const editorNotes = item.editorNotes || "";
  return { id, name, types, score, stats:{atk,def,hp}, moves, tags, performance, keyWins, keyLosses, editorScore, editorNotes };
}

// CORS-friendly fetch (tries official → mirrors → offline)
async function fetchRankings({ league="all", cp=1500, category="overall", signal } = {}) {
  const clean = (s) => s.replace(/^\/+|\/+$/g, "");
  league = clean(league); category = clean(category);
  const categoryKey = CATEGORY_ENDPOINT[category] || "overall";
  // For standard Great/Ultra/Master rankings, PvPoke uses cup "all" and varies CP.
  const cup = "all";
  const leagueKey = String(cp);
  const cacheKey = `${cup}|${leagueKey}|${categoryKey}`;
  if (rankingsCache.has(cacheKey)) {
    return rankingsCache.get(cacheKey);
  }

  const candidates = [
    // local fallback in /public for fast and stable loading
    `/rankings-${cup}-${categoryKey}-${leagueKey}.json`,
    // official PvPoke rankings endpoint
    `https://pvpoke.com/data/rankings/${cup}/${categoryKey}/rankings-${leagueKey}.json`,
    // mirrors (wrap response to bypass CORS)
    `https://r.jina.ai/http://pvpoke.com/data/rankings/${cup}/${categoryKey}/rankings-${leagueKey}.json`,
    `https://cors.isomorphic-git.org/https://pvpoke.com/data/rankings/${cup}/${categoryKey}/rankings-${leagueKey}.json`,
  ];

  let data=null,lastErr=null;
  for (const url of candidates) {
    try {
      const isLocal = url.startsWith("/");
      const res = await fetch(url, { mode: isLocal ? "same-origin" : "cors", signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      data = JSON.parse(text);
      break;
    } catch (e) {
      if (e?.name === "AbortError") throw e;
      lastErr = e;
    }
  }
  if (!data) throw lastErr || new Error("Fetch failed");

  const arr = Array.isArray(data) ? data : data.rankings || data.data || [];
  const mapped = arr.map(mapIncoming);
  mapped.sort((a,b)=>(b.score??0)-(a.score??0));
  const result = mapped.slice(0, 500);
  rankingsCache.set(cacheKey, result);
  return result;
}

function useDragAndDrop(onFiles){
  const [dragging,setDragging]=useState(false);
  useEffect(()=>{
    const onDragOver=e=>{e.preventDefault();setDragging(true);};
    const onDragLeave=e=>{e.preventDefault();setDragging(false);};
    const onDrop=async e=>{e.preventDefault();setDragging(false);const files=[...(e.dataTransfer.files||[])];if(files.length)onFiles(files);};
    window.addEventListener("dragover",onDragOver);
    window.addEventListener("dragleave",onDragLeave);
    window.addEventListener("drop",onDrop);
    return ()=>{window.removeEventListener("dragover",onDragOver);window.removeEventListener("dragleave",onDragLeave);window.removeEventListener("drop",onDrop);};
  },[onFiles]);
  return dragging;
}

const Badge = ({children,className=""}) => <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${className}`}>{children}</span>;
const TypeBadge = ({t}) => <Badge className={`${TYPE_COLORS[t] || "bg-gray-200 text-gray-800"}`}>{t}</Badge>;
const Section = ({title,children,right}) => (
  <div className="w-full">
    <div className="flex items-center justify-between gap-4 mb-1"><h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">{title}</h2><div>{right}</div></div>
    <div className="bg-white border border-slate-300 p-3 md:p-4">{children}</div>
  </div>
);

function ScoreBar({score}) {
  const pct = clamp(Number(score)||0,0,100);
  return (
    <div className="w-24 md:w-32">
      <div className="h-1.5 w-full bg-slate-200 overflow-hidden">
        <div className="h-full bg-blue-600" style={{width:`${pct}%`}} />
      </div>
      <div className="text-[11px] text-slate-600 mt-0.5 tabular-nums">{(Number(score)||0).toFixed(1)}</div>
    </div>
  );
}

function csvEscape(v){const s=String(v??"");return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;}
function toCSV(rows){
  const header=["Rank","Name","Types","Score","Atk","Def","HP","StatProduct"];
  const lines=[header.map(csvEscape).join(",")];
  rows.forEach((r,i)=>lines.push([i+1,r.name,r.types.join("/"),(r.score??0).toFixed(1),r.stats.atk,r.stats.def,r.stats.hp,statProduct(r)].map(csvEscape).join(",")));
  return lines.join("\n");
}
function saveBlob(filename,content,type="text/plain"){const b=new Blob([content],{type});const u=URL.createObjectURL(b);const a=document.createElement("a");a.href=u;a.download=filename;a.click();URL.revokeObjectURL(u);}

export default function App(){
  const LEAGUE_CP = { all: 1500, ultra: 2500, master: 10000 };
  // selectors
  const [league,setLeague]=useState("all");   // all (Great), ultra, master
  const cp = LEAGUE_CP[league] || 1500;
  const [category,setCategory]=useState("overall");

  const [raw,setRaw]=useState(DEMO_DATA);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const [query,setQuery]=useState("");
  const [typeFilter,setTypeFilter]=useState([]);
  const [minScore,setMinScore]=useState(0);
  const [sort,setSort]=useState({key:"score",dir:"desc"});
  const [selected,setSelected]=useState(null);
  const inputRef=useRef(null);

  // fetch when controls change
  useEffect(()=>{
    const controller = new AbortController();
    (async ()=>{
      setLoading(true); setError("");
      try{
        const data = await fetchRankings({ league, cp, category, signal: controller.signal });
        if (data.length) setRaw(data);
      }catch(e){
        if (e?.name !== "AbortError") {
          setError("Live fetch failed and no local fallback was found. Use the Load JSON button.");
        }
        console.error(e);
      }finally{ setLoading(false); }
    })();
    return ()=>controller.abort();
  },[league,cp,category]);

  // drag & drop import
  const dragging = useDragAndDrop(async(files)=>{
    const f=files[0]; if(!f) return;
    try{
      const txt=await f.text(); const json=JSON.parse(txt);
      const arr=Array.isArray(json)?json:json.rankings||json.data||[];
      const mapped=arr.map(mapIncoming).filter(x=>x&&x.name);
      if(mapped.length) setRaw(mapped); else alert("Could not detect a valid rankings array.");
    }catch(e){ alert("Failed to parse JSON: "+e.message); }
  });

  const allTypes=useMemo(()=>{const s=new Set();raw.forEach(p=>(p.types||[]).forEach(t=>s.add(t)));return [...s].sort();},[raw]);
  const filtered=useMemo(()=>{
    const q=query.trim().toLowerCase();
    return raw
      .filter(p=>q? p.name.toLowerCase().includes(q) || p.id?.includes(q) : true)
      .filter(p=>typeFilter.length? typeFilter.every(t=>p.types.includes(t)) : true)
      .filter(p=>(p.score??0)>=minScore);
  },[raw,query,typeFilter,minScore]);
  const sorted=useMemo(()=>{
    const arr=[...filtered]; const {key,dir}=sort; const mul=dir==="desc"?-1:1;
    arr.sort((a,b)=>{
      const val=(r)=> key==="name"? r.name.toLowerCase()
        : key==="atk"? r.stats.atk
        : key==="def"? r.stats.def
        : key==="hp"? r.stats.hp
        : key==="product"? statProduct(r)
        : r.score;
      const A=val(a),B=val(b); if(A<B) return -1*mul; if(A>B) return 1*mul; return 0;
    });
    return arr;
  },[filtered,sort]);

  function toggleType(t){ setTypeFilter(prev=>prev.includes(t)? prev.filter(x=>x!==t) : [...prev,t]); }
  function headerSort(key){ setSort(s=> s.key===key ? {key,dir:s.dir==="asc"?"desc":"asc"} : {key,dir:"desc"}); }
  function handleExport(){ saveBlob(`pvpoke_${league}_${cp}_${category}.csv`, toCSV(sorted), "text/csv;charset=utf-8"); }

  // Match official PvPoke route format: /rankings/{cup}/{cp}/{category}/{id}/
  const detailsUrl = (p) => `https://pvpoke.com/rankings/all/${cp}/${CATEGORY_ENDPOINT[category] || "overall"}/${p.id}/`;

  return (
    <div className={`min-h-screen ${dragging?"ring-4 ring-blue-400":""} bg-slate-100 text-slate-900`}>
      <div className="w-full bg-slate-900 text-white border-b border-slate-800">
        <div className="max-w-6xl mx-auto px-4 md:px-6 py-4 md:py-5 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
          <div>
            <h1 className="text-xl md:text-2xl font-semibold tracking-tight">Rankings</h1>
            <p className="text-xs text-slate-300 mt-1">GO Battle League • {cp} CP • {category}</p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button onClick={()=>inputRef.current?.click()} className="px-3 py-2 rounded-xl bg-white shadow hover:shadow-md border border-slate-200 text-sm">Load JSON</button>
            <input ref={inputRef} type="file" accept="application/json" className="hidden"
              onChange={(e)=>{const f=e.target.files?.[0]; if(!f) return;
                const reader=new FileReader();
                reader.onload=()=>{ try{
                  const json=JSON.parse(reader.result);
                  const arr=Array.isArray(json)?json:json.rankings||json.data||[];
                  const mapped=arr.map(mapIncoming).filter(x=>x&&x.name);
                  if(mapped.length) setRaw(mapped); else alert("Could not detect a valid rankings array.");
                }catch(err){ alert("Failed to parse JSON: "+err.message); } };
                reader.readAsText(f);
              }} />
            <button onClick={handleExport} className="px-3 py-2 rounded bg-blue-600 text-white border border-blue-500 hover:bg-blue-500 text-xs">Export CSV</button>
          </div>
        </div>
      </div>
      <div className="max-w-6xl mx-auto px-4 md:px-6 py-4 md:py-5 space-y-4">
        <div className="text-xs text-slate-600">{loading? "Loading rankings..." : (error? error : "Live data loaded.")}</div>

        {/* Controls */}
        <Section title="Format"
          right={<span className="text-xs text-slate-500 capitalize">{league} league • {cp} CP • {category}</span>}>
          <div className="flex flex-wrap gap-3">
            <div>
              <label className="text-[11px] font-medium text-slate-600">League</label>
              <select value={league} onChange={(e)=>setLeague(e.target.value)}
                className="block mt-1 px-2.5 py-1.5 text-sm border border-slate-300 bg-white">
                <option value="all">Great League</option>
                <option value="ultra">Ultra League</option>
                <option value="master">Master League</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] font-medium text-slate-600">Category</label>
              <select value={category} onChange={(e)=>setCategory(e.target.value)}
                className="block mt-1 px-2.5 py-1.5 text-sm border border-slate-300 bg-white">
                <option value="overall">Overall</option>
                <option value="leads">Leads</option>
                <option value="switches">Switches</option>
                <option value="closers">Closers</option>
                <option value="chargers">Chargers</option>
                <option value="attackers">Attackers</option>
                <option value="consistency">Consistency</option>
              </select>
            </div>
            <div className="flex-1" />
            {/* Search + Min score */}
            <div className="w-72">
              <label className="text-[11px] font-medium text-slate-600">Search</label>
              <input value={query} onChange={(e)=>setQuery(e.target.value)} placeholder="Search Pokémon"
                     className="w-full mt-1 px-2.5 py-1.5 text-sm border border-slate-300 bg-white focus:outline-none focus:ring-1 focus:ring-blue-500" />
            </div>
            <div>
              <label className="text-[11px] font-medium text-slate-600">Min Score</label>
              <input type="number" min={0} max={100} value={minScore}
                     onChange={(e)=>setMinScore(Number(e.target.value)||0)}
                     className="w-28 mt-1 px-2.5 py-1.5 text-sm border border-slate-300 bg-white focus:outline-none focus:ring-1 focus:ring-blue-500" />
            </div>
          </div>

          <div className="mt-3">
            <div className="text-[11px] font-medium text-slate-600 mb-2">Types (AND filter)</div>
            <div className="flex flex-wrap gap-2">
              {allTypes.map((t)=>(
                <button key={t} onClick={()=>toggleType(t)}
                        className={`px-2 py-1 rounded text-[11px] border ${typeFilter.includes(t)?"bg-blue-700 text-white border-blue-700":"bg-white border-slate-300 text-slate-800"}`}>{t}</button>
              ))}
              {allTypes.length===0 && <span className="text-xs text-slate-500">(Types appear after data loads.)</span>}
            </div>
          </div>
        </Section>

        <Section title="Rankings" right={<span className="text-xs text-slate-500">{sorted.length.toLocaleString()} results</span>}>
          <div className="overflow-auto">
            <table className="min-w-full text-xs md:text-sm">
              <thead className="sticky top-0 bg-slate-50 border-b border-slate-300">
                <tr className="text-left text-slate-700">
                  <th className="py-2 pr-3 w-16">#</th>
                  <SortableTh onClick={()=>headerSort("name")} active={sort.key==="name"} dir={sort.dir}>Pokémon</SortableTh>
                  <th className="py-2 px-3">Type</th>
                  <SortableTh onClick={()=>headerSort("score")} active={sort.key==="score"} dir={sort.dir}>Score</SortableTh>
                  <SortableTh onClick={()=>headerSort("atk")} active={sort.key==="atk"} dir={sort.dir} className="w-20">Atk</SortableTh>
                  <SortableTh onClick={()=>headerSort("def")} active={sort.key==="def"} dir={sort.dir} className="w-20">Def</SortableTh>
                  <SortableTh onClick={()=>headerSort("hp")} active={sort.key==="hp"} dir={sort.dir} className="w-20">HP</SortableTh>
                  <SortableTh onClick={()=>headerSort("product")} active={sort.key==="product"} dir={sort.dir} className="w-28">Stat Product</SortableTh>
                </tr>
              </thead>
              <tbody>
                {sorted.map((p,i)=>(
                  <tr key={p.id+i} className="border-b border-slate-200 hover:bg-blue-50 cursor-pointer" onClick={()=>setSelected(p)}>
                    <td className="py-2 pr-3 tabular-nums text-slate-500">{i+1}</td>
                    <td className="py-2 pr-3 font-medium">{p.name}</td>
                    <td className="py-2 px-3"><div className="flex gap-1 flex-wrap">{p.types.map((t)=><TypeBadge key={t} t={t} />)}</div></td>
                    <td className="py-2 px-3"><ScoreBar score={p.score} /></td>
                    <td className="py-2 px-3 tabular-nums">{p.stats.atk}</td>
                    <td className="py-2 px-3 tabular-nums">{p.stats.def}</td>
                    <td className="py-2 px-3 tabular-nums">{p.stats.hp}</td>
                    <td className="py-2 px-3 tabular-nums">{statProduct(p).toLocaleString()}</td>
                  </tr>
                ))}
                {sorted.length===0 && <tr><td colSpan={8} className="text-center py-10 text-slate-500">{loading?"Loading…":"No matches."}</td></tr>}
              </tbody>
            </table>
          </div>
        </Section>

        <div className="text-[11px] text-slate-500">Click a row for details. "View on PvPoke" opens the official page.</div>
      </div>

      {selected && (
        <DetailsSheet item={selected} league={league} cp={cp} category={category}
                      urlBuilder={detailsUrl} onClose={()=>setSelected(null)} />
      )}
    </div>
  );
}

function SortableTh({children,onClick,active,dir,className=""}){
  return (
    <th className={`py-2 px-3 select-none ${className}`}>
      <button onClick={onClick} className={`inline-flex items-center gap-1.5 ${active?"text-slate-900":"text-slate-600"}`}>
        <span>{children}</span>
        <svg width="10" height="10" viewBox="0 0 24 24" className={`opacity-70 ${active?"":"invisible"}`}>
          {dir==="asc" ? <path d="M7 14l5-5 5 5z" fill="currentColor" /> : <path d="M7 10l5 5 5-5z" fill="currentColor" />}
        </svg>
      </button>
    </th>
  );
}

function DetailsSheet({ item, league, cp, category, urlBuilder, onClose }){
  const url = urlBuilder(item);
  const scoreLabels = ["Lead","Closer","Switch","Charger","Attacker","Consistency"];
  const scoreRows = scoreLabels.map((label, i) => ({ label, value: Number(item.performance?.[i] ?? 0) }));
  const matchupName = (id) => id?.toString().split("_").map((p)=>p ? p[0].toUpperCase()+p.slice(1) : p).join(" ") || "Unknown";
  const statBarWidth = (n) => `${Math.max(0, Math.min(100, (Number(n) || 0) / 2))}%`;

  return (
    <div className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/40" onClick={onClose}>
      <div className="w-full md:w-[760px] bg-white md:border md:border-slate-300 shadow-xl p-4 md:p-6" onClick={(e)=>e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-xl font-semibold">{item.name}</h3>
            <div className="mt-1 flex gap-1 flex-wrap">{item.types.map((t)=><TypeBadge key={t} t={t} />)}</div>
            <div className="mt-2 text-slate-500 text-xs capitalize">{league} • {cp} • {category}</div>
          </div>
          <div className="flex items-center gap-2">
            <a href={url} target="_blank" rel="noreferrer"
               className="px-3 py-1.5 bg-blue-700 text-white text-xs border border-blue-700">View on PvPoke</a>
            <button onClick={onClose} className="p-2 hover:bg-slate-100" aria-label="Close">✕</button>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-slate-50 border border-slate-200 p-3">
            <div className="text-xs font-semibold text-slate-500">Score</div>
            <div className="mt-2"><ScoreBar score={item.score} /></div>
          </div>
          <div className="bg-slate-50 border border-slate-200 p-3">
            <div className="text-xs font-semibold text-slate-500">Stats</div>
            <div className="mt-2 text-sm grid grid-cols-3 gap-2 tabular-nums">
              <div><div className="text-slate-500">Atk</div><div className="font-medium">{item.stats.atk}</div></div>
              <div><div className="text-slate-500">Def</div><div className="font-medium">{item.stats.def}</div></div>
              <div><div className="text-slate-500">HP</div><div className="font-medium">{item.stats.hp}</div></div>
            </div>
          </div>
          <div className="bg-slate-50 border border-slate-200 p-3">
            <div className="text-xs font-semibold text-slate-500">Stat Product</div>
            <div className="mt-2 text-lg font-bold tabular-nums">{statProduct(item).toLocaleString()}</div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-slate-50 border border-slate-200 p-3">
            <div className="text-xs font-semibold text-slate-500 mb-2">Key Wins</div>
            <div className="space-y-1.5">
              {(item.keyWins || []).slice(0,5).map((m,idx)=>(
                <div key={`${m.opponent}-${idx}`} className="flex items-center justify-between text-sm bg-white border border-slate-200 px-2 py-1">
                  <span>#{idx+1} {matchupName(m.opponent)}</span>
                  <span className="font-semibold tabular-nums text-blue-700">{Number(m.rating||0)}</span>
                </div>
              ))}
              {(item.keyWins || []).length===0 && <div className="text-xs text-slate-500">No matchup data available.</div>}
            </div>
          </div>
          <div className="bg-slate-50 border border-slate-200 p-3">
            <div className="text-xs font-semibold text-slate-500 mb-2">Key Losses</div>
            <div className="space-y-1.5">
              {(item.keyLosses || []).slice(0,5).map((m,idx)=>(
                <div key={`${m.opponent}-${idx}`} className="flex items-center justify-between text-sm bg-white border border-slate-200 px-2 py-1">
                  <span>#{idx+1} {matchupName(m.opponent)}</span>
                  <span className="font-semibold tabular-nums text-fuchsia-700">{Number(m.rating||0)}</span>
                </div>
              ))}
              {(item.keyLosses || []).length===0 && <div className="text-xs text-slate-500">No counter data available.</div>}
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-slate-50 border border-slate-200 p-3">
            <div className="text-xs font-semibold text-slate-500 mb-2">Performance</div>
            <div className="space-y-2">
              {scoreRows.map((s)=>(
                <div key={s.label}>
                  <div className="flex items-center justify-between text-xs mb-0.5">
                    <span>{s.label}</span>
                    <span className="tabular-nums">{s.value.toFixed(1)}</span>
                  </div>
                  <div className="h-2 bg-slate-200 overflow-hidden">
                    <div className="h-full bg-blue-600" style={{width:`${Math.max(0,Math.min(100,s.value))}%`}} />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="bg-slate-50 border border-slate-200 p-3">
            <div className="text-xs font-semibold text-slate-500 mb-2">Stats</div>
            <div className="space-y-2">
              <div>
                <div className="flex items-center justify-between text-xs mb-0.5"><span>Attack</span><span className="tabular-nums">{item.stats.atk}</span></div>
                <div className="h-2 bg-slate-200 overflow-hidden"><div className="h-full bg-cyan-500" style={{width:statBarWidth(item.stats.atk)}} /></div>
              </div>
              <div>
                <div className="flex items-center justify-between text-xs mb-0.5"><span>Defense</span><span className="tabular-nums">{item.stats.def}</span></div>
                <div className="h-2 bg-slate-200 overflow-hidden"><div className="h-full bg-cyan-500" style={{width:statBarWidth(item.stats.def)}} /></div>
              </div>
              <div>
                <div className="flex items-center justify-between text-xs mb-0.5"><span>Stamina</span><span className="tabular-nums">{item.stats.hp}</span></div>
                <div className="h-2 bg-slate-200 overflow-hidden"><div className="h-full bg-cyan-500" style={{width:statBarWidth(item.stats.hp)}} /></div>
              </div>
              <div>
                <div className="flex items-center justify-between text-xs mb-0.5"><span>Overall (Stat Product)</span><span className="tabular-nums">{statProduct(item).toLocaleString()}</span></div>
                <div className="h-2 bg-slate-200 overflow-hidden"><div className="h-full bg-blue-700" style={{width:statBarWidth(statProduct(item)/10)}} /></div>
              </div>
            </div>
          </div>
        </div>

        {(item.editorScore > 0 || item.editorNotes) && (
          <div className="mt-4 bg-slate-50 border border-slate-200 p-3">
            <div className="text-xs font-semibold text-slate-500">Editor Score</div>
            <div className="mt-1 flex items-start gap-3">
              <div className="px-2 py-1 bg-blue-100 border border-blue-200 text-blue-800 font-bold tabular-nums">{item.editorScore || "-"}</div>
              <div className="text-sm text-slate-700">{item.editorNotes || "No notes available."}</div>
            </div>
          </div>
        )}

        {!!(item.tags || []).length && (
          <div className="mt-4 bg-slate-50 border border-slate-200 p-3">
            <div className="text-xs font-semibold text-slate-500 mb-2">Traits</div>
            <div className="flex flex-wrap gap-2">
              {(item.tags || []).map((tag)=><Badge key={tag} className="bg-emerald-100 text-emerald-800 border border-emerald-200">+ {tag}</Badge>)}
            </div>
          </div>
        )}

        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-slate-50 border border-slate-200 p-3">
            <div className="text-xs font-semibold text-slate-500">Fast Moves</div>
            <div className="mt-1 flex flex-wrap gap-2">{(item.moves.fast||[]).map((m)=><Badge key={m} className="bg-white border border-slate-200">{m}</Badge>)}</div>
          </div>
          <div className="bg-slate-50 border border-slate-200 p-3">
            <div className="text-xs font-semibold text-slate-500">Charged Moves</div>
            <div className="mt-1 flex flex-wrap gap-2">{(item.moves.charged||[]).map((m)=><Badge key={m} className="bg-white border border-slate-200">{m}</Badge>)}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
