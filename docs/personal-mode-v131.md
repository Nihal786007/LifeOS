# Internal LifeOS Personal V1.31

Build the isolated entrypoint with `npx --no-install vite build --config vite.personal.config.ts`.
Use the matching `vite preview` configuration on loopback for the built app.
The content security policy blocks network connections. The normal entrypoint
and authenticated provider path remain separate.

The IndexedDB selection database stores a versioned selector, an active UUID,
a pending creation reservation, a previous UUID and a monotonic revision.
Canonical records remain in the established database for the selected UUID.
On first run the selector has no active workspace. An explicit Start fresh
reserves one UUID and a distinct creation ticket in an atomic selector write.
Competing tabs converge on that reservation. The canonical database records
the ticket at creation. Startup can verify and finish that exact reservation
after interruption. An incompatible or missing selected database fails closed.
Unregistered candidate databases are never discovered or adopted automatically.
Closing connections changes no records and deletes no databases.

Personal Mode renders the shared application shell, Dashboard, Planning,
Tasks, Habits, Analytics, Reviews, Capture and Focus components with the eight
canonical local ports. Profile name and occupation save to the canonical
profile. Theme is a device preference. Reviews use the existing read-only
summary without authenticated Reality Mirror settings. Calendar, Decisions,
account operations, sync, and model chat are unavailable here.

The Personal build resolves authenticated-only hooks to disconnected bindings
and refuses cloud SDKs, authentication and hosted provider modules in the
bundle. The legacy implicit database factory throws in this composition. The
authenticated entrypoint keeps its normal environment and readiness gate.
The Personal dashboard uses the deterministic ATLAS package with no provider.

## Protected portable archive

The default download encrypts the complete V1.30 archive in a version 1 JSON
envelope. Web Crypto derives a non-extractable AES-256 key with PBKDF2
HMAC-SHA-256, 600,000 iterations, and a fresh 16-byte random salt. AES-GCM uses
a fresh 12-byte random nonce and a 128-bit tag. The format ID, version,
algorithm identifiers, iteration count, salt and nonce are authenticated
as additional data. The work factor follows the
[OWASP PBKDF2-SHA256 baseline](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

The exact supported parameters, file size and encoded lengths are checked
before derivation. The inner archive retains its 16 MiB limit and validation.
Passwords accept Unicode and require 12 characters, bounded to 1024 UTF-8
bytes. Passwords and encryption keys are never persisted, logged or sent.
Abort suppresses output after asynchronous work, since Web Crypto itself
does not offer cancellation. JavaScript strings cannot be reliably wiped.
The user needs the password to recover the file. This protection applies
to the portable file. The active IndexedDB workspace remains browser data.
