// Cloudflare Worker for doinmybest.com/os: hands everything under /os to the app on Replit.
// Route: doinmybest.com/os*  (zone doinmybest.com). The zone needs a proxied DNS record for
// doinmybest.com; with nothing else there, an AAAA record for @ pointing to 100:: does it.
// X-App-Host tells the app its public address, which passkeys are tied to (see server/auth.ts).
const APP = 'https://outlying-remarkable-hertz.replit.app';

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/os') return Response.redirect(`${url.origin}/os/${url.search}`, 301);
    const upstream = new Request(APP + url.pathname + url.search, request);
    upstream.headers.set('X-App-Host', url.host);
    return fetch(upstream, { redirect: 'manual' });
  },
};
