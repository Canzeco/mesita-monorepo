"use client";

import { useState } from "react";
import { ExternalLink, FileText, Minus, Plus, Utensils } from "lucide-react";
import type { PlaceDetail } from "@mesita/place-profile";
import {
  drivePreviewUrl,
  menuKindLabel,
  type MenuKind,
} from "@mesita/place-profile/lib/menu-url";
import {
  nutritionLine,
  type MenuNutrition,
} from "@mesita/place-profile/lib/nutrition";

import { cn } from "@/lib/utils";

import { useT } from "@/i18n/useT";
import { usePlaceCopy } from "./copy";
import { EmbedFallback, ImagePane } from "./menu-viewer-panes";
import { PdfPane } from "./pdf-pane";
import { PlaceSubpage } from "./PlaceSubpage";

// ONE MENU FILE (MESITA-4111): an image or a PDF drawn here with zoom, a Drive file in
// Google's own /preview frame (the CSP's frame-src names drive.google.com
// and docs.google.com), anything else the "open in a new tab" fallback. A
// PDF from a host the CSP's connect-src does not name fails to load and
// falls back the same way.

function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn("bg-muted rounded-ds-xs animate-pulse motion-reduce:animate-none", className)}
    />
  );
}

/** Only an `https:` menu is framed; any other scheme falls back to the
 *  open-in-new-tab link (MESITA-5972). */
