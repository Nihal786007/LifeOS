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
