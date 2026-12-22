"use client";

import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import { ArrowRight, HeartHandshake, LoaderCircle, LockKeyhole, Sparkles, UserRound } from "lucide-react";
import { getApiUrl, getSupabaseClient } from "@/lib/supabase";

type AuthScreenProps = {
  configurationError: string;
};

export default function AuthScreen({ configurationError }: AuthScreenProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<"user" | "admin">("user");
  const [avatar, setAvatar] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!avatar) {
      setAvatarPreview("");
      return;
    }
    const url = URL.createObjectURL(avatar);
    setAvatarPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [avatar]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage("");
    setLoading(true);
    try {
      if (mode === "register") {
        const body = new FormData();
        body.append("displayName", name);
        body.append("username", username);
        body.append("password", password);
        body.append("role", role);
        if (avatar) body.append("avatar", avatar);
        const registerResponse = await fetch(`${getApiUrl()}/api/auth/register`, {
          method: "POST",
          body,
        });
        const registerResult = await registerResponse.json() as { error?: string };
        if (!registerResponse.ok) throw new Error(registerResult.error || "Akun tidak dapat dibuat.");
      }

      const loginResponse = await fetch(`${getApiUrl()}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const loginResult = await loginResponse.json() as {
        error?: string;
        session?: { access_token: string; refresh_token: string };
      };
      if (!loginResponse.ok || !loginResult.session) {
        throw new Error(loginResult.error || "Username atau password salah.");
      }
      const { error } = await getSupabaseClient().auth.setSession(loginResult.session);
      if (error) throw error;
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Tidak dapat menghubungi server.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="auth-shell">
      <section className="auth-card">
        <div className="auth-brand"><span className="brand-mark"><HeartHandshake size={22} /></span><span className="brand-name">berbagi</span></div>
        <div className="auth-eyebrow"><Sparkles size={14} />RUANG CERITA KITA</div>
        <h1>{mode === "login" ? "Senang melihatmu kembali." : "Mulai berbagi cerita."}</h1>
        <p className="auth-subtitle">
          {mode === "login" ? "Masuk untuk menyimpan momen dan terhubung dengan orang terdekat." : "Buat akun untuk berbagi foto, tulisan, dan kejadian penting."}
        </p>

        <div className="auth-tabs">
          <button type="button" className={mode === "login" ? "selected" : ""} onClick={() => { setMode("login"); setErrorMessage(""); }}>Masuk</button>
          <button type="button" className={mode === "register" ? "selected" : ""} onClick={() => { setMode("register"); setErrorMessage(""); }}>Daftar</button>
        </div>

        {configurationError ? (
          <div className="auth-error" role="alert">{configurationError}</div>
        ) : (
          <form onSubmit={submit}>
            {mode === "register" && (
              <>
                <label className="auth-label" htmlFor="auth-name">Nama profil</label>
                <div className="auth-input-wrap"><UserRound size={17} /><input id="auth-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Nama yang tampil di profil" maxLength={60} required /></div>
                <label className="auth-label" htmlFor="auth-avatar">Foto profil (opsional)</label>
                <div className="avatar-upload-row">
                  {avatarPreview ? <img className="avatar-preview" src={avatarPreview} alt="Pratinjau foto profil" /> : <span className="avatar-preview-placeholder"><UserRound size={20} /></span>}
                  <input id="auth-avatar" type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={(event: ChangeEvent<HTMLInputElement>) => setAvatar(event.target.files?.[0] || null)} />
                </div>
                <p className="auth-hint">JPG, PNG, WEBP, atau GIF · Maksimal 5 MB.</p>
                <label className="auth-label" htmlFor="auth-role">Daftar sebagai</label>
                <select id="auth-role" className="auth-select" value={role} onChange={(event) => setRole(event.target.value as "user" | "admin")}>
                  <option value="user">User</option>
                  <option value="admin">Admin</option>
                </select>
                {role === "admin" && <p className="role-warning">Admin dapat mengelola kategori. Siapa pun bisa memilih role Admin saat mendaftar.</p>}
              </>
            )}
            <label className="auth-label" htmlFor="auth-username">Username</label>
            <div className="auth-input-wrap"><UserRound size={17} /><input id="auth-username" autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} minLength={3} maxLength={24} placeholder="3–24 karakter" required /></div>
            <label className="auth-label" htmlFor="auth-password">Password</label>
            <div className="auth-input-wrap"><LockKeyhole size={17} /><input id="auth-password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Minimal 8 karakter" required /></div>
            {errorMessage && <div className="auth-error" role="alert">{errorMessage}</div>}
            <button className="auth-submit" type="submit" disabled={loading}>
              {loading ? <><LoaderCircle size={17} className="spin" />Memproses...</> : <>{mode === "login" ? "Masuk ke Berbagi" : "Buat akun"}<ArrowRight size={16} /></>}
            </button>
          </form>
        )}
        <p className="auth-footnote">Username langsung aktif setelah didaftarkan.</p>
      </section>
      <aside className="auth-art">
        <div className="auth-orbit orbit-one" /><div className="auth-orbit orbit-two" />
        <span className="auth-art-spark"><Sparkles size={24} /></span>
        <div className="auth-art-copy"><span>BERBAGI CERITA, MENJAGA MOMEN</span><h2>Hal bermakna terasa lebih dekat saat dibagi.</h2><p>Simpan temuan kecil, temukan sudut pandang baru, dan ceritakan hal yang kamu cintai.</p></div>
        <div className="auth-art-dots"><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
      </aside>
    </main>
  );
}
