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
