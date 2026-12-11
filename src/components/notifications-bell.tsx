"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { fetchDedupe } from "@/lib/fetch-dedupe";
import { onBadgesShouldRefresh, refreshBadges } from "@/lib/badge-sync";
import { Bell } from "lucide-react";
// Libellés partagés — la cloche porte désormais TOUS les types d'événements (compte,
// mission, messagerie), plus seulement les deux valeurs KYC d'origine (2026-09-09).
import { notificationLabel } from "@/lib/notification-labels";
import { notificationHref } from "@/lib/notification-links";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { realtimeConnected, useRealtime } from "@/lib/realtime/client";

type NotificationItem = { id: string; type: string; message: string; missionId: string | null; readAt: string | null; createdAt: string };

// Cloche de notifications in-app — montée dans le header commun à toutes les pages
// authentifiées (dashboard, nav.tsx, header AfriLance). Synchronisée PAR UTILISATEUR :
// le fil et le compteur non lu dépendent de l'utilisateur de la session courante.
export function NotificationsBell() {
  const { data: session } = useSession();
  const userId = (session?.user as { id?: string } | undefined)?.id;
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // Flux temps réel (SSE) : la cloche est montée sur toutes les pages authentifiées, c'est donc
  // elle qui l'ouvre pour tout l'onglet — badges du sidebar compris.
  useRealtime(userId);

  const load = useCallback(async () => {
    try {
      const res = await fetchDedupe("/api/notifications");
      if (!res.ok) return;
      const data = await res.json();
      setItems(data.items ?? []);
      setUnreadCount(data.unreadCount ?? 0);
    } catch {
      // réseau indisponible ou changé — silencieux, le polling réessayera
    }
  }, []);

  // Quand l'utilisateur change (connexion, déconnexion, bascule de compte), on vide le
  // fil ET le compteur puis on recharge pour ne jamais afficher les notifications d'un
  // autre compte. Le polling 30s est recréé à chaque changement d'utilisateur.
  useEffect(() => {
    setItems([]);
    setUnreadCount(0);
    if (!userId) return;
    load();
    // Sondage de secours, espacé tant que le flux temps réel est ouvert.
    // Toutes les 5 min malgré tout : certains changements de compteur ne passent par aucune
    // notification, donc par aucun signal.
    let ticks = 0;
    const interval = setInterval(() => {
      ticks++;
      if (!realtimeConnected() || ticks % 10 === 0) load();
    }, 30000);
    // Resynchronisation immédiate quand une action ailleurs sur la page signale un changement
    // (voir src/lib/badge-sync.ts) — au lieu d'attendre jusqu'à 30s.
    const unsubscribe = onBadgesShouldRefresh(load);
    return () => {
      clearInterval(interval);
      unsubscribe();
    };
  }, [userId, load]);

  useEffect(() => {
    function onClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, []);

  async function toggleOpen() {
    const next = !open;
    setOpen(next);
    if (next && unreadCount > 0) {
      try {
        await fetch("/api/notifications", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: "{}" });
      } catch {
        // réseau indisponible — on met à jour l'UI malgré tout, le prochain polling synchronisera
      }
      setUnreadCount(0);
      setItems(prev => prev.map(n => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })));
      // Signale la lecture aux autres badges (sidebar) — sans effet aujourd'hui (aucun badge
      // sidebar ne dépend des notifications in-app) mais évite qu'un futur type de
      // notification lié à un badge (ex: paiement) reste désynchronisé après lecture.
      refreshBadges();
    }
  }

  return (
    <div className="relative" ref={ref}>
      <button onClick={toggleOpen} aria-label="Notifications"
        className="relative w-9 h-9 grid place-items-center rounded-full hover:bg-zinc-100 transition-colors">
        <Bell size={18} className="text-zinc-600" />
        {unreadCount > 0 && (
          <span className="absolute top-1 right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#B42318] text-white text-[11px] font-bold flex items-center justify-center">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-80 max-h-96 overflow-y-auto bg-white rounded-2xl border border-zinc-200 shadow-lg z-50">
          <div className="px-4 py-3 border-b border-zinc-100 text-[14px] font-bold text-zinc-900">Notifications</div>
          {items.length === 0 ? (
            <div className="px-4 py-8 text-center text-[13px] text-zinc-400">Aucune notification.</div>
          ) : (
            <ul className="divide-y divide-zinc-100">
              {items.map(n => {
                const body = (
                  <>
                    <div className="text-[12px] font-bold text-[#047857] mb-0.5">{notificationLabel(n.type)}</div>
                    <div className="text-[13px] text-zinc-700 leading-snug">{n.message}</div>
                    <div className="text-[11px] text-zinc-400 mt-1">{new Date(n.createdAt).toLocaleString("fr-FR")}</div>
                  </>
                );
                // Chaque notification mène à la page du geste attendu (src/lib/notification-links.ts).
                const href = notificationHref(n.type, n.missionId);
                return (
                  <li key={n.id} className={!n.readAt ? "bg-[#E7F7EF]" : ""}>
                    {href ? (
                      <Link href={href} onClick={() => setOpen(false)} className="block px-4 py-3 hover:bg-zinc-50" style={{ textDecoration: "none" }}>
                        {body}
                      </Link>
                    ) : (
                      <div className="px-4 py-3">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
