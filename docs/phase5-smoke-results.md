# Phase 5 browser smoke results (task 13.1)

Run against the local stack (SAM Local :3000, Vite :5173, DynamoDB Local :8000, MinIO :9000/9001, all already running and reused) with the chrome-devtools MCP. Test disk "Smoke disk": one photo (70 B PNG), one letter, one link, saved once (created through the API, then shared and managed through the real UI). No tokens or signed URLs are recorded here.

Recipient checks ran in an isolated browser context at a 320x640 mobile viewport with `prefers-reduced-motion: reduce` emulated.

| # | Check | Result | Observation |
|---|-------|--------|-------------|
| 1 | My Disks status, Share dialog open | Pass | Card showed "LINK OFF", then "SHARED". Dialog opened with focus on its heading. |
| 2 | Turn link on (`PUT` with Authorization) | Pass | Link appeared, live region said "Sharing is on". |
| 3 | Copy link | Pass | "Link copied to your clipboard" announced. |
| 4 | Turn off, then on | Pass | "Sharing is off" (copy disabled), then on again gave the same link back. |
| 5 | Make a new link | Pass | Alertdialog "Keep this link" has default focus. New link replaced the old one, announcement shown. |
| 6 | Recipient `/d#s=<token>` in a fresh context | Pass | Sleeve, "Open it", reading screen ("Disk ready", 1 photo 1 letter 1 link), desk with all three items. |
| 7 | Open photo and letter, Keep this | Pass | Photo: `POST /shared/files/<id>/download` 200 (preflight 200), then S3 GET 200. Letter: "Download started". Esc closed the modal and focus returned to the opener. |
| 8 | Copy link on the tag | Pass | "Link copied" announced. |
| 9 | Reload on the desk | Pass | Fragment still in the address bar, the sleeve showed the disk again, "Skip the intro" reached the desk. (Reload returns to the sleeve step by design; the step lives in the UI store.) |
| 10 | Eject | Pass | Returns to the sleeve with the fragment intact. |
| 11 | Bogus token | Pass | "Link unavailable" screen, "We can't find that disk." |
| 12 | Sharing off, then Keep on an open photo | Pass | Desk replaced by "This disk was taken back." (`410`). |
| 13 | Creator preview `/disks/<id>/preview` | Pass | Preview banner, sleeve then desk. Copy link on the tag is disabled with "Keep this is off in preview." Back to editing navigated to `/disks/<id>`. |
| 14 | Reduced motion | Pass | `matchMedia` true, 0 running animations on sleeve and desk. |
| 15 | 320 px, no horizontal scroll | Pass | `scrollWidth` 320 = `innerWidth` 320 on sleeve and desk. Mobile emulation at 160 px reports a 215 px layout viewport with no overflow, so a true 200% zoom was not tested. |
| 16 | Focus ring on felt | Pass | Tabbing to "Skip to content" and "Eject": `:focus-visible`, solid 3 px `rgb(230,169,43)` (mustard). Focus on paper was not measured here. |
| 17 | Console clean | Pass with note | No warnings. One error on the recipient page: `GET /favicon.ico` 404 (no favicon in `frontend/`). The expected 410 console line appears after sharing is turned off. No token or signed URL was logged. |
| 18 | No token in any URL sent to S3 | Pass | 1 S3 request in the recipient page's resource timing, 0 URLs contained the sharing token, none of the API URLs had a signature. The fragment is never sent to a server. |
| 19 | `no-referrer` and CORS | Pass | `<meta name="referrer" content="no-referrer">` present. Cross-origin `GET /shared/disk`, `POST /shared/files/<id>/download` (with preflight), `PUT /disks/<id>/sharing` and `GET /disks/<id>/sharing` with Authorization all succeeded. A browser-made photo upload `PUT` to S3 and the `POST`s for disk creation were not exercised in the browser (disk and photo were created via curl). |
| 20 | `noindex` | Pass | `meta[name=robots]` = `noindex` on the recipient page. |
| 21 | SAM Local log | Pass | 0 matches for `X-Amz-Signature`, the sharing tokens, or the management token. |

## Bugs and notes

- No Phase 5 bug found.
- Minor, outside Phase 5: `frontend/index.html` has no favicon link, so every page load logs a 404 for `/favicon.ico`. Adding an icon (or `<link rel="icon" href="data:,">`) would silence it.
- Not covered: VoiceOver, contrast on paper/walnut/slate (task 13.2), and 200% browser zoom.
- A few `curl` calls to the API from the shell hung after the browser session started (odd shell output, a mangled path in the SAM log); the browser flows were unaffected and the 404 for the old link and 200 for the new link were instead confirmed by the UI behaviour (new link opened the disk). The old-link refusal was not independently re-checked after the hang.
