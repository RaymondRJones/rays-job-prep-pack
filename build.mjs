import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { packager } from "@electron/packager";
import { flipFuses, FuseV1Options, FuseVersion } from "@electron/fuses";
const dir = "app/vendor/";
fs.mkdirSync(dir, { recursive: true });
const { version } = JSON.parse(fs.readFileSync("package.json", "utf8"));
if (
  process.env.GITHUB_REF_TYPE === "tag" &&
  process.env.GITHUB_REF_NAME !== "v" + version
)
  throw Error("Release tag must match package.json");
fs.writeFileSync(
  dir + "version.js",
  "export default " + JSON.stringify(version),
);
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
// Turns speech into text. Its licenses are in app/licenses, since the package
// has none.
for (const [name, target] of [
  ["ort.wasm.bundle.min.mjs", "ort.js"],
  ["ort-wasm-simd-threaded.wasm", "ort-wasm-simd-threaded.wasm"],
])
  fs.copyFileSync("node_modules/onnxruntime-web/dist/" + name, dir + target);
// Its license is in the first lines of the file.
fs.copyFileSync(
  "node_modules/qrcode-generator/dist/qrcode.mjs",
  dir + "qrcode.js",
);
// The packaged app leaves out node_modules, so ship the Chrome driver with it.
fs.rmSync(dir + "playwright-core", { recursive: true, force: true });
for (const name of [
  "index.js",
  "package.json",
  "browsers.json",
  "LICENSE",
  "NOTICE",
  "ThirdPartyNotices.txt",
  "lib",
])
  fs.cpSync(
    "node_modules/playwright-core/" + name,
    dir + "playwright-core/" + name,
    { recursive: true },
  );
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
  const mac = process.platform === "darwin";
  if (mac && signing) throw Error("Use package:signed on Windows only.");
  const [out] = await packager({
    dir: ".",
    out: "dist",
    name: "RayJobPrep",
    // Packager adds .ico or .icns to match the platform.
    icon: "app/icon",
    platform: mac ? "darwin" : "win32",
    arch: mac ? "universal" : "x64",
    appBundleId: "com.raysroadmap.rayjobprep",
    appCategoryType: "public.app-category.productivity",
    extendInfo: {
      NSMicrophoneUsageDescription:
        "RayJobPrep turns what you say into text on this Mac. The sound is never saved or sent.",
    },
    overwrite: true,
    asar: true,
    ignore: /^\/(?!app(?:\/|$)|package\.json$)/,
    prune: false,
  });
  // Stop other programs from running their own code through the app.
  const bundle = out + (mac ? "/RayJobPrep.app" : "/RayJobPrep.exe");
  await flipFuses(bundle, {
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
  const archive = mac
    ? "dist/RayJobPrep-Mac.dmg"
    : signing
      ? "dist/RayJobPrep-Windows-x64-signed.zip"
      : "dist/RayJobPrep-Windows-x64.zip";
  if (mac) {
    // Apple silicon refuses to run unsigned code, so sign without a certificate.
    execFileSync("codesign", ["--force", "--deep", "--sign", "-", bundle]);
    execFileSync("codesign", ["--verify", "--deep", "--strict", bundle]);
    fs.rmSync("dist/dmg", { recursive: true, force: true });
    fs.mkdirSync("dist/dmg");
    execFileSync("ditto", [bundle, "dist/dmg/RayJobPrep.app"]);
    fs.symlinkSync("/Applications", "dist/dmg/Applications");
    // ULFO packs faster and smaller than UDZO. Any Mac that runs Electron opens it.
    execFileSync("hdiutil", [
      ...["create", "-volname", "RayJobPrep", "-srcfolder", "dist/dmg"],
      ...["-ov", "-format", "ULFO", archive],
    ]);
  } else {
    // Git's tar cannot write ZIP files, so use the one that ships with Windows.
    execFileSync(process.env.SystemRoot + "\\System32\\tar.exe", [
      "-a",
      "-cf",
      archive,
      "-C",
      out,
      ".",
    ]);
  }
  const hash = createHash("sha256");
  for await (const chunk of fs.createReadStream(archive)) hash.update(chunk);
  fs.writeFileSync(
    archive + ".sha256",
    hash.digest("hex") + "  " + path.basename(archive) + "\n",
  );
  console.log(
    signing
      ? "Verified signature and timestamp."
      : mac
        ? "Ad hoc signed Mac build."
        : "Unsigned Windows build.",
    archive,
  );
}
