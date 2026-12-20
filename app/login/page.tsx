"use client";

import { useState } from "react";
import { useT } from "../i18n";

export default function LoginPage() {
  const t = useT();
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
    if (!res.ok) return setError(data.error || t("Login failed"));
    window.location.href = data.home || "/";
  }

  return (
    <form onSubmit={submit} className="panel login" style={{ maxWidth: 400, margin: "60px auto" }}>
      <h1>{t("Log in")}</h1>
      <p className="muted small">{t("Agents: your username and password. Admin: leave the username empty and use the admin password.")}</p>
      <div className="field">
        <input type="text" dir="ltr" autoFocus autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} placeholder={t("Username (empty for admin)")} />
      </div>
      <div className="field">
        <input type="password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={t("Password")} />
      </div>
      {error && <div className="alert bad">{error}</div>}
      <button className="primary big" style={{ width: "100%" }} disabled={busy || !password}>{busy ? t("Checking…") : t("Log in")}</button>
    </form>
  );
}
