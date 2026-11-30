import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Search, ArrowUpRight, Activity, Users, Target, X, ChevronRight, Moon, Sun } from 'lucide-react';
import './styles.css';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const ROLE_NAMES = { centre_back: 'Centre back', ball_winner: 'Ball winner', finisher: 'Finisher', creative_attacker: 'Creative attacker' };
const RADAR_KEYS = ['xa_p90', 'chances_created_p90', 'dribbles_p90', 'xg_p90', 'passes_p90'];
const ROLE_IMPACT_KEYS = {
  creative_attacker: ['xg_p90', 'xa_p90', 'chances_created_p90', 'dribbles_p90', 'passes_p90'],
  finisher: ['xg_p90', 'xgot_p90', 'shots_p90', 'shots_on_target_p90', 'goals_p90'],
  centre_back: ['clearances_p90', 'blocks_p90', 'long_balls_p90', 'tackles_p90', 'interceptions_p90'],
  ball_winner: ['tackles_p90', 'interceptions_p90', 'recoveries_p90', 'poss_won_final_third_p90', 'clearances_p90'],
};
const fmt = (n, digits = 2) => Number.isFinite(Number(n)) ? Number(n).toFixed(digits) : '—';

function percentileAmong(value, values) {
  if (value === null || value === undefined || !Number.isFinite(Number(value)) || !values.length) return null;
  const numericValue = Number(value);
  const less = values.filter(peerValue => peerValue < numericValue).length;
  const equal = values.filter(peerValue => peerValue === numericValue).length;
  return ((less + equal / 2) / values.length) * 100;
}

function getImpactIndexes(players) {
  const playersByRole = new Map();
  players.forEach(player => {
    if (!playersByRole.has(player.role)) playersByRole.set(player.role, []);
    playersByRole.get(player.role).push(player);
  });

  const indexes = new Map();
  playersByRole.forEach(rolePlayers => rolePlayers.forEach(player => {
    const keys = ROLE_IMPACT_KEYS[player.role] || [];
    const percentiles = keys.map(key => {
      const values = rolePlayers.map(peer => peer.features?.[key])
        .filter(value => value !== null && value !== undefined && Number.isFinite(Number(value)))
        .map(Number);
      return percentileAmong(player.features?.[key], values);
    }).filter(value => value !== null);
    indexes.set(player.id, percentiles.length ? Math.round(percentiles.reduce((sum, value) => sum + value, 0) / percentiles.length) : null);
  }));
  return indexes;
}

function getRolePeerProfile(player, players, meta) {
  const peers = players.filter(p => p.role === player.role && p.features);
  const metrics = (meta?.features || []).map(feature => {
    const values = peers.map(p => p.features?.[feature.key])
      .filter(value => value !== null && value !== undefined && Number.isFinite(Number(value)))
      .map(Number);
    const value = player.features?.[feature.key];
    if (value === null || value === undefined || !Number.isFinite(Number(value)) || !values.length) return null;
    const numericValue = Number(value);
    const percentile = Math.round(percentileAmong(numericValue, values));
    return { key: feature.key, label: feature.name_en, value: numericValue, percentile };
  }).filter(Boolean);
  const byKey = new Map(metrics.map(metric => [metric.key, metric]));
  return {
    peerCount: peers.length,
    metrics,
    radar: RADAR_KEYS.map(key => byKey.get(key)).filter(Boolean),
    strengths: [...metrics].sort((a, b) => b.percentile - a.percentile).slice(0, 4),
    weaker: [...metrics].sort((a, b) => a.percentile - b.percentile).slice(0, 3),
  };
}

