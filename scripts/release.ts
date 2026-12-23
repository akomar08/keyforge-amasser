/**
 * Release sets the extension version in manifest.json and package.json and
 * makes the release commit. A push of that commit to main publishes the
 * extension to the stores (.github/workflows/publish.yaml).
 *
 * Usage: vp run release 2.4.0
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const version = process.argv[2] ?? "";
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  console.error("usage: vp run release <major.minor.patch>");
  process.exit(1);
}

const git = (...args: string[]): string => execFileSync("git", args, { encoding: "utf8" }).trim();
if (git("status", "--porcelain") !== "") {
  console.error("release: commit or stash the changes first");
  process.exit(1);
}

const newer = (a: string, b: string): boolean => {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (x[i] !== y[i]) {
      return (x[i] ?? 0) > (y[i] ?? 0);
    }
  }
  return false;
};

for (const file of ["manifest.json", "package.json"]) {
  const text = readFileSync(file, "utf8");
  const old = (JSON.parse(text) as { version: string }).version;
  // The stores refuse a version that is not higher than the last one.
  if (file === "manifest.json" && !newer(version, old)) {
    console.error(`release: ${version} is not newer than ${old}`);
    process.exit(1);
  }
  writeFileSync(file, text.replace(`"version": "${old}"`, `"version": "${version}"`));
}

git("add", "manifest.json", "package.json");
git("commit", "-m", `build: release Amasser ${version}`);
console.log(`Committed Amasser ${version}. Push to main to publish it.`);
