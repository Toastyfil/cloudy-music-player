# Code signing

Bitdefender and SmartScreen judge Cloudy by its signature. An unsigned build is
an unknown publisher, so antivirus heuristics lean towards flagging it —
especially because Cloudy is an app that downloads and installs its own updates.
Signing the executables is what makes those warnings stop.

**Nothing is signed today.** `src-tauri/tauri.conf.json` has no signing
configuration and `.github/workflows/release.yml` passes no certificate
secrets, so every installer is unsigned and the release notes say so. The
sections below describe what to add: the Tauri bundler does the signing itself,
there is no separate signing script to wire up.

## Windows

The Tauri bundler signs with `signtool` when it is told which certificate to
use. There are two ways to do that, and both produce a signed `Cloudy.exe` and
a signed `Cloudy_x.y.z_x64-setup.exe`.

An **OV** certificate works and is cheaper. Since 2024 Microsoft no longer gives
**EV** certificates an instant SmartScreen reputation — both kinds build it over
downloads, so signing every release with the same certificate is what carries
reputation forward.

### Azure Artifact Signing (formerly Trusted Signing, ~10 €/month)

No certificate file and no hardware token. Tauri calls the
[artifact-signing-cli](https://github.com/Levminer/artifact-signing-cli) through
`bundle.windows.signCommand`, and that CLI signs with the Azure profile.

1. Create an Azure Artifact Signing account and a certificate profile; Microsoft
   validates your identity once, usually within days.
2. Install the CLI where the build runs:

   ```sh
   cargo install artifact-signing-cli
   ```

3. Add the service principal's credentials as repository secrets, plus the three
   account values:

   | Secret | Value |
   | --- | --- |
   | `AZURE_TENANT_ID` | Entra ID tenant of the service principal |
   | `AZURE_CLIENT_ID` | service principal application ID |
   | `AZURE_CLIENT_SECRET` | service principal secret |
   | `AZURE_SIGNING_ENDPOINT` | account endpoint, e.g. `https://eus.codesigning.azure.net/` |
   | `AZURE_SIGNING_ACCOUNT` | Artifact Signing account name |
   | `AZURE_SIGNING_PROFILE` | certificate profile name |

   The principal needs the *Artifact Signing Certificate Profile Signer* role on
   the account.

4. Point Tauri at the CLI in `src-tauri/tauri.conf.json` (the `%1` is replaced
   with the file being signed):

   ```json
   "bundle": {
     "windows": {
       "signCommand": "artifact-signing-cli -e https://eus.codesigning.azure.net -a MyAccount -c MyProfile -d Cloudy %1"
     }
   }
   ```

   The endpoint, account, profile and description are the same values as the
   secrets, so a `--config` override can keep them out of the committed file.

5. In the workflow, export the secrets as environment variables on the
   **Build installer** step and install the CLI before it. That is the whole
   change — `tauri build` runs the command for the app and the installer.

Locally, the same environment variables plus the `signCommand` in the config are
enough:

```sh
AZURE_TENANT_ID=… AZURE_CLIENT_ID=… AZURE_CLIENT_SECRET=… npm run app:build
```

### OV/EV certificate

Tauri reads the certificate from the Windows certificate store. A `.pfx` is not
a Tauri config value — import it first and use its thumbprint:

```powershell
certutil -f -p "$env:CERT_PASSWORD" -importpfx My certificate.pfx
```

```json
"bundle": {
  "windows": {
    "certificateThumbprint": "A1B1A2B2A3B3A4B4A5B5A6B6A7B7A8B8A9B9A0B0",
    "digestAlgorithm": "sha256",
    "timestampUrl": "http://timestamp.digicert.com"
  }
}
```

On GitHub Actions, decode the base64 `.pfx` from a secret to a file, import it
with the command above, then run the build. Put the thumbprint, digest and
timestamp URL in the committed config, or override them per build.

For a certificate the tool signs with directly (a cloud HSM, a token-backed
tool from your CA), skip the store and use `signCommand` with that tool and
`%1` instead.

Tauri does **not** read electron-builder's `WIN_CSC_LINK` / `CSC_LINK`
variables, so delete those secrets if they are still on the repository.

### Checking a build

```powershell
Get-AuthenticodeSignature .\src-tauri\target\release\bundle\nsis\Cloudy_1.4.6_x64-setup.exe |
  Format-List Status, SignerCertificate
signtool verify /pa /v Cloudy_1.4.6_x64-setup.exe
```

`Status` must be `Valid`. Sign the installer as well as the exe: the in-app
updater downloads that setup and runs it, so an unsigned setup can still raise
SmartScreen in the middle of an update.

## macOS

macOS signing and notarization are covered in
[macos-signing.md](macos-signing.md): a Developer ID Application certificate,
`APPLE_CERTIFICATE` / `APPLE_CERTIFICATE_PASSWORD` for CI, and either the Apple
ID trio or an App Store Connect key for notarization.

## What signing does and does not fix

- It removes "unknown publisher" warnings and gives the binaries a reputable
  publisher, which is what antivirus heuristics key on.
- A brand-new certificate still has no download reputation on Windows, so the
  first releases can trip SmartScreen while the publisher builds trust. Windows
  11 with **Smart App Control** enabled blocks unsigned apps outright, so
  signing matters more there.
- If Bitdefender still quarantines a specific file, submit it as a false
  positive (bitdefender.com → Support → False positive) with the file's SHA-256.
  The release notes list the checksums of every artifact.
