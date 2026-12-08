// Site access. Unqlock holds two kinds: Unqork sites (`https://*.unqork.io/*`), required in the manifest and
// shared by every feature on an Unqork page, and custom domains, asked for one by one. A browser can still
// withhold or revoke either, so the background reads them (`access.state`) and tells every extension page when
// they change (`access.changed`).
//
// The prompt window, a small extension window, asks where a page cannot show the browser's own prompt, such as
// the floating menu's frame, and picks settings files where a Firefox toolbar popup cannot. The background works
// out what to request, so the window's address only names the kind of request.
export const unqork = 'https://*.unqork.io/*';
// What can be asked for: Unqork sites, the page a floating menu is on, or every saved custom domain not yet allowed.
export const accessKinds = ['unqork', 'page', 'domains'] as const;
export type AccessKind = typeof accessKinds[number];
export const isAccessKind = (value: unknown): value is AccessKind => accessKinds.includes(value as AccessKind);
// What the background does once a request from the prompt window or a Firefox toolbar popup is granted.
export const afterGrants = ['detach', 'debugger'] as const;
export type AfterGrant = typeof afterGrants[number];

export const page = '/prompt.html';
export const sizes = { access:{ width:420, height:560 }, import:{ width:460, height:640 } };

export const onUnqork = (host: string) => host.endsWith('.unqork.io');
// The grant a page's address needs: Unqork sites, or its custom domain in the form Environments saves it, so a grant
// asked for from the page is the one the domain's badge and Site access look for.
export const originFor = (url: string) => {
  const { hostname } = new URL(url);
  return onUnqork(hostname) ? unqork : '*://' + hostname + '/*';
};

// What the background reports. `page` is the page the popup acts on, when Unqlock serves it.
export interface AccessState {
  unqork: boolean;
  domains: { origin: string; granted: boolean }[];
  page: { origin: string; host: string; granted: boolean } | null;
}
export const noAccess: AccessState = { unqork:true, domains:[], page:null };

// A match pattern as people read it: "Unqork sites", "custom.test".
export function originLabel(origin: string) {
  if (origin === unqork) return 'Unqork sites';
  const match = origin.match(/^(\*|https?):\/\/([^/]+)\/\*$/);
  return match ? match[2] : origin;
}

// The tooltip on a control that needs access it does not have.
export const needs = (origin: string) => 'Needs access to ' + originLabel(origin) + '. Click to allow.';
