// Sites whose production Data Entry runs in LOCAL TEST MODE: data stays on the device, nothing is sent to Supabase.
// Empty in a normal build, so every configured site syncs with its production project. The browser test builds with
// NEXT_PUBLIC_PROD_LOCAL_SITES=CDSM (npm run build:prod-test) to run the forms offline.
export const LOCAL_TEST_SITES = (process.env.NEXT_PUBLIC_PROD_LOCAL_SITES || '').split(',').map((s) => s.trim()).filter(Boolean);
