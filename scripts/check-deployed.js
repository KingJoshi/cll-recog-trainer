// Checks that a site serves every file of its offline list, and that those with
// a plain name, such as the page, are the ones that were built. Otherwise no
// device can install that version. Files with a hash in their name are only
// checked for being there.
// Usage: npm run check:deployed -- https://cubing.kiranjoshi.dev
import { createHash } from "node:crypto";

const site = process.argv[2];
if (!site) throw new Error("Name the site to check.");
const load = path => fetch(new URL(path, site), { cache: "no-store", signal: AbortSignal.timeout(20000) });
const worker = await (await load("/sw.js")).text();
const listed = worker.matchAll(/\{url:"([^"]+)",revision:(?:null|"\w+")(?:,integrity:"([^"]+)")?\}/g);
// The icons are in the list twice.
const entries = [...new Map([...listed].map(entry => [entry[1], entry])).values()];
const faults = [];
if (!entries.some(([, url, integrity]) => url === "index.html" && integrity)) faults.push("sw.js has no hash for index.html");
if ((await load("/assets/gone.js")).status !== 404) faults.push("a missing file is not answered with 404");
await Promise.all(entries.map(async ([, url, integrity]) => {
  const response = await load(url);
  const hash = "sha256-" + createHash("sha256").update(Buffer.from(await response.arrayBuffer())).digest("base64");
  if (!response.ok) faults.push(`${url}: status ${response.status}`);
  else if (integrity ? integrity !== hash : response.headers.get("content-type")?.includes("html")) faults.push(`${url}: not the file that was built`);
}));
console.log(faults.join("\n") || `${entries.length} files are there, and the ${entries.filter(entry => entry[2]).length} with a plain name are as they were built.`);
process.exitCode = faults.length ? 1 : 0;
