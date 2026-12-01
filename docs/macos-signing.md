# Signing and notarizing the macOS build

The DMGs from `.github/workflows/release.yml` are unsigned and unnotarized by
default, so Gatekeeper shows “Cloudy can’t be opened because Apple cannot check
it for malicious software”. Fixing that needs an **Apple Developer Program**
membership (99 USD/year) and a **Developer ID Application** certificate — there
is no way to sign or notarize an app without one.

Tauri's bundler does both jobs itself: it imports the certificate, signs
`Cloudy.app` and the DMG, and submits them to Apple when notarization
credentials are present. There is no separate signing or notarize script in this
repository.

## 1. Create the certificate

1. In the Apple Developer portal, create a **Developer ID Application**
   certificate (Certificates → + → Developer ID Application). An Account Holder
   or Admin must do this.
2. Download it and install it in your Mac's login keychain.
3. Export it from Keychain Access as a `.p12` **with a password** — you need the
   private key, so export the certificate *and* its key, not just the cert file.
4. Base64-encode it so it can live in a secret:

   ```sh
   openssl base64 -A -in DeveloperID.p12 -out DeveloperID.p12.b64
   ```

## 2. Notarization credentials

Tauri accepts either the Apple ID trio or an App Store Connect key.

**Apple ID** — needs two-factor authentication and an app-specific password
(<https://appleid.apple.com> → Sign-In and Security → App-Specific Passwords).
The Apple ID itself and your **Team ID** (Membership page, 10 characters) are
the other two values.

**App Store Connect key** — App Store Connect → Users and Access → Integrations
→ Add, with Developer access. Save the Key ID, the Issuer ID shown above the
table, and the `.p8` private key (it can only be downloaded once).

## 3. Add the repository secrets

GitHub → the repository → Settings → Secrets and variables → Actions → **New
repository secret**:

| Secret | Value |
| --- | --- |
| `APPLE_CERTIFICATE` | the base64 `.p12` from step 1 |
| `APPLE_CERTIFICATE_PASSWORD` | the password you set when exporting it |
| `APPLE_SIGNING_IDENTITY` | optional; the identity name, e.g. `Developer ID Application: Your Name (TEAMID)` |
| `APPLE_ID` | your Apple ID email |
| `APPLE_PASSWORD` | the app-specific password from step 2 |
| `APPLE_TEAM_ID` | your 10-character Team ID |

Or, for the key instead of the Apple ID trio:

| Secret | Value |
| --- | --- |
| `APPLE_API_KEY` | the Key ID |
| `APPLE_API_ISSUER` | the Issuer ID |
| `APPLE_API_KEY_PATH` | path to the `.p8` file written by the workflow |

Or from a terminal, which keeps the values out of shell history and chat:

```sh
gh secret set APPLE_CERTIFICATE < DeveloperID.p12.b64
gh secret set APPLE_CERTIFICATE_PASSWORD
gh secret set APPLE_ID
gh secret set APPLE_PASSWORD
gh secret set APPLE_TEAM_ID
```

`gh secret set` prompts for the value (or reads stdin), so nothing is echoed.

## 4. Turn it on in the workflow

Nothing reads those secrets yet. Add them to the environment of the **Build
DMG** step in the `macos` job:

```yaml
      - name: Build DMG
        env:
          APPLE_CERTIFICATE: ${{ secrets.APPLE_CERTIFICATE }}
          APPLE_CERTIFICATE_PASSWORD: ${{ secrets.APPLE_CERTIFICATE_PASSWORD }}
          APPLE_SIGNING_IDENTITY: ${{ secrets.APPLE_SIGNING_IDENTITY }}
          APPLE_ID: ${{ secrets.APPLE_ID }}
          APPLE_PASSWORD: ${{ secrets.APPLE_PASSWORD }}
          APPLE_TEAM_ID: ${{ secrets.APPLE_TEAM_ID }}
        run: npm run app:build -- --target ${{ matrix.arch }} --bundles dmg
```

The Tauri CLI imports `APPLE_CERTIFICATE` into a temporary keychain, signs with the
Developer ID identity, and notarizes the app and the DMG with the Apple ID
credentials, stapling the ticket so the download works offline. Set
`APPLE_SIGNING_IDENTITY` when the keychain holds more than one identity, or put
it in `tauri.conf.json` as `bundle.macOS.signingIdentity`.

For an App Store Connect key, write the `.p8` to a file in an earlier step,
point `APPLE_API_KEY_PATH` at it and set `APPLE_API_KEY` and `APPLE_API_ISSUER`
instead of the Apple ID trio. The `.p8` is a credential: keep it in secrets, not
in the repository.

## 5. Build and verify

Push a tag or run the job. Notarization talks to Apple's service, so the two
macOS jobs take a few minutes longer.

```sh
codesign --verify --deep --strict --verbose=2 Cloudy.app
spctl --assess --type execute --verbose=4 Cloudy.app
xcrun stapler validate Cloudy_1.4.6_aarch64.dmg
```

`spctl` should say `accepted / source=Notarized Developer ID`. The same checks
run on the mounted DMG, which is what the release uploads.

## Notes

- The `.p12` and its password are signing keys. Keep them in GitHub secrets (or a
  password manager), never in the repository.
- `build/entitlements.mac.plist` is left over from the Electron build and is not
  used: the Tauri app is a Rust binary with the system webview and needs no JIT
  or library-validation entitlements, and the bundled `node` and `yt-dlp` are
  separate processes. Add `bundle.macOS.entitlements` only if a future feature
  needs one.
- A signed DMG is a signed app inside a disk image, and Tauri signs and notarizes
  the image too, so the download opens without the quarantine flag.
- An unsigned local build can still be opened once with right-click → Open, or
  `xattr -dr com.apple.quarantine /Applications/Cloudy.app`.
