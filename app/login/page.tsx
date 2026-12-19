"use client";

import { useState } from "react";

export default function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(data.error || "Login failed");
    window.location.href = data.home || "/";
  }

  return (
    <form onSubmit={submit} className="panel" style={{ maxWidth: 380, margin: "60px auto" }}>
      <h1>Log in</h1>
      <p className="muted small">Agents: your username and password. Admin: leave the username empty and use the admin password.</p>
      <div className="field">
        <input type="text" autoFocus autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Username (empty for admin)" />
      </div>
      <div className="field">
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" />
      </div>
      {error && <div className="alert bad">{error}</div>}
      <button className="primary" disabled={busy || !password}>{busy ? "Checking…" : "Log in"}</button>
    </form>
  );
}
