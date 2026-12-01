import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";

const initial = { q: "", ip: "", severity: "", source: "", hours: "24" };
const when = (value) => new Date(value).toLocaleString();
const number = (value) => new Intl.NumberFormat().format(value ?? 0);

function Icon({ name = "shield", size = 20 }) {
  const paths = {
    shield: (
      <>
        <path d="M12 3 4 6v6c0 5 8 9 8 9s8-4 8-9V6l-8-3Z" />
        <path d="m8 12 3 3 5-6" />
      </>
    ),
    activity: <path d="M3 12h4l3-8 4 16 3-8h4" />,
    search: (
      <>
        <circle cx="10.5" cy="10.5" r="6.5" />
        <path d="m16 16 5 5" />
      </>
    ),
    arrow: <path d="M5 12h14m-5-5 5 5-5 5" />,
    lock: (
      <>
        <rect x="5" y="10" width="14" height="11" rx="2" />
        <path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2" />
      </>
    ),
    close: <path d="m6 6 12 12M6 18 18 6" />,
    download: (
      <>
        <path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" />
      </>
    ),
    alert: (
      <>
        <path d="m12 3 10 18H2L12 3Zm0 6v5" />
        <path d="M12 17h.01" />
      </>
    ),
  };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

async function read(path, key, signal) {
  const res = await fetch("/api/" + path, {
    headers: { "X-API-Key": key },
    signal,
  });
  if (!res.ok)
    throw new Error(
      res.status === 401
        ? "Access denied. Check your viewer key and try again."
        : `Request failed (${res.status}). Check your filters and service status.`,
    );
  return res;
}

function Severity({ value }) {
  return (
    <span className={`severity ${value}`}>
      <span className="dot" />
      {value}
    </span>
  );
}

function Empty({ title, children }) {
  return (
    <div className="empty">
      <Icon name="activity" size={28} />
      <strong>{title}</strong>
      <p>{children}</p>
    </div>
  );
}

function Evidence({ event, accessKey, onClose }) {
  const dialog = useRef(null);
  const returnFocus = useRef(document.activeElement);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      element.close();
      document.body.style.overflow = previous;
      if (returnFocus.current?.isConnected) returnFocus.current.focus();
    };
  }, []);
  async function download() {
    setDownloading(true);
    setError("");
    try {
      const blob = await (await read("reports/" + event.id, accessKey)).blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `incident-${event.id}.md`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(e.message);
    } finally {
      setDownloading(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      className="evidence"
      aria-labelledby="evidence-title"
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === dialog.current) onClose();
      }}
    >
      <div className="dialog-content">
        <div className="panel-heading">
          <div>
            <span className="eyebrow">Incident detail</span>
            <h2 id="evidence-title">Event evidence</h2>
          </div>
          <button
            className="icon-button"
            aria-label="Close evidence"
            onClick={onClose}
            autoFocus
          >
            <Icon name="close" />
          </button>
        </div>
        <Severity value={event.severity} />
        <p className="event-message">{event.message}</p>
        <dl className="evidence-grid">
          {Object.entries({
            "Source IP": event.ip,
            "Observed at": when(event.timestamp),
            Source: event.source,
            Activity: `${event.action} / ${event.outcome}`,
            "Failures in 5 min": event.failures_5m,
            "Isolation score": event.anomaly_score,
          }).map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <div className="reason">
          <span className="eyebrow">Detection reasons</span>
          <p>{event.reasons.join(" · ") || "Within demo baseline"}</p>
        </div>
        <p className="event-id">
          Event ID <span>{event.id}</span>
        </p>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button className="secondary" onClick={onClose}>
            Close
          </button>
          <button className="primary" disabled={downloading} onClick={download}>
            <Icon name="download" />
            {downloading ? "Downloading…" : "Download report (.md)"}
          </button>
        </div>
      </div>
    </dialog>
  );
}

