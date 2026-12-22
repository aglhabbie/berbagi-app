"use client";

import {
  AlignCenter, AlignLeft, AlignRight, ArrowRight, Bold, Bookmark, CalendarDays, Check,
  Download, ExternalLink, FileArchive, FileText, FolderPlus, Globe, HeartHandshake, Heading2, Heading3, Home, ImagePlus,
  Italic, List, ListOrdered, LoaderCircle, LogOut, Maximize2, MessageCircle, Pencil, Plus, Quote, Search,
  Settings2, Sparkles, Trash2, Underline, Upload, UserRound, Users, Video, X,
} from "lucide-react";
import { ChangeEvent, FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import AuthScreen from "@/components/AuthScreen";
import Dashboard from "@/components/Dashboard";
import FriendsPage from "@/components/FriendsPage";
import MentionTextarea from "@/components/MentionTextarea";
import ProfilePage from "@/components/ProfilePage";
import { apiRequest } from "@/lib/api";
import type { Category, DashboardUser, EventArchive, Pin, SharedItem, UserProfile, Writing } from "@/lib/types";
import { getSupabaseClient } from "@/lib/supabase";

type View = "home" | "media" | "writing" | "saved" | "archives" | "friends" | "profile";
type Dialog = "pin-upload" | "pin-edit" | "writing-editor" | "writing-detail" | "archive-upload" | "categories" | "pin-detail" | null;
type SupportedMedia = { file: File | null; error: string };
type LightboxMedia = { url: string; title: string; isVideo: boolean; extension: string };

const allowedTypes = new Set([
  "image/jpeg", "image/png", "image/webp", "image/gif",
  "video/mp4", "video/quicktime", "video/webm",
]);
const maxFileSize = 50 * 1024 * 1024;
const allowedExtensions = "JPG, PNG, WEBP, GIF, MP4, MOV, WEBM";
const pinExtensions: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};
const writingFonts = ["Georgia", "Arial", "Verdana", "Times New Roman"];
const navigation: { id: View; label: string; icon: typeof Home }[] = [
  { id: "home", label: "Beranda", icon: Home },
  { id: "media", label: "Gambar & video", icon: ImagePlus },
  { id: "writing", label: "Tulisan / Surat", icon: FileText },
  { id: "saved", label: "Simpan", icon: Bookmark },
  { id: "archives", label: "Berkas", icon: FileArchive },
  { id: "friends", label: "Teman & pesan", icon: Users },
  { id: "profile", label: "Profil", icon: UserRound },
];
const mobileNavigation = navigation.filter(({ id }) => id !== "friends" && id !== "profile");

function archiveHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Tautan web";
  }
}

function ArchiveWebPreview({ url, title }: { url: string; title: string }) {
  const [embedded, setEmbedded] = useState(false);
  const host = archiveHost(url);
  return embedded ? (
    <div className="archive-web-preview">
      <iframe src={url} title={`Pratinjau ${title}`} loading="lazy" referrerPolicy="no-referrer" sandbox="allow-scripts allow-forms allow-popups" />
      <div className="archive-web-bar">
        <Globe size={13} />
        <span>{host}</span>
        <a href={url} target="_blank" rel="noreferrer">Buka situs <ExternalLink size={12} /></a>
      </div>
    </div>
  ) : (
    <div className="archive-link-preview archive-web-card">
      <Globe size={28} />
      <strong>{host}</strong>
      <span className="archive-web-url">{url}</span>
      <div className="archive-web-actions">
        <button type="button" className="archive-web-button" onClick={() => setEmbedded(true)}>Pratinjau web</button>
        <a className="archive-web-button primary" href={url} target="_blank" rel="noreferrer">Buka tautan <ExternalLink size={12} /></a>
      </div>
    </div>
  );
}

