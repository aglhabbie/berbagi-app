# Berbagi

Berbagi is an Indonesian-language space for sharing photos, videos, writing, important events, and conversations. It uses a Next.js frontend and a separate Express API.

## Requirements

- Node.js 22.12+
- A Supabase project

## Setup

1. Install root scripts and each app separately: `npm install`, `npm install --prefix frontend`, and `npm install --prefix backend`.
2. In the Supabase SQL Editor, run the complete [`backend/supabase/schema.sql`](backend/supabase/schema.sql). It creates the content, profile, saved-content, relationship, and messaging tables, unread-message tracking, access policies, and private media buckets. Run the updated script after any earlier schema version so the new features are available.
3. Copy `backend/.env.example` to `backend/.env`. Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` from the Supabase project. Keep the service-role/secret key on the backend only.
4. Copy `frontend/.env.local.example` to `frontend/.env.local`. Set the same project URL and the Supabase anon/publishable key. This public key is safe for browser use; never use the service-role key here.
5. New accounts are confirmed by the backend and do not require email verification.
6. Start both apps from the root with `npm run dev`. The frontend runs at http://localhost:3000 and the API at http://localhost:4000.

## Deploy to Vercel

Create two Vercel projects from this repository. Set the Root Directory to `frontend` for the Next.js project and to `backend` for the Express API project. Each folder has its own package manifest and lockfile, so Vercel installs them independently. Both folders declare Node.js 26.x. Configure these variables for the Production environment, then redeploy:

- Backend: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and `FRONTEND_URL` set to the frontend's production origin (for example, `https://your-app.vercel.app`, without a path).
- Frontend: `NEXT_PUBLIC_API_URL` set to the backend's deployment origin (without `/api` or a trailing slash), plus `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

The backend health check is available at `/api/health` and should return `{"status":"ok"}`. Keep the Supabase service-role key only in the backend project's environment variables.

## Features

- Registration and login use username/password without asking for an email. Supabase Auth stores an internal, non-deliverable alias for the username. Email-based password recovery is therefore unavailable.
- Registration lets anyone choose User or Admin, as requested. This is intentionally open: any visitor can register as an admin and manage categories.
- Registration optionally accepts a profile photo. Users can later edit their display name, profile photo, and password.
- **Beranda** summarizes all-time image, video, writing, and archive contributions per user, shows all categories, and brings recent content together.
- Dedicated **Gambar & video**, **Tulisan / Surat**, and **Berkas** pages provide upload and publishing actions within each content area.
- Admin-managed master categories; every photo/video requires a category, title, and description. Authors can mention other usernames in descriptions.
- **Tulisan / Surat** replaces Jelajahi with a shared writing feed and rich-text editor for headings, bold, italic, underline, lists, alignment, fonts, and colors. Authors can edit or delete their own writing; admins can manage all writing.
- Signed-in users can browse shared media, open details, and save photos, videos, writing, and event archives to their own **Simpan** collection.
- **Berkas → Arsip Kejadian** is a separate collection. It accepts media uploads, direct media URLs, or regular web links (shown as a web preview) and shows the event date and creator. The creator or an admin can delete an archive.
- Users can send connection requests as **Teman**, **Sahabat**, or **Pasangan**. The recipient must accept before either person can send text messages or share an existing item.
- Mentions link to profiles and do not send notifications.
- Upload formats: JPG, PNG, WEBP, GIF, MP4, MOV, and WEBM, up to 50 MB. Archive links can point to any HTTP/HTTPS page; direct media links render as images or videos, while other links render as a web preview.
