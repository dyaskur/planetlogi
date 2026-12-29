import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import type { Locale } from "@planetlogi/i18n";
import type { NotificationItem } from "@planetlogi/api-client";

const ICONS: Record<NotificationItem["type"], string> = {
  DUEL_INCOMING: "⚔️",
  ASSIGNMENT_NEW: "📋",
  SUNDAY_METEOR: "☄️",
  BONUS_GIFT: "🎁",
  WEEKLY_GOAL_REACHED: "🏆",
};

/** Leaves out types this version of the app has no text or page for. */
export function knownNotifications(items: NotificationItem[] | undefined): NotificationItem[] {
  return (items ?? []).filter((item) => item.type in ICONS);
}

const FOCUS_RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#22D3EE]";

/** The messages of the bell. Each one opens the page it is about. */
export function NotificationList({
  items,
  locale,
  onOpen,
  onOpenGift,
}: {
  items: NotificationItem[];
  locale: Locale;
  /** Called when a message is pressed, before its page opens. */
  onOpen: (item: NotificationItem) => void;
  onOpenGift: () => void;
}) {
  const { t } = useTranslation("social");

  return (
    <ul className="max-h-72 space-y-2 overflow-y-auto">
      {items.map((item) => {
        const className = `flex min-h-11 w-full items-start gap-2.5 rounded-xl p-2.5 text-left text-xs cursor-pointer ${FOCUS_RING} ${
          item.read
            ? "bg-white/5 text-slate-300 hover:bg-white/10"
            : "bg-indigo-500/20 text-white hover:bg-indigo-500/35"
        }`;
        const content = (
          <>
            <span className="text-base leading-none" aria-hidden="true">
              {ICONS[item.type]}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-bold break-words">
                {t(`shell.notifications.${item.type}.title`, { ...item })}
              </span>
              <span className="mt-0.5 block text-slate-300 break-words">
                {t(`shell.notifications.${item.type}.body`, { ...item })}
              </span>
            </span>
            {item.read ? null : (
              <span className="shrink-0 rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                {t("shell.unread")}
              </span>
            )}
          </>
        );
        const link = { params: { locale }, className, onClick: () => onOpen(item) };
        return (
          <li key={item.id}>
            {item.type === "DUEL_INCOMING" ? (
              <Link to="/$locale/star-duels" search={{ tab: "incoming" }} {...link}>
                {content}
              </Link>
            ) : item.type === "ASSIGNMENT_NEW" ? (
              <Link to="/$locale/assignments" {...link}>
                {content}
              </Link>
            ) : item.type === "SUNDAY_METEOR" ? (
              <Link to="/$locale/events" {...link}>
                {content}
              </Link>
            ) : item.type === "WEEKLY_GOAL_REACHED" ? (
              <Link to="/$locale/dashboard" {...link}>
                {content}
              </Link>
            ) : (
              <button
                type="button"
                className={className}
                onClick={() => {
                  onOpen(item);
                  onOpenGift();
                }}
              >
                {content}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
