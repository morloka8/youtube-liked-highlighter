const status = document.getElementById("status");

document.getElementById("btn-reload").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "CLEAR_CACHE" });
  status.textContent = "Lade gelikte Videos…";
  const res = await chrome.runtime.sendMessage({ type: "GET_LIKED_IDS" });
  if (res?.ok) {
    status.textContent = `✅ ${res.ids.length} gelikte Videos geladen`;
    // Push neue IDs an den aktiven Tab damit Highlights sofort aktualisiert werden
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      chrome.tabs.sendMessage(tab.id, { type: "REFRESH_HIGHLIGHTS", ids: res.ids });
    }
  } else {
    status.textContent = `❌ Fehler: ${res?.error ?? "Unbekannt"}`;
  }
});

document.getElementById("btn-clear").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "CLEAR_CACHE" });
  status.textContent = "🗑️ Cache geleert";
});
