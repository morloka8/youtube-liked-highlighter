const status = document.getElementById("status");

document.getElementById("btn-login").addEventListener("click", async () => {
  status.textContent = "Anmeldung läuft…";
  const res = await chrome.runtime.sendMessage({ type: "GET_LIKED_IDS" });
  if (res?.ok) {
    status.textContent = `✅ ${res.ids.length} gelikte Videos geladen`;
  } else {
    status.textContent = `❌ Fehler: ${res?.error ?? "Unbekannt"}`;
  }
});

document.getElementById("btn-clear").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "CLEAR_CACHE" });
  status.textContent = "🗑️ Cache geleert";
});
