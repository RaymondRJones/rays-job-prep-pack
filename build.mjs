import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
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
  const signing = process.argv.includes("--sign");
  const { RAY_SIGNTOOL: tool, RAY_CERT_THUMBPRINT: thumbprint } = process.env;
  if (
    signing &&
    (!tool ||
      !path.isAbsolute(tool) ||
      !fs.existsSync(tool) ||
      !/^[a-f0-9]{40}$/i.test(thumbprint || ""))
  ) {
    throw Error(
      "Signed packaging requires RAY_SIGNTOOL (absolute path to Windows SDK signtool.exe) and RAY_CERT_THUMBPRINT (40 hex characters).",
    );
  }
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
  // Sign last. Changing the Electron fuses would invalidate the signature.
  if (signing) {
    const exe = path.join(out, "RayJobPrep.exe");
    execFileSync(
      tool,
      [
        "sign",
        "/sha1",
        thumbprint,
        "/fd",
        "SHA256",
        "/tr",
        "http://timestamp.digicert.com",
        "/td",
        "SHA256",
        exe,
      ],
      { stdio: "inherit" },
    );
    execFileSync(tool, ["verify", "/pa", "/all", "/tw", exe], {
      stdio: "inherit",
    });
  }
  const archive = signing
    ? "dist/RayJobPrep-Windows-x64-signed.zip"
    : "dist/RayJobPrep-Windows-x64.zip";
  // Git's tar cannot write ZIP files, so use the one that ships with Windows.
  execFileSync(process.env.SystemRoot + "\\System32\\tar.exe", [
    "-a",
    "-cf",
    archive,
    "-C",
    out,
    ".",
  ]);
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(archive)) hash.update(chunk);
  fs.writeFileSync(
    archive + ".sha256",
    hash.digest("hex") + "  " + path.basename(archive) + "\n",
  );
  console.log(
    signing
      ? "Verified signature and timestamp."
      : "Unsigned development build.",
    archive,
  );
}
