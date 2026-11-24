# Local Habit execution and remaining Planning boundaries

The local Habit provider sends an explicit habit/date/desired state with the
revision of the displayed Habit snapshot. Inside one IndexedDB transaction the
repository checks ownership and revision, reads current canonical records, runs
the existing HabitExecutionEngine, and commits completions, History and both
revisions together. Repeating a satisfied command at a current revision is
unchanged. Reusing a stale revision returns a conflict. Neither case adds an
event. Completion and reversal retain the engine's zero-XP semantics.

Schema v4 adds only the Habit revision to v3 and leaves the earlier revisions
and domain records intact. Direct upgrades from v1/v2 introduce all four
revision rows. The nonzero migrated Habit baseline requires explicit authority
even on the first write. A previous application cannot open the upgraded
database with its lower schema version. Ordinary Habit edits share the same
revision fence so old snapshots cannot undo completed operations.

The existing Planning repository CAS still protects individual snapshots and
the original atomic Task completion/reopening still includes derived parent
progress. Explicit Goal, Monthly and Weekly execution still runs through
ExecutionCoordinator, which calls ExecutionKernel.execute and publishes
History separately from the provider's Planning and Task writes. Deletions can
detach children, so treating those commands as single-table edits would change
their meaning. This checkpoint does not certify those multi-domain operations.
A follow-up should dispatch the canonical service and pure Kernel preparation
inside a single transaction that binds the reviewed aggregate and commits every
affected record and its receipt together.