function App() {
  const [key, setKey] = useState("");
  const [entry, setEntry] = useState("");
  const [signingIn, setSigningIn] = useState(false);
  const [loginError, setLoginError] = useState("");
  const [filters, filter] = useState(initial);
  const [query, setQuery] = useState({ q: "", ip: "" });
  const [offset, page] = useState(0);
  const [rows, setRows] = useState([]);
  const [stats, setStats] = useState(null);
  const [error, setError] = useState("");
  const [stamp, setStamp] = useState("");
  const [loading, setLoading] = useState(true);
  const [selected, select] = useState(null);
  const explorer = useRef(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      filter((f) =>
        f.q === query.q && f.ip === query.ip ? f : { ...f, ...query },
      );
      page(0);
    }, 350);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    let timer;
    setLoading(true);
    setRows([]);
    async function refresh() {
      try {
        const params = new URLSearchParams({ ...filters, offset, limit: 25 });
        const [s, r] = await Promise.all(
          ["summary?hours=" + filters.hours, "logs?" + params].map(
            async (url) => (await read(url, key, controller.signal)).json(),
          ),
        );
        if (!controller.signal.aborted) {
          setStats(s);
          setRows(r);
          setStamp(
            new Date().toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            }),
          );
          setError("");
        }
      } catch (e) {
        if (!controller.signal.aborted) setError(e.message);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          timer = setTimeout(refresh, 3000);
        }
      }
    }
    refresh();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [key, filters, offset]);

  async function signIn(e) {
    e.preventDefault();
    if (!entry.trim()) {
      setLoginError("Enter your viewer key to continue.");
      return;
    }
    setSigningIn(true);
    setLoginError("");
    try {
      await read("summary?hours=24", entry.trim());
      setKey(entry.trim());
      setEntry("");
    } catch (e) {
      setLoginError(e.message);
    } finally {
      setSigningIn(false);
    }
  }
  function change(name, value) {
    filter((f) => ({ ...f, [name]: value }));
    page(0);
    select(null);
  }
  function reset() {
    setQuery({ q: "", ip: "" });
    filter((f) => ({ ...initial, hours: f.hours }));
    page(0);
    select(null);
  }
  function lock() {
    setKey("");
    setStats(null);
    setRows([]);
    select(null);
    setError("");
    setStamp("");
    filter(initial);
    setQuery({ q: "", ip: "" });
    page(0);
  }
  const filtered = query.q || query.ip || filters.severity || filters.source;
  const flagged = stats
    ? (stats.counts.medium || 0) +
      (stats.counts.high || 0) +
      (stats.counts.critical || 0)
    : 0;

  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="topbar">
        <div className="brand">
          <span className="brand-icon">
            <Icon size={24} />
          </span>
          <div>
            <strong>
              Sentinel<span>Desk</span>
            </strong>
            <small>Security operations console</small>
          </div>
        </div>
        <div className="header-actions">
          <span className="workspace">Local workspace</span>
          {key && (
            <button className="secondary lock-button" onClick={lock}>
              <Icon name="lock" />
              <span>Lock console</span>
            </button>
          )}
        </div>
      </header>
      <main id="main-content">
        {!key ? (
          <div className="login-layout">
            <section className="login-intro">
              <span className="eyebrow">
                <span className="dot" /> Your security, in focus
              </span>
              <h1>
                See the signals.
                <br />
                <span>Understand the risk.</span>
              </h1>
              <p>
                Explore security events, investigate unusual activity, and turn
                detection evidence into clear incident reports.
              </p>
              <div className="login-features">
                {[
                  ["activity", "Live event monitoring"],
                  ["search", "Detailed investigation"],
                  ["shield", "Evidence you can trace"],
                ].map(([icon, label]) => (
                  <div key={label}>
                    <Icon name={icon} />
                    {label}
                  </div>
                ))}
              </div>
              <div className="demo-note">
                Demo environment · Models trained on synthetic data
              </div>
            </section>
            <form
              className="login panel"
              onSubmit={signIn}
              aria-busy={signingIn}
            >
              <span className="login-icon">
                <Icon name="lock" size={26} />
              </span>
              <span className="eyebrow">Analyst access</span>
              <h2>Welcome to your console</h2>
              <p>Enter your viewer key to access the workspace.</p>
              <label htmlFor="viewer-key">Viewer key</label>
              <input
                id="viewer-key"
                autoFocus
                required
                type="password"
                autoComplete="off"
                placeholder="Enter your viewer key"
                value={entry}
                onChange={(e) => setEntry(e.target.value)}
                aria-describedby={
                  loginError ? "login-error key-help" : "key-help"
                }
                aria-invalid={!!loginError}
              />
              <small id="key-help">
                Use the VIEW_KEY from your local .env file.
              </small>
              {loginError && (
                <p id="login-error" className="error" role="alert">
                  {loginError}
                </p>
              )}
              <button className="primary" disabled={signingIn}>
                {signingIn ? "Connecting…" : "Open console"}
                <Icon name="arrow" />
              </button>
              <span className="login-footnote">
                <Icon name="shield" size={16} /> Your key stays in this session.
              </span>
            </form>
          </div>
        ) : (
          <>
            <section className="page-heading">
              <div>
                <span className="eyebrow">Workspace / Overview</span>
                <h1>Threat overview</h1>
                <p>A clear view of your security activity.</p>
              </div>
              <div className="overview-tools">
                <span className={`live-status ${error ? "offline" : ""}`}>
                  <span className="dot" />
                  {error
                    ? "Connection issue"
                    : stamp
                      ? "Auto-refresh · 3s"
                      : "Connecting…"}
                </span>
                <label className="window-label">
                  Analysis window
                  <select
                    value={filters.hours}
                    onChange={(e) => change("hours", e.target.value)}
                  >
                    <option value="1">Last hour</option>
                    <option value="24">Last 24 hours</option>
                    <option value="168">Last 7 days</option>
                    <option value="720">Last 30 days</option>
                  </select>
                </label>
              </div>
            </section>
            {error && (
              <div className="error-banner" role="alert">
                <Icon name="alert" />
                <span>
                  {error} Retrying automatically. Displayed data may be out of
                  date.
                </span>
              </div>
            )}
            <section
              className="metrics"
              aria-label="Event summary"
              aria-busy={!stats}
            >
              {[
                {
                  label: "Total events",
                  value: stats?.total,
                  tone: "total",
                  detail: "Across all sources",
                  icon: "activity",
                },
                {
                  label: "Medium",
                  value: stats?.counts.medium,
                  tone: "medium",
                  detail: "Unusual activity",
                  icon: "activity",
                },
                {
                  label: "High",
                  value: stats?.counts.high,
                  tone: "high",
                  detail: "Needs investigation",
                  icon: "alert",
                },
                {
                  label: "Critical",
                  value: stats?.counts.critical,
                  tone: "critical",
                  detail: "Priority review",
                  icon: "shield",
                },
              ].map((item) => (
                <article className={`metric ${item.tone}`} key={item.label}>
                  <div className="metric-top">
                    <span>{item.label}</span>
                    <span className="metric-icon">
                      <Icon name={item.icon} />
                    </span>
                  </div>
                  <strong>{stats ? number(item.value) : "—"}</strong>
                  <small>
                    <span className="dot" />
                    {item.detail}
                  </small>
                </article>
              ))}
            </section>
            <div className="insights">
              <section className="panel activity-panel">
                <div className="panel-heading">
                  <div>
                    <h2>Flagged activity</h2>
                    <p>Medium, high, and critical events by hour</p>
                  </div>
                  <span className="count-tag">{number(flagged)} flagged</span>
                </div>
                <div className="history">
                  {stats?.trend.map((t) => (
                    <div className="history-row" key={t.hour}>
                      <time dateTime={t.hour}>
                        {new Date(t.hour).toLocaleString([], {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </time>
                      <div
                        className="bar-track"
                        role="meter"
                        aria-label={`Flagged events at ${when(t.hour)}`}
                        aria-valuemin={0}
                        aria-valuemax={Math.max(
                          1,
                          ...stats.trend.map((x) => x.flagged),
                        )}
                        aria-valuenow={t.flagged}
                      >
                        <span
                          style={{
                            width: `${(t.flagged / Math.max(1, ...stats.trend.map((x) => x.flagged))) * 100}%`,
                          }}
                        />
                      </div>
                      <strong>{number(t.flagged)}</strong>
                    </div>
                  ))}
                </div>
                {!stats ? (
                  <Empty title="Loading activity">
                    Connecting to your workspace…
                  </Empty>
                ) : (
                  !stats.trend.length && (
                    <Empty title="No activity yet">
                      New events will appear here as they arrive.
                    </Empty>
                  )
                )}
              </section>
              <section className="panel risk-panel">
                <div className="panel-heading">
                  <div>
                    <h2>High-risk sources</h2>
                    <p>Select an IP to explore its events</p>
                  </div>
                  <Icon name="shield" />
                </div>
                <div className="risk-list">
                  {stats?.ips.map((item, index) => (
                    <button
                      className={`risk-source ${query.ip === item.ip ? "active" : ""}`}
                      key={item.ip}
                      onClick={() => {
                        setQuery((q) => ({ ...q, ip: item.ip }));
                        explorer.current?.scrollIntoView({
                          behavior: window.matchMedia(
                            "(prefers-reduced-motion: reduce)",
                          ).matches
                            ? "instant"
                            : "smooth",
                          block: "start",
                        });
                      }}
                    >
                      <span className="rank">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span className="source-address">{item.ip}</span>
                      <span className="risk-count">
                        {number(item.n)}
                        <small>events</small>
                      </span>
                      <Icon name="arrow" size={16} />
                    </button>
                  ))}
                </div>
                {stats && !stats.ips.length && (
                  <Empty title="No high-risk sources">
                    No high or critical events in this window.
                  </Empty>
                )}
              </section>
            </div>
            <section
              ref={explorer}
              className="panel explorer"
              aria-labelledby="explorer-title"
            >
              <div className="panel-heading">
                <div>
                  <span className="eyebrow">Investigate</span>
                  <h2 id="explorer-title">Log explorer</h2>
                </div>
                <span className="updated">
                  {stamp ? `Updated ${stamp}` : "Waiting for data"}
                </span>
              </div>
              <div className="filters">
                <label className="search-field">
                  Message search
                  <span className="input-with-icon">
                    <Icon name="search" size={18} />
                    <input
                      placeholder="Search event messages…"
                      value={query.q}
                      maxLength={200}
                      onChange={(e) =>
                        setQuery((q) => ({ ...q, q: e.target.value }))
                      }
                    />
                  </span>
                </label>
                <label>
                  Exact IP
                  <input
                    placeholder="e.g. 192.0.2.1"
                    value={query.ip}
                    onChange={(e) =>
                      setQuery((q) => ({ ...q, ip: e.target.value }))
                    }
                  />
                </label>
                {Object.entries({
                  severity: ["low", "medium", "high", "critical"],
                  source: ["server", "network", "application"],
                }).map(([name, values]) => (
                  <label key={name}>
                    {name}
                    <select
                      value={filters[name]}
                      onChange={(e) => change(name, e.target.value)}
                    >
                      <option value="">
                        All {name === "severity" ? "severities" : "sources"}
                      </option>
                      {values.map((v) => (
                        <option key={v} value={v}>
                          {v[0].toUpperCase() + v.slice(1)}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <div className="results-heading">
                <span>
                  {loading
                    ? "Loading events…"
                    : `${number(rows.length)} events on this page`}
                </span>
                {filtered && (
                  <button className="text-button" onClick={reset}>
                    <Icon name="close" size={14} />
                    Clear filters
                  </button>
                )}
              </div>
              <div className="log-results" aria-busy={loading}>
                <table>
                  <thead>
                    <tr>
                      {[
                        "Observed at",
                        "Severity",
                        "Source IP",
                        "Activity",
                        "Evidence",
                      ].map((h) => (
                        <th scope="col" key={h}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td className="cell-time" data-label="Observed at">
                          <time dateTime={r.timestamp}>
                            {when(r.timestamp)}
                          </time>
                        </td>
                        <td className="cell-severity" data-label="Severity">
                          <Severity value={r.severity} />
                        </td>
                        <td className="cell-ip" data-label="Source IP">
                          <span>{r.ip}</span>
                        </td>
                        <td className="cell-activity" data-label="Activity">
                          <span>{r.message}</span>
                          <small>
                            {r.source} · {r.action} / {r.outcome}
                          </small>
                        </td>
                        <td className="cell-action">
                          <button
                            className="inspect-button"
                            aria-label={`Inspect event from ${r.ip} at ${when(r.timestamp)}`}
                            onClick={() => select(r)}
                          >
                            Inspect
                            <Icon name="arrow" size={16} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!rows.length && (
                  <Empty
                    title={
                      loading
                        ? "Loading events"
                        : error
                          ? "Events unavailable"
                          : "No matching events"
                    }
                  >
                    {loading
                      ? "Fetching the latest activity…"
                      : error
                        ? "Check the service status or adjust your filters."
                        : "Try a different filter or analysis window."}
                  </Empty>
                )}
              </div>
              <footer className="pagination">
                <span className="page-size">25 events per page</span>
                <div>
                  <button
                    className="secondary"
                    disabled={loading || !offset}
                    onClick={() => page(offset - 25)}
                  >
                    Previous
                  </button>
                  <span>Page {1 + offset / 25}</span>
                  <button
                    className="secondary"
                    disabled={loading || rows.length < 25 || offset >= 9900}
                    onClick={() => page(offset + 25)}
                  >
                    Next
                  </button>
                </div>
              </footer>
            </section>
            <footer className="workspace-footer">
              <span>
                <Icon name="shield" size={15} /> SentinelDesk · Local workspace
              </span>
              <span>Synthetic models · Analyst review required</span>
            </footer>
            {selected && (
              <Evidence
                event={selected}
                accessKey={key}
                onClose={() => select(null)}
              />
            )}
          </>
        )}
      </main>
    </>
  );
}

createRoot(document.getElementById("root")).render(<App />);
