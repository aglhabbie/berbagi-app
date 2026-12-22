"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Check, ChevronLeft, Globe, ImagePlus, LoaderCircle, MessageCircle, Search, Send, UserPlus, Users, X } from "lucide-react";
import type { Session } from "@supabase/supabase-js";
import { apiRequest } from "@/lib/api";
import type { ChatMessage, Connection, EventArchive, Pin, RelationshipType, SharedItem, UserProfile, Writing } from "@/lib/types";

type FriendsPageProps = {
  session: Session;
  pins: Pin[];
  writings: Writing[];
  archives: EventArchive[];
  onOpenProfile: (userId: string) => void;
  onOpenItem: (type: SharedItem["type"], id: string) => void;
};

const relationshipTypes: RelationshipType[] = ["Teman", "Sahabat", "Pasangan"];

export default function FriendsPage({ session, pins, writings, archives, onOpenProfile, onOpenItem }: FriendsPageProps) {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [incoming, setIncoming] = useState<Connection[]>([]);
  const [outgoing, setOutgoing] = useState<Connection[]>([]);
  const [search, setSearch] = useState("");
  const [searchResults, setSearchResults] = useState<UserProfile[]>([]);
  const [relationshipType, setRelationshipType] = useState<RelationshipType>("Teman");
  const [selectedId, setSelectedId] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messageText, setMessageText] = useState("");
  const [shareValue, setShareValue] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [actionId, setActionId] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  const refreshConnections = useCallback(async () => {
    const result = await apiRequest<{ connections: Connection[]; incoming: Connection[]; outgoing: Connection[] }>("/api/relationships", session);
    setConnections(result.connections);
    setIncoming(result.incoming);
    setOutgoing(result.outgoing);
    setErrorMessage("");
  }, [session]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    refreshConnections()
      .catch((error: unknown) => { if (active) setErrorMessage(error instanceof Error ? error.message : "Daftar teman belum dapat dimuat."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refreshConnections]);

  useEffect(() => {
    const query = search.trim();
    if (query.length < 2) {
      setSearchResults([]);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      apiRequest<{ users: UserProfile[] }>(`/api/users?q=${encodeURIComponent(query)}`, session)
        .then(({ users }) => { if (active) setSearchResults(users); })
        .catch((error: unknown) => { if (active) setErrorMessage(error instanceof Error ? error.message : "Pencarian pengguna gagal."); });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [search, session]);

  useEffect(() => {
    if (!selectedId) {
      setMessages([]);
      return;
    }
    let active = true;
    const loadMessages = async () => {
      try {
        const result = await apiRequest<{ messages: ChatMessage[] }>(`/api/relationships/${selectedId}/messages`, session);
        if (active) setMessages(result.messages);
      } catch (error) {
        if (active) setErrorMessage(error instanceof Error ? error.message : "Pesan belum dapat dimuat.");
      }
    };
    void loadMessages();
    const timer = window.setInterval(() => { void loadMessages(); }, 6000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [selectedId, session]);

  const shareOptions = useMemo(() => [
    ...pins.map((item) => ({ key: `pin:${item.id}`, type: "pin" as const, id: item.id, title: item.title })),
    ...writings.map((item) => ({ key: `writing:${item.id}`, type: "writing" as const, id: item.id, title: item.title })),
    ...archives.map((item) => ({ key: `archive:${item.id}`, type: "archive" as const, id: item.id, title: item.title })),
  ], [pins, writings, archives]);

  const selectedConnection = connections.find((connection) => connection.id === selectedId);

  const sendRequest = async (target: UserProfile) => {
    setActionId(target.userId);
    setErrorMessage("");
    try {
      await apiRequest("/api/relationships", session, {
        method: "POST",
        body: JSON.stringify({ targetUserId: target.userId, type: relationshipType }),
      });
      setSearch("");
      setSearchResults([]);
      await refreshConnections();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Permintaan pertemanan gagal dikirim.");
    } finally {
      setActionId("");
    }
  };

  const respondRequest = async (relationship: Connection, status: "accepted" | "declined") => {
    setActionId(relationship.id);
    setErrorMessage("");
    try {
      await apiRequest(`/api/relationships/${relationship.id}`, session, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await refreshConnections();
      if (status === "accepted") setSelectedId(relationship.id);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Permintaan gagal diperbarui.");
    } finally {
      setActionId("");
    }
  };

  const removeConnection = async (connection: Connection) => {
    if (!window.confirm(`Hapus hubungan dengan ${connection.user.displayName}?`)) return;
    setActionId(connection.id);
    try {
      await apiRequest<void>(`/api/relationships/${connection.id}`, session, { method: "DELETE" });
      if (selectedId === connection.id) setSelectedId("");
      await refreshConnections();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Hubungan gagal dihapus.");
    } finally {
      setActionId("");
    }
  };

  const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedId || (!messageText.trim() && !shareValue) || sending) return;
    const selectedShare = shareOptions.find((option) => option.key === shareValue);
    setSending(true);
    setErrorMessage("");
    try {
      const result = await apiRequest<{ message: ChatMessage }>(`/api/relationships/${selectedId}/messages`, session, {
        method: "POST",
        body: JSON.stringify({
          content: messageText.trim(),
          sharedItem: selectedShare ? { type: selectedShare.type, id: selectedShare.id } : undefined,
        }),
      });
      setMessages((current) => [...current, result.message]);
      setMessageText("");
      setShareValue("");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Pesan gagal dikirim.");
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="friends-page">
      <header className="section-heading friends-heading">
        <div><h2>Teman &amp; pesan</h2><p>Bangun hubungan dan berbagi momen bersama.</p></div>
      </header>
      {errorMessage && <div className="page-error" role="alert">{errorMessage}</div>}

      <div className={`friends-layout ${selectedConnection ? "conversation-open" : ""}`}>
        <aside className="friends-panel">
          <div className="friends-search">
            <label className="field-label" htmlFor="friend-search">Cari orang</label>
            <div className="friends-search-input"><Search size={16} /><input id="friend-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Ketik username..." autoComplete="off" /></div>
            <label className="field-label" htmlFor="relationship-type">Jenis hubungan</label>
            <select id="relationship-type" className="title-input" value={relationshipType} onChange={(event) => setRelationshipType(event.target.value as RelationshipType)}>
              {relationshipTypes.map((type) => <option key={type} value={type}>{type}</option>)}
            </select>
            {search.trim().length >= 2 && <div className="friend-search-results">
              {searchResults.map((person) => (
                <article className="friend-result" key={person.userId}>
                  <button className="friend-user-link" onClick={() => onOpenProfile(person.userId)}>
                    <span className="avatar">{person.avatarUrl ? <img src={person.avatarUrl} alt="" /> : person.displayName.slice(0, 1).toUpperCase()}</span>
                    <span><strong>{person.displayName}</strong><small>@{person.username}</small></span>
                  </button>
                  <button className="friend-add-button" aria-label={`Kirim permintaan ke ${person.displayName}`} onClick={() => void sendRequest(person)} disabled={actionId === person.userId}>
                    {actionId === person.userId ? <LoaderCircle className="spin" size={15} /> : <UserPlus size={15} />}
                  </button>
                </article>
              ))}
              {!searchResults.length && <p className="friends-hint">Tidak ada pengguna yang cocok.</p>}
            </div>}
          </div>

          {incoming.length > 0 && <div className="friend-list-section">
            <h3>Permintaan masuk <span>{incoming.length}</span></h3>
            {incoming.map((relationship) => (
              <article className="friend-request" key={relationship.id}>
                <button className="friend-user-link" onClick={() => onOpenProfile(relationship.user.userId)}>
                  <span className="avatar">{relationship.user.avatarUrl ? <img src={relationship.user.avatarUrl} alt="" /> : relationship.user.displayName.slice(0, 1).toUpperCase()}</span>
                  <span><strong>{relationship.user.displayName}</strong><small>{relationship.type} · @{relationship.user.username}</small></span>
                </button>
                <div className="friend-request-actions">
                  <button aria-label="Terima permintaan" onClick={() => void respondRequest(relationship, "accepted")} disabled={actionId === relationship.id}><Check size={15} /></button>
                  <button aria-label="Tolak permintaan" onClick={() => void respondRequest(relationship, "declined")} disabled={actionId === relationship.id}><X size={15} /></button>
                </div>
              </article>
            ))}
          </div>}

          {outgoing.length > 0 && <div className="friend-list-section">
            <h3>Menunggu persetujuan</h3>
            {outgoing.map((relationship) => <div className="friend-pending" key={relationship.id}><span>{relationship.user.displayName}</span><small>{relationship.type}</small></div>)}
          </div>}

          <div className="friend-list-section connections-section">
            <h3>Hubungan kamu <span>{connections.length}</span></h3>
            {loading ? <p className="friends-hint"><LoaderCircle className="spin" size={14} /> Memuat...</p> : connections.map((connection) => (
              <article className={`friend-contact ${selectedId === connection.id ? "selected" : ""}`} key={connection.id}>
                <button className="friend-user-link" onClick={() => setSelectedId(connection.id)}>
                  <span className="avatar">{connection.user.avatarUrl ? <img src={connection.user.avatarUrl} alt="" /> : connection.user.displayName.slice(0, 1).toUpperCase()}</span>
                  <span><strong>{connection.user.displayName}</strong><small>{connection.type} · @{connection.user.username}</small></span>
                </button>
                <button className="friend-profile-button" aria-label={`Lihat profil ${connection.user.displayName}`} onClick={() => onOpenProfile(connection.user.userId)}><ArrowUpRight size={15} /></button>
              </article>
            ))}
            {!loading && connections.length === 0 && <p className="friends-hint"><Users size={15} />Belum ada teman. Cari username untuk memulai.</p>}
          </div>
        </aside>

        <section className="chat-panel">
          {selectedConnection ? <>
            <header className="chat-header">
              <button type="button" className="chat-back-button" aria-label="Kembali ke daftar teman" onClick={() => setSelectedId("")}><ChevronLeft size={20} /></button>
              <button className="friend-user-link" onClick={() => onOpenProfile(selectedConnection.user.userId)}>
                <span className="avatar">{selectedConnection.user.avatarUrl ? <img src={selectedConnection.user.avatarUrl} alt="" /> : selectedConnection.user.displayName.slice(0, 1).toUpperCase()}</span>
                <span><strong>{selectedConnection.user.displayName}</strong><small>{selectedConnection.type} · @{selectedConnection.user.username}</small></span>
              </button>
              <button className="chat-remove-button" onClick={() => void removeConnection(selectedConnection)} disabled={actionId === selectedConnection.id}>Hapus hubungan</button>
            </header>
            <div className="chat-messages" aria-live="polite">
              {messages.map((message) => (
                <article className={`chat-message ${message.senderId === session.user.id ? "mine" : ""}`} key={message.id}>
                  {message.content && <p>{message.content}</p>}
                  {message.sharedItem && <button className="shared-item-card" onClick={() => onOpenItem(message.sharedItem!.type, message.sharedItem!.id)}>
                    {message.sharedItem.isWebPreview
                      ? <Globe size={22} />
                      : message.sharedItem.previewUrl && (message.sharedItem.isVideo
                        ? <video src={message.sharedItem.previewUrl} preload="metadata" />
                        : <img src={message.sharedItem.previewUrl} alt="" />)}
                    <span><small>{message.sharedItem.type === "pin" ? "MEDIA" : message.sharedItem.type === "writing" ? "TULISAN" : "BERKAS"}</small><strong>{message.sharedItem.title}</strong></span>
                  </button>}
                  <time>{new Date(message.createdAt).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" })}</time>
                </article>
              ))}
              {!messages.length && <div className="chat-empty"><MessageCircle size={25} /><strong>Mulai percakapan</strong><span>Bagikan cerita atau konten yang berarti.</span></div>}
            </div>
            <form className="chat-compose" onSubmit={sendMessage}>
              <textarea value={messageText} maxLength={2000} onChange={(event) => setMessageText(event.target.value)} placeholder="Tulis pesan..." aria-label="Tulis pesan" />
              <div className="chat-compose-actions">
                <label className="share-picker"><ImagePlus size={15} /><select aria-label="Bagikan konten" value={shareValue} onChange={(event) => setShareValue(event.target.value)}>
                  <option value="">Bagikan konten</option>
                  {shareOptions.map((option) => <option key={option.key} value={option.key}>{option.type === "pin" ? "Media" : option.type === "writing" ? "Tulisan" : "Berkas"} · {option.title}</option>)}
                </select></label>
                <button className="chat-send" type="submit" disabled={sending || (!messageText.trim() && !shareValue)}>{sending ? <LoaderCircle className="spin" size={16} /> : <><Send size={15} />Kirim</>}</button>
              </div>
            </form>
          </> : <div className="chat-empty chat-prompt"><MessageCircle size={30} /><strong>Pilih teman untuk mengobrol</strong><span>Pesan dan berbagi konten tersedia setelah permintaan diterima.</span></div>}
        </section>
      </div>
    </section>
  );
}
