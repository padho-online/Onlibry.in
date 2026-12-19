# Onlibry admin handbook

Version 1.0 was prepared from repository revision `afe2c2579ccc9ef0eb9ce25c0481ad18a65641ad` on 9 December 2026 IST. Start with [the PDF manual](Onlibry_Complete_Admin_User_Manual.pdf).

Open **Admin Panel → User Manual** to read the complete web handbook. The local Vite server and the production build read the editable chapters and examples directly. The module index follows the shared admin sidebar. When adding a feature, add or update its handbook chapter and use the corresponding admin route in the chapter metadata. For the downloadable PDF, run steps 1, 4 and 5 again. Revalidate the examples and refresh relevant screenshots when their source UI or schema changes.

- [Editable chapter text](source/handbook.md) and [generated print HTML](source/handbook.print.html) contain the writing and layout.
- [Coverage inventory](coverage-inventory.md), [source controls](source/control-inventory.json) and [template validation results](template-validation.md) record the local audit.
- [JSON and import examples](examples/) include structural schemas, PDF design references, importable Instagram packs and operational import samples.
- [Screenshots and render previews](screenshots/) use local fixtures. See [capture results](source/screenshot-evidence.json) and [PDF verification](pdf-verification.json).

The reference distinguishes source-confirmed controls and defaults from visible fixture states. Current production settings, service connections, live Razorpay and social publication were outside the audit. Coverage counts include identifiable field and action entries. Conditional workflows and dynamic panel states may expose additional variations.

To regenerate from the repository root, run these from the existing environment. The fixture browser blocks nonlocal network requests. Template and PDF outputs use existing Node dependencies, Edge and Poppler. Final review uses PyMuPDF and Pillow.

1. `node docs/manuals/source/inventory.mjs`
2. `node docs/manuals/source/validate-templates.mjs`
3. `node docs/manuals/source/screenshots.mjs`
4. `node docs/manuals/source/build-manual.mjs`
5. `python docs/manuals/source/verify-manual.py`

Generate and validate the HomeSliderX JSON schema and MBA examples with `node homesliderx/examples.mjs`. The [HomeSliderX admin manual](../homesliderx/ADMIN.md) explains the editable controls and import formats.
