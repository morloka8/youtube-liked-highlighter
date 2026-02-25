// Content Script – runs on YouTube pages, highlights liked videos

const HIGHLIGHT_CLASS = "yth-liked";
const BADGE_CLASS = "yth-liked-badge";

// Inject styles once
function injectStyles() {
  if (document.getElementById("yth-styles")) return;
  const style = document.createElement("style");
  style.id = "yth-styles";
  style.textContent = `
    :root {
      --tm-green: #00c896;
      --tm-green-glow: rgba(0, 200, 150, 0.35);
      --tm-green-bg: rgba(0, 200, 150, 0.08);
    }
    .${HIGHLIGHT_CLASS} {
      border-radius: 16px;
      box-shadow: 0px 0px 3px 2px var(--tm-green), 0 0 10px 3px var(--tm-green-glow);
      transition: box-shadow .25s ease, transform .25s ease;
      position: relative;
    }
    .${HIGHLIGHT_CLASS}:hover {
      transform: scale(1.01);
    }
    .${HIGHLIGHT_CLASS} #details {
      background: var(--tm-green-bg);
      border-radius: 0 0 14px 14px;
      padding-left: 10px;
      padding-bottom: 10px;
      padding-top: 4px;
      transition: background .25s ease;
    }
    .${BADGE_CLASS} {
      position: absolute;
      top: 6px;
      left: 6px;
      background: var(--tm-green);
      color: #fff;
      font-size: 11px;
      font-weight: 700;
      padding: 2px 6px;
      border-radius: 4px;
      z-index: 10;
      pointer-events: none;
      font-family: sans-serif;
    }
    ytd-thumbnail-overlay-resume-playback-renderer #progress,
    #progress.style-scope.ytd-thumbnail-overlay-resume-playback-renderer,
    ytd-playlist-thumbnail ytd-thumbnail-overlay-resume-playback-renderer #progress {
      background: var(--tm-green) !important;
      background-color: var(--tm-green) !important;
    }
  `;
  document.head.appendChild(style);
}

/**
 * Extract video ID from a YouTube thumbnail/video link element
 */
function extractVideoId(element) {
  const link = element.querySelector("a#thumbnail, a.ytd-thumbnail");
  if (!link) return null;
  const href = link.href ?? "";
  return (
    href.match(/[?&]v=([^&]+)/)?.[1] ??       // normale Videos: ?v=ID
    href.match(/\/shorts\/([^/?&]+)/)?.[1] ??  // Shorts: /shorts/ID
    null
  );
}

/**
 * Highlight all video cards on the current page that are in likedIds
 */
function highlightVideos(likedIdSet) {
  // ytd-rich-item-renderer = channel videos tab
  // ytd-video-renderer = search / sidebar results
  const renderers = document.querySelectorAll(
    "ytd-rich-item-renderer, ytd-video-renderer, ytd-grid-video-renderer"
  );

  for (const renderer of renderers) {
    const videoId = extractVideoId(renderer);
    if (!videoId) continue;

    if (likedIdSet.has(videoId)) {
      renderer.classList.add(HIGHLIGHT_CLASS);

      // Add badge if not already present
      const thumb = renderer.querySelector("ytd-thumbnail, #thumbnail");
      if (thumb && !thumb.querySelector(`.${BADGE_CLASS}`)) {
        thumb.style.position = "relative";
        const badge = document.createElement("div");
        badge.className = BADGE_CLASS;
        badge.textContent = "👍 Liked";
        thumb.appendChild(badge);
      }
    }
  }
}

let likedIdSet = null;

async function loadAndHighlight() {
  if (!likedIdSet) {
    let response;
    try {
      response = await chrome.runtime.sendMessage({ type: "GET_LIKED_IDS" });
    } catch (err) {
      // Extension wurde neugeladen – Tab muss einmal refresht werden
      if (err?.message?.includes("Extension context invalidated")) return;
      console.warn("[YT Liked Highlighter] Verbindungsfehler:", err?.message);
      return;
    }
    if (!response?.ok) {
      console.warn("[YT Liked Highlighter] Could not load liked IDs:", response?.error);
      return;
    }
    likedIdSet = new Set(response.ids);
    console.log(`[YT Liked Highlighter] Loaded ${likedIdSet.size} liked video IDs`);
  }

  injectStyles();
  highlightVideos(likedIdSet);
}

// Popup kann neue IDs pushen ohne Seitenreload
chrome.runtime.onMessage.addListener((message) => {
  if (message.type === "REFRESH_HIGHLIGHTS") {
    likedIdSet = new Set(message.ids);
    highlightVideos(likedIdSet);
  }
});

/** YouTube setzt Progressbar-Farbe per Inline-Style – JS-Override als Fallback */
function tintProgressBars() {
  document.querySelectorAll(
    "ytd-thumbnail-overlay-resume-playback-renderer #progress, " +
    "ytd-playlist-thumbnail ytd-thumbnail-overlay-resume-playback-renderer #progress"
  ).forEach(el => {
    if (el.style.backgroundColor !== "#00c896") {
      el.style.backgroundColor = "#00c896";
    }
  });
}

// YouTube is a SPA – watch for DOM changes to catch dynamically loaded videos
const observer = new MutationObserver(() => {
  if (likedIdSet) highlightVideos(likedIdSet);
  tintProgressBars();
});

observer.observe(document.body, { childList: true, subtree: true });

// Initial load
loadAndHighlight();
tintProgressBars();

// Re-run on YouTube navigation (SPA page changes)
window.addEventListener("yt-navigate-finish", () => {
  likedIdSet = null; // reset so we can pick up URL changes
  loadAndHighlight();
  tintProgressBars();
});
