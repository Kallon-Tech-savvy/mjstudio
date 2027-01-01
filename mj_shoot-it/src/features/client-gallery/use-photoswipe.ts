import PhotoSwipe from "photoswipe";
import "photoswipe/style.css";
import { useEffect, useRef, useState } from "react";
import type { ClientPhoto, PhotoRepresentation } from "@/lib/api";

type Slide = {
  src: string;
  msrc: string;
  width: number;
  height: number;
  photoId: string;
  position: number;
};

const toSlide = (photo: ClientPhoto): Slide => ({
  src: photo.thumbnail.url,
  msrc: photo.thumbnail.url,
  width: photo.thumbnail.width || 1600,
  height: photo.thumbnail.height || 1067,
  photoId: photo.photoId,
  position: photo.position,
});

/**
 * Opens PhotoSwipe (pinch and double-tap zoom, swipe, keyboard, fullscreen)
 * over the gallery. Full-size previews are signed per photograph, so each
 * slide fetches its own preview when PhotoSwipe asks for it.
 * `host` is a element inside the viewer where React renders the app's own
 * controls (select, save, note, thumbnails).
 */
export function usePhotoSwipe({
  photos,
  startPhotoId,
  hasMorePhotos,
  loadPreview,
  onImageFailed,
  onImageRecovered,
  onLoadMore,
  onChange,
  onClose,
  isBusy,
}: {
  photos: ClientPhoto[];
  startPhotoId: string;
  hasMorePhotos: boolean;
  loadPreview: (
    photoId: string,
    fresh: boolean,
  ) => Promise<PhotoRepresentation>;
  onImageFailed: (photoId: string) => void;
  onImageRecovered: (photoId: string) => void;
  onLoadMore: () => void;
  onChange: (photoId: string) => void;
  onClose: () => void;
  isBusy: () => boolean;
}) {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [pswp, setPswp] = useState<PhotoSwipe | null>(null);
  const [index, setIndex] = useState(() =>
    Math.max(
      0,
      photos.findIndex((p) => p.photoId === startPhotoId),
    ),
  );
  const slides = useRef<Slide[]>(photos.map(toSlide));
  const latest = useRef({
    photos,
    hasMorePhotos,
    loadPreview,
    onImageFailed,
    onImageRecovered,
    onLoadMore,
    onChange,
    onClose,
    isBusy,
  });
  latest.current = {
    photos,
    hasMorePhotos,
    loadPreview,
    onImageFailed,
    onImageRecovered,
    onLoadMore,
    onChange,
    onClose,
    isBusy,
  };
  const startIndex = useRef(index);
  const images = useRef(new Map<string, HTMLImageElement>());
  const retries = useRef(new Map<string, () => void>());

  useEffect(() => {
    let disposed = false;
    let instance: PhotoSwipe | null = null;
    // Start on the next tick so a React strict-mode remount never opens twice.
    const timer = window.setTimeout(() => {
      instance = new PhotoSwipe({
        dataSource: slides.current,
        index: startIndex.current,
        bgOpacity: 1,
        showHideAnimationType: "none",
        loop: false,
        zoom: true,
        close: true,
        counter: false,
        arrowKeys: true,
        wheelToZoom: true,
        pinchToClose: true,
        closeOnVerticalDrag: true,
        imageClickAction: "zoom",
        tapAction: "toggle-controls",
        doubleTapAction: "zoom",
        maxZoomLevel: 4,
        padding: { top: 56, bottom: 150, left: 0, right: 0 },
        closeTitle: "Close",
        zoomTitle: "Zoom",
        arrowPrevTitle: "Previous photograph",
        arrowNextTitle: "Next photograph",
        errorMsg: "This photograph couldn’t be loaded.",
      });

      const pswp = instance;
      pswp.on("uiRegister", () => {
        pswp.ui?.registerElement({
          name: "app-controls",
          order: 1,
          appendTo: "root",
          onInit: (el) => {
            el.classList.add("client-pswp-host");
            if (!disposed) setHost(el);
          },
        });
      });

      pswp.on("contentLoad", (event) => {
        const { content } = event;
        const slide = content.data as Slide;
        const photoId = slide.photoId;
        event.preventDefault();
        const img = document.createElement("img");
        img.className = "pswp__img protected-image";
        img.draggable = false;
        img.alt = "";
        img.setAttribute("aria-hidden", "true");
        img.addEventListener("contextmenu", (e) => e.preventDefault());
        content.element = img;
        content.state = "loading";
        images.current.set(photoId, img);
        let refreshed = false;
        const point = (fresh: boolean, automatic = false) =>
          latest.current
            .loadPreview(photoId, fresh)
            .then((preview) => {
              if (disposed || content.element !== img) return;
              if (preview.width > 0 && preview.height > 0) {
                slide.width = preview.width;
                slide.height = preview.height;
                content.width = preview.width;
                content.height = preview.height;
              }
              // Photographs now come from a stable authenticated URL, so an
              // automatic refresh that returns the same address cannot fix a
              // failed load: report it instead of waiting for an event that
              // will never fire.
              if (automatic && img.getAttribute("src") === preview.url) {
                latest.current.onImageFailed(photoId);
                return;
              }
              slide.src = preview.url;
              img.src = preview.url;
            })
            .catch(() => {
              if (!disposed && content.element === img)
                latest.current.onImageFailed(photoId);
            });
        img.addEventListener("load", () => {
          if (disposed || content.element !== img) return;
          latest.current.onImageRecovered(photoId);
          if (content.state !== "loaded") content.onLoaded();
          content.slide?.updateContentSize(true);
        });
        img.addEventListener("error", () => {
          if (disposed || content.element !== img) return;
          if (!refreshed) {
            refreshed = true;
            void point(true, true);
          } else latest.current.onImageFailed(photoId);
        });
        retries.current.set(photoId, () => {
          refreshed = true;
          latest.current.onImageRecovered(photoId);
          void point(true);
        });
        void point(false);
      });
      // We load and retry the image ourselves; PhotoSwipe's own loader would
      // replace a failed photograph with its error panel and hide Retry.
      pswp.on("contentLoadImage", (event) => event.preventDefault());
      pswp.on("contentActivate", ({ content }) => {
        const img = content.element;
        if (img instanceof HTMLImageElement) {
          img.alt = `Photograph ${(content.data as Slide).position + 1} from this gallery`;
          img.removeAttribute("aria-hidden");
        }
      });
      pswp.on("contentDeactivate", ({ content }) => {
        const img = content.element;
        if (img instanceof HTMLImageElement) {
          img.alt = "";
          img.setAttribute("aria-hidden", "true");
        }
      });
      pswp.on("pointerDown", (event) => {
        if (latest.current.isBusy()) event.preventDefault();
      });
      pswp.on("keydown", (event) => {
        if (latest.current.isBusy()) {
          event.preventDefault();
          return;
        }
        const target = event.originalEvent.target;
        // Typing a note must not turn pages; Escape still closes the viewer.
        if (
          event.originalEvent.key !== "Escape" &&
          target instanceof HTMLElement &&
          target.closest("input, textarea, select, [contenteditable]")
        )
          event.preventDefault();
      });
      pswp.on("change", () => {
        const next = pswp.currIndex;
        setIndex(next);
        const current = latest.current;
        const photo = current.photos[next];
        if (photo) current.onChange(photo.photoId);
        if (current.hasMorePhotos && next >= current.photos.length - 2)
          current.onLoadMore();
      });
      pswp.on("openingAnimationEnd", () => {
        pswp.template?.setAttribute("data-ready", "true");
      });
      pswp.on("afterInit", () => {
        const root = pswp.template;
        root?.setAttribute("aria-label", "Photograph viewer");
        root?.focus();
        // Controls marked aria-disabled (while a choice or note is sending)
        // must not react, whichever PhotoSwipe handler is attached to them.
        root?.addEventListener(
          "click",
          (e) => {
            if (
              e.target instanceof Element &&
              e.target.closest('[aria-disabled="true"]')
            ) {
              e.stopImmediatePropagation();
              e.preventDefault();
            }
          },
          true,
        );
        // Keep Tab inside the viewer: wrap from the last control to the first.
        root?.addEventListener("keydown", (e) => {
          if (e.key !== "Tab") return;
          const controls = [
            ...root.querySelectorAll<HTMLElement>(
              'button, input, textarea, select, a[href], [tabindex]:not([tabindex="-1"])',
            ),
          ].filter((el) => !el.hasAttribute("disabled") && el.offsetParent);
          const first = controls[0];
          const last = controls[controls.length - 1];
          if (!first || !last) return;
          const active = document.activeElement;
          if (e.shiftKey && (active === first || active === root)) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && active === last) {
            e.preventDefault();
            first.focus();
          }
        });
      });
      pswp.on("destroy", () => {
        if (document.fullscreenElement) void document.exitFullscreen();
        if (!disposed) latest.current.onClose();
      });

      pswp.init();
      setPswp(pswp);
    }, 0);
    return () => {
      disposed = true;
      setHost(null);
      setPswp(null);
      window.clearTimeout(timer);
      instance?.destroy();
    };
  }, []);

  // More photographs loaded behind the viewer: extend the slides in place.
  useEffect(() => {
    if (!pswp) return;
    const known = slides.current.length;
    if (photos.length <= known) return;
    slides.current.push(...photos.slice(known).map(toSlide));
    pswp.refreshSlideContent(pswp.currIndex + 1);
  }, [photos, pswp]);

  return {
    host,
    pswp,
    index,
    retry: (photoId: string) => retries.current.get(photoId)?.(),
  };
}
