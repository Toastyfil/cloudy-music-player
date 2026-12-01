# Antivirus and SmartScreen

Cloudy is not malware: the installers are an NSIS setup around a Rust binary and
the bundled Node service, with no packed or obfuscated code. What users do see is
reputation: an **unsigned** installer has no publisher, so SmartScreen shows
"Windows protected your PC" until the file builds download reputation.

Behaviour-based engines also watch what an app does, and Cloudy does two things
those engines notice: it runs a bundled Node process for the local catalog
service, and the updater downloads its own installer into
`%APPDATA%\CloudyPlayer\updates` and runs it silently. Both are legitimate, and
both are why a signature and a stable publisher matter more here than for a
plain app.

## The only real fix: sign the builds

Everything else is mitigation. Signing is not configured yet — the Tauri
bundler signs `Cloudy.exe` and the installer as soon as it is given a
certificate, and [signing.md](signing.md) has the two supported routes.

The cheapest is **Azure Artifact Signing** (formerly Trusted Signing, about
€10 / month): no hardware token, no USB key in a drawer, and it works from
GitHub Actions. Tauri calls it through `bundle.windows.signCommand` and the
`artifact-signing-cli` tool; the credentials are an Entra ID service principal
(`AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`) plus the endpoint,
account and certificate profile names.

An OV/EV Authenticode certificate from a CA works too: import the `.pfx` into
the Windows certificate store on the build machine and give Tauri its
`certificateThumbprint`. Since 2024 EV no longer skips the SmartScreen
reputation wait, so an OV certificate is the sensible choice.

## Until then: what users should do

- **SmartScreen:** "More info" → "Run anyway". This appears once per file until
  the publisher gains reputation.
- **Windows 11 Smart App Control:** it blocks unsigned apps outright and cannot
  be told to trust one — it can only be turned off in Windows Security → App &
  browser control. Signed builds are the way through it.
- **Bitdefender:** if it blocks the installer or Cloudy, add an exception for
  the install folder `%LOCALAPPDATA%\Cloudy`, or restore the file from
  quarantine. The library and settings are elsewhere
  (`%APPDATA%\CloudyPlayer`), so removing the install does not touch them.
- **False positives:** report the file to the vendor with its SHA-256.
  Bitdefender: bitdefender.com → Support → Report a false positive. Microsoft:
  microsoft.com/wdsi/filesubmission.

Every release lists the SHA-256 of each artifact in its notes, so a user can
verify a download and quote the hash in a report.
