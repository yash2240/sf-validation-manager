import React, { useState, useEffect, useCallback } from 'react';
import './App.css';

const API = {
  async getSalesforceAuthUrl() {
    const res = await fetch('/auth/salesforce');
    return res.json();
  },
  async exchangeCode(code) {
    const res = await fetch('/auth/callback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    return res.json();
  },
  async getValidationRules(accessToken, instanceUrl) {
    const res = await fetch('/api/validation-rules', {
      headers: { accesstoken: accessToken, instanceurl: instanceUrl },
    });
    return res.json();
  },
  async toggleRule(id, active, accessToken, instanceUrl) {
    const res = await fetch(`/api/validation-rules/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', accesstoken: accessToken, instanceurl: instanceUrl },
      body: JSON.stringify({ active }),
    });
    return res.json();
  },
};

function getSession() {
  try { return JSON.parse(sessionStorage.getItem('sf_session') || 'null'); }
  catch { return null; }
}
function saveSession(data) { sessionStorage.setItem('sf_session', JSON.stringify(data)); }
function clearSession() { sessionStorage.removeItem('sf_session'); }

export default function App() {
  const [session, setSession] = useState(getSession);
  const [rules, setRules] = useState([]);
  const [loading, setLoading] = useState(false);
  const [deploying, setDeploying] = useState(false);
  const [pendingChanges, setPendingChanges] = useState({});
  const [toast, setToast] = useState(null);
  const [rulesLoaded, setRulesLoaded] = useState(false);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    if (code && !session) {
      window.history.replaceState({}, '', '/');
      (async () => {
        setLoading(true);
        try {
          const data = await API.exchangeCode(code);
          if (data.access_token) {
            const sess = { accessToken: data.access_token, instanceUrl: data.instance_url };
            saveSession(sess);
            setSession(sess);
            showToast('Connected to Salesforce!');
          } else {
            showToast('Login failed: ' + (data.error_description || 'Unknown error'), 'error');
          }
        } catch { showToast('Login failed. Check server logs.', 'error'); }
        finally { setLoading(false); }
      })();
    }
  }, []);

  const handleLogin = async () => {
    setLoading(true);
    try {
      const { authUrl } = await API.getSalesforceAuthUrl();
      window.location.href = authUrl;
    } catch {
      showToast('Could not reach backend. Is server running on port 5000?', 'error');
      setLoading(false);
    }
  };

  const handleLogout = () => {
    clearSession(); setSession(null); setRules([]);
    setPendingChanges({}); setRulesLoaded(false);
    showToast('Logged out.');
  };

  const fetchRules = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    try {
      const data = await API.getValidationRules(session.accessToken, session.instanceUrl);
      if (data.records) {
        setRules(data.records); setPendingChanges({});
        setRulesLoaded(true);
        showToast(`Loaded ${data.records.length} validation rules.`);
      } else {
        showToast('Failed to fetch rules: ' + JSON.stringify(data.error), 'error');
      }
    } catch { showToast('Error fetching rules.', 'error'); }
    finally { setLoading(false); }
  }, [session]);

  const toggleRuleLocal = (id, currentActive) => {
    setRules(prev => prev.map(r => r.Id === id ? { ...r, Active: !currentActive } : r));
    setPendingChanges(prev => ({ ...prev, [id]: !currentActive }));
  };

  const setAllLocal = (active) => {
    setRules(prev => prev.map(r => ({ ...r, Active: active })));
    const changes = {};
    rules.forEach(r => { changes[r.Id] = active; });
    setPendingChanges(changes);
  };

  const deployChanges = async () => {
    if (Object.keys(pendingChanges).length === 0) { showToast('No pending changes.', 'info'); return; }
    setDeploying(true);
    let ok = 0, fail = 0;
    for (const [id, active] of Object.entries(pendingChanges)) {
      try { await API.toggleRule(id, active, session.accessToken, session.instanceUrl); ok++; }
      catch { fail++; }
    }
    setDeploying(false); setPendingChanges({});
    fail === 0 ? showToast(`Deployed ${ok} change(s) to Salesforce!`) : showToast(`${ok} success, ${fail} failed.`, 'error');
  };

  const pendingCount = Object.keys(pendingChanges).length;
  const activeCount = rules.filter(r => r.Active).length;

  return (
    <div className="app">
      {toast && <div className={`toast toast--${toast.type}`}>{toast.message}</div>}
      <header className="header">
        <div className="header__brand">
          <div className="header__logo">⚡</div>
          <div>
            <h1 className="header__title">ValidationRule Manager</h1>
            <p className="header__sub">Salesforce Account Object · Tooling API</p>
          </div>
        </div>
        {session && <button className="btn btn--ghost" onClick={handleLogout}>Disconnect</button>}
      </header>
      <main className="main">
        {!session ? (
          <div className="hero">
            <div className="hero__icon">☁️</div>
            <h2 className="hero__title">Connect to Salesforce</h2>
            <p className="hero__desc">Authenticate with your Salesforce org to manage Account validation rules using the Tooling API.</p>
            <button className="btn btn--primary btn--lg" onClick={handleLogin} disabled={loading}>
              {loading ? <><span className="spinner" /> Connecting…</> : '🔗 Login with Salesforce'}
            </button>
            <div className="hero__steps">
              <div className="step"><span>1</span> OAuth 2.0 Authorization</div>
              <div className="step"><span>2</span> Fetch Validation Rules</div>
              <div className="step"><span>3</span> Toggle & Deploy</div>
            </div>
          </div>
        ) : (
          <>
            <div className="connected-bar">
              <span className="status-dot" /> Connected to Salesforce
              <span className="instance-url">{session.instanceUrl}</span>
            </div>
            <div className="toolbar">
              <button className="btn btn--primary" onClick={fetchRules} disabled={loading}>
                {loading ? <><span className="spinner" /> Loading…</> : '⬇️ Get Validation Rules'}
              </button>
              {rulesLoaded && <>
                <button className="btn btn--success" onClick={() => setAllLocal(true)}>✅ Enable All</button>
                <button className="btn btn--danger" onClick={() => setAllLocal(false)}>⛔ Disable All</button>
                <button className={`btn btn--deploy ${pendingCount > 0 ? 'btn--deploy--active' : ''}`} onClick={deployChanges} disabled={deploying || pendingCount === 0}>
                  {deploying ? <><span className="spinner" /> Deploying…</> : `🚀 Deploy to Salesforce${pendingCount > 0 ? ` (${pendingCount})` : ''}`}
                </button>
              </>}
            </div>
            {rulesLoaded && (
              <div className="stats">
                <div className="stat"><span className="stat__num">{rules.length}</span><span className="stat__label">Total</span></div>
                <div className="stat stat--green"><span className="stat__num">{activeCount}</span><span className="stat__label">Active</span></div>
                <div className="stat stat--red"><span className="stat__num">{rules.length - activeCount}</span><span className="stat__label">Inactive</span></div>
                <div className="stat stat--yellow"><span className="stat__num">{pendingCount}</span><span className="stat__label">Pending</span></div>
              </div>
            )}
            {rulesLoaded && rules.length === 0 && <div className="empty">No validation rules found.</div>}
            <div className="rules">
              {rules.map(rule => {
                const isPending = pendingChanges.hasOwnProperty(rule.Id);
                return (
                  <div key={rule.Id} className={`rule-card ${rule.Active ? 'rule-card--active' : 'rule-card--inactive'} ${isPending ? 'rule-card--pending' : ''}`}>
                    <div className="rule-card__header">
                      <div>
                        <h3 className="rule-card__name">{rule.ValidationName}</h3>
                        <p className="rule-card__id">ID: {rule.Id}</p>
                      </div>
                      <div className="rule-card__controls">
                        {isPending && <span className="badge badge--pending">Pending</span>}
                        <span className={`badge ${rule.Active ? 'badge--active' : 'badge--inactive'}`}>{rule.Active ? 'Active' : 'Inactive'}</span>
                        <button className={`toggle ${rule.Active ? 'toggle--on' : 'toggle--off'}`} onClick={() => toggleRuleLocal(rule.Id, rule.Active)}>
                          <span className="toggle__knob" />
                        </button>
                      </div>
                    </div>
                    {rule.Description && <p className="rule-card__desc">{rule.Description}</p>}
                    {rule.ErrorMessage && <div className="rule-card__error">⚠️ Error: {rule.ErrorMessage}</div>}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