function plainWritingText(content: string): string {
  return content
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

export default function HomePage() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [configurationError, setConfigurationError] = useState("");
  const [view, setView] = useState<View>("home");
  const [profileTargetId, setProfileTargetId] = useState<string | null>(null);
  const [profileReturnView, setProfileReturnView] = useState<View>("friends");
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [unreadMessageCount, setUnreadMessageCount] = useState(0);
  const [pins, setPins] = useState<Pin[]>([]);
  const [savedPins, setSavedPins] = useState<Pin[]>([]);
  const [savedArchives, setSavedArchives] = useState<EventArchive[]>([]);
  const [writings, setWritings] = useState<Writing[]>([]);
  const [savedWritings, setSavedWritings] = useState<Writing[]>([]);
  const [archives, setArchives] = useState<EventArchive[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [dashboardUsers, setDashboardUsers] = useState<DashboardUser[]>([]);
  const [dashboardError, setDashboardError] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState("");
  const [writingError, setWritingError] = useState("");
  const [savedWritingWarning, setSavedWritingWarning] = useState("");
  const [savedArchiveWarning, setSavedArchiveWarning] = useState("");
  const [toast, setToast] = useState("");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [selectedPin, setSelectedPin] = useState<Pin | null>(null);
  const [lightbox, setLightbox] = useState<LightboxMedia | null>(null);
  const [editingPin, setEditingPin] = useState<Pin | null>(null);
  const [selectedWriting, setSelectedWriting] = useState<Writing | null>(null);
  const [editingWriting, setEditingWriting] = useState<Writing | null>(null);
  const [uploading, setUploading] = useState(false);
  const [formError, setFormError] = useState("");
  const [media, setMedia] = useState<SupportedMedia>({ file: null, error: "" });
  const [mediaPreview, setMediaPreview] = useState("");
  const [pinTitle, setPinTitle] = useState("");
  const [pinDescription, setPinDescription] = useState("");
  const [pinCategory, setPinCategory] = useState("");
  const [archiveTitle, setArchiveTitle] = useState("");
  const [archiveDescription, setArchiveDescription] = useState("");
  const [archiveDate, setArchiveDate] = useState(new Date().toISOString().slice(0, 10));
  const [archiveSourceUrl, setArchiveSourceUrl] = useState("");
  const [archiveMode, setArchiveMode] = useState<"upload" | "url">("upload");
  const [categoryName, setCategoryName] = useState("");
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const editFileInput = useRef<HTMLInputElement>(null);
  const writingEditorRef = useRef<HTMLDivElement>(null);
  const [writingTitle, setWritingTitle] = useState("");
  const [writingContent, setWritingContent] = useState("");
  const [writingThemeColor, setWritingThemeColor] = useState("#fffdf8");
  const [writingTextColor, setWritingTextColor] = useState("#332842");
  const [writingFontFamily, setWritingFontFamily] = useState("Georgia");
  const [writingFontSize, setWritingFontSize] = useState(18);
  const isAdmin = session?.user.app_metadata?.role === "admin";
  const canManagePin = (pin: Pin) => isAdmin || pin.creatorId === session?.user.id;
  const canManageWriting = (writing: Writing) => isAdmin || writing.creatorId === session?.user.id;
  const handleProfileUpdated = useCallback((nextProfile: UserProfile) => setProfile(nextProfile), []);

  useEffect(() => {
    let active = true;
    try {
      const supabase = getSupabaseClient();
      const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
        if (active) setSession(nextSession);
      });
      supabase.auth.getSession().then(({ data, error }) => {
        if (!active) return;
        if (error) setConfigurationError(error.message);
        setSession(data.session);
        setAuthReady(true);
      }).catch((error: unknown) => {
        if (!active) return;
        setConfigurationError(error instanceof Error ? error.message : "Konfigurasi aplikasi tidak dapat dibaca.");
        setAuthReady(true);
      });
      return () => {
        active = false;
        listener.subscription.unsubscribe();
      };
    } catch (error) {
      setConfigurationError(error instanceof Error ? error.message : "Konfigurasi aplikasi belum lengkap.");
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    if (!session) {
      setProfile(null);
      setProfileTargetId(null);
      setPins([]);
      setSavedPins([]);
      setSavedArchives([]);
      setWritings([]);
      setSavedWritings([]);
      setWritingError("");
      setSavedWritingWarning("");
      setSavedArchiveWarning("");
      setArchives([]);
      setCategories([]);
      setDashboardUsers([]);
      setDashboardError("");
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setPageError("");
    Promise.allSettled([
      apiRequest<{ pins: Pin[] }>("/api/pins", session),
      apiRequest<{ pins: Pin[]; writings: Writing[]; archives?: EventArchive[]; writingWarning?: string; archiveWarning?: string }>("/api/saved", session),
      apiRequest<{ writings: Writing[] }>("/api/writings", session),
      apiRequest<{ categories: Category[] }>("/api/categories", session),
      apiRequest<{ archives: EventArchive[] }>("/api/event-archives", session),
      apiRequest<{ users: DashboardUser[] }>("/api/dashboard", session),
      apiRequest<{ profile: UserProfile }>("/api/profile", session),
    ]).then(([pinResult, savedResult, writingResult, categoryResult, archiveResult, dashboardResult, profileResult]) => {
      if (!active) return;
      const coreFailure = [pinResult, savedResult, categoryResult, archiveResult].find((result) => result.status === "rejected");
      setPageError(coreFailure?.status === "rejected"
        ? coreFailure.reason instanceof Error ? coreFailure.reason.message : "Data belum dapat dimuat."
        : "");
      if (pinResult.status === "fulfilled") setPins(pinResult.value.pins);
      if (savedResult.status === "fulfilled") {
        setSavedPins(savedResult.value.pins);
        setSavedWritings(savedResult.value.writings);
        setSavedWritingWarning(savedResult.value.writingWarning || "");
        setSavedArchives(savedResult.value.archives || []);
        setSavedArchiveWarning(savedResult.value.archiveWarning || "");
      } else {
        setSavedWritingWarning("Koleksi Simpan belum dapat dimuat.");
        setSavedArchiveWarning("Koleksi berkas belum dapat dimuat.");
      }
      if (writingResult.status === "fulfilled") {
        setWritings(writingResult.value.writings);
        setWritingError("");
      } else {
        const message = writingResult.reason instanceof Error ? writingResult.reason.message : "Tulisan belum dapat dimuat.";
        setWritingError(message.includes("public.writings")
          ? "Fitur Tulisan / Surat belum aktif. Terapkan skema database terbaru sesuai panduan setup."
          : message);
      }
      if (categoryResult.status === "fulfilled") setCategories(categoryResult.value.categories);
      if (archiveResult.status === "fulfilled") setArchives(archiveResult.value.archives);
      if (dashboardResult.status === "fulfilled") {
        setDashboardUsers(dashboardResult.value.users);
        setDashboardError("");
      } else {
        setDashboardError(dashboardResult.reason instanceof Error ? dashboardResult.reason.message : "Ringkasan belum dapat dimuat.");
      }
      if (profileResult.status === "fulfilled") setProfile(profileResult.value.profile);
      setLoading(false);
    });
    return () => { active = false; };
  }, [session]);

  useEffect(() => {
    if (!session) {
      setUnreadMessageCount(0);
      return;
    }
    let active = true;
    let errorReported = false;
    const loadUnreadCount = async () => {
      try {
        const result = await apiRequest<{ count: number }>("/api/relationships/unread-count", session);
        if (active) {
          setUnreadMessageCount(result.count);
          errorReported = false;
        }
      } catch (error) {
        if (active && !errorReported) {
          console.error("Could not load unread message count:", error);
          setToast("Status pesan belum dapat diperiksa. Coba muat ulang nanti.");
          errorReported = true;
        }
      }
    };
    void loadUnreadCount();
    const timer = window.setInterval(() => { void loadUnreadCount(); }, 8000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [session]);

  useEffect(() => {
    if (!media.file) {
      setMediaPreview("");
      return;
    }
    const url = URL.createObjectURL(media.file);
    setMediaPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [media.file]);

  useEffect(() => {
    if (dialog === "writing-editor" && writingEditorRef.current) {
      writingEditorRef.current.innerHTML = writingContent;
    }
  }, [dialog, editingWriting?.id]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!lightbox) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLightbox(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightbox]);

  const savedIds = useMemo(() => new Set(savedPins.map((pin) => pin.id)), [savedPins]);
  const savedWritingIds = useMemo(() => new Set(savedWritings.map((writing) => writing.id)), [savedWritings]);
  const savedArchiveIds = useMemo(() => new Set(savedArchives.map((archive) => archive.id)), [savedArchives]);
  const displayedPins = useMemo(() => {
    const source = view === "saved" ? savedPins : pins;
    return source.filter((pin) =>
      (categoryFilter === "all" || pin.categoryId === categoryFilter) &&
      (search.trim() === "" || `${pin.title} ${pin.description} ${pin.category} ${pin.creator}`.toLowerCase().includes(search.toLowerCase())),
    );
  }, [view, savedPins, pins, categoryFilter, search]);
  const displayedWritings = useMemo(() => {
    const source = view === "saved" ? savedWritings : writings;
    return source.filter((writing) =>
      search.trim() === "" || `${writing.title} ${plainWritingText(writing.content)} ${writing.creator}`.toLowerCase().includes(search.toLowerCase()),
    );
  }, [view, savedWritings, writings, search]);

  const closeDialog = () => {
    setDialog(null);
    setSelectedPin(null);
    setEditingPin(null);
    setSelectedWriting(null);
    setEditingWriting(null);
    setFormError("");
    setMedia({ file: null, error: "" });
    setPinTitle("");
    setPinDescription("");
    setPinCategory("");
    setArchiveTitle("");
    setArchiveDescription("");
    setArchiveDate(new Date().toISOString().slice(0, 10));
    setArchiveSourceUrl("");
    setArchiveMode("upload");
    setCategoryName("");
    setEditingCategory(null);
    setWritingTitle("");
    setWritingContent("");
    setWritingThemeColor("#fffdf8");
    setWritingTextColor("#332842");
    setWritingFontFamily("Georgia");
    setWritingFontSize(18);
  };

  const chooseFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!allowedTypes.has(file.type)) {
      setMedia({ file: null, error: `Format tidak didukung. Pilih ${allowedExtensions}.` });
      event.target.value = "";
      return;
    }
    if (file.size > maxFileSize) {
      setMedia({ file: null, error: "Ukuran file maksimal 50 MB." });
      event.target.value = "";
      return;
    }
    setFormError("");
    setMedia({ file, error: "" });
  };

  const openPinUpload = () => {
    setFormError("");
    setPinCategory(categories[0]?.id || "");
    setDialog("pin-upload");
  };

  const openPinEdit = (pin: Pin) => {
    setEditingPin(pin);
    setPinTitle(pin.title);
    setPinDescription(pin.description);
    setPinCategory(pin.categoryId || categories[0]?.id || "");
    setMedia({ file: null, error: "" });
    setFormError("");
    setDialog("pin-edit");
  };

  const submitPin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!session || !media.file || !pinCategory) return;
    setUploading(true);
    setFormError("");
    const body = new FormData();
    body.append("media", media.file);
    body.append("title", pinTitle.trim());
    body.append("description", pinDescription.trim());
    body.append("categoryId", pinCategory);
    try {
      const result = await apiRequest<{ pin: Pin }>("/api/pins", session, { method: "POST", body });
      setPins((current) => [result.pin, ...current]);
      closeDialog();
      setToast("Gambar berhasil dibagikan.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Media gagal diunggah.");
    } finally {
      setUploading(false);
    }
  };

  const openWritingEditor = (writing?: Writing) => {
    setEditingWriting(writing || null);
    setWritingTitle(writing?.title || "");
    setWritingContent(writing?.content || "");
    setWritingThemeColor(writing?.themeColor || "#fffdf8");
    setWritingTextColor(writing?.textColor || "#332842");
    setWritingFontFamily(writing?.fontFamily || "Georgia");
    setWritingFontSize(writing?.fontSize || 18);
    setFormError("");
    setDialog("writing-editor");
  };

  const applyEditorCommand = (command: string, value?: string) => {
    writingEditorRef.current?.focus();
    document.execCommand(command, false, value);
    setWritingContent(writingEditorRef.current?.innerHTML || "");
  };

  const submitWriting = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!session) return;
    setUploading(true);
    setFormError("");
    const body = {
      title: writingTitle.trim(),
      content: writingEditorRef.current?.innerHTML || writingContent,
      themeColor: writingThemeColor,
      textColor: writingTextColor,
      fontFamily: writingFontFamily,
      fontSize: writingFontSize,
    };
    try {
      const path = editingWriting ? `/api/writings/${editingWriting.id}` : "/api/writings";
      const result = await apiRequest<{ writing: Writing }>(path, session, {
        method: editingWriting ? "PATCH" : "POST",
        body: JSON.stringify(body),
      });
      setWritings((current) => editingWriting
        ? current.map((item) => item.id === result.writing.id ? result.writing : item)
        : [result.writing, ...current]);
      setSavedWritings((current) => current.map((item) => item.id === result.writing.id ? result.writing : item));
      closeDialog();
      setToast(editingWriting ? "Tulisan berhasil diperbarui." : "Tulisan berhasil diterbitkan.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Tulisan gagal disimpan.");
    } finally {
      setUploading(false);
    }
  };

  const toggleSavedWriting = async (writing: Writing) => {
    if (!session) return;
    const wasSaved = savedWritingIds.has(writing.id);
    try {
      await apiRequest<void>(`/api/writings/${writing.id}/save`, session, { method: wasSaved ? "DELETE" : "POST" });
      setSavedWritings((current) => wasSaved
        ? current.filter((item) => item.id !== writing.id)
        : [writing, ...current]);
      setToast(wasSaved ? "Tulisan dihapus dari Simpan." : "Tulisan disimpan ke koleksi kamu.");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Tulisan tidak dapat disimpan.");
    }
  };

  const toggleSavedArchive = async (archive: EventArchive) => {
    if (!session) return;
    const wasSaved = savedArchiveIds.has(archive.id);
    try {
      await apiRequest<void>(`/api/event-archives/${archive.id}/save`, session, { method: wasSaved ? "DELETE" : "POST" });
      setSavedArchives((current) => wasSaved
        ? current.filter((item) => item.id !== archive.id)
        : [archive, ...current]);
      setToast(wasSaved ? "Berkas dihapus dari Simpan." : "Berkas disimpan ke koleksi kamu.");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Berkas tidak dapat disimpan.");
    }
  };

  const deleteWriting = async (writing: Writing) => {
    if (!session || !window.confirm(`Hapus tulisan “${writing.title}”?`)) return;
    try {
      await apiRequest<void>(`/api/writings/${writing.id}`, session, { method: "DELETE" });
      setWritings((current) => current.filter((item) => item.id !== writing.id));
      setSavedWritings((current) => current.filter((item) => item.id !== writing.id));
      closeDialog();
      setToast("Tulisan berhasil dihapus.");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Tulisan gagal dihapus.");
    }
  };

  const submitPinEdit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!session || !editingPin || !pinCategory) return;
    setUploading(true);
    setFormError("");
    const body = new FormData();
    if (media.file) body.append("media", media.file);
    body.append("title", pinTitle.trim());
    body.append("description", pinDescription.trim());
    body.append("categoryId", pinCategory);
    try {
      const result = await apiRequest<{ pin: Pin; warning?: string }>(`/api/pins/${editingPin.id}`, session, {
        method: "PATCH",
        body,
      });
      setPins((current) => current.map((pin) => pin.id === result.pin.id ? result.pin : pin));
      setSavedPins((current) => current.map((pin) => pin.id === result.pin.id ? result.pin : pin));
      closeDialog();
      setToast(result.warning || "Perubahan media berhasil disimpan.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Perubahan media gagal disimpan.");
    } finally {
      setUploading(false);
    }
  };

  const deletePin = async (pin: Pin) => {
    if (!session || !window.confirm(`Hapus media “${pin.title}”?`)) return;
    try {
      const result = await apiRequest<{ warning?: string }>(`/api/pins/${pin.id}`, session, { method: "DELETE" });
      setPins((current) => current.filter((item) => item.id !== pin.id));
      setSavedPins((current) => current.filter((item) => item.id !== pin.id));
      closeDialog();
      setToast(result.warning || "Media berhasil dihapus.");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Media gagal dihapus.");
    }
  };

  const submitArchive = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!session || (archiveMode === "upload" && !media.file)) return;
    setUploading(true);
    setFormError("");
    const body = new FormData();
    if (media.file) body.append("media", media.file);
    body.append("title", archiveTitle.trim());
    body.append("description", archiveDescription.trim());
    body.append("eventDate", archiveDate);
    body.append("sourceUrl", archiveMode === "url" ? archiveSourceUrl.trim() : "");
    try {
      const result = await apiRequest<{ archive: EventArchive }>("/api/event-archives", session, { method: "POST", body });
      setArchives((current) => [result.archive, ...current]);
      closeDialog();
      setToast("Berkas masuk ke Arsip Kejadian.");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Berkas arsip gagal disimpan.");
    } finally {
      setUploading(false);
    }
  };

  const toggleSaved = async (pin: Pin) => {
    if (!session) return;
    const wasSaved = savedIds.has(pin.id);
    try {
      await apiRequest<void>(`/api/pins/${pin.id}/save`, session, { method: wasSaved ? "DELETE" : "POST" });
      setSavedPins((current) => wasSaved ? current.filter((item) => item.id !== pin.id) : [pin, ...current]);
      setToast(wasSaved ? "Dihapus dari Simpan." : "Disimpan ke koleksi kamu.");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Tidak dapat menyimpan gambar.");
    }
  };

  const downloadMedia = async (url: string, title: string, extension: string) => {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error("Media gagal diunduh.");
      const blob = await response.blob();
      const safeName = title.replace(/[\\/:*?"<>|]+/g, "-").trim().slice(0, 80) || "media";
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = `${safeName}.${extension}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(blobUrl);
      setToast("Media sedang diunduh.");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Media gagal diunduh.");
    }
  };

  const downloadPin = (pin: Pin) => downloadMedia(
    pin.image,
    pin.title,
    pinExtensions[pin.mediaType] || (pin.isVideo ? "mp4" : "jpg"),
  );

  const pinLightbox = (pin: Pin): LightboxMedia => ({
    url: pin.image,
    title: pin.title,
    isVideo: pin.isVideo,
    extension: pinExtensions[pin.mediaType] || (pin.isVideo ? "mp4" : "jpg"),
  });

  const archiveLightbox = (archive: EventArchive): LightboxMedia => ({
    url: archive.mediaUrl || archive.sourceUrl || "",
    title: archive.title,
    isVideo: archive.isVideo,
    extension: pinExtensions[archive.mediaType || ""] || (archive.isVideo ? "mp4" : "jpg"),
  });

  const submitCategory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!session || !categoryName.trim()) return;
    setFormError("");
    try {
      const method = editingCategory ? "PATCH" : "POST";
      const path = editingCategory ? `/api/categories/${editingCategory.id}` : "/api/categories";
      const result = await apiRequest<{ category: Category }>(path, session, {
        method,
        body: JSON.stringify({ name: categoryName.trim() }),
      });
      setCategories((current) => editingCategory
        ? current.map((item) => item.id === result.category.id ? result.category : item).sort((a, b) => a.name.localeCompare(b.name))
        : [...current, result.category].sort((a, b) => a.name.localeCompare(b.name)));
      setCategoryName("");
      setEditingCategory(null);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Kategori gagal disimpan.");
    }
  };

  const deleteCategory = async (category: Category) => {
    if (!session || !window.confirm(`Hapus kategori “${category.name}”?`)) return;
    try {
      await apiRequest<void>(`/api/categories/${category.id}`, session, { method: "DELETE" });
      setCategories((current) => current.filter((item) => item.id !== category.id));
      if (categoryFilter === category.id) setCategoryFilter("all");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Kategori gagal dihapus.");
    }
  };

  const deleteArchive = async (archive: EventArchive) => {
    if (!session || !window.confirm(`Hapus arsip “${archive.title}”?`)) return;
    try {
      await apiRequest<void>(`/api/event-archives/${archive.id}`, session, { method: "DELETE" });
      setArchives((current) => current.filter((item) => item.id !== archive.id));
      setSavedArchives((current) => current.filter((item) => item.id !== archive.id));
      setToast("Arsip berhasil dihapus.");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Arsip gagal dihapus.");
    }
  };

  const openMentionProfile = async (username: string) => {
    if (!session) return;
    try {
      const { users } = await apiRequest<{ users: UserProfile[] }>(`/api/users?q=${encodeURIComponent(username)}`, session);
      const target = users.find((person) => person.username.toLowerCase() === username.toLowerCase());
      if (!target) {
        setToast(`Pengguna @${username} tidak ditemukan.`);
        return;
      }
      setProfileReturnView(view);
      setProfileTargetId(target.userId);
      closeDialog();
      setView("profile");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Profil pengguna belum dapat dibuka.");
    }
  };

  const renderMentions = (text: string) => text.split(/(@[a-z0-9._-]+)/gi).map((part, index) =>
    part.startsWith("@")
      ? <button type="button" className="mention-link" key={`${part}-${index}`} onClick={() => void openMentionProfile(part.slice(1))}>{part}</button>
      : <span key={`${index}-${part}`}>{part}</span>,
  );

  const openSharedItem = (type: SharedItem["type"], id: string) => {
    if (type === "pin") {
      const pin = pins.find((item) => item.id === id);
      if (pin) {
        setSelectedPin(pin);
        setView("media");
        setDialog("pin-detail");
      }
    } else if (type === "writing") {
      const writing = writings.find((item) => item.id === id);
      if (writing) {
        setSelectedWriting(writing);
        setView("writing");
        setDialog("writing-detail");
      }
    } else {
      setView("archives");
    }
  };

  const signOut = async () => {
    const { error } = await getSupabaseClient().auth.signOut();
    if (error) setToast(error.message);
    else setView("home");
  };

  const renderPinCards = (items: Pin[]) => (
    <div className="feed">
      {items.map((pin) => (
        <article className="pin-card" key={pin.id}>
          <div className="pin-image-wrap" onClick={() => { setSelectedPin(pin); setDialog("pin-detail"); }}>
            {pin.isVideo
              ? <video className="pin-image" src={pin.image} aria-label={pin.title} controls preload="metadata" playsInline onClick={(event) => event.stopPropagation()} />
              : <img className="pin-image" src={pin.image} alt={pin.title} loading="lazy" />}
            <div className="pin-overlay">
              <button className={`save-button ${savedIds.has(pin.id) ? "saved" : ""}`} onClick={(event) => { event.stopPropagation(); void toggleSaved(pin); }}>
                {savedIds.has(pin.id) ? "Tersimpan" : "Simpan"}
              </button>
              <button type="button" className="pin-action-button" aria-label={`Unduh ${pin.title}`} title="Unduh media" onClick={(event) => { event.stopPropagation(); void downloadPin(pin); }}><Download size={15} /></button>
              <button type="button" className="pin-action-button" aria-label={`Perbesar ${pin.title}`} title="Perbesar" onClick={(event) => { event.stopPropagation(); setLightbox(pinLightbox(pin)); }}><Maximize2 size={15} /></button>
            </div>
          </div>
          <div className="pin-meta">
            <div className="avatar">{pin.initials}</div>
            <button className="pin-text pin-detail-link" onClick={() => { setSelectedPin(pin); setDialog("pin-detail"); }}>
              <strong>{pin.title}</strong><span>{pin.creator} · {pin.category}</span>
            </button>
          </div>
        </article>
      ))}
    </div>
  );

  const renderWritingCards = (items: Writing[]) => (
    <div className="writing-grid">
      {items.map((writing) => (
        <article className="writing-card" key={writing.id} style={{ backgroundColor: writing.themeColor, color: writing.textColor }}>
          <button type="button" className="writing-card-open" onClick={() => { setSelectedWriting(writing); setDialog("writing-detail"); }}>
            <span className="writing-card-label">TULISAN · {new Date(writing.createdAt).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" })}</span>
            <h3>{writing.title}</h3>
            <div className="writing-excerpt" style={{ fontFamily: writing.fontFamily, fontSize: writing.fontSize }}>{plainWritingText(writing.content)}</div>
          </button>
          <footer className="writing-card-footer">
            <span>{writing.creator}</span>
            <div className="writing-card-actions">
              <button type="button" className={`writing-icon-button ${savedWritingIds.has(writing.id) ? "is-saved" : ""}`} aria-label={savedWritingIds.has(writing.id) ? "Hapus tulisan dari Simpan" : "Simpan tulisan"} onClick={() => void toggleSavedWriting(writing)}><Bookmark size={15} fill={savedWritingIds.has(writing.id) ? "currentColor" : "none"} /></button>
              {canManageWriting(writing) && <>
                <button type="button" className="writing-icon-button" aria-label="Ubah tulisan" onClick={() => openWritingEditor(writing)}><Pencil size={15} /></button>
                <button type="button" className="writing-icon-button danger" aria-label="Hapus tulisan" onClick={() => void deleteWriting(writing)}><Trash2 size={15} /></button>
              </>}
            </div>
          </footer>
        </article>
      ))}
    </div>
  );

  const renderArchiveCards = (items: EventArchive[]) => (
    <div className="archive-grid">
      {items.map((archive) => (
        <article className="archive-card" key={archive.id}>
          <div className="archive-media">
            {archive.isWebPreview && archive.sourceUrl
              ? <ArchiveWebPreview url={archive.sourceUrl} title={archive.title} />
              : archive.mediaUrl && archive.isVideo
                ? <video src={archive.mediaUrl} controls preload="metadata" playsInline />
                : archive.mediaUrl
                  ? <img src={archive.mediaUrl} alt={archive.title} loading="lazy" />
                  : <div className="archive-link-preview"><FileArchive size={28} /><span>Pratinjau berkas</span></div>}
            {archive.mediaUrl && <div className="archive-media-actions">
              <button type="button" className="archive-maximize" aria-label={`Unduh ${archive.title}`} title="Unduh media" onClick={() => void downloadMedia(archive.mediaUrl!, archive.title, archiveLightbox(archive).extension)}><Download size={15} /></button>
              <button type="button" className="archive-maximize" aria-label={`Perbesar ${archive.title}`} title="Perbesar" onClick={() => setLightbox(archiveLightbox(archive))}><Maximize2 size={15} /></button>
            </div>}
          </div>
          <div className="archive-content">
            <div className="archive-date"><CalendarDays size={14} />{new Date(`${archive.eventDate}T00:00:00`).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}</div>
            <h3>{archive.title}</h3>
            {archive.description && <p className="mention-text">{renderMentions(archive.description)}</p>}
            {archive.sourceUrl && !archive.isWebPreview && <a className="archive-url" href={archive.sourceUrl} target="_blank" rel="noreferrer">Buka tautan media</a>}
            <div className="archive-footer">
              <span><UserRound size={13} />{archive.creator}</span>
              <div className="archive-card-actions">
                <button className={`writing-icon-button ${savedArchiveIds.has(archive.id) ? "is-saved" : ""}`} aria-label={savedArchiveIds.has(archive.id) ? "Hapus berkas dari Simpan" : "Simpan berkas"} onClick={() => void toggleSavedArchive(archive)}><Bookmark size={15} fill={savedArchiveIds.has(archive.id) ? "currentColor" : "none"} /></button>
                {(archive.creatorId === session?.user.id || isAdmin) && <button className="icon-button" aria-label={`Hapus ${archive.title}`} onClick={() => deleteArchive(archive)}><Trash2 size={15} /></button>}
              </div>
            </div>
          </div>
        </article>
      ))}
    </div>
  );

  if (!authReady) {
    return <main className="auth-loading"><span className="brand-mark"><HeartHandshake size={22} /></span><LoaderCircle className="spin" size={20} /></main>;
  }
  if (!session) return <AuthScreen configurationError={configurationError} />;

  const displayName = profile?.displayName || (typeof session.user.user_metadata?.display_name === "string"
    ? session.user.user_metadata.display_name
    : typeof session.user.user_metadata?.username === "string"
      ? session.user.user_metadata.username
      : "Pengguna Berbagi");
  const isArchiveView = view === "archives";
  const isWritingView = view === "writing";
  const viewTitle: Record<View, string> = {
    home: "Rangkuman Berbagi",
    media: "Gambar & video",
    writing: "Tulisan & surat",
    saved: "Simpan",
    archives: "Berkas",
    friends: "Teman & pesan",
    profile: "Profil",
  };
  const viewDescription: Record<View, string> = {
    home: "Semua cerita, momen, dan berkas dalam satu ruang.",
    media: "Lihat foto dan video yang dibagikan oleh komunitas.",
    writing: "Baca dan bagikan surat, cerita, serta gagasan.",
    saved: "Kumpulan tulisan, foto, dan berkas pilihanmu.",
    archives: "Catatan kejadian penting lengkap dengan tanggal dan pembuat.",
    friends: "Terhubung dengan teman, sahabat, dan orang terdekat.",
    profile: "Atur identitas dan keamanan akunmu.",
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" aria-label="Berbagi beranda" onClick={(event) => { event.preventDefault(); setView("home"); }}>
          <span className="brand-mark"><HeartHandshake size={22} strokeWidth={2.2} /></span><span className="brand-name">berbagi</span>
        </a>
        <p className="nav-label">MENU</p>
        <nav className="nav-list" aria-label="Menu utama">
          {navigation.map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-item ${view === id ? "active" : ""}`} onClick={() => { if (id === "profile") { setProfileTargetId(null); setProfileReturnView(view === "profile" ? "home" : view); } setView(id); setCategoryFilter("all"); }}>
              <Icon size={18} strokeWidth={1.8} /><span>{label}</span>
              {id === "friends" && unreadMessageCount > 0 && <span className="nav-unread-badge" aria-label={`${unreadMessageCount} pesan belum dibaca`}>{unreadMessageCount > 9 ? "9+" : unreadMessageCount}</span>}
            </button>
          ))}
        </nav>
        {isAdmin && (
          <button className="nav-item admin-category-link" onClick={() => setDialog("categories")}><Settings2 size={17} />Master kategori</button>
        )}
        <div className="sidebar-bottom">
          <div className="inspiration-note">
            <Sparkles className="note-icon" size={18} />
            <p>Ruang untuk menyimpan kenangan dan berbagi hal yang berarti.</p>
            <button className="note-link" onClick={() => setView("writing")}>Baca tulisan <ArrowRight size={12} /></button>
          </div>
          <div className="profile-row">
            <button className="profile-trigger" onClick={() => { setProfileTargetId(null); setProfileReturnView(view === "profile" ? "home" : view); setView("profile"); }}>
              <span className="avatar">{profile?.avatarUrl ? <img src={profile.avatarUrl} alt="" /> : displayName.slice(0, 1).toUpperCase()}</span>
              <span className="profile-copy"><strong>{displayName}</strong><span>{isAdmin ? "Admin Berbagi" : "Anggota Berbagi"}</span></span>
            </button>
            <button className="icon-button profile-signout" aria-label="Keluar" onClick={signOut}><LogOut size={16} /></button>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="mobile-brand"><span className="brand-mark"><HeartHandshake size={18} /></span>Berbagi</div>
          <label className="search-box">
            <Search size={18} />
            <input aria-label="Cari konten" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari gambar, tulisan, kategori, atau pembuat..." />
          </label>
          <div className="top-actions">
            <span className="signed-in-name">{displayName}</span>
            <button className="icon-button mobile-profile-button" aria-label="Buka profil" onClick={() => { setProfileTargetId(null); setProfileReturnView(view === "profile" ? "home" : view); setView("profile"); }}>
              <span className="avatar">{profile?.avatarUrl ? <img src={profile.avatarUrl} alt="" /> : displayName.slice(0, 1).toUpperCase()}</span>
            </button>
            <button className="icon-button signout-button" aria-label="Keluar" onClick={signOut}><LogOut size={17} /></button>
          </div>
        </header>

        {view === "home" && <section className="hero">
          <div className="hero-content">
            <div className="eyebrow"><Sparkles size={13} />RUANG CERITA KITA</div>
            <h1>Simpan kenangan, <em style={{ color: "#f3c1a8", fontStyle: "normal" }}>bagikan</em> yang berarti.</h1>
            <p>Foto, tulisan, dan kejadian penting jadi lebih dekat saat dibagikan dengan orang-orang tersayang.</p>
          </div>
          <div className="hero-art hero-art-pattern" aria-hidden="true"><div /><div /><div /></div>
        </section>}

        {view !== "friends" && view !== "profile" ? <section>
          <div className="section-heading">
            <div><h2>{viewTitle[view]}</h2><p>{viewDescription[view]}</p></div>
            <div className="section-actions">
              {view === "media" && isAdmin && <button className="view-all" onClick={() => setDialog("categories")}><Settings2 size={14} />Kelola kategori</button>}
              {view === "media" && <button className="add-button" onClick={openPinUpload}><Plus size={16} /><span>Unggah media</span></button>}
              {isWritingView && <button className="add-button" onClick={() => openWritingEditor()}><Plus size={16} /><span>Tulis surat</span></button>}
              {isArchiveView && <button className="add-button" onClick={() => setDialog("archive-upload")}><Plus size={16} /><span>Tambah berkas</span></button>}
            </div>
          </div>

          {(view === "media" || view === "saved") && (
            <div className="chips" aria-label="Filter kategori">
              <button className={`chip ${categoryFilter === "all" ? "selected" : ""}`} onClick={() => setCategoryFilter("all")}>Semua</button>
              {categories.map((item) => (
                <button key={item.id} className={`chip ${categoryFilter === item.id ? "selected" : ""}`} onClick={() => setCategoryFilter(item.id)}>{item.name}</button>
              ))}
            </div>
          )}

          {pageError && <div className="page-error" role="alert">{pageError}</div>}
          {isWritingView && writingError && <div className="page-error" role="alert">{writingError}</div>}
          {view === "home" && dashboardError && <div className="page-error" role="alert">{dashboardError}</div>}
          {loading ? (
            <div className="loading-state"><LoaderCircle className="spin" size={23} />Memuat konten...</div>
          ) : view === "home" ? (
            <Dashboard
              users={dashboardUsers}
              categories={categories}
              pins={pins}
              writings={writings}
              archives={archives}
              onOpenPin={(pin) => { setSelectedPin(pin); setDialog("pin-detail"); }}
              onOpenWriting={(writing) => { setSelectedWriting(writing); setDialog("writing-detail"); }}
              onOpenMedia={() => setView("media")}
              onOpenWritingFeed={() => setView("writing")}
              onOpenArchives={() => setView("archives")}
              onSelectCategory={(categoryId) => { setCategoryFilter(categoryId); setView("media"); }}
            />
          ) : isArchiveView ? (
            archives.length ? (
              renderArchiveCards(archives)
            ) : (
              <div className="empty-panel"><FileArchive size={28} /><strong>Arsip Kejadian masih kosong</strong><span>Simpan media atau tautan web beserta tanggal dan nama pembuatnya.</span><button className="add-button" onClick={() => setDialog("archive-upload")}><Plus size={16} /><span>Tambah berkas</span></button></div>
            )
          ) : isWritingView ? (
            displayedWritings.length ? renderWritingCards(displayedWritings) : (
              <div className="empty-panel">
                <FileText size={28} />
                <strong>Belum ada tulisan</strong>
                <span>Jadilah yang pertama membagikan surat, cerita, atau gagasan.</span>
                <button className="add-button" onClick={() => openWritingEditor()}><Plus size={16} /><span>Tulis surat pertama</span></button>
              </div>
            )
          ) : view === "saved" ? (
            <div className="saved-collection">
              {savedWritingWarning && <div className="page-error" role="alert">{savedWritingWarning}</div>}
              {savedArchiveWarning && <div className="page-error" role="alert">{savedArchiveWarning}</div>}
              {displayedWritings.length || displayedPins.length || savedArchives.length ? <>
                {displayedWritings.length > 0 && <section className="saved-writing-section"><h3>Tulisan tersimpan</h3>{renderWritingCards(displayedWritings)}</section>}
                {displayedPins.length > 0 && <section className="saved-image-section"><h3>Gambar &amp; video tersimpan</h3>{renderPinCards(displayedPins)}</section>}
                {savedArchives.length > 0 && <section className="saved-archive-section"><h3>Berkas tersimpan</h3>{renderArchiveCards(savedArchives)}</section>}
              </> : (
                <div className="empty-panel"><Bookmark size={28} /><strong>Belum ada yang disimpan</strong><span>Simpan tulisan, foto, video, atau berkas dari halaman masing-masing.</span></div>
              )}
            </div>
          ) : view === "media" && displayedPins.length ? renderPinCards(displayedPins) : view === "media" ? (
            <div className="empty-panel">
              <ImagePlus size={27} />
              <strong>Belum ada gambar atau video</strong>
              <span>{isAdmin && categories.length === 0 ? "Buat kategori terlebih dahulu, lalu bagikan foto atau video." : "Foto dan video yang dibagikan oleh komunitas akan muncul di sini."}</span>
              {isAdmin && categories.length === 0 && <button className="add-button" onClick={() => setDialog("categories")}><FolderPlus size={16} /><span>Buat kategori pertama</span></button>}
              {categories.length > 0 && <button className="add-button" onClick={openPinUpload}><Plus size={16} /><span>Unggah foto atau video</span></button>}
            </div>
          ) : null}
        </section> : view === "friends" ? (
          <FriendsPage session={session} pins={pins} writings={writings} archives={archives} onOpenProfile={(userId) => { setProfileReturnView("friends"); setProfileTargetId(userId); setView("profile"); }} onOpenItem={openSharedItem} />
        ) : (
          <ProfilePage session={session} targetUserId={profileTargetId} onBack={() => { setProfileTargetId(null); setView(profileReturnView); }} onProfileUpdated={handleProfileUpdated} onToast={setToast} />
        )}
      </main>

      {view !== "friends" && <button className="mobile-chat-fab" aria-label={unreadMessageCount > 0 ? `Buka pesan, ${unreadMessageCount} belum dibaca` : "Buka pesan"} onClick={() => setView("friends")}>
        <MessageCircle size={23} />
        {unreadMessageCount > 0 && <span className="mobile-chat-badge" aria-hidden="true">{unreadMessageCount > 9 ? "9+" : unreadMessageCount}</span>}
      </button>}

      <nav className="mobile-nav" aria-label="Navigasi bawah">
        {mobileNavigation.map(({ id, label, icon: Icon }) => <button key={id} className={view === id ? "active" : ""} onClick={() => { setView(id); setCategoryFilter("all"); }}><Icon size={19} /><span>{label}</span></button>)}
      </nav>

      {dialog === "pin-upload" && (
        <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && closeDialog()}>
          <form className="upload-modal" onSubmit={submitPin}>
            <div className="modal-heading"><div><h2>Bagikan gambar</h2><p>Foto dan video untuk dinikmati bersama.</p></div><button type="button" className="close-button" aria-label="Tutup" onClick={closeDialog}><X size={18} /></button></div>
            <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm" hidden onChange={chooseFile} />
            <div className="dropzone" onClick={() => fileInput.current?.click()} role="button" tabIndex={0} onKeyDown={(event) => event.key === "Enter" && fileInput.current?.click()}>
              {mediaPreview ? (media.file?.type.startsWith("video/") ? <video src={mediaPreview} controls /> : <img src={mediaPreview} alt="Pratinjau media" />) : <div><div className="drop-icon"><ImagePlus size={21} /></div><strong>Pilih foto atau video</strong><span>{allowedExtensions} · Maks. 50 MB</span></div>}
            </div>
            {media.error && <p className="upload-error">{media.error}</p>}
            <label className="field-label" htmlFor="pin-title">Judul</label>
            <input id="pin-title" className="title-input" maxLength={100} value={pinTitle} onChange={(event) => setPinTitle(event.target.value)} required placeholder="Contoh: Sudut baca impianku" />
            <label className="field-label" htmlFor="pin-category">Kategori</label>
            <select id="pin-category" className="title-input" value={pinCategory} onChange={(event) => setPinCategory(event.target.value)} required disabled={!categories.length}>
              <option value="" disabled>{categories.length ? "Pilih kategori" : "Admin belum membuat kategori"}</option>
              {categories.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
            </select>
            <MentionTextarea id="pin-description" label="Deskripsi" maxLength={2000} value={pinDescription} onChange={setPinDescription} required session={session} placeholder="Ceritakan tentang gambar atau video ini; ketik @ untuk menandai pengguna" />
            {formError && <p className="upload-error">{formError}</p>}
            <button className="upload-submit" type="submit" disabled={!media.file || !pinCategory || uploading}>{uploading ? <><LoaderCircle size={16} className="spin" />Mengunggah...</> : <><Upload size={16} />Bagikan gambar</>}</button>
          </form>
        </div>
      )}

      {dialog === "pin-edit" && editingPin && (
        <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && closeDialog()}>
          <form className="upload-modal" onSubmit={submitPinEdit}>
            <div className="modal-heading"><div><h2>Ubah media</h2><p>Perbarui detail atau pilih file pengganti.</p></div><button type="button" className="close-button" aria-label="Tutup" onClick={closeDialog}><X size={18} /></button></div>
            <input ref={editFileInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm" hidden onChange={chooseFile} />
            <div className="dropzone compact-dropzone" onClick={() => editFileInput.current?.click()} role="button" tabIndex={0} onKeyDown={(event) => event.key === "Enter" && editFileInput.current?.click()}>
              {mediaPreview
                ? (media.file?.type.startsWith("video/") ? <video src={mediaPreview} controls /> : <img src={mediaPreview} alt="Pratinjau media pengganti" />)
                : (editingPin.isVideo ? <video src={editingPin.image} controls /> : <img src={editingPin.image} alt={editingPin.title} />)}
            </div>
            {media.error && <p className="upload-error">{media.error}</p>}
            <label className="field-label" htmlFor="edit-pin-title">Judul</label>
            <input id="edit-pin-title" className="title-input" maxLength={100} value={pinTitle} onChange={(event) => setPinTitle(event.target.value)} required />
            <label className="field-label" htmlFor="edit-pin-category">Kategori</label>
            <select id="edit-pin-category" className="title-input" value={pinCategory} onChange={(event) => setPinCategory(event.target.value)} required disabled={!categories.length}>
              <option value="" disabled>{categories.length ? "Pilih kategori" : "Belum ada kategori"}</option>
              {categories.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
            </select>
            <MentionTextarea id="edit-pin-description" label="Deskripsi" maxLength={2000} value={pinDescription} onChange={setPinDescription} session={session} placeholder="Ceritakan tentang gambar atau video ini; ketik @ untuk menandai pengguna" />
            {formError && <p className="upload-error">{formError}</p>}
            <button className="upload-submit" type="submit" disabled={!pinCategory || uploading}>{uploading ? <><LoaderCircle size={16} className="spin" />Menyimpan...</> : <><Check size={16} />Simpan perubahan</>}</button>
          </form>
        </div>
      )}

      {dialog === "archive-upload" && (
        <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && closeDialog()}>
          <form className="upload-modal" onSubmit={submitArchive}>
            <div className="modal-heading"><div><h2>Arsip Kejadian</h2><p>Simpan media atau tautan web, dengan tanggal dan pembuat.</p></div><button type="button" className="close-button" aria-label="Tutup" onClick={closeDialog}><X size={18} /></button></div>
            <div className="auth-tabs archive-tabs">
              <button type="button" className={archiveMode === "upload" ? "selected" : ""} onClick={() => { setArchiveMode("upload"); setArchiveSourceUrl(""); }}>Unggah media</button>
              <button type="button" className={archiveMode === "url" ? "selected" : ""} onClick={() => { setArchiveMode("url"); setMedia({ file: null, error: "" }); }}>Tautan web / URL</button>
            </div>
            {archiveMode === "upload" ? (
              <>
                <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/quicktime,video/webm" hidden onChange={chooseFile} />
                <div className="dropzone compact-dropzone" onClick={() => fileInput.current?.click()} role="button" tabIndex={0} onKeyDown={(event) => event.key === "Enter" && fileInput.current?.click()}>
                  {mediaPreview ? (media.file?.type.startsWith("video/") ? <video src={mediaPreview} controls /> : <img src={mediaPreview} alt="Pratinjau arsip" />) : <div><div className="drop-icon"><Video size={20} /></div><strong>Pilih foto atau video</strong><span>{allowedExtensions} · Maks. 50 MB</span></div>}
                </div>
              </>
            ) : (
              <>
                <label className="field-label" htmlFor="archive-url">Tautan web atau URL media</label>
                <input id="archive-url" className="title-input" type="url" value={archiveSourceUrl} onChange={(event) => setArchiveSourceUrl(event.target.value)} placeholder="https://contoh.com/kejadian" required />
                <p className="auth-hint">Tautan halaman web biasa juga diterima, tidak harus file JPG atau MP4. Tautan web akan tampil sebagai pratinjau web.</p>
              </>
            )}
            {media.error && <p className="upload-error">{media.error}</p>}
            <label className="field-label" htmlFor="archive-title">Nama kejadian</label>
            <input id="archive-title" className="title-input" maxLength={100} value={archiveTitle} onChange={(event) => setArchiveTitle(event.target.value)} required placeholder="Contoh: Kegiatan komunitas" />
            <label className="field-label" htmlFor="archive-date">Tanggal kejadian</label>
            <input id="archive-date" className="title-input" type="date" value={archiveDate} onChange={(event) => setArchiveDate(event.target.value)} required />
            <MentionTextarea id="archive-description" label="Deskripsi" maxLength={2000} value={archiveDescription} onChange={setArchiveDescription} session={session} placeholder="Catatan singkat tentang kejadian ini; ketik @ untuk menandai pengguna" />
            {formError && <p className="upload-error">{formError}</p>}
            <button className="upload-submit" type="submit" disabled={uploading || (archiveMode === "upload" && !media.file) || (archiveMode === "url" && !archiveSourceUrl.trim())}>{uploading ? <><LoaderCircle size={16} className="spin" />Menyimpan...</> : <><FileArchive size={16} />Simpan ke Arsip Kejadian</>}</button>
          </form>
        </div>
      )}

      {dialog === "categories" && isAdmin && (
        <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && closeDialog()}>
          <section className="upload-modal category-modal">
            <div className="modal-heading"><div><h2>Master kategori</h2><p>Kategori ini digunakan saat menerbitkan media.</p></div><button type="button" className="close-button" aria-label="Tutup" onClick={closeDialog}><X size={18} /></button></div>
            <form onSubmit={submitCategory}>
              <label className="field-label" htmlFor="category-name">{editingCategory ? "Ubah nama kategori" : "Nama kategori baru"}</label>
              <div className="category-entry"><input id="category-name" className="title-input" maxLength={40} value={categoryName} onChange={(event) => setCategoryName(event.target.value)} required placeholder="Contoh: Kegiatan komunitas" /><button className="category-add" type="submit" aria-label={editingCategory ? "Simpan perubahan" : "Tambah kategori"}><Check size={17} /></button></div>
              {editingCategory && <button type="button" className="cancel-edit" onClick={() => { setEditingCategory(null); setCategoryName(""); }}>Batal mengubah</button>}
            </form>
            {formError && <p className="upload-error">{formError}</p>}
            <div className="category-list">
              {categories.map((item) => (
                <div className="category-row" key={item.id}>
                  <span>{item.name}</span>
                  <div><button className="icon-button" aria-label={`Ubah ${item.name}`} onClick={() => { setEditingCategory(item); setCategoryName(item.name); }}><Pencil size={15} /></button><button className="icon-button" aria-label={`Hapus ${item.name}`} onClick={() => deleteCategory(item)}><Trash2 size={15} /></button></div>
                </div>
              ))}
              {!categories.length && <p className="auth-hint">Belum ada kategori. Tambahkan kategori pertama.</p>}
            </div>
          </section>
        </div>
      )}

      {dialog === "writing-editor" && (
        <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && closeDialog()}>
          <form className="upload-modal writing-editor-modal" onSubmit={submitWriting}>
            <div className="modal-heading"><div><h2>{editingWriting ? "Ubah tulisan" : "Tulis surat atau cerita"}</h2><p>Gunakan alat tulis untuk mengatur format, warna, dan tampilan.</p></div><button type="button" className="close-button" aria-label="Tutup editor" onClick={closeDialog}><X size={18} /></button></div>
            <label className="field-label" htmlFor="writing-title">Judul tulisan</label>
            <input id="writing-title" className="title-input" maxLength={120} value={writingTitle} onChange={(event) => setWritingTitle(event.target.value)} required placeholder="Contoh: Surat untuk diriku di masa depan" />

            <div className="writing-style-settings">
              <label className="writing-style-control">Warna kertas<input aria-label="Warna latar tulisan" type="color" value={writingThemeColor} onChange={(event) => setWritingThemeColor(event.target.value)} /></label>
              <label className="writing-style-control">Warna huruf<input aria-label="Warna huruf tulisan" type="color" value={writingTextColor} onChange={(event) => { setWritingTextColor(event.target.value); applyEditorCommand("foreColor", event.target.value); }} /></label>
              <label className="writing-style-select">Jenis huruf<select value={writingFontFamily} onChange={(event) => setWritingFontFamily(event.target.value)}>{writingFonts.map((font) => <option key={font} value={font}>{font}</option>)}</select></label>
              <label className="writing-style-select">Ukuran<select value={writingFontSize} onChange={(event) => setWritingFontSize(Number(event.target.value))}>{[14, 16, 18, 20, 24, 28, 30].map((size) => <option key={size} value={size}>{size}px</option>)}</select></label>
            </div>

            <div className="writing-toolbar" role="toolbar" aria-label="Format tulisan">
              <button type="button" aria-label="Tebal" title="Tebal" onMouseDown={(event) => event.preventDefault()} onClick={() => applyEditorCommand("bold")}><Bold size={16} /></button>
              <button type="button" aria-label="Miring" title="Miring" onMouseDown={(event) => event.preventDefault()} onClick={() => applyEditorCommand("italic")}><Italic size={16} /></button>
              <button type="button" aria-label="Garis bawah" title="Garis bawah" onMouseDown={(event) => event.preventDefault()} onClick={() => applyEditorCommand("underline")}><Underline size={16} /></button>
              <span className="writing-toolbar-divider" />
              <button type="button" aria-label="Judul bagian" title="Judul bagian" onMouseDown={(event) => event.preventDefault()} onClick={() => applyEditorCommand("formatBlock", "H2")}><Heading2 size={16} /></button>
              <button type="button" aria-label="Subjudul" title="Subjudul" onMouseDown={(event) => event.preventDefault()} onClick={() => applyEditorCommand("formatBlock", "H3")}><Heading3 size={16} /></button>
              <button type="button" aria-label="Paragraf" title="Paragraf" onMouseDown={(event) => event.preventDefault()} onClick={() => applyEditorCommand("formatBlock", "P")}><FileText size={16} /></button>
              <span className="writing-toolbar-divider" />
              <button type="button" aria-label="Daftar berpoin" title="Daftar berpoin" onMouseDown={(event) => event.preventDefault()} onClick={() => applyEditorCommand("insertUnorderedList")}><List size={16} /></button>
              <button type="button" aria-label="Daftar bernomor" title="Daftar bernomor" onMouseDown={(event) => event.preventDefault()} onClick={() => applyEditorCommand("insertOrderedList")}><ListOrdered size={16} /></button>
              <button type="button" aria-label="Kutipan" title="Kutipan" onMouseDown={(event) => event.preventDefault()} onClick={() => applyEditorCommand("formatBlock", "BLOCKQUOTE")}><Quote size={16} /></button>
              <span className="writing-toolbar-divider" />
              <button type="button" aria-label="Rata kiri" title="Rata kiri" onMouseDown={(event) => event.preventDefault()} onClick={() => applyEditorCommand("justifyLeft")}><AlignLeft size={16} /></button>
              <button type="button" aria-label="Rata tengah" title="Rata tengah" onMouseDown={(event) => event.preventDefault()} onClick={() => applyEditorCommand("justifyCenter")}><AlignCenter size={16} /></button>
              <button type="button" aria-label="Rata kanan" title="Rata kanan" onMouseDown={(event) => event.preventDefault()} onClick={() => applyEditorCommand("justifyRight")}><AlignRight size={16} /></button>
            </div>

            <div
              ref={writingEditorRef}
              className="writing-content-editor"
              contentEditable
              suppressContentEditableWarning
              role="textbox"
              aria-label="Isi tulisan"
              aria-multiline="true"
              data-placeholder="Mulai tulis ceritamu di sini..."
              style={{ backgroundColor: writingThemeColor, color: writingTextColor, fontFamily: writingFontFamily, fontSize: writingFontSize }}
              onInput={(event) => setWritingContent(event.currentTarget.innerHTML)}
            />
            {formError && <p className="upload-error">{formError}</p>}
            <button className="upload-submit" type="submit" disabled={!writingTitle.trim() || !writingContent.replace(/<[^>]*>/g, "").trim() || uploading}>
              {uploading ? <><LoaderCircle size={16} className="spin" />Menyimpan...</> : <><Check size={16} />{editingWriting ? "Simpan perubahan" : "Terbitkan tulisan"}</>}
            </button>
          </form>
        </div>
      )}

      {dialog === "writing-detail" && selectedWriting && (
        <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && closeDialog()}>
          <article className="writing-detail-modal" style={{ backgroundColor: selectedWriting.themeColor, color: selectedWriting.textColor }}>
            <button type="button" className="close-button writing-detail-close" aria-label="Tutup tulisan" onClick={closeDialog}><X size={18} /></button>
            <header><span className="writing-card-label">SURAT &amp; CERITA</span><h2>{selectedWriting.title}</h2><p>{selectedWriting.creator} · {new Date(selectedWriting.createdAt).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}</p></header>
            <div className="writing-detail-content" style={{ fontFamily: selectedWriting.fontFamily, fontSize: selectedWriting.fontSize }} dangerouslySetInnerHTML={{ __html: selectedWriting.content }} />
            <footer className="writing-detail-actions">
              <button type="button" className={`writing-detail-action ${savedWritingIds.has(selectedWriting.id) ? "is-saved" : ""}`} onClick={() => void toggleSavedWriting(selectedWriting)}><Bookmark size={16} fill={savedWritingIds.has(selectedWriting.id) ? "currentColor" : "none"} />{savedWritingIds.has(selectedWriting.id) ? "Tersimpan" : "Simpan tulisan"}</button>
              {canManageWriting(selectedWriting) && <>
                <button type="button" className="writing-detail-action" onClick={() => openWritingEditor(selectedWriting)}><Pencil size={15} />Ubah</button>
                <button type="button" className="writing-detail-action danger" onClick={() => void deleteWriting(selectedWriting)}><Trash2 size={15} />Hapus</button>
              </>}
            </footer>
          </article>
        </div>
      )}

      {dialog === "pin-detail" && selectedPin && (
        <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && closeDialog()}>
          <section className="detail-modal">
            <button type="button" className="close-button detail-close" aria-label="Tutup" onClick={closeDialog}><X size={18} /></button>
            <div className="detail-media">
              {selectedPin.isVideo ? <video src={selectedPin.image} controls autoPlay /> : <img src={selectedPin.image} alt={selectedPin.title} />}
              <button type="button" className="detail-maximize" onClick={() => setLightbox(pinLightbox(selectedPin))}><Maximize2 size={14} />Perbesar</button>
            </div>
            <div className="detail-copy">
              <span className="detail-category">{selectedPin.category}</span>
              <h2>{selectedPin.title}</h2>
              <p className="mention-text">{selectedPin.description ? renderMentions(selectedPin.description) : "Belum ada deskripsi untuk media ini."}</p>
              <div className="detail-creator"><span className="avatar">{selectedPin.initials}</span><div><strong>{selectedPin.creator}</strong><span>Pembuat media</span></div></div>
              {canManagePin(selectedPin) && (
                <div className="pin-management-actions">
                  <button type="button" className="pin-manage-button" onClick={() => openPinEdit(selectedPin)}><Pencil size={15} />Ubah media</button>
                  <button type="button" className="pin-manage-button danger" onClick={() => void deletePin(selectedPin)}><Trash2 size={15} />Hapus media</button>
                </div>
              )}
              <div className="detail-actions">
                <button className="upload-submit" onClick={() => void toggleSaved(selectedPin)}>{savedIds.has(selectedPin.id) ? "Hapus dari Simpan" : "Simpan gambar"}</button>
                <button type="button" className="detail-download" onClick={() => void downloadPin(selectedPin)}><Download size={16} />Unduh {selectedPin.isVideo ? "video" : "foto"}</button>
              </div>
            </div>
          </section>
        </div>
      )}

      {lightbox && (
        <div className="lightbox" role="dialog" aria-modal="true" aria-label={`Perbesar ${lightbox.title}`} onMouseDown={(event) => event.target === event.currentTarget && setLightbox(null)}>
          <div className="lightbox-head">
            <strong>{lightbox.title}</strong>
            <button type="button" className="lightbox-action" onClick={() => void downloadMedia(lightbox.url, lightbox.title, lightbox.extension)}><Download size={15} />Unduh</button>
            <button type="button" className="lightbox-action" aria-label="Tutup" onClick={() => setLightbox(null)}><X size={16} />Tutup</button>
          </div>
          <div className="lightbox-body" onMouseDown={(event) => event.target === event.currentTarget && setLightbox(null)}>
            {lightbox.isVideo
              ? <video src={lightbox.url} controls autoPlay playsInline />
              : <img src={lightbox.url} alt={lightbox.title} />}
          </div>
        </div>
      )}

      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
