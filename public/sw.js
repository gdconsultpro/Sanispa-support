self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", () => {});

self.addEventListener("push", event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { /* Always show a safe fallback. */ }
  let url = "/terrain";
  if (typeof payload.url === "string" && (payload.url.startsWith("/partenaire/") || payload.url === "/terrain" || payload.url.startsWith("/terrain/")) && !payload.url.includes("\\")) url = payload.url;
  event.waitUntil(Promise.all([
    self.registration.showNotification("SANISPA Support", {
      body: typeof payload.body === "string" ? payload.body.slice(0,200) : "Votre planning a été mis à jour.",
      icon: "/sanispa-logo.png",tag: payload.tag || "sanispa-planning",data: {url},
    }),
    self.clients.matchAll({type:"window",includeUncontrolled:true}).then(clients=>{
      for(const client of clients)client.postMessage({type:"SANISPA_PLANNING_CHANGED"});
    }),
  ]));
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const path = event.notification.data?.url;
  const url = new URL(typeof path==="string" && (path.startsWith("/partenaire/") || path === "/terrain" || path.startsWith("/terrain/")) && !path.includes("\\") ? path : "/terrain",self.location.origin);
  if(url.origin!==self.location.origin)return;
  event.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(async clients=>{
    const client=clients.find(item=>new URL(item.url).origin===self.location.origin);
    if(client){await client.navigate(url.href);await client.focus();}else await self.clients.openWindow(url.href);
  }));
});