function RoleRadar({ metrics, playerName, roleLabel }) {
  const width = 440, height = 300, cx = 220, cy = 148, radius = 93;
  const angleAt = index => -Math.PI / 2 + (2 * Math.PI * index) / metrics.length;
  const pointAt = (index, value, scale = 1) => {
    const angle = angleAt(index), distance = radius * (value / 100) * scale;
    return [cx + Math.cos(angle) * distance, cy + Math.sin(angle) * distance];
  };
  const pointString = level => metrics.map((_, i) => pointAt(i, level).map(n => n.toFixed(1)).join(',')).join(' ');
  const profilePoints = metrics.map((metric, i) => pointAt(i, metric.percentile).map(n => n.toFixed(1)).join(',')).join(' ');

  return <svg className="role-radar" viewBox={`0 0 ${width} ${height}`} role="img" aria-labelledby="role-radar-title role-radar-description">
    <title id="role-radar-title">{playerName} profile compared with role peers</title>
    <desc id="role-radar-description">Five per-90 metrics shown as percentiles among {roleLabel} players. Fifty is the role median.</desc>
    {[25, 50, 75, 100].map(level => <polygon key={level} className="radar-grid" points={pointString(level)} />)}
    {metrics.map((_, i) => { const [x, y] = pointAt(i, 100); return <line key={`axis-${i}`} className="radar-axis" x1={cx} y1={cy} x2={x} y2={y} />; })}
    <polygon className="radar-profile" points={profilePoints} />
    {metrics.map((metric, i) => {
      const [x, y] = pointAt(i, metric.percentile);
      const angle = angleAt(i), labelRadius = radius + 27;
      const labelX = cx + Math.cos(angle) * labelRadius;
      const labelY = cy + Math.sin(angle) * labelRadius + 4;
      const anchor = Math.abs(Math.cos(angle)) < 0.28 ? 'middle' : Math.cos(angle) < 0 ? 'end' : 'start';
      const shortLabel = ({ xa_p90: 'xA / 90', chances_created_p90: 'Chances created', dribbles_p90: 'Successful dribbles', xg_p90: 'xG / 90', passes_p90: 'Accurate passes' })[metric.key] || metric.label;
      return <g key={metric.key}>
        <circle className="radar-point" cx={x} cy={y} r="3.5" />
        <text className="radar-label" x={labelX} y={labelY} textAnchor={anchor}>{shortLabel}</text>
      </g>;
    })}
  </svg>;
}

function PeerMetricList({ title, metrics, kind }) {
  return <section className={`peer-rank-group ${kind}`}>
    <h4>{title}</h4>
    <div className="peer-rank-list">{metrics.map(metric => <div className="peer-rank-row" key={metric.key}>
      <span>{metric.label}</span>
      <div className="peer-rank-track" role="progressbar" aria-label={`${metric.label} percentile among role peers`} aria-valuenow={metric.percentile} aria-valuemin="0" aria-valuemax="100">
        <i style={{ width: `${metric.percentile}%` }} />
      </div>
      <b>{metric.percentile}</b>
    </div>)}</div>
  </section>;
}

