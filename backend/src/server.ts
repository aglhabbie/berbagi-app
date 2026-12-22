import "dotenv/config";
import { randomUUID } from "node:crypto";
import cors from "cors";
import express, { type NextFunction, type Request, type RequestHandler, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import { createClient, type User } from "@supabase/supabase-js";
import sanitizeHtml from "sanitize-html";

const port = Number(process.env.PORT || 4000);
const supabaseUrl = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const anonKey = process.env.SUPABASE_ANON_KEY;
const mediaBucket = "luma-media";
const archiveBucket = "luma-archives";
const avatarBucket = "berbagi-avatars";
const maxFileSize = 50 * 1024 * 1024;
const maxAvatarSize = 5 * 1024 * 1024;
const maxWritingContentLength = 100_000;
const writingFonts = new Set(["Georgia", "Arial", "Verdana", "Times New Roman"]);
const writingColumns = "id, title, content_html, theme_color, text_color, font_family, font_size, creator_id, creator_name, created_at, updated_at";
const extensionByType = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
  ["video/mp4", "mp4"],
  ["video/quicktime", "mov"],
  ["video/webm", "webm"],
]);
const typeByExtension = new Map([...extensionByType].map(([type, extension]) => [extension, type]));
typeByExtension.set("jpeg", "image/jpeg");
const archiveMediaTypeFromUrl = (rawUrl: string) => {
  try {
    const parsed = new URL(rawUrl);
    const extension = parsed.pathname.split(".").pop()?.toLowerCase() || "";
    return typeByExtension.get(extension) || null;
  } catch {
    return null;
  }
};
const authEmailDomain = "accounts.luma.invalid";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const avatarExtensionByType = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
]);

if (!supabaseUrl || !serviceRoleKey || !anonKey) {
  throw new Error("SUPABASE_URL, SUPABASE_ANON_KEY, and SUPABASE_SERVICE_ROLE_KEY must be configured in backend/.env");
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const authClient = createClient(supabaseUrl, anonKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const app = express();
const allowedOrigins = new Set(
  (process.env.FRONTEND_URL || "http://localhost:3000").split(",").map((origin) => origin.trim()).filter(Boolean),
);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxFileSize, files: 1 },
  fileFilter: (_request, file, callback) => {
    if (!extensionByType.has(file.mimetype)) {
      callback(new Error("Format tidak didukung. Gunakan JPG, PNG, WEBP, GIF, MP4, MOV, atau WEBM."));
      return;
    }
    callback(null, true);
  },
});
const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxAvatarSize, files: 1 },
  fileFilter: (_request, file, callback) => {
    if (!avatarExtensionByType.has(file.mimetype)) {
      callback(new Error("Foto profil harus berupa JPG, PNG, WEBP, atau GIF."));
      return;
    }
    callback(null, true);
  },
});

type AppResponse = Response;
type PinRow = {
  id: string;
  title: string;
  description: string;
  category: string | null;
  category_id: string | null;
  media_path: string;
  media_type: string;
  uploader_id: string | null;
  uploader_name: string;
  created_at: string;
};
type ArchiveRow = {
  id: string;
  title: string;
  description: string;
  event_date: string;
  media_path: string | null;
  media_type: string | null;
  source_url: string | null;
  creator_id: string;
  creator_name: string;
  created_at: string;
};
type WritingRow = {
  id: string;
  title: string;
  content_html: string;
  theme_color: string;
  text_color: string;
  font_family: string;
  font_size: number;
  creator_id: string;
  creator_name: string;
  created_at: string;
  updated_at: string;
};
type ProfileRow = {
  user_id: string;
  username: string;
  display_name: string;
  avatar_path: string | null;
};
type RelationshipRow = {
  id: string;
  requester_id: string;
  addressee_id: string;
  relationship_type: "Teman" | "Sahabat" | "Pasangan";
  status: "pending" | "accepted" | "declined";
  created_at: string;
};
type MessageRow = {
  id: string;
  relationship_id: string;
  sender_id: string;
  recipient_id: string;
  content: string;
  shared_item_type: "pin" | "writing" | "archive" | null;
  shared_item_id: string | null;
  created_at: string;
};

app.use(cors({
  origin: (origin, callback) => {
    const localDevOrigin = process.env.NODE_ENV !== "production" &&
      /^https?:\/\/(localhost|127\.0\.0\.1):30\d{2}$/.test(origin || "");
    if (!origin || allowedOrigins.has(origin) || localDevOrigin) {
      callback(null, true);
      return;
    }
    callback(new Error("Origin is not allowed by the API CORS policy."));
  },
}));
app.use(express.json({ limit: "1mb" }));

function currentUser(response: AppResponse): User {
  return response.locals.user as User;
}

function isAdmin(user: User): boolean {
  return user.app_metadata?.role === "admin";
}

function canManagePin(user: User, pin: Pick<PinRow, "uploader_id">): boolean {
  return isAdmin(user) || pin.uploader_id === user.id;
}

function canManageWriting(user: User, writing: Pick<WritingRow, "creator_id">): boolean {
  return isAdmin(user) || writing.creator_id === user.id;
}

function sanitizeWritingContent(content: string): string {
  const color = [/^#[0-9a-f]{3,8}$/i, /^rgba?\(\s*[\d.,% ]+\)$/i];
  return sanitizeHtml(content, {
    allowedTags: ["a", "b", "blockquote", "br", "div", "em", "h1", "h2", "h3", "i", "li", "ol", "p", "span", "strong", "u", "ul"],
    allowedAttributes: {
      a: ["href"],
      blockquote: ["style"],
      div: ["style"],
      h1: ["style"],
      h2: ["style"],
      h3: ["style"],
      p: ["style"],
      span: ["style"],
    },
    allowedStyles: {
      "*": {
        color,
        "background-color": color,
        "text-align": [/^(left|center|right|justify)$/],
        "font-size": [/^\d+(?:\.\d+)?(?:px|em|rem|%)$/],
      },
    },
    allowedSchemes: ["http", "https", "mailto"],
  });
}

function creatorName(user: User): string {
  const displayName = user.user_metadata?.display_name;
  return typeof displayName === "string" && displayName.trim()
    ? displayName.trim().slice(0, 60)
    : typeof user.user_metadata?.username === "string" ? user.user_metadata.username : "Pengguna Berbagi";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Terjadi kesalahan pada server.";
}

const requireAuth: RequestHandler = async (request, response, next) => {
  try {
    const authorization = request.headers.authorization;
    const token = authorization?.startsWith("Bearer ") ? authorization.slice(7) : "";
    if (!token) {
      response.status(401).json({ error: "Silakan login untuk melanjutkan." });
      return;
    }

    const { data, error } = await supabase.auth.getUser(token);
    if (error || !data.user) {
      response.status(401).json({ error: "Sesi login tidak valid. Silakan login kembali." });
      return;
    }
    response.locals.user = data.user;
    next();
  } catch (error) {
    next(error);
  }
};

const registerRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Terlalu banyak percobaan daftar. Coba lagi dalam 15 menit." },
});

function authEmailForUsername(username: string): string {
  return `${username}@${authEmailDomain}`;
}

const requireAdmin: RequestHandler = (request, response, next) => {
  if (!isAdmin(currentUser(response))) {
    response.status(403).json({ error: "Fitur ini hanya tersedia untuk admin." });
    return;
  }
  next();
};

const parseMedia: RequestHandler = (request, response, next) => {
  upload.single("media")(request, response, (error) => {
    if (error) {
      if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
        response.status(413).json({ error: "Ukuran file maksimal 50 MB." });
        return;
      }
      response.status(400).json({ error: errorMessage(error) });
      return;
    }
    next();
  });
};

