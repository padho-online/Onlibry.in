# HomeSliderX V2.0 admin manual

Open **Admin → Home Editor → HomeSliderX V2.0**. Use **Dashboard** to see counts and **Manage Slides** to edit, duplicate, schedule, deactivate, archive or delete unpublished slides. Existing cards appear in the same list. Choose **Create editable draft** to bring one into the studio. The original card keeps serving until its published replacement becomes eligible.

## Create and arrange a banner

1. Choose **New banner** or **Template Library → Use as new banner**. Enter a title that describes the campaign.
2. Select the target device and add an element by clicking its name or dragging it from **Elements**. Drag an element to move it. On a selected element, drag the lower-right handle to resize or the upper handle to rotate. Numeric placement controls offer a keyboard and touch alternative.
3. Select elements with Shift, Ctrl or Command, or use **Layers**. A group selects together and moves as one. Use **Group**, **Ungroup**, **Align / distribute** or **Layer order**. Drag a layer in the list to reorder it. Use **Hide** to exclude a layer and **Lock** to protect it while editing. Hidden layers remain in the configuration.
4. Use **Grid**, **Snap** and **Rulers** on the canvas. Snap aligns to an 8 px grid or nearby element edges and centers. Use **Zoom** for precise placement and **Fullscreen** for more room. The active device and design dimensions appear above the canvas.
5. **Undo** and **Redo** cover draft editing in the current session. **Save draft** persists the draft. Autosave runs after 1.6 seconds of editing inactivity and checks revisions. If an unfinished edit is found on this browser, choose **Recover local draft** or **Discard recovery**. Keep a JSON export for an independent backup.
6. In a focused canvas, use Ctrl/Command+A, C, V, D, G, Shift+G, Z, Shift+Z or Y, and S for select, copy, paste, duplicate, group, ungroup, undo, redo and save. Delete removes unlocked selection, arrow keys nudge it, Shift+arrow nudges ten design pixels, and Esc clears selection. Clipboard operations are scoped to this workspace.
7. Drag the slide thumbnails or use the adjacent arrow controls. **Manual** order uses these positions. **Priority** uses the slide's priority first. **Random** shuffles the visible set for that page instance.

## Responsive designs

| Device | Default canvas | Viewport begins at |
| --- | ---: | ---: |
| Desktop | 1440 × 535 | 1280 px |
| Laptop | 1024 × 381 | 1024 px |
| Tablet | 768 × 286 | 768 px |
| Mobile | 390 × 192 | 0 px |
| Custom | 1600 × 595 | 1600 px by default |

Desktop, laptop and tablet share the default **2.69:1** frame ratio. The rendered frame height follows the banner width and the saved slider settings. Layer placement and boxes follow horizontal and vertical proportions across the entire frame. Text, spacing and strokes scale together, and media keeps the selected fit. Mobile keeps its own compact layout and aspect ratio. Adjust each canvas in **Canvas dimensions**. A missing layout inherits a proportional laptop layout, a proportional tablet layout or a compact mobile composition. Use **Auto Responsive** on Desktop to generate the laptop and tablet layouts. **Copy layout** copies the other device's dimensions and composition. **Reset layout** returns a device to inheritance or clears the desktop canvas. **Custom → Minimum viewport** sets the breakpoint that takes precedence when reached.

An empty Custom canvas does not replace the standard device canvas. Add visible artwork or change its background to use the custom breakpoint in the carousel and live previews. Opening the Custom tab alone does not save a new canvas.

**Match frame ratio** applies the configured responsive ratio to the current draft canvas. It preserves each layer's horizontal placement and vertical proportions, so you can fine-tune the design at that ratio. The **Slider Settings → Responsive dimensions** section sets the shared **Ratio preset** (16:9, 21:9, 3:1, 2.69:1, 4:1 or Custom in the 1–6 range), min/max height, **Height mode** (Responsive, Fixed or Auto), and **Layout mode** (Full or Contained with container/max width). Clear **Link Ratios** to override Desktop, Laptop and Tablet ratios independently. Desktop, laptop and tablet visibility, columns and navigation visibility are also separate from mobile. Zero min/max values leave that bound open; a nonzero minimum must not exceed a nonzero maximum.

