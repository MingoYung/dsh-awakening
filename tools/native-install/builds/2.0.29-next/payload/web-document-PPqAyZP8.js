import { loadCarrier, serveCarrierAsset } from "./native-boot-carrier.mjs";
import { r as NATIVE_ACCESS_HEADER } from "./desktop-contract-2kCRj8Bl.js";
import { extname, resolve, sep } from "node:path";
import { readFile } from "node:fs/promises";
//#region src/web-document.ts
/** Local Web document and authenticated HTTP forwarding for the application window. */
const MIME = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".svg": "image/svg+xml",
	".json": "application/json",
	".woff2": "font/woff2",
	".png": "image/png",
	".ico": "image/x-icon"
};
/** Pre-Cordis boot promise injected into the application index, matching upstream Desktop. */
const APP_BOOT_SCRIPT = "<script>globalThis.__DSH_BOOT_READY__ = Promise.withResolvers()<\/script>";
const LIGHT_BOOT_TOKENS = `background: #fff !important;
  --dsw-alias-bg-base: #fff;
  --dsw-alias-label-primary: #0f1115;
  --dsw-alias-label-secondary: #61666b;
  --dsw-alias-label-tertiary: #81858c;
  --dsw-alias-border-l2: rgb(0 0 0 / 10%);
  --dsw-alias-brand-primary: #0f1115;`;
const DARK_BOOT_TOKENS = `background: #000 !important;
  --dsw-alias-bg-base: #000;
  --dsw-alias-label-primary: #f9fafb;
  --dsw-alias-label-secondary: #cfd3d6;
  --dsw-alias-label-tertiary: #adb2b8;
  --dsw-alias-border-l2: rgb(255 255 255 / 12%);
  --dsw-alias-brand-primary: #f9fafb;`;