const parseAvatar: RequestHandler = (request, response, next) => {
  avatarUpload.single("avatar")(request, response, (error) => {
    if (error) {
      if (error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE") {
        response.status(413).json({ error: "Ukuran foto profil maksimal 5 MB." });
        return;
      }
      response.status(400).json({ error: errorMessage(error) });
      return;
    }
    next();
  });
};

async function presentProfile(row: ProfileRow) {
  let avatarUrl: string | null = null;
  if (row.avatar_path) {
    const { data, error } = await supabase.storage.from(avatarBucket).createSignedUrl(row.avatar_path, 3600);
    if (error) throw new Error(`Foto profil tidak dapat dimuat: ${error.message}`);
    avatarUrl = data.signedUrl;
  }
  return {
    userId: row.user_id,
    username: row.username,
    displayName: row.display_name,
    avatarUrl,
  };
}

async function presentPins(rows: PinRow[]) {
  if (!rows.length) return [];
  const categoryIds = [...new Set(rows.flatMap((row) => row.category_id ? [row.category_id] : []))];
  const categoryResult = categoryIds.length
    ? await supabase.from("categories").select("id, name").in("id", categoryIds)
    : { data: [], error: null };
  if (categoryResult.error) throw new Error(categoryResult.error.message);
  const categoryNames = new Map((categoryResult.data || []).map((category) => [category.id, category.name]));

  return Promise.all(rows.map(async (row) => {
    const { data, error } = await supabase.storage.from(mediaBucket).createSignedUrl(row.media_path, 3600);
    if (error) throw new Error(`Could not create media link: ${error.message}`);
    return {
      id: row.id,
      title: row.title,
      description: row.description || "",
      categoryId: row.category_id,
      category: (row.category_id && categoryNames.get(row.category_id)) || row.category || "Umum",
      creator: row.uploader_name,
      creatorId: row.uploader_id,
      initials: row.uploader_name.slice(0, 2).toUpperCase(),
      image: data.signedUrl,
      mediaType: row.media_type,
      isVideo: row.media_type.startsWith("video/"),
      createdAt: row.created_at,
      height: 300,
    };
  }));
}

async function presentArchives(rows: ArchiveRow[]) {
  return Promise.all(rows.map(async (row) => {
    let mediaUrl: string | null = null;
    if (row.media_path) {
      const { data, error } = await supabase.storage.from(archiveBucket).createSignedUrl(row.media_path, 3600);
      if (error) throw new Error(`Could not create archive link: ${error.message}`);
      mediaUrl = data.signedUrl;
    } else if (row.source_url) {
      const sourceType = row.media_type?.startsWith("image/") || row.media_type?.startsWith("video/")
        ? row.media_type
        : archiveMediaTypeFromUrl(row.source_url);
      if (sourceType) mediaUrl = row.source_url;
    }
    const isWebPreview = !row.media_path && !mediaUrl && !!row.source_url;
    const isVideo = row.media_type?.startsWith("video/") || (mediaUrl ? /\.(mp4|mov|webm)(?:$|[?#])/i.test(mediaUrl) : false);
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      eventDate: row.event_date,
      creator: row.creator_name,
      creatorId: row.creator_id,
      mediaUrl,
      sourceUrl: row.source_url,
      mediaType: row.media_type,
      isVideo,
      isWebPreview,
      createdAt: row.created_at,
    };
  }));
}

function presentWritings(rows: WritingRow[]) {
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    content: sanitizeWritingContent(row.content_html),
    themeColor: row.theme_color,
    textColor: row.text_color,
    fontFamily: row.font_family,
    fontSize: row.font_size,
    creator: row.creator_name,
    creatorId: row.creator_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

type WritingDraft = {
  title: string;
  contentHtml: string;
  themeColor: string;
  textColor: string;
  fontFamily: string;
  fontSize: number;
};

function parseWritingDraft(body: unknown): { draft: WritingDraft } | { error: string; status: number } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Data tulisan tidak valid.", status: 400 };
  }
  const input = body as Record<string, unknown>;
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const rawContent = typeof input.content === "string" ? input.content : "";
  if (rawContent.length > maxWritingContentLength) {
    return { error: "Isi tulisan terlalu panjang (maksimal 100.000 karakter).", status: 413 };
  }
  const contentHtml = sanitizeWritingContent(rawContent);
  const plainContent = contentHtml.replace(/<[^>]*>/g, " ").replace(/&nbsp;/gi, " ").replace(/\s+/g, " ").trim();
  const themeColor = typeof input.themeColor === "string" ? input.themeColor : "";
  const textColor = typeof input.textColor === "string" ? input.textColor : "";
  const fontFamily = typeof input.fontFamily === "string" ? input.fontFamily : "";
  const fontSize = input.fontSize;

  if (!title || title.length > 120 || !plainContent) {
    return { error: "Judul maksimal 120 karakter dan isi tulisan wajib diisi.", status: 400 };
  }
  if (!/^#[0-9a-f]{6}$/i.test(themeColor) || !/^#[0-9a-f]{6}$/i.test(textColor)) {
    return { error: "Warna tulisan tidak valid.", status: 400 };
  }
  if (!writingFonts.has(fontFamily) || typeof fontSize !== "number" || !Number.isInteger(fontSize) || fontSize < 14 || fontSize > 30) {
    return { error: "Pilihan font atau ukuran tulisan tidak valid.", status: 400 };
  }
  return { draft: { title, contentHtml, themeColor, textColor, fontFamily, fontSize } };
}

app.get("/api/health", (_request, response) => {
  response.json({ status: "ok" });
});
const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Terlalu banyak percobaan masuk. Coba lagi dalam 15 menit." },
});

