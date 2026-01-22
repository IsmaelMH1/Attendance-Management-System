import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { BrowserRouter, Routes, Route, Link, useLocation } from "react-router-dom";

const API_BASE = "http://localhost:8000";

function pad2(n) { return String(n).padStart(2, "0"); }
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function currentMonthStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; // YYYY-MM
}
function isSameDay(ts, day) {
  return typeof ts === "string" && ts.startsWith(day);
}

function Sidebar({ onSync, syncMsg }) {
  const loc = useLocation();
  const active = (path) => (loc.pathname === path ? "navItem active" : "navItem");

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="logo">F1G</div>
        <div>
          <div className="brandName">Ahmad</div>
          <div className="brandSub">Fitness One Gym • Attendance</div>
        </div>
      </div>

      <nav className="nav">
        <Link className={active("/")} to="/">🏠 Dashboard</Link>
        <Link className={active("/employees")} to="/employees">👥 Employees</Link>
        <Link className={active("/schedules")} to="/schedules">🕒 Schedules</Link>
        <Link className={active("/reports")} to="/reports">📊 Employees Schedule</Link>

        <div className="navItem" onClick={onSync} style={{ cursor: "pointer" }}>
          🔄 Sync Now
        </div>
        {syncMsg ? <div className="syncMsg">{syncMsg}</div> : null}

      </nav>

      <div className="sideFooter">
        <div className="mutedSmall">Device: 192.168.1.201:4370</div>
        <div className="mutedSmall">API: {API_BASE}</div>
      </div>
    </aside>
  );
}

function Topbar({ title }) {
  return (
    <header className="topbar">
      <div className="topTitle">{title}</div>
      <div className="topRight">Fitness One Gym • © 2026</div>
    </header>
  );
}

function Card({ title, value, sub }) {
  return (
    <div className="card">
      <div className="cardTitle">{title}</div>
      <div className="cardValue">{value}</div>
      {sub ? <div className="cardSub">{sub}</div> : null}
    </div>
  );
}

