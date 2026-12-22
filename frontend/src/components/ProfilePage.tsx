"use client";

import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import { ArrowLeft, Check, LoaderCircle, LockKeyhole, Save, UserRound } from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import { apiRequest } from "@/lib/api";
import type { UserProfile } from "@/lib/types";
import { getSupabaseClient } from "@/lib/supabase";

type ProfilePageProps = {
  session: Session;
  targetUserId: string | null;
  onBack: () => void;
  onProfileUpdated: (profile: UserProfile) => void;
  onToast: (message: string) => void;
};

export default function ProfilePage({ session, targetUserId, onBack, onProfileUpdated, onToast }: ProfilePageProps) {
  const isOwnProfile = !targetUserId || targetUserId === session.user.id;
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [avatar, setAvatar] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [passwordError, setPasswordError] = useState("");

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMessage("");
    const path = isOwnProfile ? "/api/profile" : `/api/users/${targetUserId}`;
    apiRequest<{ profile: UserProfile }>(path, session)
      .then(({ profile: nextProfile }) => {
        if (!active) return;
        setProfile(nextProfile);
        setDisplayName(nextProfile.displayName);
        if (isOwnProfile) onProfileUpdated(nextProfile);
      })
      .catch((error: unknown) => {
        if (active) setErrorMessage(error instanceof Error ? error.message : "Profil belum dapat dimuat.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [session, targetUserId, isOwnProfile, onProfileUpdated]);

  useEffect(() => {
    if (!avatar) {
      setAvatarPreview("");
      return;
    }
    const url = URL.createObjectURL(avatar);
    setAvatarPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [avatar]);

  const chooseAvatar = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] || null;
    if (file && !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type)) {
      setErrorMessage("Pilih foto berformat JPG, PNG, WEBP, atau GIF.");
      event.target.value = "";
      return;
    }
    if (file && file.size > 5 * 1024 * 1024) {
      setErrorMessage("Ukuran foto profil maksimal 5 MB.");
      event.target.value = "";
      return;
    }
    setErrorMessage("");
    setAvatar(file);
  };

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!profile || (!displayName.trim() && !avatar)) return;
    setSavingProfile(true);
    setErrorMessage("");
    const body = new FormData();
    body.append("displayName", displayName.trim());
    if (avatar) body.append("avatar", avatar);
    try {
      const result = await apiRequest<{ profile: UserProfile; warning?: string }>("/api/profile", session, { method: "PATCH", body });
      setProfile(result.profile);
      setDisplayName(result.profile.displayName);
      setAvatar(null);
      onProfileUpdated(result.profile);
      onToast(result.warning || "Profil berhasil diperbarui.");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Profil gagal diperbarui.");
    } finally {
      setSavingProfile(false);
    }
  };

  const changePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPasswordError("");
    if (newPassword.length < 8) {
      setPasswordError("Password baru harus memiliki minimal 8 karakter.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Konfirmasi password belum sama.");
      return;
    }
    setSavingPassword(true);
    try {
      const { error } = await getSupabaseClient().auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword("");
      setConfirmPassword("");
      onToast("Password berhasil diperbarui.");
    } catch (error) {
      setPasswordError(error instanceof Error ? error.message : "Password gagal diperbarui.");
    } finally {
      setSavingPassword(false);
    }
  };

  if (loading) return <div className="loading-state"><LoaderCircle className="spin" size={23} />Memuat profil...</div>;
  if (errorMessage && !profile) return <div className="page-error" role="alert">{errorMessage}</div>;
  if (!profile) return null;

  return (
    <section className="profile-page">
      {!isOwnProfile && <button className="profile-back" onClick={onBack}><ArrowLeft size={16} />Kembali</button>}
      <header className="profile-page-heading">
        <div>
          <span className="eyebrow profile-eyebrow">RUANG PRIBADI</span>
          <h2>{isOwnProfile ? "Profil saya" : profile.displayName}</h2>
          <p>{isOwnProfile ? "Kelola nama, foto profil, dan keamanan akunmu." : `@${profile.username}`}</p>
        </div>
      </header>

      <div className="profile-card">
        <div className="profile-avatar-large">
          {(avatarPreview || profile.avatarUrl)
            ? <img src={avatarPreview || profile.avatarUrl || ""} alt={`Foto profil ${profile.displayName}`} />
            : <UserRound size={36} />}
        </div>
        <div className="profile-summary">
          <h3>{profile.displayName}</h3>
          <p>@{profile.username}</p>
        </div>
      </div>

      {isOwnProfile && (
        <>
          <form className="profile-form" onSubmit={saveProfile}>
            <h3>Informasi profil</h3>
            <label className="field-label" htmlFor="profile-display-name">Nama tampilan</label>
            <input id="profile-display-name" className="title-input" maxLength={60} value={displayName} onChange={(event) => setDisplayName(event.target.value)} required />
            <label className="field-label" htmlFor="profile-avatar">Foto profil</label>
            <input id="profile-avatar" className="profile-file-input" type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={chooseAvatar} />
            <p className="auth-hint">JPG, PNG, WEBP, atau GIF · Maksimal 5 MB.</p>
            {errorMessage && <p className="upload-error" role="alert">{errorMessage}</p>}
            <button className="upload-submit profile-submit" type="submit" disabled={savingProfile || (!displayName.trim() && !avatar)}>
              {savingProfile ? <><LoaderCircle size={16} className="spin" />Menyimpan...</> : <><Save size={16} />Simpan profil</>}
            </button>
          </form>

          <form className="profile-form" onSubmit={changePassword}>
            <h3><LockKeyhole size={17} />Keamanan akun</h3>
            <label className="field-label" htmlFor="new-password">Password baru</label>
            <input id="new-password" className="title-input" type="password" autoComplete="new-password" minLength={8} value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="Minimal 8 karakter" required />
            <label className="field-label" htmlFor="confirm-password">Ulangi password baru</label>
            <input id="confirm-password" className="title-input" type="password" autoComplete="new-password" minLength={8} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Ketik ulang password baru" required />
            {passwordError && <p className="upload-error" role="alert">{passwordError}</p>}
            <button className="upload-submit profile-submit" type="submit" disabled={savingPassword}>
              {savingPassword ? <><LoaderCircle size={16} className="spin" />Memperbarui...</> : <><Check size={16} />Perbarui password</>}
            </button>
          </form>
        </>
      )}
    </section>
  );
}
