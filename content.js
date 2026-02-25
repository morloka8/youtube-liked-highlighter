// Content Script – runs on YouTube pages, highlights liked videos

const HIGHLIGHT_CLASS = "yth-liked";
const BADGE_CLASS = "yth-liked-badge";

// Inject styles once
function injectStyles() {
  if (document.getElementById("yth-styles")) return;
  const style = document.createElement("style");
  style.id = "yth-styles";
  style.textContent = `
    .${HIGHLIGHT_CLASS} {
      outline: 3px solid #ff0000 !important;
      border-radius: 8px;
      position: relative;
    }
    .${BADGE_CLASS} {
      position: absolute;
      top: 6px;
      left: 6px;
      background: #ff0000;
      color: #fff;
      font-size: 11px;
      font-weight: 700;
      padding: 2px 6px;
      border-radius: 4px;
      z-index: 10;
      pointer-events: none;
      font-family: sans-serif;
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
  const match = href.match(/[?&]v=([^&]+)/);
  return match ? match[1] : null;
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
    const response = await chrome.runtime.sendMessage({ type: "GET_LIKED_IDS" });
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

// YouTube is a SPA – watch for DOM changes to catch dynamically loaded videos
const observer = new MutationObserver(() => {
  if (likedIdSet) {
    highlightVideos(likedIdSet);
  }
});

observer.observe(document.body, { childList: true, subtree: true });

// Initial load
loadAndHighlight();

// Re-run on YouTube navigation (SPA page changes)
window.addEventListener("yt-navigate-finish", () => {
  likedIdSet = null; // reset so we can pick up URL changes
  loadAndHighlight();
});
