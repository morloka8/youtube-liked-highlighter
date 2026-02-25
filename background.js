// Service Worker – handles OAuth and YouTube API calls

const YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3";

/**
 * Get an OAuth token via chrome.identity
 */
async function getAuthToken(interactive = false) {
  return new Promise((resolve, reject) => {
    chrome.identity.getAuthToken({ interactive }, (token) => {
      if (chrome.runtime.lastError) {
        reject(chrome.runtime.lastError);
      } else {
        resolve(token);
      }
    });
  });
}

/**
 * Fetch ALL liked video IDs from the YouTube Data API (paginates automatically)
 */
async function fetchLikedVideoIds(token) {
  const ids = [];
  let pageToken = null;

  do {
    const params = new URLSearchParams({
      part: "id",
      myRating: "like",
      maxResults: "50",
      ...(pageToken ? { pageToken } : {}),
    });

    const res = await fetch(`${YOUTUBE_API_BASE}/videos?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
    });

    if (!res.ok) throw new Error(`YouTube API error: ${res.status}`);

    const data = await res.json();
    for (const item of data.items ?? []) {
      ids.push(item.id);
    }
    pageToken = data.nextPageToken ?? null;
  } while (pageToken);

  return ids;
}

// Listen for messages from the content script
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "GET_LIKED_IDS") {
    (async () => {
      try {
        // Try silent auth first, fall back to interactive
        let token;
        try {
          token = await getAuthToken(false);
        } catch {
          token = await getAuthToken(true);
        }

        // Cache in storage to avoid re-fetching on every page load
        const cache = await chrome.storage.local.get(["likedIds", "cacheTime"]);
        const now = Date.now();
        const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

        if (cache.likedIds && cache.cacheTime && now - cache.cacheTime < CACHE_TTL) {
          sendResponse({ ok: true, ids: cache.likedIds });
          return;
        }

        const ids = await fetchLikedVideoIds(token);
        await chrome.storage.local.set({ likedIds: ids, cacheTime: now });
        sendResponse({ ok: true, ids });
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
    })();
    return true; // keep message channel open for async response
  }

  if (message.type === "CLEAR_CACHE") {
    chrome.storage.local.remove(["likedIds", "cacheTime"]);
    sendResponse({ ok: true });
  }
});