app.post("/api/auth/login", loginRateLimit, async (request, response, next) => {
  try {
    const username = typeof request.body.username === "string" ? request.body.username.trim().toLowerCase() : "";
    const password = typeof request.body.password === "string" ? request.body.password : "";
    if (!/^[a-z0-9._-]{3,24}$/.test(username) || !password) {
      response.status(400).json({ error: "Username harus 3–24 karakter (huruf, angka, titik, garis bawah, atau strip)." });
      return;
    }

    const { data, error } = await authClient.auth.signInWithPassword({
      email: authEmailForUsername(username),
      password,
    });
    if (error || !data.session || !data.user) {
      response.status(401).json({ error: "Username atau password salah." });
      return;
    }

    response.json({
      session: { access_token: data.session.access_token, refresh_token: data.session.refresh_token },
      user: {
        id: data.user.id,
        username: data.user.user_metadata?.username || username,
        displayName: data.user.user_metadata?.display_name || username,
        role: data.user.app_metadata?.role === "admin" ? "admin" : "user",
      },
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/auth/register", registerRateLimit, parseAvatar, async (request, response, next) => {
  try {
    const username = typeof request.body.username === "string" ? request.body.username.trim().toLowerCase() : "";
    const password = typeof request.body.password === "string" ? request.body.password : "";
    const displayName = typeof request.body.displayName === "string" ? request.body.displayName.trim() : "";
    const requestedRole = request.body.role === "admin" ? "admin" : "user";
    const avatar = request.file;

    if (!/^[a-z0-9._-]{3,24}$/.test(username) || password.length < 8 || !displayName || displayName.length > 60) {
      response.status(400).json({ error: "Username (3–24 karakter), nama, dan password minimal 8 karakter wajib diisi." });
      return;
    }

    const { data, error } = await supabase.auth.admin.createUser({
      email: authEmailForUsername(username),
      password,
      email_confirm: true,
      user_metadata: { username, display_name: displayName },
      app_metadata: { role: requestedRole },
    });
    if (error || !data.user) {
      const usernameTaken = error?.code === "email_exists" || error?.message.toLowerCase().includes("already");
      response.status(usernameTaken ? 409 : 400).json({
        error: usernameTaken ? "Username sudah digunakan." : error?.message || "Akun tidak dapat dibuat.",
      });
      return;
    }

    let avatarPath: string | null = null;
    if (avatar) {
      const extension = avatarExtensionByType.get(avatar.mimetype);
      if (!extension) {
        await supabase.auth.admin.deleteUser(data.user.id);
        response.status(400).json({ error: "Format foto profil tidak didukung." });
        return;
      }
      avatarPath = `${data.user.id}/${randomUUID()}.${extension}`;
      const { error: storageError } = await supabase.storage.from(avatarBucket).upload(avatarPath, avatar.buffer, {
        contentType: avatar.mimetype,
        cacheControl: "3600",
        upsert: false,
      });
      if (storageError) {
        const { error: deleteUserError } = await supabase.auth.admin.deleteUser(data.user.id);
        if (deleteUserError) console.error("Could not clean up account after avatar upload failed:", deleteUserError.message);
        response.status(502).json({ error: `Foto profil gagal disimpan: ${storageError.message}` });
        return;
      }
    }

    const { error: profileError } = await supabase.from("profiles").insert({
      user_id: data.user.id,
      username,
      display_name: displayName,
      avatar_path: avatarPath,
    });
    if (profileError) {
      if (avatarPath) {
        const { error: cleanupError } = await supabase.storage.from(avatarBucket).remove([avatarPath]);
        if (cleanupError) console.error("Could not clean up unlinked avatar:", cleanupError.message);
      }
      const { error: deleteUserError } = await supabase.auth.admin.deleteUser(data.user.id);
      if (deleteUserError) console.error("Could not clean up account after profile creation failed:", deleteUserError.message);
      response.status(profileError.code === "23505" ? 409 : 502).json({
        error: profileError.code === "23505" ? "Username sudah digunakan." : `Profil gagal disimpan: ${profileError.message}`,
      });
      return;
    }
    response.status(201).json({ user: { id: data.user.id, username, displayName, role: requestedRole } });
  } catch (error) {
    next(error);
  }
});

app.use("/api", requireAuth);

app.get("/api/dashboard", async (_request, response, next) => {
  try {
    const [{ data: counts, error: countError }, { data: categories, error: categoryError }] = await Promise.all([
      supabase.rpc("get_user_content_counts"),
      supabase.from("categories").select("id, name, slug").order("name"),
    ]);
    if (countError) {
      console.error("Could not load dashboard contribution counts:", countError.message);
      response.status(503).json({ error: "Ringkasan belum tersedia. Terapkan skema database terbaru sesuai panduan setup." });
      return;
    }
    if (categoryError) throw new Error(categoryError.message);
    response.json({
      users: (counts || []).map((row: {
        user_id: string;
        display_name: string;
        image_count: number;
        video_count: number;
        writing_count: number;
        archive_count: number;
      }) => ({
        userId: row.user_id,
        displayName: row.display_name,
        images: Number(row.image_count),
        videos: Number(row.video_count),
        writings: Number(row.writing_count),
        archives: Number(row.archive_count),
      })),
      categories: categories || [],
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/profile", async (_request, response, next) => {
  try {
    const user = currentUser(response);
    const { data, error } = await supabase.from("profiles")
      .select("user_id, username, display_name, avatar_path")
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) {
      response.status(404).json({ error: "Profil tidak ditemukan. Jalankan schema platform terbaru." });
      return;
    }
    response.json({ profile: await presentProfile(data as ProfileRow), role: isAdmin(user) ? "admin" : "user" });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/profile", parseAvatar, async (request, response, next) => {
  const user = currentUser(response);
  const displayName = typeof request.body.displayName === "string" ? request.body.displayName.trim() : "";
  const avatar = request.file;
  if ((displayName && displayName.length > 60) || (!displayName && !avatar)) {
    response.status(400).json({ error: "Nama maksimal 60 karakter dan foto profil harus berupa gambar." });
    return;
  }

  try {
    const { data: existing, error: findError } = await supabase.from("profiles")
      .select("user_id, username, display_name, avatar_path")
      .eq("user_id", user.id)
      .maybeSingle();
    if (findError) throw new Error(findError.message);
    if (!existing) {
      response.status(404).json({ error: "Profil tidak ditemukan. Jalankan schema platform terbaru." });
      return;
    }

    const nextDisplayName = displayName || existing.display_name;
    let nextAvatarPath: string | null = existing.avatar_path;
    if (avatar) {
      const extension = avatarExtensionByType.get(avatar.mimetype);
      if (!extension) {
        response.status(400).json({ error: "Format foto profil tidak didukung." });
        return;
      }
      nextAvatarPath = `${user.id}/${randomUUID()}.${extension}`;
      const { error: uploadError } = await supabase.storage.from(avatarBucket).upload(nextAvatarPath, avatar.buffer, {
        contentType: avatar.mimetype,
        cacheControl: "3600",
        upsert: false,
      });
      if (uploadError) {
        response.status(502).json({ error: `Foto profil gagal disimpan: ${uploadError.message}` });
        return;
      }
    }

    const { error: authUpdateError } = await supabase.auth.admin.updateUserById(user.id, {
      user_metadata: { ...user.user_metadata, display_name: nextDisplayName },
    });
    if (authUpdateError) {
      if (avatar && nextAvatarPath) {
        const { error: cleanupError } = await supabase.storage.from(avatarBucket).remove([nextAvatarPath]);
        if (cleanupError) console.error("Could not clean up avatar after account update failed:", cleanupError.message);
      }
      response.status(502).json({ error: `Nama profil gagal diperbarui: ${authUpdateError.message}` });
      return;
    }

    const { data: updated, error: profileUpdateError } = await supabase.from("profiles")
      .update({ display_name: nextDisplayName, avatar_path: nextAvatarPath, updated_at: new Date().toISOString() })
      .eq("user_id", user.id)
      .select("user_id, username, display_name, avatar_path")
      .single();
    if (profileUpdateError || !updated) {
      const { error: rollbackError } = await supabase.auth.admin.updateUserById(user.id, {
        user_metadata: user.user_metadata,
      });
      if (rollbackError) console.error("Could not restore account metadata after profile update failed:", rollbackError.message);
      if (avatar && nextAvatarPath) {
        const { error: cleanupError } = await supabase.storage.from(avatarBucket).remove([nextAvatarPath]);
        if (cleanupError) console.error("Could not clean up unlinked avatar:", cleanupError.message);
      }
      response.status(502).json({ error: profileUpdateError?.message || "Profil gagal diperbarui." });
      return;
    }

    const syncResults = displayName ? await Promise.all([
      supabase.from("pins").update({ uploader_name: nextDisplayName }).eq("uploader_id", user.id),
      supabase.from("writings").update({ creator_name: nextDisplayName }).eq("creator_id", user.id),
      supabase.from("event_archives").update({ creator_name: nextDisplayName }).eq("creator_id", user.id),
    ]) : [];
    const syncError = syncResults.find((result) => result.error)?.error;
    if (syncError) console.error("Could not update creator names after profile change:", syncError.message);

    if (avatar && existing.avatar_path) {
      const { error: cleanupError } = await supabase.storage.from(avatarBucket).remove([existing.avatar_path]);
      if (cleanupError) console.error("Could not remove previous avatar:", cleanupError.message);
    }
    response.json({
      profile: await presentProfile(updated as ProfileRow),
      warning: syncError ? "Profil tersimpan, tetapi sebagian nama pada unggahan lama belum diperbarui." : undefined,
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/users", async (request, response, next) => {
  try {
    const user = currentUser(response);
    const query = typeof request.query.q === "string" ? request.query.q.trim().toLowerCase() : "";
    if (!/^[a-z0-9._-]{1,24}$/.test(query)) {
      response.status(400).json({ error: "Cari pengguna menggunakan username (huruf, angka, titik, garis bawah, atau strip)." });
      return;
    }
    const { data, error } = await supabase.from("profiles")
      .select("user_id, username, display_name, avatar_path")
      .ilike("username", `%${query}%`)
      .neq("user_id", user.id)
      .order("username")
      .limit(8);
    if (error) throw new Error(error.message);
    response.json({ users: await Promise.all((data || []).map((row) => presentProfile(row as ProfileRow))) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/users/:id", async (request, response, next) => {
  try {
    if (!uuidPattern.test(request.params.id)) {
      response.status(400).json({ error: "Identitas pengguna tidak valid." });
      return;
    }
    const { data, error } = await supabase.from("profiles")
      .select("user_id, username, display_name, avatar_path")
      .eq("user_id", request.params.id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) {
      response.status(404).json({ error: "Pengguna tidak ditemukan." });
      return;
    }
    response.json({ profile: await presentProfile(data as ProfileRow) });
  } catch (error) {
    next(error);
  }
});

app.get("/api/relationships", async (_request, response, next) => {
  try {
    const user = currentUser(response);
    const { data, error } = await supabase.from("relationships")
      .select("id, requester_id, addressee_id, relationship_type, status, created_at")
      .or(`requester_id.eq.${user.id},addressee_id.eq.${user.id}`)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    const rows = (data || []) as RelationshipRow[];
    const otherIds = [...new Set(rows.map((row) => row.requester_id === user.id ? row.addressee_id : row.requester_id))];
    const { data: profiles, error: profileError } = otherIds.length
      ? await supabase.from("profiles").select("user_id, username, display_name, avatar_path").in("user_id", otherIds)
      : { data: [], error: null };
    if (profileError) throw new Error(profileError.message);
    const publicProfiles = await Promise.all((profiles || []).map((profile) => presentProfile(profile as ProfileRow)));
    const profileById = new Map(publicProfiles.map((profile) => [profile.userId, profile]));
    const mapped = rows.map((row) => ({
      id: row.id,
      type: row.relationship_type,
      status: row.status,
      createdAt: row.created_at,
      isRequester: row.requester_id === user.id,
      user: profileById.get(row.requester_id === user.id ? row.addressee_id : row.requester_id),
    })).filter((relationship) => relationship.user);
    response.json({
      connections: mapped.filter((relationship) => relationship.status === "accepted"),
      incoming: mapped.filter((relationship) => relationship.status === "pending" && !relationship.isRequester),
      outgoing: mapped.filter((relationship) => relationship.status === "pending" && relationship.isRequester),
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/relationships/unread-count", async (_request, response, next) => {
  try {
    const { count, error } = await supabase.from("direct_messages")
      .select("id", { count: "exact", head: true })
      .eq("recipient_id", currentUser(response).id)
      .is("read_at", null);
    if (error) throw new Error(error.message);
    response.json({ count: count || 0 });
  } catch (error) {
    next(error);
  }
});

app.post("/api/relationships", async (request, response, next) => {
  try {
    const user = currentUser(response);
    const targetUserId = typeof request.body.targetUserId === "string" ? request.body.targetUserId : "";
    const username = typeof request.body.username === "string" ? request.body.username.trim().toLowerCase() : "";
    const relationshipType = request.body.type;
    if (!["Teman", "Sahabat", "Pasangan"].includes(relationshipType)) {
      response.status(400).json({ error: "Pilih jenis hubungan Teman, Sahabat, atau Pasangan." });
      return;
    }
    if (targetUserId && !uuidPattern.test(targetUserId)) {
      response.status(400).json({ error: "Identitas pengguna tidak valid." });
      return;
    }

    let target: { user_id: string } | null = null;
    if (targetUserId) {
      const { data, error } = await supabase.from("profiles").select("user_id").eq("user_id", targetUserId).maybeSingle();
      if (error) throw new Error(error.message);
      target = data;
    } else if (/^[a-z0-9._-]{3,24}$/.test(username)) {
      const { data, error } = await supabase.from("profiles").select("user_id").eq("username", username).maybeSingle();
      if (error) throw new Error(error.message);
      target = data;
    }
    if (!target) {
      response.status(404).json({ error: "Pengguna tidak ditemukan." });
      return;
    }
    if (target.user_id === user.id) {
      response.status(400).json({ error: "Kamu tidak dapat mengirim permintaan ke diri sendiri." });
      return;
    }

    const { data: direct, error: directError } = await supabase.from("relationships")
      .select("id, status")
      .eq("requester_id", user.id)
      .eq("addressee_id", target.user_id)
      .maybeSingle();
    if (directError) throw new Error(directError.message);
    const { data: reverse, error: reverseError } = await supabase.from("relationships")
      .select("id, status")
      .eq("requester_id", target.user_id)
      .eq("addressee_id", user.id)
      .maybeSingle();
    if (reverseError) throw new Error(reverseError.message);
    if (direct && direct.status !== "declined" || reverse && reverse.status !== "declined") {
      response.status(409).json({ error: "Permintaan atau hubungan dengan pengguna ini sudah ada." });
      return;
    }
    if (direct?.status === "declined") {
      const { data, error } = await supabase.from("relationships")
        .update({ relationship_type: relationshipType, status: "pending", created_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq("id", direct.id)
        .select("id, requester_id, addressee_id, relationship_type, status, created_at")
        .single();
      if (error) throw new Error(error.message);
      response.status(201).json({ relationship: data });
      return;
    }
    if (reverse?.status === "declined") {
      const { error } = await supabase.from("relationships").delete().eq("id", reverse.id);
      if (error) throw new Error(error.message);
    }
    const { data, error } = await supabase.from("relationships").insert({
      requester_id: user.id,
      addressee_id: target.user_id,
      relationship_type: relationshipType,
      status: "pending",
    }).select("id, requester_id, addressee_id, relationship_type, status, created_at").single();
    if (error) {
      response.status(error.code === "23505" ? 409 : 502).json({ error: error.code === "23505" ? "Permintaan sudah dikirim." : error.message });
      return;
    }
    response.status(201).json({ relationship: data });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/relationships/:id", async (request, response, next) => {
  try {
    if (!uuidPattern.test(request.params.id)) {
      response.status(400).json({ error: "Identitas hubungan tidak valid." });
      return;
    }
    const user = currentUser(response);
    const status = request.body.status;
    if (status !== "accepted" && status !== "declined") {
      response.status(400).json({ error: "Status permintaan tidak valid." });
      return;
    }
    const { data: existing, error: findError } = await supabase.from("relationships")
      .select("id, addressee_id, status")
      .eq("id", request.params.id)
      .maybeSingle();
    if (findError) throw new Error(findError.message);
    if (!existing) {
      response.status(404).json({ error: "Permintaan pertemanan tidak ditemukan." });
      return;
    }
    if (existing.addressee_id !== user.id || existing.status !== "pending") {
      response.status(403).json({ error: "Hanya penerima yang dapat menjawab permintaan ini." });
      return;
    }
    const { data, error } = await supabase.from("relationships")
      .update({ status, updated_at: new Date().toISOString() })
      .eq("id", request.params.id)
      .select("id, requester_id, addressee_id, relationship_type, status, created_at")
      .single();
    if (error) throw new Error(error.message);
    response.json({ relationship: data });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/relationships/:id", async (request, response, next) => {
  try {
    if (!uuidPattern.test(request.params.id)) {
      response.status(400).json({ error: "Identitas hubungan tidak valid." });
      return;
    }
    const user = currentUser(response);
    const { data: existing, error: findError } = await supabase.from("relationships")
      .select("id, requester_id, addressee_id")
      .eq("id", request.params.id)
      .maybeSingle();
    if (findError) throw new Error(findError.message);
    if (!existing) {
      response.status(404).json({ error: "Hubungan tidak ditemukan." });
      return;
    }
    if (existing.requester_id !== user.id && existing.addressee_id !== user.id) {
      response.status(403).json({ error: "Kamu tidak memiliki akses ke hubungan ini." });
      return;
    }
    const { error } = await supabase.from("relationships").delete().eq("id", request.params.id);
    if (error) throw new Error(error.message);
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});

async function getAcceptedRelationship(id: string, userId: string): Promise<{ relationship: RelationshipRow; otherUserId: string } | null> {
  const { data, error } = await supabase.from("relationships")
    .select("id, requester_id, addressee_id, relationship_type, status, created_at")
    .eq("id", id)
    .eq("status", "accepted")
    .maybeSingle();
  if (error) throw new Error(error.message);
  const relationship = data as RelationshipRow | null;
  if (!relationship || (relationship.requester_id !== userId && relationship.addressee_id !== userId)) return null;
  return {
    relationship,
    otherUserId: relationship.requester_id === userId ? relationship.addressee_id : relationship.requester_id,
  };
}

async function presentMessages(rows: MessageRow[]) {
  const pinIds = [...new Set(rows.flatMap((row) => row.shared_item_type === "pin" && row.shared_item_id ? [row.shared_item_id] : []))];
  const writingIds = [...new Set(rows.flatMap((row) => row.shared_item_type === "writing" && row.shared_item_id ? [row.shared_item_id] : []))];
  const archiveIds = [...new Set(rows.flatMap((row) => row.shared_item_type === "archive" && row.shared_item_id ? [row.shared_item_id] : []))];
  const [pins, writings, archives] = await Promise.all([
    pinIds.length ? supabase.from("pins").select("id, title, media_path, media_type").in("id", pinIds) : Promise.resolve({ data: [], error: null }),
    writingIds.length ? supabase.from("writings").select("id, title").in("id", writingIds) : Promise.resolve({ data: [], error: null }),
    archiveIds.length ? supabase.from("event_archives").select("id, title, media_path, media_type, source_url").in("id", archiveIds) : Promise.resolve({ data: [], error: null }),
  ]);
  if (pins.error || writings.error || archives.error) throw new Error(pins.error?.message || writings.error?.message || archives.error?.message);

  const pinItems = await Promise.all((pins.data || []).map(async (item) => {
    const { data, error } = await supabase.storage.from(mediaBucket).createSignedUrl(item.media_path, 3600);
    if (error) throw new Error(`Media yang dibagikan tidak dapat dimuat: ${error.message}`);
    return [item.id, { type: "pin", id: item.id, title: item.title, previewUrl: data.signedUrl, isVideo: item.media_type.startsWith("video/"), isWebPreview: false }] as const;
  }));
  const archiveItems = await Promise.all((archives.data || []).map(async (item) => {
    let previewUrl: string | null = null;
    if (item.media_path) {
      const { data, error } = await supabase.storage.from(archiveBucket).createSignedUrl(item.media_path, 3600);
      if (error) throw new Error(`Berkas yang dibagikan tidak dapat dimuat: ${error.message}`);
      previewUrl = data.signedUrl;
    } else if (item.source_url) {
      const sourceType = item.media_type?.startsWith("image/") || item.media_type?.startsWith("video/")
        ? item.media_type
        : archiveMediaTypeFromUrl(item.source_url);
      if (sourceType) previewUrl = item.source_url;
    }
    const isVideo = item.media_type?.startsWith("video/") || (previewUrl ? /\.(mp4|mov|webm)(?:$|[?#])/i.test(previewUrl) : false);
    return [item.id, { type: "archive", id: item.id, title: item.title, previewUrl, isVideo, isWebPreview: !previewUrl && !!item.source_url }] as const;
  }));
  const itemById = new Map<string, { type: string; id: string; title: string; previewUrl: string | null; isVideo: boolean; isWebPreview: boolean }>([
    ...pinItems,
    ...(writings.data || []).map((item) => [item.id, { type: "writing", id: item.id, title: item.title, previewUrl: null, isVideo: false, isWebPreview: false }] as const),
    ...archiveItems,
  ]);
  return rows.map((row) => ({
    id: row.id,
    senderId: row.sender_id,
    recipientId: row.recipient_id,
    content: row.content,
    createdAt: row.created_at,
    sharedItem: row.shared_item_type && row.shared_item_id
      ? itemById.get(row.shared_item_id) || { type: row.shared_item_type, id: row.shared_item_id, title: "Konten sudah tidak tersedia", previewUrl: null, isVideo: false, isWebPreview: false }
      : null,
  }));
}

app.get("/api/relationships/:id/messages", async (request, response, next) => {
  try {
    if (!uuidPattern.test(request.params.id)) {
      response.status(400).json({ error: "Identitas percakapan tidak valid." });
      return;
    }
    const user = currentUser(response);
    const accepted = await getAcceptedRelationship(request.params.id, user.id);
    if (!accepted) {
      response.status(403).json({ error: "Pesan hanya tersedia untuk hubungan yang sudah diterima." });
      return;
    }
    const { error: readError } = await supabase.from("direct_messages")
      .update({ read_at: new Date().toISOString() })
      .eq("relationship_id", request.params.id)
      .eq("recipient_id", user.id)
      .is("read_at", null);
    if (readError) throw new Error(readError.message);
    const { data, error } = await supabase.from("direct_messages")
      .select("id, relationship_id, sender_id, recipient_id, content, shared_item_type, shared_item_id, created_at")
      .eq("relationship_id", request.params.id)
      .order("created_at", { ascending: true })
      .limit(100);
    if (error) throw new Error(error.message);
    response.json({ messages: await presentMessages((data || []) as MessageRow[]) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/relationships/:id/messages", async (request, response, next) => {
  try {
    if (!uuidPattern.test(request.params.id)) {
      response.status(400).json({ error: "Identitas percakapan tidak valid." });
      return;
    }
    const user = currentUser(response);
    const accepted = await getAcceptedRelationship(request.params.id, user.id);
    if (!accepted) {
      response.status(403).json({ error: "Pesan hanya tersedia untuk hubungan yang sudah diterima." });
      return;
    }
    const content = typeof request.body.content === "string" ? request.body.content.trim() : "";
    const shared = request.body.sharedItem && typeof request.body.sharedItem === "object" ? request.body.sharedItem as Record<string, unknown> : null;
    const sharedType = shared?.type;
    const sharedId = typeof shared?.id === "string" ? shared.id : "";
    if (content.length > 2000) {
      response.status(400).json({ error: "Pesan maksimal 2000 karakter." });
      return;
    }
    if (!content && !sharedId) {
      response.status(400).json({ error: "Isi pesan atau pilih konten untuk dibagikan." });
      return;
    }
    if (sharedId && !["pin", "writing", "archive"].includes(String(sharedType))) {
      response.status(400).json({ error: "Jenis konten yang dibagikan tidak valid." });
      return;
    }
    if (sharedId && !uuidPattern.test(sharedId)) {
      response.status(400).json({ error: "Identitas konten yang dibagikan tidak valid." });
      return;
    }
    if (sharedId) {
      const table = sharedType === "pin" ? "pins" : sharedType === "writing" ? "writings" : "event_archives";
      const { data: item, error: itemError } = await supabase.from(table).select("id").eq("id", sharedId).maybeSingle();
      if (itemError) throw new Error(itemError.message);
      if (!item) {
        response.status(404).json({ error: "Konten yang dipilih tidak lagi tersedia." });
        return;
      }
    }

    const { data, error } = await supabase.from("direct_messages").insert({
      relationship_id: request.params.id,
      sender_id: user.id,
      recipient_id: accepted.otherUserId,
      content,
      shared_item_type: sharedId ? sharedType : null,
      shared_item_id: sharedId || null,
    }).select("id, relationship_id, sender_id, recipient_id, content, shared_item_type, shared_item_id, created_at").single();
    if (error || !data) {
      response.status(502).json({ error: error?.message || "Pesan gagal dikirim." });
      return;
    }
    response.status(201).json({ message: (await presentMessages([data as MessageRow]))[0] });
  } catch (error) {
    next(error);
  }
});

app.get("/api/categories", async (_request, response, next) => {
  try {
    const { data, error } = await supabase.from("categories").select("id, name, slug").order("name");
    if (error) throw new Error(error.message);
    response.json({ categories: data || [] });
  } catch (error) {
    next(error);
  }
});

app.post("/api/categories", requireAdmin, async (request, response, next) => {
  try {
    const name = typeof request.body.name === "string" ? request.body.name.trim() : "";
    if (!name || name.length > 40) {
      response.status(400).json({ error: "Nama kategori wajib diisi (maksimal 40 karakter)." });
      return;
    }
    const slugBase = name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const slug = slugBase || `kategori-${randomUUID().slice(0, 8)}`;
    const { data, error } = await supabase.from("categories")
      .insert({ name, slug, created_by: currentUser(response).id })
      .select("id, name, slug")
      .single();
    if (error) {
      response.status(error.code === "23505" ? 409 : 400).json({
        error: error.code === "23505" ? "Kategori dengan nama serupa sudah ada." : error.message,
      });
      return;
    }
    response.status(201).json({ category: data });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/categories/:id", requireAdmin, async (request, response, next) => {
  try {
    const name = typeof request.body.name === "string" ? request.body.name.trim() : "";
    if (!name || name.length > 40) {
      response.status(400).json({ error: "Nama kategori wajib diisi (maksimal 40 karakter)." });
      return;
    }
    const slugBase = name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const slug = slugBase || `kategori-${randomUUID().slice(0, 8)}`;
    const { data, error } = await supabase.from("categories")
      .update({ name, slug })
      .eq("id", request.params.id)
      .select("id, name, slug")
      .single();
    if (error) {
      response.status(error.code === "23505" ? 409 : 400).json({ error: error.message });
      return;
    }
    response.json({ category: data });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/categories/:id", requireAdmin, async (request, response, next) => {
  try {
    const { error } = await supabase.from("categories").delete().eq("id", request.params.id);
    if (error) {
      response.status(409).json({ error: "Kategori masih dipakai gambar atau video, jadi belum dapat dihapus." });
      return;
    }
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.get("/api/pins", async (_request, response, next) => {
  try {
    const { data, error } = await supabase.from("pins")
      .select("id, title, description, category, category_id, media_path, media_type, uploader_id, uploader_name, created_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    response.json({ pins: await presentPins((data || []) as PinRow[]) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/pins", parseMedia, async (request, response, next) => {
  const user = currentUser(response);
  const file = request.file;
  const title = typeof request.body.title === "string" ? request.body.title.trim() : "";
  const description = typeof request.body.description === "string" ? request.body.description.trim() : "";
  const categoryId = typeof request.body.categoryId === "string" ? request.body.categoryId : "";

  if (!file) {
    response.status(400).json({ error: "Pilih foto atau video untuk diunggah." });
    return;
  }
  if (!title || title.length > 100 || description.length > 2000 || !categoryId) {
    response.status(400).json({ error: "Judul, kategori, dan deskripsi maksimal 2000 karakter wajib diisi." });
    return;
  }

  try {
    const { data: category, error: categoryError } = await supabase.from("categories")
      .select("id, name")
      .eq("id", categoryId)
      .single();
    if (categoryError || !category) {
      response.status(400).json({ error: "Pilih kategori yang tersedia." });
      return;
    }

    const extension = extensionByType.get(file.mimetype);
    if (!extension) {
      response.status(400).json({ error: "Format file tidak didukung." });
      return;
    }
    const mediaPath = `${user.id}/${new Date().toISOString().slice(0, 10)}/${randomUUID()}.${extension}`;
    const { error: storageError } = await supabase.storage.from(mediaBucket).upload(mediaPath, file.buffer, {
      contentType: file.mimetype,
      cacheControl: "3600",
      upsert: false,
    });
    if (storageError) {
      response.status(502).json({ error: `Media gagal disimpan: ${storageError.message}` });
      return;
    }

    const { data, error } = await supabase.from("pins").insert({
      title,
      description,
      category: category.name,
      category_id: category.id,
      media_path: mediaPath,
      media_type: file.mimetype,
      uploader_id: user.id,
      uploader_name: creatorName(user),
    }).select("id, title, description, category, category_id, media_path, media_type, uploader_id, uploader_name, created_at").single();

    if (error || !data) {
      const { error: cleanupError } = await supabase.storage.from(mediaBucket).remove([mediaPath]);
      if (cleanupError) console.error("Could not clean up unlinked upload:", cleanupError.message);
      console.error("Could not save pin:", { code: error?.code, message: error?.message, details: error?.details, hint: error?.hint });
      response.status(502).json({ error: error?.message || "Data gambar gagal disimpan.", code: error?.code });
      return;
    }

    response.status(201).json({ pin: (await presentPins([data as PinRow]))[0] });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/pins/:id", parseMedia, async (request, response, next) => {
  const user = currentUser(response);
  const file = request.file;
  const title = typeof request.body.title === "string" ? request.body.title.trim() : "";
  const description = typeof request.body.description === "string" ? request.body.description.trim() : "";
  const categoryId = typeof request.body.categoryId === "string" ? request.body.categoryId : "";

  if (!title || title.length > 100 || description.length > 2000 || !categoryId) {
    response.status(400).json({ error: "Judul, kategori, dan deskripsi maksimal 2000 karakter wajib diisi." });
    return;
  }

  try {
    const { data: existing, error: findError } = await supabase.from("pins")
      .select("id, media_path, media_type, uploader_id")
      .eq("id", request.params.id)
      .maybeSingle();
    if (findError) throw new Error(findError.message);
    if (!existing) {
      response.status(404).json({ error: "Gambar atau video tidak ditemukan." });
      return;
    }
    if (!canManagePin(user, existing)) {
      response.status(403).json({ error: "Hanya pembuat atau admin yang dapat mengubah media ini." });
      return;
    }

    const { data: category, error: categoryError } = await supabase.from("categories")
      .select("id, name")
      .eq("id", categoryId)
      .maybeSingle();
    if (categoryError) throw new Error(categoryError.message);
    if (!category) {
      response.status(400).json({ error: "Pilih kategori yang tersedia." });
      return;
    }

    let newMediaPath: string | null = null;
    if (file) {
      const extension = extensionByType.get(file.mimetype);
      if (!extension) {
        response.status(400).json({ error: "Format file tidak didukung." });
        return;
      }
      const mediaOwnerId = existing.uploader_id || user.id;
      newMediaPath = `${mediaOwnerId}/${new Date().toISOString().slice(0, 10)}/${randomUUID()}.${extension}`;
      const { error: storageError } = await supabase.storage.from(mediaBucket).upload(newMediaPath, file.buffer, {
        contentType: file.mimetype,
        cacheControl: "3600",
        upsert: false,
      });
      if (storageError) {
        response.status(502).json({ error: `Media baru gagal diunggah: ${storageError.message}` });
        return;
      }
    }

    const updates = {
      title,
      description,
      category: category.name,
      category_id: category.id,
      ...(newMediaPath && file ? { media_path: newMediaPath, media_type: file.mimetype } : {}),
    };
    const { data, error } = await supabase.from("pins")
      .update(updates)
      .eq("id", request.params.id)
      .select("id, title, description, category, category_id, media_path, media_type, uploader_id, uploader_name, created_at")
      .single();
    if (error || !data) {
      if (newMediaPath) {
        const { error: cleanupError } = await supabase.storage.from(mediaBucket).remove([newMediaPath]);
        if (cleanupError) console.error("Could not clean up replaced upload:", cleanupError.message);
      }
      response.status(502).json({ error: error?.message || "Perubahan media gagal disimpan.", code: error?.code });
      return;
    }

    let warning: string | undefined;
    if (newMediaPath) {
      const { error: cleanupError } = await supabase.storage.from(mediaBucket).remove([existing.media_path]);
      if (cleanupError) {
        console.error("Could not remove replaced media:", cleanupError.message);
        warning = "Perubahan tersimpan, tetapi file media lama gagal dibersihkan.";
      }
    }
    response.json({ pin: (await presentPins([data as PinRow]))[0], warning });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/pins/:id", async (request, response, next) => {
  try {
    const user = currentUser(response);
    const { data: pin, error: findError } = await supabase.from("pins")
      .select("id, uploader_id, media_path")
      .eq("id", request.params.id)
      .maybeSingle();
    if (findError) throw new Error(findError.message);
    if (!pin) {
      response.status(404).json({ error: "Gambar atau video tidak ditemukan." });
      return;
    }
    if (!canManagePin(user, pin)) {
      response.status(403).json({ error: "Hanya pembuat atau admin yang dapat menghapus media ini." });
      return;
    }

    const { error } = await supabase.from("pins").delete().eq("id", request.params.id);
    if (error) throw new Error(error.message);
    const { error: storageError } = await supabase.storage.from(mediaBucket).remove([pin.media_path]);
    if (storageError) {
      console.error("Could not remove deleted pin media:", storageError.message);
      response.json({ warning: "Media dihapus dari galeri, tetapi file di penyimpanan gagal dibersihkan." });
      return;
    }
    response.json({});
  } catch (error) {
    next(error);
  }
});

app.get("/api/saved", async (_request, response, next) => {
  try {
    const user = currentUser(response);
    const { data: savedRows, error: savedError } = await supabase.from("saved_pins")
      .select("pin_id, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    if (savedError) throw new Error(savedError.message);
    const ids = (savedRows || []).map((row) => row.pin_id);
    let pins: Awaited<ReturnType<typeof presentPins>> = [];
    if (ids.length) {
      const { data, error } = await supabase.from("pins")
        .select("id, title, description, category, category_id, media_path, media_type, uploader_id, uploader_name, created_at")
        .in("id", ids);
      if (error) throw new Error(error.message);
      pins = await presentPins((data || []) as PinRow[]);
      const pinOrder = new Map(ids.map((id, index) => [id, index]));
      pins.sort((left, right) => (pinOrder.get(left.id) ?? 0) - (pinOrder.get(right.id) ?? 0));
    }

    const { data: savedArchiveRows, error: savedArchiveError } = await supabase.from("saved_archives")
      .select("archive_id, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    const archiveSchemaMissing = savedArchiveError?.code === "PGRST205" || savedArchiveError?.message.includes("public.saved_archives");
    if (savedArchiveError && !archiveSchemaMissing) throw new Error(savedArchiveError.message);
    const archiveIds = (savedArchiveRows || []).map((row) => row.archive_id);
    let archives: Awaited<ReturnType<typeof presentArchives>> = [];
    if (archiveIds.length) {
      const { data, error } = await supabase.from("event_archives")
        .select("id, title, description, event_date, media_path, media_type, source_url, creator_id, creator_name, created_at")
        .in("id", archiveIds);
      if (error) throw new Error(error.message);
      archives = await presentArchives((data || []) as ArchiveRow[]);
      const archiveOrder = new Map(archiveIds.map((id, index) => [id, index]));
      archives.sort((left, right) => (archiveOrder.get(left.id) ?? 0) - (archiveOrder.get(right.id) ?? 0));
    }

    const { data: savedWritingRows, error: savedWritingError } = await supabase.from("saved_writings")
      .select("writing_id, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    if (savedWritingError?.code === "PGRST205" || savedWritingError?.message.includes("public.saved_writings")) {
      response.json({
        pins,
        archives,
        writings: [],
        writingWarning: "Simpan tulisan belum aktif. Terapkan skema database terbaru sesuai panduan setup.",
        archiveWarning: archiveSchemaMissing ? "Simpan berkas belum aktif. Terapkan skema database terbaru sesuai panduan setup." : undefined,
      });
      return;
    }
    if (savedWritingError) throw new Error(savedWritingError.message);
    const writingIds = (savedWritingRows || []).map((row) => row.writing_id);
    let writings: ReturnType<typeof presentWritings> = [];
    if (writingIds.length) {
      const { data, error } = await supabase.from("writings")
        .select(writingColumns)
        .in("id", writingIds);
      if (error) throw new Error(error.message);
      writings = presentWritings((data || []) as WritingRow[]);
      const writingOrder = new Map(writingIds.map((id, index) => [id, index]));
      writings.sort((left, right) => (writingOrder.get(left.id) ?? 0) - (writingOrder.get(right.id) ?? 0));
    }
    response.json({
      pins,
      writings,
      archives,
      archiveWarning: archiveSchemaMissing ? "Simpan berkas belum aktif. Terapkan skema database terbaru sesuai panduan setup." : undefined,
    });
  } catch (error) {
    next(error);
  }
});

app.post("/api/pins/:id/save", async (request, response, next) => {
  try {
    const { error } = await supabase.from("saved_pins").upsert(
      { user_id: currentUser(response).id, pin_id: request.params.id },
      { onConflict: "user_id,pin_id", ignoreDuplicates: true },
    );
    if (error) {
      response.status(error.code === "23503" ? 404 : 400).json({ error: "Gambar tidak dapat disimpan." });
      return;
    }
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.delete("/api/pins/:id/save", async (request, response, next) => {
  try {
    const { error } = await supabase.from("saved_pins").delete()
      .eq("user_id", currentUser(response).id)
      .eq("pin_id", request.params.id);
    if (error) throw new Error(error.message);
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.get("/api/writings", async (_request, response, next) => {
  try {
    const { data, error } = await supabase.from("writings")
      .select(writingColumns)
      .order("updated_at", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    response.json({ writings: presentWritings((data || []) as WritingRow[]) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/writings", async (request, response, next) => {
  const parsed = parseWritingDraft(request.body);
  if ("error" in parsed) {
    response.status(parsed.status).json({ error: parsed.error });
    return;
  }

  try {
    const user = currentUser(response);
    const { data, error } = await supabase.from("writings").insert({
      title: parsed.draft.title,
      content_html: parsed.draft.contentHtml,
      theme_color: parsed.draft.themeColor,
      text_color: parsed.draft.textColor,
      font_family: parsed.draft.fontFamily,
      font_size: parsed.draft.fontSize,
      creator_id: user.id,
      creator_name: creatorName(user),
    }).select(writingColumns).single();
    if (error || !data) {
      response.status(502).json({ error: error?.message || "Tulisan gagal disimpan.", code: error?.code });
      return;
    }
    response.status(201).json({ writing: presentWritings([data as WritingRow])[0] });
  } catch (error) {
    next(error);
  }
});

app.patch("/api/writings/:id", async (request, response, next) => {
  const user = currentUser(response);
  try {
    const { data: existing, error: findError } = await supabase.from("writings")
      .select("id, creator_id")
      .eq("id", request.params.id)
      .maybeSingle();
    if (findError) throw new Error(findError.message);
    if (!existing) {
      response.status(404).json({ error: "Tulisan tidak ditemukan." });
      return;
    }
    if (!canManageWriting(user, existing)) {
      response.status(403).json({ error: "Hanya pembuat atau admin yang dapat mengubah tulisan ini." });
      return;
    }

    const parsed = parseWritingDraft(request.body);
    if ("error" in parsed) {
      response.status(parsed.status).json({ error: parsed.error });
      return;
    }
    const { data, error } = await supabase.from("writings")
      .update({
        title: parsed.draft.title,
        content_html: parsed.draft.contentHtml,
        theme_color: parsed.draft.themeColor,
        text_color: parsed.draft.textColor,
        font_family: parsed.draft.fontFamily,
        font_size: parsed.draft.fontSize,
        updated_at: new Date().toISOString(),
      })
      .eq("id", request.params.id)
      .select(writingColumns)
      .single();
    if (error || !data) {
      response.status(502).json({ error: error?.message || "Perubahan tulisan gagal disimpan.", code: error?.code });
      return;
    }
    response.json({ writing: presentWritings([data as WritingRow])[0] });
  } catch (error) {
    next(error);
  }
});

app.delete("/api/writings/:id", async (request, response, next) => {
  try {
    const user = currentUser(response);
    const { data: writing, error: findError } = await supabase.from("writings")
      .select("id, creator_id")
      .eq("id", request.params.id)
      .maybeSingle();
    if (findError) throw new Error(findError.message);
    if (!writing) {
      response.status(404).json({ error: "Tulisan tidak ditemukan." });
      return;
    }
    if (!canManageWriting(user, writing)) {
      response.status(403).json({ error: "Hanya pembuat atau admin yang dapat menghapus tulisan ini." });
      return;
    }
    const { error } = await supabase.from("writings").delete().eq("id", request.params.id);
    if (error) throw new Error(error.message);
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.post("/api/writings/:id/save", async (request, response, next) => {
  try {
    const { error } = await supabase.from("saved_writings").upsert(
      { user_id: currentUser(response).id, writing_id: request.params.id },
      { onConflict: "user_id,writing_id", ignoreDuplicates: true },
    );
    if (error) {
      response.status(error.code === "23503" ? 404 : 400).json({ error: "Tulisan tidak dapat disimpan." });
      return;
    }
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.delete("/api/writings/:id/save", async (request, response, next) => {
  try {
    const { error } = await supabase.from("saved_writings").delete()
      .eq("user_id", currentUser(response).id)
      .eq("writing_id", request.params.id);
    if (error) throw new Error(error.message);
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.get("/api/event-archives", async (_request, response, next) => {
  try {
    const { data, error } = await supabase.from("event_archives")
      .select("id, title, description, event_date, media_path, media_type, source_url, creator_id, creator_name, created_at")
      .order("event_date", { ascending: false })
      .limit(100);
    if (error) throw new Error(error.message);
    response.json({ archives: await presentArchives((data || []) as ArchiveRow[]) });
  } catch (error) {
    next(error);
  }
});

app.post("/api/event-archives", parseMedia, async (request, response, next) => {
  const user = currentUser(response);
  const file = request.file;
  const title = typeof request.body.title === "string" ? request.body.title.trim() : "";
  const description = typeof request.body.description === "string" ? request.body.description.trim() : "";
  const eventDate = typeof request.body.eventDate === "string" ? request.body.eventDate : "";
  const sourceUrl = typeof request.body.sourceUrl === "string" ? request.body.sourceUrl.trim() : "";

  if (!title || title.length > 100 || description.length > 2000) {
    response.status(400).json({ error: "Judul wajib diisi; deskripsi maksimal 2000 karakter." });
    return;
  }
  const parsedEventDate = new Date(`${eventDate}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate) || Number.isNaN(parsedEventDate.getTime()) || parsedEventDate.toISOString().slice(0, 10) !== eventDate) {
    response.status(400).json({ error: "Tanggal kejadian tidak valid." });
    return;
  }
  if ((file && sourceUrl) || (!file && !sourceUrl)) {
    response.status(400).json({ error: "Pilih satu: unggah media atau masukkan tautan web." });
    return;
  }

  let parsedUrl: URL | null = null;
  let sourceType: string | null = null;
  if (sourceUrl) {
    try {
      parsedUrl = new URL(sourceUrl);
      if ((parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") || parsedUrl.username || parsedUrl.password) throw new Error();
      const extension = parsedUrl.pathname.split(".").pop()?.toLowerCase() || "";
      sourceType = typeByExtension.get(extension) || "text/html";
    } catch {
      response.status(400).json({ error: "Masukkan tautan web yang valid (http atau https)." });
      return;
    }
  }

  let mediaPath: string | null = null;
  if (file) {
    try {
      const extension = extensionByType.get(file.mimetype);
      if (!extension) {
        response.status(400).json({ error: "Format file tidak didukung." });
        return;
      }
      mediaPath = `${user.id}/${new Date().toISOString().slice(0, 10)}/${randomUUID()}.${extension}`;
      const { error } = await supabase.storage.from(archiveBucket).upload(mediaPath, file.buffer, {
        contentType: file.mimetype,
        cacheControl: "3600",
        upsert: false,
      });
      if (error) {
        response.status(502).json({ error: `Berkas arsip gagal diunggah: ${error.message}` });
        return;
      }
    } catch (error) {
      next(error);
      return;
    }
  }

  try {
    const { data, error } = await supabase.from("event_archives").insert({
      title,
      description,
      event_date: eventDate,
      media_path: mediaPath,
      media_type: file?.mimetype || sourceType,
      source_url: parsedUrl?.toString() || null,
      creator_id: user.id,
      creator_name: creatorName(user),
    }).select("id, title, description, event_date, media_path, media_type, source_url, creator_id, creator_name, created_at").single();
    if (error || !data) {
      if (mediaPath) {
        const { error: cleanupError } = await supabase.storage.from(archiveBucket).remove([mediaPath]);
        if (cleanupError) console.error("Could not clean up unlinked archive:", cleanupError.message);
      }
      response.status(502).json({ error: error?.message || "Data arsip gagal disimpan.", code: error?.code });
      return;
    }
    response.status(201).json({ archive: (await presentArchives([data as ArchiveRow]))[0] });
  } catch (error) {
    next(error);
  }
});

app.post("/api/event-archives/:id/save", async (request, response, next) => {
  try {
    const { error } = await supabase.from("saved_archives").upsert(
      { user_id: currentUser(response).id, archive_id: request.params.id },
      { onConflict: "user_id,archive_id", ignoreDuplicates: true },
    );
    if (error) {
      response.status(error.code === "23503" ? 404 : 400).json({ error: "Berkas tidak dapat disimpan." });
      return;
    }
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.delete("/api/event-archives/:id/save", async (request, response, next) => {
  try {
    const { error } = await supabase.from("saved_archives").delete()
      .eq("user_id", currentUser(response).id)
      .eq("archive_id", request.params.id);
    if (error) throw new Error(error.message);
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.delete("/api/event-archives/:id", async (request, response, next) => {
  try {
    const user = currentUser(response);
    const { data: archive, error: findError } = await supabase.from("event_archives")
      .select("id, creator_id, media_path")
      .eq("id", request.params.id)
      .single();
    if (findError || !archive) {
      response.status(404).json({ error: "Arsip tidak ditemukan." });
      return;
    }
    if (archive.creator_id !== user.id && !isAdmin(user)) {
      response.status(403).json({ error: "Hanya pembuat atau admin yang dapat menghapus arsip ini." });
      return;
    }
    if (archive.media_path) {
      const { error: storageError } = await supabase.storage.from(archiveBucket).remove([archive.media_path]);
      if (storageError) {
        response.status(502).json({ error: `Berkas gagal dihapus: ${storageError.message}` });
        return;
      }
    }
    const { error } = await supabase.from("event_archives").delete().eq("id", request.params.id);
    if (error) throw new Error(error.message);
    response.status(204).end();
  } catch (error) {
    next(error);
  }
});

app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
  console.error("Unexpected API error:", error);
  response.status(500).json({ error: errorMessage(error) });
});

if (process.env.VERCEL !== "1") {
  app.listen(port, () => {
    console.log(`Berbagi API listening on http://localhost:${port}`);
  });
}

export default app;
