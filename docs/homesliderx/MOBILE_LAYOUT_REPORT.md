# HomeSliderX mobile layout release candidate

Verified code is `50f5e00` on `codex/homesliderx-mobile-layout`.

The standard mobile artboard is **390 × 192**, matching the former slider's 192 px height at the reference width. Compact is **390 × 160**. Custom dimensions remain editable. This supersedes the initial 390 × 180 proposal after the request to match the legacy height.

At a 390 px viewport, the same multi-CTA fixture occupied **301 px before and 214 px after**, including navigation. The new artwork was 180 px high in its 366 px content column. Both CTAs fit side by side. The 1440 px before and after captures were pixel-identical.

[Before, 390 px](screenshots/mobile-before-390.png) · [After, 390 px](screenshots/mobile-after-390.png)

## Implementation

| Area | Changes |
| --- | --- |
| Defaults and saved configuration | `src/homesliderx/model.js` and `mobile.js` resolve compact inheritance, validate per-slide and global mobile height fields, preserve explicit sizes, and bound the rendered slot without distorting the artwork. The existing API uses the shared validators and stores these fields in the existing JSON records. |
| Mobile conversion | The studio proposes a layout with compact typography and spacing, a side artwork rail when it fits, and horizontal CTA rows where space permits. It preserves IDs, links, media references, copy and schedules. Decorative elements remain editable in Layers. The proposal can be compared, cancelled or applied to the draft, then undone or reset. A proposal that exceeds the artboard or visibly overflows in preview is refused. |
| Public carousel | `NotificationSlider.jsx`, `Canvas.jsx` and `banner.css` share the mobile sizing rules. The carousel reserves a stable artwork height across transitions. Outside navigation is the default. Inside navigation is a separate footer inside the slider frame. Both positions keep the controls below the artwork. |
| Admin and templates | `HomeEditor.jsx` removes the standalone Legacy Slider Cards tab, edit form and action handlers. Existing records remain in the public carousel and can be converted in **HomeSliderX → Manage Slides**. All 22 built-in templates now have the compact mobile generation. The schema, two MBA example pairs, admin handbook and downloadable PDF are updated. |

Already published artboards such as 390 × 320 retain their explicit dimensions. Administrators can preview and publish an optimized draft individually. Setting a smaller global height fits old artwork proportionally, which can make it narrower. A mixed carousel reserves the tallest eligible slot until its tall designs are optimized. Before delivery is known, the loading slot reserves the standard ratio and one controls row. An exceptionally dense inherited design fits proportionally when a compact reflow would lose content.

## Verification

- Chromium rendered the public carousel at 320, 360, 375, 390, 414 and 430 px. The fixture verified aspect ratio, independent CTA clicks, visible text, element separation and controls placement. It also checked swipe, stable transitions with mixed dimensions, inside navigation, mobile preview parity, the old 320 px artboard, the conversion workflow, and the removed admin tab.
- Larger viewport coverage included 768, 1024, 1280, 1440 and 1920 px. API tests verified preset generation, legacy dimensions, validation, draft and published isolation, and settings persistence.
- HomeSliderX lint and regression checks, the required ExamEngineX and AdsManagerX tests, BooksEngineX, FileCollectionsX and Cloudflare policy checks, both production builds, handbook PDF verification and Git diff checks passed. The Cloudflare build used its fallback after an upstream cover pre-render fetch failed.

No SQL migration, API route, dependency or Cloudflare resource is required. The release remains local for approval. Production banners were not modified.
