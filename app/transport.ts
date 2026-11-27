import { meetingService } from "../lib/pages-origin";

declare const __VANII_PAGES__: boolean;
export const onPages = typeof __VANII_PAGES__ !== "undefined" && __VANII_PAGES__;
const key = "vanii.pages.session";

export function setPagesSession(token?: string) {
  if (!onPages) return;
  if (token) sessionStorage.setItem(key, token);
  else sessionStorage.removeItem(key);
}

export function meetingFetch(path: string, init: RequestInit = {}) {
  if (!onPages) return fetch(path, init);
  const headers = new Headers(init.headers);
  const token = sessionStorage.getItem(key);
  if (token) headers.set("Authorization", "Bearer " + token);
  return fetch(meetingService + path, { ...init, headers, credentials: "omit" });
}