const PRE_BOOT_DARK_RULES = `html:not([data-ds-theme-source]):has(#root:empty), html:not([data-ds-theme-source]):has([data-dsh-boot]) { color-scheme: dark; background: #000 !important; }
html:not([data-ds-theme-source]) body:has(#root:empty), html:not([data-ds-theme-source]) body:has([data-dsh-boot]) { background: #000 !important; --dsw-alias-label-primary: #f9fafb; }
html:not([data-ds-theme-source]) [data-dsh-boot] {
  ${DARK_BOOT_TOKENS}
}`;
/**
* Cover both the empty document and the official boot page; normal UI keeps its own palette.
* Light (#fff) is the base fallback so failed or unavailable OS theme detection renders white;
* dark renders black (#000). Once Host boot injections set `html[data-ds-theme-source]` and
* `body[data-ds-dark-theme]`, the loading surface tracks `body[data-ds-dark-theme]`.
*/
function loadingStyle(theme = "system") {
	const preBootDark = theme === "dark" ? `\n${PRE_BOOT_DARK_RULES}` : theme === "system" ? `\n@media (prefers-color-scheme: dark) {\n${PRE_BOOT_DARK_RULES}\n}` : "";
	return `<style id="dsh-next-loading-style">
html:has(#root:empty), html:has([data-dsh-boot]) { color-scheme: light; background: #fff !important; }
body:has(#root:empty), body:has([data-dsh-boot]) { background: #fff !important; --dsw-alias-label-primary: #0f1115; }
[data-dsh-boot] {
  ${LIGHT_BOOT_TOKENS}
}${preBootDark}
html:has(body[data-ds-dark-theme]):has(#root:empty), html:has(body[data-ds-dark-theme]):has([data-dsh-boot]) { color-scheme: dark; background: #000 !important; }
body[data-ds-dark-theme]:has(#root:empty), body[data-ds-dark-theme]:has([data-dsh-boot]) { background: #000 !important; --dsw-alias-label-primary: #f9fafb; }
body[data-ds-dark-theme] [data-dsh-boot] {
  ${DARK_BOOT_TOKENS}
}
</style>`;
}
/**
* Read an application-owned static asset; the index waits for asynchronous Host injections.
* @param request - Local application request.
* @param root - Packaged Web dist directory.
* @returns Static response, or a missing/invalid path response.
*/
const nativeBootCarriers = new Map();
async function serveWebDocument(request, root, waitForHost = true, loadingTheme = "system", nativeBoot) {
	if (!["GET", "HEAD"].includes(request.method)) return new Response(null, { status: 405 });
	const url = new URL(request.url);
	let pathname;
	try {
		pathname = decodeURIComponent(url.pathname);
	} catch {
		return new Response(null, { status: 400 });
	}
	const nativeAllowed = waitForHost && nativeBoot && nativeBoot.safeMode === false && nativeBoot.recoveryMode === false;
	if (pathname.startsWith("/assets/dsh-awakening-native/")) {
		if (!nativeAllowed) return new Response(null, { status: 404 });
		const revision = /^\/assets\/dsh-awakening-native\/([a-f0-9]{24})\//.exec(pathname)?.[1];
		const entry = revision ? nativeBootCarriers.get(revision) : null;
		if (!entry || entry.home !== nativeBoot.home || entry.carrier.profile !== nativeBoot.profile) return new Response(null, { status: 404 });
		return await serveCarrierAsset(request, entry.carrier) ?? new Response(null, { status: 404 });
	}
	const target = resolve(root, "." + (pathname === "/" ? "/index.html" : pathname));
	const directory = resolve(root);
	if (!target.startsWith(directory + sep)) return new Response(null, { status: 403 });
	let body;
	try {
		body = await readFile(target);
	} catch (error) {
		if (error.code === "ENOENT") return new Response(null, { status: 404 });
		throw error;
	}
	let carrier = null;
	if (nativeAllowed && request.method === "GET" && (pathname === "/" || pathname === "/index.html")) {
		const activeRevisions = [...nativeBootCarriers.entries()].filter(([, entry]) => entry.home === nativeBoot.home).map(([revision]) => revision);
		carrier = await loadCarrier(nativeBoot, { activeRevisions });
		if (carrier) {
			nativeBootCarriers.delete(carrier.revision);
			nativeBootCarriers.set(carrier.revision, { home: nativeBoot.home, carrier });
			while (nativeBootCarriers.size > 2) nativeBootCarriers.delete(nativeBootCarriers.keys().next().value);
		}
	}
	const content = waitForHost && (pathname === "/" || pathname === "/index.html") ? body.toString().replace("<head>", "<head>" + loadingStyle(loadingTheme) + APP_BOOT_SCRIPT + (carrier?.head ?? "")) : new Uint8Array(body);
	return new Response(request.method === "HEAD" ? null : content, { headers: { "content-type": MIME[extname(target)] ?? "application/octet-stream" } });
}
/**
* Exchange the Host launch URL for an authority-bound browser cookie.
* @param url - Authenticated URL reported by the owned Host process.
* @returns Cookie header for requests forwarded to that Host.
*/
async function authenticateWebHost(url, nativeToken) {
	const response = await fetch(url, {
		redirect: "manual",
		...nativeToken ? { headers: { [NATIVE_ACCESS_HEADER]: nativeToken } } : {}
	});
	const cookie = response.headers.get("set-cookie");
	await response.body?.cancel();
	if (response.status !== 303 || cookie === null) throw new Error("Desktop Host authentication failed");
	const end = cookie.indexOf(";");
	return end < 0 ? cookie : cookie.slice(0, end);
}
/**
* Response headers not relayed to the renderer. `set-cookie` would hand the
* Host's authentication cookie to the page's cookie jar, which the shell owns
* instead; the rest describe the Node `fetch` connection (its encoding, length,
* and hop-by-hop transport), which Chromium never sees.
*/
const WITHHELD_RESPONSE_HEADERS = [
	"set-cookie",
	"content-encoding",
	"content-length",
	"transfer-encoding",
	"connection",
	"keep-alive",
	"te",
	"trailer",
	"upgrade",
	"proxy-authenticate",
	"proxy-authorization"
];
/** Host routes whose responses carry immutable cache headers keyed by a per-process revision. */
const PLUGIN_BUNDLE_PATH = /^\/plugins\//u;
/**
* Forward local application requests to its authenticated Host, preserving streaming and cancellation.
* Plugin bundle responses lose their `cache-control` for `no-store`: the Host marks them immutable
* under a revision that changes every launch, so Chromium's disk cache would only accumulate bundles
* no later launch can reuse.
* @param request - Request from the application origin.
* @param host - Owned Host URL.
* @param cookie - Host-issued authentication cookie.
* @returns Host response without connection-level headers.
*/
async function forwardWebRequest(request, host, cookie, nativeToken) {
	const source = new URL(request.url);
	const origin = request.headers.get("origin");
	const initiatorOrigin = request.initiatorOrigin;
	if (source.protocol !== "dsh-app:" || source.host !== "app" || source.username || source.password || !nativeToken) return new Response(null, { status: 403 });
	if (origin !== null && origin !== "dsh-app://app") return new Response(null, { status: 403 });
	if (initiatorOrigin !== void 0 && initiatorOrigin !== "dsh-app://app") return new Response(null, { status: 403 });
	if (source.pathname === "/inspector/devtools/devtools_app.html" && ["GET", "HEAD"].includes(request.method)) {
		const endpoint = new URL(host);
		if (endpoint.protocol !== "http:" || endpoint.hostname !== "127.0.0.1" || endpoint.username || endpoint.password) return new Response(null, { status: 503 });
		endpoint.pathname = "/inspector/devtools/cdp";
		endpoint.search = "";
		endpoint.hash = "";
		for (const id of source.searchParams.getAll("clientSourceId")) endpoint.searchParams.append("clientSourceId", id);
		const connection = endpoint.host + endpoint.pathname + endpoint.search;
		if (source.searchParams.getAll("ws").length !== 1 || source.searchParams.get("ws") !== connection || source.searchParams.has("wss")) {
			source.searchParams.delete("wss");
			source.searchParams.set("ws", connection);
			return new Response(null, {
				status: 302,
				headers: {
					location: source.href,
					"cache-control": "no-store"
				}
			});
		}
	}
	const target = new URL(host);
	target.pathname = source.pathname;
	target.search = source.search;
	const headers = new Headers(request.headers);
	for (const name of [
		"host",
		"origin",
		"cookie",
		"sec-fetch-site",
		NATIVE_ACCESS_HEADER
	]) headers.delete(name);
	headers.set("cookie", cookie);
	headers.set(NATIVE_ACCESS_HEADER, nativeToken);
	headers.set("origin", target.origin);
	headers.set("sec-fetch-site", "same-origin");
	const init = {
		method: request.method,
		headers,
		body: request.body,
		signal: request.signal,
		duplex: "half",
		redirect: "manual"
	};
	const response = await fetch(target, init);
	const outgoing = new Headers(response.headers);
	for (const name of WITHHELD_RESPONSE_HEADERS) outgoing.delete(name);
	if (PLUGIN_BUNDLE_PATH.test(source.pathname)) outgoing.set("cache-control", "no-store");
	return new Response(response.body, {
		status: response.status,
		headers: outgoing
	});
}
//#endregion
export { serveWebDocument as a, loadingStyle as i, authenticateWebHost as n, forwardWebRequest as r, APP_BOOT_SCRIPT as t };
