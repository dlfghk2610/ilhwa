# Project architecture rules
- Store bid participation classification separately from bid status and share classification controls and badges across bid management and the dashboard so moving status tabs preserves classification.

- Keep internal-company and external-company performance management in the shared `PerformanceDatabase` component, branching presentation with the `external` prop so CRUD, imports, files, and participant parsing remain behaviorally consistent.
- Keep configurable technician-performance Excel/PDF generation in the shared performance report module so both formats use the same columns, row expansion, and A4 settings.
- Render dashboard backgrounds in a viewport-sized canvas with clamped edge-pixel extension so pan and zoom never expose unfilled space; scope transparent surfaces to the dashboard and leave the sidebar opaque.
- Pass page-specific header controls through AppLayout's optional headerActions slot so dashboard settings remain scoped to that page.
- Store dashboard background images per account in private storage referenced from the user's profile (with per-device-type transforms), using localStorage only as a per-user cache, so backgrounds follow the account across devices and never leak between accounts.
- Parse participant-list PDFs through the shared participant PDF module (header-column detection with registered-technician fallback, Korean cMaps served from public/cmaps) so imports stay consistent and testable.
- Create admin test/temporary accounts only through the admin-temp-accounts edge function (service role, admin check) with expiry kept in the admin-only-writable temp_accounts table, so users can never extend their own access.
- Keep bid notice links parsed from notes and user-added links (bid_participations.custom_links) in the shared bid-links module and show them only as buttons in the bid detail dialog, so imported and manual links behave the same.
- Keep per-technician overlap documents (technician_overlaps.technician_documents) in the shared overlap-tech-docs module, merging only the selected technician's files right before the participant list, so registration and PDF merge order stay consistent.
- Order career entries by certificate PDF through the shared career-pdf-order module (form-aware block parsing for 건설기술인협회/환경영향평가협회, matched by start date + name similarity, unmatched entries inserted by date without a page) and store 책임정도 in career_entries.responsibility, so order, page and role stay consistent across upload, re-match and export.

- Keep financial-certificate management in Overlaps with a financial prop; parse/match in the shared financial-certificate module and persist metadata atomically through an invoker RPC so original overlap behavior and ownership remain unchanged.

- Persist PDF-only financial-certificate entries in the owner-scoped overlap_financial_documents document, rendering virtual read-only rows only in the financial view so they never become overlap projects.

- Enforce approval and temporary-account expiry through the self-scoped is_account_active RPC and restrictive business-data policies; privileged temporary-account actions authenticate an active administrator before creating a privileged client, so browser checks cannot bypass access withdrawal.

- Keep availability-order management in the shared Overlaps page with an availability prop; store owner/technician-scoped order documents separately and feed the same ordered rows to the screen, Excel and both PDF merge flows, so base overlap and financial order remain unchanged.
