import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { packager } from "@electron/packager";
import { flipFuses, FuseV1Options, FuseVersion } from "@electron/fuses";
const dir = "app/vendor/";
fs.mkdirSync(dir, { recursive: true });
for (const [pkg, files] of Object.entries({
  "lucide-static": [],
  "@fontsource-variable/geist": ["files/geist-latin-wght-normal.woff2"],
  "@fontsource-variable/geist-mono": [
    "files/geist-mono-latin-wght-normal.woff2",
  ],
  marked: ["lib/marked.esm.js"],
  dompurify: ["dist/purify.min.js", "LICENSE-MPL"],
  fflate: ["umd/index.js"],
  "pdfjs-dist": ["build/pdf.min.mjs", "build/pdf.worker.min.mjs"],
})) {
  for (const name of files.concat("LICENSE")) {
    const target = name.startsWith("LICENSE")
      ? pkg.split("/").pop() + "-" + name + ".txt"
      : name === "umd/index.js"
        ? "fflate.js"
        : name.split("/").pop();
    fs.copyFileSync("node_modules/" + pkg + "/" + name, dir + target);
  }
}
const nodes = JSON.parse(
  fs.readFileSync("node_modules/lucide-static/icon-nodes.json"),
);
const icons = Object.fromEntries(
  Object.entries(nodes).map(([name, items]) => [
    name,
    items
      .map(
        ([tag, attrs]) =>
          "<" +
          tag +
          " " +
          Object.entries(attrs)
            .map(([k, v]) => k + '="' + v + '"')
            .join(" ") +
          "/>",
      )
      .join(""),
  ]),
);
fs.writeFileSync(dir + "icons.js", "export default " + JSON.stringify(icons));
if (process.argv.includes("--package")) {
  const [out] = await packager({
    dir: ".",
    out: "dist",
    name: "RayJobPrep",
    icon: "assets/icon.ico",
    platform: "win32",
    arch: "x64",
    overwrite: true,
    asar: true,
    ignore: /^\/(?!app(?:\/|$)|package\.json$)/,
    prune: false,
  });
  // Stop other programs from running their own code through the app.
  await flipFuses(out + "/RayJobPrep.exe", {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
  });
  // Git's tar cannot write ZIP files, so use the one that ships with Windows.
  execFileSync(process.env.SystemRoot + "\\System32\\tar.exe", [
    "-a",
    "-cf",
    "dist/RayJobPrep-Windows-x64.zip",
    "-C",
    out,
    ".",
  ]);
}
