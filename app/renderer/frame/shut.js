// The first script of an imported theme's page: names no content policy covers go before the theme runs. Main shuts their network as well
// (shutNetwork in main.js), so a theme that finds them again in a child window reaches nobody.
for (const k of ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "RTCIceTransport", "WebTransport"]) delete globalThis[k];