function Dashboard({ syncToken }) {
  const [logs, setLogs] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [day, setDay] = useState(todayStr());

  async function load() {
    const [l, e] = await Promise.all([
      axios.get(`${API_BASE}/logs?limit=2000`),
      axios.get(`${API_BASE}/employees`)
    ]);
    setLogs(l.data || []);
    setEmployees(e.data || []);
  }

  useEffect(() => { load(); }, [syncToken]);

  const nameByUserId = useMemo(() => {
    const m = {};
    for (const emp of employees) m[String(emp.user_id)] = emp.name;
    return m;
  }, [employees]);

  const stats = useMemo(() => {
    const total = logs.length;
    const todayLogs = logs.filter((r) => isSameDay(r.timestamp, day));
    const todayCount = todayLogs.length;
    const uniqueUsersToday = new Set(todayLogs.map((r) => String(r.user_id))).size;
    const lastRecord = logs[0]?.timestamp || "—";
    return { total, todayCount, uniqueUsersToday, lastRecord };
  }, [logs, day]);

  const tableRows = useMemo(() => {
    return logs.filter((r) => isSameDay(r.timestamp, day)).slice(0, 200);
  }, [logs, day]);

  const getName = (uid) => nameByUserId[String(uid)] || `User ${uid}`;

  return (
    <div className="content">
      <div className="cardsRow">
        <Card title="Total Records" value={stats.total} />
        <Card title={`Today Total (${day})`} value={stats.todayCount} />
        <Card title="Unique Users Today" value={stats.uniqueUsersToday} />
        <Card title="Last Record" value={stats.lastRecord} sub="Latest timestamp" />
      </div>

      <div className="controls">
        <div className="controlsLeft">
          <input className="input" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
        </div>
        <div className="controlsRight">
          <button className="btn" onClick={load}>Refresh</button>
        </div>
      </div>

      <div className="tablePanel">
        <div className="tableHeader">
          <div className="tableTitle">Today Attendance</div>
          <div className="tableSub">Showing {tableRows.length} records</div>
        </div>
        <div className="tableWrap">
          <table className="table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>PIN</th>
                <th>Timestamp</th>
              </tr>
            </thead>
            <tbody>
              {tableRows.length === 0 ? (
                <tr><td colSpan={3} className="empty">No records today.</td></tr>
              ) : tableRows.map((r, idx) => (
                <tr key={`${r.user_id}-${r.timestamp}-${idx}`}>
                  <td><span className="nameBadge">{getName(r.user_id)}</span></td>
                  <td><span className="badge">{r.user_id}</span></td>
                  <td>{r.timestamp}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="footNote">
          Go to “Employees Schedule” for late/early and monthly totals.
        </div>
      </div>
    </div>
  );
}

function EmployeesPage({ syncToken }) {
  const [employees, setEmployees] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [user_id, setUserId] = useState("");
  const [name, setName] = useState("");

  async function load() {
    const [e, s] = await Promise.all([
      axios.get(`${API_BASE}/employees`),
      axios.get(`${API_BASE}/schedules`)
    ]);
    setEmployees(e.data || []);
    setSchedules(s.data || []);
  }
  useEffect(() => { load(); }, [syncToken]);

  async function addEmployee() {
    if (!user_id.trim() || !name.trim()) return;
    await axios.post(`${API_BASE}/employees`, { user_id, name });
    setUserId("");
    setName("");
    await load();
  }

  async function removeEmployee(id) {
    await axios.delete(`${API_BASE}/employees/${id}`);
    await load();
  }

  async function setSchedule(empId, scheduleId) {
    await axios.put(`${API_BASE}/employees/${empId}/schedule`, { schedule_id: scheduleId ? Number(scheduleId) : null });
    await load();
  }

  return (
    <div className="content">
      <div className="panelLike">
        <div className="panelHead">Employees</div>
        <div className="panelBody2">
          <div className="row">
            <input className="input" placeholder="PIN (device user id)" value={user_id} onChange={(e)=>setUserId(e.target.value)} />
            <input className="input" placeholder="Employee name" value={name} onChange={(e)=>setName(e.target.value)} />
            <button className="btn primary" onClick={addEmployee}>Add</button>
          </div>

          <div className="tableWrap" style={{ marginTop: 12 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>PIN</th>
                  <th>Schedule</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {employees.map((e) => (
                  <tr key={e.id}>
                    <td><span className="nameBadge">{e.name}</span></td>
                    <td><span className="badge">{e.user_id}</span></td>
                    <td>
                      <select className="input" value={e.schedule_id ?? ""} onChange={(ev)=>setSchedule(e.id, ev.target.value)}>
                        <option value="">(No schedule)</option>
                        {schedules.map((s) => (
                          <option key={s.id} value={s.id}>{s.name} ({s.start_time}-{s.end_time})</option>
                        ))}
                      </select>
                    </td>
                    <td style={{ width: 120 }}>
                      <button className="btn" onClick={()=>removeEmployee(e.id)}>Delete</button>
                    </td>
                  </tr>
                ))}
                {employees.length === 0 ? <tr><td colSpan={4} className="empty">No employees yet.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

function SchedulesPage({ syncToken }) {
  const [schedules, setSchedules] = useState([]);

  const [form, setForm] = useState({
    name: "",
    start_time: "16:00",
    end_time: "00:00",
    late_grace_min: 0,
    early_grace_min: 0,
    mon: true, tue: true, wed: true, thu: true, fri: true, sat: true, sun: false
  });

  async function load() {
    const s = await axios.get(`${API_BASE}/schedules`);
    setSchedules(s.data || []);
  }
  useEffect(() => { load(); }, [syncToken]);

  async function addSchedule() {
    if (!form.name.trim()) return;
    await axios.post(`${API_BASE}/schedules`, form);
    setForm({ ...form, name: "" });
    await load();
  }

  async function removeSchedule(id) {
    await axios.delete(`${API_BASE}/schedules/${id}`);
    await load();
  }

  const toggle = (k) => setForm((p) => ({ ...p, [k]: !p[k] }));

  return (
    <div className="content">
      <div className="panelLike">
        <div className="panelHead">Schedules</div>
        <div className="panelBody2">
          <div className="row" style={{ flexWrap: "wrap" }}>
            <input className="input" placeholder="Schedule name (e.g. 4pm-12am)" value={form.name}
              onChange={(e)=>setForm({...form, name:e.target.value})} />
            <input className="input" type="time" value={form.start_time}
              onChange={(e)=>setForm({...form, start_time:e.target.value})} />
            <input className="input" type="time" value={form.end_time}
              onChange={(e)=>setForm({...form, end_time:e.target.value})} />
            <input className="input" type="number" min="0" placeholder="Late grace"
              value={form.late_grace_min}
              onChange={(e)=>setForm({...form, late_grace_min: Number(e.target.value)})} />
            <input className="input" type="number" min="0" placeholder="Early grace"
              value={form.early_grace_min}
              onChange={(e)=>setForm({...form, early_grace_min: Number(e.target.value)})} />
            <button className="btn primary" onClick={addSchedule}>Add</button>
          </div>

          <div className="daysRow">
            {["mon","tue","wed","thu","fri","sat","sun"].map((d)=>(
              <label key={d} className="check">
                <input type="checkbox" checked={form[d]} onChange={()=>toggle(d)} />
                <span>{d.toUpperCase()}</span>
              </label>
            ))}
          </div>

          <div className="tableWrap" style={{ marginTop: 12 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Time</th>
                  <th>Grace</th>
                  <th>Days</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {schedules.map((s) => (
                  <tr key={s.id}>
                    <td><b>{s.name}</b></td>
                    <td>{s.start_time} → {s.end_time}</td>
                    <td>Late {s.late_grace_min}m / Early {s.early_grace_min}m</td>
                    <td>
                      {["mon","tue","wed","thu","fri","sat","sun"].filter((d)=>s[d]).map((d)=>d.toUpperCase()).join(", ")}
                    </td>
                    <td style={{ width: 120 }}>
                      <button className="btn" onClick={()=>removeSchedule(s.id)}>Delete</button>
                    </td>
                  </tr>
                ))}
                {schedules.length === 0 ? <tr><td colSpan={5} className="empty">No schedules yet.</td></tr> : null}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

function ReportsPage({ syncToken }) {
  const [dateStr, setDateStr] = useState(todayStr());
  const [month, setMonth] = useState(currentMonthStr());

  const [daily, setDaily] = useState([]);
  const [monthly, setMonthly] = useState([]);
  const [loadingDaily, setLoadingDaily] = useState(false);
  const [loadingMonthly, setLoadingMonthly] = useState(false);

  async function loadDaily() {
    setLoadingDaily(true);
    try {
      const res = await axios.get(`${API_BASE}/report/daily?date_str=${dateStr}`);
      setDaily(res.data || []);
    } finally {
      setLoadingDaily(false);
    }
  }

  async function loadMonthly() {
    setLoadingMonthly(true);
    try {
      const res = await axios.get(`${API_BASE}/report/monthly?month=${month}`);
      setMonthly(res.data || []);
    } finally {
      setLoadingMonthly(false);
    }
  }

  useEffect(() => {
    // when you open page, load both
    loadDaily();
    loadMonthly();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncToken]);

  return (
    <div className="content">
      <div className="panelLike">
        <div className="panelHead">Employees Schedule (Daily)</div>
        <div className="panelBody2">
          <div className="row" style={{ flexWrap: "wrap" }}>
            <input className="input" type="date" value={dateStr} onChange={(e) => setDateStr(e.target.value)} />
            <button className="btn primary" onClick={loadDaily} disabled={loadingDaily}>
              {loadingDaily ? "Loading..." : "Load Daily"}
            </button>
          </div>

          <div className="tableWrap" style={{ marginTop: 12 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Schedule</th>
                  <th>Shift</th>
                  <th>IN</th>
                  <th>OUT</th>
                  <th>Late (min)</th>
                  <th>Early (min)</th>
                  <th>Worked (h)</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {daily.length === 0 ? (
                  <tr><td colSpan={9} className="empty">No daily report.</td></tr>
                ) : daily.map((r) => (
                  <tr key={r.employee_id}>
                    <td><span className="nameBadge">{r.name}</span></td>
                    <td>{r.schedule_name ? <span className="badge">{r.schedule_name}</span> : "—"}</td>
                    <td>
                      {r.shift_start ? `${r.shift_start.slice(11,16)} → ${r.shift_end.slice(11,16)}` : "—"}
                    </td>
                    <td>{r.in_time ? r.in_time.slice(11,19) : "—"}</td>
                    <td>{r.out_time ? r.out_time.slice(11,19) : "—"}</td>
                    <td>{r.late_min}</td>
                    <td>{r.early_min}</td>
                    <td>{(r.worked_min / 60).toFixed(2)}</td>
                    <td>{r.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="footNote">
            Rule: first punch = IN, last punch = OUT.
          </div>
        </div>
      </div>

      <div className="panelLike">
        <div className="panelHead">Monthly Totals</div>
        <div className="panelBody2">
          <div className="row" style={{ flexWrap: "wrap" }}>
            <input className="input" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
            <button className="btn primary" onClick={loadMonthly} disabled={loadingMonthly}>
              {loadingMonthly ? "Loading..." : "Load Monthly"}
            </button>
          </div>

          <div className="tableWrap" style={{ marginTop: 12 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Schedule</th>
                  <th>Days Present</th>
                  <th>Days Absent</th>
                  <th>Worked Hours</th>
                  <th>Total Late (min)</th>
                  <th>Total Early (min)</th>
                </tr>
              </thead>
              <tbody>
                {monthly.length === 0 ? (
                  <tr><td colSpan={7} className="empty">No monthly report.</td></tr>
                ) : monthly.map((r) => (
                  <tr key={r.employee_id}>
                    <td><span className="nameBadge">{r.name}</span></td>
                    <td>{r.schedule_name ? <span className="badge">{r.schedule_name}</span> : "—"}</td>
                    <td>{r.days_present}</td>
                    <td>{r.days_absent}</td>
                    <td>{r.worked_hours}</td>
                    <td>{r.late_min}</td>
                    <td>{r.early_min}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="footNote">
            Monthly sums are based on daily calculations.
          </div>
        </div>
      </div>
    </div>
  );
}

function AppShell() {
  const [syncToken, setSyncToken] = useState(0);
  const [syncMsg, setSyncMsg] = useState("");

  async function syncNow() {
    try {
      setSyncMsg("Syncing...");
      const res = await axios.post(`${API_BASE}/sync`, {}, { timeout: 20000 });
      setSyncMsg(`Synced ✅ New: ${res.data.new_records} | Total: ${res.data.total_records}`);
      setSyncToken((x) => x + 1);
      setTimeout(() => setSyncMsg(""), 3000);
    } catch (e) {
      const errText =
        e?.response?.data?.detail ||
        e?.response?.data?.error ||
        e?.message ||
        "Sync failed";
      setSyncMsg(`❌ Sync failed: ${errText}`);
    }
  }

  return (
    <div className="layout">
      <Sidebar onSync={syncNow} syncMsg={syncMsg} />

      <main className="main">
        <Routes>
          <Route path="/" element={<><Topbar title="Dashboard" /><Dashboard syncToken={syncToken} /></>} />
          <Route path="/employees" element={<><Topbar title="Employees" /><EmployeesPage syncToken={syncToken} /></>} />
          <Route path="/schedules" element={<><Topbar title="Schedules" /><SchedulesPage syncToken={syncToken} /></>} />
          <Route path="/reports" element={<><Topbar title="Employees Schedule" /><ReportsPage syncToken={syncToken} /></>} />
        </Routes>
      </main>

      <style>{`
        :root{
          --side:#243344; --side2:#1e2b3a; --blue:#1f3b7a; --yellow:#f5c400;
          --bg:#f3f5f8; --card:#ffffff; --muted:rgba(17,24,39,0.6);
          --shadow:0 10px 24px rgba(0,0,0,0.08); --radius:14px;
        }
        *{box-sizing:border-box}
       body{margin:0;width:100%;background:var(--bg);font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial}

        a{color:inherit;text-decoration:none}
        .layout{display:flex;min-height:100vh}
        .sidebar{
          width:280px;background:linear-gradient(180deg,var(--side) 0%, var(--side2) 100%);
          color:white; padding:18px 16px; display:flex; flex-direction:column; gap:18px;
        }
        .brand{display:flex;gap:12px;align-items:center;padding:8px 8px}
        .logo{width:44px;height:44px;border-radius:12px;background:var(--yellow);color:#111827;display:grid;place-items:center;font-weight:900;}
        .brandName{font-weight:800;font-size:16px}
        .brandSub{font-size:12px;opacity:.75;margin-top:2px}
        .nav{display:flex;flex-direction:column;gap:8px;margin-top:6px}
        .navItem{padding:12px 12px;border-radius:12px;opacity:.92;background:rgba(255,255,255,0.04);display:block}
        .navItem:hover{background:rgba(255,255,255,0.08)}
        .navItem.active{background:rgba(31,59,122,0.85);font-weight:800}
        .sideFooter{margin-top:auto;padding:10px 8px;opacity:.75}
        .mutedSmall{font-size:12px}

        .syncMsg{
          margin-top:10px;
          padding:10px 12px;
          border-radius:12px;
          background:rgba(255,255,255,0.08);
          font-size:12px;
          font-weight:800;
          line-height:1.2;
        }

        .main{flex:1;display:flex;flex-direction:column;width:100%}
        .topbar{height:60px;background:var(--yellow);display:flex;align-items:center;justify-content:space-between;padding:0 22px;box-shadow:var(--shadow)}
        .topTitle{font-weight:900;font-size:18px;color:#111827}
        .topRight{font-weight:700;color:#111827;opacity:.85;font-size:13px}
        .content{width:100%;padding:22px;display:flex;flex-direction:column;gap:14px}

        .cardsRow{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px}
        .card{background:var(--card);border-radius:var(--radius);box-shadow:var(--shadow);padding:16px 18px}
        .cardTitle{color:var(--muted);font-size:12px;font-weight:800}
        .cardValue{font-size:28px;font-weight:900;color:#111827;margin-top:6px}
        .cardSub{margin-top:6px;color:var(--muted);font-size:12px}

        .controls{background:var(--card);border-radius:var(--radius);box-shadow:var(--shadow);padding:12px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
        .controlsLeft,.controlsRight{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
        .input{height:38px;border-radius:10px;border:1px solid rgba(0,0,0,0.12);padding:0 12px;min-width:220px;outline:none;background:white}
        .btn{height:38px;border-radius:10px;border:1px solid rgba(0,0,0,0.12);padding:0 14px;background:white;cursor:pointer;font-weight:800}
        .btn.primary{background:var(--blue);color:white;border:1px solid rgba(31,59,122,0.4)}
        .check{display:flex;gap:8px;align-items:center;color:var(--muted);font-size:12px;font-weight:700}

        .tablePanel{width:100%;max-width:none;background:var(--card);border-radius:var(--radius);box-shadow:var(--shadow);overflow:hidden}
        .tableHeader{background:rgba(31,59,122,0.92);color:white;padding:10px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px}
        .tableTitle{font-weight:900}
        .tableSub{font-size:12px;opacity:.9;font-weight:800}
        .tableWrap{overflow:auto}
        .table{width:100%;border-collapse:collapse}
        th,td{padding:12px 14px;border-bottom:1px solid rgba(0,0,0,0.06);text-align:left;white-space:nowrap}
        th{font-size:12px;color:rgba(17,24,39,0.7);background:#fafbfc}
        td{font-size:13px;color:#111827}
        .badge{display:inline-block;padding:5px 10px;border-radius:999px;background:rgba(31,59,122,0.12);color:var(--blue);font-weight:900;font-size:12px}
        .nameBadge{display:inline-block;padding:6px 10px;border-radius:999px;background:rgba(245,196,0,0.22);color:#111827;font-weight:900;font-size:12px;border:1px solid rgba(245,196,0,0.35)}
        .empty{padding:16px;color:var(--muted);font-weight:800}
        .footNote{padding:10px 14px;color:var(--muted);font-size:12px;font-weight:800}

        .panelLike{width:100%;max-width:none;background:var(--card);border-radius:var(--radius);box-shadow:var(--shadow);overflow:hidden}
        .panelHead{background:rgba(31,59,122,0.92);color:white;padding:10px 14px;font-weight:900}
        .panelBody2{padding:14px}
        .row{display:flex;gap:10px;align-items:center}
        .daysRow{display:flex;gap:10px;flex-wrap:wrap;margin-top:10px}

        @media (max-width:1100px){ .cardsRow{grid-template-columns:repeat(2,minmax(0,1fr))} }
        @media (max-width:780px){ .sidebar{display:none} .cardsRow{grid-template-columns:1fr} .input{min-width:180px} }
        html, body, #root { height: 100%; width: 100%; }
.layout { width: 100%; }
.main { width: 100%; min-width: 0; }
.topbar { width: 100%; }
.content { width: 100%; min-width: 0; }

.tableWrap { width: 100%; }
.panelLike, .tablePanel { width: 100%; }

      `}</style>
    </div>
  );
}


export default function App() {
  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  );
}
