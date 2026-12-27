# Local semantic-completion session
The user explicitly enables Qwen3 semantic completion once for the current
application session; launch remains disabled and no unrequested model or
download is selected. Ready indicates the actual worker's verified-ready
message. The original deterministic word suggestions and 600ms minimum
semantic idle delay are unchanged.

Opening manual local AI review (including quick actions), local functions or
model management temporarily pauses only an already verified ready session.
It cancels outstanding suggestions and ends the worker to release memory.
When the actual manual selection/sheet has ended and cancelled model tasks
have drained, the one matching pause token permits restarting the same
locally configured Qwen3 worker; signed model verification occurs before
ready. No request is started just by resuming. A missing or changed runtime,
new sheet, unsafe navigation, failure/stuck worker, loading interrupted before
verification, stale callback or explicit off fails closed. User authorization
is not persisted across app restarts, and no worker auto-starts after crashes.
Neither document content nor config identity is stored by this lifecycle.

The Edit item indicates off/loading/ready/paused. This narrow follow-up does
not reorganize menus or alter selection, document mutation or tool permissions.
The actual native synthetic policy/lifecycle test is in the existing
`tests/native.sh` gate. `Semantic session lifecycle` separately exercises
the actual browser provider with a fake bridge in an offline Chromium; it
does not test real model inference or AppKit window presentation. The shared
editor controller is a separate stack; its existing 600ms/IME/acceptance tests
remain necessary when integrated.
