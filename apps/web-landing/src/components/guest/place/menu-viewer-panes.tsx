"use client";

import { ExternalLink, FileText } from "lucide-react";
import {
  menuKindLabel,
  type MenuKind,
} from "@mesita/place-profile/lib/menu-url";

import { cn } from "@/lib/utils";

import { usePlaceCopy } from "./copy";

// A menu file's panes: an image, sized by
// width so zoom scrolls, and the fallback that opens the file in a new tab.

export function ImagePane({
  url,
  zoom,
  loading,
  onLoaded,
  onError,
}: {
  url: string;
  zoom: number;
  loading: boolean;
  onLoaded: () => void;
  onError: () => void;
}) {
  const t = usePlaceCopy();
  return (
    <div className="scrollbar-thin-dark absolute inset-0 overflow-auto overscroll-contain">
      {/* The image is sized by width (zoom × the pane), never scale(): a
          scaled box keeps its layout size, so the scroll box could not reach
          its left or top edge. Auto margins centre it while it fits and let
          it overflow from the start edge once it does not. */}
      <div className="flex min-h-full min-w-full p-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={t("menu")}
          onLoad={onLoaded}
          onError={onError}
          className={cn(
            "shadow-ds-card rounded-ds-sm m-auto h-auto max-w-none shrink-0 transition-[width,opacity] duration-300 motion-reduce:transition-none",
            loading ? "opacity-0" : "opacity-100",
          )}
          style={{ width: `${zoom * 100}%` }}
          draggable={false}
        />
      </div>
    </div>
  );
}

export function EmbedFallback({ url, kind }: { url: string; kind: MenuKind }) {
  const t = usePlaceCopy();
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-8 text-center">
      <span className="bg-muted text-muted-foreground flex h-12 w-12 items-center justify-center rounded-full">
        <FileText className="h-5 w-5" />
      </span>
      <div className="flex flex-col gap-1">
        <p className="text-foreground text-ds-subhead font-semibold">
          {t("menuPreviewFailed", { kind: menuKindLabel(kind).toLowerCase() })}
        </p>
        <p className="text-muted-foreground text-ds-caption-1 leading-snug">
          {t("menuOpenInTab")}
        </p>
      </div>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="bg-foreground text-background inline-flex min-h-11 items-center gap-2 rounded-full px-4 py-2 text-ds-caption-1 font-semibold"
      >
        {t("menuOpen")}
        <ExternalLink className="h-3.5 w-3.5" />
      </a>
    </div>
  );
}