In **Mobile**, choose **Compact** (390 × 160), **Standard** (390 × 192, matching the former mobile card's 192 px height at the reference width), or **Custom** to use the current mobile canvas dimensions. Click **Optimize Mobile Layout**, compare **Show original** and **Show optimized**, then apply or cancel. The proposal reflows copy and artwork, shrinks text and spacing, places CTAs side by side where they fit, and hides decorative layers while keeping them in Layers. If the content cannot fit, raise the custom height and retry. Apply updates only the draft. Use **Undo** or **Reset layout** to change it, and publish when ready. Existing saved dimensions remain in effect until you edit them.

**Preview viewport** shows the chosen device composition at a width the editor can display. In **Slider Settings**, **Mobile height** is the target at a 390 px banner width. Enter 0 to use each slide's aspect ratio. **Mobile min height** and **Mobile max height** set rendered pixel bounds, with 0 leaving that bound open. A nonzero **Mobile height** on a slide overrides the global target and still uses the global bounds. The artwork keeps its aspect ratio within the reserved space. For a consistent compact carousel, optimize existing tall layouts as well as new ones. The slider reserves the tallest eligible slot so navigation does not shift the page.

**Live device preview** updates as settings change. It offers Desktop (1440 px), Laptop (1100 px), Tablet landscape (1024 px), Tablet portrait (820 px), Mobile landscape (430 px), Mobile (390 px) and a custom width from 240 to 1920 px. The status line shows the real rendered width, height and ratio plus the configured ratio, fixed-height or automatic-height mode. Hidden devices show a message instead of a slider. Preview samples a built-in template when no slide is selected. It does not save or publish anything.

**Slider Settings** is divided into collapsible sections: **Live device preview**, **Responsive dimensions**, **Device visibility and columns**, **Slider behaviour**, **Navigation controls**, **Advanced appearance** and **Mobile layout**. Invalid values show an error and disable **Save slider settings**. **Restore last saved** discards unsaved changes after confirmation. **Reset to defaults** loads the defaults for review before saving. Settings persist through the existing settings API and apply to public playback after saving and the short delivery cache.

**Mobile nav position** defaults to Outside, below the artwork. Inside puts the controls on a dedicated footer in the slider frame. Arrows and dots use that row in either position, and touch swipe works on the artwork. Set autoplay and pause behavior in **Slider behaviour**.

## Element and background controls

All elements use independent X/Y coordinates, width, height, rotation, z-order, group, opacity, lock and visibility. Their animations are None, Fade, Rise, Slide and Zoom with duration, delay and easing. Appearance controls include fill, gradient type/angle/end color, foreground, padding, border width/style/color, radius and shadow. Layer order is from the bottom of the JSON array to the top of the array.

| Element | Controls and use |
| --- | --- |
| Heading, paragraph, variable | Editable text and tokens, system/Arial/Georgia/Consolas/Inter font stacks, size, weight, italic, underline, strike, alignment including justification, vertical placement, letter/word spacing, line height, wrapping, clipping or visible overflow, case, outline, glow, shadow and gradient text. |
| Rich | Same typography. **Add formatted run** divides text into individually formatted pieces. Each run can have its own text, bold, italic, underline, strike, color, link and new-tab setting. |
| Image, SVG, QR | Choose an existing library asset, upload a supported image, or enter a safe image URL. Supply descriptive alt text. Set fit, focal point, blur, brightness, contrast, saturation, flips and mask. QR accepts a ready-made QR image. Retain quiet space around the code. |
| Video | Enter an HTTPS or site-relative video URL and an accessible label. Inline videos have browser playback controls. Background video is muted and loops when motion is allowed. |
| Button and link | Edit the label, URL and new-tab choice. Choose the button's icon and position, solid/outline/ghost/gradient style, automatic/fixed/full width, independent normal/hover/focus/active colors and lift or scale interaction. Set clear focus and text contrast. |
| Icon, badge | Type a glyph or label, then style, size and position it. Give meaningful standalone icons an accessible label. |
| Shape, divider, pattern | Rectangle, ellipse, triangle or diamond, small line blocks, and dot/line/check patterns. Change position, opacity and fills separately. |
| Card, container | Editable decorative blocks. Add other elements above them and group related layers. |
| Countdown | Set an ISO timestamp with a UTC offset. The countdown updates on the rendered banner and stops at zero. |

Choose **Add background** in the inspector to add up to six layers. Select color, image, video or pattern and adjust layer opacity, fill and gradient. Use **Send back**, **Bring forward** and **Remove layer** to arrange overlays. For a color overlay, add a color layer above the media and lower its opacity. For an image crop, use Cover and tune its focal point or choose a mask. Preview collisions and contrast after placement. The contrast figure compares the selected foreground and base fill. Check gradients, transparency and media manually.

**Media Library** shares Onlibry's existing R2 image library. Search by name prefix or MIME, upload PNG/JPEG/WebP or sanitized SVG, then choose **Use image**. Choose a selected element or background's **Replace** control to update it in place. Content-based reuse avoids duplicate uploads. Published or versioned banner artwork stays referenced even after editing. Use only assets suitable for public promotion. Use **Brand Kit** for the official logo, colors, emerald gradient, text and button presets, or save a selected group for insertion into another design.

Use **Link** to pick common Onlibry routes or search books, files, mock tests and quizzes. For a specific collection, article, plan or current affairs edition, paste its exact Onlibry path. **Scheduling and Targeting → Slide playback and banner link** configures an optional full-banner link. Individual links receive their own pointer and keyboard targets. External links opened in a new tab use noopener and noreferrer.

## Templates and files

The template library contains 20 starter designs and two MBA semester promotions. Filter by name or category, select a template, and check Desktop, Laptop, Tablet and Mobile previews. **Apply to current draft** replaces its design and full-banner link while keeping its title and schedule. Use Undo to restore the previous design. Reapply an immutable built-in template to recover its original design. Duplicate a template to make a reusable copy. Choose **Save current draft as template**, then rename, categorize, export or delete the custom template in the library. Shared templates are copied into designs. Deleting a template does not remove any slide.

| Download | JSON | HTML |
| --- | --- | --- |
| MBA Semester 1 | [JSON](../manuals/examples/homesliderx-mba-semester-1.json) | [HTML](../manuals/examples/homesliderx-mba-semester-1.html) |
| MBA Semester 3 | [JSON](../manuals/examples/homesliderx-mba-semester-3.json) | [HTML](../manuals/examples/homesliderx-mba-semester-3.html) |

Both examples use the site's official logo and link to the relevant Books Collections semester. Use **Import template** to save a reusable copy or import from the matching studio code editor and apply it to the current draft.

The [machine-readable JSON schema](../manuals/examples/homesliderx.schema.json) defines the properties, defaults, types and ranges. The runtime also checks byte size, schema version, recognized devices, unique IDs per layout, link safety, valid schedule windows and timezone, required publishing labels and available managed assets. A design can have up to 60 elements per device, six background layers per device, five device layouts and 24 formatted runs per text element. Compact input and normalized banner JSON can each use up to 800 KiB (819,200 UTF-8 bytes). Source files have separate allowances for JSON indentation and canonical HTML markup. The workspace supports 40 studio slides and 50 custom templates or brand groups.

In **JSON**, edit the canonical configuration, validate, format, preview, copy, import or export it. Choose **Apply JSON to draft** to use a valid edit in the studio. In **HTML**, edit the exported structure, preview and apply a valid conversion. The canonical article contains JSON metadata in data attributes. Each device is a section with its dimensions and backgrounds in a data attribute, and each layer is an expected semantic tag with a data-element object. Rich text uses adjacent spans with data-run metadata. Nested or arbitrary markup, style attributes, scripts and executable SVG are rejected. Import HTML only through the studio. It is an authoring interchange format whose final layout is rendered by Onlibry.

Choose **PNG** or **WebP** to export the active layout. Video, animations and click behavior are excluded. Remote images need compatible CORS headers for raster export. Canvas export can differ for newer CSS gradients, clipping, masks and fonts. Preview the downloaded image before sharing.

## Variables

Search **Dynamic variables** on a text element. Insert a token and enter a fallback if the catalog value is unavailable. The picker shows live values when already loaded and labels its sample values.

| Token | Data |
| --- | --- |
| `{{books.total}}` / `{{books.free}}` | Published books and books marked free to read |
| `{{files.total}}` | Visible file count |
| `{{mockTests.total}}` / `{{quizzes.total}}` | Active entries in the main D1 exam catalogs |
| `{{countdown.remaining}}` | Ticking time until the slide's expiry. Use a Countdown element for a separately configured target. |

## Publishing and playback

1. In **Scheduling and Targeting**, enter an optional ISO timestamp such as `2027-01-01T09:00:00+05:30`. Enter an expiry after the start. Enter both daily times in 24-hour format. Overnight windows are supported. **Timezone** defaults to Asia/Kolkata and applies to the daily window.
2. Set the audience to all, guest, signed-in, subscriber or non-subscriber. Subscriber status is based on an active dated SubscriptionX plan. Choose eligible devices or leave every box empty for all devices. Audience eligibility applies to banner delivery. Treat all published artwork as public marketing content.
3. Check every supported device in Preview. Supply accessible image and link labels. Use distinct link names and visible focus styles. Choose **Publish / schedule**. A start in the future retains the current live version until the new snapshot takes over. Expiry removes the selected snapshot. Daily windows, audience and device rules continue to apply.
4. Use **Version History** to save a checkpoint or restore a version into the draft. **Publish this version** rolls the live banner back atomically and clears the old start and expiry dates. The saved audience and daily windows still apply. **Deactivate** hides a slide temporarily. **Archive** hides it and keeps history. Delete is available only for drafts without version references.
5. In **Slider Settings**, set responsive frame ratios, bounds and container width; device visibility and columns; autoplay, duration, slide transition/effect, transition duration, loop, swipe, keyboard arrows, reduced-motion behavior, pause on hover/touch/interaction, progress bar and ordering; navigation arrows and dots, placement (bottom, top, outside, outside-top), size, colors, opacity, dot size/gap and per-device visibility; background, alignment, overflow, shadow, border, radius and background image fit; and mobile height and navigation position. Per-slide transition and timing fields override these settings when set. With reduced motion, motion and autoplay are disabled unless **Respect reduced motion** is cleared. Global settings take effect after **Save slider settings** and the short delivery cache.

## Analytics and troubleshooting

Load a UTC date range in **Analytics**. Impressions count a visible card of at least half its area for at least one second in an active tab. Estimated unique impressions count the first view per tab session and device category. Clicks are attributed to banner, button or link IDs. CTR divides clicks by impressions for the selected range. **Export CSV** exports the displayed breakdown. **Reset analytics** clears historical counters after confirmation. Legacy cards start tracking when converted and published. Anonymous best-effort counts can miss blocked requests or repeat sessions.

| Issue | Resolution |
| --- | --- |
| Draft revision changed | Reload the selected slide. Compare the latest server draft with the local recovery copy before saving. |
| Invalid URL, date or color | Follow the field path in the error. Use site paths or HTTPS, explicit UTC offsets, and six- or eight-digit hex colors. |
| Missing image at publication | Reselect an active asset or correct the URL and alt text. An external host can block loading or export. |
| Slide missing from carousel | Check the published snapshot, start/expiry, daily hours, audience, device and archive state. Allow for short cache propagation. |
| Copy or download fails | Allow browser clipboard/download access or select and copy the source manually. |
| Visual editor unavailable | Check the owner session, Worker hostname and the HomeSliderX migration in the existing database. |

Course, university and semester targeting is unavailable because the authenticated audience read has no trusted values for those attributes. File free totals and collection/plan variables require scoped upstream data and are unavailable. Custom font uploads, URL-to-QR generation, video uploads to the shared image library and editable inline SVG markup are outside this release. Use existing font stacks, QR artwork, a hosted video URL and a sanitized SVG asset.
