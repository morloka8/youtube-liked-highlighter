// Service Worker – fetches liked video IDs from the "Liked Videos" playlist.
// No OAuth or Google Cloud needed: the user's existing YouTube browser session is used.

const LIKED_PLAYLIST_URL = "https://www.youtube.com/playlist?list=LL";
const INNERTUBE_BROWSE_URL = "https://www.youtube.com/youtubei/v1/browse";
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

/**
 * Parse a JSON object from raw HTML by finding `var <name> = {...}`.
 * Uses brace counting to find the end of the object robustly.
 */
function extractJson(html, varName) {
  const prefix = `var ${varName} = `;
  const jsonStart = html.indexOf(prefix);
  if (jsonStart === -1) throw new Error(`${varName} not found in page`);

  let depth = 0;
  let i = jsonStart + prefix.length;
  for (; i < html.length; i++) {
    const c = html[i];
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) { i++; break; }
    }
  }

  return JSON.parse(html.slice(jsonStart + prefix.length, i));
}

function extractApiKey(html) {
  return (
    html.match(/"INNERTUBE_API_KEY"\s*:\s*"([^"]+)"/)?.[1] ??
    "AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8"
  );
}

function extractVisitorData(html) {
  return html.match(/"VISITOR_DATA"\s*:\s*"([^"]+)"/)?.[1] ?? null;
}

/** Extract video IDs and next continuation token from a flat item list. */
function parseContents(items) {
  const ids = [];
  let continuationToken = null;
  for (const item of items) {
    if (item.playlistVideoRenderer?.videoId) {
      ids.push(item.playlistVideoRenderer.videoId);
    } else if (item.continuationItemRenderer) {
      continuationToken =
        item.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token ?? null;
    }
  }
  return { ids, continuationToken };
}

/**
 * Navigate ytInitialData to the playlist items and first continuation token.
 * YouTube places the token either as the last item in `contents` (continuationItemRenderer)
 * OR in a separate `continuations[]` array on the renderer – we check both.
 */
function getInitialPlaylistData(ytInitialData) {
  const renderer =
    ytInitialData
      ?.contents
      ?.twoColumnBrowseResultsRenderer
      ?.tabs?.[0]
      ?.tabRenderer
      ?.content
      ?.sectionListRenderer
      ?.contents?.[0]
      ?.itemSectionRenderer
      ?.contents?.[0]
      ?.playlistVideoListRenderer;

  const { ids, continuationToken: tokenFromContents } = parseContents(renderer?.contents ?? []);

  // Fallback: token may live in the separate `continuations` array
  const tokenFromContinuations =
    renderer?.continuations?.[0]?.nextContinuationData?.continuation ?? null;

  return { ids, continuationToken: tokenFromContents ?? tokenFromContinuations };
}

/**
 * Extract items from an InnerTube browse continuation response.
 * YouTube uses two different response shapes – we handle both.
 */
function getContinuationData(data) {
  // Shape A: onResponseReceivedActions (most common)
  const itemsA =
    data?.onResponseReceivedActions?.[0]?.appendContinuationItemsAction?.continuationItems;
  if (itemsA) return parseContents(itemsA);

  // Shape B: continuationContents (alternative)
  const plc = data?.continuationContents?.playlistVideoListContinuation;
  if (plc) {
    const { ids, continuationToken: tokenFromContents } = parseContents(plc.contents ?? []);
    const tokenFromContinuations =
      plc.continuations?.[0]?.nextContinuationData?.continuation ?? null;
    return { ids, continuationToken: tokenFromContents ?? tokenFromContinuations };
  }

  return { ids: [], continuationToken: null };
}

/** POST a continuation request to the InnerTube browse API. */
async function fetchContinuation(apiKey, continuationToken, visitorData) {
  const client = { clientName: "WEB", clientVersion: "2.20240101.00.00" };
  if (visitorData) client.visitorData = visitorData;

  const res = await fetch(`${INNERTUBE_BROWSE_URL}?key=${apiKey}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      context: { client },
      continuation: continuationToken,
    }),
  });
  if (!res.ok) throw new Error(`InnerTube continuation error: ${res.status}`);
  return res.json();
}

/** Fetch ALL liked video IDs by paginating through the LL playlist. */
async function fetchAllLikedIds() {
  const res = await fetch(LIKED_PLAYLIST_URL, { credentials: "include" });
  if (!res.ok) throw new Error(`Playlist fetch failed: ${res.status}`);
  const html = await res.text();

  if (!html.includes("ytInitialData")) {
    throw new Error("Nicht bei YouTube angemeldet");
  }

  const ytInitialData = extractJson(html, "ytInitialData");
  const apiKey = extractApiKey(html);
  const visitorData = extractVisitorData(html);

  const allIds = [];
  let { ids, continuationToken } = getInitialPlaylistData(ytInitialData);
  allIds.push(...ids);

  while (continuationToken) {
    const contData = await fetchContinuation(apiKey, continuationToken, visitorData);
    ({ ids, continuationToken } = getContinuationData(contData));
    allIds.push(...ids);
  }

  return allIds;
}

// ── Message handler ──────────────────────────────────────────────────────────

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "GET_LIKED_IDS") {
    (async () => {
      try {
        const cache = await chrome.storage.local.get(["likedIds", "cacheTime"]);
        const now = Date.now();

        if (cache.likedIds && cache.cacheTime && now - cache.cacheTime < CACHE_TTL) {
          sendResponse({ ok: true, ids: cache.likedIds });
          return;
        }

        const ids = await fetchAllLikedIds();
        await chrome.storage.local.set({ likedIds: ids, cacheTime: now });
        sendResponse({ ok: true, ids });
      } catch (err) {
        sendResponse({ ok: false, error: err.message });
      }
    })();
    return true;
  }

  if (message.type === "CLEAR_CACHE") {
    chrome.storage.local.remove(["likedIds", "cacheTime"]);
    sendResponse({ ok: true });
  }
});