function isHttpsUrl(url: string): boolean {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

type MenuViewerItem = {
  name: string;
  url: string;
  kind: MenuKind;
  nutrition?: MenuNutrition | null;
};

/** The menu file at `menuId`, the index in `products.menu`. Menus have no
 *  stored id. A missing index says so. */
export function PlaceMenuPage({
  place,
  placeRef,
  menuId,
}: {
  place: PlaceDetail;
  placeRef: string;
  menuId: string;
}) {
  const t = usePlaceCopy();
  const index = /^\d+$/.test(menuId) ? Number(menuId) : -1;
  const menu = index >= 0 ? place.products.menu[index] : undefined;
  return (
    <PlaceSubpage
      title={menu?.name || t("menu")}
      placeName={place.name}
      placeRef={placeRef}
      fill
    >
      {menu ? (
        <MenuViewerBody key={menu.url} menu={menu} />
      ) : (
        <p className="text-muted-foreground px-5 py-8 text-center text-ds-subhead">
          {t("menuUnavailable")}
        </p>
      )}
    </PlaceSubpage>
  );
}

function MenuViewerBody({ menu }: { menu: MenuViewerItem }) {
  const words = useT();
  const t = usePlaceCopy();
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(true);
  const [embedFailed, setEmbedFailed] = useState(false);
  const [pageCount, setPageCount] = useState(0);

  // A Drive menu is framed only through its /preview embed; a Drive link with
  // no embed (a folder, a share page) is never framed raw.
  const drivePreview = menu.kind === "drive" ? drivePreviewUrl(menu.url) : null;
  const previewUrl =
    menu.kind === "drive" ? (drivePreview ?? menu.url) : menu.url;
  const framed = menu.kind !== "image" && menu.kind !== "pdf";
  // An owner-supplied URL is framed only over https; anything else shows the
  // open-in-new-tab fallback instead of an iframe.
  const showFallback =
    embedFailed ||
    (framed &&
      (!isHttpsUrl(previewUrl) || (menu.kind === "drive" && !drivePreview)));
  const kindLabel = menuKindLabel(menu.kind);
  // Image and PDF panes render in-app and support pinch-free zoom controls;
  // Drive stays an embed (Google's own /preview viewer handles paging).
  const zoomable = menu.kind !== "drive" && !showFallback;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="border-ds-separator flex shrink-0 items-center gap-3 border-b px-4 py-3">
        <span className="rounded-ds-md bg-ds-fill text-ds-ink flex size-10 shrink-0 items-center justify-center">
          {menu.kind === "image" ? (
            <Utensils className="h-4 w-4" strokeWidth={2} />
          ) : (
            <FileText className="h-4 w-4" strokeWidth={2} />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-ds-ink truncate text-ds-callout font-bold">
            {menu.name}
          </p>
          {nutritionLine(menu.nutrition) ? (
            <p className="truncate text-ds-caption-1 tabular-nums">
              {nutritionLine(menu.nutrition)}
            </p>
          ) : null}
          <p className="text-ds-muted truncate text-ds-footnote">
            {kindLabel}
            {menu.kind === "pdf" && pageCount > 0
              ? ` · ${words("place.page.pages", { count: pageCount })}`
              : null}
            {menu.kind === "drive" ? ` · ${t("preview")}` : null}
          </p>
        </div>
        <a
          href={menu.url}
          target="_blank"
          rel="noopener noreferrer"
          className="border-ds-border bg-ds-paper text-ds-ink hover:bg-ds-fill focus-visible:ring-ds-ink inline-flex size-11 shrink-0 items-center justify-center rounded-full border transition outline-none focus-visible:ring-2"
          aria-label={t("openExternally")}
        >
          <ExternalLink className="size-4" strokeWidth={2.2} />
        </a>
      </header>

      <div className="bg-ds-fill relative min-h-0 flex-1 overflow-hidden">
        {showFallback ? (
          <EmbedFallback url={menu.url} kind={menu.kind} />
        ) : menu.kind === "image" ? (
          <ImagePane
            url={menu.url}
            zoom={zoom}
            loading={loading}
            onLoaded={() => setLoading(false)}
            onError={() => {
              setLoading(false);
              setEmbedFailed(true);
            }}
          />
        ) : menu.kind === "pdf" ? (
          <PdfPane
            url={menu.url}
            zoom={zoom}
            onReady={(pages) => {
              setLoading(false);
              setPageCount(pages);
            }}
            onError={() => {
              setLoading(false);
              setEmbedFailed(true);
            }}
          />
        ) : (
          <iframe
            key={previewUrl}
            title={menu.name}
            src={previewUrl}
            className={cn(
              "bg-ds-paper absolute inset-0 h-full w-full border-0 transition-opacity duration-300",
              loading ? "opacity-0" : "opacity-100",
            )}
            onLoad={() => setLoading(false)}
            onError={() => {
              setLoading(false);
              setEmbedFailed(true);
            }}
            allow="autoplay"
            sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
          />
        )}

        {loading && !showFallback ? (
          <div
            className="absolute inset-0 flex flex-col gap-3 p-5"
            aria-busy="true"
            aria-label={t("loadingMenu")}
          >
            <Skeleton className="h-6 w-1/2" />
            {Array.from({ length: 8 }, (_, i) => (
              <Skeleton key={i} className="h-4 w-full" />
            ))}
          </div>
        ) : null}
      </div>

      {/* THE PRICE CAVEAT ON EVERY MENU (MESITA-6052): an image or PDF menu
          is as old as a Drive one; the zoom row sits under it. */}
      {zoomable ? (
        <p className="border-ds-separator text-ds-muted shrink-0 border-t px-4 pt-3 text-ds-footnote leading-snug">
          {t("menuPricesDiffer")}
        </p>
      ) : null}
      {zoomable ? (
        <div className="bg-ds-paper shadow-ds-card ring-ds-separator mx-auto my-3 flex shrink-0 items-center gap-1 rounded-full p-1 ring-1">
          <button
            type="button"
            disabled={zoom <= 0.75}
            onClick={() =>
              setZoom((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))
            }
            className="text-ds-ink hover:bg-ds-fill inline-flex size-11 items-center justify-center rounded-full transition disabled:opacity-40"
            aria-label={t("zoomOut")}
          >
            <Minus className="h-4 w-4" />
          </button>
          <span className="text-ds-muted w-12 text-center text-ds-caption-1 font-bold tabular-nums">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            disabled={zoom >= 2.5}
            onClick={() =>
              setZoom((z) => Math.min(2.5, +(z + 0.25).toFixed(2)))
            }
            className="text-ds-ink hover:bg-ds-fill inline-flex size-11 items-center justify-center rounded-full transition disabled:opacity-40"
            aria-label={t("zoomIn")}
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <div className="border-ds-separator flex shrink-0 items-center justify-between gap-3 border-t px-4 py-3">
          <p className="text-ds-muted text-ds-footnote leading-snug">
            {t("menuPricesDiffer")}
          </p>
          <a
            href={menu.url}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-ds-ink text-ds-on-dark inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-ds-footnote font-bold"
          >
            {t("menuOpenFull")}
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      )}
    </div>
  );
}
