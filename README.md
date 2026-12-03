# RS Checklist — split frontend

Upload all six website files to the same GitHub Pages directory as the existing index.html. Keep your existing sw.js, manifest.webmanifest, icons and other assets. No build step or new Supabase setup is needed. The uploaded source's Supabase project and publishable key are retained.

If sw.js precaches files, add styles.css, defaults.js, app.js, cloud.js and config.js to its asset list and bump its cache version. The original service worker was not supplied, so it is not modified here. Test offline use and refresh after deployment.

The frontend behavior and JSON storage format are unchanged. Supabase remains the backend; streak calculations remain client-side. Export a backup before deployment. Test login, task changes, streaks, backup/restore and a second device.

## Enhancements
Completion confetti on checkbox, swipe, skip or Mark all transitions. Swipe right on an unfinished, unskipped task to complete it; left to skip it. Swipe starts on non-interactive row content, requires 65px horizontal movement, and is disabled in edit mode. Haptics depend on browser/device support. Update app.js and styles.css together; bump the service worker cache version if applicable. Browser/device testing is still required.
