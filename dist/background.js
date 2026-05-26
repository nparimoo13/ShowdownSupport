const s = {
  enabled: !0,
  aggressiveness: "balanced",
  showDamage: !0,
  highlightButtons: !0,
  position: "right"
};
chrome.runtime.onInstalled.addListener(async () => {
  (await chrome.storage.sync.get("shsupport.settings"))["shsupport.settings"] || await chrome.storage.sync.set({ "shsupport.settings": s });
});
