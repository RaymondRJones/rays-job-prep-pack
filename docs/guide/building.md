# Building from source

Use Windows x64 or a Mac with Node.js 24 and npm. Run `npm ci`, then `npm start`. The first build downloads Electron. Run `npm test` to exercise the UI, document imports, persistence and all three agents with stand-in command-line tools. It also applies to a local test form, which needs Google Chrome. Tests never contact GitHub. Run `npm run package` to create the Windows ZIP or Mac DMG in `dist`, depending on your computer. A version tag matching the package version builds, tests and publishes both on GitHub. Tags with a prerelease suffix publish as prereleases.

## Signing a Windows build

For a signed build, install the Windows SDK and a trusted code-signing certificate with its private key in the current user's Personal certificate store. Set `RAY_SIGNTOOL` to the absolute path of the SDK's `signtool.exe` and `RAY_CERT_THUMBPRINT` to the certificate's 40-character thumbprint without spaces. Run `npm run package:signed`. The command signs the executable after setting the Electron fuses, requests a timestamp and verifies the signature before creating a separate ZIP ending in `-signed.zip`. Keep private keys outside the project.

Both packaging commands produce a SHA-256 checksum file next to the ZIP or DMG. Compare the result of `Get-FileHash` with a checksum from a trusted source before extracting the download.

