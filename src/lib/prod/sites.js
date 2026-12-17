// Sites whose production Entry forms run in LOCAL TEST MODE: data stays on the device, nothing is sent to Supabase.
// A site stays here until the sync module sends its forms to its production project, even when that project is already
// in PROJECTS (src/lib/opd/config.js) for sign-in and user admin. Remove it here to switch its forms to the server.
export const LOCAL_TEST_SITES = ['CDSM'];
