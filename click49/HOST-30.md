# Link Workspace 3.0 · Your Computers, Everywhere

Use the same pairing and per-feature grants as 2.9. The host now listens on
two fixed Link relay origins during a grant. Only the first paired connection
proceeds to SSH. Client fallback covers a failed WebSocket dial or server 5xx,
before opening a channel. It never repeats a command or extends a deadline.
The relays have separate rooms but share a provider. Keep direct connectivity
where possible. These changes do not replicate directory or mailbox state.

Background sync can inspect 4,096 entries and 4 GiB per direction. Batches of
up to 384 small files use bounded digest frames. Only matched contents are
skipped. Legacy manifests use 24. The receiver retains its 200 files per day
and 4 GiB safety limits. Initial bulk copies may require several days. The
manual queue remains at 200. Files with conflicting contents keep versions.

On Android, pinch with two fingers to zoom up to 4x and pan. A tap clicks,
one finger drags. Changing screen size resets the viewport. On Windows, the
service waits up to three minutes for the existing profile on startup.
Use the matching Workspace installer. Never replace a paired identity to work
around a missing profile. For Linux see HOST-28.md and HOST-29.md.
