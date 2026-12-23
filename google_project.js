// The Google project behind YouTube's one-press "Sign in", shared by everyone who uses an official build.
// Google's terms don't allow these values in public source, so this file only looks them up. The release build writes
// google_project.json from the repository's secrets (see .github/workflows/release.yml); git ignores that file.
// Without it, the app asks each user for their own project instead.
const fs = require('fs');
const path = require('path');
function sharedProject() {
  let p = {};
  try { p = JSON.parse(fs.readFileSync(path.join(__dirname, 'google_project.json'), 'utf8')); } catch (e) { /* not in this build */ }
  const id = process.env.DT_GOOGLE_CLIENT_ID || p.client_id, secret = process.env.DT_GOOGLE_CLIENT_SECRET || p.client_secret;
  return id && secret ? { id, secret } : null;
}
module.exports = { sharedProject };
