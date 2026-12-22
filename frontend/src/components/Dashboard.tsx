"use client";

import { Archive, ArrowRight, FileText, Globe, Image, Images, Video } from "lucide-react";
import type { Category, DashboardUser, EventArchive, Pin, Writing } from "@/lib/types";

type DashboardProps = {
  users: DashboardUser[];
  categories: Category[];
  pins: Pin[];
  writings: Writing[];
  archives: EventArchive[];
  onOpenPin: (pin: Pin) => void;
  onOpenWriting: (writing: Writing) => void;
  onOpenMedia: () => void;
  onOpenWritingFeed: () => void;
  onOpenArchives: () => void;
  onSelectCategory: (categoryId: string) => void;
};

type RecentItem =
  | { type: "pin"; id: string; title: string; creator: string; createdAt: string; image: string | null; isVideo: boolean; item: Pin }
  | { type: "writing"; id: string; title: string; creator: string; createdAt: string; image: null; isVideo: false; item: Writing }
  | { type: "archive"; id: string; title: string; creator: string; createdAt: string; image: string | null; isVideo: boolean; isWebPreview: boolean; item: EventArchive };

const numberFormat = new Intl.NumberFormat("id-ID");

export default function Dashboard({
  users,
  categories,
  pins,
  writings,
  archives,
  onOpenPin,
  onOpenWriting,
  onOpenMedia,
  onOpenWritingFeed,
  onOpenArchives,
  onSelectCategory,
}: DashboardProps) {
  const totals = users.reduce((result, user) => ({
    images: result.images + user.images,
    videos: result.videos + user.videos,
    writings: result.writings + user.writings,
    archives: result.archives + user.archives,
  }), { images: 0, videos: 0, writings: 0, archives: 0 });
  const maximum = Math.max(1, ...users.map((user) => user.images + user.videos + user.writings + user.archives));
  const recent: RecentItem[] = [
    ...pins.map((item) => ({ type: "pin" as const, id: item.id, title: item.title, creator: item.creator, createdAt: item.createdAt, image: item.image, isVideo: item.isVideo, item })),
    ...writings.map((item) => ({ type: "writing" as const, id: item.id, title: item.title, creator: item.creator, createdAt: item.createdAt, image: null, isVideo: false as const, item })),
    ...archives.map((item) => ({ type: "archive" as const, id: item.id, title: item.title, creator: item.creator, createdAt: item.createdAt, image: item.mediaUrl, isVideo: item.isVideo, isWebPreview: item.isWebPreview, item })),
  ].sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()).slice(0, 8);

  const openItem = (item: RecentItem) => {
    if (item.type === "pin") onOpenPin(item.item);
    else if (item.type === "writing") onOpenWriting(item.item);
    else onOpenArchives();
  };

  return (
    <div className="dashboard-content">
      <div className="dashboard-stats">
        <button className="dashboard-stat" onClick={onOpenMedia}><span className="dashboard-stat-icon lavender"><Image size={18} /></span><span><small>Gambar</small><strong>{numberFormat.format(totals.images)}</strong></span></button>
        <button className="dashboard-stat" onClick={onOpenMedia}><span className="dashboard-stat-icon rose"><Video size={18} /></span><span><small>Video</small><strong>{numberFormat.format(totals.videos)}</strong></span></button>
        <button className="dashboard-stat" onClick={onOpenWritingFeed}><span className="dashboard-stat-icon peach"><FileText size={18} /></span><span><small>Tulisan</small><strong>{numberFormat.format(totals.writings)}</strong></span></button>
        <button className="dashboard-stat" onClick={onOpenArchives}><span className="dashboard-stat-icon blue"><Archive size={18} /></span><span><small>Berkas</small><strong>{numberFormat.format(totals.archives)}</strong></span></button>
      </div>

      <section className="dashboard-section">
        <div className="dashboard-section-heading"><div><h3>Semua kategori</h3><p>Temukan cerita dari berbagai ruang.</p></div><button className="text-action" onClick={onOpenMedia}>Lihat media <ArrowRight size={14} /></button></div>
        <div className="dashboard-categories">
          {categories.map((category, index) => <button className={`dashboard-category category-tone-${index % 5}`} key={category.id} onClick={() => onSelectCategory(category.id)}>
            <span>{category.name}</span><ArrowRight size={15} />
          </button>)}
          {!categories.length && <span className="friends-hint">Kategori akan muncul di sini.</span>}
        </div>
      </section>

      <section className="dashboard-section">
        <div className="dashboard-section-heading"><div><h3>Kontribusi per pengguna</h3><p>Jumlah konten sepanjang waktu di platform.</p></div><Images size={18} /></div>
        {users.length ? <div className="contribution-chart">
          <div className="chart-legend"><span><i className="legend-image" />Gambar</span><span><i className="legend-video" />Video</span><span><i className="legend-writing" />Tulisan</span><span><i className="legend-archive" />Berkas</span></div>
          {users.map((user) => {
            const total = user.images + user.videos + user.writings + user.archives;
            return <div className="contribution-row" key={user.userId}>
              <span className="contribution-name" title={user.displayName}>{user.displayName}</span>
              <div className="contribution-bar" aria-label={`${user.displayName}: ${total} konten`}>
                <i className="bar-image" style={{ width: `${user.images / maximum * 100}%` }} />
                <i className="bar-video" style={{ width: `${user.videos / maximum * 100}%` }} />
                <i className="bar-writing" style={{ width: `${user.writings / maximum * 100}%` }} />
                <i className="bar-archive" style={{ width: `${user.archives / maximum * 100}%` }} />
              </div>
              <span className="contribution-count">{numberFormat.format(total)}</span>
              <small className="contribution-breakdown">{user.images} foto · {user.videos} video · {user.writings} tulisan · {user.archives} berkas</small>
            </div>;
          })}
        </div> : <div className="dashboard-chart-empty">Belum ada konten yang dibagikan.</div>}
      </section>

      <section className="dashboard-section">
        <div className="dashboard-section-heading"><div><h3>Terbaru dibagikan</h3><p>Gambar, tulisan, dan berkas dari komunitas.</p></div><button className="text-action" onClick={onOpenMedia}>Lihat media <ArrowRight size={14} /></button></div>
        <div className="recent-content-list">
          {recent.map((item) => <button className="recent-content" key={`${item.type}:${item.id}`} onClick={() => openItem(item)}>
            <span className="recent-preview">{item.image
              ? item.isVideo ? <video src={item.image} preload="metadata" /> : <img src={item.image} alt="" loading="lazy" />
              : item.type === "writing" ? <FileText size={20} /> : item.type === "archive" && item.isWebPreview ? <Globe size={20} /> : <Archive size={20} />}</span>
            <span className="recent-copy"><small>{item.type === "pin" ? (item.isVideo ? "VIDEO" : "GAMBAR") : item.type === "writing" ? "TULISAN" : "BERKAS"}</small><strong>{item.title}</strong><span>{item.creator} · {new Date(item.createdAt).toLocaleDateString("id-ID", { day: "numeric", month: "short" })}</span></span>
            <ArrowRight size={15} />
          </button>)}
          {!recent.length && <div className="dashboard-chart-empty">Belum ada konten untuk ditampilkan.</div>}
        </div>
      </section>
    </div>
  );
}