export function App() {
  const [meta, setMeta] = useState(null);
  const [players, setPlayers] = useState([]);
  const [query, setQuery] = useState('');
  const [team, setTeam] = useState('All teams');
  const [role, setRole] = useState('All roles');
  const [selected, setSelected] = useState(null);
  const [compare, setCompare] = useState([]);
  const [comparing, setComparing] = useState(false);
  const [error, setError] = useState('');
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('touchline-theme') || 'light'; } catch { return 'light'; }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('touchline-theme', theme); } catch { /* Keep the selected theme for this session. */ }
  }, [theme]);

  useEffect(() => {
    Promise.all([fetch(`${API}/api/meta`), fetch(`${API}/api/players?pageSize=500`)]).then(async ([m, p]) => {
      if (!m.ok || !p.ok) throw new Error('Could not load scouting data. Check that the API is running.');
      const [metaJson, playersJson] = await Promise.all([m.json(), p.json()]);
      setMeta(metaJson); setPlayers(playersJson.items || []);
    }).catch(e => setError(e.message));
  }, []);

  const teams = useMemo(() => ['All teams', ...new Set(players.map(p => p.team).filter(Boolean).sort())], [players]);
  const roles = useMemo(() => ['All roles', ...new Set(players.map(p => p.role).filter(Boolean))], [players]);
  const impactIndexes = useMemo(() => getImpactIndexes(players), [players]);
  const filtered = useMemo(() => players.filter(p =>
    (p.name?.toLowerCase().includes(query.toLowerCase()) || p.team?.toLowerCase().includes(query.toLowerCase())) &&
    (team === 'All teams' || p.team === team) && (role === 'All roles' || p.role === role)
  ), [players, query, team, role]);
  const sortedPlayers = useMemo(() => [...filtered].sort((a, b) =>
    (impactIndexes.get(b.id) ?? -1) - (impactIndexes.get(a.id) ?? -1)
  ), [filtered, impactIndexes]);
  const leaders = useMemo(() => [...players].sort((a,b) => (b.rating?.actual || 0) - (a.rating?.actual || 0)).slice(0, 5), [players]);
  const peerProfile = useMemo(() => selected ? getRolePeerProfile(selected, players, meta) : null, [selected, players, meta]);
  const selectedRoleLabel = ROLE_NAMES[selected?.role] || selected?.role?.replaceAll('_', ' ') || 'role';
  const toggleCompare = (player) => setCompare(current => current.some(p => p.id === player.id)
    ? current.filter(p => p.id !== player.id)
    : current.length < 3 ? [...current, player] : current);

  return <main className="shell">
    <header className="topbar"><a className="brand" href="#"><span className="brand-mark">T</span><span>TOUCHLINE<span className="brand-sub">SCOUTING INTELLIGENCE</span></span></a>
      <nav><a className="active" href="#players">Players</a><a href="#leaders">Top performers</a><span className="season">{meta?.season || 'Egyptian Premier League'} <i /></span></nav>
      <div className="header-tools"><button className="theme-toggle" type="button" onClick={() => setTheme(current => current === 'dark' ? 'light' : 'dark')} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`} aria-pressed={theme === 'dark'}>{theme === 'dark' ? <Sun size={16}/> : <Moon size={16}/>}<span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span></button><div className="live"><span /> DATA UPDATED {meta?.last_updated || '—'}</div></div>
    </header>
    <section className="hero"><div className="hero-copy"><div className="eyebrow"><span /> THE EGYPTIAN PREMIER LEAGUE · {meta?.season || '2026/27'}</div>
      <h1>Find your next<br/><em>difference maker.</em></h1><p>Explore player performance, discover stylistic matches, and uncover talent hiding in plain sight.</p>
      <div className="hero-actions"><a className="primary" href="#players">Explore players <ArrowUpRight size={16}/></a><span>DATA THROUGH MATCHDAY {String(meta?.matchdays_played || 0).padStart(2,'0')}</span></div>
    </div><div className="hero-card"><div className="card-top"><span>LEAGUE SNAPSHOT</span><Activity size={17}/></div><div className="big-number">{meta?.n_players ?? '—'}<small> players tracked</small></div><div className="snapshot-grid"><div><b>{teams.length > 1 ? teams.length - 1 : '—'}</b><span>CLUBS</span></div><div><b>{roles.length > 1 ? roles.length - 1 : '—'}</b><span>PLAYER ROLES</span></div><div><b>{meta?.matchdays_played ?? '—'}</b><span>MATCHDAYS</span></div></div><div className="card-foot"><span className="pulse"/> Scouting dataset active</div></div>
      <div className="hero-orb orb-one"/><div className="hero-orb orb-two"/>
    </section>
    <section className="content" id="players"><div className="section-heading"><div><div className="eyebrow dark">PLAYER DATABASE</div><h2>Know the player.<br/><em>See the potential.</em></h2></div><p>Filter the league by club or playing style. Select a player to see their profile and closest statistical matches.</p></div>
      <div className="toolbar"><label className="search"><Search size={18}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search players or clubs..."/><kbd>⌘ K</kbd></label><select value={team} onChange={e=>setTeam(e.target.value)}>{teams.map(t=><option key={t}>{t}</option>)}</select><select value={role} onChange={e=>setRole(e.target.value)}>{roles.map(r=><option key={r} value={r}>{r==='All roles'?r:ROLE_NAMES[r]||r}</option>)}</select><span className="result-count">{filtered.length} PLAYERS</span></div>
      {error && <div className="error">{error}</div>}
      <div className="table-wrap"><table><thead><tr><th>PLAYER</th><th>CLUB</th><th>PLAYING STYLE</th><th>MINUTES</th><th>RATING</th><th><span className="impact-heading" title="Average percentile across five role-specific metrics among role peers">IMPACT INDEX <span aria-hidden="true">↓</span></span></th><th>COMPARE</th><th></th></tr></thead><tbody>
        {sortedPlayers.map((p,i)=>{const impact=impactIndexes.get(p.id);return <tr key={p.id} onClick={()=>setSelected(p)}><td><span className="rank">{String(i+1).padStart(3,'0')}</span><b>{p.name}</b></td><td className="muted">{p.team}</td><td><span className="role-tag">{ROLE_NAMES[p.role]||p.role?.replaceAll('_',' ')}</span></td><td className="muted">{Number(p.minutes).toLocaleString()}</td><td><span className="rating">{fmt(p.rating?.actual)}</span></td><td><div className="impact-cell"><b>{impact ?? '—'}</b>{impact !== null && impact !== undefined && <span className="impact-track"><i style={{width:`${impact}%`}}/></span>}</div></td><td><button className={`compare-btn ${compare.some(x=>x.id===p.id)?'chosen':''}`} onClick={e=>{e.stopPropagation();toggleCompare(p)}}>{compare.some(x=>x.id===p.id)?'Added':'Compare'}</button></td><td><ChevronRight size={17}/></td></tr>})}
      </tbody></table>{!filtered.length && !error && <div className="empty">No players match those filters.</div>}</div>
    </section>
    <section className="leaders" id="leaders"><div className="leader-intro"><div className="eyebrow"><span/> FORM WATCH</div><h2>Early season<br/><em>standouts.</em></h2><p>Top rated players in the current dataset.</p></div><div className="leader-list">{leaders.map((p,i)=><button className="leader-row" key={p.id} onClick={()=>setSelected(p)}><span className="leader-num">0{i+1}</span><span className="leader-name"><b>{p.name}</b><small>{p.team} · {ROLE_NAMES[p.role]||p.role}</small></span><span className="leader-score">{fmt(p.rating?.actual)}<small>RATING</small></span><ArrowUpRight size={17}/></button>)}</div></section>
    <footer><span>TOUCHLINE <i>SCOUTING INTELLIGENCE</i></span><span><strong>BY :ENG.Ahmad Khater</strong></span><span>© {new Date().getFullYear()}</span></footer>
    {compare.length > 0 && <div className="compare-dock"><span><b>{compare.length}</b> player{compare.length===1?'':'s'} selected <small>Choose up to 3</small></span><button disabled={compare.length<2} onClick={()=>setComparing(true)}>Compare players <ArrowUpRight size={15}/></button><button className="clear-compare" onClick={()=>setCompare([])}>Clear</button></div>}
    {selected && <div className="modal-backdrop" onClick={()=>setSelected(null)}><article className="profile" onClick={e=>e.stopPropagation()}><button className="close" onClick={()=>setSelected(null)}><X size={20}/></button><div className="eyebrow dark">PLAYER PROFILE</div><h2>{selected.name}</h2><p className="profile-team">{selected.team} · {selectedRoleLabel}</p><div className="profile-stats"><div><b>{fmt(selected.rating?.actual)}</b><span>RATING</span></div><div><b>{Number(selected.minutes).toLocaleString()}</b><span>MINUTES</span></div><div><b>{fmt(selected.rating?.expected)}</b><span>EXPECTED RATING</span></div></div>
      <section className="peer-insights" aria-label="Player performance compared with role peers">
        <div className="peer-heading"><div><h3>Profile vs. role peers</h3><p>Per-90 percentile · 50 = role median</p></div><span>{peerProfile?.peerCount ?? 0} {selectedRoleLabel} peers</span></div>
        <div className="peer-grid"><div className="peer-radar-wrap">{peerProfile?.radar?.length ? <RoleRadar metrics={peerProfile.radar} playerName={selected.name} roleLabel={selectedRoleLabel} /> : <div className="peer-empty">Role comparison is unavailable for this player.</div>}</div>
          <div className="peer-ranks"><PeerMetricList title="Strengths" metrics={peerProfile?.strengths || []} kind="strength"/><PeerMetricList title="Weaker areas" metrics={peerProfile?.weaker || []} kind="weaker"/></div>
        </div>
        <p className="peer-note">Percentiles compare this player with others assigned to the same scouting role.</p>
      </section>
      <h3>PER 90 MINUTES</h3><div className="feature-list">{Object.entries(selected.features||{}).slice(0,10).map(([k,v])=><div key={k}><span>{k.replaceAll('_',' ')}</span><b>{fmt(v)}</b></div>)}</div><h3>SIMILAR PLAYERS</h3><div className="similar">{(selected.neighbors||[]).slice(0,5).map(n=>{const p=players.find(x=>x.id===n.id);return <div key={n.id}><span>{p?.name||n.id}</span><small>{p?.team} · distance {fmt(n.distance)}</small></div>})}</div></article></div>}
    {comparing && <div className="modal-backdrop" onClick={()=>setComparing(false)}><article className="comparison" onClick={e=>e.stopPropagation()}><button className="close" onClick={()=>setComparing(false)}><X size={20}/></button><div className="eyebrow dark">SIDE-BY-SIDE ANALYSIS</div><h2>Compare players</h2><div className="comparison-table"><div className="comparison-row comparison-head"><span>METRIC</span>{compare.map(p=><b key={p.id}>{p.name}<small>{p.team}</small></b>)}</div>{[['Rating',p=>p.rating?.actual],['Expected rating',p=>p.rating?.expected],['Minutes played',p=>p.minutes,0],['Goals per 90',p=>p.features?.goals_p90],['Expected goals per 90',p=>p.features?.xg_p90],['Expected assists per 90',p=>p.features?.xa_p90],['Successful dribbles per 90',p=>p.features?.dribbles_p90]].map(([label,get,digits=2])=><div className="comparison-row" key={label}><span>{label}</span>{compare.map(p=><b key={p.id}>{fmt(get(p),digits)}</b>)}</div>)}</div></article></div>}
  </main>;
}

const root = globalThis.__touchlineRoot || createRoot(document.getElementById('root'));
globalThis.__touchlineRoot = root;
root.render(<App/>);
